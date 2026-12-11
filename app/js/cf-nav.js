/**
 * ResFlow — NAVIGATION
 * ------------------------------------------------------------
 * แทนที่ DS_MENU ของ MediCore (ซึ่งเป็นเมนูโรงพยาบาล) ด้วยเมนู ResFlow
 *
 * ⚠️ ไฟล์นี้เรียก DSNavbar.configure() ที่ top level โดยตั้งใจ
 *    ds-navbar.js ลงทะเบียน init() ไว้กับ DOMContentLoaded ตั้งแต่ตอนโหลดไฟล์แล้ว
 *    อะไรที่ลงทะเบียนทีหลังจะ configure ไม่ทัน
 *
 * ต้องโหลด "หลัง" ds-navbar.js
 */

/* ══════════════════════════════════════════════════════════
   ไอคอนเพิ่มของ ResFlow — inline SVG 16x16 currentColor
   ------------------------------------------------------------
   DS_ICONS ใช้กับ navbar เท่านั้น เป็น inline SVG เพื่อให้ navbar
   ไม่พังเวลา Lucide CDN ล่ม — ในเนื้อหน้าใช้ <i data-lucide="..."> ตามปกติ
   ══════════════════════════════════════════════════════════ */
const CF_ICONS = {
    // โลโก้แบรนด์ (20x20, stroke ขาว เหมือนของเดิม) — หม้อสุกี้
    logo: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 11h18v2a7 7 0 0 1-7 7h-4a7 7 0 0 1-7-7v-2Z"/><path d="M1 12h2M21 12h2"/><path d="M8 3c0 2-1.5 2-1.5 4M12 2c0 2-1.5 2-1.5 4.5M16 3c0 2-1.5 2-1.5 4"/></svg>',

    coffee:   '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 8h1a4 4 0 0 1 0 8h-1"/><path d="M3 8h14v9a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4Z"/><line x1="6" y1="1" x2="6" y2="4"/><line x1="10" y1="1" x2="10" y2="4"/><line x1="14" y1="1" x2="14" y2="4"/></svg>',
    cup:      '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 3h14l-1.2 16.1A2 2 0 0 1 15.8 21H8.2a2 2 0 0 1-2-1.9L5 3Z"/><path d="M5.5 9h13"/></svg>',
    banknote: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="6" width="20" height="12" rx="2"/><circle cx="12" cy="12" r="2.5"/><path d="M6 12h.01"/><path d="M18 12h.01"/></svg>',
    receipt:  '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 2v20l2.5-1.5L9 22l2.5-1.5L14 22l2.5-1.5L19 22V2l-2.5 1.5L14 2l-2.5 1.5L9 2 6.5 3.5 4 2Z"/><path d="M8 7h8"/><path d="M8 11h8"/><path d="M8 15h5"/></svg>',
    chefHat:  '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 13.9A4 4 0 0 1 7.4 6a5.1 5.1 0 0 1 1.1-1.5 5 5 0 0 1 7 0A5.1 5.1 0 0 1 16.6 6 4 4 0 0 1 18 13.9V21H6Z"/><line x1="6" y1="17" x2="18" y2="17"/></svg>',
    printer:  '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 6 2 18 2 18 9"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8" rx="1"/></svg>',
    monitor:  '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="3" width="20" height="14" rx="2"/><line x1="8" y1="21" x2="16" y2="21"/><line x1="12" y1="17" x2="12" y2="21"/></svg>',
    qr:       '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><path d="M14 14h3v3h-3zM19 19h2v2h-2zM14 19h2v2h-2zM19 14h2v2h-2z"/></svg>',
};

