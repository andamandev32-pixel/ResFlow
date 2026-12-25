/**
 * P6 ก้อน 2 — เมนู/ค่าตั้งกลางจาก HQ ลงสาขา
 * HQ: resflow_hq_test (ล้างทุกครั้ง) · สาขา A: resflow (ฐานพัฒนา · คืนสภาพตอนจบ) · สาขา B: resflow_b2
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { Pool } = require('pg');
const { loadEnv } = require('../../src/env');
loadEnv();
const A = require('../../src/db/pool');
const { pairWithHq } = require('../../src/sync/pair');
const { pushOnce, pullOnce } = require('../../src/sync/worker');
const { saveProduct, setAvailability, saveSettings } = require('../../src/routes/admin');
const { effectiveSettings } = require('../../src/settings');
const STAFF = { actorKind: 'USER', actorUserId: 'U-2', deviceId: null, ip: null,
                user: { id: 'U-2', role: 'MANAGER', overrideLimit: null } };

const HQ = path.join(__dirname, '..', '..', '..', 'hq', 'src');
const { makePool, wrap } = require(HQ + '/db/pool');
const { migrate } = require(HQ + '/db/migrate');
const { buildApp } = require(HQ + '/app');
const argon2 = require('argon2');

// สาขา B — ฐานแยก ใช้ query/tx ชุดของตัวเอง
const bPool = new Pool({ host: process.env.PGHOST || '127.0.0.1', port: parseInt(process.env.PGPORT || '5435', 10),
    database: 'resflow_b2', user: process.env.PGUSER || 'resflow', password: process.env.PGPASSWORD || 'resflow_dev' });
const B = {
    query: (t, p) => bPool.query(t, p),
    async tx(fn) { const c = await bPool.connect(); try { await c.query('BEGIN'); const o = await fn(c); await c.query('COMMIT'); return o; }
        catch (e) { await c.query('ROLLBACK'); throw e; } finally { c.release(); } },
};

let hqDb, hq, url, cookie, nodeA0, outboxA0, idMain, idSiam, brA;
const MENU_TABLES = ['category', 'product', 'modifier_group', 'modifier_option', 'modifier_rule'];

const call = async (method, p, body) => {
    const r = await fetch(url + p, { method, headers: Object.assign({ cookie: cookie || '' }, body === undefined ? {} : { 'content-type': 'application/json' }),
        body: body === undefined ? undefined : JSON.stringify(body) });
    if (r.headers.get('set-cookie')) cookie = r.headers.get('set-cookie').split(';')[0];
    return { status: r.status, body: await r.json().catch(() => null) };
};
async function drain(db) { for (let i = 0; i < 200; i++) { if (!(await pushOnce(db)).more) return; } }
async function pair(db, hqBranchId) {
    const pc = await call('POST', `/api/hq/branches/${hqBranchId}/pair-code`);
    await pairWithHq(db, { url, code: pc.body.pairCode });
    await drain(db);
}
const price = async (db, pid, s) => Number((await db.query('SELECT price FROM product_price WHERE product_id = $1 AND serve_type = $2', [pid, s])).rows[0].price);

/* HQ บันทึกสินค้าแบบแทนทั้งแถว แล้วสาขาดึงไปทับ — ต้องส่งครบทุกช่อง ไม่งั้นรูป/กลุ่ม/ป้ายแนะนำในฐานที่ทดสอบหาย */
const fields = (p) => ({ categoryId: p.category_id, groupTh: p.group_th, nameTh: p.name_th, nameEn: p.name_en,
    imageUrl: p.image_url, artKey: p.art_key, station: p.station, active: p.active, recommended: p.recommended,
    sort: p.sort, prices: p.prices });

