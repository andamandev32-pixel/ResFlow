/**
 * P6 ก้อน 4 — ช่อง relay ผ่านคลาวด์ (สาขาเชื่อมออกเอง)
 *   มือถือลูกค้าเปิดใบ QR ผ่าน HQ · Beam webhook ส่งต่อให้สาขาถาม Beam เอง · HQ แก้เมนูแล้วสาขาดึงทันที
 * HQ: resflow_hq_test · สาขา: resflow (ฐานพัฒนา — เก็บกวาดโต๊ะ/ค่าตั้ง/การจับคู่ตอนจบ) · Beam: ตัวจำลอง
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const crypto = require('crypto');
const Fastify = require('fastify');
const argon2 = require('argon2');
const { loadEnv } = require('../../src/env');
loadEnv();
const { pool, query, tx } = require('../../src/db/pool');
const { pairWithHq } = require('../../src/sync/pair');
const { pushOnce } = require('../../src/sync/worker');
const { relayOnce, startRelay } = require('../../src/sync/relay');
const { registerOrders, createOrder } = require('../../src/routes/orders');
const { registerTables, saveTable, openTable } = require('../../src/routes/tables');
const { registerCharges } = require('../../src/routes/charges');
const { createFakeBeam } = require('../fake-beam');
const { signWebhook } = require('../../../shared/rf-beam-signature');
const P = require('../../src/payments');
const openShift = require('./_open-shift');

const HQ = path.join(__dirname, '..', '..', '..', 'hq', 'src');
const { makePool, wrap } = require(HQ + '/db/pool');
const { migrate } = require(HQ + '/db/migrate');
const { buildApp } = require(HQ + '/app');

const STAFF = { actorKind: 'USER', actorUserId: 'U-2', deviceId: null, ip: null, user: { id: 'U-2', role: 'MANAGER', overrideLimit: null } };
const KIOSK = { actorKind: 'KIOSK', actorUserId: null, deviceId: 'KIOSK-01', ip: null, user: null, device: { id: 'KIOSK-01', kind: 'KIOSK' } };
const WEBHOOK_KEY = Buffer.from('test-webhook-key-32-bytes-long!!').toString('base64');

let hqDb, hq, url, cookie, br, node0, outbox0, branchApp, fake, beamPort, table, visit, relay;
const call = async (method, p, body, headers) => {
    const r = await fetch(url + p, { method, headers: Object.assign({ cookie: cookie || '' },
        body === undefined ? {} : { 'content-type': 'application/json' }, headers || {}),
        body: body === undefined ? undefined : (typeof body === 'string' ? body : JSON.stringify(body)) });
    if (r.headers.get('set-cookie')) cookie = r.headers.get('set-cookie').split(';')[0];
    return { status: r.status, body: await r.json().catch(() => null) };
};
/** รอจนสาขาเปิด long-poll ค้างอยู่ที่ HQ จริง (ลูปเริ่มหลัง before ไม่กี่ร้อยมิลลิวินาที) */
async function untilWaiting() {
    for (let i = 0; i < 100 && !hq.hq.hub.waiting(br); i++) await new Promise((r) => setTimeout(r, 50));
    assert.ok(hq.hq.hub.waiting(br), 'สาขาต้องรองานอยู่');
}
async function drain() { for (let i = 0; i < 200; i++) { if (!(await pushOnce({ query })).more) return; } }
const deps = (extra) => Object.assign({ query, app: branchApp, payDeps: { pool, tx }, waitSec: 1,
    log: { warn: (m) => console.log('RELAY-WARN', m) } }, extra || {});

let endShift;

