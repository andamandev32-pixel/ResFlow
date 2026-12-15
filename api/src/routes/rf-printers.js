/**
 * ResFlow — จัดการเครื่องพิมพ์ (§19) · ยกจาก cafeflow (devices.js + orders.js) มารวมไว้ไฟล์เดียว
 * ══════════════════════════════════════════════════════════════════
 *   POST/PATCH /api/printers            เพิ่ม/แก้เครื่องพิมพ์ (ลบจริงไม่ได้ — ปิดใช้งานแทน เพราะ print_job เก่าอ้างอยู่)
 *   GET        /api/printers/usb        เครื่องพิมพ์ที่เครื่องแม่ข่ายมองเห็น (ตัวเลือก USB)
 *   POST       /api/printers/test       พิมพ์ทดสอบด้วยค่าในฟอร์ม (ยังไม่ต้องบันทึก)
 *   POST       /api/orders/:id/kiosk-ticket   บัตรคิวของคีออสก์
 *   GET        /api/orders/:id/print-preview  พรีวิวตามจริง (บิตแมปชุดเดียวกับที่ส่งเข้าเครื่อง)
 *   GET        /api/print/jobs/:id      สถานะงานพิมพ์ใบเดียว
 *   POST       /api/print/jobs/:id/dismiss    ไม่ต้องพิมพ์ใบที่ล้มเหลวแล้ว
 *
 * ★ ทุกเครื่องพิมพ์เป็นแถวใน `device` (kind = 'PRINTER') ซึ่งติด trigger rf_outbox อยู่แล้ว
 *   — outbox เขียนโดย trigger ไม่ใช่โค้ดนี้ · คอลัมน์ใหม่ (printer_conn/usb, print_dots, serves_kiosk) ไม่ลับ
 */
'use strict';
const path = require('path');
const crypto = require('crypto');
const net = require('net');
const { listUsbPrinters, isLinuxDevice } = require('../print/usb');
const { publish } = require('./stream');
const { CFPerms } = require(path.join(__dirname, '..', '..', '..', 'shared', 'cf-perms.js'));
const { CF_STATION_KEYS } = require(path.join(__dirname, '..', '..', '..', 'shared', 'cf-consts.js'));

