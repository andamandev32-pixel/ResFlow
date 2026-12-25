/**
 * ResFlow — เมนู · ค่าตั้งค่า · รอบขาย
 * ══════════════════════════════════════════════════════════════════
 * สามก้อนที่เหลือของเส้นทางเขียน ทำให้ร้านเปิด-ปิดวันได้ครบโดยไม่ต้องแตะฐานตรง
 */
'use strict';
const path = require('path');
const SHARED = path.resolve(__dirname, '..', '..', '..', 'shared');
const { CFPerms } = require(path.join(SHARED, 'cf-perms.js'));

const { publish } = require('./stream');
const { audit, touch, ApiError, businessDate, branchCode } = require('./orders');
const { effectiveSettings, saveSettingsLayer, SettingsError } = require('../settings');

/**
 * ของที่ส่วนกลางเป็นเจ้าของ (source = 'HQ') สาขาแก้ไม่ได้
 * ซิงก์เป็นทางเดียว — ถ้าปล่อยให้แก้ได้สองทาง ราคาที่ลูกค้าเห็นกับราคาในบิลจะไม่ตรงกัน
 * ยกเว้นสถานะ "หมด" ซึ่งเป็นเรื่องหน้างานของแต่ละสาขา ใช้ PATCH /api/products/:id/availability
 */
async function assertBranchOwned(c, table, id, branchId, what) {
    const r = await c.query(`SELECT source FROM ${table} WHERE id = $1 AND branch_id = $2`, [id, branchId]);
    if (!r.rows.length) throw new ApiError(404, 'ไม่พบ' + what);
    if (r.rows[0].source === 'HQ') {
        throw new ApiError(409, what + 'นี้จัดการจากส่วนกลาง — แก้ที่ระบบส่วนกลาง (สาขาเปลี่ยนได้เฉพาะสถานะหมด)');
    }
}

/** menuFromHqOnly (ค่าเริ่มต้นเปิด) = สาขาเพิ่ม/แก้/ลบเมนูและราคาไม่ได้เลย รวมถึงของที่สาขาสร้างเอง · สถานะ "หมด" ไม่ผ่านตรงนี้ */
async function assertMenuEditable(c, branchId) {
    if ((await effectiveSettings(c, branchId)).settings.menuFromHqOnly) {
        throw new ApiError(409, 'เมนูและราคาแก้ที่ส่วนกลางเท่านั้น — สาขาดูได้อย่างเดียว (เปลี่ยนได้เฉพาะสถานะหมด)');
    }
}

const SERVE_TYPES = ['HOT', 'ICED', 'FRAPPE', 'STD'];
const { CF_STATION_KEYS } = require('../../../shared/cf-consts.js');
const STATIONS = CF_STATION_KEYS;

/* ══════════════════════════════════════════════════════════════════
   เมนูและสินค้า (§10, §11)
   ══════════════════════════════════════════════════════════════════ */

/**
 * บันทึกสินค้า — สร้างใหม่เมื่อไม่มี id
 *
 * ⚠️ prices ที่ส่งมาเป็น sparse map เช่น {HOT:50, ICED:50}
 *    คีย์ที่ไม่มี = เลิกขายแบบนั้น → ต้องลบแถวออกจาก product_price
 *    ไม่ใช่ตั้งเป็น 0 (ราคา 0 แปลว่า "แจกฟรี" ซึ่งคนละเรื่องกับ "ไม่มีขาย")
 */
