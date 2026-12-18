/**
 * ResFlow — จอแสดงคิวลูกค้า (§22, §36)
 * ══════════════════════════════════════════════════════════════════
 * ข้อจำกัดที่ต่างจากหน้าอื่นทั้งหมด:
 *   · ไม่มีคนกด — ทุกอย่างต้องหมุนเองและกู้ตัวเองได้
 *   · อ่านจากระยะ 3–8 เมตร — เลขคิวต้องใหญ่กว่าทุกอย่างในระบบ
 *   · เสียบทิ้งไว้เป็นเดือน — ห้ามมี memory leak และต้องรอดเมื่อเน็ตสะดุด
 *
 * ไม่ใช้ CFStore เพราะจอนี้ไม่ควรถือข้อมูลทั้งร้าน (ดูเหตุผลใน api/src/routes/display.js)
 * ดึงเฉพาะ /api/display แล้ววาด
 */
const DisplayPage = {

    state: { preparing: [], ready: [], highlights: [], shopName: '', hi: 0, lastReady: null,
             display: { theme: 'light', highlights: true, highlightSec: 7, sound: true, ticker: '' } },

    // ค่าเริ่มต้นเท่าค่าตั้งใน shared/rf-settings.js — ใช้จนกว่าเซิร์ฟเวอร์จะตอบ
    DEFAULT_DISPLAY: { theme: 'light', highlights: true, highlightSec: 7, sound: true, ticker: '' },

    POLL_MS: 4000,          // สำรองเมื่อ SSE หลุด
    HILIGHT_MS: 7000,       // เปลี่ยนเมนูแนะนำ
    FLASH_MS: 8000,         // ไฮไลต์คิวที่เพิ่งพร้อมอย่างน้อยเท่านี้ — เสียงเรียกยาวกว่าก็กะพริบจนเสียงจบ
    FLASH_MAX_MS: 60000,    // เบราว์เซอร์บางตัวไม่แจ้งว่าเสียงจบ — ไม่ให้กะพริบค้าง

    /* ══════════════════════════════════════════════════════
       BOOT
       ══════════════════════════════════════════════════════ */
    async boot() {
        if (window.CF_BACKEND !== 'api') {
            this.showBoot('จอแสดงคิวต้องต่อกับเซิร์ฟเวอร์',
                'หน้านี้ใช้ได้เฉพาะเมื่อเปิดผ่านเซิร์ฟเวอร์ของร้าน ไม่รองรับโหมดเดโม');
            return;
        }
        try {
            await this.refresh();
            this.loadHighlights();
            this.start();
            if (window.RFVoice) CFApi.get('/api/voice/files').then((r) => RFVoice.setAvailable(r.files)).catch(() => {});
        } catch (err) {
            if (err.status === 401) { this.showPair(); return; }
            this.showBoot('เชื่อมต่อไม่ได้', err.message || 'ติดต่อเซิร์ฟเวอร์ของร้านไม่ได้');
            setTimeout(() => this.boot(), 5000);   // ไม่มีคนกดปุ่มลองใหม่ ต้องลองเอง
        }
    },

    start() {
        // SSE เป็นตัวหลัก · poll เป็นตัวกันเหนียวเมื่อสายหลุดเงียบ ๆ
        this._stopStream = CFApi.stream(
            () => this.refresh().catch(() => {}),
            (s) => document.body.classList.toggle('cfd-offline', s !== 'online'));

        clearInterval(this._poll);
        this._poll = setInterval(() => this.refresh().catch(() => {}), this.POLL_MS);

        this.restartRotate();

        // เมนูแนะนำเปลี่ยนไม่บ่อย ดึงชั่วโมงละครั้งพอ
        clearInterval(this._hiTimer);
        this._hiTimer = setInterval(() => this.loadHighlights(), 3600 * 1000);

        // นาฬิกาบนจอ
        clearInterval(this._clock);
        this._clock = setInterval(() => this.renderClock(), 1000);

        // จอที่จับคู่แล้วต้องรายงานตัว ไม่งั้นหน้าภาพรวมจะขึ้นว่าออฟไลน์ตลอด
        clearInterval(this._beat);
        this._beat = setInterval(() => CFApi.heartbeat().catch(() => {}), 20000);
    },

    /** สลับเมนูแนะนำทุก N วินาทีตามค่าตั้ง — เรียกใหม่เมื่อค่าเปลี่ยน */
    restartRotate() {
        clearInterval(this._rotate);
        const ms = (this.state.display.highlightSec || 7) * 1000;
        this._rotateMs = ms;
        this._rotate = setInterval(() => {
            if (this.state.display.highlights && this.state.highlights.length > 1) {
                this.state.hi = (this.state.hi + 1) % this.state.highlights.length;
                this.renderHighlight();
            }
        }, ms);
    },

    /** ใช้ค่าตั้งของจอ: โทนสี · ข้อความวิ่ง · ช่วงสลับเมนู — คืน true ถ้าต้องวาดโครงใหม่ */
    applyDisplay(cfg) {
        const prev = this.state.display || this.DEFAULT_DISPLAY;
        const next = Object.assign({}, this.DEFAULT_DISPLAY, cfg || {});
        this.state.display = next;
        document.body.classList.toggle('cfd-dark', next.theme === 'dark');
        this.renderTicker();
        if (next.highlightSec * 1000 !== this._rotateMs && this._rotate) this.restartRotate();
        return prev.highlights !== next.highlights || prev.sound !== next.sound;
    },

    /** ข้อความวิ่ง — อยู่นอก #cfdStage เพื่อไม่ให้ถูกวาดใหม่ทุกครั้งที่คิวเปลี่ยน (ไม่งั้นแอนิเมชันเริ่มใหม่) */
    renderTicker() {
        const text = (this.state.display.ticker || '').trim();
        if (text === this._tickerText) return;
        this._tickerText = text;
        let el = document.getElementById('cfdTicker');
        document.body.classList.toggle('cfd-has-ticker', !!text);
        if (!text) { if (el) el.remove(); return; }
        if (!el) {
            el = document.createElement('div');
            el.id = 'cfdTicker';
            el.className = 'cfd-ticker';
            document.body.appendChild(el);
        }
        // ความเร็วคงที่ตามความยาวข้อความ ไม่ว่าจะสั้นหรือยาว
        const sec = Math.max(12, Math.round(text.length * 0.35) + 10);
        el.innerHTML = '<span class="cfd-ticker-text" style="animation-duration:' + sec + 's">' +
            this.esc(text) + '</span>';
    },

    async refresh() {
        const d = await CFApi.get('/api/display');
        const prevReady = new Set(this.state.ready.map((x) => x.orderNo));
        this.applyDisplay(d.display);

        this.state.shopName = d.shopName;
        this.state.logo = d.logo || '';
        this.state.voice = d.voice || null;
        this.state.preparing = d.preparing;
        this.state.ready = d.ready;

        // คิวที่เพิ่งย้ายมาอยู่ "พร้อมรับ" — ต้องสะดุดตาและมีเสียงเรียก (§22, §31)
        const fresh = d.ready.filter((x) => !prevReady.has(x.orderNo));
        // เรียกซ้ำ (แคชเชียร์กด "เรียกซ้ำ") — recallAt ใหม่กว่าที่จอเคยเห็น = เรียกอีกรอบ · เปิดจอครั้งแรกจำค่าไว้เฉย ๆ
        this._recalls = this._recalls || {};
        const recalled = d.ready.filter((x) => x.recallAt && this._recalls[x.orderNo] !== x.recallAt &&
                                               prevReady.has(x.orderNo));
        d.ready.forEach((x) => { this._recalls[x.orderNo] = x.recallAt || null; });
        this.render();
        if (fresh.length && this._booted) {
            this.ding();
            const nos = fresh.map((x) => x.orderNo);
            this.flash(nos, this.callOut(nos));
        }
        if (recalled.length && this._booted) {
            // กริ่งสองรอบ — ต่างจากเรียกครั้งแรก คนที่ยังไม่มาจะรู้ว่าเรียกซ้ำ แล้วเรียกเสียงพูดอีกรอบ
            this.ding();
            setTimeout(() => this.ding(), 1100);
            const nos = recalled.map((x) => x.orderNo);
            this.flash(nos, this.callOut(nos));
        }
        this._booted = true;
    },

    async loadHighlights() {
        try {
            const r = await CFApi.get('/api/display/highlights');
            this.state.highlights = r.items || [];
            this.state.hi = 0;
            this.renderHighlight();
        } catch { /* ไม่มีเมนูแนะนำก็แค่ไม่มีอะไรขึ้นในช่องนั้น */ }
    },

    /* ══════════════════════════════════════════════════════
       เสียงและไฮไลต์
       ══════════════════════════════════════════════════════ */

    /**
     * เสียงเรียกคิว — สังเคราะห์ด้วย WebAudio ไม่ใช้ไฟล์เสียง
     * เพราะจอนี้ต้องทำงานได้แม้ไม่มีเน็ต และไฟล์เสียงคืออีกหนึ่งอย่างที่โหลดพลาดได้
     *
     * ⚠️ เบราว์เซอร์บล็อกเสียงจนกว่าจะมีการโต้ตอบจากคน — ทีวีที่ไม่มีใครแตะ
     *    จะเงียบตลอด จึงต้องมีปุ่ม "เปิดเสียง" ให้กดครั้งเดียวตอนติดตั้ง
     */
    ding() {
        const ctx = this._audio;
        if (!this.state.display.sound) return;       // ปิดเสียงเรียกคิวจากหน้าตั้งค่า
        if (!ctx || ctx.state !== 'running') return;
        const now = ctx.currentTime;
        [880, 660].forEach((freq, i) => {
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();
            osc.type = 'sine';
            osc.frequency.value = freq;
            gain.gain.setValueAtTime(0.0001, now + i * 0.18);
            gain.gain.exponentialRampToValueAtTime(0.25, now + i * 0.18 + 0.02);
            gain.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.18 + 0.45);
            osc.connect(gain).connect(ctx.destination);
            osc.start(now + i * 0.18);
            osc.stop(now + i * 0.18 + 0.5);
        });
    },

    /**
     * เรียกคิวด้วยเสียง (P5) — ต่อไฟล์ที่ร้านอัด: "ขอเชิญหมายเลข" + เอ ศูนย์ สาม ศูนย์ + "รับอาหารที่เคาน์เตอร์"
     * ไฟล์ไม่ครบ → เสียงสังเคราะห์อ่านทั้งประโยค · ไม่มีทั้งคู่ → เหลือแค่กริ่งด้านบน
     * หลายคิวพร้อมกันเรียกต่อกันตามลำดับ (ไม่ตัดกัน) · ไทยแล้วตามด้วยอังกฤษตามค่าตั้ง
     */
    callOut(nos) {
        const v = this.state.voice;
        if (!window.RFVoice || !v || !v.enabled || !this.state.display.sound) return;
        // ไม่ต้องรอปุ่ม "เปิดเสียง" — Chrome ที่เปิดด้วย --autoplay-policy=no-user-gesture-required เล่นได้เลย
        // ไม่มีแฟล็กและยังไม่มีคนกด เบราว์เซอร์จะปฏิเสธเงียบ ๆ (ไม่พัง)
        const langs = v.callLangs === 'EN' ? ['en'] : v.callLangs === 'TH' ? ['th'] : ['th', 'en'];
        let done;
        nos.forEach((no) => langs.forEach((lang) => {
            const seq = RFVoiceCues.callSequence(no) || [null];      // มีตัวอักษรที่ไม่ได้อัด → อ่านด้วยเสียงสังเคราะห์
            done = RFVoice.playSeq(seq, { lang, volume: v.volume / 100, tts: v.tts, interrupt: false },
                RFVoiceCues.callText(no, lang));
        }));
        return done;      // เสียงต่อคิวกัน — ตัวสุดท้ายจบ = จบทั้งหมด
    },

    async enableSound() {
        try {
            this._audio = this._audio || new (window.AudioContext || window.webkitAudioContext)();
            await this._audio.resume();
            this.ding();
            this.render();
        } catch { /* เครื่องไม่รองรับเสียงก็ยังแสดงคิวได้ */ }
    },

    /** กะพริบจนเสียงเรียกจบ · จำเลขไว้ใน _flashing เพราะ render วาดการ์ดใหม่ทุกรอบที่ดึงข้อมูล */
    flash(nos, voiceDone) {
        this._flashing = this._flashing || new Map();
        const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
        const token = {};
        const cards = (no) => document.querySelectorAll('[data-no="' + CSS.escape(no) + '"]');
        nos.forEach((no) => {
            this._flashing.set(no, token);
            cards(no).forEach((el) => el.classList.add('is-new'));
        });
        Promise.all([wait(this.FLASH_MS), Promise.race([voiceDone, wait(this.FLASH_MAX_MS)])]).then(() => {
            nos.forEach((no) => {
                if (this._flashing.get(no) !== token) return;       // ถูกเรียกซ้ำระหว่างนี้ — ให้รอบใหม่ปิดเอง
                this._flashing.delete(no);
                cards(no).forEach((el) => el.classList.remove('is-new'));
            });
        });
    },

    /* ══════════════════════════════════════════════════════
       RENDER
       ══════════════════════════════════════════════════════ */
    esc(s) {
        return String(s == null ? '' : s).replace(/[&<>"']/g,
            (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    },

    render() {
        const s = this.state;
        const soundOn = (this._audio && this._audio.state === 'running') || !s.display.sound;
        const showAd = s.display.highlights;

        const col = (title, list, cls) => `
            <section class="cfd-col ${cls}">
                <h2 class="cfd-col-head">${title}</h2>
                <div class="cfd-nums${list.length > 3 ? ' is-many' : ''}">${
                    list.length
                        ? list.map((x) => `<div class="cfd-num${this._flashing && this._flashing.has(x.orderNo) ? ' is-new' : ''}" data-no="${this.esc(x.orderNo)}">
                                ${this.esc(x.orderNo)}
                                ${x.takeAway ? '<span class="cfd-away">กลับบ้าน</span>' : ''}
                            </div>`).join('')
                        : '<div class="cfd-empty">—</div>'
                }</div>
            </section>`;

        document.getElementById('cfdStage').innerHTML = `
            <header class="cfd-top">
                <div class="cfd-brand">
                    <img class="cfd-logo" src="${this.esc(s.logo || 'img/brand/logo.png')}" alt="${this.esc(s.shopName)}"></div>
                <h1 class="cfd-title">เรียกรับอาหาร</h1>
                <div class="cfd-right">
                    ${soundOn ? '' : `<button class="cfd-sound" onclick="DisplayPage.enableSound()">
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-2px"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/></svg>
                        เปิดเสียงเรียกคิว</button>`}
                    <div class="cfd-clock" id="cfdClock"></div>
                </div>
            </header>

            <div class="cfd-body${showAd ? '' : ' is-full'}">
                <div class="cfd-queue">
                    ${col('กำลังจัดเตรียม', s.preparing, 'is-prep')}
                    ${col('พร้อมรับที่เคาน์เตอร์', s.ready, 'is-ready')}
                </div>
                ${showAd ? '<aside class="cfd-ad" id="cfdAd"></aside>' : ''}
            </div>

            <div class="cfd-offline-bar">การเชื่อมต่อขัดข้อง — ข้อมูลอาจไม่เป็นปัจจุบัน</div>`;

        this.renderClock();
        this.renderHighlight();
    },

    renderClock() {
        const el = document.getElementById('cfdClock');
        if (!el) return;
        const now = new Date();
        el.textContent = now.toLocaleDateString('th-TH', { timeZone: 'Asia/Bangkok', day: 'numeric', month: 'short' }) + ' ' +
            now.toLocaleTimeString('th-TH', { timeZone: 'Asia/Bangkok', hour: '2-digit', minute: '2-digit', hour12: false }) + ' น.';
    },

    renderHighlight() {
        const box = document.getElementById('cfdAd');
        if (!box) return;
        const items = this.state.highlights;
        if (!items.length) {
            box.innerHTML = `<div class="cfd-ad-fallback">
                <div class="cfd-ad-mark">${this.esc(this.state.shopName)}</div>
                <div class="cfd-ad-sub">ขอบคุณที่ใช้บริการ</div>
            </div>`;
            return;
        }
        const it = items[this.state.hi % items.length];
        box.innerHTML = `
            <div class="cfd-ad-label">เมนูแนะนำ</div>
            <div class="cfd-ad-media">
                ${it.imageUrl
                    ? `<img src="${this.esc(it.imageUrl)}" alt="">`
                    : '<div class="cfd-ad-noimg"><svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M17 8h1a4 4 0 1 1 0 8h-1"/><path d="M3 8h14v9a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4Z"/><path d="M6 2v2M10 2v2M14 2v2"/></svg></div>'}
            </div>
            <div class="cfd-ad-name">${this.esc(it.nameTh)}</div>
            ${it.fromPrice != null
                ? `<div class="cfd-ad-price">${it.priceCount > 1 ? '<small>เริ่ม </small>' : ''}${
                    Number.isInteger(it.fromPrice) ? it.fromPrice + '.-' : it.fromPrice.toFixed(2)}</div>` : ''}
            <div class="cfd-ad-dots">${items.map((_, i) =>
                `<span class="${i === this.state.hi % items.length ? 'on' : ''}"></span>`).join('')}</div>`;
    },

    /* ══════════════════════════════════════════════════════
       หน้าจอก่อนพร้อมใช้งาน
       ══════════════════════════════════════════════════════ */
    showBoot(title, msg, actionHtml) {
        document.getElementById('cfdStage').innerHTML = `
            <div class="cfd-boot"><div class="cfd-boot-card">
                <h2>${this.esc(title)}</h2>
                <p>${this.esc(msg)}</p>
                <div>${actionHtml || ''}</div>
            </div></div>`;
    },

    showPair(msg) {
        this.showBoot('จอนี้ยังไม่ได้จับคู่',
            'ขอรหัสจับคู่ 6 หลักจากผู้จัดการ (ตั้งค่า › พิมพ์และอุปกรณ์ › อุปกรณ์)',
            `<div class="cfd-pair">
                <input id="cfdCode" maxlength="6" autocomplete="off" placeholder="ABC123"
                       oninput="this.value=this.value.toUpperCase().replace(/[^A-Z0-9]/g,'')"
                       onkeydown="if(event.key==='Enter')DisplayPage.submitPair()">
                <button onclick="DisplayPage.submitPair()">จับคู่จอนี้</button>
                <div class="cfd-pair-msg" id="cfdPairMsg">${msg ? this.esc(msg) : ''}</div>
            </div>`);
        setTimeout(() => document.getElementById('cfdCode')?.focus(), 100);
    },

    async submitPair() {
        const input = document.getElementById('cfdCode');
        const msg = document.getElementById('cfdPairMsg');
        const code = (input.value || '').trim();
        if (code.length !== 6) { msg.textContent = 'กรอกรหัสให้ครบ 6 ตัว'; return; }
        msg.textContent = 'กำลังจับคู่…';
        try {
            const r = await CFApi.post('/api/devices/pair', { code });
            if (r.kind !== 'DISPLAY') {
                msg.textContent = 'รหัสนี้เป็นของ ' + r.kind + ' ไม่ใช่จอแสดงคิว';
                return;
            }
            window.CF_DEVICE_ID = r.deviceId;
            this.boot();
        } catch (err) {
            msg.textContent = err.message || 'จับคู่ไม่สำเร็จ';
            input.value = '';
            input.focus();
        }
    },
};

window.DisplayPage = DisplayPage;

// จอนี้ไม่ใช้ CFBoot เพราะไม่ต้องการ snapshot และไม่มีการล็อกอิน
document.addEventListener('DOMContentLoaded', async () => {
    // ต้องรู้ก่อนว่าเราคือจอไหน เพื่อให้ heartbeat รายงานถูกเครื่อง
    try {
        const me = await CFApi.get('/api/devices/me');
        if (me.paired) window.CF_DEVICE_ID = me.deviceId;
    } catch { /* ยังไม่จับคู่ — boot() จะพาไปหน้ากรอกรหัสเอง */ }
    DisplayPage.boot();
});
