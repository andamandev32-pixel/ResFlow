/**
 * ResFlow HQ — ประกอบแอป (แยกจาก server.js เพื่อให้เทสต์สร้างแอปบนฐานทดสอบได้)
 *   const app = await buildApp({ db, logger: false })
 */
'use strict';
const Fastify = require('fastify');
const { registerAuth } = require('./routes/auth');
const { registerBranches } = require('./routes/branches');
const { registerIngest } = require('./routes/ingest');
const { registerConfig } = require('./routes/config');

async function buildApp({ db, logger, argon2 }) {
    const app = Fastify({
        logger: logger === undefined ? { level: 'info' } : logger,
        trustProxy: true,                 // ตอนขึ้นโฮสต์จริงอยู่หลัง reverse proxy/HTTPS
        bodyLimit: 1024 * 1024,
    });
    await app.register(require('@fastify/cookie'));

    app.get('/health', async () => ({ ok: true, service: 'resflow-hq', time: new Date().toISOString() }));

    const ctx = { db, hooks: {}, argon2 };
    registerAuth(app, ctx);
    registerBranches(app, ctx);
    registerIngest(app, ctx);
    registerConfig(app, ctx);
    app.decorate('hq', ctx);
    return app;
}

module.exports = { buildApp };
