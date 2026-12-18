/**
 * ResFlow — ทะเบียนค่าตั้ง 3 ชั้น (HQ → สาขา → เครื่อง)
 * ------------------------------------------------------------
 * ⚠️ ไฟล์ใน shared/ ถูกโหลดทั้งเบราว์เซอร์ เซิร์ฟเวอร์ และอาร์ติแฟกต์คีออสก์
 *    ต้องเป็นตรรกะบริสุทธิ์ — ห้ามอ้าง window, document, fetch, localStorage, process
 *
 * ค่าตั้งใหม่ต้องประกาศที่นี่ก่อนเสมอ: ค่าเริ่มต้น · กติกาตรวจ · ชั้นที่ตั้งได้
 * เซิร์ฟเวอร์ปฏิเสธคีย์ที่ไม่มีในทะเบียน กันพิมพ์ชื่อคีย์ผิดแล้วค่าหายเงียบ ๆ
 *
 * ลำดับการตัดสินค่าจริง (resolve):
 *   เครื่อง → สาขา → HQ → ค่าเริ่มต้น
 *   แต่ถ้าแถวชั้น HQ "ล็อก" ไว้ ใช้ค่า HQ เสมอ ชั้นล่างตั้งทับไม่ได้
 *
 * ชั้นที่ตั้งได้ (layers):
 *   HQ      ส่วนกลางกำหนดให้ทุกสาขาหรือบางสาขา (ส่งลงมาตอนซิงก์ — P6)
 *   BRANCH  ผู้จัดการสาขาตั้งเอง
 *   DEVICE  ตั้งต่อเครื่อง เช่น คีออสก์ตัวหนึ่งเป็นแนวนอน อีกตัวแนวตั้ง
 */
