/**
 * P6 ก้อน 1 — จับคู่สาขากับ HQ + ส่งข้อมูลขึ้น
 * HQ จริง (hq/src/app.js) บนฐาน resflow_hq_test (ล้างทุกครั้ง) · สาขาคือฐานพัฒนา resflow
 * ตอนจบคืน rf_node และลบแถว outbox ที่เทสต์ใส่เพิ่ม
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadEnv } = require('../../src/env');
loadEnv();
const { pool, query, tx } = require('../../src/db/pool');
const { pairWithHq } = require('../../src/sync/pair');
const { pushOnce } = require('../../src/sync/worker');

const HQ = require('path').join(__dirname, '..', '..', '..', 'hq', 'src');
const { makePool, wrap } = require(HQ + '/db/pool');
const { migrate } = require(HQ + '/db/migrate');
const { buildApp } = require(HQ + '/app');
const argon2 = require('argon2');

let hqDb, app, url, port, cookie, node0, outbox0, hqBranchId;

async function startHq() {
    app = await buildApp({ db: hqDb, logger: false, argon2 });
    await app.listen({ host: '127.0.0.1', port: port || 0 });
    port = app.server.address().port;
    url = `http://127.0.0.1:${port}`;
}
const api = async (method, path, body, headers) => {
    const base = body === undefined ? { cookie: cookie || '' } : { 'content-type': 'application/json', cookie: cookie || '' };
    const r = await fetch(url + path, { method, headers: Object.assign(base, headers || {}),
        body: body === undefined ? undefined : JSON.stringify(body) });
    const j = await r.json().catch(() => null);
    if (r.headers.get('set-cookie')) cookie = r.headers.get('set-cookie').split(';')[0];
    return { status: r.status, body: j };
};
async function drain() {
    for (let i = 0; i < 200; i++) { const r = await pushOnce({ query }); if (!r.more) return; }
}

test.before(async () => {
    await require('./_no-live-server')();
    hqDb = wrap(makePool('resflow_hq_test'));
    await migrate(hqDb, { reset: true, quiet: true });
    await hqDb.query(`INSERT INTO hq_user (username, password_hash, name, role) VALUES ('owner', $1, 'เจ้าของ', 'OWNER')`,
        [await argon2.hash('test-password-1')]);
    await startHq();
    node0 = (await query('SELECT * FROM rf_node')).rows[0];
    outbox0 = (await query('SELECT COALESCE(max(id), 0)::bigint AS id FROM outbox')).rows[0].id;
    // แถวเก่าที่ค้างในฐานพัฒนาไม่ใช่เรื่องของเทสต์นี้ — ถือว่าส่งแล้ว
    await query('UPDATE outbox SET synced_at = now() WHERE synced_at IS NULL');
});

test.after(async () => {
    await query(`UPDATE rf_node SET hq_url = $1, hq_token = NULL, hq_branch_code = NULL, hq_paired_at = NULL,
                        hq_config_rev = 0, hq_last_push_at = NULL, hq_last_pull_at = NULL, hq_last_error = NULL`, [node0.hq_url]);
    await query('DELETE FROM outbox WHERE id > $1', [outbox0]);
    await app.close();
    await hqDb.pool.end();
    await pool.end();
});

test('ล็อกอิน HQ → เพิ่มสาขา → รหัสจับคู่ → สาขาจับคู่ → resync → ข้อมูลครบใน mirror', async () => {
    assert.equal((await api('POST', '/api/hq/login', { username: 'owner', password: 'ผิด' })).status, 401);
    assert.equal((await api('POST', '/api/hq/login', { username: 'owner', password: 'test-password-1' })).status, 200);
    const b = await api('POST', '/api/hq/branches', { code: 'MAIN', name: 'สาขาหลัก' });
    assert.equal(b.status, 200);
    hqBranchId = b.body.id;
    const pc = await api('POST', `/api/hq/branches/${hqBranchId}/pair-code`);
    assert.match(pc.body.pairCode, /^[A-Z0-9]{8}$/);

    await assert.rejects(pairWithHq({ query, tx }, { url, code: 'AAAAAAAA' }), (e) => e.status === 401);
    const r = await pairWithHq({ query, tx }, { url, code: pc.body.pairCode });
    assert.equal(r.branchCode, 'MAIN');
    assert.ok(r.queued > 50, 'resync ต้องใส่ข้อมูลเดิมลงคิว');
    // รหัสใช้ได้ครั้งเดียว
    await assert.rejects(pairWithHq({ query, tx }, { url, code: pc.body.pairCode }), (e) => e.status === 401);

    await drain();
    const pending = (await query('SELECT count(*)::int AS n FROM outbox WHERE synced_at IS NULL')).rows[0].n;
    assert.equal(pending, 0);
    const counts = Object.fromEntries((await hqDb.query(
        'SELECT entity, count(*)::int AS n FROM mirror GROUP BY entity')).rows.map((x) => [x.entity, x.n]));
    const local = (await query('SELECT count(*)::int AS n FROM product')).rows[0].n;
    assert.equal(counts.product, local, 'สินค้าใน mirror ต้องเท่ากับในสาขา');
    for (const e of ['branch', 'cf_order', 'order_item', 'app_user', 'device', 'category']) assert.ok(counts[e] > 0, e);

    const list = await api('GET', '/api/hq/branches');
    const me = list.body.branches.find((x) => x.code === 'MAIN');
    assert.equal(me.paired, true);
    assert.equal(me.online, true);
    assert.equal(me.outboxPending, 0);
});

test('รายงานรวมและออเดอร์สดอ่านจาก mirror ได้ตัวเลขเดียวกับสาขา', async () => {
    const day = (await query(`SELECT business_date::text AS d FROM cf_order ORDER BY created_at DESC LIMIT 1`)).rows[0].d;
    const local = (await query(
        `SELECT COALESCE(sum(total), 0)::numeric AS s, count(*)::int AS n FROM cf_order
          WHERE business_date = $1 AND status = ANY($2)`, [day, ['PAID', 'SENT_TO_KITCHEN', 'PREPARING', 'READY', 'SERVED', 'COMPLETED']])).rows[0];
    const r = await api('GET', `/api/hq/overview?from=${day}&to=${day}`);
    assert.equal(r.status, 200);
    assert.equal(r.body.totals.bills, local.n);
    assert.equal(r.body.totals.sales, Number(local.s));
    const live = await api('GET', `/api/hq/live/${hqBranchId}?hours=24`);
    assert.equal(live.status, 200);
    assert.ok(Array.isArray(live.body.orders));
    assert.equal((await fetch(url + '/api/hq/overview')).status, 401, 'ต้องล็อกอิน');
});

test('ความลับไม่ขึ้นคลาวด์: ไม่มีรหัสผ่าน/token/qr_token/คีย์ Beam ใน mirror', async () => {
    const bad = (await hqDb.query(
        `SELECT entity, count(*)::int AS n FROM mirror
          WHERE payload ?| array['password_hash','pin_hash','pairing_token_hash','pair_code_hash','qr_token',
                                 'bolt_connection_id','idempotency_key','hq_token','token_hash','ocr_raw']
          GROUP BY entity`)).rows;
    assert.deepEqual(bad, []);
    assert.equal((await hqDb.query("SELECT count(*)::int AS n FROM mirror WHERE entity IN ('rf_node','session','outbox')")).rows[0].n, 0);
});

test('ส่งชุดเดิมซ้ำ = ไม่ทำซ้ำ · รุ่นเก่ากว่าไม่ทับรุ่นใหม่ · แถวของสาขาอื่นถูกปฏิเสธ', async () => {
    const node = (await query('SELECT * FROM rf_node')).rows[0];
    const auth = { authorization: 'Bearer ' + node.hq_token };
    const p = (await hqDb.query(`SELECT * FROM mirror WHERE entity = 'product' LIMIT 1`)).rows[0];
    const row = { id: '1', branch_id: node.branch_id, entity: 'product', entity_id: p.entity_id, op: 'update',
        payload: Object.assign({}, p.payload, { name_th: 'ชื่อเก่า' }), row_rev: String(Number(p.row_rev) - 1) };

    const a = await api('POST', '/ingest/v1', { rows: [row] }, Object.assign({ 'idempotency-key': 'test-old-1' }, auth));
    assert.equal(a.status, 200);
    assert.equal(a.body.accepted, 0, 'row_rev เก่ากว่าต้องไม่ทับ');
    const b = await api('POST', '/ingest/v1', { rows: [row] }, Object.assign({ 'idempotency-key': 'test-old-1' }, auth));
    assert.equal(b.body.duplicate, true);
    const now = (await hqDb.query('SELECT payload FROM mirror WHERE entity = $1 AND entity_id = $2', ['product', p.entity_id])).rows[0];
    assert.notEqual(now.payload.name_th, 'ชื่อเก่า');

    const foreign = Object.assign({}, row, { branch_id: '00000000-0000-4000-8000-000000000000' });
    const c = await api('POST', '/ingest/v1', { rows: [foreign] }, Object.assign({ 'idempotency-key': 'test-foreign' }, auth));
    assert.equal(c.status, 403);
    assert.equal((await api('POST', '/ingest/v1', { rows: [] }, { 'idempotency-key': 'x', authorization: 'Bearer ' + 'y'.repeat(40) })).status, 401);
});

test('HQ ล่ม → สาขาขายต่อ outbox กอง → HQ กลับมา → ส่งตามครบ', async () => {
    await app.close();
    const pid = (await query('SELECT id FROM product ORDER BY id LIMIT 1')).rows[0].id;
    await query('UPDATE product SET sold_out = NOT sold_out WHERE id = $1', [pid]);
    await query('UPDATE product SET sold_out = NOT sold_out WHERE id = $1', [pid]);
    await assert.rejects(pushOnce({ query }), (e) => e.status === 0);
    const stuck = (await query('SELECT count(*)::int AS n, max(attempts) AS a FROM outbox WHERE synced_at IS NULL')).rows[0];
    assert.ok(stuck.n >= 2 && stuck.a >= 1);
    assert.match((await query('SELECT hq_last_error FROM rf_node')).rows[0].hq_last_error, /HQ/);

    await startHq();
    await drain();
    assert.equal((await query('SELECT count(*)::int AS n FROM outbox WHERE synced_at IS NULL')).rows[0].n, 0);
    const m = (await hqDb.query(`SELECT payload FROM mirror WHERE entity = 'product' AND entity_id = $1`, [pid])).rows[0];
    const local = (await query('SELECT sold_out FROM product WHERE id = $1', [pid])).rows[0];
    assert.equal(m.payload.sold_out, local.sold_out);
});

test('HQ ยกเลิกการจับคู่ → สาขาส่งไม่ได้ (401)', async () => {
    assert.equal((await api('POST', '/api/hq/login', { username: 'owner', password: 'test-password-1' })).status, 200);
    assert.equal((await api('POST', `/api/hq/branches/${hqBranchId}/unpair`)).status, 200);
    await query("UPDATE category SET sort = sort WHERE false");      // ไม่มีอะไรเปลี่ยน
    await query('UPDATE product SET sold_out = sold_out WHERE false');
    const pid = (await query('SELECT id FROM product ORDER BY id LIMIT 1')).rows[0].id;
    await query('UPDATE product SET sold_out = NOT sold_out WHERE id = $1', [pid]);
    await query('UPDATE product SET sold_out = NOT sold_out WHERE id = $1', [pid]);
    await assert.rejects(pushOnce({ query }), (e) => e.status === 401);
    await query('UPDATE outbox SET synced_at = now() WHERE synced_at IS NULL AND id > $1', [outbox0]);
});
