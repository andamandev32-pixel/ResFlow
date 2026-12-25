/**
 * ResFlow — รายงานเพิ่มเติม (ยกจาก cafeflow แล้วปรับให้เข้ากับหลายสาขา / รูปแบบบริการ / Beam)
 *   GET  /api/reports/days                    รายงานตามช่วงวันทำการ (หน้ารายงาน)
 *   GET  /api/reports/receipts                รายการใบเสร็จ (แบ่งหน้า / all=1 สำหรับ CSV)
 *   GET  /api/reports/slip-accuracy           ความแม่นของการตรวจสลิป (migration 012)
 *   GET  /api/reports/shift/:id/print-preview พรีวิวใบปิดรอบ (บิตแมปชุดเดียวกับที่พิมพ์)
 *   POST /api/reports/shift/:id/print         พิมพ์ใบปิดรอบเข้าคิวเครื่องพิมพ์ (doc_type CLOSING)
 *
 * "ขายแล้ว" ใช้ SOLD จาก reports.js ตัวเดียวกัน — ห้ามนิยามซ้ำที่นี่
 * (HQ ก็นับด้วยรายการเดียวกัน — แก้ที่หนึ่งต้องแก้ทุกที่)
 */
'use strict';
const { ApiError } = require('./orders');
const { SOLD, summarize, cashControl, REFUND_DAY, MOVED_DAY, itemSold } = require('./reports');

const n = (v) => (v == null ? 0 : Number(v));
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const MODE_LABEL = { PAY_FIRST: 'จ่ายก่อน', OPEN_TABLE: 'เปิดโต๊ะ' };

/* ── ใบปิดรอบ (บิตแมป) — ใบเสร็จ/สลิปเป็นไทยเสมอ ── */
const money = (v) => Number(v || 0).toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const dateTime = (d) => new Date(d).toLocaleString('th-TH', { dateStyle: 'medium', timeStyle: 'short' });

function closingSlip({ shift, branch, width = '80mm', dots, summary: k, cash: cc, staff }) {
    const { createSheet, toBits, WIDTH } = require('../print/raster');
    const W = dots || WIDTH[width] || WIDTH['80mm'];
    const s = createSheet(W);
    const base = 21;
    const blank = '________';

    s.line(branch.name_th, { size: 26, bold: true, align: 'center' });
    s.line('ใบสรุปปิดรอบการขาย', { size: base, align: 'center' });
    if (shift.status === 'OPEN') s.line('(ยังไม่ปิดรอบ — ฉบับตัวอย่าง)', { size: 17, align: 'center' });
    s.rule();
    s.row('รหัสรอบ', shift.id, { size: base });
    s.row('เปิดรอบ', dateTime(shift.opened_at), { size: base });
    s.row('ปิดรอบ', shift.closed_at ? dateTime(shift.closed_at) : '—', { size: base });
    s.row('ผู้รับผิดชอบ', staff || '—', { size: base });
    s.rule({ dashed: true });
    s.row('ยอดขายเงินสด', money(k.cash), { size: base });
    s.row('ยอดขาย QR / บัตร', money(k.sales - k.cash), { size: base });
    s.row('จำนวนบิล', String(k.orderCount), { size: base });
    s.row('ยอดขายรวม', '฿' + money(k.sales), { size: base + 4, bold: true });
    s.rule({ dashed: true });
    s.row(`ยกเลิก (${k.cancelledCount})`, money(k.cancelledAmount), { size: base });
    s.row(`คืนเงิน (${k.refundedCount})`, money(k.refundedAmount), { size: base });
    s.rule({ dashed: true });
    s.line('การควบคุมเงินสด', { size: base, bold: true });
    s.row('เงินตั้งต้น', money(cc.opening), { size: base });
    s.row('ขายเงินสด', money(cc.cashSales), { size: base });
    if (cc.cashRefunds > 0) s.row('คืนเงินบิลรอบก่อน', '-' + money(cc.cashRefunds), { size: base });
    s.row('ควรมี', money(cc.expected), { size: base + 2, bold: true });
    s.row('นับได้จริง', cc.actual == null ? blank : money(cc.actual), { size: base });
    s.row('ผลต่าง', cc.difference == null ? blank : money(cc.difference), { size: base + 2, bold: true });
    if (shift.close_note) s.wrap('หมายเหตุ: ' + shift.close_note, { size: 17, lh: 1.35 });
    s.rule({ dashed: true });
    s.line('สรุปนำส่ง', { size: base, bold: true });
    const qrAmt = k.sales - k.cash;
    s.row('เงินสด (นับจริง)', cc.actual == null ? blank : money(cc.actual), { size: base });
    s.row('เงินโอน / QR', money(qrAmt), { size: base });
    s.row('รวมนำส่ง', cc.actual == null ? blank : '฿' + money(cc.actual + qrAmt), { size: base + 4, bold: true });
    s.rule();
    s.gap(10);
    s.line('ลงชื่อผู้ปิดรอบ', { size: 18 });
    s.gap(28);
    s.rule({ dashed: true });
    s.line('พิมพ์ ' + dateTime(Date.now()), { size: 17, align: 'center' });

    const { canvas, height } = s.render();
    return { bitmap: toBits(canvas, W, height), width: W, height };
}