// ไอคอนของกลุ่ม หน้าร้าน / ตั้งค่า / บัญชี (ยกจาก cafeflow + cloud สำหรับส่วนกลาง)
const _svg = (inner) => '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' + inner + '</svg>';
Object.assign(CF_ICONS, {
    tablet: _svg('<rect x="5" y="2" width="14" height="20" rx="2"/><line x1="11" y1="18" x2="13" y2="18"/>'),
    wifi:   _svg('<path d="M5 12.6a10 10 0 0 1 14 0"/><path d="M8.5 16.1a5 5 0 0 1 7 0"/><path d="M2 9a15 15 0 0 1 20 0"/><line x1="12" y1="20" x2="12.01" y2="20"/>'),
    store:  _svg('<path d="M3 9l1.5-5h15L21 9"/><path d="M3 9h18v2a3 3 0 01-6 0 3 3 0 01-6 0 3 3 0 01-6 0z"/><path d="M5 13v8h14v-8"/><path d="M10 21v-5h4v5"/>'),
    user:   _svg('<circle cx="12" cy="8" r="4"/><path d="M4 21v-1a6 6 0 0112 0v1"/>'),
    key:    _svg('<circle cx="7.5" cy="15.5" r="4.5"/><path d="M10.7 12.3L21 2"/><path d="M16 7l3 3"/><path d="M19 4l2 2"/>'),
    logout: _svg('<path d="M9 21H5a2 2 0 01-2-2V5a2 2 0 012-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/>'),
    tv:     _svg('<rect x="2" y="7" width="20" height="13" rx="2"/><polyline points="17 2 12 7 7 2"/>'),
    sliders: _svg('<line x1="4" y1="21" x2="4" y2="14"/><line x1="4" y1="10" x2="4" y2="3"/><line x1="12" y1="21" x2="12" y2="12"/><line x1="12" y1="8" x2="12" y2="3"/><line x1="20" y1="21" x2="20" y2="16"/><line x1="20" y1="12" x2="20" y2="3"/><line x1="1" y1="14" x2="7" y2="14"/><line x1="9" y1="8" x2="15" y2="8"/><line x1="17" y1="16" x2="23" y2="16"/>'),
    cloud:  _svg('<path d="M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9Z"/>'),
});

Object.assign(DS_ICONS, CF_ICONS);   // DS_ICONS เป็น object ธรรมดา แก้ไขได้

/* ══════════════════════════════════════════════════════════
   เมนู — roles อิงตาราง §29
   ══════════════════════════════════════════════════════════ */
