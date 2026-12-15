/**
 * ResFlow — ตัวซิงก์กับคลาวด์ HQ (ฝั่งสาขา · P6)
 *
 * ทำงานในโปรเซสเดียวกับ API ของสาขา · สาขาเป็นฝ่ายเชื่อมออกเสมอ (อยู่หลัง NAT ของห้าง)
 *   ส่งขึ้น   outbox ที่ยังไม่ส่ง → POST /ingest/v1 ทุก 3 วิ (มีค้างมากก็ส่งต่อทันที)
 *   ดึงลง    (P6 ก้อน 2) เมนู/ค่าตั้งกลาง
 *   relay    (P6 ก้อน 4) งานที่คลาวด์ฝากมา (Beam webhook · มือถือลูกค้า)
 *
 * HQ ล่ม/เน็ตหลุด → ขายต่อได้ปกติ outbox กองไว้ · ลองใหม่แบบถอยห่าง (สูงสุด 60 วิ)
 * ยังไม่จับคู่ → เช็กทุก 30 วิ (จับคู่ระหว่างเซิร์ฟเวอร์รันอยู่ก็เริ่มเอง)
 */
'use strict';
const { hqFetch } = require('./hq-client');
const { applyConfig } = require('./apply-config');
const { fetchImages } = require('./media');

const BATCH = 500;
const PUSH_MS = 3000;
const PULL_MS = 20000;
const MAX_BACKOFF = 60000;
const KEEP_DAYS = 7;

async function loadNode(query) {
    return (await query('SELECT * FROM rf_node')).rows[0] || null;
}

/**
 * ส่งหนึ่งชุด · คืน { sent, more } — more = ยังมีค้างอีก ให้ส่งต่อทันที
 * แยกออกมาให้เทสต์เรียกตรงได้
 */
async function pushOnce({ query }) {
    const node = await loadNode(query);
    if (!node || !node.hq_token) return { sent: 0, more: false, paired: false };
    const rows = (await query(
        `SELECT id::text AS id, branch_id, entity, entity_id, op, payload, row_rev::text AS row_rev
           FROM outbox WHERE synced_at IS NULL ORDER BY id LIMIT ${BATCH}`)).rows;
    if (!rows.length) return { sent: 0, more: false, paired: true };
    const pending = (await query('SELECT count(*)::int AS n FROM outbox WHERE synced_at IS NULL')).rows[0].n;
    const ids = rows.map((r) => r.id);
    const key = `${node.branch_id}:${ids[0]}-${ids[ids.length - 1]}`;
    try {
        await hqFetch(node, 'POST', '/ingest/v1', { rows, pending: pending - rows.length },
            { headers: { 'Idempotency-Key': key }, timeoutMs: 30000 });
    } catch (err) {
        await query(`UPDATE outbox SET attempts = attempts + 1, last_error = $2 WHERE id = ANY($1::bigint[])`,
            [ids, String(err.message).slice(0, 200)]);
        await query('UPDATE rf_node SET hq_last_error = $1', [String(err.message).slice(0, 200)]);
        throw err;
    }
    await query('UPDATE outbox SET synced_at = now() WHERE id = ANY($1::bigint[])', [ids]);
    await query('UPDATE rf_node SET hq_last_push_at = now(), hq_last_error = NULL');
    return { sent: rows.length, more: rows.length === BATCH, paired: true };
}

/**
 * ดึงเมนู/ค่าตั้งกลางหนึ่งรอบ · HQ ตอบ 304 ถ้าไม่เปลี่ยน
 * เปลี่ยน → ใช้กับฐานในทรานแซกชันเดียว แล้วบอกหน้าจอทุกเครื่องให้โหลดใหม่ (SSE)
 */
async function pullOnce({ query, tx, publish }) {
    const node = await loadNode(query);
    if (!node || !node.hq_token) return { paired: false, changed: false };
    let snap;
    try {
        snap = await hqFetch(node, 'GET', '/config/v1?since=' + encodeURIComponent(node.hq_config_rev || 0));
    } catch (err) {
        await query('UPDATE rf_node SET hq_last_error = $1', [String(err.message).slice(0, 200)]);
        throw err;
    }
    if (snap.notModified) {
        await query('UPDATE rf_node SET hq_last_pull_at = now()');
        return { paired: true, changed: false };
    }
    // รูปมาก่อนเมนู — จอที่โหลดใหม่จะได้ไม่เจอรูปเสีย
    await fetchImages(node, (snap.products || []).map((p) => p.image_url));
    const counts = await tx((c) => applyConfig(c, node.branch_id, snap));
    if (publish) {
        publish(node.branch_id, { entity: 'products', op: 'update', id: 'hq-config' });
        publish(node.branch_id, { entity: 'settings', op: 'update', id: 'hq-config' });
    }
    return { paired: true, changed: true, rev: snap.rev, counts };
}

