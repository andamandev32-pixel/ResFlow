/**
 * P1 ฐานหลายสาขา — ทดสอบกับ PostgreSQL จริง
 *
 *   docker compose up -d db && npm run migrate && npm run seed
 *   npm run test:int
 *
 * ทุกเทสต์รันในทรานแซกชันที่ ROLLBACK ทิ้งตอนจบ — ฐานพัฒนาไม่เปลี่ยน
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadEnv } = require('../../src/env');
loadEnv();
const { pool } = require('../../src/db/pool');
const { createOrder } = require('../../src/routes/orders');
const openShift = require('./_open-shift');
const { saveProduct, setAvailability, saveSettings } = require('../../src/routes/admin');
const { effectiveSettings } = require('../../src/settings');

const CTX = { actorKind: 'USER', actorUserId: 'U-1', deviceId: null, ip: null,
              user: { id: 'U-1', role: 'ADMIN', overrideLimit: null } };

/** รันในทรานแซกชันแล้วทิ้ง */
async function inTx(fn) {
    const c = await pool.connect();
    try {
        await c.query('BEGIN');
        await openShift(c);
        return await fn(c);
    } finally {
        await c.query('ROLLBACK');
        c.release();
    }
}
const branchOf = async (c) => (await c.query('SELECT branch_id FROM rf_node')).rows[0].branch_id;
const outboxSince = async (c, id, where, params) =>
    (await c.query(`SELECT * FROM outbox WHERE id > $1 ${where || ''} ORDER BY id`, [id].concat(params || []))).rows;
const lastOutbox = async (c) => Number((await c.query('SELECT COALESCE(max(id),0) AS v FROM outbox')).rows[0].v);

test.after(() => pool.end());

test('ฐานผูกกับสาขาเดียว (rf_node)', async () => {
    await inTx(async (c) => {
        const r = await c.query('SELECT count(*)::int AS n FROM rf_node');
        assert.equal(r.rows[0].n, 1);
        await assert.rejects(c.query('INSERT INTO rf_node (one, branch_id) VALUES (false, $1)', [await branchOf(c)]));
    });
});

test('สร้างออเดอร์ → id มีรหัสสาขา และทุกแถวที่เกี่ยวข้องลง outbox ในทรานแซกชันเดียวกัน', async () => {
    await inTx(async (c) => {
        const br = await branchOf(c);
        const mark = await lastOutbox(c);
        const out = await createOrder(c, br, {
            clientUuid: '22222222-2222-4222-8222-222222222222', diningOption: 'DINE_IN',
            paymentMethod: 'CASH', expectTotal: 119 + 20,
            // ส่งตัวเลือกสลับลำดับ (เหมือนลูกค้าแตะไม่เรียง) — เซิร์ฟเวอร์ต้องเรียงใหม่ให้สลิปครัว
            cart: [{ productId: 'P-SS3', serveType: 'STD', qty: 1,
                     mods: [{ optionId: 'MO-SZ-L' }, { optionId: 'MO-SC-MID' },
                            { optionId: 'MO-ND-GLASS' }, { optionId: 'MO-ST-DRY' }] }],
        }, CTX);
        const labels = (await c.query(
            `SELECT m.label FROM order_item_modifier m JOIN order_item i ON i.id = m.order_item_id
              WHERE i.order_id = $1 ORDER BY m.sort`, [out.orderId])).rows.map((r) => r.label);
        assert.deepEqual(labels, ['สุกี้แห้ง', 'วุ้นเส้น', 'น้ำจิ้มเผ็ดกลาง', 'พิเศษ']);
        assert.match(out.orderId, /^O-MAIN-\d{6}-A\d{3}$/);

        const rows = await outboxSince(c, mark);
        const ents = rows.map((r) => r.entity);
        for (const e of ['cf_order', 'order_item', 'order_item_modifier', 'audit_log']) {
            assert.ok(ents.includes(e), 'outbox ต้องมี ' + e);
        }
        const o = rows.find((r) => r.entity === 'cf_order');
        assert.equal(o.entity_id, out.orderId);
        assert.equal(o.op, 'insert');
        assert.equal(o.branch_id, br);
        assert.equal(Number(o.payload.total), 139);    // numeric → ตัวเลข JSON
        // ตารางลูกที่ไม่มี branch_id ได้สาขาจาก rf_node
        assert.ok(rows.filter((r) => r.entity === 'order_item').every((r) => r.branch_id === br));
    });
});

test('row_rev ขยับทุกครั้งที่แก้ และ updated_at ถูกตั้งโดย trigger', async () => {
    await inTx(async (c) => {
        const before = (await c.query("SELECT row_rev FROM product WHERE id = 'P-SK1'")).rows[0];
        await c.query("UPDATE product SET recommended = NOT recommended WHERE id = 'P-SK1'");
        const after = (await c.query("SELECT row_rev, updated_at FROM product WHERE id = 'P-SK1'")).rows[0];
        assert.ok(Number(after.row_rev) > Number(before.row_rev));
        const ob = (await c.query("SELECT row_rev FROM outbox WHERE entity = 'product' AND entity_id = 'P-SK1' ORDER BY id DESC LIMIT 1")).rows[0];
        assert.equal(ob.row_rev, after.row_rev);
    });
});

