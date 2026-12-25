/**
 * ResFlow — เซิร์ฟเวอร์ในร้าน
 * ══════════════════════════════════════════════════════════════════
 * แหล่งความจริงของ "วันทำการ" ทั้งหมด · คลาวด์เป็นแค่สำเนาอ่านอย่างเดียว
 * เครื่องทุกเครื่องในร้าน (คีออสก์ แคชเชียร์ จอครัว) คุยกับตัวนี้ผ่าน LAN
 *
 *   npm run dev     รันแบบ --watch
 *   npm start       รันปกติ
 *
 * ⚠️ ห้ามเปิดพอร์ตนี้ออกอินเทอร์เน็ต — ระบบออกแบบให้อยู่หลัง LAN เท่านั้น
 */
'use strict';

// เวลาที่พิมพ์ลงสลิป/ใบเสร็จ/รายงานเป็นเวลาไทยเสมอ แม้ Windows ของเครื่องจะตั้งเขตเวลาอื่น
process.env.TZ = 'Asia/Bangkok';
const path = require('path');
const fastify = require('fastify');
const { loadEnv, ROOT } = require('./env');
const { pool, query, tx, waitReady } = require('./db/pool');
const { buildSnapshot } = require('./routes/bootstrap');
const { registerStream, publish } = require('./routes/stream');
const { registerAuth } = require('./routes/auth');
const { registerOrders } = require('./routes/orders');
const { registerAdmin } = require('./routes/admin');
const { registerPayments } = require('./routes/payments');
const { registerReports } = require('./routes/reports');
const { registerMedia } = require('./routes/media');
const { registerDevices } = require('./routes/devices');
const { registerDisplay } = require('./routes/display');
const { startWorker } = require('./print/worker');

loadEnv();

const app = fastify({
    logger: {
        level: process.env.LOG_LEVEL || 'info',
        transport: process.env.NODE_ENV === 'production' ? undefined
            : { target: 'pino-pretty', options: { translateTime: 'HH:MM:ss', ignore: 'pid,hostname' } },
    },
    // คีออสก์ส่งตะกร้าที่มีหลายรายการ แต่ไม่ควรมีใครยิงก้อนใหญ่กว่านี้
    bodyLimit: 1024 * 512,
});

app.register(require('@fastify/cookie'));
// รูปสินค้าอัปจากเครื่องได้ — ขนาดสูงสุดคุมไว้ที่ตัว route อีกชั้น
app.register(require('@fastify/multipart'), { limits: { fileSize: 12 * 1024 * 1024, files: 1 } });

/* ── หาสาขาปัจจุบัน — ร้านเดียวก่อน แต่ทุก query ผูก branch_id ไว้แล้ว ── */
let BRANCH_ID = null;
async function resolveBranch() {
    const code = process.env.RF_BRANCH_CODE || 'MAIN';
    const r = await query('SELECT id FROM branch WHERE code = $1', [code]);
    if (!r.rows.length) {
        throw new Error(`ไม่พบสาขารหัส "${code}" — รัน npm run seed ก่อน`);
    }
    BRANCH_ID = r.rows[0].id;

    // ฐานหนึ่งก้อน = สาขาเดียว (migration 004) — ชี้ RF_BRANCH_CODE ผิดฐานต้องไม่สตาร์ท
    // ไม่งั้นออเดอร์ของสาขาหนึ่งจะไปลงฐานของอีกสาขา แล้วซิงก์ขึ้น HQ ผิดที่ทั้งก้อน
    const node = (await query('SELECT branch_id FROM rf_node')).rows[0];
    if (!node) {
        await query('INSERT INTO rf_node (branch_id) VALUES ($1)', [BRANCH_ID]);
    } else if (node.branch_id !== BRANCH_ID) {
        const other = (await query('SELECT code FROM branch WHERE id = $1', [node.branch_id])).rows[0];
        throw new Error(`ฐานนี้เป็นของสาขา "${other ? other.code : node.branch_id}" แต่ตั้ง RF_BRANCH_CODE="${code}" — ตรวจ .env`);
    }
    return BRANCH_ID;
}

/* ── เสิร์ฟหน้าเว็บจากเซิร์ฟเวอร์เดียวกัน ──
   ระหว่างพัฒนายังเปิดผ่าน python -m http.server ได้อยู่ แต่ในร้านจริง
   ทุกอย่างต้องมาจาก origin เดียว ไม่งั้น cookie ของ session ข้ามพอร์ตไม่ได้ */