test.before(async () => {
    await require('./_no-live-server')();
    hqDb = wrap(makePool('resflow_hq_test'));
    await migrate(hqDb, { reset: true, quiet: true });
    await hqDb.query(`INSERT INTO hq_user (username, password_hash, name, role) VALUES ('owner', $1, 'เจ้าของ', 'OWNER')`,
        [await argon2.hash('test-password-1')]);
    hq = await buildApp({ db: hqDb, logger: false, argon2 });
    await hq.listen({ host: '127.0.0.1', port: 0 });
    url = `http://127.0.0.1:${hq.server.address().port}`;

    nodeA0 = (await A.query('SELECT * FROM rf_node')).rows[0];
    outboxA0 = (await A.query('SELECT COALESCE(max(id), 0)::bigint AS id FROM outbox')).rows[0].id;
    await A.query('UPDATE outbox SET synced_at = now() WHERE synced_at IS NULL');
    await B.query('UPDATE outbox SET synced_at = now() WHERE synced_at IS NULL');

    await call('POST', '/api/hq/login', { username: 'owner', password: 'test-password-1' });
    idMain = (await call('POST', '/api/hq/branches', { code: 'MAIN', name: 'สาขาหลัก' })).body.id;
    idSiam = (await call('POST', '/api/hq/branches', { code: 'SIAM', name: 'สยาม' })).body.id;
    await pair(A, idMain);
    await pair(B, idSiam);
    brA = nodeA0.branch_id;
});

test.after(async () => {
    // คืนฐานพัฒนา (สาขา A) ให้เหมือนก่อนเทสต์: เมนูกลับเป็นของสาขา ค่าตั้งชั้น HQ หาย ไม่ผูก HQ
    for (const t of MENU_TABLES) await A.query(`UPDATE ${t} SET source = 'BRANCH' WHERE source = 'HQ'`);
    await A.query(`DELETE FROM app_setting WHERE layer = 'HQ'`);
    await A.query(`UPDATE rf_node SET hq_url = $1, hq_token = NULL, hq_branch_code = NULL, hq_paired_at = NULL,
                          hq_config_rev = 0, hq_last_push_at = NULL, hq_last_pull_at = NULL, hq_last_error = NULL`, [nodeA0.hq_url]);
    await A.query('DELETE FROM outbox WHERE id > $1', [outboxA0]);
    await B.query(`UPDATE rf_node SET hq_url = NULL, hq_token = NULL, hq_branch_code = NULL, hq_config_rev = 0`);
    await hq.close(); await hqDb.pool.end(); await bPool.end(); await A.pool.end();
});

test('นำเมนูสาขา MAIN ขึ้นเป็นเมนูกลาง → ทั้งสองสาขารับ → แถวเดิมกลายเป็นของ HQ (ไม่มีเมนูซ้ำ)', async () => {
    const before = (await A.query('SELECT count(*)::int AS n FROM product WHERE deleted_at IS NULL')).rows[0].n;
    const imp = await call('POST', '/api/hq/menu/import', { hqBranchId: idMain });
    assert.equal(imp.status, 200, JSON.stringify(imp.body));
    assert.equal(imp.body.products, before);

    for (const db of [A, B]) {
        const r = await pullOnce(db);
        assert.equal(r.changed, true);
        const n = (await db.query(`SELECT count(*) FILTER (WHERE source = 'HQ')::int AS hq, count(*)::int AS all FROM product WHERE deleted_at IS NULL`)).rows[0];
        assert.equal(n.hq, before);
        assert.equal(n.all, before, 'ต้องไม่มีสินค้าซ้ำ');
    }
    assert.equal((await pullOnce(A)).changed, false, 'ไม่เปลี่ยนต้องได้ 304');
});

