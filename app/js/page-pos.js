/**
 * ResFlow — POS แคชเชียร์ (P2)
 * ------------------------------------------------------------
 * ลูกค้ามาสั่งที่เคาน์เตอร์ → แคชเชียร์คีย์ → รับเงินสด (จ่ายแล้วเข้าครัวทันที)
 * หรือให้ลูกค้าสแกน QR พร้อมเพย์ (บิลไปรอชำระ — จ่ายแล้วเข้าครัวเอง)
 * บิลแบบจ่ายก่อนเหมือนคีออสก์ ช่องทาง = POS · ใช้ได้เฉพาะโหมด api
 */
const PosPage = {
    panel: null,
    dining: 'DINE_IN',
    tableLabel: '',
    pending: null,          // { cart, total, uuid } ระหว่างเปิดหน้ารับเงิน — กดซ้ำได้บิลเดิม

    /** หัวบิล: ทานที่ร้าน / กลับบ้าน + เลขโต๊ะ อยู่กลุ่มเดียวกัน — เลือกทานที่ร้านแล้วช่องโต๊ะขึ้นติดกันทันที */
    headHtml() {
        const tag = (CFStore.settings().tableTagMode || 'OFF') !== 'OFF';
        const dine = this.dining === 'DINE_IN';
        return `<div class="rf-pos-extra">
            <div class="ds-segbar" role="group" aria-label="รูปแบบการรับ">
                <button type="button" class="ds-seg ${dine ? 'active' : ''}" onclick="PosPage.setDining('DINE_IN')">ทานที่ร้าน${dine && this.tableLabel.trim() ? ' · โต๊ะ ' + CFApp.esc(this.tableLabel.trim()) : ''}</button>
                <button type="button" class="ds-seg ${!dine ? 'active' : ''}" onclick="PosPage.setDining('TAKE_AWAY')">กลับบ้าน</button>
            </div>
            ${tag && dine ? `<input class="sip-input" id="posTag" inputmode="numeric" maxlength="4"
                placeholder="เลขโต๊ะ/ป้าย (ถ้ามี)" value="${CFApp.esc(this.tableLabel)}" oninput="PosPage.tableLabel=this.value">` : ''}
        </div>`;
    },
    setDining(v) { this.dining = v; this.panel.render(); },

    /**
     * ยังไม่เปิดรอบ → การ์ดเปิดรอบแทนเมนู (เซิร์ฟเวอร์ไม่รับบิลอยู่แล้ว — บอกก่อนที่แคชเชียร์จะรับเงินลูกค้า)
     * การ์ดวาดครั้งเดียว: store เปลี่ยนแล้วเรียกซ้ำต้องไม่ล้างตัวเลขที่กำลังพิมพ์
     */
    paintShift() {
        const closed = !CFStore.openShift();
        const gate = document.getElementById('posShift');
        document.getElementById('posHost').style.display = closed ? 'none' : '';
        gate.hidden = !closed;
        if (!closed) { gate.innerHTML = ''; return; }
        if (gate.firstElementChild) return;
        gate.innerHTML = `
            <div class="cf-open-card">
                <i data-lucide="unlock" class="icon-lg"></i>
                <div class="cf-open-title">เปิดรอบการขายก่อนเริ่มงาน</div>
                <div class="cf-open-note">ยังรับออเดอร์ไม่ได้ · นับเงินทอนในลิ้นชักแล้วกรอกด้านล่าง</div>
                ${CFAuth.can('SHIFT_CLOSE') ? `
                <div class="cf-open-field">
                    <label class="sip-label" for="posOpeningCash">เงินตั้งต้นในลิ้นชัก (บาท)</label>
                    <input class="sip-input" id="posOpeningCash" type="number" min="0" step="1" inputmode="numeric"
                           placeholder="0" onkeydown="if(event.key==='Enter')PosPage.openShift()">
                </div>
                <button class="btn btn-primary" id="posOpenBtn" onclick="PosPage.openShift()">
                    <i data-lucide="unlock" class="icon-sm"></i> เปิดรอบ</button>`
                : '<div class="ds-block">บัญชีนี้เปิดรอบไม่ได้ — ให้แคชเชียร์หรือผู้จัดการเปิดรอบ</div>'}
            </div>`;
        refreshIcons();
    },
    async openShift() {
        const el = document.getElementById('posOpeningCash');
        const cash = Number(el.value.trim());
        if (el.value.trim() === '' || !isFinite(cash) || cash < 0) {
            showToast('กรุณากรอกเงินตั้งต้นในลิ้นชัก (ไม่มีให้ใส่ 0)', 'error');
            el.focus();
            return;
        }
        const btn = document.getElementById('posOpenBtn');
        btn.disabled = true;
        try {
            await CFStore.cmd('post', '/api/shifts/open', { openingCash: cash });
            showToast('เปิดรอบแล้ว — รับออเดอร์ได้', 'success', 4000);
            this.paintShift();
        } catch (err) {
            showToast(err.message || 'เปิดรอบไม่สำเร็จ', 'error', 5000);
            btn.disabled = false;
        }
    },

    /* ── จอฝั่งลูกค้า (customer.html) — เขียนภาพสถานะให้แท็บนั้นอ่าน · ชื่อแท็บเดิม กดซ้ำไม่เปิดเพิ่ม ── */
    openCustomerScreen() {
        this.publish();
        window.open('customer.html', 'rfCustomerScreen');
    },
    publish(extra) {
        const db = CFStore.db || {};
        const s = CFStore.settings() || {};
        const byId = new Map((db.products || []).map((p) => [p.id, p]));
        const cart = this.panel ? this.panel.cart : [];
        const off = this.pending && this.pending.discount ? this.pending.discount.amount : 0;
        const view = {
            shopName: s.shopName, logo: s.brandLogo,
            // โฆษณา = เมนูแนะนำที่มีรูป
            ads: (db.products || []).filter((p) => p.active !== false && !p.soldOut && p.recommended && p.imageUrl)
                .map((p) => ({ name: p.nameTh, image: p.imageUrl, price: CFPricing.minPriceOf(p) })),
            lines: cart.map((l) => ({
                name: (byId.get(l.productId) || {}).nameTh, qty: l.qty,
                mods: l.mods.map((m) => m.label).join(' · '),
                price: CFPricing.lineTotal(byId.get(l.productId), l.serveType, l.mods, l.qty),
            })),
            discount: off,
            total: this.panel ? Math.round((this.panel.total() - off) * 100) / 100 : 0,
        };
        try { localStorage.setItem('resflow.custscreen', JSON.stringify(Object.assign(view, extra))); }
        catch (err) { /* พื้นที่เต็ม — จอลูกค้าไม่อัปเดต แต่การขายต้องไม่สะดุด */ }
    },

    /* ── รหัสของการรับเงินครั้งนี้ ──
       ตะกร้าเดิม = uuid เดิม แม้ปิดหน้าต่างหรือรีเฟรช — คำตอบหายกลางทางแล้วกดซ้ำจึงไม่เกิดบิลใบที่สอง
       ล้างเมื่อขายสำเร็จ หรือตะกร้าถูกล้าง */
    ATTEMPT_KEY: 'rf-pos-attempt',
    loadAttempt() {
        try { return JSON.parse(sessionStorage.getItem(this.ATTEMPT_KEY)) || this._attempt || null; }
        catch (e) { return this._attempt || null; }
    },
    saveAttempt(a) {
        this._attempt = a;
        try {
            if (a) sessionStorage.setItem(this.ATTEMPT_KEY, JSON.stringify(a));
            else sessionStorage.removeItem(this.ATTEMPT_KEY);
        } catch (e) { /* โหมดส่วนตัว — เก็บในหน่วยความจำ */ }
    },
    keepAttempt(p) { this.saveAttempt({ sig: p.sig, uuid: p.uuid, discount: p.discount || null, billed: !!p.billed }); },

    /** กด "รับเงิน" ที่แผง → เปิดหน้าต่างเลือกวิธีรับเงิน (ยังไม่สร้างบิล) */
    onSubmit(cart, total) {
        const sig = JSON.stringify([this.dining, this.tableLabel.trim(), total,
            cart.map((l) => [l.productId, l.serveType, l.qty, l.mods.map((m) => m.optionId)])]);
        const old = this.loadAttempt();
        const same = old && old.sig === sig;
        this.pending = { cart, total, sig, uuid: same ? old.uuid : crypto.randomUUID(),
            discount: same ? old.discount : null, billed: same && old.billed };
        this.keepAttempt(this.pending);
        Drawer.open({
            title: 'รับเงิน · ฿' + CFApp.money(total),
            width: '460px',
            contentHtml: this.cashHtml(),
            footerHtml: this.footerHtml(null),
            onOpen: () => { refreshIcons(); this.loadMethods(); },
            onClose: () => { this.pending = null; this.stopCam(); this.publish(); },
        });
        return false;     // ยังไม่ล้างตะกร้า — ล้างเมื่อสร้างบิลสำเร็จ
    },
    /** ยอดที่ต้องจ่ายของบิลที่กำลังรับเงิน (หลังส่วนลด) */
    due() {
        const p = this.pending;
        return Math.round((p.total - (p.discount ? p.discount.amount : 0)) * 100) / 100;
    },
    cashHtml() {
        const p = this.pending;
        const total = this.due();
        // สร้างบิลแล้วแก้ส่วนลดตรงนี้ไม่ได้ — ยอดของบิลเดิมต้องนิ่ง
        const tool = p.billed ? '' : `<button type="button" class="btn btn-outline btn-sm" style="margin-bottom:12px" onclick="PosPage.discount()">
                    <i data-lucide="badge-percent" class="icon-sm"></i> ${p.discount ? 'แก้ส่วนลด' : 'ส่วนลด'}</button>`;
        return `
                ${p.discount ? RFBill.rows({ subtotal: p.total, discount: p.discount.amount }) : ''}
                <div class="rf-tab-total" style="margin-top:0"><span>ยอดที่ต้องชำระ</span><b>฿${CFApp.money(total)}</b></div>
                ${tool}
                <div class="sip-field">
                    <label class="sip-label" for="posRecv">รับเงินสดมา (บาท)</label>
                    <input class="sip-input" id="posRecv" type="number" min="${total}" step="1"
                           value="${Math.ceil(total / 100) * 100}" oninput="PosPage.change()">
                </div>
                <div class="rf-tab-total"><span>เงินทอน</span><b id="posChange">฿${CFApp.money(Math.ceil(total / 100) * 100 - total)}</b></div>
                <div class="ds-note" style="margin-top:12px">ลูกค้าจะโอนจ่าย: กด "QR พร้อมเพย์" ระบบออก QR ตามยอดให้ลูกค้าสแกน จ่ายแล้วบิลเข้าครัวเอง</div>`;
    },

    async discount() {
        const p = this.pending;
        const d = await RFBill.draft(p.total, p.discount ? p.discount.amount : 0);
        if (!d || this.pending !== p) return;
        p.discount = d.value > 0 ? d : null;
        this.keepAttempt(p);
        this.repaintPay();
    },
    repaintPay() {
        Drawer.setTitle('รับเงิน · ฿' + CFApp.money(this.due()));
        Drawer.setContent(this.cashHtml());
        this.loadMethods();
        this.publish();
    },

    /** ปุ่มรับเงินตามช่องทางที่ใช้ได้ตอนนี้ (Beam ล่ม → ปุ่ม Beam หาย QR ของร้านกลับมา) */
    footerHtml(m) {
        const pm = (m && m.methods) || { cash: true, staticQr: true };
        const bolt = RFPay.boltDevices();
        const B = (cls, fn, icon, label) => `<button class="btn ${cls}" onclick="PosPage.${fn}"><i data-lucide="${icon}" class="icon-sm"></i> ${label}</button>`;
        return [
            B('btn-outline', 'cancelPay()', 'x', 'ยกเลิก'),
            pm.beamQr ? B('btn-outline', "payBeam('QR')", 'qr-code', 'QR (Beam)') : '',
            pm.boltCard && bolt.length ? B('btn-outline', "payBeam('TERMINAL')", 'credit-card', 'บัตรที่เครื่อง Bolt') : '',
            pm.staticQr ? B('btn-outline', 'payQr()', 'qr-code', pm.beamQr ? 'QR ของร้าน' : 'QR พร้อมเพย์') : '',
            pm.cash !== false ? B('btn-primary', 'payCash()', 'banknote', 'รับเงินสด') : '',
        ].join('');
    },
    /** ยกเลิกตอนเลือกวิธีรับเงิน — ยังไม่มีบิล ปิดหน้าต่างแล้วตะกร้ายังอยู่ */
    cancelPay() { Drawer.close(); },

    async loadMethods() {
        const bolt = RFPay.boltDevices();
        const m = await RFPay.methods(bolt.length ? bolt[0].id : null);
        if (!this.pending) return;
        Drawer.setFooter(this.footerHtml(m));
        if (m.methods.boltCard && bolt.length > 1 && !document.getElementById('posBolt')) {
            const host = document.querySelector('.drawer-body');
            if (host) host.insertAdjacentHTML('beforeend', `<div class="sip-field" style="margin-top:12px">
                <label class="sip-label" for="posBolt">เครื่อง Bolt ที่จะส่งยอดไป</label>
                <select class="sip-input" id="posBolt">${bolt.map((d) => `<option value="${CFApp.esc(d.id)}">${CFApp.esc(d.name || d.id)}</option>`).join('')}</select></div>`);
        }
        refreshIcons();
    },

    /** จ่ายผ่าน Beam: สร้างบิลรอชำระ (กดซ้ำได้บิลเดิม) แล้วรอผลจาก Beam */
    async payBeam(channel) {
        const p = this.pending;
        try {
            const bill = await this.createBill('WAITING_PAYMENT');
            if (!bill) return;
            const sel = document.getElementById('posBolt');
            const boltDeviceId = channel === 'TERMINAL' ? (sel ? sel.value : (RFPay.boltDevices()[0] || {}).id) : null;
            await RFPay.run(bill.orderId, channel, {
                boltDeviceId,
                onDone: (r) => this.done(`บิล ${bill.orderNo} ชำระแล้ว (${r.method === 'CARD' ? 'บัตร' : r.method === 'EWALLET' ? 'e-wallet' : 'QR'}) · ส่งเข้าครัวแล้ว`),
                // ล้ม/ยกเลิก → กลับหน้าเลือกวิธีรับเงินของบิลเดิม (เงินสดหลังจากนี้ก็ใช้บิลเดียวกัน)
                onBack: () => {
                    this.pending = p;
                    this.repaintPay();
                },
            });
        } catch (err) { showToast(err.message || 'รับเงินไม่สำเร็จ', 'error', 5000); }
    },

    change() {
        const v = Number(document.getElementById('posRecv').value) || 0;
        document.getElementById('posChange').textContent = '฿' + CFApp.money(Math.max(0, v - this.due()));
    },

    /** สร้างบิลจ่ายก่อน (ช่องทาง POS) ส่งไปรอชำระในคำขอเดียว — กดซ้ำด้วย uuid เดิมได้บิลเดิม */
    async createBill(submitAs) {
        const p = this.pending;
        const send = () => CFStore.cmd('post', '/api/orders', {
            clientUuid: p.uuid, channel: 'POS', submitAs, expectTotal: p.total,
            paymentMethod: submitAs === 'WAITING_CASH' ? 'CASH' : 'QR',
            diningOption: this.dining,
            tableLabel: this.dining === 'DINE_IN' && this.tableLabel.trim() ? this.tableLabel.trim() : undefined,
            cart: p.cart.map((l) => ({ productId: l.productId, serveType: l.serveType, qty: l.qty,
                mods: l.mods.map((m) => ({ optionId: m.optionId })) })),
            discount: p.discount ? { type: p.discount.type, value: p.discount.value, reason: p.discount.reason } : undefined,
        });
        let bill = await send();
        if (bill.duplicate && ['CANCELLED', 'VOIDED', 'REFUNDED'].includes(bill.status)) {
            p.uuid = crypto.randomUUID();                 // บิลเก่าถูกยกเลิกไปแล้ว — ออกบิลใหม่
            this.keepAttempt(p);
            bill = await send();
        }
        if (bill.duplicate && this.PAID_STATES.includes(bill.status)) {
            // บิลของตะกร้านี้รับเงินไปแล้ว (คำตอบครั้งก่อนหาย) — ไม่เก็บซ้ำ และไม่ล้างตะกร้า
            // ถ้าเป็นลูกค้าคนใหม่ที่สั่งเหมือนกัน กดรับเงินอีกครั้งจะได้บิลใหม่
            this.saveAttempt(null);
            this.pending = null;
            Drawer.close();
            showToast(`บิล ${bill.orderNo} ชำระแล้วตั้งแต่ครั้งก่อน — ไม่ต้องเก็บเงินซ้ำ (ลูกค้าคนใหม่ให้กดรับเงินอีกครั้ง)`, 'warning', 9000);
            return null;
        }
        p.billed = true;
        this.keepAttempt(p);
        if (bill.duplicate && Math.abs(bill.total - this.due()) > 0.005) {
            p.discount = bill.total < p.total ? { amount: Math.round((p.total - bill.total) * 100) / 100 } : null;
            this.keepAttempt(p);
            this.repaintPay();
            showToast(`บิล ${bill.orderNo} ออกไว้แล้วที่ยอด ฿${CFApp.money(bill.total)} — ตรวจยอดก่อนรับเงิน`, 'warning', 7000);
            return null;
        }
        return bill;
    },
    PAID_STATES: ['PAID', 'SENT_TO_KITCHEN', 'PREPARING', 'READY', 'SERVED', 'COMPLETED'],

    async payCash() {
        const p = this.pending;
        const recv = Number(document.getElementById('posRecv').value);
        const due = this.due();
        if (!(recv >= due)) { showToast('รับเงินน้อยกว่ายอดที่ต้องชำระ', 'error'); return; }
        try {
            const bill = await this.createBill('WAITING_CASH');
            if (!bill) return;
            const ok = await CFOrders.transition(bill.orderId, 'PAID', { received: recv, method: 'CASH' });
            // คำตอบหายกลางทางได้ — ถามสถานะจริงก่อนบอกว่าไม่สำเร็จ
            if (ok === false && !(await this.isPaid(bill.orderId))) return;   // บิลยังอยู่ที่คิวรอชำระ — ไม่หาย
            this.done(`บิล ${bill.orderNo} ส่งเข้าครัวแล้ว · ทอน ฿${CFApp.money(recv - due)}`);
        } catch (err) { showToast(err.message || 'บันทึกไม่สำเร็จ', 'error', 5000); }
    },

    async isPaid(orderId) {
        try {
            const r = await CFApi.get('/api/orders/' + encodeURIComponent(orderId));
            return this.PAID_STATES.includes(r.orders[0].status);
        } catch (err) { return false; }
    },

    /** เสียงบอกขั้นตอนสแกนสลิป — ชุดเดียวกับคีออสก์ (shared/rf-voice-cues.js) · หน้านี้เป็นไทยเสมอ · id เป็นอาร์เรย์ = เล่นต่อกัน */
    cue(id, append) {
        const c = CFStore.settings() || {};
        if (!id || c.voiceEnabled === false || !window.RFVoice) return;
        RFVoice.playSeq([].concat(id), {
            lang: 'th',
            volume: (c.voiceVolume == null ? 80 : c.voiceVolume) / 100,
            tts: c.voiceTts !== false,
            interrupt: !append && c.voiceInterrupt !== false,
        });
    },
    loadVoiceFiles() {
        if (!window.RFVoice) return;
        CFApi.get('/api/voice/files').then((r) => RFVoice.setAvailable(r.files)).catch(() => { /* ไม่รู้ก็ลองไฟล์เอง */ });
    },

    async payQr() {
        try {
            const bill = await this.createBill('WAITING_PAYMENT');
            if (!bill) return;
            const qr = await CFApi.post('/api/orders/' + encodeURIComponent(bill.orderId) + '/qr', {});
            this.cue('01_scan_qr');                 // ให้ลูกค้าสแกน QR จ่าย
            const cart = this.pending.cart;
            this.pending = null;
            this.saveAttempt(null);
            this.panel.reset();
            this.publish({ qr: qr.svg, total: qr.amount });
            Drawer.setTitle('ให้ลูกค้าสแกนจ่าย · บิล ' + CFApp.esc(bill.orderNo));
            Drawer.setContent(`<div style="text-align:center">
                <div class="rf-pos-qr">${qr.svg}</div>
                <div class="rf-tab-total" style="justify-content:center;gap:12px"><span>ยอด</span><b>฿${CFApp.money(qr.amount)}</b></div>
                <div class="ds-note">จ่ายแล้วบิลเข้าครัวเอง · หรือสแกนสลิปของลูกค้าด้านล่าง</div>
                <div id="posSlip" style="margin-top:12px"></div></div>`);
            this.mountSlip({ orderId: bill.orderId, orderNo: bill.orderNo, cart }, qr.payload);
            Drawer.setFooter(`<button class="btn btn-outline" onclick="PosPage.cancelQr()"><i data-lucide="x" class="icon-sm"></i> ยกเลิกบิล</button>
                <button class="btn btn-primary" onclick="Drawer.close()">เสร็จ</button>`);
            refreshIcons();
        } catch (err) { showToast(err.message || 'ออก QR ไม่สำเร็จ', 'error', 5000); }
    },

    /* ── สแกนสลิปที่หน้า QR ──
       ตัวสแกนอยู่ใน rf-slip-scan.js (ใช้ร่วมกับหน้ารับเงิน) — ส่ง "ภาพ" ไปให้เซิร์ฟเวอร์ตรวจ (endpoint เดียวกับคีออสก์)
       ผ่านครบกฎ + ร้านตั้ง slipMode=auto → PAID · ไม่งั้นเข้าคิวตรวจของแคชเชียร์ */
    mountSlip(bill, payload) {
        const b = this._qrBill = { ...bill };
        this._slip = RFSlipScan.mount(document.getElementById('posSlip'), {
            orderId: b.orderId, ownPayload: payload, autoStart: true,
            cue: (id) => this.cue(id),
            onPaid: () => { this._qrBill = null; this.done('บิล ' + b.orderNo + ' ชำระแล้ว (สลิปผ่าน) · ส่งเข้าครัวแล้ว'); },
            onReview: (r) => {
                this._qrBill = null;
                Drawer.close();
                const got = r.parsed || {};
                showToast('บิล ' + b.orderNo + ' รอตรวจสลิป (ยอดในสลิป ฿' + CFApp.money(got.amount || 0) +
                          ' / ยอดบิล ฿' + CFApp.money(r.expected) + ') — ตรวจที่คิวรอชำระ', 'warning', 8000);
            },
        });
    },
    stopCam() { if (this._slip) { this._slip.stop(); this._slip = null; } },

    /** ยกเลิกบิล QR ที่ลูกค้ายังไม่จ่าย — บิลถูกยกเลิก (ไม่เข้าครัว) และคืนตะกร้าให้คีย์ต่อ */
    async cancelQr() {
        const b = this._qrBill;
        if (!b) { Drawer.close(); return; }
        this.stopCam();
        const ok = await CFOrders.transition(b.orderId, 'CANCELLED', { reason: 'แคชเชียร์ยกเลิกก่อนลูกค้าจ่าย (POS)' });
        if (ok === false) return;        // จ่ายไปแล้วหรือยกเลิกไม่ได้ — บิลยังอยู่ ไม่ล้างหน้าจอ
        this._qrBill = null;
        Drawer.close();
        this.panel.restore(b.cart);
        showToast('ยกเลิกบิล ' + b.orderNo + ' แล้ว — ตะกร้าคืนให้', 'success', 4000);
    },

    done(msg) {
        this.saveAttempt(null);
        this.pending = null;
        this.tableLabel = '';
        Drawer.close();
        this.panel.reset();
        showToast(msg, 'success', 5000);
    },

    /** ป้ายตัวเลขบนปุ่ม "คิวรอชำระ" — บิลที่รอเงินสด/รอตรวจการชำระ */
    paintQueue() {
        const n = CFStore.all('orders').filter((o) => ['WAITING_CASH', 'WAITING_PAYMENT', 'PAYMENT_REVIEW', 'PAYMENT_TIMEOUT', 'PAYMENT_FAILED'].includes(o.status)).length;
        const b = document.getElementById('posQueueN');
        if (b) { b.textContent = n; b.hidden = !n; }
    },

    boot() {
        CFApp.boot({ page: 'pos' });
        this.loadVoiceFiles();
        const host = document.getElementById('posHost');
        if (CFStore.mode !== 'api') {
            host.innerHTML = `<div class="ds-empty-state"><div class="ds-empty-state-title">POS ต้องต่อเครื่องแม่ข่ายของสาขา</div>
                <div class="ds-empty-state-desc">โหมดเดโมบนเบราว์เซอร์ใช้คีออสก์แทนได้</div></div>`;
            return;
        }
        document.getElementById('posSub').textContent = 'คีย์ออเดอร์แทนลูกค้า · จ่ายก่อนแล้วเข้าครัว';
        this.panel = RFOrderPanel.create({
            host,
            data: () => CFStore.db,
            submitLabel: 'รับเงิน',
            rich: true,
            persistKey: 'pos',
            headHtml: () => this.headHtml(),
            onSubmit: (cart, total) => this.onSubmit(cart, total),
            onRender: () => {
                // ล้างตะกร้าเอง = เลิกการขายนั้น (ไม่นับตอนเพิ่งเปิดหน้า ที่ตะกร้ายังไม่ถูกคืน)
                const n = this.panel ? this.panel.cart.length : 0;
                if (n) this._hadCart = true;
                else if (this._hadCart) { this._hadCart = false; this.saveAttempt(null); }
                this.publish();
            },
        });
        this.panel.restoreSaved() || this.panel.render();
        // เมนูเปลี่ยน (ของหมด) จากเครื่องอื่น — วาดใหม่ ตะกร้ายังอยู่
        CFStore.subscribe(() => { if (!document.querySelector('.rf-op-sheet')) this.panel.render(); this.paintShift(); this.paintQueue(); });
        this.paintShift();
        this.paintQueue();
    },
};

window.PosPage = PosPage;
CFBoot.ready(() => PosPage.boot());
