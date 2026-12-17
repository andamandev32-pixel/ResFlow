/**
 * ResFlow HQ — ตัวสลับมุมมองตาม #hash
 */
(function () {
    'use strict';
    let timer = null;

    async function show() {
        const name = (location.hash || '#overview').slice(1).split('?')[0];
        const view = HQ.views[name] || HQ.views.overview;
        const host = document.getElementById('hqMain');
        clearInterval(timer);
        if (view.stop) view.stop();
        document.title = view.title + ' — ResFlow HQ';
        HQ.renderNav();
        document.body.dataset.page = view.page || 'hq';
        host.innerHTML = '<div class="rf-loading rf-loading-page" role="status"><i></i>กำลังโหลด…</div>';
        try {
            if (!HQ.branches.length) { await HQ.loadBranches(); HQ.renderNav(); }
            await view.render(host);
        } catch (err) {
            host.innerHTML = HQ.empty('โหลดข้อมูลไม่สำเร็จ', HQ.esc(err.message));
        }
        if (window.refreshIcons) refreshIcons();
        if (view.every) timer = setInterval(() => view.every(host), view.every.ms || 10000);
    }

    window.addEventListener('hashchange', show);
    // sprite ภาพวาดประกอบสินค้าต้องอยู่ในหน้าก่อนวาดตาราง · CFApp.esc คือของที่ cf-kiosk-art ใช้
    document.addEventListener('DOMContentLoaded', () => { window.CFApp = { esc: (v) => HQ.esc(v) }; CFKioskArt.mount(); show(); });
    HQ.refresh = show;
})();
