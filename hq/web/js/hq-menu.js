/**
 * ResFlow HQ — เมนูกลาง
 *   สินค้า: ชื่อไทย/อังกฤษ · ราคากลาง · ราคาพิเศษรายสาขา · สาขาที่ไม่ขาย
 *   หมวด · กลุ่มตัวเลือก (เพิ่ม/ปิดใช้งาน · ราคาเพิ่ม · ใช้กับแบบเสิร์ฟ/หมวดไหน) · นำเมนูจากสาขามาเป็นเมนูกลาง
 * บันทึกแล้วสาขาที่ออนไลน์ได้เมนูใหม่ในรอบซิงก์ถัดไป (ไม่เกิน ~20 วินาที)
 */
(function () {
    'use strict';
    const e = (s) => HQ.esc(s);
    const SERVES = ['STD', 'HOT', 'ICED', 'FRAPPE'];
    const SERVE_TH = { STD: 'ปกติ', HOT: 'ร้อน', ICED: 'เย็น', FRAPPE: 'ปั่น' };
    let M = null;

    const money = (n) => Number(n).toLocaleString('th-TH', { maximumFractionDigits: 2 });

    const { DRAWER_W } = HQ;
    const card = (...a) => HQ.card(...a), row = (...a) => HQ.row(...a), boxes = (...a) => HQ.boxes(...a), onOff = (...a) => HQ.onOff(...a);
    const picked = (id) => HQ.picked(id), isOn = (id) => HQ.isOn(id);
    const mrow = (onclick, title, sub, meta, off) => `<div class="cf-mrow is-click ${off ? 'is-off' : ''}" onclick="${onclick}">
        <div class="cf-mrow-main"><div class="cf-mrow-title">${title}</div>${sub ? `<div class="cf-mrow-sub">${sub}</div>` : ''}</div>
        <div class="cf-mrow-meta">${meta}</div><i data-lucide="chevron-right" class="icon-sm"></i></div>`;
    const groupType = (g) => (g.type !== 'MULTI' ? 'เลือก 1' : g.max_select ? 'สูงสุด ' + g.max_select : 'หลายอย่าง') + (g.required ? ' · บังคับ' : '');
    const groupsSorted = () => M.modifierGroups.slice().sort((a, b) => (a.sort || 0) - (b.sort || 0));
    const optionsText = (g) => M.modifierOptions.filter((o) => o.group_id === g.id && o.active)
        .map((o) => e(o.name_th) + (o.price_delta ? ' (+' + money(o.price_delta) + ')' : '')).join(' · ');

    function groupListHtml() {
        const catName = Object.fromEntries(M.categories.map((c) => [c.id, c.name_th]));
        const rows = groupsSorted().map((g) => {
            const applies = M.modifierRules.filter((r) => r.group_id === g.id)
                .map((r) => (r.serve_type ? SERVE_TH[r.serve_type] : 'หมวด' + (catName[r.category_id] || '?')));
            const flag = !g.active ? '<span class="status-badge inactive">ปิดใช้งาน</span>'
                : applies.length ? '' : '<span class="status-badge danger">ยังไม่ได้ใช้กับอะไร</span>';
            return mrow(`HQ.views.menu.editGroup('${e(g.id)}')`, e(g.name_th), applies.length ? 'ใช้กับ ' + e(applies.join(' · ')) : '',
                `${flag}<span class="cf-pill">${groupType(g)}</span><span class="cf-mrow-num"><b>${
                    M.modifierOptions.filter((o) => o.group_id === g.id && o.active).length}</b> ตัวเลือก</span>`, !g.active);
        }).join('');
        return `<div class="cf-mlist">${rows || '<div class="ds-empty-sm">ยังไม่มีกลุ่มตัวเลือก</div>'}</div>
            <div class="ds-note">ตัวเลือกผูกกับ "แบบเสิร์ฟ" และ "หมวด" ไม่ได้ผูกกับสินค้าทีละตัว · กดที่แถวเพื่อแก้ไข</div>`;
    }

    function catListHtml() {
        const rows = M.categories.map((c) => mrow(`HQ.views.menu.editCategory('${e(c.id)}')`,
            e(c.name_th) + (c.name_en ? `<small>${e(c.name_en)}</small>` : ''), '',
            `${c.active ? '' : '<span class="status-badge inactive">ปิดใช้งาน</span>'}<span class="cf-mrow-num"><b>${
                M.products.filter((p) => p.category_id === c.id).length}</b> สินค้า</span>`, !c.active)).join('');
        return `<div class="cf-mlist">${rows || '<div class="ds-empty-sm">ยังไม่มีหมวด</div>'}</div>
            <div class="ds-note">กดที่แถวเพื่อแก้ไข · ลำดับแท็บบนคีออสก์ตั้งในช่อง "ลำดับ" ของหมวด</div>`;
    }

    function productGroupsHtml() {
        const cat = document.getElementById('fpCat').value;
        const serves = servesOf(F.prices);
        if (!serves.length) return '<div class="ds-block"><i data-lucide="alert-circle" class="icon-sm"></i> ต้องเปิดขายอย่างน้อยหนึ่งแบบเสิร์ฟก่อน</div>';
        if (!serves.includes(F.serve)) F.serve = serves[0];
        const active = groupsSorted().filter((g) => g.active);
        const shown = active.filter((g) => M.modifierRules.some((r) => r.group_id === g.id && (r.category_id === cat || r.serve_type === F.serve)));
        const hidden = active.filter((g) => !shown.includes(g));
        const picker = serves.length > 1 ? `<div class="cf-mg-picker"><span class="ds-note">ดูตัวเลือกของแบบ</span><div class="ds-segbar">${serves.map((k) =>
            `<button type="button" class="ds-seg ${k === F.serve ? 'active' : ''}" onclick="HQ.views.menu.previewServe('${k}')">${e(CF_SERVE[k].label)}</button>`).join('')}</div></div>` : '';
        const list = shown.length
            ? `<div class="cf-mlist">${shown.map((g) => mrow(`HQ.views.menu.editGroup('${e(g.id)}')`, e(g.name_th), optionsText(g), `<span class="cf-pill">${groupType(g)}</span>`)).join('')}</div>`
            : `<div class="ds-empty-sm">แบบ "${e(CF_SERVE[F.serve].label)}" ไม่แสดงตัวเลือกใด ๆ ตามกฎในระบบ</div>`;
        return picker + list + (hidden.length ? `<div class="ds-note"><i data-lucide="filter" class="icon-sm"></i>
            กฎของแบบเสิร์ฟ/หมวดนี้ซ่อน: ${hidden.map((g) => e(g.name_th)).join(' · ')}</div>` : '');
    }

    /** วาดรายการที่อยู่ใน drawer ใหม่หลังปิดชั้นบน */
    function repaintLists() {
        const put = (id, html) => { const el = document.getElementById(id); if (el) el.innerHTML = html(); };
        put('hqGroupList', groupListHtml); put('hqCatList', catListHtml); put('fpGroups', productGroupsHtml);
        if (window.refreshIcons) refreshIcons();
    }

    /** เปิด drawer (ซ้อนได้) — ฝังค่าที่พิมพ์ไว้ของชั้นล่างลง attribute ก่อน เพราะ DS เก็บชั้นล่างเป็น innerHTML */
    function openDrawer(o) {
        document.querySelectorAll('#drawerRoot.open input').forEach((el) => {
            if (el.type === 'checkbox') el.toggleAttribute('checked', el.checked);
            else if (el.type !== 'file') el.setAttribute('value', el.value);
        });
        document.querySelectorAll('#drawerRoot.open option').forEach((el) => el.toggleAttribute('selected', el.selected));
        Drawer.open(Object.assign({ width: DRAWER_W, onOpen: () => window.refreshIcons && refreshIcons(),
            onClose: () => setTimeout(repaintLists, 0) }, o));
    }

    const view = { cat: 'all', onSale: false, soldOut: false };
    /** สาขาที่สินค้านี้หมดอยู่ — ตามสาขาที่เลือกในเมนูข้าง ('' = ทุกสาขา) */
    const soldAt = (p) => p.soldOutBranches.filter((b) => !HQ.branchId || b === HQ.branchId);
    const money2 = (n) => Number(n).toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const assetUrl = (url) => (!url ? '' : /^(https?:|\/)/.test(url) ? url : '/app/' + url);
    const servesOf = (prices) => CF_SERVE_ORDER.filter((k) => prices[k] !== undefined);
    /** รูปเล็ก/พรีวิวตัวเดียวกับสาขาและคีออสก์ — ไม่มีรูปหรือลิงก์เสีย = ภาพวาดประกอบ */
    const artTile = (p, serve) => CFKioskArt.tile({ categoryId: p.category_id, nameTh: p.name_th, nameEn: p.name_en,
        artKey: p.art_key, imageUrl: assetUrl(p.image_url) }, serve || 'STD');
    const stationChip = (st) => `<span class="sip-chip ${({ BAR: 'sip-chip-progress', KITCHEN: 'sip-chip-active', PREP: 'sip-chip-amber',
        DESSERT: 'sip-chip-ack' })[st] || 'sip-chip-muted'}">${e((CF_STATIONS[st] || {}).label || st)}</span>`;

    function render(host) {
        return HQ.api('GET', '/api/hq/menu').then((menu) => { M = menu; paint(host); });
    }

    function paint(host) {
        const edit = HQ.canEdit();
        const catName = Object.fromEntries(M.categories.map((c) => [c.id, c.name_th]));
        const brCode = Object.fromEntries(HQ.branches.map((b) => [b.id, b.code]));
        const paired = HQ.branches.filter((b) => b.paired);
        if (view.cat !== 'all' && !catName[view.cat]) view.cat = 'all';
        const list = M.products.filter((p) => (view.cat === 'all' || p.category_id === view.cat)
            && (!view.onSale || p.active) && (!view.soldOut || soldAt(p).length));
        const soldOut = M.products.filter((p) => p.active && soldAt(p).length).length;
        const kpi = (icon, value, label, critical) => `<div class="sip-kpi ${critical ? 'critical' : ''}"><i data-lucide="${icon}" class="sip-kpi-icon icon-lg"></i>
            <div class="sip-kpi-value">${value}</div><div class="sip-kpi-label">${label}</div></div>`;
        const seg = (id, label) => `<button class="ds-seg ${view.cat === id ? 'active' : ''}" onclick="HQ.views.menu.setCat('${e(id)}')">${e(label)}</button>`;

        const rows = list.map((p) => {
            const serves = servesOf(p.prices);
            const when = p.avail_from ? `<span class="cf-when"><i data-lucide="clock" class="icon-sm"></i> ${e(String(p.avail_from).slice(0, 5))}–${e(String(p.avail_to).slice(0, 5))}</span>` : '';
            const special = Object.keys(p.branchPrices).map((b) => brCode[b] || '?').join(', ');
            const excluded = p.excludeBranches.map((b) => brCode[b] || '?').join(', ');
            // กลุ่มที่ซ้ำกับชื่อหมวดไม่ต้องบอกซ้ำ
            const sub = [p.group_th === catName[p.category_id] ? '' : p.group_th, p.name_en].filter(Boolean).map(e)
                .concat(when || [], special ? 'ราคาพิเศษ: ' + e(special) : [], excluded ? 'ไม่ขายที่: ' + e(excluded) : []).join(' · ');
            const cost = Object.values(p.prices).map(Number);
            return `<tr>
                <td data-order="${e(p.name_th)}"><div class="cf-prod-cell">
                    ${p.image_url ? `<img class="cf-art-thumb hq-photo" src="${e(assetUrl(p.image_url))}" alt="" loading="lazy">`
                        : `<span class="cf-art-preview cf-art-thumb">${artTile(p, serves.find((k) => k !== 'STD') || serves[0])}</span>`}
                    <div><div class="td-name">${e(p.name_th)}</div><div class="td-sub">${sub}</div></div></div></td>
                <td>${e(catName[p.category_id] || '—')}</td>
                <td><div class="ds-chips cf-chips-tight">${serves.filter((k) => k !== 'STD')
                    .map((k) => `<span class="sip-chip sip-chip-muted">${e(CF_SERVE[k].short)}</span>`).join('') || '<span class="text-light">—</span>'}</div></td>
                <td>${stationChip(p.station)}</td>
                <td class="cf-right cf-money cf-nowrap" data-order="${cost.length ? Math.min(...cost) : 0}">${serves.map((k) => money2(p.prices[k])).join(' / ')}</td>
                <td class="cf-nowrap" data-order="${p.active ? 1 : 0}">${edit
                    ? `<button type="button" class="hq-sw ${p.active ? 'is-on' : ''}" role="switch" aria-checked="${p.active}"
                            onclick="HQ.views.menu.setSale('${e(p.id)}', ${!p.active})"><i></i><span>${p.active ? 'เปิดขาย' : 'ปิดขาย'}</span></button>`
                    : `<span class="status-badge ${p.active ? 'active' : 'inactive'}">${p.active ? 'เปิดขาย' : 'ปิดขาย'}</span>`}</td>
                <td data-order="${soldAt(p).length}">${soldAt(p).length
                    ? `<div class="ds-chips cf-chips-tight" title="สาขาตั้งเป็นหมด — HQ ตั้งเองไม่ได้">${soldAt(p).map((b) => `<span class="status-badge danger">${e(brCode[b] || '?')}</span>`).join('')}</div>`
                    : '<span class="text-light">—</span>'}</td>
                <td class="cf-nowrap cf-right">${edit ? `
                    <button class="ds-icon-btn edit" title="แก้ไข" onclick="HQ.views.menu.editProduct('${e(p.id)}')"><i data-lucide="pencil"></i></button>
                    <button class="ds-icon-btn edit" title="ทำสำเนา — สร้างสินค้าใหม่จากตัวนี้" onclick="HQ.views.menu.editProduct('${e(p.id)}', true)"><i data-lucide="copy"></i></button>` : ''}</td>
            </tr>`;
        }).join('');

        host.innerHTML = `
        ${HQ.header('coffee', 'เมนูและสินค้า', 'จัดการสินค้า ราคา ตัวเลือก และสถานีครัวที่รับผิดชอบ',
            edit ? `${paired.length ? `<button class="btn btn-outline" onclick="HQ.views.menu.openImport()"><i data-lucide="download" class="icon-sm"></i> นำเมนูจากสาขา</button>` : ''}
                <button class="btn btn-outline" onclick="HQ.views.menu.openCategories()"><i data-lucide="folder-tree" class="icon-sm"></i> หมวดหมู่</button>
                <button class="btn btn-outline" onclick="HQ.views.menu.openGroups()"><i data-lucide="list-checks" class="icon-sm"></i> กลุ่มตัวเลือก</button>
                <button class="btn btn-primary" onclick="HQ.views.menu.editProduct()"><i data-lucide="plus" class="icon-sm"></i> เพิ่มรายการสินค้า</button>` : '')}
        <div class="ds-kpi-grid">
            ${kpi('package', M.products.length, 'สินค้าทั้งหมด')}
            ${kpi('check-circle', M.products.filter((p) => p.active).length, 'เปิดขาย')}
            ${kpi('archive', M.products.filter((p) => !p.active).length, 'ปิดขาย')}
            ${kpi('ban', soldOut, 'หมดที่สาขา', soldOut > 0)}
        </div>
        <div class="ds-toolbar"><div class="ds-segbar">${seg('all', 'ทั้งหมด')}${M.categories.map((c) => seg(c.id, c.name_th)).join('')}</div></div>
        <div class="section-card">
            <div class="section-header">
                <div class="section-title"><i data-lucide="list" class="mi"></i> รายการสินค้า <span class="ds-pane-count">${list.length} รายการ</span></div>
                <div class="section-actions cf-menu-tools">
                    <button class="ds-chip-toggle ${view.onSale ? 'is-on' : ''}" onclick="HQ.views.menu.toggleFilter('onSale')">เฉพาะที่เปิดขาย</button>
                    <button class="ds-chip-toggle ${view.soldOut ? 'is-on' : ''}" onclick="HQ.views.menu.toggleFilter('soldOut')">เฉพาะที่มีของหมด</button></div>
            </div>
            <div class="table-responsive"><table class="data-table compact" id="hqProdTable">
                <thead><tr><th>ชื่อสินค้า</th><th>หมวด</th><th class="no-sort">แบบเสิร์ฟ</th><th>สถานี</th>
                    <th class="cf-right cf-nowrap">ราคา (บาท)</th><th>การขาย</th><th>หมดที่สาขา</th><th class="no-sort"></th></tr></thead>
                <tbody>${rows}</tbody></table></div>
        </div>`;
        CFTable.mount('hqProdTable', { small: false, language: Object.assign({}, CFTable.TH, {
            emptyTable: M.products.length ? 'ไม่พบสินค้าที่ตรงเงื่อนไข' : 'ยังไม่มีเมนูกลาง — เริ่มจาก "นำเมนูจากสาขา" หรือเพิ่มสินค้าเอง',
            searchPlaceholder: 'ค้นหาชื่อสินค้า…' }),
            onDraw: () => window.refreshIcons && refreshIcons() });
        if (window.refreshIcons) refreshIcons();
    }

    /** รหัสของใหม่ — ออกที่หน้าเว็บ กดบันทึกซ้ำจึงไม่เกิดตัวซ้ำ */
    const newId = (prefix) => prefix + '-HQ-' + Date.now().toString(36).toUpperCase() + Math.random().toString(36).slice(2, 5).toUpperCase();

    function optionRow(o, type) {
        const input = (k, label, value, extra) =>
            `<td><input class="sip-input" data-k="${k}" value="${e(value == null ? '' : value)}" aria-label="${label}" ${extra || ''}></td>`;
        return `<tr data-opt="${e(o.id)}">
            ${input('nameTh', 'ชื่อไทย', o.name_th)}
            ${input('nameEn', 'ชื่ออังกฤษ', o.name_en)}
            ${input('shortLabel', 'ตัวย่อ', o.short_label, 'maxlength="24"')}
            ${input('priceDelta', 'ราคาเพิ่ม', o.price_delta, 'type="number" min="0"')}
            <td><input type="checkbox" data-k="isDefault" aria-label="ค่าเริ่มต้น" ${o.is_default ? 'checked' : ''} ${type === 'MULTI' ? 'disabled' : ''}
                onchange="if (this.checked) document.querySelectorAll('#fgOpts [data-k=isDefault]').forEach((x) => { if (x !== this) x.checked = false; })"></td>
            <td><input type="checkbox" data-k="active" aria-label="ใช้งาน" ${o.active ? 'checked' : ''}></td></tr>`;
    }

    /** ย่อในเบราว์เซอร์ก่อนส่ง (ด้านยาว 720px เท่าฝั่งสาขา) — รูปมือถือใบละหลาย MB การ์ดบนคีออสก์ใช้ไม่ถึง */
    async function shrink(file) {
        const img = await createImageBitmap(file);
        const k = Math.min(1, 720 / Math.max(img.width, img.height));
        const c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(img.width * k));
        c.height = Math.max(1, Math.round(img.height * k));
        const g = c.getContext('2d');
        g.fillStyle = '#fff';                       // PNG โปร่งใสต้องมีพื้นขาว
        g.fillRect(0, 0, c.width, c.height);
        g.drawImage(img, 0, 0, c.width, c.height);
        const url = c.toDataURL('image/webp', 0.82);
        // เบราว์เซอร์ที่เข้ารหัส webp ไม่ได้จะคืน png (ใหญ่) — ใช้ jpeg แทน
        return (url.startsWith('data:image/webp') ? url : c.toDataURL('image/jpeg', 0.85)).split(',')[1];
    }

    /* ── ฟอร์มสินค้า — จัดวางเหมือน productFormHtml ของสาขา ── */
    let F = null;              // ร่างที่กำลังแก้: ราคา/ต้นทุน/แบบเสิร์ฟที่พรีวิว
    const marginText = (price, cost) => {
        if (cost == null || cost === '' || !(price > 0)) return '';
        const m = price - Number(cost);
        return `กำไร ${money2(m)} (${Math.round(m / price * 100)}%)`;
    };

    function priceRowsHtml() {
        const drink = CF_IS_DRINK_CATEGORY(document.getElementById('fpCat') ? document.getElementById('fpCat').value : F.cat);
        const base = drink ? ['HOT', 'ICED', 'FRAPPE'] : ['STD'];
        // ราคาที่เคยตั้งไว้นอกแกนของหมวดต้องยังเห็นและแก้ได้
        const keys = base.concat(Object.keys(F.prices).filter((k) => !base.includes(k)));
        return keys.map((k) => {
            const on = F.prices[k] !== undefined;
            return `<div class="cf-price-row">
                <span class="cf-price-name">${e(CF_SERVE[k].label)}</span>
                ${boxes('fServe-' + k, [['1', 'ขาย'], ['0', 'ไม่ขาย']], [on ? '1' : '0'], false, `HQ.views.menu.setServe('${k}', this.dataset.v)`)}
                <span class="cf-price-in"><input class="sip-input" type="number" min="0" step="1" id="fp-${k}" value="${on ? F.prices[k] : ''}"
                       ${on ? '' : 'disabled'} placeholder="ไม่มีขาย" oninput="HQ.views.menu.setPrice('${k}')"> บาท</span>
                ${on ? `<span class="cf-price-in">ต้นทุน <input class="sip-input" type="number" min="0" step="0.5" id="fc-${k}"
                       value="${F.costs[k] != null ? F.costs[k] : ''}" placeholder="—" oninput="HQ.views.menu.setPrice('${k}')"></span>
                <span class="cf-margin" id="fMargin-${k}">${marginText(F.prices[k], F.costs[k])}</span>` : ''}
            </div>`;
        }).join('') + '<div class="ds-note">"ไม่ขาย" = ไม่มีขายแบบนั้น (ตรงกับ "–" บนป้ายหน้าร้าน) ไม่ใช่ราคา 0 — คีออสก์ไม่ให้ลูกค้าเลือก · ต้นทุน = ค่าวัตถุดิบและภาชนะต่อหนึ่งที่ (ไม่รวมท็อปปิ้ง) · ไม่ใส่ก็ได้</div>';
    }

    function previewHtml() {
        const serve = servesOf(F.prices)[0];
        return artTile({ category_id: document.getElementById('fpCat') ? document.getElementById('fpCat').value : F.cat,
            name_th: document.getElementById('fpTh') ? document.getElementById('fpTh').value : F.name,
            art_key: document.getElementById('fpArt') ? document.getElementById('fpArt').value : F.art,
            image_url: document.getElementById('fpImg') ? document.getElementById('fpImg').value.trim() : F.image }, serve);
    }

    function productForm(p) {
        F = { prices: Object.assign({}, p.prices), costs: Object.assign({}, p.costs), cat: p.category_id,
              name: p.name_th, art: p.art_key || '', image: p.image_url || '', serve: null };
        const field = (id, label, value, extra) => `<div class="sip-field"><label class="sip-label" for="${id}">${label}</label>
            <input class="sip-input" id="${id}" value="${e(value || '')}" ${extra || ''}></div>`;
        const grid = (html) => `<div class="form-row">${html}</div>`;
        const stations = Object.entries(CF_STATIONS).map(([k, v]) => [k, v.label]);

        return `<input type="hidden" id="fpId" value="${e(p.id)}">`
        + card('ข้อมูลพื้นฐาน',
            grid(field('fpTh', 'ชื่อสินค้า (ไทย)', p.name_th, 'maxlength="120"') + field('fpEn', 'ชื่อสินค้า (อังกฤษ)', p.name_en, 'maxlength="120"'))
            + grid(field('fpDescTh', 'คำอธิบายสั้น ๆ (ไทย)', p.description_th, 'maxlength="200" placeholder="เช่น น้ำซุปกระดูกหมู ผักสด เส้นวุ้น"')
                + field('fpDescEn', 'คำอธิบาย (อังกฤษ)', p.description_en, 'maxlength="200" placeholder="Pork-bone broth, fresh veggies"'))
            + grid(`<div class="sip-field"><label class="sip-label" for="fpCat">หมวด</label><select class="sip-select" id="fpCat" onchange="HQ.views.menu.setCategory()">
                ${M.categories.map((c) => `<option value="${e(c.id)}" ${c.id === p.category_id ? 'selected' : ''}>${e(c.name_th)}</option>`).join('')}</select></div>`
                + field('fpGroup', 'กลุ่มบนป้ายเมนู', p.group_th, 'maxlength="80" placeholder="เช่น ชุดสุกี้"')))
        + card('รูปภาพสินค้า', `<div class="cf-img-row">
                <div id="fpPreview" class="cf-art-preview">${previewHtml()}</div>
                <div class="cf-grow">
                    <div class="sip-field"><label class="sip-label">รูปสินค้า</label>
                        <div class="cf-upload-row">
                            <button type="button" class="btn btn-outline btn-sm" id="fpPick" onclick="document.getElementById('fpFile').click()">
                                <i data-lucide="upload" class="icon-sm"></i> อัปโหลดจากเครื่อง</button>
                            <button type="button" class="btn btn-outline btn-sm" onclick="HQ.views.menu.setImage('')">
                                <i data-lucide="x" class="icon-sm"></i> เอารูปออก</button>
                            <input type="file" id="fpFile" accept="image/jpeg,image/png,image/webp" hidden onchange="HQ.views.menu.upload(this)">
                            <span class="ds-note">JPG · PNG · WebP — ระบบย่อให้เองอัตโนมัติ</span>
                        </div></div>
                    <div class="sip-field"><label class="sip-label" for="fpImg">หรือใส่ลิงก์รูปภาพ</label>
                        <input class="sip-input" id="fpImg" value="${e(p.image_url || '')}" maxlength="500"
                               placeholder="https://…  เว้นว่างเพื่อใช้ภาพวาดประกอบ" oninput="HQ.views.menu.preview()"></div>
                    <div class="sip-field"><label class="sip-label" for="fpArt">ภาพวาดประกอบ</label>
                        <select class="sip-select" id="fpArt" onchange="HQ.views.menu.preview()">
                            <option value="">เลือกอัตโนมัติตามหมวดและแบบเสิร์ฟ</option>
                            ${CFKioskArt.KEYS.map((k) => `<option value="${k}" ${p.art_key === k ? 'selected' : ''}>${e(CFKioskArt.LABEL[k])}</option>`).join('')}
                        </select></div>
                </div></div>`, { hint: 'ลิงก์รูปตายเมื่อไหร่ ระบบกลับไปใช้ภาพวาดให้เอง — คีออสก์ไม่มีวันขึ้นรูปแตก' })
        + card('ราคาตามแบบเสิร์ฟ', `<div id="fpPrices">${priceRowsHtml()}</div>`)
        + card('การขาย',
            row('สถานีครัวที่รับผิดชอบ', '', boxes('fpSt', stations, [p.station]))
            + `<div class="cf-set-body">${grid(field('fpFrom', 'ขายตั้งแต่', String(p.avail_from || '').slice(0, 5), 'type="time"')
                + field('fpTo', 'ถึง', String(p.avail_to || '').slice(0, 5), 'type="time"')
                + field('fpSort', 'ลำดับ', String(p.sort || 0), 'type="number"'))}
                <div class="ds-note">เว้นเวลาว่างทั้งคู่ = ขายทั้งวัน · สต็อกและ "หมด" ตั้งที่สาขา</div></div>`, { flush: true })
        + card('ตัวเลือกเพิ่มเติม', '<div id="fpGroups"></div>')
        + card('สถานะ',
            row('เปิดขาย', 'ปิดขาย = ซ่อนจากทุกสาขา (ไม่ได้ลบ) · "หมด" ตั้งที่สาขา HQ ดูได้อย่างเดียว', onOff('fpActive', p.active))
            + row('เมนูแนะนำ', 'ขึ้นหน้าแรกคีออสก์', onOff('fpReco', p.recommended)), { flush: true })
        + (HQ.branches.length ? card('รายสาขา (เฉพาะส่วนกลาง)', `<table class="hq-branch-prices"><thead><tr><th>สาขา</th>${CF_SERVE_ORDER.map((x) => `<th>${CF_SERVE[x].label}</th>`).join('')}<th>ขาย</th></tr></thead><tbody>
            ${HQ.branches.map((b) => `<tr><td><b class="hq-code">${e(b.code)}</b></td>
                ${CF_SERVE_ORDER.map((x) => `<td><input class="sip-input num" type="number" min="0" step="1" id="fb-${b.id}-${x}" value="${(p.branchPrices[b.id] || {})[x] ?? ''}"></td>`).join('')}
                <td><label class="hq-check"><input type="checkbox" id="fx-${e(b.id)}" ${p.excludeBranches.includes(b.id) ? '' : 'checked'}> ขาย</label></td></tr>`).join('')}
        </tbody></table>`, { hint: 'ราคาพิเศษ เว้นว่าง = ใช้ราคากลาง' }) : '');
    }

    function readProduct() {
        const v = (id) => document.getElementById(id).value;
        const prices = {}, costs = {};
        Object.keys(F.prices).forEach((s) => {
            if (F.prices[s] === '') return;                       // กด "ขาย" แต่ยังไม่ใส่ราคา = ยังไม่มีแบบนั้น
            prices[s] = Number(F.prices[s]);
            if (F.costs[s] != null && F.costs[s] !== '') costs[s] = Number(F.costs[s]);
        });
        const branchPrices = {}, excludeBranches = [];
        HQ.branches.forEach((b) => {
            const bp = {};
            SERVES.forEach((s) => { const el = document.getElementById(`fb-${b.id}-${s}`); if (el && el.value !== '') bp[s] = Number(el.value); });
            if (Object.keys(bp).length) branchPrices[b.id] = bp;
            const x = document.getElementById('fx-' + b.id);
            if (x && !x.checked) excludeBranches.push(b.id);
        });
        return {
            id: v('fpId').trim(), nameTh: v('fpTh'), nameEn: v('fpEn'), categoryId: v('fpCat'), station: picked('fpSt')[0],
            groupTh: v('fpGroup'), prices, branchPrices, excludeBranches, sort: Number(v('fpSort')) || 0, artKey: v('fpArt'), imageUrl: v('fpImg').trim(),
            costs, descriptionTh: v('fpDescTh'), descriptionEn: v('fpDescEn'), availFrom: v('fpFrom'), availTo: v('fpTo'),
            active: isOn('fpActive'), recommended: isOn('fpReco'),
        };
    }

    HQ.views.menu = {
        title: 'เมนูและสินค้า',
        page: 'menu',              // ใช้สไตล์เฉพาะหน้าเมนูชุดเดียวกับสาขา (body[data-page=menu] ใน cf-app.css)
        render,
        /** "หมด" เป็นของสาขา (ส่งขึ้นมาทุก ~3 วิ) — ดึงซ้ำเงียบ ๆ แล้ววาดใหม่เฉพาะตอนมีอะไรเปลี่ยน ไม่ล้างคำค้น/หน้าของตาราง */
        every: Object.assign(async (host) => {
            if (document.querySelector('#drawerRoot.open') || view.saving) return;
            const sig = (m) => JSON.stringify(m.products.map((p) => [p.id, p.active, p.soldOutBranches, p.excludeBranches]));
            const fresh = await HQ.api('GET', '/api/hq/menu');
            if (document.querySelector('#drawerRoot.open') || view.saving) return;
            if (sig(fresh) === sig(M)) return;
            M = fresh; paint(host);
        }, { ms: 15000 }),

        /** สวิตช์เปิด/ปิดขายในแถว — ส่งเฉพาะช่องนี้ ไม่ส่งทั้งฟอร์ม */
        async setSale(id, on) {
            const p = M.products.find((x) => x.id === id);
            if (!p || view.saving) return;
            view.saving = true;
            try {
                await HQ.api('PATCH', '/api/hq/products/' + encodeURIComponent(id) + '/sale', { active: on });
                p.active = on;
                HQ.toast(`${p.name_th} · ${on ? 'เปิดขาย' : 'ปิดขาย'}แล้ว — สาขาได้รับภายในไม่กี่วินาที`);
            } catch (err) { HQ.toast(err.message || 'บันทึกไม่สำเร็จ', 'error'); }
            view.saving = false;
            paint(document.getElementById('hqMain'));
        },

        regroup() { document.getElementById('fpGroups').innerHTML = productGroupsHtml(); if (window.refreshIcons) refreshIcons(); },
        setCat(id) { view.cat = id; CFTable.firstPage('hqProdTable'); paint(document.getElementById('hqMain')); },
        toggleFilter(k) {
            view[k] = !view[k];
            if (view[k]) view[k === 'onSale' ? 'soldOut' : 'onSale'] = false;
            CFTable.firstPage('hqProdTable'); paint(document.getElementById('hqMain'));
        },
        redrawPrices() {
            document.getElementById('fpPrices').innerHTML = priceRowsHtml();
            this.preview(); this.regroup();
        },
        setServe(k, on) {
            if (on === '1') { if (F.prices[k] === undefined) F.prices[k] = ''; }
            else { delete F.prices[k]; delete F.costs[k]; }
            this.redrawPrices();
        },
        setPrice(k) {
            const price = document.getElementById('fp-' + k).value, cost = document.getElementById('fc-' + k);
            F.prices[k] = price === '' ? '' : Number(price);
            F.costs[k] = cost ? cost.value : undefined;
            document.getElementById('fMargin-' + k).textContent = marginText(Number(price), cost && cost.value);
        },
        setCategory() { this.redrawPrices(); },
        previewServe(k) { F.serve = k; this.regroup(); },

        openImport() {
            const paired = HQ.branches.filter((b) => b.paired);
            openDrawer({ title: 'นำเมนูจากสาขา',
                contentHtml: card('สาขาต้นทาง', `<div class="sip-field"><label class="sip-label" for="impBr">นำเมนูที่มีอยู่ของสาขามาเป็นเมนูกลาง</label>
                    <select class="sip-select" id="impBr">${paired.map((b) => `<option value="${e(b.id)}">${e(b.code)} · ${e(b.name)}</option>`).join('')}</select></div>`,
                    { hint: 'สินค้าที่รหัสตรงกันจะถูกทับ และทุกสาขาจะได้เมนูนี้ในรอบซิงก์ถัดไป' }),
                footerHtml: `<button class="btn btn-outline" onclick="Drawer.close()">ยกเลิก</button>
                    <button class="btn btn-primary" onclick="HQ.views.menu.importFrom()"><i data-lucide="download" class="icon-sm"></i> นำเมนูเข้า</button>` });
        },

        openCategories() {
            openDrawer({ title: 'หมวดหมู่สินค้า', contentHtml: `<div id="hqCatList">${catListHtml()}</div>`,
                footerHtml: `<button class="btn btn-outline" onclick="Drawer.close()">ปิด</button>
                    <button class="btn btn-primary" onclick="HQ.views.menu.editCategory()"><i data-lucide="plus" class="icon-sm"></i> เพิ่มหมวด</button>` });
        },
        openGroups() {
            openDrawer({ title: 'กลุ่มตัวเลือก', contentHtml: `<div id="hqGroupList">${groupListHtml()}</div>`,
                footerHtml: `<button class="btn btn-outline" onclick="Drawer.close()">ปิด</button>
                    <button class="btn btn-primary" onclick="HQ.views.menu.editGroup()"><i data-lucide="plus" class="icon-sm"></i> เพิ่มกลุ่มตัวเลือก</button>` });
        },

        /** copy = ทำสำเนา: สินค้าใหม่ที่ค่าทุกอย่างเหมือนตัวเดิม · รหัสใหม่ระบบออกให้ */
        editProduct(id, copy) {
            const src = id ? M.products.find((x) => x.id === id) : null;
            const p = src && !copy ? src : null;
            const firstCat = M.categories.find((c) => c.active) || M.categories[0] || {};
            const catId = view.cat !== 'all' ? view.cat : firstCat.id;
            const drink = !!catId && CF_IS_DRINK_CATEGORY(catId);
            const draft = p || (src
                ? Object.assign({}, src, { id: newId('P'), name_th: src.name_th + ' (สำเนา)', active: true })
                : { id: newId('P'), name_th: '', name_en: '', group_th: '', category_id: catId, station: CF_CATEGORY_STATION[catId] || CF_STATION_KEYS[0],
                    prices: drink ? { ICED: '' } : { STD: '' }, branchPrices: {}, excludeBranches: [], active: true, recommended: false,
                    sort: 0, art_key: '', image_url: '', costs: {} });
            if (!M.categories.length) { HQ.toast('เพิ่มหมวดก่อนเพิ่มสินค้า', 'error'); return; }
            openDrawer({
                title: p ? 'แก้ไข: ' + e(p.name_th) : src ? 'ทำสำเนา: ' + e(src.name_th) : 'เพิ่มรายการสินค้า',
                contentHtml: productForm(draft),
                footerHtml: `${p ? `<button class="btn btn-ghost" onclick="HQ.views.menu.removeProduct('${e(p.id)}')">
                        <i data-lucide="trash-2" class="icon-sm"></i> ลบออกจากเมนูกลาง</button>` : ''}
                    <button class="btn btn-outline" onclick="Drawer.close()">ยกเลิก</button>
                    <button class="btn btn-primary" onclick="HQ.views.menu.saveProduct()"><i data-lucide="save" class="icon-sm"></i> บันทึก</button>`,
                onOpen: () => this.regroup(),
            });
        },
        preview() { document.getElementById('fpPreview').innerHTML = previewHtml(); },
        setImage(url) { document.getElementById('fpImg').value = url; this.preview(); },
        async upload(input) {
            const file = input.files[0];
            input.value = '';
            if (!file) return;
            const btn = document.getElementById('fpPick');
            btn.disabled = true;
            try {
                let data;
                try { data = await shrink(file); } catch (x) { throw new Error('อ่านไฟล์รูปไม่ได้'); }
                const r = await HQ.api('POST', '/api/hq/media', { data });
                this.setImage(r.url);
                HQ.toast('อัปโหลดแล้ว — กดบันทึกเพื่อใช้รูปนี้');
            } catch (err) { HQ.toast(err.message, 'error'); }
            finally { btn.disabled = false; }
        },
        async saveProduct() {
            const b = readProduct();
            if (!b.nameTh.trim()) { HQ.toast('ต้องระบุชื่อสินค้า', 'error'); return; }
            try {
                await HQ.api('PUT', '/api/hq/products/' + encodeURIComponent(b.id), b);
                await HQ.refresh(); Drawer.close();
                HQ.toast('บันทึก ' + b.nameTh + ' แล้ว — สาขาจะได้เมนูใหม่ในไม่กี่วินาที');
            } catch (err) { HQ.toast(err.message, 'error'); }
        },
        async removeProduct(id) {
            if (!confirm('ลบสินค้านี้ออกจากเมนูกลาง? ทุกสาขาจะซ่อนสินค้านี้ (บิลเก่ายังอยู่ครบ)')) return;
            try { await HQ.api('DELETE', '/api/hq/products/' + encodeURIComponent(id)); await HQ.refresh(); Drawer.close(); HQ.toast('ลบออกจากเมนูกลางแล้ว'); }
            catch (err) { HQ.toast(err.message, 'error'); }
        },

        editCategory(id) {
            const c = id ? M.categories.find((x) => x.id === id) : { id: '', name_th: '', name_en: '', sort: M.categories.length + 1, active: true };
            openDrawer({
                title: id ? 'แก้ไขหมวด — ' + e(c.name_th) : 'เพิ่มหมวด',
                contentHtml: card('หมวด', `
                        <div class="form-row">
                            <div class="sip-field"><label class="sip-label" for="fcId">รหัสหมวด</label>
                                <input class="sip-input hq-code" id="fcId" value="${e(c.id)}" ${id ? 'disabled' : ''} maxlength="40" placeholder="C-NOODLE"></div>
                            <div class="sip-field"><label class="sip-label" for="fcSort">ลำดับ</label><input class="sip-input" type="number" id="fcSort" value="${c.sort}"></div>
                        </div>
                        <div class="form-row">
                            <div class="sip-field"><label class="sip-label" for="fcTh">ชื่อหมวด (ไทย)</label><input class="sip-input" id="fcTh" value="${e(c.name_th)}" placeholder="เช่น ของทานเล่น"></div>
                            <div class="sip-field"><label class="sip-label" for="fcEn">ชื่อหมวด (อังกฤษ)</label><input class="sip-input" id="fcEn" value="${e(c.name_en || '')}" placeholder="Appetizers"></div>
                        </div>`, { hint: 'ตัวเลือก (เช่น เส้น หรือน้ำจิ้ม) ผูกกับหมวดได้ที่ "กลุ่มตัวเลือก"' })
                    + card('สถานะ', row('ใช้งานหมวดนี้', 'ปิด = หมวดและสินค้าในหมวดหายจากคีออสก์', onOff('fcActive', c.active)), { flush: true }),
                footerHtml: `${id ? `<button class="btn btn-ghost" onclick="HQ.views.menu.removeCategory('${e(id)}')">ลบหมวด</button>` : ''}
                    <button class="btn btn-outline" onclick="Drawer.close()">กลับ</button>
                    <button class="btn btn-primary" onclick="HQ.views.menu.saveCategory()"><i data-lucide="save" class="icon-sm"></i> บันทึก</button>`,
            });
        },
        async saveCategory() {
            const v = (k) => document.getElementById(k).value;
            try {
                await HQ.api('PUT', '/api/hq/categories/' + encodeURIComponent(v('fcId').trim()),
                    { nameTh: v('fcTh'), nameEn: v('fcEn'), sort: Number(v('fcSort')) || 0, active: isOn('fcActive') });
                HQ.toast('บันทึกหมวดแล้ว'); await HQ.refresh(); Drawer.close();
            } catch (err) { HQ.toast(err.message, 'error'); }
        },
        async removeCategory(id) {
            if (!confirm('ลบหมวดนี้?')) return;
            try { await HQ.api('DELETE', '/api/hq/categories/' + encodeURIComponent(id)); await HQ.refresh(); Drawer.close(); }
            catch (err) { HQ.toast(err.message, 'error'); }
        },

        editGroup(id) {
            const g = id ? M.modifierGroups.find((x) => x.id === id)
                : { id: newId('MG'), name_th: '', name_en: '', type: 'SINGLE', required: false, max_select: null, active: true,
                    sort: M.modifierGroups.reduce((m, x) => Math.max(m, x.sort), 0) + 10 };
            const rules = M.modifierRules.filter((r) => r.group_id === g.id);
            const opts = M.modifierOptions.filter((o) => o.group_id === g.id);
            this._group = g;
            openDrawer({
                title: id ? 'กลุ่มตัวเลือก — ' + e(g.name_th) : 'เพิ่มกลุ่มตัวเลือก',
                contentHtml: card('กลุ่ม', `<div class="form-row">
                        <div class="sip-field"><label class="sip-label" for="fgTh">ชื่อกลุ่ม (ไทย)</label><input class="sip-input" id="fgTh" value="${e(g.name_th)}" placeholder="เช่น เส้น น้ำจิ้ม"></div>
                        <div class="sip-field"><label class="sip-label" for="fgEn">ชื่อกลุ่ม (อังกฤษ)</label><input class="sip-input" id="fgEn" value="${e(g.name_en || '')}" placeholder="Noodles"></div>
                    </div>`)
                    + card('การเลือก',
                        row('รูปแบบการเลือก', '', boxes('fgType', [['SINGLE', 'เลือกได้ 1'], ['MULTI', 'เลือกได้หลายอย่าง']], [g.type], false, 'HQ.views.menu.groupType()'))
                        + `<label class="cf-set-row cf-set-num" id="fgMaxRow" ${g.type === 'MULTI' ? '' : 'hidden'}>
                            <span class="cf-set-title">เลือกได้สูงสุด <small class="cf-muted">(เว้นว่าง = ไม่จำกัด)</small></span>
                            <span class="cf-sec"><input class="sip-input" type="number" min="1" max="20" id="fgMax" value="${g.max_select || ''}"> อย่าง</span></label>`
                        + row('บังคับให้เลือก', 'ลูกค้าต้องเลือกก่อนใส่ตะกร้า', onOff('fgReq', g.required))
                        + row('ใช้งานกลุ่มนี้', '', onOff('fgActive', g.active)), { flush: true })
                    + card('ใช้กับ', `<label class="cf-field-label">แบบเสิร์ฟ</label>
                        ${boxes('fgServes', SERVES.map((x) => [x, SERVE_TH[x]]), rules.map((r) => r.serve_type), true)}
                        <label class="cf-field-label cf-mt-14">หมวด</label>
                        ${boxes('fgCats', M.categories.map((c) => [c.id, c.name_th + (c.active ? '' : ' (ปิด)')]), rules.map((r) => r.category_id), true)}
                        <div class="ds-note cf-mt-14">ลูกค้าเห็นกลุ่มนี้เมื่อสั่งแบบเสิร์ฟที่เลือก <b>หรือ</b> สินค้าในหมวดที่เลือก</div>`)
                    + card('ตัวเลือกในกลุ่ม', `
                        <table class="hq-branch-prices"><thead><tr><th>ชื่อไทย</th><th>ชื่ออังกฤษ</th><th>ตัวย่อ</th><th>+ราคา</th><th>เริ่มต้น</th><th>ใช้งาน</th></tr></thead>
                        <tbody id="fgOpts">${opts.map((o) => optionRow(o, g.type)).join('')}</tbody></table>
                        <div class="ds-note cf-mt-10">ตัวเลือกลบไม่ได้ (บิลเก่าอ้างถึง) — เอาติ๊ก "ใช้งาน" ออกแทน</div>`,
                        { action: `<button type="button" class="btn btn-outline btn-sm" onclick="HQ.views.menu.addOption()">
                            <i data-lucide="plus" class="icon-sm"></i> เพิ่มตัวเลือก</button>` }),
                footerHtml: `<button class="btn btn-outline" onclick="Drawer.close()">กลับ</button>
                    <button class="btn btn-primary" onclick="HQ.views.menu.saveGroup()"><i data-lucide="save" class="icon-sm"></i> บันทึก</button>`,
            });
        },
        /** สลับรูปแบบ: เพดานใช้กับ "หลายอย่าง" · ค่าเริ่มต้นใช้กับ "เลือกได้ 1" */
        groupType() {
            const multi = picked('fgType')[0] === 'MULTI';
            document.getElementById('fgMaxRow').hidden = !multi;
            document.querySelectorAll('#fgOpts [data-k="isDefault"]').forEach((el) => { el.disabled = multi; if (multi) el.checked = false; });
        },
        addOption() {
            const type = picked('fgType')[0];
            document.getElementById('fgOpts').insertAdjacentHTML('beforeend',
                optionRow({ id: newId('MO'), name_th: '', name_en: '', short_label: '', price_delta: 0, is_default: false, active: true }, type));
            document.querySelector('#fgOpts tr:last-child [data-k="nameTh"]').focus();
        },
        async saveGroup() {
            const g = this._group;
            const options = Array.from(document.querySelectorAll('#fgOpts tr[data-opt]')).map((tr, i) => {
                const el = (k) => tr.querySelector(`[data-k="${k}"]`);
                const old = M.modifierOptions.find((x) => x.id === tr.dataset.opt);
                return { id: tr.dataset.opt, nameTh: el('nameTh').value.trim(), nameEn: el('nameEn').value,
                         shortLabel: el('shortLabel').value, priceDelta: Number(el('priceDelta').value) || 0,
                         isDefault: el('isDefault').checked, active: el('active').checked, sort: old ? old.sort : 1000 + i };
            }).filter((o) => o.nameTh || M.modifierOptions.some((x) => x.id === o.id));   // แถวใหม่ที่ไม่ได้กรอก = ทิ้ง
            const body = {
                nameTh: document.getElementById('fgTh').value.trim(), nameEn: document.getElementById('fgEn').value,
                type: picked('fgType')[0], maxSelect: picked('fgType')[0] === 'MULTI' ? document.getElementById('fgMax').value : '',
                required: isOn('fgReq'), active: isOn('fgActive'),
                sort: g.sort, options, serveTypes: picked('fgServes'), categoryIds: picked('fgCats'),
            };
            if (!body.nameTh) { HQ.toast('ต้องระบุชื่อกลุ่ม', 'error'); return; }
            if (body.active && !body.serveTypes.length && !body.categoryIds.length
                && !confirm('กลุ่มนี้ยังไม่ได้ใช้กับแบบเสิร์ฟหรือหมวดใด ลูกค้าจะไม่เห็น บันทึกต่อหรือไม่?')) return;
            try {
                await HQ.api('PUT', '/api/hq/modifier-groups/' + encodeURIComponent(g.id), body);
                HQ.toast('บันทึกกลุ่มตัวเลือกแล้ว — สาขาจะได้ในไม่กี่วินาที'); await HQ.refresh(); Drawer.close();
            } catch (err) { HQ.toast(err.message, 'error'); }
        },

        async importFrom() {
            const sel = document.getElementById('impBr');
            const label = sel.options[sel.selectedIndex].text;
            if (!confirm(`นำเมนูของ ${label} มาเป็นเมนูกลาง?\nสินค้าที่รหัสตรงกันจะถูกทับด้วยข้อมูลของสาขานี้ และทุกสาขาจะได้เมนูนี้ในรอบซิงก์ถัดไป`)) return;
            try {
                const r = await HQ.api('POST', '/api/hq/menu/import', { hqBranchId: sel.value });
                HQ.toast(`นำเข้า ${r.products} สินค้า ${r.categories} หมวด ${r.modifierGroups} กลุ่มตัวเลือกแล้ว`);
                await HQ.refresh(); Drawer.close();
            } catch (err) { HQ.toast(err.message, 'error'); }
        },
    };
})();
