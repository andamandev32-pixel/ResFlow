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

    /** กด "รับเงิน" ที่แผง → เปิดหน้าต่างเลือกวิธีรับเงิน (ยังไม่สร้างบิล) */
    onSubmit(cart, total) {
        this.pending = { cart, total, uuid: crypto.randomUUID() };
        Drawer.open({
            title: 'รับเงิน · ฿' + CFApp.money(total),
            width: '460px',
            contentHtml: this.cashHtml(total),
            footerHtml: this.footerHtml(null),
            onOpen: () => { refreshIcons(); this.loadMethods(); },
            onClose: () => { this.pending = null; this.stopCam(); },
        });
        return false;     // ยังไม่ล้างตะกร้า — ล้างเมื่อสร้างบิลสำเร็จ
    },
    cashHtml(total) {
        return `
                <div class="rf-tab-total" style="margin-top:0"><span>ยอดที่ต้องชำระ</span><b>฿${CFApp.money(total)}</b></div>
                <div class="sip-field">
                    <label class="sip-label" for="posRecv">รับเงินสดมา (บาท)</label>
                    <input class="sip-input" id="posRecv" type="number" min="${total}" step="1"
                           value="${Math.ceil(total / 100) * 100}" oninput="PosPage.change()">
                </div>
                <div class="rf-tab-total"><span>เงินทอน</span><b id="posChange">฿${CFApp.money(Math.ceil(total / 100) * 100 - total)}</b></div>
                <div class="ds-note" style="margin-top:12px">ลูกค้าจะโอนจ่าย: กด "QR พร้อมเพย์" ระบบออก QR ตามยอดให้ลูกค้าสแกน จ่ายแล้วบิลเข้าครัวเอง</div>`;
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
            const sel = document.getElementById('posBolt');
            const boltDeviceId = channel === 'TERMINAL' ? (sel ? sel.value : (RFPay.boltDevices()[0] || {}).id) : null;
            await RFPay.run(bill.orderId, channel, {
                boltDeviceId,
                onDone: (r) => this.done(`บิล ${bill.orderNo} ชำระแล้ว (${r.method === 'CARD' ? 'บัตร' : r.method === 'EWALLET' ? 'e-wallet' : 'QR'}) · ส่งเข้าครัวแล้ว`),
                // ล้ม/ยกเลิก → กลับหน้าเลือกวิธีรับเงินของบิลเดิม (เงินสดหลังจากนี้ก็ใช้บิลเดียวกัน)
                onBack: () => {
                    this.pending = p;
                    Drawer.setTitle('รับเงิน · ฿' + CFApp.money(p.total));
                    Drawer.setContent(this.cashHtml(p.total));
                    this.loadMethods();
                },
            });
        } catch (err) { showToast(err.message || 'รับเงินไม่สำเร็จ', 'error', 5000); }
    },

    change() {
        const v = Number(document.getElementById('posRecv').value) || 0;
        document.getElementById('posChange').textContent = '฿' + CFApp.money(Math.max(0, v - this.pending.total));
    },

    /** สร้างบิลจ่ายก่อน (ช่องทาง POS) ส่งไปรอชำระในคำขอเดียว — กดซ้ำด้วย uuid เดิมได้บิลเดิม */
    async createBill(submitAs) {
        const p = this.pending;
        return CFStore.cmd('post', '/api/orders', {
            clientUuid: p.uuid, channel: 'POS', submitAs, expectTotal: p.total,
            paymentMethod: submitAs === 'WAITING_CASH' ? 'CASH' : 'QR',
            diningOption: this.dining,
            tableLabel: this.dining === 'DINE_IN' && this.tableLabel.trim() ? this.tableLabel.trim() : undefined,
            cart: p.cart.map((l) => ({ productId: l.productId, serveType: l.serveType, qty: l.qty,
                mods: l.mods.map((m) => ({ optionId: m.optionId })) })),
        });
    },

    async payCash() {
        const p = this.pending;
        const recv = Number(document.getElementById('posRecv').value);
        if (!(recv >= p.total)) { showToast('รับเงินน้อยกว่ายอดที่ต้องชำระ', 'error'); return; }
        try {
            const bill = await this.createBill('WAITING_CASH');
            const ok = await CFOrders.transition(bill.orderId, 'PAID', { received: recv, method: 'CASH' });
            if (ok === false) return;        // บิลยังอยู่ที่คิวรอชำระของแคชเชียร์ — ไม่หาย
            this.done(`บิล ${bill.orderNo} ส่งเข้าครัวแล้ว · ทอน ฿${CFApp.money(recv - p.total)}`);
        } catch (err) { showToast(err.message || 'บันทึกไม่สำเร็จ', 'error', 5000); }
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
            const qr = await CFApi.post('/api/orders/' + encodeURIComponent(bill.orderId) + '/qr', {});
            this.cue('01_scan_qr');                 // ให้ลูกค้าสแกน QR จ่าย
            this._qrPayload = qr.payload;
            const cart = this.pending.cart;
            this.pending = null;
            this.panel.reset();
            Drawer.setTitle('ให้ลูกค้าสแกนจ่าย · บิล ' + CFApp.esc(bill.orderNo));
            Drawer.setContent(`<div style="text-align:center">
                <div class="rf-pos-qr">${qr.svg}</div>
                <div class="rf-tab-total" style="justify-content:center;gap:12px"><span>ยอด</span><b>฿${CFApp.money(qr.amount)}</b></div>
                <div class="ds-note">จ่ายแล้วบิลเข้าครัวเอง · หรือสแกนสลิปของลูกค้าด้านล่าง</div>
                <div id="posSlip" style="margin-top:12px"></div></div>`);
            this.slipIdle();
            this._qrBill = { orderId: bill.orderId, orderNo: bill.orderNo, cart };
            Drawer.setFooter(`<button class="btn btn-outline" onclick="PosPage.cancelQr()"><i data-lucide="x" class="icon-sm"></i> ยกเลิกบิล</button>
                <button class="btn btn-primary" onclick="Drawer.close()">เสร็จ</button>`);
            refreshIcons();
        } catch (err) { showToast(err.message || 'ออก QR ไม่สำเร็จ', 'error', 5000); }
    },

    /* ── สแกนสลิปที่หน้า QR ──
       ส่ง "ภาพ" ไปให้เซิร์ฟเวอร์ตรวจ (endpoint เดียวกับคีออสก์) — เบราว์เซอร์ไม่ตัดสินเอง
       ผ่านครบกฎ + ร้านตั้ง slipMode=auto → PAID · ไม่งั้นเข้าคิวตรวจของแคชเชียร์ */
    slipBox() { return document.getElementById('posSlip'); },
    slipIdle(msg) {
        const el = this.slipBox(); if (!el) return;
        el.innerHTML = (msg ? `<div class="ds-note" style="margin-bottom:8px">${msg}</div>` : '') +
            `<button class="btn btn-outline" onclick="PosPage.startCam()"><i data-lucide="camera" class="icon-sm"></i> สแกนสลิป</button>`;
        refreshIcons();
    },
    async startCam() {
        const el = this.slipBox(); if (!el) return;
        if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
            this.slipIdle('เครื่องนี้ใช้กล้องไม่ได้ (ต้องเปิดผ่าน HTTPS หรือ localhost) — ตรวจสลิปที่หน้าแคชเชียร์แทน');
            return;
        }
        try {
            this._cam = await navigator.mediaDevices.getUserMedia({
                video: { facingMode: 'environment', width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false });
        } catch (err) {
            this.slipIdle('เปิดกล้องไม่ได้ — อนุญาตการใช้กล้อง หรือตรวจสลิปที่หน้าแคชเชียร์แทน');
            return;
        }
        el.innerHTML = `<video id="posCamV" autoplay playsinline muted style="width:100%;border-radius:8px;background:#000;max-height:260px;object-fit:contain"></video>
            <div id="posSlipMsg" class="ds-note" style="margin:8px 0">วางสลิปให้เห็นทั้งใบ (ยอด วันที่ ชื่อผู้รับ) — ระบบถ่ายให้เอง หรือกด "ถ่าย"</div>
            <div style="display:flex;gap:8px">
                <button class="btn btn-outline" onclick="PosPage.stopCam(true)">ปิดกล้อง</button>
                <button class="btn btn-primary" id="posSnapBtn" onclick="PosPage.snapSlip()"><i data-lucide="camera" class="icon-sm"></i> ถ่าย</button>
            </div>`;
        const v = document.getElementById('posCamV');
        v.srcObject = this._cam;
        v.play().catch(() => {});
        refreshIcons();
        this.autoScan();
        this.cue('02_show_slip');                   // กล้องพร้อม — ให้ลูกค้ายกสลิปเข้ากล้อง
    },
    /** เห็น QR บนสลิปเมื่อไร ถ่ายส่งตรวจเอง (เหมือนคีออสก์) · ถ่ายแล้วไม่ผ่าน = รอให้สลิปพ้นกรอบก่อนค่อยถ่ายซ้ำ */
    async autoScan() {
        clearInterval(this._scanT);
        if (!window.jsQR) {
            try {
                await new Promise((ok, fail) => {
                    const s = document.createElement('script');
                    s.src = 'vendor/jsQR.js'; s.onload = ok; s.onerror = fail;
                    document.head.appendChild(s);
                });
            } catch { return; }          // โหลดไม่ได้ = ใช้ปุ่ม "ถ่าย" ตามเดิม
        }
        let tick = 0, armed = true, lastSeen = 0;
        this._scanT = setInterval(() => {
            const v = document.getElementById('posCamV');
            if (!v) { clearInterval(this._scanT); return; }
            if (this._snapping || !v.videoWidth) return;
            const code = this.qrFromVideo(v, tick++);
            // QR ของร้านเองสะท้อนเข้ากล้อง/ไม่ใช่ QR สลิป → ไม่นับ
            const slip = code && code !== this._qrPayload && (!window.CFSlipRules || CFSlipRules.parseSlipQr(code));
            if (slip) { lastSeen = Date.now(); if (armed) { armed = false; this.snapSlip(); } }
            else if (!armed && Date.now() - lastSeen > 1200) armed = true;
        }, 250);
    },
    qrFromVideo(v, tick) {
        const vw = v.videoWidth, vh = v.videoHeight;
        const c = this._qrCv || (this._qrCv = document.createElement('canvas'));
        const g = c.getContext('2d', { willReadFrequently: true });
        const full = tick % 2 === 0 || vw < 1000;      // คี่ = กลางภาพความละเอียดเต็ม (QR บนสลิปเล็ก)
        if (full) {
            const s = Math.min(1, 800 / vw);
            c.width = Math.round(vw * s); c.height = Math.round(vh * s);
            g.drawImage(v, 0, 0, c.width, c.height);
        } else {
            const cw = Math.round(vw * 0.6), ch = Math.round(vh * 0.6), s = Math.min(1, 1200 / cw);
            c.width = Math.round(cw * s); c.height = Math.round(ch * s);
            g.drawImage(v, (vw - cw) / 2, (vh - ch) / 2, cw, ch, 0, 0, c.width, c.height);
        }
        const img = g.getImageData(0, 0, c.width, c.height);
        const r = jsQR(img.data, img.width, img.height, { inversionAttempts: 'attemptBoth' });
        return r && r.data ? r.data : null;
    },
    stopCam(back) {
        clearInterval(this._scanT);
        if (this._cam) { this._cam.getTracks().forEach((t) => t.stop()); this._cam = null; }
        if (back) this.slipIdle();
    },
    async snapSlip() {
        const b = this._qrBill, v = document.getElementById('posCamV');
        if (!b || !v || !v.videoWidth || this._snapping) return;
        this._snapping = true;
        const btn = document.getElementById('posSnapBtn'), msg = document.getElementById('posSlipMsg');
        if (btn) btn.disabled = true;
        if (msg) msg.textContent = 'กำลังตรวจสอบสลิป…';
        try {
            const c = document.createElement('canvas');
            const s = Math.min(1, 1600 / v.videoWidth);
            c.width = Math.round(v.videoWidth * s); c.height = Math.round(v.videoHeight * s);
            c.getContext('2d').drawImage(v, 0, 0, c.width, c.height);
            const blob = await new Promise((ok) => c.toBlob(ok, 'image/jpeg', 0.92));
            const r = await CFApi.upload('/api/orders/' + encodeURIComponent(b.orderId) + '/slip', blob, 'slip.jpg');
            if (r.outcome === 'PAID') {
                this.cue(['03_slip_detected_pass', '05_success']);
                this.stopCam(); this._qrBill = null;
                this.done('บิล ' + b.orderNo + ' ชำระแล้ว (สลิปผ่าน) · ส่งเข้าครัวแล้ว');
                return;
            }
            const got = r.parsed || {};
            if (r.outcome === 'REVIEW') {
                this.cue(['04_slip_detected_nopass', '07_invalid_slip']);
                this.stopCam(); this._qrBill = null;
                Drawer.close();
                showToast('บิล ' + b.orderNo + ' รอตรวจสลิป (ยอดในสลิป ฿' + CFApp.money(got.amount || 0) +
                          ' / ยอดบิล ฿' + CFApp.money(r.expected) + ') — ตรวจที่คิวรอชำระ', 'warning', 8000);
                return;
            }
            const bad = (r.checks || []).find((x) => x.level === 'FAIL') || (r.checks || []).find((x) => !x.ok);
            const why = r.verdict === 'FAIL' && bad ? bad.msg
                : got.amount == null ? 'อ่านยอดเงินไม่ออก ถือสลิปนิ่ง ๆ ให้เห็นยอด'
                : 'อ่านสลิปไม่ชัด ลองถ่ายใหม่';
            if (msg) msg.textContent = why + (r.triesLeft ? ' · ลองได้อีก ' + r.triesLeft + ' ครั้ง' : '');
            // สลิปไม่ตรงจริง → 07 ติดต่อแคชเชียร์ · แค่อ่านไม่ครบ/ไม่ชัด → 06 ให้แสดงใหม่
            this.cue(['04_slip_detected_nopass', r.verdict === 'FAIL' && bad ? '07_invalid_slip' : '06_retry']);
        } catch (err) {
            const st = err.data && err.data.orderStatus;
            if (st === 'PAID' || st === 'SENT_TO_KITCHEN') {
                this.cue(['03_slip_detected_pass', '05_success']);
                this.stopCam(); this._qrBill = null;
                this.done('บิล ' + b.orderNo + ' ชำระแล้ว'); return;
            }
            if (msg) msg.textContent = err.message || 'ส่งสลิปไม่สำเร็จ';
        } finally {
            this._snapping = false;
            if (btn) btn.disabled = false;
        }
    },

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
            headHtml: () => this.headHtml(),
            onSubmit: (cart, total) => this.onSubmit(cart, total),
        });
        this.panel.render();
        // เมนูเปลี่ยน (ของหมด) จากเครื่องอื่น — วาดใหม่ ตะกร้ายังอยู่
        CFStore.subscribe(() => { if (!document.querySelector('.rf-op-sheet')) this.panel.render(); this.paintShift(); this.paintQueue(); });
        this.paintShift();
        this.paintQueue();
    },
};

window.PosPage = PosPage;
CFBoot.ready(() => PosPage.boot());
