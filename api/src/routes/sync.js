/**
 * ResFlow — การเชื่อมกับ HQ ฝั่งสาขา (P6) · ผู้จัดการขึ้นไป
 *   GET  /api/sync/status          สถานะซิงก์ (ไม่มี token)
 *   POST /api/sync/pair {url,code} จับคู่กับ HQ แล้ว resync
 *   POST /api/sync/resync          ส่งทั้งฐานขึ้นใหม่ (ปลอดภัย: HQ รับเฉพาะรุ่นที่ใหม่กว่า)
 */
'use strict';
const { syncStatus } = require('../sync/worker');
const { pairWithHq } = require('../sync/pair');
const { resync } = require('../sync/resync');
const { ApiError } = require('./orders');

function registerSync(app, { query, tx, branchId, helpers, kick }) {
    const { context, requirePerm, handle } = helpers;

    app.get('/api/sync/status', handle(async (req) => {
        requirePerm(await context(req), 'MENU_EDIT');
        return syncStatus({ query });
    }));

    app.post('/api/sync/pair', handle(async (req) => {
        requirePerm(await context(req), 'MENU_EDIT');
        const b = req.body || {};
        try {
            const out = await pairWithHq({ query, tx }, { url: b.url, code: b.code });
            if (kick) kick();
            return out;
        } catch (err) {
            if (err.status !== undefined) throw new ApiError(err.status >= 400 ? err.status : 502, err.message);
            throw err;
        }
    }));

    app.post('/api/sync/resync', handle(async (req) => {
        requirePerm(await context(req), 'MENU_EDIT');
        const counts = await tx((c) => resync(c, branchId()));
        if (kick) kick();
        return { queued: Object.values(counts).reduce((a, b) => a + b, 0) };
    }));
}

module.exports = { registerSync };
