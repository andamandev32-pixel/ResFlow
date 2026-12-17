/**
 * ResFlow — สแกนสลิปด้วยกล้องบนหน้าพนักงาน (POS · รับเงิน)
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
 *
 * หน้าตาเดียวกับกล้องคีออสก์ (css/rf-slip-scan.css + CFKioskArt) · ไม่มีปุ่มถ่าย — เห็น QR บนสลิปแล้วถ่ายเอง
 * ปุ่ม "ปิดกล้อง" ไปอยู่ที่แถบล่างของ drawer ข้างปุ่มย้อนกลับ/ยกเลิก (ไม่อยู่ใน drawer = อยู่ใต้ภาพ)
 */
(function (root) {
    'use strict';

    function mount(host, opts) {
        const cue = opts.cue || (() => {});
        const st = { cam: null, timer: null, snapping: false, host, closeBtn: null, failT: null };
        // id ไม่ซ้ำต่อชุด — ในหน้าเดียวมีได้ชุดเดียวอยู่แล้ว แต่กันชนกับ element อื่น
        const vid = 'rfSlipV', boxId = 'rfSlipCam', msgId = 'rfSlipMsg', shotId = 'rfSlipShot';
        const art = root.CFKioskArt;

        /** สถานะกล้อง: starting · scan · checking · fail (เหมือนคีออสก์) */
        const camSet = (state, msg, icon) => {
            const box = document.getElementById(boxId), m = document.getElementById(msgId);
            if (!box || !m) return;
            box.dataset.state = state;
            box.classList.remove('is-found');
            m.innerHTML = art.icon(icon || 'camera') + '<span></span>';
            m.lastElementChild.textContent = msg;
        };
        const AIM = 'วางหน้าจอสลิปในกรอบ — ระบบถ่ายให้เอง';

        /** ม่านรอตอนเซิร์ฟเวอร์กำลังอ่านสลิป */
        const loading = (on) => {
            if (st.veil) { st.veil.remove(); st.veil = null; }
            if (!on) return;
            const v = st.veil = document.createElement('div');
            v.className = 'rf-checking';
            v.setAttribute('role', 'status');
            v.innerHTML = '<i></i><b>กำลังตรวจสลิป…</b><span>กรุณารอสักครู่ ระบบกำลังตรวจยอดเงินและเวลาโอน</span>';
            (st.host.closest('.drawer-panel') || st.host).appendChild(v);
        };

        const removeClose = () => { if (st.closeBtn) { st.closeBtn.remove(); st.closeBtn = null; } };
        const addClose = () => {
            removeClose();
            const b = st.closeBtn = document.createElement('button');
            b.type = 'button';
            b.className = 'btn btn-outline';
            b.textContent = 'ปิดกล้อง';
            b.onclick = () => stop(true);
            const panel = st.host.closest('.drawer-panel');
            const foot = panel && panel.querySelector('.drawer-footer');
            if (foot) foot.insertBefore(b, foot.firstElementChild && foot.firstElementChild.nextSibling);
            else st.host.appendChild(b);
        };

        const idle = (msg) => {
            if (!st.host.isConnected) return;
            st.host.innerHTML = (msg ? `<div class="ds-note" style="margin-bottom:8px">${msg}</div>` : '') +
                `<button class="btn btn-outline" data-rf-slip="start"><i data-lucide="camera" class="icon-sm"></i> สแกนสลิป</button>`;
            st.host.querySelector('[data-rf-slip=start]').onclick = start;
            if (root.refreshIcons) root.refreshIcons();
        };

        const stop = (back) => {
            clearInterval(st.timer);
            clearTimeout(st.failT);
            removeClose();
            loading(false);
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
            // หน้าต่างถูกปิด/เปลี่ยนระหว่างรอสิทธิ์กล้อง → ไม่เปิดค้างไว้
            if (!st.host.isConnected) { stop(); return; }
            const track = st.cam.getVideoTracks()[0];
            const rear = track && track.getSettings && track.getSettings().facingMode === 'environment';
            st.host.innerHTML = `<div class="rf-slipcard">
                    <span aria-hidden="true">${art.slipGuide()}</span>
                    <b>โอนแล้ว ยกสลิปให้กล้องอ่าน</b>
                    <small>ระบบตรวจยอดเงิน เวลาโอน และเลขอ้างอิงซ้ำ</small>
                </div>
                <div class="rf-cam${rear ? '' : ' is-mirror'}" id="${boxId}" data-state="starting">
                    <video id="${vid}" autoplay muted playsinline></video>
                    <img id="${shotId}" alt="">
                    <div class="rf-cam-aim"><i></i><i></i><i></i><i></i></div>
                    <div class="rf-cam-msg" id="${msgId}"></div>
                </div>`;
            addClose();
            const v = document.getElementById(vid);
            v.srcObject = st.cam;
            v.play().catch(() => {});
            camSet('scan', AIM);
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
                } catch { camSet('fail', 'โหลดตัวอ่าน QR ไม่ได้ — ปิดกล้องแล้วลองใหม่', 'alert'); return; }
            }
            let tick = 0, armed = true, lastSeen = 0, lastWrong = 0, prevHint = null;
            st.timer = setInterval(() => {
                const v = document.getElementById(vid);
                if (!v) { clearInterval(st.timer); return; }
                if (st.snapping || !v.videoWidth) return;
                const full = tick % 2 === 0;
                const code = qrFromVideo(v, tick++);
                // QR ของร้านเองสะท้อนเข้ากล้อง/ไม่ใช่ QR สลิป → ไม่นับ
                const slip = code && code !== opts.ownPayload && (!root.CFSlipRules || root.CFSlipRules.parseSlipQr(code));
                const box = document.getElementById(boxId);
                if (box) box.classList.toggle('is-found', !!slip);
                if (slip) { lastSeen = Date.now(); if (armed) { armed = false; snap(); } return; }
                if (!armed && Date.now() - lastSeen > 1200) armed = true;
                // บอกว่าทำไมยังอ่านไม่ได้ (เฉพาะตอนกำลังเล็ง ไม่ทับเหตุผลที่สลิปไม่ผ่าน)
                if (!box || box.dataset.state !== 'scan' || Date.now() - lastWrong < 3000) return;
                if (code && code !== opts.ownPayload) {
                    lastWrong = Date.now();
                    camSet('scan', 'QR นี้ไม่ใช่สลิป — เปิดหน้าสลิปหลังโอนสำเร็จ', 'alert');
                } else if (full && tick % 4 === 1) {
                    const q = frameStats(st.cv);
                    const kind = q.screen < 0.15 ? null : q.glare > 0.12 ? 'glare' : q.sharp < 40 ? 'blur' : null;
                    if (kind === prevHint) {
                        camSet('scan', kind === 'glare' ? 'มีแสงสะท้อน เอียงมือถือเล็กน้อย'
                            : kind === 'blur' ? 'ภาพยังไม่ชัด ถือนิ่ง ๆ ห่างกล้องราว 1 คืบ' : AIM, kind ? 'alert' : 'camera');
                    }
                    prevHint = kind;
                }
            }, 250);
        }

        /** คุณภาพภาพ (สูตรเดียวกับคีออสก์): sharp = ความคม · glare = จุดขาวจ้ากลางภาพ · screen = พื้นสว่างกลางภาพ */
        function frameStats(canvas) {
            const w = 400, h = Math.round(400 * canvas.height / canvas.width);
            const c = document.createElement('canvas');
            c.width = w; c.height = h;
            const x = c.getContext('2d', { willReadFrequently: true });
            x.drawImage(canvas, 0, 0, w, h);
            const d = x.getImageData(0, 0, w, h).data;
            const g = new Float32Array(w * h);
            for (let i = 0; i < w * h; i++) g[i] = 0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2];
            let sum = 0, sq = 0, n = 0;
            for (let y = 1; y < h - 1; y++) {
                for (let xx = 1; xx < w - 1; xx++) {
                    const i = y * w + xx;
                    const lap = 4 * g[i] - g[i - 1] - g[i + 1] - g[i - w] - g[i + w];
                    sum += lap; sq += lap * lap; n++;
                }
            }
            const mean = sum / n;
            let clip = 0, bright = 0, total = 0;
            for (let y = Math.floor(h / 4); y < Math.floor(h * 3 / 4); y++) {
                for (let xx = Math.floor(w / 4); xx < Math.floor(w * 3 / 4); xx++) {
                    const v = g[y * w + xx];
                    if (v >= 250) clip++;
                    if (v >= 170) bright++;
                    total++;
                }
            }
            return { sharp: sq / n - mean * mean, glare: clip / total, screen: bright / total };
        }

        /** อ่าน QR ได้ตอนมือมักยังขยับ — เก็บต่อราว 0.4 วิ แล้วเลือกเฟรมที่คมและแสงสะท้อนน้อยที่สุด */
        async function captureBest(video, ms = 400) {
            let best = null, bestScore = -1;
            const until = Date.now() + ms;
            do {
                const c = document.createElement('canvas');
                const s = Math.min(1, 1600 / video.videoWidth);
                c.width = Math.round(video.videoWidth * s); c.height = Math.round(video.videoHeight * s);
                c.getContext('2d').drawImage(video, 0, 0, c.width, c.height);
                const q = frameStats(c);
                const score = q.sharp * (1 - Math.min(0.8, q.glare * 3));
                if (score > bestScore) { best = c; bestScore = score; }
                await new Promise((r) => setTimeout(r, 70));
            } while (Date.now() < until);
            return best;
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
            clearTimeout(st.failT);
            /** ไม่ผ่าน: ค้างภาพพร้อมเหตุผลไว้ครู่หนึ่ง แล้วกลับมาเล็งต่อ */
            const fail = (why) => {
                camSet('fail', why, 'alert');
                st.failT = setTimeout(() => camSet('scan', AIM), 4000);
            };
            try {
                camSet('checking', 'กำลังตรวจสอบการชำระเงิน…', 'timer');
                loading(true);
                const c = await captureBest(v);
                const shot = document.getElementById(shotId);
                if (shot) shot.src = c.toDataURL('image/jpeg', 0.6);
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
                fail(why + (r.triesLeft ? ' · ลองได้อีก ' + r.triesLeft + ' ครั้ง' : ''));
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
                fail(err.message || 'ส่งสลิปไม่สำเร็จ');
            } finally {
                loading(false);
                st.snapping = false;
            }
        }

        idle();
        return { stop: () => stop(false) };
    }

    root.RFSlipScan = { mount };
})(window);
