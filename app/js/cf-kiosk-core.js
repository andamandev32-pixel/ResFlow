/**
 * ResFlow — KIOSK CORE (§9, §11, §12, §14, §16, §35)
 * ------------------------------------------------------------
 * หน้าจอลูกค้าสั่งเอง · จอสัมผัสยืนกด 21–32 นิ้ว Full HD
 *
 * โครงเป็น router หน้าเต็มจอ ไม่ใช่ drawer — เพราะคีออสก์จริงต้องการ
 * หน้าละหนึ่งหน้าที่ ปุ่มย้อนกลับตำแหน่งตายตัว และไหลเป็นเส้นตรง
 *
 * ⚠️ ไฟล์นี้ถูกฝังในอาร์ติแฟกต์ด้วย
 *    ห้ามอ้าง Drawer / showToast ของ design system / refreshIcons /
 *    CFAuth / localStorage / ลิงก์ไป *.html โดยตรง
 *    (ทุกอย่างที่ต้องใช้ต้องผ่าน CFStore, CFApp, CFRules, CFOrders, CFKioskArt)
 */
const CFKiosk = {

    /** ค่าเริ่มต้นอยู่ใน cf-data.js — หน้าตั้งค่าหลังบ้านใช้ตัวเดียวกัน */
    get DEFAULTS() { return CF_KIOSK_DEFAULTS; },

    /** อ่านค่าตั้งแบบ merge default เสมอ — ฐานข้อมูลเก่าที่ยังไม่มีคีย์จึงไม่พัง */
    cfg() { return Object.assign({}, CF_KIOSK_DEFAULTS, CFStore.settings()); },

    /** ASK | DINE_IN | TAKE_AWAY — ตัวแปลงค่าอยู่ใน cf-data.js เพื่อให้หลังบ้านอ่านตัวเดียวกัน */
    diningMode() { return CF_DINING_MODE(this.cfg()); },

    /* ══════════════════════════════════════════════════════
       ภาษา (P5) — ข้อความไทยในไฟล์นี้คือกุญแจของพจนานุกรม shared/rf-i18n.js
       ไม่มีคำแปลก็แสดงไทย · เทสต์ rf-i18n ตรวจว่าทุกการเรียก this.t มีคำแปลอังกฤษ
       ⚠️ ส่งข้อความเข้า this.t() เป็นตัวอักษรตรง ๆ เสมอ (ไม่ใช่ตัวแปร) ไม่งั้นเทสต์มองไม่เห็น
       ══════════════════════════════════════════════════════ */
    lang() { return this.state.lang === 'en' ? 'en' : 'th'; },
    defaultLang() { return this.cfg().defaultLang === 'en' ? 'en' : 'th'; },
    t(th, vars) {
        if (window.RFI18n) return RFI18n.t(th, this.lang(), vars);
        return String(th).replace(/\{(\w+)\}/g, (m, k) => (vars && vars[k] != null ? vars[k] : m));
    },
    /** ชื่อสินค้า/หมวด/ตัวเลือกตามภาษา · nm2 = บรรทัดรองอีกภาษา (ว่างถ้าไม่มี) */
    nm(o) { return !o ? '' : (this.lang() === 'en' && o.nameEn ? o.nameEn : o.nameTh); },
    nm2(o) { return !o ? '' : (this.lang() === 'en' ? (o.nameEn ? o.nameTh : '') : (o.nameEn || '')); },
    serveLabel(k) { return RFI18n.t((CF_SERVE[k] || CF_SERVE.STD).label, this.lang()); },
    serveShort(k) { const v = (CF_SERVE[k] || {}).short; return v ? RFI18n.t(v, this.lang()) : ''; },
    modLabel(m) { const o = CFStore.byId('modifierOptions', m.optionId); return o ? this.nm(o) : m.label; },
    setLang(l) { this.state.lang = l === 'en' ? 'en' : 'th'; this.render(); },
    toggleLang() { this.setLang(this.lang() === 'en' ? 'th' : 'en'); },
    /** ปุ่ม TH | EN — ชุดเดียวกันทุกหน้า */
    langBtnHtml() {
        const seg = (l, label, name) => `<button class="${this.lang() === l ? 'active' : ''}" aria-pressed="${this.lang() === l}"
                    aria-label="${name}" onclick="event.stopPropagation();CFKiosk.setLang('${l}')">${label}</button>`;
        return `<div class="cfk-lang" role="group" aria-label="เปลี่ยนภาษา / Change language">${seg('th', 'TH', 'ภาษาไทย')}${seg('en', 'EN', 'English')}</div>`;
    },

    /* ── เสียงบอกขั้นตอน (P5) — บทพูดอยู่ใน shared/rf-voice-cues.js ตัวเล่นคือ rf-voice.js ── */
    voiceLang() { return this.cfg().voiceFollowLang === false ? this.defaultLang() : this.lang(); },
    cue(id, append) {
        const c = this.cfg();
        if (!id || c.voiceEnabled === false || !window.RFVoice) return;
        // id เป็นอาร์เรย์ = เล่นต่อกันตามลำดับ (เช่น บี๊บ → คำพูด) โดยไม่ตัดกันเอง
        RFVoice.playSeq([].concat(id), {
            lang: this.voiceLang(),
            volume: (c.voiceVolume == null ? 80 : c.voiceVolume) / 100,
            tts: c.voiceTts !== false,
            interrupt: !append && c.voiceInterrupt !== false,
        });
    },
    /** เสียงของแต่ละหน้า — เล่นตอนเข้าหน้าเท่านั้น ไม่เล่นซ้ำตอนวาดใหม่หรือย้อนกลับมา */
    cueFor(name, params, prev) {
        switch (name) {
            case 'dining':   return prev === 'attract' ? 'welcome' : null;
            case 'menu':     return prev === 'attract' ? 'welcome_menu' : prev === 'dining' ? 'menu' : null;
            case 'cart':     return ['menu', 'item'].includes(prev) ? 'cart' : null;
            case 'upsell':   return 'upsell';
            case 'tag':      return 'tag';
            case 'pay':      return 'pay';
            case 'qr':       return this.useCam() ? '01_scan_qr' : 'qr';
            case 'beamqr':   return 'qr_beam';
            case 'bolt':     return 'card';
            case 'sending':  return 'sending';
            case 'sendfail': return 'sendfail';
            case 'done': {
                const kind = (params && params.kind) || 'CASH';
                // จ่ายด้วยสลิป: บี๊บผล → คำพูด (03→05 · 04→07) ทางอื่นใช้เสียงเดิม
                if (params && params.via === 'slip') {
                    if (kind === 'PAID') return ['03_slip_detected_pass', '05_success'];
                    if (kind === 'REVIEW') return ['04_slip_detected_nopass', '07_invalid_slip'];
                }
                return { PAID: 'paid', CASH: 'pay_counter', REVIEW: 'review', TIMEOUT: 'staff' }[kind] || null;
            }
            default:         return null;
        }
    },

    state: {
        screen: 'attract', stack: [],
        dining: null, cat: null, cart: [], line: null,
        upsellShown: false, deviceId: 'KIOSK-01', dirty: false,
    },

    opts: { allowDeviceGate: false, demo: false },

    /* ══════════════════════════════════════════════════════
       BOOT
       ══════════════════════════════════════════════════════ */
    boot(o) {
        this.opts = Object.assign(this.opts, o || {});
        this.state.deviceId = this.opts.deviceId || 'KIOSK-01';
        this.state.lang = this.defaultLang();
        window.CF_DEVICE_ID = this.state.deviceId;

        // คีออสก์ไม่โหลด ds-toast.js / ds-icons.js — ต่อสายให้ของที่ใช้ร่วมกันเรียกได้
        // (cf-orders.js เรียก showToast ตอนปฏิเสธ transition)
        window.showToast = (msg) => this.toast(msg, 2400);
        window.refreshIcons = () => {};

        CFKioskArt.mount();
        this.applyOrientation();

        this.stage = document.getElementById('cfkStage');
        this.stage.addEventListener('pointerdown', () => this.bumpIdle());
        // จอเปลี่ยนขนาดหรือฟอนต์เพิ่งโหลดเสร็จ → ความสูงเปลี่ยน ต้องวัดให้พอดีใหม่
        window.addEventListener('resize', () => this.fitItem());
        if (document.fonts) document.fonts.ready.then(() => this.fitItem());

        // ผู้จัดการแก้เมนู/ค่าตั้งจากหลังบ้าน → คีออสก์ต้องตามทันโดยไม่ต้องรีเฟรช
        // ข่าวต่อเซิร์ฟเวอร์ไม่ติด/กลับมาติด ไม่ใช่ข้อมูลเปลี่ยน — ไม่ต้องวาดใหม่ทั้งหน้า
        CFStore.subscribe((info) => {
            const origin = info && info.origin;
            if (origin === 'offline') { this.setOnline(false); return; }
            if (origin === 'online') { this.setOnline(true); return; }
            this.setOnline(true);
            this.onRemote();
        });
        if (this.opts.online === false) this.setOnline(false);

        if (!this.resume(this.opts.resume)) this.go('attract');
    },

    /* ══════════════════════════════════════════════════════
       เน็ตหลุด / เปิดเครื่องใหม่กลางคัน (P4)
       คีออสก์ไม่แตะ localStorage เอง (ไฟล์นี้ไปกับอาร์ติแฟกต์) —
       ส่งภาพสถานะออกทาง opts.onState ให้ตัวห่อเว็บแอปเก็บ แล้วรับคืนทาง opts.resume
       ══════════════════════════════════════════════════════ */
    RESUME_MAX_MS: 10 * 60 * 1000,      // ทิ้งไว้นานกว่านี้ถือว่าลูกค้าไปแล้ว เริ่มใหม่

    /** uuid v4 — crypto.randomUUID ไม่มีบนหน้า http:// ของเซิร์ฟเวอร์ในร้าน */
    uuid() {
        const c = window.crypto;
        if (c && c.randomUUID) return c.randomUUID();
        const b = new Uint8Array(16);
        if (c && c.getRandomValues) c.getRandomValues(b);
        else for (let i = 0; i < 16; i++) b[i] = Math.floor(Math.random() * 256);
        b[6] = (b[6] & 0x0f) | 0x40;
        b[8] = (b[8] & 0x3f) | 0x80;
        const h = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
        return h.slice(0, 8) + '-' + h.slice(8, 12) + '-' + h.slice(12, 16) + '-' + h.slice(16, 20) + '-' + h.slice(20);
    },

    /** ภาพสถานะที่พอจะกลับมาทำต่อได้หลังเปิดหน้าใหม่ */
    snapshotState() {
        const st = this.state;
        return {
            v: 1, at: Date.now(), screen: st.screen, lang: this.lang(),
            dining: st.dining, cart: st.cart, tableLabel: st.tableLabel || null,
            orderId: st.orderId || null, charge: st.charge || null,
            pending: st.pending || null, clientUuid: this._clientUuid || null,
        };
    },
    emitState() {
        if (typeof this.opts.onState !== 'function') return;
        try { this.opts.onState(this.snapshotState()); } catch (e) { /* เก็บไม่ได้ก็ทำงานต่อ */ }
    },

    /**
     * กลับไปทำต่อจากภาพที่เก็บไว้ — คืน true ถ้าพาไปหน้าใดหน้าหนึ่งแล้ว
     *   ออเดอร์ค้างส่ง  → หน้ากำลังส่ง (นับเวลาต่อจากเดิม)
     *   รอจ่าย Beam     → หน้าเดิม ถามสถานะ charge เดิมต่อ
     *   รอจ่าย QR ร้าน  → หน้า QR ของบิลเดิม
     *   ยังเลือกเมนู    → หน้าตะกร้าพร้อมของเดิม เฉพาะตอนรีเฟรชหน้า (opts.reloaded)
     *                     ปิดแล้วเปิดใหม่ = เริ่มหน้าแรก ลูกค้าคนใหม่ไม่เจอตะกร้าของคนก่อน
     */
    resume(r) {
        if (!r || r.v !== 1 || !(Date.now() - r.at < this.RESUME_MAX_MS)) return false;
        const st = this.state;
        const sending = !!(r.pending && r.pending.cart && r.pending.cart.length);
        const charging = !!(r.orderId && ['beamqr', 'bolt'].includes(r.screen) && r.charge);
        const shopQr = !!(r.orderId && r.screen === 'qr');
        const picking = !!(this.opts.reloaded && !this.shopClosed() && Array.isArray(r.cart) && r.cart.length
            && !['done', 'sendfail'].includes(r.screen));
        if (!(sending || charging || shopQr || picking)) return false;
        st.dining = r.dining || null;
        st.tableLabel = r.tableLabel || null;
        if (r.lang) st.lang = r.lang === 'en' ? 'en' : 'th';
        st.stack = [];
        if (sending) {
            st.pending = r.pending;
            st.cart = r.pending.cart;
            this._clientUuid = r.pending.opts && r.pending.opts.clientUuid;
            this.go('sending');
            return true;
        }
        if (charging) {
            st.orderId = r.orderId; st.charge = r.charge;
            this.go(r.screen);
            return true;
        }
        if (shopQr) {
            st.orderId = r.orderId;
            this.go('qr');
            return true;
        }
        if (picking) {
            // ตัดรายการที่เมนูไม่มีแล้ว (ผู้จัดการลบ/ปิดขายระหว่างที่เครื่องดับ)
            st.cart = r.cart.filter((l) => CFStore.byId('products', l.productId));
            this._clientUuid = r.clientUuid || null;
            if (st.cart.length) { this.go('cart'); return true; }
        }
        return false;
    },

    /** แถบเตือนเน็ตหลุด — อยู่ทุกหน้า ลูกค้าเลือกเมนูต่อได้ ออเดอร์จะรอส่งเอง */
    setOnline(on) {
        const was = this.online !== false;
        this.online = !!on;
        document.body.classList.toggle('cfk-is-offline', !this.online);
        if (this.online && !was && this.state.screen === 'sending') this.retryPending();
        // บอกลูกค้าที่กำลังใช้อยู่ครั้งเดียวต่อการหลุด (หน้ากำลังส่งมีเสียงของตัวเอง)
        if (!this.online && was && !['attract', 'sending', 'sendfail'].includes(this.state.screen)) this.cue('offline');
    },
    offlineBarHtml() {
        return `<div class="cfk-offline" role="status">${CFKioskArt.icon('alert')}
            <span>${this.t('เครือข่ายของร้านขัดข้อง — เลือกเมนูต่อได้ ระบบจะส่งออเดอร์ให้เมื่อกลับมาเชื่อมต่อ')}</span></div>`;
    },

    /* ── แนวจอ + ตัวคูณขนาด ────────────────────────────── */
    applyOrientation() {
        const c = this.cfg();
        const q = new URLSearchParams(location.search).get('o');   // override ชั่วคราว ไม่บันทึก
        const o = q ? q.toUpperCase() : c.kioskOrientation;

        const b = document.body;
        b.classList.toggle('cfk-landscape', o === 'LANDSCAPE');
        b.classList.toggle('cfk-portrait', o !== 'LANDSCAPE');
        b.classList.toggle('cfk-frame', c.kioskFrame !== false);
        b.classList.toggle('cfk-noart', c.kioskImages === false);

        const st = document.getElementById('cfkStage');
        if (st) st.style.setProperty('--scale', c.kioskScale || 1);
    },

    /**
     * มีการเปลี่ยนแปลงจากที่อื่น
     * วาดใหม่เฉพาะหน้าที่ปลอดภัย — ถ้าลูกค้ากำลังเลือกตัวเลือกอยู่แล้ววาดทับ
     * สิ่งที่เขากดค้างไว้จะหายหมด
     */
    onRemote() {
        this.applyOrientation();
        clearTimeout(this._remoteT);
        this._remoteT = setTimeout(() => {
            // แคชเชียร์ยืนยันการชำระให้แล้วระหว่างลูกค้ายังยืนอยู่หน้า QR → ไปหน้าจบเลย
            if (this.state.screen === 'qr' && !this._camBusy) {
                const o = CFStore.byId('orders', this.state.orderId);
                if (o && ['PAID', 'SENT_TO_KITCHEN'].includes(o.status)) {
                    this.go('done', { kind: 'PAID' });
                    return;
                }
            }
            if (['attract', 'menu', 'cart'].includes(this.state.screen)) this.render();
            else this.state.dirty = true;
        }, 300);
    },

    /* ══════════════════════════════════════════════════════
       ROUTER
       ══════════════════════════════════════════════════════ */
    go(name, params) {
        if (this.state.screen === 'qr' && name !== 'qr') this.camStop();
        if (!['beamqr', 'bolt'].includes(name)) clearInterval(this._chargeT);
        if (name !== 'sending') clearInterval(this._pendT);
        const prev = this.state.screen;
        if (this.state.screen && name !== this.state.screen) this.state.stack.push(this.state.screen);
        this.state.screen = name;
        this.state.params = params || {};
        this.state.dirty = false;
        this.render();
        if (name !== prev) this.cue(this.cueFor(name, params, prev));
    },

    back() {
        const prev = this.state.stack.pop() || 'menu';
        this.state.screen = prev;
        this.state.params = {};
        this.render();
    },

    reset(keepVoice) {
        clearTimeout(this._idle); clearInterval(this._qr); clearInterval(this._doneT); clearInterval(this._chargeT);
        clearInterval(this._pendT);
        this.state.charge = null;
        this.state.pending = null;
        this.state.orderId = null;
        this.state.tableLabel = null;
        this._clientUuid = null;
        this.camStop();
        this.state.stack = [];
        this.state.cart = [];
        this.state.line = null;
        this.state.dining = null;
        this.state.cat = null;
        this.state.upsellShown = false;
        this.state.lang = this.defaultLang();      // ลูกค้าคนถัดไปเริ่มที่ภาษาของร้าน
        this.state.screen = 'attract';
        if (window.RFVoice && !keepVoice) RFVoice.stop();
        this.render();
    },

    render() {
        const fn = this['screen_' + this.state.screen];
        this.stage.innerHTML = (fn ? fn.call(this, this.state.params) : '')
            + (this.opts.demo ? '<div class="cfk-demoonly">' + this.t('เดโม') + '</div>' : '')
            + this.offlineBarHtml()
            + '<div class="cfk-toast" id="cfkToast"></div>';
        this.stage.scrollTop = 0;
        this.afterRender();
        this.resetIdle();
        this.emitState();
    },

    afterRender() {
        this.fitItem();
        // เลื่อนหมวดที่เลือกให้อยู่กลางแถบ ไม่งั้นหมวดท้าย ๆ ไม่มีใครเห็น
        const a = this.stage.querySelector('.cfk-cat.active');
        if (a) a.scrollIntoView({ inline: 'nearest', block: 'nearest' });
    },

    /* ══════════════════════════════════════════════════════
       ตัวจับเวลาไม่มีการใช้งาน
       หน้า qr/done/beamqr/bolt มีตัวนับของตัวเอง ห้ามให้ idle มาตัดกลางคัน
       ══════════════════════════════════════════════════════ */
    resetIdle() {
        clearTimeout(this._idle);
        if (['attract', 'qr', 'done', 'sending', 'beamqr', 'bolt'].includes(this.state.screen)) return;
        const sec = this.cfg().kioskIdleSec || 90;
        // กำลังส่งออเดอร์อยู่ (กดจ่ายแล้วเซิร์ฟเวอร์ยังไม่ตอบ) — นับใหม่ ห้ามล้างกลางทาง
        this._idle = setTimeout(() => (this._submitting ? this.resetIdle() : this.reset()), sec * 1000);
    },
    bumpIdle() { this.resetIdle(); },

    toast(msg, ms) {
        const el = document.getElementById('cfkToast');
        if (!el) return;
        el.textContent = msg;
        el.classList.add('show');
        clearTimeout(this._toastT);
        this._toastT = setTimeout(() => el.classList.remove('show'), ms || 1600);
    },

    /* ══════════════════════════════════════════════════════
       ตะกร้า
       ══════════════════════════════════════════════════════ */
    lineTotal(L) {
        const p = CFStore.byId('products', L.productId);
        const base = CFApp.priceOf(p, L.serveType) || 0;
        const add = L.mods.reduce((s, m) => s + (m.priceDelta || 0), 0);
        return (base + add) * L.qty;
    },
    cartTotal() { return this.state.cart.reduce((s, l) => s + this.lineTotal(l), 0); },
    cartCount() { return this.state.cart.reduce((s, l) => s + l.qty, 0); },

    /* ══════════════════════════════════════════════════════
       หน้า 1 — ATTRACT
       ══════════════════════════════════════════════════════ */
    /** แถบหัวแบบโลโก้ + TH | EN — หน้าแรกกับหน้าเลือกรูปแบบการรับ */
    /** แถบหัวโลโก้ร้าน · o.mode = ชิปทานที่ร้าน/กลับบ้าน */
    brandTopHtml(o = {}) {
        const e = CFApp.esc, s = CFStore.settings();
        return `
        <header class="cfk-attract-top">
            <div class="cfk-attract-logo">
                <img src="${e(s.brandLogo || 'img/brand/logo.png')}" alt="${e(s.shopName)}"
                     onerror="this.parentNode.classList.add('is-nologo')">
                <span class="cfk-attract-logo-text">${e(s.shopName)}</span>
            </div>
            <div class="cfk-attract-right">
                ${o.mode && this.state.dining ? this.modeChipHtml() : ''}
                ${this.langBtnHtml()}
            </div>
        </header>`;
    },

    screen_attract() {
        const t = CFKioskArt.TINT.sukisoup || ['var(--primary-bg)', 'var(--primary-bg)', '#C8452B'];

        // แถบบนอยู่นอกปุ่มใหญ่ — ปุ่มซ้อนปุ่มใน HTML ไม่ได้ และแตะเลือกภาษาต้องไม่เริ่มสั่ง
        return `
        <div class="cfk-attract">
            ${this.brandTopHtml()}
            <button class="cfk-attract-mid" onclick="CFKiosk.start()">
                <span class="cfk-attract-art" style="--art-a:${t[2]}" aria-hidden="true">
                    <svg class="cfk-art" viewBox="0 0 120 120"><use href="#cfa-sukisoup"/></svg></span>
                <span class="cfk-attract-title">${this.t('สั่งเอง จ่ายเอง')}<br>${this.t('ไม่ต้องต่อคิวสั่ง')}</span>
                ${this.shopClosed()
                    ? `<span class="cfk-attract-cta cfk-attract-closed">${this.t('ยังไม่เปิดรับออเดอร์')}</span>`
                    : `<span class="cfk-attract-cta">${this.t('แตะเพื่อสั่งอาหาร')}</span>`}
            </button>
        </div>`;
    },

    /** ยังไม่เปิดรอบ = ไม่รับออเดอร์ · ตอนออฟไลน์ไม่รู้สถานะรอบ ให้สั่งได้ แล้วเซิร์ฟเวอร์ตัดสินตอนส่ง */
    shopClosed() {
        return this.online !== false && !CFStore.bootedOffline && !CFStore.openShift();
    },

    start() {
        if (this.shopClosed()) return;
        this.state.stack = [];
        this.state.tableLabel = null;      // เลขโต๊ะ/ป้ายเป็นของลูกค้าคนนี้เท่านั้น
        this.state.tagInput = '';
        const m = this.diningMode();
        // ร้านที่รับแบบเดียว ไม่ต้องถาม — ข้ามไปเมนูเลย ลดจาก 5 แตะเหลือ 4
        if (m === 'ASK') { this.go('dining'); return; }
        this.state.dining = m;
        this.go('menu');
    },

    /* ══════════════════════════════════════════════════════
       หน้า 2 — ทานที่ร้าน / กลับบ้าน
       ══════════════════════════════════════════════════════ */
    screen_dining() {
        const e = CFApp.esc;
        const choice = (key) => {
            const d = CF_DINING[key], t = CFKioskArt.TINT[d.tint];
            // รูปจาก Canva AI (img/menu/dinein.jpg · takeaway.jpg) ซ้อนบนภาพวาด — โหลดไม่ขึ้นก็เหลือภาพวาด
            return `
            <button class="cfk-bigchoice" onclick="CFKiosk.setDining('${key}')">
                <span class="cfk-media" style="--t1:${t[0]};--t2:${t[1]};--art-a:${t[2]}">
                    <svg class="cfk-art" viewBox="0 0 120 120"><use href="#cfa-${d.art}"/></svg><img class="cfk-img"
                        src="img/menu/${d.art}.jpg" alt="" decoding="async"
                        onerror="this.closest('.cfk-media').classList.add('is-broken')"></span>
                <b>${e(this.lang() === 'en' ? d.en : d.label)}</b>
            </button>`;
        };
        return `
        ${this.brandTopHtml()}
        <div class="cfk-dining">
            <button class="cfk-dining-back" onclick="CFKiosk.back()">${CFKioskArt.icon('back')} ${this.t('กลับ')}</button>
            <h2 class="cfk-dining-title">${this.t('ทานที่ร้าน หรือ สั่งกลับบ้าน?')}</h2>
            <div class="cfk-dining-two">${choice('DINE_IN')}${choice('TAKE_AWAY')}</div>
        </div>`;
    },

    setDining(v) { this.state.dining = v; this.go('menu'); },
    diningLabel() {
        const d = CF_DINING[this.state.dining] || CF_DINING.DINE_IN;
        return this.lang() === 'en' ? d.en : d.label;
    },

    /* ── แถบหัวร่วม ── */
    topHtml(o) {
        const e = CFApp.esc;
        return `
        <div class="cfk-top">
            ${o.back ? `<button class="cfk-back" onclick="CFKiosk.back()" aria-label="${this.t('ย้อนกลับ')}">
                ${CFKioskArt.icon('back')}</button>` : ''}
            <div class="cfk-top-title">
                <b>${e(o.title)}</b>
                ${o.sub ? `<span>${e(o.sub)}</span>` : ''}
            </div>
            ${o.mode && this.state.dining ? this.modeChipHtml() : ''}
            ${o.noLang ? '' : this.langBtnHtml()}
        </div>`;
    },

    /**
     * ชิปบอกว่ากำลังสั่งแบบไหน
     * โหมดตายตัว (ร้านรับแบบเดียว) ต้องเป็นป้ายอ่านอย่างเดียว ไม่ใช่ปุ่ม —
     * ไม่งั้นมันคือทางลัดกลับเข้าหน้าที่ผู้จัดการเพิ่งปิดไป
     */
    modeChipHtml() {
        const d = CF_DINING[this.state.dining] || CF_DINING.DINE_IN;
        const inner = `${CFKioskArt.icon(d.icon)} ${CFApp.esc(this.diningLabel())}`;
        return this.diningMode() === 'ASK'
            ? `<button class="cfk-mode" onclick="CFKiosk.go('dining')">${inner}</button>`
            : `<span class="cfk-mode cfk-mode-static">${inner}</span>`;
    },

    /* ══════════════════════════════════════════════════════
       หน้า 3 — MENU
       ══════════════════════════════════════════════════════ */
    screen_menu() {
        const cats = CFStore.all('categories').filter((c) =>
            c.active && CFStore.all('products').some((p) => p.categoryId === c.id && p.active));
        if (!this.state.cat || !cats.some((c) => c.id === this.state.cat)) {
            this.state.cat = cats.length ? cats[0].id : null;
        }
        const land = document.body.classList.contains('cfk-landscape');
        const catsHtml = cats.map((c) => this.catHtml(c)).join('');

        return `
        ${this.brandTopHtml({ mode: true })}
        <div class="cfk-menu">
            <div class="cfk-rail">${catsHtml}</div>
            <div class="cfk-gridwrap" id="cfkGrid">${this.gridHtml()}</div>
            <button class="cfk-menu-back" onclick="CFKiosk.menuBack()">${CFKioskArt.icon('back')} ${this.t('กลับ')}</button>
            ${land ? this.cartPanelHtml() : this.cartBarHtml()}
        </div>`;
    },

    /** กลับจากเมนู = ขั้นก่อนหน้าเสมอ ไม่ใช่หน้าที่เพิ่งผ่าน (ตะกร้า/ตัวเลือก) · ของในตะกร้ายังอยู่ */
    menuBack() {
        const ask = this.diningMode() === 'ASK';
        this.go(ask ? 'dining' : 'attract');
        this.state.stack = ask ? ['attract'] : [];
    },

    catHtml(c) {
        const e = CFApp.esc;
        const p = CFStore.where('products', (x) => x.categoryId === c.id && x.active)[0];
        return `<button class="cfk-cat ${c.id === this.state.cat ? 'active' : ''}"
                        onclick="CFKiosk.setCat('${c.id}')">
            ${p ? `<span class="cfk-cat-art">${CFKioskArt.tile(p, CFApp.serveTypesOf(p)[0])}</span>` : ''}
            <b>${e(this.nm(c))}</b></button>`;
    },

    setCat(id) {
        this.state.cat = id;
        const g = document.getElementById('cfkGrid');
        if (g) { g.innerHTML = this.gridHtml(); g.scrollTop = 0; }
        this.stage.querySelectorAll('.cfk-cat').forEach((b) => {
            b.classList.toggle('active', b.getAttribute('onclick').includes("'" + id + "'"));
        });
        this.afterRender();
        this.bumpIdle();
    },

    gridHtml() {
        const e = CFApp.esc;
        const list = CFStore.where('products', (p) => p.active && p.categoryId === this.state.cat);

        // จัดกลุ่มตามหัวข้อบนป้ายหน้าร้าน ลูกค้าจะหาเจอเหมือนตอนยืนดูป้าย
        const groups = [];
        list.forEach((p) => {
            let g = groups.find((x) => x.name === (p.groupTh || ''));
            if (!g) { g = { name: p.groupTh || '', items: [] }; groups.push(g); }
            g.items.push(p);
        });
        if (!groups.length) return '<div class="cfk-empty">' + this.t('ยังไม่มีสินค้าในหมวดนี้') + '</div>';

        // หัวข้อกลุ่มมีแต่ภาษาไทย — โหมดอังกฤษใช้ชื่อหมวดแทน (หลายกลุ่ม = ไม่ใส่หัวข้อ)
        const head = (g) => (this.lang() !== 'en' ? g.name
            : groups.length === 1 && g.name ? this.nm(CFStore.byId('categories', this.state.cat)) : '');
        return groups.map((g) => `
            ${head(g) ? `<div class="cfk-groupbar">${e(head(g))}</div>` : ''}
            <div class="cfk-grid">${g.items.map((p) => this.cardHtml(p)).join('')}</div>
        `).join('');
    },

    /** ราคาบนการ์ดแบบป้ายร้าน: 59.- (มีเศษสตางค์ค่อยแสดงทศนิยม) */
    priceTag(n) { return Number.isInteger(Number(n)) ? CFApp.int(n) + '.-' : CFApp.money(n); },

    /** ยอดแบบสั้น ฿148 (มีเศษสตางค์ค่อยแสดงทศนิยม) */
    bahtShort(n) { return '฿' + (Number.isInteger(Number(n)) ? CFApp.int(n) : CFApp.money(n)); },

    cardHtml(p) {
        const e = CFApp.esc;
        const serves = CFApp.serveTypesOf(p);
        const multi = serves.filter((k) => k !== 'STD').length > 1;
        const pills = serves.filter((k) => k !== 'STD')
            .map((k) => `<span class="cfk-serve-pill">${e(this.serveShort(k))}</span>`).join('');

        const off = CFRulesCore.offHours(p);
        return `<button class="cfk-card" ${p.soldOut || off ? 'disabled' : `onclick="CFKiosk.openItem('${p.id}')"`}>
            ${p.recommended && !p.soldOut && !off ? `<span class="cfk-badge cfk-badge-reco">${this.t('แนะนำ')}</span>` : ''}
            ${p.soldOut ? `<span class="cfk-badge cfk-badge-out">${this.t('สินค้าหมด')}</span>`
                : off ? `<span class="cfk-badge cfk-badge-out">${this.t('นอกเวลาขาย')}</span>` : ''}
            ${CFKioskArt.tile(p, serves[0])}
            <span class="cfk-card-body">
                <span class="cfk-card-name">${e(this.nm(p))}</span>
                <span class="cfk-card-foot">
                    <span class="cfk-price">${multi ? '<small>' + this.t('เริ่ม') + ' </small>' : ''}${this.priceTag(CFApp.minPriceOf(p))}</span>
                    <span class="cfk-serves">${pills}</span>
                </span>
            </span>
        </button>`;
    },

    /* ── แถบ/แผงตะกร้า — อยู่ที่เดิมเสมอ ไม่เคยหาย ── */
    cartBarHtml() {
        const n = this.cartCount(), t = this.cartTotal();
        // ซ้าย = จำนวนในตะกร้า · ขวา = ยอดรวม + ปุ่มดูตะกร้า (ว่างอยู่ = กดไม่ได้)
        return `<div class="cfk-cartbar">
            <span class="cfk-cartsum">${CFKioskArt.icon('cart')}<span class="cfk-cartsum-label"><span>${this.t('ตะกร้า')}</span><span>${this.t('{n} รายการ', { n })}</span></span></span>
            <b class="cfk-cartsum-total">${this.bahtShort(t)}</b>
            <button class="cfk-cartgo" ${n ? '' : 'disabled'} onclick="CFKiosk.go('cart')">
                ${this.t('ดูตะกร้า')} ${CFKioskArt.icon('next')}
            </button>
        </div>`;
    },

    cartPanelHtml() {
        const n = this.cartCount();
        return `<div class="cfk-cartpanel">
            <div class="cfk-cartpanel-head">${this.t('ตะกร้าของคุณ')}${n ? ' · ' + this.t('{n} รายการ', { n }) : ''}</div>
            <div class="cfk-cartpanel-list">
                ${n ? this.state.cart.map((l) => this.cartLineHtml(l)).join('')
                    : '<div class="cfk-empty">' + this.t('ตะกร้าว่าง<br>เลือกเมนูเพื่อเริ่ม') + '</div>'}
            </div>
            <div class="cfk-cartpanel-foot">
                <div class="cfk-total" style="padding:0"><span>${this.t('ยอดรวม')}</span><strong>฿${CFApp.money(this.cartTotal())}</strong></div>
                <button class="cfk-btn cfk-btn-primary" ${n ? '' : 'disabled'} onclick="CFKiosk.toCheckout()">
                    ${this.t('ชำระเงิน')} ${this.bahtShort(this.cartTotal())}
                </button>
                ${n ? `<button class="cfk-mini" onclick="CFKiosk.askClear()">${CFKioskArt.icon('trash')} ${this.t('ล้างตะกร้า')}</button>` : ''}
            </div>
        </div>`;
    },

    /* ══════════════════════════════════════════════════════
       หน้า 4 — รายละเอียดสินค้า
       ══════════════════════════════════════════════════════ */
    openItem(productId, editLineId) {
        const p = CFStore.byId('products', productId);
        if (!p || p.soldOut) { this.toast(this.t('สินค้านี้หมดแล้ว')); return; }
        if (CFRulesCore.offHours(p)) { this.toast(this.t('นอกเวลาขาย')); return; }

        if (editLineId) {
            const l = this.state.cart.find((x) => x.lineId === editLineId);
            this.state.line = { lineId: editLineId, productId, serveType: l.serveType,
                                qty: l.qty, mods: l.mods.slice() };
        } else {
            const first = CFApp.serveTypesOf(p)[0];
            this.state.line = { lineId: null, productId, serveType: first, qty: 1,
                                mods: CFRules.defaultsFor(first, p.categoryId) };
        }
        this.go('item');
    },

    screen_item() {
        const e = CFApp.esc;
        const L = this.state.line;
        const p = CFStore.byId('products', L.productId);
        const serves = CFApp.serveTypesOf(p);
        const showServe = serves.length > 1 || serves[0] !== 'STD';

        // ชื่อภาษาที่สองใต้ชื่อหลัก (ไทย → อังกฤษ และกลับกัน) — ไม่มีหรือซ้ำกันก็ไม่ต้องแสดง
        const altName = this.lang() === 'en' ? p.nameTh : p.nameEn;
        const alt = altName && altName !== this.nm(p) ? altName : '';

        // เลขขั้นตอนหน้าหัวข้อแต่ละกลุ่ม — ลูกค้าเห็นว่ามีกี่ขั้น และไล่ทำจากบนลงล่าง
        let step = 0;
        const head = (title, tags) => `
                <div class="cfk-optgroup-head"><span class="cfk-step-no">${++step}</span><b>${e(title)}</b>${tags}</div>`;

        const serveBlock = showServe ? `
            <div class="cfk-optgroup">
                ${head(this.t('เลือกแบบ'), '')}
                <div class="cfk-serves-pick">
                    ${serves.map((k) => `<button class="cfk-serve ${k === L.serveType ? 'active' : ''}"
                        onclick="CFKiosk.setServe('${k}')">
                        <b>${e(this.serveLabel(k))}</b><small>฿${CFApp.money(p.prices[k])}</small></button>`).join('')}
                </div>
            </div>` : '';

        const groups = CFRules.groupsFor(L.serveType, p.categoryId);
        const optBlock = groups.map((g) => {
            const missing = this._missing && this._missing.includes(g.id);
            const opts = CFRules.optionsOf(g.id);
            // คิดคอลัมน์จากชื่อไทยเสมอ — สลับเป็นอังกฤษแล้วผังไม่ขยับ (ยาวเกินก็ขึ้นบรรทัดใหม่ในปุ่ม)
            const longest = Math.max(0, ...opts.map((o) => (o.nameTh || '').length));
            const cols = longest <= 10 ? 5 : longest <= 18 ? 3 : 2;
            return `
            <div class="cfk-optgroup ${missing ? 'is-missing' : ''}">
                ${head(this.nm(g), (missing ? `<span class="cfk-tag cfk-tag-miss">${this.t('ยังไม่ได้เลือก')}</span>` : '') +
                    (g.type === 'MULTI' ? `<span class="cfk-optgroup-hint">${this.t('เลือกได้หลายอย่าง')}</span>` : ''))}
                <div class="cfk-opts" style="--cols:${cols}">
                    ${opts.map((o) => {
                        const on = L.mods.some((m) => m.optionId === o.id);
                        return `<button class="cfk-opt ${on ? 'active' : ''}" aria-pressed="${on}"
                            onclick="CFKiosk.toggleOpt('${g.id}','${o.id}',${g.type === 'MULTI'})">
                            <span>${e(this.nm(o))}</span>${o.priceDelta ? `<b>+฿${o.priceDelta}</b>` : ''}</button>`;
                    }).join('')}
                </div>
            </div>`;
        }).join('');

        return `
        ${this.brandTopHtml()}
        <div class="cfk-item">
            <div class="cfk-item-left">
                <div class="cfk-hero">${CFKioskArt.tile(p, L.serveType)}</div>
            </div>
            <div class="cfk-item-scroll">
                <div class="cfk-item-fit">
                    <!-- รูปเต็มความกว้าง แล้วชื่อ · ราคาใต้รูป (จอแนวนอนมีรูปใหญ่ด้านซ้ายแทน) -->
                    <div class="cfk-item-banner">${CFKioskArt.tile(p, L.serveType)}</div>
                    <div class="cfk-item-head">
                        <div class="cfk-item-head-text">
                            <div class="cfk-item-name">${e(this.nm(p))}</div>
                            ${alt ? `<div class="cfk-item-en">${e(alt)}</div>` : ''}
                        </div>
                        <div class="cfk-item-price">${this.bahtShort(CFApp.priceOf(p, L.serveType) || 0)}</div>
                    </div>
                    ${serveBlock}
                    ${optBlock}
                    <div class="cfk-item-qtyrow">
                        <b>${this.t('จำนวน')}</b>
                        <div class="cfk-qty">
                            <button onclick="CFKiosk.addQty(-1)" ${L.qty <= 1 ? 'disabled' : ''}
                                    aria-label="${this.t('ลด')}">${CFKioskArt.icon('minus')}</button>
                            <output>${L.qty}</output>
                            <button onclick="CFKiosk.addQty(1)" aria-label="${this.t('เพิ่ม')}">${CFKioskArt.icon('plus')}</button>
                        </div>
                    </div>
                </div>
            </div>
            <div class="cfk-actionbar">
                <button class="cfk-btn cfk-btn-ghost" onclick="CFKiosk.back()">${CFKioskArt.icon('back')} ${this.t('กลับ')}</button>
                <button class="cfk-btn cfk-btn-primary cfk-btn-grow" onclick="CFKiosk.addToCart()">
                    ${CFKioskArt.icon('check')} ${L.lineId ? this.t('บันทึก') : this.t('เพิ่มลงตะกร้า')} · ${this.bahtShort(this.lineTotal(L))}
                </button>
            </div>
        </div>`;
    },

    /** ย่อ/ขยายหน้าเลือกตัวเลือกให้พอดีจอ (สูงสุด 1.5 เท่า) — หน้านี้เลื่อนไม่ได้ จึงต้องย่อจนพอดีเสมอ */
    fitItem() {
        const box = this.stage.querySelector('.cfk-item-scroll');
        const fit = box && box.querySelector('.cfk-item-fit');
        if (!fit) return;
        const room = box.clientHeight;
        const fits = (z) => { fit.style.zoom = z; return fit.getBoundingClientRect().height <= room; };

        if (!fits(1)) {
            let z = 1;
            while (!fits(z) && z > 0.3) z = Math.round((z - 0.05) * 100) / 100;
            return;
        }
        // ขยายแล้วข้อความหักบรรทัดใหม่ได้ ความสูงจึงไม่เป็นเส้นตรง ต้องวัดจริง
        let lo = 1, hi = 1.5;
        if (fits(hi)) return;
        for (let i = 0; i < 8; i++) {
            const mid = (lo + hi) / 2;
            if (fits(mid)) lo = mid; else hi = mid;
        }
        fits(lo);
    },

    /** เปลี่ยนแบบเสิร์ฟ → ราคาเปลี่ยน กฎเปลี่ยน และรูป hero เปลี่ยนตาม */
    setServe(k) {
        const L = this.state.line;
        const p = CFStore.byId('products', L.productId);
        L.serveType = k;
        // ตัวเลือกที่กลุ่มหายไปตามกฎใหม่ต้องถูกตัดออก ไม่งั้นลูกค้าโดนคิดของที่ไม่ได้เลือก
        const allowed = new Set(CFRules.groupsFor(k, p.categoryId).map((g) => g.id));
        L.mods = L.mods.filter((m) => allowed.has(m.groupId));
        CFRules.defaultsFor(k, p.categoryId).forEach((d) => {
            if (!L.mods.some((m) => m.groupId === d.groupId)) L.mods.push(d);
        });
        this._missing = null;
        this.render();
    },

    toggleOpt(groupId, optionId, multi) {
        const L = this.state.line;
        const o = CFStore.byId('modifierOptions', optionId);
        const has = L.mods.some((m) => m.optionId === optionId);
        const rec = { groupId, optionId, label: o.nameTh, shortLabel: o.shortLabel, priceDelta: o.priceDelta };

        if (multi) {
            L.mods = has ? L.mods.filter((m) => m.optionId !== optionId) : L.mods.concat([rec]);
        } else {
            L.mods = L.mods.filter((m) => m.groupId !== groupId);
            if (!has) L.mods.push(rec);
        }
        this._missing = null;
        this.render();
    },

    addQty(d) {
        const L = this.state.line;
        L.qty = Math.max(1, Math.min(99, L.qty + d));
        this.render();
    },

    addToCart() {
        const L = this.state.line;
        const p = CFStore.byId('products', L.productId);

        // ผู้จัดการอาจปิดขายกลางคัน แล้ว sync เข้ามาระหว่างลูกค้าเลือกอยู่
        if (!p || p.soldOut) { this.toast(this.t('สินค้านี้เพิ่งหมด')); this.go('menu'); return; }

        const missing = CFRules.groupsFor(L.serveType, p.categoryId)
            .filter((g) => g.required && !L.mods.some((m) => m.groupId === g.id));
        if (missing.length) {
            this._missing = missing.map((g) => g.id);
            this.render();
            const el = this.stage.querySelector('.cfk-optgroup.is-missing');
            if (el) el.scrollIntoView({ block: 'center', behavior: 'smooth' });
            this.toast(this.t('กรุณาเลือก {groups}', {
                groups: missing.map((g) => this.nm(g)).join(this.lang() === 'en' ? ' and ' : ' และ ') }), 2400);
            return;
        }

        const editing = !!L.lineId;
        if (editing) {
            const i = this.state.cart.findIndex((x) => x.lineId === L.lineId);
            if (i >= 0) this.state.cart[i] = Object.assign({}, L);
            else this.state.cart.push(Object.assign({}, L));
        } else {
            this.state.cart.push(Object.assign({}, L, { lineId: 'L' + Date.now().toString(36) }));
        }
        this._missing = null;
        // แก้จากหน้าตะกร้า → กลับตะกร้าเลย (ไม่เด้งไปเมนู) · เพิ่มใหม่ → กลับเมนูเหมือนเดิม
        if (editing) { this.back(); this.toast(this.t('บันทึก {name} แล้ว', { name: this.nm(p) })); return; }
        this.go('menu');
        this.toast(this.t('เพิ่ม {name} แล้ว', { name: this.nm(p) }));
    },

    /* ══════════════════════════════════════════════════════
       หน้า 5 — ตะกร้า
       ══════════════════════════════════════════════════════ */
    screen_cart() {
        if (!this.cartCount()) return this.screen_menu();

        return `
        ${this.brandTopHtml({ mode: true })}
        <div class="cfk-cartpage">
            <div class="cfk-cartpage-head">
                <button class="cfk-dining-back" onclick="CFKiosk.go('menu')">${CFKioskArt.icon('back')} ${this.t('กลับ')}</button>
                <h2>${this.t('ตะกร้าของคุณ')}</h2>
            </div>
            <div class="cfk-cartpage-list" id="cfkCartList">
                ${this.state.cart.map((l) => this.cartRowHtml(l)).join('')}
                
            </div>
            <div class="cfk-cartpage-total"><span>${this.t('รวมทั้งหมด')}</span><strong>${this.bahtShort(this.cartTotal())}</strong></div>
            <div class="cfk-cartpage-act">
                <button class="cfk-cartmore" onclick="CFKiosk.go('menu')">${this.t('สั่งเพิ่ม')}</button>
                <button class="cfk-cartpay" onclick="CFKiosk.toCheckout()">${this.t('ชำระเงิน')} ${CFKioskArt.icon('next')}</button>
            </div>
        </div>`;
    },

    /** แถวในหน้าตะกร้า — ปุ่มจำนวน (− N +) แก้ไข และถังขยะแสดงทุกแถวเลย ไม่ต้องแตะเปิด */
    cartRowHtml(l) {
        const e = CFApp.esc;
        const p = CFStore.byId('products', l.productId);
        const mods = l.mods.map((m) => e(this.modLabel(m))).join(' · ');
        const sv = this.serveShort(l.serveType);
        return `<div class="cfk-cartrow">
            ${CFKioskArt.tile(p, l.serveType)}
            <div class="cfk-cartrow-body">
                <div class="cfk-cartrow-top">
                    <span class="cfk-cartrow-name">${e(this.nm(p))}${sv ? ' (' + e(sv) + ')' : ''}</span>
                    <b>${this.bahtShort(this.lineTotal(l))}</b>
                </div>
                ${mods ? `<small>${mods}</small>` : ''}
                <div class="cfk-cartline-act">
                    <div class="cfk-cqty">
                        <button onclick="CFKiosk.lineQty('${l.lineId}',-1)" aria-label="${this.t('ลด')}">${CFKioskArt.icon('minus')}</button>
                        <span>${l.qty}</span>
                        <button onclick="CFKiosk.lineQty('${l.lineId}',1)" aria-label="${this.t('เพิ่ม')}">${CFKioskArt.icon('plus')}</button>
                    </div>
                    <button class="cfk-mini cfk-edit" onclick="CFKiosk.openItem('${l.productId}','${l.lineId}')">
                        ${CFKioskArt.icon('pencil')} ${this.t('แก้ไข')}</button>
                    <button class="cfk-del" onclick="CFKiosk.removeLine('${l.lineId}')">${this.t('ลบ')}</button>
                </div>
            </div>
        </div>`;
    },

    toggleLine(lineId) {
        const y = (document.getElementById('cfkCartList') || {}).scrollTop || 0;
        this.state.openLine = this.state.openLine === lineId ? null : lineId;
        this.render();
        const list = document.getElementById('cfkCartList');
        if (list) list.scrollTop = y;
        this.bumpIdle();
    },

    cartLineHtml(l) {
        const e = CFApp.esc;
        const p = CFStore.byId('products', l.productId);
        const mods = l.mods.map((m) => e(this.modLabel(m))).join(' · ');
        const sv = this.serveShort(l.serveType);
        return `<div class="cfk-cartline">
            ${CFKioskArt.tile(p, l.serveType)}
            <div class="cfk-cartline-mid">
                <div class="cfk-cartline-name">${e(this.nm(p))}${sv ? ' (' + e(sv) + ')' : ''}</div>
                ${mods ? `<div class="cfk-cartline-mods">${mods}</div>` : ''}
            </div>
            <div class="cfk-cartline-end">
                <div class="cfk-cartline-mods">× ${l.qty}</div>
                <div class="cfk-cartline-amt">฿${CFApp.money(this.lineTotal(l))}</div>
            </div>
        </div>`;
    },

    lineQty(lineId, d) {
        const l = this.state.cart.find((x) => x.lineId === lineId);
        if (!l) return;
        l.qty += d;
        if (l.qty < 1) { this.removeLine(lineId); return; }
        if (l.qty > 99) l.qty = 99;
        this.render();
    },

    removeLine(lineId) {
        this.state.cart = this.state.cart.filter((x) => x.lineId !== lineId);
        if (!this.state.cart.length) { this.go('menu'); this.toast(this.t('ตะกร้าว่างแล้ว')); return; }
        this.render();
    },

    askClear() {
        this.stage.insertAdjacentHTML('beforeend', `
        <div class="cfk-sheet" id="cfkSheet">
            <div class="cfk-sheet-box">
                <div class="cfk-sheet-body">
                    <b>${this.t('ล้างตะกร้าทั้งหมด?')}</b>
                    <p>${this.t('รายการที่เลือกไว้ทั้งหมดจะถูกลบ')}</p>
                </div>
                <div class="cfk-actionbar">
                    <button class="cfk-btn cfk-btn-ghost cfk-btn-grow" onclick="CFKiosk.closeSheet()">${this.t('ยกเลิก')}</button>
                    <button class="cfk-btn cfk-btn-primary cfk-btn-grow" onclick="CFKiosk.doClear()">${this.t('ล้างตะกร้า')}</button>
                </div>
            </div>
        </div>`);
    },
    closeSheet() { const s = document.getElementById('cfkSheet'); if (s) s.remove(); },
    doClear() {
        this.state.cart = [];
        this.state.upsellShown = false;
        this.closeSheet();
        this.go('menu');
        this.toast(this.t('ล้างตะกร้าแล้ว'));
    },

    /* ══════════════════════════════════════════════════════
       หน้า 6 — UPSELL (ครั้งเดียวต่อออเดอร์)
       ══════════════════════════════════════════════════════ */
    toCheckout() {
        if (!this.state.cart.length) return;
        if (this.cfg().kioskUpsell !== false && !this.state.upsellShown && this.upsellPicks().length) {
            this.state.upsellShown = true;
            this.go('upsell');
        } else this.toPay();
    },

    upsellPicks() {
        const inCart = new Set(this.state.cart.map((l) => l.productId));
        const ok = (p) => p.active && !p.soldOut && !CFRulesCore.offHours(p) && !inCart.has(p.id);
        let picks = CFStore.where('products', (p) => ok(p) && p.recommended);
        ['C-DESSERT', 'C-DRINK'].forEach((c) => {
            if (picks.length < 4) {
                picks = picks.concat(CFStore.where('products', (p) => ok(p) && p.categoryId === c
                    && !picks.some((x) => x.id === p.id)));
            }
        });
        return picks.sort((a, b) => CFApp.minPriceOf(a) - CFApp.minPriceOf(b)).slice(0, 4);
    },

    screen_upsell() {
        const e = CFApp.esc;
        const picks = this.upsellPicks();
        const inCart = new Set(this.state.cart.map((l) => l.productId));

        return `
        ${this.brandTopHtml()}
        <div class="cfk-upsell">
            <div class="cfk-upsell-head">
                <b>${this.t('รับอะไรเพิ่มไหม')}</b>
                <span>${this.t('ไม่รับก็กดชำระเงินได้เลย')}</span>
            </div>
            <div class="cfk-upgrid">
                ${picks.map((p) => {
                    const added = inCart.has(p.id);
                    return `<button class="cfk-card cfk-upcard ${added ? 'is-added' : ''}"
                        onclick="CFKiosk.quickAdd('${p.id}')">
                        ${CFKioskArt.tile(p, CFApp.serveTypesOf(p)[0])}
                        <span class="cfk-card-body">
                            <span class="cfk-card-name">${e(this.nm(p))}</span>
                            <span class="cfk-card-foot">
                                <span class="cfk-serve-pill">${added ? this.t('เพิ่มแล้ว') : this.t('แตะเพื่อเพิ่ม')}</span>
                                <span class="cfk-price">+${this.bahtShort(CFApp.minPriceOf(p))}</span>
                            </span>
                        </span>
                    </button>`;
                }).join('')}
            </div>
            <div class="cfk-actionbar">
                <button class="cfk-btn cfk-btn-ghost" onclick="CFKiosk.back()">${CFKioskArt.icon('back')} ${this.t('กลับ')}</button>
                <button class="cfk-btn cfk-btn-primary cfk-btn-grow" onclick="CFKiosk.toPay()">
                    ${this.t('ชำระเงิน')} ${this.bahtShort(this.cartTotal())}
                </button>
            </div>
        </div>`;
    },

    /** เพิ่มจากหน้าแนะนำ — ใช้ค่าเริ่มต้นของกฎ ไม่ต้องให้ลูกค้าเลือกซ้ำ */
    quickAdd(productId) {
        const p = CFStore.byId('products', productId);
        if (!p || p.soldOut || CFRulesCore.offHours(p)) return;
        const sv = CFApp.serveTypesOf(p)[0];
        this.state.cart.push({
            lineId: 'L' + Date.now().toString(36), productId, serveType: sv, qty: 1,
            mods: CFRules.defaultsFor(sv, p.categoryId),
        });
        this.render();
        this.toast(this.t('เพิ่ม {name} แล้ว', { name: this.nm(p) }));
    },

    /* ══════════════════════════════════════════════════════
       หน้า 7 — ชำระเงิน
       ══════════════════════════════════════════════════════ */
    /* ══════════════════════════════════════════════════════
       หน้า 6.5 — เลขโต๊ะ / เลขป้ายตั้งโต๊ะ (ค่าตั้ง tableTagMode)
       จ่ายก่อนแล้วนั่งรอ: พนักงานต้องรู้ว่าจะยกจานไปที่ไหน · กลับบ้านไม่ต้องถาม
       ══════════════════════════════════════════════════════ */
    tagMode() {
        const m = this.cfg().tableTagMode;
        return (m === 'TABLE_NO' || m === 'TAG_NO') && this.state.dining !== 'TAKE_AWAY' ? m : null;
    },
    toPay() {
        if (this.tagMode()) { this.state.tagInput = this.state.tableLabel || ''; this.go('tag'); }
        else this.go('pay');
    },

    screen_tag() {
        const isTable = this.tagMode() === 'TABLE_NO';
        const v = this.state.tagInput || '';
        const key = (k, label, cls) =>
            `<button class="cfk-key ${cls || ''}" onclick="CFKiosk.tagKey('${k}')">${label}</button>`;
        return `
        ${this.topHtml({ title: isTable ? this.t('นั่งโต๊ะไหน?') : this.t('เลขป้ายตั้งโต๊ะ'),
                         sub: isTable ? this.t('ดูเลขที่ป้ายบนโต๊ะ พนักงานจะยกอาหารไปให้')
                                      : this.t('หยิบป้ายตั้งโต๊ะที่เคาน์เตอร์ แล้วกรอกเลขบนป้าย'),
                         back: 'cart' })}
        <div class="cfk-tagpad">
            <div class="cfk-tag-display ${v ? '' : 'is-empty'}" aria-live="polite">${v ? CFApp.esc(v) : (isTable ? this.t('เลขโต๊ะ') : this.t('เลขป้าย'))}</div>
            <div class="cfk-keypad">
                ${['1','2','3','4','5','6','7','8','9'].map((k) => key(k, k)).join('')}
                ${key('CLR', this.t('ล้าง'), 'is-fn')}${key('0', '0')}${key('DEL', this.t('ลบ'), 'is-fn')}
            </div>
            <div class="cfk-actionbar">
                <button class="cfk-btn cfk-btn-ghost" onclick="CFKiosk.tagDone(true)">${this.t('ข้าม · รับที่เคาน์เตอร์')}</button>
                <button class="cfk-btn cfk-btn-primary cfk-btn-grow" ${v ? '' : 'disabled'}
                        onclick="CFKiosk.tagDone(false)">${this.t('ต่อไป · เลือกวิธีชำระ')}</button>
            </div>
        </div>`;
    },
    tagKey(k) {
        let v = this.state.tagInput || '';
        if (k === 'DEL') v = v.slice(0, -1);
        else if (k === 'CLR') v = '';
        else if (v.length < 4) v += k;            // โต๊ะ/ป้ายในร้านไม่เกิน 4 หลัก
        this.state.tagInput = v;
        this.render();
    },
    tagDone(skip) {
        this.state.tableLabel = skip ? null : (this.state.tagInput || null);
        this.go('pay');
    },

    /**
     * ช่องทางที่ใช้ได้ตอนนี้ — มาจากเซิร์ฟเวอร์ (ตามค่าตั้ง + Beam ติดต่อได้ไหม)
     * โหมดเดโม/อาร์ติแฟกต์ไม่มีเซิร์ฟเวอร์ → เงินสด + QR แบบเดิม
     */
    payMethods() {
        const m = this.state.payMethods;
        if (!this.canQr() || !m) return { cash: true, staticQr: true, beamQr: false, boltCard: false };
        return m;
    },
    loadMethods(force) {
        if (!this.canQr() || !window.CFApi) return Promise.resolve();
        if (!force && this._pmAt && Date.now() - this._pmAt < 15000) return Promise.resolve();
        this._pmAt = Date.now();
        return CFApi.get('/api/payments/methods').then((r) => {
            const before = JSON.stringify(this.state.payMethods || null);
            this.state.payMethods = r.methods;
            if (this.state.screen === 'pay' && before !== JSON.stringify(r.methods)) this.render();
        }).catch(() => { /* ใช้ค่าเดิมต่อ */ });
    },

    screen_pay() {
        setTimeout(() => this.loadMethods(), 0);
        const m = this.payMethods();
        const btn = (fn, icon, title, sub) => `
                <button class="cfk-paychoice" onclick="CFKiosk.${fn}">
                    <span class="cfk-paychoice-ic">${CFKioskArt.icon(icon)}</span><b>${title}</b><small>${sub}</small>
                </button>`;
        const choices = [
            m.beamQr ? btn("submitBeam('QR')", 'qr', this.t('QR พร้อมเพย์'), this.t('สแกนจ่าย ระบบยืนยันเอง')) : '',
            m.boltCard ? btn("submitBeam('TERMINAL')", 'card', this.t('บัตร / e-wallet'), this.t('แตะบัตรที่เครื่องข้างจอ')) : '',
            m.staticQr ? btn("submit('QR')", 'qr', this.t('QR พร้อมเพย์ (ร้าน)'),
                this.useCam() ? this.t('สแกนจ่ายด้วยมือถือ แล้วยื่นสลิปที่กล้อง') : this.t('สแกนจ่ายด้วยมือถือ')) : '',
            m.cash ? btn("submit('CASH')", 'cash', this.t('เงินสด'), this.t('ชำระที่เคาน์เตอร์')) : '',
        ].join('');
        return `
        ${this.brandTopHtml({ mode: true })}
        <div class="cfk-pay">
            <button class="cfk-dining-back" onclick="CFKiosk.back()">${CFKioskArt.icon('back')} ${this.t('กลับ')}</button>
            <h2>${this.t('เลือกวิธีชำระ')}</h2>
            <strong class="cfk-pay-total">${this.bahtShort(this.cartTotal())}</strong>
            ${choices || `<div class="cfk-note">${CFKioskArt.icon('alert')}
                <span>${this.t('ตอนนี้ไม่มีช่องทางชำระที่ใช้ได้ — กรุณาแจ้งพนักงาน')}</span></div>`}
        </div>`;
    },

    /* ══════════════════════════════════════════════════════
       จ่ายผ่าน Beam — QR ยืนยันเอง / แตะบัตรที่เครื่อง Bolt
       เซิร์ฟเวอร์เป็นคนตัดสินว่าจ่ายแล้ว (ถาม Beam เอง) หน้าจอแค่ถามสถานะซ้ำ
       ══════════════════════════════════════════════════════ */
    submitBeam(channel) {
        if (!this.canQr()) return;
        return this.placeOrder(channel === 'QR' ? 'BEAM_QR' : 'BEAM_TERMINAL');
    },

    /** เริ่มเก็บเงินกับบิลที่สร้างแล้ว · Beam ใช้ไม่ได้ → QR ของร้านกับบิลเดิม หรือส่งให้แคชเชียร์ */
    async startCharge(channel) {
        try {
            this.state.charge = await CFApi.post('/api/orders/' + encodeURIComponent(this.state.orderId) + '/charges', { channel });
            this.go(channel === 'QR' ? 'beamqr' : 'bolt');
        } catch (err) {
            this.toast(err.message || this.t('เริ่มชำระไม่สำเร็จ'));
            // ถามช่องทางใหม่ให้เสร็จก่อนตัดสินใจ — เซิร์ฟเวอร์เพิ่งรู้ว่า Beam ใช้ไม่ได้ จึงเปิด QR ของร้านกลับมา
            await this.loadMethods(true);
            // บิลอยู่ที่ "รอชำระ QR" แล้ว (ไปเป็นรอเงินสดไม่ได้) → ใช้ QR ของร้านกับบิลเดิม หรือให้พนักงานตรวจ
            if (this.payMethods().staticQr) this.go('qr');
            else await this.qrTimeout();
        }
    },

    watchCharge() {
        clearInterval(this._chargeT);
        clearTimeout(this._failT);
        const ch = this.state.charge;
        if (!ch) return;
        if (ch.failed) {
            // ลูกค้าเดินหนีไป → ส่งบิลเข้าคิวตรวจของแคชเชียร์แบบเงียบ ไม่ค้างหน้านี้ตลอด
            this._failT = setTimeout(() => {
                if (['beamqr', 'bolt'].includes(this.state.screen) && this.state.charge === ch) this.qrTimeout(null);
            }, (this.cfg().kioskIdleSec || 90) * 1000);
            return;
        }
        const tick = async () => {
            const left = Math.max(0, Math.round((new Date(ch.expiresAt) - Date.now()) / 1000));
            const el = document.getElementById('cfkLeft');
            if (el) el.textContent = left;
            if ((this._chargeN = (this._chargeN || 0) + 1) % 2) return;     // ถามเซิร์ฟเวอร์ทุก 2 วินาที
            try {
                const r = await CFApi.get('/api/orders/' + encodeURIComponent(this.state.orderId) + '/charges/' + encodeURIComponent(ch.chargeId));
                if (!['beamqr', 'bolt'].includes(this.state.screen)) return;
                if (r.status === 'SUCCEEDED') { clearInterval(this._chargeT); this.go('done', { kind: 'PAID' }); }
                else if (r.status === 'FAILED') {
                    clearInterval(this._chargeT);
                    ch.failed = true;       // ข้อความค้างบนหน้า (toast หายไปกับการวาดใหม่)
                    this.render();
                } else if (r.status === 'EXPIRED' || r.status === 'CANCELED') {
                    clearInterval(this._chargeT);
                    this.go('done', { kind: 'TIMEOUT' });
                }
            } catch (err) { /* เน็ตสะดุด — ถามรอบหน้าใหม่ */ }
        };
        this._chargeN = 0;
        this._chargeT = setInterval(tick, 1000);
        tick();
    },

    /** แจ้งพนักงาน / ยกเลิก: ยกเลิก charge แล้วส่งบิลให้แคชเชียร์ตรวจ (ลูกค้าอาจจ่ายไปแล้วขณะกด) */
    async beamGiveUp() {
        clearInterval(this._chargeT);
        const ch = this.state.charge;
        if (ch) {
            await CFApi.post('/api/orders/' + encodeURIComponent(this.state.orderId) + '/charges/' +
                encodeURIComponent(ch.chargeId) + '/cancel', {}).catch(() => {});
        }
        await this.qrTimeout();
    },

    screen_beamqr() {
        const ch = this.state.charge;
        setTimeout(() => this.watchCharge(), 0);
        const img = ch && ch.display && ch.display.imageBase64
            ? `<div class="cfk-qr has-qr"><img class="cfk-qr-png" alt="${this.t('QR พร้อมเพย์')}" src="data:image/png;base64,${ch.display.imageBase64}"></div>`
            : `<div class="cfk-qr">${CFKioskArt.icon('alert')}<span>${this.t('แสดง QR ไม่ได้ — กรุณาแจ้งพนักงาน')}</span></div>`;
        const left = ch ? Math.max(0, Math.round((new Date(ch.expiresAt) - Date.now()) / 1000)) : 0;
        return `
        ${this.topHtml({ title: this.t('สแกนเพื่อชำระเงิน'), sub: this.t('ระบบยืนยันเอง ไม่ต้องยกสลิป') })}
        <div style="display:grid;grid-template-rows:1fr auto;min-height:0">
            <div class="cfk-center">
                ${ch && ch.failed ? '' : img}
                <div class="cfk-done-no cfk-payamt">฿${CFApp.money(ch ? ch.amount : 0)}</div>
                ${ch && ch.failed ? this.failNoteHtml(this.t('ชำระไม่สำเร็จ')) : `<div class="cfk-note cfk-note-ok">${CFKioskArt.icon('timer')}
                    <span>${this.t('เหลือเวลา {sec} วินาที · จ่ายแล้วหน้าจอจะเปลี่ยนเอง', { sec: `<b class="cfk-countdown" id="cfkLeft">${left}</b>` })}</span></div>`}
            </div>
            <div class="cfk-actionbar">
                <button class="cfk-btn cfk-btn-ghost cfk-btn-grow" onclick="CFKiosk.askEditOrder()">${this.t('แก้รายการ')}</button>
                <button class="cfk-btn cfk-btn-ghost cfk-btn-grow" onclick="CFKiosk.beamGiveUp()">${this.t('แจ้งพนักงาน')}</button>
                ${ch && ch.failed ? `<button class="cfk-btn cfk-btn-primary cfk-btn-grow" onclick="CFKiosk.startCharge('QR')">${this.t('ลองอีกครั้ง')}</button>` : ''}
            </div>
        </div>`;
    },

    failNoteHtml(msg) {
        return `<div class="cfk-note cfk-note-warn">${CFKioskArt.icon('alert')}<span>${msg}</span></div>`;
    },

    screen_bolt() {
        const ch = this.state.charge;
        setTimeout(() => this.watchCharge(), 0);
        const left = ch ? Math.max(0, Math.round((new Date(ch.expiresAt) - Date.now()) / 1000)) : 0;
        const m = this.payMethods();
        return `
        ${this.topHtml({ title: this.t('ชำระที่เครื่องรับบัตร'), sub: this.t('แตะบัตร หรือสแกน QR ที่เครื่องข้างจอ') })}
        <div style="display:grid;grid-template-rows:1fr auto;min-height:0">
            <div class="cfk-center">
                <div class="cfk-done-ico wait">${CFKioskArt.icon('tap')}</div>
                <div class="cfk-done-label">${this.t('ยอดที่ต้องชำระ')}</div>
                <div class="cfk-done-no">฿${CFApp.money(ch ? ch.amount : 0)}</div>
                ${ch && ch.failed ? this.failNoteHtml(this.t('ชำระไม่สำเร็จ ลองแตะบัตรใหม่ หรือเลือก QR')) : `<div class="cfk-note cfk-note-ok">${CFKioskArt.icon('timer')}
                    <span>${this.t('เหลือเวลา {sec} วินาที · ชำระแล้วหน้าจอจะเปลี่ยนเอง', { sec: `<b class="cfk-countdown" id="cfkLeft">${left}</b>` })}</span></div>`}
            </div>
            <div class="cfk-actionbar">
                <button class="cfk-btn cfk-btn-ghost" onclick="CFKiosk.askEditOrder()">${this.t('แก้รายการ')}</button>
                <button class="cfk-btn cfk-btn-ghost" onclick="CFKiosk.beamGiveUp()">${this.t('แจ้งพนักงาน')}</button>
                ${ch && ch.failed ? `<button class="cfk-btn cfk-btn-primary cfk-btn-grow" onclick="CFKiosk.startCharge('TERMINAL')">${this.t('ลองอีกครั้ง')}</button>` : ''}
                ${m.beamQr ? `<button class="cfk-btn cfk-btn-primary cfk-btn-grow" onclick="CFKiosk.startCharge('QR')">
                    ${CFKioskArt.icon('qr')} ${this.t('เปลี่ยนเป็น QR')}</button>` : ''}
            </div>
        </div>`;
    },

    /**
     * สร้างออเดอร์จริงแล้วส่งเข้าคิวแคชเชียร์
     *
     * เป็น async เพราะเมื่อต่อกับเซิร์ฟเวอร์จริง CFOrders.create/transition คืน Promise
     * (บนอาร์ติแฟกต์ที่ทำงานในหน่วยความจำ await กับค่าธรรมดาก็ไม่มีผลอะไร)
     *
     * ⚠️ ต้องกันการกดซ้ำ — ลูกค้ายืนหน้าจอแล้วปุ่มไม่ตอบทันทีจะกดรัว
     *    ถ้าปล่อยไว้จะได้สามออเดอร์และเก็บเงินสามรอบ
     */
    submit(method) { return this.placeOrder(method === 'CASH' ? 'CASH' : 'QR'); },

    /**
     * kind: CASH (จ่ายที่เคาน์เตอร์) · QR (QR ของร้าน + สลิป) · BEAM_QR · BEAM_TERMINAL
     * ต่อเซิร์ฟเวอร์ไม่ติด → เก็บออเดอร์ไว้ในเครื่องแล้วส่งซ้ำด้วย clientUuid เดิม
     * (เซิร์ฟเวอร์คืนบิลเดิมถ้าครั้งก่อนไปถึงแล้วแค่คำตอบหาย — ไม่มีวันได้สองบิล)
     */
    orderOpts(kind) {
        return {
            kioskId: this.state.deviceId,
            paymentMethod: kind === 'CASH' ? 'CASH' : kind === 'BEAM_TERMINAL' ? 'CARD' : 'QR',
            diningOption: this.state.dining || 'DINE_IN',
            clientUuid: this._clientUuid,
            expectTotal: this.cartTotal(),
            submitAs: kind === 'CASH' ? 'WAITING_CASH' : 'WAITING_PAYMENT',
            tableLabel: this.state.tableLabel || undefined,
        };
    },

    async placeOrder(kind) {
        if (this._submitting) return;
        this._submitting = true;
        this.setBusy(true, kind === 'BEAM_QR' ? this.t('กำลังสร้าง QR…')
            : kind === 'BEAM_TERMINAL' ? this.t('กำลังส่งยอดไปที่เครื่อง…') : this.t('กำลังส่งออเดอร์…'));
        try {
            // clientUuid ผูกกับ "การกดชำระครั้งนี้" — retry ตอนเน็ตสะดุดจึงได้ใบเดิม
            this._clientUuid = this._clientUuid || this.uuid();
            const opts = this.orderOpts(kind);
            let orderId;
            try {
                orderId = await CFOrders.create(this.state.cart, Object.assign({ throwOffline: this.canQr() }, opts));
            } catch (err) {
                if (err && err.offline) { this.queueOrder(kind, opts); return; }
                throw err;
            }
            if (!orderId) { this.toast(this.t('สร้างออเดอร์ไม่สำเร็จ')); return; }
            await this.afterOrder(kind, orderId);
        } finally {
            this._submitting = false;
            this.setBusy(false);
        }
    },

    /** ได้บิลแล้ว — ไปต่อตามวิธีจ่ายที่ลูกค้าเลือกไว้ */
    async afterOrder(kind, orderId) {
        // เก็บตะกร้าไว้ — ลูกค้ากด "แก้รายการ" ที่หน้าชำระ แล้วบิลถูกยกเลิก ต้องคืนของกลับเข้าตะกร้า
        this._orderCart = { orderId, cart: ((this.state.pending && this.state.pending.cart) || this.state.cart).slice() };
        this.state.cart = [];
        this.state.pending = null;
        this.state.orderId = orderId;
        this._clientUuid = null;          // ออเดอร์ถัดไปต้องได้ uuid ใหม่
        if (kind === 'CASH') this.go('done', { kind: 'CASH' });
        else if (kind === 'QR') this.go('qr');
        else await this.startCharge(kind === 'BEAM_QR' ? 'QR' : 'TERMINAL');
    },

    queueOrder(kind, opts) {
        this.state.pending = {
            kind, opts, cart: this.state.cart.slice(), total: this.cartTotal(), at: Date.now(),
        };
        this.setOnline(false);
        this.go('sending');
    },

    /** รหัสอ้างอิงสั้นของออเดอร์ที่ยังส่งไม่ได้ — ลูกค้าบอกแคชเชียร์ได้ถ้าต้องไปสั่งที่เคาน์เตอร์ */
    pendingRef(p) {
        const u = (p && p.opts && p.opts.clientUuid) || '';
        return u.replace(/-/g, '').slice(0, 4).toUpperCase();
    },
    pendingLeft(p) {
        const sec = this.cfg().kioskOfflineWaitSec || 90;
        return Math.max(0, Math.ceil((p.at + sec * 1000 - Date.now()) / 1000));
    },

    screen_sending() {
        const p = this.state.pending;
        if (!p) return this.screen_attract();
        setTimeout(() => this.watchPending(), 0);
        return `
        <div class="cfk-top"><div class="cfk-top-title"><b>${this.t('กำลังส่งออเดอร์')}</b>
            <span>${this.t('เครือข่ายของร้านขัดข้องชั่วคราว ไม่ต้องสั่งใหม่')}</span></div></div>
        <div style="display:grid;grid-template-rows:1fr auto;min-height:0">
            <div class="cfk-center">
                <div class="cfk-done-ico wait">${CFKioskArt.icon('timer')}</div>
                <div class="cfk-done-label">${this.t('รหัสอ้างอิง')}</div>
                <div class="cfk-done-no">${CFApp.esc(this.pendingRef(p))}</div>
                <div class="cfk-note cfk-note-warn">${CFKioskArt.icon('alert')}
                    <span>${this.t('ยอด ฿{amt} · ระบบส่งให้เองเมื่อเชื่อมต่อได้ — รออีก {sec} วินาที', {
                        amt: CFApp.money(p.total), sec: `<b class="cfk-countdown" id="cfkPendLeft">${this.pendingLeft(p)}</b>` })}</span></div>
            </div>
            <div class="cfk-actionbar">
                <button class="cfk-btn cfk-btn-ghost cfk-btn-grow" onclick="CFKiosk.giveUpPending()">${this.t('ไม่รอ · ไปสั่งที่เคาน์เตอร์')}</button>
            </div>
        </div>`;
    },

    watchPending() {
        clearInterval(this._pendT);
        const p = this.state.pending;
        if (!p) return;
        let n = 0;
        const tick = () => {
            if (this.state.screen !== 'sending' || this.state.pending !== p) { clearInterval(this._pendT); return; }
            const left = this.pendingLeft(p);
            const el = document.getElementById('cfkPendLeft');
            if (el) el.textContent = left;
            if (left <= 0) { this.giveUpPending(); return; }
            if (n++ % 3 === 0) this.retryPending();         // ลองส่งทุก 3 วินาที
        };
        this._pendT = setInterval(tick, 1000);
        tick();
    },

    async retryPending() {
        const p = this.state.pending;
        if (!p || this._retrying) return;
        this._retrying = true;
        try {
            let orderId;
            try {
                orderId = await CFOrders.create(p.cart, Object.assign({}, p.opts, { throwOffline: true }));
            } catch (err) {
                return;                                   // ยังต่อไม่ติด — รอบหน้าลองใหม่
            }
            if (this.state.pending !== p) return;         // ลูกค้ากดไม่รอไปแล้ว
            clearInterval(this._pendT);
            if (!orderId) {
                // เซิร์ฟเวอร์ตอบปฏิเสธ (เช่นราคาเปลี่ยน/ของหมดระหว่างเน็ตหลุด) — กลับไปตะกร้าให้ตรวจใหม่
                this.state.pending = null;
                this.state.cart = p.cart.filter((l) => CFStore.byId('products', l.productId));
                this._clientUuid = null;
                this.go(this.state.cart.length ? 'cart' : 'attract');
                return;
            }
            this.setOnline(true);
            await this.afterOrder(p.kind, orderId);
        } finally {
            this._retrying = false;
        }
    },

    /** หมดเวลารอ / ลูกค้าไม่รอ — สรุปรายการให้ถือไปสั่งที่เคาน์เตอร์ */
    giveUpPending() {
        clearInterval(this._pendT);
        const p = this.state.pending;
        this.state.pending = null;
        this._clientUuid = null;
        this.go('sendfail', { p });
    },

    screen_sendfail(params) {
        const e = CFApp.esc;
        const p = (params && params.p) || null;
        if (!p) return this.screen_attract();
        const rows = p.cart.map((l) => {
            const prod = CFStore.byId('products', l.productId);
            return `<div class="cfk-sum-row"><span>${e(prod ? this.nm(prod) : l.productId)}</span><b>× ${l.qty}</b></div>`;
        }).join('');
        return `
        <div class="cfk-top"><div class="cfk-top-title"><b>${this.t('ส่งออเดอร์ไม่สำเร็จ')}</b>
            <span>${this.t('ยังไม่ได้ตัดเงิน · กรุณาสั่งที่เคาน์เตอร์')}</span></div></div>
        <div style="display:grid;grid-template-rows:1fr auto;min-height:0">
            <div class="cfk-center">
                <div class="cfk-done-ico warn">${CFKioskArt.icon('alert')}</div>
                <div class="cfk-done-label">${this.t('แสดงหน้านี้ที่เคาน์เตอร์ · รหัสอ้างอิง')}</div>
                <div class="cfk-done-no">${e(this.pendingRef(p))}</div>
                <div class="cfk-sum">${rows}
                    <div class="cfk-sum-row cfk-sum-total"><span>${this.t('รวม')}</span><b>฿${CFApp.money(p.total)}</b></div></div>
            </div>
            <div class="cfk-actionbar">
                <button class="cfk-btn cfk-btn-primary cfk-btn-grow" onclick="CFKiosk.reset()">${this.t('เสร็จสิ้น')}</button>
            </div>
        </div>`;
    },

    /** ม่านบางกันการกดระหว่างรอเซิร์ฟเวอร์ — ลูกค้าต้องเห็นว่าเครื่องกำลังทำงาน */
    /** ม่านรอระหว่างตรวจสลิป — คลุมใต้แถบหัว กันแตะปุ่มซ้อนตอนเซิร์ฟเวอร์กำลังอ่าน */
    slipLoading(on) {
        const old = document.getElementById('cfkChecking');
        if (old) old.remove();
        if (!on) return;
        this.stage.insertAdjacentHTML('beforeend', `
            <div class="cfk-checking" id="cfkChecking" role="status">
                <i></i>
                <b>${this.t('กำลังตรวจสลิป…')}</b>
                <span>${this.t('กรุณารอสักครู่ ระบบกำลังตรวจยอดเงินและเวลาโอน')}</span>
            </div>`);
    },

    setBusy(on, text) {
        let el = document.getElementById('cfkBusy');
        if (on) {
            if (!el) {
                el = document.createElement('div');
                el.id = 'cfkBusy';
                el.className = 'cfk-busy';
                this.stage.appendChild(el);
            }
            el.textContent = text || this.t('กำลังทำงาน…');
        } else if (el) {
            el.remove();
        }
    },

    /* ── QR + นับถอยหลัง + กล้องตรวจสลิป (§14, §16, §17) ──
       หน้าเดียวจบ: QR → ยอด/เวลา → การ์ด "ยกสลิปให้กล้อง" → ภาพกล้องจริง
       ระบบจับสลิปและตรวจเองอัตโนมัติ (§17) จับไม่ได้ให้กด "แจ้งพนักงาน" */
    screen_qr() {
        const o = CFStore.byId('orders', this.state.orderId) || { orderNo: '—', total: 0 };
        const sec = CFStore.settings().qrTimeoutSec || 60;
        const cam = this.useCam();
        const demo = !this.canQr();
        const showCam = cam || demo;
        // ต่อกับเซิร์ฟเวอร์จริง → ขอ QR ที่ผูกยอดไว้แล้ว · โหมดเดโม → กล่องจำลองเหมือนเดิม
        setTimeout(() => {
            if (this.canQr()) this.loadQr(); else this.startQr(sec);
            if (cam) this.camStart();
        }, 0);

        const guide = showCam ? `
                <div class="cfk-slipcard">
                    <span class="cfk-slipcard-art" aria-hidden="true">${CFKioskArt.slipGuide()}</span>
                    <b>${this.t('โอนแล้ว ยกสลิปให้กล้องใต้จออ่าน')}</b>
                    <small>${this.t('ระบบตรวจยอดเงิน เวลาโอน และเลขอ้างอิงซ้ำ')}</small>
                </div>` : '';

        const camBox = demo ? `
                <div class="cfk-cam" data-state="demo">
                    <div class="cfk-cam-msg">${CFKioskArt.icon('camera')}
                        <span>${this.t('กล้องตรวจสลิปใช้ได้เมื่อต่อเซิร์ฟเวอร์ในร้าน')}</span></div>
                </div>`
            : cam ? `
                <div class="cfk-cam" id="cfkCam" data-state="starting">
                    <video id="cfkCamVideo" autoplay muted playsinline></video>
                    <img id="cfkCamShot" alt="">
                    <div class="cfk-cam-aim"><i></i><i></i><i></i><i></i></div>
                    <div class="cfk-cam-msg" id="cfkCamMsg">${CFKioskArt.icon('camera')}
                        <span>${this.t('กำลังเปิดกล้อง…')}</span></div>
                </div>` : '';

        return `
        ${this.brandTopHtml()}
        <div style="display:grid;grid-template-rows:1fr auto;min-height:0">
            <div class="cfk-qrpage ${showCam ? 'has-cam' : ''}">
                <div class="cfk-qrpage-pay">
                    <h2>${this.t('สแกนจ่ายด้วยแอปธนาคาร')}</h2>
                    <div class="cfk-qr" id="cfkQrBox">
                        ${CFKioskArt.icon('qr')}
                        <span>${this.canQr() ? this.t('กำลังสร้าง QR…') : this.t('QR จำลองสำหรับเดโม')}</span>
                    </div>
                    <p>${this.t('พร้อมเพย์ของร้าน')} · ${CFApp.esc(CFStore.settings().shopName)} · ${this.t('ออเดอร์ {no}', { no: CFApp.esc(o.orderNo) })}</p>
                    <strong class="cfk-qrpage-total">${this.bahtShort(o.total)}</strong>
                    <div class="cfk-note cfk-note-ok">
                        ${CFKioskArt.icon('timer')}
                        <span>${this.t('เหลือเวลา {sec} วินาที', { sec: `<b class="cfk-countdown" id="cfkLeft">${sec}</b>` })}</span>
                    </div>
                </div>
                ${showCam ? `<div class="cfk-qrpage-cam">${guide}${camBox}</div>` : ''}
            </div>
            <div class="cfk-actionbar">
                <button class="cfk-btn cfk-btn-ghost ${cam ? 'cfk-btn-grow' : ''}"
                        onclick="CFKiosk.askEditOrder()">${this.t('แก้รายการ')}</button>
                <button class="cfk-btn cfk-btn-ghost ${cam ? 'cfk-btn-grow' : ''}"
                        onclick="CFKiosk.qrTimeout()">${this.t('แจ้งพนักงาน')}</button>
                ${cam ? '' : `<button class="cfk-btn cfk-btn-primary cfk-btn-grow" onclick="CFKiosk.qrPaid()">
                    ${CFKioskArt.icon('check')} ${this.canQr() ? this.t('โอนแล้ว') : this.t('จำลองว่าชำระแล้ว')}
                </button>`}
            </div>
        </div>`;
    },

    /** มีเซิร์ฟเวอร์จริงให้ออก QR ไหม — อาร์ติแฟกต์/เดโมไม่มี */
    canQr() { return !!(window.CFStore && CFStore.mode === 'api'); },

    /** ใช้กล้องตรวจสลิปไหม — ต้องมีเซิร์ฟเวอร์ (OCR อยู่ที่นั่น) และร้านไม่ได้ปิดไว้ */
    useCam() { return this.canQr() && CF_SLIP_MODE(CFStore.settings()) !== 'off'; },

    /**
     * ขอ QR ที่ผูกยอดจากเซิร์ฟเวอร์
     * ยอดฝังอยู่ใน payload ลูกค้าจึงพิมพ์ยอดผิดไม่ได้ และเราตรวจซ้ำได้ตอนอ่านสลิป
     */
    async loadQr() {
        const box = document.getElementById('cfkQrBox');
        try {
            const r = await CFApi.post('/api/orders/' +
                encodeURIComponent(this.state.orderId) + '/qr', {});
            if (!box) return;
            this._qrPayload = r.payload;
            box.classList.add('has-qr');
            box.innerHTML = '<div class="cfk-qr-img">' + r.svg + '</div>';
            // นับถอยหลังจากเวลาหมดอายุจริงของเซิร์ฟเวอร์ ไม่ใช่ค่าคงที่ฝั่งเบราว์เซอร์
            this.startQr(Math.max(1, Math.round((new Date(r.expiresAt) - Date.now()) / 1000)));
        } catch (err) {
            if (box) {
                box.innerHTML = CFKioskArt.icon('alert') +
                    '<span>' + CFApp.esc(err.message || this.t('สร้าง QR ไม่สำเร็จ')) +
                    '<br>' + this.t('กรุณาชำระที่เคาน์เตอร์') + '</span>';
            }
            // ออก QR ไม่ได้ก็ต้องขายต่อได้ — ส่งให้แคชเชียร์จัดการแทน ไม่ใช่ค้างคาหน้าจอ
            clearInterval(this._qr);
            this.camStop();
        }
    },

    startQr(sec) {
        clearInterval(this._qr);
        this._qrLeft = sec;
        const el0 = document.getElementById('cfkLeft');
        if (el0) el0.textContent = sec;
        this._qr = setInterval(() => {
            this._qrLeft--;
            const el = document.getElementById('cfkLeft');
            if (el) el.textContent = Math.max(0, this._qrLeft);
            if (this._qrLeft <= 0) { clearInterval(this._qr); this.qrTimeout(null); }
        }, 1000);
    },

    /* ── กล้องตรวจสลิป (วิธีสแกนยกมาจาก cafeflow) ──────────
       เบราว์เซอร์ทำแค่ "รู้ว่ามีสลิปอยู่หน้ากล้อง" แล้วเลือกภาพที่คมที่สุดส่งไป
       การอ่านยอดและตัดสินว่าจ่ายแล้วอยู่ที่เซิร์ฟเวอร์ทั้งหมด —
       ถ้าคีออสก์เป็นคนบอกว่า "ผ่าน" ใครก็ปลอม request ได้

       จับสลิปจาก mini-QR ที่ธนาคารพิมพ์ไว้บนสลิป: เจอ QR ของสลิปเมื่อไรจึงถ่าย
       ไม่มีปุ่มถ่ายเอง — สลิปที่ไม่มี QR ให้ลูกค้ากด "แจ้งพนักงาน" */
    CAM_SCAN_MS: 200,
    CAM_DIALOG_MS: 60000,       // กล่องถ่ายใหม่ไม่มีใครแตะ = ลูกค้าเดินไปแล้ว → แจ้งพนักงานเอง

    camSet(state, msg, icon) {
        const box = document.getElementById('cfkCam');
        if (!box) return;
        box.dataset.state = state;
        const m = document.getElementById('cfkCamMsg');
        if (m) m.innerHTML = (icon ? CFKioskArt.icon(icon) : '') + '<span>' + msg + '</span>';
    },

    async camStart() {
        this.camStop();
        const token = this._camToken = {};
        if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
            // http:// ที่ไม่ใช่ localhost เบราว์เซอร์ไม่ให้ใช้กล้องเลย (ต้อง HTTPS)
            this.camSet('nocam', this.t('เครื่องนี้ใช้กล้องไม่ได้<br>โอนแล้วกรุณากด "แจ้งพนักงาน"'), 'alert');
            return;
        }
        try {
            const [stream] = await Promise.all([
                navigator.mediaDevices.getUserMedia({
                    video: { width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false,
                }),
                this.loadJsQR(),
            ]);
            if (token !== this._camToken) { stream.getTracks().forEach((t) => t.stop()); return; }
            this._camStream = stream;
            this._exp = this.tuneCamera(stream);
            const v = document.getElementById('cfkCamVideo');
            if (!v) { this.camStop(); return; }
            v.srcObject = stream;
            await v.play().catch(() => {});
            this.camScan();
            this.cue('02_show_slip', true);      // กล้องพร้อมแล้ว — ต่อท้าย 01 ไม่ตัดเสียงที่กำลังพูด
        } catch (err) {
            if (token !== this._camToken) return;
            console.warn('[kiosk] camera', err);
            this.camSet('nocam', this.t('เปิดกล้องไม่ได้<br>โอนแล้วกรุณากด "แจ้งพนักงาน"'), 'alert');
        }
    },

    /** jsQR โหลดเฉพาะตอนใช้ — หน้าอื่นของคีออสก์และอาร์ติแฟกต์ไม่ต้องแบก 250 KB นี้ */
    loadJsQR() {
        if (window.jsQR) return Promise.resolve();
        if (!this._jsqrP) {
            this._jsqrP = new Promise((ok, fail) => {
                const s = document.createElement('script');
                s.src = 'vendor/jsQR.js';
                s.onload = ok;
                s.onerror = () => { this._jsqrP = null; fail(new Error('โหลด jsQR ไม่ได้')); };
                document.head.appendChild(s);
            });
        }
        return this._jsqrP;
    },

    /**
     * อ่าน QR จากกล้องหนึ่งเฟรม — สลับสองแบบทีละเฟรม
     *   คู่ = ทั้งภาพย่อกว้าง 800 (มือถือใกล้ QR ใหญ่ อยู่ตรงไหนก็เจอ)
     *   คี่ = กลางภาพ 60% ความละเอียดเต็ม (QR บนสลิปเล็ก ย่อทั้งภาพแล้วอ่านไม่ออก)
     */
    qrFromVideo(video, tick) {
        const vw = video.videoWidth, vh = video.videoHeight;
        if (!vw || !window.jsQR) return { data: null };
        const c = this._qrCanvas || (this._qrCanvas = document.createElement('canvas'));
        const g = c.getContext('2d', { willReadFrequently: true });
        const full = tick % 2 === 0 || vw < 1000;
        if (full) {
            const s = Math.min(1, 800 / vw);
            c.width = Math.round(vw * s); c.height = Math.round(vh * s);
            g.drawImage(video, 0, 0, c.width, c.height);
        } else {
            const cw = Math.round(vw * 0.6), ch = Math.round(vh * 0.6);
            const s = Math.min(1, 1200 / cw);
            c.width = Math.round(cw * s); c.height = Math.round(ch * s);
            g.drawImage(video, (vw - cw) / 2, (vh - ch) / 2, cw, ch, 0, 0, c.width, c.height);
        }
        const img = g.getImageData(0, 0, c.width, c.height);
        const code = jsQR(img.data, img.width, img.height, { inversionAttempts: 'attemptBoth' });
        return { data: code && code.data ? code.data : null, canvas: c, full };
    },

    /**
     * ปรับกล้องสำหรับจอมือถือที่ยื่นมาห่างราว 25 ซม. (กล้องไม่รองรับก็ข้ามเงียบ ๆ)
     * โฟกัสใกล้ + คืนตัวปรับแสง { update(สถิติภาพ) } — วัดเฉพาะกลางภาพ ไม่งั้นผนังร้านสว่าง
     * ทำให้จอมือถือจ้าจนตัวหนังสือหาย
     */
    tuneCamera(stream) {
        const none = { update() {} };
        const track = stream && stream.getVideoTracks()[0];
        if (!track || !track.getCapabilities) return none;
        const caps = track.getCapabilities();
        const cur = track.getSettings ? track.getSettings() : {};
        const apply = (c) => track.applyConstraints({ advanced: [c] }).catch(() => {});

        const focus = caps.focusMode || [];
        if (focus.includes('continuous')) apply({ focusMode: 'continuous' });
        else if (focus.includes('manual') && caps.focusDistance) {
            apply({ focusMode: 'manual',
                    focusDistance: Math.min(caps.focusDistance.max, Math.max(caps.focusDistance.min, 0.25)) });
        }

        // ช่องปรับแสงตามที่กล้องมี: ชดเชยแสง → เวลารับแสง → ความสว่าง
        let ch = null;
        const ev = caps.exposureCompensation, et = caps.exposureTime, br = caps.brightness;
        if (ev && ev.min < 0) {
            const step = ev.step || 0.5;
            ch = { start: Math.max(ev.min, -1), floor: Math.max(ev.min, -3),
                   down: (v) => v - step, up: (v) => v + step, set: (v) => apply({ exposureCompensation: v }) };
        } else if ((caps.exposureMode || []).includes('manual') && et && cur.exposureTime > 0) {
            const auto = caps.exposureMode.includes('continuous');
            const start = cur.exposureTime;
            ch = { start, floor: Math.max(et.min, start / 8),
                   down: (v) => v * 0.8, up: (v) => (v * 1.25 >= start ? start : v * 1.25),
                   set: (v) => apply(v >= start && auto ? { exposureMode: 'continuous' }
                                                       : { exposureMode: 'manual', exposureTime: v }) };
        } else if (br && typeof cur.brightness === 'number' && br.max > br.min) {
            const step = Math.max(br.step || 1, (br.max - br.min) / 16);
            ch = { start: cur.brightness, floor: Math.max(br.min, cur.brightness - (br.max - br.min) / 2),
                   down: (v) => v - step, up: (v) => v + step, set: (v) => apply({ brightness: v }) };
        }
        if (!ch) return none;

        let v = ch.start, lastSeen = 0, lastAdj = 0;
        const go = (next) => {
            next = Math.min(ch.start, Math.max(ch.floor, next));
            if (next !== v) { v = next; ch.set(v); }
        };
        if (ev && ev.min < 0) ch.set(v);          // จอมือถือสว่างในตัว เริ่มที่ -1
        return {
            update(st) {
                const now = Date.now();
                if (!st || st.screen < 0.15) {      // ไม่เห็นมือถือเกิน 5 วิ → กลับค่าเริ่ม
                    if (lastSeen && now - lastSeen > 5000) { lastSeen = 0; go(ch.start); }
                    return;
                }
                lastSeen = now;
                if (now - lastAdj < 1000) return;
                if (st.glare > 0.04) { lastAdj = now; go(ch.down(v)); }
                else if (st.glare < 0.005 && v < ch.start) { lastAdj = now; go(ch.up(v)); }
            },
        };
    },

    /** คุณภาพภาพ: sharp = ความคม · glare = จุดขาวจ้ากลางภาพ · screen = พื้นสว่างกลางภาพ (มีมือถือยกมาไหม) */
    frameStats(canvas) {
        const w = 400, h = Math.round(400 * canvas.height / canvas.width);
        const s = document.createElement('canvas');
        s.width = w; s.height = h;
        const x = s.getContext('2d', { willReadFrequently: true });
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
        let clip = 0, bright = 0, c = 0;
        for (let y = Math.floor(h / 4); y < Math.floor(h * 3 / 4); y++) {
            for (let xx = Math.floor(w / 4); xx < Math.floor(w * 3 / 4); xx++) {
                const v = g[y * w + xx];
                if (v >= 250) clip++;
                if (v >= 170) bright++;
                c++;
            }
        }
        return { sharp: sq / n - mean * mean, glare: clip / c, screen: bright / c };
    },

    /** บอกลูกค้าทันทีว่าทำไมยังอ่านไม่ได้ — ราววินาทีละครั้ง เป็นแบบเดิมติดกัน 2 ครั้งจึงเปลี่ยนข้อความ */
    liveHint(canvas) {
        this._hintTick = (this._hintTick || 0) + 1;
        if (this._hintTick % 5) return;
        const st = this.frameStats(canvas);
        if (this._exp) this._exp.update(st);
        const kind = st.screen < 0.15 ? null : st.glare > 0.12 ? 'glare' : st.sharp < 40 ? 'blur' : null;
        if (kind !== this._hintPrev) { this._hintPrev = kind; return; }
        const text = kind === 'glare' ? this.t('มีแสงสะท้อน เอียงมือถือเล็กน้อย')
            : kind === 'blur' ? this.t('ภาพยังไม่ชัด ถือนิ่ง ๆ ห่างกล้องราว 1 คืบ')
            : this.t('วางหน้าจอสลิปในกรอบ — ระบบถ่ายให้เอง');
        this.camSet('scan', text, kind ? 'alert' : 'camera');
    },

    camScan() {
        clearInterval(this._camT);
        this._hintPrev = null;
        this.camSet('scan', this.t('วางหน้าจอสลิปในกรอบ — ระบบถ่ายให้เอง'), 'camera');

        let tick = 0, lastWrong = 0;
        this._camT = setInterval(() => {
            const v = document.getElementById('cfkCamVideo');
            const box = document.getElementById('cfkCam');
            if (!v || !box) { this.camStop(); return; }
            if (box.dataset.state !== 'scan' || !v.videoWidth) return;

            const code = this.qrFromVideo(v, tick++);
            // QR ของร้านเองสะท้อนเข้ากล้องได้ (หรือลูกค้ายกจอ QR ขึ้นมาผิด) — ไม่นับ
            const data = code.data !== this._qrPayload ? code.data : null;
            const isSlip = data && (!window.CFSlipRules || CFSlipRules.parseSlipQr(data));
            box.classList.toggle('is-found', !!isSlip);
            if (isSlip) { this.camSnap(); return; }
            if (data) {
                if (Date.now() - lastWrong > 3000) {
                    lastWrong = Date.now();
                    this.camSet('scan', this.t('QR นี้ไม่ใช่สลิป — เปิดหน้าสลิปหลังโอนสำเร็จ'), 'alert');
                }
                return;
            }
            if (code.full && Date.now() - lastWrong > 3000) this.liveHint(code.canvas);
        }, this.CAM_SCAN_MS);
    },

    /**
     * ตอนอ่าน QR ได้ มือลูกค้ามักยังขยับ — เก็บต่อราว 0.4 วิ แล้วเลือกเฟรมที่คมและแสงสะท้อนน้อยที่สุด
     */
    async captureBest(video, ms = 400) {
        let best = null, bestScore = -1;
        const until = Date.now() + ms;
        do {
            const c = document.createElement('canvas');
            const scale = Math.min(1, 1600 / video.videoWidth);
            c.width = Math.round(video.videoWidth * scale);
            c.height = Math.round(video.videoHeight * scale);
            c.getContext('2d').drawImage(video, 0, 0, c.width, c.height);
            const st = this.frameStats(c);
            const score = st.sharp * (1 - Math.min(0.8, st.glare * 3));
            if (score > bestScore) { best = c; bestScore = score; }
            await new Promise((r) => setTimeout(r, 70));
        } while (Date.now() < until);
        return best;
    },

    /** ถ่ายแล้วส่งตรวจ — เรียกจากตัวจับอัตโนมัติ */
    async camSnap() {
        const v = document.getElementById('cfkCamVideo');
        const box = document.getElementById('cfkCam');
        if (!v || !box || !v.videoWidth || this._camBusy) return;
        this._camBusy = true;
        clearInterval(this._camT);
        box.classList.remove('is-found');

        // หยุดนับถอยหลังระหว่างตรวจ — ลูกค้าจ่ายแล้วต้องไม่หมดเวลาเพราะรอ OCR
        clearInterval(this._qr);
        this.camSet('checking', this.t('กำลังตรวจสอบการชำระเงิน…'), 'timer');
        this.slipLoading(true);

        let photo = '';
        try {
            const cv = await this.captureBest(v);
            photo = cv.toDataURL('image/jpeg', 0.6);
            const shot = document.getElementById('cfkCamShot');
            if (shot) shot.src = photo;
            const blob = await new Promise((ok) => cv.toBlob(ok, 'image/jpeg', 0.92));
            const r = await CFApi.upload('/api/orders/' +
                encodeURIComponent(this.state.orderId) + '/slip', blob, 'slip.jpg');
            if (this.state.screen !== 'qr') return;

            if (r.outcome === 'PAID') { this.camStop(); this.go('done', { kind: 'PAID', via: 'slip' }); return; }
            if (r.outcome === 'REVIEW') { this.camStop(); this.go('done', { kind: 'REVIEW', via: 'slip' }); return; }

            // RETRY — โชว์ภาพที่ถ่ายได้กับเหตุผล ลูกค้าเห็นเองว่าเบลอหรือหลุดกรอบตรงไหน
            const bad = (r.checks || []).find((c) => c.level === 'FAIL')
                || (r.checks || []).find((c) => !c.ok);
            const got = r.parsed || {};
            const wrong = r.verdict === 'FAIL' && bad;
            const why = wrong ? bad.msg
                : got.amount == null ? this.t('อ่านยอดเงินไม่ออก ถือมือถือนิ่ง ๆ ให้เห็นยอด')
                : !got.txAt ? this.t('ไม่เห็นวันที่บนสลิป ให้เห็นหัวสลิปด้วย')
                : got.receiverSeen === false ? this.t('ไม่เห็นชื่อผู้รับเงิน ระวังนิ้วหรือแสงสะท้อนบังกลางสลิป')
                : this.t('อ่านสลิปไม่ชัด ลองขยับให้ตรงกรอบ');
            this.slipDialog({
                tone: wrong ? 'fail' : 'retake',
                title: wrong ? this.t('สลิปไม่ตรงกับออเดอร์') : this.t('ภาพสลิปยังอ่านไม่ครบ'),
                why, image: photo,
                hint: r.triesLeft ? this.t('ลองได้อีก {n} ครั้ง', { n: r.triesLeft }) : '',
                staffReason: (wrong ? 'สลิปไม่ตรง: ' + bad.msg : 'ภาพสลิปอ่านไม่ครบ ลูกค้าขอให้พนักงานตรวจ'),
            });
        } catch (err) {
            if (this.state.screen !== 'qr') return;
            const st = err.data && err.data.orderStatus;
            // แคชเชียร์ยืนยันไปก่อนแล้ว (ลูกค้าเดินไปเคาน์เตอร์) — ถือว่าจบ
            if (st === 'PAID' || st === 'SENT_TO_KITCHEN') { this.camStop(); this.go('done', { kind: 'PAID', via: 'slip' }); return; }
            if (st === 'PAYMENT_REVIEW') { this.camStop(); this.go('done', { kind: 'REVIEW', via: 'slip' }); return; }
            this.slipDialog({
                tone: 'retake', title: this.t('ส่งสลิปไม่สำเร็จ'), why: err.message || '', image: photo,
                staffReason: 'ส่งสลิปไม่สำเร็จ ลูกค้าขอให้พนักงานตรวจ',
            });
        } finally {
            this._camBusy = false;
            this.slipLoading(false);
        }
    },

    /**
     * กล่องกลางจอเมื่อสแกนไม่ผ่าน (ลูกค้าที่ก้มมองมือถือตัวเองไม่เห็นข้อความใต้กล้อง)
     * ระหว่างเปิดกล่อง กล้องหยุดอ่านและเวลา QR หยุดนับ · มีสองทางเสมอ: ถ่ายใหม่ หรือแจ้งพนักงาน
     *   tone 'fail' แดง (สลิปไม่ตรง) · 'retake' เหลือง (ภาพไม่ชัด — ลูกค้าไม่ได้ทำผิด)
     */
    slipDialog({ tone, title, why, image, hint, staffReason }) {
        const e = CFApp.esc;
        this.closeSlipDialog();
        this.camSet('fail', e(title), 'alert');
        // 04 บี๊บต่ำ แล้วต่อด้วยคำพูด: ภาพไม่ชัด → 06 ลองใหม่ · สลิปไม่ตรงจริง → 07 ติดต่อแคชเชียร์
        this.cue(['04_slip_detected_nopass', tone === 'fail' ? '07_invalid_slip' : '06_retry']);
        this._dlgReason = staffReason;
        this.stage.insertAdjacentHTML('beforeend', `
        <div class="cfk-sheet" id="cfkSlipDlg" role="alertdialog" aria-modal="true">
            <div class="cfk-sheet-box cfk-slipdlg is-${tone}">
                <div class="cfk-slipdlg-head">${CFKioskArt.icon('alert')}<b>${e(title)}</b></div>
                ${image ? `<img class="cfk-slipdlg-img" src="${image}" alt="${e(this.t('ภาพสลิปที่ถ่ายได้'))}">` : ''}
                <div class="cfk-slipdlg-body">
                    <div class="cfk-slipdlg-why">${e(why)}</div>
                    ${hint ? `<p>${e(hint)}</p>` : ''}
                </div>
                <div class="cfk-actionbar">
                    <button class="cfk-btn cfk-btn-ghost cfk-btn-grow" onclick="CFKiosk.slipDialogStaff()">${this.t('แจ้งพนักงาน')}</button>
                    <button class="cfk-btn cfk-btn-primary cfk-btn-grow" onclick="CFKiosk.slipDialogRetry()">
                        ${CFKioskArt.icon('camera')} ${this.t('ถ่ายใหม่')}</button>
                </div>
            </div>
        </div>`);
        this._dlgT = setTimeout(() => this.slipDialogStaff(), this.CAM_DIALOG_MS);
    },

    closeSlipDialog() {
        clearTimeout(this._dlgT);
        const d = document.getElementById('cfkSlipDlg');
        if (d) d.remove();
    },

    slipDialogRetry() {
        this.closeSlipDialog();
        if (this.state.screen !== 'qr') return;
        this.startQr(Math.max(this._qrLeft || 0, 30));    // เผื่อเวลาให้ยกสลิปใหม่
        if (this._camStream) this.camScan();
    },

    slipDialogStaff() {
        if (!document.getElementById('cfkSlipDlg')) return;
        this.closeSlipDialog();
        this.qrTimeout(this._dlgReason);
    },

    /** ปิดกล้องจริง ๆ (ไฟกล้องต้องดับ) — ทุกทางที่ออกจากหน้านี้ต้องผ่านที่นี่ */
    camStop() {
        this._camToken = null;
        clearInterval(this._camT);
        clearTimeout(this._dlgT);
        if (this._camStream) {
            this._camStream.getTracks().forEach((t) => t.stop());
            this._camStream = null;
        }
    },

    /**
     * "โอนแล้ว" แบบไม่มีกล้อง — คีออสก์ไม่มีสิทธิ์ตัดสินว่าจ่ายแล้ว (เซิร์ฟเวอร์ปฏิเสธ PAID)
     * จึงส่งให้แคชเชียร์ตรวจ · โหมดเดโมยังจำลองจ่ายสำเร็จได้เหมือนเดิม
     */
    async qrPaid() {
        if (this._submitting) return;
        this._submitting = true;
        clearInterval(this._qr);
        this.camStop();
        this.setBusy(true, this.t('กำลังยืนยันการชำระ…'));
        try {
            if (this.canQr()) {
                const ok = await CFOrders.transition(this.state.orderId, 'PAYMENT_REVIEW',
                    { byId: 'SYSTEM', device: this.state.deviceId,
                      reason: 'ลูกค้าแจ้งว่าโอนแล้ว (ไม่ได้ตรวจสลิปด้วยกล้อง)' });
                if (ok === false) { this.toast(this.t('ส่งเรื่องให้พนักงานไม่สำเร็จ')); return; }
                this.go('done', { kind: 'REVIEW' });
                return;
            }
            const ok = await CFOrders.transition(this.state.orderId, 'PAID',
                { byId: 'SYSTEM', device: this.state.deviceId, ref: 'TX' + Date.now(), bank: 'KBANK' });
            if (ok === false) { this.toast(this.t('ยืนยันการชำระไม่สำเร็จ')); return; }
            this.go('done', { kind: 'PAID' });
        } finally {
            this._submitting = false;
            this.setBusy(false);
        }
    },

    /**
     * กลับไปแก้รายการ — ยกเลิกบิลที่ยังไม่ได้จ่าย แล้วคืนของเข้าตะกร้า
     * ถามก่อนเสมอ: ถ้าโอนไปแล้วแต่ยกเลิก เงินจะเข้าบิลที่ไม่มีอยู่
     * (เซิร์ฟเวอร์ปฏิเสธเองถ้ามีสลิป หรือ Beam ยืนยันว่าจ่ายแล้ว — /api/orders/:id/kiosk-cancel)
     */
    askEditOrder() {
        this.stage.insertAdjacentHTML('beforeend', `
        <div class="cfk-sheet" id="cfkSheet">
            <div class="cfk-sheet-box">
                <div class="cfk-sheet-body">
                    <b>${this.t('ยังไม่ได้ชำระเงินใช่ไหม?')}</b>
                    <p>${this.t('ออเดอร์นี้และ QR จะถูกยกเลิก แล้วกลับไปแก้รายการในตะกร้า')}</p>
                    <p>${this.t('ถ้าชำระไปแล้ว อย่ากดยกเลิก กรุณาแจ้งพนักงาน')}</p>
                </div>
                <div class="cfk-actionbar">
                    <button class="cfk-btn cfk-btn-ghost cfk-btn-grow" onclick="CFKiosk.closeSheet()">${this.t('ไม่ยกเลิก')}</button>
                    <button class="cfk-btn cfk-btn-primary cfk-btn-grow" onclick="CFKiosk.editOrder()">${this.t('ยังไม่ชำระ · แก้รายการ')}</button>
                </div>
            </div>
        </div>`);
    },

    async editOrder() {
        if (this._submitting) return;
        this._submitting = true;
        this.closeSheet();
        this.setBusy(true, this.t('กำลังยกเลิกออเดอร์…'));
        try {
            const id = this.state.orderId;
            try {
                if (typeof CFApi !== 'undefined' && window.CF_BACKEND === 'api') {
                    await CFApi.post('/api/orders/' + encodeURIComponent(id) + '/kiosk-cancel', {});
                }
            } catch (err) {
                this.toast(err.message || this.t('แก้รายการไม่ได้ กรุณาแจ้งพนักงาน'));
                return;
            }
            clearInterval(this._qr);
            clearInterval(this._chargeT);
            this.camStop();
            const saved = this._orderCart && this._orderCart.orderId === id ? this._orderCart.cart : [];
            this._orderCart = null;
            this.state.orderId = null;
            this.state.charge = null;
            this.state.cart = saved;
            this.state.stack = [];
            this.go(saved.length ? 'cart' : 'menu');
        } finally {
            this._submitting = false;
            this.setBusy(false);
        }
    },

    /**
     * ส่งออเดอร์ให้พนักงานตรวจ
     *   reason  ลูกค้าเรียกพนักงาน → แคชเชียร์ขึ้นแถบเตือนค้าง + เหตุผล (/call-staff)
     *           null = QR หมดเวลาแล้วไม่มีใครแตะ — เข้าคิวตรวจเฉย ๆ ไม่ปลุกแคชเชียร์
     */
    async qrTimeout(reason = 'ลูกค้ากดแจ้งพนักงาน') {
        if (this._submitting || this._camBusy) return;
        this._submitting = true;
        clearInterval(this._qr);
        this.camStop();
        this.setBusy(true, this.t('กำลังแจ้งพนักงาน…'));
        try {
            const id = this.state.orderId;
            const o = CFStore.byId('orders', id);
            // เซิร์ฟเวอร์อาจตัดเวลาไปก่อนแล้ว (ตัวเก็บกวาดทุก 5 วิ) — ข้ามขั้นที่ผ่านมาแล้ว
            if (!o || o.status === 'WAITING_PAYMENT') {
                await CFOrders.transition(id, 'PAYMENT_TIMEOUT',
                    { byId: 'SYSTEM', device: this.state.deviceId });
            }
            // ต้องรอตัวแรกให้เสร็จก่อน — สองคำสั่งนี้เป็นลำดับ ไม่ใช่ขนาน
            await CFOrders.transition(id, 'PAYMENT_REVIEW',
                { byId: 'SYSTEM', device: this.state.deviceId,
                  reason: reason || 'QR หมดเวลา ไม่มีคนตอบที่หน้าคีออสก์' });
            if (reason) {
                // เตือนไม่ติดก็ยังไปต่อ — ออเดอร์อยู่ในคิวรอตรวจของแคชเชียร์แล้ว
                await CFApi.post('/api/orders/' + encodeURIComponent(id) + '/call-staff', { reason }).catch(() => {});
            }
            this.go('done', { kind: 'TIMEOUT' });
        } finally {
            this._submitting = false;
            this.setBusy(false);
        }
    },

    /* ══════════════════════════════════════════════════════
       หน้า 8 — เสร็จสิ้น
       ══════════════════════════════════════════════════════ */
    screen_done(params) {
        const e = CFApp.esc;
        const o = CFStore.byId('orders', this.state.orderId) || { orderNo: '—', total: 0 };
        const kind = (params && params.kind) || 'CASH';
        const sec = this.cfg().kioskDoneSec || 12;
        setTimeout(() => this.startDone(sec), 0);
        // หน้าวาดซ้ำได้ — แจ้งครั้งเดียวต่อบิล
        if (typeof this.opts.onDone === 'function' && this.state.orderId && this._doneFor !== this.state.orderId) {
            const oid = this._doneFor = this.state.orderId;
            // onDone คืน Promise<true> เมื่อพิมพ์บัตรเสร็จ → กลับหน้าหลักเลย ไม่ต้องรอนับถอยหลัง
            // (พิมพ์ไม่ได้/ไม่มีเครื่องพิมพ์ = ไม่คืน true ก็นับถอยหลังตามเดิม · ไม่ตัดเสียง "รับบัตรคิว")
            Promise.resolve(this.opts.onDone(oid, kind)).then((printed) => {
                if (printed === true && this.state.screen === 'done' && this.state.orderId === oid) this.reset(true);
            }).catch(() => {});
        }

        // [ไอคอน, สีวงกลม, หัวข้อ, สิ่งที่ลูกค้าต้องทำต่อ]
        const [icon, tone, title, text] = {
            CASH: ['cash', 'ok', this.t('ชำระที่เคาน์เตอร์'), this.t('แจ้งหมายเลขนี้กับแคชเชียร์ ชำระแล้วออเดอร์เข้าครัวทันที')],
            PAID: ['check', 'ok', this.t('ชำระเงินแล้ว'), this.state.tableLabel     // มีเลขโต๊ะ/ป้าย = พนักงานยกไปเสิร์ฟ
                ? this.t('ออเดอร์เข้าครัวแล้ว รออาหารมาเสิร์ฟ')
                : this.t('ออเดอร์เข้าครัวแล้ว รอเรียกหมายเลขที่จอ แล้วรับอาหารที่เคาน์เตอร์')],
            TIMEOUT: ['alert', 'warn', this.t('รอพนักงานตรวจสอบ'), this.t('หากท่านชำระเงินแล้ว กรุณาแจ้งพนักงานที่เคาน์เตอร์')],
            REVIEW: ['timer', 'warn', this.t('รอตรวจสลิป'), this.t('พนักงานกำลังตรวจสอบสลิป — รอเรียกหมายเลขได้เลย')],
        }[kind];

        return `
        ${this.brandTopHtml()}
        <div style="display:grid;grid-template-rows:1fr auto;min-height:0">
            <div class="cfk-center cfk-donepage">
                <div class="cfk-done-ico ${tone}">${CFKioskArt.icon(icon)}</div>
                <h2>${title}</h2>
                <div class="cfk-done-label">${this.t('หมายเลขของคุณ')}</div>
                <div class="cfk-done-no">${e(o.orderNo)}</div>
                <p>${text}</p>
                ${kind === 'CASH' ? `<p class="cfk-donepage-amt">${this.t('ยอดที่ต้องชำระ')} <b>${this.bahtShort(o.total)}</b></p>` : ''}
            </div>
            <div class="cfk-actionbar">
                <button class="cfk-btn cfk-btn-ghost cfk-btn-grow" onclick="CFKiosk.reset()">${this.t('เสร็จสิ้น')} (<b id="cfkDoneLeft">${sec}</b>)</button>
            </div>
        </div>`;
    },

    startDone(sec) {
        clearInterval(this._doneT);
        let left = sec;
        this._doneT = setInterval(() => {
            left--;
            const el = document.getElementById('cfkDoneLeft');
            if (el) el.textContent = left;
            if (left <= 0) { clearInterval(this._doneT); this.reset(); }
        }, 1000);
    },
};

window.CFKiosk = CFKiosk;