const CF_MENU = [
    { link: 'dashboard.html', label: 'ภาพรวม', icon: 'chart' },

    {
        group: 'ops', label: 'หน้าร้าน', icon: 'store',
        items: [
            { section: 'งานขายวันนี้' },
            { href: 'tables.html',  label: 'โต๊ะ',          icon: 'listChecks', roles: 'ADMIN MANAGER CASHIER' },
            { href: 'pos.html',     label: 'ขายหน้าร้าน',  icon: 'monitor',    roles: 'ADMIN MANAGER CASHIER' },
            // ไม่มีป้าย "Live" ภาษาอังกฤษ · "ครัว (KDS)" → "จอครัว" (ตามคำที่พนักงานใช้ใน cafeflow)
            { href: 'cashier.html', label: 'รายการออเดอร์', icon: 'banknote',   roles: 'ADMIN MANAGER CASHIER' },
            { href: 'kds.html',     label: 'จอครัว',        icon: 'chefHat',    roles: 'ADMIN MANAGER KITCHEN' },
            { href: 'orders.html',  label: 'จัดการออเดอร์', icon: 'receipt' },
            // ไม่ใส่เส้นคั่น — sep ของ DS ไม่รองรับ roles ครัวจะเห็นเส้นลอยท้ายเมนู
            { href: 'closing.html', label: 'ปิดรอบ / ปิดวัน', icon: 'fileText', roles: 'ADMIN MANAGER CASHIER' },
        ],
    },

    { link: 'reports.html', label: 'รายงาน', icon: 'fileText', roles: 'ADMIN MANAGER' },

    // รายการสินค้ากับกลุ่มตัวเลือกอยู่หน้าเดียวกัน (menu.html มีแท็บ) — เป็นลิงก์เดียวแบบ cafeflow
    { link: 'menu.html', label: 'เมนูและสินค้า', icon: 'coffee', roles: 'ADMIN MANAGER' },

    {
        group: 'settings', label: '', icon: 'settings', alignRight: true,
        title: 'ตั้งค่าระบบ', roles: 'ADMIN MANAGER',
        items: [
            // จัดกลุ่มแบบ cafeflow: ร้าน · อุปกรณ์หน้าร้าน · ส่วนกลาง (ปุ่มหัวหน้าภาพรวมเดิมย้ายมาไว้ที่นี่)
            { section: 'ร้าน' },
            { href: 'dashboard.html?shop=1',     label: 'ข้อมูลร้าน',            icon: 'store' },
            { href: 'dashboard.html?users=1',    label: 'ผู้ใช้และสิทธิ์',        icon: 'users', roles: 'ADMIN' },
            { href: 'dashboard.html?menus=1',    label: 'ตั้งค่าเมนู',            icon: 'sliders', roles: 'ADMIN' },
            // "เปิดโหมดคีออสก์" เอาออกแบบ cafeflow — เปิดด้วย ops/screen-edge.bat
            { section: 'อุปกรณ์หน้าร้าน' },
            { href: 'dashboard.html?kiosk=1',    label: 'ตั้งค่าคีออสก์',        icon: 'tablet' },
            { href: 'dashboard.html?display=1',  label: 'ตั้งค่าจอแสดงคิว',      icon: 'tv' },
            { href: 'dashboard.html?printers=1', label: 'เครื่องพิมพ์',          icon: 'printer' },
            { href: 'dashboard.html?devices=1',  label: 'อุปกรณ์ในเครือข่าย',    icon: 'wifi' },
            { section: 'ส่วนกลาง' },
            { href: 'dashboard.html?hq=1',       label: 'เชื่อมต่อส่วนกลาง',     icon: 'cloud' },
        ],
    },

    // บัญชี — ปุ่มคือชื่อผู้ใช้ · ทุกบทบาทต้องเปลี่ยนรหัสของตัวเองได้ (ครัว/แคชเชียร์เข้าเมนูตั้งค่าไม่ได้)
    (() => {
        const u = (window.CFAuth && CFAuth.getUser()) || {};
        return {
            group: 'account', label: u.full_name || 'บัญชี', icon: 'user', alignRight: true, title: 'บัญชีของฉัน',
            items: [
                { section: u.role_label || 'บัญชีของฉัน' },
                { href: 'javascript:CFApp.changePassword()', label: 'เปลี่ยนรหัสผ่าน', icon: 'key' },
                { sep: true },
                { href: 'javascript:CFAuth.logout()', label: 'ออกจากระบบ', icon: 'logout' },
            ],
        };
    })(),
];

/** รายงานทั้งหมด [key, ไอคอน Lucide, ชื่อ] — หน้ารายงานกับหน้าตั้งค่าเมนูใช้ร่วมกัน · ยังไม่มีปุ่มส่วนลดที่หน้าขาย จึงไม่มีรายงานส่วนลด */
const CF_REPORTS = [
    ['summary',   'chart-column',       'สรุปยอดขาย'],
    ['items',     'package',            'ยอดขายตามสินค้า'],
    ['categories','layers',             'ยอดขายตามหมวดหมู่'],
    ['staff',     'users',              'ยอดขายตามพนักงาน'],
    ['payments',  'credit-card',        'ยอดขายตามการชำระเงิน'],
    ['receipts',  'receipt',            'ใบเสร็จรับเงิน'],
    ['modifiers', 'sliders-horizontal', 'ยอดขายตามตัวเลือกเพิ่มเติม'],
    ['slips',     'scan-text',          'ความแม่นการตรวจสลิป'],
    ['tax',       'landmark',           'ภาษี'],
];

/**
 * ตั้งค่าเมนู — แสดง/ซ่อน · จัดลำดับ (แอดมินคนเดียว) เก็บที่ค่าตั้ง menuLayout = { nav, ops, reports }
 * ซ่อนแค่ในเมนู — คนที่มีสิทธิ์ยังเปิดหน้าตรงได้ · รายการใหม่ที่ยังไม่เคยบันทึกต่อท้ายเอง
 */
