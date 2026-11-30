/**
 * ResFlow HQ — เมนูกลาง + ค่าตั้งกลาง
 *
 * สาขา
 *   GET /config/v1?since=<rev>   304 ถ้าไม่เปลี่ยน · ไม่งั้นภาพเต็มของสาขานั้น
 *     ราคา = ราคาพิเศษของสาขา (ถ้ามี) ไม่งั้นราคากลาง · ไม่ส่งสินค้าที่ปิดไว้ที่สาขานั้น
 *     ค่าตั้ง = ค่าทุกสาขา ทับด้วยค่าเฉพาะสาขา
 *
 * หน้า HQ (ล็อกอิน · VIEWER อ่านได้อย่างเดียว)
 *   GET    /api/hq/menu
 *   PUT    /api/hq/categories/:id         DELETE /api/hq/categories/:id
 *   PUT    /api/hq/products/:id           DELETE /api/hq/products/:id
 *   PUT    /api/hq/modifier-groups/:id    (พร้อมตัวเลือกในกลุ่ม)
 *   POST   /api/hq/menu/import { hqBranchId }   นำเมนูจากสาขา (อ่านจาก mirror) — คง id เดิม
 *   GET    /api/hq/settings               PUT /api/hq/settings   DELETE /api/hq/settings/:id
 */
'use strict';
const path = require('path');
const SHARED = path.resolve(__dirname, '..', '..', '..', 'shared');
const { RFSettings } = require(path.join(SHARED, 'rf-settings.js'));
const { CF_STATION_KEYS, CF_SERVE } = require(path.join(SHARED, 'cf-consts.js'));
const { ApiError, handle, branchAuth } = require('../lib');
const { requireUser } = require('./auth');

const EDIT = ['OWNER', 'ADMIN'];
const ID = /^[A-Za-z0-9_-]{1,40}$/;
const SERVES = Object.keys(CF_SERVE);
const num = (v) => Math.round(Number(v) * 100) / 100;
const str = (v, max) => (v == null || v === '' ? null : String(v).trim().slice(0, max || 120));

/* ══════════════════════════════════════════════════════════════════
   ภาพของสาขาหนึ่ง
   ══════════════════════════════════════════════════════════════════ */
async function buildSnapshot(c, hqBranchId) {
    const q = async (sql, p) => (await c.query(sql, p || [])).rows;
    const rev = Number((await q('SELECT rev FROM config_state'))[0].rev);
    const excluded = new Set((await q('SELECT product_id FROM hq_product_exclude WHERE hq_branch_id = $1', [hqBranchId])).map((r) => r.product_id));
    const products = (await q('SELECT * FROM hq_product ORDER BY sort, id')).filter((p) => !excluded.has(p.id));
    const ids = new Set(products.map((p) => p.id));
    const prices = {};
    for (const r of await q('SELECT * FROM hq_price')) {
        if (ids.has(r.product_id)) (prices[r.product_id] = prices[r.product_id] || {})[r.serve_type] = Number(r.price);
    }
    // ราคาพิเศษของสาขา: ทับเฉพาะแบบที่มีราคากลางอยู่แล้ว (ไม่เพิ่มแบบใหม่ให้สาขาเดียวโดยไม่ตั้งใจ)
    for (const r of await q('SELECT * FROM hq_branch_price WHERE hq_branch_id = $1', [hqBranchId])) {
        if (prices[r.product_id] && prices[r.product_id][r.serve_type] !== undefined) prices[r.product_id][r.serve_type] = Number(r.price);
    }
    const settings = {};
    for (const r of await q('SELECT key, value, locked, hq_branch_id FROM hq_setting ORDER BY hq_branch_id NULLS FIRST')) {
        if (r.hq_branch_id && r.hq_branch_id !== hqBranchId) continue;
        settings[r.key] = { key: r.key, value: r.value, locked: r.locked };    // เฉพาะสาขามาทีหลัง → ทับ
    }
    return {
        rev,
        categories: await q('SELECT id, name_th, name_en, sort, active FROM hq_category ORDER BY sort, id'),
        products: products.map((p) => ({
            id: p.id, category_id: p.category_id, group_th: p.group_th, name_th: p.name_th, name_en: p.name_en,
            image_url: p.image_url, art_key: p.art_key, station: p.station, active: p.active,
            recommended: p.recommended, avail_from: p.avail_from, avail_to: p.avail_to, sort: p.sort,
            prices: prices[p.id] || {},
        })),
        modifierGroups: await q('SELECT id, name_th, name_en, type, required, sort, active FROM hq_modifier_group ORDER BY sort, id'),
        modifierOptions: (await q('SELECT * FROM hq_modifier_option ORDER BY group_id, sort, id'))
            .map((o) => Object.assign(o, { price_delta: Number(o.price_delta) })),
        modifierRules: await q('SELECT * FROM hq_modifier_rule ORDER BY sort, id'),
        settings: Object.values(settings),
    };
}

