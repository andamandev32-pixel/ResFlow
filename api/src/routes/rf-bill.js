/**
 * ResFlow — ย้ายโต๊ะ และส่วนลดท้ายบิล
 * ══════════════════════════════════════════════════════════════════
 * ย้ายโต๊ะ: ย้ายการเข้าร้าน (table_session) ไปโต๊ะว่าง · บิล รอบ และใบ QR เดิมตามไปทั้งหมด
 * ส่วนลด: ท้ายบิลเท่านั้น · เก็บเป็นจำนวนบาท (เปอร์เซ็นต์คิดตอนกด) · total = subtotal − discount
 *         แคชเชียร์ให้เองได้ไม่เกิน cashierDiscountLimit · เกินกว่านั้นผู้จัดการต้องกด
 * ──────────────────────────────────────────────────────────────────
 */
'use strict';

const path = require('path');
const { publish } = require('./stream');
const { audit, touch, ApiError, settingsOf } = require('./orders');

const SHARED = path.join(__dirname, '..', '..', '..', 'shared');
const { CFPerms } = require(path.join(SHARED, 'cf-perms.js'));

// แก้ยอดได้เฉพาะตอนยังไม่มีอะไรกำลังเก็บเงินอยู่ — ระหว่างรอโอน/รอตรวจสลิปยอดต้องนิ่ง
const DISCOUNTABLE = ['OPEN_TAB', 'BILL_REQUESTED', 'ORDER_CONFIRMED', 'WAITING_CASH',
                      'PAYMENT_TIMEOUT', 'PAYMENT_FAILED'];

const round2 = (n) => Math.round(n * 100) / 100;

async function lockOrder(c, branchId, orderId) {
    const o = (await c.query(
        'SELECT * FROM cf_order WHERE id = $1 AND branch_id = $2 FOR UPDATE', [orderId, branchId])).rows[0];
    if (!o) throw new ApiError(404, 'ไม่พบบิล');
    return o;
}

async function moveTable(c, branchId, fromId, toId, ctx) {
    if (!toId) throw new ApiError(400, 'ต้องเลือกโต๊ะปลายทาง');
    if (toId === fromId) throw new ApiError(400, 'โต๊ะปลายทางต้องไม่ใช่โต๊ะเดิม');
    // ล็อกสองโต๊ะตามลำดับ id — สองเครื่องย้ายสวนกันจะไม่ค้าง
    const tables = (await c.query(
        'SELECT id, label, active FROM dining_table WHERE branch_id = $1 AND id = ANY($2) ORDER BY id FOR UPDATE',
        [branchId, [fromId, toId]])).rows;
    const from = tables.find((t) => t.id === fromId);
    const to = tables.find((t) => t.id === toId);
    if (!from || !to) throw new ApiError(404, 'ไม่พบโต๊ะ');
    if (!to.active) throw new ApiError(409, `โต๊ะ ${to.label} ปิดใช้งานอยู่`);

    const session = (await c.query(
        `SELECT id, order_id FROM table_session WHERE table_id = $1 AND status <> 'CLOSED' FOR UPDATE`,
        [fromId])).rows[0];
    if (!session) throw new ApiError(409, `โต๊ะ ${from.label} ไม่มีบิลเปิดอยู่`);
    const busy = (await c.query(
        `SELECT 1 FROM table_session WHERE table_id = $1 AND status <> 'CLOSED'`, [toId])).rows.length;
    if (busy) throw new ApiError(409, `โต๊ะ ${to.label} ไม่ว่าง`);

    await c.query('UPDATE table_session SET table_id = $2 WHERE id = $1', [session.id, toId]);
    await c.query(
        `UPDATE cf_order SET table_label = $2, rev = nextval('global_rev') WHERE id = $1`,
        [session.order_id, to.label]);
    await audit(c, branchId, {
        eventType: 'TABLE_MOVE', orderId: session.order_id, actorKind: ctx.actorKind,
        actorUserId: ctx.actorUserId, deviceId: ctx.deviceId, ip: ctx.ip,
        reason: `ย้ายโต๊ะ ${from.label} → ${to.label}`, payload: { from: fromId, to: toId },
    });
    await touch(c, branchId, 'orders', session.order_id, 'update');
    await touch(c, branchId, 'tables', fromId, 'update');
    await touch(c, branchId, 'tables', toId, 'update');
    return { orderId: session.order_id, tableId: toId, tableLabel: to.label };
}

