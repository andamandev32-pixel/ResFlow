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
    selId: null,           // โต๊ะที่เลือกบนผัง (แถบล่าง)
    guests: 2,             // จำนวนคนของโต๊ะที่เลือก
    opening: false,        // กันกดเปิดโต๊ะซ้ำระหว่างรอเซิร์ฟเวอร์
    view: 'detail',        // detail | order | cash | edit
    panel: null,
    filter: 'all',         // all | free | busy
    q: '',
    roundUuid: null,       // ผูกกับ "การกดส่ง" ครั้งนี้ — ส่งซ้ำตอนเน็ตสะดุดได้รอบเดิม

    /* ── โต๊ะกะพริบเมื่อมีความเคลื่อนไหว (เปิดโต๊ะ สั่งเพิ่ม ครัวคืบหน้า ขอเช็คบิล ฯลฯ) ── */
    FLASH_MS: 20000,
    signs: new Map(),      // tableId → ลายเซ็นรอบก่อน · เห็นครั้งแรกไม่กะพริบ
    flash: new Map(),      // tableId → กะพริบถึงเวลาไหน

    signOf(t) {
        if (!t.session) return 'free';
        const o = CFStore.byId('orders', t.session.orderId);
        if (!o) return null;                       // บิลยังโหลดไม่เสร็จ — รอรอบหน้า
        return JSON.stringify([o.id, o.status, o.total,
            CFOrders.items(o.id).map((i) => [i.roundNo, i.nameSnapshot, i.qty, i.itemStatus]).sort(),
            (o.rounds || []).map((r) => [r.roundNo, r.status, Object.entries(r.stations || {}).sort()])]);
    },
    track(list) {
        list.forEach((t) => {
            const sig = this.signOf(t);
            if (sig === null) return;
            const before = this.signs.get(t.id);
            this.signs.set(t.id, sig);
            if (before === undefined || before === sig || this.openId === t.id) return;   // เปิดดูอยู่ = เห็นแล้ว
            this.flash.set(t.id, Date.now() + this.FLASH_MS);
            setTimeout(() => { if (!(this.flash.get(t.id) > Date.now())) this.stopFlash(t.id); }, this.FLASH_MS + 50);
        });
    },
    stopFlash(id) {
        this.flash.delete(id);
        document.querySelectorAll('.rf-tile.is-changed').forEach((el) => { if (el.dataset.id === id) el.classList.remove('is-changed'); });
    },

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
        this.track(list);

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
        const zoneOf = (t) => t.zone || 'ทั่วไป';
        const allZones = [...new Set(list.map(zoneOf))];
        const single = allZones.length === 1 && allZones[0] !== 'ทั่วไป' ? ' · ' + allZones[0] : '';
        const zones = {};
        shown.forEach((t) => { (zones[zoneOf(t)] = zones[zoneOf(t)] || []).push(t); });
        if (this.selId && !shown.some((t) => t.id === this.selId)) this.selId = null;

        body.innerHTML = `
            <section class="rf-floor">
                <header class="rf-floor-head">
                    <h2>ผังโต๊ะ${e(single)}</h2>
                    <div class="rf-legend">
                        <span class="is-free"><i></i>ว่าง</span>
                        <span class="is-open"><i></i>มีลูกค้า</span>
                        <span class="is-bill"><i></i>ขอเช็คบิล</span>
                    </div>
                </header>
                <div class="rf-floor-body">
                    ${shown.length ? Object.keys(zones).map((z) => `
                        ${allZones.length > 1 ? `<div class="rf-floor-zone">${e(z)}</div>` : ''}
                        <div class="rf-floor-grid">${zones[z].map((t) => this.tileHtml(t)).join('')}</div>`).join('')
                    : '<div class="rf-floor-empty">ไม่พบโต๊ะที่ตรงเงื่อนไข</div>'}
                </div>
                <footer class="rf-floor-bar" id="floorBar">${this.barHtml()}</footer>
            </section>`;
        refreshIcons();
        if (this.openId && this.view === 'detail') this.refreshDrawer();
    },

    /** "โต๊ะ 3" — ป้ายที่ตั้งว่า "โต๊ะ…" อยู่แล้วไม่เติมซ้ำ */
    nameOf(t) {
        const label = String(t.label || '');
        return label.startsWith('โต๊ะ') ? label : 'โต๊ะ ' + label;
    },

    /** โต๊ะว่าง = เลือกก่อนแล้วกดเปิดที่แถบล่าง · โต๊ะมีลูกค้า = เปิดบิลทันที */
    pick(id) {
        const t = this.table(id);
        if (!t) return;
        this.stopFlash(id);
        if (this.selId !== id) this.guests = t.seats || 2;
        this.selId = id;
        this.render();
        if (t.session) this.open(id);
    },

    stepGuests(d) {
        this.guests = Math.min(30, Math.max(1, this.guests + d));
        const el = document.getElementById('floorGuests');
        if (el) el.textContent = this.guests;
    },

    barHtml() {
        const e = CFApp.esc;
        const t = this.selId ? this.table(this.selId) : null;
        if (!t) return '<span class="rf-floor-msg is-hint">แตะโต๊ะว่างเพื่อเปิดโต๊ะ</span>';
        const state = this.stateOf(t);
        if (t.session) {
            const o = CFStore.byId('orders', t.session.orderId);
            return `<span class="rf-floor-msg">${e(this.nameOf(t))} ${state.label}${o ? ' · บิล ' + e(o.orderNo) : ''}</span>
                <button type="button" class="btn btn-primary" onclick="TablesPage.open('${e(t.id)}')">ดูบิล · สั่งเพิ่ม</button>`;
        }
        const shift = !!CFStore.openShift();
        const menu = CFStore.all('products').some((p) => p.active);
        const why = !menu ? 'ยังไม่มีเมนู เชื่อมต่อส่วนกลางก่อน' : !shift ? 'ยังไม่เปิดรอบการขาย' : '';
        return `<span class="rf-floor-msg">${e(this.nameOf(t))} ว่าง${why ? ' · <b>' + why + '</b>' : ''}</span>
            <span class="rf-floor-guests">จำนวนคน
                <button type="button" aria-label="ลดจำนวนคน" onclick="TablesPage.stepGuests(-1)">−</button>
                <b id="floorGuests" aria-live="polite">${this.guests}</b>
                <button type="button" aria-label="เพิ่มจำนวนคน" onclick="TablesPage.stepGuests(1)">+</button>
            </span>
            <button type="button" class="btn btn-primary" ${menu && shift && !this.opening ? '' : 'disabled'}
                    onclick="TablesPage.openTable()">เปิดโต๊ะ พิมพ์สลิป QR</button>`;
    },

    setFilter(f) { this.filter = f; this.render(); },
    setQuery(v) { this.q = v; this.render(); },

    /** สถานะโต๊ะ → คำ + ไอคอน + สี (ห้ามใช้สีอย่างเดียว) */
    stateOf(t) {
        if (!t.session) return { key: 'free', label: 'ว่าง' };
        const o = CFStore.byId('orders', t.session.orderId);
        const st = o ? o.status : t.session.orderStatus;
        if (st === 'BILL_REQUESTED') return { key: 'bill', label: 'ขอเช็คบิล' };
        if (['WAITING_CASH', 'WAITING_PAYMENT', 'PAYMENT_TIMEOUT', 'PAYMENT_REVIEW', 'PAYMENT_FAILED'].includes(st)) {
            return { key: 'bill', label: 'รอชำระ' };
        }
        return { key: 'open', label: 'มีลูกค้า' };
    },

    /* ── ป้าย "สั่งใหม่": รอบที่ลูกค้าสั่งเองและเข้าครัวไปแล้ว แต่พนักงานยังไม่ได้เปิดดูโต๊ะนี้ ──
       จำต่อเครื่อง (localStorage) · นับเฉพาะรอบใน 30 นาทีล่าสุด ไม่ให้ของเก่าค้างป้ายตอนเปิดหน้าครั้งแรก */
    K_SEEN: 'resflow.qrSeen',
    seenSet() {
        try { return new Set(JSON.parse(localStorage.getItem(this.K_SEEN) || '[]')); } catch (e) { return new Set(); }
    },
    qrRoundsOf(o) {
        const cutoff = Date.now() - 30 * 60000;
        return (o.rounds || []).filter((r) => r.channel === 'TABLE_QR' && (r.status || 'SENT') === 'SENT'
            && new Date(r.createdAt).getTime() > cutoff).map((r) => o.id + '#' + r.roundNo);
    },
    markSeen(orderId) {
        const o = CFStore.byId('orders', orderId);
        if (!o) return;
        const keys = this.qrRoundsOf(o);
        const seen = this.seenSet();
        if (!keys.some((k) => !seen.has(k))) return;
        keys.forEach((k) => seen.add(k));
        try { localStorage.setItem(this.K_SEEN, JSON.stringify([...seen].slice(-200))); } catch (e) { /* โหมดส่วนตัว */ }
        this.render();
    },

    tileHtml(t) {
        const e = CFApp.esc;
        const s = this.stateOf(t);
        const o = t.session ? CFStore.byId('orders', t.session.orderId) : null;
        const waiting = o ? (o.rounds || []).filter((r) => Object.values(r.stations || {}).some((v) => v !== 'READY')).length : 0;
        const pending = o ? (o.rounds || []).filter((r) => r.status === 'PENDING').length : 0;
        const seenKeys = this.seenSet();
        const fresh = o ? this.qrRoundsOf(o).filter((k) => !seenKeys.has(k)).length : 0;
        const total = o ? o.total : (t.session ? t.session.total : 0);
        const mins = t.session ? Math.max(0, Math.floor((Date.now() - new Date(t.session.openedAt).getTime()) / 60000)) : 0;
        const ago = mins >= 60 ? Math.floor(mins / 60) + ' ชม. ' + (mins % 60) + ' นาที' : mins + ' นาที';
        // วาดเป็นโต๊ะ + เก้าอี้ตามจำนวนที่นั่ง (วาดไม่เกิน 8) · โต๊ะที่ไม่ได้ใส่จำนวนที่นั่งไม่มีเก้าอี้
        const sel = this.selId === t.id;
        const seats = Math.min(8, Number(t.seats) || 0);
        const chairs = (n) => `<span class="rf-chairs" aria-hidden="true">${'<i></i>'.repeat(n)}</span>`;
        const info = t.session ? `฿${CFApp.money(total)} · ${ago}` : (t.seats ? `${t.seats} ที่นั่ง` : '');
        // เลขท้ายของบิล (A001) พอให้จับคู่กับหน้ารับเงินได้ · เลขเต็มอยู่ที่แถบล่างเมื่อแตะโต๊ะ
        const bill = o ? 'บิล ' + String(o.orderNo).split('-').pop() : '';
        const changed = this.flash.get(t.id) > Date.now() ? ' is-changed' : '';
        return `<button type="button" class="rf-tile is-${s.key}${sel ? ' is-sel' : ''}${changed}" data-id="${e(t.id)}" aria-pressed="${sel}"
                        aria-label="${e([this.nameOf(t), s.label, bill, info].filter(Boolean).join(' '))}"
                        onclick="TablesPage.pick('${e(t.id)}')">
            ${chairs(Math.ceil(seats / 2))}
            <span class="rf-top">
                <span class="rf-tile-name">${e(t.label)}</span>
                <span class="rf-tile-state">${s.label}</span>
                ${bill ? `<span class="rf-tile-bill">${e(bill)}</span>` : ''}
                ${info ? `<span class="rf-tile-sub">${info}</span>` : ''}
                ${pending ? `<span class="rf-tile-wait is-pending">ลูกค้าสั่ง · รอรับ ${pending} รอบ</span>`
                    : fresh ? `<span class="rf-tile-wait is-new">ลูกค้าสั่งใหม่ · เข้าครัวแล้ว</span>`
                    : waiting ? `<span class="rf-tile-wait">รอครัว ${waiting} รอบ</span>` : ''}
            </span>
            ${chairs(Math.floor(seats / 2))}
        </button>`;
    },

    /* ══════════════════════════════════════════════════════
       DRAWER ของโต๊ะ
       ══════════════════════════════════════════════════════ */
    open(id) {
        this.stopSlip();
        CFApp.closeDrawers();
        this.stopFlash(id);
        this.openId = id;
        this.view = 'detail';
        this.qr = null;
        const t = this.table(id);
        Drawer.open({
            title: 'โต๊ะ ' + CFApp.esc(t ? t.label : ''),
            width: '720px',
            contentHtml: this.detailHtml(),
            footerHtml: this.footerHtml(),
            onOpen: () => { refreshIcons(); CFApp.applyRoleGate(); if (t && t.session) this.markSeen(t.session.orderId); },
            onClose: () => { this.stopSlip(); this.openId = null; this.panel = null; this.width = null; },
        });
    },

    refreshDrawer() {
        if (!this.openId || this.view !== 'detail') return;
        const cur = this.table(this.openId);
        if (cur && cur.session) this.markSeen(cur.session.orderId);       // เปิดโต๊ะค้างอยู่แล้วลูกค้าสั่งเพิ่ม = เห็นแล้ว
        Drawer.setContent(this.detailHtml());
        Drawer.setFooter(this.footerHtml());
        refreshIcons();
        CFApp.applyRoleGate();
    },

    detailHtml() {
        const e = CFApp.esc;
        const t = this.table(this.openId);
        if (!t) return '<div class="ds-note">ไม่พบโต๊ะ</div>';
        if (!t.session) return '<div class="ds-note">โต๊ะว่าง — ปิดหน้าต่างนี้แล้วกด "เปิดโต๊ะ" ที่แถบล่างของผัง</div>';
        const o = CFStore.byId('orders', t.session.orderId);
        if (!o) return '<div class="rf-loading" role="status"><i></i>กำลังโหลดบิล…</div>';
        const items = CFOrders.items(o.id).filter((i) => i.itemStatus !== 'VOID');
        const rounds = (o.rounds || []);
        const stLabel = (v) => ({ QUEUED: 'รอทำ', PREPARING: 'กำลังทำ', READY: 'เสร็จ' }[v] || v);
        this.loadQr(t.id, o.id);

        return `
            <div class="rf-tab-cols"><div class="rf-tab-main">
            <div class="rf-tab-head">
                <div>${CFApp.statusChip(o.status)} <span class="rf-muted">บิล ${e(o.orderNo)}</span></div>
                <div class="rf-muted">เปิด ${CFApp.time(t.session.openedAt)}${t.session.guests ? ' · ' + t.session.guests + ' คน' : ''}</div>
            </div>
            ${rounds.length ? rounds.filter((r) => r.status !== 'REJECTED').map((r) => {
                const its = items.filter((i) => (i.roundNo || 1) === r.roundNo);
                const pend = r.status === 'PENDING';
                return `<div class="rf-round ${pend ? 'is-pending' : ''}">
                    <div class="rf-round-head">
                        <b>รอบ ${r.roundNo}</b>
                        <span class="rf-muted">${e(CF_CHANNELS[r.channel] ? CF_CHANNELS[r.channel].label : r.channel)} · ${CFApp.time(r.createdAt)}</span>
                        ${pend ? `<span class="sip-chip sip-chip-amber">รอพนักงานรับ</span>` : ''}
                        <span class="rf-round-st">${Object.keys(r.stations || {}).map((s) =>
                            `<span class="sip-chip ${r.stations[s] === 'READY' ? 'sip-chip-success' : 'sip-chip-progress'}">
                                ${e(CFApp.stationLabel(s))}: ${stLabel(r.stations[s])}</span>`).join('')}</span>
                    </div>
                    ${its.map((i) => `<div class="rf-round-line">
                        <span>${i.qty} × ${e(i.nameSnapshot)}
                            ${(i.mods || []).length ? `<small>${e(i.mods.map((m) => m.shortLabel || m.label).join(' · '))}</small>` : ''}</span>
                        <span>฿${CFApp.money(i.unitPrice * i.qty)}</span></div>`).join('')}
                    ${pend ? `<div class="rf-round-act">
                        <span class="rf-muted">ลูกค้าสั่งเอง · ยังไม่เข้าครัว · ยังไม่รวมยอดบิล</span>
                        <button class="btn btn-outline btn-sm" onclick="TablesPage.rejectRound(${r.roundNo})"><i data-lucide="x" class="icon-sm"></i> ปฏิเสธ</button>
                        <button class="btn btn-primary btn-sm" onclick="TablesPage.acceptRound(${r.roundNo})"><i data-lucide="check" class="icon-sm"></i> รับ · ส่งเข้าครัว</button></div>` : ''}
                </div>`;
            }).join('') : '<div class="ds-note">ยังไม่มีรายการ — กด "สั่งเพิ่ม" หรือให้ลูกค้าสั่งจากแท็บเล็ต/QR บนโต๊ะ</div>'}
            ${RFBill.rows(o)}
            <div class="rf-tab-total"><span>รวมทั้งบิล</span><b>฿${CFApp.money(o.total)}</b></div>
            ${this.billTools(o)}
            </div>
            <aside class="rf-visit-qr">
                <div id="tQr" data-order="${e(o.id)}">${this.qr.html}</div>
                <b>สแกนเพื่อสั่งอาหารและดูบิล</b>
                <span class="rf-muted">โต๊ะ ${e(t.label)} · บิล ${e(o.orderNo)}</span>
            </aside></div>`;
    },

    /** รอบที่ลูกค้าสั่งเอง (โหมดรอรับ) */
    async acceptRound(n) {
        const t = this.table(this.openId);
        try {
            await CFStore.cmd('post', `/api/orders/${encodeURIComponent(t.session.orderId)}/rounds/${n}/accept`, {});
            showToast(`รับรอบ ${n} แล้ว — ส่งเข้าครัวแล้ว`, 'success');
            this.refreshDrawer();
        } catch (err) { showToast(err.message || 'รับรอบนี้ไม่สำเร็จ', 'error', 5000); }
    },
    async rejectRound(n) {
        const t = this.table(this.openId);
        const reason = await RFDialog.reason({
            title: `ปฏิเสธรอบ ${n}?`, message: 'โต๊ะ ' + (t.label || '') + ' · ลูกค้าจะเห็นเหตุผลบนหน้าสั่งอาหาร',
            chips: ['ของหมด', 'ครัวปิดรับออเดอร์', 'สั่งผิดโต๊ะ', 'ลูกค้ายกเลิก'], confirmText: 'ปฏิเสธรอบนี้',
        });
        if (!reason) return;
        try {
            await CFStore.cmd('post', `/api/orders/${encodeURIComponent(t.session.orderId)}/rounds/${n}/reject`, { reason });
            showToast(`ปฏิเสธรอบ ${n} แล้ว`, 'success');
            this.refreshDrawer();
        } catch (err) { showToast(err.message || 'ปฏิเสธไม่สำเร็จ', 'error', 5000); }
    },

    /** ย้ายโต๊ะ / ส่วนลด — อยู่ใต้ยอดรวม ไม่เบียดปุ่มรับเงินที่แถบล่าง */
    billTools(o) {
        const out = [];
        if (['OPEN_TAB', 'BILL_REQUESTED', 'WAITING_CASH'].includes(o.status)) {
            out.push(`<button type="button" class="btn btn-outline btn-sm" onclick="TablesPage.showMove()">
                <i data-lucide="arrow-right-left" class="icon-sm"></i> ย้ายโต๊ะ</button>`);
        }
        if (RFBill.canDiscount(o)) {
            out.push(`<button type="button" class="btn btn-outline btn-sm" onclick="TablesPage.discount()">
                <i data-lucide="badge-percent" class="icon-sm"></i> ${o.discount > 0 ? 'แก้ส่วนลด' : 'ส่วนลด'}</button>`);
        }
        return out.length ? `<div class="rf-bill-tools">${out.join('')}</div>` : '';
    },

    async discount() {
        const t = this.table(this.openId);
        if (t && t.session && await RFBill.discount(t.session.orderId)) this.refreshDrawer();
    },

    showMove() {
        const t = this.table(this.openId);
        if (!t || !t.session) return;
        const free = this.tables().filter((x) => x.active !== false && !x.session);
        const e = CFApp.esc;
        this.view = 'move';
        Drawer.setContent(free.length
            ? `<div class="ds-note" style="margin:0">ย้ายบิลของโต๊ะ ${e(t.label)} ไปโต๊ะไหน — รายการที่สั่งและใบ QR ของลูกค้าตามไปด้วย</div>
               <div class="rf-move-grid">${free.map((x) => `<button type="button" class="btn btn-outline"
                    data-id="${e(x.id)}" onclick="TablesPage.moveTo(this.dataset.id)">
                    <b>${e(x.label)}</b><small>${e(x.zone || '')}</small></button>`).join('')}</div>`
            : '<div class="ds-note">ไม่มีโต๊ะว่างให้ย้ายไป</div>');
        Drawer.setFooter('<button class="btn btn-outline" onclick="TablesPage.back()">ย้อนกลับ</button>');
        refreshIcons();
    },

    async moveTo(toId) {
        const from = this.table(this.openId);
        const to = this.table(toId);
        if (!from || !to || this.moving) return;
        this.moving = true;
        try {
            await CFStore.cmd('post', '/api/tables/' + encodeURIComponent(from.id) + '/move', { toTableId: toId });
            showToast(`ย้ายไปโต๊ะ ${to.label} แล้ว — สลิปครัวที่พิมพ์ไปแล้วยังเป็นโต๊ะ ${from.label} แจ้งครัวด้วย`, 'success', 6000);
            Drawer.close();
        } catch (err) {
            showToast(err.message || 'ย้ายโต๊ะไม่สำเร็จ', 'error', 5000);
        }
        this.moving = false;
    },

    footerHtml() {
        const t = this.table(this.openId);
        if (!t) return '';
        if (!t.session) return '<button class="btn btn-outline" onclick="Drawer.close()">ปิด</button>';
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
            out.push(B('btn-primary', 'showCash()', 'banknote', 'รับเงิน / สแกนสลิป'));
        } else {
            out.push('<div class="ds-note" style="margin:0">บิลนี้อยู่ระหว่างชำระที่แคชเชียร์</div>');
        }
        return out.join('');
    },

    /* ── การกระทำ ── */
    async openTable() {
        const id = this.selId;
        if (!id || this.opening) return;
        this.opening = true;
        this.render();
        try {
            const out = await CFStore.cmd('post', '/api/tables/' + encodeURIComponent(id) + '/open', { guests: this.guests, channel: 'STAFF' });
            showToast(out.printed ? 'เปิดโต๊ะแล้ว · พิมพ์ใบ QR ให้ลูกค้าแล้ว'
                                  : 'เปิดโต๊ะแล้ว — ยังไม่ได้พิมพ์ใบ QR กด "ดูบิล" แล้วพิมพ์ใบ QR ให้ลูกค้า', 'success', 5000);
        } catch (err) { showToast(err.message || 'เปิดโต๊ะไม่สำเร็จ', 'error', 4000); }
        this.opening = false;
        this.render();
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
        this.stopSlip();
        this.widen('900px');
        Drawer.setContent(`
          ${RFBill.cookingBanner(o)}
          <div class="rf-cash-cols">
           <div>
            <div class="rf-tab-total" style="margin-top:0"><span>ยอดที่ต้องชำระ</span><b>฿${CFApp.money(o.total)}</b></div>
            <div class="sip-field">
                <label class="sip-label" for="tRecv">รับเงินมา (บาท)</label>
                <input class="sip-input" id="tRecv" type="number" min="${o.total}" step="1" value="${Math.ceil(o.total / 100) * 100}"
                       oninput="TablesPage.updateChange(${o.total})">
            </div>
            <div class="rf-tab-total"><span>เงินทอน</span><b id="tChange">฿${CFApp.money(Math.ceil(o.total / 100) * 100 - o.total)}</b></div>
           </div>
           <div class="rf-cash-qr-col">
            <div class="sip-label">หรือให้ลูกค้าโอนผ่าน QR ร้าน</div>
            <div id="tCashQr"><div class="ds-note">กำลังออก QR…</div></div>
           </div>
          </div>`);
        Drawer.setFooter(`<button class="btn btn-outline" onclick="TablesPage.back()">ย้อนกลับ</button>
            <button class="btn btn-primary" onclick="TablesPage.payCash()"><i data-lucide="check" class="icon-sm"></i> รับเงินและปิดบิล</button>`);
        refreshIcons();
        this.loadCashQr(o.id);
    },
    /** QR ร้าน + สแกนสลิป (แบบเดียวกับหน้ารับเงิน) — ผ่านครบกฎเซิร์ฟเวอร์ปิดบิลเอง · ไม่ผ่านบิลยังรอเงินสด */
    async loadCashQr(orderId) {
        const host = document.getElementById('tCashQr');
        if (!host) return;
        // ปิดหน้าต่าง/เปลี่ยนมุมมองระหว่างรอ → กล่องเดิมหลุดจากหน้าไปแล้ว ไม่ต้องทำต่อ
        const live = () => host.isConnected && this.view === 'cash';
        try {
            if (!await this.toWaitingCash(orderId)) throw new Error('บิลนี้ยังออก QR ไม่ได้');
            if (!live()) return;
            const qr = await CFApi.post('/api/orders/' + encodeURIComponent(orderId) + '/qr', {});
            if (!live()) return;
            host.innerHTML = `<div style="text-align:center">
                <div class="rf-cash-qr">${qr.svg}</div>
                <div class="ds-note" style="margin:8px 0">ยอด ฿${CFApp.money(qr.amount)} · โอนแล้วสแกนสลิปด้านล่าง</div>
                <div id="tCashSlip"></div></div>`;
            this.slip = RFSlipScan.mount(host.querySelector('#tCashSlip'), {
                orderId, ownPayload: qr.payload,
                onPaid: () => { showToast('ชำระด้วย QR ร้านแล้ว (สลิปผ่าน) — ปิดโต๊ะแล้ว', 'success', 5000); Drawer.close(); },
            });
        } catch (err) {
            if (live()) host.innerHTML = `<div class="ds-note">${CFApp.esc(err.message || 'ออก QR ไม่สำเร็จ')}</div>`;
        }
    },
    stopSlip() { if (this.slip) { this.slip.stop(); this.slip = null; } },
    /** พาบิลไปขั้นรอเงินสด — ผังสถานะต้องผ่าน "เรียกเก็บเงิน" ก่อน */
    async toWaitingCash(orderId) {
        const status = () => (CFStore.byId('orders', orderId) || {}).status;
        if (status() === 'OPEN_TAB' && await CFOrders.transition(orderId, 'BILL_REQUESTED', {}) === false) return false;
        if (status() === 'BILL_REQUESTED' && await CFOrders.transition(orderId, 'WAITING_CASH', {}) === false) return false;
        return status() === 'WAITING_CASH';
    },
    /** ขยายลิ้นชักชั่วคราว (หน้ารับเงินสองคอลัมน์) — back() คืนความกว้างเดิม */
    widen(width) {
        const el = document.querySelector('.drawer-panel');
        if (!el) return;
        if (this.width == null) this.width = el.style.width;
        el.style.width = 'min(' + width + ', 100vw)';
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
        if (!await RFBill.confirmCooking(o)) return;
        // สแกนใบ QR ตอนบิลยังเปิดอยู่ = ลูกค้ามาจ่ายเลย → เรียกเก็บเงินให้ในขั้นเดียว
        if (!await this.toWaitingCash(o.id)) return;
        const ok = await CFOrders.transition(o.id, 'PAID', { received: recv, method: 'CASH' });
        if (ok === false) return;
        showToast(`รับเงินแล้ว ทอน ฿${CFApp.money(recv - o.total)} — ปิดโต๊ะแล้ว`, 'success', 5000);
        Drawer.close();
    },

    back() {
        this.stopSlip();
        if (this.width != null) { document.querySelector('.drawer-panel').style.width = this.width; this.width = null; }
        this.view = 'detail'; this.panel = null; Drawer.setTitle('โต๊ะ ' + CFApp.esc(this.table(this.openId).label)); this.refreshDrawer();
    },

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
        if (!await RFBill.confirmCooking(CFStore.byId('orders', t.session.orderId))) return;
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
        } catch (err) { showToast(err.message || 'พิมพ์ไม่สำเร็จ — ให้ลูกค้าสแกน QR บนจอนี้แทน', 'error', 5000); }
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

    /** QR ของมื้อนี้บนจอ — ลูกค้าสแกนได้เลยไม่ต้องรอใบ · โหลดครั้งเดียวต่อการเปิดหน้าต่าง */
    async loadQr(tableId, orderId) {
        if (this.qr && this.qr.orderId === orderId) return;
        const qr = this.qr = { orderId, html: '<div class="rf-loading" role="status"><i></i>กำลังโหลด QR…</div>' };
        try {
            const q = await CFApi.get('/api/tables/' + encodeURIComponent(tableId) + '/qr');
            qr.html = q.svg;
        } catch (err) {
            qr.html = `<span class="rf-muted">${CFApp.esc(err.message || 'สร้าง QR ไม่สำเร็จ')}</span>`;
        }
        const host = document.getElementById('tQr');
        if (host && this.qr === qr && host.dataset.order === orderId) host.innerHTML = qr.html;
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
