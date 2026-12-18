/**
 * ResFlow HQ — ล้างข้อมูลในส่วนกลาง: บิล/ข้อมูลการขาย หรือลบสาขาทั้งสาขา
 *
 *   node src/tools/clear-data.js      (หรือ ops\resflow.bat › ตั้งค่าและซ่อมแซม › ล้างข้อมูลส่วนกลาง)
 *
 * ถามตามลำดับ: สาขา → ทำอะไร → เก็บย้อนหลังกี่วัน → สำรองก่อนไหม → พิมพ์ YES
 * ลบที่ HQ อย่างเดียว ไม่แตะฐานของสาขา — สาขาที่ยังเก็บบิลไว้แล้วส่งใหม่ (hq:resync / จับคู่ใหม่) ข้อมูลจะกลับมา
 * เมนูกลาง ผู้ใช้ HQ และค่าตั้งกลางไม่ถูกลบ (ลบสาขา = ราคาพิเศษและค่าตั้งเฉพาะสาขานั้นหายไปด้วย)
 */
'use strict';
const path = require('path');
const readline = require('readline');
const { spawnSync } = require('child_process');
const { makePool, wrap } = require('../db/pool');

const ROOT = path.resolve(__dirname, '..', '..', '..');

/** ตารางข้อมูลการขายใน mirror — ชุดเดียวกับที่ clear-transactions.js ฝั่งสาขาลบ */
const SALES = ['cf_order', 'order_item', 'order_item_modifier', 'order_station_status', 'order_round', 'table_session',
    'payment', 'payment_qr', 'payment_slip', 'payment_charge', 'shift', 'audit_log'];

/** เงื่อนไขเลือกแถวที่จะลบ · $1 = ตารางข้อมูลขาย · $2 = สาขา (null = ทุกสาขา) · $3 = วันแรกที่เก็บไว้ (null = ลบหมด)
 *  บิลดูจากวันขาย · ของที่ผูกกับบิลตามบิลนั้นไป · รอบขายดูจากวันขายของรอบ · log ที่ไม่ผูกบิลดูจากเวลา */
const WHERE = `
    WITH old_order AS (
        SELECT branch_id, entity_id AS id FROM mirror
         WHERE entity = 'cf_order' AND payload ->> 'business_date' < $3::text
    ), old_item AS (
        SELECT i.branch_id, i.entity_id AS id FROM mirror i
          JOIN old_order o ON o.branch_id = i.branch_id AND o.id = i.payload ->> 'order_id'
         WHERE i.entity = 'order_item'
    )
    SELECT m.branch_id, m.entity, m.entity_id FROM mirror m
     WHERE m.entity = ANY($1) AND ($2::uuid IS NULL OR m.branch_id = $2)
       AND ($3::text IS NULL
         OR (m.entity IN ('cf_order', 'shift') AND m.payload ->> 'business_date' < $3)
         OR (m.payload ->> 'order_id') IN (SELECT id FROM old_order o WHERE o.branch_id = m.branch_id)
         OR (m.entity = 'order_item_modifier'
             AND (m.payload ->> 'order_item_id') IN (SELECT id FROM old_item t WHERE t.branch_id = m.branch_id))
         OR (m.entity = 'audit_log' AND m.payload ->> 'order_id' IS NULL AND left(m.payload ->> 'ts', 10) < $3))`;

/** แป้นค้างภาษาไทย (เกษมณี) → ตัวอังกฤษปุ่มเดียวกัน */
const THAI_KEY = { 'ื': 'n', '์': 'N', 'ั': 'y', 'ํ': 'Y', 'ฎ': 'E', 'ฆ': 'S' };
const latin = (s) => s.replace(/[ื์ัํฎฆ]/g, (c) => THAI_KEY[c]);

