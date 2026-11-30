/**
 * ResFlow HQ — ออเดอร์สดรายสาขา
 * ข้อมูลหน่วงตามรอบส่งของสาขา (~3 วินาที) — บอกเวลาที่ได้ข้อมูลล่าสุดเสมอ คนดูจะได้ไม่เข้าใจผิดว่าสด 100%
 */
(function () {
    'use strict';
    const e = (s) => HQ.esc(s);
    let branchId = null;

    async function render(host) {
        const paired = HQ.branches.filter((b) => b.paired);
        if (!paired.length) { host.innerHTML = HQ.header('activity', 'ออเดอร์สด') + HQ.empty('ยังไม่มีสาขาที่จับคู่', 'ไปที่เมนู "สาขา" เพื่อจับคู่'); return; }
        if (!branchId || !paired.some((b) => b.id === branchId)) branchId = paired[0].id;
        const d = await HQ.api('GET', '/api/hq/live/' + encodeURIComponent(branchId) + '?hours=6');
        const b = HQ.branches.find((x) => x.id === branchId) || {};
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
                const s = CF_STATUS[o.status] || { label: o.status, chip: 'sip-chip-muted' };
                const ch = (CF_CHANNELS[o.channel] || {}).label || o.channel || '—';
                return `<tr><td><b class="hq-code">${e(o.orderNo)}</b></td>
                    <td><span class="sip-chip ${s.chip}">${e(s.label)}</span></td>
                    <td>${e(ch)}</td><td>${e(o.tableLabel || '—')}</td>
                    <td class="num">${HQ.baht(o.total)}</td><td>${e(HQ.when(o.createdAt))}</td></tr>`;
            }).join('')}</tbody></table>` : HQ.empty('ยังไม่มีออเดอร์ใน 6 ชั่วโมงล่าสุด')}</div></div>`;
    }

    HQ.views.live = {
        title: 'ออเดอร์สด',
        render,
        every: Object.assign((host) => render(host).then(() => window.refreshIcons && refreshIcons()).catch(() => {}), { ms: 5000 }),
        pick(id) { branchId = id; HQ.refresh(); },
    };
})();
