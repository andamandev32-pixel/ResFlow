/**
 * ปิดรอบ — ห้ามปิดทั้งที่ยังมีออเดอร์ไม่จบ (ROLLBACK ทิ้งทุกเทสต์)
 *   npm run test:int
 * รายการสถานะที่ค้างต้องตรงกับ closeShift (api/src/routes/admin.js) และ ClosingPage.pendingOrders
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const { loadEnv } = require('../../src/env');
loadEnv();
const { pool } = require('../../src/db/pool');
const { closeShift } = require('../../src/routes/admin');
const { unmatched } = require('../../src/payments');
const { saveTable, openTable } = require('../../src/routes/tables');

const STAFF = { actorKind: 'USER', actorUserId: 'U-3', deviceId: null, ip: null,
                user: { id: 'U-3', role: 'CASHIER', overrideLimit: 500 } };

async function inTx(fn) {
    const c = await pool.connect();
    try { await c.query('BEGIN'); return await fn(c); }
    finally { await c.query('ROLLBACK'); c.release(); }
}
const branchOf = async (c) => (await c.query('SELECT branch_id FROM rf_node')).rows[0].branch_id;

/** รอบที่เปิดอยู่ — ไม่มีก็สร้างในทรานแซกชัน (ถูกย้อนทิ้ง) */
async function openShiftId(c, br) {
    const s = (await c.query("SELECT id FROM shift WHERE branch_id = $1 AND status = 'OPEN' LIMIT 1", [br])).rows[0];
    if (s) return s.id;
    const id = 'SH-TEST-' + crypto.randomBytes(3).toString('hex');
    await c.query(
        `INSERT INTO shift (id, branch_id, business_date, opened_at, opened_by, opening_cash, status)
         VALUES ($1,$2,current_date,now(),'U-3',0,'OPEN')`, [id, br]);
    return id;
}

test.after(() => pool.end());

test('ปิดรอบทั้งที่มีโต๊ะเปิดอยู่ → 409 บอกจำนวนที่ค้าง · เคลียร์ครบแล้วปิดได้', async () => {
    await inTx(async (c) => {
        const br = await branchOf(c);
        const shiftId = await openShiftId(c, br);
        const { id: tableId } = await saveTable(c, br, null,
            { label: 'CL-' + crypto.randomBytes(2).toString('hex'), zone: 'ชั้น 1', seats: 4 }, STAFF);
        await openTable(c, br, tableId, { guests: 2 }, STAFF);

        await assert.rejects(
            closeShift(c, br, shiftId, { actualCash: 0, reopen: false }, STAFF),
            (e) => e.status === 409 && /ยังมีออเดอร์ที่ยังไม่จบ/.test(e.message) && /โต๊ะเปิดอยู่/.test(e.message));

        // ยังเป็น OPEN — ปฏิเสธแล้วต้องไม่แตะรอบ
        assert.equal((await c.query('SELECT status FROM shift WHERE id = $1', [shiftId])).rows[0].status, 'OPEN');

        // เคลียร์ทุกใบที่ค้าง (รวมของเก่าในฐานพัฒนา) แล้วต้องปิดได้
        await c.query(
            `UPDATE cf_order SET status = 'CANCELLED' WHERE branch_id = $1 AND status IN
             ('DRAFT','ORDER_CONFIRMED','WAITING_CASH','WAITING_PAYMENT','PAYMENT_TIMEOUT','PAYMENT_REVIEW','PAYMENT_FAILED',
              'PAID','SENT_TO_KITCHEN','PREPARING','READY','SERVED','OPEN_TAB','BILL_REQUESTED')`, [br]);
        // เงินเข้าแต่จับคู่บิลไม่ได้ — ไม่รับทราบปิดไม่ได้ · รับทราบครบแล้วปิดได้ (รายการยังค้างให้ผู้จัดการจัดการ)
        const chargeId = 'CG-TEST-' + crypto.randomBytes(4).toString('hex');
        await c.query(
            `INSERT INTO payment_charge (id, branch_id, order_id, provider, channel, amount, status, idempotency_key, expires_at, settled_at, review_at, review_reason)
             SELECT $1, $2, id, 'BEAM', 'QR', 59, 'SUCCEEDED', $1, now(), now(), now(), 'ORDER_CANCELLED' FROM cf_order WHERE branch_id = $2 LIMIT 1`,
            [chargeId, br]);
        const held = await unmatched(c, br);
        for (const ackUnmatched of [undefined, held.map((x) => x.chargeId).filter((x) => x !== chargeId)]) {
            await assert.rejects(
                closeShift(c, br, shiftId, { actualCash: 0, reopen: false, ackUnmatched }, STAFF),
                (e) => e.status === 409 && /เงินเข้าที่ยังไม่ได้จัดการ/.test(e.message));
        }
        const out = await closeShift(c, br, shiftId,
            { actualCash: 0, reopen: false, ackUnmatched: held.map((x) => x.chargeId) }, STAFF);
        assert.equal(out.ok, true);
        assert.equal((await unmatched(c, br)).length, held.length);
        assert.equal((await c.query('SELECT status FROM shift WHERE id = $1', [shiftId])).rows[0].status, 'CLOSED');
    });
});
