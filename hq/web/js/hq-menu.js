/**
 * ResFlow HQ — เมนูกลาง
 *   สินค้า: ชื่อไทย/อังกฤษ · ราคากลาง · ราคาพิเศษรายสาขา · สาขาที่ไม่ขาย
 *   หมวด · กลุ่มตัวเลือก (ชื่อ/ราคาเพิ่ม) · นำเมนูจากสาขามาเป็นเมนูกลาง
 * บันทึกแล้วสาขาที่ออนไลน์ได้เมนูใหม่ในรอบซิงก์ถัดไป (ไม่เกิน ~20 วินาที)
 */
(function () {
    'use strict';
    const e = (s) => HQ.esc(s);
    const SERVES = ['STD', 'HOT', 'ICED', 'FRAPPE'];
    const SERVE_TH = { STD: 'ปกติ', HOT: 'ร้อน', ICED: 'เย็น', FRAPPE: 'ปั่น' };
    let M = null;

    const money = (n) => Number(n).toLocaleString('th-TH', { maximumFractionDigits: 2 });
    const pricesText = (p) => SERVES.filter((s) => p.prices[s] !== undefined)
        .map((s) => (s === 'STD' ? '' : SERVE_TH[s] + ' ') + '฿' + money(p.prices[s])).join(' · ') || '—';

    async function render(host) {
        M = await HQ.api('GET', '/api/hq/menu');
        const edit = HQ.canEdit();
        const paired = HQ.branches.filter((b) => b.paired);
        const catName = Object.fromEntries(M.categories.map((c) => [c.id, c.name_th]));
        const brCode = Object.fromEntries(HQ.branches.map((b) => [b.id, b.code]));

        host.innerHTML = `
        ${HQ.header('book-open', 'เมนูกลาง', `${M.products.length} สินค้า · ${M.categories.length} หมวด · สาขาแก้เมนูกลางไม่ได้ กดได้แค่ "หมด"`,
            edit ? `<button class="btn btn-outline" onclick="HQ.views.menu.editCategory()"><i data-lucide="folder-plus" class="icon-sm"></i> เพิ่มหมวด</button>
                    <button class="btn btn-primary" onclick="HQ.views.menu.editProduct()"><i data-lucide="plus" class="icon-sm"></i> เพิ่มสินค้า</button>` : '')}
        ${edit && paired.length ? `<form class="hq-toolbar" onsubmit="event.preventDefault();HQ.views.menu.importFrom()">
            <div class="sip-field"><label class="sip-label" for="impBr">นำเมนูที่มีอยู่ของสาขามาเป็นเมนูกลาง</label>
                <select class="sip-input" id="impBr">${paired.map((b) => `<option value="${e(b.id)}">${e(b.code)} · ${e(b.name)}</option>`).join('')}</select></div>
            <button class="btn btn-outline" type="submit"><i data-lucide="download" class="icon-sm"></i> นำเมนูเข้า</button>
        </form>` : ''}
        ${!M.products.length ? HQ.empty('ยังไม่มีเมนูกลาง', 'เริ่มจาก "นำเมนูเข้า" จากสาขาที่ตั้งเมนูไว้แล้ว หรือเพิ่มสินค้าเอง') : ''}
        ${M.categories.map((c) => {
            const items = M.products.filter((p) => p.category_id === c.id);
            return `<div class="section-card" style="margin-bottom:16px">
                <div class="section-header"><div class="section-title">${e(c.name_th)}
                    <span class="hq-sub">${e(c.name_en || '')} · ${items.length} รายการ${c.active ? '' : ' · ปิดอยู่'}</span></div>
                    ${edit ? `<div class="section-actions"><button class="btn btn-ghost btn-sm" onclick="HQ.views.menu.editCategory('${e(c.id)}')">
                        <i data-lucide="pencil" class="icon-sm"></i> แก้หมวด</button></div>` : ''}</div>
                <div class="card-body">${items.length ? `<table class="data-table compact">
                    <thead><tr><th>สินค้า</th><th>ราคากลาง</th><th>ราคาพิเศษ</th><th>ไม่ขายที่</th><th></th></tr></thead>
                    <tbody>${items.map((p) => `<tr>
                        <td><b>${e(p.name_th)}</b>${p.active ? '' : ' <span class="sip-chip sip-chip-muted">ปิดขาย</span>'}
                            <div class="hq-sub">${e(p.name_en || '')} · <span class="hq-code">${e(p.id)}</span></div></td>
                        <td class="num" style="text-align:left">${pricesText(p)}</td>
                        <td>${Object.keys(p.branchPrices).map((bid) => `<span class="sip-chip">${e(brCode[bid] || '?')}</span>`).join(' ') || '<span class="hq-sub">—</span>'}</td>
                        <td>${p.excludeBranches.map((bid) => `<span class="sip-chip sip-chip-muted">${e(brCode[bid] || '?')}</span>`).join(' ') || '<span class="hq-sub">ขายทุกสาขา</span>'}</td>
                        <td style="text-align:right">${edit ? `<button class="btn btn-outline btn-sm" onclick="HQ.views.menu.editProduct('${e(p.id)}')">
                            <i data-lucide="pencil" class="icon-sm"></i> แก้ไข</button>` : ''}</td></tr>`).join('')}</tbody>
                </table>` : HQ.empty('ยังไม่มีสินค้าในหมวดนี้')}</div></div>`;
        }).join('')}
        ${M.modifierGroups.length ? `<div class="section-card"><div class="section-header"><div class="section-title">
            <i data-lucide="list-checks" class="mi"></i> กลุ่มตัวเลือก</div></div><div class="card-body">
            <table class="data-table compact"><thead><tr><th>กลุ่ม</th><th>ตัวเลือก</th><th></th></tr></thead><tbody>
            ${M.modifierGroups.map((g) => {
                const opts = M.modifierOptions.filter((o) => o.group_id === g.id);
                return `<tr><td><b>${e(g.name_th)}</b> <span class="hq-sub">${e(g.name_en || '')}</span>
                        <div class="hq-sub">${g.type === 'MULTI' ? 'เลือกได้หลายอย่าง' : 'เลือกได้ 1'}${g.required ? ' · บังคับเลือก' : ''}</div></td>
                    <td>${opts.map((o) => e(o.name_th) + (o.price_delta ? ` <span class="hq-sub">+${money(o.price_delta)}</span>` : '')).join(' · ')}</td>
                    <td style="text-align:right">${edit ? `<button class="btn btn-outline btn-sm" onclick="HQ.views.menu.editGroup('${e(g.id)}')">
                        <i data-lucide="pencil" class="icon-sm"></i> แก้ไข</button>` : ''}</td></tr>`;
            }).join('')}</tbody></table></div></div>` : ''}`;
        void catName;
    }

    /* ── ฟอร์มสินค้า ── */
    function productForm(p) {
        const isNew = !p;
        p = p || { id: '', name_th: '', name_en: '', group_th: '', category_id: (M.categories[0] || {}).id, station: 'KITCHEN',
                   prices: { STD: '' }, branchPrices: {}, excludeBranches: [], active: true, recommended: false, sort: 0, art_key: '' };
        const stations = Object.entries(CF_STATIONS).map(([k, v]) =>
            `<option value="${k}" ${p.station === k ? 'selected' : ''}>${e(v.label)}</option>`).join('');
        const priceInput = (id, val) => `<input class="sip-input num" type="number" min="0" step="1" id="${id}" value="${val === undefined ? '' : val}">`;
        return `
        <div class="sip-field"><label class="sip-label" for="fpId">รหัสสินค้า</label>
            <input class="sip-input hq-code" id="fpId" value="${e(p.id)}" ${isNew ? '' : 'disabled'} maxlength="40" placeholder="P-SK10"></div>
        <div class="sip-field"><label class="sip-label" for="fpTh">ชื่อไทย</label><input class="sip-input" id="fpTh" value="${e(p.name_th)}" maxlength="120"></div>
        <div class="sip-field"><label class="sip-label" for="fpEn">ชื่ออังกฤษ (ลูกค้าที่เลือก English เห็น)</label><input class="sip-input" id="fpEn" value="${e(p.name_en || '')}" maxlength="120"></div>
        <div class="hq-grid2" style="grid-template-columns:1fr 1fr;gap:8px">
            <div class="sip-field"><label class="sip-label" for="fpCat">หมวด</label><select class="sip-input" id="fpCat">
                ${M.categories.map((c) => `<option value="${e(c.id)}" ${c.id === p.category_id ? 'selected' : ''}>${e(c.name_th)}</option>`).join('')}</select></div>
            <div class="sip-field"><label class="sip-label" for="fpSt">สถานีครัว</label><select class="sip-input" id="fpSt">${stations}</select></div>
        </div>
        <div class="sip-field"><label class="sip-label" for="fpGroup">กลุ่มย่อยบนป้าย (ไม่บังคับ)</label><input class="sip-input" id="fpGroup" value="${e(p.group_th || '')}" maxlength="80"></div>

        <div class="ds-section-label">ราคากลาง (เว้นว่าง = ไม่มีแบบนั้น)</div>
        <div class="hq-price-grid">${SERVES.map((s) => `<div><label for="fp-${s}">${SERVE_TH[s]}</label>${priceInput('fp-' + s, p.prices[s])}</div>`).join('')}</div>

        ${HQ.branches.length ? `<div class="ds-section-label" style="margin-top:14px">ราคาพิเศษรายสาขา (เว้นว่าง = ใช้ราคากลาง)</div>
        <table class="hq-branch-prices"><thead><tr><th>สาขา</th>${SERVES.map((s) => `<th>${SERVE_TH[s]}</th>`).join('')}<th>ขาย</th></tr></thead><tbody>
            ${HQ.branches.map((b) => `<tr><td><b class="hq-code">${e(b.code)}</b></td>
                ${SERVES.map((s) => `<td>${priceInput(`fb-${b.id}-${s}`, (p.branchPrices[b.id] || {})[s])}</td>`).join('')}
                <td><label class="hq-check"><input type="checkbox" id="fx-${e(b.id)}" ${p.excludeBranches.includes(b.id) ? '' : 'checked'}> ขาย</label></td></tr>`).join('')}
        </tbody></table>` : ''}

        <div class="ds-section-label" style="margin-top:14px">การแสดงผล</div>
        <label class="hq-check"><input type="checkbox" id="fpActive" ${p.active ? 'checked' : ''}> เปิดขาย</label>
        <label class="hq-check"><input type="checkbox" id="fpReco" ${p.recommended ? 'checked' : ''}> เมนูแนะนำ (ขึ้นหน้าแรกคีออสก์)</label>
        <div class="hq-grid2" style="grid-template-columns:1fr 1fr;gap:8px">
            <div class="sip-field"><label class="sip-label" for="fpSort">ลำดับ</label><input class="sip-input" type="number" id="fpSort" value="${p.sort || 0}"></div>
            <div class="sip-field"><label class="sip-label" for="fpArt">ภาพวาดสำรอง (art key)</label><input class="sip-input hq-code" id="fpArt" value="${e(p.art_key || '')}" maxlength="40"></div>
        </div>`;
    }

    function readProduct() {
        const v = (id) => document.getElementById(id).value;
        const prices = {};
        SERVES.forEach((s) => { const x = v('fp-' + s); if (x !== '') prices[s] = Number(x); });
        const branchPrices = {}, excludeBranches = [];
        HQ.branches.forEach((b) => {
            const bp = {};
            SERVES.forEach((s) => { const el = document.getElementById(`fb-${b.id}-${s}`); if (el && el.value !== '') bp[s] = Number(el.value); });
            if (Object.keys(bp).length) branchPrices[b.id] = bp;
            const x = document.getElementById('fx-' + b.id);
            if (x && !x.checked) excludeBranches.push(b.id);
        });
        return {
            id: v('fpId').trim(), nameTh: v('fpTh'), nameEn: v('fpEn'), categoryId: v('fpCat'), station: v('fpSt'),
            groupTh: v('fpGroup'), prices, branchPrices, excludeBranches, sort: Number(v('fpSort')) || 0, artKey: v('fpArt'),
            active: document.getElementById('fpActive').checked, recommended: document.getElementById('fpReco').checked,
        };
    }

    HQ.views.menu = {
        title: 'เมนูกลาง',
        render,

        editProduct(id) {
            const p = id ? M.products.find((x) => x.id === id) : null;
            if (!M.categories.length) { HQ.toast('เพิ่มหมวดก่อนเพิ่มสินค้า', 'error'); return; }
            Drawer.open({
                title: p ? 'แก้ไข ' + e(p.name_th) : 'เพิ่มสินค้าเมนูกลาง', width: '640px',
                contentHtml: productForm(p),
                footerHtml: `${p ? `<button class="btn btn-ghost" onclick="HQ.views.menu.removeProduct('${e(p.id)}')">
                        <i data-lucide="trash-2" class="icon-sm"></i> ลบออกจากเมนูกลาง</button>` : ''}
                    <button class="btn btn-outline" onclick="Drawer.close()">ยกเลิก</button>
                    <button class="btn btn-primary" onclick="HQ.views.menu.saveProduct()"><i data-lucide="save" class="icon-sm"></i> บันทึก</button>`,
                onOpen: () => window.refreshIcons && refreshIcons(),
            });
        },
        async saveProduct() {
            const b = readProduct();
            if (!b.id) { HQ.toast('ต้องระบุรหัสสินค้า', 'error'); return; }
            try {
                await HQ.api('PUT', '/api/hq/products/' + encodeURIComponent(b.id), b);
                Drawer.close();
                HQ.toast('บันทึก ' + b.nameTh + ' แล้ว — สาขาจะได้เมนูใหม่ในไม่กี่วินาที');
                HQ.refresh();
            } catch (err) { HQ.toast(err.message, 'error'); }
        },
        async removeProduct(id) {
            if (!confirm('ลบสินค้านี้ออกจากเมนูกลาง? ทุกสาขาจะซ่อนสินค้านี้ (บิลเก่ายังอยู่ครบ)')) return;
            try { await HQ.api('DELETE', '/api/hq/products/' + encodeURIComponent(id)); Drawer.close(); HQ.toast('ลบออกจากเมนูกลางแล้ว'); HQ.refresh(); }
            catch (err) { HQ.toast(err.message, 'error'); }
        },

        editCategory(id) {
            const c = id ? M.categories.find((x) => x.id === id) : { id: '', name_th: '', name_en: '', sort: M.categories.length + 1, active: true };
            Drawer.open({
                title: id ? 'แก้หมวด' : 'เพิ่มหมวด', width: '440px',
                contentHtml: `
                    <div class="sip-field"><label class="sip-label" for="fcId">รหัสหมวด</label>
                        <input class="sip-input hq-code" id="fcId" value="${e(c.id)}" ${id ? 'disabled' : ''} maxlength="40" placeholder="C-NOODLE"></div>
                    <div class="sip-field"><label class="sip-label" for="fcTh">ชื่อไทย</label><input class="sip-input" id="fcTh" value="${e(c.name_th)}"></div>
                    <div class="sip-field"><label class="sip-label" for="fcEn">ชื่ออังกฤษ</label><input class="sip-input" id="fcEn" value="${e(c.name_en || '')}"></div>
                    <div class="sip-field"><label class="sip-label" for="fcSort">ลำดับ</label><input class="sip-input" type="number" id="fcSort" value="${c.sort}"></div>
                    <label class="hq-check"><input type="checkbox" id="fcActive" ${c.active ? 'checked' : ''}> แสดงหมวดนี้</label>`,
                footerHtml: `${id ? `<button class="btn btn-ghost" onclick="HQ.views.menu.removeCategory('${e(id)}')">ลบหมวด</button>` : ''}
                    <button class="btn btn-outline" onclick="Drawer.close()">ยกเลิก</button>
                    <button class="btn btn-primary" onclick="HQ.views.menu.saveCategory()"><i data-lucide="save" class="icon-sm"></i> บันทึก</button>`,
                onOpen: () => window.refreshIcons && refreshIcons(),
            });
        },
        async saveCategory() {
            const v = (k) => document.getElementById(k).value;
            try {
                await HQ.api('PUT', '/api/hq/categories/' + encodeURIComponent(v('fcId').trim()),
                    { nameTh: v('fcTh'), nameEn: v('fcEn'), sort: Number(v('fcSort')) || 0, active: document.getElementById('fcActive').checked });
                Drawer.close(); HQ.toast('บันทึกหมวดแล้ว'); HQ.refresh();
            } catch (err) { HQ.toast(err.message, 'error'); }
        },
        async removeCategory(id) {
            if (!confirm('ลบหมวดนี้?')) return;
            try { await HQ.api('DELETE', '/api/hq/categories/' + encodeURIComponent(id)); Drawer.close(); HQ.refresh(); }
            catch (err) { HQ.toast(err.message, 'error'); }
        },

        editGroup(id) {
            const g = M.modifierGroups.find((x) => x.id === id);
            const opts = M.modifierOptions.filter((o) => o.group_id === id);
            Drawer.open({
                title: 'กลุ่มตัวเลือก — ' + e(g.name_th), width: '620px',
                contentHtml: `
                    <div class="hq-grid2" style="grid-template-columns:1fr 1fr;gap:8px">
                        <div class="sip-field"><label class="sip-label" for="fgTh">ชื่อไทย</label><input class="sip-input" id="fgTh" value="${e(g.name_th)}"></div>
                        <div class="sip-field"><label class="sip-label" for="fgEn">ชื่ออังกฤษ</label><input class="sip-input" id="fgEn" value="${e(g.name_en || '')}"></div>
                    </div>
                    <label class="hq-check"><input type="checkbox" id="fgReq" ${g.required ? 'checked' : ''}> บังคับให้เลือก</label>
                    <div class="ds-section-label">ตัวเลือก</div>
                    <table class="hq-branch-prices"><thead><tr><th>ชื่อไทย</th><th>ชื่ออังกฤษ</th><th>ตัวย่อ</th><th>+ราคา</th></tr></thead><tbody>
                    ${opts.map((o) => `<tr data-opt="${e(o.id)}">
                        <td><input class="sip-input" data-k="nameTh" value="${e(o.name_th)}" aria-label="ชื่อไทยของ ${e(o.name_th)}"></td>
                        <td><input class="sip-input" data-k="nameEn" value="${e(o.name_en || '')}" aria-label="ชื่ออังกฤษของ ${e(o.name_th)}"></td>
                        <td><input class="sip-input" data-k="shortLabel" value="${e(o.short_label || '')}" maxlength="20" aria-label="ตัวย่อของ ${e(o.name_th)}"></td>
                        <td><input class="sip-input num" type="number" min="0" data-k="priceDelta" value="${o.price_delta}" aria-label="ราคาเพิ่มของ ${e(o.name_th)}"></td></tr>`).join('')}
                    </tbody></table>`,
                footerHtml: `<button class="btn btn-outline" onclick="Drawer.close()">ยกเลิก</button>
                    <button class="btn btn-primary" onclick="HQ.views.menu.saveGroup('${e(id)}')"><i data-lucide="save" class="icon-sm"></i> บันทึก</button>`,
                onOpen: () => window.refreshIcons && refreshIcons(),
            });
        },
        async saveGroup(id) {
            const g = M.modifierGroups.find((x) => x.id === id);
            const options = Array.from(document.querySelectorAll('tr[data-opt]')).map((tr) => {
                const o = M.modifierOptions.find((x) => x.id === tr.dataset.opt);
                const val = (k) => tr.querySelector(`[data-k="${k}"]`).value;
                return { id: o.id, nameTh: val('nameTh'), nameEn: val('nameEn'), shortLabel: val('shortLabel'),
                         priceDelta: Number(val('priceDelta')) || 0, isDefault: o.is_default, sort: o.sort, active: o.active };
            });
            try {
                await HQ.api('PUT', '/api/hq/modifier-groups/' + encodeURIComponent(id), {
                    nameTh: document.getElementById('fgTh').value, nameEn: document.getElementById('fgEn').value,
                    type: g.type, required: document.getElementById('fgReq').checked, sort: g.sort, active: g.active, options });
                Drawer.close(); HQ.toast('บันทึกกลุ่มตัวเลือกแล้ว'); HQ.refresh();
            } catch (err) { HQ.toast(err.message, 'error'); }
        },

        async importFrom() {
            const sel = document.getElementById('impBr');
            const label = sel.options[sel.selectedIndex].text;
            if (!confirm(`นำเมนูของ ${label} มาเป็นเมนูกลาง?\nสินค้าที่รหัสตรงกันจะถูกทับด้วยข้อมูลของสาขานี้ และทุกสาขาจะได้เมนูนี้ในรอบซิงก์ถัดไป`)) return;
            try {
                const r = await HQ.api('POST', '/api/hq/menu/import', { hqBranchId: sel.value });
                HQ.toast(`นำเข้า ${r.products} สินค้า ${r.categories} หมวด ${r.modifierGroups} กลุ่มตัวเลือกแล้ว`);
                HQ.refresh();
            } catch (err) { HQ.toast(err.message, 'error'); }
        },
    };
})();