test.before(async () => {
    await require('./_no-live-server')();
    process.env.RF_BEAM_WEBHOOK_KEY = WEBHOOK_KEY;
    process.env.HQ_RELAY_GRACE_MS = '3000';      // ใช้จริง 30 วิ — ย่อให้เทสต์ "สาขาออฟไลน์" ไม่ต้องรอนาน
    fake = createFakeBeam();
    beamPort = await fake.listen(0);
    process.env.RF_BEAM_BASE_URL = `http://127.0.0.1:${beamPort}`;
    process.env.RF_BEAM_MERCHANT_ID = 'test-merchant';
    process.env.RF_BEAM_API_KEY = 'test-key';

    hqDb = wrap(makePool('resflow_hq_test'));
    await migrate(hqDb, { reset: true, quiet: true });
    await hqDb.query(`INSERT INTO hq_user (username, password_hash, name, role) VALUES ('owner', $1, 'เจ้าของ', 'OWNER')`,
        [await argon2.hash('test-password-1')]);
    hq = await buildApp({ db: hqDb, logger: false, argon2 });
    await hq.listen({ host: '127.0.0.1', port: 0 });
    url = `http://127.0.0.1:${hq.server.address().port}`;

    node0 = (await query('SELECT * FROM rf_node')).rows[0];
    br = node0.branch_id;
    endShift = await openShift(pool);
    outbox0 = (await query('SELECT COALESCE(max(id), 0)::bigint AS id FROM outbox')).rows[0].id;
    await query('UPDATE outbox SET synced_at = now() WHERE synced_at IS NULL');

    // แอปของสาขาแบบย่อ — เฉพาะ route ที่ช่อง relay เรียก (ไม่โหลดทั้งเซิร์ฟเวอร์)
    branchApp = Fastify({ logger: false });
    await branchApp.register(require('@fastify/cookie'));
    const helpers = registerOrders(branchApp, { pool, tx, query, branchId: () => br });
    registerTables(branchApp, { pool, tx, query, branchId: () => br, helpers });
    registerCharges(branchApp, { pool, tx, query, branchId: () => br, helpers });
    await branchApp.ready();

    await call('POST', '/api/hq/login', { username: 'owner', password: 'test-password-1' });
    const id = (await call('POST', '/api/hq/branches', { code: 'MAIN', name: 'สาขาหลัก' })).body.id;
    const pc = await call('POST', `/api/hq/branches/${id}/pair-code`);
    await pairWithHq({ query, tx }, { url, code: pc.body.pairCode });
    await drain();

    await query(`INSERT INTO app_setting (branch_id, key, layer, value) VALUES ($1, 'payBeamQr', 'BRANCH', 'true')
                 ON CONFLICT (branch_id, key, layer) DO UPDATE SET value = 'true'`, [br]);
    table = await tx(async (c) => (await saveTable(c, br, null, { label: 'RLY-' + crypto.randomBytes(2).toString('hex') }, STAFF)).id);
    visit = await tx((c) => openTable(c, br, table, { guests: 2 }, STAFF, { origin: 'http://lan:8080' }));
    relay = startRelay(deps());
});

test.after(async () => {
    if (relay) relay.stop();
    await endShift();
    await query(`UPDATE table_session SET status = 'CLOSED', closed_at = now() WHERE table_id = $1`, [table]);
    await query('UPDATE dining_table SET active = false WHERE id = $1', [table]);
    await query(`DELETE FROM app_setting WHERE branch_id = $1 AND layer = 'BRANCH' AND key IN ('payBeamQr', 'tableQrViaCloud')`, [br]);
    await query(`UPDATE rf_node SET hq_url = $1, hq_token = NULL, hq_branch_code = NULL, hq_paired_at = NULL, hq_config_rev = 0,
                        hq_last_push_at = NULL, hq_last_pull_at = NULL, hq_last_error = NULL`, [node0.hq_url]);
    await query('DELETE FROM outbox WHERE id > $1', [outbox0]);
    await new Promise((r) => setTimeout(r, 1500));       // ให้ long-poll รอบสุดท้ายหมดเวลาก่อนปิด
    await hq.close(); await hqDb.pool.end(); await branchApp.close(); await fake.close(); await pool.end();
});

test('มือถือเปิดใบ QR ผ่าน HQ ได้ผลเดียวกับเปิดในร้าน · สั่งเพิ่มผ่าน HQ เข้าครัวได้', async () => {
    const token = new URL(visit.qrUrl).searchParams.get('t');
    const direct = JSON.parse((await branchApp.inject({ method: 'GET', url: '/api/t/' + token })).body);
    await untilWaiting();
    const viaHq = await call('GET', `/r/MAIN/api/t/${token}`);
    assert.equal(viaHq.status, 200, JSON.stringify(viaHq.body));
    assert.equal(viaHq.body.table.label, direct.table.label);
    assert.equal(viaHq.body.tab.orderNo, direct.tab.orderNo);

    const menu = await call('GET', `/r/MAIN/api/t/${token}/menu`);
    assert.ok(menu.body.products.length > 0);
    const r = await call('POST', `/r/MAIN/api/t/${token}/rounds`, {
        clientUuid: crypto.randomUUID(), expectTotal: 59,
        cart: [{ productId: 'P-SK1', serveType: 'STD', qty: 1, mods: [{ optionId: 'MO-ST-SOUP' }, { optionId: 'MO-ND-GLASS' }, { optionId: 'MO-SC-MILD' }] }] });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.roundNo, 1);
    assert.equal((await query('SELECT count(*)::int AS n FROM order_item WHERE order_id = $1', [visit.orderId])).rows[0].n, 1);
});

test('ช่อง relay เปิดเฉพาะเส้นทางของใบ QR · สาขาที่ไม่รู้จัก → 404', async () => {
    const token = new URL(visit.qrUrl).searchParams.get('t');
    assert.equal((await call('POST', `/r/MAIN/api/t/${token}`, {})).status, 404);
    assert.equal((await call('GET', '/r/MAIN/api/t/short')).status, 404);
    assert.equal((await call('GET', `/r/MAIN/api/t/${token}/../../../api/bootstrap`)).status, 404);
    assert.equal((await call('GET', `/r/NOPE/api/t/${token}`)).status, 404);
});

