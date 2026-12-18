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

test('พนักงานเสิร์ฟ: รับออเดอร์และรับเงินได้ (เหมือนแคชเชียร์) แต่ไม่ดูรายงาน ไม่ปิดรอบ ไม่ตั้งค่า', () => {
    const { CFPerms: P } = require(path.resolve(__dirname, '..', '..', 'shared', 'cf-perms.js'));
    assert.ok(P.can('WAITER', 'ORDER_TAKE'));
    assert.ok(P.can('WAITER', 'PAY_RECEIVE'));
    assert.equal(require(path.resolve(__dirname, '..', '..', 'shared', 'cf-perms.js')).CF_PERMS.WAITER.PAY_OVERRIDE, 'LIMITED');
    for (const k of ['REPORT', 'SHIFT_CLOSE', 'MENU_EDIT', 'PRICE_EDIT', 'USER_MANAGE', 'KITCHEN']) {
        assert.equal(P.can('WAITER', k), false, k);
    }
    assert.ok(can('WAITER', 'PAID'));
    assert.equal(can('WAITER', 'REFUNDED'), false);
});

test('ORDER_TAKE: ผู้จัดการ/แคชเชียร์ทำได้ ครัวและผู้ชมทำไม่ได้', () => {
    const { CFPerms: P } = require(path.resolve(__dirname, '..', '..', 'shared', 'cf-perms.js'));
    for (const r of ['ADMIN', 'MANAGER', 'CASHIER', 'WAITER']) assert.ok(P.can(r, 'ORDER_TAKE'), r);
    for (const r of ['KITCHEN', 'VIEWER']) assert.equal(P.can(r, 'ORDER_TAKE'), false, r);
});

test('ORDER_VOID: เสิร์ฟ/แคชเชียร์/ผู้จัดการทำได้ ครัวและผู้ชมทำไม่ได้', () => {
    const { CFPerms: P } = require(path.resolve(__dirname, '..', '..', 'shared', 'cf-perms.js'));
    for (const r of ['ADMIN', 'MANAGER', 'CASHIER', 'WAITER']) assert.ok(P.can(r, 'ORDER_VOID'), r);
    for (const r of ['KITCHEN', 'VIEWER']) assert.equal(P.can(r, 'ORDER_VOID'), false, r);
});

test('เสิร์ฟเรียกเก็บเงิน (BILL_REQUESTED) และย้อนกลับ (OPEN_TAB) ได้ แต่รับเงิน/ยกเลิกบิลไม่ได้', () => {
    const c = CFPerms.canTransition;
    assert.ok(c('WAITER', 'BILL_REQUESTED'));
    assert.ok(c('WAITER', 'OPEN_TAB'));
    assert.ok(c('WAITER', 'CANCELLED'));
    assert.ok(c('WAITER', 'VOIDED'));
    assert.equal(c('CASHIER', 'VOIDED'), false);
    assert.equal(c('WAITER', 'REFUNDED'), false);
    assert.equal(c('KITCHEN', 'BILL_REQUESTED'), false);
});
