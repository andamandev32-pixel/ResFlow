/** ResFlow — ปิดรอบ / ปิดวัน (§27, §28) */

/* ออเดอร์ที่ยังไม่จบ — ต้องตรงกับรายการสถานะใน closeShift (api/src/routes/admin.js)
   บิลเปิดโต๊ะไม่มีปุ่มเคลียร์: ของที่ลูกค้ากินไปแล้วต้องปิดบิลที่หน้าโต๊ะ ไม่ใช่ยกเลิกตอนปิดรอบ */
const CLOSE_UNPAID = ['DRAFT', 'ORDER_CONFIRMED', 'WAITING_CASH', 'PAYMENT_FAILED'];
/* รอ QR: ลูกค้าอาจกำลังโอนหรือโอนแล้ว — ไม่อยู่ในปุ่มยกเลิกทั้งหมด ต้องดูทีละใบ */
const CLOSE_WAIT   = ['WAITING_PAYMENT', 'PAYMENT_TIMEOUT'];
const CLOSE_REVIEW = ['PAYMENT_REVIEW'];
const CLOSE_PAID   = ['PAID', 'SENT_TO_KITCHEN', 'PREPARING', 'READY', 'SERVED'];
const CLOSE_TAB    = ['OPEN_TAB', 'BILL_REQUESTED'];
/** ทางเดินไป COMPLETED ตามผังสถานะบิลจ่ายก่อน */
const CLOSE_NEXT = { PAID: 'SENT_TO_KITCHEN', SENT_TO_KITCHEN: 'READY', PREPARING: 'READY', READY: 'SERVED', SERVED: 'COMPLETED' };
const CLOSE_CANCEL_REASON = 'ค้างไม่ได้ชำระ — เคลียร์ตอนปิดรอบ';

