/**
 * ResFlow HQ — ออเดอร์สดรายสาขา
 * ข้อมูลหน่วงตามรอบส่งของสาขา (~3 วินาที) — บอกเวลาที่ได้ข้อมูลล่าสุดเสมอ คนดูจะได้ไม่เข้าใจผิดว่าสด 100%
 */
(function () {
    'use strict';
    const e = (s) => HQ.esc(s);

    const KITCHEN = { QUEUED: 'รอทำ', PREPARING: 'กำลังทำ', READY: 'เสร็จ' };
    let openId = null;     // บิลที่เปิด sidebar อยู่
    let shown = [];        // บิลชุดล่าสุดในตาราง

    const statusChip = (v) => {
        const s = CF_STATUS[v] || { label: v, chip: 'sip-chip-muted' };
        return `<span class="sip-chip ${s.chip}">${e(s.label)}</span>`;
    };
    const channelLabel = (v) => (CF_CHANNELS[v] || {}).label || v || '—';

    /* ── แถวกะพริบเมื่อบิลมีความเคลื่อนไหว ── */
    const FLASH_MS = 20000;
    let seenBranch = null;          // เปิดหน้า/เปลี่ยนสาขาครั้งแรกไม่กะพริบ
    let seen = new Map();           // id → ลายเซ็นของบิลรอบก่อน
    const flash = new Map();        // id → กะพริบถึงเวลาไหน

    const signature = (o) => JSON.stringify([o.status, o.total, o.tableLabel, o.paidAt, o.readyAt,
        o.items.map((i) => [i.roundNo, i.name, i.qty, i.voided, i.mods]).sort(),
        o.rounds.map((r) => [r.roundNo, r.status, Object.entries(r.stations).sort()])]);

    function track(branchId, orders) {
        const first = seenBranch !== branchId;
        if (first) { flash.clear(); seen = new Map(); seenBranch = branchId; }
        for (const o of orders) {
            const sig = signature(o);
            if (!first && seen.get(o.id) !== sig) flash.set(o.id, Date.now() + FLASH_MS);
            seen.set(o.id, sig);
        }
    }

    /** วันนี้แสดงแค่เวลา วันอื่นใส่วันที่ด้วย */
    const clock = (t) => (new Date(t).toDateString() === new Date().toDateString()
        ? new Date(t).toLocaleTimeString('th-TH', { timeZone: 'Asia/Bangkok', hour: '2-digit', minute: '2-digit', hour12: false }) : HQ.when(t));

    /** เนื้อหา sidebar — จัดตามรอบสั่ง แบบเดียวกับรายละเอียดโต๊ะที่สาขา (ดูอย่างเดียว) */
    function detail(o) {
        const nos = [...new Set([...o.items.map((i) => i.roundNo), ...o.rounds.map((r) => r.roundNo)])].sort((a, b) => a - b);
        const rounds = nos.map((no) => {
            const r = o.rounds.find((x) => x.roundNo === no) || { stations: {} };
            const its = o.items.filter((i) => i.roundNo === no);
            const chips = Object.keys(r.stations).map((k) => `<span class="sip-chip ${r.stations[k] === 'READY' ? 'sip-chip-success' : 'sip-chip-progress'}">
                ${e((CF_STATIONS[k] || {}).label || k)}: ${e(KITCHEN[r.stations[k]] || r.stations[k])}</span>`).join('');
            return `<div class="hq-round ${r.status === 'PENDING' ? 'is-pending' : ''}">
                <div class="hq-round-head"><b>รอบ ${no}</b>
                    <span class="hq-sub">${e(channelLabel(r.channel || o.channel))} · ${e(clock(r.createdAt || o.createdAt))}</span>
                    ${r.status === 'PENDING' ? '<span class="sip-chip sip-chip-amber">รอพนักงานรับ</span>' : ''}
                    ${r.status === 'REJECTED' ? '<span class="sip-chip sip-chip-muted">ปฏิเสธแล้ว</span>' : ''}
                    <span class="hq-round-st">${chips}</span></div>
                ${its.map((i) => `<div class="hq-round-line ${i.voided || r.status === 'REJECTED' ? 'is-void' : ''}">
                    <span>${i.qty} × ${e(i.name)}${i.mods.length ? `<small>${e(i.mods.join(' · '))}</small>` : ''}</span>
                    <span>${HQ.baht(i.unitPrice * i.qty)}</span></div>`).join('')}
            </div>`;
        }).join('');
        return `<div class="hq-bill-head">
                <div>${statusChip(o.status)} <span class="hq-sub">บิล ${e(o.orderNo)}</span></div>
                <div class="hq-sub">${o.openedAt ? 'เปิด' : 'สั่ง'} ${e(clock(o.openedAt || o.createdAt))}${o.guests ? ' · ' + Number(o.guests) + ' คน' : ''}</div>
            </div>
            ${rounds || HQ.empty('ยังไม่มีรายการ')}
            ${o.discount ? `<div class="hq-bill-row"><span>ส่วนลด</span><span>-${HQ.baht(o.discount)}</span></div>` : ''}
            <div class="hq-bill-total"><span>รวมทั้งบิล</span><b>${HQ.baht(o.total)}</b></div>`;
    }

    async function render(host) {
        const paired = HQ.branches.filter((b) => b.paired);
        if (!paired.length) { host.innerHTML = HQ.header('activity', 'ออเดอร์สด') + HQ.empty('ยังไม่มีสาขาที่จับคู่', 'ไปที่เมนู "สาขา" เพื่อจับคู่'); return; }
        const branchId = paired.some((b) => b.id === HQ.branchId) ? HQ.branchId : paired[0].id;
        const d = await HQ.api('GET', '/api/hq/live/' + encodeURIComponent(branchId) + '?hours=6');
        const b = HQ.branches.find((x) => x.id === branchId) || {};
        shown = d.orders;
        track(branchId, shown);
        const active = d.orders.filter((o) => !['COMPLETED', 'CANCELLED', 'VOIDED', 'REFUNDED', 'SERVED'].includes(o.status));
        host.innerHTML = `
        ${HQ.header('activity', 'ออเดอร์สด', `สาขาติดต่อล่าสุด ${e(HQ.ago(d.branch.lastSeenAt))} · อัปเดตหน้านี้ทุก 5 วินาที`)}
        <div class="hq-toolbar">
            <div class="sip-field"><label class="sip-label" for="lvBr">สาขา</label>
                <select class="sip-input" id="lvBr" onchange="HQ.views.live.pick(this.value)">${paired.map((x) =>
                    `<option value="${e(x.id)}" ${x.id === branchId ? 'selected' : ''}>${e(x.code)} · ${e(x.name)}</option>`).join('')}</select></div>
            <div style="padding-bottom:8px">${HQ.branchStatus(b)}</div>
        </div>
        <div class="section-card"><div class="section-header"><div class="section-title">
            กำลังดำเนินการ <span class="hq-sub">${active.length} บิล · ทั้งหมด 6 ชั่วโมงล่าสุด ${d.orders.length} บิล</span></div></div>
        <div class="card-body">${d.orders.length ? `<table class="data-table compact">
            <thead><tr><th>เลขที่</th><th>สถานะ</th><th>ช่องทาง</th><th>โต๊ะ/ป้าย</th><th class="num">ยอด</th><th>เวลาสั่ง</th></tr></thead>
            <tbody>${d.orders.map((o) => {
                return `<tr class="hq-row-link ${flash.get(o.id) > Date.now() ? 'is-changed' : ''}" tabindex="0" data-id="${e(o.id)}" onclick="HQ.views.live.open(this.dataset.id)"
                    onkeydown="if(event.key==='Enter')HQ.views.live.open(this.dataset.id)"><td><b class="hq-code">${e(o.orderNo)}</b></td>
                    <td>${statusChip(o.status)}</td>
                    <td>${e(channelLabel(o.channel))}</td><td>${e(o.tableLabel || '—')}</td>
                    <td class="num">${HQ.baht(o.total)}</td><td>${e(HQ.when(o.createdAt))}</td></tr>`;
            }).join('')}</tbody></table>` : HQ.empty('ยังไม่มีออเดอร์ใน 6 ชั่วโมงล่าสุด')}</div></div>`;

        // sidebar เปิดค้างอยู่ → อัปเดตตามข้อมูลรอบใหม่
        const cur = openId && shown.find((o) => o.id === openId);
        if (cur) { Drawer.setContent(detail(cur)); if (window.refreshIcons) refreshIcons(); }
    }

    HQ.views.live = {
        title: 'ออเดอร์สด',
        render,
        every: Object.assign((host) => render(host).then(() => window.refreshIcons && refreshIcons()).catch(() => {}), { ms: 5000 }),
        pick(id) { HQ.branchId = id; HQ.refresh(); },
        open(id) {
            const o = shown.find((x) => x.id === id);
            if (!o) return;
            openId = id;
            flash.delete(id);                       // เปิดดูแล้ว = หยุดกะพริบ
            document.querySelectorAll('tr.hq-row-link.is-changed').forEach((tr) => { if (tr.dataset.id === id) tr.classList.remove('is-changed'); });
            Drawer.open({
                title: o.tableLabel ? 'โต๊ะ ' + e(o.tableLabel) : 'บิล ' + e(o.orderNo),
                width: '560px', contentHtml: detail(o), footerHtml: '',
                onOpen: () => window.refreshIcons && refreshIcons(),
                onClose: () => { openId = null; },
            });
        },
    };
})();
