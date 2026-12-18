/**
 * ResFlow — APP SHELL
 * ------------------------------------------------------------
 * ของที่ทุกหน้าใช้ร่วมกัน: boot, role gate ในเนื้อหน้า, formatter, esc
 */

const CFApp = {

    /**
     * เรียกที่ต้นของ <page>.boot()
     * guard() ถูกเรียกไปแล้วใน <head> — ตรงนี้คือส่วนที่ต้องรอ DOM
     */
    DRAWER_W: 'min(880px, calc(100vw - 48px))',

    boot(opts) {
        opts = opts || {};
        this.applyRoleGate();

        // ?denied= มาจาก CFAuth.guard() เมื่อสิทธิ์ไม่พอ — ต้องบอกเหตุผล ไม่ใช่เด้งเงียบ ๆ
        const q = new URLSearchParams(location.search);
        if (q.get('denied')) {
            setTimeout(() => showToast('ไม่มีสิทธิ์เข้าหน้าที่ร้องขอ (' + q.get('denied') + ')', 'warning', 4000), 300);
        }
        if (q.get('reset') === '1') {
            setTimeout(() => this.confirmReset(), 200);
        }
        this.trapBack(opts.page);
        if (!CFStore.isPersistent()) {
            setTimeout(() => showToast('เบราว์เซอร์นี้เก็บข้อมูลถาวรไม่ได้ — ข้อมูลจะหายเมื่อปิดหน้า', 'warning', 6000), 500);
        }
    },

    /**
     * ปุ่มย้อนกลับของเว็บ/มือถือ → กลับมาหน้าผังโต๊ะ (หรือหน้า waiter) เสมอ ไม่ย้อนตามประวัติ
     * ใช้กับบทบาทที่รับเงินได้ · หน้าที่จัดการประวัติเอง (login/reports/waiter) ข้าม
     */
    /** ปิด dialog/แผ่น/ลิ้นชักที่ค้างอยู่ชั้นบนสุด 1 อัน · คืน true ถ้ามีอะไรให้ปิด (ใช้กับปุ่มย้อนกลับของเว็บ: ปิดก่อน ไม่เปลี่ยนหน้า) */
    closeTopDialog() {
        const esc = () => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
        const pop = document.querySelector('.rf-w-pop-root');
        if (pop) { const b = pop.querySelector('[data-v="0"]'); if (b) b.click(); else pop.remove(); return true; }
        if (document.querySelector('.mc-confirm-root:not(.hidden)')) { esc(); return true; }
        if (document.querySelector('.rf-dlg-root')) { esc(); return true; }
        const more = document.getElementById('wMore');
        if (more) { more.remove(); return true; }
        const qr = document.getElementById('wQr');
        if (qr) { qr.remove(); return true; }
        if (window.Drawer && Drawer.isOpen && Drawer.isOpen()) { Drawer.close(); return true; }
        return false;
    },

    trapBack(page) {
        if (!page || ['login', 'reports', 'waiter'].includes(page)) return;
        let role = null, can = false;
        try { role = CFAuth.getRole(); can = CFAuth.can('PAY_RECEIVE') === true; } catch (e) { return; }
        if (!role || !can) return;
        const home = role === 'WAITER' ? 'waiter.html' : 'tables.html';
        const atHome = page === 'tables' && role !== 'WAITER';
        history.replaceState(Object.assign({}, history.state, { rfBase: 1 }), '');
        history.pushState(Object.assign({}, history.state, { rfBase: 0, rfPage: 1 }), '');
        window.addEventListener('popstate', (ev) => {
            if (!ev.state || !ev.state.rfBase) return;
            if (this.closeTopDialog()) { history.pushState({ rfPage: 1 }, ''); return; }   // มี dialog เปิดอยู่ → ปิดก่อน ยังอยู่หน้าเดิม
            if (atHome) history.pushState({ rfPage: 1 }, '');     // อยู่ผังอยู่แล้ว — ไม่ไปไหน
            else location.replace(home);
        });
    },

    async confirmReset() {
        const ok = await Drawer.confirm({
            title: 'รีเซ็ตข้อมูลตัวอย่าง?',
            message: 'ออเดอร์ การชำระเงิน และการแก้ไขเมนูทั้งหมดจะกลับไปเป็นชุดข้อมูลเริ่มต้น',
            note: 'ใช้เมื่อต้องการเริ่มสาธิตใหม่ตั้งแต่ต้น',
            confirmText: 'รีเซ็ต', danger: true,
        });
        if (ok) CFStore.resetDemo();
        else history.replaceState(null, '', location.pathname);
    },

    /**
     * role gate ในเนื้อหน้า
     * ⚠️ DSNavbar.applyRoleGate() กรองเฉพาะ .mc-navbar [data-role-gate]
     *    ไม่ครอบ body ของหน้า — ต้องเรียกตัวนี้เองหลัง render ทุกครั้ง
     *    และหลังเปิด drawer ทุกครั้ง ไม่งั้น CASHIER จะเห็นคอลัมน์ที่ไม่ควรเห็น
     */
    applyRoleGate(root) {
        const role = CFAuth.getRole();
        (root || document).querySelectorAll('[data-role-gate]').forEach((el) => {
            if (el.closest('.mc-navbar')) return;           // navbar มีคนดูแลแล้ว
            const allowed = el.getAttribute('data-role-gate').split(/[\s,]+/).filter(Boolean);
            if (!allowed.length) return;
            el.style.display = (role && allowed.includes(role)) ? '' : 'none';
        });
    },

    /* ══════════════════════════════════════════════════════
       FORMATTER
       ══════════════════════════════════════════════════════ */
    money(n)     { return (Number(n) || 0).toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); },
    baht(n)      { return '฿' + this.money(n); },
    int(n)       { return (Number(n) || 0).toLocaleString('th-TH'); },

    time(iso)    { return iso ? new Date(iso).toLocaleTimeString('th-TH', { timeZone: 'Asia/Bangkok', hour: '2-digit', minute: '2-digit', hour12: false }) : '—'; },
    timeSec(iso) { return iso ? new Date(iso).toLocaleTimeString('th-TH', { timeZone: 'Asia/Bangkok', hour12: false }) : '—'; },
    date(iso)    { return iso ? new Date(iso).toLocaleDateString('th-TH', { timeZone: 'Asia/Bangkok', day: 'numeric', month: 'short', year: '2-digit' }) : '—'; },
    dateFull(iso){ return iso ? new Date(iso).toLocaleDateString('th-TH', { timeZone: 'Asia/Bangkok', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }) : '—'; },
    dateTime(iso){ return iso ? this.date(iso) + ' ' + this.time(iso) : '—'; },

    /** ระยะเวลาแบบ mm:ss (ใช้กับตัวจับเวลา KDS) */
    elapsed(iso) {
        if (!iso) return '--:--';
        const s = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
        const m = Math.floor(s / 60);
        if (m >= 60) return Math.floor(m / 60) + ' ชม. ' + (m % 60) + ' น.';
        return String(m).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0');
    },
    elapsedMin(iso) { return iso ? (Date.now() - new Date(iso).getTime()) / 60000 : 0; },

    /** ชิปสถานะออเดอร์ตาม CF_STATUS */
    statusChip(status) {
        const s = CF_STATUS[status] || { label: status, chip: 'sip-chip-muted' };
        return `<span class="sip-chip ${s.chip}">${s.label}</span>`;
    },
    statusLabel(status) { return (CF_STATUS[status] || {}).label || status; },

    stationLabel(st) { return (CF_STATIONS[st] || {}).label || st; },

    /** สีชิปประจำสถานี — ให้จำได้ด้วยสายตาทั้งแอป */
    stationChip(st) {
        const cls = { BAR: 'sip-chip-progress', KITCHEN: 'sip-chip-active', PREP: 'sip-chip-amber', DESSERT: 'sip-chip-ack' }[st] || 'sip-chip-muted';
        return `<span class="sip-chip ${cls}">${this.stationLabel(st)}</span>`;
    },

    /**
     * ป้ายรูปแบบการรับสินค้า
     * ครัวต้องเห็นตั้งแต่แรกว่าจะใส่แก้วหรือใส่ถุง — เห็นตอนทำเสร็จแล้วสายเกินไป
     * ใช้สีเหลืองกับ "กลับบ้าน" เพราะเป็นกรณีที่ต้องทำอะไรเพิ่ม ส่วนทานที่ร้านเป็นค่าปกติ
     */
    diningChip(v) {
        const d = (typeof CF_DINING !== 'undefined' && CF_DINING[v]) || null;
        if (!d) return '';
        const cls = v === 'TAKE_AWAY' ? 'sip-chip-amber' : 'sip-chip-muted';
        return `<span class="sip-chip ${cls}">${d.label}</span>`;
    },

    diningLabel(v) {
        const d = (typeof CF_DINING !== 'undefined' && CF_DINING[v]) || null;
        return d ? d.label : '';
    },

    /** ชื่อผู้ใช้จาก id (audit log เก็บเป็น id หรือคำว่า SYSTEM/KIOSK) */
    actorName(actor) {
        if (!actor) return '—';
        if (actor === 'SYSTEM') return 'ระบบ';
        if (actor === 'KIOSK')  return 'คีออสก์';
        const u = CFStore.byId('users', actor);
        return u ? u.name : actor;
    },

    /** สรุปตัวเลือกของรายการเป็นข้อความบรรทัดเดียว */
    modsText(item, short) {
        if (!item.mods || !item.mods.length) return '';
        return item.mods.map((m) => (short ? m.shortLabel : m.label)).join(' · ');
    },

    /* ══════════════════════════════════════════════════════
       แบบเสิร์ฟ (ร้อน / เย็น / ปั่น) — แกนที่กำหนดราคา
       ══════════════════════════════════════════════════════ */

    /* สูตรจริงอยู่ที่ shared/cf-pricing.js — เซิร์ฟเวอร์ใช้ตัวเดียวกัน
       ที่นี่เหลือแค่ทางผ่าน เพื่อให้ลายเซ็นที่หน้าเว็บเรียกอยู่ไม่เปลี่ยน */

    /** แบบเสิร์ฟที่สินค้านี้มีขายจริง เรียงตามลำดับบนป้าย */
    serveTypesOf(product) { return CFPricing.serveTypesOf(product); },

    /**
     * ทางเดียวที่อ่านราคาสินค้า — ห้ามอ่าน product.price ตรง ๆ ที่ไหนอีก
     * คืน null เมื่อแบบเสิร์ฟนั้นไม่มีขาย ('–' บนป้าย) ซึ่งต่างจากราคา 0
     */
    priceOf(product, serveType) { return CFPricing.priceOf(product, serveType); },

    /** ราคาต่ำสุดของสินค้า — ใช้แสดง "เริ่มต้น ฿xx" บนการ์ดคีออสก์ */
    minPriceOf(product) { return CFPricing.minPriceOf(product); },

    serveLabel(k) { return (CF_SERVE[k] || {}).label || ''; },

    /** ป้ายแบบเสิร์ฟสำหรับต่อท้ายชื่อสินค้า — STD ไม่ต้องแสดง */
    serveSuffix(k) {
        const s = (CF_SERVE[k] || {}).short;
        return s ? ' (' + s + ')' : '';
    },

    /** สรุปราคาทุกแบบเสิร์ฟเป็นข้อความ เช่น "50 / 50 / 70" */
    priceSummary(product) {
        return CF_SERVE_ORDER
            .filter((k) => product.prices[k] != null)
            .map((k) => this.money(product.prices[k]))
            .join(' / ');
    },

    /** HTML escape — ทุกค่าที่มาจากข้อมูลต้องผ่านตัวนี้ก่อนต่อเข้า innerHTML */
    esc(s) {
        return String(s == null ? '' : s)
            .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    },

    /* ══════════════════════════════════════════════════════
       ตัวช่วยอื่น
       ══════════════════════════════════════════════════════ */

    /** ออเดอร์ของวันนี้ (ใช้ทั้ง dashboard / closing / cashier) */
    todayOrders() {
        const d0 = new Date(); d0.setHours(0, 0, 0, 0);
        return CFStore.all('orders').filter((o) => new Date(o.createdAt) >= d0);
    },

    /** อุปกรณ์ปัจจุบันของหน้านี้ — ใช้เขียนลง audit log */
    /**
     * ปิดแผงข้างที่ซ้อนกันอยู่ให้หมด — เรียกก่อนเปิด "หน้ารายการ" ซ้ำ (หลังบันทึก/กดกลับ)
     * Drawer.open ตอนมีแผงเปิดอยู่จะซ้อนชั้น ไม่ได้แทนที่ ผู้ใช้เลยต้องกดปิดทีละชั้น
     */
    closeDrawers() {
        for (let i = 0; i < 20 && window.Drawer && Drawer.isOpen(); i++) Drawer.close();
    },

    deviceId() { return window.CF_DEVICE_ID || 'CASHIER-01'; },

    /**
     * เดินตัวจับเวลาทุกวินาทีโดยไม่ re-render ทั้งหน้า
     * เขียนแค่ textContent ของ [data-since] และสลับคลาสอายุ
     * (ห้ามเรียก refreshIcons() ในนี้ — มันเดินทั้ง document ทุก tick)
     */
    startTickers() {
        if (this._ticker) clearInterval(this._ticker);
        this.tickNow = () => {
            const s = CFStore.db ? CFStore.db.settings : { kdsWarnMin: 3, kdsDangerMin: 6 };
            document.querySelectorAll('[data-since]').forEach((el) => {
                const iso = el.getAttribute('data-since');
                el.textContent = this.elapsed(iso);
                const card = el.closest('[data-age-target]');
                if (!card) return;
                const mins = this.elapsedMin(iso);
                card.classList.toggle('warn',   mins >= s.kdsWarnMin && mins < s.kdsDangerMin);
                card.classList.toggle('danger', mins >= s.kdsDangerMin);
            });
        };
        this.tickNow();
        this._ticker = setInterval(this.tickNow, 1000);
    },

    /* ── เปลี่ยนรหัสผ่านของตัวเอง (2 ขั้น) — จากเมนูบัญชีทุกหน้า ───────────────
       กรอกรหัสเดิม → เซิร์ฟเวอร์ตรวจ → ผ่านแล้วจึงขึ้นช่องรหัสใหม่
       รหัสเดิมที่ผ่านแล้วเก็บใน _pwCur ระหว่าง drawer เปิด (บันทึกจริงเซิร์ฟเวอร์ตรวจซ้ำ) · ปิดแล้วล้างทิ้ง */
    changePassword() {
        this._pwCur = null;
        Drawer.open({
            title: 'เปลี่ยนรหัสผ่าน',
            width: 'min(520px, calc(100vw - 48px))',
            contentHtml: this.pwStep1Html(),
            footerHtml: `
                <button class="btn btn-outline" onclick="Drawer.close()">ยกเลิก</button>
                <button class="btn btn-primary" id="pwNext" onclick="CFApp.checkOldPassword()">
                    ถัดไป <i data-lucide="arrow-right" class="icon-sm"></i></button>`,
            onOpen: () => { if (window.refreshIcons) refreshIcons(); setTimeout(() => document.getElementById('pwCur')?.focus(), 50); },
            onClose: () => { this._pwCur = null; },
        });
    },

    pwStep1Html(err) {
        return this.card('ขั้นที่ 1 · ยืนยันรหัสผ่านเดิม', `
            <div class="sip-field">
                <label class="sip-label">รหัสผ่านที่ใช้อยู่ตอนนี้</label>
                <input class="sip-input" id="pwCur" type="password" autocomplete="current-password"
                       onkeydown="if(event.key==='Enter')CFApp.checkOldPassword()">
                ${err ? `<div class="ds-block">${this.esc(err)}</div>` : ''}
            </div>`, { hint: 'รหัสเดิมถูกต้องแล้วจึงตั้งรหัสใหม่ได้' });
    },

    async checkOldPassword() {
        const cur = (document.getElementById('pwCur') || {}).value || '';
        if (!cur) { Drawer.setContent(this.pwStep1Html('กรอกรหัสผ่านเดิมก่อน')); document.getElementById('pwCur').focus(); return; }
        const btn = document.getElementById('pwNext');
        if (btn) btn.disabled = true;
        try {
            await CFApi.post('/api/auth/password/check', { current: cur });
        } catch (err) {
            Drawer.setContent(this.pwStep1Html(err.message || 'รหัสผ่านเดิมไม่ถูกต้อง'));
            document.getElementById('pwCur').focus();
            if (btn) btn.disabled = false;
            return;
        }
        this._pwCur = cur;
        Drawer.setContent(this.card('ขั้นที่ 1 · ยืนยันรหัสผ่านเดิม',
                this.row('รหัสผ่านเดิมถูกต้อง', '', '<span class="status-badge active">✓ ผ่าน</span>'), { flush: true }) +
            this.card('ขั้นที่ 2 · ตั้งรหัสผ่านใหม่', `
            <div class="form-row">
                <div class="sip-field">
                    <label class="sip-label">รหัสผ่านใหม่ (อย่างน้อย 6 ตัว)</label>
                    <input class="sip-input" id="pwNew" type="password" autocomplete="new-password">
                </div>
                <div class="sip-field">
                    <label class="sip-label">พิมพ์อีกครั้ง</label>
                    <input class="sip-input" id="pwNew2" type="password" autocomplete="new-password"
                           onkeydown="if(event.key==='Enter')CFApp.savePassword()">
                </div>
            </div>`, { hint: 'ห้ามซ้ำกับรหัสเดิม · บันทึกแล้วเครื่องอื่นที่ล็อกอินบัญชีนี้ค้างไว้จะต้องเข้าใหม่' }));
        Drawer.setFooter(`
            <button class="btn btn-outline" onclick="Drawer.close()">ยกเลิก</button>
            <button class="btn btn-primary" onclick="CFApp.savePassword()">
                <i data-lucide="save" class="icon-sm"></i> บันทึก</button>`);
        if (window.refreshIcons) refreshIcons();
        setTimeout(() => document.getElementById('pwNew')?.focus(), 50);
    },

    async savePassword() {
        const v = (id) => (document.getElementById(id) || {}).value || '';
        if (!this._pwCur) { this.changePassword(); return; }
        const next = v('pwNew');
        if (next !== v('pwNew2')) { showToast('รหัสผ่านใหม่สองช่องไม่ตรงกัน', 'error'); return; }
        try {
            await CFApi.post('/api/auth/password', { current: this._pwCur, next });
            this._pwCur = null;
            Drawer.close();
            showToast('เปลี่ยนรหัสผ่านแล้ว', 'success');
        } catch (err) {
            showToast(err.message || 'เปลี่ยนรหัสผ่านไม่สำเร็จ', 'error', 4000);
        }
    },

    /** ถูกแทนที่ด้วยตัวจริงใน startTickers() — no-op จนกว่าจะเริ่มเดิน */
    tickNow() {},

    /* ── ชิ้นส่วนฟอร์มมาตรฐาน (ยกจาก cafeflow) — ทุก drawer/ฟอร์มของพนักงานใช้ชุดนี้ หน้าตาจะได้เหมือนกัน ──
       ปุ่มเป็น .ds-seg มี data-v บอกค่า · tpl = โค้ด onclick ที่มี $ แทนค่า เช่น "DashPage.uSet('active', $)" */

    /** การ์ดแบ่งหัวข้อในฟอร์ม · flush = เนื้อหาชิดขอบ (ตาราง · แถว cf-set-row) */
    card(title, body, opts) {
        opts = opts || {};
        return `<div class="cf-set-card" ${opts.id ? `id="${opts.id}"` : ''}>
            ${title ? `<div class="cf-set-head">${title}${opts.hint ? `<small>${opts.hint}</small>` : ''}${opts.action || ''}</div>` : ''}
            <div class="${opts.flush ? '' : 'cf-set-body'}">${body}</div></div>`;
    },

    /** แถวตั้งค่าในการ์ด: ชื่อ + คำอธิบายสั้นซ้าย · ปุ่ม/ช่องขวา (stack = ปุ่มลงไปใต้ชื่อ สำหรับตัวเลือกยาว) */
    row(title, desc, ctl, stack) {
        return `<div class="cf-set-row ${stack ? 'is-stack' : ''}">
            <div class="cf-set-text"><div class="cf-set-title">${title}</div>${desc ? `<div class="cf-set-desc">${desc}</div>` : ''}</div>
            <div class="cf-set-ctl">${ctl}</div></div>`;
    },

    /** กล่องเลือก 1 อย่าง — items = [[ค่า, ป้าย], …] */
    boxSel(id, items, cur, tpl, opts) {
        opts = opts || {};
        return `<div class="cf-boxsel" id="${id}" role="group">${items.map(([v, label]) => `
            <button type="button" class="ds-seg ${v === cur ? 'active' : ''}" data-v="${this.esc(String(v))}"
                    ${opts.disabled ? 'disabled' : ''} onclick="${tpl.replace('$', this.esc(JSON.stringify(v)).replace(/"/g, '&quot;'))}">${label}</button>`).join('')}
        </div>`;
    },

    /** กล่อง เปิด | ปิด (แทนสวิตช์) — tpl ได้ true/false */
    onOff(id, on, tpl, opts) {
        opts = opts || {};
        const [yes, no] = opts.labels || ['เปิด', 'ปิด'];
        return this.boxSel(id, [[true, yes], [false, no]], !!on, tpl, opts);
    },

    /** กล่องเลือกหลายอย่าง — กดสลับทีละตัว · tpl ได้ (ค่า) แล้ว handler ตัดสินเองว่าเพิ่ม/เอาออก */
    multiSel(id, items, selected, tpl) {
        const on = new Set(selected || []);
        return `<div class="cf-boxsel is-multi" id="${id}" role="group">${items.map(([v, label]) => `
            <button type="button" class="ds-seg ${on.has(v) ? 'active' : ''}" data-v="${this.esc(String(v))}" aria-pressed="${on.has(v)}"
                    onclick="${tpl.replace('$', this.esc(JSON.stringify(v)).replace(/"/g, '&quot;'))}">${label}</button>`).join('')}
        </div>`;
    },

    /** ย้ายกรอบเขียวไปตัวที่ค่า = v (เลือก 1) · หรือส่ง Set/Array สำหรับเลือกหลายอย่าง */
    markBox(id, v) {
        const many = v instanceof Set ? v : Array.isArray(v) ? new Set(v.map(String)) : null;
        document.querySelectorAll('#' + id + ' > .ds-seg').forEach((b) => {
            const on = many ? many.has(b.dataset.v) : b.dataset.v === String(v);
            b.classList.toggle('active', on);
            if (many) b.setAttribute('aria-pressed', on);
        });
    },

    /**
     * กดค้างแล้วลากเพื่อเรียงลำดับ (แทนปุ่มลูกศรขึ้น/ลง · ผู้ใช้ขอ 21/10/2569)
     * ใช้: แถวมี data-sort-id และ onpointerdown="CFApp.dragSort(event, (ids) => …)"
     *   - กดค้าง 350 ms → แถวขึ้นขอบสี (.is-dragging) แล้วลากขึ้นลงได้ · ปล่อย → onDrop(ลำดับ id ใหม่ของพี่น้องทั้งหมด)
     *   - ขยับก่อนครบเวลา = เลื่อนหน้าจอตามปกติ (จอสัมผัส) · กดสั้น = คลิกปกติ (เปิดแก้ไข)
     *   - Esc ระหว่างลาก = ยกเลิก กลับลำดับเดิม
     * ผูกแบบ inline ไม่ใช่ addEventListener — drawer ย้อนหน้าด้วย innerHTML ทำให้ listener หาย (ดู page-menu.js)
     */
    dragSort(ev, onDrop) {
        const item = ev.target.closest('[data-sort-id]');
        if (!item || ev.button > 0 || ev.target.closest('button, a, input, select, textarea')) return;
        if (item.closest('.cf-dt-sorted')) return;   // ตาราง DataTables กำลังเรียงตามคอลัมน์/ค้นหาอยู่ — ลำดับบนจอไม่ใช่ลำดับคีออสก์
        const box = item.parentElement;
        const ids = () => [...box.children].filter((el) => el.dataset.sortId).map((el) => el.dataset.sortId);
        const before = ids();
        const x0 = ev.clientX, y0 = ev.clientY;
        let lastY = y0, active = false, raf = 0;

        const scroller = (() => {                  // กล่องที่เลื่อนได้ใกล้สุด (ตัว drawer หรือหน้า)
            for (let el = box; el && el !== document.body; el = el.parentElement) {
                const oy = getComputedStyle(el).overflowY;
                if ((oy === 'auto' || oy === 'scroll') && el.scrollHeight > el.clientHeight) return el;
            }
            return document.scrollingElement;
        })();
        const place = () => {
            // สลับกับพี่น้องเมื่อเลยครึ่งแถวไปแล้ว — แถวที่ลากอยู่ในตำแหน่งจริงตลอด ไม่ต้องมีเงาลอย
            const prev = item.previousElementSibling, next = item.nextElementSibling;
            if (prev && prev.dataset.sortId) {
                const r = prev.getBoundingClientRect();
                if (lastY < r.top + r.height / 2) { box.insertBefore(item, prev); return; }
            }
            if (next && next.dataset.sortId) {
                const r = next.getBoundingClientRect();
                if (lastY > r.top + r.height / 2) box.insertBefore(next, item);
            }
        };
        const autoScroll = () => {                 // ลากชิดขอบบน/ล่าง → เลื่อนรายการตาม
            if (!active) return;
            const r = scroller === document.scrollingElement
                ? { top: 0, bottom: window.innerHeight } : scroller.getBoundingClientRect();
            const edge = 48;
            const d = lastY < r.top + edge ? -8 : lastY > r.bottom - edge ? 8 : 0;
            if (d) { scroller.scrollTop += d; place(); }
            raf = requestAnimationFrame(autoScroll);
        };
        const noTouchScroll = (e) => { if (active) e.preventDefault(); };
        const start = () => {
            active = true;
            item.classList.add('is-dragging');
            document.body.classList.add('cf-dragging');
            try { item.setPointerCapture(ev.pointerId); } catch (e) { /* ปล่อยไปแล้ว */ }
            if (navigator.vibrate) navigator.vibrate(15);
            raf = requestAnimationFrame(autoScroll);
        };
        const timer = setTimeout(start, 350);

        const move = (e) => {
            lastY = e.clientY;
            if (!active) {
                if (Math.abs(e.clientX - x0) > 8 || Math.abs(e.clientY - y0) > 8) end(false);   // ตั้งใจเลื่อนจอ
                return;
            }
            e.preventDefault();
            place();
        };
        const key = (e) => {
            if (e.key !== 'Escape' || !active) return;
            e.stopPropagation();
            before.forEach((id) => box.appendChild(box.querySelector(`[data-sort-id="${CSS.escape(id)}"]`)));
            end(false);
        };
        const end = (commit) => {
            clearTimeout(timer);
            cancelAnimationFrame(raf);
            document.removeEventListener('pointermove', move);
            document.removeEventListener('pointerup', up);
            document.removeEventListener('pointercancel', cancel);
            document.removeEventListener('touchmove', noTouchScroll);
            document.removeEventListener('keydown', key, true);
            if (!active) return;
            active = false;
            item.classList.remove('is-dragging');
            document.body.classList.remove('cf-dragging');
            // คลิกที่ตามหลังการปล่อย ไม่ใช่การกดเปิดแก้ไข
            const eat = (e) => { e.stopPropagation(); e.preventDefault(); };
            item.addEventListener('click', eat, { capture: true, once: true });
            setTimeout(() => item.removeEventListener('click', eat, { capture: true }), 0);
            const after = ids();
            if (commit && after.join() !== before.join()) onDrop(after);
        };
        const up = () => end(true);
        const cancel = () => end(true);
        document.addEventListener('pointermove', move, { passive: false });
        document.addEventListener('pointerup', up);
        document.addEventListener('pointercancel', cancel);
        document.addEventListener('touchmove', noTouchScroll, { passive: false });
        document.addEventListener('keydown', key, true);
    },
};

/**
 * กฎตัวเลือกสินค้า (§11) — ตัวเชื่อมฝั่งเบราว์เซอร์
 * ------------------------------------------------------------
 * กฎจริงเป็นฟังก์ชันบริสุทธิ์อยู่ที่ shared/cf-rules.js (เซิร์ฟเวอร์ใช้ตัวเดียวกัน)
 * ที่นี่แค่ฉีดข้อมูลจาก CFStore เข้าไปให้ เพื่อให้ลายเซ็นที่หน้าเว็บเรียกอยู่
 * — `CFRules.groupsFor(serveType, categoryId)` — ไม่เปลี่ยน
 */
const CFRules = (function () {
    const data = () => ({
        modifierRules:   CFStore.all('modifierRules'),
        modifierGroups:  CFStore.all('modifierGroups'),
        modifierOptions: CFStore.all('modifierOptions'),
    });
    return {
        groupsFor:   (s, c) => CFRulesCore.groupsFor(s, c, data()),
        hiddenFor:   (s, c) => CFRulesCore.hiddenFor(s, c, data()),
        optionsOf:   (g, includeOff) => CFRulesCore.optionsOf(g, data(), includeOff),
        defaultsFor: (s, c) => CFRulesCore.defaultsFor(s, c, data()),
        validate:    (s, c, mods) => CFRulesCore.validate(s, c, mods, data()),
    };
})();

window.CFRules = CFRules;
window.CFApp = CFApp;
