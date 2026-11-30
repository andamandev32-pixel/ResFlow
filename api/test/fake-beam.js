/**
 * ResFlow — ตัวจำลอง Beam payment gateway (สำหรับพัฒนาและทดสอบ ก่อนร้านมีบัญชี Beam)
 * ══════════════════════════════════════════════════════════════════
 * ตอบรูปทรงตามเอกสาร docs.beamcheckout.com: charges · bolt-connections · bolt-intents · refunds
 * ตรวจ Basic auth และ idempotency key (key เดิม + payload ต่าง → 412 แบบ Beam)
 *
 *   node test/fake-beam.js            เปิดที่ http://127.0.0.1:8199 (หน้าแรกมีปุ่มบังคับสำเร็จ/ล้ม)
 *   RF_BEAM_BASE_URL=http://127.0.0.1:8199  RF_BEAM_MERCHANT_ID=test-merchant  RF_BEAM_API_KEY=test-key
 *
 * ปุ่มควบคุม (แทนปุ่ม "Mark as Succeeded" ของ playground):
 *   POST /__control/charges/:id       {status: 'SUCCEEDED'|'FAILED', failureCode?}
 *   POST /__control/bolt-intents/:id  {result: 'CH_SUCCEEDED'|'CH_CARD_DECLINED'|..., paymentMethodType?}
 *   POST /__control/down              {down: true|false}   จำลอง Beam ล่ม (ตอบ 503 ทุกคำขอ)
 *   GET  /__control/state             ดูของทั้งหมด (charges, intents, refunds, connections)
 *
 * ⚠️ ห้ามใช้กับเงินจริง — ไม่มีการตรวจอะไรนอกจากรูปทรงคำขอ
 */
'use strict';
const http = require('http');
const crypto = require('crypto');