const CFMenuLayout = {
    LISTS: {
        nav: [['dashboard', 'ภาพรวม'], ['ops', 'หน้าร้าน'], ['reports', 'รายงาน'], ['menu', 'เมนูและสินค้า']],
        ops: [['tables', 'โต๊ะ'], ['pos', 'ขายหน้าร้าน'], ['cashier', 'รายการออเดอร์'], ['kds', 'จอครัว'],
              ['orders', 'จัดการออเดอร์'], ['closing', 'ปิดรอบ / ปิดวัน']],
        reports: CF_REPORTS.map(([k, , l]) => [k, l]),
    },
    DEFAULT_HIDDEN: {},

    stored(list) {
        const s = window.CFStore && CFStore.db && CFStore.settings();
        const m = s && s.menuLayout;
        return m && Array.isArray(m[list]) ? m[list] : null;
    },

    /** [{key, label, hidden}] ตามลำดับที่ตั้งไว้ — รวมรายการใหม่ที่ยังไม่เคยบันทึก */
    resolve(list, override) {
        const all = this.LISTS[list];
        const keys = all.map(([k]) => k);
        const label = (k) => (all.find(([x]) => x === k) || [])[1];
        const st = override || this.stored(list) || [];
        const out = [];
        st.forEach((x) => { if (keys.includes(x.key) && !out.some((o) => o.key === x.key)) out.push({ key: x.key, hidden: !!x.hidden }); });
        keys.forEach((k) => { if (!out.some((o) => o.key === k)) out.push({ key: k, hidden: (this.DEFAULT_HIDDEN[list] || []).includes(k) }); });
        return out.map((o) => Object.assign(o, { label: label(o.key) }));
    },
    visible(list) { return this.resolve(list).filter((o) => !o.hidden).map((o) => o.key); },

    /** จัดแถบเมนูบนตามค่าที่ตั้ง — เรียกหลังโหลดข้อมูลและทุกครั้งที่ค่าตั้งเปลี่ยน */
    applyNav() {
        const left = document.querySelector('.mc-navbar .mc-nav-left');
        if (!left) return;
        const topOf = (k) => left.querySelector(`:scope > .mc-nav-link[data-slug="${k}"], :scope > .mc-nav-dropdown[data-group="${k}"]`);
        this.resolve('nav').forEach((o) => {
            const el = topOf(o.key);
            if (!el) return;
            el.classList.toggle('cf-menu-hidden', o.hidden);
            left.appendChild(el);                      // ⚙/บัญชีถูกย้ายไปขวาแล้ว — ต่อท้ายตามลำดับที่ตั้ง
        });
        const menu = left.querySelector(':scope > .mc-nav-dropdown[data-group="ops"] .mc-dd-menu');
        if (menu) this.resolve('ops').forEach((o) => {
            const a = menu.querySelector(`.mc-dd-item[href="${o.key}.html"]`);
            if (!a) return;
            a.classList.toggle('cf-menu-hidden', o.hidden);
            menu.appendChild(a);
        });
    },
};
window.CFMenuLayout = CFMenuLayout;
window.CF_REPORTS = CF_REPORTS;

// จัดแถบเมนูหลังข้อมูลพร้อม + เมื่อแอดมินเปลี่ยนค่าตั้ง (ไม่มีค่า = ลำดับเริ่มต้น)
if (window.CFBoot) CFBoot.ready(() => {
    CFMenuLayout.applyNav();
    if (window.CFStore && CFStore.subscribe) CFStore.subscribe(() => CFMenuLayout.applyNav());
});

