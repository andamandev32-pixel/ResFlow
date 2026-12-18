/**
 * ResFlow — แผงสั่งอาหาร (ใช้ร่วม: POS แคชเชียร์ · พนักงานสั่งให้โต๊ะ · เมนูบนโต๊ะ/QR)
 * ------------------------------------------------------------
 * เลือกเมนู → เลือกตัวเลือก (น้ำ/แห้ง เส้น ความเผ็ด …) → ตะกร้า → ส่ง
 * กติกาตัวเลือกและราคามาจาก shared/ (CFRulesCore, CFPricing) ตัวเดียวกับเซิร์ฟเวอร์
 * เซิร์ฟเวอร์คิดราคาใหม่ทุกครั้งอยู่แล้ว — ยอดที่นี่ใช้แสดงและส่งเป็น expectTotal
 *
 * ไม่พึ่ง Drawer / showToast ของ design system → ใช้ได้ทั้งหน้าหลังบ้านและหน้าลูกค้า
 *
 *   const p = RFOrderPanel.create({
 *       host, data: () => ({ categories, products, modifierGroups, modifierOptions, modifierRules }),
 *       submitLabel: 'ส่งเข้าครัว',              // หรือฟังก์ชันคืนข้อความ (เปลี่ยนตามภาษา)
 *       cartMode: 'bar',                          // หน้าลูกค้า: ตะกร้าเป็นแถบล่าง (ไม่ใส่ = ตะกร้าข้างเมนูเหมือนเดิม)
 *       lang: () => 'th',                        // P5: 'en' บนหน้าลูกค้าที่เลือก English · หน้าพนักงานไม่ต้องส่ง
 *    *       onSubmit: async (cart, total) => true,   // คืน true = ล้างตะกร้า
 *   });
 *   p.render();
 */
