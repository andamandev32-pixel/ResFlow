/**
 * ResFlow — คลังเสียงบอกขั้นตอน (P5)
 * ══════════════════════════════════════════════════════════════════
 * ทุกเสียงที่ระบบพูดได้อยู่ที่นี่ที่เดียว — docs/VOICE_SCRIPT.md สร้างจากรายการนี้
 *
 *   id     ชื่อไฟล์ (ไม่มีนามสกุล) → app/audio/<th|en>/<id>.mp3
 *   where  KIOSK | DISPLAY — จอไหนเล่น
 *   when   เล่นตอนไหน (ภาษาไทย ให้คนอัดเสียงเข้าใจบริบท)
 *   th/en  บทพูด — ใช้เป็นบทอัด และเป็นข้อความให้เสียงสังเคราะห์อ่านเมื่อยังไม่มีไฟล์
 *   chime  ไม่มีไฟล์และไม่มีเสียงสังเคราะห์ภาษานั้น → เล่นเสียงกริ่งแทน (เฉพาะจังหวะที่ต้องเรียกความสนใจ)
 *   tone   'ok' | 'bad' — เสียงบี๊บ ไม่ใช่เสียงพูด: ไม่ผ่านเสียงสังเคราะห์ ไม่มีไฟล์ → บี๊บสูง (ok) / ต่ำ (bad) ให้เอง
 *          th/en ของ tone เป็นแค่คำอธิบายให้คนอัดรู้ว่าต้องเป็นเสียงอะไร
 *
 * ⚠️ ตรรกะบริสุทธิ์ ไม่มี fetch/localStorage — ฝังในอาร์ติแฟกต์ได้
 * ⚠️ เปลี่ยนบทพูดแล้วต้องแจ้งให้อัดใหม่ — ไฟล์เก่าจะไม่ตรงกับข้อความบนจอ
 */
