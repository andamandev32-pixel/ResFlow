/**
 * สร้าง/ตั้งรหัสผ่านผู้ใช้ส่วนกลาง
 *   npm run create-user -- <username> <ชื่อที่แสดง> [OWNER|ADMIN|VIEWER]
 * รหัสผ่านอ่านจากตัวแปร HQ_NEW_PASSWORD หรือพิมพ์ตอนรัน — ไม่รับทาง argument (จะค้างใน history)
 */
'use strict';
const argon2 = require('argon2');
const readline = require('readline');
const { makePool, wrap } = require('../db/pool');
const { migrate } = require('../db/migrate');

async function ask(q) {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    return new Promise((ok) => rl.question(q, (a) => { rl.close(); ok(a); }));
}

(async () => {
    const [username, name, role] = process.argv.slice(2);
    if (!username || !name) { console.log('ใช้: npm run create-user -- <username> <ชื่อ> [OWNER|ADMIN|VIEWER]'); process.exit(1); }
    const pw = process.env.HQ_NEW_PASSWORD || await ask('รหัสผ่าน (อย่างน้อย 10 ตัว): ');
    if (!pw || pw.length < 10) { console.log('รหัสผ่านสั้นเกินไป'); process.exit(1); }
    const db = wrap(makePool());
    await migrate(db, { quiet: true });
    await db.query(
        `INSERT INTO hq_user (username, password_hash, name, role) VALUES ($1, $2, $3, $4)
         ON CONFLICT (username) DO UPDATE SET password_hash = EXCLUDED.password_hash, name = EXCLUDED.name, role = EXCLUDED.role, active = true`,
        [username, await argon2.hash(pw, { type: argon2.argon2id }), name, ['OWNER', 'ADMIN', 'VIEWER'].includes(role) ? role : 'OWNER']);
    console.log('บันทึกผู้ใช้ส่วนกลาง ' + username + ' แล้ว');
    await db.pool.end();
})().catch((err) => { console.error(err.message); process.exit(1); });