async function saveProduct(c, branchId, id, body, ctx) {
    await assertMenuEditable(c, branchId);
    const name = String(body.nameTh || '').trim();
    if (!name) throw new ApiError(400, 'ต้องระบุชื่อสินค้า (ไทย)');

    const prices = {};
    for (const [k, v] of Object.entries(body.prices || {})) {
        if (v == null) continue;                       // ไม่ขายแบบนี้
        if (!SERVE_TYPES.includes(k)) throw new ApiError(400, 'แบบเสิร์ฟไม่ถูกต้อง: ' + k);
        const n = Number(v);
        if (!(n > 0)) throw new ApiError(400, `ราคาแบบ "${k}" ต้องมากกว่า 0`);
        prices[k] = n;
    }
    if (!Object.keys(prices).length) throw new ApiError(400, 'ต้องเปิดขายอย่างน้อยหนึ่งแบบเสิร์ฟ');

    const station = STATIONS.includes(body.station) ? body.station : 'BAR';
    const cat = await c.query('SELECT id FROM category WHERE id = $1 AND branch_id = $2',
        [body.categoryId, branchId]);
    if (!cat.rows.length) throw new ApiError(400, 'ไม่พบหมวดสินค้า');

    // สต็อก — null = ไม่นับ · 0 = หมด (ตั้งหมดวันนี้ให้เอง) · มากกว่า 0 = ขายได้
    const stock = body.stockQty === undefined || body.stockQty === null || body.stockQty === ''
        ? null : Number(body.stockQty);
    if (stock != null && !(Number.isInteger(stock) && stock >= 0 && stock <= 100000)) {
        throw new ApiError(400, 'จำนวนสต็อกต้องเป็นจำนวนเต็ม 0 ขึ้นไป');
    }
    const soldOut = !!body.soldOut || stock === 0;
    const desc = (v) => { const t = String(v == null ? '' : v).trim().slice(0, 200); return t || null; };

    const isNew = !id;
    if (!isNew) await assertBranchOwned(c, 'product', id, branchId, 'สินค้า');
    // สินค้าที่สาขาสร้างเองมีรหัสสาขานำหน้า — ไม่ชนกับเมนูกลางที่ HQ ส่งลงมาทีหลัง
    const pid = id || ('P-' + (await branchCode(c, branchId)) + '-' + Date.now().toString(36).toUpperCase());
    const fields = [body.categoryId, body.groupTh || null, name, body.nameEn || null,
                    body.imageUrl || null, body.artKey || null, station,
                    body.active !== false, soldOut, !!body.recommended,
                    desc(body.descriptionTh), desc(body.descriptionEn), stock];

    if (isNew) {
        // สินค้าใหม่ต่อท้ายหมวด — เลื่อนลำดับทีหลังได้
        await c.query(
            `INSERT INTO product (id, branch_id, category_id, group_th, name_th, name_en,
                                  image_url, art_key, station, active, sold_out, recommended,
                                  description_th, description_en, stock_qty, sort)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,
                     (SELECT COALESCE(max(sort), 0) + 10 FROM product WHERE branch_id = $2 AND category_id = $3))`,
            [pid, branchId, ...fields]);
    } else {
        const r = await c.query(
            `UPDATE product SET category_id = $3, group_th = $4, name_th = $5, name_en = $6,
                    image_url = $7, art_key = $8, station = $9, active = $10,
                    sold_out = $11, recommended = $12, description_th = $13, description_en = $14,
                    stock_qty = $15, updated_at = now()
              WHERE id = $1 AND branch_id = $2 AND deleted_at IS NULL RETURNING id`,
            [pid, branchId, ...fields]);
        if (!r.rows.length) throw new ApiError(404, 'ไม่พบสินค้า');
    }

    // ต้นทุนต่อแบบเสิร์ฟ — เฉพาะผู้ที่มีสิทธิ์ PRICE_EDIT · ไม่ส่งมา = คงของเดิม (แก้สินค้า) หรือไม่มี (สินค้าใหม่)
    let costs = {};
    const canCost = !!(ctx && ctx.user && CFPerms.can(ctx.user.role, 'PRICE_EDIT'));
    if (canCost && body.costs && typeof body.costs === 'object') {
        for (const [k, v] of Object.entries(body.costs)) {
            if (v == null || v === '') continue;
            if (!SERVE_TYPES.includes(k)) throw new ApiError(400, 'แบบเสิร์ฟไม่ถูกต้อง: ' + k);
            const n = Number(v);
            if (!(n >= 0)) throw new ApiError(400, `ต้นทุนแบบ "${k}" ต้องเป็น 0 ขึ้นไป`);
            costs[k] = n;
        }
    } else if (!isNew) {
        for (const r of (await c.query(
            'SELECT serve_type, cost FROM product_price WHERE product_id = $1 AND cost IS NOT NULL',
            [pid])).rows) costs[r.serve_type] = Number(r.cost);
    }

    // ราคา: ลบทิ้งแล้วใส่ใหม่ ในทรานแซกชันเดียว — สถานะกลางไม่มีใครเห็น
    await c.query('DELETE FROM product_price WHERE product_id = $1', [pid]);
    for (const [serve, price] of Object.entries(prices)) {
        await c.query(
            'INSERT INTO product_price (product_id, serve_type, price, cost) VALUES ($1,$2,$3,$4)',
            [pid, serve, price, costs[serve] != null ? costs[serve] : null]);
    }

    await audit(c, branchId, {
        eventType: 'PRODUCT_UPDATE', actorKind: ctx.actorKind, actorUserId: ctx.actorUserId,
        deviceId: ctx.deviceId, ip: ctx.ip,
        reason: (isNew ? 'เพิ่มสินค้า ' : 'แก้ไขสินค้า ') + name,
        payload: { productId: pid, prices },
    });
    await touch(c, branchId, 'products', pid, isNew ? 'insert' : 'update');
    return { id: pid, isNew };
}

