/**
 * ResFlow — ใช้เมนู/ค่าตั้งกลางจาก HQ กับฐานสาขา (P6)
 *
 * ภาพจาก GET /config/v1 คือ "ทั้งหมดที่ HQ เป็นเจ้าของสำหรับสาขานี้" → ทำในทรานแซกชันเดียว
 *   - upsert ทุกแถวเป็น source='HQ' (แถวเดิมของสาขาที่ id ตรงกันกลายเป็นของ HQ — ใช้ตอนนำเมนูสาขาขึ้นเป็นเมนูกลาง)
 *   - แถว HQ ที่ไม่อยู่ในภาพแล้ว: สินค้า → ซ่อน (deleted_at · บิลเก่ายังอ้างได้) · หมวด → ปิด ·
 *     กลุ่ม/ตัวเลือก/กฎ → ลบ (บิลเก่าเก็บชื่อตัวเลือกไว้ในตัวเองแล้ว)
 *   - ค่าตั้งชั้น HQ แทนทั้งชุด (คีย์ที่ไม่รู้จัก/ตั้งชั้น HQ ไม่ได้ → ข้าม)
 *   - ไม่แตะ sold_out — "หมด" เป็นของสาขา
 * แถว BRANCH ของสาขาเองไม่ถูกแตะ
 */
'use strict';
const path = require('path');
const { RFSettings } = require(path.join(__dirname, '..', '..', '..', 'shared', 'rf-settings.js'));
const { BRANCH_COLUMNS } = require('../settings');