/** ถามทั้งหมดก่อนลงมือ · คืน null = ยกเลิก */
async function askPlan(db) {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    const lines = rl[Symbol.asyncIterator]();   // อ่านทีละบรรทัด — ส่งคำตอบทาง pipe ได้ด้วย (ใช้ทดสอบ)
    const ask = async (q) => {
        process.stdout.write(q);
        const { value, done } = await lines.next();
        return done ? '' : latin(String(value).trim());
    };
    try {
        const branches = (await db.query(`
            SELECT b.id, b.code, b.name, b.branch_id,
                   count(m.entity_id)::int AS bills,
                   min(m.payload ->> 'business_date') AS first, max(m.payload ->> 'business_date') AS last
              FROM hq_branch b LEFT JOIN mirror m ON m.branch_id = b.branch_id AND m.entity = 'cf_order'
             GROUP BY b.id ORDER BY b.code`)).rows;
        if (!branches.length) { console.log('ยังไม่มีสาขาใน HQ'); return null; }

        console.log('\nสาขาใน HQ:');
        branches.forEach((b, i) => console.log(`  ${i + 1}  ${b.code.padEnd(10)} ${b.name}  —  ${b.bills} บิล`
            + (b.bills ? ` (${b.first} ถึง ${b.last})` : '')));
        console.log('  0  ทุกสาขา');
        const pick = await ask('\n1) เลือกสาขา (พิมพ์เลข · Enter = ยกเลิก) : ');
        if (!/^\d+$/.test(pick) || Number(pick) > branches.length) return null;
        const branch = Number(pick) === 0 ? null : branches[Number(pick) - 1];

        let remove = false;
        if (branch) {
            console.log('\n  1  ล้างบิลและข้อมูลการขาย (สาขายังอยู่)\n  2  ลบสาขานี้ออกจาก HQ ทั้งสาขา');
            const what = await ask('2) เลือก (1 หรือ 2 · Enter = ยกเลิก) : ');
            if (what !== '1' && what !== '2') return null;
            remove = what === '2';
        }

        let cutoff = null;
        if (!remove) {
            const keep = await ask('\n3) เก็บบิลย้อนหลังกี่วัน (นับรวมวันนี้ · Enter หรือ 0 = ลบทั้งหมด) : ');
            if (keep && !/^\d{1,4}$/.test(keep)) { console.log('ต้องเป็นตัวเลข'); return null; }
            if (Number(keep) > 0) {
                cutoff = (await db.query(`SELECT to_char(current_date - ($1::int - 1), 'YYYY-MM-DD') AS d`, [Number(keep)])).rows[0].d;
            }
        }

        const ids = branch ? [branch] : branches;
        if (remove && !branch.branch_id) {
            console.log('\nสาขานี้ยังไม่เคยจับคู่ — ไม่มีข้อมูล ลบเฉพาะรายชื่อสาขา');
        }
        const params = [SALES, branch ? branch.branch_id : null, cutoff];
        // สาขาที่ยังไม่เคยจับคู่มี branch_id ว่าง — ต้องไม่ถูกตีความเป็น "ทุกสาขา"
        const empty = branch && !branch.branch_id;
        const count = empty ? { bills: 0, n: 0 } : (await db.query(
            `SELECT count(*) FILTER (WHERE entity = 'cf_order')::int AS bills, count(*)::int AS n FROM (${WHERE}) x`, params)).rows[0];

        console.log('\nสรุป: ' + (remove ? `ลบสาขา ${branch.code} ทั้งสาขา` : `ล้างข้อมูลการขายของ${branch ? 'สาขา ' + branch.code : 'ทุกสาขา (' + ids.length + ')'}`)
            + (cutoff ? ` เฉพาะก่อนวันที่ ${cutoff}` : ''));
        console.log(`  บิล ${count.bills} ใบ · ข้อมูลการขายรวม ${count.n} แถว`);
        if (!remove && !count.n) { console.log('ไม่มีอะไรต้องลบ'); return null; }

        const backup = !/^n/i.test(await ask('\n4) สำรองข้อมูลก่อนลบไหม? [Y = สำรอง / n = ไม่สำรอง] : '));
        if (!backup) console.log('⚠ ไม่สำรอง — ลบแล้วย้อนกลับไม่ได้');
        if (await ask('5) พิมพ์ YES เพื่อเริ่มลบ (อย่างอื่น = ยกเลิก) : ') !== 'YES') return null;
        return { branch, remove, cutoff, backup, params, empty };
    } finally {
        rl.close();
    }
}

async function apply(db, plan) {
    const { branch, remove, cutoff, params, empty } = plan;
    return db.tx(async (c) => {
        let rows = 0;
        if (remove) {
            if (!empty) {
                for (const t of ['mirror', 'ingest_batch', 'relay_event']) {
                    const r = await c.query(`DELETE FROM ${t} WHERE branch_id = $1`, [branch.branch_id]);
                    if (t === 'mirror') rows = r.rowCount;
                }
            }
            await c.query('DELETE FROM hq_branch WHERE id = $1', [branch.id]);
            return rows;
        }
        if (empty) return 0;
        rows = (await c.query(`DELETE FROM mirror WHERE (branch_id, entity, entity_id) IN (${WHERE})`, params)).rowCount;
        // ล้างหมด: แจ้ง Beam ที่ค้างส่งของบิลเก่าไม่มีความหมายแล้ว
        if (!cutoff) await c.query('DELETE FROM relay_event WHERE $1::uuid IS NULL OR branch_id = $1', [params[1]]);
        return rows;
    });
}

async function main() {
    const db = wrap(makePool());
    try {
        await db.waitReady();
        const plan = await askPlan(db);
        if (!plan) { console.log('\nยกเลิก — ยังไม่ได้ลบอะไร'); return; }
        if (plan.backup) {
            console.log('\n[สำรอง] กำลังสำรองฐานข้อมูล…');
            const r = spawnSync(process.execPath, [path.join(ROOT, 'ops', 'backup.js'), '--reason=before-clear-hq'],
                { stdio: 'inherit', cwd: ROOT });
            if (r.status !== 0) {
                console.error('!! สำรองไม่สำเร็จ — ยังไม่ได้ลบอะไร');
                process.exitCode = 1;
                return;
            }
        }
        const rows = await apply(db, plan);
        console.log(`\nเรียบร้อย — ลบข้อมูล ${rows} แถว${plan.remove ? ' และรายชื่อสาขา' : ''} · รีเฟรชหน้า HQ`);
        if (!plan.remove) console.log('บิลในเครื่องสาขายังอยู่ ถ้าสาขาส่งใหม่ (hq:resync) จะกลับมาที่ HQ');
    } finally {
        await db.pool.end();
    }
}

main().catch((err) => { console.error('ล้างไม่สำเร็จ:', err.message); process.exitCode = 1; });
