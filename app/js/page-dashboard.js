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
        const online = CFStore.mode !== 'api' || !CFStore.bootedOffline;
        document.getElementById('shiftLine').innerHTML =
            `<span class="cf-pill ${online ? 'ok' : 'bad'}"><i></i>เครื่องแม่ข่ายสาขา ${online ? 'ออนไลน์' : 'ออฟไลน์'} · อัปเดต ${CFApp.time(new Date().toISOString())}</span>` +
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
        if (!shift) {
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
                    act('เชื่อมต่อ', 'DashPage.openHqLink()'));
            } else if (s.lastError || pushAge >= 30 || s.pending > 200) {
                add('warn', 'cloud-off', 'ส่วนกลางยังไม่ได้รับข้อมูลล่าสุด',
                    (s.lastError ? 'ปัญหาล่าสุด: ' + s.lastError : 'ส่งล่าสุด ' + (s.lastPushAt ? Math.floor(pushAge) + ' นาทีก่อน' : 'ยังไม่เคย')) +
                    ` · ค้างส่ง ${CFApp.int(s.pending)} แถว · เน็ตหลุดข้อมูลจะกองไว้แล้วส่งตามเอง`,
                    act('ส่วนกลาง', 'DashPage.openHqLink()'));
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
        sold.forEach((o) => { const h = new Date(o.createdAt).getHours(); hrs[h].orders++; hrs[h].sales += o.total; });
        let a = hrs.findIndex((h) => h.orders), b = 23 - [...hrs].reverse().findIndex((h) => h.orders);
        a = Math.min(a, 8);                                           // เห็นตั้งแต่ช่วงเปิดร้านถึงตอนนี้
        b = Math.max(b, Math.min(23, new Date().getHours()));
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
            ['cashier', 'banknote', 'รายการออเดอร์', pay ? 'เงินสด · ตรวจสลิป' : 'ไม่มีรายการค้าง', pay, SELL],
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
    async openHqLink() {
        if (CFStore.mode !== 'api') { showToast('การเชื่อมส่วนกลางใช้ได้เมื่อเปิดผ่านเครื่องแม่ข่ายของสาขา', 'info'); return; }
        let s;
        try { s = await CFApi.get('/api/sync/status'); }
        catch (err) { showToast(err.message || 'อ่านสถานะไม่สำเร็จ', 'error'); return; }
        const e = CFApp.esc;
        const ago = (t) => (t ? new Date(t).toLocaleString('th-TH') : 'ยังไม่เคย');
        const status = s.paired
            ? `<div class="ds-note" style="margin-bottom:12px">
                   <b>เชื่อมกับส่วนกลางแล้ว</b> · รหัสสาขา <b>${e(s.branchCode || '')}</b><br>
                   ส่วนกลาง: ${e(s.hqUrl || '')}<br>
                   ส่งข้อมูลล่าสุด: ${e(ago(s.lastPushAt))} · รับเมนูกลางล่าสุด: ${e(ago(s.lastPullAt))}<br>
                   ค้างส่ง ${CFApp.int(s.pending)} แถว${s.lastError ? `<br><span style="color:#B42318">ปัญหาล่าสุด: ${e(s.lastError)}</span>` : ''}
               </div>`
            : '<div class="ds-note" style="margin-bottom:12px">ยังไม่ได้เชื่อมกับส่วนกลาง — ขอรหัสจับคู่จากผู้ดูแลส่วนกลาง (หน้า HQ › สาขา)</div>';
        Drawer.open({
            title: 'เชื่อมต่อส่วนกลาง (HQ)', width: '500px',
            contentHtml: status + `
                <div class="ds-section-label">${s.paired ? 'จับคู่ใหม่' : 'จับคู่'}</div>
                <div class="sip-field"><label class="sip-label" for="hqUrl">ที่อยู่ส่วนกลาง</label>
                    <input class="sip-input" id="hqUrl" value="${e(s.hqUrl || '')}" placeholder="https://hq.example.com"></div>
                <div class="sip-field"><label class="sip-label" for="hqCode">รหัสจับคู่ 8 ตัว</label>
                    <input class="sip-input" id="hqCode" maxlength="8" autocomplete="off"
                           oninput="this.value=this.value.toUpperCase().replace(/[^A-Z0-9]/g,'')"></div>
                <div class="ds-note">การขายในร้านไม่ต้องพึ่งส่วนกลาง — เน็ตหลุดข้อมูลจะกองไว้แล้วส่งตามเอง</div>`,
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
            Drawer.close();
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
        try { const r = await CFApi.post('/api/sync/resync', {}); showToast(`ใส่คิวส่ง ${CFApp.int(r.queued)} แถวแล้ว`, 'success'); Drawer.close(); }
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

        Drawer.open({
            title: 'อุปกรณ์ในเครือข่าย',
            width: '780px',
            contentHtml: `
                <div class="sip-banner sip-banner-info" style="margin-bottom:12px">
                    <i data-lucide="info" class="icon-sm"></i>
                    อุปกรณ์ส่งสัญญาณทุก 10–30 วินาที · ไม่ได้ยินเกิน 60 วินาทีถือว่าออฟไลน์
                </div>
                <div class="table-responsive">
                    <table class="data-table compact">
                        <thead><tr><th>อุปกรณ์</th><th>สถานี</th><th>ล่าสุด</th><th>สถานะ</th><th></th></tr></thead>
                        <tbody>${rows}</tbody>
                    </table>
                </div>`,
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

    /* ══════════════════════════════════════════════════════
       DRAWER — ตั้งค่าเครื่องคีออสก์
       ══════════════════════════════════════════════════════ */
    openKioskSettings() {
        this._kd = Object.assign({}, CF_KIOSK_DEFAULTS, CFStore.settings());
        this._kd0 = Object.assign({}, this._kd);     // ค่าตอนเปิด — ใช้หาว่าผู้ใช้เปลี่ยนอะไรจริง
        Drawer.open({
            title: 'ตั้งค่าเครื่องคีออสก์',
            width: CFApp.DRAWER_W,
            contentHtml: this.kioskSettingsHtml(),
            footerHtml: `
                <button class="btn btn-outline" onclick="Drawer.close()">ยกเลิก</button>
                <button class="btn btn-primary" onclick="DashPage.saveKioskSettings()">
                    <i data-lucide="save" class="icon-sm"></i> บันทึก
                </button>`,
            onOpen: () => {
                refreshIcons(); CFApp.applyRoleGate();
                // ช่องของคีย์ที่ส่วนกลางล็อก — ปิดไว้ให้เห็นค่าแต่แก้ไม่ได้
                this.lockedKeys().forEach((k) => {
                    ['kn-', 'kt-', 'ks-'].forEach((pre) => {
                        const el = document.getElementById(pre + k);
                        if (!el) return;
                        if (el.matches('input,select,textarea')) { el.disabled = true; el.title = 'ส่วนกลางล็อกไว้'; }
                        else el.querySelectorAll('button').forEach((b) => { b.disabled = true; b.title = 'ส่วนกลางล็อกไว้'; });
                    });
                    const url = k === 'publicBaseUrl' && document.getElementById('kBaseUrl');
                    if (url) { url.disabled = true; url.title = 'ส่วนกลางล็อกไว้'; }
                });
            },
        });
    },

    /** คีย์ที่ส่วนกลางล็อกไว้ (มีเฉพาะโหมด api — โหมดเดโมไม่มี HQ) */
    lockedKeys() {
        const meta = (CFStore.db && CFStore.db.settingsMeta) || {};
        return Object.keys(meta).filter((k) => meta[k] && meta[k].locked);
    },

    /**
     * จัดแบบ cafeflow (21/10/2569) — การ์ดแบบหน้าตั้งค่ามือถือ: ชื่อ + คำอธิบายสั้นซ้าย · ปุ่มกล่องขวา · เวลาเป็นแถวเล็ก 2 คอลัมน์
     * id เหมือนเดิมทุกตัว (save อ่านจาก kn-/kt-/ks-) · พร้อมเพย์ย้ายไป "ข้อมูลร้าน" แล้ว
     */
    kioskSettingsHtml() {
        const d = this._kd;
        const e = CFApp.esc;
        const locked = this.lockedKeys().filter((k) => /^kiosk|^qrTimeout|^slipMode|^tableTag|^tableQr|^allowTableQr|^autoPrintVisitQr|^publicBaseUrl|^pay|^staticQr|^voice|^defaultLang/.test(k));
        const lockNote = locked.length ? `
            <div class="ds-note" style="margin-bottom:12px;display:flex;gap:8px;align-items:flex-start">
                <i data-lucide="lock" class="icon-sm"></i>
                <span>ส่วนกลางล็อกค่าเหล่านี้ไว้ แก้ที่สาขาไม่ได้: ${locked.map((k) =>
                    e((RFSettings.DEFS[k] || {}).label || k)).join(' · ')}</span>
            </div>` : '';
        const row = (title, desc, ctl, stack) => `
            <div class="cf-set-row ${stack ? 'is-stack' : ''}">
                <div class="cf-set-text"><div class="cf-set-title">${title}</div>${desc ? `<div class="cf-set-desc">${desc}</div>` : ''}</div>
                <div class="cf-set-ctl">${ctl}</div>
            </div>`;
        const tg = (key, title, desc) => row(title, desc, `
            <div class="cf-boxsel" id="kt-${key}" role="group" aria-label="${e(title)}">
                <button type="button" class="ds-seg ${d[key] !== false ? 'active' : ''}" onclick="DashPage.kSet('${key}', true)">เปิด</button>
                <button type="button" class="ds-seg ${d[key] === false ? 'active' : ''}" onclick="DashPage.kSet('${key}', false)">ปิด</button>
            </div>`);
        const num = (key, title) => `
            <label class="cf-set-row cf-set-num">
                <span class="cf-set-title">${title}</span>
                <span class="cf-sec"><input class="sip-input" id="kn-${key}" type="number" min="${key === 'voiceVolume' ? 0 : 5}" step="${key === 'voiceVolume' ? 5 : 5}" value="${d[key]}"> ${key === 'voiceVolume' ? '%' : 'วิ'}</span>
            </label>`;
        const seg = (id, items) => `<div class="cf-boxsel" id="${id}">${items.join('')}</div>`;
        const oneOf = (key, title, desc, opts) => row(title, desc, seg('ks-' + key, opts.map(([v, l]) =>
            `<button type="button" class="ds-seg ${d[key] === v ? 'active' : ''}" data-v="${v}" onclick="DashPage.kSeg('${key}','${v}')">${l}</button>`)));
        const card = (head, body, sub) => `<div class="cf-set-card"><div class="cf-set-head">${head}${sub ? `<small>${sub}</small>` : ''}</div>${body}</div>`;

        return lockNote +
            card('จอ',
                row('แนวการติดตั้ง', 'ส่วนใหญ่ติดแนวตั้ง · แนวนอนเหมาะกับจอบนเคาน์เตอร์', seg('kOri', [
                    `<button type="button" class="ds-seg ${d.kioskOrientation !== 'LANDSCAPE' ? 'active' : ''}" onclick="DashPage.kOri('PORTRAIT')">แนวตั้ง 9:16</button>`,
                    `<button type="button" class="ds-seg ${d.kioskOrientation === 'LANDSCAPE' ? 'active' : ''}" onclick="DashPage.kOri('LANDSCAPE')">แนวนอน 16:9</button>`])) +
                row('ขนาดจอ', 'จอเล็กตัวอักษรใหญ่ขึ้น ให้กดและอ่านสบายจากระยะยืน (Full HD ทุกขนาด)', seg('kSize',
                    CF_KIOSK_SIZES.map((z) => `<button type="button" class="ds-seg ${Math.abs((d.kioskScale || 1) - z.scale) < 0.02 ? 'active' : ''}"
                        onclick="DashPage.kScale(${z.scale})">${z.in}</button>`))) +
                tg('kioskFrame', 'กรอบจำลองบนจอคอมพิวเตอร์', 'ปิดเมื่อใช้กับจอคีออสก์จริงที่หมุนแนวตั้งแล้ว')) +

            card('ลูกค้า',
                row('รูปแบบการรับสินค้า', 'เลือกแบบเดียว = คีออสก์ข้ามหน้าคำถาม ไปที่เมนูเลย', seg('kDine',
                    CF_DINING_MODES.map((m) => `<button type="button" class="ds-seg ${CF_DINING_MODE(d) === m.v ? 'active' : ''}"
                        onclick="DashPage.kDine('${m.v}')">${m.label}</button>`))) +
                row('ถามว่านั่งที่ไหน (ทานที่ร้าน)', 'จ่ายก่อนแล้วนั่งรอ: กรอกเลขโต๊ะ/ป้ายก่อนชำระ เลขขึ้นบนสลิปครัวและจอครัว', seg('kTag',
                    this.TAG_MODES.map((m) => `<button type="button" class="ds-seg ${(d.tableTagMode || 'OFF') === m.v ? 'active' : ''}"
                        onclick="DashPage.kTag('${m.v}')">${m.label}</button>`))) +
                tg('kioskUpsell', 'แนะนำเมนูเพิ่มก่อนชำระเงิน', 'ขึ้นครั้งเดียวต่อออเดอร์') +
                tg('kioskImages', 'แสดงรูปภาพสินค้า')) +

            card('ภาษาและเสียง',
                oneOf('defaultLang', 'ภาษาเริ่มต้นบนจอลูกค้า', 'ลูกค้ากดปุ่ม English / ภาษาไทย ที่มุมจอเปลี่ยนเองได้ · กลับเป็นค่านี้เมื่อเริ่มลูกค้าคนใหม่', [['th', 'ไทย'], ['en', 'English']]) +
                tg('voiceEnabled', 'เสียงบอกขั้นตอน', 'บทพูดและชื่อไฟล์เสียงอยู่ใน docs/VOICE_SCRIPT.md') +
                tg('voiceFollowLang', 'เสียงพูดตามภาษาที่ลูกค้าเลือก', 'ปิด = พูดภาษาเริ่มต้นเสมอ') +
                tg('voiceTts', 'ยังไม่มีไฟล์เสียง: ใช้เสียงสังเคราะห์ของเครื่อง') +
                tg('voiceInterrupt', 'กันเสียงซ้อน', 'เสียงใหม่ตัดเสียงเก่าทันที · ปิด = รอเสียงเก่าจบก่อน') +
                oneOf('voiceCallLangs', 'ภาษาเรียกคิวบนจอแสดงคิว', '', [['TH', 'ไทย'], ['TH_EN', 'ไทย + อังกฤษ'], ['EN', 'English']]) +
                `<div class="cf-set-grid">${num('voiceVolume', 'ระดับเสียง')}</div>`) +

            card('ใบ QR ของลูกค้า (โหมดเปิดโต๊ะ)',
                tg('autoPrintVisitQr', 'พิมพ์ใบ QR ให้ลูกค้าเองตอนเปิดโต๊ะ', 'ใบละการเข้าร้านหนึ่งครั้ง ลูกค้าสแกนดูบิล/เรียกเก็บเงิน และยื่นที่แคชเชียร์เพื่อปิดบิล') +
                tg('allowTableQr', 'ให้ลูกค้าสั่งเพิ่มผ่านใบ QR', 'ปิดไว้ = ใบ QR ใช้ดูบิลและเรียกเก็บเงินอย่างเดียว') +
                tg('tableQrViaCloud', 'ใบ QR เปิดผ่านคลาวด์ส่วนกลาง', 'มือถือไม่ต้องต่อ Wi-Fi ร้าน · ต้องเชื่อมต่อส่วนกลางก่อน · เน็ตร้านหลุดแล้วลูกค้าที่ไม่ได้ต่อ Wi-Fi ร้านจะเปิดไม่ได้ชั่วคราว') +
                row('ที่อยู่สำหรับลิงก์ใน QR (ถ้ามี)', 'มือถือลูกค้าต้องเข้าถึงเครื่องแม่ข่ายของร้านได้ · เว้นว่าง = ใช้ที่อยู่ของเครื่องที่เปิดโต๊ะ',
                    `<input class="sip-input" id="kBaseUrl" placeholder="เช่น http://suki-pos.local:8080" value="${e(d.publicBaseUrl || '')}"
                        oninput="DashPage._kd.publicBaseUrl=this.value.trim()">`, true)) +

            card('ช่องทางชำระเงิน',
                tg('payBeamQr', 'QR พร้อมเพย์ผ่าน Beam', 'ระบบยืนยันเอง ไม่ต้องตรวจสลิป · ต้องตั้งบัญชี Beam ใน .env ของเครื่องแม่ข่าย — ดู docs/PAYMENTS-BEAM.md') +
                tg('payBoltCard', 'บัตร / e-wallet ที่เครื่อง Beam Bolt', 'ผูกเครื่อง Bolt กับคีออสก์/เคาน์เตอร์ที่หน้าอุปกรณ์') +
                tg('payStaticQr', 'QR พร้อมเพย์ของร้าน + ตรวจสลิป') +
                tg('staticQrOnlyWhenOffline', 'ใช้ QR ของร้านเฉพาะตอน Beam ใช้ไม่ได้', 'เช่นเน็ตหลุด') +
                tg('payCash', 'เงินสดที่เคาน์เตอร์') +
                row('ตรวจสลิปด้วยกล้องคีออสก์', '"ผ่านแล้วส่งครัวเลย" ใช้เมื่อมั่นใจความแม่นแล้ว — สลิปที่ไม่ผ่านกฎยังส่งให้แคชเชียร์ตรวจเสมอ', seg('kSlip',
                    CF_SLIP_MODES.map((m) => `<button type="button" class="ds-seg ${CF_SLIP_MODE(d) === m.v ? 'active' : ''}"
                        onclick="DashPage.kSlip('${m.v}')">${m.label}</button>`))) +
                row('QR รับเงิน', 'พร้อมเพย์ของร้าน ตั้งที่ข้อมูลร้าน',
                    `<button type="button" class="btn btn-outline btn-sm"
                        onclick="Drawer.close();setTimeout(()=>DashPage.openShop(),200)">ไปที่ข้อมูลร้าน <i data-lucide="chevron-right" class="icon-sm"></i></button>`)) +

            card('เวลาแต่ละหน้า',
                `<div class="cf-set-grid">
                    ${num('kioskIdleSec', 'กลับหน้าแรกเมื่อไม่มีคนใช้')}
                    ${num('kioskDoneSec', 'ปิดหน้าสรุปออเดอร์')}
                    ${num('qrTimeoutSec', 'สแกน QR จ่ายเงิน')}
                    ${num('kioskOfflineWaitSec', 'เน็ตหลุดตอนกดชำระ: รอส่งนานสุด')}
                </div>`, 'ไม่มีใครแตะจอจนหมดเวลา → กลับหน้าแรก') +

            `<div class="ds-note">บันทึกแล้วคีออสก์ที่เปิดอยู่ปรับตามเองในไม่กี่วินาที ไม่ต้องรีเฟรช</div>`;
    },

    /** เปิด/ปิด — กล่องสองใบ */
    kSet(key, on) {
        this._kd[key] = on;
        document.querySelectorAll('#kt-' + key + ' .ds-seg').forEach((b, i) => b.classList.toggle('active', (i === 0) === on));
    },

    kSeg(key, v) {
        this._kd[key] = v;
        document.querySelectorAll('#ks-' + key + ' .ds-seg').forEach((b) => b.classList.toggle('active', b.dataset.v === v));
    },
    kOri(v) {
        this._kd.kioskOrientation = v;
        document.querySelectorAll('#kOri .ds-seg').forEach((b, i) => {
            b.classList.toggle('active', ['PORTRAIT', 'LANDSCAPE'][i] === v);
        });
    },
    kScale(v) {
        this._kd.kioskScale = v;
        document.querySelectorAll('#kSize .ds-seg').forEach((b, i) => {
            b.classList.toggle('active', Math.abs(CF_KIOSK_SIZES[i].scale - v) < 0.02);
        });
    },
    kSlip(v) {
        this._kd.slipMode = v;
        document.querySelectorAll('#kSlip .ds-seg').forEach((b, i) => {
            b.classList.toggle('active', CF_SLIP_MODES[i].v === v);
        });
    },
    TAG_MODES: [
        { v: 'OFF',      label: 'ไม่ถาม (รับที่เคาน์เตอร์)' },
        { v: 'TABLE_NO', label: 'เลขโต๊ะ' },
        { v: 'TAG_NO',   label: 'เลขป้ายตั้งโต๊ะ' },
    ],
    kTag(v) {
        this._kd.tableTagMode = v;
        document.querySelectorAll('#kTag .ds-seg').forEach((b, i) => {
            b.classList.toggle('active', this.TAG_MODES[i].v === v);
        });
    },

    kDine(v) {
        this._kd.kioskDiningMode = v;
        delete this._kd.kioskDiningStep;    // คีย์รุ่นก่อน ปล่อยค้างไว้จะขัดกับค่าใหม่
        document.querySelectorAll('#kDine .ds-seg').forEach((b, i) => {
            b.classList.toggle('active', CF_DINING_MODES[i].v === v);
        });
    },

    saveKioskSettings() {
        const d = this._kd;
        ['kioskIdleSec', 'kioskDoneSec', 'qrTimeoutSec', 'kioskOfflineWaitSec'].forEach((k) => {
            const el = document.getElementById('kn-' + k);
            if (el) { const n = parseInt(el.value, 10); if (!isNaN(n) && n > 0) d[k] = n; }
        });
        const vol = document.getElementById('kn-voiceVolume');
        if (vol) { const n = parseInt(vol.value, 10); if (!isNaN(n)) d.voiceVolume = Math.max(0, Math.min(100, n)); }
        // ฐานข้อมูลที่เปิดค้างมาจากรุ่นก่อนอาจมี kioskDiningStep อยู่ — ลบทิ้งทั้งสองที่
        // ไม่งั้นค่าเก่ายังนั่งอยู่ในฐานข้อมูลและไปโผล่ในตัวแปลงค่าเวลาคีย์ใหม่หาย
        d.kioskDiningMode = CF_DINING_MODE(d);
        delete d.kioskDiningStep;

        const pp = document.getElementById('kPromptpay');
        if (pp) {
            const v = pp.value.replace(/[^0-9]/g, '');
            if (v && v.length !== 10 && v.length !== 13) {
                showToast('พร้อมเพย์ต้องเป็นเบอร์โทร 10 หลัก หรือเลขผู้เสียภาษี 13 หลัก', 'error', 4000);
                pp.focus();
                return;
            }
            d.promptpayId = v;
        }

        if (CFStore.mode === 'api') {
            // ส่งเฉพาะคีย์ของคีออสก์ ไม่เหวี่ยง settings ทั้งก้อนกลับไป
            // ไม่งั้นค่าที่คนอื่นเพิ่งแก้จากอีกเครื่องจะถูกทับด้วยค่าเก่าที่เราโหลดมาตอนเปิด drawer
            const keys = Object.keys(CF_KIOSK_DEFAULTS)
                .concat(['kioskDiningMode', 'tableTagMode', 'qrTimeoutSec', 'promptpayId', 'slipMode',
                         'autoPrintVisitQr', 'allowTableQr', 'publicBaseUrl', 'tableQrViaCloud',
                         'payBeamQr', 'payBoltCard', 'payStaticQr', 'staticQrOnlyWhenOffline', 'payCash',
                         'defaultLang', 'voiceEnabled', 'voiceVolume', 'voiceFollowLang', 'voiceTts',
                         'voiceInterrupt', 'voiceCallLangs']);
            const locked = new Set(this.lockedKeys());
            const patch = {};
            // ส่งเฉพาะคีย์ที่เปลี่ยนจริง — ถ้าส่งทั้งฟอร์ม ค่าที่ไม่ได้แตะจะถูกตรึงไว้ที่ชั้นสาขา
            // แล้ววันที่ส่วนกลางเปลี่ยนค่าเริ่มต้น สาขานี้จะไม่ได้ค่าใหม่โดยไม่มีใครรู้ตัว
            const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
            keys.forEach((k) => {
                if (d[k] !== undefined && !locked.has(k) && !same(d[k], this._kd0[k])) patch[k] = d[k];
            });
            if (!Object.keys(patch).length) { Drawer.close(); showToast('ไม่มีอะไรเปลี่ยน', 'info'); return; }
            CFStore.cmd('patch', '/api/settings', patch)
                .then(() => {
                    Drawer.close();
                    showToast('บันทึกการตั้งค่าคีออสก์แล้ว', 'success');
                })
                .catch((err) => showToast(err.message || 'บันทึกไม่สำเร็จ', 'error', 4000));
            return;
        }

        CFStore.mutate((db) => {
            Object.assign(db.settings, d);
            delete db.settings.kioskDiningStep;
        }, 'settings:kiosk');
        Drawer.close();
        showToast('บันทึกการตั้งค่าคีออสก์แล้ว', 'success');
    },

    /* ══════════════════════════════════════════════════════
       DRAWER — ผู้ใช้และสิทธิ์ (§29)
       ══════════════════════════════════════════════════════ */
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

        Drawer.open({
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

    /* ══════════════════════════════════════════════════════
       ตั้งค่าจอแสดงคิว — ใช้ร่วมทุกจอคิวของสาขา (ไม่ได้แยกต่อเครื่อง)
       ══════════════════════════════════════════════════════ */
    openDisplaySettings() {
        const D = RFSettings.defaults();
        const s = CFStore.settings();
        const keys = ['displayTheme', 'displayHighlights', 'displayHighlightSec', 'displaySound', 'displayTicker'];
        this._dd = {}; keys.forEach((k) => { this._dd[k] = s[k] !== undefined ? s[k] : D[k]; });
        this._dd0 = Object.assign({}, this._dd);
        const d = this._dd;
        const e = CFApp.esc;
        Drawer.open({
            title: 'ตั้งค่าจอแสดงคิว',
            width: CFApp.DRAWER_W,
            contentHtml: CFApp.card('หน้าตา',
                    CFApp.row('โทนสีจอ', 'พื้นเข้มอ่านง่ายจากไกล ไม่แสบตาในร้านไฟสลัว · พื้นสว่างเหมาะกับร้านที่สว่าง',
                        CFApp.boxSel('dTheme', [['light', 'พื้นสว่าง'], ['dark', 'พื้นเข้ม']],
                            d.displayTheme === 'dark' ? 'dark' : 'light', 'DashPage.dTheme($)')), { flush: true }) +
                CFApp.card('เมนูแนะนำ',
                    CFApp.row('แสดงเมนูแนะนำด้านขวาของจอ', 'ปิดแล้วคิวเต็มจอ เลขคิวใหญ่ขึ้น — เหมาะช่วงคนเยอะ',
                        CFApp.onOff('dt-displayHighlights', d.displayHighlights !== false, "DashPage.dSet('displayHighlights', $)")) +
                    `<label class="cf-set-row cf-set-num">
                        <span class="cf-set-title">สลับเมนูทุก</span>
                        <span class="cf-sec"><input class="sip-input" id="dHiSec" type="number" min="3" max="60" step="1"
                               value="${Number(d.displayHighlightSec) || 7}"> วิ</span>
                    </label>`, { flush: true }) +
                CFApp.card('เสียง',
                    CFApp.row('เสียงเรียกคิวเมื่อคิวพร้อมรับ', 'ทีวีต้องกด "เปิดเสียงเรียกคิว" บนจอหนึ่งครั้งตอนติดตั้ง (เบราว์เซอร์บังคับ)',
                        CFApp.onOff('dt-displaySound', d.displaySound !== false, "DashPage.dSet('displaySound', $)")), { flush: true }) +
                CFApp.card('ข้อความประกาศ', `
                    <div class="sip-field">
                        <label class="sip-label" for="dTicker">ข้อความวิ่งด้านล่างจอ</label>
                        <input class="sip-input" id="dTicker" maxlength="200"
                               placeholder="เช่น Wi-Fi: SukiChangPhueak · ว่างไว้ = ไม่แสดง" value="${e(d.displayTicker || '')}">
                        <div class="ds-note">วิ่งจากขวาไปซ้ายตลอด · ไม่เกิน 200 ตัวอักษร</div>
                    </div>`) +
                '<div class="ds-note">ใช้กับจอแสดงคิวทุกจอของสาขา · บันทึกแล้วทีวีเปลี่ยนเองภายในไม่กี่วินาที ไม่ต้องรีเฟรช</div>',
            footerHtml: `
                <button class="btn btn-outline" onclick="Drawer.close()">ยกเลิก</button>
                <button class="btn btn-primary" onclick="DashPage.saveDisplaySettings()">
                    <i data-lucide="save" class="icon-sm"></i> บันทึก</button>`,
            onOpen: () => refreshIcons(),
        });
    },
    dTheme(v) { this._dd.displayTheme = v; CFApp.markBox('dTheme', v); },
    /** ตั้งค่า (ไม่ใช่สลับ) — กดกล่องที่เลือกอยู่แล้วซ้ำต้องไม่เปลี่ยนค่า */
    dSet(key, on) { this._dd[key] = on; CFApp.markBox('dt-' + key, on); },
    saveDisplaySettings() {
        const d = this._dd;
        const sec = parseInt((document.getElementById('dHiSec') || {}).value, 10);
        if (!(sec >= 3 && sec <= 60)) { showToast('เวลาสลับเมนูแนะนำต้องเป็น 3–60 วินาที', 'error'); return; }
        d.displayHighlightSec = sec;
        d.displayTicker = ((document.getElementById('dTicker') || {}).value || '').trim();
        // ส่งเฉพาะที่เปลี่ยนจริง — ส่งทั้งฟอร์มจะตรึงค่าไว้ที่ชั้นสาขาโดยไม่ตั้งใจ
        const patch = {};
        Object.keys(d).forEach((k) => { if (JSON.stringify(d[k]) !== JSON.stringify(this._dd0[k])) patch[k] = d[k]; });
        if (!Object.keys(patch).length) { Drawer.close(); showToast('ไม่มีอะไรเปลี่ยน', 'info'); return; }
        CFStore.cmd('patch', '/api/settings', patch)
            .then(() => { Drawer.close(); showToast('บันทึกการตั้งค่าจอแสดงคิวแล้ว', 'success'); })
            .catch((err) => showToast(err.message || 'บันทึกไม่สำเร็จ', 'error', 4000));
    },

    /* ══════════════════════════════════════════════════════
       ตั้งค่าเมนู — แสดง/ซ่อน · จัดลำดับ (แอดมินคนเดียว)
       ══════════════════════════════════════════════════════ */
    openMenuSettings() {
        if (CFAuth.getRole() !== 'ADMIN') { showToast('ตั้งค่าเมนูได้เฉพาะผู้ดูแลระบบ', 'error'); return; }
        // draft แยกจากค่าที่บันทึก — กดยกเลิกแล้วไม่มีอะไรเปลี่ยน
        this._md = {};
        Object.keys(CFMenuLayout.LISTS).forEach((l) => {
            this._md[l] = CFMenuLayout.resolve(l).map(({ key, hidden }) => ({ key, hidden }));
        });
        Drawer.open({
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
            CFApp.card('แถบเมนูบน', list('nav'), { hint: 'กดค้างแล้วลากเพื่อเรียงลำดับ · เมนู ⚙ และชื่อบัญชีอยู่ขวาเสมอ ซ่อนไม่ได้' }) +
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
            Drawer.close();
            showToast('บันทึกการตั้งค่าเมนูแล้ว', 'success');
        } catch (err) {
            showToast(err.message || 'บันทึกไม่สำเร็จ', 'error', 4000);
        }
    },

    /* ══════════════════════════════════════════════════════
       ข้อมูลร้าน — พิมพ์บนใบเสร็จและใช้สร้าง QR รับเงิน
       ══════════════════════════════════════════════════════ */
    shopVat(on) { this._shopVat = on; CFApp.markBox('shVat', on); },

    openShop() {
        const s = CFStore.settings();
        this._shop0 = { shopName: s.shopName || '', shopPhone: s.shopPhone || '', address: s.address || '', taxId: s.taxId || '',
                        promptpayId: s.promptpayId || '', receiptFooter: s.receiptFooter || '',
                        shopAccountName: s.shopAccountName || '', shopAccountNos: s.shopAccountNos || '',
                        vatRegistered: !!s.vatRegistered };
        this._shopVat = !!s.vatRegistered;
        const e = CFApp.esc;
        const meta = (CFStore.db && CFStore.db.settingsMeta) || {};
        const lock = (k) => (meta[k] && meta[k].locked ? 'disabled title="ส่วนกลางล็อกไว้"' : '');
        const field = (id, label, value, extra) => `
            <div class="sip-field">
                <label class="sip-label" for="${id}">${label}</label>
                <input class="sip-input" id="${id}" value="${e(value || '')}" ${extra || ''}>
            </div>`;
        Drawer.open({
            title: 'ข้อมูลร้าน',
            width: CFApp.DRAWER_W,
            onOpen: () => refreshIcons(),
            contentHtml: CFApp.card('ร้านและใบเสร็จ', `
                ${field('shName', 'ชื่อร้าน', s.shopName)}
                <div class="form-row">
                    ${field('shPhone', 'เบอร์โทรร้าน', s.shopPhone, 'inputmode="tel" maxlength="40" placeholder="076-123-456 (ไม่มีเว้นว่าง)" ' + lock('shopPhone'))}
                    ${field('shTax', 'เลขผู้เสียภาษี (13 หลัก)', s.taxId, 'inputmode="numeric" placeholder="ไม่มีเว้นว่าง"')}
                </div>
                <div class="form-row">
                    <div class="sip-field">
                        <label class="sip-label" for="shAddr">ที่อยู่</label>
                        <textarea class="sip-textarea" id="shAddr" rows="3">${e(s.address || '')}</textarea>
                    </div>
                    <div class="sip-field">
                        <label class="sip-label" for="shFooter">ข้อความท้ายใบเสร็จ (≤ 4 บรรทัด)</label>
                        <textarea class="sip-textarea" id="shFooter" rows="3" maxlength="200" ${lock('receiptFooter')}
                                  placeholder="Wi-Fi: SukiChangPhueak รหัส 12345678">${e(s.receiptFooter || '')}</textarea>
                    </div>
                </div>
                <div class="sip-field">
                    <label class="sip-label">จดภาษีมูลค่าเพิ่ม (VAT)</label>
                    ${CFApp.onOff('shVat', !!s.vatRegistered, 'DashPage.shopVat($)', { labels: ['จด', 'ไม่จด'] })}
                    <div class="ds-note">เลือก "จด" แล้วใบเสร็จเป็นใบกำกับภาษีอย่างย่อ แยกยอดภาษีให้ (ราคาในเมนูรวมภาษีแล้ว)</div>
                </div>`, { hint: 'ชื่อร้าน เบอร์โทร ที่อยู่ และเลขผู้เสียภาษีพิมพ์บนหัวใบเสร็จ · ใบเสร็จเป็นภาษาไทยเสมอ' }) +
                CFApp.card('การรับเงิน', `
                <div class="sip-field">
                    <label class="sip-label" for="shPromptpay">พร้อมเพย์ของร้าน</label>
                    <input class="sip-input" id="shPromptpay" inputmode="numeric" placeholder="เช่น 0812345678"
                           value="${e(s.promptpayId || '')}">
                    <div class="ds-note">เบอร์โทร 10 หลัก · เลขบัตร 13 หลัก · e-wallet 15 หลัก —
                        <b>ตรวจให้ดี ผิดหนึ่งตัวเงินลูกค้าเข้าบัญชีคนอื่น</b></div>
                </div>
                <div class="form-row">
                    ${field('shAccName', 'ชื่อบัญชีผู้รับเงิน (ตามสลิป)', s.shopAccountName, 'maxlength="100" placeholder="ชื่อร้าน หรือชื่อเจ้าของบัญชี" ' + lock('shopAccountName'))}
                    ${field('shAccNos', 'เลขบัญชีรับเงิน (หลายบัญชีคั่นด้วย ,)', s.shopAccountNos, 'maxlength="200" inputmode="numeric" ' + lock('shopAccountNos'))}
                </div>
                <div class="ds-note">ใช้ตรวจว่าสลิปโอนเข้าบัญชีร้านจริง — พร้อมเพย์ข้างบนนับให้อยู่แล้ว</div>`,
                { hint: 'คีออสก์สร้าง QR พร้อมเพย์ใส่ยอดของแต่ละบิลให้ลูกค้าสแกนจ่าย' }),
            footerHtml: `
                <button class="btn btn-outline" onclick="Drawer.close()">ยกเลิก</button>
                <button class="btn btn-primary" onclick="DashPage.saveShop()">
                    <i data-lucide="save" class="icon-sm"></i> บันทึก</button>`,
        });
    },

    async saveShop() {
        const v = (id) => { const el = document.getElementById(id); return el ? (el.value || '').trim() : ''; };
        const digits = (x) => x.replace(/[^0-9]/g, '');
        const now = { shopName: v('shName'), shopPhone: v('shPhone'), address: v('shAddr'), taxId: digits(v('shTax')),
                      promptpayId: digits(v('shPromptpay')), receiptFooter: v('shFooter'),
                      shopAccountName: v('shAccName'), shopAccountNos: v('shAccNos'), vatRegistered: this._shopVat };
        if (!now.shopName) { showToast('ต้องใส่ชื่อร้าน', 'error'); return; }
        if (now.taxId && now.taxId.length !== 13) { showToast('เลขผู้เสียภาษีต้องมี 13 หลัก', 'error'); return; }
        if (now.vatRegistered && !now.taxId) { showToast('ร้านจด VAT ต้องใส่เลขผู้เสียภาษี', 'error'); return; }
        if (now.promptpayId && ![10, 13, 15].includes(now.promptpayId.length)) {
            showToast('พร้อมเพย์ต้องเป็นเบอร์โทร 10 หลัก เลข 13 หลัก หรือ e-wallet 15 หลัก', 'error'); return;
        }
        // ส่งเฉพาะที่เปลี่ยนจริง — ส่งทั้งฟอร์มจะตรึงค่าไว้ที่ชั้นสาขาโดยไม่ตั้งใจ
        const patch = {};
        Object.keys(now).forEach((k) => { if (now[k] !== this._shop0[k]) patch[k] = now[k]; });
        if (!Object.keys(patch).length) { Drawer.close(); showToast('ไม่มีอะไรเปลี่ยน', 'info'); return; }
        try {
            await CFStore.cmd('patch', '/api/settings', patch);
            Drawer.close();
            showToast('บันทึกข้อมูลร้านแล้ว', 'success');
        } catch (err) {
            showToast(err.message || 'บันทึกไม่สำเร็จ', 'error', 4000);
        }
    },

    boot() {
        CFApp.boot({ page: 'dashboard' });
        this.render();
        CFStore.subscribe(() => this.render());
        this.loadAux();
        setInterval(() => this.loadAux(), 60000);

        // เปิด sub-view จาก query param ของเมนูตั้งค่า
        const q = new URLSearchParams(location.search);
        if (q.get('devices') === '1') setTimeout(() => this.openDevices(), 250);
        if (q.get('printers') === '1') setTimeout(() => this.openPrinters(), 250);
        if (q.get('users') === '1')   setTimeout(() => this.openUsers(), 250);
        if (q.get('kiosk') === '1')   setTimeout(() => this.openKioskSettings(), 250);
        if (q.get('shop') === '1')    setTimeout(() => this.openShop(), 250);
        if (q.get('display') === '1') setTimeout(() => this.openDisplaySettings(), 250);
        if (q.get('menus') === '1')   setTimeout(() => this.openMenuSettings(), 250);
        if (q.get('hq') === '1')      setTimeout(() => this.openHqLink(), 250);
    },
};

window.DashPage = DashPage;
CFBoot.ready(() => DashPage.boot());
