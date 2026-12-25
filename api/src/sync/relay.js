/**
 * ResFlow — รับงานที่คลาวด์ฝากมา (ฝั่งสาขา · P6)
 *
 * สาขาเปิด GET /relay/v1/wait ค้างไว้ตลอด (long-poll ≤25 วิ) — เป็นการเชื่อมออก จึงผ่าน NAT ของห้างได้
 *   CONFIG  HQ แก้เมนู/ค่าตั้ง → ดึงเดี๋ยวนี้ ไม่ต้องรอรอบ 20 วิ
 *   BEAM    Beam แจ้งว่า charge เปลี่ยน → ถาม Beam เองทันที (ไม่เชื่อเนื้อหาที่ส่งต่อมา) แล้วยืนยันรับ
 *   HTTP    มือถือลูกค้าเปิดใบ QR ผ่านคลาวด์ → ทำคำขอในเครื่องด้วย app.inject แล้วส่งผลกลับ
 *           ตรวจเส้นทางซ้ำอีกชั้น และส่ง IP ของมือถือเป็น remoteAddress ให้ rate limit เดิมทำงานต่อมือถือ
 */
'use strict';
const { hqFetch } = require('./hq-client');
const { relayAllowed } = require('../../../shared/rf-relay-paths');

const WAIT_SEC = 25;

async function loadNode(query) { return (await query('SELECT * FROM rf_node')).rows[0] || null; }

async function handleHttp(node, job, { app }) {
    let status = 404, body = { error: 'ไม่พบหน้า' };
    if (relayAllowed(job.method, job.path)) {
        const res = await app.inject({
            method: job.method, url: job.path,
            payload: job.method === 'POST' ? (job.body || {}) : undefined,
            remoteAddress: typeof job.ip === 'string' && job.ip.length < 64 ? job.ip : '0.0.0.0',
            headers: { 'x-rf-relay': '1' },
        });
        status = res.statusCode;
        try { body = res.body ? JSON.parse(res.body) : null; } catch { body = { error: 'คำตอบจากร้านอ่านไม่ได้' }; status = 502; }
    }
    await hqFetch(node, 'POST', '/relay/v1/answer/' + encodeURIComponent(job.id), { status, body });
}

async function handleBeam(node, job, { query, payDeps, publish }) {
    const ch = (await query(
        `SELECT id, order_id FROM payment_charge
          WHERE branch_id = $1 AND status IN ('PENDING','CANCELED','EXPIRED') AND provider = 'BEAM'
            AND (id = $2 OR provider_ref = $3)`,
        [node.branch_id, job.referenceId || '', job.chargeId || ''])).rows[0];
    if (!ch) return;                                   // จบไปแล้ว (poller ทำก่อน) หรือไม่ใช่ของสาขานี้
    const { pollCharge } = require('../payments');
    const st = await pollCharge(node.branch_id, ch.id, payDeps);
    if (st && st !== 'PENDING' && publish) {
        publish(node.branch_id, { entity: 'orders', op: 'update', id: ch.order_id });
        publish(node.branch_id, { entity: 'charges', op: 'update', id: ch.id });
    }
}

/** รอรับงานหนึ่งรอบแล้วทำให้เสร็จ · คืน { paired, jobs } */
async function relayOnce(deps) {
    const node = await loadNode(deps.query);
    if (!node || !node.hq_token) return { paired: false, jobs: 0 };
    const r = await hqFetch(node, 'GET', '/relay/v1/wait?timeout=' + (deps.waitSec == null ? WAIT_SEC : deps.waitSec),
        undefined, { timeoutMs: ((deps.waitSec == null ? WAIT_SEC : deps.waitSec) + 10) * 1000 });
    const jobs = (r && r.jobs) || [];
    const acks = [];
    await Promise.all(jobs.map(async (job) => {
        try {
            if (job.kind === 'HTTP') await handleHttp(node, job, deps);
            else if (job.kind === 'CONFIG') { if (deps.kickPull) deps.kickPull(); }
            else if (job.kind === 'BEAM') { await handleBeam(node, job, deps); acks.push(job.id); }
        } catch (err) {
            if (deps.log) deps.log.warn(`[hq-relay] ทำงาน ${job.kind} ไม่สำเร็จ: ${err.message}`);
        }
    }));
    if (acks.length) await hqFetch(node, 'POST', '/relay/v1/ack', { ids: acks }).catch(() => {});
    return { paired: true, jobs: jobs.length };
}

/** วนรับงานตลอด · เน็ตหลุด/HQ ล่ม → ถอยห่าง 2 → 60 วิ · ยังไม่จับคู่ → เช็กทุก 30 วิ */
function startRelay(deps) {
    let stopped = false, backoff = 2000, timer = null, running = false;
    async function loop() {
        if (stopped || running) return;
        running = true;
        let delay = 0;
        try {
            const r = await relayOnce(deps);
            if (!r.paired) delay = 30000;
            backoff = 2000;
        } catch (err) {
            // บอกครั้งแรกที่หลุด และทุกครั้งที่ถอยจนสุด — ไม่ท่วม log ตอน HQ ล่มนาน
            if (deps.log && (backoff === 2000 || backoff >= 60000)) deps.log.warn(`[hq-relay] ${err.message}`);
            delay = backoff;
            backoff = Math.min(60000, backoff * 2);
        }
        running = false;
        if (!stopped) timer = setTimeout(loop, delay);
    }
    timer = setTimeout(loop, 500);
    return {
        stop() { stopped = true; clearTimeout(timer); },
        // เพิ่งจับคู่/เน็ตเพิ่งกลับ — ไม่ต้องรอรอบ 30 วิ (ถ้ากำลังรออยู่แล้วก็ไม่เปิดซ้อน)
        kick() { if (!running) { clearTimeout(timer); timer = setTimeout(loop, 0); } },
    };
}

module.exports = { relayOnce, startRelay };
