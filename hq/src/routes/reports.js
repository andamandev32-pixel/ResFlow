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

/* คืนเงิน: ยอดขายอยู่วันที่ขาย ส่วนเงินที่คืนหักในวันที่คืน — กติกาเดียวกับ MOVED_DAY ของสาขา (ตัดรอบตี 4 เวลาไทย) */
const refundDay = (p) => `to_char((COALESCE(${p} ->> 'refunded_at', ${p} ->> 'voided_at')::timestamptz AT TIME ZONE 'Asia/Bangkok') - interval '4 hours', 'YYYY-MM-DD')`;
const movedDay = (p) => `COALESCE(${p} ->> 'status' IN ('REFUNDED', 'VOIDED') AND ${p} ->> 'paid_at' IS NOT NULL AND ${refundDay(p)} > ${p} ->> 'business_date', false)`;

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
        const sold = `(payload ->> 'status' = ANY($3) OR ${movedDay('payload')})`;
        // บิลที่ขายวันก่อนหน้าแต่คืนในช่วงนี้
        const back = `entity = 'cf_order' AND NOT deleted AND ${movedDay('payload')}
                AND ${refundDay('payload')} BETWEEN $1 AND $2 AND ($4::uuid IS NULL OR branch_id = $4)`;
        const daily = (await db.query(
            `SELECT branch_id, day, sum(sales) AS sales, sum(bills)::int AS bills, sum(cancelled)::int AS cancelled
               FROM (SELECT branch_id, payload ->> 'business_date' AS day,
                            CASE WHEN ${sold} THEN (payload ->> 'total')::numeric ELSE 0 END AS sales,
                            CASE WHEN ${sold} THEN 1 ELSE 0 END AS bills,
                            CASE WHEN payload ->> 'status' IN ('CANCELLED', 'VOIDED') AND NOT ${movedDay('payload')} THEN 1 ELSE 0 END AS cancelled
                       FROM mirror
                      WHERE entity = 'cf_order' AND NOT deleted
                        AND payload ->> 'business_date' BETWEEN $1 AND $2
                        AND ($4::uuid IS NULL OR branch_id = $4)
                     UNION ALL
                     SELECT branch_id, ${refundDay('payload')}, -(payload ->> 'total')::numeric, 0, 0 FROM mirror WHERE ${back}) x
              GROUP BY 1, 2 ORDER BY 2, 1`, args)).rows;
        const top = (await db.query(
            `SELECT i.payload ->> 'product_id' AS product_id, max(i.payload ->> 'name_snapshot') AS name,
                    sum((i.payload ->> 'qty')::int)::int AS qty,
                    sum((i.payload ->> 'qty')::int * (i.payload ->> 'unit_price')::numeric) AS revenue
               FROM mirror o
               JOIN mirror i ON i.entity = 'order_item' AND i.branch_id = o.branch_id
                            AND i.payload ->> 'order_id' = o.entity_id AND NOT i.deleted
              WHERE o.entity = 'cf_order' AND NOT o.deleted
                AND ((o.payload ->> 'status' = ANY($3) AND COALESCE(i.payload ->> 'item_status', '') <> 'VOID')
                     OR (${movedDay('o.payload')} AND i.payload ->> 'void_with_bill' = 'true'))
                AND o.payload ->> 'business_date' BETWEEN $1 AND $2
                AND ($4::uuid IS NULL OR o.branch_id = $4)
              GROUP BY 1 ORDER BY revenue DESC NULLS LAST LIMIT 15`, args)).rows;
        const methods = (await db.query(
            `SELECT method, sum(bills)::int AS bills, sum(amount) AS amount
               FROM (SELECT COALESCE(payload ->> 'payment_method', '—') AS method, 1 AS bills, (payload ->> 'total')::numeric AS amount
                       FROM mirror
                      WHERE entity = 'cf_order' AND NOT deleted AND ${sold}
                        AND payload ->> 'business_date' BETWEEN $1 AND $2
                        AND ($4::uuid IS NULL OR branch_id = $4)
                     UNION ALL
                     SELECT COALESCE(payload ->> 'payment_method', '—'), 0, -(payload ->> 'total')::numeric FROM mirror WHERE ${back}) x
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
        // รายการในบิล + ตัวเลือก — ดึงรวดเดียวสำหรับทุกบิลที่แสดง
        const items = rows.length ? (await db.query(
            `SELECT i.entity_id AS id, i.payload AS item,
                    (SELECT json_agg(COALESCE(NULLIF(m.payload ->> 'short_label', ''), m.payload ->> 'label') ORDER BY (m.payload ->> 'sort')::int)
                       FROM mirror m
                      WHERE m.entity = 'order_item_modifier' AND m.branch_id = i.branch_id AND NOT m.deleted
                        AND m.payload ->> 'order_item_id' = i.entity_id) AS mods
               FROM mirror i
              WHERE i.entity = 'order_item' AND i.branch_id = $1 AND NOT i.deleted
                AND i.payload ->> 'order_id' = ANY($2)
              ORDER BY (i.payload ->> 'line_no')::int`, [b.branch_id, rows.map((r) => r.payload.id)])).rows : [];
        const itemsOf = new Map();
        for (const { item: i, mods } of items) {
            if (!itemsOf.has(i.order_id)) itemsOf.set(i.order_id, []);
            itemsOf.get(i.order_id).push({ name: i.name_snapshot, qty: Number(i.qty), unitPrice: Number(i.unit_price),
                roundNo: Number(i.round_no) || 1, mods: mods || [], voided: i.item_status === 'VOID' });
        }
        // รอบสั่ง + สถานะครัวของแต่ละรอบ (แสดงใน sidebar รายละเอียดบิล)
        const extra = rows.length ? (await db.query(
            `SELECT entity, payload FROM mirror
              WHERE entity IN ('order_round', 'order_station_status', 'table_session') AND branch_id = $1 AND NOT deleted
                AND payload ->> 'order_id' = ANY($2)`, [b.branch_id, rows.map((r) => r.payload.id)])).rows : [];
        const roundsOf = new Map();
        const roundFor = (orderId, no) => {
            if (!roundsOf.has(orderId)) roundsOf.set(orderId, new Map());
            const m = roundsOf.get(orderId);
            if (!m.has(no)) m.set(no, { roundNo: no, stations: {} });
            return m.get(no);
        };
        const sessionOf = new Map();   // เวลาเปิดโต๊ะ + จำนวนคน
        for (const { entity, payload: p } of extra) {
            if (entity === 'table_session') { sessionOf.set(p.order_id, p); continue; }
            const r = roundFor(p.order_id, Number(p.round_no) || 1);
            if (entity === 'order_round') Object.assign(r, { channel: p.channel, status: p.status, createdAt: p.created_at });
            else r.stations[p.station] = p.status;
        }
        return {
            branch: { id: b.id, code: b.code, name: b.name, lastPushAt: b.last_push_at, lastSeenAt: b.last_seen_at },
            orders: rows.map(({ payload: o }) => ({
                id: o.id, orderNo: o.order_no, status: o.status, total: Number(o.total), channel: o.channel,
                serviceMode: o.service_mode, tableLabel: o.table_label, paymentMethod: o.payment_method,
                diningOption: o.dining_option, createdAt: o.created_at, paidAt: o.paid_at, readyAt: o.ready_at,
                items: itemsOf.get(o.id) || [],
                rounds: [...(roundsOf.get(o.id) || new Map()).values()].sort((x, y) => x.roundNo - y.roundNo),
                discount: Number(o.discount) || 0,
                guests: (sessionOf.get(o.id) || {}).guests || null, openedAt: (sessionOf.get(o.id) || {}).opened_at || null,
            })),
        };
    }));
}

module.exports = { registerReports, SOLD };