/** input: { type: 'AMOUNT' | 'PERCENT', value, reason } · value 0 = เอาส่วนลดออก */
async function setDiscount(c, branchId, orderId, input, ctx) {
    const type = input.type === 'PERCENT' ? 'PERCENT' : 'AMOUNT';
    const value = Number(input.value);
    if (!Number.isFinite(value) || value < 0) throw new ApiError(400, 'ส่วนลดต้องเป็นตัวเลขไม่ติดลบ');
    if (type === 'PERCENT' && value > 100) throw new ApiError(400, 'ส่วนลดเกิน 100% ไม่ได้');
    const reason = String(input.reason || '').trim().slice(0, 200);
    if (value > 0 && !reason) throw new ApiError(400, 'ต้องระบุเหตุผลของส่วนลด');

    const o = await lockOrder(c, branchId, orderId);
    if (o.status === 'WAITING_PAYMENT' || o.status === 'PAYMENT_REVIEW') {
        throw new ApiError(409, 'บิลนี้กำลังรอชำระ — ยกเลิกการชำระก่อน แล้วค่อยให้ส่วนลด');
    }
    if (!DISCOUNTABLE.includes(o.status)) throw new ApiError(409, 'บิลนี้ให้ส่วนลดไม่ได้แล้ว');
    const charging = (await c.query(
        `SELECT 1 FROM payment_charge WHERE order_id = $1 AND status = 'PENDING'`, [orderId])).rows.length;
    if (charging) throw new ApiError(409, 'มีรายการเก็บเงินค้างอยู่ — ยกเลิกรายการนั้นก่อน');

    const subtotal = Number(o.subtotal);
    const discount = round2(type === 'PERCENT' ? subtotal * value / 100 : value);
    // ยอด 0 บาทไม่มีทางรับเงินหรือปิดบิลได้ — ไม่คิดเงินทั้งบิลให้ใช้ "ยกเลิกบิล"
    if (discount > 0 && discount >= subtotal) {
        throw new ApiError(400, 'ส่วนลดต้องน้อยกว่ายอดรวม — ถ้าไม่คิดเงินทั้งบิลให้ยกเลิกบิล');
    }

    if (ctx.user.role !== 'ADMIN' && ctx.user.role !== 'MANAGER') {
        const settings = await settingsOf(c, branchId);
        const limit = Number(settings.cashierDiscountLimit) || 0;
        if (discount > limit) {
            throw new ApiError(403, limit > 0
                ? `ส่วนลดเกิน ${limit} บาท — ให้ผู้จัดการเข้าสู่ระบบแล้วกดให้`
                : 'บัญชีนี้ให้ส่วนลดเองไม่ได้ — ให้ผู้จัดการเข้าสู่ระบบแล้วกดให้');
        }
    }

    const total = round2(subtotal - discount);
    await c.query(
        `UPDATE cf_order SET discount = $2, total = $3, rev = nextval('global_rev') WHERE id = $1`,
        [orderId, discount, total]);
    // QR ใบเก่าถือยอดเดิม — ปล่อยไว้ลูกค้าจะโอนผิดยอด
    await c.query('UPDATE payment_qr SET cancelled_at = now() WHERE order_id = $1 AND cancelled_at IS NULL', [orderId]);
    await audit(c, branchId, {
        eventType: 'DISCOUNT', orderId, actorKind: ctx.actorKind, actorUserId: ctx.actorUserId,
        deviceId: ctx.deviceId, ip: ctx.ip, reason: reason || 'เอาส่วนลดออก',
        payload: { type, value, before: Number(o.discount), discount, total },
    });
    await touch(c, branchId, 'orders', orderId, 'update');
    return { orderId, discount, total };
}

function registerBill(app, deps) {
    const { tx, branchId } = deps;
    const { context, requirePerm, handle } = deps.helpers;

    app.post('/api/tables/:id/move', handle(async (req) => {
        const ctx = await context(req);
        requirePerm(ctx, 'PAY_RECEIVE');
        const out = await tx((c) => moveTable(c, branchId(), req.params.id, (req.body || {}).toTableId, ctx));
        publish(branchId(), { entity: 'orders', op: 'update', id: out.orderId });
        publish(branchId(), { entity: 'tables', op: 'update', id: out.tableId });
        return out;
    }));

    app.post('/api/orders/:id/discount', handle(async (req) => {
        const ctx = await context(req);
        requirePerm(ctx, 'PAY_RECEIVE');
        const out = await tx((c) => setDiscount(c, branchId(), req.params.id, req.body || {}, ctx));
        publish(branchId(), { entity: 'orders', op: 'update', id: out.orderId });
        return out;
    }));
}

module.exports = { registerBill, moveTable, setDiscount };
