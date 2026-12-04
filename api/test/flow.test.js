/**
 * ผังสถานะ — shared/cf-flow.js (จ่ายก่อน / เปิดโต๊ะ)
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { CFFlow } = require(path.resolve(__dirname, '..', '..', 'shared', 'cf-flow.js'));

test('จ่ายก่อน: ผังเดิมไม่เปลี่ยน — จ่ายแล้วต้องเข้าครัว ปิดบิลตรงไม่ได้', () => {
    assert.ok(CFFlow.canGo('ORDER_CONFIRMED', 'WAITING_CASH'));
    assert.ok(CFFlow.canGo('PAID', 'SENT_TO_KITCHEN'));
    assert.equal(CFFlow.canGo('PAID', 'COMPLETED'), false);
    assert.ok(CFFlow.canGo('WAITING_CASH', 'CANCELLED'));
    assert.equal(CFFlow.canGo('OPEN_TAB', 'BILL_REQUESTED', 'PAY_FIRST'), true);   // ไม่เกิดจริง: บิลจ่ายก่อนไม่มีสถานะนี้
});

test('เปิดโต๊ะ: เรียกเก็บเงิน → รอชำระ → จ่าย → ปิดบิล', () => {
    const M = 'OPEN_TABLE';
    assert.ok(CFFlow.canGo('OPEN_TAB', 'BILL_REQUESTED', M));
    assert.ok(CFFlow.canGo('BILL_REQUESTED', 'WAITING_CASH', M));
    assert.ok(CFFlow.canGo('BILL_REQUESTED', 'OPEN_TAB', M));          // ลูกค้าขอสั่งเพิ่ม
    assert.ok(CFFlow.canGo('WAITING_CASH', 'PAID', M));
    assert.ok(CFFlow.canGo('PAID', 'COMPLETED', M));
    assert.equal(CFFlow.canGo('PAID', 'SENT_TO_KITCHEN', M), false);  // รอบเข้าครัวไปแล้ว
});

test('เปิดโต๊ะ: ระหว่างรอชำระ "ยกเลิก" ไม่ได้ ต้องถอยกลับไปเรียกเก็บเงิน', () => {
    const M = 'OPEN_TABLE';
    assert.equal(CFFlow.canGo('WAITING_CASH', 'CANCELLED', M), false);
    assert.ok(CFFlow.canGo('WAITING_CASH', 'BILL_REQUESTED', M));
    assert.ok(CFFlow.canGo('PAYMENT_TIMEOUT', 'BILL_REQUESTED', M));
    assert.ok(CFFlow.canGo('OPEN_TAB', 'VOIDED', M));
    assert.ok(CFFlow.needsReason('VOIDED'));
});

test('จ่ายก่อน: ทำเสร็จ/ส่งมอบแล้วคืนเงินได้เลย โดยไม่ต้องปิดรายการก่อน', () => {
    const { CFFlow } = require('../../shared/cf-flow');
    assert.ok(CFFlow.canGo('READY', 'REFUNDED', 'PAY_FIRST'));
    assert.ok(CFFlow.canGo('SERVED', 'REFUNDED', 'PAY_FIRST'));
    // ยกเลิกบิล (VOIDED) ไม่เปิด: ไม่คืนเงินที่ Beam จึงห้ามใช้กับบิลที่จ่ายแล้ว
    assert.ok(!CFFlow.canGo('READY', 'VOIDED', 'PAY_FIRST'));
    assert.ok(!CFFlow.canGo('PAID', 'VOIDED', 'OPEN_TABLE'));
});
