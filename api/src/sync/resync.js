/**
 * ResFlow — ส่งสภาพปัจจุบันของทั้งฐานขึ้น HQ ใหม่ (resync)
 *
 * outbox มีเฉพาะสิ่งที่เปลี่ยนหลัง migration 004 — แถวที่มีมาก่อนนั้น และสาขาที่เพิ่งจับคู่
 * ต้องส่งของที่มีอยู่ขึ้นไปครั้งหนึ่ง: ใส่ทุกแถวของทุกตารางที่ซิงก์ลง outbox แล้วให้ worker ส่งตามปกติ
 * HQ รับเฉพาะ row_rev ที่ใหม่กว่า → ส่งซ้ำกี่รอบก็ไม่เสียหาย
 *
 * รายการตาราง กุญแจ และคอลัมน์ลับ อ่านจาก trigger rf_outbox ในฐานเอง (แหล่งความจริงเดียว)
 * → เพิ่มตารางใหม่ใน migration แล้วไม่ต้องมาแก้ไฟล์นี้ และไม่มีทางส่งคอลัมน์ลับหลุด
 */
'use strict';

/** อ่าน [{ table, keys[], secret[] }] จาก trigger ที่ติดไว้จริง */
async function syncedTables(c) {
    const r = await c.query(
        `SELECT cl.relname AS table, t.tgargs FROM pg_trigger t JOIN pg_class cl ON cl.oid = t.tgrelid
          WHERE t.tgname = 'rf_outbox' AND NOT t.tgisinternal ORDER BY cl.relname`);
    return r.rows.map((row) => {
        const args = Buffer.from(row.tgargs).toString('utf8').split('\u0000');
        return {
            table: row.table,
            keys: (args[0] || '').split(',').filter(Boolean),
            secret: (args[1] || '').split(',').filter(Boolean),
        };
    });
}

const IDENT = /^[a-z_][a-z0-9_]*$/;

/**
 * ใส่ทุกแถวลง outbox ในทรานแซกชันเดียว · คืนจำนวนแถวต่อตาราง
 * @param c   client ในทรานแซกชัน
 * @param br  branch_id ของฐานนี้ (สำหรับตารางลูกที่ไม่มี branch_id)
 */
async function resync(c, br) {
    const out = {};
    for (const t of await syncedTables(c)) {
        if (![t.table].concat(t.keys, t.secret).every((x) => IDENT.test(x))) continue;   // กันชื่อแปลก
        const keyExpr = t.keys.map((k) => `x.${k}::text`).join(`, `);
        const branchExpr = t.table === 'branch'
            ? 'COALESCE(x.id, $1::uuid)'                  // อ้าง $1 ทุกตาราง — พารามิเตอร์ต้องถูกใช้เสมอ
            : `COALESCE((to_jsonb(x) ->> 'branch_id')::uuid, $1::uuid)`;
        const strip = t.secret.length ? ` - ARRAY[${t.secret.map((s) => `'${s}'`).join(',')}]::text[]` : '';
        const r = await c.query(
            `INSERT INTO outbox (branch_id, entity, entity_id, op, payload, row_rev)
             SELECT ${branchExpr}, '${t.table}', concat_ws(':', ${keyExpr}), 'insert', to_jsonb(x)${strip}, x.row_rev
               FROM ${t.table} x`, [br]);
        out[t.table] = r.rowCount;
    }
    return out;
}

module.exports = { resync, syncedTables };

// npm run hq:resync — ส่งทั้งฐานขึ้น HQ ใหม่ (เช่นหลังกู้คืนฐาน หรือ HQ ล้างข้อมูล)
if (require.main === module) {
    const { tx, pool } = require('../db/pool');
    tx(async (c) => {
        const node = (await c.query('SELECT branch_id FROM rf_node')).rows[0];
        if (!node) throw new Error('ฐานนี้ยังไม่ผูกกับสาขา');
        return resync(c, node.branch_id);
    }).then((r) => {
        const n = Object.values(r).reduce((a, b) => a + b, 0);
        console.log(`ใส่ ${n} แถวลงคิวส่งขึ้น HQ แล้ว — เซิร์ฟเวอร์ที่รันอยู่จะทยอยส่งเอง`);
        return pool.end();
    }).catch((err) => { console.error(err.message); process.exit(1); });
}