test('ข้อมูลลับไม่ออกนอกเครื่อง: รหัสผ่านผู้ใช้ token อุปกรณ์', async () => {
    await inTx(async (c) => {
        const mark = await lastOutbox(c);
        await c.query("UPDATE app_user SET name_th = name_th || ' ' WHERE id = 'U-1'");
        await c.query("UPDATE device SET name_th = name_th || ' ', pairing_token_hash = 'x' WHERE id = 'KIOSK-01'");
        const rows = await outboxSince(c, mark);
        const u = rows.find((r) => r.entity === 'app_user');
        const d = rows.find((r) => r.entity === 'device');
        assert.ok(u && d);
        assert.equal(u.payload.password_hash, undefined);
        assert.equal(u.payload.pin_hash, undefined);
        assert.equal(d.payload.pairing_token_hash, undefined);
        assert.equal(d.payload.pair_code_hash, undefined);
    });
});

test('heartbeat ของอุปกรณ์ไม่ท่วม outbox · UPDATE ที่ไม่เปลี่ยนอะไรก็ไม่เขียน', async () => {
    await inTx(async (c) => {
        const mark = await lastOutbox(c);
        await c.query("UPDATE device SET last_seen_at = now(), ip = '10.0.0.9' WHERE id = 'KIOSK-01'");
        await c.query("UPDATE product SET name_th = name_th WHERE id = 'P-SK1'");
        assert.equal((await outboxSince(c, mark)).length, 0);
    });
});

test('ลบแถว → outbox บันทึก delete พร้อมกุญแจ (กุญแจหลายคอลัมน์ต่อด้วย :)', async () => {
    await inTx(async (c) => {
        const mark = await lastOutbox(c);
        await c.query("DELETE FROM product_price WHERE product_id = 'P-DR3' AND serve_type = 'HOT'");
        const r = (await outboxSince(c, mark))[0];
        assert.equal(r.entity, 'product_price');
        assert.equal(r.entity_id, 'P-DR3:HOT');
        assert.equal(r.op, 'delete');
        assert.deepEqual(r.payload, { product_id: 'P-DR3', serve_type: 'HOT' });
    });
});

test('เมนูกลาง (source=HQ): สาขาแก้ไม่ได้ แต่ตั้งหมดได้', async () => {
    await inTx(async (c) => {
        const br = await branchOf(c);
        await c.query("UPDATE product SET source = 'HQ' WHERE id = 'P-SK1'");
        await assert.rejects(
            saveProduct(c, br, 'P-SK1', { nameTh: 'ชื่อใหม่', categoryId: 'C-SUKI', station: 'KITCHEN', prices: { STD: 1 } }, CTX),
            (e) => e.status === 409 && /ส่วนกลาง/.test(e.message));
        await setAvailability(c, br, 'P-SK1', true, CTX);
        const p = (await c.query("SELECT sold_out, name_th FROM product WHERE id = 'P-SK1'")).rows[0];
        assert.equal(p.sold_out, true);
        assert.notEqual(p.name_th, 'ชื่อใหม่');
    });
});

test('สินค้าที่สาขาสร้างเองมีรหัสสาขานำหน้า', async () => {
    await inTx(async (c) => {
        const br = await branchOf(c);
        // ร้านที่ HQ ยอมให้สาขามีเมนูของตัวเอง (ค่าเริ่มต้นคือดูอย่างเดียว)
        await c.query(`INSERT INTO app_setting (branch_id, key, layer, value) VALUES ($1,'menuFromHqOnly','HQ','false')`, [br]);
        const out = await saveProduct(c, br, null,
            { nameTh: 'ลูกชิ้นกุ้ง', categoryId: 'C-SIDE', station: 'KITCHEN', prices: { STD: 39 } }, CTX);
        assert.match(out.id, /^P-MAIN-/);
    });
});

test('ค่าตั้ง: HQ ล็อกแล้วสาขาบันทึกไม่ได้ · ค่าจริงเป็นของ HQ · ชั้นเครื่องใช้ได้', async () => {
    await inTx(async (c) => {
        const br = await branchOf(c);
        await c.query(
            `INSERT INTO app_setting (branch_id, key, layer, value, locked)
             VALUES ($1, 'kioskIdleSec', 'HQ', '120', true)`, [br]);

        await assert.rejects(saveSettings(c, br, { kioskIdleSec: 60 }, CTX),
            (e) => e.status === 409 && /ล็อก/.test(e.message));
        await assert.rejects(saveSettings(c, br, { kioskColour: 'red' }, CTX),
            (e) => e.status === 400 && /ไม่รู้จัก/.test(e.message));
        await assert.rejects(saveSettings(c, br, { qrTimeoutSec: 5 }, CTX), (e) => e.status === 400);

        await saveSettings(c, br, { qrTimeoutSec: 90, shopName: 'สุกี้ช้างเผือก สาขาทดสอบ' }, CTX);
        await saveSettings(c, br, { kioskOrientation: 'LANDSCAPE' }, CTX, { deviceId: 'KIOSK-02' });

        const plain = await effectiveSettings(c, br, null);
        assert.equal(plain.settings.kioskIdleSec, 120);
        assert.deepEqual(plain.meta.kioskIdleSec, { from: 'HQ', locked: true });
        assert.equal(plain.settings.qrTimeoutSec, 90);
        assert.equal(plain.settings.shopName, 'สุกี้ช้างเผือก สาขาทดสอบ');
        assert.equal(plain.settings.kioskOrientation, 'PORTRAIT');

        const k2 = await effectiveSettings(c, br, 'KIOSK-02');
        assert.equal(k2.settings.kioskOrientation, 'LANDSCAPE');
        assert.equal(k2.meta.kioskOrientation.from, 'DEVICE');

        // null = ล้างค่าที่ตั้งทับ กลับไปใช้ค่าชั้นบน
        await saveSettings(c, br, { kioskOrientation: null }, CTX, { deviceId: 'KIOSK-02' });
        assert.equal((await effectiveSettings(c, br, 'KIOSK-02')).settings.kioskOrientation, 'PORTRAIT');
    });
});