async function registerStatic() {
    let staticPlugin;
    try { staticPlugin = require('@fastify/static'); } catch { return false; }

    // ★ ทับ cf-config.js ของ static ด้วยรุ่นที่ชี้ไปหลังบ้าน api
    //   หน้าเว็บที่เสิร์ฟจากเซิร์ฟเวอร์ในร้านจึงใช้ข้อมูลจริงเสมอ ส่วนชุดเดียวกัน
    //   ที่เปิดด้วย static server ธรรมดายังเป็นเดโมบน localStorage เหมือนเดิม
    //   (ต้องมาก่อน register static ไม่งั้นไฟล์จริงชนะ)
    app.get('/app/js/cf-config.js', (req, reply) => {
        reply.type('application/javascript; charset=utf-8')
            .header('Cache-Control', 'no-store')
            .send("/* เสิร์ฟโดยเซิร์ฟเวอร์ในร้าน */\nwindow.CF_BACKEND = 'api';\n");
    });
    await app.register(staticPlugin, { root: path.join(ROOT, 'app'), prefix: '/app/' });
    await app.register(staticPlugin, {
        root: path.join(ROOT, 'shared'), prefix: '/shared/', decorateReply: false,
    });
    await app.register(staticPlugin, {
        root: path.join(ROOT, 'design-system-2'), prefix: '/design-system-2/', decorateReply: false,
    });
    // รูปสินค้าที่อัปโหลดไว้ — ชื่อไฟล์เป็น sha256 ของเนื้อไฟล์
    // เนื้อไม่มีวันเปลี่ยนภายใต้ชื่อเดิม จึงให้เบราว์เซอร์ cache ได้ยาว ๆ
    const mediaRoot = path.join(ROOT, 'data', 'media');
    require('fs').mkdirSync(mediaRoot, { recursive: true });
    await app.register(staticPlugin, {
        root: mediaRoot, prefix: '/media/', decorateReply: false,
        maxAge: 31536000000, immutable: true,
    });
    return true;
}

/* ══════════════════════════════════════════════════════════════════
   ROUTES
   ══════════════════════════════════════════════════════════════════ */

/** คีออสก์เรียกทุก 5 วินาที — หลุดเกิน 30 วิแล้วมันจะขึ้นหน้า "สั่งที่เคาน์เตอร์" */
app.get('/api/health', async () => {
    const t0 = Date.now();
    await query('SELECT 1');
    return { ok: true, db: Date.now() - t0, time: new Date().toISOString() };
});

app.get('/api/bootstrap', async (req, reply) => {
    // ★ ต้องเป็นพนักงานที่ล็อกอิน หรืออุปกรณ์ที่จับคู่แล้วเท่านั้น
    //   ก้อนนี้มีทั้งยอดขาย รายชื่อพนักงาน และค่าตั้งของร้าน — ก่อนหน้านี้เปิดให้
    //   ใครก็ได้ที่อยู่บน LAN อ่าน ซึ่งเป็นช่องเดียวกับที่ปิดไปแล้วฝั่งการเขียน
    const { currentUser } = require('./routes/auth');
    const { currentDevice } = require('./routes/devices');
    const user = await currentUser(query, req);
    const dev = user ? null : await currentDevice(query, req);

    // จอแสดงคิวถูกกันออกโดยตั้งใจ — มันเป็นทีวีที่แขวนให้คนทั้งร้านเห็นและ
    // เสียบทิ้งไว้โดยไม่มีใครดูแล ไม่ควรถือยอดขายกับรายชื่อพนักงานไว้ในเครื่อง
    // จอใช้ /api/display ที่ส่งเฉพาะเลขคิวกับสถานะแทน
    const NEEDS_SNAPSHOT = ['KIOSK', 'CASHIER', 'KDS'];
    if (!user && !(dev && NEEDS_SNAPSHOT.includes(dev.kind))) {
        return reply.code(401).send({ error: 'ต้องเข้าสู่ระบบ หรือจับคู่อุปกรณ์ก่อน' });
    }

    const hours = Math.min(parseInt(req.query.hours || '24', 10) || 24, 168);
    const client = await pool.connect();
    try {
        // อ่านทั้งหมดเป็นภาพ ณ จุดเวลาเดียว — ไม่งั้นได้ออเดอร์ที่ยังไม่มีรายการสินค้า
        // เพราะมีคนสั่งของแทรกระหว่างที่เรากำลังไล่อ่านทีละตาราง
        await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
        // ต้นทุนเป็นความลับของร้าน — ส่งให้เฉพาะพนักงานที่มีสิทธิ์ PRICE_EDIT (ไม่ส่งให้คีออสก์/จอครัว)
        const { CFPerms } = require('../../shared/cf-perms.js');
        const snap = await buildSnapshot(client, BRANCH_ID, {
            hours, deviceId: dev ? dev.id : null,
            withCost: !!(user && CFPerms.can(user.role, 'PRICE_EDIT')),
        });
        await client.query('COMMIT');
        return snap;
    } catch (err) {
        try { await client.query('ROLLBACK'); } catch { /* connection ตายไปแล้ว */ }
        throw err;
    } finally {
        client.release();
    }
});

