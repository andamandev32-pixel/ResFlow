/**
 * ResFlow — รับออเดอร์ (พนักงานถือมือถือ)
 * ------------------------------------------------------------
 * หน้าแยกสำหรับพนักงานที่เดินรับออเดอร์: เปิดบิล (ทานที่ร้าน/กลับบ้าน · ชื่อ · ป้ายโต๊ะ ใส่หรือไม่ก็ได้)
 * → สั่งเป็นรอบเข้าครัวทันที → ได้โต๊ะแล้วค่อยผูกที่บิล → จ่ายเงินที่แคชเชียร์
 * ไม่มีรับเงิน ส่วนลด หรือยกเลิกบิลในหน้านี้ · ใช้ route และสิทธิ์ PAY_RECEIVE ชุดเดียวกับหน้าโต๊ะ
 * หลายเครื่องทำพร้อมกันได้: ทุกเครื่องคุยกับเซิร์ฟเวอร์สาขาเครื่องเดียว และได้ข้อมูลสดผ่าน CFStore (SSE)
 *
 * หน้าจอ (ใช้ history ให้ปุ่มย้อนกลับของมือถือทำงานถูก): list → new → order · list → bill → order | info | assign
 */
const WaiterPage = {
    view: 'list',          // list | new | bill | order | info | assign
    id: null,              // orderId ของ bill | order | info | assign
    panel: null,
    drafts: new Map(),     // orderId → { cart, uuid } · เก็บตะกร้าที่ยังไม่ส่ง uuid ผูกกับการส่งครั้งนั้น (ส่งซ้ำตอนเน็ตสะดุดได้รอบเดิม)
    nw: null,              // ฟอร์มบิลใหม่ { dining, uuid, busy }
    sub: null,             // กลุ่มบิลที่เปิดดูอยู่: queue | seated | away (ว่าง = เลือกให้เอง)
    tab: 'floor',          // หน้าแรก: floor (ผังโต๊ะ) | bills (บิลที่เปิดอยู่)
    selId: null,           // โต๊ะที่เลือกบนผัง
    guests: 2,
    opening: false,
    filter: 'all',         // all | free | busy
    q: '',
    infoDine: 'DINE_IN',
    busy: false,

    /** สถานะที่ยังเป็น "บิลเปิด" — OPEN_TAB สั่งเพิ่มได้ · ที่เหลือรอแคชเชียร์/รอจ่าย ดูได้อย่างเดียว */
    OPEN: ['OPEN_TAB', 'BILL_REQUESTED', 'WAITING_CASH', 'WAITING_PAYMENT', 'PAYMENT_TIMEOUT', 'PAYMENT_REVIEW', 'PAYMENT_FAILED'],

    bills() {
        return CFStore.all('orders').filter((o) => o.serviceMode === 'OPEN_TABLE' && this.OPEN.includes(o.status))
            .sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
    },
    bill(id) { return id ? CFStore.byId('orders', id) : null; },
    tableOf(o) {
        if (!o || !o.tableSessionId) return null;
        return ((CFStore.db && CFStore.db.diningTables) || []).find((t) => t.session && t.session.orderId === o.id) || null;
    },
    /** "โต๊ะ A1 · คุณสมชาย" · ไม่มีทั้งคู่ใช้เลขท้ายบิลเป็นคิว */
    labelOf(o) {
        const t = this.tableOf(o);
        const tb = t ? t.label : o.tableLabel;
        const parts = [];
        if (tb) parts.push(String(tb).startsWith('โต๊ะ') ? tb : 'โต๊ะ ' + tb);
        if (o.customerName) parts.push('คุณ ' + o.customerName);
        if (!parts.length) parts.push((o.diningOption === 'TAKE_AWAY' ? 'กลับบ้าน ' : 'บิล ') + String(o.orderNo).split('-').pop());
        return parts.join(' · ');
    },
    canNew() { return CFStore.mode === 'api' && !!(CFStore.settings() || {}).walkInOrder; },

    /* ══════════════════════════════════════════════════════
       ไปหน้าต่าง ๆ — ผ่าน history
       ══════════════════════════════════════════════════════ */
    go(view, id, replace) {
        const st = { rfw: view, id: id || null };
        if (replace) history.replaceState(st, ''); else history.pushState(st, '');
        this.show(view, id || null);
    },
    back() { history.back(); },
    /** วาดหน้าตาม state (เรียกจาก go และ popstate) */
    show(view, id) {
        this.leaveView();
        this.view = view;
        this.id = id;
        window.scrollTo(0, 0);
        if (view === 'new') this.showNew();
        else if (view === 'order') this.showOrder();
        else this.render();
    },
    /** ออกจากหน้าสั่ง: เก็บตะกร้าที่ยังไม่ส่งไว้ตามบิล */
    leaveView() {
        if (this.view === 'order' && this.panel && this.id) {
            const d = this.drafts.get(this.id);
            if (d) d.cart = this.panel.cart.slice();
        }
        this.panel = null;
        const ov = document.getElementById('wTp');
        if (ov) ov.remove();
        document.body.classList.remove('rf-tp');
    },

    main() { return document.getElementById('wMain'); },
    set(html) { this.main().innerHTML = html; if (window.refreshIcons) refreshIcons(); },

    render() {
        if (this.view === 'list') this.renderList();
        else if (this.view === 'bill') this.renderBill();
        else if (this.view === 'info') this.renderInfo();
        else if (this.view === 'assign') this.renderAssign();
    },

    /* ══════════════════════════════════════════════════════
       รายการบิล
       ══════════════════════════════════════════════════════ */
    /** การ์ดบิล · queue = ลำดับคิวรอโต๊ะ (1,2,3…) ตามเวลาที่เปิดบิล */
    card(o, queue) {
        const e = CFApp.esc;
        const mins = Math.max(0, Math.floor((Date.now() - new Date(o.createdAt).getTime()) / 60000));
        const waiting = (o.rounds || []).filter((r) => r.status !== 'REJECTED' && r.status !== 'PENDING'
            && Object.values(r.stations || {}).some((v) => v !== 'READY')).length;
        const away = o.diningOption === 'TAKE_AWAY';
        const seated = !!o.tableSessionId;
        const kind = away ? 'กลับบ้าน' : (seated ? 'ทานที่ร้าน' : 'ทานที่ร้าน · รอโต๊ะ');
        const open = o.status === 'OPEN_TAB';
        return `<div class="rf-w-card ${open ? '' : 'is-wait'} ${queue ? 'is-queue' : ''}" role="button" tabindex="0" data-id="${e(o.id)}"
                onclick="WaiterPage.go('bill', this.dataset.id)" onkeydown="if(event.key==='Enter')this.click()">
            <span class="rf-w-top">
                ${queue ? `<span class="rf-w-q" aria-label="คิวที่ ${queue}">${queue}</span>` : ''}
                <span class="rf-w-name">${e(this.labelOf(o))}</span>
            </span>
            <span class="rf-w-sub">${kind} · ${e(String(o.orderNo).split('-').pop())}</span>
            <span class="rf-w-sub">฿${CFApp.money(o.total)} · ${queue ? 'รอมา <b>' + mins + ' นาที</b>' : mins + ' นาที'}${waiting ? ' · รอครัว ' + waiting + ' รอบ' : ''}</span>
            ${open ? '' : `<span>${CFApp.statusChip(o.status)}</span>`}
            ${queue && open ? `<button type="button" class="btn btn-primary btn-sm rf-w-seat" data-id="${e(o.id)}"
                onclick="event.stopPropagation();WaiterPage.go('assign', this.dataset.id)"><i data-lucide="layout-grid" class="icon-sm"></i> ใส่โต๊ะ</button>` : ''}
        </div>`;
    },
    tables() { return ((CFStore.db && CFStore.db.diningTables) || []).filter((t) => t.active !== false); },
    table(id) { return this.tables().find((t) => t.id === id) || null; },
    nameOf(t) { const l = String(t.label || ''); return l.startsWith('โต๊ะ') ? l : 'โต๊ะ ' + l; },
    stateOf(t) {
        if (!t.session) return { key: 'free', label: 'ว่าง' };
        const o = CFStore.byId('orders', t.session.orderId);
        const st = o ? o.status : t.session.orderStatus;
        if (st === 'BILL_REQUESTED') return { key: 'bill', label: 'ขอเช็คบิล' };
        if (['WAITING_CASH', 'WAITING_PAYMENT', 'PAYMENT_TIMEOUT', 'PAYMENT_REVIEW', 'PAYMENT_FAILED'].includes(st)) return { key: 'bill', label: 'รอชำระ' };
        return { key: 'open', label: 'มีลูกค้า' };
    },

    renderList() {
        const on = this.canNew();
        const nBills = this.bills().length;
        const nQueue = this.billGroups().queue.length;
        this.set(`
            <div class="rf-w-bar">
                <h1>รับออเดอร์</h1>
                ${on ? `<button type="button" class="btn btn-primary rf-w-new" onclick="WaiterPage.startNew()"><i data-lucide="plus" class="icon-sm"></i> บิลใหม่</button>` : ''}
            </div>
            <div class="rf-tfilter rf-w-tabs" role="tablist">
                <button type="button" role="tab" data-t="floor" class="${this.tab === 'floor' ? 'on' : ''}" onclick="WaiterPage.setTab('floor')">ผังโต๊ะ</button>
                <button type="button" role="tab" data-t="bills" class="${this.tab === 'bills' ? 'on' : ''}" onclick="WaiterPage.setTab('bills')">บิล <b>${nBills}</b>${nQueue ? ` <b class="rf-w-qbadge">รอโต๊ะ ${nQueue}</b>` : ''}</button>
            </div>
            <div id="wTabBody"></div>`);
        this.renderTab();
    },
    setTab(t) { this.tab = t; this.renderList(); },
    renderTab() {
        if (this.tab === 'floor') this.renderFloor(); else this.renderBills();
    },

    /* ══════════════════════════════════════════════════════
       ผังโต๊ะ — หน้าตาเดียวกับหน้าโต๊ะของแคชเชียร์ · โต๊ะว่าง = เลือก → จำนวนคน → เปิดโต๊ะ · โต๊ะมีลูกค้า = เข้าบิล
       ══════════════════════════════════════════════════════ */
    renderFloor() {
        const host = document.getElementById('wTabBody');
        if (!host) return;
        const e = CFApp.esc;
        if (CFStore.mode !== 'api') { host.innerHTML = '<div class="ds-note">หน้านี้ใช้ได้เฉพาะเมื่อต่อเซิร์ฟเวอร์สาขา</div>'; return; }
        const list = this.tables();
        if (!list.length) { host.innerHTML = '<div class="rf-w-empty">ยังไม่มีโต๊ะ — ให้ผู้จัดการเพิ่มโต๊ะที่หน้าโต๊ะ</div>'; return; }
        const open = list.filter((t) => t.session).length;
        const cnt = { all: list.length, free: list.length - open, busy: open };
        const q = this.q.trim().toLowerCase();
        const shown = list.filter((t) => (this.filter === 'all' || (this.filter === 'free') === !t.session)
                                      && (!q || String(t.label).toLowerCase().includes(q)));
        if (this.selId && !shown.some((t) => t.id === this.selId)) this.selId = null;
        const zoneOf = (t) => t.zone || 'ทั่วไป';
        const allZones = [...new Set(list.map(zoneOf))];
        const zones = {};
        shown.forEach((t) => { (zones[zoneOf(t)] = zones[zoneOf(t)] || []).push(t); });
        const keep = document.getElementById('wSearch');
        const hadFocus = keep && document.activeElement === keep;
        host.innerHTML = `
            <div class="rf-tbar">
                <div class="rf-tfilter">${[['all', 'ทั้งหมด'], ['free', 'ว่าง'], ['busy', 'มีลูกค้า']].map(([k, l]) =>
                    `<button type="button" class="${this.filter === k ? 'on' : ''}" onclick="WaiterPage.setFilter('${k}')">${l} <b>${cnt[k]}</b></button>`).join('')}</div>
                <input class="sip-input rf-tsearch" id="wSearch" autocomplete="off" placeholder="ค้นหาชื่อโต๊ะ" aria-label="ค้นหาชื่อโต๊ะ"
                       value="${e(this.q)}" oninput="WaiterPage.setQuery(this.value)">
            </div>
            <section class="rf-floor">
                <header class="rf-floor-head"><h2>ผังโต๊ะ</h2>
                    <div class="rf-legend"><span class="is-free"><i></i>ว่าง</span><span class="is-open"><i></i>มีลูกค้า</span><span class="is-bill"><i></i>ขอเช็คบิล</span></div>
                </header>
                <div class="rf-floor-body">
                    ${shown.length ? Object.keys(zones).map((z) => `
                        ${allZones.length > 1 ? `<div class="rf-floor-zone">${e(z)}</div>` : ''}
                        <div class="rf-floor-grid">${zones[z].map((t) => this.tileHtml(t)).join('')}</div>`).join('')
                    : '<div class="rf-floor-empty">ไม่พบโต๊ะที่ตรงเงื่อนไข</div>'}
                </div>
                <footer class="rf-floor-bar" id="wFloorBar">${this.barHtml()}</footer>
            </section>`;
        if (hadFocus) { const s = document.getElementById('wSearch'); if (s) { s.focus(); s.setSelectionRange(s.value.length, s.value.length); } }
        if (window.refreshIcons) refreshIcons();
    },
    setFilter(f) { this.filter = f; this.renderFloor(); },
    setQuery(v) { this.q = v; this.renderFloor(); },

    tileHtml(t) {
        const e = CFApp.esc;
        const s = this.stateOf(t);
        const o = t.session ? CFStore.byId('orders', t.session.orderId) : null;
        const waiting = o ? (o.rounds || []).filter((r) => r.status !== 'REJECTED' && r.status !== 'PENDING'
            && Object.values(r.stations || {}).some((v) => v !== 'READY')).length : 0;
        const pending = o ? (o.rounds || []).filter((r) => r.status === 'PENDING').length : 0;
        const total = o ? o.total : (t.session ? t.session.total : 0);
        const mins = t.session ? Math.max(0, Math.floor((Date.now() - new Date(t.session.openedAt).getTime()) / 60000)) : 0;
        const ago = mins >= 60 ? Math.floor(mins / 60) + ' ชม. ' + (mins % 60) + ' นาที' : mins + ' นาที';
        const sel = this.selId === t.id;
        const seats = Math.min(8, Number(t.seats) || 0);
        const chairs = (n) => `<span class="rf-chairs" aria-hidden="true">${'<i></i>'.repeat(n)}</span>`;
        const info = t.session ? `฿${CFApp.money(total)} · ${ago}` : (t.seats ? `${t.seats} ที่นั่ง` : '');
        const bill = o ? 'บิล ' + String(o.orderNo).split('-').pop() : '';
        return `<button type="button" class="rf-tile is-${s.key}${sel ? ' is-sel' : ''}" data-id="${e(t.id)}" aria-pressed="${sel}"
                        aria-label="${e([this.nameOf(t), s.label, bill, info].filter(Boolean).join(' '))}"
                        onclick="WaiterPage.pick(this.dataset.id)">
            ${chairs(Math.ceil(seats / 2))}
            <span class="rf-top">
                <span class="rf-tile-name">${e(t.label)}</span>
                <span class="rf-tile-state">${s.label}</span>
                ${bill ? `<span class="rf-tile-bill">${e(bill)}</span>` : ''}
                ${info ? `<span class="rf-tile-sub">${info}</span>` : ''}
                ${pending ? `<span class="rf-tile-wait is-pending">ลูกค้าสั่ง · รอรับ ${pending} รอบ</span>` : waiting ? `<span class="rf-tile-wait">รอครัว ${waiting} รอบ</span>` : ''}
            </span>
            ${chairs(Math.floor(seats / 2))}
        </button>`;
    },
    barHtml() {
        const e = CFApp.esc;
        const t = this.selId ? this.table(this.selId) : null;
        if (!t) return '<span class="rf-floor-msg is-hint">แตะโต๊ะว่างเพื่อเปิดโต๊ะ · แตะโต๊ะที่มีลูกค้าเพื่อดูบิล</span>';
        const shift = !!CFStore.openShift();
        const menu = CFStore.all('products').some((p) => p.active);
        const why = !menu ? 'ยังไม่มีเมนู เชื่อมต่อส่วนกลางก่อน' : !shift ? 'ยังไม่เปิดรอบการขาย — ให้แคชเชียร์เปิดรอบ' : '';
        return `<span class="rf-floor-msg">${e(this.nameOf(t))} ว่าง${why ? ' · <b>' + why + '</b>' : ''}</span>
            <span class="rf-floor-guests">จำนวนคน
                <button type="button" aria-label="ลดจำนวนคน" onclick="WaiterPage.stepGuests(-1)">−</button>
                <b id="wGuests" aria-live="polite">${this.guests}</b>
                <button type="button" aria-label="เพิ่มจำนวนคน" onclick="WaiterPage.stepGuests(1)">+</button>
            </span>
            <button type="button" class="btn btn-primary" ${menu && shift && !this.opening ? '' : 'disabled'}
                    onclick="WaiterPage.openTable()">เปิดโต๊ะ พิมพ์สลิป QR</button>`;
    },
    /** โต๊ะว่าง = เลือกก่อนแล้วกดเปิดที่แถบล่าง · โต๊ะมีลูกค้า = เข้าบิลทันที */
    pick(id) {
        const t = this.table(id);
        if (!t) return;
        if (t.session) { this.selId = null; this.go('bill', t.session.orderId); return; }
        if (this.selId !== id) this.guests = t.seats || 2;
        this.selId = id;
        this.renderFloor();
    },
    stepGuests(d) {
        this.guests = Math.min(30, Math.max(1, this.guests + d));
        const el = document.getElementById('wGuests');
        if (el) el.textContent = this.guests;
    },
    async openTable() {
        const id = this.selId;
        if (!id || this.opening) return;
        this.opening = true;
        this.renderFloor();
        try {
            const out = await CFStore.cmd('post', '/api/tables/' + encodeURIComponent(id) + '/open', { guests: this.guests, channel: 'STAFF' });
            showToast(out.printed ? 'เปิดโต๊ะแล้ว · พิมพ์ใบ QR ให้ลูกค้าแล้ว'
                                  : 'เปิดโต๊ะแล้ว — ยังไม่ได้พิมพ์ใบ QR ให้แคชเชียร์พิมพ์ซ้ำที่หน้าโต๊ะ', 'success', 5000);
            this.selId = null;
            this.opening = false;
            // เปิดโต๊ะแล้วไปหน้าบิลของโต๊ะนั้น (ปุ่มย้อนกลับกลับมาผัง) แล้วเข้าสั่งอาหารต่อเลย
            this.go('bill', out.orderId);
            this.go('order', out.orderId);
            return;
        } catch (err) { showToast(err.message || 'เปิดโต๊ะไม่สำเร็จ', 'error', 4000); }
        this.opening = false;
        this.renderFloor();
    },

    /** แยกบิลเป็น 3 กลุ่ม: รอโต๊ะ (เรียงตามคิว) · ได้โต๊ะแล้ว · กลับบ้าน — บิลที่เรียกเก็บแล้วไปท้ายกลุ่ม */
    billGroups() {
        const byTime = (a, b) => ((a.status === 'OPEN_TAB' ? 0 : 1) - (b.status === 'OPEN_TAB' ? 0 : 1)) || (new Date(a.createdAt) - new Date(b.createdAt));
        const all = this.bills();
        return {
            queue: all.filter((o) => !o.tableSessionId && o.diningOption !== 'TAKE_AWAY').sort(byTime),
            seated: all.filter((o) => !!o.tableSessionId).sort(byTime),
            away: all.filter((o) => !o.tableSessionId && o.diningOption === 'TAKE_AWAY').sort(byTime),
        };
    },
    setSub(k) { this.sub = k; this.renderBills(); },
    renderBills() {
        const host = document.getElementById('wTabBody');
        if (!host) return;
        const g = this.billGroups();
        if (!this.sub) this.sub = g.queue.length || !g.seated.length ? 'queue' : 'seated';
        const sub = this.sub;
        const list = g[sub];
        const on = this.canNew();
        const btn = (k, l) => `<button type="button" class="${sub === k ? 'on' : ''}" onclick="WaiterPage.setSub('${k}')">${l} <b>${g[k].length}</b></button>`;
        const hint = { queue: 'ลูกค้าที่ยังรอโต๊ะ เรียงตามลำดับที่มาก่อน — ได้โต๊ะแล้วกด "ใส่โต๊ะ"',
                       seated: 'บิลของโต๊ะที่ลูกค้านั่งแล้ว', away: 'บิลกลับบ้าน — จ่ายเงินที่แคชเชียร์' }[sub];
        host.innerHTML = `
            ${on ? '' : `<div class="ds-note">${CFStore.mode === 'api'
                ? 'ร้านนี้ยังไม่เปิดใช้ "รับออเดอร์โดยยังไม่มีโต๊ะ" (ปุ่มบิลใหม่) — ให้ผู้จัดการเปิดที่ ตั้งค่า › โต๊ะและใบ QR · เปิดโต๊ะจากผังและสั่งเพิ่มได้ตามปกติ'
                : 'หน้านี้ใช้ได้เฉพาะเมื่อต่อเซิร์ฟเวอร์สาขา'}</div>`}
            <div class="rf-tfilter rf-w-sub-tabs" role="tablist">${btn('queue', 'รอโต๊ะ')}${btn('seated', 'ได้โต๊ะแล้ว')}${btn('away', 'กลับบ้าน')}</div>
            <div class="rf-muted rf-w-hint">${hint}</div>
            ${list.length ? `<div class="rf-w-grid">${list.map((o, i) => this.card(o, sub === 'queue' ? i + 1 : 0)).join('')}</div>`
                : `<div class="rf-w-empty">${{ queue: 'ไม่มีลูกค้ารอโต๊ะ', seated: 'ยังไม่มีบิลที่ได้โต๊ะ', away: 'ไม่มีบิลกลับบ้าน' }[sub]}</div>`}`;
        if (window.refreshIcons) refreshIcons();
    },

    /* ══════════════════════════════════════════════════════
       บิลใหม่
       ══════════════════════════════════════════════════════ */
    startNew() {
        if (!CFStore.openShift()) { showToast('ยังไม่เปิดรอบการขาย — ให้แคชเชียร์เปิดรอบก่อนรับออเดอร์', 'warning', 4000); return; }
        this.nw = { dining: 'DINE_IN', uuid: crypto.randomUUID(), busy: false };
        this.go('new');
    },
    showNew() {
        if (!this.nw) { this.go('list', null, true); return; }
        this.set(`
            <div class="rf-w-bar"><h1>บิลใหม่</h1>
                <button type="button" class="btn btn-outline" onclick="WaiterPage.back()"><i data-lucide="arrow-left" class="icon-sm"></i> กลับ</button></div>
            <div class="rf-w-panel">
                <div class="sip-field"><div class="ds-segbar" role="group" aria-label="รูปแบบการรับ">
                    <button type="button" class="ds-seg active" id="wkDine" onclick="WaiterPage.setDining('DINE_IN')">ทานที่ร้าน</button>
                    <button type="button" class="ds-seg" id="wkAway" onclick="WaiterPage.setDining('TAKE_AWAY')">กลับบ้าน</button></div></div>
                <div class="sip-field"><label class="sip-label" for="wkName">ชื่อลูกค้า (ถ้ามี)</label>
                    <input class="sip-input" id="wkName" maxlength="40" autocomplete="off" placeholder="เช่น พี่สมชาย"></div>
                <div class="sip-field" id="wkLabelBox"><label class="sip-label" for="wkLabel">เลขโต๊ะ/ป้าย (ถ้ามี)</label>
                    <input class="sip-input" id="wkLabel" maxlength="12" autocomplete="off" placeholder="เช่น 5"></div>
                <div class="ds-note" style="margin:0 0 16px">ยังไม่มีโต๊ะก็ได้ — จดรายการให้ลูกค้าก่อน ครัวเริ่มทำทันที · ได้โต๊ะแล้วค่อยกด "ใส่โต๊ะ" ที่บิล</div>
                <button type="button" class="btn btn-primary" style="width:100%;min-height:52px" id="wkGo" onclick="WaiterPage.submitNew()">
                    <i data-lucide="arrow-right" class="icon-sm"></i> เลือกเมนู</button>
            </div>`);
    },
    setDining(v) {
        if (!this.nw) return;
        this.nw.dining = v;
        document.getElementById('wkDine').classList.toggle('active', v === 'DINE_IN');
        document.getElementById('wkAway').classList.toggle('active', v === 'TAKE_AWAY');
        document.getElementById('wkLabelBox').style.display = v === 'DINE_IN' ? '' : 'none';
    },
    async submitNew() {
        const w = this.nw;
        if (!w || w.busy) return;
        w.busy = true;
        try {
            const out = await CFStore.cmd('post', '/api/orders/walk-in', {
                clientUuid: w.uuid, diningOption: w.dining,
                customerName: document.getElementById('wkName').value.trim(),
                tableLabel: w.dining === 'DINE_IN' ? document.getElementById('wkLabel').value.trim() : '',
            });
            this.nw = null;
            // หน้า "บิลใหม่" ถูกแทนด้วยหน้าบิล — กดย้อนกลับหลังสั่งแล้วได้บิลนี้ ไม่ใช่ฟอร์มเปล่า
            history.replaceState({ rfw: 'bill', id: out.orderId }, '');
            this.go('order', out.orderId);
        } catch (err) { showToast(err.message || 'เริ่มรับออเดอร์ไม่สำเร็จ', 'error', 5000); }
        w.busy = false;
    },

    /* ══════════════════════════════════════════════════════
       บิล
       ══════════════════════════════════════════════════════ */
    renderBill() {
        const o = this.bill(this.id);
        if (!o) { this.set('<div class="rf-loading" role="status"><i></i>กำลังโหลดบิล…</div>'); return; }
        if (!this.OPEN.includes(o.status)) {
            this.set(`<div class="rf-w-bar"><h1>${CFApp.esc(this.labelOf(o))}</h1></div>
                <div class="ds-note">บิลนี้ปิดไปแล้ว</div>
                <button type="button" class="btn btn-outline" onclick="WaiterPage.toList()">กลับรายการบิล</button>`);
            return;
        }
        const e = CFApp.esc;
        const items = CFOrders.items(o.id).filter((i) => i.itemStatus !== 'VOID');
        const stLabel = (v) => ({ QUEUED: 'รอทำ', PREPARING: 'กำลังทำ', READY: 'เสร็จ' }[v] || v);
        const away = o.diningOption === 'TAKE_AWAY';
        const t = this.tableOf(o);
        const editable = o.status === 'OPEN_TAB';
        const rounds = (o.rounds || []).filter((r) => r.status !== 'REJECTED');
        this.set(`
            <div class="rf-w-bar"><h1>${e(this.labelOf(o))}</h1>
                <button type="button" class="btn btn-outline" onclick="WaiterPage.back()"><i data-lucide="arrow-left" class="icon-sm"></i> กลับ</button></div>
            <div class="rf-w-panel">
                <div class="rf-w-info">
                    ${CFApp.statusChip(o.status)}
                    <span class="sip-chip ${away ? 'sip-chip-amber' : 'sip-chip-muted'}">${away ? 'กลับบ้าน' : 'ทานที่ร้าน'}</span>
                    ${t ? `<span class="sip-chip sip-chip-muted">โต๊ะ ${e(t.label)}</span>` : (o.tableLabel ? `<span class="sip-chip sip-chip-muted">ป้าย ${e(o.tableLabel)}</span>` : '')}
                    ${o.customerName ? `<span class="sip-chip sip-chip-muted">คุณ ${e(o.customerName)}</span>` : ''}
                    <span class="rf-muted">บิล ${e(o.orderNo)} · เปิด ${CFApp.time(o.createdAt)}</span>
                </div>
                ${!t && !away ? '<div class="rf-muted" style="margin-bottom:10px">ยังไม่มีโต๊ะ — ได้โต๊ะแล้วกด "ใส่โต๊ะ"</div>' : ''}
                ${rounds.length ? rounds.map((r) => {
                    const its = items.filter((i) => (i.roundNo || 1) === r.roundNo);
                    const pend = r.status === 'PENDING';
                    return `<div class="rf-round ${pend ? 'is-pending' : ''}">
                        <div class="rf-round-head"><b>รอบ ${r.roundNo}</b>
                            <span class="rf-muted">${e(CF_CHANNELS[r.channel] ? CF_CHANNELS[r.channel].label : r.channel)} · ${CFApp.time(r.createdAt)}</span>
                            ${pend ? '<span class="sip-chip sip-chip-amber">รอพนักงานรับ (แคชเชียร์/โต๊ะ)</span>' : ''}
                            <span class="rf-round-st">${Object.keys(r.stations || {}).map((s) =>
                                `<span class="sip-chip ${r.stations[s] === 'READY' ? 'sip-chip-success' : 'sip-chip-progress'}">${e(CFApp.stationLabel(s))}: ${stLabel(r.stations[s])}</span>`).join('')}</span></div>
                        ${its.map((i) => {
                            // ยกเลิกได้เฉพาะรายการที่ครัวยังไม่เริ่มทำ (เซิร์ฟเวอร์ตรวจซ้ำ)
                            const can = editable && !pend && CFAuth.can('ORDER_VOID') && (r.stations || {})[i.station] === 'QUEUED';
                            return `<div class="rf-round-line"><span>${i.qty} × ${e(i.nameSnapshot)}
                            ${(i.mods || []).length ? `<small>${e(i.mods.map((m) => m.shortLabel || m.label).join(' · '))}</small>` : ''}</span>
                            <span class="rf-line-end">฿${CFApp.money(i.unitPrice * i.qty)}${can ? `<button type="button" class="btn btn-ghost btn-sm rf-void-btn" aria-label="ยกเลิกรายการนี้"
                                onclick="WaiterPage.voidItem('${e(i.id)}')"><i data-lucide="x" class="icon-sm"></i></button>` : ''}</span></div>`;
                        }).join('')}
                    </div>`;
                }).join('') : '<div class="ds-note">ยังไม่มีรายการ — กด "สั่งเพิ่ม"</div>'}
                <div class="rf-tab-total"><span>รวมทั้งบิล</span><b>฿${CFApp.money(o.total)}</b></div>
                ${editable ? `<div class="rf-w-actions">
                    <button type="button" class="btn btn-primary" onclick="WaiterPage.go('order', WaiterPage.id)"><i data-lucide="plus" class="icon-sm"></i> สั่งเพิ่ม</button>
                    ${t ? '' : `<button type="button" class="btn btn-outline" onclick="WaiterPage.go('assign', WaiterPage.id)"><i data-lucide="layout-grid" class="icon-sm"></i> ใส่โต๊ะ</button>`}
                    <button type="button" class="btn btn-outline" onclick="WaiterPage.go('info', WaiterPage.id)"><i data-lucide="pencil" class="icon-sm"></i> ชื่อ${t ? '' : '/ป้าย'}</button>
                </div>
                <div class="rf-muted" style="margin-top:10px">จ่ายเงินที่แคชเชียร์ — ลูกค้าบอกชื่อหรือเลขบิลได้</div>`
                : '<div class="ds-note" style="margin-top:12px">เรียกเก็บเงินแล้ว — สั่งเพิ่มไม่ได้ · จ่ายเงินที่แคชเชียร์</div>'}
            </div>`);
    },
    toList() { this.go('list', null, true); },

    /** ยกเลิกรายการที่ครัวยังไม่เริ่มทำ — ต้องมีเหตุผล */
    async voidItem(itemId) {
        const it = CFOrders.items(this.id).find((x) => x.id === itemId);
        if (!it) return;
        const reason = await RFDialog.reason({
            title: `ยกเลิก ${it.qty} × ${it.nameSnapshot}?`,
            message: 'ยอดบิลลดลง ฿' + CFApp.money(it.unitPrice * it.qty) + ' · ครัวจะไม่เห็นรายการนี้',
            chips: ['ลูกค้าเปลี่ยนใจ', 'สั่งผิด', 'ของหมด'], confirmText: 'ยกเลิกรายการนี้',
        });
        if (!reason) return;
        try {
            await CFStore.cmd('post', `/api/orders/${encodeURIComponent(this.id)}/items/${encodeURIComponent(itemId)}/void`, { reason });
            showToast('ยกเลิกรายการแล้ว', 'success');
            this.render();
        } catch (err) { showToast(err.message || 'ยกเลิกรายการไม่สำเร็จ', 'error', 5000); }
    },

    /* ══════════════════════════════════════════════════════
       แก้ชื่อ / ป้าย
       ══════════════════════════════════════════════════════ */
    renderInfo() {
        const o = this.bill(this.id);
        if (!o) { this.set('<div class="rf-loading" role="status"><i></i>กำลังโหลดบิล…</div>'); return; }
        const e = CFApp.esc;
        const seated = !!o.tableSessionId;
        this.infoDine = o.diningOption;
        this.set(`
            <div class="rf-w-bar"><h1>แก้ไขบิล</h1>
                <button type="button" class="btn btn-outline" onclick="WaiterPage.back()"><i data-lucide="arrow-left" class="icon-sm"></i> กลับ</button></div>
            <div class="rf-w-panel">
                <div class="sip-field"><label class="sip-label" for="iName">ชื่อลูกค้า (ถ้ามี)</label>
                    <input class="sip-input" id="iName" maxlength="40" autocomplete="off" value="${e(o.customerName || '')}" placeholder="เช่น พี่สมชาย"></div>
                ${seated ? '' : `
                <div class="sip-field"><div class="ds-segbar" role="group" aria-label="รูปแบบการรับ">
                    <button type="button" class="ds-seg ${o.diningOption !== 'TAKE_AWAY' ? 'active' : ''}" id="iDine" onclick="WaiterPage.setInfoDine('DINE_IN')">ทานที่ร้าน</button>
                    <button type="button" class="ds-seg ${o.diningOption === 'TAKE_AWAY' ? 'active' : ''}" id="iAway" onclick="WaiterPage.setInfoDine('TAKE_AWAY')">กลับบ้าน</button></div></div>
                <div class="sip-field" id="iLabelBox" ${o.diningOption === 'TAKE_AWAY' ? 'style="display:none"' : ''}><label class="sip-label" for="iLabel">เลขโต๊ะ/ป้าย (ถ้ามี)</label>
                    <input class="sip-input" id="iLabel" maxlength="12" autocomplete="off" value="${e(o.tableLabel || '')}"></div>`}
                <button type="button" class="btn btn-primary" style="width:100%;min-height:52px" onclick="WaiterPage.saveInfo()"><i data-lucide="save" class="icon-sm"></i> บันทึก</button>
            </div>`);
    },
    setInfoDine(v) {
        this.infoDine = v;
        document.getElementById('iDine').classList.toggle('active', v === 'DINE_IN');
        document.getElementById('iAway').classList.toggle('active', v === 'TAKE_AWAY');
        document.getElementById('iLabelBox').style.display = v === 'DINE_IN' ? '' : 'none';
    },
    async saveInfo() {
        const o = this.bill(this.id);
        if (!o || this.busy) return;
        const body = { customerName: document.getElementById('iName').value.trim() };
        if (!o.tableSessionId) {
            body.diningOption = this.infoDine;
            body.tableLabel = this.infoDine === 'DINE_IN' ? document.getElementById('iLabel').value.trim() : '';
        }
        this.busy = true;
        try {
            await CFStore.cmd('patch', '/api/orders/' + encodeURIComponent(o.id) + '/tab-info', body);
            showToast('บันทึกแล้ว', 'success');
            this.back();
        } catch (err) { showToast(err.message || 'บันทึกไม่สำเร็จ', 'error', 5000); }
        this.busy = false;
    },

    /* ══════════════════════════════════════════════════════
       ใส่โต๊ะ — ผูกบิลที่สั่งไปแล้วเข้ากับโต๊ะว่าง
       ══════════════════════════════════════════════════════ */
    renderAssign() {
        const o = this.bill(this.id);
        if (!o) { this.set('<div class="rf-loading" role="status"><i></i>กำลังโหลดบิล…</div>'); return; }
        const e = CFApp.esc;
        const free = ((CFStore.db && CFStore.db.diningTables) || []).filter((x) => x.active !== false && !x.session);
        this.set(`
            <div class="rf-w-bar"><h1>ใส่โต๊ะ</h1>
                <button type="button" class="btn btn-outline" onclick="WaiterPage.back()"><i data-lucide="arrow-left" class="icon-sm"></i> กลับ</button></div>
            <div class="rf-w-panel">
                ${free.length
                    ? `<div class="ds-note" style="margin:0">${e(this.labelOf(o))} ได้นั่งโต๊ะไหน — รายการที่สั่งไปแล้วตามไปด้วย ใบ QR ของมื้อนี้จะพิมพ์ตอนนี้</div>
                       <div class="rf-w-tables">${free.map((x) => `<button type="button" class="btn btn-outline" data-id="${e(x.id)}"
                            onclick="WaiterPage.assignTo(this.dataset.id)"><b>${e(x.label)}</b><small>${e(x.zone || '')}</small></button>`).join('')}</div>`
                    : '<div class="ds-note" style="margin:0">ไม่มีโต๊ะว่าง — รอลูกค้าสักครู่ แล้วค่อยใส่โต๊ะ</div>'}
            </div>`);
    },
    async assignTo(tableId) {
        const o = this.bill(this.id);
        if (!o || this.busy) return;
        this.busy = true;
        try {
            const out = await CFStore.cmd('post', '/api/orders/' + encodeURIComponent(o.id) + '/assign-table', { tableId });
            showToast(out.printed ? `ใส่โต๊ะ ${out.tableLabel} แล้ว · พิมพ์ใบ QR แล้ว` : `ใส่โต๊ะ ${out.tableLabel} แล้ว`, 'success', 5000);
            this.back();
        } catch (err) { showToast(err.message || 'ใส่โต๊ะไม่สำเร็จ', 'error', 5000); }
        this.busy = false;
    },

    /* ══════════════════════════════════════════════════════
       สั่งเพิ่ม (แผงสั่งอาหารตัวเดียวกับ POS/โต๊ะ)
       ══════════════════════════════════════════════════════ */
    showOrder() {
        const o = this.bill(this.id);
        if (!o) { this.set('<div class="rf-loading" role="status"><i></i>กำลังโหลดบิล…</div>'); return; }
        const orderId = o.id;
        // หน้าตาเหมือนหน้าที่ลูกค้าสแกน QR สั่ง (table.html): หัวสีร้าน + ทุกหมวดต่อกัน + แถบตะกร้าล่าง — เต็มจอทับผัง
        const s = CFStore.settings() || {};
        this.set('');
        document.body.classList.add('rf-tp');
        const ov = document.createElement('div');
        ov.id = 'wTp'; ov.className = 'rf-tp-overlay';
        ov.innerHTML = `<header class="rf-tp-head">
                <img class="rf-tp-logo" src="${CFApp.esc(s.brandLogo || 'img/brand/logo.png')}" alt="" onerror="this.style.display='none'">
                <div class="rf-tp-title"><b>สั่งเพิ่ม · <span id="wOrderName">${CFApp.esc(this.labelOf(o))}</span></b>
                    <span>บิล ${CFApp.esc(o.orderNo)}</span></div>
                <button type="button" class="rf-tp-bill" onclick="WaiterPage.back()">กลับ</button>
            </header>
            <div class="rf-tp-main" id="wOrderHost"></div>`;
        document.body.appendChild(ov);
        const host = document.getElementById('wOrderHost');
        const draft = this.drafts.get(orderId) || { cart: [], uuid: null };
        this.drafts.set(orderId, draft);
        this.panel = RFOrderPanel.create({
            host,
            data: () => CFStore.db,
            submitLabel: 'ส่งเข้าครัว',
            rich: true,
            cartMode: 'bar',
            allTab: true,
            onSubmit: async (cart, total) => {
                draft.uuid = draft.uuid || crypto.randomUUID();
                const out = await CFStore.cmd('post', '/api/orders/' + encodeURIComponent(orderId) + '/rounds', {
                    clientUuid: draft.uuid, channel: 'STAFF', expectTotal: total,
                    cart: cart.map((l) => ({ productId: l.productId, serveType: l.serveType, qty: l.qty,
                        mods: l.mods.map((m) => ({ optionId: m.optionId })) })),
                });
                this.drafts.delete(orderId);
                showToast(`ส่งรอบ ${out.roundNo} เข้าครัวแล้ว`, 'success');
                // กดกลับไปก่อนคำตอบมา — ไม่ดึงพนักงานออกจากหน้าที่ดูอยู่
                if (this.view === 'order' && this.id === orderId) { this.panel = null; this.back(); }
                return true;
            },
        });
        if (draft.cart.length) this.panel.restore(draft.cart); else this.panel.render();
        if (window.refreshIcons) refreshIcons();
    },

    /** ข้อมูลเปลี่ยนจากเครื่องอื่น (SSE) */
    sync() {
        const o = this.bill(this.id);
        if (this.view === 'list') {
            this.renderTab();                                   // ไม่วาดทั้งหน้าใหม่ — ช่องค้นหาไม่เสียโฟกัส
            const bt = document.querySelector('.rf-w-tabs [data-t=bills]');
            if (bt) {
                const q = this.billGroups().queue.length;
                bt.innerHTML = 'บิล <b>' + this.bills().length + '</b>' + (q ? ' <b class="rf-w-qbadge">รอโต๊ะ ' + q + '</b>' : '');
            }
            return;
        }
        if (this.view === 'bill' || this.view === 'assign') { this.render(); return; }
        if (this.view === 'order') {
            if (o && o.status !== 'OPEN_TAB') {
                showToast('บิลนี้เรียกเก็บเงินหรือปิดไปแล้ว — สั่งเพิ่มไม่ได้', 'warning', 5000);
                this.back();
                return;
            }
            const nm = document.getElementById('wOrderName');
            if (o && nm) nm.textContent = this.labelOf(o);
            if (this.panel && !document.querySelector('.rf-op-sheet')) this.panel.render();
        }
        // new / info: ไม่วาดทับระหว่างพิมพ์
    },

    boot() {
        CFApp.boot({ page: 'waiter' });
        window.addEventListener('popstate', (ev) => {
            const st = ev.state;
            if (st && st.rfw) this.show(st.rfw, st.id);
            else this.show('list', null);
        });
        history.replaceState({ rfw: 'list', id: null }, '');
        this.show('list', null);
        CFStore.subscribe(() => this.sync());
        setInterval(() => { if (this.view === 'list') this.renderTab(); }, 60000);   // นาทีที่ผ่านไปบนการ์ด
    },
};

window.WaiterPage = WaiterPage;
CFBoot.ready(() => WaiterPage.boot());