/** รูปที่โหลดไม่สำเร็จรอบก่อน (เน็ตหลุดกลางทาง) — เมนูไม่เปลี่ยนแล้วก็ยังตามเก็บ */
async function retryImages({ query, publish }) {
    const node = await loadNode(query);
    const rows = (await query(
        `SELECT image_url FROM product WHERE branch_id = $1 AND source = 'HQ' AND deleted_at IS NULL
            AND image_url LIKE '/media/products/%'`, [node.branch_id])).rows;
    if (await fetchImages(node, rows.map((r) => r.image_url)) && publish) {
        publish(node.branch_id, { entity: 'products', op: 'update', id: 'hq-config' });
    }
}

function startHqSync({ query, tx, publish, log, loops, app, payDeps }) {
    let stopped = false;
    let backoff = PUSH_MS;
    let timer = null;
    const warn = (m) => (log ? log.warn(m) : console.warn(m));

    async function tick() {
        if (stopped) return;
        let delay = PUSH_MS;
        try {
            const r = await pushOnce({ query });
            if (!r.paired) delay = 30000;
            else if (r.more) delay = 50;
            backoff = PUSH_MS;
        } catch (err) {
            if (err.status === 401) {
                warn('[hq] HQ ไม่รับ token ของสาขา (ถูกยกเลิกการจับคู่?) — จับคู่ใหม่ด้วย npm run hq:pair');
                delay = MAX_BACKOFF;
            } else {
                backoff = Math.min(MAX_BACKOFF, backoff * 2);
                delay = backoff;
                if (backoff >= 24000) warn(`[hq] ส่งข้อมูลขึ้น HQ ไม่สำเร็จ: ${err.message} — ลองใหม่ใน ${Math.round(delay / 1000)} วิ`);
            }
        }
        timer = setTimeout(tick, delay);
    }

    // เก็บกวาด outbox ที่ส่งแล้วเกิน 7 วัน (ของเก่าไว้ resync/ตรวจย้อนได้ช่วงหนึ่ง)
    const sweep = setInterval(() => {
        query(`DELETE FROM outbox WHERE synced_at < now() - interval '${KEEP_DAYS} days'`).catch(() => {});
    }, 3600 * 1000);

    // ── ดึงลง ──
    let pullTimer = null, pullBackoff = PULL_MS;
    async function pullTick() {
        if (stopped) return;
        let delay = PULL_MS;
        try {
            const r = await pullOnce({ query, tx, publish });
            if (!r.paired) delay = 30000;
            else if (!r.changed) await retryImages({ query, publish });
            if (r.changed && log) log.info(`[hq] รับเมนู/ค่าตั้งกลางรุ่น ${r.rev} แล้ว`);
            pullBackoff = PULL_MS;
        } catch (err) {
            pullBackoff = Math.min(MAX_BACKOFF, pullBackoff * 2);
            delay = pullBackoff;
            if (err.status && err.status !== 401) warn(`[hq] ใช้เมนูกลางไม่สำเร็จ: ${err.message}`);
        }
        pullTimer = setTimeout(pullTick, delay);
    }

    timer = setTimeout(tick, 1000);
    pullTimer = setTimeout(pullTick, 1500);
    const extra = (loops || []).map((fn) => fn(() => stopped));
    const kickPull = () => { clearTimeout(pullTimer); pullTimer = setTimeout(pullTick, 0); };

    // ช่อง relay (Beam webhook · มือถือผ่านคลาวด์ · HQ แก้เมนู) — ต้องมี app ไว้ทำคำขอในเครื่อง
    const relay = app ? require('./relay').startRelay({ query, app, payDeps, publish, log, kickPull }) : null;

    return {
        stop() {
            stopped = true; clearTimeout(timer); clearTimeout(pullTimer); clearInterval(sweep);
            if (relay) relay.stop();
            extra.forEach((x) => x && x.stop && x.stop());
        },
        kick() { clearTimeout(timer); timer = setTimeout(tick, 0); kickPull(); if (relay) relay.kick(); },
        kickPull,
    };
}

/** สถานะสำหรับหน้าภาพรวมของสาขา — ไม่มี token */
async function syncStatus({ query }) {
    const n = await loadNode(query);
    const pending = (await query('SELECT count(*)::int AS n, min(created_at) AS oldest FROM outbox WHERE synced_at IS NULL')).rows[0];
    return {
        paired: !!(n && n.hq_token), hqUrl: n ? n.hq_url : null, branchCode: n ? n.hq_branch_code : null,
        pairedAt: n ? n.hq_paired_at : null, lastPushAt: n ? n.hq_last_push_at : null,
        lastPullAt: n ? n.hq_last_pull_at : null, lastError: n ? n.hq_last_error : null,
        configRev: n ? Number(n.hq_config_rev) : 0, pending: pending.n, oldestPending: pending.oldest,
    };
}

module.exports = { startHqSync, pushOnce, pullOnce, syncStatus, loadNode };
