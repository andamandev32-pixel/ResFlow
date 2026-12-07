/**
 * P4 คีออสก์เน็ตหลุดแล้วทำงานต่อ — ฝั่งเซิร์ฟเวอร์ที่คีออสก์พึ่ง
 *
 * คีออสก์เก็บออเดอร์ไว้แล้วส่งซ้ำด้วย clientUuid เดิมทุก 3 วินาทีจนกว่าจะติด
 * ครั้งก่อนอาจไปถึงแล้วแค่คำตอบหาย → ต้องได้บิลเดิม ไม่ใช่บิลที่สอง
 *
 * ⚠️ commit จริงในฐานพัฒนา (เหมือนชุดอื่น) — เป็นออเดอร์ทดสอบ
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const { loadEnv } = require('../../src/env');
loadEnv();
const { pool, tx } = require('../../src/db/pool');
const { createOrder } = require('../../src/routes/orders');
const openShift = require('./_open-shift');

const KIOSK = { actorKind: 'KIOSK', actorUserId: null, deviceId: 'KIOSK-01', ip: null, user: null,
                device: { id: 'KIOSK-01', kind: 'KIOSK' } };
const SUKI = [{ optionId: 'MO-ST-SOUP' }, { optionId: 'MO-ND-GLASS' }, { optionId: 'MO-SC-MILD' }];
let br, endShift;

test.before(async () => {
    br = (await pool.query('SELECT branch_id FROM rf_node')).rows[0].branch_id;
    endShift = await openShift(pool);
});
test.after(async () => { await endShift(); await pool.end(); });

const body = (clientUuid, submitAs) => ({
    clientUuid, paymentMethod: submitAs === 'WAITING_CASH' ? 'CASH' : 'QR', submitAs,
    cart: [{ productId: 'P-SK1', serveType: 'STD', qty: 1, mods: SUKI }],
});

test('ส่งซ้ำด้วย clientUuid เดิมหลายรอบ (เน็ตกลับมา) → บิลเดียว เลขเดิม สถานะไม่ถูกเลื่อนซ้ำ', async () => {
    for (const submitAs of ['WAITING_CASH', 'WAITING_PAYMENT']) {
        const u = crypto.randomUUID();
        const a = await tx((c) => createOrder(c, br, body(u, submitAs), KIOSK));
        const b = await tx((c) => createOrder(c, br, body(u, submitAs), KIOSK));
        const c3 = await tx((c) => createOrder(c, br, body(u, submitAs), KIOSK));
        assert.equal(b.orderId, a.orderId);
        assert.equal(c3.orderNo, a.orderNo);
        const rows = (await pool.query('SELECT status FROM cf_order WHERE branch_id = $1 AND client_uuid = $2', [br, u])).rows;
        assert.equal(rows.length, 1);
        assert.equal(rows[0].status, submitAs);
    }
});

test('รายการไม่ระบุแบบ (น้ำ/แห้ง/STD) → 400 อ่านรู้เรื่อง ไม่ใช่ 500 ตอนบันทึก', async () => {
    const bad = body(crypto.randomUUID(), 'WAITING_CASH');
    delete bad.cart[0].serveType;
    await assert.rejects(tx((c) => createOrder(c, br, bad, KIOSK)), (err) => err.status === 400);
});
