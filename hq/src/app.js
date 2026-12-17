/**
 * ResFlow HQ — ประกอบแอป (แยกจาก server.js เพื่อให้เทสต์สร้างแอปบนฐานทดสอบได้)
 *   const app = await buildApp({ db, logger: false })
 */
'use strict';
const path = require('path');
const fs = require('fs');
const Fastify = require('fastify');
const { registerAuth } = require('./routes/auth');
const { registerBranches } = require('./routes/branches');
const { registerIngest } = require('./routes/ingest');
const { registerConfig } = require('./routes/config');
const { registerReports } = require('./routes/reports');
const { registerRelay } = require('./routes/relay');
const { registerMedia } = require('./routes/media');
const { registerEvents } = require('./routes/events');

const ROOT = path.resolve(__dirname, '..', '..');

async function buildApp({ db, logger, argon2 }) {
    const app = Fastify({
        logger: logger === undefined ? { level: 'info' } : logger,
        trustProxy: true,                 // ตอนขึ้นโฮสต์จริงอยู่หลัง reverse proxy/HTTPS
        bodyLimit: 1024 * 1024,
    });
    await app.register(require('@fastify/cookie'));
    // เก็บ raw body ไว้ด้วย — ลายเซ็น webhook ของ Beam คำนวณจากตัวอักษรเดิม ไม่ใช่ JSON ที่ parse แล้ว
    app.addContentTypeParser('application/json', { parseAs: 'string' }, (req, body, done) => {
        req.rawBody = body;
        if (!body) return done(null, {});
        try { done(null, JSON.parse(body)); } catch (err) { err.statusCode = 400; done(err); }
    });
    // ข้อมูลจาก API เปลี่ยนตลอด (ยอดเข้ามาตามรอบซิงก์) — ห้ามเบราว์เซอร์/พร็อกซีเก็บไว้ตอบซ้ำ
    app.addHook('onSend', async (req, reply, payload) => {
        if (/^\/(api|config|ingest|relay|pair|r)\//.test(req.url)) reply.header('Cache-Control', 'no-store');
        return payload;
    });

    app.get('/health', async () => ({ ok: true, service: 'resflow-hq', time: new Date().toISOString() }));

    const ctx = { db, hooks: {}, argon2 };
    registerAuth(app, ctx);
    registerEvents(app, ctx);          // ก่อน ingest/config — สองตัวนั้นเรียก ctx.notify
    registerBranches(app, ctx);
    registerIngest(app, ctx);
    registerConfig(app, ctx);
    registerReports(app, ctx);
    registerRelay(app, ctx);
    registerMedia(app, ctx);

    // ── หน้าเว็บ HQ + ของที่ใช้ร่วมกับสาขา (design system · shared) ──
    const staticPlugin = require('@fastify/static');
    // HQ_WEB_PATH = ซ่อนหน้าผู้ดูแลไว้ที่ที่อยู่อื่น (ลูกค้าเห็นโดเมนจากลิงก์ QR) — แค่ทำให้หาไม่เจอ ไม่ใช่ตัวกันเข้า
    const webPath = String(process.env.HQ_WEB_PATH || '').replace(/^\/+|\/+$/g, '') || 'hq';
    if (!/^[a-z0-9-]+$/.test(webPath) || ['app', 'shared', 'design-system-2', 'api', 'config', 'ingest', 'relay', 'pair', 'r', 'health'].includes(webPath)) {
        throw new Error('HQ_WEB_PATH ใช้ได้เฉพาะ a-z 0-9 - และต้องไม่ชนกับเส้นทางของระบบ');
    }
    await app.register(staticPlugin, { root: path.join(ROOT, 'hq', 'web'), prefix: `/${webPath}/` });
    await app.register(staticPlugin, { root: path.join(ROOT, 'design-system-2'), prefix: '/design-system-2/', decorateReply: false });
    await app.register(staticPlugin, { root: path.join(ROOT, 'shared'), prefix: '/shared/', decorateReply: false });
    // รูปเมนูที่มากับแอป (imageUrl แบบ img/menu/…) — ตัวอย่างในหน้า HQ และมือถือที่เปิดใบ QR ผ่านคลาวด์
    await app.register(staticPlugin, { root: path.join(ROOT, 'app', 'img', 'menu'), prefix: '/app/img/menu/', decorateReply: false });
    // ไฟล์ของแอปสาขาที่ HQ ใช้ด้วย — ระบุทีละไฟล์ ไม่เปิดทั้งโฟลเดอร์ app/
    // + หน้าใบ QR ของลูกค้า (table.html) สำหรับมือถือที่เปิดผ่านคลาวด์ (P6 relay)
    const CSS = 'text/css; charset=utf-8', JS = 'application/javascript; charset=utf-8';
    const APP_FILES = {
        'css/ds-cafeflow-theme.css': CSS, 'css/rf-order.css': CSS, 'css/rf-brand.css': CSS, 'css/rf-table.css': CSS, 'css/cf-app.css': CSS,
        'js/rf-order-panel.js': JS, 'js/cf-kiosk-art.js': JS, 'js/cf-table.js': JS,
        'css/rf-tabs.css': CSS, 'js/rf-tabs.js': JS,
        'css/rf-pages-customer.css': CSS,          // สไตล์หน้าสั่งอาหารของลูกค้า (table.html) — ขาดไฟล์นี้หน้าจะไม่มีสไตล์การ์ดรูป
        'vendor/datatables/jquery-3.7.1.min.js': JS, 'vendor/datatables/dataTables-2.1.8.min.js': JS,
        'vendor/datatables/dataTables-2.1.8.min.css': CSS, 'js/page-table.js': JS, 'table.html': 'text/html; charset=utf-8',
        'img/brand/logo.png': 'image/png', 'img/brand/resflow-mark.png': 'image/png',
        // ฟอนต์ Anuphan (ds-cafeflow-theme.css @import rf-fonts.css)
        'css/rf-fonts.css': CSS,
        'fonts/anuphan-thai.woff2': 'font/woff2', 'fonts/anuphan-latin.woff2': 'font/woff2',
        'fonts/anuphan-latin-ext.woff2': 'font/woff2', 'fonts/anuphan-vietnamese.woff2': 'font/woff2',
    };
    for (const [f, type] of Object.entries(APP_FILES)) {
        app.get('/app/' + f, (req, reply) => reply.type(type).send(fs.createReadStream(path.join(ROOT, 'app', f))));
    }
    if (webPath === 'hq') {
        app.get('/', (req, reply) => reply.redirect('/hq/'));
    } else {
        app.get('/', (req, reply) => reply.code(404).type('text/plain; charset=utf-8').send('ไม่พบหน้านี้'));
        app.get('/' + webPath, (req, reply) => reply.redirect(`/${webPath}/`));
    }
    app.decorate('hq', ctx);
    return app;
}

module.exports = { buildApp };
