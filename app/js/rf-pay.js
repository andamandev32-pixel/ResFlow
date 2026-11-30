/**
 * ResFlow — ตัวช่วยรับเงินผ่าน Beam บนหน้าพนักงาน (POS · หน้าโต๊ะ)
 * ------------------------------------------------------------
 * เริ่มเก็บเงิน → แสดงใน drawer (QR ให้ลูกค้าสแกน / "แตะบัตรที่เครื่อง Bolt") → ถามสถานะทุก 2 วินาที
 * ตัวตัดสินว่าจ่ายแล้วคือเซิร์ฟเวอร์ (ถาม Beam เอง) — หน้านี้แค่รอผล
 * ใช้ Drawer / showToast ของ design system (หน้าพนักงานเท่านั้น ไม่ใช้บนคีออสก์)
 */
const RFPay = {
    _t: null,

    async methods(deviceId) {
        try { return await CFApi.get('/api/payments/methods' + (deviceId ? '?deviceId=' + encodeURIComponent(deviceId) : '')); }
        catch (err) { return { methods: { cash: true, staticQr: true, beamQr: false, boltCard: false }, beamOnline: false }; }
    },

    /** เครื่องที่ผูก Beam Bolt แล้ว — พนักงานเลือกว่าจะส่งยอดไปเครื่องไหน */
    boltDevices() { return CFStore.all('devices').filter((d) => d.boltPaired); },

    /**
     * เริ่มรับเงินแล้วแสดงผลใน drawer ที่เปิดอยู่
     * @param {string} orderId
     * @param {'QR'|'TERMINAL'} channel
     * @param {{boltDeviceId?:string, onDone:Function, onBack:Function}} opts
     */
    async run(orderId, channel, opts) {
        clearInterval(this._t);
        let ch;
        try {
            ch = await CFApi.post('/api/orders/' + encodeURIComponent(orderId) + '/charges',
                { channel, boltDeviceId: opts.boltDeviceId || undefined });
        } catch (err) {
            showToast(err.message || 'เริ่มรับเงินไม่สำเร็จ', 'error', 5000);
            return false;
        }
        const e = CFApp.esc;
        const dev = channel === 'TERMINAL' ? (CFStore.byId('devices', opts.boltDeviceId) || {}) : null;
        Drawer.setTitle(channel === 'QR' ? 'ให้ลูกค้าสแกนจ่าย' : 'แตะบัตรที่เครื่อง Bolt');
        Drawer.setContent(`<div style="text-align:center">
            ${channel === 'QR'
                ? (ch.display.imageBase64
                    ? `<img class="rf-pay-qr" alt="QR พร้อมเพย์" src="data:image/png;base64,${ch.display.imageBase64}">`
                    : '<div class="ds-note">แสดง QR ไม่ได้ — ใช้วิธีอื่น</div>')
                : `<div class="rf-pay-tap"><i data-lucide="smartphone-nfc"></i></div>
                   <div class="ds-note">ส่งยอดไปที่เครื่อง ${e(dev.name || opts.boltDeviceId || '')} แล้ว — ให้ลูกค้าแตะบัตรหรือสแกนที่เครื่อง</div>`}
            <div class="rf-tab-total" style="justify-content:center;gap:12px"><span>ยอด</span><b>฿${CFApp.money(ch.amount)}</b></div>
            <div class="rf-pay-state" id="rfPayState"><i data-lucide="loader"></i> รอการชำระ · เหลือ <b id="rfPayLeft">—</b> วินาที</div>
        </div>`);
        Drawer.setFooter(`<button class="btn btn-outline" onclick="RFPay.cancel('${e(orderId)}','${e(ch.chargeId)}')">
                <i data-lucide="x" class="icon-sm"></i> ยกเลิก / เปลี่ยนวิธี</button>`);
        refreshIcons();
        this._back = opts.onBack;

        let n = 0;
        this._t = setInterval(async () => {
            const left = Math.max(0, Math.round((new Date(ch.expiresAt) - Date.now()) / 1000));
            const el = document.getElementById('rfPayLeft');
            if (!el) { clearInterval(this._t); return; }          // drawer ถูกปิดไปแล้ว
            el.textContent = left;
            if (++n % 2) return;
            try {
                const r = await CFApi.get('/api/orders/' + encodeURIComponent(orderId) + '/charges/' + encodeURIComponent(ch.chargeId));
                if (r.status === 'SUCCEEDED') {
                    clearInterval(this._t);
                    await CFStore.refresh();
                    opts.onDone(r);
                } else if (r.status !== 'PENDING') {
                    clearInterval(this._t);
                    const why = { FAILED: 'ชำระไม่สำเร็จ', EXPIRED: 'หมดเวลา', CANCELED: 'ยกเลิกแล้ว' }[r.status] || r.status;
                    const st = document.getElementById('rfPayState');
                    if (st) st.innerHTML = '<i data-lucide="alert-triangle"></i> ' + why + ' — เลือกวิธีชำระใหม่';
                    Drawer.setFooter('<button class="btn btn-primary" onclick="RFPay.back()">เลือกวิธีชำระใหม่</button>');
                    refreshIcons();
                    await CFStore.refresh();
                }
            } catch (err) { /* ถามรอบหน้าใหม่ */ }
        }, 1000);
        return true;
    },

    async cancel(orderId, chargeId) {
        clearInterval(this._t);
        await CFApi.post('/api/orders/' + encodeURIComponent(orderId) + '/charges/' + encodeURIComponent(chargeId) + '/cancel', {})
            .catch(() => {});
        await CFStore.refresh();
        this.back();
    },
    back() { clearInterval(this._t); if (this._back) this._back(); },
};

window.RFPay = RFPay;
