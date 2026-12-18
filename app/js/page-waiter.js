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
    card(o) {
        const e = CFApp.esc;
        const mins = Math.max(0, Math.floor((Date.now() - new Date(o.createdAt).getTime()) / 60000));
        const waiting = (o.rounds || []).filter((r) => r.status !== 'REJECTED' && r.status !== 'PENDING'
            && Object.values(r.stations || {}).some((v) => v !== 'READY')).length;
        const away = o.diningOption === 'TAKE_AWAY';
        const seated = !!o.tableSessionId;
        const kind = away ? 'กลับบ้าน' : (seated ? 'ทานที่ร้าน' : 'ทานที่ร้าน · ยังไม่มีโต๊ะ');
        return `<button type="button" class="rf-w-card ${o.status === 'OPEN_TAB' ? '' : 'is-wait'}" data-id="${e(o.id)}" onclick="WaiterPage.go('bill', this.dataset.id)">
            <span class="rf-w-name">${e(this.labelOf(o))}</span>
            <span class="rf-w-sub">${kind} · ${e(String(o.orderNo).split('-').pop())}</span>
            <span class="rf-w-sub">฿${CFApp.money(o.total)} · ${mins} นาที${waiting ? ' · รอครัว ' + waiting + ' รอบ' : ''}</span>
            ${o.status !== 'OPEN_TAB' ? `<span>${CFApp.statusChip(o.status)}</span>` : ''}
        </button>`;
    },
    renderList() {
        const all = this.bills();
        const open = all.filter((o) => o.status === 'OPEN_TAB');
        const noTable = open.filter((o) => !o.tableSessionId);
        const seated = open.filter((o) => o.tableSessionId);
        const wait = all.filter((o) => o.status !== 'OPEN_TAB');
        const sec = (title, list) => list.length
            ? `<div class="rf-w-sec">${title} · ${list.length}</div><div class="rf-w-grid">${list.map((o) => this.card(o)).join('')}</div>` : '';
        const on = this.canNew();
        this.set(`
            <div class="rf-w-bar">
                <h1>รับออเดอร์</h1>
                ${on ? `<button type="button" class="btn btn-primary rf-w-new" onclick="WaiterPage.startNew()"><i data-lucide="plus" class="icon-sm"></i> บิลใหม่</button>` : ''}
            </div>
            ${on ? '' : `<div class="ds-note">${CFStore.mode === 'api'
                ? 'ร้านนี้ยังไม่เปิดใช้ "รับออเดอร์โดยยังไม่มีโต๊ะ" — ให้ผู้จัดการเปิดที่ ตั้งค่า › โต๊ะและใบ QR · ยังสั่งเพิ่มบิลที่มีโต๊ะอยู่ได้'
                : 'หน้านี้ใช้ได้เฉพาะเมื่อต่อเซิร์ฟเวอร์สาขา'}</div>`}
            ${sec('ยังไม่มีโต๊ะ', noTable)}
            ${sec('มีโต๊ะแล้ว', seated)}
            ${sec('เรียกเก็บเงินแล้ว · รอจ่ายที่แคชเชียร์', wait)}
            ${all.length ? '' : '<div class="rf-w-empty">ยังไม่มีบิลที่เปิดอยู่</div>'}`);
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
                        ${its.map((i) => `<div class="rf-round-line"><span>${i.qty} × ${e(i.nameSnapshot)}
                            ${(i.mods || []).length ? `<small>${e(i.mods.map((m) => m.shortLabel || m.label).join(' · '))}</small>` : ''}</span>
                            <span>฿${CFApp.money(i.unitPrice * i.qty)}</span></div>`).join('')}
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
        this.set(`
            <div class="rf-w-bar"><div><h1>สั่งเพิ่ม · <span id="wOrderName">${CFApp.esc(this.labelOf(o))}</span></h1>
                <div class="rf-muted">บิล ${CFApp.esc(o.orderNo)}</div></div>
                <button type="button" class="btn btn-outline" onclick="WaiterPage.back()"><i data-lucide="arrow-left" class="icon-sm"></i> กลับ</button></div>
            <div id="wOrderHost" class="rf-pos-host"></div>`);
        const host = document.getElementById('wOrderHost');
        const draft = this.drafts.get(orderId) || { cart: [], uuid: null };
        this.drafts.set(orderId, draft);
        this.panel = RFOrderPanel.create({
            host,
            data: () => CFStore.db,
            submitLabel: 'ส่งเข้าครัว',
            rich: true,
            cartMode: 'bar',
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
        if (this.view === 'list' || this.view === 'bill' || this.view === 'assign') { this.render(); return; }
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
        setInterval(() => { if (this.view === 'list') this.renderList(); }, 60000);   // นาทีที่ผ่านไปบนการ์ด
    },
};

window.WaiterPage = WaiterPage;
CFBoot.ready(() => WaiterPage.boot());
