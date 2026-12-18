/**
 * ResFlow HQ — ยกเมนูกลางข้ามเครื่องด้วยไฟล์เดียว
 *
 *   node src/tools/menu-file.js      (หรือ ops\resflow.bat › ตั้งค่าและซ่อมแซม › ส่งออก/นำเข้าเมนูกลาง)
 *
 * ส่งออก → backup\hq-menu.json · คัดลอกไปวางที่เดียวกันบนเครื่องใหม่ → นำเข้า
 * ในไฟล์: หมวด สินค้า ราคากลาง กลุ่มตัวเลือก ตัวเลือก กฎการแสดง และรูปที่อัปโหลดที่ HQ
 * ไม่มี: สาขา บิล ผู้ใช้ ค่าตั้ง ราคาพิเศษ/การงดขายรายสาขา (ผูกกับสาขาของเครื่องเดิม)
 * นำเข้า = เพิ่มและทับตามรหัส ไม่ลบรายการที่มีแต่ในเครื่องปลายทาง
 */
'use strict';
const fs = require('fs');
const path = require('path');
const readline = require('readline');
const { makePool, wrap } = require('../db/pool');
const { migrate } = require('../db/migrate');

const FILE = path.resolve(__dirname, '..', '..', '..', 'backup', 'hq-menu.json');

/** เรียงตามลำดับที่ใส่ได้ (แม่ก่อนลูก) · key = คอลัมน์ที่ใช้ทับของเดิม */
const TABLES = [
    ['hq_category', ['id']],
    ['hq_product', ['id']],
    ['hq_price', ['product_id', 'serve_type']],
    ['hq_modifier_group', ['id']],
    ['hq_modifier_option', ['id']],
    ['hq_modifier_rule', ['id']],
    ['hq_media', ['name']],
];

async function exportMenu(db, file) {
    const out = { kind: 'resflow-hq-menu', version: 1, at: new Date().toISOString(), tables: {} };
    for (const [t] of TABLES) {
        // แปลงเป็น json ที่ฐาน — เวลา ตัวเลข และรูป (bytea) กลับเข้าฐานได้ตรงตัว
        out.tables[t] = (await db.query(`SELECT to_jsonb(x) AS r FROM ${t} x`)).rows.map((r) => r.r);
    }
    if (!out.tables.hq_product.length) throw new Error('ยังไม่มีเมนูกลางให้ส่งออก');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(out));
    return out.tables;
}

async function importMenu(db, data) {
    await db.tx(async (c) => {
        // ราคาของสินค้าในไฟล์ใช้ตามไฟล์ทั้งชุด — แบบเสิร์ฟที่ไฟล์ไม่มี = ไม่ขาย
        await c.query('DELETE FROM hq_price WHERE product_id = ANY($1)', [data.tables.hq_product.map((p) => p.id)]);
        for (const [t, key] of TABLES) {
            const rows = data.tables[t] || [];
            if (!rows.length) continue;
            const cols = (await c.query(
                `SELECT column_name AS n FROM information_schema.columns
                  WHERE table_schema = current_schema() AND table_name = $1`, [t])).rows.map((r) => r.n)
                .filter((n) => n in rows[0]);
            const set = cols.filter((n) => !key.includes(n)).map((n) => `${n} = EXCLUDED.${n}`).join(', ');
            await c.query(
                `INSERT INTO ${t} (${cols.join(', ')})
                 SELECT ${cols.join(', ')} FROM jsonb_populate_recordset(NULL::${t}, $1::jsonb)
                 ON CONFLICT (${key.join(', ')}) DO ${set ? `UPDATE SET ${set}` : 'NOTHING'}`,
                [JSON.stringify(rows)]);
        }
    });
}

async function main() {
    const db = wrap(makePool());
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    const lines = rl[Symbol.asyncIterator]();   // ส่งคำตอบทาง pipe ได้ด้วย (ใช้ทดสอบ)
    const ask = async (q) => {
        process.stdout.write(q);
        const { value, done } = await lines.next();
        return done ? '' : String(value).trim();
    };
    try {
        await db.waitReady();
        await migrate(db, { quiet: true });
        const file = process.env.HQ_MENU_FILE || FILE;
        console.log(`\nไฟล์เมนูกลาง: ${file}\n  1  ส่งออกจากเครื่องนี้ลงไฟล์\n  2  นำเข้าจากไฟล์เข้าเครื่องนี้`);
        const what = await ask('เลือก (1 หรือ 2 · Enter = ยกเลิก) : ');
        if (what === '1') {
            const t = await exportMenu(db, file);
            console.log(`\nส่งออกแล้ว: ${t.hq_product.length} สินค้า ${t.hq_category.length} หมวด ${t.hq_modifier_group.length} กลุ่มตัวเลือก ${t.hq_media.length} รูป`);
            console.log('คัดลอกไฟล์นี้ไปวางที่โฟลเดอร์ backup ของเครื่องใหม่ แล้วเลือก "นำเข้า"');
        } else if (what === '2') {
            if (!fs.existsSync(file)) throw new Error('ไม่พบไฟล์ — คัดลอก hq-menu.json มาวางในโฟลเดอร์ backup ก่อน');
            const data = JSON.parse(fs.readFileSync(file, 'utf8'));
            if (data.kind !== 'resflow-hq-menu') throw new Error('ไฟล์นี้ไม่ใช่ไฟล์เมนูกลางของ ResFlow');
            const now = (await db.query('SELECT count(*)::int AS n FROM hq_product')).rows[0].n;
            console.log(`\nในไฟล์ ${data.tables.hq_product.length} สินค้า (ส่งออกเมื่อ ${new Date(data.at).toLocaleString('th-TH', { timeZone: 'Asia/Bangkok' })}) · เครื่องนี้มี ${now} สินค้า`);
            console.log('รายการที่รหัสตรงกันจะถูกทับ และสาขาที่จับคู่อยู่จะได้เมนูนี้');
            if (await ask('พิมพ์ YES เพื่อนำเข้า (อย่างอื่น = ยกเลิก) : ') !== 'YES') { console.log('ยกเลิก'); return; }
            await importMenu(db, data);
            console.log('\nนำเข้าเรียบร้อย — รีเฟรชหน้า HQ');
        } else {
            console.log('ยกเลิก');
        }
    } finally {
        rl.close();
        await db.pool.end();
    }
}

main().catch((err) => { console.error('ทำไม่สำเร็จ:', err.message); process.exitCode = 1; });
