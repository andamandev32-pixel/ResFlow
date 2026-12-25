/**
 * ResFlow — แจ้งเตือนหน้าพนักงาน (เสียง · ป้าย · ตัวเลขบนแท็บเบราว์เซอร์)
 * ══════════════════════════════════════════════════════════════════
 * ยกจาก cf-alerts.js ของ cafeflow แล้วปรับให้เข้ากับ ResFlow (บิลเปิดโต๊ะ · ครัวเป็นรอบ · รอบขายข้ามวัน)
 * เตือนเฉพาะเรื่องที่ต้องมีคนลุกไปทำ
 *
 *   ทุกหน้าที่รับเงินได้   ลูกค้าเรียกพนักงาน (การ์ดแดงมุมขวาบนค้างจนรับทราบ + เสียงซ้ำทุก 45 วิ)
 *                          รอบขายเปิดค้างข้ามวัน (เตือนครั้งเดียวต่อการเปิดหน้า)
 *   แคชเชียร์ · โต๊ะ · POS  รอจ่ายเงินสด · ส่งสลิปแล้ว/QR หมดเวลา · โต๊ะขอเช็คบิล
 *                          สลิปไม่ตรง · จ่ายไม่สำเร็จ · เครื่องพิมพ์พิมพ์ไม่ออก
 *   ครัว (KDS)             ตั๋วใหม่เข้าครัว (บิล × รอบ) — เสียงกริ่ง
 *
 * เสียงสร้างด้วย Web Audio ไม่มีไฟล์ · เบราว์เซอร์ต้องมีการแตะหน้าหนึ่งครั้งก่อนถึงจะดัง
 * เปิด/ปิดเสียงจำต่อเครื่อง (localStorage 'resflow.sound') — ปุ่มกระดิ่งอยู่บนแถบเมนูก่อนนาฬิกา
 * รอบแรกของทุกตัวเป็นแค่ฐาน ไม่ดังของที่ค้างอยู่ก่อนเปิดหน้า
 */
