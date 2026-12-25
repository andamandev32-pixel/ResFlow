/**
 * เงินต้องไม่หายและไม่ถูกนับผิด — ทดสอบกับ PostgreSQL จริง + ตัวจำลอง Beam
 * (commit จริงเหมือนชุด payments · ออเดอร์ที่สร้างเป็นข้อมูลทดสอบในฐานพัฒนา)
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const { loadEnv } = require('../../src/env');
loadEnv();
const { pool, tx } = require('../../src/db/pool');
const { createFakeBeam } = require('../fake-beam');
const { createOrder, transition } = require('../../src/routes/orders');
const { saveTable, openTable, addRound } = require('../../src/routes/tables');
const { summarize, cashControl, topProducts } = require('../../src/routes/reports');
const P = require('../../src/payments');
const { startPaymentPoller } = require('../../src/payments/poller');
const openShift = require('./_open-shift');

const KIOSK = { actorKind: 'KIOSK', actorUserId: null, deviceId: 'KIOSK-01', ip: null, user: null,
                device: { id: 'KIOSK-01', kind: 'KIOSK' } };
const STAFF = { actorKind: 'USER', actorUserId: 'U-2', deviceId: null, ip: null,
                user: { id: 'U-2', role: 'MANAGER', overrideLimit: null } };
const D = { tx, pool };
const uuid = () => crypto.randomUUID();
const SUKI = [{ optionId: 'MO-ST-SOUP' }, { optionId: 'MO-ND-GLASS' }, { optionId: 'MO-SC-MILD' }];
const CART = [{ productId: 'P-SK1', serveType: 'STD', qty: 2, mods: SUKI }];

let fake, port, br, endShift;
const ctl = (path, body) => fetch(`http://127.0.0.1:${port}/__control/${path}`,
    { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body || {}) });
const one = async (sql, params) => (await pool.query(sql, params)).rows[0];
const statusOf = async (id) => (await one('SELECT status FROM cf_order WHERE id = $1', [id])).status;
const openShiftId = async () => (await one("SELECT id FROM shift WHERE branch_id = $1 AND status = 'OPEN'", [br])).id;

test.before(async () => {
    fake = createFakeBeam();
    port = await fake.listen(0);
    process.env.RF_BEAM_BASE_URL = `http://127.0.0.1:${port}`;
    process.env.RF_BEAM_MERCHANT_ID = 'test-merchant';
    process.env.RF_BEAM_API_KEY = 'test-key';
    br = (await one('SELECT branch_id FROM rf_node')).branch_id;
    endShift = await openShift(pool);
    await pool.query(`INSERT INTO app_setting (branch_id, key, layer, value) VALUES ($1,'payBeamQr','BRANCH','true')
                      ON CONFLICT (branch_id, key, layer) DO UPDATE SET value = 'true'`, [br]);
});
test.after(async () => {
    await pool.query("DELETE FROM app_setting WHERE branch_id = $1 AND layer = 'BRANCH' AND key = 'payBeamQr'", [br]);
    await fake.close();
    await endShift();
    await pool.end();
});

const order = (submitAs) => tx((c) => createOrder(c, br,
    { clientUuid: uuid(), paymentMethod: submitAs === 'WAITING_CASH' ? 'CASH' : 'QR', submitAs, cart: CART }, KIOSK));
async function charged() {
    const o = await order('WAITING_PAYMENT');
    const ch = await P.startCharge(br, { ...D, ctx: KIOSK, orderId: o.orderId, channel: 'QR', deviceId: 'KIOSK-01' });
    const ref = (await one('SELECT provider_ref FROM payment_charge WHERE id = $1', [ch.chargeId])).provider_ref;
    return { ...o, chargeId: ch.chargeId, ref };
}
const pay = (ref) => ctl('charges/' + ref, { status: 'SUCCEEDED' });
const go = (id, to, opts, ctx) => tx((c) => transition(c, br, id, to, opts || {}, ctx || STAFF));
const tick = () => startPaymentPoller(D, () => br, { intervalMs: 3600000 }).tick();
const review = async (orderId) => (await P.unmatched(pool, br)).find((x) => x.orderId === orderId);

test('จ่ายหลังลูกค้ากดยกเลิก QR (บิลยังรอชำระ) → poller ปิดบิลให้ เงินไม่หาย', async () => {
    const o = await charged();
    await P.cancelCharge(br, o.chargeId, D);
    await pay(o.ref);
    await pool.query('UPDATE payment_charge SET last_polled_at = NULL WHERE id = $1', [o.chargeId]);
    for (let i = 0; i < 40 && (await statusOf(o.orderId)) !== 'SENT_TO_KITCHEN'; i++) await tick();
    assert.equal(await statusOf(o.orderId), 'SENT_TO_KITCHEN');
});

test('จ่ายหลังหมดเวลา → ยังรับเงินเข้าบิลได้', async () => {
    const o = await charged();
    await pool.query("UPDATE payment_charge SET expires_at = now() - interval '2 minutes' WHERE id = $1", [o.chargeId]);
    assert.equal(await P.pollCharge(br, o.chargeId, D), 'EXPIRED');
    await pay(o.ref);
    assert.equal(await P.pollCharge(br, o.chargeId, D), 'SUCCEEDED');
    assert.equal(await statusOf(o.orderId), 'SENT_TO_KITCHEN');
});

test('รับเงินสดแล้วลูกค้าจ่าย QR ด้วย → ขึ้นรายการรอจัดการ ไม่เงียบ · บิลที่ค้างไม่ทำให้ตัวอื่นหยุด', async () => {
    const stuck = await charged();
    await go(stuck.orderId, 'CANCELLED', { reason: 'ทดสอบ' });
    await pay(stuck.ref);
    const cash = await charged();
    await go(cash.orderId, 'PAID', { method: 'CASH', received: 200 });
    await pay(cash.ref);
    const good = await charged();
    await pay(good.ref);

    await tick();
    assert.equal(await statusOf(good.orderId), 'SENT_TO_KITCHEN');
    assert.equal(await statusOf(stuck.orderId), 'CANCELLED');
    assert.equal((await review(stuck.orderId)).reason, 'ORDER_CANCELLED');
    assert.equal((await review(cash.orderId)).reason, 'ORDER_SENT_TO_KITCHEN');

    const r = await review(cash.orderId);
    await assert.rejects(tx((c) => P.resolveUnmatched(c, br, r.chargeId, '', STAFF)), (e) => e.status === 400);
    await tx((c) => P.resolveUnmatched(c, br, r.chargeId, 'คืนเงินแล้ว', STAFF));
    assert.equal(await review(cash.orderId), undefined);
});

test('ยกเลิกบิล (VOIDED) ที่จ่ายผ่าน Beam → payment เป็น REFUNDED', async () => {
    const o = await charged();
    await pay(o.ref);
    await P.pollCharge(br, o.chargeId, D);
    await go(o.orderId, 'VOIDED', { reason: 'ทดสอบ' });
    assert.equal((await one('SELECT status FROM payment WHERE order_id = $1', [o.orderId])).status, 'REFUNDED');
    // การเรียก Beam อยู่ใน route — ครอบด้วยฟังก์ชันเดียวกับ REFUNDED
    const before = fake.state.refunds.size;
    await tx((c) => P.refundIfBeam(c, br, o.orderId, 'ทดสอบ'));
    assert.equal(fake.state.refunds.size, before + 1);
});

test('พนักงานเสิร์ฟยกเลิกบิลที่จ่ายแล้วไม่ได้ · เงินสดน้อยกว่ายอดรับไม่ได้ · จำนวนผิดรับไม่ได้', async () => {
    const o = await order('WAITING_CASH');
    await assert.rejects(go(o.orderId, 'PAID', { method: 'CASH', received: 1 }), (e) => e.status === 400);
    assert.equal(await statusOf(o.orderId), 'WAITING_CASH');
    await go(o.orderId, 'PAID', { method: 'CASH', received: 500 });
    const waiter = { ...STAFF, user: { id: 'U-2', role: 'WAITER' } };
    await assert.rejects(go(o.orderId, 'VOIDED', { reason: 'x' }, waiter), (e) => e.status === 403);
    for (const qty of [0, -5, 1000, 2000000000, 1.5, 'abc']) {
        await assert.rejects(tx((c) => createOrder(c, br, { clientUuid: uuid(), cart: [{ ...CART[0], qty }] }, KIOSK)),
            (e) => e.status === 400, 'qty ' + qty);
    }
});

test('ส่ง clientUuid เดียวกันพร้อมกัน → ได้บิลเดียว ไม่มีคำขอไหนพัง', async () => {
    const body = { clientUuid: uuid(), submitAs: 'WAITING_CASH', cart: CART };
    const all = await Promise.all(Array.from({ length: 6 }, () => tx((c) => createOrder(c, br, body, STAFF))));
    assert.equal(new Set(all.map((x) => x.orderId)).size, 1);
    assert.equal(all.filter((x) => x.duplicate).length, 5);
});

test('คืนเงินบิลของรอบที่ปิดแล้ว → ยอดรอบเก่าไม่ขยับ เงินหักจากรอบที่คืน', async () => {
    const o = await order('WAITING_CASH');
    await go(o.orderId, 'PAID', { method: 'CASH', received: 500 });
    await go(o.orderId, 'READY');
    const oldShift = await openShiftId();
    const before = await summarize(pool, br, { shiftId: oldShift });
    const topBefore = await topProducts(pool, br, { shiftId: oldShift }, 100);
    // ปิดรอบตรง ๆ (ไม่ผ่านตรวจบิลค้างของชุดทดสอบอื่น) แล้วเปิดรอบใหม่
    await pool.query("UPDATE shift SET status = 'CLOSED', closed_at = now() WHERE id = $1", [oldShift]);
    await assert.rejects(go(o.orderId, 'REFUNDED', { reason: 'x' }), (e) => e.status === 409);   // ไม่มีรอบ = ไม่มีลิ้นชัก
    const next = 'T-' + crypto.randomBytes(4).toString('hex');
    await pool.query("INSERT INTO shift (id, branch_id, business_date, opened_at, status, opening_cash) VALUES ($1,$2,current_date,now(),'OPEN',1000)", [next, br]);
    try {
        const at = await cashControl(pool, br, next);
        await go(o.orderId, 'REFUNDED', { reason: 'ลูกค้าขอคืน' });
        const old = await summarize(pool, br, { shiftId: oldShift });
        assert.equal(old.sales, before.sales);
        assert.equal(old.cash, before.cash);
        assert.equal(old.refundedCount, before.refundedCount);
        assert.deepEqual(await topProducts(pool, br, { shiftId: oldShift }, 100), topBefore);
        const now = await cashControl(pool, br, next);
        assert.equal(now.cashRefunds, 118);
        assert.equal(now.expected, at.expected - 118);
        assert.equal((await summarize(pool, br, { shiftId: next })).refundedCount, 1);
    } finally {
        // คืนรอบเดิม
        await pool.query('UPDATE cf_order SET refund_shift_id = NULL WHERE refund_shift_id = $1', [next]);
        await pool.query('DELETE FROM shift WHERE id = $1', [next]);
        await pool.query("UPDATE shift SET status = 'OPEN', closed_at = NULL WHERE id = $1", [oldShift]);
    }
});

test('รับออเดอร์ระหว่างกำลังปิดรอบ → รอแล้วไปอยู่รอบใหม่ ไม่หลุดเข้ารอบที่ปิด', async () => {
    const oldShift = await openShiftId();
    const next = 'T-' + crypto.randomBytes(4).toString('hex');
    const closer = await pool.connect();
    let made;
    try {
        await closer.query('BEGIN');
        await closer.query('SELECT * FROM shift WHERE id = $1 FOR UPDATE', [oldShift]);
        const creating = order('WAITING_CASH');
        await new Promise((r) => setTimeout(r, 300));
        await closer.query("UPDATE shift SET status = 'CLOSED', closed_at = now() WHERE id = $1", [oldShift]);
        await closer.query("INSERT INTO shift (id, branch_id, business_date, opened_at, status, opening_cash) VALUES ($1,$2,current_date,now(),'OPEN',0)", [next, br]);
        await closer.query('COMMIT');
        made = await creating;
        assert.equal((await one('SELECT shift_id FROM cf_order WHERE id = $1', [made.orderId])).shift_id, next);
    } finally {
        closer.release();
        await pool.query('UPDATE cf_order SET shift_id = $2 WHERE shift_id = $1', [next, oldShift]);
        await pool.query('DELETE FROM shift WHERE id = $1', [next]);
        await pool.query("UPDATE shift SET status = 'OPEN', closed_at = NULL WHERE id = $1", [oldShift]);
    }
});

test('ยกเลิกรายการแล้วส่วนลดจะกินทั้งบิล → ไม่ยอม ต้องเอาส่วนลดออกก่อน', async () => {
    const bill = require('../../src/routes/rf-bill');
    const tableId = (await tx((c) => saveTable(c, br, null, { label: 'M' + crypto.randomBytes(2).toString('hex') }, STAFF))).id;
    const tab = await tx((c) => openTable(c, br, tableId, {}, STAFF));
    for (const qty of [1, 1]) {
        await tx((c) => addRound(c, br, tab.orderId, { clientUuid: uuid(), cart: [{ ...CART[0], qty }] }, STAFF, 'STAFF'));
    }
    await tx((c) => bill.setDiscount(c, br, tab.orderId, { type: 'AMOUNT', value: 100, reason: 'ทดสอบ' }, STAFF));
    const item = await one("SELECT id FROM order_item WHERE order_id = $1 LIMIT 1", [tab.orderId]);
    await assert.rejects(tx((c) => bill.voidItem(c, br, tab.orderId, item.id, { reason: 'x' }, STAFF)), (e) => e.status === 409);
    await tx((c) => bill.setDiscount(c, br, tab.orderId, { type: 'AMOUNT', value: 0 }, STAFF));
    await tx((c) => bill.voidItem(c, br, tab.orderId, item.id, { reason: 'x' }, STAFF));
    await go(tab.orderId, 'VOIDED', { reason: 'จบทดสอบ' });
});

test('คืนเงินข้ามวัน → ยอดวันที่ขายไม่ขยับ หักในวันที่คืน', async () => {
    const o = await order('WAITING_CASH');
    await go(o.orderId, 'PAID', { method: 'CASH', received: 500 });
    await go(o.orderId, 'READY');
    const { today, yesterday } = await one(
        `SELECT to_char((now() AT TIME ZONE 'Asia/Bangkok') - interval '4 hours', 'YYYY-MM-DD') AS today,
                to_char((now() AT TIME ZONE 'Asia/Bangkok') - interval '28 hours', 'YYYY-MM-DD') AS yesterday`);
    await pool.query('UPDATE cf_order SET business_date = $2 WHERE id = $1', [o.orderId, yesterday]);
    const day = (d) => summarize(pool, br, { dayFrom: d, dayTo: d });
    const y0 = await day(yesterday);
    const t0 = await day(today);

    await go(o.orderId, 'REFUNDED', { reason: 'คืนวันถัดมา' });
    const y1 = await day(yesterday);
    const t1 = await day(today);
    assert.equal(y1.sales, y0.sales);
    assert.equal(y1.orderCount, y0.orderCount);
    assert.equal(y1.refundedCount, y0.refundedCount);
    assert.equal(t1.sales, t0.sales - 118);
    assert.equal(t1.cash, t0.cash - 118);
    assert.equal(t1.refundedCount, t0.refundedCount + 1);
    assert.equal((await one('SELECT count(*)::int AS n FROM order_item WHERE order_id = $1 AND void_with_bill', [o.orderId])).n, 1);
});
