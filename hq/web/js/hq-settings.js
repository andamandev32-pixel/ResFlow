/**
 * ResFlow HQ — ค่าตั้งกลาง
 * ตั้งได้เฉพาะคีย์ที่ shared/rf-settings.js อนุญาตชั้น HQ · ทุกสาขา หรือเฉพาะสาขา (เฉพาะสาขาชนะ)
 * ล็อก = สาขา/เครื่องตั้งทับไม่ได้ · ไม่ล็อก = เป็นค่าเริ่มต้นที่สาขาเปลี่ยนเองได้
 */
(function () {
    'use strict';
    const e = (s) => HQ.esc(s);
    let S = null;

    const show = (v) => (typeof v === 'boolean' ? (v ? 'เปิด' : 'ปิด') : (v === '' || v == null ? '—' : String(v)));
    const code = (bid) => (HQ.branches.find((b) => b.id === bid) || {}).code || '?';

    async function render(host) {
        S = await HQ.api('GET', '/api/hq/settings');
        const edit = HQ.canEdit();
        const rowsOf = (k) => S.rows.filter((r) => r.key === k);
        host.innerHTML = `
        ${HQ.header('sliders-horizontal', 'ค่าตั้งกลาง', 'ค่าที่ล็อกไว้ สาขาและเครื่องตั้งทับไม่ได้ · ค่าเฉพาะสาขาชนะค่าทุกสาขา')}
        <div class="section-card"><div class="card-body"><table class="data-table compact">
            <thead><tr><th>ค่าตั้ง</th><th>ค่าเริ่มต้นของระบบ</th><th>ทุกสาขา</th><th>เฉพาะสาขา</th><th></th></tr></thead>
            <tbody>${S.defs.map((d) => {
                const rows = rowsOf(d.key);
                const all = rows.find((r) => !r.hqBranchId);
                const per = rows.filter((r) => r.hqBranchId);
                const lock = (r) => (r.locked ? ' <span class="hq-lock"><i data-lucide="lock" class="icon-sm"></i>ล็อก</span>' : '');
                return `<tr><td>${e(d.label)}<div class="hq-sub hq-code">${e(d.key)}</div></td>
                    <td class="hq-sub">${e(show(d.def))}</td>
                    <td>${all ? `<b>${e(show(all.value))}</b>${lock(all)}` : '<span class="hq-sub">ไม่ได้ตั้ง</span>'}</td>
                    <td>${per.map((r) => `<span class="sip-chip">${e(code(r.hqBranchId))}: ${e(show(r.value))}${r.locked ? ' · ล็อก' : ''}</span>`).join(' ') || '<span class="hq-sub">—</span>'}</td>
                    <td style="text-align:right">${edit ? `<button class="btn btn-outline btn-sm" onclick="HQ.views.settings.edit('${e(d.key)}')">
                        <i data-lucide="pencil" class="icon-sm"></i> ตั้งค่า</button>` : ''}</td></tr>`;
            }).join('')}</tbody></table></div></div>`;
    }

    function input(d, value) {
        const v = value === undefined ? d.def : value;
        if (typeof d.def === 'boolean') {
            return `<select class="sip-input" id="fsVal"><option value="true" ${v ? 'selected' : ''}>เปิด</option>
                    <option value="false" ${v ? '' : 'selected'}>ปิด</option></select>`;
        }
        if (typeof d.def === 'number') return `<input class="sip-input num" type="number" id="fsVal" value="${e(v)}" step="any">`;
        return `<input class="sip-input" id="fsVal" value="${e(v)}">`;
    }
    function readValue(d) {
        const raw = document.getElementById('fsVal').value;
        if (typeof d.def === 'boolean') return raw === 'true';
        if (typeof d.def === 'number') return Number(raw);
        return raw;
    }

    HQ.views.settings = {
        title: 'ค่าตั้งกลาง',
        render,
        edit(key) {
            const d = S.defs.find((x) => x.key === key);
            const rows = S.rows.filter((r) => r.key === key);
            const all = rows.find((r) => !r.hqBranchId);
            Drawer.open({
                title: e(d.label), width: '480px',
                contentHtml: `
                    <div class="sip-field"><label class="sip-label" for="fsScope">ใช้กับ</label>
                        <select class="sip-input" id="fsScope" onchange="HQ.views.settings.scope('${e(key)}')">${HQ.branchOptions('', 'ทุกสาขา')}</select></div>
                    <div class="sip-field" id="fsValBox"><label class="sip-label" for="fsVal">ค่า</label>${input(d, all ? all.value : undefined)}</div>
                    <label class="hq-check"><input type="checkbox" id="fsLock" ${all && all.locked ? 'checked' : ''}> ล็อก — สาขาและเครื่องตั้งทับไม่ได้</label>
                    ${rows.length ? `<div class="ds-section-label" style="margin-top:14px">ที่ตั้งไว้แล้ว</div>
                    ${rows.map((r) => `<div style="display:flex;justify-content:space-between;align-items:center;padding:6px 0;border-bottom:0.8px solid #DFDFDF">
                        <span>${r.hqBranchId ? e(code(r.hqBranchId)) : 'ทุกสาขา'}: <b>${e(show(r.value))}</b>${r.locked ? ' · ล็อก' : ''}
                            <span class="hq-sub">· ${e(r.updatedBy || '')}</span></span>
                        <button class="btn btn-ghost btn-sm" onclick="HQ.views.settings.remove(${r.id})">เลิกตั้ง</button></div>`).join('')}` : ''}
                    <div class="ds-note" style="margin-top:12px">เลิกตั้ง = กลับไปใช้ค่าของชั้นถัดไป (ทุกสาขา → ค่าที่สาขาตั้งเอง → ค่าเริ่มต้นของระบบ)</div>`,
                footerHtml: `<button class="btn btn-outline" onclick="Drawer.close()">ยกเลิก</button>
                    <button class="btn btn-primary" onclick="HQ.views.settings.save('${e(key)}')"><i data-lucide="save" class="icon-sm"></i> บันทึก</button>`,
                onOpen: () => window.refreshIcons && refreshIcons(),
            });
        },
        scope(key) {
            const d = S.defs.find((x) => x.key === key);
            const bid = document.getElementById('fsScope').value || null;
            const r = S.rows.find((x) => x.key === key && (x.hqBranchId || null) === bid);
            document.getElementById('fsValBox').innerHTML = `<label class="sip-label" for="fsVal">ค่า</label>${input(d, r ? r.value : undefined)}`;
            document.getElementById('fsLock').checked = !!(r && r.locked);
        },
        async save(key) {
            const d = S.defs.find((x) => x.key === key);
            try {
                await HQ.api('PUT', '/api/hq/settings', { key, value: readValue(d), locked: document.getElementById('fsLock').checked,
                    hqBranchId: document.getElementById('fsScope').value || null });
                Drawer.close(); HQ.toast('บันทึก "' + d.label + '" แล้ว'); HQ.refresh();
            } catch (err) { HQ.toast(err.message, 'error'); }
        },
        async remove(id) {
            try { await HQ.api('DELETE', '/api/hq/settings/' + id); Drawer.close(); HQ.toast('เลิกตั้งแล้ว'); HQ.refresh(); }
            catch (err) { HQ.toast(err.message, 'error'); }
        },
    };
})();