test('HQ ตั้งราคาพิเศษให้สาขาสยาม → สยามเปลี่ยน สาขาหลักไม่เปลี่ยน', async () => {
    const menu = (await call('GET', '/api/hq/menu')).body;
    const p = menu.products.find((x) => x.id === 'P-SK1');
    const base = p.prices.STD;
    const put = await call('PUT', '/api/hq/products/P-SK1', {
        ...fields(p), branchPrices: { [idSiam]: { STD: base + 20 } }, excludeBranches: [] });
    assert.equal(put.status, 200, JSON.stringify(put.body));
    await pullOnce(A); await pullOnce(B);
    assert.equal(await price(A, 'P-SK1', 'STD'), base);
    assert.equal(await price(B, 'P-SK1', 'STD'), base + 20);
});

test('สาขาแก้สินค้าของ HQ ไม่ได้ (409) แต่กด "หมด" ได้ และ HQ ไม่ทับสถานะหมด', async () => {
    await assert.rejects(A.tx((c) => saveProduct(c, brA, 'P-SK1',
        { nameTh: 'แก้เอง', categoryId: 'C-SUKI', station: 'KITCHEN', prices: { STD: 1 } }, STAFF)), (e) => e.status === 409);
    await A.tx((c) => setAvailability(c, brA, 'P-SK1', true, STAFF));
    await hqDb.query(`UPDATE hq_product SET name_en = name_en || '' WHERE id = 'P-SK1'`);   // บังคับรุ่นใหม่
    await pullOnce(A);
    assert.equal((await A.query(`SELECT sold_out FROM product WHERE id = 'P-SK1'`)).rows[0].sold_out, true);
    await A.tx((c) => setAvailability(c, brA, 'P-SK1', false, STAFF));
});

test('ปิดขายสินค้าที่สยาม → สยามซ่อน (deleted_at) สาขาหลักยังขาย · เปิดกลับได้', async () => {
    const p = (await call('GET', '/api/hq/menu')).body.products.find((x) => x.id === 'P-AP1');
    const body = (ex) => ({ ...fields(p), excludeBranches: ex });
    assert.equal((await call('PUT', '/api/hq/products/P-AP1', body([idSiam]))).status, 200);
    await pullOnce(A); await pullOnce(B);
    assert.equal((await B.query(`SELECT deleted_at IS NOT NULL AS gone FROM product WHERE id = 'P-AP1'`)).rows[0].gone, true);
    assert.equal((await A.query(`SELECT deleted_at IS NULL AS live FROM product WHERE id = 'P-AP1'`)).rows[0].live, true);
    assert.equal((await call('PUT', '/api/hq/products/P-AP1', body([]))).status, 200);
    await pullOnce(B);
    assert.equal((await B.query(`SELECT deleted_at IS NULL AS live FROM product WHERE id = 'P-AP1'`)).rows[0].live, true);
});

test('ค่าตั้งกลางแบบล็อก → สาขาได้ค่านั้นและตั้งทับไม่ได้ · ค่าเฉพาะสาขาทับค่าทุกสาขา', async () => {
    assert.equal((await call('PUT', '/api/hq/settings', { key: 'qrTimeoutSec', value: 'x' })).status, 400);
    assert.equal((await call('PUT', '/api/hq/settings', { key: 'qrTimeoutSec', value: 120, locked: true })).status, 200);
    assert.equal((await call('PUT', '/api/hq/settings', { hqBranchId: idSiam, key: 'qrTimeoutSec', value: 150, locked: true })).status, 200);
    await pullOnce(A); await pullOnce(B);
    const v = async (db) => (await db.query(`SELECT value, locked FROM app_setting WHERE layer = 'HQ' AND key = 'qrTimeoutSec'`)).rows[0];
    assert.deepEqual(await v(A), { value: 120, locked: true });
    assert.deepEqual(await v(B), { value: 150, locked: true });
    await assert.rejects(A.tx((c) => saveSettings(c, brA, { qrTimeoutSec: 60 }, STAFF)), (e) => e.status === 409);
    const eff = await A.tx((c) => effectiveSettings(c, brA));
    assert.equal(eff.settings.qrTimeoutSec, 120);
});