/** ปิดการขาย — ไม่ลบจริง เพื่อให้ออเดอร์ย้อนหลังยังอ่านชื่อสินค้าได้ */
async function archiveProduct(c, branchId, id, ctx) {
    await assertMenuEditable(c, branchId);
    await assertBranchOwned(c, 'product', id, branchId, 'สินค้า');
    const r = await c.query(
        `UPDATE product SET active = false, updated_at = now()
          WHERE id = $1 AND branch_id = $2 AND deleted_at IS NULL RETURNING name_th`,
        [id, branchId]);
    if (!r.rows.length) throw new ApiError(404, 'ไม่พบสินค้า');

    await audit(c, branchId, {
        eventType: 'PRODUCT_UPDATE', actorKind: ctx.actorKind, actorUserId: ctx.actorUserId,
        deviceId: ctx.deviceId, ip: ctx.ip, reason: 'ปิดการขาย ' + r.rows[0].name_th,
        payload: { productId: id },
    });
    await touch(c, branchId, 'products', id, 'update');
    return { ok: true };
}

/** หมด / มีของ — สาขาตั้งได้แม้เป็นสินค้าจากเมนูกลาง */
async function setAvailability(c, branchId, id, soldOut, ctx, stockQty) {
    // สต็อกเป็นของหน้างานเหมือน "หมด": undefined = ไม่แตะ · null = เลิกนับ · 0 = หมด
    const setStock = stockQty !== undefined;
    const stock = !setStock || stockQty === null || stockQty === '' ? null : Number(stockQty);
    if (stock != null && !(Number.isInteger(stock) && stock >= 0 && stock <= 100000)) {
        throw new ApiError(400, 'จำนวนสต็อกต้องเป็นจำนวนเต็ม 0 ขึ้นไป');
    }
    const r = await c.query(
        `UPDATE product SET sold_out = $3, stock_qty = CASE WHEN $4::boolean THEN $5::int ELSE stock_qty END
          WHERE id = $1 AND branch_id = $2 AND deleted_at IS NULL
         RETURNING name_th`, [id, branchId, !!soldOut || stock === 0, setStock, stock]);
    if (!r.rows.length) throw new ApiError(404, 'ไม่พบสินค้า');
    await audit(c, branchId, {
        eventType: 'PRODUCT_UPDATE', actorKind: ctx.actorKind, actorUserId: ctx.actorUserId,
        deviceId: ctx.deviceId, ip: ctx.ip,
        reason: (soldOut ? 'ตั้งเป็นหมด ' : 'กลับมาขาย ') + r.rows[0].name_th,
        payload: { productId: id, soldOut: !!soldOut },
    });
    await touch(c, branchId, 'products', id, 'update');
    return { ok: true };
}

/* ══════════════════════════════════════════════════════════════════
   ค่าตั้งค่า
   ══════════════════════════════════════════════════════════════════ */

/**
 * บันทึกค่าตั้ง — ชั้นสาขา (ค่าเริ่ม) หรือชั้นเครื่อง (opts.deviceId)
 * กติกาตรวจและล็อกของ HQ อยู่ใน api/src/settings.js + shared/rf-settings.js
 * คีย์ที่ไม่ได้ประกาศในทะเบียนถูกปฏิเสธ (คีย์เก่าที่ส่งมาด้วยถูกตัดทิ้งก่อน)
 */
