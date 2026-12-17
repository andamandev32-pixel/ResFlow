/**
 * ResFlow — อ่าน/เขียนค่าตั้ง 3 ชั้นจากฐาน
 * ══════════════════════════════════════════════════════════════════
 * กติกาของแต่ละคีย์ (ค่าเริ่มต้น ตรวจ ชั้นที่ตั้งได้) อยู่ที่ shared/rf-settings.js
 * ไฟล์นี้แค่ขนข้อมูลระหว่างฐานกับตัวตัดสินค่า — ทุกที่ที่ต้องใช้ค่าตั้งต้องผ่านที่นี่
 * (bootstrap · createOrder · หน้าตั้งค่า) ห้าม SELECT app_setting ตรง ๆ อีก
 * เพราะจะได้ค่าชั้นสาขาโดยไม่สนล็อกของ HQ
 */
'use strict';
const path = require('path');
const { RFSettings } = require(path.resolve(__dirname, '..', '..', 'shared', 'rf-settings.js'));

class SettingsError extends Error {
    constructor(status, message) { super(message); this.status = status; }
}

/** ข้อมูลสาขาที่หน้าเว็บอ่านปนกับค่าตั้ง — คอลัมน์จริงอยู่ในตาราง branch */
const BRANCH_COLUMNS = {
    shopName: 'name_th', address: 'address', taxId: 'tax_id', promptpayId: 'promptpay_id',
    vatRegistered: 'vat_registered',
};

async function loadLayers(c, branchId, deviceId) {
    const hq = {}, hqLocked = {}, branch = {}, device = {};
    const rows = (await c.query(
        'SELECT key, value, layer, locked FROM app_setting WHERE branch_id = $1', [branchId])).rows;
    for (const r of rows) {
        if (r.layer === 'HQ') { hq[r.key] = r.value; if (r.locked) hqLocked[r.key] = true; }
        else branch[r.key] = r.value;
    }
    if (deviceId) {
        for (const r of (await c.query(
            'SELECT key, value FROM device_setting WHERE device_id = $1', [deviceId])).rows) {
            device[r.key] = r.value;
        }
    }
    return { hq, hqLocked, branch, device };
}

/**
 * ค่าตั้งที่ใช้จริง + ข้อมูลสาขา ในรูปทรงเดิมที่หน้าเว็บรู้จัก (object แบน)
 * @param {string} [deviceId] ใส่เมื่อผู้ขอเป็นเครื่องที่จับคู่แล้ว → ได้ค่ารายเครื่องด้วย
 * @returns {{settings:Object, meta:Object}}
 */
async function effectiveSettings(c, branchId, deviceId) {
    const layers = await loadLayers(c, branchId, deviceId);
    const { values, meta } = RFSettings.resolve(layers);
    const b = (await c.query('SELECT * FROM branch WHERE id = $1', [branchId])).rows[0] || {};
    const settings = Object.assign({
        shopName: b.name_th,
        branch: b.code,
        address: b.address,
        taxId: b.tax_id,
        vatPercent: Number(b.vat_percent),
        vatRegistered: b.vat_registered,
        promptpayId: b.promptpay_id || '',
    }, values);
    return { settings, meta };
}

/** เขียน/ลบค่าชั้นสาขาใน app_setting (value = null คือลบ) */
async function saveBranchValue(c, branchId, key, value, actorUserId) {
    if (value === null) {
        await c.query("DELETE FROM app_setting WHERE branch_id = $1 AND key = $2 AND layer = 'BRANCH'", [branchId, key]);
        return;
    }
    await c.query(
        `INSERT INTO app_setting (branch_id, key, layer, value, updated_by)
         VALUES ($1,$2,'BRANCH',$3,$4)
         ON CONFLICT (branch_id, key, layer)
         DO UPDATE SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by`,
        [branchId, key, JSON.stringify(value), actorUserId || null]);
}

/**
 * บันทึกค่าตั้งชั้นสาขาหรือชั้นเครื่อง
 * value = null หมายถึง "ล้างค่าที่ตั้งทับ" ให้กลับไปใช้ค่าชั้นบน
 * ทั้งก้อนผ่านหรือไม่ผ่านพร้อมกัน — ตรวจครบก่อนแล้วค่อยเขียน
 * @returns {string[]} คีย์ที่เปลี่ยน
 */