const ClosingPage = {

    state: { actual: null, reopen: true, listOpen: false, busy: false },

    isTab(o) { return o.serviceMode === 'OPEN_TABLE' || CLOSE_TAB.includes(o.status); },
    /** แบ่งกลุ่มบิลค้างตามสิ่งที่ทำได้ตอนปิดรอบ */
    groups(list) {
        const pf = list.filter((o) => !this.isTab(o));
        return {
            tabs: list.filter((o) => this.isTab(o)),
            unpaid: pf.filter((o) => CLOSE_UNPAID.includes(o.status)),
            wait: pf.filter((o) => CLOSE_WAIT.includes(o.status)),
            review: pf.filter((o) => CLOSE_REVIEW.includes(o.status)),
            paid: pf.filter((o) => CLOSE_PAID.includes(o.status)),
        };
    },

    /** ออเดอร์ที่ยังไม่จบทั้งหมด ไม่จำกัดรอบ — ของค้างจากวันก่อนผูกกับรอบที่ปิดไปแล้ว */
    pendingOrders() {
        const open = CLOSE_UNPAID.concat(CLOSE_WAIT, CLOSE_REVIEW, CLOSE_PAID, CLOSE_TAB);
        return CFStore.where('orders', (o) => open.includes(o.status))
            .sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
    },

    renderPending() {
        const e = CFApp.esc;
        const list = this.pendingOrders();
        const body = document.getElementById('pendingBody');
        const done = !list.length;
        document.getElementById('step1').classList.toggle('is-done', done);
        document.getElementById('step1State').innerHTML = done
            ? '<span class="sip-chip sip-chip-success">เรียบร้อย</span>'
            : `<span class="sip-chip sip-chip-danger">ค้าง ${list.length} ใบ</span>`;
        if (done) {
            body.innerHTML = '<div class="cf-cl-ok"><i data-lucide="check-circle" class="icon-sm"></i> ไม่มีออเดอร์ค้าง — ไปขั้นที่ 2 ได้เลย</div>';
            return;
        }
        const sum = (l) => CFApp.baht(l.reduce((a, o) => a + o.total, 0));
        const { unpaid, wait, review, paid: kitchen, tabs } = this.groups(list);
        const dis = this.state.busy ? 'disabled' : '';
        const go = (href, label) => `<a class="btn btn-outline btn-sm" href="${href}">${label} <i data-lucide="arrow-right" class="icon-sm"></i></a>`;
        const group = (l, icon, tone, title, sub, btn) => l.length ? `
            <div class="cf-cl-group ${tone}">
                <span class="cf-cl-group-ico"><i data-lucide="${icon}" class="icon-sm"></i></span>
                <div class="cf-cl-group-body">
                    <div class="cf-cl-group-title">${title} <b>${l.length} ใบ</b> · ${sum(l)}</div>
                    <div class="cf-cl-group-sub">${sub}</div>
                </div>
                ${btn}
            </div>` : '';

        const rows = list.map((o) => {
            const check = `<a class="btn btn-outline btn-sm" href="cashier.html?order=${encodeURIComponent(o.id)}">ไปตรวจ</a>`;
            const act = this.isTab(o) ? `<a class="btn btn-outline btn-sm" href="tables.html">ไปหน้าโต๊ะ</a>`
                : CLOSE_WAIT.includes(o.status)
                    ? check + ` <button class="btn btn-outline btn-sm btn-danger-soft" ${dis} onclick="ClosingPage.cancelOne('${o.id}')">ยกเลิก</button>`
                : CLOSE_UNPAID.includes(o.status)
                    ? `<button class="btn btn-outline btn-sm btn-danger-soft" ${dis} onclick="ClosingPage.cancelOne('${o.id}')">ยกเลิก</button>`
                    : CLOSE_PAID.includes(o.status)
                        ? `<button class="btn btn-outline btn-sm" ${dis} onclick="ClosingPage.finishOne('${o.id}')">ปิดรายการ</button>`
                        : check;
            return `<tr>
                <td class="td-name">${e(o.tableLabel ? 'โต๊ะ ' + o.tableLabel + ' · ' : '')}${e(o.orderNo)}${o.customerName ? ' · คุณ ' + e(o.customerName) : ''}</td>
                <td class="cf-nowrap td-sub">${CFApp.dateTime(o.createdAt)}</td>
                <td>${CFApp.statusChip(o.status)}</td>
                <td class="cf-right cf-money">${CFApp.money(o.total)}</td>
                <td class="cf-right">${act}</td></tr>`;
        }).join('');

        body.innerHTML =
            group(unpaid, 'circle-slash', 'warn', 'ยังไม่ได้รับเงิน', 'รับเงินที่หน้ารับเงิน หรือยกเลิกทั้งหมดตรงนี้',
                `<button class="btn btn-outline btn-sm btn-danger-soft" ${dis} onclick="ClosingPage.clearGroup('unpaid')"><i data-lucide="trash-2" class="icon-sm"></i> ยกเลิกทั้งหมด</button>`) +
            group(wait, 'timer', 'danger', 'รอชำระ QR', 'ลูกค้าอาจกำลังโอนหรือโอนแล้ว — ตรวจเงินเข้าก่อน แล้วยืนยันหรือยกเลิกทีละใบ', go('cashier.html', 'ไปตรวจ')) +
            group(review, 'scan-text', 'danger', 'รอตรวจการชำระ', 'อาจมีเงินเข้าแล้ว — ตรวจและยืนยันที่หน้ารับเงิน', go('cashier.html', 'ไปตรวจ')) +
            group(tabs, 'utensils', 'info', 'โต๊ะที่ยังไม่ปิดบิล', 'เก็บเงินและปิดโต๊ะที่หน้าโต๊ะก่อน — ไม่ยกเลิกให้อัตโนมัติ เพราะของที่ลูกค้าทานไปแล้วต้องนับเป็นยอดขาย', go('tables.html', 'ไปหน้าโต๊ะ')) +
            group(kitchen, 'package-check', 'info', 'จ่ายแล้ว ยังไม่ส่งมอบ', 'ใช้เมื่อลูกค้ารับของไปแล้ว — ยอดขายนับตามเดิม',
                `<button class="btn btn-outline btn-sm" ${dis} onclick="ClosingPage.clearGroup('paid')">ปิดรายการทั้งหมด</button>`) +
            `<details class="cf-cl-details" ${this.state.listOpen ? 'open' : ''} ontoggle="ClosingPage.state.listOpen = this.open">
                <summary>ดูรายการทีละใบ (${list.length})</summary>
                <div class="table-responsive"><table class="data-table compact">
                    <thead><tr><th>ออเดอร์</th><th>สั่งเมื่อ</th><th>สถานะ</th><th class="cf-right">ยอด</th><th></th></tr></thead>
                    <tbody>${rows}</tbody>
                </table></div>
            </details>`;
    },

    async cancelOne(id) {
        const o = CFStore.byId('orders', id);
        const ok = await Drawer.confirm({
            title: 'ยกเลิกออเดอร์นี้?', message: (o ? o.orderNo + ' · ' + CFApp.baht(o.total) : id),
            note: 'ยกเลิกด้วยเหตุผล "' + CLOSE_CANCEL_REASON + '" — ย้อนกลับไม่ได้',
            confirmText: 'ยกเลิกออเดอร์', danger: true,
        });
        if (ok) await this.run(() => CFOrders.transition(id, 'CANCELLED', { reason: CLOSE_CANCEL_REASON }));
    },

    async finishOne(id) { await this.run(() => this.walkToCompleted(id)); },

    /** เดินทีละขั้นจนถึง COMPLETED — รอ snapshot ใหม่ทุกครั้ง สถานะในเครื่องจึงตรงก่อนขั้นถัดไป */
    async walkToCompleted(id) {
        let o = CFStore.byId('orders', id);
        while (o && CLOSE_NEXT[o.status]) {
            if (!(await CFOrders.transition(id, CLOSE_NEXT[o.status]))) return false;
            o = CFStore.byId('orders', id);
        }
        return true;
    },

    /** จัดการทั้งกลุ่ม — unpaid = ยกเลิก · paid = เดินไปจนปิดรายการ (รอตรวจสลิปและโต๊ะเปิดต้องทำที่หน้าต้นทาง) */
    async clearGroup(kind) {
        const list = this.groups(this.pendingOrders())[kind];
        if (!list || !list.length) return;
        const unpaid = kind === 'unpaid';
        const ok = await Drawer.confirm({
            title: unpaid ? 'ยกเลิกออเดอร์ที่ยังไม่ได้รับเงิน?' : 'ปิดรายการออเดอร์ที่จ่ายแล้ว?',
            message: list.length + ' ใบ · ' + CFApp.baht(list.reduce((a, o) => a + o.total, 0)),
            lines: list.slice(0, 8).map((o) => o.orderNo + ' · ' + CFApp.statusLabel(o.status) + ' · ' + CFApp.baht(o.total))
                .concat(list.length > 8 ? ['และอีก ' + (list.length - 8) + ' ใบ'] : []),
            note: unpaid ? 'ยกเลิกด้วยเหตุผล "' + CLOSE_CANCEL_REASON + '" — ย้อนกลับไม่ได้'
                : 'ใช้เมื่อลูกค้ารับของไปแล้ว — ยอดขายยังนับตามเดิม',
            confirmText: unpaid ? 'ยกเลิกทั้งหมด' : 'ปิดรายการทั้งหมด', danger: unpaid,
        });
        if (!ok) return;
        await this.run(async () => {
            let fail = 0;
            for (const o of list) {
                const r = unpaid ? await CFOrders.transition(o.id, 'CANCELLED', { reason: CLOSE_CANCEL_REASON })
                    : await this.walkToCompleted(o.id);
                if (!r) fail++;
            }
            showToast(fail ? 'ทำไม่สำเร็จ ' + fail + ' ใบ' : 'เรียบร้อย ' + list.length + ' ใบ', fail ? 'error' : 'success', 4000);
        });
    },

    /** กันกดซ้ำระหว่างที่กำลังเดินสถานะ */
    async run(fn) {
        if (this.state.busy) return;
        this.state.busy = true;
        this.renderPending();
        try { await fn(); } finally { this.state.busy = false; this.render(); }
    },

    /** เงินเข้าแต่จับคู่บิลไม่ได้ — ดึงใหม่ทุกครั้งที่ข้อมูลร้านเปลี่ยน วาดซ้ำเฉพาะเมื่อรายการเปลี่ยน */
    async loadHeld() {
        if (CFStore.mode !== 'api') return;
        try {
            const items = (await CFApi.get('/api/payments/reviews')).items || [];
            const key = (l) => l.map((x) => x.chargeId).join();
            if (key(items) === key(this.state.held || [])) return;
            this.state.held = items;
            this.render();
        } catch (err) { console.warn('[Closing] โหลดเงินที่ค้างจัดการไม่สำเร็จ', err); }
    },

    /** รายการที่ยังไม่ได้กดรับทราบ — เงินก้อนใหม่ที่เข้ามาหลังกดต้องรับทราบอีกครั้ง */
    heldUnacked() {
        const ack = this.state.ackHeld || [];
        return (this.state.held || []).filter((x) => !ack.includes(x.chargeId));
    },

    ackHeld(on) {
        this.state.ackHeld = on ? (this.state.held || []).map((x) => x.chargeId) : [];
        this.render();
    },

    renderHeld() {
        const box = document.getElementById('heldBox');
        const held = this.state.held || [];
        const e = CFApp.esc;
        box.innerHTML = !held.length ? '' : `
            <div class="cf-cl-group warn">
                <span class="cf-cl-group-ico"><i data-lucide="triangle-alert" class="icon-sm"></i></span>
                <div class="cf-cl-group-body">
                    <div class="cf-cl-group-title">เงินเข้าแต่ปิดบิลไม่ได้ <b>${held.length} รายการ</b> · ${CFApp.baht(held.reduce((a, x) => a + x.amount, 0))}</div>
                    <div class="cf-cl-group-sub">${held.map((x) => e(x.orderNo) + ' ' + CFApp.baht(x.amount)).join(' · ')}</div>
                    <div class="cf-cl-group-sub">ยังไม่ได้คืนหรือจัดการ — แจ้งผู้จัดการ · ปิดรอบได้เมื่อรับทราบ</div>
                    <label class="cf-cl-group-sub"><input type="checkbox" ${this.heldUnacked().length ? '' : 'checked'}
                        onchange="ClosingPage.ackHeld(this.checked)"> รับทราบแล้ว</label>
                </div>
            </div>`;
    },

    render() {
        const e = CFApp.esc;
        const open = CFStore.openShift();
        const shift = open || this.latestShift();
        // ไม่มีรอบเปิด → โชว์การ์ด "เปิดรอบ" แทนหน้าปิดรอบ
        document.getElementById('openShiftCard').hidden = !!open;
        document.getElementById('closeLayout').hidden = !open;
        if (!open) {
            const menu = CFStore.hasMenu();
            document.getElementById('openShiftBtn').disabled = !menu;
            document.getElementById('openShiftNote').textContent = menu
                ? 'ตอนนี้ยังไม่รับออเดอร์ · นับเงินทอนในลิ้นชักแล้วกรอกด้านล่าง เพื่อให้ยอด "เงินสดที่ควรมี" ตอนปิดรอบถูกต้อง'
                : 'ยังไม่มีเมนู · เชื่อมต่อส่วนกลางที่ ตั้งค่า › ส่วนกลาง ก่อน แล้วค่อยเปิดรอบ';
            document.getElementById('shiftLine').textContent = shift && shift.closedAt
                ? 'รอบล่าสุดปิดเมื่อ ' + CFApp.dateTime(shift.closedAt) : 'ยังไม่มีรอบการขาย';
            refreshIcons();
            return;
        }

        const k = CFKpi.summary(shift.id);
        const cc = CFKpi.cashControl(shift.id);

        document.getElementById('shiftLine').textContent =
            'รอบ ' + shift.id + ' · เปิด ' + CFApp.dateTime(shift.openedAt) + ' · โดย ' + CFApp.actorName(shift.openedBy);

        this.renderPending();
        const pending = this.pendingOrders().length;

        /* ── ขั้น 2: นับเงิน ── */
        const actual = this.state.actual != null ? this.state.actual : cc.actual;
        const diff = actual == null ? null : actual - cc.expected;
        document.getElementById('cashExpect').innerHTML = `
            <div class="cf-cl-expect-label">เงินสดที่ควรมีในลิ้นชัก</div>
            <div class="cf-cl-expect-value">${CFApp.baht(cc.expected)}</div>
            <div class="td-sub">เงินตั้งต้น ${CFApp.baht(cc.opening)} + ขายเงินสด ${CFApp.baht(cc.cashSales)}${cc.cashRefunds > 0 ? ' − คืนเงินบิลรอบก่อน ' + CFApp.baht(cc.cashRefunds) : ''}</div>`;
        document.getElementById('diffBox').innerHTML = diff == null
            ? '<div class="cf-cl-diff is-none"><span>ผลต่างเงินสด</span><b>—</b><small>กรอกยอดที่นับได้ ระบบคิดผลต่างให้ทันที</small></div>'
            : diff === 0
                ? '<div class="cf-cl-diff is-ok"><span>ผลต่างเงินสด</span><b>ครบพอดี ฿0.00</b><small>ตรงกับที่ควรมีในลิ้นชัก</small></div>'
                : `<div class="cf-cl-diff ${diff < 0 ? 'is-short' : 'is-over'}"><span>ผลต่างเงินสด</span>
                     <b>${diff < 0 ? 'ขาด −' : 'เกิน +'}${CFApp.baht(Math.abs(diff))}</b>
                     <small>นับซ้ำอีกรอบก่อนปิด</small></div>`;
        const off = diff != null && diff !== 0;
        document.getElementById('noteField').classList.toggle('cf-cl-note-ask', off);
        document.getElementById('noteLabel').textContent = off
            ? 'เงิน' + (diff < 0 ? 'ขาด' : 'เกิน') + ' — บอกสาเหตุไว้ให้ผู้จัดการ (ถ้ารู้)' : 'หมายเหตุ (ถ้ามี)';
        document.getElementById('step2').classList.toggle('is-done', actual != null);
        document.getElementById('step2State').innerHTML = actual != null
            ? '<span class="sip-chip sip-chip-success">นับแล้ว</span>' : '';

        /* ── ขั้น 3: สิ่งที่ยังขาด ── */
        this.renderHeld();
        const missing = [
            pending ? 'มีออเดอร์ค้าง ' + pending + ' ใบ (ขั้นที่ 1)' : '',
            actual == null ? 'กรอกเงินที่นับได้ (ขั้นที่ 2)' : '',
            this.heldUnacked().length ? 'รับทราบเงินที่ยังไม่ได้จัดการ (ขั้นที่ 3)' : '',
        ].filter(Boolean);
        document.getElementById('readyHint').innerHTML = missing.length
            ? '<i data-lucide="info" class="icon-sm"></i> ยังต้อง: ' + missing.map(e).join(' · ')
            : '<span class="cf-cl-ready-ok"><i data-lucide="check-circle" class="icon-sm"></i> พร้อมปิดรอบ</span>';
        // ยังไม่พร้อม = ปุ่มเทา (ยังกดได้ เพื่อให้ระบบบอกว่าขาดอะไรและพาไปขั้นที่ค้าง)
        const cb = document.getElementById('closeBtn');
        cb.classList.toggle('is-blocked', missing.length > 0);
        cb.setAttribute('aria-disabled', missing.length > 0 ? 'true' : 'false');

        /* ── ด้านขวา: สรุปรอบนี้ ── */
        const line = (label, value, cls) => `<div class="cf-cl-line ${cls || ''}"><span>${label}</span><b>${value}</b></div>`;
        document.getElementById('summary').innerHTML =
            `<div class="cf-cl-total"><span>ยอดขายรวม</span><b>${CFApp.baht(k.sales)}</b></div>` +
            line('จำนวนบิล', CFApp.int(k.orderCount) + ' บิล · เฉลี่ย ' + CFApp.baht(k.avgOrder)) +
            line('เงินสด', CFApp.baht(k.cash)) +
            line('QR / โอน', CFApp.baht(k.qr)) +
            (k.cancelledCount ? line('ยกเลิก', k.cancelledCount + ' บิล · ' + CFApp.baht(k.cancelledAmount), 'muted') : '') +
            (k.refundedCount ? line('คืนเงิน', k.refundedCount + ' บิล · ' + CFApp.baht(k.refundedAmount), 'muted') : '');

        /* สรุปนำส่ง — เงินสดที่นับได้ในลิ้นชัก + ยอดเงินโอน/QR ของรอบนี้ (เงินโอนเข้าบัญชีร้าน ไม่ต้องนำส่งเป็นเงิน แต่ต้องกระทบยอดกับ statement) */
        const handCash = actual != null ? actual : null;
        document.getElementById('handover').innerHTML =
            line('เงินสด (นับได้จริง)', handCash == null ? '<span class="td-sub">ยังไม่ได้นับ</span>' : CFApp.baht(handCash)) +
            line('เงินโอน / QR', CFApp.baht(k.qr)) +
            `<div class="cf-cl-total" style="margin-top:8px"><span>รวมนำส่ง</span><b>${handCash == null ? '—' : CFApp.baht(handCash + k.qr)}</b></div>`;

        const top = CFKpi.topProducts(shift.id, 5);
        document.getElementById('topList').innerHTML = top.length ? top.map((t, i) => `
            <div class="cf-top-row"><span class="cf-top-rank">${i + 1}</span>
                <span class="cf-top-name">${e(t.name)}</span>
                <span class="cf-top-val"><b>${t.qty}</b> · ${CFApp.baht(t.amount)}</span></div>`).join('')
            : '<div class="ds-empty-sm">ยังไม่มียอดขาย</div>';

        document.getElementById('csvLinks').innerHTML = [
            ['orders.csv', 'orders', 'ออเดอร์'], ['order_items.csv', 'orderItems', 'รายการสินค้า'],
            ['payments.csv', 'payments', 'การชำระเงิน'], ['daily_closing.csv', 'dailyClosing', 'สรุปปิดรอบ'],
        ].map(([name, fn, th]) => `
            <a href="#" onclick="ClosingPage.one('${name}','${fn}');return false">
                <i data-lucide="file-down" class="icon-sm"></i> ${th} <span class="td-sub">${name}</span></a>`).join('');

        CFApp.applyRoleGate();
        refreshIcons();
    },

    setReopen(on) {
        this.state.reopen = on;
        CFApp.markBox('reopenToggle', on);
    },

    one(name, fn) {
        const shift = CFStore.openShift();
        CFExport.download(name, CFExport[fn](shift && shift.id));
    },

    onCash(v) {
        const n = parseFloat(v);
        this.state.actual = isNaN(n) ? null : n;
        this.render();
        // render() วาด input ใหม่ไม่ได้ (input อยู่นอก container ที่ถูกเขียนทับ)
        // จึงคืนค่าที่พิมพ์กลับไปเองเพื่อไม่ให้ cursor เด้ง
        const el = document.getElementById('actualCash');
        if (el && el.value !== v) el.value = v;
    },

    /** รอบล่าสุด — เซิร์ฟเวอร์ส่งเรียงใหม่→เก่า (โหมดเดโมเรียงเก่า→ใหม่) จึงเทียบเวลาเปิดเอง ไม่พึ่งลำดับในอาร์เรย์ */
    latestShift() {
        return CFStore.all('shifts').reduce((m, s) => (!m || String(s.openedAt) > String(m.openedAt) ? s : m), null);
    },

    preview(shiftId) {
        const shift = (shiftId && CFStore.byId('shifts', shiftId)) || CFStore.openShift() || this.latestShift();
        // เขียนยอดที่นับได้ลงรอบก่อน เพื่อให้ใบพิมพ์ตรงกับที่เห็นบนจอ (รอบที่ปิดแล้วไม่ต้อง)
        if (!shiftId && this.state.actual != null) {
            if (CFStore.mode === 'api') {
                CFStore.cmd('patch', '/api/shifts/' + encodeURIComponent(shift.id),
                    { actualCash: this.state.actual })
                    .catch((err) => console.warn('[Closing] บันทึกยอดนับไม่สำเร็จ', err));
            } else {
                CFStore.mutate((db) => {
                    const s = db.shifts.find((x) => x.id === shift.id);
                    s.actualCash = this.state.actual;
                }, 'cash-count');
            }
        }
        CFDocs.previewClosing(shift.id);
    },

    /** เปิดรอบ — เช้าก่อนขาย (หลังปิดร้าน) หรือร้านเพิ่งติดตั้ง */
    async openShift() {
        const el = document.getElementById('openingCash');
        const v = el.value.trim();
        const cash = Number(v);
        if (v === '' || !isFinite(cash) || cash < 0) {
            showToast('กรุณากรอกเงินตั้งต้นในลิ้นชัก (ไม่มีให้ใส่ 0)', 'error');
            el.focus();
            return;
        }
        const btn = document.getElementById('openShiftBtn');
        btn.disabled = true;
        try {
            const res = await CFStore.cmd('post', '/api/shifts/open', { openingCash: cash });
            el.value = '';
            showToast('เปิดรอบ ' + res.shiftId + ' แล้ว' +
                      (res.carriedOver ? ' · ยกบิลค้าง ' + res.carriedOver + ' ใบเข้ารอบนี้' : ''), 'success', 4000);
        } catch (err) {
            showToast(err.message || 'เปิดรอบไม่สำเร็จ', 'error', 5000);
        } finally {
            btn.disabled = false;
        }
    },

    /** หลังปิดรอบ — โชว์สรุปนำส่งของรอบที่เพิ่งปิดทันที (ไม่ต้องรอเปิดรอบใหม่ถึงจะเห็น) พิมพ์ใบปิดรอบต่อได้ */
    async handoverDone(shift, k, actual, diff) {
        const go = await Drawer.confirm({
            title: 'ปิดรอบการทำงานแล้ว · สรุปนำส่ง',
            message: shift.id,
            lines: [
                'เงินสดนำส่ง (นับได้จริง) ' + CFApp.baht(actual),
                'เงินโอน / QR ' + CFApp.baht(k.qr) + ' (เข้าบัญชีร้านแล้ว)',
                'รวมนำส่ง ' + CFApp.baht(actual + k.qr),
                (diff === 0 ? 'เงินสดตรงพอดี' : (diff < 0 ? 'เงินสดขาด ' : 'เงินสดเกิน ') + CFApp.baht(Math.abs(diff))),
            ],
            confirmText: 'พิมพ์ใบปิดรอบ', cancelText: 'เสร็จสิ้น', danger: false,
        });
        this.loadHistory();
        if (go) this.preview(shift.id);
    },

    async closeShift() {
        const shift = CFStore.openShift();
        if (!shift) { showToast('ไม่มีรอบที่เปิดอยู่', 'error'); return; }

        const k = CFKpi.summary(shift.id);
        const cc = CFKpi.cashControl(shift.id);
        const actual = this.state.actual;

        // ยังมีออเดอร์ไม่จบ → ปิดรอบไม่ได้ (เซิร์ฟเวอร์ก็ปฏิเสธ) บอกว่าค้างอะไร แล้วพาไปขั้นที่ 1
        const stuck = this.pendingOrders();
        if (stuck.length) {
            const g = this.groups(stuck);
            const go = await Drawer.confirm({
                title: 'ยังปิดรอบไม่ได้',
                message: 'มีออเดอร์ที่ยังไม่จบ ' + stuck.length + ' ออเดอร์ — จัดการให้เสร็จก่อน',
                lines: [
                    g.unpaid.length ? 'ยังไม่ได้ชำระ ' + g.unpaid.length + ' ใบ → รับเงิน หรือกด "ยกเลิกทั้งหมด"' : '',
                    g.wait.length ? 'รอชำระ QR ' + g.wait.length + ' ใบ → ตรวจเงินเข้า แล้วยืนยันหรือยกเลิกทีละใบ' : '',
                    g.review.length ? 'รอตรวจการชำระ ' + g.review.length + ' ใบ → ยืนยัน/ปฏิเสธที่หน้ารับเงิน' : '',
                    g.tabs.length ? 'โต๊ะที่ยังไม่ปิดบิล ' + g.tabs.length + ' ใบ → เก็บเงินและปิดโต๊ะที่หน้าโต๊ะ' : '',
                    g.paid.length ? 'ชำระแล้วแต่ยังไม่ส่งมอบ ' + g.paid.length + ' ใบ → ส่งมอบ หรือกด "ปิดรายการทั้งหมด"' : '',
                ].filter(Boolean),
                cancelText: 'ปิด', confirmText: 'ไปที่รายการค้าง', danger: false,
            });
            const card = document.getElementById('step1');
            if (go && card) card.scrollIntoView({ behavior: 'smooth', block: 'start' });
            return;
        }

        if (actual == null) {
            showToast('กรุณากรอกยอดเงินสดที่นับได้จริงก่อนปิดรอบ', 'error');
            const el = document.getElementById('actualCash');
            if (el) { el.focus(); el.classList.add('ds-miss'); setTimeout(() => el.classList.remove('ds-miss'), 2500); }
            return;
        }

        await this.loadHeld();
        if (this.heldUnacked().length) {
            showToast('กดรับทราบเงินที่ยังไม่ได้จัดการก่อนปิดรอบ', 'error');
            document.getElementById('heldBox').scrollIntoView({ behavior: 'smooth', block: 'center' });
            return;
        }

        const diff = actual - cc.expected;
        const note = (document.getElementById('closeNote').value || '').trim();
        const reopen = !!this.state.reopen;

        const ok = await Drawer.confirm({
            title: 'ปิดรอบการขาย?',
            message: shift.id,
            lines: [
                'ยอดขายรวม ' + CFApp.baht(k.sales) + ' · ' + k.orderCount + ' บิล',
                'เงินสดที่ควรมี ' + CFApp.baht(cc.expected),
                'นับได้จริง ' + CFApp.baht(actual),
                (diff === 0 ? 'เงินสดตรงพอดี' : (diff < 0 ? 'ขาด ' : 'เกิน ') + CFApp.baht(Math.abs(diff))),
                note ? 'หมายเหตุ: ' + note : '',
            ].filter(Boolean),
            note: (reopen
                ? 'ระบบจะเปิดรอบใหม่ให้ทันที เงินตั้งต้น ' + CFApp.baht(actual)
                : 'ปิดร้าน — จะไม่มีรอบเปิดจนกว่าจะกด "เปิดรอบ" อีกครั้ง'),
            confirmText: 'ปิดรอบ', danger: true,
        });
        if (!ok) return;

        const me = (CFAuth.getUser() || {}).id;
        const nowIso = new Date().toISOString();

        if (CFStore.mode === 'api') {
            // ปิดรอบ + เปิดรอบใหม่ อยู่ในทรานแซกชันเดียวกันฝั่งเซิร์ฟเวอร์
            // ถ้าปิดสำเร็จแต่เปิดใหม่ล้ม ร้านจะขายต่อไม่ได้จนกว่าจะมีคนเข้าไปแก้ฐาน
            try {
                const res = await CFStore.cmd('post',
                    '/api/shifts/' + encodeURIComponent(shift.id) + '/close',
                    { actualCash: actual, reopen, note, ackUnmatched: this.state.ackHeld || [] });
                this.state.actual = null;
                const el2 = document.getElementById('actualCash');
                if (el2) el2.value = '';
                document.getElementById('closeNote').value = '';
                this.setReopen(true);
                this.handoverDone(shift, k, actual, diff);
                showToast(res.nextShift ? 'ปิดรอบเรียบร้อย — เปิดรอบ ' + res.nextShift + ' ให้แล้ว'
                                        : 'ปิดรอบเรียบร้อย — พรุ่งนี้กด "เปิดรอบ" ก่อนขาย', 'success');
            } catch (err) {
                showToast(err.message || 'ปิดรอบไม่สำเร็จ', 'error', 5000);
                this.loadHeld();        // เงินอาจเพิ่งเข้าระหว่างกดยืนยัน
            }
            return;
        }

        CFStore.mutate((db) => {
            const s = db.shifts.find((x) => x.id === shift.id);
            s.closedAt = nowIso;
            s.closedBy = me;
            s.actualCash = actual;
            s.status = 'CLOSED';

            // เปิดรอบใหม่ทันที เงินตั้งต้นของรอบใหม่คือเงินที่นับได้จริง
            const seq = db.shifts.length + 1;
            db.shifts.push({
                id: 'SH-' + nowIso.slice(0, 10).replace(/-/g, '') + '-' + String(seq).padStart(2, '0'),
                openedAt: nowIso, closedAt: null,
                openedBy: me, closedBy: null,
                openingCash: actual, actualCash: null,
                status: 'OPEN',
            });

            CFOrders._audit(db, null, 'SHIFT_CLOSE', null, null, me,
                'ปิดรอบ ' + shift.id + ' · ผลต่าง ' + diff.toFixed(2));
        }, 'shift-close');

        this.state.actual = null;
        const el = document.getElementById('actualCash');
        if (el) el.value = '';
        showToast('ปิดรอบเรียบร้อย — เปิดรอบใหม่ให้แล้ว', 'success');
        this.handoverDone(shift, k, actual, diff);
    },

    /** รอบที่ปิดแล้ว (ใหม่→เก่า) — ยอดคิดที่เซิร์ฟเวอร์ ไม่พึ่งออเดอร์ที่เบราว์เซอร์แคชไว้ */
    async loadHistory() {
        const box = document.getElementById('histList');
        if (!box) return;
        if (CFStore.mode !== 'api') { document.getElementById('histCard').hidden = true; return; }
        const e = CFApp.esc;
        try {
            const list = await CFApi.get('/api/reports/shifts?limit=30');
            if (!list.length) { box.innerHTML = '<div class="ds-empty-sm">ยังไม่มีรอบที่ปิดแล้ว</div>'; return; }
            box.innerHTML = list.map((s) => {
                const d = s.difference;
                const diff = d == null ? '<span class="td-sub">ไม่ได้นับ</span>'
                    : d === 0 ? '<span class="cf-cl-diff-ok">ครบพอดี</span>'
                    : `<span class="${d < 0 ? 'cf-cl-diff-short' : 'cf-cl-diff-over'}">${d < 0 ? 'ขาด ' : 'เกิน '}${CFApp.baht(Math.abs(d))}</span>`;
                return `<div class="cf-hist-row">
                    <div class="cf-hist-main"><b>${e(s.id)}</b>
                        <span class="td-sub">${CFApp.dateTime(s.openedAt)} – ${s.closedAt ? CFApp.dateTime(s.closedAt) : ''}${s.closedBy ? ' · ' + e(s.closedBy) : ''}</span></div>
                    <div class="cf-hist-num"><span class="td-sub">ยอดขาย</span><b>${CFApp.baht(s.sales)}</b></div>
                    <div class="cf-hist-num"><span class="td-sub">เงินสด / โอน</span><b>${s.actual == null ? '—' : CFApp.baht(s.actual)} / ${CFApp.baht(s.qr)}</b></div>
                    <div class="cf-hist-num"><span class="td-sub">ผลต่างเงินสด</span><b>${diff}</b></div>
                    <button class="btn btn-outline btn-sm" onclick="ClosingPage.preview('${e(s.id)}')">
                        <i data-lucide="printer" class="icon-sm"></i> ดู / พิมพ์ใบ</button>
                </div>`;
            }).join('');
            refreshIcons();
        } catch (err) {
            box.innerHTML = '<div class="ds-empty-sm">โหลดรายการรอบไม่สำเร็จ — ' + e(err.message || '') + '</div>';
        }
    },

    boot() {
        CFApp.boot({ page: 'closing' });
        this.loadHistory();
        this.render();
        this.setReopen(true);
        this.loadHeld();
        CFStore.subscribe(() => { this.render(); this.loadHeld(); });
    },
};

window.ClosingPage = ClosingPage;
CFBoot.ready(() => ClosingPage.boot());
