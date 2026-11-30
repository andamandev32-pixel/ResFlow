/**
 * ResFlow — ที่เก็บของคีออสก์ในเครื่อง (P4 · เน็ตหลุดแล้วทำงานต่อ)
 * ══════════════════════════════════════════════════════════════════
 * เก็บสามอย่างใน localStorage ของเครื่องคีออสก์
 *   snap     เมนู ราคา ตัวเลือก ค่าตั้ง (ไม่มีออเดอร์/ผู้ใช้/การจ่าย) — เปิดหน้าตอนเน็ตหลุดได้
 *   session  หน้าที่ลูกค้าอยู่ ตะกร้า ออเดอร์ที่รอส่ง/รอจ่าย — ไฟดับ/รีโหลดแล้วทำต่อได้
 *   paired   รหัสเครื่องที่จับคู่ล่าสุด — ใช้เฉพาะตอนถามเซิร์ฟเวอร์ไม่ได้
 *
 * ⚠️ ตัวตนจริงยังอยู่ใน cookie httpOnly ที่เซิร์ฟเวอร์ตรวจทุกคำขอ —
 *    รหัสเครื่องที่เก็บที่นี่แค่ใช้วาดหน้าจอระหว่างรอเน็ต ปลอมแล้วก็สั่งอะไรไม่ได้
 * ⚠️ ห้ามโหลดไฟล์นี้ในอาร์ติแฟกต์ (มี localStorage)
 *
 * ต้องโหลดก่อน CFBoot.gate() ใน <head> เพื่อตั้ง CFStore.offlineFallback ให้ทัน
 */
(function () {
    'use strict';

    const K_SNAP = 'resflow.kiosk.snap.v1';
    const K_SESSION = 'resflow.kiosk.session.v1';
    const K_PAIRED = 'resflow.kiosk.paired.v1';
    // ข้อมูลที่คีออสก์ไม่ต้องใช้ตอนออฟไลน์ และไม่ควรค้างในเครื่องที่ลูกค้ายืนอยู่หน้าจอ
    const DROP = ['orders', 'orderItems', 'payments', 'auditLogs', 'users', 'shifts', 'diningTables'];

    function get(k) {
        try { const raw = localStorage.getItem(k); return raw ? JSON.parse(raw) : null; } catch (e) { return null; }
    }
    function set(k, v) {
        try {
            if (v == null) localStorage.removeItem(k);
            else localStorage.setItem(k, JSON.stringify(v));
            return true;
        } catch (e) { return false; }       // เต็ม/โหมดส่วนตัว — ทำงานต่อได้ แค่จำไม่ได้
    }

    let lastSave = 0, timer = null;

    window.RFKioskCache = {
        /** เก็บ snapshot แบบตัดของไม่จำเป็น · เรียกบ่อยได้ เขียนจริงไม่เกินทุก 5 วินาที */
        saveSnapshot(db) {
            if (!db || !db.meta) return;
            const write = () => {
                lastSave = Date.now();
                const out = {};
                Object.keys(db).forEach((k) => { out[k] = DROP.includes(k) ? [] : db[k]; });
                out.meta = Object.assign({}, db.meta, { cachedAt: new Date().toISOString() });
                set(K_SNAP, out);
            };
            clearTimeout(timer);
            const wait = 5000 - (Date.now() - lastSave);
            if (wait <= 0) write(); else timer = setTimeout(write, wait);
        },
        loadSnapshot() {
            const s = get(K_SNAP);
            return s && s.meta && Array.isArray(s.products) ? s : null;
        },

        saveSession(st) { set(K_SESSION, st); },
        loadSession() { return get(K_SESSION); },

        savePaired(id) { set(K_PAIRED, id ? { deviceId: id } : null); },
        loadPaired() { const p = get(K_PAIRED); return p && p.deviceId ? p.deviceId : null; },
    };

    // ต่อเซิร์ฟเวอร์ไม่ติดตอนเปิดหน้า → ใช้เมนูล่าสุดที่จำไว้
    if (window.CFStore) CFStore.offlineFallback = () => RFKioskCache.loadSnapshot();
})();
