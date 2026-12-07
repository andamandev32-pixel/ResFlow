/**
 * ResFlow — พจนานุกรมสองภาษา (P5) · ไทย / English
 * ══════════════════════════════════════════════════════════════════
 * กุญแจคือข้อความไทยตามที่เขียนในโค้ด — อ่านโค้ดแล้วรู้ทันทีว่าจอขึ้นอะไร
 * และถ้ายังไม่มีคำแปล จอจะแสดงไทย (ไม่มีวันขึ้นกุญแจแปลก ๆ อย่าง "kiosk.pay.title")
 *
 *   RFI18n.t('ตะกร้าของคุณ', 'en')                 → 'Your order'
 *   RFI18n.t('{n} รายการ', 'en', { n: 3 })          → '3 items'
 *
 * คำแปลที่ขึ้นกับจำนวน (ไทยไม่มีพหูพจน์ อังกฤษมี) เขียนเป็น { one, other } — เลือกจากตัวแปร n
 * ตัวแปรเขียนเป็น {ชื่อ} ทั้งในไทยและอังกฤษ — ค่าที่แทนเข้าไปไม่ถูก escape (บางที่ใส่ <b> ตั้งใจ)
 * ผู้เรียกต้อง escape ค่าที่มาจากผู้ใช้เอง
 *
 * ⚠️ แก้ข้อความไทยในโค้ดแล้วต้องแก้กุญแจที่นี่ด้วย — api/test/rf-i18n.test.js ตรวจให้
 * ⚠️ ตรรกะบริสุทธิ์ ไม่มี fetch/localStorage — ฝังในอาร์ติแฟกต์ได้
 */
