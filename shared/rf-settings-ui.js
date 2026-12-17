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

    // คำอธิบายภาษาคนใต้ชื่อรายการ — คีย์ใหม่ต้องเพิ่มที่นี่ (มีเทสต์ตรวจ)
    const DESCS = {
        shopName: 'ชื่อที่ขึ้นบนใบเสร็จและหน้าจอลูกค้า',
        address: 'ที่อยู่ที่พิมพ์บนใบเสร็จ',
        shopPhone: 'เบอร์ติดต่อของร้าน',
        taxId: 'เลข 13 หลักสำหรับใบกำกับภาษี',
        vatRegistered: 'ร้านจดภาษีมูลค่าเพิ่มหรือยัง',
        vatPercent: 'อัตราภาษีที่รวมอยู่ในราคา',
        brandLogo: 'รูปโลโก้บนใบเสร็จและหน้าจอ',
        promptpayId: 'เงินที่ลูกค้าสแกนจ่ายจะเข้าเบอร์หรือเลขนี้',
        shopAccountName: 'ชื่อผู้รับที่ขึ้นบนสลิป ใช้ตรวจสลิป',
        shopAccountNos: 'ใช้ตรวจว่าลูกค้าโอนเข้าบัญชีร้านจริง',
        payCash: 'ลูกค้าจ่ายเงินสดที่เคาน์เตอร์ได้',
        payStaticQr: 'ลูกค้าสแกน QR ของร้าน แล้วให้ตรวจสลิป',
        slipMode: 'ลูกค้าโอนแล้ว ใครเป็นคนตรวจ',
        qrTimeoutSec: 'ให้เวลาลูกค้าสแกนจ่ายนานแค่ไหน',
        payBeamQr: 'QR ที่ระบบรู้เองว่าจ่ายแล้ว (ต้องมีบัญชี Beam)',
        staticQrOnlyWhenOffline: 'โชว์ QR ของร้านเฉพาะตอน Beam ใช้ไม่ได้',
        payBoltCard: 'รับบัตรและ e-wallet ด้วยเครื่อง Bolt',
        boltExpirySec: 'ให้เวลาลูกค้าแตะบัตรนานแค่ไหน',
        cashierOverrideLimit: 'ยอดสูงสุดที่แคชเชียร์ยืนยันเองได้',
        cashierDiscountLimit: 'แคชเชียร์ลดราคาเองได้ไม่เกินกี่บาท',
        receiptFooter: 'ข้อความล่างสุดของใบเสร็จ',
        autoPrintReceipt: 'จ่ายเสร็จแล้วใบเสร็จออกเอง',
        counterReceiptOnKioskPaid: 'จ่ายที่ตู้แล้ว ให้พิมพ์ที่เคาน์เตอร์ด้วยไหม',
        receiptWidth: 'ความกว้างกระดาษใบเสร็จ',
        kitchenSlipWidth: 'ความกว้างกระดาษใบสั่งครัว',
        closingWidth: 'กระดาษของรายงานปิดรอบ',
        allowTableQr: 'ลูกค้าสแกนใบ QR เพื่อสั่งเพิ่มได้ไหม',
        qrOrderMode: 'ลูกค้าสั่งเองแล้ว ต้องรอพนักงานรับไหม',
        autoPrintVisitQr: 'เปิดโต๊ะแล้วใบ QR ออกเอง',
        tableQrViaCloud: 'ลูกค้าใช้เน็ตมือถือสั่งได้',
        publicBaseUrl: 'ที่อยู่เว็บที่ฝังใน QR',
        tableTagMode: 'ถามเพื่อให้พนักงานยกอาหารไปถูกที่',
        kdsWarnMin: 'รอนานกว่านี้ จอครัวจะเตือน',
        kdsDangerMin: 'รอนานกว่านี้ จอครัวจะแจ้งด่วน',
        autoCompleteServedMin: 'เสิร์ฟแล้วลืมกดปิด ระบบปิดให้',
        kioskOrientation: 'จอตู้ตั้งหรือนอน',
        kioskScale: 'ปรับตัวอักษรตามขนาดจอ',
        kioskFrame: 'ใช้ตอนลองบนจอคอมพิวเตอร์',
        kioskDiningMode: 'ถามลูกค้าว่าทานที่ร้านหรือกลับบ้าน',
        kioskUpsell: 'ชวนสั่งเพิ่มก่อนจ่ายเงิน',
        kioskImages: 'โชว์รูปอาหารบนตู้',
        kioskIdleSec: 'ไม่มีคนกดนานเท่านี้ จะกลับหน้าแรก',
        kioskDoneSec: 'หน้าสรุปออเดอร์ค้างไว้นานแค่ไหน',
        kioskOfflineWaitSec: 'เน็ตหลุดตอนจ่าย รอส่งออเดอร์นานแค่ไหน',
        defaultLang: 'ภาษาแรกที่ลูกค้าเห็น',
        voiceEnabled: 'มีเสียงบอกลูกค้าว่าต้องทำอะไร',
        voiceVolume: 'เสียงดังแค่ไหน',
        voiceFollowLang: 'ลูกค้าเลือกภาษาอังกฤษ เสียงก็เป็นอังกฤษ',
        voiceTts: 'ไม่มีไฟล์เสียง ให้เครื่องอ่านแทน',
        voiceInterrupt: 'ไม่ให้เสียงพูดทับกัน',
        voiceCallLangs: 'เรียกคิวเป็นภาษาอะไร',
        displayTheme: 'สีพื้นของจอทีวี',
        displayHighlights: 'โชว์อาหารแนะนำบนจอทีวี',
        displayHighlightSec: 'เปลี่ยนเมนูแนะนำทุกกี่วินาที',
        displaySound: 'มีเสียงตอนเรียกคิว',
        displayTicker: 'ข้อความเลื่อนด้านล่างจอทีวี',
        menuFromHqOnly: 'เปิดไว้ สาขาจะแก้เมนูและราคาเองไม่ได้',
    };

    // รายการที่ร้านทั่วไปไม่ต้องแตะ — พับไว้ใต้ "ตั้งค่าขั้นสูง"
    const ADVANCED = ['qrTimeoutSec', 'boltExpirySec', 'staticQrOnlyWhenOffline', 'publicBaseUrl', 'tableQrViaCloud',
        'autoCompleteServedMin', 'kioskScale', 'kioskFrame', 'kioskIdleSec', 'kioskDoneSec', 'kioskOfflineWaitSec',
        'voiceFollowLang', 'voiceTts', 'voiceInterrupt', 'displayHighlightSec'];

    /** ค่า → ข้อความที่คนอ่าน */
    function show(key, v) {
        const c = CHOICES[key] && CHOICES[key].find(([x]) => x === v);
        if (c) return c[1];
        if (key === 'vatRegistered') return v ? 'จด' : 'ไม่จด';
        if (typeof v === 'boolean') return v ? 'เปิด' : 'ปิด';
        if (v === '' || v == null) return '—';
        const s = String(v);
        if (s.startsWith('data:')) return 'รูปที่อัปโหลด';
        return s;   // ไม่ตัดข้อความ — ตารางค่าตั้งขึ้นบรรทัดใหม่เอง
    }

    return { RFSettingsUI: { GROUPS, CHOICES, HINTS, DESCS, ADVANCED, show } };
});