function registerPrinters(app, { query, tx, branchId, helpers }) {
    const { context, requirePerm, handle, audit, touch, ApiError, settingsOf } = helpers;
    const itemsForStation = (...a) => require('./orders').itemsForStation(...a);

    /* ── ตรวจ/แปลงค่าจากฟอร์ม → คอลัมน์ของ device (cur = แถวเดิมตอนแก้ · ฟิลด์ที่ไม่ส่งใช้ค่าเดิม) ── */
    async function printerFields(c, body, cur) {
        const pick = (k, dflt) => (body[k] !== undefined ? body[k] : dflt);

        const name = String(pick('name', cur && cur.name_th) || '').trim();
        if (!name) throw new ApiError(400, 'ต้องตั้งชื่อเครื่องพิมพ์');

        const conn = pick('conn', (cur && cur.printer_conn) || 'NETWORK');
        if (!['NETWORK', 'USB'].includes(conn)) throw new ApiError(400, 'การเชื่อมต่อต้องเป็น LAN หรือ USB');
        // USB + ผูกคีออสก์ ไม่เลือกเครื่อง = เสียบที่ตัวตู้ (เบราว์เซอร์บนตู้พิมพ์เอง)
        // USB + ผูกคีออสก์ + เลือกเครื่อง = ตู้อยู่บนเครื่องแม่ข่าย — เซิร์ฟเวอร์ส่ง ESC/POS ตรง
        const kiosk = pick('kiosk', cur ? cur.serves_kiosk : null) || null;

        let host = null, port = 9100, usb = null;
        if (conn === 'NETWORK') {
            host = String(pick('host', cur && cur.printer_host) || '').trim();
            if (!net.isIP(host)) throw new ApiError(400, 'IP ของเครื่องพิมพ์ไม่ถูกต้อง เช่น 192.168.1.50');
            port = Number(pick('port', (cur && cur.printer_port) || 9100));
            if (!Number.isInteger(port) || port < 1 || port > 65535) {
                throw new ApiError(400, 'พอร์ตต้องเป็นตัวเลข 1–65535 (ปกติคือ 9100)');
            }
        } else {
            usb = String(pick('usb', cur && cur.printer_usb) || '').trim() || null;
            if (!usb && !kiosk) throw new ApiError(400, 'ต้องเลือกเครื่องพิมพ์ USB');
            if (usb && process.platform !== 'win32' && !isLinuxDevice(usb)) {
                throw new ApiError(400, 'เครื่องพิมพ์ USB ต้องเป็นอุปกรณ์เช่น /dev/usb/lp0');
            }
        }

        // ผูกคีออสก์แล้วไม่ผูกสถานี (เครื่องนี้พิมพ์แค่บัตรคิวของตู้นั้น — printerFor() ข้ามเครื่องพวกนี้)
        if (kiosk) {
            const k = await c.query(
                `SELECT id FROM device WHERE id = $1 AND branch_id = $2 AND kind = 'KIOSK'`, [kiosk, branchId()]);
            if (!k.rows.length) throw new ApiError(400, 'ไม่พบคีออสก์ที่เลือก');
        }
        const station = kiosk ? null : (pick('station', cur ? cur.assigned_station : null) || null);
        if (station && !CF_STATION_KEYS.includes(station)) throw new ApiError(400, 'ส่วนที่พิมพ์ไม่ถูกต้อง');

        const paper = pick('paperWidth', (cur && cur.paper_width) || '80mm');
        if (!['58mm', '80mm'].includes(paper)) throw new ApiError(400, 'กระดาษต้องเป็น 58mm หรือ 80mm');

        const fallback = pick('fallbackId', cur ? cur.fallback_printer_id : null) || null;
        if (fallback) {
            if (cur && fallback === cur.id) throw new ApiError(400, 'เครื่องสำรองต้องเป็นเครื่องอื่น ไม่ใช่ตัวเอง');
            const fb = await c.query(
                `SELECT id FROM device WHERE id = $1 AND branch_id = $2 AND kind = 'PRINTER' AND active
                    AND serves_kiosk IS NULL`, [fallback, branchId()]);
            if (!fb.rows.length) throw new ApiError(400, 'ไม่พบเครื่องพิมพ์สำรองที่เลือก');
        }

        // ความกว้างที่พิมพ์ได้ (จุด) — null = มาตรฐาน 203 dpi ตามขนาดกระดาษ
        let dots = pick('dots', cur ? cur.print_dots : null);
        dots = dots == null || dots === '' ? null : Number(dots);
        if (dots != null && !(Number.isInteger(dots) && dots >= 200 && dots <= 832 && dots % 8 === 0)) {
            throw new ApiError(400, 'ความกว้างที่พิมพ์ได้ต้องเป็นจำนวนจุด 200–832 ที่หารด้วย 8 ลงตัว');
        }

        const active = pick('active', cur ? cur.active : true) !== false;
        return { name, conn, host, port, usb, station, kiosk, paper, dots, fallback, active };
    }

    /** เครื่องพิมพ์ที่เครื่องแม่ข่ายมองเห็น — ใช้เติมตัวเลือก USB */
    app.get('/api/printers/usb', handle(async (req) => {
        const ctx = await context(req);
        requirePerm(ctx, 'MENU_EDIT');
        try {
            return { platform: process.platform, printers: await listUsbPrinters() };
        } catch (err) {
            throw new ApiError(500, 'อ่านรายชื่อเครื่องพิมพ์ในเครื่องไม่ได้: ' + err.message);
        }
    }));

    async function savePrinter(c, ctx, id, isNew, body) {
        let cur = null;
        if (!isNew) {
            cur = (await c.query(
                `SELECT * FROM device WHERE id = $1 AND branch_id = $2 AND kind = 'PRINTER' FOR UPDATE`,
                [id, branchId()])).rows[0];
            if (!cur) throw new ApiError(404, 'ไม่พบเครื่องพิมพ์');
        }
        const f = await printerFields(c, body, cur);

        if (isNew) {
            await c.query(
                `INSERT INTO device (id, branch_id, kind, name_th, printer_conn, printer_host, printer_port,
                                     printer_usb, assigned_station, paper_width, fallback_printer_id, active,
                                     print_dots, serves_kiosk)
                 VALUES ($1,$2,'PRINTER',$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
                [id, branchId(), f.name, f.conn, f.host, f.port, f.usb, f.station, f.paper,
                 f.fallback, f.active, f.dots, f.kiosk]);
        } else {
            await c.query(
                `UPDATE device SET name_th = $3, printer_conn = $4, printer_host = $5, printer_port = $6,
                        printer_usb = $7, assigned_station = $8, paper_width = $9,
                        fallback_printer_id = $10, active = $11, print_dots = $12, serves_kiosk = $13
                  WHERE id = $1 AND branch_id = $2`,
                [id, branchId(), f.name, f.conn, f.host, f.port, f.usb, f.station, f.paper,
                 f.fallback, f.active, f.dots, f.kiosk]);
            // ปิดเครื่องที่เป็นสำรองของเครื่องอื่น → ถอดออก ไม่งั้นดูเหมือนมีสำรองแต่ใช้ไม่ได้จริง
            if (!f.active) {
                await c.query(
                    `UPDATE device SET fallback_printer_id = NULL
                      WHERE branch_id = $1 AND fallback_printer_id = $2`, [branchId(), id]);
            }
        }

        await audit(c, branchId(), {
            eventType: 'DEVICE_UPDATE', actorKind: ctx.actorKind,
            actorUserId: ctx.actorUserId, deviceId: ctx.deviceId, ip: ctx.ip,
            reason: (isNew ? 'เพิ่มเครื่องพิมพ์ ' : 'แก้ไขเครื่องพิมพ์ ') + f.name,
            payload: { printerId: id, conn: f.conn, host: f.host, usb: f.usb, station: f.station },
        });
        await touch(c, branchId(), 'devices', id, isNew ? 'insert' : 'update');
        return { ok: true, id };
    }

    app.post('/api/printers', handle(async (req) => {
        const ctx = await context(req);
        requirePerm(ctx, 'MENU_EDIT');
        const id = 'PRN-' + crypto.randomBytes(3).toString('hex').toUpperCase();
        const out = await tx((c) => savePrinter(c, ctx, id, true, req.body || {}));
        publish(branchId(), { entity: 'devices', op: 'insert', id });
        return out;
    }));

    app.patch('/api/printers/:id', handle(async (req) => {
        const ctx = await context(req);
        requirePerm(ctx, 'MENU_EDIT');
        const out = await tx((c) => savePrinter(c, ctx, req.params.id, false, req.body || {}));
        publish(branchId(), { entity: 'devices', op: 'update', id: req.params.id });
        return out;
    }));

    /**
     * พิมพ์ทดสอบ — ใช้ค่าในฟอร์ม (ยังไม่บันทึกก็ได้) ปรับความละเอียด/กระดาษแล้วกดซ้ำได้ทันที
     * ส่งตรงไม่ผ่านคิว: คนกดยืนรออยู่หน้าเครื่อง ต้องรู้ผลเดี๋ยวนั้น และใบทดสอบไม่ต้องลองซ้ำหรือตกเครื่องสำรอง
     */
    app.post('/api/printers/test', handle(async (req) => {
        const ctx = await context(req);
        requirePerm(ctx, 'MENU_EDIT');
        const body = Object.assign({}, req.body || {});
        if (!String(body.name || '').trim()) body.name = 'เครื่องพิมพ์';
        const f = await tx((c) => printerFields(c, body, null));
        if (f.conn === 'USB' && f.kiosk && !f.usb) {
            throw new ApiError(400, 'เครื่องนี้เสียบที่ตู้คีออสก์ — เซิร์ฟเวอร์สั่งพิมพ์ไม่ถึง ทดสอบโดยสั่งออเดอร์ที่ตู้');
        }

        const { testPage } = require('../print/raster');
        const escpos = require('../print/escpos');
        const { targetOf, sendTo } = require('../print/worker');
        const doc = testPage({ name: f.name, width: f.paper, dots: f.dots,
                               conn: f.conn === 'USB' ? 'USB · ' + f.usb : `LAN · ${f.host}:${f.port}` });
        const target = targetOf({ printer_conn: f.conn, printer_host: f.host, printer_port: f.port,
                                  printer_usb: f.usb, name_th: f.name }, false);
        try {
            await sendTo(target, escpos.document({ bitmap: doc.bitmap, width: doc.width, height: doc.height }));
        } catch (err) {
            throw new ApiError(502, 'ส่งไปเครื่องพิมพ์ไม่ได้: ' + (err.message || err));
        }
        return { ok: true, dots: doc.width };
    }));

    /* ══════════════════════════════════════════════════════
       พรีวิว + บัตรคิวคีออสก์
       ══════════════════════════════════════════════════════ */
    const printerInfo = (p) => (p ? { id: p.id, name: p.name_th, conn: p.printer_conn || 'NETWORK' } : null);

    async function loadOrder(c, id) {
        const o = (await c.query('SELECT * FROM cf_order WHERE id = $1 AND branch_id = $2', [id, branchId()])).rows[0];
        if (!o) throw new ApiError(404, 'ไม่พบออเดอร์');
        return o;
    }

    /** พรีวิวตามจริง — ความกว้างเป็นของเครื่องพิมพ์ที่ใช้จริง (?doc=receipt | ?doc=kslip&station=BAR&round=1) */
    app.get('/api/orders/:id/print-preview', handle(async (req) => {
        const ctx = await context(req);
        const isSlip = req.query.doc === 'kslip';
        // สลิปครัว: ครัวดูได้ด้วย (สิทธิ์เดียวกับตอนสั่งพิมพ์) · ใบเสร็จ: คนรับเงินเท่านั้น
        if (!(isSlip && ctx.user && CFPerms.can(ctx.user.role, 'KITCHEN'))) requirePerm(ctx, 'PAY_RECEIVE');
        const { receipt, kitchenSlip, bitsToPng, loadLogo } = require('../print/raster');
        const { printerFor } = require('../print/worker');

        const r = await tx(async (c) => {
            const o = await loadOrder(c, req.params.id);
            if (!isSlip) {
                require('./orders').assertReceiptable(o);
                const printer = await printerFor(c, branchId(), null);
                const width = (printer && printer.paper_width) || '80mm';
                const items = await itemsForStation(c, o.id, null);
                const pay = (await c.query(
                    "SELECT * FROM payment WHERE order_id = $1 AND status = 'PAID' LIMIT 1", [o.id])).rows[0] || null;
                const branch = (await c.query('SELECT * FROM branch WHERE id = $1', [branchId()])).rows[0];
                const cashier = o.cashier_id
                    ? (await c.query('SELECT name_th FROM app_user WHERE id = $1', [o.cashier_id])).rows[0] : null;
                const settings = await settingsOf(c, branchId());
                const doc = receipt({ order: { ...o, orderNo: o.order_no }, items, payment: pay, branch, width,
                                      cashier: cashier ? cashier.name_th : null, dots: printer && printer.print_dots,
                                      settings, logo: await loadLogo(settings.brandLogo) });
                return { doc, width, printer };
            }
            const station = String(req.query.station || '');
            const round = req.query.round ? parseInt(req.query.round, 10) : null;
            const printer = await printerFor(c, branchId(), station);
            const width = (printer && printer.paper_width) || '58mm';
            const items = await itemsForStation(c, o.id, station, round);
            if (!items.length) return null;
            const { CF_STATIONS } = require(path.join(__dirname, '..', '..', '..', 'shared', 'cf-consts.js'));
            const doc = kitchenSlip({ order: o, items, station, width, roundNo: round || 1,
                                      stationLabel: (CF_STATIONS[station] || {}).label || station,
                                      dots: printer && printer.print_dots,
                                      ...await require('../print/worker').slipShop(c, branchId(), await settingsOf(c, branchId())) });
            return { doc, width, printer };
        });
        if (!r) throw new ApiError(404, 'สถานีนี้ไม่มีรายการในออเดอร์');

        const png = bitsToPng(r.doc.bitmap, r.doc.width, r.doc.height);
        return { image: 'data:image/png;base64,' + png.toString('base64'),
                 width: r.width, dots: r.doc.width, printer: printerInfo(r.printer) };
    }));

    /**
     * บัตรคิว — คีออสก์เรียกตอนขึ้นหน้าเสร็จสิ้น ออกที่เครื่องพิมพ์ที่ผูกกับตู้นั้น
     * ไม่ได้ผูกเครื่องพิมพ์ไว้ → ไม่พิมพ์ (ไม่ใช่ error) · พิมพ์ครั้งเดียวต่อออเดอร์ (หน้าวาดซ้ำได้หลายรอบ)
     */
    app.post('/api/orders/:id/kiosk-ticket', handle(async (req) => {
        const ctx = await context(req);
        const kioskId = ctx.device && ctx.device.kind === 'KIOSK' ? ctx.device.id
            : (ctx.user ? String((req.body || {}).kioskId || '') : null);
        if (!kioskId) throw new ApiError(401, 'เครื่องนี้ยังไม่ได้จับคู่กับร้าน');
        const kind = String((req.body || {}).kind || 'CASH');

        return tx(async (c) => {
            const o = await loadOrder(c, req.params.id);
            const done = await c.query(
                "SELECT 1 FROM print_job WHERE order_id = $1 AND doc_type = 'PAYMENT_TICKET' LIMIT 1", [o.id]);
            if (done.rows.length) return { printed: false, reason: 'already' };

            const printer = (await c.query(
                `SELECT * FROM device WHERE branch_id = $1 AND kind = 'PRINTER' AND active
                    AND serves_kiosk = $2 ORDER BY id LIMIT 1`, [branchId(), kioskId])).rows[0];
            if (!printer) return { printed: false, reason: 'no-printer' };

            const { kioskTicket } = require('../print/raster');
            const escpos = require('../print/escpos');
            const { enqueue, ticketPayment } = require('../print/worker');
            const branch = (await c.query('SELECT * FROM branch WHERE id = $1', [branchId()])).rows[0];
            const items = await itemsForStation(c, o.id, null);
            const width = printer.paper_width || '80mm';
            const settings = await settingsOf(c, branchId());
            const logo = await require('../print/raster').loadLogo(settings.brandLogo);
            let doc;
            if (kind === 'PAID') {
                // จ่ายแล้ว = ใบเสร็จแบบเดียวกับแคชเชียร์ + เลขคิวตัวใหญ่ (ลูกค้าได้ใบเดียว)
                const pay = (await c.query(
                    "SELECT * FROM payment WHERE order_id = $1 AND status = 'PAID' LIMIT 1", [o.id])).rows[0] || null;
                const { receipt } = require('../print/raster');
                doc = receipt({ order: { ...o, orderNo: o.order_no }, items, payment: pay, branch, width,
                                dots: printer.print_dots, settings, logo, queueBlock: true });
            } else {
                doc = kioskTicket({ order: { ...o, orderNo: o.order_no }, items, branch, kind, width,
                                    dots: printer.print_dots, settings, payment: await ticketPayment(c, o.id), logo });
            }

            // USB ไม่ได้เลือกเครื่อง = เสียบที่ตัวตู้ — เซิร์ฟเวอร์ส่งไม่ถึง ส่งภาพกลับให้เบราว์เซอร์บนตู้พิมพ์เอง
            // บันทึกเป็น DONE ไว้กันพิมพ์ซ้ำ — worker ไม่หยิบ เพราะไม่ใช่ QUEUED
            if (printer.printer_conn === 'USB' && !printer.printer_usb) {
                const { bitsToPng, mmOf } = require('../print/raster');
                const png = bitsToPng(doc.bitmap, doc.width, doc.height);
                const r = await c.query(
                    `INSERT INTO print_job (branch_id, order_id, device_id, doc_type, paper_width, status, printed_at)
                     VALUES ($1,$2,$3,'PAYMENT_TICKET',$4,'DONE',now()) RETURNING id`,
                    [branchId(), o.id, printer.id, width]);
                // escpos = byte พร้อมพิมพ์ — ตัวพิมพ์บนตู้ (ops/kiosk-printer) ส่งเข้า USB เงียบ ๆ ได้เลย
                const bytes = escpos.document({ bitmap: doc.bitmap, width: doc.width, height: doc.height });
                return { printed: true, local: true, jobId: r.rows[0].id, dots: doc.width, mm: mmOf(doc.width),
                         escpos: Buffer.from(bytes).toString('base64'),
                         image: 'data:image/png;base64,' + png.toString('base64') };
            }

            const payload = escpos.document({ bitmap: doc.bitmap, width: doc.width, height: doc.height });
            const jobId = await enqueue(c, branchId(), {
                orderId: o.id, deviceId: printer.id, docType: 'PAYMENT_TICKET', paperWidth: width, payload,
            });
            return { printed: true, jobId, printer: printerInfo(printer) };
        });
    }));

    /* ══════════════════════════════════════════════════════
       งานพิมพ์ (คิวพิมพ์ + retry อยู่ใน orders.js)
       ══════════════════════════════════════════════════════ */

    /** สถานะงานพิมพ์ใบเดียว — หน้าจอถามซ้ำหลังสั่งพิมพ์ เพื่อบอกได้ว่าออกหรือพัง */
    app.get('/api/print/jobs/:id', handle(async (req) => {
        const ctx = await context(req);
        if (!ctx.user) throw new ApiError(401, 'ต้องเข้าสู่ระบบก่อน');
        const r = await query(
            `SELECT j.id, j.status, j.attempts, j.last_error, d.name_th AS printer
               FROM print_job j LEFT JOIN device d ON d.id = j.device_id
              WHERE j.id = $1 AND j.branch_id = $2`, [req.params.id, branchId()]);
        if (!r.rows.length) throw new ApiError(404, 'ไม่พบงานพิมพ์');
        return r.rows[0];
    }));

    /** ไม่ต้องพิมพ์ใบนี้แล้ว (เช่น ครัวทำไปแล้วจากจอ KDS) — เก็บเป็นประวัติ ไม่เตือนอีก */
    app.post('/api/print/jobs/:id/dismiss', handle(async (req) => {
        const ctx = await context(req);
        requirePerm(ctx, 'PAY_RECEIVE');
        const r = await query(
            `UPDATE print_job SET status = 'CANCELLED'
              WHERE id = $1 AND branch_id = $2 AND status = 'FAILED' RETURNING id, order_id, doc_type`,
            [req.params.id, branchId()]);
        if (!r.rows.length) throw new ApiError(404, 'ไม่พบงานพิมพ์ที่ล้มเหลว');
        await audit({ query }, branchId(), {
            eventType: 'PRINT', orderId: r.rows[0].order_id, actorKind: ctx.actorKind,
            actorUserId: ctx.actorUserId, deviceId: ctx.deviceId, ip: ctx.ip,
            reason: 'ไม่พิมพ์งานที่พิมพ์ไม่ออก', payload: { jobId: req.params.id, docType: r.rows[0].doc_type },
        });
        return { ok: true };
    }));
}

module.exports = { registerPrinters };