async function saveSettings(c, branchId, body, ctx, opts) {
    const layer = opts && opts.deviceId ? 'DEVICE' : 'BRANCH';
    const values = Object.assign({}, body || {});
    // หน้าเว็บรุ่นเดิมส่งคีย์อ่านอย่างเดียวติดมาด้วย — ตัดออก ไม่ถือเป็นความผิด
    for (const k of ['branch', 'vatPercent', 'kioskDiningStep']) delete values[k];
    // ตั้งค่าเมนู — แอดมินคนเดียว (ตรวจฝั่งเซิร์ฟเวอร์ ไม่เชื่อปุ่มบนหน้าจอ)
    if ('menuLayout' in values && (!ctx.user || ctx.user.role !== 'ADMIN')) {
        throw new ApiError(403, 'ตั้งค่าเมนูได้เฉพาะผู้ดูแลระบบ');
    }

    let changed;
    try {
        changed = await saveSettingsLayer(c, branchId, { layer, deviceId: opts && opts.deviceId },
            values, ctx.actorUserId);
    } catch (e) {
        if (e instanceof SettingsError) throw new ApiError(e.status, e.message);
        throw e;
    }

    await audit(c, branchId, {
        eventType: 'SETTINGS_UPDATE', actorKind: ctx.actorKind, actorUserId: ctx.actorUserId,
        deviceId: ctx.deviceId, ip: ctx.ip,
        reason: layer === 'DEVICE' ? 'แก้ไขค่าตั้งของเครื่อง ' + opts.deviceId : 'แก้ไขค่าตั้งค่า',
        payload: { layer, keys: changed, deviceId: (opts && opts.deviceId) || undefined },
    });
    await touch(c, branchId, 'settings', 'settings', 'update');
    return { ok: true, changed };
}

/* ══════════════════════════════════════════════════════════════════
   รอบขาย (§27)
   ══════════════════════════════════════════════════════════════════ */

/**
 * สร้างรอบใหม่ (OPEN) · carry = true ยกออเดอร์ที่ยังไม่ชำระเข้ารอบนี้
 * (เงินสดนับตาม shift_id ของออเดอร์ — ถ้าทิ้งไว้รอบเก่า ลูกค้ามาจ่ายทีหลังเงินจะไม่เข้า "เงินสดที่ควรมี" ของรอบที่รับจริง)
 * ไม่ touch/audit ให้ — ผู้เรียกบันทึกเอง
 */
async function insertShift(c, branchId, openingCash, ctx, carry) {
    const bdate = businessDate();
    const n = Number((await c.query(
        'SELECT count(*)::int AS n FROM shift WHERE branch_id = $1 AND business_date = $2',
        [branchId, bdate])).rows[0].n) + 1;
    const id = 'SH-' + (await branchCode(c, branchId)) + '-' + bdate.replace(/-/g, '') + '-' + String(n).padStart(2, '0');
    await c.query(
        `INSERT INTO shift (id, branch_id, business_date, opened_at, opened_by, opening_cash, status)
         VALUES ($1,$2,$3,now(),$4,$5,'OPEN')`,
        [id, branchId, bdate, ctx.actorUserId || null, openingCash]);
    let carried = [];
    if (carry) {
        carried = (await c.query(
            `UPDATE cf_order SET shift_id = $2, rev = nextval('global_rev'), updated_at = now()
              WHERE branch_id = $1 AND shift_id IS DISTINCT FROM $2
                AND status IN ('DRAFT','ORDER_CONFIRMED','WAITING_CASH','WAITING_PAYMENT','PAYMENT_TIMEOUT',
                               'PAYMENT_REVIEW','PAYMENT_FAILED','OPEN_TAB','BILL_REQUESTED')
              RETURNING id`, [branchId, id])).rows.map((r) => r.id);
    }
    return { id, carried };
}

