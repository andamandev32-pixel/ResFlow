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

    async api(method, path, body) {
        const r = await fetch(path, {
            method, credentials: 'same-origin',
            headers: body ? { 'content-type': 'application/json' } : {},
            body: body ? JSON.stringify(body) : undefined,
        });
        let j = null;
        try { j = await r.json(); } catch { /* ไม่มี body */ }
        if (!r.ok) { const e = new Error((j && j.error) || 'เชื่อมต่อร้านไม่ได้ ลองใหม่อีกครั้ง'); e.status = r.status; throw e; }
        return j;
    },
    base() { return this.token ? '/api/t/' + encodeURIComponent(this.token) : '/api/tables/mine'; },

    esc(s) {
        return String(s == null ? '' : s).replace(/[&<>"']/g,
            (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    },
    money(n) { return Number(n || 0).toLocaleString('th-TH', { maximumFractionDigits: 2 }); },

    /** หน้าบอกปัญหา — ลูกค้าต้องรู้ว่าทำอะไรต่อ ไม่ใช่เห็นหน้าว่าง */
    fail(msg) {
        document.getElementById('tpMain').innerHTML = `<div class="rf-tp-msg"><b>สั่งอาหารผ่านหน้านี้ไม่ได้</b><p>${this.esc(msg)}</p></div>`;
        document.getElementById('tpBillBtn').hidden = true;
        document.getElementById('tpTab').hidden = true;
    },

    async loadInfo() {
        this.info = await this.api('GET', this.base());
        const { table, tab, shop } = this.info;
        document.getElementById('tpShop').textContent = (shop && shop.name) || '';
        document.getElementById('tpTable').textContent = 'โต๊ะ ' + table.label;
        if (shop && shop.logo) document.getElementById('tpLogo').src = shop.logo;
        document.title = 'โต๊ะ ' + table.label + ' — ' + ((shop && shop.name) || 'ResFlow');
        this.renderTab();
    },

    /** แถบ "สั่งแล้ว" + ปุ่มเรียกเก็บเงิน ตามสถานะบิล */
    renderTab() {
        const tab = this.info && this.info.tab;
        const el = document.getElementById('tpTab');
        const btn = document.getElementById('tpBillBtn');
        if (!tab) {
            el.hidden = false;
            el.innerHTML = '<div class="rf-tp-banner">โต๊ะนี้ยังไม่เปิด — แจ้งพนักงานให้เปิดโต๊ะก่อนสั่ง</div>';
            btn.hidden = true;
            return;
        }
        const billed = tab.status !== 'OPEN_TAB';
        const n = tab.items.reduce((s, i) => s + i.qty, 0);
        btn.hidden = billed || !tab.items.length;
        el.hidden = false;
        // กำลังรอจ่ายอยู่ → ซ่อนปุ่ม (กดซ้ำจะออก QR ใบใหม่ทับใบที่ลูกค้ากำลังสแกน)
        const canPay = this.token && this.info.canPay && !this.paying
            && ['BILL_REQUESTED', 'WAITING_PAYMENT', 'PAYMENT_FAILED'].includes(tab.status);
        el.innerHTML = `
            ${canPay ? `<button type="button" class="rf-tp-pay" onclick="TablePage.payNow()">จ่ายด้วย QR พร้อมเพย์ · ฿${this.money(tab.total)}</button>` : ''}
            ${billed ? '<div class="rf-tp-banner is-bill">เรียกเก็บเงินแล้ว — พนักงานกำลังมาที่โต๊ะ หรือยื่นใบ QR ที่แคชเชียร์ได้เลย</div>'
                     : '<div class="rf-tp-banner">ชำระเงิน: ยื่นใบ QR นี้ที่แคชเชียร์ หรือกด "เรียกเก็บเงิน" · ใบนี้ใช้ได้เฉพาะการมาครั้งนี้</div>'}
            <button type="button" class="rf-tp-tabbar" onclick="TablePage.toggleTab()" aria-expanded="${this.showTab}">
                <span>สั่งแล้ว ${n} รายการ</span><b>฿${this.money(tab.total)}</b>
                <span class="rf-tp-caret">${this.showTab ? 'ซ่อน' : 'ดูรายการ'}</span>
            </button>
            ${this.showTab ? `<div class="rf-tp-list">${tab.items.length ? tab.items.map((i) => `
                <div class="rf-tp-line"><span>${i.qty} × ${this.esc(i.name)}
                    ${i.mods && i.mods.length ? `<small>${this.esc(i.mods.join(' · '))}</small>` : ''}</span>
                    <span class="rf-tp-st">${i.status === 'READY' ? 'เสร็จแล้ว' : 'กำลังทำ'}</span></div>`).join('')
                : '<div class="rf-tp-line">ยังไม่มีรายการ</div>'}</div>` : ''}`;
    },
    toggleTab() { this.showTab = !this.showTab; this.renderTab(); },

    async requestBill() {
        if (!window.confirm('เรียกพนักงานมาเก็บเงินเลยไหม? หลังจากนี้จะสั่งเพิ่มจากหน้านี้ไม่ได้')) return;
        try {
            await this.api('POST', this.base() + '/request-bill', {});
            await this.loadInfo();
        } catch (err) { alert(err.message); }
    },

    async submit(cart, total) {
        const tab = this.info && this.info.tab;
        if (!tab) throw new Error('โต๊ะนี้ยังไม่เปิด');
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
        await this.loadInfo();
        this.panel.setMessage('');
        this.flash(`ส่งรอบ ${out.roundNo} เข้าครัวแล้ว`);
        return true;
    },

    /** ลูกค้าจ่ายบิลเองด้วย QR ของ Beam — จ่ายแล้วบิลปิดเอง ใบ QR ใช้ไม่ได้อีก */
    async payNow() {
        let ch;
        try { ch = await this.api('POST', this.base() + '/pay', {}); }
        catch (err) { alert(err.message); return; }
        this.paying = ch;
        this.renderTab();
        const main = document.getElementById('tpMain');
        main.innerHTML = `<div class="rf-tp-msg">
            <b>สแกนจ่ายด้วยแอปธนาคาร</b>
            ${ch.display && ch.display.imageBase64
                ? `<img class="rf-tp-qr" alt="QR พร้อมเพย์" src="data:image/png;base64,${ch.display.imageBase64}">`
                : '<p>แสดง QR ไม่ได้ — ยื่นใบนี้ที่แคชเชียร์</p>'}
            <p>ยอด <b>฿${this.money(ch.amount)}</b> · บันทึกภาพหน้าจอแล้วสแกนจากแอปธนาคารได้</p>
            <p class="rf-tp-wait" id="tpPayState">รอการชำระ… จ่ายแล้วหน้านี้จะเปลี่ยนเอง</p></div>`;
        clearInterval(this._payT);
        this._payT = setInterval(async () => {
            try {
                const r = await this.api('GET', this.base() + '/pay/' + encodeURIComponent(ch.chargeId));
                const st = document.getElementById('tpPayState');
                if (r.status === 'SUCCEEDED') {
                    clearInterval(this._payT);
                    main.innerHTML = '<div class="rf-tp-msg"><b>ชำระเงินเรียบร้อย ขอบคุณที่ใช้บริการ</b><p>บิลปิดแล้ว · ใบ QR นี้ใช้ต่อไม่ได้</p></div>';
                    document.getElementById('tpTab').hidden = true;
                    document.getElementById('tpBillBtn').hidden = true;
                } else if (r.status !== 'PENDING') {
                    clearInterval(this._payT);
                    this.paying = null;
                    if (st) st.textContent = 'ชำระไม่สำเร็จหรือหมดเวลา — กดจ่ายใหม่ หรือยื่นใบนี้ที่แคชเชียร์';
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
            '<div class="rf-tp-msg"><b>ต้องการสั่งเพิ่ม?</b><p>แจ้งพนักงานได้เลย · ใบนี้ใช้ดูบิลและเรียกเก็บเงิน</p></div>';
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
        try {
            await this.loadInfo();
            // สาขาปิดการสั่งผ่าน QR (หรือแท็บเล็ตไม่มีเมนู) → ใบนี้ใช้ดูบิลและเรียกเก็บเงินอย่างเดียว
            if (this.info.canOrder === false) { this.billOnly(); return; }
            this.menu = await this.api('GET', this.base() + '/menu');
        } catch (err) {
            if (err.status === 403 && this.info) { this.billOnly(); return; }
            this.fail(err.message); return;
        }

        this.panel = RFOrderPanel.create({
            host: document.getElementById('tpMain'),
            data: () => this.menu,
            submitLabel: 'สั่งเลย · ส่งเข้าครัว',
            onSubmit: (cart, total) => this.submit(cart, total),
        });
        this.panel.render();

        // สถานะบิลเปลี่ยนจากฝั่งร้าน (ครัวทำเสร็จ / เรียกเก็บเงิน / ปิดโต๊ะ) — ดึงซ้ำเป็นระยะ
        setInterval(async () => {
            try { await this.loadInfo(); }
            catch (err) { if (err.status === 404 || err.status === 409) this.fail(err.message); }
        }, 10000);
    },
};

window.TablePage = TablePage;
TablePage.boot();
