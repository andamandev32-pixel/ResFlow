/**
 * P5 สองภาษา + เสียง — ตรวจว่าข้อความที่ลูกค้าเห็นมีคำแปลครบ และคลังเสียงถูกรูปแบบ
 * แก้ข้อความไทยในโค้ดแล้วลืมแก้พจนานุกรม → เทสต์นี้ล้มพร้อมบอกข้อความที่ขาด
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const I18N = require(path.join(ROOT, 'shared', 'rf-i18n.js'));
const CUES = require(path.join(ROOT, 'shared', 'rf-voice-cues.js'));
const { CF_SERVE } = require(path.join(ROOT, 'shared', 'cf-consts.js'));

/** ไฟล์ที่ลูกค้าเห็น → รูปแบบการเรียกแปลในไฟล์นั้น */
const SOURCES = [
    ['app/js/cf-kiosk-core.js', /this\.t\('([^']*)'/g],
    ['app/js/page-table.js', /this\.t\('([^']*)'/g],
    ['app/js/rf-order-panel.js', /\bT\('([^']*)'/g],
];

function keysIn(file, re) {
    const src = fs.readFileSync(path.join(ROOT, file), 'utf8');
    return [...new Set([...src.matchAll(re)].map((m) => m[1]))];
}
const vars = (s) => [...String(s).matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(',');

test('ทุกข้อความที่ลูกค้าเห็นมีคำแปลภาษาอังกฤษ', () => {
    for (const [file, re] of SOURCES) {
        const keys = keysIn(file, re);
        assert.ok(keys.length > 10, file + ': หาการเรียกแปลไม่เจอ — รูปแบบในไฟล์เปลี่ยนไป?');
        const missing = keys.filter((k) => !I18N.has(k, 'en'));
        assert.deepEqual(missing, [], file + ' ยังไม่มีคำแปล');
    }
});

test('ตัวแปร {…} ในคำแปลตรงกับข้อความไทย (ไม่งั้นตัวเลข/ยอดเงินหายจากจอ)', () => {
    for (const [th, en] of Object.entries(I18N.EN)) {
        for (const form of typeof en === 'object' ? [en.one, en.other] : [en]) {
            assert.equal(vars(form), vars(th), `"${th}" → "${form}"`);
        }
    }
});

test('แบบเสิร์ฟ (ร้อน/เย็น/ปั่น/ปกติ) แปลครบ', () => {
    for (const s of Object.values(CF_SERVE)) {
        assert.ok(I18N.has(s.label, 'en'), s.label);
        if (s.short) assert.ok(I18N.has(s.short, 'en'), s.short);
    }
});

test('t(): แทนตัวแปร · ไม่มีคำแปลคืนไทย · ภาษาไทยคืนตัวเอง', () => {
    assert.equal(I18N.t('{n} รายการ', 'en', { n: 3 }), '3 items');
    assert.equal(I18N.t('{n} รายการ', 'en', { n: 1 }), '1 item');
    assert.equal(I18N.t('{n} รายการ', 'th', { n: 3 }), '3 รายการ');
    assert.equal(I18N.t('ข้อความที่ยังไม่แปล {x}', 'en', { x: 1 }), 'ข้อความที่ยังไม่แปล 1');
});

test('คลังเสียง: ชื่อไฟล์ใช้ได้ ไม่ซ้ำ มีบททั้งสองภาษา', () => {
    const ids = CUES.CUES.map((c) => c.id);
    assert.equal(new Set(ids).size, ids.length, 'id ซ้ำ');
    for (const c of CUES.CUES) {
        assert.match(c.id, /^[a-z0-9_]+$/, c.id);
        assert.ok(c.th && c.en && c.when, c.id + ' ขาดบทพูดหรือคำอธิบาย');
        assert.ok(['KIOSK', 'DISPLAY'].includes(c.where), c.id);
    }
});

test('ทุกเสียงที่คีออสก์เรียกมีอยู่ในคลัง', () => {
    const src = fs.readFileSync(path.join(ROOT, 'app/js/cf-kiosk-core.js'), 'utf8');
    const block = src.slice(src.indexOf('cueFor(name, params, prev) {'), src.indexOf('default:', src.indexOf('cueFor(name, params, prev) {')));
    const SCREENS_ONLY = new Set(['dining', 'beamqr', 'bolt', 'done', 'attract', 'item', 'slip']);
    const fromCueFor = [...block.matchAll(/'([a-z0-9_]+)'/g)].map((m) => m[1]).filter((x) => !SCREENS_ONLY.has(x));
    // ไม่ครอบด้วย ) ปิด เพื่อจับ cue('id', true) และ cue(['a', 'b']) ที่ยกอาร์เรย์ด้วย
    const direct = [...src.matchAll(/this\.cue\((?:\[)?'([a-z0-9_]+)'(?:, '([a-z0-9_]+)')?/g)].flatMap((m) => [m[1], m[2]]).filter(Boolean);
    const used = [...new Set(fromCueFor.concat(direct))];
    assert.ok(used.length >= 15, 'หาเสียงที่เรียกไม่เจอ');
    for (const id of used) assert.ok(CUES.get(id), 'ไม่มีเสียง ' + id);
});

test('เรียกคิว: เลขคิวแตกเป็นไฟล์เสียงทีละตัว · ข้อความสังเคราะห์อ่านแบบเดียวกัน', () => {
    assert.deepEqual(CUES.callSequence('A030'), ['q_prefix', 'l_a', 'n0', 'n3', 'n0', 'q_suffix']);
    assert.equal(CUES.callSequence('Z12'), null);                       // ไม่มีเสียงตัว Z → ใช้เสียงสังเคราะห์
    assert.equal(CUES.callText('A030', 'th'), 'ขอเชิญหมายเลข เอ ศูนย์ สาม ศูนย์ รับอาหารที่เคาน์เตอร์ครับ');
    assert.equal(CUES.callText('A030', 'en'), 'Order number A zero three zero is ready at the counter.');
});

test('docs/VOICE_SCRIPT.md ตรงกับคลังเสียง (รัน node tools/gen-voice-script.js หลังแก้บท)', () => {
    const { render } = require(path.join(ROOT, 'tools', 'gen-voice-script.js'));
    const doc = fs.readFileSync(path.join(ROOT, 'docs', 'VOICE_SCRIPT.md'), 'utf8').replace(/\r\n/g, '\n');
    assert.equal(doc, render());
});
