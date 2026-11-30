/**
 * ตัวเชื่อม Beam — ส่วนที่ไม่ต้องต่อเครือข่าย
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const beam = require('../src/payments/beam-client');

test('บาท → สตางค์ ปัดครั้งเดียว ไม่หลุดทศนิยมของ JS', () => {
    assert.equal(beam.toSatang(100), 10000);
    assert.equal(beam.toSatang(0.1 + 0.2), 30);
    assert.equal(beam.toSatang('59.50'), 5950);
    assert.equal(beam.fromSatang(5950), 59.5);
    assert.throws(() => beam.toSatang(0));
    assert.throws(() => beam.toSatang(-5));
});

test('ตรวจลายเซ็น webhook: HMAC-SHA256 ด้วยคีย์ที่ถอด base64 แล้ว', () => {
    const key = crypto.randomBytes(32).toString('base64');
    const body = Buffer.from('{"chargeId":"ch_1","status":"SUCCEEDED"}');
    const sig = crypto.createHmac('sha256', Buffer.from(key, 'base64')).update(body).digest('base64');
    assert.equal(beam.verifyWebhook(body, sig, key), true);
    assert.equal(beam.verifyWebhook(Buffer.from(body.toString() + ' '), sig, key), false);   // body ถูกแก้
    assert.equal(beam.verifyWebhook(body, sig, crypto.randomBytes(32).toString('base64')), false);
    assert.equal(beam.verifyWebhook(body, '', key), false);
});

test('สถานะ charge ของ Beam → สถานะของเรา', () => {
    assert.deepEqual(beam.chargeState({ status: 'PENDING' }), { status: 'PENDING' });
    assert.deepEqual(beam.chargeState({ status: 'SUCCEEDED' }), { status: 'SUCCEEDED' });
    assert.deepEqual(beam.chargeState({ status: 'FAILED', failureCode: 'CH_CARD_DECLINED' }),
        { status: 'FAILED', failureCode: 'CH_CARD_DECLINED' });
});

test('ผล Bolt intent → สถานะของเรา + วิธีจ่าย', () => {
    assert.deepEqual(beam.boltState({ result: null }), { status: 'PENDING' });
    const ok = beam.boltState({ result: 'CH_SUCCEEDED', chargeId: 'ch_9', paymentMethod: { paymentMethodType: 'TRUE_MONEY' } });
    assert.deepEqual(ok, { status: 'SUCCEEDED', method: 'EWALLET', chargeId: 'ch_9' });
    assert.equal(beam.boltState({ result: 'BI_EXPIRED' }).status, 'EXPIRED');
    assert.equal(beam.boltState({ result: 'BI_CANCELED' }).status, 'CANCELED');
    assert.deepEqual(beam.boltState({ result: 'CH_CARD_DECLINED' }), { status: 'FAILED', failureCode: 'CH_CARD_DECLINED' });
});

test('ไม่ได้ตั้งค่าบัญชี → ไม่ยิงออกไป และบอกเหตุผลภาษาไทย', async () => {
    const save = { m: process.env.RF_BEAM_MERCHANT_ID, k: process.env.RF_BEAM_API_KEY };
    delete process.env.RF_BEAM_MERCHANT_ID; delete process.env.RF_BEAM_API_KEY;
    try {
        assert.equal(beam.configured(), false);
        await assert.rejects(beam.getCharge('ch_1'), (e) => e.kind === 'CONFIG' && /บัญชี Beam/.test(e.message));
    } finally {
        if (save.m) process.env.RF_BEAM_MERCHANT_ID = save.m;
        if (save.k) process.env.RF_BEAM_API_KEY = save.k;
    }
});