(function (root) {
    'use strict';

    const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g,
        (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const money = (n) => Number(n || 0).toLocaleString('th-TH', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
    const SERVE = { HOT: 'ร้อน', ICED: 'เย็น', FRAPPE: 'ปั่น', STD: '' };

    let seq = 0;

    function create(opts) {
        const id = 'rfop' + (++seq);
        const st = { cat: null, q: '', cart: [], sheet: null, busy: false, msg: '', cartOpen: false };
        const D = () => opts.data() || {};
        const products = () => (D().products || []).filter((p) => p.active !== false);
        const prod = (pid) => (D().products || []).find((p) => p.id === pid);

        /* ── ภาษา (P5) — ข้อความไทยคือกุญแจของ shared/rf-i18n.js (หน้าพนักงานไม่โหลดไฟล์นั้น = ไทยเสมอ) ── */
        const lang = () => ((typeof opts.lang === 'function' ? opts.lang() : opts.lang) === 'en' ? 'en' : 'th');
        const T = (th, v) => (root.RFI18n ? root.RFI18n.t(th, lang(), v)
            : String(th).replace(/\{(\w+)\}/g, (m, k) => (v && v[k] != null ? v[k] : m)));
        const nm = (o) => (!o ? '' : (lang() === 'en' && o.nameEn ? o.nameEn : o.nameTh));
        const serveName = (k) => (SERVE[k] ? T(SERVE[k]) : '');
        const modName = (m) => {
            if (lang() !== 'en') return m.shortLabel || m.label;
            const o = (D().modifierOptions || []).find((x) => x.id === m.optionId);
            return o ? nm(o) : m.label;
        };
        const submitLabel = () => (typeof opts.submitLabel === 'function' ? opts.submitLabel() : opts.submitLabel) || T('ส่งรายการ');

        const lineTotal = (l) => CFPricing.lineTotal(prod(l.productId), l.serveType, l.mods, l.qty);
        const total = () => st.cart.reduce((s, l) => s + lineTotal(l), 0);

        /* ── ตะกร้า — ปกติอยู่ข้างเมนู · cartMode:'bar' (หน้าลูกค้า) เป็นแถบล่าง แตะแล้วเลื่อนขึ้นเป็นแผ่น ── */
        function cartAside() {
            return `
            <aside class="rf-op-cart">
                    <div class="rf-op-cart-head">${T('รายการที่จะสั่ง')} <span>${T('{n} ชิ้น', { n: st.cart.reduce((s, l) => s + l.qty, 0) })}</span>
                        ${opts.rich && st.cart.length ? `<button type="button" class="rf-op-clear" data-act="clear">${T('ล้างรายการ')}</button>` : ''}
                        ${opts.cartMode === 'bar' ? `<button type="button" class="rf-op-x is-icon" data-act="cartclose" aria-label="${T('ปิด')}"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" aria-hidden="true"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg></button>` : ''}</div>
                    ${opts.headHtml ? `<div class="rf-op-headx">${opts.headHtml()}</div>` : ''}
                    <div class="rf-op-lines">
                        ${st.cart.length ? st.cart.map((l, i) => {
                            const p = prod(l.productId) || {};
                            const mods = l.mods.map(modName).join(' · ');
                            if (opts.rich) {
                                return `<div class="rf-op-line is-rich">
                                    <span class="rf-op-line-pic">${p.imageUrl ? `<img src="${esc(p.imageUrl)}" alt="">` : `<b>${esc(nm(p).slice(0, 1))}</b>`}</span>
                                    <div class="rf-op-line-body">
                                        <div class="rf-op-line-top">
                                            <b class="rf-op-line-name">${esc(nm(p))}${serveName(l.serveType) ? ` <i>${esc(serveName(l.serveType))}</i>` : ''}</b>
                                            <span class="rf-op-line-price">฿${money(lineTotal(l))}</span>
                                        </div>
                                        ${l.mods.length ? `<div class="rf-op-line-mods">${l.mods.map((m) => `<span>${esc(lang() === 'en' ? modName(m) : m.label)}</span>`).join('')}</div>` : ''}
                                        <div class="rf-op-line-ctl">
                                            <div class="rf-op-qty">
                                                <button type="button" data-act="dec" data-i="${i}" aria-label="${T('ลดจำนวน')}">−</button>
                                                <span>${l.qty}</span>
                                                <button type="button" data-act="inc" data-i="${i}" aria-label="${T('เพิ่มจำนวน')}">+</button>
                                            </div>
                                            <span class="rf-op-line-unit">${T('฿{amt} / ที่', { amt: money(lineTotal(l) / l.qty) })}</span>
                                            <button type="button" class="rf-op-del" data-act="del" data-i="${i}" aria-label="${esc(T('ลบรายการ'))}"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14M10 11v6M14 11v6"/></svg></button>
                                        </div>
                                    </div>
                                </div>`;
                            }
                            return `<div class="rf-op-line">
                                <div class="rf-op-line-main">
                                    <b>${esc(nm(p))}${serveName(l.serveType) ? ' (' + esc(serveName(l.serveType)) + ')' : ''}</b>
                                    ${mods ? `<small>${esc(mods)}</small>` : ''}
                                </div>
                                <div class="rf-op-qty">
                                    <button type="button" data-act="dec" data-i="${i}" aria-label="${T('ลดจำนวน')}">−</button>
                                    <span>${l.qty}</span>
                                    <button type="button" data-act="inc" data-i="${i}" aria-label="${T('เพิ่มจำนวน')}">+</button>
                                </div>
                                <div class="rf-op-line-price">฿${money(lineTotal(l))}</div>
                            </div>`;
                        }).join('') : `<div class="rf-op-empty">${T('ยังไม่มีรายการ — แตะเมนูเพื่อเพิ่ม')}</div>`}
                    </div>
                    ${opts.extraHtml ? `<div class="rf-op-extra">${opts.extraHtml()}</div>` : ''}
                    ${st.msg ? `<div class="rf-op-msg" role="alert">${esc(st.msg)}</div>` : ''}
                    <div class="rf-op-foot">
                        <div class="rf-op-total"><span>${T('รวม')}</span><b>฿${money(total())}</b></div>
                        <button type="button" class="rf-op-submit" data-act="submit"
                                ${!st.cart.length || st.busy ? 'disabled' : ''}>
                            ${st.busy ? T('กำลังส่ง…') : esc(submitLabel())}
                        </button>
                    </div>
                </aside>`;
        }
        function barHtml() {
            const n = st.cart.reduce((x, l) => x + l.qty, 0);
            if (!n) return '';
            return `<button type="button" class="rf-op-cartbar" data-act="cartopen"><span class="rf-op-cartbar-n">${n}</span>
                <span class="rf-op-cartbar-t">${T('ดูตะกร้า')}</span><b>฿${money(total())}</b></button>`;
        }

        /* ── วาด ── */
        const ALL = '__all';
        /** การ์ดเมนูหนึ่งใบ */
        function itemHtml(p) {
            const cats = (D().categories || []).filter((c) => c.active !== false);
            const off = CFRulesCore.offHours(p);
            const out = p.soldOut || off;
            const why = p.soldOut ? T('หมด') : T('นอกเวลาขาย');
            if (opts.rich) {
                const ci = Math.max(0, cats.findIndex((c) => c.id === p.categoryId));
                return `<button type="button" class="rf-op-item is-rich tint-${ci % 6} ${out ? 'is-out' : ''}" data-act="pick" data-id="${esc(p.id)}" ${out ? 'disabled' : ''}>
                    <span class="rf-op-item-pic">${p.imageUrl ? `<img src="${esc(p.imageUrl)}" alt="" loading="lazy">` : `<b>${esc(nm(p).slice(0, 1))}</b>`}
                        ${out ? `<em class="rf-op-out">${why}</em>` : ''}</span>
                    <span class="rf-op-item-name">${esc(nm(p))}</span>
                    <span class="rf-op-item-sub">฿${money(CFPricing.minPriceOf(p))}</span>
                </button>`;
            }
            return `<button type="button" class="rf-op-item" data-act="pick" data-id="${esc(p.id)}" ${out ? 'disabled' : ''}>
                <span class="rf-op-item-name">${esc(nm(p))}</span>
                <span class="rf-op-item-sub">${out ? why : '฿' + money(CFPricing.minPriceOf(p))}</span>
            </button>`;
        }
        /** แท็บทั้งหมด: จัดตามหมวด มีหัวข้อคั่นเต็มแถว */
        function sectioned(list, cats) {
            const out = [];
            cats.forEach((c) => {
                const ps = list.filter((p) => p.categoryId === c.id);
                if (!ps.length) return;
                out.push(`<h3 class="rf-op-sec">${esc(nm(c))} <small>${ps.length}</small></h3>`);
                ps.forEach((p) => out.push(itemHtml(p)));
            });
            return out;
        }

        function render() {
            applySaved();
            const bar = opts.cartMode === 'bar';
            if (!st.cart.length) st.cartOpen = false;
            const cats = (D().categories || []).filter((c) => c.active !== false);
            const allTab = !!opts.allTab;                       // แท็บ "ทั้งหมด": ทุกหมวดต่อกัน มีหัวข้อคั่น (หน้าลูกค้า)
            if (!st.cat && (allTab || cats.length)) st.cat = allTab ? ALL : cats[0].id;
            const showAll = allTab && st.cat === ALL && !st.q;
            const list = products().filter((p) => (st.q
                ? (p.nameTh + ' ' + (p.nameEn || '') + ' ' + (p.code || '') + ' ' + (p.shortName || '')).toLowerCase().includes(st.q.trim().toLowerCase())
                : showAll ? true : p.categoryId === st.cat));

            // วาดใหม่ทั้งก้อน — ต้องคืนตำแหน่งเลื่อนเดิม ไม่งั้นแตะตัวเลือกแล้วเด้งกลับขึ้นบนสุด
            const KEEP = [['.rf-op-cats', 'scrollLeft'], ['.rf-op-sheet:not(.is-cart) .rf-op-sheet-body', 'scrollTop'],
                ['.rf-op-lines', 'scrollTop'], ['.rf-op-grid', 'scrollTop']];
            const kept = KEEP.map(([sel, prop]) => (opts.host.querySelector(sel) || {})[prop] || 0);
            // แผ่นเลื่อนขึ้นเฉพาะตอนเพิ่งเปิด — กด +/− ข้างในไม่ต้องเล่นซ้ำ
            const sheetWas = !!opts.host.querySelector('.rf-op-sheet:not(.is-cart)');
            const cartWas = !!opts.host.querySelector('.rf-op-sheet.is-cart');

            opts.host.innerHTML = `
            <div class="rf-op ${opts.compact ? 'is-compact' : ''} ${bar ? 'is-bar' : ''}" id="${id}">
                <section class="rf-op-menu">
                    <div class="rf-op-cats">
                        ${allTab ? `<button type="button" class="rf-op-cat ${st.cat === ALL && !st.q ? 'is-on' : ''}" data-act="cat" data-id="${ALL}">${esc(T('ทั้งหมด'))}</button>` : ''}
                        ${cats.map((c) => `<button type="button" class="rf-op-cat ${c.id === st.cat && !st.q ? 'is-on' : ''}"
                            data-act="cat" data-id="${esc(c.id)}">${esc(nm(c))}</button>`).join('')}
                    </div>
                    ${opts.rich ? `<div class="rf-op-searchbox"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>
                        <input class="rf-op-search" type="text" placeholder="${esc(T('ค้นหาเมนู'))}" value="${esc(st.q)}" data-act="q">
                        ${st.q ? `<button type="button" class="rf-op-clearq" data-act="clearq" aria-label="${esc(T('ล้างคำค้น'))}"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button>` : ''}</div>`
                    : `<input class="rf-op-search" type="search" placeholder="${esc(T('ค้นหาเมนู'))}" value="${esc(st.q)}" data-act="q">`}
                    <div class="rf-op-grid">
                        ${list.length ? (showAll ? sectioned(list, cats) : list.map(itemHtml)).join('') : `<div class="rf-op-empty">${T('ไม่พบเมนู')}</div>`}
                    </div>
                </section>
                ${bar ? barHtml() : cartAside()}
                ${bar && st.cartOpen ? `<div class="rf-op-sheet is-cart" data-act="cartbackdrop" role="dialog" aria-modal="true" aria-label="${esc(T('รายการที่จะสั่ง'))}"><div class="rf-op-sheet-card">${cartAside()}</div></div>` : ''}
                ${st.sheet ? sheetHtml() : ''}
            </div>`;
            KEEP.forEach(([sel, prop], i) => { const el = opts.host.querySelector(sel); if (el && kept[i]) el[prop] = kept[i]; });
            const sheet = opts.host.querySelector('.rf-op-sheet:not(.is-cart)');
            const cart = opts.host.querySelector('.rf-op-sheet.is-cart');
            if (sheet && !sheetWas) sheet.classList.add('is-entering');
            if (cart && !cartWas) cart.classList.add('is-entering');
            if (opts.onRender) opts.onRender();
            if (opts.onChange) opts.onChange({ cart: st.cart, cartOpen: st.cartOpen });
            saveCart();
        }

        /* ── เก็บตะกร้าที่ยังไม่ส่งไว้ในแท็บ — เผลอรีเฟรชแล้วของยังอยู่ (opts.persistKey · หมดเมื่อปิดแท็บ/เกิน 6 ชม.) ── */
        const pkey = () => (opts.persistKey ? 'rf-cart:' + (typeof opts.persistKey === 'function' ? opts.persistKey() : opts.persistKey) : null);
        let ready = false, restoring = false;          // ready = เมนูโหลดแล้วและลองคืนตะกร้าไปแล้วหนึ่งครั้ง
        function saveCart() {
            const k = pkey();
            if (!k || restoring) return;
            if (!ready && !st.cart.length) return;     // ยังไม่ได้ลองคืน — อย่าเพิ่งลบของที่เก็บไว้
            try {
                if (st.cart.length) sessionStorage.setItem(k, JSON.stringify({ cart: st.cart, open: st.cartOpen, at: Date.now() }));
                else sessionStorage.removeItem(k);
            } catch (e) { /* โหมดส่วนตัว */ }
        }
        /** คืนตะกร้าที่เก็บไว้ครั้งแรกที่เมนูพร้อม (ยังไม่วาด) · เมนูยังไม่โหลด = รอครั้งหน้า ไม่แตะที่เก็บ */
        function applySaved() {
            const k = pkey();
            if (!k || ready || !(D().products || []).length) return false;
            ready = true;
            if (st.cart.length) return false;
            try {
                const raw = sessionStorage.getItem(k);
                if (!raw) return false;
                const d = JSON.parse(raw);
                const cart = (d.cart || []).filter((l) => prod(l.productId));
                if (!cart.length || Date.now() - (d.at || 0) > 6 * 3600 * 1000) { sessionStorage.removeItem(k); return false; }
                st.cart = cart.map((l) => Object.assign({}, l, { mods: (l.mods || []).slice() }));
                st.cartOpen = !!d.open;
                return true;
            } catch (e) { return false; }
        }
        function loadSaved() { if (!applySaved()) return false; render(); return true; }

        /* ── หน้าต่างเลือกตัวเลือก ── */
        function openSheet(pid) {
            const p = prod(pid);
            if (!p || p.soldOut || CFRulesCore.offHours(p)) return;
            const serve = CFPricing.serveTypesOf(p)[0];
            st.sheet = { productId: pid, serveType: serve, qty: 1, mods: CFRulesCore.defaultsFor(serve, p.categoryId, D()) };
            st.msg = '';
            render();
        }
        function sheetHtml() {
            const s = st.sheet, p = prod(s.productId);
            const groups = CFRulesCore.groupsFor(s.serveType, p.categoryId, D());
            const serves = CFPricing.serveTypesOf(p);
            const price = (CFPricing.unitPriceOf(p, s.serveType, s.mods) || 0) * s.qty;
            const problems = CFRulesCore.validate(s.serveType, p.categoryId, s.mods, D());
            // ข้อความจากกฎเป็นไทยเสมอ — กรณีที่เจอบ่อยสุด (ยังไม่ได้เลือกกลุ่มบังคับ) แปลเองตามภาษา
            const missingG = groups.find((g) => g.required && !s.mods.some((m) => m.groupId === g.id));
            const problem = !problems.length ? '' : missingG ? T('ต้องเลือก "{g}"', { g: nm(missingG) }) : problems[0];
            return `
            <div class="rf-op-sheet" role="dialog" aria-modal="true" aria-label="${esc(nm(p))}">
                <div class="rf-op-sheet-card">
                    <div class="rf-op-sheet-head ${opts.rich ? 'is-rich' : ''}">
                        ${opts.rich && p.imageUrl ? `<img class="rf-op-sheet-img" src="${esc(p.imageUrl)}" alt="">` : ''}
                        <div class="rf-op-sheet-title"><b>${esc(nm(p))}</b>${p.nameEn ? `<small>${esc(lang() === 'en' ? p.nameTh : p.nameEn)}</small>` : ''}
                            ${opts.rich ? `<span class="rf-op-sheet-price">฿${money(CFPricing.priceOf(p, s.serveType) || CFPricing.minPriceOf(p))}</span>` : ''}</div>
                        <button type="button" class="rf-op-x ${opts.rich ? 'is-icon' : ''}" data-act="close" aria-label="${T('ปิด')}" title="${T('ปิด')}">${opts.rich
                            ? '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>'
                            : T('ปิด')}</button>
                    </div>
                    <div class="rf-op-sheet-body">
                        ${serves.length > 1 ? `<div class="rf-op-group"><div class="rf-op-group-name">${T('แบบ')}</div>
                            <div class="rf-op-opts">${serves.map((k) => `<button type="button"
                                class="rf-op-opt ${k === s.serveType ? 'is-on' : ''}" data-act="serve" data-id="${k}">
                                ${esc(serveName(k) || T('ปกติ'))} · ฿${money(CFPricing.priceOf(p, k))}</button>`).join('')}</div></div>` : ''}
                        ${groups.map((g) => `<div class="rf-op-group">
                            <div class="rf-op-group-name">${esc(nm(g))}
                                ${g.required ? `<span class="rf-op-req">${T('ต้องเลือก')}</span>` : ''}
                                ${g.type === 'MULTI' ? `<span class="rf-op-tag">${T('เลือกได้หลายอย่าง')}</span>` : ''}</div>
                            <div class="rf-op-opts">${CFRulesCore.optionsOf(g.id, D()).map((o) => {
                                const on = s.mods.some((m) => m.optionId === o.id);
                                return `<button type="button" class="rf-op-opt ${on ? 'is-on' : ''}"
                                    data-act="opt" data-g="${esc(g.id)}" data-id="${esc(o.id)}" data-multi="${g.type === 'MULTI' ? 1 : 0}">
                                    ${esc(nm(o))}${o.priceDelta ? ` +฿${money(o.priceDelta)}` : ''}</button>`;
                            }).join('')}</div></div>`).join('')}
                        ${opts.rich ? '' : qtyHtml()}
                    </div>
                    <div class="rf-op-sheet-foot ${opts.rich ? 'is-rich' : ''}">
                        ${problem ? `<div class="rf-op-msg">${esc(problem)}</div>` : ''}
                        ${opts.rich ? `<div class="rf-op-foot-row">${qtyBtns()}
                            <button type="button" class="rf-op-submit" data-act="add" ${problems.length ? 'disabled' : ''}>
                                ${T('เพิ่มลงรายการ · ฿{amt}', { amt: money(price) })}</button></div>`
                        : `<button type="button" class="rf-op-submit" data-act="add" ${problems.length ? 'disabled' : ''}>
                            ${T('เพิ่มลงรายการ · ฿{amt}', { amt: money(price) })}</button>`}
                    </div>
                </div>
            </div>`;
        }
        function qtyBtns() {
            return `<div class="rf-op-qty is-big">
                <button type="button" data-act="sdec" aria-label="${T('ลดจำนวน')}">−</button><span>${st.sheet.qty}</span>
                <button type="button" data-act="sinc" aria-label="${T('เพิ่มจำนวน')}">+</button></div>`;
        }
        function qtyHtml() {
            return `<div class="rf-op-group rf-op-group-qty"><div class="rf-op-group-name">${T('จำนวน')}</div>${qtyBtns()}</div>`;
        }
        function toggleOpt(groupId, optionId, multi) {
            const s = st.sheet;
            const o = (D().modifierOptions || []).find((x) => x.id === optionId);
            if (!o) return;
            const has = s.mods.some((m) => m.optionId === optionId);
            if (multi) {
                s.mods = has ? s.mods.filter((m) => m.optionId !== optionId) : s.mods.concat([modOf(o)]);
            } else {
                s.mods = s.mods.filter((m) => m.groupId !== groupId).concat([modOf(o)]);
            }
            // เรียงตามลำดับกลุ่มเหมือนสลิปครัว (แบบ → เส้น → น้ำจิ้ม …) ไม่ใช่ลำดับที่แตะ
            const p = prod(s.productId);
            const order = CFRulesCore.groupsFor(s.serveType, p.categoryId, D()).map((g) => g.id);
            const optSort = (m) => ((D().modifierOptions || []).find((x) => x.id === m.optionId) || {}).sort || 0;
            s.mods.sort((a, b) => (order.indexOf(a.groupId) - order.indexOf(b.groupId)) || (optSort(a) - optSort(b)));
            render();
        }
        const modOf = (o) => ({ groupId: o.groupId, optionId: o.id, label: o.nameTh, shortLabel: o.shortLabel, priceDelta: o.priceDelta });

        function addFromSheet() {
            const s = st.sheet;
            // บรรทัดที่สินค้า แบบ และตัวเลือกเหมือนกันทุกอย่าง → รวมจำนวน
            const key = (l) => l.productId + '|' + l.serveType + '|' + l.mods.map((m) => m.optionId).sort().join(',');
            const k = key(s);
            const same = st.cart.find((l) => key(l) === k);
            if (same) same.qty += s.qty;
            else st.cart.push({ productId: s.productId, serveType: s.serveType, qty: s.qty, mods: s.mods.slice() });
            st.sheet = null;
            render();
        }

        async function submit() {
            if (!st.cart.length || st.busy) return;
            st.busy = true; st.msg = ''; render();
            try {
                const ok = await opts.onSubmit(st.cart.map((l) => Object.assign({}, l, { mods: l.mods.slice() })), total());
                if (ok) { st.cart = []; st.cartOpen = false; }
            } catch (err) {
                st.msg = (err && err.message) || T('ส่งรายการไม่สำเร็จ');
            } finally {
                st.busy = false; render();
            }
        }

        /* ── รับการแตะ (event delegation ที่ host เดียว) ── */
        opts.host.addEventListener('click', (ev) => {
            const b = ev.target.closest('[data-act]');
            if (!b || !opts.host.contains(b) || b.disabled) return;
            const a = b.dataset.act;
            if (a === 'cat') {
                st.cat = b.dataset.id; st.q = ''; render();
                // เลื่อนดูอยู่ลึก ๆ แล้วเปลี่ยนหมวด → พากลับมาหัวรายการของหมวดใหม่
                const bar = opts.host.querySelector('.rf-op-cats'), grid = opts.host.querySelector('.rf-op-grid');
                if (opts.rich && bar && grid && grid.getBoundingClientRect().top < bar.getBoundingClientRect().bottom) {
                    root.scrollBy(0, opts.host.querySelector('.rf-op-menu').getBoundingClientRect().top);
                }
            }
            else if (a === 'pick') openSheet(b.dataset.id);
            else if (a === 'close') { st.sheet = null; render(); }
            else if (a === 'serve') {
                const p = prod(st.sheet.productId);
                st.sheet.serveType = b.dataset.id;
                st.sheet.mods = CFRulesCore.defaultsFor(b.dataset.id, p.categoryId, D());
                render();
            }
            else if (a === 'opt') toggleOpt(b.dataset.g, b.dataset.id, b.dataset.multi === '1');
            else if (a === 'sinc') { st.sheet.qty = Math.min(99, st.sheet.qty + 1); render(); }
            else if (a === 'sdec') { st.sheet.qty = Math.max(1, st.sheet.qty - 1); render(); }
            else if (a === 'add') addFromSheet();
            else if (a === 'inc') { st.cart[+b.dataset.i].qty += 1; render(); }
            else if (a === 'dec') {
                const l = st.cart[+b.dataset.i];
                l.qty -= 1;
                if (l.qty <= 0) st.cart.splice(+b.dataset.i, 1);
                render();
            }
            else if (a === 'submit') submit();
            else if (a === 'clearq') { st.q = ''; render(); const el = opts.host.querySelector('.rf-op-search'); if (el) el.focus(); }
            else if (a === 'cartopen') { st.cartOpen = true; render(); }
            else if (a === 'cartclose') { st.cartOpen = false; render(); }
            else if (a === 'cartbackdrop') { if (ev.target === b) { st.cartOpen = false; render(); } }
            else if (a === 'clear') { st.cart = []; render(); }
            else if (a === 'del') { st.cart.splice(+b.dataset.i, 1); render(); }
        });
        opts.host.addEventListener('input', (ev) => {
            if (ev.target.dataset.act !== 'q') return;
            st.q = ev.target.value;
            const pos = ev.target.selectionStart;
            render();
            const el = opts.host.querySelector('.rf-op-search');
            if (el) { el.focus(); el.setSelectionRange(pos, pos); }
        });

        return {
            render,
            reset() { st.cart = []; st.sheet = null; st.msg = ''; render(); },
            /** คืนตะกร้าที่ล้างไปแล้ว (เช่น ยกเลิกบิล QR ที่ POS) */
            restore(cart) { st.cart = cart.map((l) => Object.assign({}, l, { mods: l.mods.slice() })); st.sheet = null; st.msg = ''; render(); },
            /** คืนตะกร้าที่เก็บไว้ในแท็บ (ถ้ามี) */
            restoreSaved: loadSaved,
            setMessage(m) { st.msg = m || ''; render(); },
            get cart() { return st.cart; },
            total,
        };
    }

    root.RFOrderPanel = { create };
})(typeof self !== 'undefined' ? self : this);
