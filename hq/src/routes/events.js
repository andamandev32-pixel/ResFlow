/**
 * GET /api/hq/events — บอกหน้าเว็บ HQ ว่าค่าตั้งเปลี่ยน (SSE · แบบเดียวกับ /api/stream ของสาขา)
 * ส่งแค่สัญญาณ ไม่ส่งข้อมูล — หน้าเว็บดึง /api/hq/settings เอง
 * ผู้ฟังอยู่ในหน่วยความจำ → HQ เครื่องเดียว (เหมือนคิว relay)
 */
'use strict';
const { handle } = require('../lib');
const { requireUser } = require('./auth');

function registerEvents(app, ctx) {
    const clients = new Set();
    ctx.notify = () => {
        for (const raw of clients) {
            try { raw.write('event: change\ndata: {}\n\n'); } catch { /* ปิดไปแล้ว */ }
        }
    };

    app.get('/api/hq/events', handle(async (req, reply) => {
        await requireUser(ctx.db, req);
        reply.hijack();
        reply.raw.writeHead(200, {
            'Content-Type': 'text/event-stream; charset=utf-8',
            'Cache-Control': 'no-store, no-transform',
            Connection: 'keep-alive',
            'X-Accel-Buffering': 'no',          // nginx ห้าม buffer ไม่งั้นสัญญาณไม่ถึง
        });
        reply.raw.write('retry: 3000\n\n');
        clients.add(reply.raw);
        const ping = setInterval(() => reply.raw.write(': ping\n\n'), 20000);
        reply.raw.on('close', () => { clearInterval(ping); clients.delete(reply.raw); });
    }));

    // ปิดเซิร์ฟเวอร์ต้องไม่ค้างรอการเชื่อมต่อที่เปิดยาว
    app.addHook('preClose', async () => { for (const raw of clients) raw.end(); });
}

module.exports = { registerEvents };
