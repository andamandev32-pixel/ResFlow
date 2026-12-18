/**
 * ResFlow HQ — ภาพรวม แยกตามสาขาที่เลือกในเมนูข้าง (หรือทุกสาขา)
 * ยอด วิธีชำระ สินค้าขายดี ความเคลื่อนไหวล่าสุด และตารางเทียบสาขา
 * ตัวเลขมาจากข้อมูลที่สาขาส่งขึ้นมา — หน่วงตามรอบซิงก์ไม่กี่วินาที สาขาที่ออฟไลน์อยู่จะยังไม่รวมยอดล่าสุด
 */
(function () {
    'use strict';
    const st = { from: null, to: null };
    const METHOD = { CASH: 'เงินสด', QR: 'QR พร้อมเพย์', CARD: 'บัตร', EWALLET: 'e-wallet' };
    const DONE = ['COMPLETED', 'CANCELLED', 'VOIDED', 'REFUNDED', 'SERVED'];
    const clock = (t) => (t ? new Date(t).toLocaleTimeString('th-TH', { timeZone: 'Asia/Bangkok', hour: '2-digit', minute: '2-digit', hour12: false }) : '—');

    const kpi = (label, value, note, alert) =>
        `<div class="hq-kpi ${alert ? 'is-alert' : ''}"><small>${label}</small><b>${value}</b>${note ? `<em>${note}</em>` : ''}</div>`;
    const none = (text) => `<div class="hq-empty">${text}</div>`;

    async function render(host) {
        const e = HQ.esc;
        st.from = st.from || HQ.today();
        st.to = st.to || HQ.today();
        await HQ.loadBranches();
        const sel = HQ.branchId;
        const branch = HQ.branches.find((b) => b.id === sel);
        const q = `from=${st.from}&to=${st.to}`;
        const scope = (branch ? [branch] : HQ.branches).filter((b) => b.paired);

        const [all, mine, lives] = await Promise.all([
            HQ.api('GET', '/api/hq/overview?' + q),
            sel ? HQ.api('GET', '/api/hq/overview?' + q + '&hqBranchId=' + encodeURIComponent(sel)) : null,
            Promise.all(scope.map((b) => HQ.api('GET', `/api/hq/live/${encodeURIComponent(b.id)}?hours=24`)
                .then((r) => r.orders.map((o) => ({ ...o, code: b.code }))))),
        ]);
        const d = mine || all, t = d.totals;
        const orders = [].concat(...lives).sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
        const active = orders.filter((o) => !DONE.includes(o.status)).length;
        const offline = scope.filter((b) => !b.online);
        const oneDay = st.from === st.to;
        const period = !oneDay ? `${st.from} ถึง ${st.to}` : st.from === HQ.today() ? 'วันนี้' : st.from;

        const pill = !scope.length ? '<span class="hq-pill"><span class="hq-dot off"></span>ยังไม่จับคู่</span>'
            : offline.length ? `<span class="hq-pill"><span class="hq-dot warn"></span>${branch ? 'สาขาออฟไลน์ · ติดต่อล่าสุด ' + e(HQ.ago(branch.lastSeenAt))
                : 'ติดต่อไม่ได้: ' + offline.map((b) => e(b.code)).join(', ')}</span>`
            : `<span class="hq-pill is-ok"><span class="hq-dot ok"></span>${branch ? 'เครื่องแม่ข่ายสาขา ออนไลน์' : `ออนไลน์ ${scope.length} สาขา`} · อัปเดต ${clock(Date.now())}</span>`;

        const rows = HQ.branches.map((b) => ({ id: b.id, name: b.name || b.code,
            ...(all.branches.find((x) => x.hqBranchId === b.id) || { sales: 0, bills: 0 }) })).sort((a, b) => b.sales - a.sales);

        host.innerHTML = `
        <div class="hq-head"><h1>ภาพรวม${e(period)} · ${e(branch ? branch.name || branch.code : 'ทุกสาขา')}</h1>${pill}</div>
        <form class="hq-toolbar" onsubmit="event.preventDefault();HQ.views.overview.apply()">
            <div class="sip-field"><label class="sip-label" for="ovFrom">ตั้งแต่</label>
                <input class="sip-input" type="date" id="ovFrom" value="${st.from}"></div>
            <div class="sip-field"><label class="sip-label" for="ovTo">ถึง</label>
                <input class="sip-input" type="date" id="ovTo" value="${st.to}"></div>
            <button class="btn btn-primary" type="submit"><i data-lucide="refresh-cw" class="icon-sm"></i> แสดงยอด</button>
        </form>
        <div class="hq-kpis">
            ${kpi('ยอดขาย', HQ.baht(t.sales), t.bills ? 'เฉลี่ยต่อบิล ' + HQ.baht(t.sales / t.bills) : '')}
            ${kpi('จำนวนบิลที่ขายได้', HQ.int(t.bills))}
            ${kpi('บิลกำลังดำเนินการ', HQ.int(active), '24 ชั่วโมงล่าสุด')}
            ${kpi('บิลยกเลิก', HQ.int(t.cancelled), '', t.cancelled > 0)}
        </div>
        <div class="hq-cols">
            <section class="hq-card">
                <h2>ยอดตามช่องทางชำระ</h2>
                ${d.methods.length ? d.methods.map((m) => `<div class="hq-bar"><span>${e(METHOD[m.method] || m.method)}</span>
                    <i style="--w:${t.sales ? Math.min(100, Math.round(m.amount / t.sales * 100)) : 0}%"></i><b>${HQ.baht(m.amount)}</b></div>`).join('')
                    : none('ยังไม่มีการชำระในช่วงนี้')}
                <h2 class="hq-h2-gap">เมนูขายดี</h2>
                ${d.topProducts.length ? d.topProducts.slice(0, 8).map((p, i) => `<div class="hq-line"><span>${i + 1}. ${e(p.name)}</span><b>${HQ.int(p.qty)}</b></div>`).join('')
                    : none('ยังไม่มีรายการขาย')}
            </section>
            <section class="hq-card">
                <h2>ความเคลื่อนไหวล่าสุด</h2>
                ${orders.length ? orders.slice(0, 12).map((o) => `<div class="hq-line">
                    <span><b>${e(o.tableLabel ? 'โต๊ะ ' + o.tableLabel : o.orderNo)}</b> ${e((CF_STATUS[o.status] || {}).label || o.status)}
                        ${branch ? '' : `<span class="hq-sub">${e(o.code)}</span>`}</span>
                    <time>${clock(o.createdAt)}</time></div>`).join('') : none('ยังไม่มีออเดอร์ใน 24 ชั่วโมงล่าสุด')}
            </section>
            <section class="hq-card">
                <h2>เทียบทุกสาขา</h2>
                ${rows.length ? `<table class="hq-cmp"><thead><tr><th>สาขา</th><th class="num">ยอดขาย</th><th class="num">บิล</th></tr></thead>
                    <tbody>${rows.map((b) => `<tr class="${b.id === sel ? 'is-on' : ''}" onclick="HQ.pickBranch('${e(b.id)}')">
                        <td><button type="button">${e(b.name)}</button></td><td class="num">${HQ.baht(b.sales)}</td><td class="num">${HQ.int(b.bills)}</td></tr>`).join('')}</tbody></table>`
                    : none('ยังไม่มีสาขา')}
            </section>
        </div>
        ${!oneDay && d.daily.length ? `<section class="hq-card" style="margin-top:12px"><h2>รายวัน</h2>
            <table class="hq-cmp"><thead><tr><th>วันที่</th><th>สาขา</th><th class="num">ยอดขาย</th><th class="num">บิล</th></tr></thead>
            <tbody>${d.daily.map((r) => `<tr><td>${e(r.day)}</td><td>${e(r.code)}</td><td class="num">${HQ.baht(r.sales)}</td><td class="num">${HQ.int(r.bills)}</td></tr>`).join('')}</tbody></table></section>` : ''}`;
        HQ.renderNav();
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
            HQ.refresh();
        },
    };
})();