async function renderClosing(c, branchId, shiftId) {
    const { printerFor } = require('../print/worker');
    const escpos = require('../print/escpos');
    const shift = (await c.query('SELECT * FROM shift WHERE id = $1 AND branch_id = $2',
        [shiftId, branchId])).rows[0];
    if (!shift) throw new ApiError(404, 'ไม่พบรอบการขาย');
    const staffId = shift.closed_by || shift.opened_by;
    const staff = staffId
        ? (await c.query('SELECT name_th FROM app_user WHERE id = $1', [staffId])).rows[0] : null;
    const branch = (await c.query('SELECT * FROM branch WHERE id = $1', [branchId])).rows[0];
    const printer = await printerFor(c, branchId, null);
    const width = (printer && printer.paper_width) || '80mm';
    const doc = closingSlip({
        shift, branch, width, dots: printer && printer.print_dots,
        summary: await summarize(c, branchId, { shiftId }),
        cash: await cashControl(c, branchId, shiftId),
        staff: staff ? staff.name_th : null,
    });
    const payload = escpos.document({ bitmap: doc.bitmap, width: doc.width, height: doc.height });
    return { doc, payload, printer, width };
}

/* ══════════════════════════════════════════════════════════════════ */
function registerReportsExtra(app, deps) {
    const { pool, tx, query, branchId } = deps;
    const { context, requirePerm, handle, audit } = deps.helpers;

    /** รายงานการเงินเต็ม — ผู้จัดการ/แอดมินเท่านั้น (พนักงานเห็นแค่ยอดของรอบตัวเอง) */
    const managerOnly = async (req) => {
        const ctx = await context(req);
        if (!ctx.user) throw new ApiError(401, 'ต้องเข้าสู่ระบบก่อน');
        if (!['ADMIN', 'MANAGER'].includes(ctx.user.role)) {
            throw new ApiError(403, 'รายงานดูได้เฉพาะผู้จัดการและแอดมิน');
        }
        return ctx;
    };
    const dayRange = (req) => {
        const { from, to } = req.query;
        if (!DAY.test(String(from || '')) || !DAY.test(String(to || ''))) {
            throw new ApiError(400, 'ต้องระบุ from และ to เป็น YYYY-MM-DD');
        }
        if (from > to) throw new ApiError(400, 'วันเริ่มต้องไม่หลังวันสิ้นสุด');
        return { from, to };
    };

    /* ── ใบปิดรอบ ── */
    const printerInfo = (p) => (p ? { id: p.id, name: p.name_th, host: p.printer_host ? String(p.printer_host) : null } : null);

    app.get('/api/reports/shift/:id/print-preview', handle(async (req) => {
        const ctx = await context(req);
        requirePerm(ctx, 'SHIFT_CLOSE');
        const { bitsToPng } = require('../print/raster');
        const c = await pool.connect();
        try {
            const r = await renderClosing(c, branchId(), req.params.id);
            const png = bitsToPng(r.doc.bitmap, r.doc.width, r.doc.height);
            return { image: 'data:image/png;base64,' + png.toString('base64'),
                     width: r.width, dots: r.doc.width, printer: printerInfo(r.printer) };
        } finally { c.release(); }
    }));

    /** รายการรอบที่ปิดแล้ว (ใหม่→เก่า) พร้อมยอด — ตัวเลขคิดจากฐาน ไม่ขึ้นกับออเดอร์ที่เบราว์เซอร์แคชไว้ */
    app.get('/api/reports/shifts', handle(async (req) => {
        const ctx = await context(req);
        requirePerm(ctx, 'SHIFT_CLOSE');
        const limit = Math.min(60, Math.max(1, parseInt(req.query.limit, 10) || 30));
        const c = await pool.connect();
        try {
            const rows = (await c.query(
                `SELECT s.*, u.name_th AS closed_by_name FROM shift s
                   LEFT JOIN app_user u ON u.id = s.closed_by
                  WHERE s.branch_id = $1 AND s.status = 'CLOSED'
                  ORDER BY s.closed_at DESC NULLS LAST LIMIT $2`, [branchId(), limit])).rows;
            const out = [];
            for (const sh of rows) {
                const k = await summarize(c, branchId(), { shiftId: sh.id });
                const cc = await cashControl(c, branchId(), sh.id);
                out.push({
                    id: sh.id, openedAt: sh.opened_at, closedAt: sh.closed_at, closedBy: sh.closed_by_name || null,
                    sales: k.sales, cash: k.cash, qr: k.qr, orderCount: k.orderCount,
                    opening: cc.opening, cashRefunds: cc.cashRefunds, expected: cc.expected, actual: cc.actual, difference: cc.difference,
                    note: sh.close_note || null,
                });
            }
            return out;
        } finally { c.release(); }
    }));

    app.post('/api/reports/shift/:id/print', handle(async (req) => {
        const ctx = await context(req);
        requirePerm(ctx, 'SHIFT_CLOSE');
        const { enqueue } = require('../print/worker');
        return tx(async (c) => {
            const { payload, printer, width } = await renderClosing(c, branchId(), req.params.id);
            const jobId = await enqueue(c, branchId(), {
                deviceId: printer ? printer.id : null,
                docType: 'CLOSING', paperWidth: width, payload,
            });
            await audit(c, branchId(), {
                eventType: 'PRINT', actorKind: ctx.actorKind, actorUserId: ctx.actorUserId,
                deviceId: ctx.deviceId, ip: ctx.ip,
                payload: { docType: 'CLOSING', shiftId: req.params.id, width, jobId },
            });
            return { ok: true, jobId, width, printer: printerInfo(printer) };
        });
    }));

    /**
     * รายงานตามช่วงวันทำการ (หน้ารายงาน)
     *   summary / byHour / byDay / daily / products / categories / payments / serviceModes / tax / staff
     * ยอดขายนับตาม business_date ของบิล · คืนเงินหักในวันที่คืน (บิลวันก่อนที่คืนวันนี้ = ยอดติดลบของวันนี้)
     * byHour / products / categories / modifiers = ของที่ขายในช่วง ไม่หักการคืนข้ามวัน
     * ไม่มีต้นทุน/กำไร: ResFlow ยังไม่เก็บ unit_cost
     */
    app.get('/api/reports/days', handle(async (req) => {
        await managerOnly(req);
        const { from, to } = dayRange(req);
        if ((new Date(to) - new Date(from)) / 86400000 > 366) throw new ApiError(400, 'ดูได้ครั้งละไม่เกิน 1 ปี');

        const c = await pool.connect();
        try {
            const args = [branchId(), from, to, SOLD];
            const inRange = 'o.branch_id = $1 AND o.business_date BETWEEN $2::date AND $3::date';
            const PAID_EVER = [...SOLD, 'REFUNDED'];
            const sold = `(o.status = ANY($4) OR ${MOVED_DAY})`;
            // บิลที่ขายวันก่อนหน้าแต่คืนเงินในช่วงนี้ — หักในวันที่คืน
            const back = `o.branch_id = $1 AND ${MOVED_DAY} AND ${REFUND_DAY} BETWEEN $2::date AND $3::date`;

            const hours = (await c.query(
                `SELECT EXTRACT(HOUR FROM o.created_at AT TIME ZONE 'Asia/Bangkok')::int AS h,
                        count(*)::int AS orders, SUM(o.total) AS sales
                   FROM cf_order o WHERE ${inRange} AND ${sold} GROUP BY 1`, args)).rows;
            const byHour = Array.from({ length: 24 }, (_, h) => {
                const r = hours.find((x) => x.h === h);
                return { hour: h, orders: r ? r.orders : 0, sales: r ? n(r.sales) : 0 };
            });

            const byDay = (await c.query(
                `SELECT to_char(d, 'YYYY-MM-DD') AS day, SUM(orders)::int AS orders, SUM(sales) AS sales
                   FROM (SELECT o.business_date AS d, CASE WHEN ${sold} THEN 1 ELSE 0 END AS orders,
                                CASE WHEN ${sold} THEN o.total ELSE 0 END AS sales
                           FROM cf_order o WHERE ${inRange}
                         UNION ALL
                         SELECT ${REFUND_DAY}, 0, -o.total FROM cf_order o WHERE ${back}) x
                  GROUP BY d ORDER BY d`, args))
                .rows.map((r) => ({ day: r.day, orders: r.orders, sales: n(r.sales) }));

            /* ต่อพนักงาน — รับเงิน (cashier_id) · ยืนยันแทน · ยกเลิก/ยกเลิกบิล/คืนเงิน (จาก audit) */
            const paid = (await c.query(
                `SELECT o.cashier_id AS id, count(*)::int AS orders, SUM(o.total) AS sales,
                        COALESCE(SUM(o.total) FILTER (WHERE o.payment_method = 'CASH'), 0) AS cash,
                        COALESCE(SUM(o.total) FILTER (WHERE o.payment_method <> 'CASH'), 0) AS qr
                   FROM cf_order o WHERE ${inRange} AND ${sold} GROUP BY 1`, args)).rows;
            const overrides = (await c.query(
                `SELECT p.override_by AS id, count(*)::int AS n
                   FROM payment p JOIN cf_order o ON o.id = p.order_id
                  WHERE ${inRange} AND p.override_by IS NOT NULL GROUP BY 1`, args.slice(0, 3))).rows;
            const voids = (await c.query(
                `SELECT a.actor_user_id AS id, a.new_status AS st, count(*)::int AS n
                   FROM audit_log a JOIN cf_order o ON o.id = a.order_id
                  WHERE o.branch_id = $1
                    AND ((a.ts AT TIME ZONE 'Asia/Bangkok') - interval '4 hours')::date BETWEEN $2::date AND $3::date
                    AND a.event_type = 'STATUS_CHANGE'
                    AND a.new_status IN ('CANCELLED','VOIDED','REFUNDED') AND a.actor_user_id IS NOT NULL
                  GROUP BY 1, 2`, args.slice(0, 3))).rows;
            const users = new Map((await c.query(
                'SELECT id, name_th, role, active FROM app_user WHERE branch_id = $1', [branchId()]))
                .rows.map((u) => [u.id, u]));
            const staff = new Map();
            const row = (id) => {
                const key = id || 'SYSTEM';
                if (!staff.has(key)) {
                    const u = id ? users.get(id) : null;
                    staff.set(key, { userId: id || null, name: u ? u.name_th : (id || 'ระบบอัตโนมัติ (ชำระผ่านผู้ให้บริการ)'),
                                     role: u ? u.role : null, active: u ? u.active : true,
                                     orders: 0, sales: 0, cash: 0, qr: 0, overrides: 0,
                                     cancelled: 0, voided: 0, refunded: 0 });
                }
                return staff.get(key);
            };
            paid.forEach((p) => Object.assign(row(p.id), { orders: p.orders, sales: n(p.sales), cash: n(p.cash), qr: n(p.qr) }));
            overrides.forEach((o) => { row(o.id).overrides = o.n; });
            voids.forEach((v) => { row(v.id)[{ CANCELLED: 'cancelled', VOIDED: 'voided', REFUNDED: 'refunded' }[v.st]] = v.n; });

            /* สรุปรายวัน — รวม = ก่อนหักคืนเงิน/ส่วนลด · สุทธิ = รวม − คืนเงิน − ส่วนลด (ตรงกับ summary.sales) */
            const daily = (await c.query(
                `SELECT to_char(d, 'YYYY-MM-DD') AS day, SUM(gross) AS gross, SUM(refunds) AS refunds,
                        SUM(discounts) AS discounts, SUM(orders)::int AS orders, SUM(discounted)::int AS discount_orders
                   FROM (SELECT o.business_date AS d, o.total + o.discount AS gross,
                                CASE WHEN o.status = 'REFUNDED' AND NOT ${MOVED_DAY} THEN o.total ELSE 0 END AS refunds,
                                o.discount AS discounts, CASE WHEN ${sold} THEN 1 ELSE 0 END AS orders,
                                CASE WHEN o.discount > 0 THEN 1 ELSE 0 END AS discounted
                           FROM cf_order o WHERE ${inRange} AND (o.status = ANY($5) OR ${MOVED_DAY})
                         UNION ALL
                         SELECT ${REFUND_DAY}, 0, o.total, 0, 0, 0 FROM cf_order o WHERE ${back}) x
                  GROUP BY d ORDER BY d`, [...args, PAID_EVER])).rows.map((r) => ({
                day: r.day, orders: r.orders, gross: n(r.gross), refunds: n(r.refunds),
                discounts: n(r.discounts), discountOrders: r.discount_orders,
                net: n(r.gross) - n(r.refunds) - n(r.discounts),
            }));

            const products = (await c.query(
                `SELECT i.product_id, i.name_snapshot AS name,
                        COALESCE(cat.name_th, 'ไม่มีหมวด') AS cat_name,
                        SUM(i.qty)::int AS qty, SUM(i.qty * i.unit_price) AS amount
                   FROM order_item i JOIN cf_order o ON o.id = i.order_id
                   LEFT JOIN product p ON p.id = i.product_id
                   LEFT JOIN category cat ON cat.id = p.category_id
                  WHERE ${inRange} AND ${itemSold('$4', MOVED_DAY)}
                  GROUP BY 1, 2, 3 ORDER BY qty DESC, amount DESC`, args)).rows.map((r) => ({
                productId: r.product_id, name: r.name, category: r.cat_name,
                qty: r.qty, amount: n(r.amount), cost: null,
            }));
            const cats = new Map();
            for (const p of products) {
                const k = cats.get(p.category) || { name: p.category, qty: 0, amount: 0, cost: null, items: 0 };
                k.qty += p.qty; k.amount += p.amount; k.items += 1;
                cats.set(p.category, k);
            }
            const categories = [...cats.values()].sort((a, b) => b.amount - a.amount);

            /* ต่อวิธีชำระ (CASH · QR · CARD · EWALLET) */
            const payments = (await c.query(
                `SELECT method, SUM(orders)::int AS orders, SUM(gross) AS gross,
                        SUM(refund_orders)::int AS refund_orders, SUM(refunds) AS refunds
                   FROM (SELECT o.payment_method AS method, CASE WHEN ${sold} THEN 1 ELSE 0 END AS orders, o.total AS gross,
                                CASE WHEN o.status = 'REFUNDED' AND NOT ${MOVED_DAY} THEN 1 ELSE 0 END AS refund_orders,
                                CASE WHEN o.status = 'REFUNDED' AND NOT ${MOVED_DAY} THEN o.total ELSE 0 END AS refunds
                           FROM cf_order o WHERE ${inRange} AND (o.status = ANY($5) OR ${MOVED_DAY})
                         UNION ALL
                         SELECT o.payment_method, 0, 0, 1, o.total FROM cf_order o WHERE ${back}) x
                  GROUP BY method ORDER BY SUM(gross) - SUM(refunds) DESC`, [...args, PAID_EVER])).rows.map((r) => ({
                method: r.method, orders: r.orders, refundOrders: r.refund_orders,
                gross: n(r.gross), refunds: n(r.refunds), net: n(r.gross) - n(r.refunds),
            }));

            /* ต่อรูปแบบบริการ — จ่ายก่อน / เปิดโต๊ะ */
            const serviceModes = (await c.query(
                `SELECT mode, SUM(orders)::int AS orders, SUM(sales) AS sales
                   FROM (SELECT o.service_mode AS mode, 1 AS orders, o.total AS sales
                           FROM cf_order o WHERE ${inRange} AND ${sold}
                         UNION ALL
                         SELECT o.service_mode, 0, -o.total FROM cf_order o WHERE ${back}) x
                  GROUP BY mode ORDER BY SUM(sales) DESC`, args))
                .rows.map((r) => ({ mode: r.mode, label: MODE_LABEL[r.mode] || r.mode,
                                    orders: r.orders, sales: n(r.sales) }));

            const modifiers = (await c.query(
                `SELECT m.group_id, COALESCE(g.name_th, m.group_id) AS group_name, m.label,
                        SUM(i.qty)::int AS qty, SUM(i.qty * m.price_delta) AS amount
                   FROM order_item_modifier m
                   JOIN order_item i ON i.id = m.order_item_id
                   JOIN cf_order o ON o.id = i.order_id
                   LEFT JOIN modifier_group g ON g.id = m.group_id
                  WHERE ${inRange} AND ${itemSold('$4', MOVED_DAY)}
                  GROUP BY 1, 2, 3 ORDER BY group_name, qty DESC`, args)).rows.map((r) => ({
                group: r.group_name, label: r.label, qty: r.qty, amount: n(r.amount),
            }));

            /* ภาษี — เฉพาะสาขาที่จด VAT · ราคาขายรวม VAT แล้ว */
            const br = (await c.query('SELECT vat_registered, vat_percent FROM branch WHERE id = $1',
                [branchId()])).rows[0] || {};
            const rate = Number(br.vat_percent ?? 7);
            const tax = {
                registered: !!br.vat_registered, rate,
                days: daily.map((d) => {
                    const vat = d.net - d.net / (1 + rate / 100);
                    return { day: d.day, net: d.net, beforeVat: d.net - vat, vat };
                }),
            };

            return {
                from, to,
                summary: await summarize(c, branchId(), { dayFrom: from, dayTo: to }),
                byHour, byDay, daily, products, categories, payments, serviceModes, modifiers, tax,
                staff: [...staff.values()].sort((a, b) => b.sales - a.sales),
            };
        } finally { c.release(); }
    }));

    /** ใบเสร็จรับเงิน — บิลที่เคยรับเงินในช่วงวันทำการ (ขายแล้ว + คืนเงิน) ใหม่สุดก่อน · all=1 สำหรับ CSV (เพดาน 20,000) */
    app.get('/api/reports/receipts', handle(async (req) => {
        await managerOnly(req);
        const { from, to } = dayRange(req);
        const all = req.query.all === '1';
        const limit = all ? 20000 : Math.min(parseInt(req.query.limit || '100', 10) || 100, 500);
        const offset = all ? 0 : Math.max(0, parseInt(req.query.offset || '0', 10) || 0);
        const args = [branchId(), from, to, [...SOLD, 'REFUNDED']];
        const where = `o.branch_id = $1 AND o.business_date BETWEEN $2::date AND $3::date AND (o.status = ANY($4) OR ${MOVED_DAY})`;

        const rows = (await query(
            `SELECT o.id, o.order_no, o.status, o.total, o.discount, o.payment_method, o.dining_option,
                    o.service_mode, o.created_at, o.paid_at, o.refunded_at, o.cashier_id,
                    u.name_th AS cashier_name,
                    (SELECT COALESCE(SUM(i.qty), 0)::int FROM order_item i
                      WHERE i.order_id = o.id AND (i.item_status <> 'VOID' OR i.void_with_bill)) AS item_qty
               FROM cf_order o LEFT JOIN app_user u ON u.id = o.cashier_id
              WHERE ${where}
              ORDER BY COALESCE(o.paid_at, o.created_at) DESC
              LIMIT $5 OFFSET $6`, [...args, limit, offset])).rows;
        const total = (await query(`SELECT count(*)::int AS n FROM cf_order o WHERE ${where}`, args)).rows[0].n;

        return {
            total, limit, offset,
            receipts: rows.map((o) => ({
                id: o.id, orderNo: o.order_no, status: o.status, total: n(o.total), discount: n(o.discount),
                paymentMethod: o.payment_method, diningOption: o.dining_option, serviceMode: o.service_mode,
                paidAt: o.paid_at || o.created_at, refundedAt: o.refunded_at,
                cashier: o.cashier_id ? (o.cashier_name || o.cashier_id) : 'ระบบอัตโนมัติ',
                itemQty: o.item_qty,
            })),
        };
    }));

    /**
     * ความแม่นของการตรวจสลิป — เทียบ verdict ของระบบกับผลที่คนตัดสิน (payment_slip.review_outcome)
     *   ระบบเตือนแดงแต่คนยืนยัน = falseAlarm · ระบบว่าผ่านแต่คนปฏิเสธ = missed
     */
    app.get('/api/reports/slip-accuracy', handle(async (req) => {
        const ctx = await context(req);
        requirePerm(ctx, 'REPORT');
        const days = Math.min(Math.max(parseInt(req.query.days, 10) || 7, 1), 90);
        const rows = (await query(
            `SELECT s.id, o.order_no, s.parsed_bank, s.verdict, s.review_outcome, s.ocr_status,
                    s.checks->'ocr'->'checks' AS c, s.created_at
               FROM payment_slip s JOIN cf_order o ON o.id = s.order_id
              WHERE o.branch_id = $1 AND s.created_at > now() - ($2 || ' days')::interval
              ORDER BY s.id DESC`, [branchId(), String(days)])).rows;
        const read = rows.filter((r) => r.c);
        const known = (k) => read.filter((r) => r.c[k] && r.c[k] !== 'UNKNOWN' && r.c[k] !== 'SKIP').length;
        const judged = read.filter((r) => r.review_outcome);
        const pair = (v, o) => judged.filter((r) => r.verdict === v && r.review_outcome === o).length;
        const byBank = {};
        for (const r of read) {
            const b = r.parsed_bank || '?';
            byBank[b] = byBank[b] || { n: 0, amount: 0 };
            byBank[b].n++;
            if (r.c.amount && r.c.amount !== 'UNKNOWN') byBank[b].amount++;
        }
        return {
            days, scanned: rows.length, read: read.length,
            fields: { amount: known('amount'), date: known('date'), receiver: known('receiver') },
            judged: judged.length,
            outcome: {
                truePass: pair('PASS', 'CONFIRMED'), trueCatch: pair('FAIL', 'REJECTED'),
                falseAlarm: pair('FAIL', 'CONFIRMED'), missed: pair('PASS', 'REJECTED'),
                unsureConfirmed: pair('WARN', 'CONFIRMED'), unsureRejected: pair('WARN', 'REJECTED'),
            },
            disagree: judged.filter((r) => (r.verdict === 'FAIL' && r.review_outcome === 'CONFIRMED') ||
                                           (r.verdict === 'PASS' && r.review_outcome === 'REJECTED'))
                .map((r) => ({ slipId: String(r.id), orderNo: r.order_no, verdict: r.verdict, outcome: r.review_outcome })),
            byBank,
        };
    }));
}

module.exports = { registerReportsExtra, closingSlip };
