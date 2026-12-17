/**
 * ResFlow — หน้าคีออสก์ (ตัวห่อบางของเว็บแอป)
 * ------------------------------------------------------------
 * ตรรกะทั้งหมดอยู่ใน cf-kiosk-core.js / cf-kiosk-art.js / cf-kiosk.css
 * ซึ่งอาร์ติแฟกต์กินไปตรง ๆ — ไฟล์นี้มีแค่สิ่งที่เป็นของ "เว็บแอป" เท่านั้น
 * คือการพิสูจน์ว่าเครื่องนี้เป็นคีออสก์ของร้านจริง
 *
 * โหมด api  เครื่องต้องถูก "จับคู่" โดยผู้จัดการก่อน จึงจะสั่งออเดอร์ได้
 *           ตัวตนอยู่ใน cookie httpOnly ที่เซิร์ฟเวอร์ออกให้ JavaScript แตะไม่ได้
 * โหมด local (เดโม) เลือกเครื่องเองได้เหมือนเดิม เพราะไม่มีของจริงให้ปลอมแปลง
 */
const KioskBoot = {

    K_DEVICE: 'resflow.kiosk.v1',

    /* ══════════════════════════════════════════════════════
       โหมดเดโม — เลือกเครื่องเองจากรายการ
       ══════════════════════════════════════════════════════ */
    loadDevice() {
        const q = new URLSearchParams(location.search).get('device');
        if (q) { this.save(q); return q; }
        try { return localStorage.getItem(this.K_DEVICE); } catch (e) { return null; }
    },

    save(id) {
        try { localStorage.setItem(this.K_DEVICE, id); } catch (e) { /* โหมดอ่านอย่างเดียว */ }
    },

    showGate() {
        const e = CFApp.esc;
        const kiosks = CFStore.where('devices', (d) => d.type === 'KIOSK');
        document.getElementById('deviceList').innerHTML = kiosks.map((d) => `
            <button class="cf-kiosk-gate-btn" onclick="KioskBoot.pick('${d.id}')">
                <span><strong>${e(d.name)}</strong><small>${e(d.id)} · ${e(d.ip)}</small></span>
                <span class="cf-gate-chip ${d.status === 'ONLINE' ? 'ok' : ''}">
                    ${d.status === 'ONLINE' ? 'พร้อมใช้งาน' : 'ออฟไลน์'}</span>
            </button>`).join('');
        document.getElementById('deviceGate').hidden = false;
    },

    pick(id) {
        this.save(id);
        document.getElementById('deviceGate').hidden = true;
        CFKiosk.boot({ deviceId: id, allowDeviceGate: true });
    },

    /* ══════════════════════════════════════════════════════
       โหมด api — จับคู่ด้วยรหัสจากผู้จัดการ
       ══════════════════════════════════════════════════════ */
    showPairGate(msg) {
        const gate = document.getElementById('deviceGate');
        gate.querySelector('h2').textContent = 'เครื่องนี้ยังไม่ได้จับคู่';
        gate.querySelector('p').textContent =
            'ขอรหัสจับคู่ 6 หลักจากผู้จัดการ (ตั้งค่า › พิมพ์และอุปกรณ์ › อุปกรณ์) แล้วกรอกที่นี่';
        document.getElementById('deviceList').innerHTML = `
            <div class="cf-pair-box">
                <input id="pairCode" class="cf-pair-input" maxlength="6" autocomplete="off"
                       inputmode="text" placeholder="ABC123"
                       oninput="this.value=this.value.toUpperCase().replace(/[^A-Z0-9]/g,'')"
                       onkeydown="if(event.key==='Enter')KioskBoot.submitPair()">
                <button class="cf-kiosk-gate-btn cf-pair-btn" onclick="KioskBoot.submitPair()">
                    จับคู่เครื่องนี้
                </button>
                <div class="cf-pair-msg" id="pairMsg">${msg ? CFApp.esc(msg) : ''}</div>
            </div>`;
        gate.hidden = false;
        setTimeout(() => document.getElementById('pairCode')?.focus(), 100);
    },

    async submitPair() {
        const input = document.getElementById('pairCode');
        const msg = document.getElementById('pairMsg');
        const code = (input.value || '').trim();
        if (code.length !== 6) { msg.textContent = 'กรอกรหัสให้ครบ 6 ตัว'; return; }

        msg.textContent = 'กำลังจับคู่…';
        try {
            await CFApi.post('/api/devices/pair', { code });
            location.reload();      // โหลดใหม่ในฐานะตู้ที่จับคู่แล้ว — ได้เมนู ซิงก์ และการพิมพ์ครบ
        } catch (err) {
            msg.textContent = err.message || 'จับคู่ไม่สำเร็จ';
            input.value = '';
            input.focus();
        }
    },

    /* ══════════════════════════════════════════════════════
       เน็ตหลุดแล้วทำงานต่อ (P4)
       ══════════════════════════════════════════════════════ */

    /** เปิดคีออสก์ของจริง พร้อมของที่ต้องใช้ตอนเน็ตหลุด */
    startKiosk(deviceId) {
        RFKioskCache.savePaired(deviceId);
        CFApi.startHeartbeat('KIOSK', deviceId);
        if (CFStore.db && !CFStore.bootedOffline) RFKioskCache.saveSnapshot(CFStore.db);
        // เมนู/ราคาเปลี่ยนจากหลังบ้าน → จำภาพล่าสุดไว้เปิดตอนออฟไลน์ครั้งหน้า
        CFStore.subscribe((info) => {
            if (info && info.rev != null && CFStore.isOnline()) RFKioskCache.saveSnapshot(CFStore.db);
        });
        CFKiosk.boot({
            deviceId, allowDeviceGate: false,
            online: !CFStore.bootedOffline,
            resume: RFKioskCache.loadSession(),
            reloaded: (performance.getEntriesByType('navigation')[0] || {}).type === 'reload',
            onState: (st) => RFKioskCache.saveSession(st),
            onDone: (orderId, kind) => this.printTicket(orderId, kind),
        });
        this.registerSw();
        this.loadVoiceFiles();
    },

    /**
     * ใบรับออเดอร์ตอนขึ้นหน้าเสร็จสิ้น — เซิร์ฟเวอร์เลือกเครื่องพิมพ์ที่ผูกกับตู้นี้
     * พิมพ์ไม่ได้ก็ไม่ขวางลูกค้า (เลขออเดอร์อยู่บนจอแล้ว)
     */
    async printTicket(orderId, kind) {
        try {
            const r = await CFApi.post('/api/orders/' + encodeURIComponent(orderId) + '/kiosk-ticket', { kind });
            if (r.printed) CFKiosk.cue('take_ticket', true);      // ต่อท้าย ไม่ตัดเสียงที่กำลังพูด
            if (r.local) {
                // ตัวพิมพ์บนตู้ก่อน (เงียบ ไม่มีหน้าต่าง preview) · ไม่ติด → พิมพ์ผ่านเบราว์เซอร์ตามเดิม
                if (r.escpos && await this.printViaAgent(r.escpos)) return true;
                if (r.image) { await this.printImage(r.image, r.mm); return true; }
            }
            return !!r.printed;      // true = บัตรออกแล้ว → หน้าเสร็จสิ้นกลับหน้าหลักเอง
        } catch (err) { console.warn('[kiosk] พิมพ์ใบรับไม่สำเร็จ', err); return false; }
    },

    /** ส่งงานให้ตัวพิมพ์บนตู้ (ops/kiosk-printer/agent.js) — true = พิมพ์แล้ว · ไม่ได้เปิดอยู่/ล้ม = false */
    async printViaAgent(b64) {
        const ac = new AbortController();
        const t = setTimeout(() => ac.abort(), 8000);
        try {
            const res = await fetch('http://127.0.0.1:9101/print', {
                method: 'POST', headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ data: b64 }), signal: ac.signal,
            });
            return res.ok;
        } catch { return false; }
        finally { clearTimeout(t); }
    },

    /**
     * เครื่องพิมพ์ USB ที่เสียบกับตัวตู้ — เบราว์เซอร์พิมพ์เอง (เปิดด้วย --kiosk-printing) · ยกจาก cafeflow
     * ต้องตั้งความสูงหน้าให้เท่าภาพ ไม่งั้นใช้ขนาดกระดาษของไดรเวอร์ บัตรที่ยาวกว่าถูกตัดเป็น 2 ใบ
     * ⚠️ กระดาษที่เบราว์เซอร์จำไว้ต้องยาวกว่าบัตร ไม่งั้นย่อทั้งใบให้ลงหน้าเดียว — ตั้งที่ไดรเวอร์อย่างเดียวไม่พอ
     *    ต้องเลือกในหน้าพิมพ์ของโปรไฟล์คีออสก์: screen-edge.bat kiosk printsetup (ops/README.md)
     */
    printImage(src, mm) {
      return new Promise((resolve) => {
        const old = document.getElementById('kioskPrint');
        if (old) old.remove();
        const f = document.createElement('iframe');
        f.id = 'kioskPrint';
        f.style.cssText = 'position:fixed;width:0;height:0;border:0;visibility:hidden';
        document.body.appendChild(f);
        const w = mm || 72;
        const d = f.contentDocument;
        d.open();
        d.write('<!doctype html><html><head><style>@page{margin:0}html,body{margin:0;padding:0}' +
            'img{display:block;width:' + w + 'mm}</style></head><body><img id="t"></body></html>');
        d.close();
        const img = d.getElementById('t');
        img.onload = () => {
            // ปัดความสูงลง + ซ่อนส่วนเกิน กันเศษทศนิยมล้นเป็นหน้าเปล่า
            const h = Math.floor(w * img.naturalHeight / img.naturalWidth * 10) / 10;
            const st = d.createElement('style');
            st.textContent = `@page{size:${w}mm ${h}mm;margin:0}` +
                `html,body{width:${w}mm;height:${h}mm;overflow:hidden}img{height:${h}mm}`;
            d.head.appendChild(st);
            try {
                f.contentWindow.addEventListener('afterprint', () => resolve());
                setTimeout(resolve, 10000);      // afterprint ไม่การันตี
                f.contentWindow.focus(); f.contentWindow.print();
            } catch (err) { console.warn('[kiosk] สั่งพิมพ์ไม่ได้', err); resolve(); }
        };
        img.onerror = () => resolve();
        img.src = src;
      });
    },

    /** ไฟล์เสียงที่ร้านอัดไว้ (P5) — ไม่รู้ก็ไม่เป็นไร ตัวเล่นจะลองไฟล์เองแล้วใช้เสียงสังเคราะห์แทน */
    loadVoiceFiles() {
        if (!window.RFVoice) return;
        CFApi.get('/api/voice/files')
            .then((r) => RFVoice.setAvailable(r.files))
            .catch(() => { /* ออฟไลน์ตอนเปิด — service worker มีไฟล์ที่เคยเล่นแล้ว */ });
    },

    /**
     * ตัวช่วยเปิดหน้าตอนเน็ตหลุด (service worker) — เบราว์เซอร์ยอมให้ใช้เฉพาะ HTTPS/localhost
     * เครื่องคีออสก์ที่เปิด http://<เซิร์ฟเวอร์ในร้าน> ต้องเปิด Chrome ด้วย
     *   --unsafely-treat-insecure-origin-as-secure=http://<ip>:8080   (ดู ops/README.md)
     * ไม่มีก็ยังทำงานได้: หน้าที่เปิดค้างไว้ใช้ต่อได้และจำตะกร้า แค่รีโหลดตอนออฟไลน์ไม่ได้
     */
    registerSw() {
        if (!('serviceWorker' in navigator) || !window.isSecureContext) return;
        navigator.serviceWorker.register('sw.js').catch((err) => console.warn('[kiosk] ลง service worker ไม่สำเร็จ', err));
    },

    async boot() {
        if (CFStore.mode !== 'api') {
            const dev = this.loadDevice();
            if (!dev) { this.showGate(); return; }
            CFKiosk.boot({ deviceId: dev, allowDeviceGate: true });
            return;
        }

        // ตัวตนอยู่ใน cookie — ถามเซิร์ฟเวอร์ว่าเครื่องนี้คือใคร ไม่เชื่อ localStorage
        try {
            const me = await CFApi.get('/api/devices/me');
            if (!me.paired) { RFKioskCache.savePaired(null); this.showPairGate(); return; }
            if (me.kind !== 'KIOSK') {
                this.showPairGate('เครื่องนี้ถูกจับคู่เป็น ' + me.kind + ' ไม่ใช่คีออสก์');
                return;
            }
            this.startKiosk(me.deviceId);
        } catch (err) {
            // ถามไม่ได้เพราะเน็ตหลุด แต่เคยจับคู่และมีเมนูในเครื่อง → เปิดใช้ไปก่อน
            // (สั่งจริงได้เมื่อเน็ตกลับ เพราะเซิร์ฟเวอร์ตรวจ cookie ทุกคำขอ)
            const paired = RFKioskCache.loadPaired();
            if (err.offline && paired && CFStore.db) { this.startKiosk(paired); return; }
            this.showPairGate(err.offline ? 'ติดต่อเซิร์ฟเวอร์ของร้านไม่ได้' : err.message);
        }
    },
};

window.KioskBoot = KioskBoot;
CFBoot.ready(() => KioskBoot.boot());
