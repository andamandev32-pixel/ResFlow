/**
 * ResFlow — การจัดแท็บและป้ายตัวเลือกของหน้าตั้งค่า · ใช้ร่วมกันระหว่างหน้าตั้งค่าสาขาและ "ค่าตั้งกลาง" ของ HQ
 * ══════════════════════════════════════════════════════════════════
 * สองหน้าต้องเรียงแท็บ เรียงแถว และเรียกชื่อตัวเลือกเหมือนกัน — แก้ที่นี่ที่เดียว
 * กติกาของค่า (ค่าเริ่มต้น · ตรวจ · ชั้นที่ตั้งได้) ยังอยู่ที่ rf-settings.js
 * ⚠️ ตรรกะบริสุทธิ์ — ห้ามอ้าง window / document
 */
(function (root, factory) {
    const m = factory();
    if (typeof module === 'object' && module.exports) module.exports = m;
    else root.RFSettingsUI = m.RFSettingsUI;
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    // [id, ไอคอน Lucide, ชื่อแท็บ, คำอธิบาย, คีย์ตามลำดับแถว]
    const GROUPS = [
        ['shop', 'store', 'ข้อมูลร้าน', 'ชื่อ ที่อยู่ เบอร์โทร และโลโก้ที่ขึ้นบนใบเสร็จและหน้าจอ',
            ['shopName', 'address', 'shopPhone', 'taxId', 'vatRegistered', 'brandLogo']],
        ['pay', 'banknote', 'การรับเงิน', 'ช่องทางจ่าย บัญชีรับเงิน และการตรวจสลิป',
            ['promptpayId', 'shopAccountName', 'shopAccountNos', 'payCash', 'payStaticQr', 'slipMode', 'qrTimeoutSec',
             'payBeamQr', 'staticQrOnlyWhenOffline', 'payBoltCard', 'boltExpirySec']],
        ['staff', 'shield-check', 'สิทธิ์แคชเชียร์', 'เกินวงเงินนี้ต้องให้ผู้จัดการเป็นคนกด',
            ['cashierOverrideLimit', 'cashierDiscountLimit']],
        ['print', 'printer', 'ใบเสร็จและการพิมพ์', 'พิมพ์เมื่อไหร่ และกระดาษขนาดไหน',
            ['receiptFooter', 'autoPrintReceipt', 'counterReceiptOnKioskPaid', 'receiptWidth', 'kitchenSlipWidth', 'closingWidth']],
        ['table', 'qr-code', 'โต๊ะและใบ QR', 'การสั่งของลูกค้าที่โต๊ะ และเลขโต๊ะ/ป้าย',
            ['allowTableQr', 'qrOrderMode', 'autoPrintVisitQr', 'tableQrViaCloud', 'publicBaseUrl', 'tableTagMode']],
        ['kitchen', 'chef-hat', 'ครัวและออเดอร์', 'เวลาเตือนบนจอครัว และการปิดรายการ',
            ['kdsWarnMin', 'kdsDangerMin', 'autoCompleteServedMin']],
        ['kiosk', 'monitor', 'คีออสก์', 'จอสั่งอาหารของลูกค้า',
            ['kioskOrientation', 'kioskScale', 'kioskFrame', 'kioskDiningMode', 'kioskUpsell', 'kioskImages',
             'kioskIdleSec', 'kioskDoneSec', 'kioskOfflineWaitSec']],
        ['voice', 'volume-2', 'ภาษาและเสียง', 'ภาษาบนจอลูกค้าและเสียงบอกขั้นตอน/เรียกคิว',
            ['defaultLang', 'voiceEnabled', 'voiceVolume', 'voiceFollowLang', 'voiceTts', 'voiceInterrupt', 'voiceCallLangs']],
        ['display', 'tv', 'จอแสดงคิว', 'ทีวีแสดงคิวของร้าน',
            ['displayTheme', 'displayHighlights', 'displayHighlightSec', 'displaySound', 'displayTicker']],
        ['menu', 'book-open', 'เมนู', 'สาขาแก้เมนูเองได้ไหม', ['menuFromHqOnly']],
    ];

    // ค่าที่เลือกได้ — ไม่มีในนี้ = กรอกเอง (ข้อความ/ตัวเลข) หรือ เปิด/ปิด
    const CHOICES = {
        slipMode: [['review', 'ให้แคชเชียร์ยืนยัน'], ['auto', 'ผ่านแล้วส่งครัวเลย'], ['off', 'ปิดกล้อง']],
        qrOrderMode: [['AUTO', 'เข้าครัวทันที'], ['CONFIRM', 'รอพนักงานรับก่อน']],
        tableTagMode: [['OFF', 'ไม่ถาม (รับที่เคาน์เตอร์)'], ['TABLE_NO', 'เลขโต๊ะ'], ['TAG_NO', 'เลขป้ายตั้งโต๊ะ']],
        kioskOrientation: [['PORTRAIT', 'แนวตั้ง 9:16'], ['LANDSCAPE', 'แนวนอน 16:9']],
        kioskScale: [[1.25, '21"'], [1.1, '24"'], [1, '27"'], [0.95, '32"']],
        kioskDiningMode: [['ASK', 'ให้ลูกค้าเลือก'], ['DINE_IN', 'ทานที่ร้านอย่างเดียว'], ['TAKE_AWAY', 'กลับบ้านอย่างเดียว']],
        defaultLang: [['th', 'ไทย'], ['en', 'English']],
        voiceCallLangs: [['TH', 'ไทย'], ['TH_EN', 'ไทย + อังกฤษ'], ['EN', 'English']],
        displayTheme: [['light', 'พื้นสว่าง'], ['dark', 'พื้นเข้ม']],
        receiptWidth: [['58mm', '58 มม.'], ['80mm', '80 มม.']],
        kitchenSlipWidth: [['58mm', '58 มม.'], ['80mm', '80 มม.']],
        closingWidth: [['58mm', '58 มม.'], ['80mm', '80 มม.'], ['A4', 'A4']],
    };

    // คำอธิบายในหน้าต่างแก้ค่า
    const HINTS = {
        brandLogo: 'ที่อยู่ไฟล์ใต้ app/ เช่น img/brand/logo.png',
        promptpayId: 'เบอร์โทร 10 หลัก · เลขบัตร 13 หลัก · e-wallet 15 หลัก — ตรวจให้ดี ผิดหนึ่งตัวเงินลูกค้าเข้าบัญชีคนอื่น',
        shopAccountNos: 'หลายบัญชีคั่นด้วย , · ใช้ตรวจว่าสลิปโอนเข้าบัญชีร้านจริง',
        receiptFooter: 'ไม่เกิน 4 บรรทัด',
        vatRegistered: 'เลือก "จด" แล้วใบเสร็จเป็นใบกำกับภาษีอย่างย่อ (ราคาในเมนูรวมภาษีแล้ว)',
        cashierDiscountLimit: '0 = ต้องให้ผู้จัดการเป็นคนให้ส่วนลดเท่านั้น',
        slipMode: '"ผ่านแล้วส่งครัวเลย" ใช้เมื่อมั่นใจความแม่นแล้ว — สลิปที่ไม่ผ่านกฎยังส่งให้แคชเชียร์ตรวจเสมอ',
        payBeamQr: 'ต้องตั้งบัญชี Beam ใน .env ของเครื่องแม่ข่าย — ดู docs/PAYMENTS-BEAM.md',
        payBoltCard: 'ผูกเครื่อง Bolt กับคีออสก์/เคาน์เตอร์ที่หน้าอุปกรณ์',
        allowTableQr: 'ปิดไว้ = ใบ QR ใช้ดูบิลและเรียกเก็บเงินอย่างเดียว',
        qrOrderMode: 'เข้าครัวทันที = ครัวทำได้เลย พนักงานหน้าร้านได้ยินเสียงแจ้ง · รอพนักงานรับก่อน = ลูกค้าสั่งแล้วรายการค้างที่โต๊ะ กดรับจึงเข้าครัว (กันสั่งแกล้ง)',
        tableQrViaCloud: 'มือถือไม่ต้องต่อ Wi-Fi ร้าน · ต้องเชื่อมต่อส่วนกลางก่อน',
        publicBaseUrl: 'มือถือลูกค้าต้องเข้าถึงเครื่องแม่ข่ายของร้านได้ · เว้นว่าง = ใช้ที่อยู่ของเครื่องที่เปิดโต๊ะ',
        kioskDiningMode: 'เลือกแบบเดียว = คีออสก์ข้ามหน้าคำถาม ไปที่เมนูเลย',
        voiceEnabled: 'บทพูดและชื่อไฟล์เสียงอยู่ใน docs/VOICE_SCRIPT.md',
        displayTicker: 'ไม่เกิน 200 ตัวอักษร · ว่างไว้ = ไม่แสดง',
    };

    /** ค่า → ข้อความที่คนอ่าน */
    function show(key, v) {
        const c = CHOICES[key] && CHOICES[key].find(([x]) => x === v);
        if (c) return c[1];
        if (key === 'vatRegistered') return v ? 'จด' : 'ไม่จด';
        if (typeof v === 'boolean') return v ? 'เปิด' : 'ปิด';
        if (v === '' || v == null) return '—';
        const s = String(v);
        if (s.startsWith('data:')) return 'รูปที่อัปโหลด';
        return s.length > 60 ? s.slice(0, 57) + '…' : s;
    }

    return { RFSettingsUI: { GROUPS, CHOICES, HINTS, show } };
});