/** เปิดรอบเอง — เช้าก่อนขาย (หลังปิดร้าน) หรือร้านเพิ่งติดตั้ง · ต้องกรอกเงินตั้งต้น */
async function openShift(c, branchId, body, ctx) {
    const cash = Number(body.openingCash);
    if (body.openingCash === '' || body.openingCash == null || !isFinite(cash) || cash < 0) {
        throw new ApiError(400, 'ต้องกรอกเงินตั้งต้นในลิ้นชัก (0 ขึ้นไป)');
    }
    // ล็อกสาขาไว้ก่อน — กดเปิดรอบพร้อมกันสองเครื่องต้องได้รอบเดียว
    await c.query('SELECT id FROM branch WHERE id = $1 FOR UPDATE', [branchId]);
    const open = (await c.query(
        "SELECT id FROM shift WHERE branch_id = $1 AND status = 'OPEN'", [branchId])).rows[0];
    if (open) throw new ApiError(409, 'มีรอบ ' + open.id + ' เปิดอยู่แล้ว');
    // ลำดับเปิดร้าน: มีเมนูก่อน (เชื่อมต่อส่วนกลาง) แล้วค่อยเปิดรอบ
    const menu = await c.query('SELECT 1 FROM product WHERE branch_id = $1 AND active AND deleted_at IS NULL LIMIT 1', [branchId]);
    if (!menu.rows.length) throw new ApiError(409, 'ยังไม่มีเมนู — เชื่อมต่อส่วนกลางก่อน แล้วค่อยเปิดรอบ');
    const { id, carried } = await insertShift(c, branchId, cash, ctx, true);
    await audit(c, branchId, {
        eventType: 'SHIFT_OPEN', actorKind: ctx.actorKind, actorUserId: ctx.actorUserId,
        deviceId: ctx.deviceId, ip: ctx.ip,
        reason: `เปิดรอบ ${id} · เงินตั้งต้น ${cash.toFixed(2)}`,
        payload: { shiftId: id, openingCash: cash, carriedOver: carried },
    });
    await touch(c, branchId, 'shifts', id, 'insert');
    for (const oid of carried) await touch(c, branchId, 'orders', oid, 'update');
    return { ok: true, shiftId: id, carriedOver: carried.length };
}

/**
 * ปิดรอบแล้วเปิดรอบใหม่ — ต้องอยู่ในทรานแซกชันเดียวกัน
 * ถ้าปิดสำเร็จแต่เปิดใหม่ล้ม ร้านจะขายต่อไม่ได้จนกว่าจะมีคนเข้าไปแก้ฐาน
 *
 * expected_cash ถูก snapshot ไว้ตอนปิด ไม่คำนวณใหม่ทีหลัง — ไม่งั้นแก้ออเดอร์
 * ย้อนหลังแล้วส่วนต่างของรอบที่ปิดไปแล้วขยับตาม ซึ่งอธิบายกับเจ้าของร้านไม่ได้
 */
const PENDING_LABEL = {
    DRAFT: 'ร่าง', ORDER_CONFIRMED: 'ยืนยันแล้ว', WAITING_CASH: 'รอเงินสด', WAITING_PAYMENT: 'รอชำระ',
    PAYMENT_TIMEOUT: 'หมดเวลาชำระ', PAYMENT_REVIEW: 'รอตรวจการชำระ', PAYMENT_FAILED: 'ชำระไม่สำเร็จ', PAID: 'ชำระแล้ว',
    SENT_TO_KITCHEN: 'อยู่ในครัว', PREPARING: 'กำลังทำ', READY: 'พร้อมรับ', SERVED: 'ส่งมอบแล้ว',
    OPEN_TAB: 'โต๊ะเปิดอยู่', BILL_REQUESTED: 'ขอเช็คบิล',
};

/** เงินที่นับได้ต้องกรอกจริง — ช่องว่างไม่ใช่ 0 บาท และติดลบไม่ได้ */
function countedCash(v) {
    const n = Number(v);
    if (v == null || String(v).trim() === '' || typeof v === 'boolean' || !isFinite(n) || n < 0) {
        throw new ApiError(400, 'ต้องกรอกยอดเงินสดที่นับได้จริง (0 ขึ้นไป)');
    }
    return n;
}