async function applyConfig(c, br, snap) {
    const n = { categories: 0, products: 0, prices: 0, groups: 0, options: 0, rules: 0, settings: 0, hidden: 0 };
    const ids = (list) => list.map((x) => x.id);

    for (const x of snap.categories || []) {
        await c.query(
            `INSERT INTO category (id, branch_id, name_th, name_en, sort, active, source) VALUES ($1,$2,$3,$4,$5,$6,'HQ')
             ON CONFLICT (id) DO UPDATE SET name_th = EXCLUDED.name_th, name_en = EXCLUDED.name_en,
                    sort = EXCLUDED.sort, active = EXCLUDED.active, source = 'HQ'`,
            [x.id, br, x.name_th, x.name_en, x.sort || 0, x.active !== false]);
        n.categories++;
    }
    for (const p of snap.products || []) {
        await c.query(
            `INSERT INTO product (id, branch_id, category_id, group_th, name_th, name_en, image_url, art_key, station,
                                  active, recommended, avail_from, avail_to, sort, description_th, description_en, source, deleted_at)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,'HQ',NULL)
             ON CONFLICT (id) DO UPDATE SET category_id = EXCLUDED.category_id, group_th = EXCLUDED.group_th,
                    name_th = EXCLUDED.name_th, name_en = EXCLUDED.name_en, image_url = EXCLUDED.image_url,
                    art_key = EXCLUDED.art_key, station = EXCLUDED.station, active = EXCLUDED.active,
                    recommended = EXCLUDED.recommended, avail_from = EXCLUDED.avail_from, avail_to = EXCLUDED.avail_to,
                    sort = EXCLUDED.sort, description_th = EXCLUDED.description_th, description_en = EXCLUDED.description_en,
                    source = 'HQ', deleted_at = NULL`,
            [p.id, br, p.category_id, p.group_th, p.name_th, p.name_en, p.image_url, p.art_key, p.station,
             p.active !== false, !!p.recommended, p.avail_from || null, p.avail_to || null, p.sort || 0,
             p.description_th || null, p.description_en || null]);
        const serves = Object.keys(p.prices || {});
        for (const s of serves) {
            await c.query(
                `INSERT INTO product_price (product_id, serve_type, price, cost) VALUES ($1,$2,$3,$4)
                 ON CONFLICT (product_id, serve_type) DO UPDATE SET price = EXCLUDED.price, cost = EXCLUDED.cost
                  WHERE (product_price.price, product_price.cost) IS DISTINCT FROM (EXCLUDED.price, EXCLUDED.cost)`,
                [p.id, s, p.prices[s], p.costs && p.costs[s] != null ? p.costs[s] : null]);
            n.prices++;
        }
        await c.query('DELETE FROM product_price WHERE product_id = $1 AND NOT (serve_type = ANY($2::text[]))', [p.id, serves]);
        n.products++;
    }
    for (const g of snap.modifierGroups || []) {
        await c.query(
            `INSERT INTO modifier_group (id, branch_id, name_th, name_en, type, required, sort, active, max_select, source)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'HQ')
             ON CONFLICT (id) DO UPDATE SET name_th = EXCLUDED.name_th, name_en = EXCLUDED.name_en, type = EXCLUDED.type,
                    required = EXCLUDED.required, sort = EXCLUDED.sort, active = EXCLUDED.active, max_select = EXCLUDED.max_select, source = 'HQ'`,
            [g.id, br, g.name_th, g.name_en, g.type, !!g.required, g.sort || 0, g.active !== false, g.max_select || null]);
        n.groups++;
    }
    // ค่าเริ่มต้นย้ายตัวได้ — ปลดตัวเก่าก่อน ไม่งั้น upsert ตัวใหม่ชน uq_mo_default แล้วทั้งภาพใช้ไม่ได้
    await c.query(
        `UPDATE modifier_option SET is_default = false
          WHERE is_default AND group_id = ANY($1::text[]) AND NOT (id = ANY($2::text[]))`,
        [ids(snap.modifierGroups || []), ids((snap.modifierOptions || []).filter((o) => o.is_default))]);
    for (const o of snap.modifierOptions || []) {
        await c.query(
            `INSERT INTO modifier_option (id, group_id, name_th, name_en, short_label, price_delta, is_default, sort, active, source)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'HQ')
             ON CONFLICT (id) DO UPDATE SET group_id = EXCLUDED.group_id, name_th = EXCLUDED.name_th, name_en = EXCLUDED.name_en,
                    short_label = EXCLUDED.short_label, price_delta = EXCLUDED.price_delta, is_default = EXCLUDED.is_default,
                    sort = EXCLUDED.sort, active = EXCLUDED.active, source = 'HQ'`,
            [o.id, o.group_id, o.name_th, o.name_en, o.short_label, o.price_delta || 0, !!o.is_default, o.sort || 0, o.active !== false]);
        n.options++;
    }
    for (const r of snap.modifierRules || []) {
        await c.query(
            `INSERT INTO modifier_rule (id, branch_id, group_id, serve_type, category_id, sort, source) VALUES ($1,$2,$3,$4,$5,$6,'HQ')
             ON CONFLICT (id) DO UPDATE SET group_id = EXCLUDED.group_id, serve_type = EXCLUDED.serve_type,
                    category_id = EXCLUDED.category_id, sort = EXCLUDED.sort, source = 'HQ'`,
            [r.id, br, r.group_id, r.serve_type || null, r.category_id || null, r.sort || 0]);
        n.rules++;
    }

    // ── ของ HQ ที่ไม่อยู่ในภาพแล้ว ──
    const keep = (list) => ids(list || []);
    await c.query(`DELETE FROM modifier_rule WHERE branch_id = $1 AND source = 'HQ' AND NOT (id = ANY($2::text[]))`, [br, keep(snap.modifierRules)]);
    await c.query(`DELETE FROM modifier_option WHERE source = 'HQ' AND NOT (id = ANY($1::text[]))`, [keep(snap.modifierOptions)]);
    await c.query(`DELETE FROM modifier_group WHERE branch_id = $1 AND source = 'HQ' AND NOT (id = ANY($2::text[]))`, [br, keep(snap.modifierGroups)]);
    const hid = await c.query(
        `UPDATE product SET deleted_at = now(), active = false
          WHERE branch_id = $1 AND source = 'HQ' AND deleted_at IS NULL AND NOT (id = ANY($2::text[]))`, [br, keep(snap.products)]);
    n.hidden = hid.rowCount;
    await c.query(`UPDATE category SET active = false WHERE branch_id = $1 AND source = 'HQ' AND active AND NOT (id = ANY($2::text[]))`,
        [br, keep(snap.categories)]);

    // ── ค่าตั้งชั้น HQ ──
    await c.query(`DELETE FROM app_setting WHERE branch_id = $1 AND layer = 'HQ'`, [br]);
    for (const s of snap.settings || []) {
        if (RFSettings.validate(s.key, s.value, 'HQ')) continue;
        await c.query(
            `INSERT INTO app_setting (branch_id, key, value, layer, locked, updated_by) VALUES ($1,$2,$3,'HQ',$4,'HQ')`,
            [br, s.key, JSON.stringify(s.value), !!s.locked]);
        n.settings++;
        // ข้อมูลร้านที่ส่วนกลางกรอก ต้องลงคอลัมน์จริงด้วย — ใบเสร็จ/จอคิว/รายงานอ่านจากตาราง branch ตรง ๆ
        if (RFSettings.DEFS[s.key].column && !RFSettings.DEFS[s.key].unlockable && s.value) {
            await c.query(`UPDATE branch SET ${BRANCH_COLUMNS[s.key]} = $2 WHERE id = $1 AND ${BRANCH_COLUMNS[s.key]} IS DISTINCT FROM $2`,
                [br, s.value]);
        }
    }
    // ชื่อร้าน/ที่อยู่: ล็อก = ค่าส่วนกลาง · ไม่ล็อกหรือเลิกตั้ง = ค่าที่สาขากรอกไว้ (ถ้ามี) ก่อนค่าส่วนกลาง
    for (const [key, d] of Object.entries(RFSettings.DEFS)) {
        if (!d.unlockable) continue;
        const rows = (await c.query('SELECT value, layer, locked FROM app_setting WHERE branch_id = $1 AND key = $2',
            [br, key])).rows;
        const hq = rows.find((r) => r.layer === 'HQ' && r.value);
        const own = rows.find((r) => r.layer === 'BRANCH');
        const value = hq && hq.locked ? hq.value : own ? own.value : hq ? hq.value : null;
        if (value === null) continue;
        await c.query(`UPDATE branch SET ${BRANCH_COLUMNS[key]} = $2 WHERE id = $1 AND ${BRANCH_COLUMNS[key]} IS DISTINCT FROM $2`,
            [br, value]);
    }
    await c.query('UPDATE rf_node SET hq_config_rev = $1, hq_last_pull_at = now(), hq_last_error = NULL', [snap.rev]);
    return n;
}

module.exports = { applyConfig };