(function (root, factory) {
    const m = factory();
    if (typeof module === 'object' && module.exports) module.exports = m;
    else root.RFSettings = m.RFSettings;
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const LAYERS = ['HQ', 'BRANCH', 'DEVICE'];
    const ALL = LAYERS;
    const HQ_BRANCH = ['HQ', 'BRANCH'];

    /* ── ตัวตรวจ: คืนข้อความผิดพลาดภาษาไทย หรือ null ถ้าผ่าน ── */
    const int = (min, max) => (v) =>
        (Number.isInteger(v) && v >= min && v <= max) ? null : `ต้องเป็นจำนวนเต็ม ${min}–${max}`;
    const num = (min, max) => (v) =>
        (typeof v === 'number' && isFinite(v) && v >= min && v <= max) ? null : `ต้องเป็นตัวเลข ${min}–${max}`;
    const oneOf = (...vals) => (v) => vals.includes(v) ? null : 'ต้องเป็นหนึ่งใน ' + vals.join(' / ');
    const bool = (v) => (typeof v === 'boolean') ? null : 'ต้องเป็นเปิด/ปิด';
    const str = (max) => (v) => (typeof v === 'string' && v.length <= max) ? null : `ต้องเป็นข้อความไม่เกิน ${max} ตัวอักษร`;

    /* เมนูบน/กลุ่มหน้าร้าน/รายงาน — แต่ละรายการ { key, hidden? } */
    const menuLayoutCheck = (v) => {
        const okList = (l) => Array.isArray(l) && l.length <= 40 && l.every((x) => x && typeof x.key === 'string'
            && x.key.length <= 60 && (x.hidden === undefined || typeof x.hidden === 'boolean'));
        if (!v || typeof v !== 'object' || Array.isArray(v)) return 'รูปแบบไม่ถูกต้อง';
        return ['nav', 'ops', 'reports'].every((k) => v[k] === undefined || okList(v[k])) ? null : 'รูปแบบไม่ถูกต้อง';
    };

    /**
     * ทะเบียน — label ใช้แสดงในหน้าตั้งค่าและข้อความผิดพลาด
     * layers คือชั้นที่ "ตั้งค่าได้" · ชั้น HQ ล็อกได้ทุกคีย์ที่ HQ ตั้งได้
     * hqOnly = ตั้งที่ส่วนกลางอย่างเดียว และหน้าตั้งค่าสาขาไม่ต้องแสดง
     * unused = ยังไม่มีโค้ดอ่านค่านี้ — ไม่โชว์ในหน้าตั้งค่า (เก็บคีย์ไว้ให้ค่าที่เคยบันทึกยังผ่านการตรวจ)
     */
    const DEFS = {
        autoPrintReceipt:     { label: 'พิมพ์ใบเสร็จเองเมื่อชำระแล้ว', def: true, check: bool, layers: HQ_BRANCH },
        // คีออสก์ตรวจสลิป/รับชำระเองแล้วพิมพ์ใบเสร็จให้ลูกค้าที่ตู้ — เคาน์เตอร์ไม่ต้องพิมพ์ซ้ำ (ค่าเริ่มปิด)
        counterReceiptOnKioskPaid: { label: 'พิมพ์ใบเสร็จที่เคาน์เตอร์เมื่อคีออสก์ตรวจสลิปผ่าน', def: false, check: bool, layers: HQ_BRANCH },

        // เมนูมาจากส่วนกลางทางเดียว — สาขาดูเมนู/ราคาได้อย่างเดียว (ยังกด "หมด" ได้) ทั้งก่อนและหลังจับคู่
        // ตั้งได้ที่ HQ เท่านั้น (ปิดเมื่อร้านให้สาขามีเมนูของตัวเอง) สาขาปลดเองไม่ได้
        menuFromHqOnly:       { label: 'สาขาดูเมนูและราคาได้อย่างเดียว (แก้ที่ส่วนกลาง)', def: true, check: bool, layers: ['HQ'] },

        /* ── รูปแบบบริการ (P2) ── */
        serviceMode:          { label: 'รูปแบบบริการ', def: 'PAY_FIRST', check: oneOf('PAY_FIRST', 'OPEN_TABLE'), layers: HQ_BRANCH, unused: true },
        // จ่ายก่อนแล้วนั่งรอ: ถามเลขโต๊ะ/เลขป้ายตั้งโต๊ะ ให้พนักงานยกไปถูกที่ · ตั้งรายเครื่องได้ (คีออสก์หน้าร้านกลับบ้านไม่ต้องถาม)
        tableTagMode:         { label: 'ถามเลขโต๊ะ/ป้ายตั้งโต๊ะ', def: 'OFF', check: oneOf('OFF', 'TABLE_NO', 'TAG_NO'), layers: ALL },
        // รับออเดอร์โดยยังไม่มีโต๊ะ (P2+): พนักงานถือมือถือรับออเดอร์ก่อนลูกค้าได้โต๊ะ/ซื้อกลับบ้าน · ใส่โต๊ะ/ชื่อทีหลัง · จ่ายที่แคชเชียร์
        walkInOrder:          { label: 'รับออเดอร์โดยยังไม่มีโต๊ะ', def: false, check: bool, layers: HQ_BRANCH },
        // ใบ QR ประจำการเข้าร้าน (แจกตอนเปิดโต๊ะ) — ดูบิล/เรียกเก็บเงินได้เสมอ ค่านี้คุมแค่การสั่งเพิ่ม
        allowTableQr:         { label: 'ให้ลูกค้าสั่งเพิ่มผ่านใบ QR', def: true, check: bool, layers: HQ_BRANCH },
        // ลูกค้าสั่งผ่านใบ QR: AUTO = เข้าครัวทันที (พนักงานได้ยินเสียงแจ้ง) · CONFIRM = รอพนักงานกดรับก่อนเข้าครัว
        qrOrderMode:          { label: 'ลูกค้าสั่งผ่านใบ QR', def: 'AUTO', check: oneOf('AUTO', 'CONFIRM'), layers: HQ_BRANCH },
        autoPrintVisitQr:     { label: 'พิมพ์ใบ QR ให้ลูกค้าเองตอนเปิดโต๊ะ', def: true, check: bool, layers: HQ_BRANCH },
        // ที่อยู่ที่มือถือลูกค้าเข้าถึงได้ (Wi-Fi ลูกค้า หรือ URL คลาวด์) · ว่าง = ใช้ที่อยู่ของเครื่องที่เปิดโต๊ะ
        publicBaseUrl:        { label: 'ที่อยู่สำหรับลิงก์ใน QR', def: '',
                                check: (v) => (typeof v === 'string' && (v === '' || /^https?:\/\/[^\s]+$/.test(v)) && v.length <= 200)
                                    ? null : 'ต้องขึ้นต้นด้วย http:// หรือ https:// (หรือเว้นว่าง)', layers: HQ_BRANCH },

        // ใบ QR ชี้ไปคลาวด์ HQ (มือถือไม่ต้องต่อ Wi-Fi ร้าน) — ต้องจับคู่กับ HQ แล้ว ไม่งั้นใช้ที่อยู่ในร้านเหมือนเดิม
        tableQrViaCloud:      { label: 'ใบ QR เปิดผ่านคลาวด์ (ไม่ต้องต่อ Wi-Fi ร้าน)', def: false, check: bool, layers: HQ_BRANCH },

        // ส่งมอบแล้ว (SERVED) พนักงานลืมกดปิดรายการ → ระบบปิดให้เองเมื่อเกินเวลานี้ · 0 = ไม่ปิดอัตโนมัติ
        autoCompleteServedMin: { label: 'ปิดรายการเองหลังส่งมอบ (นาที · 0 = ปิดเอง)', def: 30, check: int(0, 720), layers: HQ_BRANCH },

        /* ── ชำระเงิน ── */
        qrTimeoutSec:         { label: 'เวลารอสแกน QR (วินาที)', def: 60, check: int(15, 600), layers: HQ_BRANCH },
        slipScanMode:         { label: 'วิธีสแกนสลิปของแคชเชียร์', def: 'AUTO', check: oneOf('AUTO', 'MANUAL'), layers: HQ_BRANCH },
        slipMode:             { label: 'การตรวจสลิป', def: 'auto', check: oneOf('review', 'auto', 'off'), layers: HQ_BRANCH },
        // เทียบผู้รับเงินบนสลิป — พร้อมเพย์ของร้านนับเป็นบัญชีร้านอยู่แล้ว · สลิปบางธนาคารโชว์ชื่อ/เลขบัญชีจริงแทน
        shopAccountName:      { label: 'ชื่อบัญชีผู้รับเงิน (ตามสลิป)', def: '', check: str(100), layers: HQ_BRANCH },
        // คอลัมน์ branch.promptpay_id — สาขากรอกเอง · ส่วนกลางตั้งแล้วล็อกหรือไม่ก็ได้ (เงินเข้าเบอร์นี้ — ไม่ล็อก = สาขาเปลี่ยนได้)
        promptpayId:          { label: 'พร้อมเพย์ของร้าน', def: '', column: true, unlockable: true, layers: ['HQ'],
                                check: (v) => (typeof v === 'string' && /^(\d{10}|\d{13}|\d{15})?$/.test(v))
                                    ? null : 'ต้องเป็นเบอร์โทร 10 หลัก เลข 13 หลัก หรือ e-wallet 15 หลัก' },
        // คอลัมน์ branch.name_th / address — ส่วนกลางกรอกให้ตอนเปิดสาขา (ตั้งรายสาขา) · เว้นว่าง = สาขากรอกเอง
        // unlockable: ส่วนกลางเลือกไม่ล็อกได้ → เป็นค่าเริ่มต้นที่สาขาแก้ทับได้
        shopName:             { label: 'ชื่อร้าน', def: '', column: true, unlockable: true, layers: ['HQ'], check: str(120) },
        address:              { label: 'ที่อยู่ร้าน', def: '', column: true, unlockable: true, layers: ['HQ'], check: str(300) },
        shopAccountNos:       { label: 'เลขบัญชีรับเงิน', def: '', check: str(200), layers: HQ_BRANCH },
        cashMode:             { label: 'โหมดรับเงินสด', def: 'A', check: oneOf('A', 'B'), layers: HQ_BRANCH, unused: true },
        cashierOverrideLimit: { label: 'วงเงินยืนยันแทนของแคชเชียร์', def: 500, check: num(0, 100000), layers: ['HQ'], hqOnly: true },
        cashierDiscountLimit: { label: 'ส่วนลดสูงสุดที่แคชเชียร์ให้เองได้ (บาท)', def: 0, check: num(0, 100000), layers: ['HQ'], hqOnly: true },

        /* ── ช่องทางชำระ (P3) ── Beam ปิดไว้จนกว่าร้านจะมีบัญชี · ตั้งรายเครื่องได้ (คีออสก์บางตัวไม่มีเครื่อง Bolt) */
        payBeamQr:            { label: 'QR พร้อมเพย์ผ่าน Beam (ยืนยันเอง)', def: false, check: bool, layers: ALL },
        payBoltCard:          { label: 'บัตร/e-wallet ที่เครื่อง Beam Bolt', def: false, check: bool, layers: ALL },
        payStaticQr:          { label: 'QR พร้อมเพย์ของร้าน + ตรวจสลิป', def: true, check: bool, layers: ALL },
        payCash:              { label: 'เงินสดที่เคาน์เตอร์', def: true, check: bool, layers: ALL },
        // QR ของร้านเป็นทางสำรอง: ซ่อนเมื่อ Beam ใช้ได้ แสดงเมื่อ Beam ล่ม/เน็ตหลุด
        staticQrOnlyWhenOffline: { label: 'ใช้ QR ของร้านเฉพาะตอน Beam ใช้ไม่ได้', def: true, check: bool, layers: HQ_BRANCH },
        boltExpirySec:        { label: 'เวลารอแตะบัตรที่เครื่อง Bolt (วินาที)', def: 120, check: int(90, 600), layers: HQ_BRANCH },

        /* ── ครัว ── */
        kdsWarnMin:           { label: 'เตือนเมื่อรอเกิน (นาที)', def: 3, check: int(1, 120), layers: HQ_BRANCH },
        kdsDangerMin:         { label: 'แจ้งด่วนเมื่อรอเกิน (นาที)', def: 6, check: int(1, 240), layers: HQ_BRANCH },

        /* ── เอกสาร ── */
        receiptWidth:         { label: 'ขนาดใบเสร็จ', def: '80mm', check: oneOf('58mm', '80mm'), layers: ALL },
        kitchenSlipWidth:     { label: 'ขนาดสลิปครัว', def: '58mm', check: oneOf('58mm', '80mm'), layers: HQ_BRANCH },
        closingWidth:         { label: 'ขนาดรายงานปิดรอบ', def: '80mm', check: oneOf('58mm', '80mm', 'A4'), layers: HQ_BRANCH },

        /* ── แบรนด์ ── */
        shopPhone:            { label: 'เบอร์โทรร้าน', def: '', check: str(40), layers: HQ_BRANCH },

        /* ── จอแสดงคิว (ทีวี) ── ใช้ร่วมทุกจอของสาขา · เปลี่ยนแล้วจอปรับตามเองผ่าน SSE */
        displayTheme:         { label: 'โทนสีจอแสดงคิว', def: 'light', check: oneOf('light', 'dark'), layers: HQ_BRANCH },
        displayHighlights:    { label: 'เมนูแนะนำบนจอแสดงคิว', def: true, check: bool, layers: HQ_BRANCH },
        displayHighlightSec:  { label: 'วินาทีต่อเมนูแนะนำ', def: 7, check: int(3, 60), layers: HQ_BRANCH },
        displaySound:         { label: 'เสียงเรียกคิว', def: true, check: bool, layers: HQ_BRANCH },
        displayTicker:        { label: 'ข้อความวิ่งด้านล่างจอแสดงคิว', def: '', check: str(200), layers: HQ_BRANCH },

        /* ── ตั้งค่าเมนู (แสดง/ซ่อน · ลำดับ) ── { nav:[{key,hidden}], ops:[…], reports:[…] } · แอดมินคนเดียว (ตรวจที่ route) */
        menuLayout:           { label: 'ตั้งค่าเมนู', def: {}, check: menuLayoutCheck, layers: HQ_BRANCH },
        receiptFooter:        { label: 'ข้อความท้ายใบเสร็จ', def: '', check: str(200), layers: HQ_BRANCH },
        brandLogo:            { label: 'โลโก้ร้าน', def: 'img/brand/logo.png', check: str(500), layers: ['HQ'], hqOnly: true },

        /* ── คีออสก์ (§9, §35) ── ตั้งต่อเครื่องได้ เพราะจอแต่ละจุดต่างกัน */
        kioskOrientation:     { label: 'แนวจอคีออสก์', def: 'PORTRAIT', check: oneOf('PORTRAIT', 'LANDSCAPE'), layers: ALL },
        kioskScale:           { label: 'ขนาดตัวอักษรคีออสก์', def: 1, check: num(0.5, 2), layers: ALL },
        kioskFrame:           { label: 'กรอบจำลองบนจอคอม', def: true, check: bool, layers: ALL },
        kioskDiningMode:      { label: 'การถามทานที่ร้าน/กลับบ้าน', def: 'ASK', check: oneOf('ASK', 'DINE_IN', 'TAKE_AWAY'), layers: ALL },
        kioskUpsell:          { label: 'หน้าแนะนำเมนูก่อนชำระ', def: true, check: bool, layers: ALL },
        kioskImages:          { label: 'แสดงรูปสินค้า', def: true, check: bool, layers: ALL },
        kioskIdleSec:         { label: 'กลับหน้าแรกเมื่อไม่มีคนใช้ (วินาที)', def: 90, check: int(20, 600), layers: ALL },
        kioskOfflineWaitSec:  { label: 'เน็ตหลุดตอนกดชำระ: รอส่งออเดอร์นานสุด (วินาที)', def: 90, check: int(20, 600), layers: ALL },
        kioskDoneSec:         { label: 'ปิดหน้าสรุปออเดอร์ (วินาที)', def: 12, check: int(3, 120), layers: ALL },

        /* ── ภาษาและเสียง (P5) ── ระดับเสียงตั้งต่อเครื่องได้ (คีออสก์ใกล้ทางเดินต้องเบากว่า) */
        defaultLang:          { label: 'ภาษาเริ่มต้นบนจอลูกค้า', def: 'th', check: oneOf('th', 'en'), layers: ALL },
        voiceEnabled:         { label: 'เสียงบอกขั้นตอน', def: true, check: bool, layers: ALL },
        voiceVolume:          { label: 'ระดับเสียง (%)', def: 80, check: int(0, 100), layers: ALL },
        voiceFollowLang:      { label: 'เสียงพูดตามภาษาที่ลูกค้าเลือก', def: true, check: bool, layers: ALL },
        voiceTts:             { label: 'ยังไม่มีไฟล์เสียง: ใช้เสียงสังเคราะห์ของเครื่อง', def: true, check: bool, layers: ALL },
        voiceInterrupt:       { label: 'กันเสียงซ้อน: เสียงใหม่ตัดเสียงเก่า', def: true, check: bool, layers: ALL },
        voiceCallLangs:       { label: 'ภาษาเรียกคิวบนจอแสดงคิว', def: 'TH_EN', check: oneOf('TH', 'EN', 'TH_EN'), layers: ALL },
    };

    /** คีย์ที่เป็นข้อมูลสาขา (ตาราง branch) ไม่ใช่ค่าตั้ง — ทะเบียนนี้ไม่ดูแล */
    const BRANCH_FIELDS = ['shopName', 'branch', 'address', 'taxId', 'vatPercent', 'vatRegistered', 'promptpayId'];

    /** คีย์เก่าที่เลิกใช้แล้ว — ยอมรับตอนอ่าน ไม่ยอมรับตอนบันทึก */
    const LEGACY = ['kioskDiningStep'];

    function defaults() {
        const out = {};
        for (const k of Object.keys(DEFS)) if (!DEFS[k].column) out[k] = DEFS[k].def;
        return out;
    }

    /**
     * ตรวจค่าที่จะบันทึกลงชั้นหนึ่ง
     * @returns {string|null} ข้อความผิดพลาดภาษาไทย
     */
    function validate(key, value, layer) {
        const d = DEFS[key];
        if (!d) return `ไม่รู้จักค่าตั้ง "${key}"`;
        if (!LAYERS.includes(layer)) return 'ชั้นค่าตั้งไม่ถูกต้อง';
        if (!d.layers.includes(layer)) {
            const where = { HQ: 'ส่วนกลาง', BRANCH: 'สาขา', DEVICE: 'รายเครื่อง' }[layer];
            return `"${d.label}" ตั้งที่ระดับ${where}ไม่ได้`;
        }
        const err = d.check(value);
        return err ? `"${d.label}" ${err}` : null;
    }

    /**
     * รวมค่าสามชั้นเป็นค่าจริง
     * @param {{hq?:Object, hqLocked?:Object, branch?:Object, device?:Object}} layers
     *        hq/branch/device = {key: value} · hqLocked = {key: true}
     * @returns {{values:Object, meta:Object}}
     *        meta[key] = {from:'DEFAULT'|'HQ'|'BRANCH'|'DEVICE', locked:boolean}
     *        ค่าในชั้นล่างที่ผิดกติกา (เช่นค่าเก่าที่เลิกรองรับ) ถูกข้าม ไม่ทำให้ทั้งก้อนพัง
     */
    function resolve(layers) {
        const L = layers || {};
        const hq = L.hq || {}, locked = L.hqLocked || {}, br = L.branch || {}, dev = L.device || {};
        const values = {}, meta = {};

        for (const [k, d] of Object.entries(DEFS)) {
            let v = d.def, from = 'DEFAULT';
            const ok = (x, layer) => x !== undefined && d.layers.includes(layer) && !d.check(x);
            // คอลัมน์ของตาราง branch: ส่งค่าออกเฉพาะเมื่อส่วนกลางตั้ง (ไม่งั้นค่าว่างจะทับของสาขา)
            if (d.column) {
                if (hq[k] && ok(hq[k], 'HQ')) {
                    const isFixed = !d.unlockable || !!locked[k];
                    const own = !isFixed && br[k] !== undefined && !d.check(br[k]);   // สาขาแก้ทับค่าที่ไม่ล็อก
                    values[k] = own ? br[k] : hq[k];
                    meta[k] = { from: own ? 'BRANCH' : 'HQ', locked: isFixed };
                }
                continue;
            }

            if (ok(hq[k], 'HQ')) { v = hq[k]; from = 'HQ'; }
            const isLocked = from === 'HQ' && !!locked[k];
            if (!isLocked) {
                if (ok(br[k], 'BRANCH')) { v = br[k]; from = 'BRANCH'; }
                if (ok(dev[k], 'DEVICE')) { v = dev[k]; from = 'DEVICE'; }
            }
            values[k] = v;
            meta[k] = { from, locked: isLocked };
        }
        return { values, meta };
    }

    /** ชั้นนี้ยังตั้งคีย์นี้ได้ไหม (ไม่ติดล็อกของ HQ) */
    function canSet(key, layer, hqLocked) {
        const d = DEFS[key];
        if (!d || !d.layers.includes(layer)) return false;
        if (layer !== 'HQ' && hqLocked && hqLocked[key]) return false;
        return true;
    }

    return {
        RFSettings: { LAYERS, DEFS, BRANCH_FIELDS, LEGACY, defaults, validate, resolve, canSet },
    };
});