(function (root, factory) {
    const m = factory();
    if (typeof module === 'object' && module.exports) module.exports = m;
    else root.RFI18n = m;
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const EN = {
        /* ── ร่วม ── */
        'ร้อน': 'Hot', 'เย็น': 'Iced', 'ปั่น': 'Frappé', 'ปกติ': 'Regular',
        'เดโม': 'Demo',
        'ย้อนกลับ': 'Back',
        'ยกเลิก': 'Cancel',
        'บันทึก': 'Save',
        'ปิด': 'Close',
        'รวม': 'Total',
        'ยอดรวม': 'Total',
        'จำนวน': 'Quantity',
        'ลด': 'Decrease',
        'เพิ่ม': 'Increase',
        'ลดจำนวน': 'Decrease quantity',
        'เพิ่มจำนวน': 'Increase quantity',
        'แบบ': 'Style',
        'ต้องเลือก': 'Required',
        'ต้องเลือก "{g}"': 'Please choose "{g}"',
        'เลือกได้หลายอย่าง': 'Choose any',
        'QR พร้อมเพย์': 'PromptPay QR',
        'เครือข่ายของร้านขัดข้อง — เลือกเมนูต่อได้ ระบบจะส่งออเดอร์ให้เมื่อกลับมาเชื่อมต่อ':
            'We are briefly offline — keep ordering, we will send it once we reconnect',
        'กำลังทำงาน…': 'Working…',

        /* ── คีออสก์: หน้าแรก / รูปแบบรับ ── */
        'สั่งด้วยตนเอง · Self Order': 'Self order · สั่งด้วยตนเอง',
        'แตะเพื่อเริ่มสั่ง': 'Tap to start your order',
        'เลือกรูปแบบการรับ': 'Dine in or take away?',
        'เลือกก่อนเริ่มสั่งอาหาร': 'Choose before you order',

        /* ── เมนู ── */
        'เลือกเมนูที่ต้องการ': 'Choose your dishes',
        'ยังไม่มีสินค้าในหมวดนี้': 'Nothing in this category yet',
        'แนะนำ': 'Popular',
        'สินค้าหมด': 'Sold out',
        'เริ่ม': 'from',
        '{n} รายการ': { one: '{n} item', other: '{n} items' },
        'ตะกร้าว่าง · เลือกเมนูเพื่อเริ่ม': 'Your order is empty · choose a dish to start',
        'ดูตะกร้า': 'View order',
        'ชำระเงิน': 'Pay',
        'ตะกร้าของคุณ': 'Your order',
        'ตะกร้าว่าง<br>เลือกเมนูเพื่อเริ่ม': 'Your order is empty<br>Choose a dish to start',
        'ล้างตะกร้า': 'Clear order',

        /* ── รายละเอียดสินค้า ── */
        'สินค้านี้หมดแล้ว': 'This item is sold out',
        'เลือกแบบ': 'Choose a style',
        'แบบ "{serve}" ไม่มี: {groups}': '"{serve}" does not come with: {groups}',
        'เมนูนี้ไม่มีตัวเลือกเพิ่มเติม': 'No options for this dish',
        'เพิ่มลงตะกร้า': 'Add to order',
        'สินค้านี้เพิ่งหมด': 'This item has just sold out',
        'กรุณาเลือก {groups}': 'Please choose {groups}',
        'เพิ่ม {name} แล้ว': 'Added {name}',

        /* ── ตะกร้า ── */
        'ล้างตะกร้าทั้งหมด': 'Clear whole order',
        'ยอดรวม (รวมภาษีมูลค่าเพิ่มแล้ว)': 'Total (VAT included)',
        'สั่งเพิ่ม': 'Add more',
        'แก้ไข': 'Edit',
        'ตะกร้าว่างแล้ว': 'Your order is now empty',
        'ล้างตะกร้าทั้งหมด?': 'Clear the whole order?',
        'รายการที่เลือกไว้ทั้งหมดจะถูกลบ': 'Everything you have chosen will be removed',
        'ล้างตะกร้าแล้ว': 'Order cleared',

        /* ── แนะนำเพิ่ม ── */
        'เพิ่มอีกสักหน่อยไหม?': 'Anything else?',
        'แนะนำสำหรับคุณ': 'Picked for you',
        'เพิ่มแล้ว': 'Added',
        'แตะเพื่อเพิ่ม': 'Tap to add',
        'ไม่ ขอบคุณ': 'No, thanks',

        /* ── เลขโต๊ะ / ป้าย ── */
        'นั่งโต๊ะไหน?': 'Which table are you at?',
        'เลขป้ายตั้งโต๊ะ': 'Table tag number',
        'ดูเลขที่ป้ายบนโต๊ะ พนักงานจะยกอาหารไปให้': 'Check the number on your table — we will bring your food',
        'หยิบป้ายตั้งโต๊ะที่เคาน์เตอร์ แล้วกรอกเลขบนป้าย': 'Take a table tag from the counter and enter its number',
        'เลขโต๊ะ': 'Table no.',
        'เลขป้าย': 'Tag no.',
        'ล้าง': 'Clear',
        'ลบ': 'Delete',
        'ข้าม · รับที่เคาน์เตอร์': 'Skip · collect at counter',
        'ต่อไป · เลือกวิธีชำระ': 'Next · choose payment',

        /* ── เลือกวิธีชำระ ── */
        'สแกนจ่าย ระบบยืนยันเอง': 'Scan to pay, confirmed automatically',
        'บัตร / e-wallet': 'Card / e-wallet',
        'แตะบัตรที่เครื่องข้างจอ': 'Tap on the terminal beside the screen',
        'QR พร้อมเพย์ (ร้าน)': 'PromptPay QR (shop)',
        'สแกนจ่ายด้วยมือถือ': 'Scan with your phone',
        'เงินสด': 'Cash',
        'ชำระที่เคาน์เตอร์': 'Pay at the counter',
        'เลือกวิธีชำระเงิน': 'How would you like to pay?',
        'ยอดที่ต้องชำระ': 'Amount due',
        'ตอนนี้ไม่มีช่องทางชำระที่ใช้ได้ — กรุณาแจ้งพนักงาน': 'No payment method is available right now — please ask our staff',

        /* ── Beam QR / เครื่องรับบัตร ── */
        'กำลังสร้าง QR…': 'Creating QR…',
        'กำลังส่งยอดไปที่เครื่อง…': 'Sending amount to the terminal…',
        'กำลังส่งออเดอร์…': 'Sending your order…',
        'เริ่มชำระไม่สำเร็จ': 'Could not start payment',
        'ชำระไม่สำเร็จ ลองแตะบัตรใหม่ หรือเลือก QR': 'Payment failed — tap your card again or choose QR',
        'ชำระไม่สำเร็จ': 'Payment failed',
        'ลองอีกครั้ง': 'Try again',
        'ยังไม่เปิดรับออเดอร์': 'Not taking orders yet',
        'เลือกตัวเลือก': 'Choose options',
        'ยังไม่ได้เลือก': 'Please choose',
        'แตะเมนูที่ชอบเพื่อเพิ่มลงตะกร้า': 'Tap an item to add it to your cart',
        'แสดง QR ไม่ได้ — กรุณาแจ้งพนักงาน': 'Cannot show the QR — please ask our staff',
        'สแกนเพื่อชำระเงิน': 'Scan to pay',
        'ระบบยืนยันเอง ไม่ต้องยกสลิป': 'Confirmed automatically — no slip needed',
        'เหลือเวลา {sec} วินาที · จ่ายแล้วหน้าจอจะเปลี่ยนเอง': '{sec} seconds left · the screen updates once you pay',
        'แจ้งพนักงาน': 'Call staff',
        'ชำระที่เครื่องรับบัตร': 'Pay on the card terminal',
        'แตะบัตร หรือสแกน QR ที่เครื่องข้างจอ': 'Tap your card or scan the QR on the terminal beside the screen',
        'เหลือเวลา {sec} วินาที · ชำระแล้วหน้าจอจะเปลี่ยนเอง': '{sec} seconds left · the screen updates once you pay',
        'เปลี่ยนเป็น QR': 'Switch to QR',
        'สร้างออเดอร์ไม่สำเร็จ': 'Could not place the order',

        /* ── เน็ตหลุด (P4) ── */
        'กำลังส่งออเดอร์': 'Sending your order',
        'เครือข่ายของร้านขัดข้องชั่วคราว ไม่ต้องสั่งใหม่': 'We are briefly offline — no need to order again',
        'รหัสอ้างอิง': 'Reference',
        'ยอด ฿{amt} · ระบบส่งให้เองเมื่อเชื่อมต่อได้ — รออีก {sec} วินาที':
            'Total ฿{amt} · we will send it once we reconnect — {sec} seconds left',
        'ไม่รอ · ไปสั่งที่เคาน์เตอร์': 'Don\'t wait · order at the counter',
        'ส่งออเดอร์ไม่สำเร็จ': 'Order not sent',
        'ยังไม่ได้ตัดเงิน · กรุณาสั่งที่เคาน์เตอร์': 'You have not been charged · please order at the counter',
        'แสดงหน้านี้ที่เคาน์เตอร์ · รหัสอ้างอิง': 'Show this screen at the counter · reference',
        'เสร็จสิ้น': 'Done',

        /* ── QR ร้าน + กล้องตรวจสลิป ── */
        'โอนแล้ว ยกสลิปแบบนี้': 'Paid? Hold your slip like this',
        'หันจอสลิปเข้ากล้อง': 'Face the slip to the camera',
        'ห่างราว 1 คืบ': 'About a hand\'s length away',
        'ให้เห็น QR มุมสลิป': 'Keep the slip\'s QR visible',
        'ยกสลิปตรงนี้': 'Hold your slip here',
        'กล้องตรวจสลิปใช้ได้เมื่อต่อเซิร์ฟเวอร์ในร้าน': 'The slip camera works when connected to the shop server',
        'กำลังเปิดกล้อง…': 'Starting camera…',
        'ถ่ายใหม่': 'Retake',
        'ถ่ายภาพ': 'Take photo',
        'ออเดอร์ {no}': 'Order {no}',
        'QR จำลองสำหรับเดโม': 'Demo QR',
        'เหลือเวลา {sec} วินาที': '{sec} seconds left',
        'โอนแล้ว': 'I have paid',
        'จำลองว่าชำระแล้ว': 'Simulate payment',
        'สร้าง QR ไม่สำเร็จ': 'Could not create the QR',
        'กรุณาชำระที่เคาน์เตอร์': 'Please pay at the counter',
        'เครื่องนี้ใช้กล้องไม่ได้<br>โอนแล้วกรุณากด "แจ้งพนักงาน"': 'The camera is not available<br>If you have paid, tap "Call staff"',
        'เปิดกล้องไม่ได้<br>โอนแล้วกรุณากด "แจ้งพนักงาน"': 'Could not start the camera<br>If you have paid, tap "Call staff"',
        'วางหน้าจอสลิปในกรอบ — ระบบถ่ายให้เอง': 'Place your slip in the frame — we take the photo for you',
        'กำลังตรวจสอบการชำระเงิน…': 'Checking your payment…',
        'อ่านสลิปไม่ชัด ลองขยับให้ตรงกรอบ': 'We could not read the slip — move it inside the frame',
        'อ่านยอดเงินไม่ออก ถือมือถือนิ่ง ๆ ให้เห็นยอด': 'We cannot read the amount — hold your phone still with the amount in view',
        'ไม่เห็นวันที่บนสลิป ให้เห็นหัวสลิปด้วย': 'We cannot see the date — show the top of the slip too',
        'ลองได้อีก {n} ครั้ง': { one: '{n} try left', other: '{n} tries left' },
        'ส่งสลิปไม่สำเร็จ': 'Could not send the slip',
        'กำลังยืนยันการชำระ…': 'Confirming payment…',
        'ส่งเรื่องให้พนักงานไม่สำเร็จ': 'Could not reach our staff',
        'ยืนยันการชำระไม่สำเร็จ': 'Could not confirm payment',
        'กำลังแจ้งพนักงาน…': 'Calling staff…',

        /* ── กลับไปแก้รายการที่หน้าชำระ (migration 011) ── */
        'แก้รายการ': 'Edit order',
        'ยังไม่ได้ชำระเงินใช่ไหม?': 'Have you not paid yet?',
        'ออเดอร์นี้และ QR จะถูกยกเลิก แล้วกลับไปแก้รายการในตะกร้า': 'This order and QR will be cancelled and you will return to your cart',
        'ถ้าชำระไปแล้ว อย่ากดยกเลิก กรุณาแจ้งพนักงาน': 'If you have already paid, do not cancel — please call our staff',
        'ไม่ยกเลิก': 'Keep order',
        'ยังไม่ชำระ · แก้รายการ': 'Not paid · edit order',
        'กำลังยกเลิกออเดอร์…': 'Cancelling the order…',
        'แก้รายการไม่ได้ กรุณาแจ้งพนักงาน': 'Cannot edit — please call our staff',

        /* ── จบ ── */
        'กรุณาชำระเงิน ฿{amt} ที่เคาน์เตอร์': 'Please pay ฿{amt} at the counter',
        'ส่งเข้าครัวแล้ว กรุณารอเรียกหมายเลข': 'Sent to the kitchen — please wait for your number',
        'หากท่านชำระเงินแล้ว กรุณาแจ้งพนักงานที่เคาน์เตอร์': 'If you have already paid, please tell our staff at the counter',
        'พนักงานกำลังตรวจสอบสลิป — รอเรียกหมายเลขได้เลย': 'Our staff are checking your slip — please wait for your number',
        'รับออเดอร์เรียบร้อย': 'Order received',
        'หมายเลขออเดอร์ของคุณ': 'Your order number',
        'กลับหน้าแรกใน {sec} วินาที': 'Back to start in {sec} seconds',

        /* ── แผงสั่งอาหาร (มือถือลูกค้า / แท็บเล็ตโต๊ะ) ── */
        'ส่งรายการ': 'Send order',
        'ค้นหาเมนู': 'Search menu',
        'หมด': 'Sold out',
        'ไม่พบเมนู': 'No dishes found',
        'รายการที่จะสั่ง': 'To order',
        '{n} ชิ้น': { one: '{n} item', other: '{n} items' },
        'ยังไม่มีรายการ — แตะเมนูเพื่อเพิ่ม': 'Nothing yet — tap a dish to add it',
        'กำลังส่ง…': 'Sending…',
        'เพิ่มลงรายการ · ฿{amt}': 'Add · ฿{amt}',
        'ส่งรายการไม่สำเร็จ': 'Could not send the order',

        /* ── หน้าโต๊ะ (ใบ QR ประจำการเข้าร้าน) ── */
        'เรียกเก็บเงิน': 'Request bill',
        'เชื่อมต่อร้านไม่ได้ ลองใหม่อีกครั้ง': 'Cannot reach the shop — please try again',
        'สั่งอาหารผ่านหน้านี้ไม่ได้': 'Ordering is not available on this page',
        'โต๊ะ {label}': 'Table {label}',
        'โต๊ะนี้ยังไม่เปิด — แจ้งพนักงานให้เปิดโต๊ะก่อนสั่ง': 'This table is not open yet — please ask our staff',
        'จ่ายด้วย QR พร้อมเพย์ · ฿{amt}': 'Pay with PromptPay QR · ฿{amt}',
        'เรียกเก็บเงินแล้ว — พนักงานกำลังมาที่โต๊ะ หรือยื่นใบ QR ที่แคชเชียร์ได้เลย':
            'Bill requested — our staff are on the way, or show this QR slip at the cashier',
        'ชำระเงิน: ยื่นใบ QR นี้ที่แคชเชียร์ หรือกด "เรียกเก็บเงิน" · ใบนี้ใช้ได้เฉพาะการมาครั้งนี้':
            'To pay: show this QR slip at the cashier or tap "Request bill" · valid for this visit only',
        'สั่งแล้ว {n} รายการ': { one: 'Ordered {n} item', other: 'Ordered {n} items' },
        'ซ่อน': 'Hide',
        'ดูรายการ': 'Show',
        'เสร็จแล้ว': 'Ready',
        'กำลังทำ': 'Preparing',
        'ยังไม่มีรายการ': 'Nothing ordered yet',
        'เรียกพนักงานมาเก็บเงินเลยไหม?': 'Call staff for the bill now?',
        'หลังจากนี้จะสั่งเพิ่มจากหน้านี้ไม่ได้': 'You will not be able to order more from this page.',
        'เรียกพนักงาน': 'Call staff',
        'ยังไม่เรียก': 'Not yet',
        'ทำรายการไม่สำเร็จ': 'Something went wrong',
        'ตกลง': 'OK',
        'โต๊ะนี้ยังไม่เปิด': 'This table is not open yet',
        'ส่งรอบ {n} เข้าครัวแล้ว': 'Round {n} sent to the kitchen',
        'สแกนจ่ายด้วยแอปธนาคาร': 'Scan with your banking app',
        'แสดง QR ไม่ได้ — ยื่นใบนี้ที่แคชเชียร์': 'Cannot show the QR — please show this slip at the cashier',
        'ยอด {amt} · บันทึกภาพหน้าจอแล้วสแกนจากแอปธนาคารได้': 'Total {amt} · you can screenshot this and scan it in your banking app',
        'รอการชำระ… จ่ายแล้วหน้านี้จะเปลี่ยนเอง': 'Waiting for payment… this page updates once you pay',
        'ชำระเงินเรียบร้อย ขอบคุณที่ใช้บริการ': 'Payment complete — thank you!',
        'บิลปิดแล้ว · ใบ QR นี้ใช้ต่อไม่ได้': 'Bill closed · this QR slip can no longer be used',
        'ชำระไม่สำเร็จหรือหมดเวลา — กดจ่ายใหม่ หรือยื่นใบนี้ที่แคชเชียร์': 'Payment failed or timed out — try again, or show this slip at the cashier',
        'ต้องการสั่งเพิ่ม?': 'Want to order more?',
        'แจ้งพนักงานได้เลย · ใบนี้ใช้ดูบิลและเรียกเก็บเงิน': 'Just ask our staff · this page is for viewing and paying your bill',
        'สั่งเลย · ส่งเข้าครัว': 'Order now · send to kitchen',
    };

    const DICT = { en: EN };

    function fill(str, vars) {
        if (!vars) return str;
        return String(str).replace(/\{(\w+)\}/g, (m, k) => (vars[k] != null ? String(vars[k]) : m));
    }

    /** แปลข้อความไทยเป็นภาษาที่ขอ · ไม่มีคำแปล → ไทย (แทนตัวแปรให้เหมือนกัน) */
    function t(th, lang, vars) {
        const d = DICT[lang];
        let out = d && Object.prototype.hasOwnProperty.call(d, th) ? d[th] : th;
        if (out && typeof out === 'object') out = vars && Number(vars.n) === 1 ? out.one : out.other;
        return fill(out, vars);
    }

    return { t, has: (th, lang) => !!(DICT[lang] && Object.prototype.hasOwnProperty.call(DICT[lang], th)), EN, LANGS: ['th', 'en'] };
});
