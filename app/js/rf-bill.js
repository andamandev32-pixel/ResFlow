/**
 * ResFlow — ส่วนลดท้ายบิล (หน้าโต๊ะและหน้าแคชเชียร์)
 * ------------------------------------------------------------
 *   await RFBill.discount(orderId)  → true เมื่อบันทึกแล้ว · false ถ้ากดปิด
 * เซิร์ฟเวอร์เป็นคนคิดยอดและตรวจเพดาน — ตัวอย่างยอดในกล่องนี้แค่ช่วยให้เห็นก่อนกด
 */
const RFBill = {
    /** สถานะที่ให้ส่วนลดได้ — ชุดเดียวกับ api/src/routes/rf-bill.js */
    STATUSES: ['OPEN_TAB', 'BILL_REQUESTED', 'ORDER_CONFIRMED', 'WAITING_CASH', 'PAYMENT_TIMEOUT', 'PAYMENT_FAILED'],

    canDiscount(o) {
        return !!o && o.subtotal > 0 && this.STATUSES.includes(o.status);
    },

    /** อาหารของบิลเปิดโต๊ะที่ครัวยังไม่กดเสร็จ → ['รอบ 2 · ครัวร้อน', …] · บิลจ่ายก่อนคืนว่าง (จ่ายก่อนเข้าครัวอยู่แล้ว) */
    cooking(o) {
        if (!o || o.serviceMode !== 'OPEN_TABLE') return [];
        const out = [];
        const items = (window.CFOrders && CFOrders.items) ? CFOrders.items(o.id) : [];
        // บอกว่ารอบไหน รายการอะไรที่ยังค้าง (ไม่มีข้อมูลรายการ → บอกแค่สถานี)
        (o.rounds || []).forEach((r) => Object.entries(r.stations || {}).forEach(([station, v]) => {
            if (v === 'READY') return;
            const its = items.filter((i) => (i.roundNo || 1) === r.roundNo && i.station === station && i.itemStatus !== 'VOID');
            if (!its.length) out.push('รอบ ' + r.roundNo + ' · ' + CFApp.stationLabel(station));
            its.forEach((i) => out.push('รอบ ' + r.roundNo + ' · ' + i.nameSnapshot + ' ×' + i.qty));
        }));
        return out;
    },

    /**
     * หัวการ์ดบิล (ใช้ทั้งหน้าโต๊ะของแคชเชียร์และหน้า waiter) — สถานะ · เลขบิล · เวลาที่นั่ง · คน · ชื่อ/ป้าย
     * opts: { table (โต๊ะ ถ้ามี), openedAt, guests, inTitle: { table, name } — อะไรที่อยู่ในชื่อหน้าต่างแล้วไม่ซ้ำในหัวบิล }
     */
    hero(o, opts) {
        const e = CFApp.esc, op = opts || {};
        const it = op.inTitle || {};
        const away = o.diningOption === 'TAKE_AWAY';
        const mins = op.openedAt ? Math.max(0, Math.floor((Date.now() - new Date(op.openedAt).getTime()) / 60000)) : null;
        // น้อยที่สุด: เลขบิล · เวลาเปิด · เฉพาะสิ่งที่ผิดปกติ/ต้องรู้ (กลับบ้าน · รอโต๊ะ · สถานะที่ไม่ใช่ปกติ)
        const chip = (txt, cls) => `<span class="rf-bh-chip ${cls || ''}">${txt}</span>`;
        const chips = [];
        if (o.status !== 'OPEN_TAB') chips.push(`<span class="rf-bh-st">${CFApp.statusChip(o.status)}</span>`);
        if (away) chips.push(chip('กลับบ้าน', 'is-amber'));
        else if (!op.table) chips.push(chip('รอโต๊ะ', 'is-amber'));
        if (!op.table && o.tableLabel && !it.table) chips.push(chip('ป้าย ' + e(o.tableLabel)));
        if (o.customerName && !it.name) chips.push(chip('คุณ ' + e(o.customerName), 'is-name'));
        const late = mins != null && mins >= 120;
        return `<div class="rf-bill-hero">
            <div class="rf-bh-top">
                <span class="rf-bh-no">บิล ${e(o.orderNo)}</span>
                <span class="rf-bh-time ${mins != null && mins >= 180 ? 'is-late' : (late ? 'is-long' : '')}">${CFApp.time(op.openedAt || o.createdAt)}${late ? ' · ' + Math.floor(mins / 60) + ' ชม.' : ''}</span>
            </div>
            ${chips.length ? `<div class="rf-bh-chips">${chips.join('')}</div>` : ''}
        </div>`;
    },

    /** หัวข้อส่วน: ชื่อ + สรุปสั้น ๆ ทางขวา */
    sec(title, note) {
        return `<div class="rf-sec"><b>${title}</b>${note ? `<span>${note}</span>` : ''}</div>`;
    },

    cookingBanner(o) {
        const list = this.cooking(o);
        return list.length ? `<div class="sip-banner sip-banner-warning" style="margin-bottom:12px">
            <i data-lucide="alert-triangle" class="icon-sm"></i>
            ยังมีอาหารค้างในครัว (${CFApp.esc(list.join(', '))})</div>` : '';
    },

    /** ถามยืนยันถ้ายังมีอาหารค้าง · ไม่มีค้างคืน true ทันที */
    async confirmCooking(o) {
        const list = this.cooking(o);
        if (!list.length) return true;
        if (document.activeElement) document.activeElement.blur();   // Drawer.confirm ตอบ true เมื่อกด Enter
        return !!await Drawer.confirm({
            title: 'ยังมีอาหารค้างในครัว',
            lines: list, confirmText: 'ปิดบิลเลย', danger: true,
        });
    },

    /** บรรทัด "รวมก่อนลด / ส่วนลด" — ไม่มีส่วนลดคืนค่าว่าง */
    rows(o) {
        if (!o || !(o.discount > 0)) return '';
        return `<div class="rf-bill-row"><span>รวมก่อนลด</span><span>฿${CFApp.money(o.subtotal)}</span></div>
            <div class="rf-bill-row is-discount"><span>ส่วนลด</span><span>-฿${CFApp.money(o.discount)}</span></div>`;
    },

    discount(orderId) {
        const o = CFStore.byId('orders', orderId);
        if (!o) return Promise.resolve(false);
        return this._dialog(o, async (body) => {
            await CFStore.cmd('post', '/api/orders/' + encodeURIComponent(orderId) + '/discount', body);
            showToast(body.value > 0 ? 'ให้ส่วนลดแล้ว' : 'เอาส่วนลดออกแล้ว', 'success');
        });
    },

    /**
     * ยังไม่มีบิล (หน้าขายหน้าร้าน) — คืนส่วนลดที่จะส่งไปพร้อมสร้างบิล
     * → { type, value, reason, amount } · value 0 = เอาออก · null = ปิดกล่องโดยไม่เปลี่ยน
     */
    async draft(subtotal, discount) {
        let out = null;
        await this._dialog({ subtotal, discount: discount || 0 }, async (body) => {
            const role = CFAuth.getRole();
            const limit = Number((CFStore.db.settings || {}).cashierDiscountLimit) || 0;
            const amount = this.amountOf(body.type, body.value, subtotal);
            if (role !== 'ADMIN' && role !== 'MANAGER' && amount > limit) {
                throw new Error('เกินส่วนลดที่คุณให้เองได้ — ให้ผู้จัดการเข้าสู่ระบบแล้วกดให้');
            }
            out = Object.assign({ amount }, body);
        });
        return out;
    },

    amountOf(type, value, subtotal) {
        return Math.round((type === 'PERCENT' ? subtotal * value / 100 : value) * 100) / 100;
    },

    _dialog(o, save) {
        const role = CFAuth.getRole();
        const manager = role === 'ADMIN' || role === 'MANAGER';
        const limit = Number((CFStore.db.settings || {}).cashierDiscountLimit) || 0;
        const root = document.createElement('div');
        root.className = 'rf-dlg-root';
        root.innerHTML = `
            <div class="rf-dlg-overlay"></div>
            <div class="rf-dlg" role="dialog" aria-modal="true" aria-labelledby="rfDiscTitle">
                <div class="rf-dlg-head">
                    <div class="rf-dlg-title" id="rfDiscTitle">ส่วนลดท้ายบิล</div>
                    <div class="rf-dlg-msg">${o.orderNo ? 'บิล ' + CFApp.esc(o.orderNo) + ' · ' : ''}รวม ฿${CFApp.money(o.subtotal)}${manager ? '' : (limit > 0
                        ? ` · คุณให้เองได้ไม่เกิน ฿${CFApp.money(limit)}` : ' · ต้องให้ผู้จัดการเป็นคนให้ส่วนลด')}</div>
                </div>
                <div class="rf-dlg-body">
                    <div class="rf-dlg-chips">
                        <button type="button" class="rf-dlg-chip is-on" data-type="AMOUNT">บาท</button>
                        <button type="button" class="rf-dlg-chip" data-type="PERCENT">เปอร์เซ็นต์</button>
                    </div>
                    <label class="sip-label" for="rfDiscVal">ส่วนลด</label>
                    <input class="sip-input rf-dlg-line" id="rfDiscVal" type="number" inputmode="decimal" min="0" step="1"
                           value="${o.discount > 0 ? o.discount : ''}" placeholder="0">
                    <label class="sip-label" for="rfDiscReason">เหตุผล (ต้องระบุ)</label>
                    <div class="rf-dlg-chips">${['ลูกค้าประจำ', 'อาหารช้า', 'อาหารผิด', 'โปรของร้าน'].map((c) =>
                        `<button type="button" class="rf-dlg-chip" data-reason="${c}">${c}</button>`).join('')}</div>
                    <input class="sip-input rf-dlg-line rf-dlg-reason" id="rfDiscReason" maxlength="200" autocomplete="off">
                    <div class="rf-bill-preview"><span>ยอดที่ต้องจ่าย</span><b id="rfDiscTotal"></b></div>
                </div>
                <div class="rf-dlg-foot">
                    ${o.discount > 0 ? '<button type="button" class="btn btn-outline rf-dlg-left" data-act="clear">เอาส่วนลดออก</button>' : ''}
                    <button type="button" class="btn btn-outline" data-act="cancel">ปิด</button>
                    <button type="button" class="btn btn-primary" data-act="ok">ให้ส่วนลด</button>
                </div>
            </div>`;
        document.body.appendChild(root);
        const val = root.querySelector('#rfDiscVal');
        const reason = root.querySelector('#rfDiscReason');
        const ok = root.querySelector('[data-act="ok"]');
        let type = 'AMOUNT';

        const sync = () => {
            const v = Number(val.value) || 0;
            const d = this.amountOf(type, v, o.subtotal);
            const fine = v > 0 && d < o.subtotal;
            root.querySelector('#rfDiscTotal').textContent =
                d >= o.subtotal ? 'ส่วนลดเกินยอดบิล' : '฿' + CFApp.money(o.subtotal - d);
            ok.disabled = !fine || !reason.value.trim();
        };
        sync();

        return new Promise((resolve) => {
            let done = false;
            let busy = false;
            const finish = (saved) => {
                if (done) return;
                done = true;
                document.removeEventListener('keydown', onKey, true);
                root.remove();
                resolve(saved);
            };
            const send = async (body) => {
                if (busy) return;
                busy = true;
                try {
                    await save(body);
                    finish(true);
                } catch (err) {
                    showToast(err.message || 'บันทึกส่วนลดไม่สำเร็จ', 'error', 5000);
                    busy = false;
                }
            };
            const submit = () => { if (!ok.disabled) send({ type, value: Number(val.value), reason: reason.value.trim() }); };
            const onKey = (e) => {
                if (e.key === 'Escape') { e.stopPropagation(); finish(false); }
                else if (e.key === 'Enter') { e.stopPropagation(); e.preventDefault(); submit(); }
            };
            document.addEventListener('keydown', onKey, true);
            root.addEventListener('input', sync);
            root.addEventListener('click', (e) => {
                const t = e.target.closest('[data-type]');
                if (t) {
                    type = t.dataset.type;
                    root.querySelectorAll('[data-type]').forEach((b) => b.classList.toggle('is-on', b === t));
                    sync();
                    val.focus();
                    return;
                }
                const chip = e.target.closest('[data-reason]');
                if (chip) { reason.value = chip.dataset.reason; sync(); return; }
                const act = e.target.closest('[data-act]');
                if (act) {
                    if (act.dataset.act === 'ok') submit();
                    else if (act.dataset.act === 'clear') send({ type: 'AMOUNT', value: 0 });
                    else finish(false);
                    return;
                }
                if (e.target.classList.contains('rf-dlg-overlay')) finish(false);
            });
            setTimeout(() => val.focus(), 0);
        });
    },
};
/** ช่องในผัง (.rf-tile) ทั้งหน้าสูงเท่ากัน = เท่าช่องที่สูงที่สุด (ข้ามโซน/ข้ามกลุ่ม) — เรียกหลังวาดผังทุกครั้ง */
RFBill.equalTiles = function () {
    const root = document.documentElement;
    root.style.removeProperty('--rf-tile-h');
    let max = 0;
    document.querySelectorAll('.rf-floor-grid > .rf-tile > .rf-top').forEach((t) => { max = Math.max(max, t.offsetHeight); });
    if (max > 0) root.style.setProperty('--rf-tile-h', max + 'px');
};
window.addEventListener('resize', () => { clearTimeout(RFBill._eqT); RFBill._eqT = setTimeout(() => RFBill.equalTiles(), 120); });
window.RFBill = RFBill;
