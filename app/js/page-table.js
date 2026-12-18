/**
 * ResFlow — เมนูบนโต๊ะ (มือถือลูกค้าผ่าน QR / แท็บเล็ตประจำโต๊ะ)
 * ------------------------------------------------------------
 * ใบ QR:  /api/t/:token  (+ /menu /rounds /request-bill) — token คือสิทธิ์ทั้งหมด ใช้ได้เฉพาะการมาครั้งนี้
 *          ดูบิล/เรียกเก็บเงินได้เสมอ · สั่งเพิ่มได้เมื่อสาขาเปิด (canOrder)
 * แท็บเล็ต: /api/tables/mine (+ /menu /request-bill) · สั่งผ่าน /api/orders/:id/rounds
 * ลูกค้าไม่มี SSE (ไม่ได้ล็อกอิน) → ดึงสถานะบิลซ้ำทุก 10 วินาที
 */
const TablePage = {
    token: new URLSearchParams(location.search).get('t'),
    info: null,            // { table, tab, shop }
    menu: null,
    panel: null,
    uuid: null,            // ผูกกับการกดส่งครั้งนี้ — ส่งซ้ำตอนเน็ตสะดุดได้รอบเดิม
    showTab: false,
    K_LANG: 'resflow.table.lang',

    /* ── ภาษา (P5) — เลือกเองแล้วจำไว้ในมือถือ · ยังไม่เลือก: ภาษาของมือถือ (ไทย → ไทย นอกนั้นอังกฤษ) ── */
    lang: 'th',
    initLang() {
        let saved = null;
        try { saved = localStorage.getItem(this.K_LANG); } catch (e) { /* โหมดส่วนตัว */ }
        const phone = (navigator.language || 'th').toLowerCase();
        this.lang = saved === 'en' || saved === 'th' ? saved : (phone.startsWith('th') ? 'th' : 'en');
        this.applyLang();
    },
    toggleLang() {
        this.lang = this.lang === 'en' ? 'th' : 'en';
        try { localStorage.setItem(this.K_LANG, this.lang); } catch (e) { /* */ }
        this.applyLang();
        if (this.info) this.loadInfo().catch(() => {});
        if (this.panel) this.panel.render();
    },
    applyLang() {
        document.documentElement.lang = this.lang;
        document.getElementById('tpLang').textContent = this.lang === 'en' ? 'ภาษาไทย' : 'English';
        document.getElementById('tpBillBtn').textContent = this.t('เรียกเก็บเงิน');
    },
    t(th, vars) { return RFI18n.t(th, this.lang, vars); },

    async api(method, path, body) {
        const r = await fetch(path, {
            method, credentials: 'same-origin',
            headers: body ? { 'content-type': 'application/json' } : {},
            body: body ? JSON.stringify(body) : undefined,
        });
        let j = null;
        try { j = await r.json(); } catch { /* ไม่มี body */ }
        if (!r.ok) { const e = new Error((j && j.error) || this.t('เชื่อมต่อร้านไม่ได้ ลองใหม่อีกครั้ง')); e.status = r.status; throw e; }
        return j;
    },
    /** เปิดผ่านคลาวด์ (?b=<รหัสสาขา>) → คำขอวิ่งผ่าน HQ ที่ /r/<สาขา>/… (P6) · ในร้าน → ตรงไปเครื่องแม่ข่าย */
    branchCode: new URLSearchParams(location.search).get('b'),
    base() {
        if (!this.token) return '/api/tables/mine';
        const pre = this.branchCode ? '/r/' + encodeURIComponent(this.branchCode) : '';
        return pre + '/api/t/' + encodeURIComponent(this.token);
    },

    esc(s) {
        return String(s == null ? '' : s).replace(/[&<>"']/g,
            (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    },
    money(n) { return Number(n || 0).toLocaleString('th-TH', { maximumFractionDigits: 2 }); },

    /** หน้าบอกปัญหา — ลูกค้าต้องรู้ว่าทำอะไรต่อ ไม่ใช่เห็นหน้าว่าง */
    fail(msg) {
        document.getElementById('tpMain').innerHTML = `<div class="rf-tp-msg"><b>${this.t('สั่งอาหารผ่านหน้านี้ไม่ได้')}</b><p>${this.esc(msg)}</p></div>`;
        document.getElementById('tpBillBtn').hidden = true;
        document.getElementById('tpTab').hidden = true;
    },

    async loadInfo() {
        this.info = await this.api('GET', this.base());
        const { table, tab, shop } = this.info;
        document.getElementById('tpShop').textContent = (shop && shop.name) || '';
        document.getElementById('tpTable').textContent = this.t('โต๊ะ {label}', { label: table.label });
        if (shop && shop.logo) document.getElementById('tpLogo').src = shop.logo;
        document.title = this.t('โต๊ะ {label}', { label: table.label }) + ' — ' + ((shop && shop.name) || 'ResFlow');
        this.renderTab();
    },

    /** แถบ "สั่งแล้ว" + ปุ่มเรียกเก็บเงิน ตามสถานะบิล */
    renderTab() {
        const tab = this.info && this.info.tab;
        const el = document.getElementById('tpTab');
        const btn = document.getElementById('tpBillBtn');
        if (!tab) {
            el.hidden = false;
            el.innerHTML = '<div class="rf-tp-banner">' + this.t('โต๊ะนี้ยังไม่เปิด — แจ้งพนักงานให้เปิดโต๊ะก่อนสั่ง') + '</div>';
            btn.hidden = true;
            return;
        }
        const billed = tab.status !== 'OPEN_TAB';
        const waitNo = new Set((tab.rounds || []).filter((r) => r.status === 'PENDING').map((r) => r.round));
        const n = tab.items.filter((i) => !waitNo.has(i.round)).reduce((s, i) => s + i.qty, 0);
        const roundCount = (tab.rounds || []).filter((r) => r.status === 'SENT').length || (n ? 1 : 0);
        btn.hidden = billed || !tab.items.length;
        el.hidden = false;
        // กำลังรอจ่ายอยู่ → ซ่อนปุ่ม (กดซ้ำจะออก QR ใบใหม่ทับใบที่ลูกค้ากำลังสแกน)
        const canPay = this.token && this.info.canPay && !this.paying
            && ['BILL_REQUESTED', 'WAITING_PAYMENT', 'PAYMENT_FAILED'].includes(tab.status);
        el.innerHTML = `
            ${canPay ? `<button type="button" class="rf-tp-pay" onclick="TablePage.payNow()">${this.t('จ่ายด้วย QR พร้อมเพย์ · ฿{amt}', { amt: this.money(tab.total) })}</button>` : ''}
            ${billed ? `<div class="rf-tp-banner is-bill">${this.t('เรียกเก็บเงินแล้ว — พนักงานกำลังมาที่โต๊ะ หรือยื่นใบ QR ที่แคชเชียร์ได้เลย')}</div>`
                     : !this.showTab ? '' : `<div class="rf-tp-banner">${this.t('ชำระเงิน: ยื่นใบ QR นี้ที่แคชเชียร์ หรือกด "เรียกเก็บเงิน" · ใบนี้ใช้ได้เฉพาะการมาครั้งนี้')}</div>`}
            <button type="button" class="rf-tp-tabbar" onclick="TablePage.toggleTab()" aria-expanded="${this.showTab}">
                <span>${this.t('สั่งแล้ว {n} รายการ', { n })}${roundCount > 1 ? ' · ' + this.t('{r} รอบ', { r: roundCount }) : ''}</span><b>฿${this.money(tab.total)}</b>
                <span class="rf-tp-caret">${this.showTab ? this.t('ซ่อน') : this.t('ดูรายการ')}</span>
            </button>
            ${tab.discount > 0 ? `<div class="rf-tp-banner">${this.t('ส่วนลด ฿{amt}', { amt: this.money(tab.discount) })}</div>` : ''}
            ${waitNo.size ? `<div class="rf-tp-banner is-bill">${this.t('รายการที่เพิ่งสั่งกำลังรอพนักงานรับ — ยังไม่เข้าครัว')}</div>` : ''}
            ${this.showTab ? `<div class="rf-tp-list">${tab.items.length || (tab.rounds || []).length ? this.roundsHtml(tab.items, tab.rounds)
                : `<div class="rf-tp-line">${this.t('ยังไม่มีรายการ')}</div>`}</div>` : ''}`;
    },
    /** รายการที่สั่งแล้ว จัดเป็นรอบ — ลูกค้าเห็นว่าอะไรสั่งตอนไหน และเสร็จหรือยัง */
    /** เวลาที่กดสั่ง — ชั่วโมง:นาที ตามเวลาไทย (ไม่อิงเขตเวลาของมือถือ) */
    timeOf(iso) {
        const d = new Date(iso);
        return isNaN(d) ? '' : d.toLocaleTimeString('en-GB', { timeZone: 'Asia/Bangkok', hour: '2-digit', minute: '2-digit' });
    },
    /** รายการที่สั่งแล้ว แยกเป็นรอบ — แต่ละรอบมีเวลาที่กดสั่ง · รายการของรอบนั้น · "ได้แล้ว x/y" ให้ลูกค้าเช็คว่าครบไหม */
    roundsHtml(items, rounds) {
        const meta = Object.fromEntries((rounds || []).map((r) => [r.round, r]));
        const nums = [...new Set(items.map((i) => i.round || 1).concat(Object.keys(meta).map(Number)))].sort((a, b) => a - b);
        return nums.map((n, idx) => {
            const m = meta[n] || {};
            const mine = items.filter((i) => (i.round || 1) === n);
            const qty = mine.reduce((s, i) => s + i.qty, 0);
            const got = mine.filter((i) => i.status === 'READY').reduce((s, i) => s + i.qty, 0);
            const flag = m.status === 'PENDING' ? `<span class="rf-tp-flag is-wait">${this.t('รอพนักงานรับ')}</span>`
                : m.status === 'REJECTED' ? `<span class="rf-tp-flag is-no">${this.t('ถูกปฏิเสธ')}</span>`
                : qty ? `<span class="rf-tp-flag ${got >= qty ? 'is-done' : 'is-cook'}">${got >= qty ? this.t('ครบแล้ว') : this.t('ได้แล้ว {got}/{qty}', { got, qty })}</span>` : '';
            return `<div class="rf-tp-round"><div class="rf-tp-round-h"><span>${this.t('รอบที่ {n}', { n: idx + 1 })}${m.at ? ' · ' + this.t('สั่งเมื่อ {time}', { time: this.timeOf(m.at) }) : ''}</span>${flag}</div>
            ${m.status === 'REJECTED' && m.reason ? `<div class="rf-tp-line"><small>${this.esc(m.reason)}</small></div>` : ''}
            ${mine.map((i, k) => `
            <div class="rf-tp-line"><span>${k + 1}. ${i.qty} × ${this.esc(this.lang === 'en' && i.nameEn ? i.nameEn : i.name)}
                ${this.itemMods(i).length ? `<small>${this.esc(this.itemMods(i).join(' · '))}</small>` : ''}</span>
                ${m.status === 'PENDING' || m.status === 'REJECTED' ? '' : `<span class="rf-tp-st ${i.status === 'READY' ? 'is-ready' : ''}">${i.status === 'READY' ? this.t('เสร็จแล้ว') : this.t('กำลังทำ')}</span>`}</div>`).join('')}</div>`;
        }).join('');
    },
    itemMods(i) { return (this.lang === 'en' && i.modsEn ? i.modsEn : i.mods) || [];
    },
    toggleTab() { this.showTab = !this.showTab; this.renderTab(); },

    /**
     * กล่องยืนยัน/แจ้งเตือนของหน้าลูกค้า (แทน confirm/alert ของเบราว์เซอร์ที่เป็นภาษาของเครื่อง)
     * ข้อความผ่าน this.t ทุกครั้งที่เรียก · ไม่ใส่ cancel = กล่องแจ้งอย่างเดียว · คืน true เมื่อกดปุ่มหลัก
     */
    dialog({ title, message, ok, cancel }) {
        const esc = (s) => this.esc(s);
        const root = document.createElement('div');
        root.className = 'rf-cdlg-root';
        root.innerHTML = `<div class="rf-cdlg-overlay"></div>
            <div class="rf-cdlg" role="alertdialog" aria-modal="true" aria-labelledby="rfCdlgT">
                <div class="rf-cdlg-title" id="rfCdlgT">${esc(title)}</div>
                ${message ? `<div class="rf-cdlg-msg">${esc(message)}</div>` : ''}
                <div class="rf-cdlg-foot">
                    ${cancel ? `<button type="button" class="rf-cdlg-btn" data-v="0">${esc(cancel)}</button>` : ''}
                    <button type="button" class="rf-cdlg-btn is-main" data-v="1">${esc(ok)}</button>
                </div>
            </div>`;
        document.body.appendChild(root);
        const prev = document.activeElement;
        return new Promise((resolve) => {
            const done = (v) => {
                document.removeEventListener('keydown', onKey, true);
                root.remove();
                if (prev && prev.focus) try { prev.focus(); } catch (e) { /* ไม่เป็นไร */ }
                resolve(v);
            };
            const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); done(false); } };
            root.addEventListener('click', (e) => {
                const b = e.target.closest('[data-v]');
                if (b) done(b.dataset.v === '1');
                else if (e.target.classList.contains('rf-cdlg-overlay') && cancel) done(false);
            });
            document.addEventListener('keydown', onKey, true);
            setTimeout(() => { const m = root.querySelector('.is-main'); if (m) m.focus(); }, 0);
        });
    },
    notifyError(err) {
        return this.dialog({ title: this.t('ทำรายการไม่สำเร็จ'), message: err && err.message, ok: this.t('ตกลง') });
    },

    async requestBill() {
        const go = await this.dialog({
            title: this.t('เรียกพนักงานมาเก็บเงินเลยไหม?'),
            message: this.t('หลังจากนี้จะสั่งเพิ่มจากหน้านี้ไม่ได้'),
            ok: this.t('เรียกพนักงาน'), cancel: this.t('ยังไม่เรียก'),
        });
        if (!go) return;
        try {
            await this.api('POST', this.base() + '/request-bill', {});
            await this.loadInfo();
        } catch (err) { this.notifyError(err); }
    },

    async submit(cart, total) {
        const tab = this.info && this.info.tab;
        if (!tab) throw new Error(this.t('โต๊ะนี้ยังไม่เปิด'));
        this.uuid = this.uuid || (crypto.randomUUID ? crypto.randomUUID()
            : 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () => (Math.random() * 16 | 0).toString(16)));
        const body = {
            clientUuid: this.uuid, expectTotal: total,
            cart: cart.map((l) => ({ productId: l.productId, serveType: l.serveType, qty: l.qty,
                mods: l.mods.map((m) => ({ optionId: m.optionId })) })),
        };
        const out = this.token
            ? await this.api('POST', this.base() + '/rounds', body)
            : await this.api('POST', '/api/orders/' + encodeURIComponent(tab.orderId) + '/rounds', body);
        this.uuid = null;
        // รอบนี้เข้าครัวแล้ว — โหลดบิลใหม่ไม่สำเร็จ (เน็ตสะดุด) ต้องไม่ทำให้ลูกค้าคิดว่าสั่งไม่ได้แล้วกดซ้ำ
        await this.loadInfo().catch(() => {});
        this.panel.setMessage('');
        this.flash(out.pending ? this.t('ส่งรอบ {n} แล้ว — รอพนักงานรับ', { n: out.roundNo }) : this.t('ส่งรอบ {n} เข้าครัวแล้ว', { n: out.roundNo }));
        this.showTab = true;           // เปิดรายการที่สั่งแล้วให้เห็นรอบใหม่ทันที
        this.renderTab();
        return true;
    },

    /** ลูกค้าจ่ายบิลเองด้วย QR ของ Beam — จ่ายแล้วบิลปิดเอง ใบ QR ใช้ไม่ได้อีก */
    async payNow() {
        let ch;
        try { ch = await this.api('POST', this.base() + '/pay', {}); }
        catch (err) { this.notifyError(err); return; }
        this.paying = ch;
        this.renderTab();
        const main = document.getElementById('tpMain');
        main.innerHTML = `<div class="rf-tp-msg">
            <b>${this.t('สแกนจ่ายด้วยแอปธนาคาร')}</b>
            ${ch.display && ch.display.imageBase64
                ? `<img class="rf-tp-qr" alt="${this.t('QR พร้อมเพย์')}" src="data:image/png;base64,${ch.display.imageBase64}">`
                : `<p>${this.t('แสดง QR ไม่ได้ — ยื่นใบนี้ที่แคชเชียร์')}</p>`}
            <p>${this.t('ยอด {amt} · บันทึกภาพหน้าจอแล้วสแกนจากแอปธนาคารได้', { amt: `<b>฿${this.money(ch.amount)}</b>` })}</p>
            <p class="rf-tp-wait" id="tpPayState">${this.t('รอการชำระ… จ่ายแล้วหน้านี้จะเปลี่ยนเอง')}</p></div>`;
        clearInterval(this._payT);
        this._payT = setInterval(async () => {
            try {
                const r = await this.api('GET', this.base() + '/pay/' + encodeURIComponent(ch.chargeId));
                const st = document.getElementById('tpPayState');
                if (r.status === 'SUCCEEDED') {
                    clearInterval(this._payT);
                    main.innerHTML = `<div class="rf-tp-msg"><b>${this.t('ชำระเงินเรียบร้อย ขอบคุณที่ใช้บริการ')}</b><p>${this.t('บิลปิดแล้ว · ใบ QR นี้ใช้ต่อไม่ได้')}</p></div>`;
                    document.getElementById('tpTab').hidden = true;
                    document.getElementById('tpBillBtn').hidden = true;
                } else if (r.status !== 'PENDING') {
                    clearInterval(this._payT);
                    this.paying = null;
                    if (st) st.textContent = this.t('ชำระไม่สำเร็จหรือหมดเวลา — กดจ่ายใหม่ หรือยื่นใบนี้ที่แคชเชียร์');
                    this.loadInfo().catch(() => {});
                }
            } catch (err) { /* ถามรอบหน้าใหม่ */ }
        }, 2500);
    },

    /** ไม่มีแผงสั่งอาหาร — เปิดรายการในบิลไว้เลยและดึงสถานะซ้ำ */
    billOnly() {
        this.showTab = true;
        this.renderTab();
        document.getElementById('tpMain').innerHTML =
            `<div class="rf-tp-msg"><b>${this.t('ต้องการสั่งเพิ่ม?')}</b><p>${this.t('แจ้งพนักงานได้เลย · ใบนี้ใช้ดูบิลและเรียกเก็บเงิน')}</p></div>`;
        setInterval(() => this.loadInfo().catch((err) => {
            if (err.status === 404 || err.status === 409) this.fail(err.message);
        }), 10000);
    },

    flash(text) {
        const d = document.createElement('div');
        d.className = 'rf-tp-flash'; d.setAttribute('role', 'status'); d.textContent = text;
        document.body.appendChild(d);
        setTimeout(() => d.remove(), 3000);
    },

    async boot() {
        this.initLang();
        try {
            await this.loadInfo();
            // สาขาปิดการสั่งผ่าน QR (หรือแท็บเล็ตไม่มีเมนู) → ใบนี้ใช้ดูบิลและเรียกเก็บเงินอย่างเดียว
            if (this.info.canOrder === false) { this.billOnly(); return; }
            this.menu = await this.api('GET', this.base() + '/menu');
        } catch (err) {
            if (err.status === 403 && this.info) { this.billOnly(); return; }
            this.fail(err.message);
            // ร้านเชื่อมคลาวด์ไม่ได้ชั่วคราว (เปิดผ่าน HQ) — ลองเองทุก 5 วิ ลูกค้าไม่ต้องกดรีเฟรช
            if (err.status === 503 || err.status === 504) setTimeout(() => this.boot(), 5000);
            return;
        }

        this.panel = RFOrderPanel.create({
            host: document.getElementById('tpMain'),
            data: () => this.menu,
            submitLabel: () => (this.info && this.info.confirmMode ? this.t('สั่งเลย · ส่งให้พนักงาน') : this.t('สั่งเลย · ส่งเข้าครัว')),
            rich: true, cartMode: 'bar', allTab: true,
            lang: () => this.lang,
            onSubmit: (cart, total) => this.submit(cart, total),
            persistKey: this.token || 'mine',
        });
        this.panel.restoreSaved() || this.panel.render();

        // สถานะบิลเปลี่ยนจากฝั่งร้าน (ครัวทำเสร็จ / เรียกเก็บเงิน / ปิดโต๊ะ) — ดึงซ้ำเป็นระยะ
        setInterval(async () => {
            try { await this.loadInfo(); }
            catch (err) { if (err.status === 404 || err.status === 409) this.fail(err.message); }
        }, 10000);
    },
};

window.TablePage = TablePage;
TablePage.boot();
