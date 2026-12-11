/**
 * ใบเสร็จจากคีออสก์ (queueBlock) — ต้องมีหมายเลขคิวตัวใหญ่เพิ่มจากใบเสร็จแคชเชียร์ปกติ
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { receipt } = require('../src/print/raster');

const base = {
    order: { id: 'O-SIAM-261211-A001', orderNo: 'A001', total: 120, created_at: new Date() },
    items: [{ qty: 1, nameSnapshot: 'สุกี้น้ำ', unit_price: 120, mods: [] }],
    payment: { method: 'QR', amount: 120, ref: 'R1' },
    branch: { name_th: 'สุกี้ช้างเผือก' },
    settings: {},
};

for (const width of ['80mm', '58mm']) {
    test(`ใบเสร็จ ${width}: queueBlock เพิ่มเลขคิวตัวใหญ่ ไม่พัง`, () => {
        const plain = receipt({ ...base, width });
        const withQ = receipt({ ...base, width, queueBlock: true });
        assert.equal(plain.width, withQ.width);
        assert.ok(withQ.height > plain.height + 60, 'ต้องสูงขึ้นพอให้มีเลขคิวตัวใหญ่');
    });
}