const RFAlerts = {
    ctx: null,
    unseen: 0,
    baseTitle: document.title,
    /** สถานะที่ "ลูกค้ายังรอคนมาดู" — ออเดอร์ที่พ้นขั้นนี้แล้วไม่ต้องเตือน (เช่นรับเงินไปแล้ว) */
    WAITING: ['WAITING_CASH', 'WAITING_PAYMENT', 'PAYMENT_TIMEOUT', 'PAYMENT_REVIEW', 'PAYMENT_FAILED', 'BILL_REQUESTED'],

    get muted() {
        try { return localStorage.getItem('resflow.sound') === 'off'; } catch (e) { return false; }
    },
    set muted(v) {
        try { localStorage.setItem('resflow.sound', v ? 'off' : 'on'); } catch (e) { /* โหมดส่วนตัว */ }
    },

    /* ── เสียง ─────────────────────────────────────────── */
    audio() {
        if (!this.ctx) {
            const AC = window.AudioContext || window.webkitAudioContext;
            if (!AC) return null;
            this.ctx = new AC();
        }
        return this.ctx;
    },

    tone(freq, start, dur, { type = 'sine', gain = 0.25, decay = false } = {}) {
        const ctx = this.ctx;
        const o = ctx.createOscillator(), g = ctx.createGain();
        o.type = type; o.frequency.value = freq;
        const t = ctx.currentTime + start;
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(gain, t + 0.01);
        g.gain.exponentialRampToValueAtTime(0.0001, t + dur * (decay ? 1 : 0.9));
        o.connect(g).connect(ctx.destination);
        o.start(t); o.stop(t + dur + 0.05);
    },

    /** kind: 'urgent' สามจังหวะสองรอบ · 'bell' กริ่งครัว · 'chime' ติ๊งต่องสั้น */
    play(kind) {
        if (this.muted) return;
        const ctx = this.audio();
        if (!ctx || ctx.state !== 'running') return;
        if (kind === 'urgent') {
            [0, 0.2, 0.4, 0.9, 1.1, 1.3].forEach((s) => this.tone(1040, s, 0.13, { type: 'triangle', gain: 0.35 }));
        } else if (kind === 'bell') {
            [[1568, 0.3], [2349, 0.12], [3136, 0.08]].forEach(([f, g]) => this.tone(f, 0, 1.4, { gain: g, decay: true }));
        } else {
            this.tone(880, 0, 0.18, { gain: 0.22 });
            this.tone(1320, 0.16, 0.28, { gain: 0.22 });
        }
    },

    /* ── ปุ่มกระดิ่งบนแถบเมนู ──────────────────────────── */
    mountToggle() {
        const SVG = (inner) => '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" ' +
            'stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' + inner + '</svg>';
        const BELL = SVG('<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/>');
        const BELL_OFF = SVG('<path d="M8.7 3A6 6 0 0 1 18 8c0 2.2.3 4 .8 5.4"/><path d="M17 17H3s3-2 3-9c0-.7.1-1.3.3-1.9"/>' +
            '<path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/><path d="m2 2 20 20"/>');
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'cf-sound-toggle';
        const place = (tries) => {
            const host = document.querySelector('.mc-nav-right');
            if (host) { b.classList.add('in-nav'); host.insertBefore(b, host.firstChild); return; }
            if (tries > 0) { setTimeout(() => place(tries - 1), 200); return; }
            document.body.appendChild(b);
        };
        place(10);
        const paint = () => {
            const locked = !this.ctx || this.ctx.state !== 'running';
            b.classList.toggle('is-locked', locked && !this.muted);
            b.classList.toggle('is-off', this.muted);
            const off = this.muted || locked;
            const label = this.muted ? 'ปิดเสียงเตือนอยู่ — แตะเพื่อเปิด'
                : locked ? 'เสียงเตือนยังไม่ทำงาน — แตะที่ใดก็ได้บนหน้าเพื่อเปิด' : 'เสียงเตือนเปิดอยู่ — แตะเพื่อปิด';
            b.innerHTML = off ? BELL_OFF : BELL;
            b.title = label;
            b.setAttribute('aria-label', label);
        };
        const unlock = () => {
            const c = this.audio();
            if (c && c.state !== 'running') c.resume().then(paint).catch(() => {});
        };
        document.addEventListener('pointerdown', unlock, { capture: true });
        if (this.ctx) this.ctx.onstatechange = paint;
        b.onclick = (ev) => {
            ev.stopPropagation();
            const c = this.audio();
            if (c && c.state !== 'running') { c.resume().then(() => { paint(); this.play('chime'); }); return; }
            this.muted = !this.muted;
            paint();
            if (!this.muted) this.play('chime');
        };
        paint();
    },

    /* ── แจ้งเตือนหนึ่งเรื่อง ──────────────────────────── */
    notify(kind, text) {
        this.play(kind);
        if (window.showToast) showToast(text, kind === 'urgent' ? 'error' : 'info', kind === 'urgent' ? 8000 : 4000);
        this.markUnseen();
    },
    markUnseen() {
        if (document.hidden) { this.unseen++; document.title = '(' + this.unseen + ') ' + this.baseTitle; }
    },

    start(page) {
        this.baseTitle = document.title;
        document.addEventListener('visibilitychange', () => {
            if (!document.hidden) { this.unseen = 0; document.title = this.baseTitle; }
        });
        const c = this.audio();
        if (c && c.state !== 'running') c.resume().catch(() => {});
        this.mountToggle();
        if (page === 'kds') { this.watchKitchen(); return; }
        if (['cashier', 'tables', 'pos', 'orders'].includes(page)) { this.watchCashier(page); this.watchQrOrders(); }
        if (['cashier', 'tables'].includes(page)) this.watchServe();
        this.watchHelp();
        this.watchUnmatched();
        this.watchShift();
        this.watchNoShift(page);
    },

    /** เทียบสถานะออเดอร์กับรอบก่อน — รอบแรกเป็นฐาน ไม่เตือน */
    diffOrders(onChange) {
        let prev = null;
        const run = () => {
            const now = {};
            CFStore.all('orders').forEach((o) => { now[o.id] = o.status; });
            if (prev) CFStore.all('orders').forEach((o) => { if (prev[o.id] !== o.status) onChange(o, prev[o.id] || null); });
            prev = now;
        };
        run();
        CFStore.subscribe(run);
    },

    /* ── แคชเชียร์ / โต๊ะ / POS ────────────────────────── */
    watchCashier() {
        const money = (o) => CFApp.baht(o.total);
        const slipOf = (id) => CFStore.where('slips', (s) => s.orderId === id).slice(-1)[0] || null;
        const open = (o) => o.serviceMode === 'OPEN_TABLE';
        const where = (o) => (o.tableLabel ? 'โต๊ะ ' + o.tableLabel : o.orderNo);

        this.diffOrders((o) => {
            if (o.status === 'WAITING_CASH') {
                this.notify('chime', (open(o) ? where(o) + ' รอรับเงินสด ' : o.orderNo + ' รอจ่ายเงินสด ') + money(o));
            } else if (o.status === 'BILL_REQUESTED') {
                this.notify('chime', where(o) + ' ขอเช็คบิล ' + money(o));
            } else if (o.status === 'PAYMENT_REVIEW') {
                if (slipOf(o.id)) this.notify('chime', o.orderNo + ' ส่งสลิปแล้ว รอตรวจ ' + money(o));
                else if (!o.helpAt) this.notify('chime', o.orderNo + ' QR หมดเวลา รอตรวจ ' + money(o));
            } else if (o.status === 'PAYMENT_FAILED') {
                this.notify('urgent', o.orderNo + ' ชำระเงินไม่สำเร็จ ' + money(o));
            }
        });

        // ผลอ่านสลิปมาทีหลัง ~5 วิ — สลิปที่เพิ่งกลายเป็น "ไม่ตรง" ต้องดังเตือน
        let seenFail = null;
        const slips = () => {
            const fails = CFStore.all('slips').filter((s) => s.verdict === 'FAIL');
            if (seenFail) {
                fails.filter((s) => !seenFail.has(s.id)).forEach((s) => {
                    const o = CFStore.byId('orders', s.orderId);
                    this.notify('urgent', 'สลิปไม่ตรง' + (o ? ' · ' + o.orderNo : ''));
                });
            }
            seenFail = new Set(fails.map((s) => s.id));
        };
        slips();
        CFStore.subscribe(slips);

        // เครื่องพิมพ์พิมพ์ไม่ออก (กระดาษหมด/สายหลุด) — ถามคิวพิมพ์ทุก 20 วิ
        let seenJobs = null;
        const jobs = () => CFApi.get('/api/print/queue').then((r) => {
            const failed = r.failed || [];
            if (seenJobs) {
                failed.filter((j) => !seenJobs.has(String(j.id))).forEach((j) => {
                    const o = j.order_id ? CFStore.byId('orders', j.order_id) : null;
                    this.notify('urgent', 'เครื่องพิมพ์พิมพ์ไม่ออก' + (o ? ' · ' + o.orderNo : '') +
                        (j.last_error ? ' — ' + j.last_error : ''));
                });
            }
            seenJobs = new Set(failed.map((j) => String(j.id)));
        }).catch(() => {});
        jobs();
        setInterval(jobs, 20000);
    },

    /* ── บิลเปิดโต๊ะ: ครัวกดพร้อมเสิร์ฟ → บอกหน้าร้าน (แยกตามรอบและสถานี) ──
       บิลจ่ายก่อนไม่เตือน — มีจอคิวเรียกลูกค้าอยู่แล้ว */
    watchServe() {
        const DONE = ['COMPLETED', 'CANCELLED', 'VOIDED', 'REFUNDED'];
        const ready = () => {
            const m = new Map();
            CFStore.all('orders').forEach((o) => {
                if (o.serviceMode !== 'OPEN_TABLE' || DONE.includes(o.status)) return;
                (o.rounds || []).forEach((r) => Object.entries(r.stations || {}).forEach(([station, v]) => {
                    if (v === 'READY') m.set(o.id + '#' + r.roundNo + '@' + station, { o, r, station });
                }));
            });
            return m;
        };
        let seen = null;
        const run = () => {
            const now = ready();
            if (seen) {
                const fresh = [...now.keys()].filter((k) => !seen.has(k)).map((k) => now.get(k));
                fresh.forEach((x) => {
                    const table = String(x.o.tableLabel || x.o.orderNo).replace(/^โต๊ะ\s*/, '');
                    this.notify('bell', 'โต๊ะ ' + table + ' อาหารพร้อมเสิร์ฟ · รอบ ' + x.r.roundNo + ' · ' + CFApp.stationLabel(x.station));
                });
            }
            seen = new Set(now.keys());
        };
        run();
        CFStore.subscribe(run);
    },

    /* ── ครัว: ตั๋วใหม่ (บิล × รอบ) ─────────────────────── */
    watchKitchen() {
        const keys = () => {
            const m = new Map();
            Object.keys(typeof CF_STATIONS !== 'undefined' ? CF_STATIONS : {}).forEach((st) => {
                CFKpi.queueFor(st).forEach((t) => m.set(t.order.id + '#' + t.roundNo + '@' + st, t));
            });
            return m;
        };
        let seen = null;
        const run = () => {
            const now = keys();
            if (seen) {
                const fresh = [...now.keys()].filter((k) => !seen.has(k));
                if (fresh.length) {
                    const t = now.get(fresh[0]);
                    const n = new Set(fresh.map((k) => k.split('@')[0])).size;
                    const label = t.order.tableLabel ? 'โต๊ะ ' + t.order.tableLabel + ' รอบ ' + t.roundNo : t.order.orderNo;
                    this.notify('bell', 'ออเดอร์ใหม่ ' + label + (n > 1 ? ' และอีก ' + (n - 1) + ' ใบ' : ''));
                }
            }
            seen = new Set(now.keys());
        };
        run();
        CFStore.subscribe(run);
    },

    /* ── ลูกค้าสั่งเองผ่านใบ QR ─────────────────────────────
       เข้าครัวทันที (AUTO): ติ๊งสั้น + ข้อความ — ครัวทำเองได้ พนักงานแค่รู้ตัว
       รอพนักงานรับ (CONFIRM): เสียงเตือนซ้ำทุก 45 วิ จนมีคนกดรับ/ปฏิเสธที่หน้าโต๊ะ */
    qrRounds() {
        const DONE = ['COMPLETED', 'CANCELLED', 'VOIDED', 'REFUNDED'];
        const out = [];
        CFStore.all('orders').forEach((o) => {
            if (o.serviceMode !== 'OPEN_TABLE' || DONE.includes(o.status)) return;
            (o.rounds || []).forEach((r) => {
                if (r.channel === 'TABLE_QR' && r.status !== 'REJECTED') out.push({ o, r, key: o.id + '#' + r.roundNo + '@' + (r.status || 'SENT') });
            });
        });
        return out;
    },
    watchQrOrders() {
        let seen = null;
        const run = () => {
            const now = this.qrRounds();
            if (seen) {
                const fresh = now.filter((x) => !seen.has(x.key));
                fresh.forEach((x) => {
                    const where = 'โต๊ะ ' + (x.o.tableLabel || x.o.orderNo) + ' สั่งรอบที่ ' + x.r.roundNo;
                    if (x.r.status === 'PENDING') this.notify('urgent', where + ' — รอพนักงานรับ');
                    else if (!seen.has(x.o.id + '#' + x.r.roundNo + '@PENDING')) this.notify('chime', where + ' (เข้าครัวแล้ว)');
                });
            }
            seen = new Set(now.map((x) => x.key));
        };
        run();
        CFStore.subscribe(run);
        setInterval(() => { if (this.qrRounds().some((x) => x.r.status === 'PENDING')) this.play('urgent'); }, 45000);
    },

    /* ── เงินเข้าแล้วแต่ปิดบิลเองไม่ได้ (บิลยกเลิก/จ่ายไปแล้ว) — ค้างจนผู้จัดการกดว่าจัดการแล้ว ── */
    watchUnmatched() {
        let seen = new Set();
        const run = () => CFApi.get('/api/payments/reviews').then((r) => {
            const items = r.items || [];
            items.filter((x) => !seen.has(x.chargeId)).forEach((x) => {
                this.notify('urgent', 'เงินเข้าแต่ปิดบิลไม่ได้ · ' + x.orderNo + ' ' + CFApp.baht(x.amount));
            });
            seen = new Set(items.map((x) => x.chargeId));
            this.renderUnmatched(items);
        }).catch(() => {});
        run();
        setInterval(run, 30000);
        this.refreshUnmatched = run;
    },
    renderUnmatched(items) {
        let box = document.getElementById('rfMoneyCards');
        if (!items.length) { if (box) box.remove(); return; }
        if (!box) {
            box = document.createElement('div');
            box.id = 'rfMoneyCards';
            box.className = 'cf-help-cards';
            box.style.cssText = 'left:16px;right:auto';
            box.setAttribute('role', 'alert');
            document.body.appendChild(box);
        }
        const e = CFApp.esc;
        box.innerHTML = items.map((x) => `<div class="cf-help-card">
            <div class="cf-help-head"><i data-lucide="triangle-alert" class="icon-sm"></i><strong>เงินเข้าแต่ปิดบิลไม่ได้</strong></div>
            <div class="cf-help-order">${e(x.orderNo)} · ${CFApp.baht(x.amount)}</div>
            <div class="cf-help-why">${x.reason === 'AMOUNT_MISMATCH' ? 'ยอดบิลเปลี่ยนไปแล้ว' : 'บิลยกเลิกหรือจ่ายไปแล้ว'} — ตรวจแล้วคืนเงินลูกค้า</div>
            ${CFAuth.permission('PAY_OVERRIDE') === true ? `<div class="cf-help-btns">
                <button class="btn btn-primary btn-sm" onclick="RFAlerts.resolveUnmatched('${e(x.chargeId)}')">จัดการแล้ว</button></div>` : ''}
        </div>`).join('');
        if (window.refreshIcons) refreshIcons();
    },
    async resolveUnmatched(chargeId) {
        if (!window.RFDialog) { location.href = 'cashier.html'; return; }
        const note = await RFDialog.reason({ title: 'จัดการเงินก้อนนี้แล้ว', label: 'ทำอย่างไรไปแล้ว (ต้องระบุ)',
            chips: ['คืนเงินที่ Beam Lighthouse แล้ว', 'คืนเงินสดให้ลูกค้าแล้ว'], confirmText: 'บันทึก', cancelText: 'ยังก่อน' });
        if (!note) return;
        try {
            await CFApi.post('/api/payments/reviews/' + encodeURIComponent(chargeId) + '/resolve', { note });
            this.refreshUnmatched();
        } catch (err) {
            if (window.showToast) showToast(err.message || 'บันทึกไม่สำเร็จ', 'error');
        }
    },

    /* ── ลูกค้าเรียกพนักงาน ────────────────────────────── */
    helpCalls() {
        return CFStore.all('orders')
            .filter((o) => o.helpAt && !o.helpAckAt && this.WAITING.concat(['OPEN_TAB']).includes(o.status))
            .sort((a, b) => new Date(a.helpAt) - new Date(b.helpAt));
    },

    watchHelp() {
        let seen = null;
        const run = () => {
            const calls = this.helpCalls();
            if (seen && calls.some((o) => !seen.has(o.id + '@' + o.helpAt))) { this.play('urgent'); this.markUnseen(); }
            seen = new Set(calls.map((o) => o.id + '@' + o.helpAt));
            this.render(calls);
        };
        run();
        CFStore.subscribe(run);
        setInterval(() => this.render(this.helpCalls()), 30000);          // "x นาทีที่แล้ว"
        setInterval(() => { if (this.helpCalls().length) this.play('urgent'); }, 45000);
    },

    render(calls) {
        let box = document.getElementById('cfHelpCards');
        if (!calls.length) { if (box) box.remove(); return; }
        if (!box) {
            box = document.createElement('div');
            box.id = 'cfHelpCards';
            box.className = 'cf-help-cards';
            box.setAttribute('role', 'alert');
            document.body.appendChild(box);
        }
        const e = CFApp.esc;
        const ago = (iso) => {
            const m = Math.floor((Date.now() - new Date(iso).getTime()) / 60000);
            return m < 1 ? 'เมื่อสักครู่' : m + ' นาทีที่แล้ว';
        };
        box.innerHTML = calls.map((o) => `<div class="cf-help-card">
            <div class="cf-help-head"><i data-lucide="bell-ring" class="icon-sm"></i>
                <strong>ลูกค้าเรียกพนักงาน</strong><span>${ago(o.helpAt)}</span></div>
            <div class="cf-help-order">${e(o.tableLabel ? 'โต๊ะ ' + o.tableLabel + ' · ' : '')}${e(o.orderNo)} · ${CFApp.baht(o.total)} · ${e(o.kioskId || 'คีออสก์')}</div>
            <div class="cf-help-why">${e(o.helpReason || 'ลูกค้ากดแจ้งพนักงาน')}</div>
            <div class="cf-help-btns">
                <button class="btn btn-outline btn-sm" onclick="RFAlerts.ack('${o.id}')">รับทราบ</button>
                <button class="btn btn-primary btn-sm" onclick="RFAlerts.go('${o.id}')">
                    <i data-lucide="search-check" class="icon-sm"></i> ไปดู</button>
            </div>
        </div>`).join('');
        if (window.refreshIcons) refreshIcons();
    },

    async ack(orderId) {
        try {
            await CFApi.post('/api/orders/' + encodeURIComponent(orderId) + '/help-ack', {});
        } catch (err) {
            if (window.showToast) showToast(err.message || 'บันทึกไม่สำเร็จ', 'error');
        }
    },

    go(orderId) {
        this.ack(orderId);
        if (window.CashierPage && typeof CashierPage.open === 'function') CashierPage.open(orderId);
        else location.href = 'cashier.html?order=' + encodeURIComponent(orderId);
    },

    /* ── ยังไม่พร้อมทำงาน: หน้ากั้นเต็มจอแทนเนื้อหา ─────────── */
    /**
     * สิ่งที่ต้องทำก่อนหน้านี้จะใช้ได้: 'hq' เชื่อมต่อส่วนกลาง · 'menu' เพิ่มเมนู · 'shift' เปิดรอบ · null = พร้อม
     * ลำดับคือ มีเมนู → เปิดรอบ → ขาย · หน้าประวัติ (รายการ รายงาน ปิดรอบ) กั้นเฉพาะร้านที่ยังไม่เคยมีบิล
     */
    gateOf(page) {
        if (!CFStore.db) return null;
        const selling = ['pos', 'cashier', 'tables'].includes(page);
        const open = !!CFStore.openShift();
        if (!CFStore.hasMenu() && !open && (selling || !CFStore.all('orders').length)) {
            const fromHq = !!CFStore.settings().menuFromHqOnly;
            if (!fromHq && page === 'menu') return null;                 // ร้านจัดการเมนูเอง — เพิ่มที่หน้านี้
            if (['pos', 'cashier', 'tables', 'kds', 'orders', 'closing', 'reports', 'dashboard', 'menu'].includes(page)) {
                return fromHq ? 'hq' : 'menu';
            }
            return null;
        }
        return !open && selling ? 'shift' : null;
    },
    watchGate(page) {
        const run = () => {
            const need = this.gateOf(page);
            let el = document.getElementById('rfGate');
            if (el && el.dataset.need === String(need)) return;          // ไม่วาดซ้ำ — ตัวเลขที่พิมพ์อยู่ต้องไม่หาย
            if (el) el.remove();
            document.body.classList.toggle('rf-gated', !!need);
            if (!need) return;
            el = document.createElement('div');
            el.id = 'rfGate';
            el.className = 'rf-gate';
            el.dataset.need = need;
            el.innerHTML = `<div class="cf-open-card">${this.gateCard(need, page)}</div>`;
            const nav = document.querySelector('.mc-navbar');
            if (nav && nav.parentNode) nav.parentNode.insertBefore(el, nav.nextSibling); else document.body.prepend(el);
            if (window.refreshIcons) refreshIcons();
            if (need === 'hq') this.paintPaired(el, page);
        };
        run();
        CFStore.subscribe(run);
        // จับคู่แล้วแต่ส่วนกลางยังไม่มีเมนู = ข้อมูลในร้านไม่เปลี่ยน ไม่มีอะไรมาปลุก ต้องถามสถานะเอง
        setInterval(() => {
            const el = document.getElementById('rfGate');
            if (el && el.dataset.need === 'hq') this.paintPaired(el, page);
        }, 5000);
    },
    /** จับคู่แล้วต้องไม่บอกให้ "เชื่อมต่อก่อน" อีก — สถานะดูได้เฉพาะผู้จัดการ */
    async paintPaired(el, page) {
        if (!['ADMIN', 'MANAGER'].includes(CFAuth.getRole())) return;
        let st;
        try { st = await CFApi.get('/api/sync/status'); } catch (e) { return; }
        if (!st.paired || !el.isConnected) return;
        const html = `<i data-lucide="refresh-cw" class="icon-lg"></i>
            <div class="cf-open-title">เชื่อมต่อแล้ว · รอเมนูจากส่วนกลาง</div>
            <div class="cf-open-note">เมนูจะขึ้นเองภายในครึ่งนาที ถ้าไม่ขึ้น แปลว่าที่ส่วนกลางยังไม่มีสินค้า — เพิ่มหมวดและสินค้าที่หน้าเมนูกลางของ HQ</div>
            <div class="cf-open-note">ส่วนกลาง: ${CFApp.esc(st.hqUrl || '')} · สาขา ${CFApp.esc(st.branchCode || '')}</div>
            ${st.lastError ? `<div class="ds-block">${CFApp.esc(st.lastError)}</div>` : ''}
            <a class="btn btn-outline" href="settings.html#hq">ดูการเชื่อมต่อ</a>`;
        const card = el.firstElementChild;
        if (card.dataset.html === html) return;
        card.dataset.html = html;
        card.innerHTML = html;
        if (window.refreshIcons) refreshIcons();
    },
    gateCard(need, page) {
        const head = (icon, title, note) => `<i data-lucide="${icon}" class="icon-lg"></i>
            <div class="cf-open-title">${title}</div><div class="cf-open-note">${note}</div>`;
        const manager = ['ADMIN', 'MANAGER'].includes(CFAuth.getRole());
        if (need === 'hq') {
            return head('link', 'เชื่อมต่อส่วนกลางก่อน', 'ยังไม่มีเมนู · จับคู่สาขากับส่วนกลาง รอเมนูลงมา แล้วจึงเริ่มขายได้')
                + (!manager ? '<div class="ds-block">ให้ผู้จัดการหรือเจ้าของร้านเชื่อมต่อ</div>'
                    : '<a class="btn btn-primary" href="settings.html#hq">เชื่อมต่อส่วนกลาง</a>');
        }
        if (need === 'menu') {
            return head('coffee', 'เพิ่มเมนูก่อน', 'ยังไม่มีสินค้าเปิดขาย · เพิ่มเมนูแล้วจึงเริ่มขายได้')
                + (manager ? '<a class="btn btn-primary" href="menu.html">ไปเพิ่มเมนู</a>' : '<div class="ds-block">ให้ผู้จัดการเพิ่มเมนู</div>');
        }
        return head('unlock', 'เปิดรอบการขายก่อนเริ่มงาน', 'ยังรับออเดอร์ไม่ได้ · นับเงินทอนในลิ้นชักแล้วกรอกด้านล่าง')
            + (CFAuth.can('SHIFT_CLOSE') ? `<div class="cf-open-field">
                    <label class="sip-label" for="rfGateCash">เงินตั้งต้นในลิ้นชัก (บาท)</label>
                    <input class="sip-input" id="rfGateCash" type="number" min="0" step="1" inputmode="numeric"
                           placeholder="0" onkeydown="if(event.key==='Enter')RFAlerts.openShift()">
                </div>
                <button class="btn btn-primary" id="rfGateBtn" onclick="RFAlerts.openShift()">
                    <i data-lucide="unlock" class="icon-sm"></i> เปิดรอบ</button>`
                : '<div class="ds-block">บัญชีนี้เปิดรอบไม่ได้ — ให้แคชเชียร์หรือผู้จัดการเปิดรอบ</div>');
    },
    async openShift() {
        const input = document.getElementById('rfGateCash');
        if (!input || input.value === '') { showToast('กรอกเงินตั้งต้นในลิ้นชัก (0 ได้)', 'warning'); return; }
        const btn = document.getElementById('rfGateBtn');
        btn.disabled = true;
        try {
            await CFStore.cmd('post', '/api/shifts/open', { openingCash: Number(input.value) });
            showToast('เปิดรอบแล้ว', 'success');
        } catch (e) {
            showToast(e.message || 'เปิดรอบไม่สำเร็จ', 'error');
            btn.disabled = false;
        }
    },

    /* ── ยังไม่เปิดรอบ: แถบเตือนบนหน้าที่ไม่ได้ถูกกั้น ─────────── */
    watchNoShift(page) {
        if (['cashier', 'closing', 'pos', 'tables'].includes(page)) return;
        const run = () => {
            let bar = document.getElementById('cfNoShiftBar');
            if (CFStore.openShift() || !CFStore.db || !CFStore.hasMenu()) { if (bar) bar.remove(); return; }
            if (bar) return;
            bar = document.createElement('div');
            bar.id = 'cfNoShiftBar';
            bar.className = 'cf-noshift-bar';
            bar.setAttribute('role', 'alert');
            const can = CFAuth.can('SHIFT_CLOSE');
            bar.innerHTML = `<i data-lucide="lock" class="icon-sm"></i>
                <span><strong>ยังไม่เปิดรอบการขาย</strong> — คีออสก์ยังไม่รับออเดอร์ · นับเงินทอนในลิ้นชักแล้วเปิดรอบ</span>
                ${can ? '<a class="btn btn-primary btn-sm" href="closing.html">ไปเปิดรอบ</a>' : ''}`;
            const nav = document.querySelector('.mc-navbar');
            if (nav && nav.parentNode) nav.parentNode.insertBefore(bar, nav.nextSibling); else document.body.prepend(bar);
            if (window.refreshIcons) refreshIcons();
        };
        run();
        CFStore.subscribe(run);
    },

    /* ── รอบขายเปิดค้างข้ามวัน ─────────────────────────── */
    watchShift() {
        const check = () => {
            const s = CFStore.openShift();
            if (!s || !s.openedAt) return;
            const day = (d) => new Date(d).toLocaleDateString('en-CA', { timeZone: 'Asia/Bangkok' });
            if (day(s.openedAt) === day(Date.now())) return;
            let said = null;
            try { said = sessionStorage.getItem('resflow.shiftWarn'); } catch (e) { /* ไม่เป็นไร */ }
            if (said === s.id) return;
            try { sessionStorage.setItem('resflow.shiftWarn', s.id); } catch (e) { /* ไม่เป็นไร */ }
            this.notify('chime', 'รอบ ' + s.id + ' เปิดค้างตั้งแต่เมื่อวาน — ปิดรอบที่หน้า "ปิดรอบ"');
        };
        setTimeout(check, 1500);
    },
};

window.RFAlerts = RFAlerts;
// หน้าที่ต่อเซิร์ฟเวอร์ + ล็อกอินแล้ว (เดโมบน localStorage ไม่มีใครกดเรียก)
CFBoot.ready(() => {
    if (window.CF_BACKEND !== 'api') return;
    const me = window.CFAuth && CFAuth.getUser();
    if (!me) return;
    const page = document.body.dataset.page || '';
    RFAlerts.watchGate(page);      // ทุกบทบาท — แจ้งเตือนเสียงด้านล่างมีเฉพาะคนหน้าร้าน/ครัว
    if (page === 'kds') RFAlerts.start('kds');
    else if (CFAuth.can('PAY_RECEIVE')) RFAlerts.start(page);
});
