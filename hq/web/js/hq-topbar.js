/**
 * ResFlow HQ — แถบมุมขวาบน: วันที่ เวลา กระดิ่งเสียงเตือน และปุ่มเต็มจอ (หน้าตาเดียวกับหน้าสาขา)
 * กระดิ่งของ HQ เตือนเรื่องเดียว: สาขาที่จับคู่แล้วหลุดจากออนไลน์ (ครัว/แคชเชียร์เตือนที่หน้าสาขาอยู่แล้ว)
 */
(function () {
    'use strict';
    const date = document.getElementById('hqDate');
    const time = document.getElementById('hqTime');
    const tick = () => {
        const now = new Date();
        date.textContent = now.toLocaleDateString('th-TH', { timeZone: 'Asia/Bangkok', weekday: 'short', day: 'numeric', month: 'short', year: '2-digit' });
        time.textContent = now.toLocaleTimeString('th-TH', { timeZone: 'Asia/Bangkok', hour12: false });
    };
    tick();
    setInterval(tick, 1000);

    /* ── กระดิ่ง ── */
    const bell = document.getElementById('hqBell');
    const KEY = 'resflow.hq.sound';
    const SVG = (inner) => '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' + inner + '</svg>';
    const BELL = SVG('<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/>');
    const BELL_OFF = SVG('<path d="M8.7 3A6 6 0 0 1 18 8c0 2.2.3 4 .8 5.4"/><path d="M17 17H3s3-2 3-9c0-.7.1-1.3.3-1.9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/><path d="m2 2 20 20"/>');
    const muted = () => { try { return localStorage.getItem(KEY) === 'off'; } catch { return false; } };
    const AC = window.AudioContext || window.webkitAudioContext;
    let ctx = null;
    const audio = () => ctx || (AC ? (ctx = new AC()) : null);
    const ready = () => !!ctx && ctx.state === 'running';

    function chime() {
        if (muted() || !ready()) return;
        [[880, 0, 0.18], [1320, 0.16, 0.28]].forEach(([freq, start, dur]) => {
            const o = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime + start;
            o.frequency.value = freq;
            g.gain.setValueAtTime(0.0001, t);
            g.gain.exponentialRampToValueAtTime(0.22, t + 0.01);
            g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
            o.connect(g).connect(ctx.destination);
            o.start(t); o.stop(t + dur + 0.05);
        });
    }
    function paintBell() {
        const locked = !muted() && !ready();         // เบราว์เซอร์ต้องมีการแตะหน้าหนึ่งครั้งก่อนถึงจะดัง
        bell.innerHTML = muted() || locked ? BELL_OFF : BELL;
        bell.classList.toggle('is-locked', locked);
        bell.classList.toggle('is-off', muted());
        bell.title = muted() ? 'ปิดเสียงเตือนอยู่ — แตะเพื่อเปิด'
            : locked ? 'เสียงเตือนยังไม่ทำงาน — แตะที่ใดก็ได้บนหน้าเพื่อเปิด' : 'เสียงเตือนสาขาออฟไลน์เปิดอยู่ — แตะเพื่อปิด';
        bell.setAttribute('aria-label', bell.title);
    }
    const unlock = () => { const c = audio(); if (c && c.state !== 'running') c.resume().then(paintBell).catch(() => {}); };
    document.addEventListener('pointerdown', (ev) => { if (!bell.contains(ev.target)) unlock(); }, true);
    bell.addEventListener('click', () => {
        const c = audio();
        if (c && c.state !== 'running') { c.resume().then(() => { paintBell(); chime(); }).catch(() => {}); return; }
        try { localStorage.setItem(KEY, muted() ? 'on' : 'off'); } catch { /* โหมดส่วนตัว */ }
        paintBell();
        chime();
    });
    paintBell();

    // รอบแรกเป็นแค่ฐาน — ไม่เตือนสาขาที่ออฟไลน์อยู่ก่อนเปิดหน้า
    let online = null;
    async function watch() {
        try { await HQ.loadBranches(); } catch { return; }     // HQ เองติดต่อไม่ได้ — หน้าอื่นแจ้งอยู่แล้ว
        const now = new Set(HQ.branches.filter((b) => b.paired && b.online).map((b) => b.id));
        if (online) {
            const lost = HQ.branches.filter((b) => b.paired && !b.online && online.has(b.id));
            if (lost.length) { chime(); HQ.toast('สาขาออฟไลน์: ' + lost.map((b) => b.name || b.code).join(', '), 'error'); }
            if (lost.length || [...now].some((id) => !online.has(id))) HQ.renderNav();
        }
        online = now;
    }
    watch();
    setInterval(watch, 30000);

    const fs = document.getElementById('hqFs');
    const root = document.documentElement;
    if (!root.requestFullscreen) { fs.hidden = true; return; }
    const ICON = (d) => '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="' + d + '"/></svg>';
    const ENTER = ICON('M8 3H5a2 2 0 0 0-2 2v3M21 8V5a2 2 0 0 0-2-2h-3M3 16v3a2 2 0 0 0 2 2h3M16 21h3a2 2 0 0 0 2-2v-3');
    const EXIT = ICON('M8 3v3a2 2 0 0 1-2 2H3M21 8h-3a2 2 0 0 1-2-2V3M3 16h3a2 2 0 0 1 2 2v3M16 21v-3a2 2 0 0 1 2-2h3');
    const paint = () => {
        const on = !!document.fullscreenElement;
        fs.innerHTML = on ? EXIT : ENTER;
        fs.title = on ? 'ออกจากเต็มจอ' : 'เต็มจอ';
        fs.setAttribute('aria-label', fs.title);
    };
    fs.addEventListener('click', () => {
        const p = document.fullscreenElement ? document.exitFullscreen() : root.requestFullscreen();
        if (p && p.catch) p.catch(() => { /* เบราว์เซอร์ไม่ให้ — ใช้ F11 แทน */ });
    });
    document.addEventListener('fullscreenchange', paint);
    paint();
})();