/** อุปกรณ์รายงานตัว — สถานะ ONLINE/OFFLINE บนหน้าภาพรวมมาจากตรงนี้เท่านั้น */
app.post('/api/devices/:id/heartbeat', async (req, reply) => {
    // เครื่องรายงานได้เฉพาะตัวเอง และต้องจับคู่แล้ว — ไม่งั้นใครก็ทำให้เครื่อง
    // ที่ปิดอยู่ดูเหมือนออนไลน์ได้ ซึ่งทำให้หน้าภาพรวมโกหก
    const { currentDevice, clientIp } = require('./routes/devices');
    const dev = await currentDevice(query, req);
    const { currentUser } = require('./routes/auth');
    const user = dev ? null : await currentUser(query, req);
    if (!dev && !user) return reply.code(401).send({ error: 'อุปกรณ์นี้ยังไม่ได้จับคู่' });
    if (dev && dev.id !== req.params.id) {
        return reply.code(403).send({ error: 'รายงานสถานะแทนเครื่องอื่นไม่ได้' });
    }

    const r = await query(
        `UPDATE device d SET last_seen_at = now(), ip = COALESCE($2::inet, d.ip)
           FROM (SELECT id, ip, last_seen_at FROM device WHERE id = $1 AND branch_id = $3 FOR UPDATE) old
          WHERE d.id = old.id
          RETURNING (d.ip IS DISTINCT FROM old.ip OR old.last_seen_at IS NULL
                     OR old.last_seen_at < now() - interval '90 seconds') AS changed`,
        [req.params.id, clientIp(req), BRANCH_ID]);
    if (!r.rows.length) return reply.code(404).send({ error: 'ไม่พบอุปกรณ์นี้' });
    // แจ้งจอเฉพาะตอน IP เปลี่ยนหรือเพิ่งกลับมาออนไลน์ — แจ้งทุกครั้งจะทำให้ทุกจอดึงข้อมูลใหม่ถี่ ๆ
    if (r.rows[0].changed) publish(BRANCH_ID, { entity: 'devices', op: 'update', id: req.params.id });
    return { ok: true };
});

// SSE บอก id ของทุกออเดอร์ที่เปลี่ยน — เฉพาะพนักงานที่ล็อกอินหรืออุปกรณ์ที่จับคู่แล้ว
registerStream(app, () => BRANCH_ID, async (req) => {
    const { currentUser } = require('./routes/auth');
    const { currentDevice } = require('./routes/devices');
    return !!((await currentUser(query, req)) || (await currentDevice(query, req)));
});
registerAuth(app, { query, tx, branchId: () => BRANCH_ID });
const helpers = registerOrders(app, { pool, tx, query, branchId: () => BRANCH_ID });
registerAdmin(app, { pool, tx, query, branchId: () => BRANCH_ID, helpers });
{   // หมวด · กลุ่มตัวเลือก · ลำดับสินค้า · ปรับราคาหลายรายการ — ทุกคำสั่งตรวจ assertBranchOwned
    const { registerCatalog, registerProductTools } = require('./routes/catalog');
    registerCatalog(app, { pool, tx, query, branchId: () => BRANCH_ID, helpers });
    registerProductTools(app, { pool, tx, query, branchId: () => BRANCH_ID, helpers });
}
registerPayments(app, { pool, tx, query, branchId: () => BRANCH_ID, helpers });
registerReports(app, { pool, tx, query, branchId: () => BRANCH_ID, helpers });
require('./routes/rf-reports-extra').registerReportsExtra(app, { pool, tx, query, branchId: () => BRANCH_ID, helpers });
registerMedia(app, { query, branchId: () => BRANCH_ID, root: ROOT, helpers });
registerDevices(app, { query, branchId: () => BRANCH_ID, helpers });
registerDisplay(app, { query, branchId: () => BRANCH_ID, helpers });
const { registerTables } = require('./routes/tables');
registerTables(app, { pool, tx, query, branchId: () => BRANCH_ID, helpers });
const { registerBill } = require('./routes/rf-bill');
registerBill(app, { tx, branchId: () => BRANCH_ID, helpers });
require('./routes/rf-walkin').registerWalkIn(app, { tx, branchId: () => BRANCH_ID, helpers });
const { registerCharges } = require('./routes/charges');
const { registerVoice } = require('./routes/voice');
registerVoice(app, { root: ROOT });
// HQ (P6) — kick ถูกต่อหลังตัวซิงก์เริ่มทำงาน
let hqSync = null;
const { registerSync } = require('./routes/sync');
registerSync(app, { query, tx, branchId: () => BRANCH_ID, helpers, kick: () => hqSync && hqSync.kick() });
registerCharges(app, { pool, tx, query, branchId: () => BRANCH_ID, helpers });
require('./routes/rf-front').registerFront(app, { pool, tx, query, branchId: () => BRANCH_ID, helpers });
require('./routes/rf-ops').registerOps(app, { query, branchId: () => BRANCH_ID, helpers });
require('./routes/rf-printers').registerPrinters(app, { query, tx, branchId: () => BRANCH_ID, helpers });