(function (root, factory) {
    const m = factory();
    if (typeof module === 'object' && module.exports) module.exports = m;
    else root.RFVoiceCues = m;
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const CUES = [
        /* ── คีออสก์ — ตามลำดับที่ลูกค้าเจอ ── */
        { id: 'welcome', where: 'KIOSK', when: 'แตะจอเริ่มสั่ง (ร้านให้ลูกค้าเลือกทานที่ร้าน/กลับบ้าน)',
          th: 'ยินดีต้อนรับครับ เลือกทานที่ร้าน หรือสั่งกลับบ้านได้เลยครับ',
          en: 'Welcome! Please choose dine in or take away.' },
        { id: 'welcome_menu', where: 'KIOSK', when: 'แตะจอเริ่มสั่ง (ร้านรับแบบเดียว ข้ามไปเมนูเลย)',
          th: 'ยินดีต้อนรับครับ เลือกเมนูที่ต้องการได้เลยครับ',
          en: 'Welcome! Please choose from our menu.' },
        { id: 'menu', where: 'KIOSK', when: 'เข้าหน้าเมนูหลังเลือกทานที่ร้าน/กลับบ้าน',
          th: 'เลือกเมนูที่ต้องการ แล้วกดชำระเงินเมื่อพร้อมครับ',
          en: 'Choose your dishes, then tap Pay when you are ready.' },
        { id: 'cart', where: 'KIOSK', when: 'เปิดหน้าตะกร้า',
          th: 'กรุณาตรวจสอบรายการก่อนชำระเงินครับ',
          en: 'Please check your order before paying.' },
        { id: 'upsell', where: 'KIOSK', when: 'หน้าแนะนำเมนูเพิ่มก่อนชำระ',
          th: 'รับของทานเล่นหรือเครื่องดื่มเพิ่มไหมครับ',
          en: 'Would you like a side or a drink?' },
        { id: 'tag', where: 'KIOSK', when: 'หน้ากรอกเลขโต๊ะ/เลขป้าย',
          th: 'กรุณากรอกเลขโต๊ะ หรือเลขป้ายที่ได้รับครับ',
          en: 'Please enter your table or tag number.' },
        { id: 'pay', where: 'KIOSK', when: 'หน้าเลือกวิธีชำระเงิน',
          th: 'เลือกวิธีชำระเงินครับ',
          en: 'Please choose how you would like to pay.' },
        { id: 'qr_beam', where: 'KIOSK', when: 'แสดง QR พร้อมเพย์ที่ระบบยืนยันเอง (Beam)',
          th: 'สแกน QR ด้วยแอปธนาคารเพื่อชำระเงิน ระบบจะยืนยันให้อัตโนมัติครับ',
          en: 'Scan the QR code with your banking app. Payment is confirmed automatically.' },
        /* ── สแกนสลิปที่คีออสก์ (07 ไฟล์ ตามคู่มือเสียง) ──
           ปกติ 01→02→03→05 · อ่านสลิปไม่ได้ 02→04→06→03→05 · สลิปไม่ผ่านจริง 04→07 → ส่งต่อแคชเชียร์
           03/04 เป็นเสียงบี๊บ (tone) ไม่ใช่เสียงพูด — ไม่มีไฟล์ก็สังเคราะห์บี๊บให้เอง */
        { id: '01_scan_qr', where: 'KIOSK', when: 'ตู้แสดง QR ของร้านพร้อมเพย์ให้ลูกค้าจ่ายเงิน (หน้า QR ที่มีกล้องตรวจสลิป)',
          th: 'กรุณาสแกนคิวอาร์โค้ดเพื่อชำระเงินค่ะ',
          en: 'Please scan the QR code to pay.' },
        { id: '02_show_slip', where: 'KIOSK', when: 'ต่อจาก 01 เมื่อกล้องเปิดพร้อมรอดูสลิป (ลูกค้าโอนเสร็จแล้วให้ยกสลิป)',
          th: 'กรุณาหันหน้าจอมือถือที่แสดงสลิปเข้าหากล้องค่ะ',
          en: 'Please hold your phone with the payment slip up to the camera.' },
        { id: '03_slip_detected_pass', where: 'KIOSK', when: 'กล้องอ่านสลิปได้ และสลิปถูกต้อง — เสียงบี๊บสูงใส "ติ๊ง-ติ๊ง" (ไม่ใช่เสียงพูด)', tone: 'ok',
          th: '(เสียงบี๊บสูงใส ติ๊ง-ติ๊ง)', en: '(bright high double beep)' },
        { id: '04_slip_detected_nopass', where: 'KIOSK', when: 'กล้องเจอสลิปแต่อ่านไม่ได้หรือไม่ผ่าน — เสียงบี๊บต่ำ "ปู๊ด-ปู๊ด" (ไม่ใช่เสียงพูด)', tone: 'bad',
          th: '(เสียงบี๊บต่ำ ปู๊ด-ปู๊ด)', en: '(low double buzz)' },
        { id: '06_retry', where: 'KIOSK', when: 'ต่อจาก 04 เมื่อให้ลูกค้าลองแสดงสลิปใหม่ (อ่านไม่ครบ/ภาพไม่ชัด)',
          th: 'กรุณาแสดงสลิปอีกครั้งค่ะ',
          en: 'Please show the slip again.' },
        { id: '07_invalid_slip', where: 'KIOSK', when: 'ลองครบจำนวนครั้งแล้วยังไม่ผ่าน หรือสลิปผิด (ยอดไม่ตรง ผู้รับไม่ใช่ร้าน สลิปซ้ำ) ต่อจาก 04',
          th: 'ไม่สามารถยืนยันการชำระเงินได้ กรุณาติดต่อแคชเชียร์ค่ะ',
          en: 'We could not confirm your payment. Please contact the cashier.' },
        { id: 'qr', where: 'KIOSK', when: 'แสดง QR ของร้าน (ไม่มีกล้องตรวจสลิป)',
          th: 'สแกน QR เพื่อชำระเงิน โอนแล้วกดปุ่ม โอนแล้ว ครับ',
          en: 'Scan the QR code to pay, then tap I have paid.' },
        { id: 'card', where: 'KIOSK', when: 'ส่งยอดไปเครื่องรับบัตร (Beam Bolt)',
          th: 'กรุณาแตะบัตร หรือสแกนจ่ายที่เครื่องข้างจอครับ',
          en: 'Please tap your card or scan to pay on the terminal beside the screen.' },
        { id: '05_success', where: 'KIOSK', when: 'ชำระด้วยการสแกนสลิปสำเร็จ และพิมพ์ใบเสร็จ (ต่อจาก 03)', chime: true,
          th: 'ชำระเงินสำเร็จ รับใบเสร็จ ขอบคุณค่ะ',
          en: 'Payment complete. Please take your receipt. Thank you.' },
        { id: 'paid', where: 'KIOSK', when: 'ชำระสำเร็จ ส่งเข้าครัวแล้ว (ทางอื่นที่ไม่ใช่สแกนสลิป เช่น Beam/บัตร)', chime: true,
          th: 'ชำระเงินเรียบร้อย ส่งออเดอร์เข้าครัวแล้ว กรุณารอเรียกหมายเลขครับ',
          en: 'Payment complete. Your order is with the kitchen. Please wait for your number.' },
        { id: 'pay_counter', where: 'KIOSK', when: 'เลือกจ่ายเงินสด (ไปจ่ายที่เคาน์เตอร์)',
          th: 'รับออเดอร์แล้ว กรุณาชำระเงินที่เคาน์เตอร์ครับ',
          en: 'Order received. Please pay at the counter.' },
        { id: 'take_ticket', where: 'KIOSK', when: 'บัตรคิวพิมพ์ออกแล้ว (ต่อจากเสียงหน้าเสร็จสิ้น)', chime: true,
          th: 'กรุณารับบัตรคิวด้วยครับ',
          en: 'Please take your ticket.' },
        { id: 'review', where: 'KIOSK', when: 'ส่งสลิปให้พนักงานตรวจ',
          th: 'พนักงานกำลังตรวจสอบการชำระเงิน รอเรียกหมายเลขได้เลยครับ',
          en: 'Our staff are checking your payment. Please wait for your number.' },
        { id: 'staff', where: 'KIOSK', when: 'หมดเวลาจ่าย / กดแจ้งพนักงาน',
          th: 'หากชำระเงินแล้ว กรุณาแจ้งพนักงานที่เคาน์เตอร์ครับ',
          en: 'If you have already paid, please let our staff at the counter know.' },
        { id: 'offline', where: 'KIOSK', when: 'ต่อเซิร์ฟเวอร์ของร้านไม่ได้ ระหว่างมีลูกค้าใช้งาน',
          th: 'ระบบขัดข้องชั่วคราว เลือกเมนูต่อได้ ระบบจะส่งออเดอร์ให้เมื่อกลับมาเชื่อมต่อครับ',
          en: 'We are briefly offline. You can keep ordering and we will send it once we reconnect.' },
        { id: 'sending', where: 'KIOSK', when: 'กดชำระตอนออฟไลน์ ระบบกำลังรอส่ง',
          th: 'กำลังส่งออเดอร์ กรุณารอสักครู่ ไม่ต้องสั่งใหม่ครับ',
          en: 'Sending your order. Please wait, there is no need to order again.' },
        { id: 'sendfail', where: 'KIOSK', when: 'รอส่งนานเกินกำหนด ให้ไปสั่งที่เคาน์เตอร์',
          th: 'ขออภัย ส่งออเดอร์ไม่สำเร็จ กรุณาแสดงหน้านี้ที่เคาน์เตอร์ครับ',
          en: 'Sorry, we could not send your order. Please show this screen at the counter.' },

        /* ── จอเรียกคิว — ต่อเสียงเป็นประโยค: q_prefix + l_a + n0…n9 + q_suffix ── */
        { id: 'q_prefix', where: 'DISPLAY', when: 'ต้นประโยคเรียกคิว', chime: true,
          th: 'ขอเชิญหมายเลข', en: 'Order number' },
        { id: 'q_suffix', where: 'DISPLAY', when: 'ท้ายประโยคเรียกคิว',
          th: 'รับอาหารที่เคาน์เตอร์ครับ', en: 'is ready at the counter.' },
        { id: 'l_a', where: 'DISPLAY', when: 'ตัวอักษรหน้าเลขคิว', th: 'เอ', en: 'A' },
    ].concat(['ศูนย์', 'หนึ่ง', 'สอง', 'สาม', 'สี่', 'ห้า', 'หก', 'เจ็ด', 'แปด', 'เก้า'].map((th, i) => ({
        id: 'n' + i, where: 'DISPLAY', when: 'ตัวเลขในเลขคิว (อ่านทีละตัว)', th,
        en: ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'][i],
    })));

    const BY_ID = {};
    CUES.forEach((c) => { BY_ID[c.id] = c; });

    /**
     * เลขคิว → ลำดับไฟล์เสียง  'A030' → ['q_prefix','l_a','n0','n3','n0','q_suffix']
     * ตัวอักษรที่ไม่มีไฟล์ (ยังไม่ได้อัด) คืน null — ตัวเล่นจะใช้เสียงสังเคราะห์ทั้งประโยคแทน
     */
    function callSequence(orderNo) {
        const ids = ['q_prefix'];
        for (const ch of String(orderNo || '').toUpperCase()) {
            if (/[0-9]/.test(ch)) ids.push('n' + ch);
            else if (BY_ID['l_' + ch.toLowerCase()]) ids.push('l_' + ch.toLowerCase());
            else return null;
        }
        ids.push('q_suffix');
        return ids;
    }

    /** ข้อความเต็มของการเรียกคิว — ให้เสียงสังเคราะห์อ่าน (ไทยอ่านตัวเลขทีละตัวเหมือนไฟล์) */
    function callText(orderNo, lang) {
        const L = lang === 'en' ? 'en' : 'th';
        const parts = [];
        for (const ch of String(orderNo || '').toUpperCase()) {
            const c = /[0-9]/.test(ch) ? BY_ID['n' + ch] : BY_ID['l_' + ch.toLowerCase()];
            parts.push(c ? c[L] : ch);
        }
        return BY_ID.q_prefix[L] + ' ' + parts.join(' ') + ' ' + BY_ID.q_suffix[L];
    }

    return { CUES, BY_ID, get: (id) => BY_ID[id] || null, callSequence, callText };
});
