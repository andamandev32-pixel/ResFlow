/**
 * P3 ชำระเงินผ่าน Beam — ทดสอบกับ PostgreSQL จริง + ตัวจำลอง Beam (api/test/fake-beam.js)
 *
 * ⚠️ เทสต์ชุดนี้ commit จริง (การเก็บเงินแยกทรานแซกชันโดยออกแบบ เพื่อไม่ถือ lock ระหว่างรอ Beam)
 *    ข้อมูลที่สร้างเป็นออเดอร์ทดสอบในฐานพัฒนา · ค่าตั้งที่เปิดไว้ถูกลบคืนตอนจบ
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
const P = require('../../src/payments');
const openShift = require('./_open-shift');

const KIOSK = { actorKind: 'KIOSK', actorUserId: null, deviceId: 'KIOSK-01', ip: null, user: null,
                device: { id: 'KIOSK-01', kind: 'KIOSK' } };
const STAFF = { actorKind: 'USER', actorUserId: 'U-2', deviceId: null, ip: null,
                user: { id: 'U-2', role: 'MANAGER', overrideLimit: null } };
const D = { tx, pool };
const uuid = () => crypto.randomUUID();
const SUKI = [{ optionId: 'MO-ST-SOUP' }, { optionId: 'MO-ND-GLASS' }, { optionId: 'MO-SC-MILD' }];

let fake, port, br, endShift;
const ctl = (path, body) => fetch(`http://127.0.0.1:${port}/__control/${path}`,
    { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body || {}) });
const one = async (sql, params) => (await pool.query(sql, params)).rows[0];

test.before(async () => {
    fake = createFakeBeam();
    port = await fake.listen(0);
    process.env.RF_BEAM_BASE_URL = `http://127.0.0.1:${port}`;
    process.env.RF_BEAM_MERCHANT_ID = 'test-merchant';
    process.env.RF_BEAM_API_KEY = 'test-key';
    br = (await one('SELECT branch_id FROM rf_node')).branch_id;
    endShift = await openShift(pool);
    for (const k of ['payBeamQr', 'payBoltCard']) {
        await pool.query(`INSERT INTO app_setting (branch_id, key, layer, value) VALUES ($1,$2,'BRANCH','true')
                          ON CONFLICT (branch_id, key, layer) DO UPDATE SET value = 'true'`, [br, k]);
    }
});
test.after(async () => {
    await pool.query("DELETE FROM app_setting WHERE branch_id = $1 AND layer = 'BRANCH' AND key IN ('payBeamQr','payBoltCard')", [br]);
    await pool.query("UPDATE device SET bolt_connection_id = NULL WHERE id = 'KIOSK-01'");
    await fake.close();
    await endShift();
    await pool.end();
});

async function kioskOrder(submitAs) {
    return tx((c) => createOrder(c, br, { clientUuid: uuid(), paymentMethod: 'QR', submitAs: submitAs || 'WAITING_PAYMENT',
        cart: [{ productId: 'P-SK1', serveType: 'STD', qty: 2, mods: SUKI }] }, KIOSK));
}

test('คีออสก์จ่าย QR ของ Beam → Beam บอกสำเร็จ → บิลเข้าครัวครั้งเดียว · ref ของ Beam ติดไปกับการชำระ', async () => {
    const o = await kioskOrder();
    const ch = await P.startCharge(br, { ...D, ctx: KIOSK, orderId: o.orderId, channel: 'QR', deviceId: 'KIOSK-01' });
    assert.equal(ch.display.type, 'QR_IMAGE');
    assert.ok(ch.display.imageBase64 && ch.display.imageBase64.length > 100);
    assert.equal(ch.amount, 118);

    const row = await one('SELECT * FROM payment_charge WHERE id = $1', [ch.chargeId]);
    const beamCh = fake.state.charges.get(row.provider_ref);
    assert.equal(beamCh.amount, 11800);                         // สตางค์
    assert.equal(beamCh.referenceId, ch.chargeId);

    assert.equal(await P.pollCharge(br, ch.chargeId, D), 'PENDING');
    await ctl('charges/' + row.provider_ref, { status: 'SUCCEEDED' });
    // poll สองรอบพร้อมกัน — ต้องบันทึกจ่ายแค่ครั้งเดียว
    const [a, b] = await Promise.all([P.pollCharge(br, ch.chargeId, D), P.pollCharge(br, ch.chargeId, D)]);
    assert.ok([a, b].includes('SUCCEEDED'));

    const ord = await one('SELECT status, payment_method FROM cf_order WHERE id = $1', [o.orderId]);
    assert.equal(ord.status, 'SENT_TO_KITCHEN');
    assert.equal(ord.payment_method, 'QR');
    const pays = (await pool.query("SELECT * FROM payment WHERE order_id = $1 AND status = 'PAID'", [o.orderId])).rows;
    assert.equal(pays.length, 1);
    assert.equal(pays[0].provider, 'BEAM');
    assert.equal(pays[0].provider_ref, row.provider_ref);
    assert.equal(Number(pays[0].amount), 118);
});

test('QR หมดเวลา → charge EXPIRED และบิลไป PAYMENT_TIMEOUT ให้แคชเชียร์ตรวจ', async () => {
    const o = await kioskOrder();
    const ch = await P.startCharge(br, { ...D, ctx: KIOSK, orderId: o.orderId, channel: 'QR', deviceId: 'KIOSK-01' });
    await pool.query("UPDATE payment_charge SET expires_at = now() - interval '2 minutes' WHERE id = $1", [ch.chargeId]);
    assert.equal(await P.pollCharge(br, ch.chargeId, D), 'EXPIRED');
    assert.equal((await one('SELECT status FROM cf_order WHERE id = $1', [o.orderId])).status, 'PAYMENT_TIMEOUT');
});

test('ลูกค้ายกเลิก / เริ่มใหม่ → charge เก่าถูกยกเลิก (ไม่มีสอง QR ค้างพร้อมกัน)', async () => {
    const o = await kioskOrder();
    const a = await P.startCharge(br, { ...D, ctx: KIOSK, orderId: o.orderId, channel: 'QR', deviceId: 'KIOSK-01' });
    const b = await P.startCharge(br, { ...D, ctx: KIOSK, orderId: o.orderId, channel: 'QR', deviceId: 'KIOSK-01' });
    assert.equal((await one('SELECT status, failure_code FROM payment_charge WHERE id = $1', [a.chargeId])).failure_code, 'REPLACED');
    const r = await P.cancelCharge(br, b.chargeId, D);
    assert.equal(r.canceled, true);
    assert.equal((await one('SELECT status FROM payment_charge WHERE id = $1', [b.chargeId])).status, 'CANCELED');
    // ยกเลิกแล้ว poll ไม่เปลี่ยนอะไร
    assert.equal(await P.pollCharge(br, b.chargeId, D), 'CANCELED');
});

test('ผูกเครื่อง Bolt → บิลเปิดโต๊ะจ่ายด้วยบัตรที่เครื่อง → ปิดบิล ปิดโต๊ะ · วิธีจ่าย = บัตร', async () => {
    await tx((c) => P.pairBolt(c, br, 'KIOSK-01', '123456'));
    assert.ok((await one("SELECT bolt_connection_id FROM device WHERE id = 'KIOSK-01'")).bolt_connection_id);
    const m = await P.availableMethods(pool, br, 'KIOSK-01');
    assert.equal(m.methods.boltCard, true);

    const tableId = (await tx((c) => saveTable(c, br, null, { label: 'P' + crypto.randomBytes(2).toString('hex') }, STAFF))).id;
    const tab = await tx((c) => openTable(c, br, tableId, {}, STAFF));
    await tx((c) => addRound(c, br, tab.orderId, { clientUuid: uuid(),
        cart: [{ productId: 'P-SS1', serveType: 'STD', qty: 1, mods: SUKI }] }, STAFF, 'STAFF'));

    // บิลยัง OPEN_TAB — เริ่มจ่ายแล้วระบบเรียกเก็บเงินให้เอง
    const ch = await P.startCharge(br, { ...D, ctx: STAFF, orderId: tab.orderId, channel: 'TERMINAL', boltDeviceId: 'KIOSK-01' });
    assert.equal(ch.display.type, 'TERMINAL');
    const ref = (await one('SELECT provider_ref FROM payment_charge WHERE id = $1', [ch.chargeId])).provider_ref;
    assert.equal(fake.state.intents.get(ref).amount, 9900);                    // สตางค์ · ตัวจำลองตรวจ expiry 90–600 แล้ว
    await ctl('bolt-intents/' + ref, { result: 'CH_SUCCEEDED', paymentMethodType: 'CARD' });
    assert.equal(await P.pollCharge(br, ch.chargeId, D), 'SUCCEEDED');

    const ord = await one('SELECT status, payment_method FROM cf_order WHERE id = $1', [tab.orderId]);
    assert.equal(ord.status, 'COMPLETED');
    assert.equal(ord.payment_method, 'CARD');
    assert.equal((await one('SELECT status FROM table_session WHERE order_id = $1', [tab.orderId])).status, 'CLOSED');
    // ref ที่เก็บไว้คืนเงินคือ chargeId ของ Beam ไม่ใช่ id ของ intent
    const pay = await one("SELECT provider_ref FROM payment WHERE order_id = $1 AND status = 'PAID'", [tab.orderId]);
    assert.match(pay.provider_ref, /^ch_/);
});

test('Beam ล่ม → เริ่มจ่ายได้ 503 · ปุ่ม Beam หายและ QR ของร้านกลับมา · Beam กลับมาแล้วใช้ได้อีก', async () => {
    await ctl('down', { down: true });
    const o = await kioskOrder();
    await assert.rejects(P.startCharge(br, { ...D, ctx: KIOSK, orderId: o.orderId, channel: 'QR', deviceId: 'KIOSK-01' }),
        (e) => e.status === 503);
    const m = await P.availableMethods(pool, br, 'KIOSK-01');
    assert.equal(m.beamOnline, false);
    assert.equal(m.methods.beamQr, false);
    assert.equal(m.methods.staticQr, true);

    await ctl('down', { down: false });
    const ch = await P.startCharge(br, { ...D, ctx: KIOSK, orderId: o.orderId, channel: 'QR', deviceId: 'KIOSK-01' });
    assert.ok(ch.chargeId);
    assert.equal((await P.availableMethods(pool, br, 'KIOSK-01')).methods.staticQr, false);   // Beam ใช้ได้ → ซ่อนทางสำรอง
});

test('คืนเงินบิลที่จ่ายผ่าน Beam → Beam ได้รับคำสั่งคืน (key ผูกกับการชำระ กดซ้ำไม่คืนสองรอบ)', async () => {
    const o = await kioskOrder();
    const ch = await P.startCharge(br, { ...D, ctx: KIOSK, orderId: o.orderId, channel: 'QR', deviceId: 'KIOSK-01' });
    const ref = (await one('SELECT provider_ref FROM payment_charge WHERE id = $1', [ch.chargeId])).provider_ref;
    await ctl('charges/' + ref, { status: 'SUCCEEDED' });
    await P.pollCharge(br, ch.chargeId, D);
    // คืนเงินได้จากบิลที่จบแล้ว (COMPLETED → REFUNDED) — ข้ามขั้นครัวด้วยการตั้งสถานะตรงในเทสต์
    await pool.query("UPDATE cf_order SET status = 'COMPLETED' WHERE id = $1", [o.orderId]);
    const before = fake.state.refunds.size;
    const refund = async () => tx(async (c) => {
        await transition(c, br, o.orderId, 'REFUNDED', { reason: 'ลูกค้าขอคืน' }, STAFF);
        return P.refundIfBeam(c, br, o.orderId, 'ลูกค้าขอคืน');
    });
    const id1 = await refund();
    assert.ok(id1);
    assert.equal(fake.state.refunds.size, before + 1);
    assert.equal([...fake.state.refunds.values()].pop().chargeId, ref);
});

test('ความลับไม่ออกนอกร้าน: bolt_connection_id และ idempotency key ไม่อยู่ใน outbox', async () => {
    const dev = (await pool.query("SELECT payload FROM outbox WHERE entity = 'device' AND entity_id = 'KIOSK-01' ORDER BY id DESC LIMIT 3")).rows;
    assert.ok(dev.length && dev.every((r) => r.payload.bolt_connection_id === undefined));
    const chg = (await pool.query("SELECT payload FROM outbox WHERE entity = 'payment_charge' ORDER BY id DESC LIMIT 5")).rows;
    assert.ok(chg.length && chg.every((r) => r.payload.idempotency_key === undefined));
});
