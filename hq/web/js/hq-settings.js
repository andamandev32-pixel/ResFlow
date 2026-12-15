/**
 * ResFlow HQ — ค่าตั้งกลาง
 * ตั้งได้เฉพาะคีย์ที่ shared/rf-settings.js อนุญาตชั้น HQ · ทุกสาขา หรือเฉพาะสาขา (เฉพาะสาขาชนะ)
 * ล็อก = สาขา/เครื่องตั้งทับไม่ได้ · ไม่ล็อก = เป็นค่าเริ่มต้นที่สาขาเปลี่ยนเองได้
 */
(function () {
    'use strict';
    const e = (s) => HQ.esc(s);
    let S = null;
    let tab = 'shop';

    // แท็บ ลำดับแถว และชื่อตัวเลือกใช้ชุดเดียวกับหน้าตั้งค่าสาขา (shared/rf-settings-ui.js)
    // คีย์ใหม่ที่ยังไม่ได้จัดหมวดไปอยู่ "อื่น ๆ" เอง
    const { GROUPS, CHOICES } = RFSettingsUI;
    // ค่าเป็นโครงสร้างซ้อน แก้เป็นช่องข้อความไม่ได้ — ตั้งที่หน้าตั้งค่าเมนูของสาขา
    const HIDDEN = ['menuLayout'];

    function groups() {
        const byKey = new Map(S.defs.filter((d) => !HIDDEN.includes(d.key)).map((d) => [d.key, d]));
        const out = GROUPS.map(([id, icon, label, hint, keys]) => {
            const defs = keys.map((k) => byKey.get(k)).filter(Boolean);
            keys.forEach((k) => byKey.delete(k));
            return { id, icon, label, hint, defs };
        });
        if (byKey.size) out.push({ id: 'other', icon: 'ellipsis', label: 'อื่น ๆ', hint: '', defs: [...byKey.values()] });
        return out.filter((g) => g.defs.length);
    }

    const show = (key, v) => RFSettingsUI.show(key, v);
    const code = (bid) => (HQ.branches.find((b) => b.id === bid) || {}).code || '?';

    async function render(host) {
        S = await HQ.api('GET', '/api/hq/settings');
        const edit = HQ.canEdit();
        const rowsOf = (k) => S.rows.filter((r) => r.key === k);
        const list = groups();
        const g = list.find((x) => x.id === tab) || list[0];
        const setIn = (x) => x.defs.filter((d) => rowsOf(d.key).length).length;
        host.innerHTML = `
        ${HQ.header('settings', 'ค่าตั้งกลาง', 'ค่าที่ล็อกไว้ สาขาและเครื่องตั้งทับไม่ได้ · ค่าเฉพาะสาขาชนะค่าทุกสาขา')}
        <div class="rf-tabs" role="tablist">${list.map((x) => `
            <button type="button" role="tab" class="rf-tab ${x.id === g.id ? 'is-on' : ''}" aria-selected="${x.id === g.id}"
                    onclick="HQ.views.settings.show('${x.id}')">
                <i data-lucide="${x.icon}" class="icon-sm"></i> ${e(x.label)}${setIn(x) ? `<em title="ตั้งไว้แล้ว">${setIn(x)}</em>` : ''}</button>`).join('')}</div>
        <div class="section-card"><div class="card-body">
            <div class="hq-group-head"><h2>${e(g.label)}</h2><span class="hq-sub">${e(g.hint)}</span></div>
            <table class="data-table compact hq-settings">
            <thead><tr><th>ค่าตั้ง</th><th>ค่าเริ่มต้นของระบบ</th><th>ทุกสาขา</th><th>เฉพาะสาขา</th><th></th></tr></thead>
            <tbody>${g.defs.map((d) => {
                const rows = rowsOf(d.key);
                const all = rows.find((r) => !r.hqBranchId);
                const per = rows.filter((r) => r.hqBranchId);
                const lock = (r) => (r.locked ? ' <span class="hq-lock"><i data-lucide="lock" class="icon-sm"></i>ล็อก</span>' : '');
                return `<tr><td>${e(d.label)}</td>
                    <td class="hq-sub">${e(show(d.key, d.def))}</td>
                    <td>${all ? `<b>${e(show(d.key, all.value))}</b>${lock(all)}` : '<span class="hq-sub">ไม่ได้ตั้ง</span>'}</td>
                    <td>${per.map((r) => `<span class="sip-chip">${e(code(r.hqBranchId))}: ${e(show(d.key, r.value))}${r.locked ? ' · ล็อก' : ''}</span>`).join(' ') || '<span class="hq-sub">—</span>'}</td>
                    <td style="text-align:right">${edit ? `<button class="btn btn-outline btn-sm" onclick="HQ.views.settings.edit('${e(d.key)}')">
                        <i data-lucide="pencil" class="icon-sm"></i> ตั้งค่า</button>` : ''}</td></tr>`;
            }).join('')}</tbody></table></div></div>`;
        if (window.refreshIcons) refreshIcons();
        RFTabs.mount(host.querySelector('.rf-tabs'));
    }

    function input(d, value) {
        const v = value === undefined ? d.def : value;
        if (CHOICES[d.key]) return HQ.boxes('fsVal', CHOICES[d.key].map(([x, l]) => [String(x), e(l)]), [String(v)]);
        if (typeof d.def === 'boolean') return HQ.boxes('fsVal', [['true', 'เปิด'], ['false', 'ปิด']], [String(!!v)]);
        if (typeof d.def === 'number') return `<input class="sip-input num" type="number" id="fsVal" value="${e(v)}" step="any">`;
        return `<input class="sip-input" id="fsVal" value="${e(v)}">`;
    }
    function readValue(d) {
        if (CHOICES[d.key]) return (CHOICES[d.key].find(([x]) => String(x) === HQ.picked('fsVal')[0]) || [])[0];
        if (typeof d.def === 'boolean') return HQ.picked('fsVal')[0] === 'true';
        const raw = document.getElementById('fsVal').value;
        if (typeof d.def === 'number') return Number(raw);
        return raw;
    }

    HQ.views.settings = {
        title: 'ค่าตั้งกลาง',
        render,
        show(id) { tab = id; HQ.refresh(); },
        edit(key) {
            const d = S.defs.find((x) => x.key === key);
            const rows = S.rows.filter((r) => r.key === key);
            const all = rows.find((r) => !r.hqBranchId);
            Drawer.open({
                title: e(d.label), width: HQ.DRAWER_W,
                contentHtml: HQ.card('ค่าตั้ง', `
                        <div class="sip-field"><label class="sip-label" for="fsScope">ใช้กับ</label>
                            <select class="sip-input" id="fsScope" onchange="HQ.views.settings.scope('${e(key)}')">${HQ.branchOptions('', 'ทุกสาขา')}</select></div>
                        <div class="sip-field" id="fsValBox"><label class="sip-label" for="fsVal">ค่า</label>${input(d, all ? all.value : undefined)}</div>`)
                    + HQ.card('การล็อก', HQ.row('ล็อกค่านี้', 'สาขาและเครื่องตั้งทับไม่ได้', HQ.onOff('fsLock', !!(all && all.locked))), { flush: true })
                    + (rows.length ? HQ.card('ที่ตั้งไว้แล้ว', rows.map((r) => HQ.row(
                            `${r.hqBranchId ? e(code(r.hqBranchId)) : 'ทุกสาขา'}: ${e(show(key, r.value))}${r.locked ? ' · ล็อก' : ''}`,
                            e(r.updatedBy || ''),
                            `<button class="btn btn-outline btn-sm" onclick="HQ.views.settings.remove(${r.id})">เลิกตั้ง</button>`)).join(''), { flush: true }) : '')
                    + '<div class="ds-note">เลิกตั้ง = กลับไปใช้ค่าของชั้นถัดไป (ทุกสาขา → ค่าที่สาขาตั้งเอง → ค่าเริ่มต้นของระบบ)</div>',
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
            HQ.box(document.querySelector(`#fsLock > [data-v="${r && r.locked ? '1' : '0'}"]`));
        },
        async save(key) {
            const d = S.defs.find((x) => x.key === key);
            try {
                await HQ.api('PUT', '/api/hq/settings', { key, value: readValue(d), locked: HQ.isOn('fsLock'),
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
