/**
 * ResFlow — จอฝั่งลูกค้า · อ่านภาพสถานะที่หน้าขายหน้าร้านเขียนไว้ (page-pos.js publish)
 * แท็บอื่นในเครื่องเดียวกันเขียน localStorage แล้วเหตุการณ์ storage จะปลุกหน้านี้
 */
(function () {
    'use strict';
    const KEY = 'resflow.custscreen';
    const ROTATE_MS = 7000;
    const $ = (id) => document.getElementById(id);
    const e = (s) => String(s == null ? '' : s).replace(/[&<>"']/g,
        (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const money = (n) => Number(n || 0).toLocaleString('th-TH', { maximumFractionDigits: 2 });

    let state = {};
    let slide = 0;
    let shownAds = '';

    function read() {
        try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch (err) { return {}; }
    }

    function paintAd(force) {
        const ads = state.ads || [];
        const sig = JSON.stringify([ads, state.logo]);
        if (!force && sig === shownAds) return;          // ตะกร้าเปลี่ยนต้องไม่ทำให้โฆษณากระพริบ
        shownAds = sig;
        const a = ads[slide % (ads.length || 1)];
        $('csAd').innerHTML = a
            ? `<img class="rf-cs-ad-img" src="${e(a.image)}" alt="">
               <div class="rf-cs-ad-text"><b>${e(a.name)}</b>${a.price ? `<span>฿${money(a.price)}</span>` : ''}</div>`
            : `<img class="rf-cs-ad-logo" src="${e(state.logo || 'img/brand/logo.png')}" alt="">`;
    }

    function paintOrder() {
        $('csShop').textContent = state.shopName || '';
        const lines = state.lines || [];
        if (state.qr) {
            $('csBody').innerHTML = `<div class="rf-cs-center"><h2>สแกนจ่ายด้วยพร้อมเพย์</h2><div class="rf-cs-qr">${state.qr}</div></div>`;
        } else if (!lines.length) {
            $('csBody').innerHTML = '<div class="rf-cs-center"><h2>ยินดีต้อนรับ</h2><p>สั่งอาหารกับพนักงานได้เลย</p></div>';
        } else {
            $('csBody').innerHTML = lines.map((l) => `<div class="rf-cs-line">
                <span class="rf-cs-qty">${l.qty}×</span>
                <div class="rf-cs-name"><b>${e(l.name)}</b>${l.mods ? `<small>${e(l.mods)}</small>` : ''}</div>
                <span class="rf-cs-price">฿${money(l.price)}</span></div>`).join('');
            $('csBody').scrollTop = $('csBody').scrollHeight;   // รายการล่าสุดอยู่ในสายตาเสมอ
        }
        const total = state.qr ? state.total : lines.length ? state.total : null;
        $('csFoot').innerHTML = total == null ? '' : `
            ${state.discount ? `<div class="rf-cs-discount"><span>ส่วนลด</span><span>−฿${money(state.discount)}</span></div>` : ''}
            <div class="rf-cs-total"><span>ยอดรวม</span><b>฿${money(total)}</b></div>`;
    }

    function update() { state = read(); paintAd(false); paintOrder(); }

    window.addEventListener('storage', (ev) => { if (ev.key === KEY) update(); });
    setInterval(() => { if ((state.ads || []).length > 1) { slide += 1; paintAd(true); } }, ROTATE_MS);
    // แตะสองครั้ง = เต็มจอ / ออก
    document.addEventListener('dblclick', () => {
        const p = document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen();
        if (p && p.catch) p.catch(() => {});
    });
    update();
})();