test('HQ เพิ่มกลุ่มตัวเลือกใหม่ กำหนดว่าใช้กับอะไร และย้ายค่าเริ่มต้น → สาขาได้ตาม', async () => {
    const opt = (id, over) => Object.assign({ id, nameTh: id, priceDelta: 0, sort: 1, active: true, isDefault: false }, over);
    const body = (over) => Object.assign({ nameTh: 'กลุ่มทดสอบ', type: 'SINGLE', sort: 900, serveTypes: ['STD'], categoryIds: ['C-SUKI'],
        options: [opt('MO-T1', { isDefault: true }), opt('MO-T2', { priceDelta: 10 })] }, over);
    const put = async (b) => {
        const r = await call('PUT', '/api/hq/modifier-groups/MG-T', b);
        assert.equal(r.status, 200, JSON.stringify(r.body));
        await pullOnce(A);
    };
    const rules = async () => (await A.query(`SELECT id, serve_type, category_id FROM modifier_rule WHERE group_id = 'MG-T' ORDER BY serve_type, category_id`)).rows;
    const def = async () => (await A.query(`SELECT id FROM modifier_option WHERE group_id = 'MG-T' AND is_default`)).rows.map((r) => r.id);

    await put(body());
    const first = await rules();
    assert.equal(first.length, 2);
    assert.deepEqual(await def(), ['MO-T1']);

    // ย้ายค่าเริ่มต้นไปตัวหลัง (เคยชน unique index ได้) และเอาหมวดออก — กฎที่เหลือใช้ id เดิม
    await put(body({ categoryIds: [], options: [opt('MO-T1'), opt('MO-T2', { isDefault: true })] }));
    assert.deepEqual(await def(), ['MO-T2']);
    const after = await rules();
    assert.deepEqual(after, first.filter((r) => r.serve_type === 'STD'));

    await put(body({ type: 'MULTI', maxSelect: 2 }));
    assert.equal((await A.query(`SELECT max_select FROM modifier_group WHERE id = 'MG-T'`)).rows[0].max_select, 2);
    assert.deepEqual(await def(), []);
    assert.equal((await call('PUT', '/api/hq/modifier-groups/MG-T', body({ categoryIds: ['ไม่มี'] }))).status, 400);
    for (const t of ['modifier_rule', 'modifier_option']) await A.query(`DELETE FROM ${t} WHERE group_id = 'MG-T'`);
    await A.query(`DELETE FROM modifier_group WHERE id = 'MG-T'`);
});

test('อัปโหลดรูปที่ HQ → สาขาดาวน์โหลดมาเก็บในเครื่อง', async () => {
    const fs = require('fs');
    const data = Buffer.concat([Buffer.from([0xFF, 0xD8, 0xFF]), require('crypto').randomBytes(200)]);
    const up = await call('POST', '/api/hq/media', { data: data.toString('base64') });
    assert.equal(up.status, 200, JSON.stringify(up.body));
    assert.equal((await call('POST', '/api/hq/media', { data: Buffer.from('<svg/>').toString('base64') })).status, 415);
    const p = (await call('GET', '/api/hq/menu')).body.products.find((x) => x.id === 'P-SK1');
    const file = path.join(__dirname, '..', '..', '..', 'data', up.body.url);
    try {
        assert.equal((await call('PUT', '/api/hq/products/P-SK1', { ...fields(p), imageUrl: up.body.url })).status, 200);
        await pullOnce(A);
        assert.ok(fs.readFileSync(file).equals(data));
        assert.equal((await A.query(`SELECT image_url FROM product WHERE id = 'P-SK1'`)).rows[0].image_url, up.body.url);
    } finally {
        fs.rmSync(file, { force: true });
        await A.query(`UPDATE product SET image_url = $1 WHERE id = 'P-SK1'`, [p.image_url]);
    }
});

