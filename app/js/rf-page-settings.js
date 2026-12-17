/**
 * ResFlow — หน้าตั้งค่าสาขา (settings.html) · หน้าตาและการเรียงแบบ "ค่าตั้งกลาง" ของ HQ
 * ══════════════════════════════════════════════════════════════════
 * แท็บค่าตั้ง = ตาราง แถวละหนึ่งค่า กด "ตั้งค่า" แก้ทีละค่า · รายการแท็บ/แถว/ตัวเลือกมาจาก shared/rf-settings-ui.js
 * (ชุดเดียวกับ HQ) · บันทึกส่งคีย์เดียว จึงไม่ตรึงค่าอื่นไว้ที่ชั้นสาขา · "เลิกตั้ง" ส่ง null
 * แท็บของสาขาเอง (เครื่องพิมพ์ · อุปกรณ์ · ผู้ใช้ · ส่วนกลาง · จัดเมนู) ใช้ฟอร์มของ DashPage
 * โดยแทน DashPage.panel / done ให้แสดงในหน้าแทน drawer
 * ลิงก์ตรงแต่ละแท็บ: settings.html#kiosk
 */
(function () {
    'use strict';
    const { GROUPS, CHOICES, HINTS, ADVANCED, DEPENDS, show } = RFSettingsUI;
    const $ = (id) => document.getElementById(id);
    const e = (s) => CFApp.esc(s);

    // เก็บตัวเปิดเดิมไว้ก่อน แล้วแทนชื่อเดิมด้วยการสลับแท็บ — ปุ่ม "กลับ" และ save ที่เรียกชื่อเดิมจะได้พาไปถูกแท็บ
    const route = { openPrinters: 'printers', openDevices: 'devices', openUsers: 'users', openHqLink: 'hq' };
    const open = {};
    [...Object.keys(route), 'openMenuSettings'].forEach((n) => { open[n] = DashPage[n]; });

    /* ── คีย์ที่เป็นข้อมูลสาขา ไม่อยู่ในทะเบียนค่าตั้ง ── */
    const BRANCH_ONLY = {
        taxId: { label: 'เลขผู้เสียภาษี (13 หลัก)', def: '' },
        vatRegistered: { label: 'จดภาษีมูลค่าเพิ่ม (VAT)', def: false },
    };
    const def = (key) => RFSettings.DEFS[key] || BRANCH_ONLY[key];

    const shown = (k) => !!def(k) && !def(k).unused && !def(k).hqOnly;

    function groups() {
        const rest = new Set(Object.keys(RFSettings.DEFS).filter((k) => shown(k) && k !== 'menuLayout'));
        const out = GROUPS.map(([id, icon, label, hint, keys]) => {
            keys.forEach((k) => rest.delete(k));
            return { id, icon, label, hint, keys: keys.filter(shown) };
        }).filter((g) => g.keys.length);
        if (rest.size) out.push({ id: 'other', icon: 'ellipsis', label: 'อื่น ๆ', hint: '', keys: [...rest] });
        return out;
    }

    // [id, ไอคอน, ชื่อ, ตัววาด, บทบาท]
    const TABS = [
        ...groups().map((g) => [g.id, g.icon, g.label, () => renderGroup(g)]),
        ['printers', 'printer', 'เครื่องพิมพ์', () => open.openPrinters.call(DashPage)],
        ['devices', 'wifi', 'อุปกรณ์', () => open.openDevices.call(DashPage)],
        ['users', 'users', 'ผู้ใช้และสิทธิ์', () => open.openUsers.call(DashPage), ['ADMIN']],
        ['hq', 'cloud', 'ส่วนกลาง', () => open.openHqLink.call(DashPage)],
    ];
    const LIVE_LISTS = ['printers', 'devices', 'users'];   // ไม่มีปุ่มบันทึก — วาดใหม่ตามข้อมูลได้เลย
    let tab = null;
    let dirty = false;
    let seen = '';
    let editing = null;
    let advOpen = false;   // "ตั้งค่าขั้นสูง" กางอยู่ไหม

    const tabs = () => TABS.filter((t) => !t[4] || t[4].includes(CFAuth.getRole()));
    const meta = (key) => ((CFStore.db && CFStore.db.settingsMeta) || {})[key] || {};
    const isColumn = (key) => RFSettings.BRANCH_FIELDS.includes(key);

    function current(key) {
        const s = CFStore.settings();
        if (key === 'kioskDiningMode') return CF_DINING_MODE(s);
        if (key === 'vatRegistered') return !!s[key];
        return s[key] === undefined || s[key] === null ? def(key).def : s[key];
    }

    /** ใครกำหนดค่าที่ใช้อยู่ — ส่วนกลาง หรือ สาขา (ค่าที่ยังไม่มีใครตั้งถือเป็นของสาขา) */
    function origin(key) {
        const m = meta(key);
        if (m.locked) return '<span class="rf-set-lock"><i data-lucide="lock" class="icon-sm"></i>ส่วนกลางล็อก</span>';
        if (m.from === 'HQ') return 'ส่วนกลาง';
        // ช่องในตาราง branch ไม่มี from — มีค่าอยู่ = สาขาตั้ง
        const set = m.from ? m.from !== 'DEFAULT' : !!current(key);
        return set ? 'สาขา' : 'ยังไม่ได้ตั้ง';
    }
    const editable = (key) => !meta(key).locked && (isColumn(key) || def(key).layers.includes('BRANCH'));

    const isPick = (key) => !!CHOICES[key] || typeof def(key).def === 'boolean';   // ไม่ต้องพิมพ์ค่า → กดเปลี่ยนในตารางเลย
    const boolLabel = (key, on) => (key === 'vatRegistered' ? (on ? 'จด' : 'ไม่จด') : (on ? 'เปิด' : 'ปิด'));

    // สวิตช์หรือปุ่มตัวเลือกในช่องค่า — ห้ามขึ้นบรรทัดในผลลัพธ์ (ช่องค่าเป็น pre-line)
    function picker(key) {
        const value = current(key), off = editable(key) ? '' : 'disabled';
        const call = (i) => `onclick="RFSettingsPage.set('${key}', ${i})"`;
        if (CHOICES[key]) {
            return `<span class="rf-set-choices">${CHOICES[key].map(([v, label], i) => `<button type="button" class="btn btn-sm ${v === value ? 'btn-primary' : 'btn-outline'}" aria-pressed="${v === value}" ${off} ${call(i)}>${e(label)}</button>`).join('')}</span>`;
        }
        return `<button type="button" role="switch" class="rf-switch" aria-checked="${!!value}" aria-label="${e(def(key).label)}" ${off} ${call(value ? 0 : 1)}><i></i></button> <span class="rf-set-sub">${boolLabel(key, !!value)}</span>`;
    }

    function actions(key) {
        if (!editable(key)) return `<span class="rf-set-sub">${meta(key).locked ? '' : 'ตั้งที่ส่วนกลาง'}</span>`;
        if (!isPick(key)) return `<button class="btn btn-outline btn-sm" onclick="RFSettingsPage.edit('${key}')"><i data-lucide="pencil" class="icon-sm"></i> ตั้งค่า</button>`;
        // ค่าที่สาขาตั้งทับไว้ ต้องมีทางกลับไปใช้ค่าชั้นบน
        return !isColumn(key) && meta(key).from === 'BRANCH'
            ? `<button class="btn btn-outline btn-sm" onclick="RFSettingsPage.send('${key}', null, 'เลิกตั้งแล้ว')">เลิกตั้ง</button>` : '';
    }

    const row = (k) => `<tr class="${DEPENDS[k] ? 'rf-dep' : ''}">
                    <td>${e(def(k).label)}${RFSettingsUI.desc(k) ? `<div class="rf-set-sub">${e(RFSettingsUI.desc(k))}</div>` : ''}</td>
                    <td class="rf-set-sub">${e(show(k, def(k).def))}</td>
                    <td>${isPick(k) ? picker(k) : `<b>${e(show(k, current(k)))}</b>`}</td>
                    <td>${origin(k)}</td>
                    <td style="text-align:right">${actions(k)}</td></tr>`;
    // รายการปกติก่อน แล้วจึงแถวปุ่มกาง/พับรายการขั้นสูง
    function bodyRows(all) {
        const keys = all.filter((k) => RFSettingsUI.needed(k, (p) => !!current(p)));
        const adv = keys.filter((k) => ADVANCED.includes(k));
        const more = !adv.length ? '' : `<tr><td colspan="5"><button type="button" class="btn btn-outline btn-sm" aria-expanded="${advOpen}" onclick="RFSettingsPage.advanced()">
                <i data-lucide="${advOpen ? 'chevron-up' : 'chevron-down'}" class="icon-sm"></i> ตั้งค่าขั้นสูง (${adv.length})</button></td></tr>`;
        return keys.filter((k) => !ADVANCED.includes(k)).map(row).join('') + more + (advOpen ? adv.map(row).join('') : '');
    }

    function renderGroup(g) {
        $('rfSetTable').innerHTML = `
        <div class="section-card rf-set-group"><div class="card-body">
            <div class="rf-set-group-head"><h2>${g.label}</h2><span class="rf-set-sub">${g.hint}</span></div>
            <div class="table-responsive"><table class="data-table compact rf-set-table">
                <thead><tr><th>ค่าตั้ง</th><th>ค่าเริ่มต้นของระบบ</th><th>ค่าของสาขานี้</th><th>ที่มา</th><th></th></tr></thead>
                <tbody>${bodyRows(g.keys)}
                </tbody>
            </table></div>
        </div></div>`;
        // แท็บเมนู: ใต้ตารางมีตัวจัดแถบเมนูของสาขา (แอดมินคนเดียว)
        if (g.id === 'menu' && CFAuth.getRole() === 'ADMIN') open.openMenuSettings.call(DashPage);
        refreshIcons();
    }

    function control(key, v) {
        if (CHOICES[key]) return CFApp.boxSel('rsVal', CHOICES[key], v, 'RFSettingsPage.pick($)');
        if (typeof def(key).def === 'boolean') {
            return CFApp.onOff('rsVal', v, 'RFSettingsPage.pick($)', { labels: key === 'vatRegistered' ? ['จด', 'ไม่จด'] : undefined });
        }
        if (typeof def(key).def === 'number') return `<input class="sip-input" id="rsVal" type="number" step="any" value="${e(v)}">`;
        if (key === 'receiptFooter' || key === 'address') return `<textarea class="sip-textarea" id="rsVal" rows="3">${e(v)}</textarea>`;
        return `<input class="sip-input" id="rsVal" value="${e(v)}">`;
    }

    /** อ่านและตรวจค่าจากฟอร์ม — undefined = ไม่ผ่าน (แจ้งแล้ว) · เซิร์ฟเวอร์ตรวจช่วงค่าซ้ำอีกชั้น */
    function read(key) {
        const fail = (msg) => { showToast(msg, 'error', 4000); };
        if (CHOICES[key] || typeof def(key).def === 'boolean') {
            if (key === 'vatRegistered' && editing.value && !CFStore.settings().taxId) return fail('ร้านจด VAT ต้องใส่เลขผู้เสียภาษีก่อน');
            return editing.value;
        }
        const raw = $('rsVal').value.trim();
        if (typeof def(key).def === 'number') {
            return raw === '' || !isFinite(Number(raw)) ? fail('ต้องเป็นตัวเลข') : Number(raw);
        }
        if (key === 'shopName' && !raw) return fail('ต้องใส่ชื่อร้าน');
        if (key === 'taxId') {
            const d = raw.replace(/[^0-9]/g, '');
            if (raw && d.length !== 13) return fail('เลขผู้เสียภาษีต้องมี 13 หลัก');
            if (!d && CFStore.settings().vatRegistered) return fail('ร้านจด VAT ต้องมีเลขผู้เสียภาษี');
            return d;
        }
        if (key === 'promptpayId') {
            const d = raw.replace(/[^0-9]/g, '');
            return raw && ![10, 13, 15].includes(d.length) ? fail('พร้อมเพย์ต้องเป็นเบอร์โทร 10 หลัก เลข 13 หลัก หรือ e-wallet 15 หลัก') : d;
        }
        return raw;
    }

    function paintTabs() {
        const list = tabs();
        const cats = RFSettingsUI.categoriesOf(list.map((t) => t[0]));
        const cat = cats.find((c) => c.subs.includes(tab)) || cats[0];
        $('rfSetTabs').innerHTML = cats.map((c) => `
            <button type="button" role="tab" class="rf-tab ${c === cat ? 'is-on' : ''}" aria-selected="${c === cat}"
                    onclick="RFSettingsPage.go('${c === cat ? tab : c.subs[0]}')"><i data-lucide="${c.icon}" class="icon-sm"></i> ${c.label}</button>`).join('');
        $('rfSetSubs').innerHTML = cat.subs.length < 2 ? '' : cat.subs.map((id) => {
            const t = list.find((x) => x[0] === id);
            return `<button type="button" class="rf-subtab ${id === tab ? 'is-on' : ''}" aria-pressed="${id === tab}"
                    onclick="RFSettingsPage.go('${id}')">${t[2]}</button>`;
        }).join('');
        refreshIcons();
        RFTabs.mount($('rfSetTabs'));   // หลังใส่ไอคอน ความกว้างจึงจะจริง
    }

    /** ข้อมูลที่แท็บนี้แสดง — เปลี่ยนเมื่อไหร่ค่อยวาดใหม่ (ค่าจาก HQ มาถึงแบบเรียลไทม์) */
    function signature() {
        const db = CFStore.db || {};
        const list = tab === 'users' ? CFStore.all('users') : LIVE_LISTS.includes(tab) ? CFStore.all('devices') : null;
        return JSON.stringify([CFStore.settings(), db.settingsMeta, list]);
    }

    DashPage.panel = function (spec) {
        if (spec.tab && spec.tab !== tab) return;          // ผลที่ตอบช้ากว่าการสลับแท็บ
        const body = $('rfSetBody'), foot = $('rfSetFoot');
        body.innerHTML = spec.contentHtml;
        foot.innerHTML = spec.footerHtml || '';
        foot.querySelectorAll('button[onclick="Drawer.close()"]').forEach((b) => {
            if (b.textContent.trim() !== 'ยกเลิก') { b.remove(); return; }
            b.textContent = 'คืนค่าเดิม';
            b.setAttribute('onclick', 'RFSettingsPage.reload()');
        });
        foot.hidden = !foot.querySelector('button');
        dirty = false;
        if (spec.onOpen) spec.onOpen();
        refreshIcons();
    };
    DashPage.done = () => RFSettingsPage.reload();

    const RFSettingsPage = {
        async go(id) {
            const t = tabs().find((x) => x[0] === id) || tabs()[0];
            if (dirty && t[0] !== tab) {
                const leave = await Drawer.confirm({ title: 'ยังไม่ได้บันทึก', message: 'ออกจากแท็บนี้โดยทิ้งสิ่งที่แก้ไว้?',
                    confirmText: 'ทิ้งการแก้ไข', danger: true });
                if (!leave) { history.replaceState(null, '', '#' + tab); return; }
            }
            const changed = t[0] !== tab;
            if (changed) advOpen = false;
            tab = t[0];
            history.replaceState(null, '', '#' + tab);
            paintTabs();
            CFApp.closeDrawers();
            if (changed) { $('rfSetTable').innerHTML = ''; $('rfSetBody').innerHTML = ''; $('rfSetFoot').hidden = true; window.scrollTo(0, 0); }
            this.reload();
        },
        advanced() { advOpen = !advOpen; this.reload(); },
        reload() {
            dirty = false;
            seen = signature();
            tabs().find((x) => x[0] === tab)[3]();
        },

        edit(key) {
            editing = { key, value: current(key) };
            const own = !isColumn(key) && meta(key).from === 'BRANCH';
            Drawer.open({
                title: e(def(key).label), width: CFApp.DRAWER_W,
                contentHtml: CFApp.card('ค่าตั้ง', `<div class="sip-field">${control(key, editing.value)}
                        ${HINTS[key] ? `<div class="ds-note">${e(HINTS[key])}</div>` : ''}</div>`)
                    + (own ? CFApp.card('ที่ตั้งไว้แล้ว', CFApp.row(`สาขาตั้งเอง: ${e(show(key, editing.value))}`,
                            'เลิกตั้ง = กลับไปใช้ค่าของส่วนกลาง หรือค่าเริ่มต้นของระบบ',
                            `<button class="btn btn-outline btn-sm" onclick="RFSettingsPage.unset()">เลิกตั้ง</button>`), { flush: true }) : ''),
                footerHtml: `<button class="btn btn-outline" onclick="Drawer.close()">ยกเลิก</button>
                    <button class="btn btn-primary" onclick="RFSettingsPage.save()"><i data-lucide="save" class="icon-sm"></i> บันทึก</button>`,
                onOpen: () => refreshIcons(),
            });
        },
        pick(v) { editing.value = v; CFApp.markBox('rsVal', v); },
        save() {
            const { key } = editing;
            const value = read(key);
            if (value === undefined) return;
            if (value === current(key)) { Drawer.close(); showToast('ไม่มีอะไรเปลี่ยน', 'info'); return; }
            this.send(key, value, 'บันทึก "' + def(key).label + '" แล้ว');
        },
        unset() { this.send(editing.key, null, 'เลิกตั้งแล้ว'); },
        /** i = ลำดับตัวเลือก · สวิตช์ใช้ 1 = เปิด, 0 = ปิด */
        set(key, i) {
            const value = CHOICES[key] ? CHOICES[key][i][0] : !!i;
            if (value === current(key)) return;
            if (key === 'vatRegistered' && value && !CFStore.settings().taxId) { showToast('ร้านจด VAT ต้องใส่เลขผู้เสียภาษีก่อน', 'error', 4000); return; }
            this.send(key, value, 'บันทึก "' + def(key).label + '" แล้ว');
        },
        async send(key, value, message) {
            try {
                await CFStore.cmd('patch', '/api/settings', { [key]: value });
                Drawer.close();
                showToast(message, 'success');
                if (!dirty) this.reload();
            } catch (err) {
                showToast(err.message || 'บันทึกไม่สำเร็จ', 'error', 5000);
            }
        },
    };
    window.RFSettingsPage = RFSettingsPage;

    Object.keys(route).forEach((n) => { DashPage[n] = () => RFSettingsPage.go(route[n]); });

    // แก้ตัวจัดเมนูหรือฟอร์มส่วนกลางแล้วยังไม่บันทึก = ห้ามวาดทับ
    const markDirty = () => { if (!LIVE_LISTS.includes(tab)) dirty = true; };
    const body = $('rfSetBody');
    body.addEventListener('input', markDirty);
    body.addEventListener('change', markDirty);
    body.addEventListener('click', (ev) => { if (ev.target.closest('.ds-seg')) markDirty(); });
    const order = DashPage.mdOrder;
    DashPage.mdOrder = function (l, ids) { markDirty(); order.call(this, l, ids); };
    window.addEventListener('beforeunload', (ev) => { if (dirty) ev.preventDefault(); });
    window.addEventListener('hashchange', () => RFSettingsPage.go(location.hash.slice(1)));

    CFBoot.ready(() => {
        CFApp.boot({ page: 'settings' });
        RFSettingsPage.go(location.hash.slice(1));
        CFStore.subscribe(() => {
            if (dirty || Drawer.isOpen() || signature() === seen) return;
            const y = window.scrollY;
            RFSettingsPage.reload();
            window.scrollTo(0, y);
        });
    });
})();
