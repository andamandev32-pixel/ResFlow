/**
 * ResFlow HQ — รายงานรวมข้ามสาขา + ออเดอร์สดรายสาขา (อ่านจาก mirror อย่างเดียว)
 *   GET /api/hq/overview?from=YYYY-MM-DD&to=YYYY-MM-DD[&hqBranchId=]
 *       → ยอดขาย/จำนวนบิล/ยกเลิก ต่อวัน×สาขา · สินค้าขายดี · วิธีชำระ
 *   GET /api/hq/live/:hqBranchId?hours=6  → ออเดอร์ล่าสุดของสาขา + เวลาที่ซิงก์ล่าสุด
 * นิยาม "ขายแล้ว" เหมือนรายงานของสาขา (api/src/routes/reports.js) — ตัวเลขต้องตรงกันทั้งสองฝั่ง
 */
'use strict';
const { ApiError, handle } = require('../lib');
const { requireUser } = require('./auth');

const SOLD = ['PAID', 'SENT_TO_KITCHEN', 'PREPARING', 'READY', 'SERVED', 'COMPLETED'];
const DATE = /^\d{4}-\d{2}-\d{2}$/;

function range(q) {
    const today = new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);    // วันที่ไทย
    const to = DATE.test(q.to || '') ? q.to : today;
    const from = DATE.test(q.from || '') ? q.from : to;
    if (from > to) throw new ApiError(400, 'วันเริ่มต้องไม่เกินวันสิ้นสุด');
    return { from, to };
}

function registerReports(app, { db }) {
    async function branchMap() {
        const rows = (await db.query('SELECT id, code, name, branch_id FROM hq_branch WHERE branch_id IS NOT NULL')).rows;
        return { rows, byUuid: new Map(rows.map((r) => [r.branch_id, r])) };
    }

    app.get('/api/hq/overview', handle(async (req) => {
        await requireUser(db, req);
        const { from, to } = range(req.query || {});
        const { rows: branches, byUuid } = await branchMap();
        let only = null;
        if (req.query.hqBranchId) {
            const b = branches.find((x) => x.id === req.query.hqBranchId);
            if (!b) throw new ApiError(404, 'ไม่พบสาขา');
            only = b.branch_id;
        }
        const args = [from, to, SOLD, only];
        const daily = (await db.query(
            `SELECT branch_id, payload ->> 'business_date' AS day,
                    COALESCE(sum((payload ->> 'total')::numeric) FILTER (WHERE payload ->> 'status' = ANY($3)), 0) AS sales,
                    count(*) FILTER (WHERE payload ->> 'status' = ANY($3))::int AS bills,
                    count(*) FILTER (WHERE payload ->> 'status' IN ('CANCELLED', 'VOIDED'))::int AS cancelled
               FROM mirror
              WHERE entity = 'cf_order' AND NOT deleted
                AND payload ->> 'business_date' BETWEEN $1 AND $2
                AND ($4::uuid IS NULL OR branch_id = $4)
              GROUP BY 1, 2 ORDER BY 2, 1`, args)).rows;
        const top = (await db.query(
            `SELECT i.payload ->> 'product_id' AS product_id, max(i.payload ->> 'name_snapshot') AS name,
                    sum((i.payload ->> 'qty')::int)::int AS qty,
                    sum((i.payload ->> 'qty')::int * (i.payload ->> 'unit_price')::numeric) AS revenue
               FROM mirror o
               JOIN mirror i ON i.entity = 'order_item' AND i.branch_id = o.branch_id
                            AND i.payload ->> 'order_id' = o.entity_id AND NOT i.deleted
                            AND COALESCE(i.payload ->> 'item_status', '') <> 'VOID'
              WHERE o.entity = 'cf_order' AND NOT o.deleted AND o.payload ->> 'status' = ANY($3)
                AND o.payload ->> 'business_date' BETWEEN $1 AND $2
                AND ($4::uuid IS NULL OR o.branch_id = $4)
              GROUP BY 1 ORDER BY revenue DESC NULLS LAST LIMIT 15`, args)).rows;
        const methods = (await db.query(
            `SELECT COALESCE(payload ->> 'payment_method', '—') AS method,
                    count(*)::int AS bills, sum((payload ->> 'total')::numeric) AS amount
               FROM mirror
              WHERE entity = 'cf_order' AND NOT deleted AND payload ->> 'status' = ANY($3)
                AND payload ->> 'business_date' BETWEEN $1 AND $2
                AND ($4::uuid IS NULL OR branch_id = $4)
              GROUP BY 1 ORDER BY amount DESC`, args)).rows;

        const perBranch = {};
        for (const r of daily) {
            const b = byUuid.get(r.branch_id);
            const k = b ? b.id : r.branch_id;
            const t = perBranch[k] = perBranch[k] || { hqBranchId: k, code: b ? b.code : '?', name: b ? b.name : 'ไม่ทราบสาขา', sales: 0, bills: 0, cancelled: 0 };
            t.sales += Number(r.sales); t.bills += r.bills; t.cancelled += r.cancelled;
        }
        const totals = Object.values(perBranch).reduce((a, t) => ({ sales: a.sales + t.sales, bills: a.bills + t.bills, cancelled: a.cancelled + t.cancelled }),
            { sales: 0, bills: 0, cancelled: 0 });
        return {
            from, to, totals,
            branches: Object.values(perBranch).sort((a, b) => b.sales - a.sales),
            daily: daily.map((r) => ({ day: r.day, code: (byUuid.get(r.branch_id) || {}).code || '?', sales: Number(r.sales), bills: r.bills, cancelled: r.cancelled })),
            topProducts: top.map((r) => ({ productId: r.product_id, name: r.name, qty: r.qty, revenue: Number(r.revenue) })),
            methods: methods.map((r) => ({ method: r.method, bills: r.bills, amount: Number(r.amount) })),
        };
    }));

    app.get('/api/hq/live/:hqBranchId', handle(async (req) => {
        await requireUser(db, req);
        const b = (await db.query('SELECT * FROM hq_branch WHERE id = $1', [req.params.hqBranchId])).rows[0];
        if (!b) throw new ApiError(404, 'ไม่พบสาขา');
        const hours = Math.min(24, Math.max(1, parseInt(req.query.hours, 10) || 6));
        const rows = b.branch_id ? (await db.query(
            `SELECT payload FROM mirror
              WHERE entity = 'cf_order' AND branch_id = $1 AND NOT deleted
                AND (payload ->> 'created_at')::timestamptz > now() - ($2 || ' hours')::interval
              ORDER BY (payload ->> 'created_at')::timestamptz DESC LIMIT 150`, [b.branch_id, String(hours)])).rows : [];
        return {
            branch: { id: b.id, code: b.code, name: b.name, lastPushAt: b.last_push_at, lastSeenAt: b.last_seen_at },
            orders: rows.map(({ payload: o }) => ({
                id: o.id, orderNo: o.order_no, status: o.status, total: Number(o.total), channel: o.channel,
                serviceMode: o.service_mode, tableLabel: o.table_label, paymentMethod: o.payment_method,
                diningOption: o.dining_option, createdAt: o.created_at, paidAt: o.paid_at, readyAt: o.ready_at,
            })),
        };
    }));
}

module.exports = { registerReports, SOLD };
