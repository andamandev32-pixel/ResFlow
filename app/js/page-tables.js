/**
 * ResFlow — หน้าโต๊ะ (P2)
 * ------------------------------------------------------------
 * ผังโต๊ะของสาขา · แตะโต๊ะเพื่อ เปิดโต๊ะ / ดูรอบที่สั่ง / สั่งเพิ่ม / พิมพ์ QR ของมื้อ /
 * เรียกเก็บเงิน / รับเงินสด
 * ข้อมูลโต๊ะมาจาก bootstrap (diningTables) — SSE ทำให้หน้ารีเฟรชเองเมื่อมีคนสั่งหรือจ่าย
 * ใช้ได้เฉพาะโหมด api (โหมดเดโมบนเบราว์เซอร์ไม่มีโต๊ะ)
 */
const TablesPage = {
    openId: null,          // โต๊ะที่เปิด drawer อยู่
    view: 'detail',        // detail | order | cash | edit
    panel: null,
    filter: 'all',         // all | free | busy
    q: '',
    roundUuid: null,       // ผูกกับ "การกดส่ง" ครั้งนี้ — ส่งซ้ำตอนเน็ตสะดุดได้รอบเดิม

    tables() { return (CFStore.db && CFStore.db.diningTables) || []; },
    table(id) { return this.tables().find((t) => t.id === id) || null; },

    /* ══════════════════════════════════════════════════════
       ผังโต๊ะ
       ══════════════════════════════════════════════════════ */
    render() {
        const e = CFApp.esc;
        const body = document.getElementById('tablesBody');
        if (CFStore.mode !== 'api') {
            body.innerHTML = `<div class="ds-empty-state">
                <div class="ds-empty-state-icon"><i data-lucide="server"></i></div>
                <div class="ds-empty-state-title">หน้าโต๊ะต้องต่อเครื่องแม่ข่ายของสาขา</div>
                <div class="ds-empty-state-desc">โหมดเดโมบนเบราว์เซอร์ไม่มีข้อมูลโต๊ะ</div></div>`;
            refreshIcons();
            return;
        }

        const list = this.tables().filter((t) => t.active !== false);
        const open = list.filter((t) => t.session).length;

        if (!list.length) {
            body.innerHTML = `<div class="ds-empty-state">
                <div class="ds-empty-state-icon"><i data-lucide="layout-grid"></i></div>
                <div class="ds-empty-state-title">ยังไม่มีโต๊ะ</div>
                <div class="ds-empty-state-desc">ผู้จัดการกด "เพิ่มโต๊ะ" เพื่อสร้างผังโต๊ะของสาขา</div></div>`;
            refreshIcons();
            return;
        }

        // แถบกรอง: ตัวเลขนับจากโต๊ะทั้งหมด · ผลลัพธ์กรองตามปุ่ม + คำค้น
        const cnt = { all: list.length, free: list.length - open, busy: open };
        document.querySelectorAll('#tFilter button').forEach((b) => {
            b.classList.toggle('on', b.dataset.f === this.filter);
            b.querySelector('b').textContent = cnt[b.dataset.f];
        });
        const q = this.q.trim().toLowerCase();
        const shown = list.filter((t) => (this.filter === 'all' || (this.filter === 'free') === !t.session)
                                      && (!q || String(t.label).toLowerCase().includes(q)));
        if (!shown.length) {
            body.innerHTML = '<div class="ds-empty-state"><div class="ds-empty-state-title">ไม่พบโต๊ะที่ตรงเงื่อนไข</div></div>';
            refreshIcons();
            return;
        }
        const zones = {};
        shown.forEach((t) => { (zones[t.zone || 'ทั่วไป'] = zones[t.zone || 'ทั่วไป'] || []).push(t); });
        const names = Object.keys(zones);
        body.innerHTML = names.map((z) => `
            ${names.length > 1 || z !== 'ทั่วไป' ? `<div class="ds-section-label">${e(z)}</div>` : ''}
            <div class="rf-tables">${zones[z].map((t) => this.tileHtml(t)).join('')}</div>`).join('');
        refreshIcons();
        if (this.openId && this.view === 'detail') this.refreshDrawer();
    },

    setFilter(f) { this.filter = f; this.render(); },
    setQuery(v) { this.q = v; this.render(); },

    /** สถานะโต๊ะ → คำ + ไอคอน + สี (ห้ามใช้สีอย่างเดียว) */
    stateOf(t) {
        if (!t.session) return { key: 'free', label: 'ว่าง', icon: 'circle' };
        const o = CFStore.byId('orders', t.session.orderId);
        const st = o ? o.status : t.session.orderStatus;
        if (st === 'BILL_REQUESTED') return { key: 'bill', label: 'เรียกเก็บเงิน', icon: 'receipt' };
        if (['WAITING_CASH', 'WAITING_PAYMENT', 'PAYMENT_TIMEOUT', 'PAYMENT_REVIEW', 'PAYMENT_FAILED'].includes(st)) {
            return { key: 'pay', label: 'รอชำระ', icon: 'banknote' };
        }
        return { key: 'open', label: 'เปิดอยู่', icon: 'utensils' };
    },

    tileHtml(t) {
        const e = CFApp.esc;
        const s = this.stateOf(t);
        const o = t.session ? CFStore.byId('orders', t.session.orderId) : null;
        const waiting = o ? (o.rounds || []).filter((r) => Object.values(r.stations || {}).some((v) => v !== 'READY')).length : 0;
        const total = o ? o.total : (t.session ? t.session.total : 0);
        const mins = t.session ? Math.max(0, Math.floor((Date.now() - new Date(t.session.openedAt).getTime()) / 60000)) : 0;
        const ago = mins >= 60 ? Math.floor(mins / 60) + ' ชม. ' + (mins % 60) + ' นาที' : mins + ' นาที';
        // โต๊ะว่างโชว์แค่ชื่อ + จำนวนที่นั่ง · โต๊ะเปิดโชว์ยอด + สถานะ + เวลา · "รอครัว" ขึ้นเมื่อมีเท่านั้น
        return `<button type="button" class="rf-table is-${s.key}" onclick="TablesPage.open('${e(t.id)}')">
            <span class="rf-table-head">
                <span class="rf-table-label">${e(t.label)}</span>
                ${t.session ? `<span class="rf-table-amt">฿${CFApp.money(total)}</span>`
                            : (t.seats ? `<span class="rf-table-seats"><i data-lucide="armchair" class="icon-sm"></i>${t.seats}</span>` : '')}
            </span>
            <span class="rf-table-row">
                <span class="rf-table-state"><i></i>${s.label}</span>
                ${t.session ? `<span class="rf-table-seats">${ago}</span>`
                            : '<span class="rf-table-cta" title="เปิดโต๊ะ" aria-label="เปิดโต๊ะ"><i data-lucide="plus"></i></span>'}
            </span>
            ${waiting ? `<span class="rf-table-meta is-sub"><b class="rf-table-wait">รอครัว ${waiting} รอบ</b></span>` : ''}
        </button>`;
    },

    /* ══════════════════════════════════════════════════════
       DRAWER ของโต๊ะ
       ══════════════════════════════════════════════════════ */
    open(id) {
        CFApp.closeDrawers();
        this.openId = id;
        this.view = 'detail';
        const t = this.table(id);
        Drawer.open({
            title: 'โต๊ะ ' + CFApp.esc(t ? t.label : ''),
            width: '720px',
            contentHtml: this.detailHtml(),
            footerHtml: this.footerHtml(),
            onOpen: () => { refreshIcons(); CFApp.applyRoleGate(); },
            onClose: () => { this.openId = null; this.panel = null; },
        });
    },

    refreshDrawer() {
        if (!this.openId || this.view !== 'detail') return;
        Drawer.setContent(this.detailHtml());
        Drawer.setFooter(this.footerHtml());
        refreshIcons();
        CFApp.applyRoleGate();
    },

    detailHtml() {
        const e = CFApp.esc;
        const t = this.table(this.openId);
        if (!t) return '<div class="ds-note">ไม่พบโต๊ะ</div>';
        if (!t.session) {
            return `
                ${CFStore.openShift()
                    ? '<div class="ds-note" style="margin-bottom:12px">โต๊ะว่าง — เปิดโต๊ะเพื่อเริ่มบิลใหม่ ลูกค้าสั่งได้หลายรอบแล้วจ่ายตอนปิด</div>'
                    : '<div class="ds-block" style="margin-bottom:12px">ยังไม่เปิดรอบการขาย — เปิดโต๊ะไม่ได้ ต้องเปิดรอบก่อน</div>'}
                <div class="sip-field">
                    <label class="sip-label" for="tGuests">จำนวนลูกค้า</label>
                    <input class="sip-input" id="tGuests" type="number" min="1" max="30" value="${t.seats || 2}">
                </div>`;
        }
        const o = CFStore.byId('orders', t.session.orderId);
        if (!o) return '<div class="ds-note">กำลังโหลดบิล…</div>';
        const items = CFOrders.items(o.id).filter((i) => i.itemStatus !== 'VOID');
        const rounds = (o.rounds || []);
        const stLabel = (v) => ({ QUEUED: 'รอทำ', PREPARING: 'กำลังทำ', READY: 'เสร็จ' }[v] || v);

        return `
            <div class="rf-tab-head">
                <div>${CFApp.statusChip(o.status)} <span class="rf-muted">บิล ${e(o.orderNo)}</span></div>
                <div class="rf-muted">เปิด ${CFApp.time(t.session.openedAt)}${t.session.guests ? ' · ' + t.session.guests + ' คน' : ''}</div>
            </div>
            ${rounds.length ? rounds.map((r) => {
                const its = items.filter((i) => (i.roundNo || 1) === r.roundNo);
                return `<div class="rf-round">
                    <div class="rf-round-head">
                        <b>รอบ ${r.roundNo}</b>
                        <span class="rf-muted">${e(CF_CHANNELS[r.channel] ? CF_CHANNELS[r.channel].label : r.channel)} · ${CFApp.time(r.createdAt)}</span>
                        <span class="rf-round-st">${Object.keys(r.stations || {}).map((s) =>
                            `<span class="sip-chip ${r.stations[s] === 'READY' ? 'sip-chip-success' : 'sip-chip-progress'}">
                                ${e(CFApp.stationLabel(s))}: ${stLabel(r.stations[s])}</span>`).join('')}</span>
                    </div>
                    ${its.map((i) => `<div class="rf-round-line">
                        <span>${i.qty} × ${e(i.nameSnapshot)}
                            ${(i.mods || []).length ? `<small>${e(i.mods.map((m) => m.shortLabel || m.label).join(' · '))}</small>` : ''}</span>
                        <span>฿${CFApp.money(i.unitPrice * i.qty)}</span></div>`).join('')}
                </div>`;
            }).join('') : '<div class="ds-note">ยังไม่มีรายการ — กด "สั่งเพิ่ม" หรือให้ลูกค้าสั่งจากแท็บเล็ต/QR บนโต๊ะ</div>'}
            <div class="rf-tab-total"><span>รวมทั้งบิล</span><b>฿${CFApp.money(o.total)}</b></div>`;
    },

    footerHtml() {
        const t = this.table(this.openId);
        if (!t) return '';
        if (!t.session) {
            return `<button class="btn btn-outline" onclick="Drawer.close()">ปิด</button>
                <button class="btn btn-primary" ${CFStore.openShift() ? '' : 'disabled title="ยังไม่เปิดรอบการขาย"'} onclick="TablesPage.openTable()">
                    <i data-lucide="utensils" class="icon-sm"></i> เปิดโต๊ะ</button>`;
        }
        const o = CFStore.byId('orders', t.session.orderId);
        if (!o) return '';
        const hasItems = CFOrders.items(o.id).some((i) => i.itemStatus !== 'VOID');
        const B = (cls, fn, icon, label, gate) =>
            `<button class="btn ${cls}" ${gate ? `data-role-gate="${gate}"` : ''} onclick="TablesPage.${fn}">
                <i data-lucide="${icon}" class="icon-sm"></i> ${label}</button>`;
        const out = [];
        if (o.status === 'OPEN_TAB') {
            out.push(hasItems ? B('btn-outline', "cancel('VOIDED')", 'x', 'ยกเลิกบิล', 'ADMIN MANAGER')
                              : B('btn-outline', "cancel('CANCELLED')", 'x', 'ยกเลิกโต๊ะ'));
            out.push(B('btn-outline', 'reprintQr()', 'printer', 'พิมพ์ใบ QR'));
            out.push(B('btn-outline', 'printQr()', 'qr-code', 'แสดง QR'));
            if (hasItems) out.push(B('btn-outline', "go('BILL_REQUESTED')", 'receipt', 'เรียกเก็บเงิน'));
            out.push(B('btn-primary', 'showOrder()', 'plus', 'สั่งเพิ่ม'));
        } else if (o.status === 'BILL_REQUESTED' || o.status === 'WAITING_CASH') {
            out.push(o.status === 'BILL_REQUESTED'
                ? B('btn-outline', "go('OPEN_TAB')", 'rotate-ccw', 'กลับไปสั่งเพิ่ม')
                : B('btn-outline', "go('BILL_REQUESTED')", 'rotate-ccw', 'ย้อนกลับ'));
            if (o.status === 'BILL_REQUESTED') out.push(B('btn-outline', 'reprintQr()', 'printer', 'พิมพ์ใบ QR'));
            const pm = (this.pm && this.pm.methods) || {};
            if (pm.beamQr) out.push(B('btn-outline', "payBeam('QR')", 'qr-code', 'QR (Beam)'));
            if (pm.boltCard && RFPay.boltDevices().length) out.push(B('btn-outline', "payBeam('TERMINAL')", 'credit-card', 'บัตร (Bolt)'));
            out.push(B('btn-primary', 'showCash()', 'banknote', 'รับเงินสด'));
        } else {
            out.push('<div class="ds-note" style="margin:0">บิลนี้อยู่ระหว่างชำระที่แคชเชียร์</div>');
        }
        return out.join('');
    },

    /* ── การกระทำ ── */
    async openTable() {
        const g = parseInt(document.getElementById('tGuests').value, 10) || null;
        try {
            const out = await CFStore.cmd('post', '/api/tables/' + encodeURIComponent(this.openId) + '/open', { guests: g, channel: 'STAFF' });
            showToast(out.printed ? 'เปิดโต๊ะแล้ว · พิมพ์ใบ QR ให้ลูกค้าแล้ว'
                                  : 'เปิดโต๊ะแล้ว — ยังไม่ได้พิมพ์ใบ QR กด "พิมพ์ใบ QR" เพื่อแจกลูกค้า', 'success', 5000);
            this.refreshDrawer();
        } catch (err) { showToast(err.message || 'เปิดโต๊ะไม่สำเร็จ', 'error', 4000); }
    },

    async go(status) {
        const t = this.table(this.openId);
        const ok = await CFOrders.transition(t.session.orderId, status, {});
        if (ok !== false) this.refreshDrawer();
    },

    async cancel(status) {
        const t = this.table(this.openId);
        const voided = status === 'VOIDED';
        const reason = await RFDialog.reason({
            title: voided ? 'ยกเลิกบิลนี้?' : 'ยกเลิกโต๊ะนี้?',
            message: 'โต๊ะ ' + (t.label || '') + (voided ? ' · บิลที่สั่งไปแล้วจะถูกยกเลิก' : ' · โต๊ะจะกลับเป็นว่าง'),
            chips: ['ลูกค้ายกเลิก', 'เปิดโต๊ะผิด', 'คีย์ผิด', 'ลูกค้าไม่มา'],
            confirmText: voided ? 'ยกเลิกบิล' : 'ยกเลิกโต๊ะ',
        });
        if (!reason) return;
        const ok = await CFOrders.transition(t.session.orderId, status, { reason });
        if (ok !== false) { showToast('ยกเลิกแล้ว — โต๊ะว่าง', 'success'); Drawer.close(); }
    },

    /* ── รับเงินสด ── */
    showCash() {
        const t = this.table(this.openId);
        const o = CFStore.byId('orders', t.session.orderId);
        if (!o || !(o.total > 0)) {
            showToast('บิลนี้ยังไม่มีรายการ — ไม่มียอดให้รับเงิน', 'warning', 4000);
            this.view = 'detail';
            this.refreshDrawer();
            return;
        }
        this.view = 'cash';
        Drawer.setContent(`
            <div class="rf-tab-total" style="margin-top:0"><span>ยอดที่ต้องชำระ</span><b>฿${CFApp.money(o.total)}</b></div>
            <div class="sip-field">
                <label class="sip-label" for="tRecv">รับเงินมา (บาท)</label>
                <input class="sip-input" id="tRecv" type="number" min="${o.total}" step="1" value="${Math.ceil(o.total / 100) * 100}"
                       oninput="TablesPage.updateChange(${o.total})">
            </div>
            <div class="rf-tab-total"><span>เงินทอน</span><b id="tChange">฿${CFApp.money(Math.ceil(o.total / 100) * 100 - o.total)}</b></div>`);
        Drawer.setFooter(`<button class="btn btn-outline" onclick="TablesPage.back()">ย้อนกลับ</button>
            <button class="btn btn-primary" onclick="TablesPage.payCash()"><i data-lucide="check" class="icon-sm"></i> รับเงินและปิดบิล</button>`);
        refreshIcons();
    },
    updateChange(total) {
        const v = Number(document.getElementById('tRecv').value) || 0;
        document.getElementById('tChange').textContent = '฿' + CFApp.money(Math.max(0, v - total));
    },
    async payCash() {
        const t = this.table(this.openId);
        const o = CFStore.byId('orders', t.session.orderId);
        const recv = Number(document.getElementById('tRecv').value);
        if (!(recv >= o.total)) { showToast('รับเงินน้อยกว่ายอดที่ต้องชำระ', 'error'); return; }
        // สแกนใบ QR ตอนบิลยังเปิดอยู่ = ลูกค้ามาจ่ายเลย → เรียกเก็บเงินให้ในขั้นเดียว
        if (o.status === 'OPEN_TAB') {
            if (await CFOrders.transition(o.id, 'BILL_REQUESTED', {}) === false) return;
        }
        if (o.status === 'OPEN_TAB' || o.status === 'BILL_REQUESTED') {
            const ok = await CFOrders.transition(o.id, 'WAITING_CASH', {});
            if (ok === false) return;
        }
        const ok = await CFOrders.transition(o.id, 'PAID', { received: recv, method: 'CASH' });
        if (ok === false) return;
        showToast(`รับเงินแล้ว ทอน ฿${CFApp.money(recv - o.total)} — ปิดโต๊ะแล้ว`, 'success', 5000);
        Drawer.close();
    },

    back() { this.view = 'detail'; this.panel = null; Drawer.setTitle('โต๊ะ ' + CFApp.esc(this.table(this.openId).label)); this.refreshDrawer(); },

    /* ── สั่งเพิ่มแทนลูกค้า ── */
    showOrder() {
        const t = this.table(this.openId);
        this.view = 'order';
        Drawer.setTitle('สั่งเพิ่ม · โต๊ะ ' + CFApp.esc(t.label));
        Drawer.setContent('<div id="tOrderHost" class="rf-drawer-order"></div>');
        Drawer.setFooter(`<button class="btn btn-outline" onclick="TablesPage.back()">ย้อนกลับ</button>`);
        const panelEl = document.querySelector('.drawer-panel');
        if (panelEl) panelEl.style.width = 'min(1100px, 100vw)';
        this.panel = RFOrderPanel.create({
            host: document.getElementById('tOrderHost'),
            data: () => CFStore.db,
            submitLabel: 'ส่งเข้าครัว',
            onSubmit: async (cart, total) => {
                this.roundUuid = this.roundUuid || crypto.randomUUID();
                const out = await CFStore.cmd('post', '/api/orders/' + encodeURIComponent(t.session.orderId) + '/rounds', {
                    clientUuid: this.roundUuid, channel: 'STAFF', expectTotal: total,
                    cart: cart.map((l) => ({ productId: l.productId, serveType: l.serveType, qty: l.qty,
                        mods: l.mods.map((m) => ({ optionId: m.optionId })) })),
                });
                this.roundUuid = null;
                showToast(`ส่งรอบ ${out.roundNo} เข้าครัวแล้ว`, 'success');
                if (panelEl) panelEl.style.width = '';
                this.back();
                return true;
            },
        });
        this.panel.render();
        refreshIcons();
    },

    /* ── รับเงินผ่าน Beam (QR ให้ลูกค้าสแกนบนจอ / ส่งยอดไปเครื่อง Bolt) ── */
    async payBeam(channel) {
        const t = this.table(this.openId);
        this.view = 'pay';
        await RFPay.run(t.session.orderId, channel, {
            boltDeviceId: channel === 'TERMINAL' ? (RFPay.boltDevices()[0] || {}).id : null,
            onDone: (r) => { showToast(`ชำระแล้ว (${r.method === 'CARD' ? 'บัตร' : 'QR'}) — ปิดโต๊ะแล้ว`, 'success', 5000); Drawer.close(); },
            onBack: () => this.back(),
        });
    },
    async loadMethods() {
        const bolt = RFPay.boltDevices();
        this.pm = await RFPay.methods(bolt.length ? bolt[0].id : null);
        if (this.openId && this.view === 'detail') this.refreshDrawer();
    },

    /* ── ใบ QR ของการเข้าร้านครั้งนี้ ── */
    async reprintQr() {
        const t = this.table(this.openId);
        try {
            await CFApi.post('/api/tables/' + encodeURIComponent(t.id) + '/qr/print', {});
            showToast('ส่งพิมพ์ใบ QR แล้ว — ใบเดิมยังใช้ได้', 'success');
        } catch (err) { showToast(err.message || 'พิมพ์ไม่สำเร็จ — ใช้ "แสดง QR" แทน', 'error', 5000); }
    },

    /**
     * แคชเชียร์สแกนใบ QR ของลูกค้า (เครื่องสแกน USB พิมพ์ URL แล้ว Enter)
     * → เปิดโต๊ะของบิลนั้นที่หน้ารับเงิน
     */
    async scan(raw) {
        const s = String(raw || '').trim();
        if (!s) return;
        const m = s.match(/[?&]t=([^&#\s]+)/);
        const token = m ? decodeURIComponent(m[1]) : s;
        try {
            const v = await CFApi.get('/api/visits/' + encodeURIComponent(token));
            await CFStore.refresh();
            this.open(v.tableId);
            if (['OPEN_TAB', 'BILL_REQUESTED', 'WAITING_CASH'].includes(v.status)) this.showCash();
            showToast(`โต๊ะ ${v.tableLabel} · บิล ${v.orderNo} · ฿${CFApp.money(v.total)}`, 'info', 4000);
        } catch (err) { showToast(err.message || 'อ่านใบ QR ไม่ได้', 'error', 5000); }
    },

    async printQr() {
        const t = this.table(this.openId);
        try {
            const q = await CFApi.get('/api/tables/' + encodeURIComponent(t.id) + '/qr');
            const shop = CFApp.esc(CFStore.settings().shopName || '');
            const w = window.open('', '_blank', 'width=420,height=620');
            if (!w) { showToast('เบราว์เซอร์บล็อกหน้าต่างพิมพ์ — อนุญาตป๊อปอัปก่อน', 'error', 5000); return; }
            w.document.write(`<!doctype html><html lang="th"><head><meta charset="utf-8"><title>QR โต๊ะ ${CFApp.esc(q.label)}</title>
                <style>body{font-family:Anuphan,system-ui,sans-serif;text-align:center;margin:24px;color:#111}
                h1{font-size:28px;margin:0 0 4px}p{margin:4px 0;color:#444}.qr svg{width:260px;height:260px}
                @media print{button{display:none}}</style></head><body>
                <p>${shop}</p><h1>โต๊ะ ${CFApp.esc(q.label)}</h1>
                <div class="qr">${q.svg}</div>
                <p>บิล ${CFApp.esc(q.orderNo || '')} · สแกนเพื่อสั่งเพิ่มและดูบิล</p>
                <p>ชำระเงิน: ยื่นใบนี้ที่แคชเชียร์</p>
                <p style="font-size:13px">ใช้ได้เฉพาะการมาครั้งนี้ — ปิดบิลแล้วใช้ไม่ได้</p>
                <button onclick="print()">พิมพ์</button></body></html>`);
            w.document.close();
        } catch (err) { showToast(err.message || 'สร้าง QR ไม่สำเร็จ', 'error', 4000); }
    },

    /* ══════════════════════════════════════════════════════
       เพิ่ม/แก้โต๊ะ (ผู้จัดการ)
       ══════════════════════════════════════════════════════ */
    editTable(id) {
        const t = id ? this.table(id) : { label: '', zone: '', seats: 4, active: true };
        const tablets = CFStore.all('devices').filter((d) => d.type === 'TABLE' || d.kind === 'TABLE');
        const e = CFApp.esc;
        this.openId = null;
        Drawer.open({
            title: id ? 'แก้ไขโต๊ะ ' + e(t.label) : 'เพิ่มโต๊ะ',
            width: '460px',
            contentHtml: `
                <div class="form-row">
                    <div class="sip-field"><label class="sip-label" for="eLabel">ป้ายโต๊ะ</label>
                        <input class="sip-input" id="eLabel" maxlength="12" value="${e(t.label)}" placeholder="เช่น A1"></div>
                    <div class="sip-field"><label class="sip-label" for="eSeats">จำนวนที่นั่ง</label>
                        <input class="sip-input" id="eSeats" type="number" min="1" max="30" value="${t.seats || ''}"></div>
                </div>
                <div class="sip-field"><label class="sip-label" for="eZone">โซน</label>
                    <input class="sip-input" id="eZone" maxlength="40" value="${e(t.zone || '')}" placeholder="เช่น ชั้น 1, ริมกระจก"></div>
                <div class="sip-field"><label class="sip-label" for="eDevice">แท็บเล็ตบนโต๊ะ (ถ้ามี)</label>
                    <select class="sip-input" id="eDevice"><option value="">— ไม่มี —</option>
                        ${tablets.map((d) => `<option value="${e(d.id)}" ${d.id === t.deviceId ? 'selected' : ''}>${e(d.name || d.id)}</option>`).join('')}
                    </select></div>`,
            footerHtml: `<button class="btn btn-outline" onclick="Drawer.close()">ยกเลิก</button>
                <button class="btn btn-primary" onclick="TablesPage.saveTable(${id ? `'${e(id)}'` : 'null'})">
                    <i data-lucide="save" class="icon-sm"></i> บันทึก</button>`,
            onOpen: () => refreshIcons(),
        });
    },
    async saveTable(id) {
        const body = {
            label: document.getElementById('eLabel').value.trim(),
            zone: document.getElementById('eZone').value.trim(),
            seats: document.getElementById('eSeats').value || null,
            deviceId: document.getElementById('eDevice').value || null,
        };
        if (!body.label) { showToast('ต้องระบุป้ายโต๊ะ', 'error'); return; }
        try {
            await CFStore.cmd(id ? 'patch' : 'post', id ? '/api/tables/' + encodeURIComponent(id) : '/api/tables', body);
            showToast('บันทึกโต๊ะแล้ว', 'success');
            Drawer.close();
        } catch (err) { showToast(err.message || 'บันทึกไม่สำเร็จ', 'error', 4000); }
    },

    boot() {
        CFApp.boot({ page: 'tables' });
        this.render();
        if (CFStore.mode === 'api') { this.loadMethods(); setInterval(() => this.loadMethods(), 30000); }
        CFStore.subscribe(() => this.render());
        // หน้าอื่น (POS) ส่งใบที่สแกนมาให้เปิดต่อ
        const v = new URLSearchParams(location.search).get('visit');
        if (v) { history.replaceState(null, '', 'tables.html'); this.scan(v); }
    },
};

window.TablesPage = TablesPage;
CFBoot.ready(() => TablesPage.boot());
