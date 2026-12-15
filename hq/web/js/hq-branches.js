/**
 * ResFlow HQ — สาขา: สถานะซิงก์ · เพิ่มสาขา · ออกรหัสจับคู่ · ยกเลิกการจับคู่
 */
(function () {
    'use strict';
    const e = (s) => HQ.esc(s);

    async function render(host) {
        const list = await HQ.loadBranches();
        const edit = HQ.canEdit();
        host.innerHTML = `
        ${HQ.header('store', 'สาขา', 'สาขาเชื่อมออกมาหาส่วนกลางเอง ไม่ต้องเปิดพอร์ตที่ร้าน',
            edit ? `<button class="btn btn-primary" onclick="HQ.views.branches.add()"><i data-lucide="plus" class="icon-sm"></i> เพิ่มสาขา</button>` : '')}
        <div class="section-card"><div class="card-body">
        ${list.length ? `<table class="data-table">
            <thead><tr><th>รหัส</th><th>ชื่อสาขา</th><th>สถานะ</th><th>ส่งข้อมูลล่าสุด</th><th>รับเมนูล่าสุด</th>
                <th class="num">ค้างส่ง</th><th></th></tr></thead>
            <tbody>${list.map((b) => `<tr>
                <td><b class="hq-code">${e(b.code)}</b></td>
                <td>${e(b.name)}${b.agentVersion ? `<div class="hq-sub">${e(b.agentVersion)}</div>` : ''}</td>
                <td>${HQ.branchStatus(b)}</td>
                <td>${b.paired ? e(HQ.ago(b.lastPushAt)) : '—'}</td>
                <td>${b.paired ? e(HQ.ago(b.lastPullAt)) : '—'}</td>
                <td class="num">${b.outboxPending == null ? '—' : HQ.int(b.outboxPending)}</td>
                <td class="cf-nowrap" style="text-align:right">${edit ? `
                    <button class="btn btn-outline btn-sm" onclick="HQ.views.branches.info('${e(b.id)}')">
                        <i data-lucide="store" class="icon-sm"></i> ข้อมูลร้าน</button>
                    <button class="btn btn-outline btn-sm" onclick="HQ.views.branches.pairCode('${e(b.id)}')">
                        <i data-lucide="key-round" class="icon-sm"></i> ${b.paired ? 'จับคู่ใหม่' : 'ออกรหัสจับคู่'}</button>
                    ${b.paired ? `<button class="btn btn-ghost btn-sm" onclick="HQ.views.branches.unpair('${e(b.id)}','${e(b.code)}')">
                        ยกเลิกการจับคู่</button>` : ''}` : ''}</td>
            </tr>`).join('')}</tbody></table>` : HQ.empty('ยังไม่มีสาขา', 'กด "เพิ่มสาขา" แล้วออกรหัสจับคู่ให้เครื่องแม่ข่ายของสาขา')}
        </div></div>
        <div class="ds-note" style="margin-top:12px"><i data-lucide="info" class="icon-sm"></i>
            ออนไลน์ = สาขาติดต่อเข้ามาใน 90 วินาทีล่าสุด · "ค้างส่ง" คือแถวข้อมูลที่สาขายังไม่ได้ส่งขึ้นมา (มากผิดปกติ = เน็ตสาขามีปัญหา)</div>`;
    }

    /* ข้อมูลร้านของสาขา = ค่าตั้งรายสาขา · ช่องที่กรอก สาขาแก้ไม่ได้ · เว้นว่าง = สาขากรอกเอง */
    const INFO = [['shopName', 'ชื่อร้าน (บนใบเสร็จ)', 120], ['address', 'ที่อยู่', 300, true],
                  ['shopPhone', 'เบอร์โทรร้าน', 40], ['receiptFooter', 'ข้อความท้ายใบเสร็จ', 200, true]];
    let infoRows = [];

    HQ.views.branches = {
        title: 'สาขา',
        render,
        every: Object.assign((host) => render(host).then(() => window.refreshIcons && refreshIcons()).catch(() => {}), { ms: 15000 }),

        add() {
            Drawer.open({
                title: 'เพิ่มสาขา', width: HQ.DRAWER_W,
                contentHtml: HQ.card('สาขา', `<div class="form-row">
                    <div class="sip-field"><label class="sip-label" for="brCode">รหัสสาขา (A–Z 0–9 _ ยาว 2–16 ตัว)</label>
                        <input class="sip-input hq-code" id="brCode" maxlength="16" placeholder="SIAM"
                               oninput="this.value=this.value.toUpperCase().replace(/[^A-Z0-9_]/g,'')"></div>
                    <div class="sip-field"><label class="sip-label" for="brName">ชื่อสาขา</label>
                        <input class="sip-input" id="brName" maxlength="80" placeholder="สยามสแควร์"></div></div>
                    <div class="ds-note">รหัสสาขาใช้ในลิงก์ใบ QR ของลูกค้าและรายงาน — ตั้งแล้วไม่ควรเปลี่ยน</div>`),
                footerHtml: `<button class="btn btn-outline" onclick="Drawer.close()">ยกเลิก</button>
                    <button class="btn btn-primary" onclick="HQ.views.branches.saveNew()"><i data-lucide="save" class="icon-sm"></i> เพิ่มสาขา</button>`,
                onOpen: () => window.refreshIcons && refreshIcons(),
            });
        },
        async saveNew() {
            try {
                const b = await HQ.api('POST', '/api/hq/branches', {
                    code: document.getElementById('brCode').value, name: document.getElementById('brName').value });
                Drawer.close();
                HQ.toast('เพิ่มสาขา ' + b.code + ' แล้ว');
                await HQ.refresh();
                this.pairCode(b.id);
            } catch (err) { HQ.toast(err.message, 'error'); }
        },

        async pairCode(id) {
            try {
                const r = await HQ.api('POST', `/api/hq/branches/${encodeURIComponent(id)}/pair-code`, {});
                const url = location.origin;
                Drawer.open({
                    title: 'รหัสจับคู่สาขา ' + e(r.branchCode), width: HQ.DRAWER_W,
                    contentHtml: HQ.card('รหัสจับคู่', `<div class="hq-big-code" aria-label="รหัสจับคู่">${e(r.pairCode)}</div>`,
                            { hint: `ใช้ได้ครั้งเดียว ภายใน ${r.expiresInMin} นาที · ปิดหน้านี้แล้วดูรหัสซ้ำไม่ได้` })
                        + HQ.card('วิธีที่ 1 · หน้าภาพรวมของสาขา', `<p class="hq-sub">ผู้จัดการสาขาเปิด ภาพรวม › เชื่อมต่อส่วนกลาง แล้วกรอก</p>
                            <code class="hq-cmd">ที่อยู่ส่วนกลาง: ${e(url)}</code>`)
                        + HQ.card('วิธีที่ 2 · บนเครื่องแม่ข่ายของสาขา', `<code class="hq-cmd">npm run hq:pair -- --url ${e(url)} --code ${e(r.pairCode)}</code>`),
                    footerHtml: '<button class="btn btn-primary" onclick="Drawer.close();HQ.refresh()">เสร็จ</button>',
                });
            } catch (err) { HQ.toast(err.message, 'error'); }
        },

        async info(id) {
            try {
                infoRows = (await HQ.api('GET', '/api/hq/settings')).rows.filter((r) => r.hqBranchId === id);
                const b = HQ.branches.find((x) => x.id === id) || {};
                const val = (k) => (infoRows.find((r) => r.key === k) || {}).value || '';
                Drawer.open({
                    title: 'ข้อมูลร้าน · ' + e(b.code || ''), width: HQ.DRAWER_W,
                    contentHtml: HQ.card('ข้อมูลร้าน', `${INFO.map(([k, label, max, area]) => `<div class="sip-field"><label class="sip-label" for="bi-${k}">${label}</label>
                            ${area ? `<textarea class="sip-textarea" id="bi-${k}" rows="3" maxlength="${max}">${e(val(k))}</textarea>`
                                   : `<input class="sip-input" id="bi-${k}" maxlength="${max}" value="${e(val(k))}">`}</div>`).join('')}`,
                        { hint: 'ช่องที่กรอกจะส่งลงสาขาและสาขาแก้ไม่ได้ · เว้นว่าง = ให้สาขากรอกเอง' }),
                    footerHtml: `<button class="btn btn-outline" onclick="Drawer.close()">ยกเลิก</button>
                        <button class="btn btn-primary" onclick="HQ.views.branches.saveInfo('${e(id)}')"><i data-lucide="save" class="icon-sm"></i> บันทึก</button>`,
                    onOpen: () => window.refreshIcons && refreshIcons(),
                });
            } catch (err) { HQ.toast(err.message, 'error'); }
        },
        async saveInfo(id) {
            try {
                for (const [key] of INFO) {
                    const value = document.getElementById('bi-' + key).value.trim();
                    const old = infoRows.find((r) => r.key === key);
                    if (value) await HQ.api('PUT', '/api/hq/settings', { hqBranchId: id, key, value, locked: true });
                    else if (old) await HQ.api('DELETE', '/api/hq/settings/' + old.id);
                }
                Drawer.close();
                HQ.toast('บันทึกข้อมูลร้านแล้ว — สาขาได้รับภายในครึ่งนาที');
            } catch (err) { HQ.toast(err.message, 'error'); }
        },

        async unpair(id, code) {
            if (!confirm(`ยกเลิกการจับคู่สาขา ${code}? สาขาจะส่งข้อมูลและรับเมนูกลางไม่ได้จนกว่าจะจับคู่ใหม่ (การขายในร้านไม่สะดุด)`)) return;
            try {
                await HQ.api('POST', `/api/hq/branches/${encodeURIComponent(id)}/unpair`, {});
                HQ.toast('ยกเลิกการจับคู่สาขา ' + code + ' แล้ว');
                HQ.refresh();
            } catch (err) { HQ.toast(err.message, 'error'); }
        },
    };
})();
