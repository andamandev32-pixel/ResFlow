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
const { saveTable, openTable, addRound, visitByToken } = require('../../src/routes/tables');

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