/* ── ปุ่มยุบ/ขยายเมนูข้างซ้าย — จำค่าต่อเครื่อง (localStorage) ── */
const RFSidebar = {
    KEY: 'resflow.sidebar',
    isCollapsed() { try { return localStorage.getItem(this.KEY) === '1'; } catch { return false; } },
    apply(on) {
        document.body.classList.toggle('rf-sb-collapsed', on);
        const b = document.getElementById('rfSbToggle');
        if (b) {
            b.title = on ? 'ขยายเมนู' : 'ย่อเมนู';
            b.setAttribute('aria-label', b.title);
            b.setAttribute('aria-expanded', String(!on));
            b.innerHTML = (on
                ? '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m6 17 5-5-5-5M13 17l5-5-5-5"/></svg>'
                : '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m18 17-5-5 5-5M11 17l-5-5 5-5"/></svg>');
        }
    },
    toggle() {
        const on = !document.body.classList.contains('rf-sb-collapsed');
        try { localStorage.setItem(this.KEY, on ? '1' : '0'); } catch { /* ไม่เป็นไร */ }
        this.apply(on);
    },
    init() {
        // ปุ่มอยู่แถวเดียวกับโลโก้ ResFlow ชิดขวา (โลโก้เป็นลิงก์ <a> จึงวางปุ่มเป็นพี่น้องของมัน ไม่ซ้อนข้างใน)
        const logo = document.querySelector('.mc-navbar .mc-nav-logo');
        if (!logo || document.getElementById('rfSbToggle')) return;
        const b = document.createElement('button');
        b.type = 'button'; b.id = 'rfSbToggle'; b.className = 'rf-sb-toggle';
        b.addEventListener('click', () => this.toggle());
        const row = document.createElement('div');
        row.className = 'rf-sb-head';
        logo.parentNode.insertBefore(row, logo);
        row.appendChild(logo);
        row.appendChild(b);
        // ปุ่มเต็มจอ/ออกเต็มจอ มุมขวาบน — ใช้ Fullscreen API จึงออกได้ด้วยการกดปุ่ม (F11 ของเบราว์เซอร์ JS สั่งออกไม่ได้
        // ops\screen-edge.bat จึงเปิดแคชเชียร์/POS แบบขยายเต็มหน้าต่าง แล้วให้พนักงานกดปุ่มนี้เองถ้าต้องการเต็มจอ)
        const root = document.documentElement;
        const nav = document.querySelector('.mc-navbar .mc-nav-right');
        if (nav && root.requestFullscreen && !document.getElementById('rfFsToggle')) {
            const ICON = (d) => '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="' + d + '"/></svg>';
            const ENTER = ICON('M8 3H5a2 2 0 0 0-2 2v3M21 8V5a2 2 0 0 0-2-2h-3M3 16v3a2 2 0 0 0 2 2h3M16 21h3a2 2 0 0 0 2-2v-3');
            const EXIT = ICON('M8 3v3a2 2 0 0 1-2 2H3M21 8h-3a2 2 0 0 1-2-2V3M3 16h3a2 2 0 0 1 2 2v3M16 21v-3a2 2 0 0 1 2-2h3');
            const fs = document.createElement('button');
            fs.type = 'button'; fs.id = 'rfFsToggle'; fs.className = 'rf-fs-toggle';
            const paintFs = () => {
                const on = !!document.fullscreenElement;
                fs.innerHTML = on ? EXIT : ENTER;
                fs.title = on ? 'ออกจากเต็มจอ' : 'เต็มจอ';
                fs.setAttribute('aria-label', fs.title);
            };
            // เต็มจอแบบ API หลุดทุกครั้งที่เปลี่ยนหน้า (กดเมนูไปหน้าอื่น) เปิดหน้าต่างพิมพ์ หรือเปิดหน้าต่างใหม่
            // → จำว่าพนักงานอยากเต็มจอ (ต่อเครื่อง) แล้วเข้าเต็มจอใหม่ตอนแตะ/กดครั้งแรกของหน้าถัดไป
            // (เบราว์เซอร์ไม่ยอมให้เข้าเต็มจอเองโดยไม่มีการแตะ) · ปุ่มนี้เป็นทางเดียวที่ล้างค่าที่จำไว้
            const FS_KEY = 'resflow.fullscreen';
            const want = () => { try { return localStorage.getItem(FS_KEY) === '1'; } catch { return false; } };
            const remember = (on) => { try { localStorage.setItem(FS_KEY, on ? '1' : '0'); } catch { /* ไม่เป็นไร */ } };
            fs.addEventListener('click', () => {
                const on = !document.fullscreenElement;
                remember(on);
                const p = on ? root.requestFullscreen() : document.exitFullscreen();
                if (p && p.catch) p.catch(() => { /* เบราว์เซอร์ไม่ให้ — ใช้ F11 แทน */ });
            });
            document.addEventListener('fullscreenchange', paintFs);
            if (want() && !document.fullscreenElement) {
                const reenter = () => {
                    document.removeEventListener('click', reenter, true);
                    document.removeEventListener('keydown', reenter, true);
                    if (want() && !document.fullscreenElement) root.requestFullscreen().catch(() => {});
                };
                document.addEventListener('click', reenter, true);
                document.addEventListener('keydown', reenter, true);
            }
            paintFs();
            nav.appendChild(fs);
        }
        // วันที่ข้างเวลา (ตัวนาฬิกาของ DS เขียนแค่เวลา) — แสดงผ่าน CSS ::before จาก data-date
        const paintDate = () => {
            const c = document.getElementById('dsNavClock');
            if (c) c.dataset.date = new Date().toLocaleDateString('th-TH', { weekday: 'short', day: 'numeric', month: 'short', year: '2-digit' });
        };
        paintDate();
        setInterval(paintDate, 30000);
        // โหมดย่อเหลือแต่ไอคอน — ใส่ชื่อเป็น tooltip
        document.querySelectorAll('.mc-navbar .mc-nav-left .mc-nav-link, .mc-navbar .mc-nav-left .mc-dd-item').forEach((el) => { if (!el.title) el.title = el.textContent.replace(/\s+/g, ' ').trim(); });
        this.apply(this.isCollapsed());
    },
};
window.RFSidebar = RFSidebar;
if (window.CFBoot) CFBoot.ready(() => RFSidebar.init());

