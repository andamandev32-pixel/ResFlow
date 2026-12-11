/**
 * ResFlow — สแกนสลิปด้วยกล้องบนหน้าพนักงาน (POS · รายการออเดอร์)
 *
 * ยกมาจาก page-pos.js เพื่อให้สองหน้าใช้ตัวเดียวกัน — ส่ง "ภาพ" ไปให้เซิร์ฟเวอร์ตรวจ
 * (POST /api/orders/:id/slip เหมือนคีออสก์) เบราว์เซอร์ไม่ตัดสินเอง
 *
 *   const scan = RFSlipScan.mount(hostEl, {
 *       orderId, ownPayload,          // ownPayload = ข้อความใน QR ของร้านเอง (กันสแกนตัวเองสะท้อนเข้ากล้อง)
 *       onPaid(r),                    // สลิปผ่าน/บิลจ่ายแล้ว (r = ผลจากเซิร์ฟเวอร์ หรือ { already: true })
 *       onReview(r),                  // ส่งเข้าคิวตรวจ (บิลรอโอนเท่านั้น — บิลรอเงินสดไม่มีทางนี้)
 *       cue(ids),                     // เสียงบอกขั้นตอน (ไม่ใส่ก็ได้)
 *   });
 *   scan.stop();                      // ปิดกล้อง — เรียกตอนปิด drawer
 */