test('HQ แก้คำอธิบาย ต้นทุน ช่วงเวลาขาย → สาขาได้ตาม · ไม่ส่งช่องมา = คงเดิม', async () => {
    const get = async () => (await call('GET', '/api/hq/menu')).body.products.find((x) => x.id === 'P-SK1');
    const row = async () => (await A.query(`SELECT p.description_th, p.avail_from::text AS f, pp.cost::float AS cost
        FROM product p JOIN product_price pp ON pp.product_id = p.id AND pp.serve_type = 'STD' WHERE p.id = 'P-SK1'`)).rows[0];
    const put = async (over) => {
        const r = await call('PUT', '/api/hq/products/P-SK1', { ...fields(await get()), ...over });
        assert.equal(r.status, 200, JSON.stringify(r.body));
        await pullOnce(A);
    };
    await put({ descriptionTh: 'น้ำซุปกระดูกหมู', costs: { STD: 21.5 }, availFrom: '10:00', availTo: '14:00' });
    assert.deepEqual(await row(), { description_th: 'น้ำซุปกระดูกหมู', f: '10:00:00', cost: 21.5 });
    await put({});
    assert.deepEqual(await row(), { description_th: 'น้ำซุปกระดูกหมู', f: '10:00:00', cost: 21.5 });
    assert.equal((await call('PUT', '/api/hq/products/P-SK1', { ...fields(await get()), availFrom: '10:00', availTo: '' })).status, 400);
    await put({ descriptionTh: '', costs: {}, availFrom: '', availTo: '' });
    assert.deepEqual(await row(), { description_th: null, f: null, cost: null });
});

test('HQ กรอกข้อมูลร้านรายสาขา → ลงคอลัมน์ของสาขา และสาขาแก้ไม่ได้', async () => {
    const r = await call('PUT', '/api/hq/settings', { hqBranchId: idMain, key: 'address', value: '99 ถนนทดสอบ', locked: true });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    await pullOnce(A);
    assert.equal((await A.query('SELECT address FROM branch WHERE id = $1', [brA])).rows[0].address, '99 ถนนทดสอบ');
    const { saveSettingsLayer } = require('../../src/settings');
    await assert.rejects(A.tx((c) => saveSettingsLayer(c, brA, { layer: 'BRANCH' }, { address: 'อื่น' })), (e) => e.status === 409);
});

test('ลบสินค้าออกจากเมนูกลาง → สาขาซ่อน แต่บิลเก่าที่อ้างสินค้ายังอยู่', async () => {
    const top = `SELECT product_id FROM order_item GROUP BY product_id ORDER BY count(*) DESC LIMIT 1`;
    if (!(await A.query(top)).rows.length) {
        // ฐานที่เพิ่ง seed ยังไม่มีบิล — สร้างหนึ่งใบ เทสจึงไม่ขึ้นกับลำดับไฟล์ที่รันก่อน
        await A.tx((c) => require('../../src/routes/orders').createOrder(c, brA, { clientUuid: require('crypto').randomUUID(),
            cart: [{ productId: 'P-SK1', serveType: 'STD', qty: 1,
                mods: [{ optionId: 'MO-ST-SOUP' }, { optionId: 'MO-ND-GLASS' }, { optionId: 'MO-SC-MILD' }] }] }, STAFF));
    }
    const used = (await A.query(top)).rows[0].product_id;
    assert.equal((await call('DELETE', '/api/hq/products/' + encodeURIComponent(used))).status, 200);
    const r = await pullOnce(A);
    assert.ok(r.counts.hidden >= 1);
    assert.equal((await A.query('SELECT deleted_at IS NOT NULL AS gone FROM product WHERE id = $1', [used])).rows[0].gone, true);
    assert.ok((await A.query('SELECT count(*)::int AS n FROM order_item WHERE product_id = $1', [used])).rows[0].n > 0);
    // คืนสินค้ากลับ (ฐานพัฒนา)
    await A.query('UPDATE product SET deleted_at = NULL, active = true WHERE id = $1', [used]);
});
