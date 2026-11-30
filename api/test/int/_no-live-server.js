/**
 * เทสต์ HQ จับคู่ฐานพัฒนากับ HQ ทดสอบชั่วคราว — ถ้าเซิร์ฟเวอร์สาขาตัวจริงรันบนฐานเดียวกันอยู่
 * ตัวซิงก์ของมันจะไปดึงเมนูว่างจาก HQ ทดสอบแล้วซ่อนเมนูทั้งร้าน (เกิดมาแล้ว) → หยุดก่อนเริ่ม
 */
'use strict';
module.exports = async function assertNoLiveBranchServer() {
    const port = process.env.PORT || '8080';
    const ok = await fetch(`http://127.0.0.1:${port}/api/health`, { signal: AbortSignal.timeout(800) })
        .then((r) => r.ok).catch(() => false);
    if (ok) throw new Error(`มีเซิร์ฟเวอร์สาขารันอยู่ที่พอร์ต ${port} บนฐานเดียวกัน — หยุดก่อนรันเทสต์ HQ (ไม่งั้นเมนูในฐานพัฒนาจะถูกซ่อน)`);
};