(function (root) {
    'use strict';

    function mount(host, opts) {
        const cue = opts.cue || (() => {});
        const st = { cam: null, timer: null, snapping: false, host };
        // id ไม่ซ้ำต่อชุด — ในหน้าเดียวมีได้ชุดเดียวอยู่แล้ว แต่กันชนกับ element อื่น
        const vid = 'rfSlipV', msgId = 'rfSlipMsg', snapId = 'rfSlipSnap';

        const idle = (msg) => {
            if (!st.host.isConnected) return;
            st.host.innerHTML = (msg ? `<div class="ds-note" style="margin-bottom:8px">${msg}</div>` : '') +
                `<button class="btn btn-outline" data-rf-slip="start"><i data-lucide="camera" class="icon-sm"></i> สแกนสลิป</button>`;
            st.host.querySelector('[data-rf-slip=start]').onclick = start;
            if (root.refreshIcons) root.refreshIcons();
        };

        const stop = (back) => {
            clearInterval(st.timer);
            if (st.cam) { st.cam.getTracks().forEach((t) => t.stop()); st.cam = null; }
            if (back) idle();
        };

        async function start() {
            if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
                idle('เครื่องนี้ใช้กล้องไม่ได้ (ต้องเปิดผ่าน HTTPS หรือ localhost)');
                return;
            }
            try {
                st.cam = await navigator.mediaDevices.getUserMedia({
                    video: { facingMode: 'environment', width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false });
            } catch (err) {
                idle('เปิดกล้องไม่ได้ — อนุญาตการใช้กล้องแล้วลองใหม่');
                return;
            }
            st.host.innerHTML = `<video id="${vid}" autoplay playsinline muted style="width:100%;border-radius:8px;background:#000;max-height:260px;object-fit:contain"></video>
                <div id="${msgId}" class="ds-note" style="margin:8px 0">วางสลิปให้เห็นทั้งใบ (ยอด วันที่ ชื่อผู้รับ) — ระบบถ่ายให้เอง หรือกด "ถ่าย"</div>
                <div style="display:flex;gap:8px">
                    <button class="btn btn-outline" data-rf-slip="close">ปิดกล้อง</button>
                    <button class="btn btn-primary" id="${snapId}"><i data-lucide="camera" class="icon-sm"></i> ถ่าย</button>
                </div>`;
            st.host.querySelector('[data-rf-slip=close]').onclick = () => stop(true);
            document.getElementById(snapId).onclick = snap;
            const v = document.getElementById(vid);
            v.srcObject = st.cam;
            v.play().catch(() => {});
            if (root.refreshIcons) root.refreshIcons();
            autoScan();
            cue('02_show_slip');                    // กล้องพร้อม — ให้ลูกค้ายกสลิปเข้ากล้อง
        }

        /** เห็น QR บนสลิปเมื่อไร ถ่ายส่งตรวจเอง (เหมือนคีออสก์) · ถ่ายแล้วไม่ผ่าน = รอให้สลิปพ้นกรอบก่อนค่อยถ่ายซ้ำ */
        async function autoScan() {
            clearInterval(st.timer);
            if (!root.jsQR) {
                try {
                    await new Promise((ok, fail) => {
                        const s = document.createElement('script');
                        s.src = 'vendor/jsQR.js'; s.onload = ok; s.onerror = fail;
                        document.head.appendChild(s);
                    });
                } catch { return; }                  // โหลดไม่ได้ = ใช้ปุ่ม "ถ่าย" ตามเดิม
            }
            let tick = 0, armed = true, lastSeen = 0;
            st.timer = setInterval(() => {
                const v = document.getElementById(vid);
                if (!v) { clearInterval(st.timer); return; }
                if (st.snapping || !v.videoWidth) return;
                const code = qrFromVideo(v, tick++);
                // QR ของร้านเองสะท้อนเข้ากล้อง/ไม่ใช่ QR สลิป → ไม่นับ
                const slip = code && code !== opts.ownPayload && (!root.CFSlipRules || root.CFSlipRules.parseSlipQr(code));
                if (slip) { lastSeen = Date.now(); if (armed) { armed = false; snap(); } }
                else if (!armed && Date.now() - lastSeen > 1200) armed = true;
            }, 250);
        }

        function qrFromVideo(v, tick) {
            const vw = v.videoWidth, vh = v.videoHeight;
            const c = st.cv || (st.cv = document.createElement('canvas'));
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
            const r = root.jsQR(img.data, img.width, img.height, { inversionAttempts: 'attemptBoth' });
            return r && r.data ? r.data : null;
        }

        async function snap() {
            const v = document.getElementById(vid);
            if (!v || !v.videoWidth || st.snapping) return;
            st.snapping = true;
            const btn = document.getElementById(snapId), msg = document.getElementById(msgId);
            if (btn) btn.disabled = true;
            if (msg) msg.textContent = 'กำลังตรวจสอบสลิป…';
            try {
                const c = document.createElement('canvas');
                const s = Math.min(1, 1600 / v.videoWidth);
                c.width = Math.round(v.videoWidth * s); c.height = Math.round(v.videoHeight * s);
                c.getContext('2d').drawImage(v, 0, 0, c.width, c.height);
                const blob = await new Promise((ok) => c.toBlob(ok, 'image/jpeg', 0.92));
                const r = await root.CFApi.upload('/api/orders/' + encodeURIComponent(opts.orderId) + '/slip', blob, 'slip.jpg');
                if (r.outcome === 'PAID') {
                    cue(['03_slip_detected_pass', '05_success']);
                    stop();
                    opts.onPaid(r);
                    return;
                }
                const got = r.parsed || {};
                if (r.outcome === 'REVIEW') {
                    cue(['04_slip_detected_nopass', '07_invalid_slip']);
                    stop();
                    if (opts.onReview) opts.onReview(r);
                    return;
                }
                const bad = (r.checks || []).find((x) => x.level === 'FAIL') || (r.checks || []).find((x) => !x.ok);
                const why = r.verdict === 'FAIL' && bad ? bad.msg
                    : got.amount == null ? 'อ่านยอดเงินไม่ออก ถือสลิปนิ่ง ๆ ให้เห็นยอด'
                    : 'อ่านสลิปไม่ชัด ลองถ่ายใหม่';
                if (msg) msg.textContent = why + (r.triesLeft ? ' · ลองได้อีก ' + r.triesLeft + ' ครั้ง' : '');
                // สลิปไม่ตรงจริง → 07 ติดต่อแคชเชียร์ · แค่อ่านไม่ครบ/ไม่ชัด → 06 ให้แสดงใหม่
                cue(['04_slip_detected_nopass', r.verdict === 'FAIL' && bad ? '07_invalid_slip' : '06_retry']);
            } catch (err) {
                const os = err.data && err.data.orderStatus;
                if (os === 'PAID' || os === 'SENT_TO_KITCHEN') {
                    cue(['03_slip_detected_pass', '05_success']);
                    stop();
                    opts.onPaid({ already: true });
                    return;
                }
                if (msg) msg.textContent = err.message || 'ส่งสลิปไม่สำเร็จ';
            } finally {
                st.snapping = false;
                const b = document.getElementById(snapId);
                if (b) b.disabled = false;
            }
        }

        idle();
        return { stop: () => stop(false) };
    }

    root.RFSlipScan = { mount };
})(window);