// โลโก้ระบบ ResFlow (Canva AI · แดงตามโลโก้ร้าน) แทนไอคอนคลิปบอร์ดของ MediCore
// แก้ค่าในอ็อบเจกต์ DS_ICONS ตอนรัน — ไม่แตะไฟล์ใน design-system-2
DS_ICONS.logo = '<img class="rf-nav-mark" src="img/brand/resflow-mark.png" alt="ResFlow">';

DSNavbar.configure({
    brand: 'ResFlow',
    brandSub: 'สุกี้ช้างเผือก · AndamanTech Smart Operations',
    homeHref: 'dashboard.html',
    menu: CF_MENU,
    showClock: true,
    getUser: () => CFAuth.getUser(),
    getRole: () => CFAuth.getRole(),
    onLogout: () => CFAuth.logout(),
});

// ตั้งค่า ⚙ + บัญชี ไปชิดขวา (ต่อจากนาฬิกา) แบบ cafeflow — DS วางทุกเมนูไว้ฝั่งซ้าย
// ลงทะเบียนหลัง ds-navbar.js จึงรันหลัง DSNavbar.init() · ย้าย element เดิม listener ของ dropdown ติดไปด้วย
// ชิปชื่อ + ปุ่มออกจากระบบของ DS ซ่อนด้วย CSS (cf-app.css) เพราะเมนู "บัญชี" มีเปลี่ยนรหัส/ออกจากระบบแล้ว
document.addEventListener('DOMContentLoaded', () => {
    const right = document.querySelector('.mc-navbar .mc-nav-right');
    if (!right) return;
    ['settings', 'account'].forEach((g) => {
        const dd = document.querySelector(`.mc-navbar .mc-nav-dropdown[data-group="${g}"]`);
        if (dd) right.appendChild(dd);
    });
    // รายการที่มี ?xxx / #xxx คือ "เปิดแผงตั้งค่า" ไม่ใช่หน้า — ไม่ไฮไลต์ว่าอยู่หน้านั้น
    document.querySelectorAll('.mc-navbar .mc-dd-item.active').forEach((a) => {
        if (/[?#]/.test(a.getAttribute('href') || '')) a.classList.remove('active');
    });
    const gear = document.querySelector('.mc-navbar .mc-nav-dropdown[data-group="settings"]');
    if (gear) gear.classList.remove('active');
});
