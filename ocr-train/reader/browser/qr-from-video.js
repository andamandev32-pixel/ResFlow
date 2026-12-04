/**
 * อ่าน QR สลิปจากกล้องหนึ่งเฟรม — ก๊อปจาก CFApp.qrFromVideo (app/js/cf-app.js) ทำเป็นฟังก์ชันเดี่ยว
 * ต้องโหลด jsQR.js ก่อน (window.jsQR) · เรียกทุก ~200 ms โดยส่ง tick เพิ่มทีละ 1
 *   tick คู่ = ทั้งภาพย่อกว้าง 800 · tick คี่ = กลางภาพ 60% ความละเอียดเต็ม (QR สลิปเล็ก)
 * คืน { data, canvas, full } — data = ข้อความใน QR หรือ null → ส่งต่อ CFSlip.parse(data) (shared/cf-slip.js)
 */
(function (root) {
    'use strict';
    let c = null;
    root.qrFromVideo = function qrFromVideo(video, tick) {
        const vw = video.videoWidth, vh = video.videoHeight;
        if (!vw || !root.jsQR) return { data: null };
        c = c || document.createElement('canvas');
        const ctx = c.getContext('2d', { willReadFrequently: true });
        const full = tick % 2 === 0 || vw < 1000;
        if (full) {
            const s = Math.min(1, 800 / vw);
            c.width = Math.round(vw * s); c.height = Math.round(vh * s);
            ctx.drawImage(video, 0, 0, c.width, c.height);
        } else {
            const cw = Math.round(vw * 0.6), ch = Math.round(vh * 0.6);
            const s = Math.min(1, 1200 / cw);
            c.width = Math.round(cw * s); c.height = Math.round(ch * s);
            ctx.drawImage(video, (vw - cw) / 2, (vh - ch) / 2, cw, ch, 0, 0, c.width, c.height);
        }
        const img = ctx.getImageData(0, 0, c.width, c.height);
        const code = root.jsQR(img.data, img.width, img.height, { inversionAttempts: 'attemptBoth' });
        return { data: code && code.data ? code.data : null, canvas: c, full };
    };
})(typeof self !== 'undefined' ? self : this);
