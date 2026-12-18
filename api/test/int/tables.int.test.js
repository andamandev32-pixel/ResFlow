/**
 * P2 เปิดโต๊ะ + สั่งหลายช่องทาง — ทดสอบกับ PostgreSQL จริง (ROLLBACK ทิ้งทุกเทสต์)
 *   npm run test:int
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const openShift = require('./_open-shift');
const { loadEnv } = require('../../src/env');
loadEnv();
const { pool } = require('../../src/db/pool');
const { createOrder, transition, setStationReady } = require('../../src/routes/orders');
const { saveTable, openTable, addRound, acceptRound, rejectRound, tabSummary, visitByToken } = require('../../src/routes/tables');

const STAFF = { actorKind: 'USER', actorUserId: 'U-3', deviceId: null, ip: null,
                user: { id: 'U-3', role: 'CASHIER', overrideLimit: 500 } };
const COOK  = { actorKind: 'USER', actorUserId: 'U-4', deviceId: null, ip: null,
                user: { id: 'U-4', role: 'KITCHEN', overrideLimit: 0 } };
const TABLET = { actorKind: 'KIOSK', actorUserId: null, deviceId: 'TAB-A1', ip: null, user: null };
const QR     = { actorKind: 'KIOSK', actorUserId: null, deviceId: 'QR:T', ip: null, user: null };

const uuid = () => crypto.randomUUID();
const SUKI = (style, noodle, sauce) => [{ optionId: 'MO-ST-' + style }, { optionId: 'MO-ND-' + noodle }, { optionId: 'MO-SC-' + sauce }];

async function inTx(fn) {
    const c = await pool.connect();
    try { await c.query('BEGIN'); await openShift(c); return await fn(c); }
    finally { await c.query('ROLLBACK'); c.release(); }
}
const branchOf = async (c) => (await c.query('SELECT branch_id FROM rf_node')).rows[0].branch_id;
async function newTable(c, br, label) {
    // ต่อท้ายให้ไม่ชนกับโต๊ะที่มีอยู่จริงในฐานพัฒนา
    label = label + '-' + crypto.randomBytes(2).toString('hex');
    const { id } = await saveTable(c, br, null, { label, zone: 'ชั้น 1', seats: 4 }, STAFF);
    return id;
}

test.after(() => pool.end());

test('เปิดโต๊ะ → 3 ช่องทางสั่งคนละรอบ → ครัวรายรอบ → เรียกเก็บเงิน → จ่ายเงินสด → ปิดบิลและปิดโต๊ะ', async () => {
    await inTx(async (c) => {
        const br = await branchOf(c);
        const tableId = await newTable(c, br, 'A1');

        const tab = await openTable(c, br, tableId, { guests: 3 }, STAFF, { origin: 'http://lan:8080' });
        assert.match(tab.orderId, /^O-MAIN-/);
        const token = (await c.query('SELECT qr_token FROM table_session WHERE order_id = $1', [tab.orderId])).rows[0].qr_token;
        assert.ok(token && token.length >= 12);
        await assert.rejects(openTable(c, br, tableId, {}, STAFF), (e) => e.status === 409);   // เปิดซ้ำไม่ได้

        const r1 = await addRound(c, br, tab.orderId, { clientUuid: uuid(),
            cart: [{ productId: 'P-SK1', serveType: 'STD', qty: 2, mods: SUKI('SOUP', 'GLASS', 'MILD') }] }, TABLET, 'TABLE_TABLET');
        const r2 = await addRound(c, br, tab.orderId, { clientUuid: uuid(), expectTotal: 35,
            cart: [{ productId: 'P-DR1', serveType: 'ICED', qty: 1, mods: [{ optionId: 'MO-S50' }, { optionId: 'MO-I-N' }] }] }, QR, 'TABLE_QR');
        const r3 = await addRound(c, br, tab.orderId, { clientUuid: uuid(),
            cart: [{ productId: 'P-SS3', serveType: 'STD', qty: 1, mods: SUKI('DRY', 'EGG', 'HOT') },
                   { productId: 'P-DS1', serveType: 'STD', qty: 1, mods: [] }] }, STAFF, 'STAFF');
        assert.deepEqual([r1.roundNo, r2.roundNo, r3.roundNo], [1, 2, 3]);

        const o = (await c.query('SELECT * FROM cf_order WHERE id = $1', [tab.orderId])).rows[0];
        assert.equal(o.status, 'OPEN_TAB');                       // สั่งเพิ่มไม่เปลี่ยนสถานะบิล
        assert.equal(Number(o.total), 59 * 2 + 35 + 119 + 39);

        // แต่ละรอบมีสถานะครัวของตัวเอง และมีสลิปครัวต่อรอบต่อสถานี
        const oss = (await c.query(
            'SELECT round_no, station, status FROM order_station_status WHERE order_id = $1 ORDER BY round_no, station',
            [tab.orderId])).rows.map((r) => `${r.round_no}:${r.station}:${r.status}`);
        assert.deepEqual(oss, ['1:KITCHEN:QUEUED', '2:BAR:QUEUED', '3:DESSERT:QUEUED', '3:KITCHEN:QUEUED']);
        const slips = Number((await c.query(
            "SELECT count(*)::int AS n FROM print_job WHERE order_id = $1 AND doc_type = 'KITCHEN_SLIP'", [tab.orderId])).rows[0].n);
        assert.equal(slips, 4);

        // ครัวกดพร้อมโดยไม่ระบุรอบ = รอบเก่าสุดของสถานีนั้น · บิลยังเปิดอยู่
        const ready = await setStationReady(c, br, tab.orderId, 'KITCHEN', COOK);
        assert.equal(ready.round, 1);
        assert.equal(ready.orderStatus, 'OPEN_TAB');

        // เรียกเก็บเงินแล้วสั่งเพิ่มไม่ได้ · ครัวยังทำต่อได้
        await transition(c, br, tab.orderId, 'BILL_REQUESTED', {}, STAFF);
        await assert.rejects(addRound(c, br, tab.orderId, { clientUuid: uuid(),
            cart: [{ productId: 'P-SD1', serveType: 'STD', qty: 1, mods: [] }] }, STAFF, 'STAFF'),
            (e) => e.status === 409 && /เรียกเก็บเงินแล้ว/.test(e.message));
        await setStationReady(c, br, tab.orderId, 'KITCHEN', COOK, 3);

        await transition(c, br, tab.orderId, 'WAITING_CASH', {}, STAFF);
        const paid = await transition(c, br, tab.orderId, 'PAID', { received: 500 }, STAFF);
        assert.equal(paid.status, 'COMPLETED');

        const after = (await c.query('SELECT status, payment_method FROM cf_order WHERE id = $1', [tab.orderId])).rows[0];
        assert.equal(after.status, 'COMPLETED');
        assert.equal(after.payment_method, 'CASH');
        const sess = (await c.query('SELECT status FROM table_session WHERE order_id = $1', [tab.orderId])).rows[0];
        assert.equal(sess.status, 'CLOSED');
        // ใบ QR ของการเข้าร้านครั้งนี้ใช้ไม่ได้แล้ว
        await assert.rejects(visitByToken(c, br, token), (e) => e.status === 404 && /ใช้ไม่ได้แล้ว/.test(e.message));
        const pay = (await c.query("SELECT amount, change_amount FROM payment WHERE order_id = $1 AND status = 'PAID'", [tab.orderId])).rows[0];
        assert.equal(Number(pay.amount), 311);
        assert.equal(Number(pay.change_amount), 189);

        // โต๊ะว่างแล้ว เปิดใหม่ได้ — การเข้าร้านครั้งใหม่ได้ใบ QR ใบใหม่
        const again = await openTable(c, br, tableId, {}, STAFF);
        assert.notEqual(again.orderId, tab.orderId);
        const token2 = (await c.query('SELECT qr_token FROM table_session WHERE order_id = $1', [again.orderId])).rows[0].qr_token;
        assert.notEqual(token2, token);
    });
});

test('ส่งรอบเดิมซ้ำด้วย clientUuid เดิม → ได้รอบเดิม ไม่เกิดรอบใหม่ ยอดไม่บวกซ้ำ', async () => {
    await inTx(async (c) => {
        const br = await branchOf(c);
        const tab = await openTable(c, br, await newTable(c, br, 'B2'), {}, STAFF);
        const body = { clientUuid: uuid(), cart: [{ productId: 'P-SK2', serveType: 'STD', qty: 1, mods: SUKI('SOUP', 'GLASS', 'NO') }] };
        const a = await addRound(c, br, tab.orderId, body, TABLET, 'TABLE_TABLET');
        const b = await addRound(c, br, tab.orderId, body, TABLET, 'TABLE_TABLET');
        assert.equal(a.roundNo, b.roundNo);
        assert.equal(b.duplicate, true);
        const o = (await c.query('SELECT total FROM cf_order WHERE id = $1', [tab.orderId])).rows[0];
        assert.equal(Number(o.total), 59);
    });
});

test('บิลเปิดโต๊ะที่มีรายการแล้ว "ยกเลิก" ไม่ได้ ต้องยกเลิกบิลพร้อมเหตุผล · บิลว่างยกเลิกได้', async () => {
    await inTx(async (c) => {
        const br = await branchOf(c);
        const empty = await openTable(c, br, await newTable(c, br, 'C1'), {}, STAFF);
        await transition(c, br, empty.orderId, 'CANCELLED', { reason: 'เปิดผิดโต๊ะ' }, STAFF);

        const t2 = await newTable(c, br, 'C2');
        const tab = await openTable(c, br, t2, {}, STAFF);
        await addRound(c, br, tab.orderId, { clientUuid: uuid(),
            cart: [{ productId: 'P-SD1', serveType: 'STD', qty: 1, mods: [] }] }, STAFF, 'STAFF');
        await assert.rejects(transition(c, br, tab.orderId, 'CANCELLED', { reason: 'x' }, STAFF),
            (e) => e.status === 409 && /ยกเลิกบิล/.test(e.message));
        await transition(c, br, tab.orderId, 'VOIDED', { reason: 'ลูกค้าเดินออก' }, STAFF);
        const sess = (await c.query('SELECT status FROM table_session WHERE order_id = $1', [tab.orderId])).rows[0];
        assert.equal(sess.status, 'CLOSED');
    });
});

test('บิลจ่ายก่อน: ส่ง submitAs ซ้ำด้วย clientUuid เดิม → ไม่ 409 ได้ใบเดิม · มีเลขโต๊ะบนบิล', async () => {
    await inTx(async (c) => {
        const br = await branchOf(c);
        const KIOSK = { actorKind: 'KIOSK', actorUserId: null, deviceId: 'KIOSK-01', ip: null, user: null,
                        device: { id: 'KIOSK-01', kind: 'KIOSK' } };
        const body = { clientUuid: uuid(), paymentMethod: 'CASH', submitAs: 'WAITING_CASH', tableLabel: '12',
                       cart: [{ productId: 'P-SK1', serveType: 'STD', qty: 1, mods: SUKI('DRY', 'GLASS', 'MID') }] };
        const a = await createOrder(c, br, body, KIOSK);
        const b = await createOrder(c, br, body, KIOSK);
        assert.equal(a.orderId, b.orderId);
        const o = (await c.query('SELECT status, channel, service_mode, table_label FROM cf_order WHERE id = $1', [a.orderId])).rows[0];
        assert.deepEqual(o, { status: 'WAITING_CASH', channel: 'KIOSK', service_mode: 'PAY_FIRST', table_label: '12' });
        // บิลจ่ายก่อนสั่งเพิ่มเป็นรอบไม่ได้
        await assert.rejects(addRound(c, br, a.orderId, { clientUuid: uuid(),
            cart: [{ productId: 'P-SD1', serveType: 'STD', qty: 1, mods: [] }] }, STAFF, 'STAFF'),
            (e) => e.status === 409);
        // จ่ายแล้วเข้าครัวรอบ 1 เหมือนเดิม
        await transition(c, br, a.orderId, 'PAID', { received: 100 }, STAFF);
        const st = (await c.query('SELECT status FROM cf_order WHERE id = $1', [a.orderId])).rows[0].status;
        assert.equal(st, 'SENT_TO_KITCHEN');
        const r = await setStationReady(c, br, a.orderId, 'KITCHEN', COOK);
        assert.equal(r.orderStatus, 'READY');
    });
});

test('ยังไม่มีเมนู → เปิดโต๊ะไม่ได้ (ไม่เกิดบิลเปล่า)', async () => {
    await inTx(async (c) => {
        const br = await branchOf(c);
        const tableId = await newTable(c, br, 'N1');
        await c.query('UPDATE product SET active = false WHERE branch_id = $1', [br]);
        await assert.rejects(openTable(c, br, tableId, {}, STAFF), (e) => e.status === 409 && /ยังไม่มีเมนู/.test(e.message));
    });
});

test('ยังไม่มีเมนู → เปิดรอบการขายไม่ได้', async () => {
    const { openShift: open } = require('../../src/routes/admin');
    const c = await pool.connect();
    try {
        await c.query('BEGIN');
        const br = await branchOf(c);
        await c.query("UPDATE shift SET status = 'CLOSED', closed_at = now() WHERE branch_id = $1 AND status = 'OPEN'", [br]);
        await c.query('UPDATE product SET active = false WHERE branch_id = $1', [br]);
        await assert.rejects(open(c, br, { openingCash: 0 }, STAFF), (e) => e.status === 409 && /ยังไม่มีเมนู/.test(e.message));
    } finally { await c.query('ROLLBACK'); c.release(); }
});

test('ส่วนกลางตั้งพร้อมเพย์ → สาขาแก้ไม่ได้ และใช้ค่าของส่วนกลาง', async () => {
    const { saveSettings } = require('../../src/routes/admin');
    const { effectiveSettings } = require('../../src/settings');
    await inTx(async (c) => {
        const br = await branchOf(c);
        await c.query(`INSERT INTO app_setting (branch_id, key, layer, value, locked) VALUES ($1,'promptpayId','HQ','"0899999999"',true)
                       ON CONFLICT (branch_id, key, layer) DO UPDATE SET value = EXCLUDED.value`, [br]);
        assert.equal((await effectiveSettings(c, br)).settings.promptpayId, '0899999999');
        await assert.rejects(saveSettings(c, br, { promptpayId: '0811111111' }, STAFF), (e) => e.status === 409);
    });
});

test('นอกช่วงเวลาขาย → สั่งไม่ได้ · สต็อกสาขาตั้งได้แม้เมนูดูอย่างเดียว', async () => {
    const { setAvailability } = require('../../src/routes/admin');
    const { CFRulesCore } = require('../../../shared/cf-rules.js');
    await inTx(async (c) => {
        const br = await branchOf(c);
        const later = (h) => CFRulesCore.shopTime(Date.now() + h * 3600e3);
        await c.query(`UPDATE product SET avail_from = $2, avail_to = $3 WHERE id = $1`, ['P-SD2', later(2), later(3)]);
        const tab = await openTable(c, br, await newTable(c, br, 'N2'), {}, STAFF);
        const order = () => addRound(c, br, tab.orderId, { clientUuid: uuid(),
            cart: [{ productId: 'P-SD2', serveType: 'STD', qty: 1, mods: [] }] }, STAFF, 'STAFF');
        await assert.rejects(order(), (e) => e.status === 409 && /ขายเฉพาะเวลา/.test(e.message));
        await c.query(`UPDATE product SET avail_from = $2, avail_to = $3 WHERE id = $1`, ['P-SD2', later(-1), later(1)]);
        await setAvailability(c, br, 'P-SD2', false, STAFF, 0);
        await assert.rejects(order(), (e) => e.status === 409 && /หมด/.test(e.message));
        await setAvailability(c, br, 'P-SD2', false, STAFF, 5);
        await order();
        assert.equal((await c.query(`SELECT stock_qty FROM product WHERE id = 'P-SD2'`)).rows[0].stock_qty, 4);
    });
});

test('ป้ายโต๊ะซ้ำ → 409 พร้อมข้อความที่อ่านรู้เรื่อง', async () => {
    await inTx(async (c) => {
        const br = await branchOf(c);
        const label = 'Q' + crypto.randomBytes(2).toString('hex');
        await saveTable(c, br, null, { label }, STAFF);
        await assert.rejects(saveTable(c, br, null, { label: label.toLowerCase() }, STAFF),
            (e) => e.status === 409 && /มีอยู่แล้ว/.test(e.message));
    });
});

test('เปิดโต๊ะ → พิมพ์ใบ QR ของการเข้าร้านเอง · URL ในใบชี้ไปหน้าบิลของ token นี้', async () => {
    await inTx(async (c) => {
        const br = await branchOf(c);
        const tab = await openTable(c, br, await newTable(c, br, 'V1'), { guests: 2 }, STAFF, { origin: 'http://lan:8080' });
        assert.equal(tab.printed, true);
        const token = (await c.query('SELECT qr_token FROM table_session WHERE order_id = $1', [tab.orderId])).rows[0].qr_token;
        assert.equal(tab.qrUrl, 'http://lan:8080/app/table.html?t=' + token);
        const jobs = Number((await c.query(
            "SELECT count(*)::int AS n FROM print_job WHERE order_id = $1 AND doc_type = 'VISIT_QR'", [tab.orderId])).rows[0].n);
        assert.equal(jobs, 1);
        // ตั้ง publicBaseUrl แล้วลิงก์ใช้ที่อยู่นั้นแทน
        await c.query(`INSERT INTO app_setting (branch_id, key, layer, value) VALUES ($1,'publicBaseUrl','BRANCH','"https://suki.example"')`, [br]);
        const tab2 = await openTable(c, br, await newTable(c, br, 'V2'), {}, STAFF, { origin: 'http://lan:8080' });
        assert.match(tab2.qrUrl, /^https:\/\/suki\.example\/app\/table\.html\?t=/);
    });
});

test('ปิดการพิมพ์อัตโนมัติ → ไม่มีงานพิมพ์ แต่ใบ QR ยังมี token', async () => {
    await inTx(async (c) => {
        const br = await branchOf(c);
        await c.query(`INSERT INTO app_setting (branch_id, key, layer, value) VALUES ($1,'autoPrintVisitQr','BRANCH','false')`, [br]);
        const tab = await openTable(c, br, await newTable(c, br, 'V3'), {}, STAFF);
        assert.equal(tab.printed, false);
        const n = Number((await c.query("SELECT count(*)::int AS n FROM print_job WHERE order_id = $1", [tab.orderId])).rows[0].n);
        assert.equal(n, 0);
    });
});

test('แคชเชียร์สแกน: รับได้ทั้ง token และ URL เต็ม · ปิดสั่งผ่าน QR แล้วยังดูบิลได้', async () => {
    await inTx(async (c) => {
        const br = await branchOf(c);
        const tab = await openTable(c, br, await newTable(c, br, 'V4'), {}, STAFF, { origin: 'http://lan:8080' });
        const token = (await c.query('SELECT qr_token FROM table_session WHERE order_id = $1', [tab.orderId])).rows[0].qr_token;
        const a = await visitByToken(c, br, token);
        const b = await visitByToken(c, br, tab.qrUrl);
        assert.equal(a.t.order_id, tab.orderId);
        assert.equal(b.t.order_id, tab.orderId);

        await c.query(`INSERT INTO app_setting (branch_id, key, layer, value) VALUES ($1,'allowTableQr','BRANCH','false')`, [br]);
        await visitByToken(c, br, token);                                         // ดูบิลได้
        await assert.rejects(visitByToken(c, br, token, { ordering: true }), (e) => e.status === 403);
        await assert.rejects(visitByToken(c, br, 'x'.repeat(16)), (e) => e.status === 404);
    });
});

test('ตารางใหม่ลง outbox และ qr_token ไม่ออกนอกร้าน', async () => {
    await inTx(async (c) => {
        const br = await branchOf(c);
        const mark = Number((await c.query('SELECT COALESCE(max(id),0) AS v FROM outbox')).rows[0].v);
        const tab = await openTable(c, br, await newTable(c, br, 'D1'), {}, STAFF);
        await addRound(c, br, tab.orderId, { clientUuid: uuid(),
            cart: [{ productId: 'P-SD2', serveType: 'STD', qty: 1, mods: [] }] }, STAFF, 'STAFF');
        const rows = (await c.query('SELECT entity, entity_id, payload FROM outbox WHERE id > $1', [mark])).rows;
        const ents = new Set(rows.map((r) => r.entity));
        for (const e of ['dining_table', 'table_session', 'order_round', 'order_station_status']) assert.ok(ents.has(e), e);
        const sess = rows.filter((r) => r.entity === 'table_session');
        assert.ok(sess.length && sess.every((r) => r.payload.qr_token === undefined));
        assert.ok(rows.some((r) => r.entity === 'order_station_status' && r.entity_id === `${tab.orderId}:1:KITCHEN`));
    });
});

test('เมนูจากส่วนกลางทางเดียว (ค่าเริ่มต้น) — สาขาเพิ่ม/แก้/ปิดการขายไม่ได้ แต่ยังกดหมดได้', async () => {
    const { saveProduct, archiveProduct, setAvailability } = require('../../src/routes/admin');
    await inTx(async (c) => {
        const br = await branchOf(c);
        await c.query("DELETE FROM app_setting WHERE branch_id = $1 AND key = 'menuFromHqOnly'", [br]);
        const locked = (e) => e.status === 409 && /ส่วนกลาง/.test(e.message);
        await assert.rejects(saveProduct(c, br, null, { nameTh: 'ใหม่', prices: { STD: 10 } }, STAFF), locked);
        await assert.rejects(saveProduct(c, br, 'P-SK1', { nameTh: 'แก้', prices: { STD: 1 } }, STAFF), locked);
        await assert.rejects(archiveProduct(c, br, 'P-SK1', STAFF), locked);
        await setAvailability(c, br, 'P-SK1', true, STAFF);
    });
});

const SIDE = { productId: 'P-SD1', serveType: 'STD', qty: 2, mods: [] };

test('ย้ายโต๊ะ: บิล รอบ และใบ QR ตามไป · ย้ายไปโต๊ะที่ไม่ว่างไม่ได้', async () => {
    const { moveTable } = require('../../src/routes/rf-bill');
    await inTx(async (c) => {
        const br = await branchOf(c);
        const a = await newTable(c, br, 'MV1');
        const b = await newTable(c, br, 'MV2');
        const busy = await newTable(c, br, 'MV3');
        const tab = await openTable(c, br, a, {}, STAFF);
        await openTable(c, br, busy, {}, STAFF);
        await addRound(c, br, tab.orderId, { clientUuid: uuid(), cart: [SIDE] }, STAFF, 'STAFF');
        const token = (await c.query('SELECT qr_token FROM table_session WHERE order_id = $1', [tab.orderId])).rows[0].qr_token;

        await assert.rejects(moveTable(c, br, a, busy, STAFF), (e) => e.status === 409 && /ไม่ว่าง/.test(e.message));
        await assert.rejects(moveTable(c, br, b, a, STAFF), (e) => e.status === 409);   // ต้นทางไม่มีบิล
        await assert.rejects(moveTable(c, br, a, a, STAFF), (e) => e.status === 400);

        const out = await moveTable(c, br, a, b, STAFF);
        assert.equal(out.orderId, tab.orderId);
        const label = (await c.query('SELECT label FROM dining_table WHERE id = $1', [b])).rows[0].label;
        const o = (await c.query('SELECT table_label FROM cf_order WHERE id = $1', [tab.orderId])).rows[0];
        assert.equal(o.table_label, label);
        const v = await visitByToken(c, br, token);
        assert.equal(v.t.id, b);                                  // ใบ QR เดิมชี้โต๊ะใหม่
        await openTable(c, br, a, {}, STAFF);                     // โต๊ะเดิมว่างแล้ว
    });
});

test('ส่วนลดท้ายบิล: เพดานแคชเชียร์ · เหตุผล · สั่งเพิ่มแล้วส่วนลดคงเดิม · จ่ายตามยอดหลังลด', async () => {
    const { setDiscount } = require('../../src/routes/rf-bill');
    const BOSS = Object.assign({}, STAFF, { actorUserId: 'U-2', user: { id: 'U-2', role: 'MANAGER' } });
    await inTx(async (c) => {
        const br = await branchOf(c);
        await c.query("DELETE FROM app_setting WHERE branch_id = $1 AND key = 'cashierDiscountLimit'", [br]);
        const tab = await openTable(c, br, await newTable(c, br, 'DC1'), {}, STAFF);
        await addRound(c, br, tab.orderId, { clientUuid: uuid(), cart: [SIDE] }, STAFF, 'STAFF');
        const bill = async () => {
            const o = (await c.query('SELECT subtotal, discount, total FROM cf_order WHERE id = $1', [tab.orderId])).rows[0];
            return [Number(o.subtotal), Number(o.discount), Number(o.total)];
        };
        const [sub] = await bill();

        // ค่าเริ่มต้น 0 = แคชเชียร์ให้เองไม่ได้
        await assert.rejects(setDiscount(c, br, tab.orderId, { value: 5, reason: 'ลูกค้าประจำ' }, STAFF), (e) => e.status === 403);
        await assert.rejects(setDiscount(c, br, tab.orderId, { value: 5 }, BOSS), (e) => e.status === 400);        // ไม่มีเหตุผล
        await assert.rejects(setDiscount(c, br, tab.orderId, { value: sub, reason: 'x' }, BOSS), (e) => e.status === 400);

        await setDiscount(c, br, tab.orderId, { type: 'PERCENT', value: 10, reason: 'อาหารช้า' }, BOSS);
        const d = Math.round(sub * 10) / 100;
        assert.deepEqual(await bill(), [sub, d, sub - d]);

        await c.query(`INSERT INTO app_setting (branch_id, key, layer, value) VALUES ($1,'cashierDiscountLimit','HQ','5')`, [br]);
        await assert.rejects(setDiscount(c, br, tab.orderId, { value: 6, reason: 'x' }, STAFF), (e) => e.status === 403);
        await setDiscount(c, br, tab.orderId, { value: 5, reason: 'ลูกค้าประจำ' }, STAFF);

        await addRound(c, br, tab.orderId, { clientUuid: uuid(), cart: [SIDE] }, STAFF, 'STAFF');
        assert.deepEqual(await bill(), [sub * 2, 5, sub * 2 - 5]);

        await transition(c, br, tab.orderId, 'BILL_REQUESTED', {}, STAFF);
        await transition(c, br, tab.orderId, 'WAITING_CASH', {}, STAFF);
        await transition(c, br, tab.orderId, 'PAID', { received: 500 }, STAFF);
        const pay = (await c.query("SELECT amount FROM payment WHERE order_id = $1 AND status = 'PAID'", [tab.orderId])).rows[0];
        assert.equal(Number(pay.amount), sub * 2 - 5);
        await assert.rejects(setDiscount(c, br, tab.orderId, { value: 1, reason: 'x' }, BOSS), (e) => e.status === 409);
    });
});

test('ขายหน้าร้าน: ส่วนลดมากับการสร้างบิล · คีออสก์ส่งส่วนลดมาเองไม่ได้', async () => {
    const BOSS = Object.assign({}, STAFF, { actorUserId: 'U-2', user: { id: 'U-2', role: 'MANAGER' } });
    await inTx(async (c) => {
        const br = await branchOf(c);
        const body = () => ({ clientUuid: uuid(), channel: 'POS', submitAs: 'WAITING_CASH', expectTotal: 20, cart: [SIDE],
                              discount: { type: 'AMOUNT', value: 5, reason: 'ลูกค้าประจำ' } });
        await assert.rejects(createOrder(c, br, body(), TABLET), (e) => e.status === 403);
        const out = await createOrder(c, br, body(), BOSS);
        assert.equal(out.total, 15);
        const o = (await c.query('SELECT status, discount, total FROM cf_order WHERE id = $1', [out.orderId])).rows[0];
        assert.deepEqual([o.status, Number(o.discount), Number(o.total)], ['WAITING_CASH', 5, 15]);
    });
});

test('ลูกค้าสั่งผ่าน QR โหมดรอรับ: พักรอบ → รับ = บวกยอด+เข้าครัว · ปฏิเสธ = ไม่บวกยอด · AUTO ยังเข้าครัวทันที', async () => {
    await inTx(async (c) => {
        const br = await branchOf(c);
        const tab = await openTable(c, br, await newTable(c, br, 'Q1'), { guests: 2 }, STAFF, { origin: 'http://lan:8080' });
        const order = async () => (await c.query('SELECT total FROM cf_order WHERE id = $1', [tab.orderId])).rows[0];
        const kitchen = async (n) => (await c.query('SELECT count(*)::int AS n FROM order_station_status WHERE order_id = $1 AND round_no = $2', [tab.orderId, n])).rows[0].n;
        const cart = [{ productId: 'P-DR1', serveType: 'ICED', qty: 1, mods: [{ optionId: 'MO-S50' }, { optionId: 'MO-I-N' }] }];

        // ค่าเริ่มต้น AUTO: เข้าครัวทันที
        const a = await addRound(c, br, tab.orderId, { clientUuid: uuid(), cart }, QR, 'TABLE_QR');
        assert.ok(!a.pending);
        assert.equal(await kitchen(a.roundNo), 1);
        const base = Number((await order()).total);

        await c.query(`INSERT INTO app_setting (branch_id, key, layer, value) VALUES ($1,'qrOrderMode','BRANCH','"CONFIRM"')`, [br]);
        const u = uuid();
        const p1 = await addRound(c, br, tab.orderId, { clientUuid: u, cart }, QR, 'TABLE_QR');
        assert.equal(p1.pending, true);
        assert.equal(Number((await order()).total), base, 'รอบรอรับยังไม่บวกยอดบิล');
        assert.equal(await kitchen(p1.roundNo), 0, 'ยังไม่เข้าครัว');
        const dup = await addRound(c, br, tab.orderId, { clientUuid: u, cart }, QR, 'TABLE_QR');       // กดซ้ำ = รอบเดิม
        assert.deepEqual([dup.roundNo, dup.duplicate, dup.pending], [p1.roundNo, true, true]);
        // rounds = ทุกรอบพร้อมเวลา (รอบแรกส่งแล้ว · รอบที่พักไว้เป็น PENDING)
        const sum = (await tabSummary(c, tab.orderId)).rounds;
        assert.deepEqual(sum.map((r) => r.status), ['SENT', 'PENDING']);
        assert.ok(sum.every((r) => r.at), 'ทุกรอบต้องมีเวลาที่สั่ง');
        // พนักงานสั่งเอง (STAFF) ไม่ต้องรอรับ แม้เปิดโหมดรอรับ
        const s1 = await addRound(c, br, tab.orderId, { clientUuid: uuid(), cart }, STAFF, 'STAFF');
        assert.ok(!s1.pending);

        const before = Number((await order()).total);
        await acceptRound(c, br, tab.orderId, p1.roundNo, STAFF);
        assert.equal(Number((await order()).total), before + p1.subtotal);
        assert.equal(await kitchen(p1.roundNo), 1);
        assert.equal((await acceptRound(c, br, tab.orderId, p1.roundNo, STAFF)).already, true);          // กดซ้ำไม่บวกซ้ำ
        assert.equal(Number((await order()).total), before + p1.subtotal);

        const p2 = await addRound(c, br, tab.orderId, { clientUuid: uuid(), cart }, QR, 'TABLE_QR');
        await rejectRound(c, br, tab.orderId, p2.roundNo, 'ของหมด', STAFF);
        assert.equal(Number((await order()).total), before + p1.subtotal);
        assert.equal(await kitchen(p2.roundNo), 0);
        const rej = (await tabSummary(c, tab.orderId)).rounds.find((r) => r.round === p2.roundNo);
        assert.deepEqual([rej.status, rej.reason], ['REJECTED', 'ของหมด']);
        await assert.rejects(acceptRound(c, br, tab.orderId, p2.roundNo, STAFF), (e) => e.status === 409);
        await assert.rejects(rejectRound(c, br, tab.orderId, p1.roundNo, 'x', STAFF), (e) => e.status === 409);   // เข้าครัวแล้วปฏิเสธไม่ได้
    });
});

test('รับออเดอร์โดยยังไม่มีโต๊ะ: ปิดค่าตั้ง=ปฏิเสธ · เปิดบิล → สั่งหลายรอบเข้าครัว → ผูกโต๊ะทีหลัง → จ่ายเงินสดปิดบิล', async () => {
    const { openWalkIn, assignTable, setTabInfo } = require('../../src/routes/rf-walkin');
    await inTx(async (c) => {
        const br = await branchOf(c);
        const cart = [{ productId: 'P-SK1', serveType: 'STD', qty: 1, mods: SUKI('SOUP', 'GLASS', 'MILD') }];

        await assert.rejects(openWalkIn(c, br, { clientUuid: uuid() }, STAFF), (e) => e.status === 409);   // ค่าตั้งยังปิด
        await c.query(`INSERT INTO app_setting (branch_id, key, layer, value) VALUES ($1,'walkInOrder','BRANCH','true')`, [br]);

        const u = uuid();
        const w = await openWalkIn(c, br, { clientUuid: u, diningOption: 'DINE_IN', customerName: '  พี่สมชาย  ' }, STAFF);
        assert.equal((await openWalkIn(c, br, { clientUuid: u, diningOption: 'DINE_IN' }, STAFF)).duplicate, true);   // กดซ้ำ = บิลเดิม
        const row = async () => (await c.query('SELECT * FROM cf_order WHERE id = $1', [w.orderId])).rows[0];
        let o = await row();
        assert.deepEqual([o.service_mode, o.status, o.table_session_id, o.table_label, o.customer_name, o.dining_option],
            ['OPEN_TABLE', 'OPEN_TAB', null, null, 'พี่สมชาย', 'DINE_IN']);

        // สั่งสองรอบก่อนมีโต๊ะ — เข้าครัวทันที ทั้งที่ยังไม่จ่าย
        const r1 = await addRound(c, br, w.orderId, { clientUuid: uuid(), cart }, STAFF, 'STAFF');
        const r2 = await addRound(c, br, w.orderId, { clientUuid: uuid(), cart }, STAFF, 'STAFF');
        assert.deepEqual([r1.roundNo, r2.roundNo], [1, 2]);
        const kitchen = (await c.query(`SELECT count(*)::int n FROM order_station_status WHERE order_id = $1 AND status = 'QUEUED'`, [w.orderId])).rows[0].n;
        assert.ok(kitchen >= 2, 'ทั้งสองรอบต้องเข้าครัว');
        const total = Number((await row()).total);
        assert.ok(total > 0);

        // แก้ป้าย/ชื่อ · เปลี่ยนเป็นกลับบ้านแล้วป้ายหาย
        await setTabInfo(c, br, w.orderId, { tableLabel: '7' }, STAFF);
        assert.equal((await row()).table_label, '7');
        await setTabInfo(c, br, w.orderId, { diningOption: 'TAKE_AWAY' }, STAFF);
        assert.deepEqual([(await row()).dining_option, (await row()).table_label], ['TAKE_AWAY', null]);
        await setTabInfo(c, br, w.orderId, { diningOption: 'DINE_IN' }, STAFF);

        // ผูกโต๊ะ: โต๊ะไม่ว่างไม่ได้ · ได้แล้วบิลเดิมตามไป · ผูกซ้ำไม่ได้
        const busyTable = await newTable(c, br, 'W1');
        await openTable(c, br, busyTable, {}, STAFF);
        await assert.rejects(assignTable(c, br, w.orderId, { tableId: busyTable }, STAFF), (e) => e.status === 409);
        const tableId = await newTable(c, br, 'W2');
        const a = await assignTable(c, br, w.orderId, { tableId }, STAFF);
        o = await row();
        assert.deepEqual([o.dining_option, o.table_label, o.table_session_id !== null], ['DINE_IN', a.tableLabel, true]);
        assert.equal(Number(o.total), total, 'ผูกโต๊ะไม่เปลี่ยนยอด');
        const sess = (await c.query('SELECT status, qr_token FROM table_session WHERE order_id = $1', [w.orderId])).rows[0];
        assert.equal(sess.status, 'OPEN');
        assert.ok(sess.qr_token && sess.qr_token.length >= 12);
        assert.ok((await visitByToken(c, br, sess.qr_token)).t.order_id === w.orderId, 'ใบ QR ใช้ได้หลังผูกโต๊ะ');
        await assert.rejects(assignTable(c, br, w.orderId, { tableId: await newTable(c, br, 'W3') }, STAFF), (e) => e.status === 409);
        await assert.rejects(setTabInfo(c, br, w.orderId, { tableLabel: '9' }, STAFF), (e) => e.status === 409);   // มีโต๊ะแล้วต้องย้ายโต๊ะ
        await setTabInfo(c, br, w.orderId, { customerName: 'พี่สมศรี' }, STAFF);                                     // แต่แก้ชื่อได้
        assert.equal((await row()).customer_name, 'พี่สมศรี');

        // เรียกเก็บเงิน → รับเงินสด → ปิดบิลและปิดโต๊ะ
        await transition(c, br, w.orderId, 'BILL_REQUESTED', {}, STAFF);
        await transition(c, br, w.orderId, 'WAITING_CASH', {}, STAFF);
        await transition(c, br, w.orderId, 'PAID', { received: Math.ceil(total / 100) * 100, method: 'CASH' }, STAFF);
        assert.equal((await row()).status, 'COMPLETED');
        assert.equal((await c.query('SELECT status FROM table_session WHERE order_id = $1', [w.orderId])).rows[0].status, 'CLOSED');
        await assert.rejects(addRound(c, br, w.orderId, { clientUuid: uuid(), cart }, STAFF, 'STAFF'), (e) => e.status === 409);
    });
});

test('รับออเดอร์โดยยังไม่มีโต๊ะ: กลับบ้านไม่เก็บป้ายโต๊ะ · ยกเลิกบิลที่มีรายการต้องใช้ VOIDED', async () => {
    const { openWalkIn } = require('../../src/routes/rf-walkin');
    await inTx(async (c) => {
        const br = await branchOf(c);
        await c.query(`INSERT INTO app_setting (branch_id, key, layer, value) VALUES ($1,'walkInOrder','BRANCH','true')`, [br]);
        const cart = [{ productId: 'P-SK1', serveType: 'STD', qty: 1, mods: SUKI('SOUP', 'GLASS', 'MILD') }];
        const w = await openWalkIn(c, br, { clientUuid: uuid(), diningOption: 'TAKE_AWAY', tableLabel: '5' }, STAFF);
        assert.equal((await c.query('SELECT table_label FROM cf_order WHERE id = $1', [w.orderId])).rows[0].table_label, null, 'กลับบ้านไม่เก็บป้ายโต๊ะ');
        await addRound(c, br, w.orderId, { clientUuid: uuid(), cart }, STAFF, 'STAFF');
        await assert.rejects(transition(c, br, w.orderId, 'CANCELLED', { reason: 'x' }, STAFF), (e) => e.status === 409);
        await transition(c, br, w.orderId, 'VOIDED', { reason: 'ลูกค้าไม่มารับ' }, STAFF);
        assert.equal((await c.query('SELECT status FROM cf_order WHERE id = $1', [w.orderId])).rows[0].status, 'VOIDED');
    });
});