async function saveSettingsLayer(c, branchId, opts, values, actorUserId) {
    const layer = opts.layer;
    if (layer !== 'BRANCH' && layer !== 'DEVICE') throw new SettingsError(400, 'บันทึกได้เฉพาะชั้นสาขาหรือรายเครื่อง');
    if (layer === 'DEVICE') {
        const d = await c.query('SELECT id FROM device WHERE id = $1 AND branch_id = $2', [opts.deviceId, branchId]);
        if (!d.rows.length) throw new SettingsError(404, 'ไม่พบเครื่องนี้');
    }

    const { hq, hqLocked } = await loadLayers(c, branchId, null);
    const unlockable = (key) => !!(RFSettings.DEFS[key] && RFSettings.DEFS[key].unlockable);
    const entries = Object.entries(values || {}).filter(([, v]) => v !== undefined);

    // ตรวจทั้งหมดก่อน
    for (const [key, value] of entries) {
        if (layer === 'BRANCH' && BRANCH_COLUMNS[key]) {
            if (RFSettings.DEFS[key] && hq[key] && (!unlockable(key) || hqLocked[key])) {
                throw new SettingsError(409, `"${RFSettings.DEFS[key].label}" ส่วนกลางกำหนดไว้ — แก้ที่ระบบส่วนกลาง`);
            }
            if (key === 'vatRegistered') {
                if (typeof value !== 'boolean') throw new SettingsError(400, `"${key}" ต้องเป็น true หรือ false`);
            } else if (value !== null && typeof value !== 'string') {
                throw new SettingsError(400, `"${key}" ต้องเป็นข้อความ`);
            }
            // ค่าที่สาขาแก้ทับส่วนกลางได้ ต้องผ่านตัวตรวจเดียวกัน ไม่งั้น resolve() จะทิ้งแล้วโชว์ค่าส่วนกลางแทน
            if (value !== null && unlockable(key)) {
                const err = RFSettings.DEFS[key].check(value);
                if (err) throw new SettingsError(400, `"${RFSettings.DEFS[key].label}" ${err}`);
            }
            continue;
        }
        if (RFSettings.BRANCH_FIELDS.includes(key)) {
            throw new SettingsError(400, `"${key}" แก้จากหน้านี้ไม่ได้`);
        }
        if (!RFSettings.DEFS[key]) throw new SettingsError(400, `ไม่รู้จักค่าตั้ง "${key}"`);
        if (!RFSettings.canSet(key, layer, hqLocked)) {
            const d = RFSettings.DEFS[key];
            throw new SettingsError(409, hqLocked[key]
                ? `"${d.label}" ส่วนกลางล็อกไว้ — แก้ที่ระบบส่วนกลาง`
                : `"${d.label}" ตั้งที่ระดับนี้ไม่ได้`);
        }
        if (value !== null) {
            const err = RFSettings.validate(key, value, layer);
            if (err) throw new SettingsError(400, err);
        }
    }

    const changed = [];
    for (const [key, value] of entries) {
        if (layer === 'BRANCH' && BRANCH_COLUMNS[key]) {
            // ล้างค่าที่ตั้งทับ (null) → กลับไปใช้ค่าของส่วนกลางถ้ามี
            await c.query(`UPDATE branch SET ${BRANCH_COLUMNS[key]} = $2 WHERE id = $1`,
                [branchId, value === null && unlockable(key) && hq[key] ? hq[key] : value]);
            // คอลัมน์มีช่องเดียว — จำค่าที่สาขากรอกไว้ด้วย จะได้ไม่ถูกค่าไม่ล็อกของส่วนกลางทับตอนซิงก์
            if (unlockable(key)) await saveBranchValue(c, branchId, key, value, actorUserId);
        } else if (layer === 'BRANCH') {
            await saveBranchValue(c, branchId, key, value, actorUserId);
        } else if (value === null) {
            await c.query('DELETE FROM device_setting WHERE device_id = $1 AND key = $2', [opts.deviceId, key]);
        } else {
            await c.query(
                `INSERT INTO device_setting (device_id, key, value, updated_by) VALUES ($1,$2,$3,$4)
                 ON CONFLICT (device_id, key)
                 DO UPDATE SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by`,
                [opts.deviceId, key, JSON.stringify(value), actorUserId || null]);
        }
        changed.push(key);
    }
    return changed;
}

module.exports = { effectiveSettings, loadLayers, saveSettingsLayer, SettingsError, BRANCH_COLUMNS };
