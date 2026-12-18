/** ResFlow — ภาพรวมผู้จัดการ (§25, §26, §30) · จัดโครงตาม cafeflow */
const DashPage = {

    state: {},

    /* ══════════════════════════════════════════════════════
       RENDER — idempotent, ไม่อ่านค่าจาก DOM
       ลำดับ: วันนี้ขายเท่าไร → มีอะไรต้องจัดการ → ร้านเป็นยังไงตอนนี้
       ตัวเลขทุกกล่อง = วันทำการนี้ (ตัดวันตี 4 เหมือนเซิร์ฟเวอร์ — orders.js businessDate)
       ══════════════════════════════════════════════════════ */

    /** วันทำการของเวลาหนึ่ง — สูตรเดียวกับ businessDate() ใน api/src/routes/orders.js */
    businessDate(t) {
        const d = new Date(t || Date.now());
        const local = new Date(d.getTime() + 7 * 3600 * 1000);          // Asia/Bangkok
        if (local.getUTCHours() < 4) local.setUTCDate(local.getUTCDate() - 1);
        return local.toISOString().slice(0, 10);
    },

    /** ชั่วโมงตามเวลาไทย — ไม่อิงเขตเวลาของเครื่อง */
    hourOf(t) { return new Date(new Date(t || Date.now()).getTime() + 7 * 3600 * 1000).getUTCHours(); },

    canReport() { return ['ADMIN', 'MANAGER'].includes(CFAuth.getRole()); },

    render() {
        const day = this.businessDate();
        if (this._ydayFor !== day) this.loadYesterday(day);              // ข้ามวันขณะเปิดหน้าค้าง → เทียบวันใหม่
        const todays = CFStore.all('orders').filter((o) => this.businessDate(o.createdAt) === day);

        this.renderHeader(day);
        this.renderKpis(todays);
        this.renderAttention(day);
        this.renderHours(todays);
        this.renderTop(todays);
        this.renderLive(todays);
        this.renderStations();
        this.renderRecent(todays);
        this.renderPayMix(todays);

        CFApp.applyRoleGate();
        refreshIcons();
    },

    renderHeader(day) {
        const shift = CFStore.openShift();
        const st = (CFStore.settings && (typeof CFStore.settings === 'function' ? CFStore.settings() : CFStore.settings)) || {};
        const name = st.branch || st.shopName || '';
        document.getElementById('dashTitle').textContent = 'ภาพรวมวันนี้' + (name ? ' · ' + name : '');
        document.getElementById('dayLine').textContent = 'วันทำการ ' + CFApp.date(day + 'T12:00:00+07:00');
        const online = CFStore.isOnline();
        const at = CFStore.lastSyncAt() || (CFStore.mode !== 'api' ? new Date().toISOString() : null);
        document.getElementById('shiftLine').innerHTML =
            `<span class="cf-pill ${online ? 'ok' : 'bad'}"><i></i>เครื่องแม่ข่ายสาขา ${online ? 'ออนไลน์' : 'ออฟไลน์'}${at ? ' · อัปเดต ' + CFApp.time(at) : ''}</span>` +
            (shift
                ? `<span class="cf-pill ok-soft">เปิดขายอยู่ · ตั้งแต่ ${CFApp.esc(CFApp.time(shift.openedAt))}</span>`
                : '<span class="cf-pill bad">ยังไม่เปิดรอบ</span>');
    },

    /** ข้อมูลที่ต้องถามเซิร์ฟเวอร์ (ไม่อยู่ใน snapshot) — โหลดครั้งแรก แล้วรีเฟรชเป็นระยะ · พลาดก็แค่ไม่มีบรรทัดนั้น */
    loadAux() {
        if (CFStore.mode !== 'api') return;
        const role = CFAuth.getRole();
        const grab = (key, path, ok) => {
            if (!ok) return;
            CFApi.get(path).then((r) => { this[key] = r; this.renderAttention(this.businessDate()); refreshIcons(); })
                .catch(() => { /* ไม่ใช่เรื่องที่ต้องเตือนซ้ำ */ });
        };
        grab('_print', '/api/print/queue', true);
        grab('_backup', '/api/backup/status', CFAuth.can('SHIFT_CLOSE'));
        grab('_sync', '/api/sync/status', CFAuth.can('MENU_EDIT') && ['ADMIN', 'MANAGER'].includes(role));
    },

    /** ยอดเมื่อวานไว้เทียบ — รายงานดูได้เฉพาะผู้จัดการ/แอดมิน (คนอื่นไม่โชว์บรรทัดเทียบ) */
    async loadYesterday(day) {
        this._ydayFor = day;
        this._yday = null;
        if (!this.canReport() || CFStore.mode !== 'api') return;
        const d = new Date(day + 'T12:00:00Z');
        d.setUTCDate(d.getUTCDate() - 1);
        const y = d.toISOString().slice(0, 10);
        try {
            const r = await CFApi.get(`/api/reports/days?from=${y}&to=${y}`);
            if (this._ydayFor === day) { this._yday = r.summary; this.renderKpis(); refreshIcons(); }
        } catch { /* ไม่มีบรรทัดเทียบก็ได้ */ }
    },

    /** ตัวเลขของวันนี้จากออเดอร์ในแคช (ออเดอร์วันนี้อยู่ในหน้าต่าง 24 ชม. ครบ) */
    today(todays) {
        const sold = todays.filter((o) => CF_SOLD.includes(o.status));
        const sum = (list) => list.reduce((s, o) => s + o.total, 0);
        const sales = sum(sold);
        return {
            sales, orderCount: sold.length, avgOrder: sold.length ? sales / sold.length : 0,
            cash: sum(sold.filter((o) => o.paymentMethod === 'CASH')),
            qr: sum(sold.filter((o) => o.paymentMethod && o.paymentMethod !== 'CASH')),
            cancelledCount: todays.filter((o) => ['CANCELLED', 'VOIDED'].includes(o.status)).length,
            refundedCount: todays.filter((o) => o.status === 'REFUNDED').length,
        };
    },

    renderKpis(todays) {
        if (todays) this._todays = todays;
        const t = this.today(this._todays || []);
        const y = this._yday;
        const vs = (now, before) => {
            if (!y) return '';
            if (!before) return now ? 'เมื่อวานไม่มีขาย' : 'เมื่อวานก็ไม่มีขาย';
            const pct = Math.round((now - before) / before * 100);
            const cls = pct > 0 ? 'cf-up' : pct < 0 ? 'cf-down' : '';
            return `<span class="${cls}">${pct > 0 ? '▲' : pct < 0 ? '▼' : ''} ${Math.abs(pct)}%</span> จากเมื่อวาน`;
        };
        // กดการ์ดแล้วไปรายงานที่ตรงกัน — รายงานดูได้เฉพาะผู้จัดการ/แอดมิน
        const canReport = this.canReport();
        const kpi = (icon, value, label, sub, report) => {
            const link = canReport && report;
            return `<div class="sip-kpi ${link ? 'cf-kpi-link' : ''}" ${link ? `role="link" tabindex="0" title="ดูรายงาน"
                    onclick="location.href='reports.html#${report}'" onkeydown="if(event.key==='Enter')this.click()"` : ''}>
                <i data-lucide="${icon}" class="sip-kpi-icon icon-lg"></i>
                <div class="sip-kpi-value">${value}</div>
                <div class="sip-kpi-label">${label}${sub ? `<div class="td-sub">${sub}</div>` : ''}</div>
                ${link ? '<i data-lucide="chevron-right" class="cf-kpi-go"></i>' : ''}
            </div>`;
        };
        const k = { avgPrepSec: CFKpi._avgGap((this._todays || []).filter((o) => CF_SOLD.includes(o.status)), (o) => o.createdAt, (o) => o.ts && o.ts.servedAt) };
        const mins = (sec) => sec ? Math.max(1, Math.round(sec / 60)) + ' นาที' : '—';
        const bad = t.cancelledCount + t.refundedCount;
        const review = (this._todays || []).filter((o) => ['PAYMENT_REVIEW', 'PAYMENT_TIMEOUT'].includes(o.status)).length;
        const backlog = (this._todays || []).filter((o) => CF_IN_PROGRESS.includes(o.status)).length;
        const sub = (v) => v ? `<div class="td-sub">${v}</div>` : '';
        const card = (label, value, note, report, tone) => {
            const link = canReport && report;
            return `<div class="cf-kpi ${tone || ''} ${link ? 'cf-kpi-link' : ''}" ${link ? `role="link" tabindex="0" title="ดูรายงาน"
                    onclick="location.href='reports.html#${report}'" onkeydown="if(event.key==='Enter')this.click()"` : ''}>
                <div class="cf-kpi-label">${label}</div>
                <div class="cf-kpi-value">${value}</div>
                <div class="cf-kpi-note">${note || '&nbsp;'}</div></div>`;
        };
        document.getElementById('kpis').innerHTML =
            card('ยอดขายสุทธิ', CFApp.baht(t.sales), vs(t.sales, y && y.sales), 'summary') +
            card('บิลที่ปิดแล้ว', CFApp.int(t.orderCount), bad ? 'ยกเลิก/คืนเงิน ' + bad : vs(t.orderCount, y && y.orderCount), 'receipts') +
            card('เฉลี่ยออเดอร์ → เสิร์ฟ', mins(k.avgPrepSec), 'เฉลี่ยต่อบิล ' + CFApp.baht(t.avgOrder), 'summary') +
            card('ค้างครัว / รอตรวจจ่าย', `${backlog} <span class="cf-kpi-sep">/</span> ${review}`, review ? 'มีรายการรอตรวจสอบการชำระ' : 'ไม่มีรายการค้างตรวจ', null, review ? 'warn' : '');
    },

    /** ยอดตามช่องทางชำระ — จากบิลที่ขายแล้ว · ช่องทางไหนไม่มียอดก็แสดงเป็น 0 */
    renderPayMix(todays) {
        const sold = todays.filter((o) => CF_SOLD.includes(o.status));
        const pays = {};
        CFStore.all('payments').forEach((p) => { pays[p.orderId] = p; });
        const ch = [
            { key: 'QR', label: 'QR ร้าน + สลิป', v: 0 },
            { key: 'BEAM', label: 'QR พร้อมเพย์ (Beam)', v: 0 },
            { key: 'CARD', label: 'บัตร / e-wallet', v: 0 },
            { key: 'CASH', label: 'เงินสด', v: 0 },
        ];
        const by = (k) => ch.find((c) => c.key === k);
        sold.forEach((o) => {
            const p = pays[o.id] || {};
            const prov = String(p.provider || '').toUpperCase();
            const m = String(o.paymentMethod || p.method || '').toUpperCase();
            const k = m === 'CASH' ? 'CASH' : prov === 'BEAM' ? 'BEAM'
                : /CARD|WALLET|BOLT/.test(prov + m) ? 'CARD' : 'QR';
            by(k).v += o.total;
        });
        const total = ch.reduce((s, c) => s + c.v, 0);
        const max = Math.max(1, ...ch.map((c) => c.v));
        document.getElementById('payMix').innerHTML = ch.map((c) => `
            <div class="cf-mix-row"><div class="cf-mix-top"><span>${c.label}</span>
                <b>${CFApp.baht(c.v)}</b></div>
                <div class="cf-load-track"><div class="cf-mix-fill ${c.key}" style="width:${c.v ? Math.max(3, c.v / max * 100) : 0}%"></div></div></div>`).join('')
            + `<div class="card-footer">${total ? 'รวม ' + CFApp.baht(total) : 'ยังไม่มียอดขายวันนี้'}</div>`;
    },

    /**
     * ต้องจัดการ — ทุกเรื่องที่รอคนทำ รวมไว้ที่เดียว แต่ละบรรทัดมีปุ่มพาไปจัดการ
     */
    renderAttention(day) {
        const e = CFApp.esc;
        const items = [];
        const add = (tone, icon, text, sub, btn) => items.push({ tone, icon, text, sub, btn });
        const go = (label, href) => `<a class="btn btn-outline btn-sm" href="${href}">${label} <i data-lucide="arrow-right" class="icon-sm"></i></a>`;
        const act = (label, js) => `<button class="btn btn-outline btn-sm" onclick="${js}">${label} <i data-lucide="arrow-right" class="icon-sm"></i></button>`;
        const canShift = CFAuth.can('SHIFT_CLOSE');
        const orders = CFStore.all('orders');

        /* ── รอบการขาย ── */
        const shift = CFStore.openShift();
        if (!CFStore.hasMenu()) {
            add('danger', 'link', 'ยังไม่มีเมนู', 'เชื่อมต่อส่วนกลางก่อน แล้วค่อยเปิดรอบ', go('เชื่อมต่อ', 'settings.html#hq'));
        } else if (!shift) {
            add('danger', 'lock', 'ยังไม่เปิดรอบการขาย', 'คีออสก์ยังไม่รับออเดอร์ · นับเงินทอนในลิ้นชักแล้วเปิดรอบ',
                canShift ? go('ไปเปิดรอบ', 'closing.html') : '');
        } else {
            const opened = this.businessDate(shift.openedAt);
            if (opened < day) {
                const days = Math.round((new Date(day) - new Date(opened)) / 86400000);
                add('warn', 'clock-alert', `รอบเปิดค้าง ${days} วัน (ตั้งแต่ ${CFApp.date(shift.openedAt)})`,
                    'นับเงินในลิ้นชักแล้วปิดรอบ ยอดเงินสดของรอบจะได้ไม่ปนข้ามวัน', canShift ? go('ไปปิดรอบ', 'closing.html') : '');
            }
        }

        /* ── ลูกค้าเรียกพนักงาน (rf-alerts.js) ── */
        if (window.RFAlerts && CFAuth.can('PAY_RECEIVE')) {
            const calls = RFAlerts.helpCalls();
            if (calls.length) {
                const o = calls[0];
                add('danger', 'bell-ring', `ลูกค้าเรียกพนักงาน ${calls.length} ราย`,
                    `${o.orderNo} · ${o.helpReason || 'ลูกค้ากดแจ้งพนักงาน'}${o.tableLabel ? ' · โต๊ะ ' + o.tableLabel : ''}`,
                    act('ไปดู', `RFAlerts.go('${o.id}')`));
            }
        }

        /* ── ออเดอร์ที่ยังไม่จบจากวันก่อน — ปิดรอบไม่ได้จนกว่าจะเคลียร์ ── */
        const stale = orders.filter((o) => this.businessDate(o.createdAt) < day && !CFFlow.isTerminal(o.status, o.serviceMode));
        if (stale.length) {
            const by = {};
            stale.forEach((o) => { by[o.status] = (by[o.status] || 0) + 1; });
            add('warn', 'history', `ออเดอร์ค้างจากวันก่อน ${stale.length} ใบ`,
                Object.entries(by).map(([s, n]) => `${CFApp.statusLabel(s)} (${n})`).join(', ') + ' — ต้องจบหรือยกเลิกก่อนปิดรอบ',
                go('จัดการ', 'orders.html'));
        }

        /* ── รอชำระ / รอตรวจสลิป ── */
        const todays = orders.filter((o) => this.businessDate(o.createdAt) === day);
        const review = todays.filter((o) => o.status === 'PAYMENT_REVIEW').length;
        if (review && CFAuth.can('PAY_RECEIVE')) {
            add('warn', 'scan-text', `การชำระรอตรวจ ${review} ใบ`, 'สลิปที่ระบบตรวจไม่ผ่านหรืออ่านไม่ออก — ให้แคชเชียร์ตัดสิน',
                go('ไปตรวจ', 'cashier.html'));
        }
        const slow = todays.filter((o) => ['WAITING_CASH', 'WAITING_PAYMENT', 'PAYMENT_TIMEOUT'].includes(o.status) &&
                                          CFApp.elapsedMin(o.createdAt) >= 10);
        if (slow.length && CFAuth.can('PAY_RECEIVE')) {
            add('warn', 'hourglass', `รอชำระเกิน 10 นาที ${slow.length} ใบ`,
                slow.slice(0, 4).map((o) => o.orderNo).join(', ') + (slow.length > 4 ? ' …' : '') + ' — ลูกค้าอาจลืมหรือยังไม่ได้จ่าย',
                go('ไปรับเงิน', 'cashier.html'));
        }

        /* ── เครื่องพิมพ์ ── */
        const pq = this._print;
        if (pq && pq.failed && pq.failed.length && CFAuth.can('PAY_RECEIVE')) {
            const f = pq.failed[0];
            add('danger', 'printer', `งานพิมพ์ล้มเหลว ${pq.failed.length} ใบ`,
                (f.last_error ? f.last_error + ' · ' : '') + 'เช็กกระดาษ/สายต่อ แล้วสั่งพิมพ์ซ้ำที่หน้าเครื่องพิมพ์',
                act('เครื่องพิมพ์', 'DashPage.openPrinters()'));
        }

        /* ── สำรองข้อมูล ── */
        const b = this._backup;
        if (b) {
            const age = b.lastAt ? (Date.now() - new Date(b.lastAt).getTime()) / 3600000 : Infinity;
            if (age >= 48) {
                add('warn', 'hard-drive', `ไม่ได้สำรองข้อมูล${b.lastAt ? 'มา ' + Math.floor(age / 24) + ' วัน' : 'เลย'}`,
                    'ถ้าเครื่องเสีย ยอดขายและเมนูจะหาย · ระบบสำรองเองทุกคืน 23:30 — ถ้ายังขึ้นเตือนอยู่ ให้สำรองตอนนี้ด้วย ops/backup.js หรือแจ้งผู้ดูแลระบบ', '');
            }
        }

        /* ── ส่วนกลาง (HQ) ── */
        const s = this._sync;
        if (s) {
            const pushAge = s.lastPushAt ? (Date.now() - new Date(s.lastPushAt).getTime()) / 60000 : Infinity;
            if (!s.paired) {
                add('info', 'cloud-off', 'ยังไม่ได้เชื่อมกับส่วนกลาง (HQ)', 'ขายได้ตามปกติ · เชื่อมแล้วเมนูกลางและยอดขายจะซิงก์เอง',
                    go('เชื่อมต่อ', 'settings.html#hq'));
            } else if (s.lastError || pushAge >= 30 || s.pending > 200) {
                add('warn', 'cloud-off', 'ส่วนกลางยังไม่ได้รับข้อมูลล่าสุด',
                    (s.lastError ? 'ปัญหาล่าสุด: ' + s.lastError : 'ส่งล่าสุด ' + (s.lastPushAt ? Math.floor(pushAge) + ' นาทีก่อน' : 'ยังไม่เคย')) +
                    ` · ค้างส่ง ${CFApp.int(s.pending)} แถว · เน็ตหลุดข้อมูลจะกองไว้แล้วส่งตามเอง`,
                    go('ส่วนกลาง', 'settings.html#hq'));
            }
        }

        /* ── สินค้าหมด ── */
        const so = CFKpi.soldOutProducts();
        if (so.length) {
            add('info', 'ban', `สินค้าหมดวันนี้ ${so.length} รายการ`,
                so.slice(0, 6).map((p) => p.nameTh).join(', ') + (so.length > 6 ? ' …' : ''),
                CFAuth.can('MENU_EDIT') ? go('เมนูและสินค้า', 'menu.html') : '');
        }

        const el = document.getElementById('attn');
        el.hidden = !items.length;
        el.innerHTML = items.length ? `
            <div class="cf-attn-head"><i data-lucide="bell" class="icon-sm"></i> ต้องจัดการ <span class="ds-pane-count">${items.length}</span></div>
            ${items.map((x) => `<div class="cf-attn-row ${x.tone}">
                <span class="cf-attn-ico"><i data-lucide="${x.icon}" class="icon-sm"></i></span>
                <div class="cf-attn-body"><div class="cf-attn-text">${e(x.text)}</div><div class="cf-attn-sub">${e(x.sub)}</div></div>
                ${x.btn}
            </div>`).join('')}` : '';
    },

    /** ยอดรายชั่วโมงของวันนี้ */
    renderHours(todays) {
        const sold = todays.filter((o) => CF_SOLD.includes(o.status));
        const el = document.getElementById('hourChart');
        if (!sold.length) { el.innerHTML = '<div class="ds-empty-sm">ยังไม่มียอดขายวันนี้</div>'; return; }
        const hrs = Array.from({ length: 24 }, (_, h) => ({ hour: h, orders: 0, sales: 0 }));
        sold.forEach((o) => { const h = this.hourOf(o.createdAt); hrs[h].orders++; hrs[h].sales += o.total; });
        let a = hrs.findIndex((h) => h.orders), b = 23 - [...hrs].reverse().findIndex((h) => h.orders);
        a = Math.min(a, 8);                                           // เห็นตั้งแต่ช่วงเปิดร้านถึงตอนนี้
        b = Math.max(b, Math.min(23, this.hourOf()));
        const shown = hrs.slice(a, b + 1);
        const max = Math.max(1, ...shown.map((h) => h.sales));
        const hh = (h) => String(h).padStart(2, '0');
        el.innerHTML = `<div class="cf-vbars">${shown.map((h) => `
            <div class="cf-vbar" title="${hh(h.hour)}:00 · ${h.orders} บิล · ${CFApp.baht(h.sales)}">
                <span class="cf-vbar-val">${h.sales ? CFApp.int(Math.round(h.sales)) : ''}</span>
                <span class="cf-vbar-fill" style="height:${h.sales ? Math.max(3, h.sales / max * 100) : 0}%"></span>
                <span class="cf-vbar-lbl">${hh(h.hour)}</span>
            </div>`).join('')}</div>`;
    },

    renderTop(todays) {
        const ids = new Set(todays.filter((o) => CF_SOLD.includes(o.status)).map((o) => o.id));
        const acc = {};
        CFStore.all('orderItems').filter((i) => ids.has(i.orderId) && i.itemStatus !== 'VOID').forEach((i) => {
            const k = acc[i.productId] || (acc[i.productId] = { name: i.nameSnapshot, qty: 0, amount: 0 });
            k.qty += i.qty;
            k.amount += i.qty * i.unitPrice;
        });
        const top = Object.values(acc).sort((a, b) => b.qty - a.qty || b.amount - a.amount).slice(0, 5);
        const e = CFApp.esc;
        document.getElementById('topToday').innerHTML = top.length ? top.map((p, i) => `
            <div class="cf-top-row"><span class="cf-top-rank">${i + 1}</span>
                <span class="cf-top-name">${e(p.name)}</span>
                <span class="cf-top-val"><b>${p.qty}</b> ที่ · ${CFApp.baht(p.amount)}</span></div>`).join('')
            : '<div class="ds-empty-sm">ยังไม่มีการขายวันนี้</div>';
    },

    /** ปุ่มใหญ่พาไปงานหลัก — ตามบทบาท และตามที่แอดมินซ่อนไว้ในตั้งค่าเมนู */
    renderQuick() {
        const orders = CFStore.all('orders');
        const n = (list) => orders.filter((o) => list.includes(o.status)).length;
        const role = CFAuth.getRole();
        const shown = CFMenuLayout.visible('ops');
        const pay = n(['WAITING_CASH', 'PAYMENT_REVIEW']), cook = n(CF_IN_PROGRESS);
        const SELL = ['ADMIN', 'MANAGER', 'CASHIER'];
        document.getElementById('quick').innerHTML = [
            ['pos', 'monitor', 'ขายหน้าร้าน', 'คีย์ออเดอร์ให้ลูกค้า', 0, SELL],
            ['cashier', 'banknote', 'รับเงิน', pay ? 'เงินสด · ตรวจสลิป' : 'ไม่มีรายการค้าง', pay, SELL],
            ['kds', 'chef-hat', 'จอครัว', cook ? `กำลังทำ ${cook} ใบ` : 'ไม่มีออเดอร์ในครัว', cook, ['ADMIN', 'MANAGER', 'KITCHEN']],
            ['orders', 'receipt', 'ออเดอร์', 'ค้นหา ยกเลิก พิมพ์ซ้ำ', 0, null],
        ].filter(([key, , , , , roles]) => shown.includes(key) && (!roles || roles.includes(role)))
            .map(([key, icon, label, sub, count]) => `
            <a class="cf-quick-btn" href="${key}.html">
                <span class="cf-quick-ico"><i data-lucide="${icon}"></i></span>
                <span class="cf-quick-text"><b>${label}</b><small>${sub}</small></span>
                ${count ? `<em>${count}</em>` : ''}</a>`).join('');
    },

    /** งานที่กำลังเดินของวันนี้ + โต๊ะที่เปิดอยู่ (บิลเปิดโต๊ะ) — กดไปหน้าที่ทำงานนั้น */
    renderLive(todays) {
        this.renderQuick();
        const n = (list) => todays.filter((o) => list.includes(o.status)).length;
        const tile = (icon, value, label, href, tone) => `
            <a class="cf-live ${value ? tone : ''}" href="${href}">
                <i data-lucide="${icon}" class="icon-sm"></i><b>${value}</b><span>${label}</span></a>`;
        // โต๊ะเปิดอยู่นับจากบิลทั้งหมดที่ยังไม่ปิด (โต๊ะเปิดข้ามวันก็ยังนั่งอยู่)
        const openTabs = CFStore.all('orders').filter((o) => o.serviceMode === 'OPEN_TABLE' && ['OPEN_TAB', 'BILL_REQUESTED'].includes(o.status));
        document.getElementById('liveOps').innerHTML = `<div class="cf-live-row">
            ${tile('utensils', openTabs.length, 'โต๊ะเปิดอยู่', 'tables.html', 'info')}
            ${tile('hourglass', n(CF_WAITING_PAY), 'รอชำระ', 'cashier.html', 'warn')}
            ${tile('chef-hat', n(CF_IN_PROGRESS), 'กำลังทำ', 'kds.html', 'info')}
            ${tile('bell-ring', n(['READY']), 'พร้อมรับ', 'cashier.html', 'ok')}
        </div>`;
    },

    /** ภาระงานแต่ละสถานี (§25) — นับเฉพาะรายการที่ยังอยู่ในสายการผลิต */
    renderStations() {
        const e = CFApp.esc;
        document.getElementById('stationLoad').innerHTML = CFKpi.stationLoad().map((s) => {
            const cls = s.count >= 6 ? 'danger' : s.count >= 3 ? 'warn' : '';
            return `<div class="cf-load-row">
                        <div class="cf-load-name">${e(CFApp.stationLabel(s.station))}</div>
                        <div class="cf-load-track"><div class="cf-load-fill ${cls}" style="width:${s.count ? Math.max(6, s.pct) : 0}%"></div></div>
                        <div class="cf-load-val">${s.count} ใบ</div>
                    </div>`;
        }).join('');
    },

    /** บิลล่าสุด — เฉพาะบิลที่รับเงินแล้ว (รวมที่ยกเลิก/คืนเงินทีหลัง) */
    renderRecent(todays) {
        const e = CFApp.esc;
        const paid = todays.filter((o) => o.ts && o.ts.paidAt)
            .sort((a, b) => new Date(b.ts.paidAt) - new Date(a.ts.paidAt)).slice(0, 6);
        const PAY = { CASH: 'เงินสด', QR: 'QR' };
        document.getElementById('recent').innerHTML = paid.length ? paid.map((o) => {
            const off = ['VOIDED', 'REFUNDED'].includes(o.status);
            const meta = [PAY[o.paymentMethod] || (o.paymentMethod ? 'อื่น ๆ' : ''),
                          o.tableLabel ? 'โต๊ะ ' + o.tableLabel : '',
                          off ? CFApp.statusLabel(o.status) : ''].filter(Boolean).join(' · ');
            return `<a class="cf-bill ${off ? 'off' : ''}" href="orders.html?order=${encodeURIComponent(o.id)}">
                <b>${e(o.orderNo)}</b>
                <span class="cf-bill-meta">${e(meta)}</span>
                <span class="cf-bill-amt">${CFApp.baht(o.total)}</span>
                <span class="cf-bill-time">${CFApp.time(o.ts.paidAt)}</span></a>`;
        }).join('') : '<div class="ds-empty-sm">ยังไม่มีบิลวันนี้</div>';
    },

    /* ══════════════════════════════════════════════════════
       DRAWER — อุปกรณ์ (§30)
       ══════════════════════════════════════════════════════ */
    /* ══════════════════════════════════════════════════════
       เชื่อมต่อส่วนกลาง (HQ · P6) — ผู้จัดการเห็นสถานะซิงก์ และจับคู่ด้วยรหัสจากหน้า HQ
       token ประจำสาขาอยู่ฝั่งเซิร์ฟเวอร์เท่านั้น หน้านี้ไม่เคยเห็น
       ══════════════════════════════════════════════════════ */
    /** ฟอร์มตั้งค่า: บนหน้าภาพรวมเปิดเป็น drawer · settings.html แทน panel/done ให้แสดงในแท็บ (rf-page-settings.js) */
    panel(spec) { Drawer.open(spec); },
    done() { Drawer.close(); },

    async openHqLink() {
        if (CFStore.mode !== 'api') { showToast('การเชื่อมส่วนกลางใช้ได้เมื่อเปิดผ่านเครื่องแม่ข่ายของสาขา', 'info'); return; }
        let s;
        try { s = await CFApi.get('/api/sync/status'); }
        catch (err) { showToast(err.message || 'อ่านสถานะไม่สำเร็จ', 'error'); return; }
        const e = CFApp.esc;
        const ago = (t) => (t ? new Date(t).toLocaleString('th-TH', { timeZone: 'Asia/Bangkok' }) : 'ยังไม่เคย');
        const status = s.paired
            ? CFApp.row('เชื่อมกับส่วนกลางแล้ว', `ส่วนกลาง: ${e(s.hqUrl || '')}`, `รหัสสาขา <b>${e(s.branchCode || '')}</b>`) +
              CFApp.row('ส่งข้อมูลล่าสุด', `ค้างส่ง ${CFApp.int(s.pending)} แถว`, e(ago(s.lastPushAt))) +
              CFApp.row('รับเมนูกลางล่าสุด', '', e(ago(s.lastPullAt))) +
              (s.lastError ? CFApp.row('ปัญหาล่าสุด', `<span style="color:#B42318">${e(s.lastError)}</span>`, '') : '')
            : CFApp.row('ยังไม่ได้เชื่อมกับส่วนกลาง', 'ขอรหัสจับคู่จากผู้ดูแลส่วนกลาง (หน้า HQ › สาขา)', '');
        this.panel({
            title: 'เชื่อมต่อส่วนกลาง (HQ)', width: '500px', tab: 'hq',
            contentHtml: CFApp.card('สถานะการเชื่อมต่อ', status, { flush: true }) +
                CFApp.card(s.paired ? 'จับคู่ใหม่' : 'จับคู่', `
                <div class="sip-field"><label class="sip-label" for="hqUrl">ที่อยู่ส่วนกลาง</label>
                    <input class="sip-input" id="hqUrl" value="${e(s.hqUrl || '')}" placeholder="https://hq.example.com"></div>
                <div class="sip-field"><label class="sip-label" for="hqCode">รหัสจับคู่ 8 ตัว</label>
                    <input class="sip-input" id="hqCode" maxlength="8" autocomplete="off"
                           oninput="this.value=this.value.toUpperCase().replace(/[^A-Z0-9]/g,'')"></div>`,
                    { hint: 'การขายในร้านไม่ต้องพึ่งส่วนกลาง — เน็ตหลุดข้อมูลจะกองไว้แล้วส่งตามเอง' }),
            footerHtml: `${s.paired ? '<button class="btn btn-ghost" onclick="DashPage.hqResync()">ส่งข้อมูลทั้งหมดใหม่</button>' : ''}
                <button class="btn btn-outline" onclick="Drawer.close()">ปิด</button>
                <button class="btn btn-primary" onclick="DashPage.hqPair()"><i data-lucide="link" class="icon-sm"></i> จับคู่</button>`,
            onOpen: () => refreshIcons(),
        });
    },
    async hqPair() {
        try {
            const r = await CFApi.post('/api/sync/pair', {
                url: document.getElementById('hqUrl').value, code: document.getElementById('hqCode').value });
            showToast(`เชื่อมเป็นสาขา ${r.branchCode} แล้ว · กำลังส่งข้อมูล ${CFApp.int(r.queued)} แถวขึ้นส่วนกลาง`, 'success', 5000);
            this.done();
        } catch (err) { showToast(err.message || 'จับคู่ไม่สำเร็จ', 'error', 6000); }
    },
    async hqResync() {
        const go = await Drawer.confirm({
            title: 'ส่งข้อมูลขึ้นส่วนกลางใหม่?',
            message: 'ส่งข้อมูลทั้งหมดของสาขาขึ้นส่วนกลางอีกรอบ',
            note: 'ใช้เมื่อส่วนกลางข้อมูลไม่ครบ ไม่กระทบการขาย',
            confirmText: 'ส่งใหม่', danger: false,
        });
        if (!go) return;
        try { const r = await CFApi.post('/api/sync/resync', {}); showToast(`ใส่คิวส่ง ${CFApp.int(r.queued)} แถวแล้ว`, 'success'); this.done(); }
        catch (err) { showToast(err.message || 'ไม่สำเร็จ', 'error'); }
    },

    openDevices() {
        CFApp.closeDrawers();
        const e = CFApp.esc;
        const api = CFStore.mode === 'api';
        // เครื่องพิมพ์ใช้ที่อยู่ที่ตั้งไว้ · เครื่องอื่นใช้ IP จริงที่เครื่องรายงานเข้ามา
        const address = (d) => {
            if (api && d.type === 'PRINTER') return d.conn === 'USB' ? 'USB' : d.printerHost || 'ยังไม่ตั้ง IP';
            return d.ip || 'ยังไม่เคยเชื่อมต่อ';
        };
        const rows = CFStore.all('devices').map((d) => {
            const online = d.status === 'ONLINE';
            // จับคู่ได้เฉพาะเครื่องที่รับออเดอร์/แสดงผล — เครื่องพิมพ์ไม่ได้เปิดเบราว์เซอร์
            const pairable = api && ['KIOSK', 'KDS', 'DISPLAY', 'TABLE'].includes(d.type);
            // เครื่อง Beam Bolt ผูกได้กับจุดที่รับเงิน — คีออสก์ และเครื่องเคาน์เตอร์
            const boltable = api && ['KIOSK', 'CASHIER'].includes(d.type);
            const page = { KIOSK: 'kiosk.html', KDS: 'kds.html', DISPLAY: 'display.html', TABLE: 'table.html', CASHIER: 'cashier.html' }[d.type];
            return `<tr>
                <td>
                    <div class="td-name">${e(d.name)}</div>
                    <div class="td-sub">${e(d.id)} · ${e(address(d))}</div>
                </td>
                <td>${d.assignedStation ? CFApp.stationChip(d.assignedStation) : '<span class="text-muted">—</span>'}</td>
                <td class="cf-nowrap">${CFApp.time(d.lastSeen)}</td>
                <td><span class="status-badge ${online ? 'active' : 'danger'}">${online ? 'ออนไลน์' : 'ออฟไลน์'}</span></td>
                <td class="cf-dev-act">${page ? `
                    <a class="btn btn-outline btn-sm" href="${page}" target="_blank" rel="noopener" title="เปิดหน้าของเครื่องนี้ในแท็บใหม่">
                        <i data-lucide="external-link" class="icon-sm"></i> เปิดลิงก์
                    </a>` : ''}
                    ${pairable ? `
                    <button class="btn btn-outline btn-sm" onclick="DashPage.pairDevice('${d.id}')">
                        <i data-lucide="link" class="icon-sm"></i> จับคู่
                    </button>` : ''}
                    ${boltable ? (d.boltPaired
                        ? `<button class="btn btn-outline btn-sm" title="ผูกเครื่อง Beam Bolt แล้ว" onclick="DashPage.unpairBolt('${d.id}')">
                               <i data-lucide="credit-card" class="icon-sm"></i> Bolt: ผูกแล้ว · เลิกผูก</button>`
                        : `<button class="btn btn-outline btn-sm" onclick="DashPage.pairBolt('${d.id}')">
                               <i data-lucide="credit-card" class="icon-sm"></i> ผูกเครื่อง Bolt</button>`) : ''}
                    ${!pairable && !boltable && !page ? '<span class="text-muted">—</span>' : ''}</td>
            </tr>`;
        }).join('');

        this.panel({
            title: 'อุปกรณ์ในเครือข่าย',
            width: '780px',
            contentHtml: CFApp.card('อุปกรณ์ในเครือข่าย', `
                <div class="table-responsive">
                    <table class="data-table compact">
                        <thead><tr><th>อุปกรณ์</th><th>สถานี</th><th>ล่าสุด</th><th>สถานะ</th><th></th></tr></thead>
                        <tbody>${rows}</tbody>
                    </table>
                </div>`, { flush: true, hint: 'อุปกรณ์ส่งสัญญาณทุก 10–30 วินาที · ไม่ได้ยินเกิน 60 วินาทีถือว่าออฟไลน์' }),
            footerHtml: '<button class="btn btn-outline" onclick="Drawer.close()">ปิด</button>',
            onOpen: () => refreshIcons(),
        });
    },

    /** ผูกเครื่อง Beam Bolt — กรอกรหัส 6 หลักที่ขึ้นบนเครื่อง Bolt ตอนเข้าโหมด Pairing */
    async pairBolt(id) {
        const code = await RFDialog.reason({
            title: 'ผูกเครื่อง Beam Bolt', message: 'เครื่อง ' + id,
            label: 'รหัส 6 หลักบนจอเครื่อง Bolt (โหมด Pairing)', placeholder: '000000',
            single: true, inputmode: 'numeric', maxlength: 6,
            confirmText: 'ผูกเครื่อง', cancelText: 'ยกเลิก',
        });
        if (!code) return;
        try {
            await CFStore.cmd('post', '/api/devices/' + encodeURIComponent(id) + '/bolt-pair', { pairingCode: code.trim() });
            showToast('ผูกเครื่อง Bolt กับ ' + id + ' แล้ว', 'success');
            this.openDevices();
        } catch (err) { showToast(err.message || 'ผูกเครื่องไม่สำเร็จ', 'error', 5000); }
    },
    async unpairBolt(id) {
        const ok = await Drawer.confirm({
            title: 'เลิกผูกเครื่อง Bolt?', message: 'เครื่อง ' + id,
            note: 'เครื่อง Bolt จะออกจากระบบ', confirmText: 'เลิกผูก', danger: true,
        });
        if (!ok) return;
        try {
            await CFStore.cmd('delete', '/api/devices/' + encodeURIComponent(id) + '/bolt-pair');
            showToast('เลิกผูกเครื่อง Bolt แล้ว', 'success');
            this.openDevices();
        } catch (err) { showToast(err.message || 'เลิกผูกไม่สำเร็จ', 'error', 5000); }
    },

    /**
     * ขอรหัสจับคู่ให้อุปกรณ์หนึ่งเครื่อง (§30)
     * รหัสแสดงครั้งเดียว — ในฐานเก็บแต่ hash ย้อนดูไม่ได้ ถ้าปิดไปก่อนต้องขอใหม่
     */
    async pairDevice(id) {
        try {
            const r = await CFApi.post('/api/devices/' + encodeURIComponent(id) + '/pair-code', {});
            await Drawer.confirm({
                title: 'รหัสจับคู่ — ' + CFApp.esc(r.name),
                message: r.code,
                lines: [
                    'ไปที่เครื่อง ' + r.deviceId + ' แล้วกรอกรหัสนี้',
                    'รหัสใช้ได้ ' + r.expiresInMin + ' นาที และใช้ได้ครั้งเดียว',
                ],
                note: 'รหัสนี้แสดงครั้งเดียว — ปิดหน้าต่างนี้แล้วต้องขอใหม่',
                confirmText: 'เรียบร้อย',
            });
        } catch (err) {
            showToast(err.message || 'ขอรหัสจับคู่ไม่สำเร็จ', 'error', 4000);
        }
    },

    openUsers() {
        const e = CFApp.esc;
        const keys = [
            ['MENU_EDIT', 'เมนู'], ['PRICE_EDIT', 'ราคา'], ['PAY_RECEIVE', 'รับชำระ'],
            ['PAY_OVERRIDE', 'ยืนยันแทน'], ['KITCHEN', 'ครัว'], ['REPORT', 'รายงาน'],
            ['SHIFT_CLOSE', 'ปิดรอบ'], ['USER_MANAGE', 'ผู้ใช้'],
        ];
        const mark = (v) => v === true ? '<span style="color:var(--status-success)">✓</span>'
                          : v === 'LIMITED' ? '<span class="sip-chip sip-chip-amber">จำกัด</span>'
                          : '<span class="text-light">—</span>';

        const users = CFStore.all('users').map((u) => `<tr>
                <td><div class="td-name">${e(u.name)}</div><div class="td-sub">${e(u.username)}</div></td>
                <td><span class="sip-chip sip-chip-muted">${e(CF_ROLE_LABEL[u.role])}</span></td>
                <td>${u.overrideLimit == null ? 'ไม่จำกัด' : CFApp.baht(u.overrideLimit)}</td>
            </tr>`).join('');

        const matrix = Object.keys(CF_PERMS).map((role) => `<tr>
                <td class="l">${e(CF_ROLE_LABEL[role])}</td>
                ${keys.map(([k]) => `<td class="c">${mark(CF_PERMS[role][k])}</td>`).join('')}
            </tr>`).join('');

        this.panel({
            title: 'ผู้ใช้และสิทธิ์',
            width: '720px',
            contentHtml: `
                <div class="ds-section-label">บัญชีผู้ใช้</div>
                <div class="table-responsive">
                    <table class="data-table compact">
                        <thead><tr><th>ชื่อ</th><th>บทบาท</th><th>เพดานยืนยันแทน</th></tr></thead>
                        <tbody>${users}</tbody>
                    </table>
                </div>

                <div class="ds-section-label" style="margin-top:18px">ตารางสิทธิ์ตามบทบาท</div>
                <div class="table-responsive">
                    <table class="ds-table-grid">
                        <tr><th class="l">บทบาท</th>${keys.map(([, l]) => `<th>${l}</th>`).join('')}</tr>
                        ${matrix}
                    </table>
                </div>
                <div class="ds-warn">
                    <i data-lucide="shield-alert" class="icon-sm"></i>
                    ตารางนี้บังคับใช้ที่หน้าจอเท่านั้น — ระบบจริงต้องตรวจสิทธิ์ซ้ำที่เซิร์ฟเวอร์
                </div>`,
            footerHtml: '<button class="btn btn-outline" onclick="Drawer.close()">ปิด</button>',
            onOpen: () => refreshIcons(),
        });
    },

    openMenuSettings() {
        if (CFAuth.getRole() !== 'ADMIN') { showToast('ตั้งค่าเมนูได้เฉพาะผู้ดูแลระบบ', 'error'); return; }
        // draft แยกจากค่าที่บันทึก — กดยกเลิกแล้วไม่มีอะไรเปลี่ยน
        this._md = {};
        Object.keys(CFMenuLayout.LISTS).forEach((l) => {
            this._md[l] = CFMenuLayout.resolve(l).map(({ key, hidden }) => ({ key, hidden }));
        });
        this.panel({
            title: 'ตั้งค่าเมนู',
            width: CFApp.DRAWER_W,
            contentHtml: '<div id="mdHost"></div>',
            footerHtml: `
                <button class="btn btn-outline" onclick="Drawer.close()">ยกเลิก</button>
                <button class="btn btn-primary" onclick="DashPage.saveMenuSettings()">
                    <i data-lucide="save" class="icon-sm"></i> บันทึก</button>`,
            onOpen: () => this.renderMenuSettings(),
        });
    },

    renderMenuSettings() {
        const host = document.getElementById('mdHost');
        if (!host) return;
        const e = CFApp.esc;
        const list = (l) => {
            const rows = CFMenuLayout.resolve(l, this._md[l]);
            return `<div class="cf-mlist">${rows.map((o) => `
                <div class="cf-mrow ${o.hidden ? 'is-off' : ''}" data-sort-id="${e(o.key)}"
                     onpointerdown="CFApp.dragSort(event, (ids) => DashPage.mdOrder('${l}', ids))">
                    <span class="cf-grip" title="กดค้างแล้วลากเพื่อเรียงลำดับ"><i data-lucide="grip-vertical"></i></span>
                    <div class="cf-mrow-main"><div class="cf-mrow-title">${e(o.label)}</div></div>
                    ${CFApp.onOff('md-' + l + '-' + o.key, !o.hidden, `DashPage.mdShow('${l}', '${e(o.key)}', $)`, { labels: ['แสดง', 'ซ่อน'] })}
                </div>`).join('')}
            </div>`;
        };
        host.innerHTML =
            CFApp.card('เมนูด้านซ้าย', list('nav'), { hint: 'กดค้างแล้วลากเพื่อเรียงลำดับ · ตั้งค่าและชื่อบัญชีอยู่ล่างสุดเสมอ ซ่อนไม่ได้' }) +
            CFApp.card('เมนูในกลุ่ม "หน้าร้าน"', list('ops')) +
            CFApp.card('รายงาน', list('reports'), { hint: 'ลำดับและรายงานที่แสดงในแถบซ้ายของหน้ารายงาน' }) +
            '<div class="ds-note">ซ่อนแค่ในเมนู — คนที่มีสิทธิ์ยังเปิดหน้าตรงได้ · มีผลกับทุกเครื่องทันทีที่บันทึก</div>';
        refreshIcons();
    },
    mdShow(l, key, on) {
        const o = this._md[l].find((x) => x.key === key);
        if (o) o.hidden = !on;
        this.renderMenuSettings();
    },
    mdOrder(l, ids) {
        const byKey = Object.fromEntries(this._md[l].map((o) => [o.key, o]));
        this._md[l] = ids.map((k) => byKey[k]).filter(Boolean);
        this.renderMenuSettings();
    },
    async saveMenuSettings() {
        // ภาพรวมต้องเปิดได้เสมอ — ซ่อนทุกอย่างแล้วแอดมินจะหาทางกลับไม่เจอ
        if (!this._md.nav.some((o) => !o.hidden)) { showToast('ต้องแสดงเมนูบนอย่างน้อย 1 รายการ', 'error'); return; }
        if (!this._md.reports.some((o) => !o.hidden)) { showToast('ต้องแสดงรายงานอย่างน้อย 1 รายการ', 'error'); return; }
        try {
            await CFStore.cmd('patch', '/api/settings', { menuLayout: this._md });
            this.done();
            showToast('บันทึกการตั้งค่าเมนูแล้ว', 'success');
        } catch (err) {
            showToast(err.message || 'บันทึกไม่สำเร็จ', 'error', 4000);
        }
    },

    /* ══════════════════════════════════════════════════════
       ข้อมูลร้าน — พิมพ์บนใบเสร็จและใช้สร้าง QR รับเงิน
       ══════════════════════════════════════════════════════ */
    boot() {
        CFApp.boot({ page: 'dashboard' });
        this.render();
        CFStore.subscribe(() => this.render());
        this.loadAux();
        setInterval(() => this.loadAux(), 60000);
        // ดึง snapshot สำเร็จแต่ข้อมูลไม่เปลี่ยนจะไม่มี notify — วาดหัวหน้าเองให้เวลา "อัปเดต" เดินตามจริง
        setInterval(() => this.renderHeader(this.businessDate()), 5000);

        // ลิงก์เก่าของเมนูตั้งค่า (?kiosk=1 ฯลฯ) → แท็บในหน้าตั้งค่า
        const q = new URLSearchParams(location.search);
        const tab = ['devices', 'printers', 'users', 'kiosk', 'shop', 'hq', 'display', 'menus'].find((k) => q.get(k) === '1');
        if (tab) location.replace('settings.html#' + (tab === 'menus' ? 'menu' : tab));
    },
};

window.DashPage = DashPage;
// settings.html โหลดไฟล์นี้เพื่อใช้ฟอร์มตั้งค่าเท่านั้น — ไม่วาดภาพรวม
if (document.body.dataset.page === 'dashboard') CFBoot.ready(() => DashPage.boot());