function createFakeBeam(opts = {}) {
    const merchant = opts.merchantId || 'test-merchant';
    const key = opts.apiKey || 'test-key';
    const state = { charges: new Map(), intents: new Map(), refunds: new Map(), connections: new Map(),
                    idem: new Map(), down: false, calls: [] };
    const id = (p) => p + '_' + crypto.randomBytes(8).toString('hex');

    function send(res, status, body) {
        res.writeHead(status, { 'content-type': 'application/json' });
        res.end(body === undefined ? '' : JSON.stringify(body));
    }

    async function handle(req, res, body) {
        const url = new URL(req.url, 'http://x');
        const p = url.pathname;

        /* ── หน้าควบคุม (ไม่ต้อง auth) ── */
        if (p === '/' && req.method === 'GET') return page(res);
        if (p === '/__control/state') {
            return send(res, 200, { charges: [...state.charges.values()], intents: [...state.intents.values()],
                refunds: [...state.refunds.values()], connections: [...state.connections.values()], down: state.down });
        }
        if (p === '/__control/down' && req.method === 'POST') { state.down = !!body.down; return send(res, 200, { down: state.down }); }
        let m = p.match(/^\/__control\/charges\/([^/]+)$/);
        if (m && req.method === 'POST') {
            const ch = state.charges.get(m[1]);
            if (!ch) return send(res, 404, { errorCode: 'NOT_FOUND' });
            ch.status = body.status === 'FAILED' ? 'FAILED' : 'SUCCEEDED';
            if (ch.status === 'FAILED') ch.failureCode = body.failureCode || 'CH_PROCESSING_FAILED';
            return send(res, 200, ch);
        }
        m = p.match(/^\/__control\/bolt-intents\/([^/]+)$/);
        if (m && req.method === 'POST') {
            const bi = state.intents.get(m[1]);
            if (!bi) return send(res, 404, { errorCode: 'NOT_FOUND' });
            bi.result = body.result || 'CH_SUCCEEDED';
            if (bi.result === 'CH_SUCCEEDED') {
                const chargeId = id('ch');
                bi.chargeId = chargeId;
                bi.paymentMethod = { paymentMethodType: body.paymentMethodType || bi.paymentMethod.paymentMethodType || 'CARD' };
                state.charges.set(chargeId, { chargeId, status: 'SUCCEEDED', amount: bi.amount, currency: 'THB',
                    referenceId: bi.referenceId, paymentMethod: bi.paymentMethod, source: 'BOLT' });
            }
            return send(res, 200, bi);
        }

        /* ── API จำลอง ── */
        if (state.down) return send(res, 503, { errorCode: 'SERVICE_UNAVAILABLE', message: 'Beam (จำลอง) ล่มอยู่' });
        const auth = req.headers.authorization || '';
        const expect = 'Basic ' + Buffer.from(merchant + ':' + key).toString('base64');
        if (auth !== expect) return send(res, 401, { errorCode: 'INVALID_CREDENTIALS_ERROR' });
        state.calls.push({ method: req.method, path: p, body });

        // idempotency — ตามเอกสาร: key เดิม payload เดิม = ตอบผลเดิม · payload ต่าง = 412
        const ik = req.headers['x-beam-idempotency-key'];
        const hash = crypto.createHash('sha256').update(JSON.stringify(body || {})).digest('hex');
        if ((req.method === 'POST' || req.method === 'PATCH')) {
            if (!ik) return send(res, 400, { errorCode: 'MISSING_IDEMPOTENCY_KEY' });
            const prev = state.idem.get(ik);
            if (prev) {
                if (prev.hash !== hash) return send(res, 412, { errorCode: 'IDEMPOTENCY_KEY_ERROR' });
                return send(res, prev.status, prev.body);
            }
        }
        const remember = (status, out) => {
            if (ik) state.idem.set(ik, { hash, status, body: out });
            return send(res, status, out);
        };

        if (p === '/api/v1/charges' && req.method === 'POST') {
            const pm = body.paymentMethod || {};
            if (!Number.isInteger(body.amount) || body.amount <= 0) return remember(400, { errorCode: 'INVALID_AMOUNT' });
            if (pm.paymentMethodType !== 'QR_PROMPT_PAY') return remember(400, { errorCode: 'UNSUPPORTED_IN_FAKE' });
            const chargeId = id('ch');
            const raw = `FAKE-EMV|${chargeId}|${(body.amount / 100).toFixed(2)}`;
            const png = await require('qrcode').toDataURL(raw, { margin: 1, width: 360 });
            const expiry = (pm.qrPromptPay && pm.qrPromptPay.expiryTime) || new Date(Date.now() + 600000).toISOString();
            state.charges.set(chargeId, { chargeId, status: 'PENDING', amount: body.amount, currency: body.currency,
                referenceId: body.referenceId, paymentMethod: { paymentMethodType: 'QR_PROMPT_PAY' }, expiry });
            return remember(200, { chargeId, actionRequired: 'ENCODED_IMAGE',
                encodedImage: { expiry, imageBase64Encoded: png.replace(/^data:image\/png;base64,/, ''), rawData: raw } });
        }
        m = p.match(/^\/api\/v1\/charges\/([^/]+)$/);
        if (m && req.method === 'GET') {
            const ch = state.charges.get(m[1]);
            return ch ? send(res, 200, ch) : send(res, 404, { errorCode: 'NOT_FOUND' });
        }

        if (p === '/api/v1/bolt-connections' && req.method === 'POST') {
            if (!/^\d{6}$/.test(String(body.pairingCode || ''))) return remember(400, { errorCode: 'INVALID_PAIRING_CODE', message: 'รหัสจับคู่ไม่ถูกต้อง' });
            const conn = { id: id('bc'), deviceId: id('dev'), status: 'CONNECTED' };
            state.connections.set(conn.id, conn);
            return remember(200, conn);
        }
        m = p.match(/^\/api\/v1\/bolt-connections\/([^/]+)$/);
        if (m && req.method === 'DELETE') { state.connections.delete(m[1]); return send(res, 200, {}); }

        if (p === '/api/v1/bolt-intents' && req.method === 'POST') {
            if (!state.connections.has(body.boltConnectionId)) return remember(400, { errorCode: 'BOLT_CONNECTION_NOT_FOUND' });
            if (!(body.expiryDurationInSec >= 90 && body.expiryDurationInSec <= 600)) return remember(400, { errorCode: 'INVALID_EXPIRY' });
            const bi = { id: id('bi'), amount: body.amount, currency: body.currency, referenceId: body.referenceId,
                boltConnectionId: body.boltConnectionId, paymentMethod: body.paymentMethod || {}, result: null,
                expiresAt: new Date(Date.now() + body.expiryDurationInSec * 1000).toISOString() };
            state.intents.set(bi.id, bi);
            return remember(200, bi);
        }
        m = p.match(/^\/api\/v1\/bolt-intents\/([^/]+)(\/cancel)?$/);
        if (m) {
            const bi = state.intents.get(m[1]);
            if (!bi) return send(res, 404, { errorCode: 'NOT_FOUND' });
            if (m[2] && req.method === 'PATCH') { if (!bi.result) bi.result = 'BI_CANCELED'; return remember(200, bi); }
            if (!m[2] && req.method === 'GET') return send(res, 200, bi);
        }

        if (p === '/api/v1/refunds' && req.method === 'POST') {
            const ch = state.charges.get(body.chargeId);
            if (!ch || ch.status !== 'SUCCEEDED') return remember(422, { errorCode: 'CHARGE_NOT_REFUNDABLE' });
            const refundId = id('rf');
            state.refunds.set(refundId, { refundId, chargeId: body.chargeId, amount: body.amount || ch.amount,
                reason: body.reason || null, status: 'SUCCEEDED' });
            return remember(200, { refundId });
        }
        return send(res, 404, { errorCode: 'NOT_FOUND' });
    }

    function page(res) {
        const rows = [...state.charges.values()].filter((c) => c.status === 'PENDING').map((c) =>
            `<tr><td>QR</td><td>${c.chargeId}</td><td>${(c.amount / 100).toFixed(2)}</td><td>${c.referenceId || ''}</td>
             <td><button onclick="act('charges','${c.chargeId}',{status:'SUCCEEDED'})">จ่ายสำเร็จ</button>
                 <button onclick="act('charges','${c.chargeId}',{status:'FAILED'})">ล้ม</button></td></tr>`)
            .concat([...state.intents.values()].filter((b) => !b.result).map((b) =>
            `<tr><td>Bolt</td><td>${b.id}</td><td>${(b.amount / 100).toFixed(2)}</td><td>${b.referenceId || ''}</td>
             <td><button onclick="act('bolt-intents','${b.id}',{result:'CH_SUCCEEDED'})">แตะบัตรสำเร็จ</button>
                 <button onclick="act('bolt-intents','${b.id}',{result:'CH_CARD_DECLINED'})">บัตรถูกปฏิเสธ</button></td></tr>`));
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
        res.end(`<!doctype html><meta charset="utf-8"><title>Beam จำลอง</title>
            <style>body{font-family:system-ui;margin:20px}td,th{padding:6px 10px;border-bottom:1px solid #ddd}</style>
            <h2>Beam จำลอง (ห้ามใช้กับเงินจริง)</h2><p>Beam ล่ม: ${state.down ? 'ใช่' : 'ไม่'}
            <button onclick="fetch('/__control/down',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({down:${!state.down}})}).then(()=>location.reload())">สลับ</button></p>
            <table><tr><th>ชนิด</th><th>id</th><th>บาท</th><th>อ้างอิง</th><th></th></tr>${rows.join('') || '<tr><td colspan=5>ไม่มีรายการรอจ่าย</td></tr>'}</table>
            <script>function act(k,i,b){fetch('/__control/'+k+'/'+i,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(b)}).then(()=>location.reload())}
            setTimeout(()=>location.reload(),3000)</script>`);
    }

    const server = http.createServer((req, res) => {
        let raw = '';
        req.on('data', (d) => { raw += d; });
        req.on('end', () => {
            let body = {};
            try { body = raw ? JSON.parse(raw) : {}; } catch { return send(res, 400, { errorCode: 'BAD_JSON' }); }
            handle(req, res, body).catch((err) => send(res, 500, { errorCode: 'FAKE_ERROR', message: err.message }));
        });
    });

    return {
        state,
        listen(port) { return new Promise((ok) => server.listen(port || 0, '127.0.0.1', () => ok(server.address().port))); },
        close() { return new Promise((ok) => server.close(() => ok())); },
    };
}

module.exports = { createFakeBeam };

if (require.main === module) {
    const port = parseInt(process.env.FAKE_BEAM_PORT || '8199', 10);
    createFakeBeam().listen(port).then((p) => console.log(`Beam จำลองพร้อมที่ http://127.0.0.1:${p}`));
}