/* ══════════════════════════════════════════════════════════════════
   ตรวจข้อมูลจากหน้า HQ
   ══════════════════════════════════════════════════════════════════ */
function cleanPrices(obj, what) {
    const out = {};
    for (const [k, v] of Object.entries(obj || {})) {
        if (v === '' || v == null) continue;
        if (!SERVES.includes(k)) throw new ApiError(400, `แบบเสิร์ฟ ${k} ไม่ถูกต้อง`);
        const n = num(v);
        if (!(n >= 0) || n > 100000) throw new ApiError(400, `${what}: ราคาไม่ถูกต้อง`);
        out[k] = n;
    }
    return out;
}

function registerConfig(app, ctx) {
    const { db } = ctx;
    const bumped = () => { if (ctx.hooks.onConfigChange) ctx.hooks.onConfigChange(); };

    /* ── สาขาดึงค่า ── */
    app.get('/config/v1', handle(async (req, reply) => {
        const br = await branchAuth(db, req);
        await db.query('UPDATE hq_branch SET last_pull_at = now() WHERE id = $1', [br.id]);
        const rev = Number((await db.query('SELECT rev FROM config_state')).rows[0].rev);
        if (Number(req.query.since) === rev) { reply.code(304); return reply.send(); }
        return db.tx((c) => buildSnapshot(c, br.id));
    }));

    /* ── อ่านเมนูกลางทั้งหมด (หน้า HQ) ── */
    app.get('/api/hq/menu', handle(async (req) => {
        await requireUser(db, req);
        const q = async (sql) => (await db.query(sql)).rows;
        const byProduct = (rows, f) => rows.reduce((m, r) => { (m[r.product_id] = m[r.product_id] || []).push(f(r)); return m; }, {});
        const prices = byProduct(await q('SELECT * FROM hq_price'), (r) => r);
        const bprices = byProduct(await q('SELECT * FROM hq_branch_price'), (r) => r);
        const excl = byProduct(await q('SELECT * FROM hq_product_exclude'), (r) => r.hq_branch_id);
        return {
            rev: Number((await q('SELECT rev FROM config_state'))[0].rev),
            categories: await q('SELECT * FROM hq_category ORDER BY sort, id'),
            products: (await q('SELECT * FROM hq_product ORDER BY sort, id')).map((p) => Object.assign(p, {
                prices: Object.fromEntries((prices[p.id] || []).map((r) => [r.serve_type, Number(r.price)])),
                branchPrices: (bprices[p.id] || []).reduce((m, r) => {
                    (m[r.hq_branch_id] = m[r.hq_branch_id] || {})[r.serve_type] = Number(r.price); return m;
                }, {}),
                excludeBranches: excl[p.id] || [],
            })),
            modifierGroups: await q('SELECT * FROM hq_modifier_group ORDER BY sort, id'),
            modifierOptions: (await q('SELECT * FROM hq_modifier_option ORDER BY group_id, sort, id'))
                .map((o) => Object.assign(o, { price_delta: Number(o.price_delta) })),
            modifierRules: await q('SELECT * FROM hq_modifier_rule ORDER BY sort, id'),
        };
    }));

    /* ── หมวด ── */
    app.put('/api/hq/categories/:id', handle(async (req) => {
        await requireUser(db, req, EDIT);
        const id = req.params.id, b = req.body || {};
        if (!ID.test(id)) throw new ApiError(400, 'รหัสหมวดใช้ A–Z 0–9 - _');
        if (!str(b.nameTh)) throw new ApiError(400, 'ต้องระบุชื่อหมวด');
        await db.query(
            `INSERT INTO hq_category (id, name_th, name_en, sort, active) VALUES ($1,$2,$3,$4,$5)
             ON CONFLICT (id) DO UPDATE SET name_th = EXCLUDED.name_th, name_en = EXCLUDED.name_en,
                    sort = EXCLUDED.sort, active = EXCLUDED.active, updated_at = now()`,
            [id, str(b.nameTh, 80), str(b.nameEn, 80), parseInt(b.sort, 10) || 0, b.active !== false]);
        bumped();
    }));
    app.delete('/api/hq/categories/:id', handle(async (req) => {
        await requireUser(db, req, EDIT);
        const used = await db.query('SELECT count(*)::int AS n FROM hq_product WHERE category_id = $1', [req.params.id]);
        if (used.rows[0].n) throw new ApiError(409, `ยังมีสินค้า ${used.rows[0].n} รายการในหมวดนี้ — ย้ายหรือลบก่อน`);
        await db.query('DELETE FROM hq_modifier_rule WHERE category_id = $1', [req.params.id]);
        await db.query('DELETE FROM hq_category WHERE id = $1', [req.params.id]);
        bumped();
    }));

    /* ── สินค้า + ราคากลาง + ราคาพิเศษรายสาขา + สาขาที่ไม่ขาย ── */
    app.put('/api/hq/products/:id', handle(async (req) => {
        await requireUser(db, req, EDIT);
        const id = req.params.id, b = req.body || {};
        if (!ID.test(id)) throw new ApiError(400, 'รหัสสินค้าใช้ A–Z 0–9 - _');
        if (!str(b.nameTh)) throw new ApiError(400, 'ต้องระบุชื่อสินค้า');
        if (!CF_STATION_KEYS.includes(b.station)) throw new ApiError(400, 'สถานีครัวไม่ถูกต้อง');
        const prices = cleanPrices(b.prices, 'ราคากลาง');
        if (!Object.keys(prices).length) throw new ApiError(400, 'ต้องมีราคากลางอย่างน้อยหนึ่งแบบ');
        const branchPrices = {};
        for (const [bid, p] of Object.entries(b.branchPrices || {})) {
            const cp = cleanPrices(p, 'ราคาสาขา');
            for (const k of Object.keys(cp)) if (prices[k] === undefined) throw new ApiError(400, `ราคาสาขาแบบ ${k} ต้องมีราคากลางก่อน`);
            if (Object.keys(cp).length) branchPrices[bid] = cp;
        }
        await db.tx(async (c) => {
            const cat = await c.query('SELECT 1 FROM hq_category WHERE id = $1', [b.categoryId]);
            if (!cat.rows.length) throw new ApiError(400, 'ไม่พบหมวดที่เลือก');
            const bids = [...new Set(Object.keys(branchPrices).concat(Array.isArray(b.excludeBranches) ? b.excludeBranches : []))];
            if (bids.length) {
                const ok = await c.query('SELECT count(*)::int AS n FROM hq_branch WHERE id::text = ANY($1)', [bids]);
                if (ok.rows[0].n !== bids.length) throw new ApiError(400, 'มีสาขาที่ไม่รู้จักในราคาสาขา/สาขาที่ไม่ขาย');
            }
            await c.query(
                `INSERT INTO hq_product (id, category_id, group_th, name_th, name_en, image_url, art_key, station,
                                         active, recommended, sort)
                 VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
                 ON CONFLICT (id) DO UPDATE SET category_id = EXCLUDED.category_id, group_th = EXCLUDED.group_th,
                        name_th = EXCLUDED.name_th, name_en = EXCLUDED.name_en, image_url = EXCLUDED.image_url,
                        art_key = EXCLUDED.art_key, station = EXCLUDED.station, active = EXCLUDED.active,
                        recommended = EXCLUDED.recommended, sort = EXCLUDED.sort, updated_at = now()`,
                [id, b.categoryId, str(b.groupTh, 80), str(b.nameTh, 120), str(b.nameEn, 120), str(b.imageUrl, 500),
                 str(b.artKey, 40), b.station, b.active !== false, !!b.recommended, parseInt(b.sort, 10) || 0]);
            await c.query('DELETE FROM hq_price WHERE product_id = $1', [id]);
            for (const [k, v] of Object.entries(prices)) {
                await c.query('INSERT INTO hq_price (product_id, serve_type, price) VALUES ($1,$2,$3)', [id, k, v]);
            }
            await c.query('DELETE FROM hq_branch_price WHERE product_id = $1', [id]);
            for (const [bid, p] of Object.entries(branchPrices)) {
                for (const [k, v] of Object.entries(p)) {
                    await c.query('INSERT INTO hq_branch_price (hq_branch_id, product_id, serve_type, price) VALUES ($1,$2,$3,$4)', [bid, id, k, v]);
                }
            }
            if (Array.isArray(b.excludeBranches)) {
                await c.query('DELETE FROM hq_product_exclude WHERE product_id = $1', [id]);
                for (const bid of b.excludeBranches) {
                    await c.query('INSERT INTO hq_product_exclude (hq_branch_id, product_id) VALUES ($1,$2) ON CONFLICT DO NOTHING', [bid, id]);
                }
            }
        });
        bumped();
    }));
    app.delete('/api/hq/products/:id', handle(async (req) => {
        await requireUser(db, req, EDIT);
        // ลบที่ HQ = สาขาซ่อนสินค้า (deleted_at) — บิลเก่าที่อ้างสินค้านี้ยังอ่านได้
        await db.query('DELETE FROM hq_product WHERE id = $1', [req.params.id]);
        bumped();
    }));

    /* ── กลุ่มตัวเลือก + ตัวเลือกในกลุ่ม ── */
    app.put('/api/hq/modifier-groups/:id', handle(async (req) => {
        await requireUser(db, req, EDIT);
        const id = req.params.id, b = req.body || {};
        if (!ID.test(id) || !str(b.nameTh)) throw new ApiError(400, 'ต้องระบุรหัสและชื่อกลุ่ม');
        if (!['SINGLE', 'MULTI'].includes(b.type)) throw new ApiError(400, 'รูปแบบการเลือกไม่ถูกต้อง');
        await db.tx(async (c) => {
            await c.query(
                `INSERT INTO hq_modifier_group (id, name_th, name_en, type, required, sort, active) VALUES ($1,$2,$3,$4,$5,$6,$7)
                 ON CONFLICT (id) DO UPDATE SET name_th = EXCLUDED.name_th, name_en = EXCLUDED.name_en, type = EXCLUDED.type,
                        required = EXCLUDED.required, sort = EXCLUDED.sort, active = EXCLUDED.active`,
                [id, str(b.nameTh, 80), str(b.nameEn, 80), b.type, !!b.required, parseInt(b.sort, 10) || 0, b.active !== false]);
            for (const o of Array.isArray(b.options) ? b.options : []) {
                if (!ID.test(o.id || '') || !str(o.nameTh)) throw new ApiError(400, 'ตัวเลือกต้องมีรหัสและชื่อ');
                await c.query(
                    `INSERT INTO hq_modifier_option (id, group_id, name_th, name_en, short_label, price_delta, is_default, sort, active)
                     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
                     ON CONFLICT (id) DO UPDATE SET name_th = EXCLUDED.name_th, name_en = EXCLUDED.name_en,
                            short_label = EXCLUDED.short_label, price_delta = EXCLUDED.price_delta,
                            is_default = EXCLUDED.is_default, sort = EXCLUDED.sort, active = EXCLUDED.active
                      WHERE hq_modifier_option.group_id = EXCLUDED.group_id`,
                    [o.id, id, str(o.nameTh, 80), str(o.nameEn, 80), str(o.shortLabel, 20), num(o.priceDelta || 0),
                     !!o.isDefault, parseInt(o.sort, 10) || 0, o.active !== false]);
            }
        });
        bumped();
    }));

    /**
     * นำเมนูจากสาขามาเป็นเมนูกลาง — อ่านจาก mirror (สิ่งที่สาขาส่งขึ้นมาล่าสุด)
     * คง id เดิม: ตอนสาขารับเมนูกลาง แถวเดิมของสาขาจะกลายเป็นของ HQ เอง ไม่เกิดเมนูซ้ำ
     * ไม่ลบของที่มีอยู่ใน HQ — เป็นการเติม/ทับตาม id
     */
    app.post('/api/hq/menu/import', handle(async (req) => {
        await requireUser(db, req, EDIT);
        const br = (await db.query('SELECT * FROM hq_branch WHERE id = $1', [(req.body || {}).hqBranchId])).rows[0];
        if (!br || !br.branch_id) throw new ApiError(404, 'ไม่พบสาขาที่จับคู่แล้ว');
        const out = await db.tx(async (c) => {
            const rows = async (entity) => (await c.query(
                'SELECT payload FROM mirror WHERE branch_id = $1 AND entity = $2 AND NOT deleted', [br.branch_id, entity])).rows.map((r) => r.payload);
            const cats = await rows('category');
            const prods = (await rows('product')).filter((p) => !p.deleted_at);
            const prices = await rows('product_price');
            const groups = await rows('modifier_group');
            const opts = await rows('modifier_option');
            const rules = await rows('modifier_rule');
            if (!prods.length) throw new ApiError(409, 'ยังไม่มีเมนูของสาขานี้ในระบบกลาง — รอให้สาขาส่งข้อมูลขึ้นมาก่อน');
            for (const x of cats) {
                await c.query(`INSERT INTO hq_category (id, name_th, name_en, sort, active) VALUES ($1,$2,$3,$4,$5)
                    ON CONFLICT (id) DO UPDATE SET name_th = EXCLUDED.name_th, name_en = EXCLUDED.name_en, sort = EXCLUDED.sort, active = EXCLUDED.active`,
                    [x.id, x.name_th, x.name_en, x.sort || 0, x.active !== false]);
            }
            const prodIds = new Set();
            for (const p of prods) {
                if (!cats.some((x) => x.id === p.category_id)) continue;
                prodIds.add(p.id);
                await c.query(`INSERT INTO hq_product (id, category_id, group_th, name_th, name_en, image_url, art_key, station,
                                                        active, recommended, avail_from, avail_to, sort)
                    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
                    ON CONFLICT (id) DO UPDATE SET category_id = EXCLUDED.category_id, group_th = EXCLUDED.group_th, name_th = EXCLUDED.name_th,
                        name_en = EXCLUDED.name_en, image_url = EXCLUDED.image_url, art_key = EXCLUDED.art_key, station = EXCLUDED.station,
                        active = EXCLUDED.active, recommended = EXCLUDED.recommended, avail_from = EXCLUDED.avail_from,
                        avail_to = EXCLUDED.avail_to, sort = EXCLUDED.sort, updated_at = now()`,
                    [p.id, p.category_id, p.group_th, p.name_th, p.name_en, p.image_url, p.art_key, p.station,
                     p.active !== false, !!p.recommended, p.avail_from, p.avail_to, p.sort || 0]);
            }
            for (const pr of prices) {
                if (!prodIds.has(pr.product_id)) continue;
                await c.query(`INSERT INTO hq_price (product_id, serve_type, price) VALUES ($1,$2,$3)
                    ON CONFLICT (product_id, serve_type) DO UPDATE SET price = EXCLUDED.price`, [pr.product_id, pr.serve_type, pr.price]);
            }
            for (const g of groups) {
                await c.query(`INSERT INTO hq_modifier_group (id, name_th, name_en, type, required, sort, active) VALUES ($1,$2,$3,$4,$5,$6,$7)
                    ON CONFLICT (id) DO UPDATE SET name_th = EXCLUDED.name_th, name_en = EXCLUDED.name_en, type = EXCLUDED.type,
                        required = EXCLUDED.required, sort = EXCLUDED.sort, active = EXCLUDED.active`,
                    [g.id, g.name_th, g.name_en, g.type, !!g.required, g.sort || 0, g.active !== false]);
            }
            for (const o of opts) {
                if (!groups.some((g) => g.id === o.group_id)) continue;
                await c.query(`INSERT INTO hq_modifier_option (id, group_id, name_th, name_en, short_label, price_delta, is_default, sort, active)
                    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
                    ON CONFLICT (id) DO UPDATE SET group_id = EXCLUDED.group_id, name_th = EXCLUDED.name_th, name_en = EXCLUDED.name_en,
                        short_label = EXCLUDED.short_label, price_delta = EXCLUDED.price_delta, is_default = EXCLUDED.is_default,
                        sort = EXCLUDED.sort, active = EXCLUDED.active`,
                    [o.id, o.group_id, o.name_th, o.name_en, o.short_label, o.price_delta || 0, !!o.is_default, o.sort || 0, o.active !== false]);
            }
            for (const r of rules) {
                if (!groups.some((g) => g.id === r.group_id)) continue;
                await c.query(`INSERT INTO hq_modifier_rule (id, group_id, serve_type, category_id, sort) VALUES ($1,$2,$3,$4,$5)
                    ON CONFLICT (id) DO UPDATE SET group_id = EXCLUDED.group_id, serve_type = EXCLUDED.serve_type,
                        category_id = EXCLUDED.category_id, sort = EXCLUDED.sort`,
                    [r.id, r.group_id, r.serve_type, r.category_id, r.sort || 0]);
            }
            return { categories: cats.length, products: prodIds.size, modifierGroups: groups.length, modifierOptions: opts.length, rules: rules.length };
        });
        bumped();
        return out;
    }));

    /* ── ค่าตั้งกลาง ── */
    app.get('/api/hq/settings', handle(async (req) => {
        await requireUser(db, req);
        const defs = Object.entries(RFSettings.DEFS).filter(([, d]) => d.layers.includes('HQ'))
            .map(([key, d]) => ({ key, label: d.label, def: d.def }));
        const rows = (await db.query('SELECT * FROM hq_setting ORDER BY key, hq_branch_id NULLS FIRST')).rows;
        return { defs, rows: rows.map((r) => ({ id: r.id, hqBranchId: r.hq_branch_id, key: r.key, value: r.value, locked: r.locked, updatedAt: r.updated_at, updatedBy: r.updated_by })) };
    }));
    app.put('/api/hq/settings', handle(async (req) => {
        const u = await requireUser(db, req, EDIT);
        const b = req.body || {};
        const err = RFSettings.validate(b.key, b.value, 'HQ');
        if (err) throw new ApiError(400, err);
        const bid = b.hqBranchId || null;
        const sql = bid
            ? `INSERT INTO hq_setting (hq_branch_id, key, value, locked, updated_by) VALUES ($1,$2,$3,$4,$5)
               ON CONFLICT (hq_branch_id, key) WHERE hq_branch_id IS NOT NULL
               DO UPDATE SET value = EXCLUDED.value, locked = EXCLUDED.locked, updated_by = EXCLUDED.updated_by, updated_at = now()`
            : `INSERT INTO hq_setting (hq_branch_id, key, value, locked, updated_by) VALUES ($1,$2,$3,$4,$5)
               ON CONFLICT (key) WHERE hq_branch_id IS NULL
               DO UPDATE SET value = EXCLUDED.value, locked = EXCLUDED.locked, updated_by = EXCLUDED.updated_by, updated_at = now()`;
        await db.query(sql, [bid, b.key, JSON.stringify(b.value), !!b.locked, u.username]);
        bumped();
    }));
    app.delete('/api/hq/settings/:id', handle(async (req) => {
        await requireUser(db, req, EDIT);
        await db.query('DELETE FROM hq_setting WHERE id = $1', [req.params.id]);
        bumped();
    }));
}

module.exports = { registerConfig, buildSnapshot };
