/**
 * ResFlow HQ — เมนูข้าง: เลือกสาขา → หน้าของสาขานั้น · ส่วนกลาง
 * วาดใหม่ทุกครั้งที่เปลี่ยนหน้า/รีเฟรชรายชื่อสาขา (HQ.renderNav)
 */
(function () {
    'use strict';
    const ROLE = { OWNER: 'เจ้าของ', ADMIN: 'ผู้ดูแลส่วนกลาง', VIEWER: 'ผู้ชมข้อมูล' };
    const BRANCH_PAGES = [['overview', 'chart-column', 'ภาพรวม'], ['live', 'activity', 'ออเดอร์สด']];
    const CENTRAL_PAGES = [['branches', 'store', 'สาขาและการจับคู่'], ['menu', 'coffee', 'เมนูและสินค้า']];
    const FOOT_PAGES = [['settings', 'settings', 'ค่าตั้งกลาง']];

    /* ปุ่มยุบ/ขยายเมนูข้าง — หน้าตาและการจำค่าต่อเครื่องแบบเดียวกับหน้าสาขา */
    const SB_KEY = 'resflow.hq.sidebar';
    const collapsed = () => { try { return localStorage.getItem(SB_KEY) === '1'; } catch (e) { return false; } };

    function paintSidebar(on) {
        document.body.classList.toggle('hq-sb-collapsed', on);
        const b = document.getElementById('hqSbToggle');
        if (!b) return;
        b.title = on ? 'ขยายเมนู' : 'ย่อเมนู';
        b.setAttribute('aria-label', b.title);
        b.setAttribute('aria-expanded', String(!on));
        b.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="'
            + (on ? 'm6 17 5-5-5-5M13 17l5-5-5-5' : 'm18 17-5-5 5-5M11 17l-5-5 5-5') + '"/></svg>';
    }

    HQ.toggleSidebar = function () {
        const on = !document.body.classList.contains('hq-sb-collapsed');
        try { localStorage.setItem(SB_KEY, on ? '1' : '0'); } catch (e) { /* โหมดส่วนตัว */ }
        paintSidebar(on);
    };

    HQ.renderNav = function () {
        const e = HQ.esc;
        const host = document.getElementById('hqSide');
        const user = HQ.user() || {};
        const page = (location.hash || '#overview').slice(1).split('?')[0] || 'overview';
        const sel = HQ.branchId;
        const link = ([name, icon, label]) => `<a class="hq-nav ${page === name ? 'active' : ''}" href="#${name}" title="${label}"
            ${page === name ? 'aria-current="page"' : ''}><i data-lucide="${icon}" class="icon-sm"></i><span>${label}</span></a>`;
        const branch = (id, label, dot) => `<button type="button" class="hq-nav ${sel === id ? 'active' : ''}" aria-pressed="${sel === id}" title="${e(label)}"
            onclick="HQ.pickBranch('${e(id)}')">${dot}<span>${e(label)}</span></button>`;

        host.innerHTML = `
            <div class="hq-side-head">
                <a class="hq-brand" href="#overview"><img src="../app/img/brand/resflow-mark.png" alt="">
                    <b>ResFlow HQ</b></a>
                <button type="button" class="hq-sb-toggle" id="hqSbToggle" onclick="HQ.toggleSidebar()"></button>
            </div>
            ${BRANCH_PAGES.map(link).join('')}
            <div class="hq-side-label">สาขา</div>
            ${branch('', 'ทุกสาขา', '<i data-lucide="layout-grid" class="icon-sm"></i>')}
            ${HQ.branches.map((b) => branch(b.id, b.name || b.code,
                `<span class="hq-dot ${!b.paired ? 'off' : b.online ? 'ok' : 'warn'}" title="${!b.paired ? 'ยังไม่จับคู่' : b.online ? 'ออนไลน์' : 'ออฟไลน์'}"></span>`)).join('')}
            <div class="hq-side-label">ส่วนกลาง</div>
            ${CENTRAL_PAGES.map(link).join('')}
            <div class="hq-side-foot">
            ${FOOT_PAGES.map(link).join('')}
            <details class="hq-side-user-menu">
                <summary class="hq-nav" title="${e(user.name || '')}"><i data-lucide="user" class="icon-sm"></i><span>${e(user.name || '')}</span><em>▸</em></summary>
                <div class="hq-pop">
                    <div class="hq-side-user">${e(ROLE[user.role] || 'บัญชีของฉัน')}</div>
                    <button type="button" class="hq-nav" onclick="HQ.changePassword()"><i data-lucide="key-round" class="icon-sm"></i><span>เปลี่ยนรหัสผ่าน</span></button>
                    <div class="hq-pop-sep"></div>
                    <button type="button" class="hq-nav" onclick="HQ.logout()"><i data-lucide="log-out" class="icon-sm"></i><span>ออกจากระบบ</span></button>
                </div>
            </details>
            </div>`;
        paintSidebar(collapsed());
        if (window.refreshIcons) refreshIcons();
        // เมนูบัญชีเด้งตอนชี้แบบหน้าสาขา · จอสัมผัสแตะเปิด แตะที่อื่นปิด
        const menu = host.querySelector('.hq-side-user-menu');
        menu.addEventListener('mouseenter', () => { menu.open = true; });
        menu.addEventListener('mouseleave', () => { menu.open = false; });
        menu.querySelector('summary').addEventListener('click', (ev) => { ev.preventDefault(); menu.open = true; });
    };

    /** เลือกสาขา — อยู่หน้าส่วนกลางอยู่ให้กลับมาที่ภาพรวมของสาขานั้น */
    HQ.pickBranch = function (id) {
        HQ.branchId = id;
        const page = (location.hash || '#overview').slice(1);
        if (BRANCH_PAGES.some(([name]) => name === page)) HQ.refresh();
        else location.hash = '#overview';
    };

    document.addEventListener('pointerdown', (ev) => {
        const menu = document.querySelector('.hq-side-user-menu[open]');
        if (menu && !menu.contains(ev.target)) menu.open = false;
    });

    HQ.changePassword = function () {
        document.querySelector('.hq-side-user-menu').open = false;
        const field = (id, label, auto) => `<div class="sip-field"><label class="sip-label" for="${id}">${label}</label>
            <input class="sip-input" id="${id}" type="password" autocomplete="${auto}"
                   onkeydown="if(event.key==='Enter')HQ.savePassword()"></div>`;
        Drawer.open({
            title: 'เปลี่ยนรหัสผ่าน', width: HQ.DRAWER_W,
            contentHtml: HQ.card('ยืนยันรหัสผ่านเดิม', field('pwCur', 'รหัสผ่านที่ใช้อยู่ตอนนี้', 'current-password'))
                + HQ.card('รหัสผ่านใหม่', field('pwNew', 'รหัสผ่านใหม่ (อย่างน้อย 10 ตัว)', 'new-password')
                    + field('pwNew2', 'พิมพ์อีกครั้ง', 'new-password'))
                + '<div class="ds-note">เปลี่ยนแล้วเครื่องอื่นที่ล็อกอินบัญชีนี้อยู่จะถูกออกจากระบบ</div>',
            footerHtml: `<button class="btn btn-outline" onclick="Drawer.close()">ยกเลิก</button>
                <button class="btn btn-primary" onclick="HQ.savePassword()"><i data-lucide="save" class="icon-sm"></i> บันทึก</button>`,
            onOpen: () => { if (window.refreshIcons) refreshIcons(); setTimeout(() => document.getElementById('pwCur')?.focus(), 50); },
        });
    };
    HQ.savePassword = async function () {
        const v = (id) => document.getElementById(id).value;
        if (v('pwNew') !== v('pwNew2')) { HQ.toast('รหัสผ่านใหม่สองช่องไม่ตรงกัน', 'error'); return; }
        try {
            await HQ.api('POST', '/api/hq/password', { current: v('pwCur'), next: v('pwNew') });
            Drawer.close();
            HQ.toast('เปลี่ยนรหัสผ่านแล้ว');
        } catch (err) { HQ.toast(err.message, 'error'); }
    };

    HQ.logout = async function () {
        try { await fetch('/api/hq/logout', { method: 'POST' }); } catch (e) { /* */ }
        sessionStorage.removeItem('rf.hq.user');
        location.href = 'login.html';
    };
})();
