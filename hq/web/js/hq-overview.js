/**
 * ResFlow HQ — ภาพรวมข้ามสาขา (ยอดขาย บิล สินค้าขายดี วิธีชำระ)
 * ตัวเลขมาจากข้อมูลที่สาขาส่งขึ้นมา — หน่วงตามรอบซิงก์ไม่กี่วินาที สาขาที่ออฟไลน์อยู่จะยังไม่รวมยอดล่าสุด
 */
(function () {
    'use strict';
    const st = { from: null, to: null, branch: '' };
    const METHOD = { CASH: 'เงินสด', QR: 'QR พร้อมเพย์', CARD: 'บัตร', EWALLET: 'e-wallet' };

    const kpi = (icon, value, label, critical) => `
        <div class="sip-kpi ${critical ? 'critical' : ''}">
            <i data-lucide="${icon}" class="sip-kpi-icon icon-lg"></i>
            <div class="sip-kpi-value">${value}</div>
            <div class="sip-kpi-label">${label}</div>
        </div>`;

    async function render(host) {
        st.from = st.from || HQ.today();
        st.to = st.to || HQ.today();
        const q = `from=${st.from}&to=${st.to}` + (st.branch ? '&hqBranchId=' + encodeURIComponent(st.branch) : '');
        const d = await HQ.api('GET', '/api/hq/overview?' + q);
        const e = HQ.esc, t = d.totals;
        const offline = HQ.branches.filter((b) => b.paired && !b.online);

        host.innerHTML = `
        ${HQ.header('chart-column', 'ภาพรวมทุกสาขา', st.from === st.to ? 'วันที่ ' + st.from : `${st.from} ถึง ${st.to}`)}
        <form class="hq-toolbar" onsubmit="event.preventDefault();HQ.views.overview.apply()">
            <div class="sip-field"><label class="sip-label" for="ovFrom">ตั้งแต่</label>
                <input class="sip-input" type="date" id="ovFrom" value="${st.from}"></div>
            <div class="sip-field"><label class="sip-label" for="ovTo">ถึง</label>
                <input class="sip-input" type="date" id="ovTo" value="${st.to}"></div>
            <div class="sip-field"><label class="sip-label" for="ovBr">สาขา</label>
                <select class="sip-input" id="ovBr">${HQ.branchOptions(st.branch, 'ทุกสาขา')}</select></div>
            <button class="btn btn-primary" type="submit"><i data-lucide="refresh-cw" class="icon-sm"></i> แสดงยอด</button>
        </form>
        ${offline.length ? `<div class="ds-note" style="margin-bottom:12px"><i data-lucide="wifi-off" class="icon-sm"></i>
            สาขาที่ติดต่อไม่ได้ตอนนี้: ${offline.map((b) => e(b.code)).join(', ')} — ยอดล่าสุดของสาขานี้จะเข้ามาเมื่อกลับมาออนไลน์</div>` : ''}
        <div class="ds-kpi-grid">
            ${kpi('wallet', HQ.baht(t.sales), 'ยอดขาย')}
            ${kpi('receipt', HQ.int(t.bills), 'จำนวนบิล')}
            ${kpi('calculator', HQ.baht(t.bills ? t.sales / t.bills : 0), 'เฉลี่ยต่อบิล')}
            ${kpi('ban', HQ.int(t.cancelled), 'บิลยกเลิก', t.cancelled > 0)}
        </div>
        <div class="hq-grid2">
            <div class="section-card"><div class="section-header"><div class="section-title"><i data-lucide="store" class="mi"></i> ยอดรายสาขา</div></div>
                <div class="card-body">${d.branches.length ? `<table class="data-table compact">
                    <thead><tr><th>สาขา</th><th class="num">ยอดขาย</th><th class="num">บิล</th><th class="num">เฉลี่ย/บิล</th><th class="num">ยกเลิก</th></tr></thead>
                    <tbody>${d.branches.map((b) => `<tr><td><b>${e(b.code)}</b> <span class="hq-sub">${e(b.name)}</span></td>
                        <td class="num">${HQ.baht(b.sales)}</td><td class="num">${HQ.int(b.bills)}</td>
                        <td class="num">${HQ.baht(b.bills ? b.sales / b.bills : 0)}</td><td class="num">${HQ.int(b.cancelled)}</td></tr>`).join('')}</tbody>
                </table>` : HQ.empty('ยังไม่มียอดในช่วงนี้')}</div></div>
            <div class="section-card"><div class="section-header"><div class="section-title"><i data-lucide="credit-card" class="mi"></i> วิธีชำระ</div></div>
                <div class="card-body">${d.methods.length ? `<table class="data-table compact">
                    <thead><tr><th>วิธี</th><th class="num">บิล</th><th class="num">ยอด</th><th class="num">สัดส่วน</th></tr></thead>
                    <tbody>${d.methods.map((m) => `<tr><td>${e(METHOD[m.method] || m.method)}</td><td class="num">${HQ.int(m.bills)}</td>
                        <td class="num">${HQ.baht(m.amount)}</td><td class="num">${t.sales ? Math.round(m.amount / t.sales * 100) : 0}%</td></tr>`).join('')}</tbody>
                </table>` : HQ.empty('ยังไม่มีการชำระในช่วงนี้')}</div></div>
        </div>
        <div class="hq-grid2" style="margin-top:16px">
            <div class="section-card"><div class="section-header"><div class="section-title"><i data-lucide="trophy" class="mi"></i> สินค้าขายดี</div></div>
                <div class="card-body">${d.topProducts.length ? `<table class="data-table compact">
                    <thead><tr><th>#</th><th>สินค้า</th><th class="num">จำนวน</th><th class="num">ยอด</th></tr></thead>
                    <tbody>${d.topProducts.map((p, i) => `<tr><td class="num">${i + 1}</td><td>${e(p.name)}</td>
                        <td class="num">${HQ.int(p.qty)}</td><td class="num">${HQ.baht(p.revenue)}</td></tr>`).join('')}</tbody>
                </table>` : HQ.empty('ยังไม่มีรายการขาย')}</div></div>
            <div class="section-card"><div class="section-header"><div class="section-title"><i data-lucide="calendar-days" class="mi"></i> รายวัน</div></div>
                <div class="card-body">${d.daily.length ? `<table class="data-table compact">
                    <thead><tr><th>วันที่</th><th>สาขา</th><th class="num">ยอดขาย</th><th class="num">บิล</th></tr></thead>
                    <tbody>${d.daily.map((r) => `<tr><td>${e(r.day)}</td><td>${e(r.code)}</td>
                        <td class="num">${HQ.baht(r.sales)}</td><td class="num">${HQ.int(r.bills)}</td></tr>`).join('')}</tbody>
                </table>` : HQ.empty('ยังไม่มีข้อมูล')}</div></div>
        </div>`;
    }

    HQ.views.overview = {
        title: 'ภาพรวม',
        render,
        // ยอดเข้ามาเรื่อย ๆ ตามรอบซิงก์ของสาขา — วาดใหม่ทุก 30 วิ (ไม่วาดทับตอนผู้ใช้กำลังเลือกวันที่)
        every: Object.assign((host) => {
            if (host.contains(document.activeElement) && /INPUT|SELECT/.test(document.activeElement.tagName)) return;
            render(host).then(() => window.refreshIcons && refreshIcons()).catch(() => {});
        }, { ms: 30000 }),
        apply() {
            st.from = document.getElementById('ovFrom').value || HQ.today();
            st.to = document.getElementById('ovTo').value || st.from;
            st.branch = document.getElementById('ovBr').value;
            HQ.refresh();
        },
    };
})();
