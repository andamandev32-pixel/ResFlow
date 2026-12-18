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
    let view = null; // การ์ดที่กางอยู่ (ทีละใบ): null = ไม่มี · '' = ค่ากลางทุกสาขา · ไม่งั้นคือ hqBranchId
    let opening = false;
    let advOpen = false;   // "ตั้งค่าขั้นสูง" กางอยู่ไหม

    // แท็บ ลำดับแถว และชื่อตัวเลือกใช้ชุดเดียวกับหน้าตั้งค่าสาขา (shared/rf-settings-ui.js)
    // คีย์ใหม่ที่ยังไม่ได้จัดหมวดไปอยู่ "อื่น ๆ" เอง
    const { GROUPS, CHOICES, ADVANCED, DEPENDS } = RFSettingsUI;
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

    const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    const isPick = (d) => typeof d.def === 'boolean' || !!CHOICES[d.key];   // ไม่ต้องพิมพ์ค่า → กดเปลี่ยนในตารางเลย
    const fixedByCentral = (key, bid) => !!bid && !existing(key, bid) && !!(existing(key, null) || {}).locked;
    const editButton = (d) => (HQ.canEdit() && !isPick(d) ? `<button class="btn btn-outline btn-sm" ${fixedByCentral(d.key, view) ? 'disabled title="เปลี่ยนที่การ์ดค่ากลาง"' : ''} onclick="HQ.views.settings.edit('${e(d.key)}')">
        <i data-lucide="pencil" class="icon-sm"></i> ตั้งค่า</button>` : '');
    const unset = '<span class="hq-sub">—</span>';

    // ปุ่มบอกว่าสาขาแก้ค่านี้ได้ไหม กดเพื่อสลับ (= ล็อก/ปลดล็อก) · bid = '' คือค่ากลางทุกสาขา
    function rowLock(d, bid) {
        if (!HQ.canEdit()) return '';
        const own = existing(d.key, bid || null);
        const central = bid && !own ? existing(d.key, null) : null;   // การ์ดสาขาที่ใช้ค่ากลางอยู่
        const locked = !!(own || central || {}).locked;
        const eff = bid ? (S.effective[bid] || {})[d.key] : null;
        const can = own || (eff && eff.from !== 'DEFAULT' && eff.value !== '');
        const off = central && central.locked ? 'เปลี่ยนที่การ์ดค่ากลาง' : can ? '' : 'ยังไม่มีค่าที่ตั้งไว้';
        return `<button type="button" class="btn btn-sm ${locked ? 'btn-primary' : 'btn-outline'}" aria-pressed="${locked}"
            ${off ? `disabled title="${off}"` : ''} onclick="HQ.views.settings.lockKey('${e(d.key)}', '${e(bid)}', ${!locked})">
            <i data-lucide="${locked ? 'lock' : 'lock-open'}" class="icon-sm"></i> ${locked ? 'สาขาแก้ไม่ได้' : 'สาขาแก้ได้'}</button>`;
    }

    // สวิตช์ (เปิด/ปิด) หรือปุ่มตัวเลือก — กดแล้วบันทึกทันที · ห้ามขึ้นบรรทัดในผลลัพธ์ (ช่องค่าเป็น pre-line)
    function picker(d, value, bid) {
        const off = !HQ.canEdit() ? 'disabled' : fixedByCentral(d.key, bid) ? 'disabled title="เปลี่ยนที่การ์ดค่ากลาง"' : '';
        const call = (i) => `onclick="HQ.views.settings.set('${e(d.key)}', '${e(bid)}', ${i})"`;
        if (CHOICES[d.key]) {
            return `<span class="hq-row-actions hq-choices">${CHOICES[d.key].map(([v, label], i) => `<button type="button" class="btn btn-sm ${v === value ? 'btn-primary' : 'btn-outline'}" aria-pressed="${v === value}" ${off} ${call(i)}>${e(label)}</button>`).join('')}</span>`;
        }
        return `<button type="button" role="switch" class="hq-switch" aria-checked="${!!value}" aria-label="${e(d.label)}" ${off} ${call(value ? 0 : 1)}><i></i></button> <span class="hq-sub">${e(show(d.key, !!value))}</span>`;
    }

    const overridden = (key, bid) => ((S.effective[bid] || {})[key] || {}).from === 'BRANCH';
    const note = (text) => `<div class="hq-sub">${e(text)}</div>`;
    // ค่ากลาง: บอกว่าสาขาไหนใช้ค่าอื่นอยู่ แก้ตรงนี้แล้วสาขานั้นจะไม่เปลี่ยน
    function skipped(key) {
        const codes = HQ.branches.filter((b) => existing(key, b.id) || overridden(key, b.id)).map((b) => b.code);
        return codes.length ? note('สาขาที่ใช้ค่าอื่นอยู่: ' + codes.join(', ')) : '';
    }

    const nameCell = (d) => `<td class="${DEPENDS[d.key] ? 'rf-dep' : ''}">${e(d.label)}${RFSettingsUI.desc(d.key) ? `<div class="hq-sub">${e(RFSettingsUI.desc(d.key))}</div>` : ''}</td>`;
    // ช่องทางรับเงินเปิดอยู่ไหม ในการ์ดที่กางอยู่ · การ์ดค่ากลาง: เปิดที่กลางหรือมีสาขาไหนเปิด ก็ต้องตั้งค่าได้
    const channelOn = (key) => {
        const def = (S.defs.find((d) => d.key === key) || {}).def;
        const at = (bid) => ((S.effective[bid] || {})[key] || {}).value;
        if (view) return !!(at(view) ?? def);
        return !!((existing(key, null) || {}).value ?? def) || HQ.branches.some((b) => at(b.id));
    };
    // รายการปกติก่อน แล้วจึงแถวปุ่มกาง/พับรายการขั้นสูง
    function bodyRows(all, row, span) {
        const defs = all.filter((d) => RFSettingsUI.needed(d.key, channelOn));
        const adv = defs.filter((d) => ADVANCED.includes(d.key));
        const more = !adv.length ? '' : `<tr><td colspan="${span}"><button type="button" class="btn btn-outline btn-sm" aria-expanded="${advOpen}" onclick="HQ.views.settings.advanced()">
                <i data-lucide="${advOpen ? 'chevron-up' : 'chevron-down'}" class="icon-sm"></i> ตั้งค่าขั้นสูง (${adv.length})</button></td></tr>`;
        return defs.filter((d) => !ADVANCED.includes(d.key)).map(row).join('') + more + (advOpen ? adv.map(row).join('') : '');
    }

    function allTable(defs) {
        return `<thead><tr><th>ค่าตั้ง</th><th>ค่ากลาง (ทุกสาขา)</th><th></th></tr></thead>
        <tbody>${bodyRows(defs, (d) => {
            const all = existing(d.key, null);
            return `<tr>${nameCell(d)}
                <td>${isPick(d) ? picker(d, all ? all.value : d.def, '') + (all ? '' : ' <span class="hq-sub">· ยังไม่ได้ตั้ง</span>') : all ? `<b>${e(show(d.key, all.value))}</b>` : '<span class="hq-sub">ยังไม่ได้ตั้ง</span>'}${all ? skipped(d.key) : ''}</td>
                <td style="text-align:right"><span class="hq-row-actions">${editButton(d)}${rowLock(d, '')}${all && HQ.canEdit()
                    ? `<button type="button" class="btn btn-outline btn-sm" onclick="HQ.views.settings.remove(${all.id})">ล้างค่า</button>` : ''}</span></td></tr>`;
        }, 3)}</tbody>`;
    }

    function branchTable(defs) {
        return `<thead><tr><th>ค่าตั้ง</th><th>ค่าที่สาขานี้ใช้</th><th>ที่มา</th><th></th></tr></thead>
        <tbody>${bodyRows(defs, (d) => {
            const eff = (S.effective[view] || {})[d.key];
            const hqSet = existing(d.key, view) || existing(d.key, null);
            // ใครกำหนดค่าที่ใช้อยู่
            const from = eff && eff.from === 'HQ' ? 'ส่วนกลาง' : eff && eff.from === 'BRANCH' ? 'สาขา' : 'ยังไม่ได้ตั้ง';
            return `<tr>${nameCell(d)}
                <td>${isPick(d) ? picker(d, eff ? eff.value : d.def, view) : eff ? `<b>${e(show(d.key, eff.value))}</b>` : unset}${hqSet && overridden(d.key, view) ? note('สาขากรอกเอง ค่าที่ส่วนกลางตั้งไม่ถูกใช้') : ''}</td>
                <td class="hq-sub">${from}</td>
                <td style="text-align:right"><span class="hq-row-actions">${editButton(d)}${rowLock(d, view)}${HQ.canEdit() && existing(d.key, view)
                    ? `<button type="button" class="btn btn-outline btn-sm" onclick="HQ.views.settings.remove(${existing(d.key, view).id})">${existing(d.key, null) ? 'ใช้ค่ากลาง' : 'ล้างค่า'}</button>` : ''}</span></td></tr>`;
        }, 4)}</tbody>`;
    }

    // branch = รายการที่แต่ละสาขาต่างกันได้ · ไม่มี central = การ์ดค่ากลางมีครบทุกรายการ
    // แท็บที่ไม่อยู่ในนี้ (คีออสก์ เสียง จอคิว เมนู) ตั้งได้ครบทั้งสองการ์ด
    // ค่าที่ตั้งไว้แล้วแสดงเสมอ ไม่งั้นจะไม่มีที่ให้ล้าง
    const PAY_OWN = ['promptpayId', 'shopAccountName', 'shopAccountNos', 'payCash', 'payStaticQr', 'payBeamQr', 'payBoltCard']; // บัญชีและช่องทาง สาขาต่างกันได้
    const SPLIT = {
        shop: { central: ['shopName', 'brandLogo'], branch: ['shopName', 'address', 'shopPhone'] },
        pay: { branch: PAY_OWN },
        staff: { branch: [] },   // วงเงินของแคชเชียร์เป็นนโยบายร้าน
        print: { branch: ['autoPrintReceipt', 'counterReceiptOnKioskPaid', 'receiptWidth', 'kitchenSlipWidth', 'closingWidth'] },
        table: { branch: ['qrOrderMode', 'autoPrintVisitQr', 'tableQrViaCloud', 'publicBaseUrl', 'tableTagMode', 'walkInOrder'] },
        kitchen: { branch: ['kdsWarnMin', 'kdsDangerMin'] },
    };
    function shownOn(defs, bid) {
        const split = SPLIT[cardGroup().id];
        const keys = split && split[bid ? 'branch' : 'central'];
        if (!keys) return defs;
        return defs.filter((d) => keys.includes(d.key) || existing(d.key, bid || null));
    }

    function detail(all) {
        const defs = shownOn(all, view);
        return `<div class="hq-acc-body ${opening ? 'is-opening' : ''}">
            <table class="data-table compact hq-settings">${view ? branchTable(defs) : allTable(defs)}</table></div>`;
    }

    // ทุกแท็บเป็นการ์ดรายสาขา (เปิดดูทีละใบ) · ปุ่มบนการ์ดสาขาทำกับค่าในแท็บนั้นของสาขานั้นทั้งชุด
    const cardGroup = () => groups().find((x) => x.id === tab) || groups()[0];
    const cardDefs = () => cardGroup().defs;
    const ownRows = (bid) => S.rows.filter((r) => r.hqBranchId === bid && cardDefs().some((d) => d.key === r.key));

    function cardActions(bid) {
        if (!HQ.canEdit()) return '';
        const rows = ownRows(bid);
        return `<button type="button" class="btn btn-sm hq-btn-delete" ${rows.length ? '' : 'disabled title="ส่วนกลางยังไม่ได้ตั้งค่าให้สาขานี้"'}
                    onclick="HQ.views.settings.clearShop('${e(bid)}')"><i data-lucide="eraser" class="icon-sm"></i> ล้างค่าที่ตั้ง</button>`;
    }

    function card(id, title, sub, defs) {
        const open = view === id;
        return `<div class="section-card"><div class="card-body">
            <div class="hq-acc-head">
                <div><h2>${title}</h2><span class="hq-sub">${sub}</span></div>
                <span class="hq-row-actions">
                    <button type="button" class="btn btn-outline btn-sm" aria-expanded="${open}" onclick="HQ.views.settings.toggle('${e(id)}')">
                        <i data-lucide="${open ? 'chevron-up' : 'chevron-down'}" class="icon-sm"></i> ${open ? 'ซ่อน' : 'ดูรายละเอียด'}</button>
                    ${id ? cardActions(id) : ''}
                </span>
            </div>${open ? detail(defs) : ''}</div></div>`;
    }

    // HQ ส่งสัญญาณมาเมื่อค่าเปลี่ยน (SSE) — ดึงใหม่ วาดเฉพาะตอนข้อมูลต่างจริง
    let stream = null;
    let active = false;    // อยู่ที่หน้านี้อยู่ไหม
    let host_ = null;
    let retry = 0;
    async function sync() {
        clearTimeout(retry);
        if (!active) return;
        if (Drawer.isOpen()) { retry = setTimeout(sync, 1000); return; }   // กำลังแก้ค่าอยู่ — ห้ามวาดทับ
        const next = await HQ.api('GET', '/api/hq/settings').catch(() => null);
        if (next && active && !Drawer.isOpen() && !same(next, S)) await render(host_, next);
    }
    function listen() {
        if (stream || !window.EventSource) return;
        stream = new EventSource('/api/hq/events');
        stream.addEventListener('change', sync);
        stream.addEventListener('open', sync);      // ต่อกลับหลังหลุด — เก็บของที่พลาด
    }

    async function render(host, data) {
        active = true;
        host_ = host;
        S = data || await HQ.api('GET', '/api/hq/settings');
        listen();
        if (view && !HQ.branches.some((b) => b.id === view)) view = null;
        const list = groups();
        const g = list.find((x) => x.id === tab) || list[0];
        const cats = RFSettingsUI.categoriesOf(list.map((x) => x.id));
        const cat = cats.find((c) => c.subs.includes(g.id)) || cats[0];
        const val = (b, k) => ((S.effective[b.id] || {})[k] || {}).value;
        const subtitle = (b) => {
            if (g.id === 'pay') return val(b, 'promptpayId') ? 'พร้อมเพย์ ' + e(val(b, 'promptpayId')) : 'ยังไม่มีพร้อมเพย์';
            if (g.id === 'shop') return val(b, 'shopPhone') ? 'โทร ' + e(val(b, 'shopPhone')) : 'ยังไม่มีเบอร์โทร';
            const n = ownRows(b.id).length;
            return n ? `ส่วนกลางตั้งเฉพาะสาขานี้ ${n} รายการ` : 'ไม่มีค่าเฉพาะสาขา';
        };
        const body = card('', 'ค่ากลาง · ทุกสาขา', 'ค่าที่ใช้ร่วมกันทุกสาขา', g.defs)
            + HQ.branches.filter((b) => shownOn(g.defs, b.id).length).map((b) => card(b.id, `${e(b.code)} · ${e(b.name)}`, subtitle(b), g.defs)).join('');
        host.innerHTML = `
        ${HQ.header('settings', 'ค่าตั้งกลาง', 'ค่าที่ตั้งเป็น "สาขาแก้ไม่ได้" สาขาและเครื่องตั้งทับไม่ได้ · ค่าเฉพาะสาขาชนะค่าทุกสาขา')}
        <div class="rf-tabs" role="tablist">${cats.map((c) => `
            <button type="button" role="tab" class="rf-tab ${c === cat ? 'is-on' : ''}" aria-selected="${c === cat}"
                    onclick="HQ.views.settings.show('${c === cat ? g.id : c.subs[0]}')">
                <i data-lucide="${c.icon}" class="icon-sm"></i> ${e(c.label)}</button>`).join('')}</div>
        <div class="rf-subtabs">${cat.subs.length < 2 ? '' : cat.subs.map((id) => `
            <button type="button" class="rf-subtab ${id === g.id ? 'is-on' : ''}" aria-pressed="${id === g.id}"
                    onclick="HQ.views.settings.show('${id}')">${e(list.find((x) => x.id === id).label)}</button>`).join('')}</div>
        ${body}`;
        opening = false;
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

    const existing = (key, bid) => S.rows.find((x) => x.key === key && (x.hqBranchId || null) === bid);

    // แผงตั้งค่าเลือกได้หลายสาขา: กดแถวแล้วเปลี่ยนสี · '' = ทุกสาขา (ไฮไลต์ครบทุกแถว)
    let picked = new Set();
    const isOn = (bid) => picked.has('') || picked.has(bid);
    // เลือกทุกสาขา: สาขาที่มีค่าแยกชนะค่ากลางอยู่ — เขียนทับเมื่อติ๊กเท่านั้น
    function overBox(d) {
        const codes = HQ.branches.filter((b) => existing(d.key, b.id)).map((b) => b.code);
        return codes.length ? `<label id="fsOverBox" ${picked.has('') ? '' : 'hidden'}><input type="checkbox" id="fsOver"> เขียนทับสาขาที่มีค่าแยกด้วย (${e(codes.join(', '))})</label>` : '';
    }
    function scopeList(d) {
        const item = (bid, label) => {
            const r = existing(d.key, bid || null);
            return `<button type="button" class="hq-pick ${isOn(bid) ? 'is-on' : ''}" aria-pressed="${isOn(bid)}"
                data-bid="${e(bid)}" onclick="HQ.views.settings.pick('${e(bid)}')">
                <b>${label}</b><span class="hq-sub">${r ? e(show(d.key, r.value)) : 'ยังไม่ได้ตั้ง'}</span></button>`;
        };
        return `<div class="sip-field"><span class="sip-label">ใช้กับ (กดเลือกได้หลายสาขา)</span>
            <div class="hq-pick-list">${item('', 'ทุกสาขา')}${HQ.branches.map((b) => item(b.id, `${e(b.code)} · ${e(b.name)}`)).join('')}</div>${overBox(d)}</div>`;
    }
    HQ.views.settings = {
        title: 'ค่าตั้งกลาง',
        render,
        stop() { active = false; clearTimeout(retry); },
        show(id) { tab = id; view = null; advOpen = false; HQ.refresh(); },
        advanced() { advOpen = !advOpen; HQ.refresh(); },
        toggle(id) { view = view === id ? null : id; advOpen = false; opening = view !== null; HQ.refresh(); },
        edit(key) {
            const d = S.defs.find((x) => x.key === key);
            const now = existing(key, view || null) || (view && (S.effective[view] || {})[key]);
            picked = new Set([view || '']);
            Drawer.open({
                title: e(d.label), width: HQ.DRAWER_W,
                contentHtml: HQ.card('ค่าตั้ง', `
                        ${view
                            ? `<div class="sip-field"><span class="sip-label">ใช้กับ</span><b>${e((HQ.branches.find((x) => x.id === view) || {}).code)} · ${e((HQ.branches.find((x) => x.id === view) || {}).name)}</b></div>`
                            : scopeList(d)}
                        <div class="sip-field" id="fsValBox"><label class="sip-label" for="fsVal">ค่า</label>${input(d, now ? now.value : undefined)}</div>`),
                footerHtml: `<button class="btn btn-outline" onclick="Drawer.close()">ยกเลิก</button>
                    <button class="btn btn-primary" onclick="HQ.views.settings.save('${e(key)}')"><i data-lucide="save" class="icon-sm"></i> บันทึก</button>`,
                onOpen: () => window.refreshIcons && refreshIcons(),
            });
        },
        pick(bid) {
            if (bid === '') picked = new Set(picked.has('') ? [] : ['']);
            else {
                // ปิดสาขาเดียวตอนเลือกทุกสาขาอยู่ → เหลือสาขาที่เหลือแบบรายตัว
                if (picked.has('')) picked = new Set(HQ.branches.map((x) => x.id));
                if (!picked.delete(bid)) picked.add(bid);
            }
            const box = document.getElementById('fsOverBox');
            if (box) box.hidden = !picked.has('');
            document.querySelectorAll('.hq-pick').forEach((el) => {
                const on = isOn(el.dataset.bid);
                el.classList.toggle('is-on', on);
                el.setAttribute('aria-pressed', on);
            });
        },
        async save(key) {
            const d = S.defs.find((x) => x.key === key);
            let targets = [...picked];
            // ทุกสาขา: ตั้งค่ากลาง · สาขาที่มีค่าแยก (ซึ่งชนะค่ากลาง) เขียนทับเมื่อผู้ใช้ติ๊กเท่านั้น
            if (picked.has('')) {
                const over = (document.getElementById('fsOver') || {}).checked;
                targets = ['', ...(over ? HQ.branches.map((b) => b.id).filter((id) => existing(key, id)) : [])];
            }
            if (!targets.length) { HQ.toast('เลือกสาขาอย่างน้อยหนึ่งรายการ', 'error'); return; }
            try {
                const value = readValue(d);
                for (const t of targets) {
                    const bid = t || null;
                    const old = existing(key, bid);   // แก้ค่าไม่เปลี่ยนสถานะล็อกเดิม
                    await HQ.api('PUT', '/api/hq/settings', { key, value, locked: !!(old && old.locked), hqBranchId: bid });
                }
                Drawer.close();
                // สาขาที่กรอกค่าเองและไม่ได้ล็อก จะยังใช้ค่าของตัวเอง — ต้องบอก ไม่งั้นดูเหมือนบันทึกไม่ติด
                const kept = HQ.branches.filter((x) => (picked.has('') || targets.includes(x.id)) && overridden(key, x.id)
                    && !(existing(key, x.id) || existing(key, null) || {}).locked).map((x) => x.code);
                if (kept.length) HQ.toast(`บันทึกแล้ว แต่สาขา ${kept.join(', ')} กรอก "${d.label}" เองอยู่ จึงยังไม่เปลี่ยน — กดให้เป็น "สาขาแก้ไม่ได้"`, 'error');
                else HQ.toast('บันทึก "' + d.label + '" แล้ว' + (picked.has('') ? ' · ค่ากลาง' : targets.length > 1 ? ` · ${targets.length} สาขา` : ''));
            } catch (err) { HQ.toast(err.message, 'error'); }
            HQ.refresh();
        },
        // สาขาที่ยังไม่มีค่าจากส่วนกลาง: ล็อก = ตรึงค่าที่ใช้อยู่ตอนนี้เป็นค่าเฉพาะสาขา
        // i = ลำดับตัวเลือก · สวิตช์ใช้ 1 = เปิด, 0 = ปิด
        async set(key, bid, i) {
            const d = S.defs.find((x) => x.key === key);
            const value = CHOICES[key] ? CHOICES[key][i][0] : !!i;
            const old = existing(key, bid || null);
            const eff = bid ? (S.effective[bid] || {})[key] : null;
            const ownWins = eff && eff.from === 'BRANCH' && !(old && old.locked);   // สาขาตั้งทับค่าที่ไม่ล็อกอยู่
            try {
                await HQ.api('PUT', '/api/hq/settings', { key, value, locked: !!(old && old.locked), hqBranchId: bid || null });
                if (ownWins) HQ.toast(`สาขาตั้ง "${d.label}" เองอยู่ ค่าจึงยังไม่เปลี่ยน — กดให้เป็น "สาขาแก้ไม่ได้" ก่อนแล้วค่อยเปลี่ยน`, 'error');
                else HQ.toast('บันทึก "' + d.label + '" แล้ว');
            } catch (err) { HQ.toast(err.message, 'error'); }
            HQ.refresh();
        },
        async lockKey(key, bid, locked) {
            const own = existing(key, bid || null);
            const value = own ? own.value : ((S.effective[bid] || {})[key] || {}).value;
            try {
                await HQ.api('PUT', '/api/hq/settings', { key, value, locked, hqBranchId: bid || null });
                HQ.toast(locked ? 'สาขาแก้ค่านี้ไม่ได้แล้ว' : 'สาขาแก้ค่านี้เองได้แล้ว');
            } catch (err) { HQ.toast(err.message, 'error'); }
            HQ.refresh();
        },
        async clearShop(bid) {
            const rows = ownRows(bid);
            const names = rows.map((r) => cardDefs().find((d) => d.key === r.key).label).join(', ');
            if (!confirm(`ล้างค่า${cardGroup().label}ที่ส่วนกลางตั้งให้สาขา ${code(bid)}?\n${names}\nตัวสาขาและประวัติการขายยังอยู่`)) return;
            try {
                for (const r of rows) await HQ.api('DELETE', '/api/hq/settings/' + r.id);
                HQ.toast('ล้างค่าแล้ว');
            } catch (err) { HQ.toast(err.message, 'error'); }
            HQ.refresh();
        },
        async remove(id) {
            try { await HQ.api('DELETE', '/api/hq/settings/' + id); HQ.toast('ล้างค่าแล้ว'); HQ.refresh(); }
            catch (err) { HQ.toast(err.message, 'error'); }
        },
    };
})();