test('ค่าตั้ง tableQrViaCloud → ลิงก์ในใบ QR ชี้ไป HQ พร้อมรหัสสาขา', async () => {
    await query(`INSERT INTO app_setting (branch_id, key, layer, value) VALUES ($1, 'tableQrViaCloud', 'BRANCH', 'true')
                 ON CONFLICT (branch_id, key, layer) DO UPDATE SET value = 'true'`, [br]);
    // เปิดโต๊ะใหม่ — ลิงก์ในใบ QR ต้องชี้ไป HQ
    const t2 = await tx(async (c) => (await saveTable(c, br, null, { label: 'RLY-' + crypto.randomBytes(2).toString('hex') }, STAFF)).id);
    const v2 = await tx((c) => openTable(c, br, t2, { guests: 1 }, STAFF, { origin: 'http://lan:8080' }));
    assert.ok(v2.qrUrl.startsWith(url + '/app/table.html?b=MAIN&t='), v2.qrUrl);
    await query(`UPDATE table_session SET status = 'CLOSED', closed_at = now() WHERE table_id = $1`, [t2]);
    await query('UPDATE dining_table SET active = false WHERE id = $1', [t2]);
});

test('Beam webhook ที่ HQ: ลายเซ็นผิด → 401 · ถูก → สาขาถาม Beam เอง → บิลเข้าครัว', async () => {
    relay.stop(); relay = null;
    const o = await tx((c) => createOrder(c, br, { clientUuid: crypto.randomUUID(), paymentMethod: 'QR', submitAs: 'WAITING_PAYMENT',
        cart: [{ productId: 'P-SK1', serveType: 'STD', qty: 1, mods: [{ optionId: 'MO-ST-SOUP' }, { optionId: 'MO-ND-GLASS' }, { optionId: 'MO-SC-MILD' }] }] }, KIOSK));
    const ch = await P.startCharge(br, { pool, tx, ctx: KIOSK, orderId: o.orderId, channel: 'QR', deviceId: 'KIOSK-01' });
    const ref = (await query('SELECT provider_ref FROM payment_charge WHERE id = $1', [ch.chargeId])).rows[0].provider_ref;
    await drain();                                              // HQ ต้องรู้ว่า charge นี้ของสาขาไหน
    await fetch(`http://127.0.0.1:${beamPort}/__control/charges/${ref}`, { method: 'POST',
        headers: { 'content-type': 'application/json' }, body: JSON.stringify({ status: 'SUCCEEDED' }) });

    const raw = JSON.stringify({ chargeId: ref, referenceId: ch.chargeId, status: 'SUCCEEDED' });
    assert.equal((await call('POST', '/webhooks/beam', raw, { 'x-beam-signature': signWebhook(raw, Buffer.from('x').toString('base64')) })).status, 401);
    const ok = await call('POST', '/webhooks/beam', raw, { 'x-beam-signature': signWebhook(raw, WEBHOOK_KEY), 'x-beam-event': 'charge.succeeded' });
    assert.equal(ok.status, 200, JSON.stringify(ok.body));

    const r = await relayOnce(deps({ waitSec: 0 }));
    assert.ok(r.jobs >= 1);
    assert.equal((await query('SELECT status FROM cf_order WHERE id = $1', [o.orderId])).rows[0].status, 'SENT_TO_KITCHEN');
    assert.equal((await query('SELECT status FROM payment_charge WHERE id = $1', [ch.chargeId])).rows[0].status, 'SUCCEEDED');
    const ev = (await hqDb.query('SELECT delivered_at FROM relay_event ORDER BY id DESC LIMIT 1')).rows[0];
    assert.ok(ev.delivered_at, 'สาขายืนยันรับแล้วต้องไม่ส่งซ้ำ');
});

test('สาขาไม่ได้ฟังช่อง relay (ออฟไลน์) → มือถือได้ 503 ข้อความอ่านรู้เรื่อง', async () => {
    await new Promise((r) => setTimeout(r, 4000));             // เกินช่วงผ่อนผัน (3 วิในเทสต์) หลังสาขารอรอบสุดท้าย
    const token = new URL(visit.qrUrl).searchParams.get('t');
    const r = await call('GET', `/r/MAIN/api/t/${token}`);
    assert.equal(r.status, 503);
    assert.match(r.body.error, /ติดต่อร้านไม่ได้/);
});

test('HQ แก้ค่าตั้งกลาง → สาขาได้งาน CONFIG ทันที (ไม่ต้องรอรอบ 20 วิ)', async () => {
    let kicked = 0;
    const waiting = relayOnce(deps({ waitSec: 5, kickPull: () => { kicked++; } }));
    await untilWaiting();
    assert.equal((await call('PUT', '/api/hq/settings', { key: 'qrTimeoutSec', value: 90 })).status, 200);
    const r = await waiting;
    assert.ok(r.jobs >= 1);
    assert.equal(kicked, 1);
});
