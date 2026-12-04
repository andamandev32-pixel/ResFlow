/**
 * ResFlow — ปิดรายการอัตโนมัติ (บิลจ่ายก่อนที่ส่งมอบแล้วแต่พนักงานลืมกดปิด)
 * ------------------------------------------------------------
 * SERVED → COMPLETED ผ่าน transition() เท่านั้น (ผัง · เวลา · audit · SSE ครบเหมือนคนกด)
 * ผู้กระทำคือ SYSTEM · ตั้งเวลาที่ค่าตั้ง autoCompleteServedMin (0 = ปิดเอง)
 */
'use strict';

const EVERY_MS = 60 * 1000;

function startAutoComplete({ query, tx, branchId, publish, log }) {
    let busy = false;
    const tick = async () => {
        if (busy) return;
        busy = true;
        try {
            const bid = branchId();
            const mins = Number((await tx((c) => require('./routes/orders').settingsOf(c, bid))).autoCompleteServedMin);
            if (!(mins > 0)) return;
            const rows = (await query(
                `SELECT id FROM cf_order
                  WHERE branch_id = $1 AND status = 'SERVED' AND service_mode = 'PAY_FIRST'
                    AND served_at < now() - ($2::int * interval '1 minute')
                  ORDER BY served_at LIMIT 50`, [bid, mins])).rows;
            for (const r of rows) {
                try {
                    const { transition } = require('./routes/orders');
                    await tx((c) => transition(c, bid, r.id, 'COMPLETED', { auto: true },
                        { user: null, actorKind: 'SYSTEM', actorUserId: null, deviceId: null, ip: null }));
                    if (publish) publish(bid, { entity: 'orders', op: 'update', id: r.id });
                } catch (err) {
                    // 409 = มีคนปิดไปก่อนแล้ว ไม่ใช่ปัญหา
                    if (!err || err.status !== 409) log.warn(`[auto-complete] ${r.id}: ${err && err.message}`);
                }
            }
        } catch (err) {
            log.warn(`[auto-complete] ${err.message}`);
        } finally {
            busy = false;
        }
    };
    const timer = setInterval(tick, EVERY_MS);
    timer.unref && timer.unref();
    return { stop: () => clearInterval(timer), tick };
}

module.exports = { startAutoComplete };
