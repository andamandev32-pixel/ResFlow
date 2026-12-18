/** ResFlow — ประวัติออเดอร์ (3-pane) · ดูย้อนหลังและแก้ปัญหา การรับเงินทำที่หน้ารับเงินที่เดียว */
const OrdersPage = {

    state: { filter: 'all', q: '', group: 'recent', selectedId: null, tab: 'items', slipStation: null },

    FILTERS: [
        { key: 'all',     label: 'ทั้งหมด',  test: () => true },
        { key: 'waiting', label: 'รอชำระ',   test: (o) => CF_WAITING_PAY.includes(o.status) },
        { key: 'making',  label: 'กำลังทำ',  test: (o) => CF_IN_PROGRESS.includes(o.status) },
        { key: 'ready',   label: 'พร้อมรับ', test: (o) => o.status === 'READY' },
        { key: 'done',    label: 'เสร็จสิ้น', test: (o) => ['SERVED', 'COMPLETED'].includes(o.status) },
        { key: 'void',    label: 'ยกเลิก',   test: (o) => ['CANCELLED', 'VOIDED', 'REFUNDED'].includes(o.status) },
    ],

    /* ══════════════════════════════════════════════════════
       LIST
       ══════════════════════════════════════════════════════ */
    filtered() {
        const f = this.FILTERS.find((x) => x.key === this.state.filter) || this.FILTERS[0];
        const q = this.state.q.trim().toLowerCase();

        // ผลค้นจากเซิร์ฟเวอร์ (มีเฉพาะตอนพิมพ์คำค้น) ครอบคลุมย้อนหลังเกินหน้าต่าง cache
        const base = this.state.found ? this.state.found : CFStore.all('orders');

        let list = base.filter((o) =>
            f.test(o) && (!q || this.state.found ||
                o.orderNo.toLowerCase().includes(q) || (o.kioskId || '').toLowerCase().includes(q))
        );
        if (this.state.group === 'amount')      list.sort((a, b) => b.total - a.total);
        else if (this.state.group === 'oldest') list.sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
        else                                    list.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
        return list;
    },

    /**
     * ค้นย้อนหลังที่เซิร์ฟเวอร์
     * cache ในเบราว์เซอร์มีแค่ 24 ชั่วโมง + ใบที่ยังไม่จบ — ค้นของเมื่อวานจึงไม่เจอ
     * ถ้าไม่ผ่านทางนี้ (โหมดเดโมไม่มีเซิร์ฟเวอร์ ก็ค้นในหน่วยความจำเหมือนเดิม)
     */
    async searchServer() {
        const q = this.state.q.trim();
        if (CFStore.mode !== 'api' || q.length < 2) {
            this.state.found = null;
            this.state.searchNote = '';
            this.render();
            return;
        }
        this.state.searchNote = 'กำลังค้น…';
        this.render();
        try {
            const res = await CFApi.get('/api/orders/search?limit=100&q=' + encodeURIComponent(q));
            this.state.found = res.orders;
            this.state.searchNote = res.total > res.orders.length
                ? `พบ ${res.total} รายการ · แสดง ${res.orders.length} รายการแรก`
                : `พบ ${res.total} รายการ (ค้นย้อนหลังทั้งหมด)`;
        } catch (err) {
            // ค้นไม่ได้ต้องไม่ทำให้หน้าใช้ไม่ได้ — ถอยไปค้นในที่ที่มีอยู่
            this.state.found = null;
            this.state.searchNote = 'ค้นย้อนหลังไม่ได้ — แสดงเฉพาะที่โหลดไว้';
        }
        this.render();
    },

    render() {
        const e = CFApp.esc;
        const all = CFStore.all('orders');
        const list = this.filtered();

        document.getElementById('listCount').textContent =
            this.state.searchNote || (list.length + ' รายการ');

        document.getElementById('pillTabs').innerHTML = this.FILTERS.map((f) => `
            <button class="ds-pilltab ${f.key === this.state.filter ? 'active' : ''}"
                    data-filter="${f.key}" onclick="OrdersPage.setFilter('${f.key}')">
                ${f.label} <span class="tab-count">${all.filter(f.test).length}</span>
            </button>`).join('');

        // การ์ดเรียบแบบ cafeflow: เลขคิว + ยอด · จุดสีสถานะ + เวลา · รายละเอียดตัวเล็ก
        const TONE = { 'sip-chip-danger': 'danger', 'sip-chip-active': 'warn', 'sip-chip-success': 'ok',
                       'sip-chip-progress': 'info', 'sip-chip-muted': 'muted' };
        document.getElementById('listContainer').innerHTML = list.length ? list.map((o) => {
            const st = CF_STATUS[o.status] || { label: o.status, chip: 'sip-chip-muted' };
            const n = o.itemCount != null ? o.itemCount : CFOrders.items(o.id).length;
            const bits = [n + ' รายการ'];
            if (o.serviceMode === 'OPEN_TABLE') bits.push('เปิดโต๊ะ');
            if (o.customerName) bits.push('คุณ ' + o.customerName);
            if (o.diningOption === 'TAKE_AWAY') bits.push('กลับบ้าน');
            else if (o.diningOption === 'DINE_IN') bits.push('ทานที่ร้าน');
            return `<div class="cf-lc ${o.id === this.state.selectedId ? 'active' : ''}"
                         onclick="OrdersPage.select('${o.id}')">
                <div class="cf-lc-r1">
                    <span class="cf-lc-no">${e(o.orderNo)}</span>
                    <span class="cf-lc-amt">${CFApp.baht(o.total)}</span>
                </div>
                <div class="cf-lc-r2">
                    <span class="cf-lc-status ${TONE[st.chip] || 'muted'}"><i></i>${e(st.label)}</span>
                    <span class="cf-lc-time">${CFApp.time(o.createdAt)}</span>
                </div>
                <div class="cf-lc-r3">${bits.join(' · ')}</div>
            </div>`;
        }).join('') : this.emptyListHtml();

        this.renderDetail();
        CFApp.applyRoleGate();
        refreshIcons();
    },

    /** รายการว่าง — บอกเหตุผล + ทางไปต่อ แทน "ไม่พบออเดอร์" เฉย ๆ */
    emptyListHtml() {
        if (this.state.q.trim()) return '<div class="cf-ol-empty">ไม่พบออเดอร์ที่ตรงกับคำค้น</div>';
        if (this.state.filter !== 'all') {
            return `<div class="cf-ol-empty">ไม่มีออเดอร์ในกลุ่มนี้
                <button class="btn btn-outline btn-sm" onclick="OrdersPage.setFilter('all')">ดูทั้งหมด</button></div>`;
        }
        return '<div class="cf-ol-empty"><i data-lucide="receipt-text" class="icon-lg"></i>ยังไม่มีออเดอร์</div>';
    },

    ago(iso) {
        const m = Math.max(0, Math.floor(CFApp.elapsedMin(iso)));
        if (m < 60) return m + ' นาที';
        if (m < 60 * 24) return Math.floor(m / 60) + ' ชม.';
        return Math.floor(m / 60 / 24) + ' วัน';
    },

    setFilter(k) { this.state.filter = k; this.render(); },
    setQuery(v) {
        this.state.q = v;
        this.state.found = null;          // ผลเก่าใช้ไม่ได้แล้ว ต้องไม่ค้างให้เห็น
        this.render();                    // วาดทันทีจากที่มีอยู่ ไม่ให้ช่องค้นหาหน่วง
        // หน่วงก่อนยิงเซิร์ฟเวอร์ ไม่งั้นพิมพ์ "อเมริกาโน" ยิงไป 9 ครั้ง
        clearTimeout(this._qTimer);
        this._qTimer = setTimeout(() => this.searchServer(), 350);
    },
    setGroup(v)  { this.state.group = v; this.render(); },
    toggleLeft() { document.getElementById('shell').classList.toggle('left-collapsed'); },

    select(id) {
        this.state.selectedId = id;
        this.state.slipStation = null;
        this.render();

        // ออเดอร์ที่ค้นเจอจากเซิร์ฟเวอร์อาจอยู่นอกหน้าต่าง cache — ต้องดึงรายละเอียดมาก่อน
        // ไม่งั้นกดแล้วแผงขวาว่างเปล่าโดยไม่บอกอะไร
        if (CFStore.mode === 'api' && !CFStore.byId('orders', id)) {
            CFApi.get('/api/orders/' + encodeURIComponent(id))
                .then((patch) => {
                    CFStore.hydrate(patch);
                    if (this.state.selectedId === id) this.render();
                })
                .catch(() => showToast('โหลดรายละเอียดออเดอร์ไม่สำเร็จ', 'error'));
        }
    },

    /* ══════════════════════════════════════════════════════
       DETAIL
       ══════════════════════════════════════════════════════ */
    renderDetail() {
        const e = CFApp.esc;
        const id = this.state.selectedId;
        const o = id ? CFStore.byId('orders', id) : null;

        document.getElementById('emptyState').style.display = o ? 'none' : '';
        document.getElementById('detailWrap').style.display = o ? '' : 'none';

        if (!o) {
            document.getElementById('actionPane').innerHTML = '<div class="ds-empty-sm">ยังไม่ได้เลือกออเดอร์</div>';
            return;
        }

        /* ── context bar ── */
        // ไอคอนบอกทานที่ร้าน/กลับบ้าน — เลขออเดอร์ขึ้นต้น "A" ทุกใบ ไม่ได้บอกอะไร
        const away = o.diningOption === 'TAKE_AWAY';
        const av = document.getElementById('ctxAvatar');
        av.classList.toggle('cf-av-away', away);
        av.title = away ? 'กลับบ้าน' : 'ทานที่ร้าน';
        av.innerHTML = `<i data-lucide="${away ? 'shopping-bag' : 'utensils'}"></i>`;
        document.getElementById('ctxNo').textContent = o.orderNo;
        document.getElementById('ctxChip').innerHTML = CFApp.statusChip(o.status);
        const ended = ['COMPLETED', 'CANCELLED', 'VOIDED', 'REFUNDED'].includes(o.status);
        const fact = (label, value, cls) => `<span class="cf-fact ${cls || ''}"><small>${label}</small><b>${value}</b></span>`;
        document.getElementById('ctxFacts').innerHTML =
            fact('ยอด', CFApp.baht(o.total), 'big') +
            fact('สั่งเมื่อ', e(CFApp.dateTime(o.createdAt)) +
                 (ended ? '' : ` <em>· ผ่านไป ${this.ago(o.createdAt)}</em>`) +
                 (o.kioskId ? ` <em>· ${e(o.kioskId)}</em>` : ''));

        // การ์ดเตือนโผล่เฉพาะตอนที่การชำระมีปัญหา
        const alertNeeded = ['PAYMENT_REVIEW', 'PAYMENT_TIMEOUT', 'PAYMENT_FAILED'].includes(o.status);
        document.getElementById('ctxAside').innerHTML = alertNeeded ? `
            <div class="ds-alert-card" onclick="location.href='cashier.html'">
                <i data-lucide="alert-triangle" class="ac-ico"></i>
                <div class="ac-body">
                    <span class="ac-label">ต้องตรวจสอบ</span>
                    <strong>${e(CFApp.statusLabel(o.status))}</strong>
                </div>
                <i data-lucide="chevron-right" class="ac-view"></i>
            </div>` : '';

        /* ── §7 stepper ──
           สถานะย่อยของการชำระ (รอเงินสด / รอ QR / หมดเวลา / รอตรวจสอบ) ยุบเป็นขั้นเดียว
           ไม่งั้นออเดอร์ที่รอชำระอยู่จะไม่มีขั้นไหน active เลย */
        const STEPS = [
            { label: 'สั่ง',        states: ['ORDER_CONFIRMED'], at: 'createdAt' },
            { label: 'รับเงิน',     states: ['WAITING_CASH', 'WAITING_PAYMENT', 'PAYMENT_TIMEOUT', 'PAYMENT_REVIEW', 'PAYMENT_FAILED', 'PAID'], at: 'paidAt' },
            { label: 'เข้าครัว',    states: ['SENT_TO_KITCHEN'], at: 'sentAt' },
            { label: 'กำลังเตรียม', states: ['PREPARING'], at: 'preparingAt' },
            { label: 'พร้อมรับ',    states: ['READY'], at: 'readyAt' },
            { label: 'ส่งมอบ',      states: ['SERVED'], at: 'servedAt' },
            { label: 'เสร็จ',       states: ['COMPLETED'], at: 'completedAt' },
        ];
        const dead = ['CANCELLED', 'VOIDED', 'REFUNDED'];
        const pos = STEPS.findIndex((s) => s.states.includes(o.status));
        const ts = o.ts || {};
        const trouble = ['PAYMENT_TIMEOUT', 'PAYMENT_REVIEW', 'PAYMENT_FAILED'].includes(o.status);

        document.getElementById('stepper').innerHTML = dead.includes(o.status)
            ? `<div class="cf-steps-dead"><i data-lucide="x-circle" class="icon-sm"></i>
                 ${e(CFApp.statusLabel(o.status))}${o.cancelReason ? ' — ' + e(o.cancelReason) : ''}</div>`
            : STEPS.map((s, i) => {
                const done = pos >= 0 && (i < pos || (i === pos && o.status === 'COMPLETED'));
                const cur = i === pos && !done;
                const at = ts[s.at] || (i === 0 ? o.createdAt : null);
                const cls = done ? 'done' : cur ? (trouble ? 'cur warn' : 'cur') : '';
                return `<div class="cf-step ${cls}">
                    <span class="cf-step-dot">${done ? '<i data-lucide="check"></i>' : i + 1}</span>
                    <span class="cf-step-label">${e(s.label)}</span>
                    <span class="cf-step-time">${cur ? (trouble ? e(CFApp.statusLabel(o.status)) : 'ตอนนี้') : ''}</span>
                </div>`;
            }).join('');

        this.renderItems(o);
        this.renderPayment(o);
        this.renderAudit(o);
        this.renderActions(o);
    },

    renderItems(o) {
        const e = CFApp.esc;
        const items = CFOrders.items(o.id);

        const rollup = Object.keys(o.stationStatus || {}).map((st) => {
            const ready = o.stationStatus[st] === 'READY';
            return `<span class="sip-chip ${ready ? 'sip-chip-success' : 'sip-chip-progress'}">
                        ${e(CFApp.stationLabel(st))} · ${ready ? 'พร้อม' : 'กำลังทำ'}</span>`;
        }).join(' ');

        document.getElementById('tabItems').innerHTML = `
            ${rollup ? `<div class="ds-chips" style="margin-bottom:12px">${rollup}</div>` : ''}
            <div class="table-responsive">
                <table class="data-table compact">
                    <thead><tr>
                        <th>สินค้า</th><th class="cf-right">จำนวน</th><th class="cf-right">รวม</th>
                    </tr></thead>
                    <tbody>
                        ${items.map((i) => `<tr>
                            <td class="td-name">${e(i.nameSnapshot)}${e(CFApp.serveSuffix(i.serveType))}
                                ${CFApp.modsText(i) ? `<div class="td-sub cf-it-mods">${e(CFApp.modsText(i))}</div>` : ''}
                                ${i.qty > 1 ? `<div class="td-sub">฿${CFApp.money(i.unitPrice)} / หน่วย</div>` : ''}</td>
                            <td class="cf-right cf-num">${i.qty}</td>
                            <td class="cf-right cf-money">${CFApp.money(i.unitPrice * i.qty)}</td>
                        </tr>`).join('')}
                        <tr class="cf-it-total">
                            <td colspan="2" class="cf-right td-name">ยอดสุทธิ</td>
                            <td class="cf-right td-name cf-money">${CFApp.money(o.total)}</td>
                        </tr>
                    </tbody>
                </table>
            </div>`;
    },

    renderPayment(o) {
        const e = CFApp.esc;
        const p = CFOrders.payment(o.id);
        const card = document.getElementById('payCard');
        if (card) card.style.display = p ? '' : 'none';   // ไม่มีรายการชำระ = ซ่อนทั้งกล่อง ไม่โชว์กล่องว่าง
        if (!p) {
            const ps0 = document.getElementById('payStatus');
            if (ps0) { ps0.textContent = ''; ps0.className = 'cf-pay-badge'; }
            document.getElementById('tabPayment').innerHTML = '';
            return;
        }
        const ps = document.getElementById('payStatus');
        if (ps) {
            const bad = ['REFUNDED', 'FAILED', 'VOIDED'].includes(String(p.status).toUpperCase());
            ps.className = 'cf-pay-badge ' + (bad ? 'bad' : String(p.status).toUpperCase() === 'PAID' || String(p.status).toUpperCase() === 'SUCCESS' ? 'ok' : '');
            ps.textContent = p.status;
        }
        const kv = (label, value) => `<div class="cf-kv"><span>${label}</span><b>${value}</b></div>`;
        document.getElementById('tabPayment').innerHTML = `<div class="cf-kvgrid">
                ${kv('วิธีชำระ', p.method === 'CASH' ? 'เงินสด' : 'QR / โอน')}
                ${Number(p.amount) !== Number(o.total) ? kv('ยอดชำระ', CFApp.baht(p.amount)) : ''}
                ${p.method === 'CASH' ? kv('รับเงิน', p.received != null ? CFApp.baht(p.received) : '—') : ''}
                ${p.method === 'CASH' ? kv('เงินทอน', p.change != null ? CFApp.baht(p.change) : '—') : ''}
                ${p.method === 'QR' ? kv('ธนาคาร', e(p.bank || '—')) : ''}
                ${p.method === 'QR' ? kv('เลขอ้างอิง', `<span class="cf-kv-ref" title="${e(p.ref || '')}">${e(p.ref || '—')}</span>`) : ''}
                ${p.method === 'QR' ? kv('เวลาทำรายการ', p.txAt ? CFApp.dateTime(p.txAt) : '—') : ''}
                ${kv('ตรวจโดย', e(p.verifyMethod === 'CAMERA' ? 'กล้อง (สแกนสลิป)' : p.verifyMethod === 'GATEWAY' ? 'ระบบ Beam'
                    : p.verifyMethod === 'STAFF' ? 'พนักงาน' : '—'))}
                ${kv('ผู้ยืนยัน', e(CFApp.actorName(p.verifiedBy)))}
                ${p.overrideBy ? kv('ยืนยันแทนระบบโดย', e(CFApp.actorName(p.overrideBy))) : ''}
                ${p.overrideBy ? kv('เวลาที่ยืนยันแทน', CFApp.dateTime(p.overrideAt)) : ''}
                ${p.overrideBy ? kv('เหตุผลที่ยืนยันแทน', e(p.overrideReason || '—')) : ''}
            </div>`;
    },

    renderAudit(o) {
        const e = CFApp.esc;
        const every = CFOrders.historyOf(o.id);
        // เหตุการณ์สำคัญ = เปลี่ยนสถานะ · พิมพ์ · ยืนยันแทนระบบ — ที่เหลือ (CHARGE_STARTED ฯลฯ) เป็นของฝ่ายเทคนิค
        const key = (a) => a.newStatus || ['PRINT', 'PAYMENT_OVERRIDE'].includes(a.eventType);
        const hidden = every.length - every.filter(key).length;
        const logs = this.state.histAll ? every : every.filter(key);
        document.getElementById('auditBadge').textContent = every.filter(key).length;

        const variant = (a) => {
            if (['CANCELLED', 'VOIDED', 'REFUNDED', 'PAYMENT_FAILED'].includes(a.newStatus)) return 'danger';
            if (['PAID', 'READY', 'COMPLETED'].includes(a.newStatus)) return 'success';
            if (['PRINT', 'PAYMENT_OVERRIDE', 'PAYMENT_TIMEOUT'].includes(a.eventType)) return 'warning';
            return 'info';
        };

        document.getElementById('auditList').innerHTML = logs.length ? logs.map((a) => `
            <div class="ds-timeline-item ${variant(a)}">
                <div class="flex flex-between gap-md">
                    <strong>${e(a.newStatus ? CFApp.statusLabel(a.newStatus) : DashLabel(a.eventType))}</strong>
                    <span class="ds-timeline-time">${CFApp.timeSec(a.ts)}</span>
                </div>
                <div class="text-muted">
                    ${e([CFApp.actorName(a.actor), a.device, a.reason].filter((x) => x && String(x).trim()).join(' · '))}
                </div>
            </div>`).join('') : '<div class="ds-empty-sm">ยังไม่มีประวัติ</div>';
        if (hidden > 0 || this.state.histAll) {
            document.getElementById('auditList').insertAdjacentHTML('beforeend',
                `<button type="button" class="cf-hist-more" onclick="OrdersPage.toggleHistAll()">
                    ${this.state.histAll ? 'ซ่อนรายการเชิงเทคนิค' : 'แสดงรายการเชิงเทคนิคอีก ' + hidden + ' รายการ'}</button>`);
        }
    },
    toggleHistAll() { this.state.histAll = !this.state.histAll; this.render(); },

    /* ══════════════════════════════════════════════════════
       ACTIONS (แผงขวา)
       ══════════════════════════════════════════════════════ */
    renderActions(o) {
        const e = CFApp.esc;
        const stations = Object.keys(o.stationStatus || {});
        const station = this.state.slipStation && stations.includes(this.state.slipStation)
            ? this.state.slipStation : stations[0];

        // ปุ่มสร้างจาก CF_FLOW เท่านั้น — ปุ่มที่กดแล้วพังจึงไม่มีทางโผล่
        const nexts = CFOrders.nextStates(o).filter((s) => !CF_REASON_REQUIRED.includes(s));
        const destructive = CFOrders.nextStates(o).filter((s) => CF_REASON_REQUIRED.includes(s));
        // บิลที่รอเงิน (สด/โอน/สลิป) ทำต่อที่หน้ารับเงิน · สถานะอื่นยังเปลี่ยนได้ที่นี่
        const toCashier = ['WAITING_CASH', 'WAITING_PAYMENT', 'PAYMENT_TIMEOUT', 'PAYMENT_REVIEW'].includes(o.status);

        // เงื่อนไขเดียวกับ /queue-ticket: บิลจ่ายก่อนที่รอชำระหรือชำระแล้ว
        const canTicket = CFAuth.can('PAY_RECEIVE') && o.serviceMode !== 'OPEN_TABLE' && (CFDocs.canReceipt(o) ||
            ['WAITING_CASH', 'PAYMENT_REVIEW', 'WAITING_PAYMENT', 'PAYMENT_TIMEOUT', 'PAYMENT_FAILED'].includes(o.status));

        document.getElementById('actionPane').innerHTML = `
            <div class="ds-section-label" style="padding:0 16px">เอกสาร</div>
            <div class="cf-act-card">
                <button class="btn btn-outline" ${CFDocs.canReceipt(o) ? '' : 'disabled title="ยังไม่ได้ชำระเงิน หรือถูกยกเลิก"'} onclick="CFDocs.previewReceipt('${o.id}')">
                    <i data-lucide="receipt" class="icon-sm"></i> ใบเสร็จรับเงิน
                    ${o.reprintCount ? `<span class="sip-chip sip-chip-amber">พิมพ์แล้ว ${o.reprintCount}</span>` : ''}
                </button>
                ${canTicket ? `<button class="btn btn-outline" onclick="OrdersPage.printQueueTicket('${o.id}')">
                    <i data-lucide="ticket" class="icon-sm"></i> พิมพ์บัตรคิวซ้ำ</button>` : ''}
                ${stations.length ? `
                <div class="cf-act-sub">
                    <select class="sip-select" onchange="OrdersPage.setSlipStation(this.value)">
                        ${stations.map((st) => `<option value="${st}" ${st === station ? 'selected' : ''}>${e(CFApp.stationLabel(st))}</option>`).join('')}
                    </select>
                    <button class="btn btn-outline" onclick="CFDocs.previewKitchenSlip('${o.id}','${station}')">
                        <i data-lucide="printer" class="icon-sm"></i> สลิปครัว
                    </button>
                </div>` : ''}
            </div>

            ${toCashier ? (CFAuth.can('PAY_RECEIVE') ? `
            <div class="ds-actions cf-stack">
                <a class="btn btn-primary" href="cashier.html?order=${encodeURIComponent(o.id)}"><i data-lucide="banknote" class="icon-sm"></i> ไปรับเงิน</a>
            </div>` : '<div class="cf-ended-note">รอรับเงินที่หน้ารับเงิน</div>') : nexts.length ? `
            <div class="ds-section-label" style="padding:0 16px">เปลี่ยนสถานะ</div>
            <div class="ds-actions cf-stack">
                ${nexts.map((s, i) => `
                    <button class="btn ${s === 'PAID' || i === 0 ? 'btn-primary' : 'btn-outline'}"
                            onclick="OrdersPage.go('${s}')">${e(CF_ACTION_LABEL[s] || s)}</button>`).join('')}
            </div>` : (destructive.length ? '' : '<div class="cf-ended-note">ออเดอร์นี้สิ้นสุดแล้ว — ไม่มีสถานะถัดไป</div>')}

            ${destructive.length ? `
            <div data-role-gate="ADMIN MANAGER">
                <div class="ds-section-label" style="padding:0 16px">จัดการพิเศษ</div>
                <div class="ds-actions cf-stack">
                    ${destructive.map((s) => `
                        <button class="btn btn-outline cf-btn-danger" onclick="OrdersPage.openReason('${s}')">
                            ${e(CF_ACTION_LABEL[s] || s)}</button>`).join('')}
                </div>
                <div class="ds-note" style="margin:0 16px">
                    ทุกรายการต้องระบุเหตุผล และจะถูกบันทึกไว้ในประวัติ
                </div>
            </div>` : ''}`;

        CFApp.applyRoleGate(document.getElementById('actionPane'));
    },

    setSlipStation(st) { this.state.slipStation = st; },

    async printQueueTicket(orderId) {
        try {
            const r = await CFApi.post('/api/orders/' + encodeURIComponent(orderId) + '/queue-ticket', {});
            showToast('ส่งบัตรคิวไปพิมพ์แล้ว' + (r.printer ? ' · ' + r.printer.name : ''), 'success');
        } catch (err) { showToast(err.message || 'พิมพ์บัตรคิวไม่สำเร็จ', 'error', 4000); }
    },

    async go(status) {
        if (await CFOrders.transition(this.state.selectedId, status)) {
            showToast('เปลี่ยนสถานะเป็น "' + CFApp.statusLabel(status) + '" แล้ว', 'success');
        }
    },

    /* ── drawer เหตุผล: เก็บเหตุผลก่อน แล้วค่อย confirm ──
       ทำสลับกันไม่ได้ เพราะ Drawer.confirm resolve true เมื่อกด Enter */
    openReason(status) {
        const e = CFApp.esc;
        const o = CFStore.byId('orders', this.state.selectedId);
        this._reason = { status, text: '' };

        const presets = {
            CANCELLED: ['ลูกค้ายกเลิก', 'รอนานเกินไป', 'สั่งผิดรายการ', 'สินค้าหมด'],
            VOIDED:    ['กดผิด', 'ออเดอร์ซ้ำ', 'ทดสอบระบบ'],
            REFUNDED:  ['ชงผิดรายการ', 'สินค้าไม่ได้คุณภาพ', 'ลูกค้าขอคืนเงิน'],
            PAYMENT_FAILED: ['สลิปไม่ถูกต้อง', 'ยอดไม่ตรง', 'ไม่พบรายการเข้าบัญชี'],
        }[status] || [];

        Drawer.open({
            title: (CF_ACTION_LABEL[status] || status) + ' — ' + e(o.orderNo),
            width: '480px',
            contentHtml: `
                <div class="sip-banner sip-banner-warning" style="margin-bottom:12px">
                    <i data-lucide="alert-triangle" class="icon-sm"></i>
                    การกระทำนี้ย้อนกลับไม่ได้ และจะถูกบันทึกพร้อมชื่อผู้ทำรายการ
                </div>
                <div class="ds-section-label">เหตุผล (บังคับ)</div>
                <textarea class="sip-textarea" id="rsText" rows="3"
                          placeholder="ระบุเหตุผล" oninput="OrdersPage.onReasonInput(this.value)"></textarea>
                <div class="ds-chips">
                    ${presets.map((r) => `<button type="button" class="ds-chip-suggest"
                        onclick="OrdersPage.pickReason('${e(r)}')">${e(r)}</button>`).join('')}
                </div>
                <div class="ds-note" style="margin-top:12px">
                    ออเดอร์ ${e(o.orderNo)} · ${CFApp.baht(o.total)} · ${e(o.kioskId)}
                </div>`,
            footerHtml: `
                <button class="btn btn-outline" onclick="Drawer.close()">ยกเลิก</button>
                <button class="btn btn-danger" id="btnReason" disabled onclick="OrdersPage.commitReason()">
                    ${e(CF_ACTION_LABEL[status] || status)}
                </button>`,
            onOpen: () => refreshIcons(),
        });
    },

    onReasonInput(v) {
        this._reason.text = v;
        const b = document.getElementById('btnReason');
        if (b) b.disabled = !v.trim();
    },

    pickReason(r) {
        document.getElementById('rsText').value = r;
        this.onReasonInput(r);
    },

    async commitReason() {
        const { status, text } = this._reason;
        if (!text.trim()) return;
        if (document.activeElement) document.activeElement.blur();

        const o = CFStore.byId('orders', this.state.selectedId);
        const ok = await Drawer.confirm({
            title: (CF_ACTION_LABEL[status] || status) + '?',
            message: 'ออเดอร์ ' + o.orderNo + ' · ' + CFApp.baht(o.total),
            lines: [text],
            confirmText: CF_ACTION_LABEL[status] || 'ยืนยัน', danger: true,
        });
        if (!ok) return;

        if (await CFOrders.transition(this.state.selectedId, status, { reason: text })) {
            Drawer.close();
            showToast('บันทึกแล้ว', 'success');
        }
    },

    boot() {
        CFApp.boot({ page: 'orders' });
        const first = CFStore.all('orders')[0];
        if (first) this.state.selectedId = first.id;
        this.render();
        CFStore.subscribe(() => this.render());
    },
};

/** ป้ายชื่อเหตุการณ์ — ใช้ร่วมกับ dashboard */
function DashLabel(ev) {
    return (window.DashPage && DashPage.eventLabel) ? DashPage.eventLabel(ev) : ({
        ORDER_CREATED: 'สร้างออเดอร์', PAYMENT_RECEIVED: 'รับชำระเงินสด',
        PAYMENT_VERIFIED: 'ยืนยันการชำระ', PAYMENT_OVERRIDE: 'ยืนยันโดยพนักงาน',
        PAYMENT_TIMEOUT: 'หมดเวลาชำระ', STATION_READY: 'สถานีพร้อม',
        PRINT: 'พิมพ์เอกสาร', STATUS_CHANGE: 'เปลี่ยนสถานะ',
        PRODUCT_UPDATE: 'แก้ไขสินค้า', SHIFT_CLOSE: 'ปิดรอบ',
    }[ev] || ev);
}

window.OrdersPage = OrdersPage;
CFBoot.ready(() => OrdersPage.boot());
