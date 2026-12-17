/**
 * ResFlow — ล้างเมนูในเครื่อง (หมวด · สินค้า · ราคา · ตัวเลือก) ก่อนจับคู่ HQ
 *
 * ใช้เมื่อติดตั้งแบบใส่เมนูตัวอย่างไว้ลองระบบ แล้วจะเริ่มใช้จริงโดยรับเมนูจากส่วนกลาง
 * เก็บไว้: ผู้ใช้ อุปกรณ์ เครื่องพิมพ์ โต๊ะ ค่าตั้ง
 *
 * ⚠️ ไม่ลบเมื่อ: มีบิลในเครื่อง (ล้างข้อมูลขายก่อน) · จับคู่ HQ แล้ว (เมนูเป็นของ HQ ลบที่ HQ)
 * ⚠️ ลบแล้วย้อนได้จากไฟล์สำรองเท่านั้น — สำรองให้ก่อนเสมอ สำรองไม่สำเร็จ = ไม่ลบ
 *
 *   npm run clear-menu                        แสดงจำนวน → พิมพ์ YES → สำรอง → ลบ
 *   ops\resflow.bat › "ล้างเมนูในเครื่อง"        เหมือนกัน
 */
'use strict';
const path = require('path');
const readline = require('readline');
const { spawnSync } = require('child_process');
const { pool, tx, waitReady } = require('./pool');

const ROOT = path.resolve(__dirname, '..', '..', '..');
const TABLES = ['modifier_rule', 'modifier_option', 'modifier_group', 'product_price', 'product', 'category'];   // ลูกก่อนแม่
const count = async (t) => (await pool.query(`SELECT count(*)::int AS n FROM ${t}`)).rows[0].n;

async function main() {
    await waitReady();

    const node = (await pool.query('SELECT hq_token IS NOT NULL AS paired FROM rf_node')).rows[0];
    if (node && node.paired) {
        console.error('!! สาขานี้จับคู่กับ HQ แล้ว — ไม่ลบ (เมนูมาจากส่วนกลาง แก้ที่ HQ)');
        process.exitCode = 2;
        return;
    }
    const bills = await count('cf_order');
    if (bills) {
        console.error(`!! มีบิลในเครื่อง ${bills} ใบ — ไม่ลบ (บิลอ้างถึงสินค้า · ถ้าเป็นบิลทดสอบ ใช้ "ล้างข้อมูลขาย" ก่อน)`);
        process.exitCode = 2;
        return;
    }

    console.log('จำนวนแถวที่จะถูกลบ:');
    for (const t of TABLES) console.log(`  ${t.padEnd(18)} ${await count(t)}`);
    console.log('\nเก็บไว้: ผู้ใช้ อุปกรณ์ เครื่องพิมพ์ โต๊ะ ค่าตั้ง');

    // --ask = บังคับถามแม้ stdin ไม่ใช่หน้าต่างคำสั่ง (ใช้ทดสอบ)
    if (!process.stdin.isTTY && !process.argv.includes('--ask')) {
        console.log('ยังไม่ได้ลบอะไร — รันในหน้าต่างคำสั่งเพื่อให้ถาม');
        return;
    }
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    const answer = await new Promise((r) => rl.question('\nพิมพ์ YES เพื่อลบเมนูทั้งหมดในเครื่องนี้ (อย่างอื่น = ยกเลิก) : ', r));
    rl.close();
    if (String(answer).trim() !== 'YES') { console.log('ยกเลิก — ยังไม่ได้ลบอะไร'); return; }

    console.log('\n[สำรอง] กำลังสำรองฐานข้อมูล…');
    const b = spawnSync(process.execPath, [path.join(ROOT, 'ops', 'backup.js'), '--reason=before-clear'], { stdio: 'inherit', cwd: ROOT });
    if (b.status !== 0) {
        console.error('!! สำรองไม่สำเร็จ — ยังไม่ได้ลบอะไร');
        process.exitCode = 1;
        return;
    }

    await tx(async (c) => {
        for (const t of TABLES) await c.query(`DELETE FROM ${t}`);
    });
    console.log('ลบเมนูเรียบร้อย — จับคู่กับ HQ เพื่อรับเมนู แล้วกด "เปิดรอบ"');
}

main()
    .catch((err) => { console.error('ลบไม่สำเร็จ:', err.message); process.exitCode = 1; })
    .finally(() => pool.end());
