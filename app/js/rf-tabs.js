/**
 * ResFlow — แท็บแถวเดียวเลื่อนซ้ายขวาได้ (หน้าตั้งค่าสาขา · ค่าตั้งกลางของ HQ) คู่กับ css/rf-tabs.css
 * RFTabs.mount(el) — el คือ .rf-tabs ที่วาดปุ่ม .rf-tab ไว้แล้ว (ตัวที่เลือกมี .is-on) · เรียกซ้ำได้หลังวาดใหม่
 * เลื่อนได้สามทาง: ลากด้วยนิ้ว · ล้อเมาส์ · ปุ่มลูกศรที่โผล่เฉพาะตอนมีแท็บตกขอบ
 */
(function () {
    'use strict';
    let last = 0;          // จำตำแหน่งเลื่อนไว้ — หน้าที่วาดใหม่ทั้งก้อนจะได้ไม่เด้งกลับซ้ายสุด
    let sync = () => {};

    function arrow(side, label, char) {
        const b = document.createElement('button');
        b.type = 'button'; b.className = 'rf-tabs-arrow is-' + side; b.textContent = char;
        b.setAttribute('aria-label', label);
        return b;
    }

    function mount(el) {
        if (!el) return;
        if (!el.parentNode.classList.contains('rf-tabs-wrap')) {
            const wrap = document.createElement('div');
            wrap.className = 'rf-tabs-wrap';
            el.parentNode.insertBefore(wrap, el);
            const prev = arrow('prev', 'เลื่อนแท็บไปทางซ้าย', '‹'), next = arrow('next', 'เลื่อนแท็บไปทางขวา', '›');
            wrap.append(prev, el, next);
            const move = (dir) => el.scrollBy({ left: dir * el.clientWidth * 0.7, behavior: 'smooth' });
            prev.addEventListener('click', () => move(-1));
            next.addEventListener('click', () => move(1));
            el.addEventListener('scroll', () => { last = el.scrollLeft; sync(); });
            el.addEventListener('wheel', (ev) => {
                if (!ev.deltaY || el.scrollWidth <= el.clientWidth) return;
                ev.preventDefault();
                el.scrollLeft += ev.deltaY;
            }, { passive: false });
        }
        const [prev, next] = el.parentNode.querySelectorAll('.rf-tabs-arrow');
        sync = () => {
            const max = el.scrollWidth - el.clientWidth;
            prev.hidden = el.scrollLeft <= 1;
            next.hidden = el.scrollLeft >= max - 1;
        };
        el.scrollLeft = last;
        sync();
        const on = el.querySelector('.rf-tab.is-on');
        if (on) {
            const a = on.getBoundingClientRect(), b = el.getBoundingClientRect();
            const pad = 44;                                  // ความกว้างลูกศรที่ลอยทับ
            if (a.left < b.left + pad) el.scrollLeft -= b.left + pad - a.left;
            else if (a.right > b.right - pad) el.scrollLeft += a.right - b.right + pad;
        }
        sync();
    }

    window.addEventListener('resize', () => sync());
    window.RFTabs = { mount };
})();