async function closeShift(c, branchId, shiftId, body, ctx) {
    const s = (await c.query(
        'SELECT * FROM shift WHERE id = $1 AND branch_id = $2 FOR UPDATE', [shiftId, branchId])).rows[0];
    if (!s) throw new ApiError(404, 'ไม่พบรอบการขาย');
    if (s.status !== 'OPEN') throw new ApiError(409, 'รอบนี้ปิดไปแล้ว');

    const actual = countedCash(body.actualCash);

    // ปิดรอบไม่ได้ถ้ายังมีออเดอร์ไม่จบ (ทุกรอบ — ของค้างจากวันก่อนก็นับ) · หน้าปิดรอบมีปุ่มเคลียร์ให้ทั้งกลุ่ม
    // รายการสถานะต้องตรงกับ ClosingPage.pendingOrders ใน app/js/page-closing.js
    const pending = (await c.query(
        `SELECT status, count(*)::int AS n FROM cf_order
          WHERE branch_id = $1 AND status = ANY($2) GROUP BY status ORDER BY status`,
        [branchId, ['DRAFT', 'ORDER_CONFIRMED', 'WAITING_CASH', 'WAITING_PAYMENT', 'PAYMENT_TIMEOUT',
            'PAYMENT_REVIEW', 'PAYMENT_FAILED', 'PAID', 'SENT_TO_KITCHEN', 'PREPARING', 'READY', 'SERVED',
            'OPEN_TAB', 'BILL_REQUESTED']])).rows;
    if (pending.length) {
        const total = pending.reduce((a, r) => a + r.n, 0);
        const parts = pending.map((r) => (PENDING_LABEL[r.status] || r.status) + ' ' + r.n);
        throw new ApiError(409,
            `ยังมีออเดอร์ที่ยังไม่จบ ${total} ออเดอร์ (${parts.join(' · ')}) — จัดการให้เสร็จก่อนปิดรอบ`);
    }

    // เงินเข้าแต่จับคู่บิลไม่ได้ — ไม่บล็อกการปิดรอบ แต่คนปิดต้องรับทราบทุกรายการที่ค้างอยู่ ณ ตอนปิด
    const held = await require('../payments').unmatched(c, branchId);
    const ack = new Set(Array.isArray(body.ackUnmatched) ? body.ackUnmatched.map(String) : []);
    if (held.some((x) => !ack.has(String(x.chargeId)))) {
        const sumHeld = held.reduce((a, x) => a + x.amount, 0);
        throw new ApiError(409,
            `มีเงินเข้าที่ยังไม่ได้จัดการ ${held.length} รายการ (รวม ${sumHeld.toFixed(2)} บาท) — กดรับทราบที่หน้าปิดรอบก่อนปิด`);
    }

    // เงินสดที่ควรมีคิดจากฐาน ไม่เชื่อตัวเลขที่หน้าจอส่งมา
    // ใช้สูตรเดียวกับหน้าปิดรอบ (summarize → cashControl) — บิลที่ยกเลิก/คืนเงินจึงไม่ทำให้เงินขาดปลอม
    const { summarize } = require('./reports');
    const sum = await summarize(c, branchId, { shiftId });
    const expected = Number(s.opening_cash) + sum.cash - sum.cashRefunds;

    // หมายเหตุ (ไม่บังคับ) — อธิบายเงินขาด/เกิน ผู้จัดการดูย้อนหลังได้ (migration 012)
    const note = String(body.note || '').trim().slice(0, 500) || null;
    await c.query(
        `UPDATE shift SET status = 'CLOSED', closed_at = now(), closed_by = $2,
                actual_cash = $3, expected_cash = $4, close_note = $5 WHERE id = $1`,
        [shiftId, ctx.actorUserId || null, actual, expected, note]);

    // ค่าเริ่มต้นเปิดรอบใหม่ต่อทันที (เปลี่ยนกะ) · body.reopen === false = ปิดร้าน เช้าวันถัดไปเปิดรอบเองด้วย /api/shifts/open
    const { id: newId } = body.reopen === false ? { id: null } : await insertShift(c, branchId, actual, ctx, false);

    await audit(c, branchId, {
        eventType: 'SHIFT_CLOSE', actorKind: ctx.actorKind, actorUserId: ctx.actorUserId,
        deviceId: ctx.deviceId, ip: ctx.ip,
        reason: `ปิดรอบ ${shiftId} · ผลต่าง ${(actual - expected).toFixed(2)}${note ? ' · ' + note : ''}`,
        payload: { shiftId, expected, actual, cashSales: sum.cash, cashRefunds: sum.cashRefunds, nextShift: newId,
                   unmatchedAcknowledged: held.map((x) => ({ chargeId: x.chargeId, orderNo: x.orderNo, amount: x.amount })) },
    });
    await touch(c, branchId, 'shifts', shiftId, 'update');
    if (newId) await touch(c, branchId, 'shifts', newId, 'insert');

    return { ok: true, closed: shiftId, expected, actual,
             difference: actual - expected, nextShift: newId };
}

