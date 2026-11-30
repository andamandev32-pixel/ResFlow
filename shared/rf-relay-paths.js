/**
 * ResFlow — เส้นทางที่มือถือลูกค้าเรียกผ่านคลาวด์ได้ (P6 relay)
 * ใช้ทั้ง HQ (ด่านแรก) และสาขา (ตรวจซ้ำก่อนทำ) — ตรงกับ route สาธารณะของใบ QR ที่สาขาเท่านั้น
 * token ของการมาครั้งนี้คือสิทธิ์ทั้งหมด ไม่มี cookie หรือสิทธิ์พนักงานผ่านช่องนี้
 */
'use strict';
const TOKEN = '[A-Za-z0-9_-]{8,64}';
const ALLOW = [
    ['GET', new RegExp(`^/api/t/${TOKEN}$`)],
    ['GET', new RegExp(`^/api/t/${TOKEN}/menu$`)],
    ['POST', new RegExp(`^/api/t/${TOKEN}/rounds$`)],
    ['POST', new RegExp(`^/api/t/${TOKEN}/request-bill$`)],
    ['POST', new RegExp(`^/api/t/${TOKEN}/pay$`)],
    ['GET', new RegExp(`^/api/t/${TOKEN}/pay/[A-Za-z0-9_-]{1,64}$`)],
];

function relayAllowed(method, path) {
    return typeof path === 'string' && ALLOW.some(([m, re]) => m === method && re.test(path));
}

module.exports = { relayAllowed, ALLOW };
