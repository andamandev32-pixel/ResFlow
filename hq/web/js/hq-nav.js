/**
 * ResFlow HQ — เมนูบน (ใช้ DSNavbar ตัวเดียวกับหลังร้านของสาขา)
 * ต้องโหลดหลัง ds-navbar.js และก่อน DOMContentLoaded
 */
Object.assign(DS_ICONS, {
    logo: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 21h18"/><path d="M5 21V7l7-4 7 4v14"/><path d="M9 21v-6h6v6"/></svg>',
    store: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 9l1.5-5h15L21 9"/><path d="M4 9v11h16V9"/><path d="M9 20v-6h6v6"/></svg>',
    menuBook: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 4h6a4 4 0 0 1 4 4v13a3 3 0 0 0-3-3H2z"/><path d="M22 4h-6a4 4 0 0 0-4 4v13a3 3 0 0 1 3-3h7z"/></svg>',
    sliders: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6"/></svg>',
    activity: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 12h-4l-3 9L9 3l-3 9H2"/></svg>',
});

DSNavbar.configure({
    brand: 'ResFlow HQ',
    brandSub: 'ส่วนกลาง · AndamanTech Smart Operations',
    homeHref: 'index.html#overview',
    menu: [
        { link: 'index.html#overview', label: 'ภาพรวม', icon: 'chart' },
        { link: 'index.html#live', label: 'ออเดอร์สด', icon: 'activity' },
        { link: 'index.html#branches', label: 'สาขา', icon: 'store' },
        { link: 'index.html#menu', label: 'เมนูกลาง', icon: 'menuBook' },
        { link: 'index.html#settings', label: 'ค่าตั้งกลาง', icon: 'sliders' },
    ],
    showClock: true,
    getUser: () => { const u = HQ.user() || {}; return { full_name: u.name || '', role: u.role || '', role_label: { OWNER: 'เจ้าของ', ADMIN: 'ผู้ดูแลส่วนกลาง', VIEWER: 'ผู้ชมข้อมูล' }[u.role] || '' }; },
    getRole: () => (HQ.user() || {}).role || '',
    onLogout: async () => {
        try { await fetch('/api/hq/logout', { method: 'POST' }); } catch (e) { /* */ }
        sessionStorage.removeItem('rf.hq.user');
        location.href = 'login.html';
    },
});