/* ══════════════════════════════════════════════════════════════════ */
function registerAdmin(app, deps) {
    const { tx, branchId } = deps;
    const { context, requirePerm, handle } = deps.helpers;

    app.post('/api/products', handle(async (req) => {
        const ctx = await context(req);
        requirePerm(ctx, 'MENU_EDIT');
        const out = await tx((c) => saveProduct(c, branchId(), null, req.body || {}, ctx));
        publish(branchId(), { entity: 'products', op: 'insert', id: out.id });
        return out;
    }));

    app.put('/api/products/:id', handle(async (req) => {
        const ctx = await context(req);
        requirePerm(ctx, 'MENU_EDIT');
        const out = await tx((c) => saveProduct(c, branchId(), req.params.id, req.body || {}, ctx));
        publish(branchId(), { entity: 'products', op: 'update', id: out.id });
        return out;
    }));

    app.post('/api/products/:id/archive', handle(async (req) => {
        const ctx = await context(req);
        requirePerm(ctx, 'MENU_EDIT');
        const out = await tx((c) => archiveProduct(c, branchId(), req.params.id, ctx));
        publish(branchId(), { entity: 'products', op: 'update', id: req.params.id });
        return out;
    }));

    app.patch('/api/products/:id/availability', handle(async (req) => {
        const ctx = await context(req);
        requirePerm(ctx, 'MENU_EDIT');
        const out = await tx((c) => setAvailability(c, branchId(), req.params.id, (req.body || {}).soldOut, ctx, (req.body || {}).stockQty));
        publish(branchId(), { entity: 'products', op: 'update', id: req.params.id });
        return out;
    }));

    app.patch('/api/modifier-groups/:id', handle(async (req) => {
        const ctx = await context(req);
        requirePerm(ctx, 'MENU_EDIT');
        const b = req.body || {};
        const name = String(b.nameTh || '').trim();
        if (!name) throw new ApiError(400, 'ต้องระบุชื่อกลุ่ม');

        // เพดานจำนวนที่เลือกได้ (กลุ่ม MULTI) — ไม่ส่งมา = คงเดิม · 0 = ไม่จำกัด
        let max = null;
        if (b.maxSelect != null && b.maxSelect !== '') {
            max = Number(b.maxSelect);
            if (!Number.isInteger(max) || max < 0 || max > 20) {
                throw new ApiError(400, 'จำนวนที่เลือกได้สูงสุดต้องเป็นเลข 1–20 (เว้นว่าง = ไม่จำกัด)');
            }
        }

        await tx(async (c) => {
            await assertMenuEditable(c, branchId());
            await assertBranchOwned(c, 'modifier_group', req.params.id, branchId(), 'กลุ่มตัวเลือก');
            const r = await c.query(
                `UPDATE modifier_group SET name_th = $3,
                        type = COALESCE($4, type), required = COALESCE($5, required),
                        name_en = CASE WHEN $6::boolean THEN NULLIF($7, '') ELSE name_en END,
                        active = COALESCE($9::boolean, active), sort = COALESCE($10::int, sort),
                        max_select = CASE
                            WHEN COALESCE($4, type) = 'SINGLE' THEN NULL     -- เลือกได้ 1 อยู่แล้ว
                            WHEN $8::int IS NULL THEN max_select
                            WHEN $8::int = 0 THEN NULL
                            ELSE $8::int END
                  WHERE id = $1 AND branch_id = $2 RETURNING id`,
                [req.params.id, branchId(), name,
                 b.type === 'SINGLE' || b.type === 'MULTI' ? b.type : null,
                 typeof b.required === 'boolean' ? b.required : null,
                 typeof b.nameEn === 'string', String(b.nameEn || '').trim().slice(0, 80),
                 max, typeof b.active === 'boolean' ? b.active : null,
                 Number.isInteger(b.sort) ? b.sort : null]);
            if (!r.rows.length) throw new ApiError(404, 'ไม่พบกลุ่มตัวเลือก');
            // ชื่ออังกฤษของตัวเลือก (P5) — แก้เฉพาะตัวเลือกที่อยู่ในกลุ่มนี้จริง
            if (Array.isArray(b.options)) {
                for (const o of b.options.slice(0, 50)) {
                    if (!o || typeof o.id !== 'string' || typeof o.nameEn !== 'string') continue;
                    await c.query(
                        `UPDATE modifier_option SET name_en = NULLIF($3, '') WHERE id = $1 AND group_id = $2`,
                        [o.id, req.params.id, o.nameEn.trim().slice(0, 80)]);
                    await touch(c, branchId(), 'modifierOptions', o.id, 'update');
                }
            }
            await audit(c, branchId(), {
                eventType: 'PRODUCT_UPDATE', actorKind: ctx.actorKind,
                actorUserId: ctx.actorUserId, deviceId: ctx.deviceId, ip: ctx.ip,
                reason: 'แก้ไขกลุ่มตัวเลือก ' + name, payload: { groupId: req.params.id },
            });
            await touch(c, branchId(), 'modifierGroups', req.params.id, 'update');
        });
        publish(branchId(), { entity: 'modifierGroups', op: 'update', id: req.params.id });
        return { ok: true };
    }));

    app.patch('/api/settings', handle(async (req) => {
        const ctx = await context(req);
        requirePerm(ctx, 'MENU_EDIT');     // §29 ไม่มีสิทธิ์แยกสำหรับค่าตั้ง — ใช้ระดับผู้จัดการ
        const out = await tx((c) => saveSettings(c, branchId(), req.body || {}, ctx));
        publish(branchId(), { entity: 'settings', op: 'update', id: 'settings' });
        return out;
    }));

    /** ค่าตั้งรายเครื่อง — value null = ล้างค่าที่ตั้งทับ กลับไปใช้ค่าของสาขา */
    app.patch('/api/devices/:id/settings', handle(async (req) => {
        const ctx = await context(req);
        requirePerm(ctx, 'MENU_EDIT');
        const out = await tx((c) => saveSettings(c, branchId(), req.body || {}, ctx, { deviceId: req.params.id }));
        publish(branchId(), { entity: 'settings', op: 'update', id: 'device:' + req.params.id });
        return out;
    }));

    /** บันทึกยอดเงินที่นับได้ระหว่างรอบ (ยังไม่ปิด) */
    app.patch('/api/shifts/:id', handle(async (req) => {
        const ctx = await context(req);
        requirePerm(ctx, 'SHIFT_CLOSE');
        const v = countedCash((req.body || {}).actualCash);
        await tx(async (c) => {
            const r = await c.query(
                `UPDATE shift SET actual_cash = $3 WHERE id = $1 AND branch_id = $2
                   AND status = 'OPEN' RETURNING id`, [req.params.id, branchId(), v]);
            if (!r.rows.length) throw new ApiError(404, 'ไม่พบรอบที่เปิดอยู่');
            await touch(c, branchId(), 'shifts', req.params.id, 'update');
        });
        publish(branchId(), { entity: 'shifts', op: 'update', id: req.params.id });
        return { ok: true };
    }));

    app.post('/api/shifts/open', handle(async (req) => {
        const ctx = await context(req);
        requirePerm(ctx, 'SHIFT_CLOSE');
        const out = await tx((c) => openShift(c, branchId(), req.body || {}, ctx));
        publish(branchId(), { entity: 'shifts', op: 'insert', id: out.shiftId });
        return out;
    }));

    app.post('/api/shifts/:id/close', handle(async (req) => {
        const ctx = await context(req);
        requirePerm(ctx, 'SHIFT_CLOSE');
        const out = await tx((c) => closeShift(c, branchId(), req.params.id, req.body || {}, ctx));
        publish(branchId(), { entity: 'shifts', op: 'update', id: req.params.id });
        runBackup('shift-close');           // ยอดของรอบที่เพิ่งปิดอยู่ในไฟล์สำรองทันที — ไม่รอถึงคืนนี้
        return out;
    }));
}

/** สั่งสำรองข้อมูลเบื้องหลัง (ops/backup.js) — ไม่รอ ไม่ทำให้คำสั่งของผู้ใช้ช้า · พังก็แค่เขียน log
 *  ปิดได้ด้วย RF_BACKUP_ON_CLOSE=0 (เช่นเครื่องที่ไม่มี docker) */
function runBackup(reason) {
    if (process.env.RF_BACKUP_ON_CLOSE === '0' || process.env.NODE_ENV === 'test') return;
    try {
        const { spawn } = require('child_process');
        const root = path.resolve(__dirname, '..', '..', '..');
        spawn(process.execPath, [path.join(root, 'ops', 'backup.js'), '--reason=' + reason],
            { cwd: root, detached: true, stdio: 'ignore', windowsHide: true }).unref();
    } catch (err) {
        console.warn('[backup] สั่งสำรองไม่ได้:', err.message);
    }
}

module.exports = { registerAdmin, assertBranchOwned, assertMenuEditable, saveProduct, archiveProduct, setAvailability, saveSettings, openShift, closeShift };
