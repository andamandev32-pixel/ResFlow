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

test('พร้อมเพย์: ส่วนกลางไม่ตั้ง = ไม่ทับของสาขา · ตั้งแล้ว = ล็อกเสมอ', () => {
    assert.equal('promptpayId' in RFSettings.resolve({}).values, false);
    assert.equal('promptpayId' in RFSettings.resolve({ hq: { promptpayId: '' } }).values, false);
    const { values, meta } = RFSettings.resolve({ hq: { promptpayId: '0812345678' } });
    assert.equal(values.promptpayId, '0812345678');
    assert.equal(meta.promptpayId.locked, true);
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
