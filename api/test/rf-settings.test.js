/**
 * ทะเบียนค่าตั้ง 3 ชั้น — shared/rf-settings.js
 * node --test test/rf-settings.test.js
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { RFSettings } = require(path.resolve(__dirname, '..', '..', 'shared', 'rf-settings.js'));

test('ไม่มีชั้นไหนตั้งเลย → ได้ค่าเริ่มต้นทุกคีย์', () => {
    const { values, meta } = RFSettings.resolve({});
    assert.equal(values.qrTimeoutSec, 60);
    assert.equal(values.serviceMode, 'PAY_FIRST');
    assert.deepEqual(meta.qrTimeoutSec, { from: 'DEFAULT', locked: false });
});

test('ลำดับ: เครื่อง > สาขา > HQ > ค่าเริ่มต้น', () => {
    const { values, meta } = RFSettings.resolve({
        hq: { kioskIdleSec: 120, qrTimeoutSec: 90 },
        branch: { kioskIdleSec: 60 },
        device: { kioskIdleSec: 45 },
    });
    assert.equal(values.kioskIdleSec, 45);
    assert.equal(meta.kioskIdleSec.from, 'DEVICE');
    assert.equal(values.qrTimeoutSec, 90);
    assert.equal(meta.qrTimeoutSec.from, 'HQ');
});

test('พร้อมเพย์: ส่วนกลางไม่ตั้ง = ไม่ทับของสาขา · ตั้งแบบล็อก = สาขาแก้ไม่ได้', () => {
    assert.equal('promptpayId' in RFSettings.resolve({}).values, false);
    assert.equal('promptpayId' in RFSettings.resolve({ hq: { promptpayId: '' } }).values, false);
    const free = RFSettings.resolve({ hq: { promptpayId: '0812345678' }, branch: { promptpayId: '0899999999' } });
    assert.equal(free.values.promptpayId, '0899999999');
    const { values, meta } = RFSettings.resolve({ hq: { promptpayId: '0812345678' }, hqLocked: { promptpayId: true } });
    assert.equal(values.promptpayId, '0812345678');
    assert.equal(meta.promptpayId.locked, true);
});

test('ชื่อร้าน/ที่อยู่: ล็อก = ค่าส่วนกลาง · ไม่ล็อก = สาขาแก้ทับได้', () => {
    for (const k of ['shopName', 'address']) {
        const layers = { hq: { [k]: 'กลาง' }, branch: { [k]: 'สาขา' } };
        const free = RFSettings.resolve(layers);
        assert.equal(free.values[k], 'สาขา');
        assert.deepEqual(free.meta[k], { from: 'BRANCH', locked: false });
        const fixed = RFSettings.resolve({ ...layers, hqLocked: { [k]: true } });
        assert.equal(fixed.values[k], 'กลาง');
        assert.equal(fixed.meta[k].locked, true);
        assert.equal(k in RFSettings.resolve({ branch: layers.branch }).values, false);   // ส่วนกลางไม่ตั้ง = ใช้คอลัมน์สาขา
    }
});

test('HQ ล็อกแล้ว สาขาและเครื่องตั้งทับไม่ได้', () => {
    const { values, meta } = RFSettings.resolve({
        hq: { kioskIdleSec: 120 }, hqLocked: { kioskIdleSec: true },
        branch: { kioskIdleSec: 60 }, device: { kioskIdleSec: 45 },
    });
    assert.equal(values.kioskIdleSec, 120);
    assert.deepEqual(meta.kioskIdleSec, { from: 'HQ', locked: true });
    assert.equal(RFSettings.canSet('kioskIdleSec', 'BRANCH', { kioskIdleSec: true }), false);
    assert.equal(RFSettings.canSet('kioskIdleSec', 'HQ', { kioskIdleSec: true }), true);
});

test('ค่ารายเครื่องของคีย์ที่ตั้งรายเครื่องไม่ได้ ถูกข้าม', () => {
    const { values, meta } = RFSettings.resolve({ branch: { qrTimeoutSec: 90 }, device: { qrTimeoutSec: 30 } });
    assert.equal(values.qrTimeoutSec, 90);
    assert.equal(meta.qrTimeoutSec.from, 'BRANCH');
    assert.match(RFSettings.validate('qrTimeoutSec', 30, 'DEVICE'), /ระดับรายเครื่อง/);
});

test('ค่าผิดกติกาในฐาน (ค่าเก่า) ถูกข้าม ไม่ทำให้ทั้งก้อนพัง', () => {
    const { values } = RFSettings.resolve({ branch: { kioskScale: 'ใหญ่', qrTimeoutSec: 90 } });
    assert.equal(values.kioskScale, 1);
    assert.equal(values.qrTimeoutSec, 90);
});

test('validate: คีย์ไม่รู้จัก · ชนิดผิด · ช่วงผิด', () => {
    assert.match(RFSettings.validate('kioskColour', 'red', 'BRANCH'), /ไม่รู้จัก/);
    assert.match(RFSettings.validate('kioskFrame', 'yes', 'BRANCH'), /เปิด\/ปิด/);
    assert.match(RFSettings.validate('qrTimeoutSec', 5, 'BRANCH'), /15–600/);
    assert.equal(RFSettings.validate('serviceMode', 'OPEN_TABLE', 'BRANCH'), null);
    assert.match(RFSettings.validate('serviceMode', 'OPEN_TABLE', 'DEVICE'), /รายเครื่อง/);
});

test('ทุกค่าเริ่มต้นผ่านกติกาของตัวเอง', () => {
    for (const [k, d] of Object.entries(RFSettings.DEFS)) {
        assert.equal(d.check(d.def), null, k);
        assert.ok(d.layers.length, k);
    }
});

test('ใบเสร็จที่เคาน์เตอร์เมื่อคีออสก์ตรวจสลิปผ่าน: ค่าเริ่มปิด · รับเฉพาะ true/false · HQ ตั้งได้', () => {
    assert.equal(RFSettings.resolve({}).values.counterReceiptOnKioskPaid, false);
    assert.equal(RFSettings.validate('counterReceiptOnKioskPaid', true, 'BRANCH'), null);
    assert.match(RFSettings.validate('counterReceiptOnKioskPaid', 'yes', 'BRANCH'), /เปิด\/ปิด/);
    assert.equal(RFSettings.validate('counterReceiptOnKioskPaid', false, 'HQ'), null);
});

test('โลโก้และวงเงินแคชเชียร์ตั้งที่ส่วนกลางอย่างเดียว — ค่าที่สาขาเคยตั้งไม่ถูกใช้', () => {
    for (const [k, v] of [['brandLogo', 'img/x.png'], ['cashierOverrideLimit', 9], ['cashierDiscountLimit', 9]]) {
        assert.ok(RFSettings.validate(k, v, 'BRANCH'), k);
        assert.equal(RFSettings.validate(k, v, 'HQ'), null, k);
        assert.deepEqual(RFSettings.resolve({ branch: { [k]: v } }).values[k], RFSettings.DEFS[k].def, k);
    }
});

test('ทุกรายการในหน้าตั้งค่ามีคำอธิบาย · รายการขั้นสูงเป็นคีย์ที่มีจริง', () => {
    const { RFSettingsUI } = require('../../shared/rf-settings-ui');
    for (const [k, d] of Object.entries(RFSettings.DEFS)) if (!d.unused && k !== 'menuLayout') assert.ok(RFSettingsUI.DESCS[k], k);
    for (const k of RFSettingsUI.ADVANCED) assert.ok(RFSettings.DEFS[k], k);
});
