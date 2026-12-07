/**
 * สิทธิ์เปลี่ยนสถานะบิล — shared/cf-perms.js
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { CFPerms } = require(path.resolve(__dirname, '..', '..', 'shared', 'cf-perms.js'));

const can = CFPerms.canTransition;

test('คืนเงิน / ยกเลิกบิลที่จ่ายแล้ว: ผู้จัดการขึ้นไปเท่านั้น', () => {
    for (const to of ['REFUNDED', 'VOIDED']) {
        assert.ok(can('ADMIN', to));
        assert.ok(can('MANAGER', to));
        for (const role of ['CASHIER', 'KITCHEN', 'VIEWER', 'อื่น']) assert.equal(can(role, to), false, role + ' ' + to);
    }
});

test('เรื่องเงิน: แคชเชียร์ทำได้ ครัวและผู้ชมทำไม่ได้', () => {
    for (const to of ['PAID', 'CANCELLED', 'PAYMENT_FAILED', 'PAYMENT_REVIEW', 'BILL_REQUESTED', 'OPEN_TAB']) {
        assert.ok(can('CASHIER', to), to);
        assert.equal(can('KITCHEN', to), false, to);
        assert.equal(can('VIEWER', to), false, to);
    }
});

test('ส่งอาหาร: ครัวและแคชเชียร์ทำได้ ผู้ชมทำไม่ได้', () => {
    for (const to of ['PREPARING', 'READY', 'SERVED', 'COMPLETED']) {
        assert.ok(can('KITCHEN', to), to);
        assert.ok(can('CASHIER', to), to);
        assert.equal(can('VIEWER', to), false, to);
    }
});