/* ══════════════════════════════════════════════════════════════════ */

async function start() {
    await waitReady();
    await resolveBranch();
    const hasStatic = await registerStatic();

    const port = parseInt(process.env.PORT || '8080', 10);
    const host = process.env.HOST || '0.0.0.0';
    await app.listen({ port, host });

    // ให้สคริปต์ ops รู้ว่าโปรเซสไหนคือ API ของเรา ก่อนจะสั่งปิดพอร์ต
    try {
        const fs = require('fs');
        fs.mkdirSync(path.join(ROOT, 'logs'), { recursive: true });
        fs.writeFileSync(path.join(ROOT, 'logs', `api-${port}.pid`), String(process.pid));
    } catch (err) { app.log.warn(`เขียนไฟล์ pid ไม่สำเร็จ: ${err.message}`); }

    // ถามสถานะการจ่ายจาก Beam (เครื่องสาขาเป็นฝ่ายถาม — ไม่รอ webhook)
    const { startPaymentPoller } = require('./payments/poller');
    startPaymentPoller({ pool, tx }, () => BRANCH_ID, {
        publish, onError: (err) => app.log.warn(`[beam] ถามสถานะไม่สำเร็จ: ${err.message}`),
    });
    // ส่งมอบแล้วลืมกดปิดรายการ → ปิดให้เองตามค่าตั้ง autoCompleteServedMin
    require('./orders-auto').startAutoComplete({ query, tx, branchId: () => BRANCH_ID, publish, log: app.log });
    if (!require('./payments/beam-client').configured()) {
        app.log.info('ยังไม่ได้ตั้งค่าบัญชี Beam (RF_BEAM_MERCHANT_ID / RF_BEAM_API_KEY) — ใช้ได้เฉพาะเงินสดและ QR ของร้าน');
    }

    // ตัวเดินคิวพิมพ์ — เริ่มหลังรู้สาขาแล้วเท่านั้น
    startWorker(pool, () => BRANCH_ID, {
        onDone: (job, ok, err) => {
            if (!ok) app.log.warn(`[print] งาน ${job.id} (${job.doc_type}) ล้ม: ${err}`);
        },
    });

    // ซิงก์กับคลาวด์ HQ — ยังไม่จับคู่ก็เริ่มไว้ (เช็กเองทุก 30 วิ) · HQ ล่มไม่กระทบการขาย
    if (process.env.RF_HQ_SYNC !== '0') {
        const { startHqSync } = require('./sync/worker');
        hqSync = startHqSync({ query, tx, publish, log: app.log, app, payDeps: { pool, tx } });
    }

    app.log.info(`สาขา ${process.env.RF_BRANCH_CODE || 'MAIN'} = ${BRANCH_ID}`);
    if (!hasStatic) app.log.warn('ไม่ได้ลง @fastify/static — หน้าเว็บยังต้องเปิดผ่านเซิร์ฟเวอร์เดิม');
}

if (require.main === module) {
    start().catch((err) => {
        console.error('สตาร์ทไม่สำเร็จ:', err.message);
        process.exit(1);
    });
}

module.exports = { app, start, resolveBranch, branchId: () => BRANCH_ID };
