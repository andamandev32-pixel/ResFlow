/**
 * P6 relay — เส้นทางที่มือถือเรียกผ่านคลาวด์ได้ และลายเซ็น webhook ของ Beam
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { relayAllowed } = require('../../shared/rf-relay-paths');
const { verifyWebhook, signWebhook } = require('../../shared/rf-beam-signature');

const T = 'AbCdEf123456_-xy';

test('เปิดเฉพาะเส้นทางของใบ QR ด้วยเมธอดที่ถูกต้อง', () => {
    assert.ok(relayAllowed('GET', `/api/t/${T}`));
    assert.ok(relayAllowed('GET', `/api/t/${T}/menu`));
    assert.ok(relayAllowed('POST', `/api/t/${T}/rounds`));
    assert.ok(relayAllowed('POST', `/api/t/${T}/request-bill`));
    assert.ok(relayAllowed('POST', `/api/t/${T}/pay`));
    assert.ok(relayAllowed('GET', `/api/t/${T}/pay/ch_123`));
    for (const [m, p] of [['POST', `/api/t/${T}`], ['GET', `/api/t/${T}/rounds`], ['GET', '/api/bootstrap'],
        ['GET', `/api/t/${T}/../../bootstrap`], ['GET', '/api/t/short'], ['DELETE', `/api/t/${T}`],
        ['GET', `/api/t/${T}?x=1`], ['GET', `/api/tables/mine`], ['GET', null]]) {
        assert.equal(relayAllowed(m, p), false, `${m} ${p}`);
    }
});

test('ลายเซ็น webhook: ถูก/ผิด/body ถูกแก้', () => {
    const key = Buffer.from('k'.repeat(32)).toString('base64');
    const raw = JSON.stringify({ chargeId: 'c1', referenceId: 'r1' });
    const sig = signWebhook(raw, key);
    assert.equal(verifyWebhook(raw, sig, key), true);
    assert.equal(verifyWebhook(raw + ' ', sig, key), false);
    assert.equal(verifyWebhook(raw, sig, Buffer.from('x'.repeat(32)).toString('base64')), false);
    assert.equal(verifyWebhook(raw, '', key), false);
    // beam-client ของสาขาใช้ตัวเดียวกัน
    assert.equal(require('../src/payments/beam-client').verifyWebhook(raw, sig, key), true);
});
