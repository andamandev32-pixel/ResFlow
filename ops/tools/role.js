/**
 * ResFlow — เครื่องนี้ทำหน้าที่อะไร (RF_ROLE ใน .env · ตัวติดตั้งถามแล้วเขียนให้)
 *   branch = สาขา · both = สาขา + ส่วนกลาง (HQ) · hq = ส่วนกลางอย่างเดียว
 * ไม่ได้ตั้ง (เครื่องที่ติดตั้งก่อนมีตัวเลือกนี้): ลง HQ ไว้แล้ว = both ไม่งั้น branch
 * กติกาเดียวกันอยู่ใน ops\run-resflow.ps1 — แก้ที่หนึ่งต้องแก้อีกที่
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { loadEnv } = require('../../api/src/env');

const ROOT = path.resolve(__dirname, '..', '..');

function getRole() {
    loadEnv(path.join(ROOT, '.env'));
    const r = String(process.env.RF_ROLE || '').trim().toLowerCase();
    if (r === 'branch' || r === 'both' || r === 'hq') return r;
    return fs.existsSync(path.join(ROOT, 'hq', 'node_modules')) ? 'both' : 'branch';
}

module.exports = { getRole, hasBranch: () => getRole() !== 'hq', hasHq: () => getRole() !== 'branch' };
