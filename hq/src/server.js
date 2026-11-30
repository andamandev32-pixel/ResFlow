/**
 * ResFlow HQ — จุดเริ่ม
 *   npm start   (ตอนพัฒนา: npm run dev)
 * ตั้งค่าใน .env ที่รากโปรเจกต์: HQ_PORT (8090) · HQ_PGDATABASE (resflow_hq) · HQ_PUBLIC_URL · RF_BEAM_WEBHOOK_KEY
 */
'use strict';
const { makePool, wrap } = require('./db/pool');
const { migrate } = require('./db/migrate');
const { buildApp } = require('./app');

(async () => {
    const db = wrap(makePool());
    await db.waitReady();
    await migrate(db, { quiet: true });           // ฐานต้องเป็นรุ่นเดียวกับโค้ดเสมอ
    const app = await buildApp({ db });
    const port = parseInt(process.env.HQ_PORT || '8090', 10);
    await app.listen({ host: process.env.HQ_HOST || '0.0.0.0', port });
    const users = (await db.query('SELECT count(*)::int AS n FROM hq_user')).rows[0].n;
    if (!users) app.log.warn('ยังไม่มีผู้ใช้ส่วนกลาง — สร้างด้วย: npm run create-user -- <username> <ชื่อ>');
})().catch((err) => { console.error('[hq] สตาร์ทไม่สำเร็จ:', err.message); process.exit(1); });
