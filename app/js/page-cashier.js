/** ResFlow — แคชเชียร์ (§12, §16, §24) */
const CashierPage = {
    // บิลที่ต้องให้คนตรวจเงินโอนเอง — รวม QR ของร้านที่ยังรอลูกค้าโอน (ระบบไม่รู้เองว่าเงินเข้า)
    REVIEW: ['WAITING_PAYMENT', 'PAYMENT_REVIEW', 'PAYMENT_TIMEOUT'],


    // บิลที่รอเก็บเงินที่เคาน์เตอร์ — รวมโต๊ะที่กด "เรียกเก็บเงิน" แล้วแต่ยังไม่ได้เลือกวิธีจ่าย
    TO_COLLECT: ['BILL_REQUESTED', 'WAITING_CASH'],

    // view state เท่านั้น — ไม่เก็บข้อมูล เพื่อให้ remote change re-render ได้โดยไม่เสีย tab/คำค้น
    state: { tab: 'cash', q: '', status: '' },

    /* ══════════════════════════════════════════════════════
       RENDER
       ══════════════════════════════════════════════════════ */
    render() {
        const k = CFKpi.summary();
        const shift = CFStore.openShift();
        const me = CFAuth.getUser();

        document.getElementById('cashierSub').textContent =
            (me ? me.full_name + ' · ' : '') + (shift ? 'รอบ ' + shift.id : 'ยังไม่เปิดรอบ');

        document.getElementById('cntCash').textContent   = CFStore.all('orders').filter((o) => this.TO_COLLECT.includes(o.status)).length;
        document.getElementById('cntReview').textContent = CFStore.all('orders').filter((o) => this.REVIEW.includes(o.status)).length;
        document.getElementById('cntReady').textContent  = k.ready;
        // ไม่มีงานค้าง = ไม่ต้องมีวงแดง "0" ให้สะดุดตา
        ['cntCash', 'cntReview', 'cntReady'].forEach((id) => { const el = document.getElementById(id); el.hidden = !Number(el.textContent); });

        // แท็บ
        document.querySelectorAll('#tabs .ds-tab').forEach((b, i) => {
            b.classList.toggle('active', ['cash', 'review', 'ready', 'search'][i] === this.state.tab);
        });
        document.getElementById('searchBar').style.display = this.state.tab === 'search' ? '' : 'none';

        // ยังไม่เปิดรอบ — เหลือแค่การ์ดเปิดรอบ (ตัวเลข/แท็บว่างเปล่าทำให้งงว่าต้องทำอะไรก่อน)
        // .ds-kpi-grid ตั้ง display:grid ทับ hidden จึงใช้ style
        const hdr = document.querySelector('#tabs').closest('.section-header');
        if (hdr) hdr.style.display = shift ? '' : 'none';
        if (shift) { const card = document.getElementById('csOpenCard'); if (card) card.remove(); }

        this.renderList();
        CFApp.applyRoleGate();
        refreshIcons();
    },

    currentOrders() {
        const all = CFStore.all('orders');
        if (this.state.tab === 'cash')   return all.filter((o) => this.TO_COLLECT.includes(o.status));
        if (this.state.tab === 'review') return all.filter((o) => this.REVIEW.includes(o.status));
        if (this.state.tab === 'ready')  return all.filter((o) => o.status === 'READY');

        const q = this.state.q.trim().toLowerCase();
        return all.filter((o) => {
            if (this.state.status && o.status !== this.state.status) return false;
            if (!q) return true;
            return o.orderNo.toLowerCase().includes(q) || o.kioskId.toLowerCase().includes(q);
        }).sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)).slice(0, 40);
    },

    renderList() {
        const e = CFApp.esc;
        // ยังไม่เปิดรอบ — เปิดรอบก่อนเริ่มงาน แทนรายการออเดอร์
        if (!CFStore.openShift()) { this.renderOpenShift(); return; }
        const orders = this.currentOrders();
        const area = document.getElementById('orderArea');

        if (!orders.length) {
            area.innerHTML = `<div class="ds-empty-state cf-span-all">
                <div class="ds-empty-state-icon"><i data-lucide="inbox"></i></div>
                <div class="ds-empty-state-title">${this.state.tab === 'search' ? 'ไม่พบออเดอร์ที่ค้นหา' : 'ไม่มีรายการในแท็บนี้'}</div>
            </div>`;
            return;
        }

        area.innerHTML = '<div class="cf-row-list">' + orders.map((o) => this.cardHtml(o)).join('') + '</div>';
    },

    /**
     * แถวออเดอร์: เลขคิว · ยอด + ชื่อรายการ · ปุ่มหลัก
     * สถานะแสดงเฉพาะแท็บตรวจสลิป/ค้นหา (สองแท็บอื่นทุกใบสถานะเดียวกันอยู่แล้ว)
     */
    cardHtml(o) {
        const e = CFApp.esc;
        const names = CFOrders.items(o.id).map((i) => i.nameSnapshot + (i.qty > 1 ? ' ×' + i.qty : '')).join(', ');
        return `<div class="cf-row-card" onclick="CashierPage.open('${o.id}')">
            <span class="cf-rc-no">${e(o.orderNo)}</span>
            <div class="cf-rc-mid">
                <b class="cf-rc-amt">${this._money(o.total)}</b>
                <div class="cf-rc-sub">${e(names)}</div>
                ${this._cardSub(o)}
            </div>
            ${this._cardAction(o)}
        </div>`;
    },

    /** ฿89 — มีเศษสตางค์ค่อยแสดงทศนิยม */
    _money(n) { return Number.isInteger(Number(n)) ? '฿' + CFApp.int(n) : CFApp.baht(n); },

    _cardSub(o) {
        const bits = [];
        if (['review', 'search'].includes(this.state.tab)) {
            const st = CF_STATUS[o.status] || { label: o.status, chip: 'sip-chip-muted' };
            bits.push(`<span class="sip-chip ${st.chip}">${CFApp.esc(st.label)}</span>`);
        }
        if (o.tableLabel) bits.push('<span class="sip-chip sip-chip-muted">โต๊ะ ' + CFApp.esc(o.tableLabel) + '</span>');
        if (o.customerName) bits.push('<span class="sip-chip sip-chip-muted">คุณ ' + CFApp.esc(o.customerName) + '</span>');
        if (o.serviceMode === 'OPEN_TABLE') bits.push('<span class="sip-chip sip-chip-progress">เปิดโต๊ะ</span>');
        if (o.diningOption === 'TAKE_AWAY') bits.push('<span class="sip-chip sip-chip-amber">กลับบ้าน</span>');
        if (this.state.tab === 'search' && o.paymentMethod) bits.push(o.paymentMethod === 'CASH' ? 'จ่ายเงินสด' : 'จ่าย QR');
        if (o.status === 'READY' && o.recallCount) {
            bits.push(`<span class="cf-oc-recall">เรียกซ้ำแล้ว ${o.recallCount} ครั้ง · ${CFApp.time(o.recallAt)}</span>`);
        }
        return bits.length ? `<div class="cf-oc-sub">${bits.join(' ')}</div>` : '';
    },

    _cardAction(o) {
        const btn = (label, onclick) => `<button class="btn cf-oc-act"
            onclick="event.stopPropagation();${onclick}">${label}</button>`;
        if (this.TO_COLLECT.includes(o.status)) return btn('รับเงิน', `CashierPage.open('${o.id}')`);
        if (o.status === 'WAITING_PAYMENT') return btn('ยืนยันชำระ', `CashierPage.open('${o.id}')`);
        if (['PAYMENT_REVIEW', 'PAYMENT_TIMEOUT'].includes(o.status)) return btn('ตรวจสลิป', `CashierPage.open('${o.id}')`);
        if (o.status === 'READY') {
            const canServe = CFOrders.nextStates(o).includes('SERVED');
            return `<div class="cf-oc-acts">
                <button class="btn btn-outline cf-oc-recallbtn" title="เรียกคิวนี้ซ้ำที่จอแสดงคิว"
                        onclick="event.stopPropagation();CashierPage.recall('${o.id}')">
                    <i data-lucide="megaphone" class="icon-sm"></i> เรียกซ้ำ</button>
                ${canServe ? btn('ส่งมอบ', `CashierPage.serve('${o.id}')`) : ''}</div>`;
        }
        return '';
    },

    setTab(tab) { this.state.tab = tab; this.render(); },
    /**
     * การ์ดเปิดรอบ — แสดงแทนรายการออเดอร์จนกว่าจะเปิดรอบ (คีออสก์ไม่รับออเดอร์ตอนไม่มีรอบ)
     * วาดครั้งเดียว: store เปลี่ยนแล้ว render ซ้ำต้องไม่ล้างตัวเลขที่กำลังพิมพ์
     * คนที่ไม่มีสิทธิ์เปิด/ปิดรอบ (SHIFT_CLOSE) เห็นแค่ข้อความให้ไปตามคนเปิด
     */
    renderOpenShift() {
        if (document.getElementById('csOpenCard')) return;
        const can = CFAuth.can('SHIFT_CLOSE');
        document.getElementById('orderArea').innerHTML = `
            <div class="cf-open-card" id="csOpenCard">
                <i data-lucide="unlock" class="icon-lg"></i>
                <div class="cf-open-title">เปิดรอบการขายก่อนเริ่มงาน</div>
                <div class="cf-open-note">ตอนนี้คีออสก์ยังไม่รับออเดอร์ · นับเงินทอนในลิ้นชักแล้วกรอกด้านล่าง
                    ยอด "เงินสดที่ควรมี" ตอนปิดรอบจะได้ถูก</div>
                ${can ? `
                <div class="cf-open-field">
                    <label class="sip-label" for="csOpeningCash">เงินตั้งต้นในลิ้นชัก (บาท)</label>
                    <input class="sip-input" id="csOpeningCash" type="number" min="0" step="1" inputmode="numeric"
                           placeholder="0" onkeydown="if(event.key==='Enter')CashierPage.openShift()">
                </div>
                <button class="btn btn-primary" id="csOpenBtn" onclick="CashierPage.openShift()">
                    <i data-lucide="unlock" class="icon-sm"></i> เปิดรอบ</button>`
                : '<div class="ds-block">บัญชีนี้เปิดรอบไม่ได้ — ให้แคชเชียร์หรือผู้จัดการเปิดรอบ</div>'}
            </div>`;
        refreshIcons();
        setTimeout(() => { const el = document.getElementById('csOpeningCash'); if (el) el.focus(); }, 50);
    },

    /** เปิดรอบจากหน้าแคชเชียร์ — API เดียวกับหน้าปิดรอบ (ClosingPage.openShift) */
    async openShift() {
        const el = document.getElementById('csOpeningCash');
        const v = el.value.trim();
        const cash = Number(v);
        if (v === '' || !isFinite(cash) || cash < 0) {
            showToast('กรุณากรอกเงินตั้งต้นในลิ้นชัก (ไม่มีให้ใส่ 0)', 'error');
            el.focus();
            return;
        }
        const btn = document.getElementById('csOpenBtn');
        btn.disabled = true;
        try {
            const res = await CFStore.cmd('post', '/api/shifts/open', { openingCash: cash });
            showToast('เปิดรอบแล้ว — คีออสก์รับออเดอร์ได้' +
                      (res.carriedOver ? ' · ยกบิลค้าง ' + res.carriedOver + ' ใบเข้ารอบนี้' : ''), 'success', 4000);
        } catch (err) {
            showToast(err.message || 'เปิดรอบไม่สำเร็จ', 'error', 5000);
            btn.disabled = false;
        }
    },

    onSearch(v) { this.state.q = v; this.renderList(); refreshIcons(); },
    onStatus(v) { this.state.status = v; this.renderList(); refreshIcons(); },

    /* ══════════════════════════════════════════════════════
       เปิดออเดอร์ — เลือก drawer ตามสถานะ
       ══════════════════════════════════════════════════════ */
    async open(orderId) {
        const o = CFStore.byId('orders', orderId);
        if (!o) return;
        // โต๊ะเรียกเก็บเงิน → เข้าขั้นรอเงินสดก่อน จึงออก QR ร้านและสแกนสลิปได้
        if (o.status === 'BILL_REQUESTED') {
            if (await CFOrders.transition(orderId, 'WAITING_CASH', {}) === false) return;
            return this.openReceiveCash(orderId);
        }
        if (o.status === 'WAITING_CASH') return this.openReceiveCash(orderId);
        if (this.REVIEW.includes(o.status)) return this.openReview(orderId);
        return this.openDetail(orderId);
    },

    /** หัวหน้าต่าง — บิลเปิดโต๊ะบอกโต๊ะด้วย แคชเชียร์จะได้รู้ว่าเก็บเงินใคร */
    _billName(o) {
        const table = o.tableLabel ? 'โต๊ะ ' + String(o.tableLabel).replace(/^โต๊ะ\s*/, '') : '';
        return CFApp.esc([table, o.customerName ? 'คุณ ' + o.customerName : '', o.serviceMode === 'OPEN_TABLE' ? 'เปิดโต๊ะ' : '', o.orderNo].filter(Boolean).join(' · '));
    },

    _itemsHtml(orderId) {
        const e = CFApp.esc;
        return CFOrders.items(orderId).map((i) => `
            <div class="flex flex-between gap-md" style="padding:6px 0;border-bottom:1px solid var(--border-light)">
                <div>
                    <div style="font-weight:600">${i.qty} × ${e(i.nameSnapshot)}${e(CFApp.serveSuffix(i.serveType))}</div>
                    ${i.mods && i.mods.length ? `<div class="td-sub">${e(CFApp.modsText(i))}</div>` : ''}
                </div>
                <div class="cf-money">${CFApp.money(i.unitPrice * i.qty)}</div>
            </div>`).join('');
    },

    /** ให้ส่วนลดแล้วเปิดหน้ารับเงินใหม่ด้วยยอดใหม่ */
    async discount(orderId) {
        if (await RFBill.discount(orderId)) this.open(orderId);
    },

    /* ── §12 รับเงินสด ─────────────────────────────────── */
    openReceiveCash(orderId) {
        const o = CFStore.byId('orders', orderId);
        this._cash = { orderId, received: null };

        Drawer.open({
            title: 'รับชำระเงินสด — ' + this._billName(o),
            width: '900px',
            contentHtml: `
              ${RFBill.cookingBanner(o)}
              <div class="cf-pay-cols">
               <div class="cf-pay-col">
                <div class="ds-section-label">รายการ</div>
                ${this._itemsHtml(orderId)}

                <div style="margin-top:12px">${RFBill.rows(o)}</div>
                <div class="flex flex-between" style="margin:14px 0 4px;align-items:baseline">
                    <span class="sip-label" style="margin:0">ยอดที่ต้องชำระ</span>
                    <span class="cf-amount-big">${CFApp.baht(o.total)}</span>
                </div>
                ${RFBill.canDiscount(o) ? `<button type="button" class="btn btn-outline btn-sm" onclick="CashierPage.discount('${o.id}')">
                    <i data-lucide="badge-percent" class="icon-sm"></i> ${o.discount > 0 ? 'แก้ส่วนลด' : 'ส่วนลด'}</button>` : ''}

                <div class="ds-section-label" style="margin-top:16px">รับเงินมา</div>
                <input class="sip-input" id="cashIn" type="number" inputmode="decimal" min="0" step="1"
                       placeholder="0.00" oninput="CashierPage.onCashInput()">
                <div class="cf-quick-cash">
                    ${[o.total, 100, 500, 1000].filter((v, i, a) => a.indexOf(v) === i).map((v) =>
                        `<button type="button" class="ds-chip-toggle" onclick="CashierPage.quickCash(${v})">${CFApp.money(v)}</button>`
                    ).join('')}
                </div>

                <div class="flex flex-between" style="margin-top:16px;align-items:baseline">
                    <span class="sip-label" style="margin:0">เงินทอน</span>
                    <span class="cf-amount-big" id="changeOut" style="font-size:26px">—</span>
                </div>
                <div id="cashWarn"></div>
               </div>
               <div class="cf-pay-col cf-pay-col-qr">
                <div class="ds-section-label">หรือให้ลูกค้าโอนผ่าน QR ร้าน</div>
                <div id="cashQr"><div class="ds-note">กำลังออก QR…</div></div>
               </div>
              </div>`,
            footerHtml: `
                <button class="btn btn-outline" onclick="Drawer.close()">ยกเลิก</button>
                <button class="btn btn-primary" id="btnTakeCash" onclick="CashierPage.takeCash()" disabled>
                    <i data-lucide="check" class="icon-sm"></i> รับเงินสด
                </button>`,
            onOpen: (body) => {
                refreshIcons();
                const el = body.querySelector('#cashIn');
                if (el) el.focus();
                this.loadCashQr(orderId);
            },
            onClose: () => this.stopCashSlip(),
        });
    },

    /**
     * QR ร้านใต้หน้ารับเงินสด — ลูกค้าเปลี่ยนใจโอนแทน: แคชเชียร์สแกนสลิปให้
     * สลิปผ่านครบกฎ = ปิดบิลเป็นชำระด้วย QR ร้าน (เซิร์ฟเวอร์ตัดสิน ไม่ใช่หน้านี้) · ไม่ผ่านให้ถ่ายใหม่ บิลยังรอเงินสดอยู่
     */
    async loadCashQr(orderId) {
        const host = document.getElementById('cashQr');
        if (!host) return;
        try {
            const qr = await CFApi.post('/api/orders/' + encodeURIComponent(orderId) + '/qr', {});
            const cur = document.getElementById('cashQr');
            if (!cur || !this._cash || this._cash.orderId !== orderId) return;     // ปิด/เปลี่ยนบิลระหว่างรอ
            const o = CFStore.byId('orders', orderId);
            cur.innerHTML = `<div style="text-align:center">
                <div class="cf-cash-qr">${qr.svg}</div>
                <div class="ds-note" style="margin:8px 0">ยอด ${CFApp.baht(qr.amount)} · โอนแล้วสแกนสลิปด้านล่าง ระบบจะปิดบิลเป็นชำระด้วย QR ร้าน</div>
                <div id="cashSlip"></div></div>`;
            this._cashSlip = RFSlipScan.mount(cur.querySelector('#cashSlip'), {
                orderId, ownPayload: qr.payload, autoStart: true,
                onPaid: () => {
                    Drawer.close();
                    showToast('ชำระด้วย QR ร้านแล้ว' + (o ? ' — ' + o.orderNo : '') + ' (สลิปผ่าน) ส่งเข้าครัวแล้ว', 'success', 5000);
                },
            });
        } catch (err) {
            const cur = document.getElementById('cashQr');
            if (cur) cur.innerHTML = `<div class="ds-note">${CFApp.esc(err.message || 'ออก QR ไม่สำเร็จ')}</div>`;
        }
    },
    stopCashSlip() { if (this._cashSlip) { this._cashSlip.stop(); this._cashSlip = null; } },

    quickCash(v) {
        const el = document.getElementById('cashIn');
        el.value = v;
        this.onCashInput();
    },

    onCashInput() {
        const o = CFStore.byId('orders', this._cash.orderId);
        const v = parseFloat(document.getElementById('cashIn').value);
        const out = document.getElementById('changeOut');
        const warn = document.getElementById('cashWarn');
        const btn = document.getElementById('btnTakeCash');

        this._cash.received = isNaN(v) ? null : v;

        if (isNaN(v)) { out.textContent = '—'; warn.innerHTML = ''; btn.disabled = true; return; }
        if (v < o.total) {
            out.textContent = '—';
            warn.innerHTML = '<div class="ds-block"><i data-lucide="alert-circle" class="icon-sm"></i> เงินที่รับมาน้อยกว่ายอดที่ต้องชำระ</div>';
            btn.disabled = true;
            refreshIcons();
            return;
        }
        out.textContent = CFApp.baht(v - o.total);
        warn.innerHTML = '';
        btn.disabled = false;
    },

    async takeCash() {
        const { orderId, received } = this._cash;
        const o = CFStore.byId('orders', orderId);
        if (received == null || received < o.total) return;

        if (!await RFBill.confirmCooking(o)) return;
        // blur ก่อน เพราะ Drawer.confirm resolve true เมื่อกด Enter
        if (document.activeElement) document.activeElement.blur();

        const ok = await Drawer.confirm({
            title: 'ยืนยันการรับเงินสด',
            message: 'ออเดอร์ ' + o.orderNo,
            lines: ['ยอดชำระ ' + CFApp.baht(o.total), 'รับเงิน ' + CFApp.baht(received), 'เงินทอน ' + CFApp.baht(received - o.total)],
            confirmText: 'รับชำระ', danger: false,
        });
        if (!ok) return;

        // transition('PAID') จะสร้าง Payment แล้ว chain SENT_TO_KITCHEN ให้เอง
        // → ตั๋วจะไปโผล่ที่ KDS ในอีกแท็บภายใน ~1.5 วินาที
        if (await CFOrders.transition(orderId, 'PAID', { received, method: 'CASH' })) {
            Drawer.close();
            showToast('รับชำระ ' + o.orderNo + ' แล้ว — ส่งเข้าครัวอัตโนมัติ', 'success');
        }
    },

    /* ── §16 ตรวจสอบ / ยืนยันการชำระแทน ────────────────── */
    openReview(orderId) {
        const e = CFApp.esc;
        const o = CFStore.byId('orders', orderId);
        const p = CFOrders.payment(orderId);
        const limit = CFAuth.overrideLimit();
        const overLimit = limit != null && o.total > limit;

        this._review = { orderId, reason: '' };
        // ยังรอลูกค้าโอน: ไม่มีข้อมูลสลิปให้ดู และผังสถานะยังไม่ให้บันทึก "ชำระไม่สำเร็จ"
        const waiting = o.status === 'WAITING_PAYMENT';

        Drawer.open({
            title: 'ตรวจสอบการชำระ — ' + this._billName(o),
            width: '560px',
            contentHtml: `
                ${RFBill.cookingBanner(o)}
                <div class="sip-banner sip-banner-warning" style="margin-bottom:12px">
                    <i data-lucide="alert-triangle" class="icon-sm"></i>
                    ${waiting ? 'รอลูกค้าโอน — เช็กยอดเข้าบัญชีหรือสลิปบนมือถือลูกค้าก่อนยืนยัน'
                        : (o.cancelReason ? e(o.cancelReason)
                            : 'QR หมดเวลาแล้ว ลูกค้าแจ้งว่าชำระเงินเรียบร้อย') + ' — ต้องตรวจสอบก่อนยืนยัน'}
                </div>

                ${waiting ? `<div class="flex flex-between" style="align-items:baseline">
                    <span class="sip-label" style="margin:0">ยอดที่ต้องได้รับ</span>
                    <span class="cf-amount-big">${CFApp.baht(o.total)}</span>
                </div>
                <div id="rvSlip"></div>` : `
                <div class="ds-section-label">ข้อมูลการชำระที่อ่านได้จากสลิป</div>
                <div id="rvSlip">
                <table class="ds-table-grid">
                    <tr><th class="l" style="width:35%">ยอดตามออเดอร์</th><td class="r">${CFApp.money(o.total)}</td></tr>
                    <tr><th class="l">ยอดในสลิป</th><td class="r">${p ? CFApp.money(p.amount) : '—'}</td></tr>
                    <tr><th class="l">ธนาคาร</th><td class="l">${p && p.bank ? e(p.bank) : '—'}</td></tr>
                    <tr><th class="l">เลขอ้างอิง</th><td class="l">${p && p.ref ? e(p.ref) : '—'}</td></tr>
                    <tr><th class="l">เวลาทำรายการ</th><td class="l">${p && p.txAt ? CFApp.dateTime(p.txAt) : '—'}</td></tr>
                </table>
                </div>`}

                ${CFStore.mode === 'api' ? '<div id="rvScan" style="margin:10px 0"></div>' : ''}

                <div class="ds-section-label">รายการ</div>
                ${this._itemsHtml(orderId)}

                <div class="ds-section-label" style="margin-top:14px">เหตุผลในการยืนยันแทนระบบ (บังคับ)</div>
                <textarea class="sip-textarea" id="ovReason" rows="2"
                          placeholder="เช่น ตรวจสลิปจากแอปธนาคารของลูกค้าแล้ว ยอดและเวลาตรงกัน"
                          oninput="CashierPage.onReason(this.value)"></textarea>
                <div class="ds-chips">
                    ${['ตรวจภาพสลิปจากกล้องคีออสก์แล้ว ยอดตรง', 'ตรวจสลิปจากมือถือลูกค้าแล้ว ยอดตรง', 'ยืนยันยอดเข้าบัญชีร้านแล้ว', 'ลูกค้าชำระเงินสดแทน']
                        .map((r) => `<button type="button" class="ds-chip-suggest"
                            onclick="CashierPage.setReason('${e(r)}')">${e(r)}</button>`).join('')}
                </div>

                ${overLimit ? `<div class="ds-block" style="margin-top:12px">
                    <i data-lucide="shield-alert" class="icon-sm"></i>
                    ยอดนี้ (${CFApp.baht(o.total)}) เกินเพดานการยืนยันแทนของคุณ (${CFApp.baht(limit)})
                    — ต้องให้ผู้จัดการเป็นผู้ยืนยัน
                </div>` : ''}

                <div class="ds-note" style="margin-top:12px">
                    ระบบจะบันทึกผู้ยืนยัน เหตุผล และเวลา ลงในประวัติของออเดอร์นี้
                </div>`,
            footerHtml: `
                ${waiting
                    ? `${o.serviceMode !== 'OPEN_TABLE' ? `<button class="btn btn-outline" onclick="CashierPage.printQueueTicket('${o.id}')">บัตรคิว</button>` : ''}`
                    : '<button class="btn btn-danger" onclick="CashierPage.failPayment()">ชำระไม่สำเร็จ</button>'}
                <button class="btn btn-primary" id="btnOverride" ${overLimit ? 'disabled' : ''}
                        onclick="CashierPage.confirmOverride()" disabled>
                    <i data-lucide="check" class="icon-sm"></i> ยืนยันการชำระ
                </button>`,
            onOpen: () => { refreshIcons(); this.loadSlips(orderId); this.mountReviewScan(orderId); },
            onClose: () => this.stopReviewScan(),
        });
    },

    /**
     * สแกนสลิปในหน้าตรวจสอบ — ลูกค้ากดแจ้งพนักงาน/QR หมดเวลา แล้วยื่นสลิปมาให้
     * ส่ง "ภาพ" ให้เซิร์ฟเวอร์ตัดสินด้วยกฎชุดเดียวกับคีออสก์ (ผ่านครบ = ปิดบิลเอง · ไม่ผ่าน = แสดงผลกฎให้แคชเชียร์ดู)
     */
    mountReviewScan(orderId) {
        const host = document.getElementById('rvScan');
        if (!host || typeof RFSlipScan === 'undefined') return;
        this._rvScan = RFSlipScan.mount(host, {
            orderId, autoStart: true,
            onPaid: () => {
                Drawer.close();
                const o = CFStore.byId('orders', orderId);
                showToast('สลิปผ่าน' + (o ? ' — ' + o.orderNo : '') + ' ชำระแล้ว', 'success', 5000);
            },
            onReview: () => { this.loadSlips(orderId); },
        });
    },
    stopReviewScan() { if (this._rvScan) { this._rvScan.stop(); this._rvScan = null; } },

    /**
     * ภาพสลิปจากกล้องคีออสก์ + ผลกฎ 4 ข้อ — มีเฉพาะเมื่อต่อเซิร์ฟเวอร์ในร้าน
     * ไม่มีสลิป (ลูกค้ากดแจ้งพนักงานเอง) → คงตารางเดิมไว้
     */
    async loadSlips(orderId) {
        if (CFStore.mode !== 'api') return;
        let rows;
        try { rows = await CFApi.get('/api/orders/' + encodeURIComponent(orderId) + '/slips'); }
        catch { return; }
        const box = document.getElementById('rvSlip');
        if (!box || !rows || !rows.length) return;

        const e = CFApp.esc;
        const o = CFStore.byId('orders', orderId);
        const s = rows[0];
        const chip = { PASS: 'sip-chip-success', WARN: 'sip-chip-active', FAIL: 'sip-chip-danger' }[s.verdict]
            || 'sip-chip-muted';
        const label = { PASS: 'ผ่านทุกข้อ', WARN: 'ต้องตรวจเพิ่ม', FAIL: 'ไม่ผ่าน' }[s.verdict] || '—';
        const mark = (c) => (c.level === 'PASS' ? '✓' : c.level === 'FAIL' ? '✗' : '?');

        box.innerHTML = `
            <div class="cf-slip">
                <a class="cf-slip-img" href="${e(s.imageUrl)}" target="_blank" rel="noopener"
                   title="เปิดภาพเต็ม"><img src="${e(s.imageUrl)}" alt="ภาพสลิปจากกล้องคีออสก์"></a>
                <div class="cf-slip-info">
                    <span class="sip-chip ${chip}">${label}</span>
                    <table class="ds-table-grid">
                        <tr><th class="l" style="width:42%">ยอดตามออเดอร์</th><td class="r">${CFApp.money(o.total)}</td></tr>
                        <tr><th class="l">ยอดในสลิป</th><td class="r">${s.amount != null ? CFApp.money(s.amount) : '—'}</td></tr>
                        <tr><th class="l">ธนาคาร</th><td class="l">${s.bank ? e(s.bank) : '—'}</td></tr>
                        <tr><th class="l">เลขอ้างอิง</th><td class="l" style="word-break:break-all">${s.ref ? e(s.ref) : '—'}</td></tr>
                        <tr><th class="l">เวลาทำรายการ</th><td class="l">${s.txAt ? CFApp.dateTime(s.txAt) : '—'}</td></tr>
                    </table>
                    <ul class="cf-slip-checks">
                        ${s.checks.map((c) => `<li class="is-${e(String(c.level).toLowerCase())}">
                            <b>${mark(c)}</b> ${e(c.msg)}</li>`).join('')}
                    </ul>
                    ${rows.length > 1 ? `<div class="ds-note">ลูกค้าถ่ายสลิป ${rows.length} ครั้ง — แสดงครั้งล่าสุด</div>` : ''}
                </div>
            </div>`;
    },

    onReason(v) {
        this._review.reason = v;
        const btn = document.getElementById('btnOverride');
        const o = CFStore.byId('orders', this._review.orderId);
        const limit = CFAuth.overrideLimit();
        const overLimit = limit != null && o.total > limit;
        if (btn) btn.disabled = overLimit || !v.trim();
    },

    setReason(r) {
        const el = document.getElementById('ovReason');
        el.value = r;
        this.onReason(r);
    },

    /** บิลหมดเวลาชำระต้องผ่าน "รอตรวจ" ก่อน จึงยืนยันหรือปฏิเสธได้ (ผังสถานะ) */
    async _toReview(orderId) {
        const o = CFStore.byId('orders', orderId);
        if (!o || o.status !== 'PAYMENT_TIMEOUT') return true;
        return await CFOrders.transition(orderId, 'PAYMENT_REVIEW') !== false;
    },

    async confirmOverride() {
        const { orderId, reason } = this._review;
        if (!reason.trim()) return;
        if (document.activeElement) document.activeElement.blur();

        const o = CFStore.byId('orders', orderId);
        if (!await RFBill.confirmCooking(o)) return;
        const ok = await Drawer.confirm({
            title: 'ยืนยันการชำระแทนระบบ?',
            message: 'ออเดอร์ ' + o.orderNo + ' · ' + CFApp.baht(o.total),
            lines: [reason],
            note: 'ชื่อของคุณจะถูกบันทึกเป็นผู้ยืนยัน',
            confirmText: 'ยืนยัน', danger: true,
        });
        if (!ok) return;

        if (!await this._toReview(orderId)) return;
        if (await CFOrders.transition(orderId, 'PAID', { reason, override: true })) {
            Drawer.close();
            showToast('ยืนยันการชำระ ' + o.orderNo + ' แล้ว', 'success');
        }
    },

    async failPayment() {
        const { orderId, reason } = this._review;
        if (!reason.trim()) { showToast('ต้องระบุเหตุผลก่อน', 'error'); return; }
        if (document.activeElement) document.activeElement.blur();

        const o = CFStore.byId('orders', orderId);
        const ok = await Drawer.confirm({
            title: 'บันทึกว่าชำระไม่สำเร็จ?',
            message: 'ออเดอร์ ' + o.orderNo,
            lines: [reason], confirmText: 'บันทึก', danger: true,
        });
        if (!ok) return;

        if (!await this._toReview(orderId)) return;
        if (await CFOrders.transition(orderId, 'PAYMENT_FAILED', { reason })) {
            Drawer.close();
            showToast('บันทึกแล้ว — ออเดอร์กลับไปรอชำระใหม่ได้', 'warning');
        }
    },

    /* ── ดูรายละเอียด / ส่งมอบ ─────────────────────────── */
    openDetail(orderId) {
        const e = CFApp.esc;
        const o = CFStore.byId('orders', orderId);
        const next = CFOrders.nextStates(o);

        Drawer.open({
            title: 'ออเดอร์ ' + this._billName(o),
            width: '480px',
            contentHtml: `
                <div class="flex flex-between gap-md" style="margin-bottom:12px">
                    ${CFApp.statusChip(o.status)}
                    <span class="cf-amount-big" style="font-size:24px">${CFApp.baht(o.total)}</span>
                </div>
                <div class="td-sub" style="margin-bottom:10px">${e(o.kioskId)} · ${CFApp.dateTime(o.createdAt)}</div>
                ${this._itemsHtml(orderId)}`,
            footerHtml: `
                ${CFDocs.canReceipt(o) ? `<button class="btn btn-outline" onclick="CFDocs.previewReceipt('${o.id}')">
                    <i data-lucide="printer" class="icon-sm"></i> ใบเสร็จ
                </button>` : ''}
                ${o.serviceMode !== 'OPEN_TABLE' ? `<button class="btn btn-outline" onclick="CashierPage.printQueueTicket('${o.id}')">
                    <i data-lucide="ticket" class="icon-sm"></i> บัตรคิว</button>` : ''}
                ${Object.keys(o.stationStatus || {}).map((st) => `<button class="btn btn-outline"
                        onclick="CashierPage.printKitchenSlip('${o.id}','${st}')">
                    <i data-lucide="chef-hat" class="icon-sm"></i> สลิปครัว${Object.keys(o.stationStatus).length > 1
                        ? ' · ' + e((CF_STATIONS[st] || {}).label || st) : ''}</button>`).join('')}
                ${o.status === 'READY' ? `<button class="btn btn-outline" onclick="CashierPage.recall('${o.id}')">
                    <i data-lucide="bell-ring" class="icon-sm"></i> เรียกซ้ำ</button>` : ''}
                ${next.includes('SERVED') ? `<button class="btn btn-primary" onclick="CashierPage.serve('${o.id}')">
                    <i data-lucide="hand-platter" class="icon-sm"></i> ส่งมอบลูกค้า</button>` : ''}`,
            onOpen: () => refreshIcons(),
        });
    },

    async serve(orderId) {
        // สองคำสั่งเป็นลำดับ — ตัวที่สองต้องรอให้บิลเป็น SERVED ก่อน
        if (!await CFOrders.transition(orderId, 'SERVED')) return;
        await CFOrders.transition(orderId, 'COMPLETED');
        Drawer.close();
        showToast('ส่งมอบเรียบร้อย', 'success');
    },

    /* ── เรียกคิวซ้ำ · พิมพ์ซ้ำ (migration 011) ───────────── */
    async recall(orderId) {
        const o = CFStore.byId('orders', orderId);
        try {
            const r = await CFApi.post('/api/orders/' + encodeURIComponent(orderId) + '/recall', {});
            showToast(r.duplicate ? 'เพิ่งเรียกไป รอสักครู่'
                : 'เรียกคิว ' + (o ? o.orderNo : '') + ' ซ้ำที่จอแล้ว (ครั้งที่ ' + r.recallCount + ')',
                r.duplicate ? 'info' : 'success');
        } catch (err) { showToast(err.message || 'เรียกซ้ำไม่สำเร็จ', 'error'); }
    },

    async printQueueTicket(orderId) {
        try {
            const r = await CFApi.post('/api/orders/' + encodeURIComponent(orderId) + '/queue-ticket', {});
            showToast('ส่งบัตรคิวไปพิมพ์แล้ว' + (r.printer ? ' · ' + r.printer.name : ''), 'success');
        } catch (err) { showToast(err.message || 'พิมพ์บัตรคิวไม่สำเร็จ', 'error'); }
    },

    async printKitchenSlip(orderId, station) {
        try {
            const r = await CFApi.post('/api/orders/' + encodeURIComponent(orderId) + '/kitchen-slip', { station });
            showToast('ส่งสลิปครัวไปพิมพ์แล้ว' + (r.printer ? ' · ' + r.printer.name : ''), 'success');
        } catch (err) { showToast(err.message || 'พิมพ์สลิปครัวไม่สำเร็จ', 'error'); }
    },

    boot() {
        CFApp.boot({ page: 'cashier' });
        if (CFStore.mode === 'api') RFFailedPrints.watch('printAlert');
        // เฉพาะบัญชีประจำจุด — ผู้จัดการเปิดหน้านี้จากเครื่องอื่นต้องไม่ทำให้ IP ของเคาน์เตอร์เปลี่ยน
        if (CFStore.mode === 'api') CFApi.startHeartbeat('CASHIER', CFAuth.getRole() === 'CASHIER' ? 'CASHIER-01' : null);

        // เติมตัวเลือกสถานะในช่องค้นหา
        document.getElementById('searchStatus').innerHTML +=
            Object.keys(CF_STATUS).map((s) => `<option value="${s}">${CF_STATUS[s].label}</option>`).join('');

        this.render();
        CFStore.subscribe(() => this.render());

        // มาจากแถบ "ลูกค้าเรียกพนักงาน" ของหน้าอื่น — เปิดออเดอร์นั้นเลย
        const want = new URLSearchParams(location.search).get('order');
        if (want && CFStore.byId('orders', want)) this.open(want);
    },
};

window.CashierPage = CashierPage;
CFBoot.ready(() => CashierPage.boot());
