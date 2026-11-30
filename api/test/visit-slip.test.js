/**
 * ใบ QR ประจำการเข้าร้าน — วาดแล้วต้องสแกนได้จริง
 * ถอด QR กลับจากภาพที่จะส่งเข้าเครื่องพิมพ์ด้วย jsqr (ตัวเดียวกับที่ใช้อ่านสลิป)
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const jsQR = require('jsqr');
const { visitSlip } = require('../src/print/raster');

function decode(doc) {
    const img = doc.canvas.getContext('2d').getImageData(0, 0, doc.width, doc.height);
    const r = jsQR(img.data, doc.width, doc.height);
    return r ? r.data : null;
}

for (const width of ['80mm', '58mm']) {
    test(`ใบ QR ${width}: ถอดกลับได้ URL เดิม`, () => {
        const url = 'http://192.168.1.10:8080/app/table.html?t=Ab3dEf6hIj9kLm0n';
        const doc = visitSlip({ shop: 'สุกี้ช้างเผือก', tableLabel: 'A1', orderNo: 'A005',
                                openedAt: new Date(), guests: 3, url, width });
        assert.equal(decode(doc), url);
        assert.equal(doc.width % 8, 0);                 // ESC/POS ต้องกว้างเป็นทวีคูณของ 8 จุด
        assert.ok(doc.bitmap.length === (doc.width / 8) * doc.height);
    });
}

test('ปิดการสั่งผ่าน QR → ข้อความบนใบเปลี่ยน แต่ QR ยังสแกนได้', () => {
    const url = 'https://suki.example/app/table.html?t=zzzzzzzzzzzzzzzz';
    const doc = visitSlip({ tableLabel: 'B2', orderNo: 'A010', url, allowOrdering: false });
    assert.equal(decode(doc), url);
});
