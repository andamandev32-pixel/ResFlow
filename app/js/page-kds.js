/** ResFlow — จอครัว KDS (§20, §21)
 *  ผังและพฤติกรรมตาม cafeflow: แท็บสถานีบนหัว · โหมดจอครัว · รวมที่ต้องทำ (All Day) · ตั๋วใหม่กะพริบ ·
 *  แตะรายการเพื่อติ๊ก · พร้อมเสิร์ฟมี 5 วิให้ย้อนกลับ
 *  ของ ResFlow: ตั๋ว = บิล × รอบ (key = orderId#roundNo) · ปุ่มพร้อมเสิร์ฟส่ง roundNo เสมอ */
const KdsPage = {

    state: { station: 'ALL' },   // ALL = ทุกสถานีรวมกัน (ตั๋วแยกตามสถานี)

    /** กุญแจของตั๋ว — บิลเดียวกันคนละรอบเป็นคนละตั๋ว */
    tk(orderId, roundNo, station) { return orderId + '#' + roundNo + '#' + station; },

    render() {
        const e = CFApp.esc;
        const s = CFStore.settings();
        const counts = CFKpi.stationCounts();

        /* ── แท็บสถานี — "ทั้งหมด" + ทุกสถานี · ตัวเลข = ตั๋วค้าง ── */
        const st = this.state.station;
        const total = Object.keys(counts).reduce((n, k) => n + counts[k], 0);
        const pill = (k, label, n) => `<button type="button" class="cf-kds-tab ${k === st ? 'active' : ''} ${n ? '' : 'is-none'}" onclick="KdsPage.setStation('${k}')">
                ${e(label)} <span class="cf-kds-tab-n">${n}</span></button>`;
        document.getElementById('stationTabs').innerHTML = pill('ALL', 'ทั้งหมด', total) +
            Object.keys(CF_STATIONS).map((k) => pill(k, CF_STATIONS[k].label, counts[k])).join('');

        const keys = st === 'ALL' ? Object.keys(CF_STATIONS) : [st];
        const queue = keys.flatMap((k) => CFKpi.queueFor(k).map((t) => Object.assign({ st: k }, t)))
            .sort((a, b) => new Date(a.since) - new Date(b.since));
        document.getElementById('stClock').textContent = new Date().toLocaleTimeString('th-TH', { timeZone: 'Asia/Bangkok', hour: '2-digit', minute: '2-digit' });
        this.paintFocusBtn();

        /* ── บอร์ดตั๋ว ── */
        const board = document.getElementById('board');
        const itemsOf = (t) => CFOrders.items(t.order.id).filter((i) => i.station === t.st && i.itemStatus !== 'VOID'
                                                                     && (i.roundNo || 1) === t.roundNo);
        this.trackChanges(queue, itemsOf);
        this.renderAllDay(queue, itemsOf);

        if (!queue.length) {
            board.innerHTML = `<div class="ds-empty-state cf-span-all">
                <div class="ds-empty-state-icon"><i data-lucide="coffee"></i></div>
                <div class="ds-empty-state-title">ไม่มีตั๋วค้าง</div>
                <div class="ds-empty-state-desc">ตั๋วใหม่จะขึ้นเองเมื่อรับชำระเงิน หรือเมื่อโต๊ะสั่งเพิ่ม</div>
            </div>`;
            refreshIcons();
            return;
        }

        const now = Date.now();
        board.innerHTML = queue.map((t) => {
            const o = t.order;
            const key = this.tk(o.id, t.roundNo, t.st);
            const items = itemsOf(t);
            const since = t.since;
            const done = this.doneSet(o.id);

            // สถานีอื่นของรอบเดียวกันที่ยังไม่พร้อม — §21 ต้องเห็นว่ารออะไรอยู่
            const pending = Object.keys(t.stations || {})
                .filter((x) => st !== 'ALL' && x !== t.st && t.stations[x] !== 'READY');
            // โต๊ะ: บิลเปิดโต๊ะ "โต๊ะ A1 · รอบ 2" · บิลจ่ายก่อนที่ลูกค้ากรอกเลขไว้ "ส่งที่ 12"
            const where = o.serviceMode === 'OPEN_TABLE'
                ? (o.tableLabel ? `โต๊ะ ${e(o.tableLabel)} · รอบ ${t.roundNo}` : `${e(o.orderNo)} · รอบ ${t.roundNo}`)   // ยังไม่ผูกโต๊ะ: เลขบิลเป็นคิว
                : (o.tableLabel ? `ส่งที่ ${e(o.tableLabel)}` : '');

            const pend = this._pending && this._pending[key];
            const flash = this._flash && this._flash[key];
            const isFlash = flash && flash.until > now;
            const title = o.serviceMode === 'OPEN_TABLE' ? where : e(o.orderNo);
            const sub = o.serviceMode === 'OPEN_TABLE' ? (o.customerName ? 'คุณ ' + e(o.customerName) : '') : where;
            return `<div class="cf-kds-card ${pend ? 'is-pending' : ''} ${isFlash ? 'is-flash' : ''}" data-age-target>
                <div class="cf-kds-top">
                    <div class="cf-kds-no">${title}
                        ${isFlash ? `<span class="cf-kds-new">${flash.kind === 'changed' ? 'แก้ไข' : 'ใหม่'}</span>` : ''}</div>
                    <div class="cf-kds-timer"><span data-mins="${since}">—</span>
                        <button type="button" class="cf-kds-slip" title="ดูสลิปครัว" aria-label="ดูสลิปครัว"
                                onclick="CFDocs.previewKitchenSlip('${o.id}','${t.st}',${t.roundNo})"><i data-lucide="printer" class="icon-sm"></i></button></div>
                    <i hidden data-since="${since}"></i>
                </div>
                <div class="cf-kds-stline"><b>${e(CFApp.stationLabel(t.st))}</b> · <span data-wait="${since}">รอทำ</span>${sub ? ' · ' + sub : ''}
                    ${o.diningOption === 'TAKE_AWAY' ? ' · ' + CFApp.diningLabel('TAKE_AWAY') : ''}</div>

                <!-- แตะรายการ = ทำจานนั้นเสร็จ (ติ๊กในเครื่องนี้) · ครบทุกรายการ = กดพร้อมเสิร์ฟให้เอง (ยังย้อนได้ 5 วิ) -->
                <ul class="cf-kds-items">
                    ${items.map((i) => `<li class="cf-kds-li ${done.has(i.id) ? 'is-done' : ''}" ${pend ? '' : `onclick="KdsPage.tick('${o.id}',${t.roundNo},'${i.id}','${t.st}')"`}>
                        <div>
                            <div class="cf-kds-item">${i.qty}× ${e(i.nameSnapshot)}${e(CFApp.serveSuffix(i.serveType))}</div>
                            ${(i.mods || []).length ? `<div class="cf-kds-mods">${(i.mods || []).map((m) => e(m.label)).join(' · ')}</div>` : ''}
                        </div>
                    </li>`).join('')}
                </ul>
                ${pending.length ? `<div class="cf-kds-wait">รออีก ${pending.length} สถานี: ${pending.map((x) => e(CFApp.stationLabel(x))).join(', ')}</div>` : ''}

                ${pend ? `
                <div class="cf-kds-undo">
                    <span><i data-lucide="check" class="icon-sm"></i> พร้อมเสิร์ฟใน <b id="kdsUndo-${key}">${this.pendLeft(key)}</b></span>
                    <button class="btn btn-outline btn-sm" onclick="KdsPage.undo('${o.id}',${t.roundNo},'${t.st}')">
                        <i data-lucide="undo-2" class="icon-sm"></i> ย้อนกลับ</button>
                </div>` : `
                <div class="cf-kds-acts">
                    <button class="btn btn-primary cf-kds-ready" onclick="KdsPage.ready('${o.id}', ${t.roundNo}, '${t.st}')">
                        <i data-lucide="bell-ring" class="icon-sm"></i> พร้อมเสิร์ฟ
                    </button>
                </div>`}
            </div>`;
        }).join('');

        CFApp.tickNow();   // สลับคลาสอายุทันที
        this.paintMins();
        refreshIcons();
    },

    /** รวมที่ต้องทำทั้งสถานี (All Day count) — นับเฉพาะรายการที่ยังไม่ติ๊ก รวมทุกรอบ/ทุกบิล */
    renderAllDay(queue, itemsOf) {
        const el = document.getElementById('allDay');
        const acc = new Map();
        queue.forEach((t) => {
            if (this._pending && this._pending[this.tk(t.order.id, t.roundNo, t.st)]) return;   // กำลังส่งพร้อมเสิร์ฟ = ทำเสร็จแล้ว
            const done = this.doneSet(t.order.id);
            itemsOf(t).forEach((i) => {
                if (done.has(i.id)) return;
                const k = i.nameSnapshot + CFApp.serveSuffix(i.serveType);
                acc.set(k, (acc.get(k) || 0) + i.qty);
            });
        });
        const rows = [...acc.entries()].sort((a, b) => b[1] - a[1]);
        el.hidden = !rows.length;
        el.innerHTML = rows.length ? `<span class="cf-kds-allday-label">ต้องทำรวม</span>` +
            rows.map(([name, n]) => `<span class="cf-kds-allday-chip"><b>${n}</b> ${CFApp.esc(name)}</span>`).join('') : '';
    },

    /** ตั๋วใหม่ / ตั๋วที่ถูกแก้ → กะพริบ + ป้าย "ใหม่"/"แก้ไข" 8 วิ · เปิดหน้าครั้งแรกไม่กะพริบทั้งบอร์ด */
    FLASH_MS: 8000,
    trackChanges(queue, itemsOf) {
        this._seen = this._seen || new Map();
        this._seenSt = this._seenSt || new Set();
        this._flash = this._flash || {};
        const st = this.state.station;
        const first = !this._seenSt.has(st);
        const now = Date.now();
        queue.forEach((t) => {
            const sig = itemsOf(t).map((i) => i.id + ':' + i.qty + ':' + (i.mods || []).map((m) => m.label).join('|')).join(',');
            const key = this.tk(t.order.id, t.roundNo, t.st);
            const sk = st + ':' + key;
            const prev = this._seen.get(sk);
            if (!first && prev !== sig) {
                this._flash[key] = { kind: prev == null ? 'new' : 'changed', until: now + this.FLASH_MS };
                clearTimeout(this._flashT);
                this._flashT = setTimeout(() => this.render(), this.FLASH_MS + 100);   // เอาป้ายออกเมื่อหมดเวลา
            }
            this._seen.set(sk, sig);
        });
        this._seenSt.add(st);
    },

    /* ── ติ๊กทีละรายการ — เก็บในเครื่องนี้ (localStorage) ไม่ส่งเซิร์ฟเวอร์ · ตั๋วจบแล้วล้างทิ้งเอง ── */
    DONE_KEY: 'rf.kds.done',
    loadDone() {
        if (this._done) return this._done;
        try { this._done = JSON.parse(localStorage.getItem(this.DONE_KEY) || '{}') || {}; } catch { this._done = {}; }
        return this._done;
    },
    saveDone() {
        try { localStorage.setItem(this.DONE_KEY, JSON.stringify(this._done || {})); } catch { /* โหมดส่วนตัว */ }
    },
    doneSet(orderId) { return new Set(this.loadDone()[orderId] || []); },
    tick(orderId, roundNo, itemId, station) {
        const all = this.loadDone();
        const set = new Set(all[orderId] || []);
        if (set.has(itemId)) set.delete(itemId); else set.add(itemId);
        all[orderId] = [...set];
        this.saveDone();
        // ครบทุกรายการของสถานี+รอบนี้ → กดพร้อมเสิร์ฟให้เอง (มีปุ่มย้อนกลับ 5 วิ)
        const items = CFOrders.items(orderId).filter((i) => i.station === station && i.itemStatus !== 'VOID'
                                                          && (i.roundNo || 1) === roundNo);
        if (items.length && items.every((i) => set.has(i.id))) { this.ready(orderId, roundNo, station); return; }
        this.render();
    },
    /** ล้างติ๊กของบิลที่ไม่อยู่บนบอร์ดแล้ว */
    pruneDone() {
        const all = this.loadDone();
        const live = new Set(Object.keys(CF_STATIONS).flatMap((k) => CFKpi.queueFor(k).map((t) => t.order.id)));
        let changed = false;
        Object.keys(all).forEach((id) => { if (!live.has(id)) { delete all[id]; changed = true; } });
        if (changed) this.saveDone();
    },

    /** เวลารอบนตั๋ว "N นาที" + ป้ายสถานะตามอายุ — เดินแยกจาก render */
    paintMins() {
        const cfg = CFStore.settings();
        document.querySelectorAll('[data-mins]').forEach((el) => {
            const m = Math.floor(CFApp.elapsedMin(el.getAttribute('data-mins')));
            el.textContent = m + ' นาที';
        });
        document.querySelectorAll('[data-wait]').forEach((el) => {
            const m = CFApp.elapsedMin(el.getAttribute('data-wait'));
            el.textContent = m >= cfg.kdsWarnMin ? 'รอนาน' : 'รอทำ';
        });
    },

    setStation(st) { this.state.station = st; this.render(); },

    /** โหมดจอครัว — ซ่อนแถบเมนู ตั๋วใหญ่ขึ้น · จำต่อเครื่อง · ยังไม่เคยตั้ง = เปิดเองสำหรับบัญชีครัว */
    FOCUS_KEY: 'rf.kds.focus',
    focusOn() {
        let v = null;
        try { v = localStorage.getItem(this.FOCUS_KEY); } catch { /* ใช้ค่าเริ่มต้น */ }
        return v == null ? CFAuth.getRole() === 'KITCHEN' : v === '1';
    },
    toggleFocus() {
        const on = !document.body.classList.contains('cf-kitchen-mode');
        try { localStorage.setItem(this.FOCUS_KEY, on ? '1' : '0'); } catch { /* ไม่เป็นไร */ }
        document.body.classList.toggle('cf-kitchen-mode', on);
        this.paintFocusBtn();
        refreshIcons();
    },
    paintFocusBtn() {
        const on = document.body.classList.contains('cf-kitchen-mode');
        const b = document.getElementById('focusBtn');
        if (!b) return;
        b.innerHTML = `<i data-lucide="${on ? 'minimize-2' : 'maximize-2'}" class="icon-sm"></i>`;
        b.title = on ? 'ออกจากโหมดจอครัว — แสดงแถบเมนูกลับมา' : 'โหมดจอครัว — ซ่อนแถบเมนู สำหรับจอที่ตั้งในครัว';
        b.setAttribute('aria-label', b.title);
    },

    /** พร้อมเสิร์ฟ — หน่วง 5 วิก่อนส่งจริง กดพลาดกด "ย้อนกลับ" ได้ · ส่งจริงด้วย roundNo ของตั๋วเสมอ */
    UNDO_SEC: 5,
    ready(orderId, roundNo, station) {
        this._pending = this._pending || {};
        const key = this.tk(orderId, roundNo, station);
        if (this._pending[key]) return;
        this._pending[key] = {
            until: Date.now() + this.UNDO_SEC * 1000,
            timer: setTimeout(() => {
                delete this._pending[key];
                CFOrders.setStationReady(orderId, station, null, roundNo);
                this.render();
            }, this.UNDO_SEC * 1000),
        };
        this.startUndoTick();
        this.render();
    },
    undo(orderId, roundNo, station) {
        const key = this.tk(orderId, roundNo, station);
        const p = this._pending && this._pending[key];
        if (!p) return;
        clearTimeout(p.timer);
        delete this._pending[key];
        this.render();
    },
    pendLeft(key) {
        const p = this._pending && this._pending[key];
        return p ? Math.max(0, Math.ceil((p.until - Date.now()) / 1000)) : 0;
    },
    startUndoTick() {
        if (this._undoT) return;
        this._undoT = setInterval(() => {
            const keys = Object.keys(this._pending || {});
            if (!keys.length) { clearInterval(this._undoT); this._undoT = null; return; }
            keys.forEach((k) => { const el = document.getElementById('kdsUndo-' + k); if (el) el.textContent = this.pendLeft(k); });
        }, 250);
    },

    boot() {
        CFApp.boot({ page: 'kds' });
        // เฉพาะจอที่จับคู่แล้วหรือบัญชีครัว — เหมือนหน้าแคชเชียร์
        if (CFStore.mode === 'api') CFApi.startHeartbeat('KDS', CFAuth.getRole() === 'KITCHEN' ? 'BAR-KDS' : null);

        // เปิดจอครัวมาที่ "ทั้งหมด" เสมอ (ค่าเริ่มต้นของ state) — จะดูสถานีเดียวค่อยกดแท็บเอง
        document.body.classList.toggle('cf-kitchen-mode', this.focusOn());

        this.render();
        // นาฬิกาบนแถบ — นาทีละครั้งพอ (ตัวจับเวลาตั๋วเดินแยกอยู่แล้ว)
        setInterval(() => {
            const c = document.getElementById('stClock');
            if (c) c.textContent = new Date().toLocaleTimeString('th-TH', { timeZone: 'Asia/Bangkok', hour: '2-digit', minute: '2-digit' });
        }, 20000);
        CFStore.subscribe(() => { this.pruneDone(); this.render(); });

        // ตัวจับเวลาเดินแยกจากการ render — เขียนแค่ textContent ไม่ rebuild บอร์ดทุกวินาที
        CFApp.startTickers();
        setInterval(() => this.paintMins(), 10000);
    },
};

window.KdsPage = KdsPage;
CFBoot.ready(() => KdsPage.boot());
