/**
 * ResFlow — SEED DATA (เดโมร้านสุกี้ช้างเผือก)
 * ------------------------------------------------------------
 * CF_SEED(now) คืนฐานข้อมูลเดโมชุดใหม่ทุกครั้ง
 * เป็น "ฟังก์ชัน" ไม่ใช่ค่าคงที่ เพื่อให้ timestamp อิงเวลาที่ seed จริง
 * (ไม่งั้นเปิดเดโมวันถัดไปจะเห็น dashboard ว่างและ timer KDS 20 ชั่วโมง)
 *
 * เมนูเป็นตัวอย่าง — ดูหมายเหตุที่หัวข้อ PRODUCTS
 * โครงสร้างอิง docs/reference/cafeflow-system-design.md
 *   §8 audit · §10 menu · §11 modifier · §18 routing · §29 roles · §30 devices
 */

/* ══════════════════════════════════════════════════════════
   ค่าคงที่ที่ใช้ร่วมทั้งแอป — ย้ายไป shared/cf-consts.js แล้ว
   (CF_STATIONS · CF_SERVE · CF_SERVE_ORDER · CF_STATUS · CF_DINING ·
    CF_DINING_MODES · CF_DINING_MODE · CF_KIOSK_DEFAULTS · CF_KIOSK_SIZES)
   เซิร์ฟเวอร์ Node ต้องใช้ชุดเดียวกับเบราว์เซอร์ — shared/ จึงต้องโหลดก่อนไฟล์นี้เสมอ
   ══════════════════════════════════════════════════════════ */

/* ══════════════════════════════════════════════════════════
   SEED
   ══════════════════════════════════════════════════════════ */
function CF_SEED(now) {
    const T = now instanceof Date ? now : new Date();
    const iso = (minsAgo) => new Date(T.getTime() - minsAgo * 60000).toISOString();
    const todayAt = (h, m) => {
        const d = new Date(T);
        d.setHours(h, m || 0, 0, 0);
        return d.toISOString();
    };

    /* ── ผู้ใช้ (§29) ──────────────────────────────────────── */
    const users = [
        { id: 'U-1', username: 'admin',   password: 'demo', name: 'ศิริพร ก.',  role: 'ADMIN',   active: true, overrideLimit: null },
        { id: 'U-2', username: 'manager', password: 'demo', name: 'ธนกฤต ว.',   role: 'MANAGER', active: true, overrideLimit: null },
        { id: 'U-3', username: 'cashier', password: 'demo', name: 'ปิยะดา ส.',  role: 'CASHIER', active: true, overrideLimit: 500 },
        { id: 'U-4', username: 'kitchen', password: 'demo', name: 'อนุชา พ.',   role: 'KITCHEN', active: true, overrideLimit: 0 },
        { id: 'U-5', username: 'viewer',  password: 'demo', name: 'ผู้ชมข้อมูล', role: 'VIEWER',  active: true, overrideLimit: 0 },
    ];

    /* ── อุปกรณ์ (§30) ─────────────────────────────────────── */
    const devices = [
        { id: 'KIOSK-01',   type: 'KIOSK',   name: 'คีออสก์ 01',      ip: '192.168.1.21', assignedStation: null,  assignedCashier: 'CASHIER-01', lastSeen: iso(0),   status: 'ONLINE' },
        { id: 'KIOSK-02',   type: 'KIOSK',   name: 'คีออสก์ 02',      ip: '192.168.1.22', assignedStation: null,  assignedCashier: 'CASHIER-01', lastSeen: iso(0),   status: 'ONLINE' },
        { id: 'KIOSK-03',   type: 'KIOSK',   name: 'คีออสก์ 03',      ip: '192.168.1.23', assignedStation: null,  assignedCashier: 'CASHIER-01', lastSeen: iso(42),  status: 'OFFLINE' },
        { id: 'CASHIER-01', type: 'CASHIER', name: 'เคาน์เตอร์ 01',   ip: '192.168.1.31', assignedStation: null,  assignedCashier: null,         lastSeen: iso(0),   status: 'ONLINE' },
        { id: 'BAR-KDS',    type: 'KDS',     name: 'จอครัว — บาร์',   ip: '192.168.1.41', assignedStation: 'BAR', assignedCashier: null,         lastSeen: iso(0),   status: 'ONLINE' },
        { id: 'PREP-KDS',   type: 'KDS',     name: 'จอครัว — ครัวเย็น', ip: '192.168.1.42', assignedStation: 'PREP', assignedCashier: null,        lastSeen: iso(0),   status: 'ONLINE' },
        { id: 'HOT-KDS',    type: 'KDS',     name: 'จอครัว — ครัวร้อน', ip: '192.168.1.43', assignedStation: 'KITCHEN', assignedCashier: null,     lastSeen: iso(0),   status: 'ONLINE' },
        { id: 'BAR-PRN',    type: 'PRINTER', name: 'เครื่องพิมพ์บาร์', ip: '192.168.1.51', assignedStation: 'BAR', assignedCashier: null,         lastSeen: iso(1),   status: 'ONLINE' },
        { id: 'DISPLAY-01', type: 'DISPLAY', name: 'จอแสดงคิว',       ip: '192.168.1.61', assignedStation: null,  assignedCashier: null,         lastSeen: iso(95),  status: 'OFFLINE' },
    ];

    /* ── หมวดเมนู (§10) — ร้านสุกี้ ───────────────────────── */
    const categories = [
        { id: 'C-SET',     nameTh: 'ชุดสุกี้',          nameEn: 'Suki Sets',       sort: 1,  active: true },
        { id: 'C-MEAT',    nameTh: 'เนื้อ หมู ไก่',      nameEn: 'Meat',            sort: 2,  active: true },
        { id: 'C-SEA',     nameTh: 'ทะเล',              nameEn: 'Seafood',         sort: 3,  active: true },
        { id: 'C-VEG',     nameTh: 'ผักและเห็ด',        nameEn: 'Vegetables',      sort: 4,  active: true },
        { id: 'C-BALL',    nameTh: 'ลูกชิ้น เกี๊ยว',     nameEn: 'Balls & Wontons', sort: 5,  active: true },
        { id: 'C-SOUP',    nameTh: 'น้ำซุป',            nameEn: 'Broth',           sort: 6,  active: true },
        { id: 'C-NOODLE',  nameTh: 'ข้าวและเส้น',       nameEn: 'Rice & Noodles',  sort: 7,  active: true },
        { id: 'C-APP',     nameTh: 'ของทานเล่น',        nameEn: 'Appetizers',      sort: 8,  active: true },
        { id: 'C-DRINK',   nameTh: 'เครื่องดื่ม',        nameEn: 'Drinks',          sort: 9,  active: true },
        { id: 'C-DESSERT', nameTh: 'ของหวาน',           nameEn: 'Desserts',        sort: 10, active: true },
    ];

    /* ── กลุ่มตัวเลือก + ตัวเลือก (§11) ──────────────────────
       ผูกกับ "แบบเสิร์ฟ" และ "หมวด" ด้วยกฎ ไม่ hard-code ต่อสินค้า */
    const modifierGroups = [
        { id: 'MG-SOUP',    nameTh: 'น้ำซุป',          type: 'SINGLE', required: true },
        { id: 'MG-SAUCE',   nameTh: 'น้ำจิ้มสุกี้',     type: 'SINGLE', required: true },
        { id: 'MG-PORTION', nameTh: 'ขนาด',           type: 'SINGLE', required: false },
        { id: 'MG-SWEET',   nameTh: 'ระดับความหวาน',   type: 'SINGLE', required: true },
        { id: 'MG-ICE',     nameTh: 'น้ำแข็ง',         type: 'SINGLE', required: true },
    ];

    const modifierOptions = [
        { id: 'MO-SP-ORI', groupId: 'MG-SOUP', nameTh: 'น้ำซุปสุกี้ต้นตำรับ', shortLabel: 'ซุปต้นตำรับ', priceDelta: 0,  isDefault: true,  sort: 1 },
        { id: 'MO-SP-BON', groupId: 'MG-SOUP', nameTh: 'น้ำซุปกระดูกหมู',    shortLabel: 'ซุปกระดูก',   priceDelta: 0,  isDefault: false, sort: 2 },
        { id: 'MO-SP-TY',  groupId: 'MG-SOUP', nameTh: 'น้ำซุปต้มยำ',        shortLabel: 'ซุปต้มยำ',    priceDelta: 20, isDefault: false, sort: 3 },

        { id: 'MO-SC-NO',   groupId: 'MG-SAUCE', nameTh: 'น้ำจิ้มไม่เผ็ด',  shortLabel: 'ไม่เผ็ด',  priceDelta: 0, isDefault: false, sort: 1 },
        { id: 'MO-SC-MILD', groupId: 'MG-SAUCE', nameTh: 'น้ำจิ้มเผ็ดน้อย', shortLabel: 'เผ็ดน้อย', priceDelta: 0, isDefault: true,  sort: 2 },
        { id: 'MO-SC-MID',  groupId: 'MG-SAUCE', nameTh: 'น้ำจิ้มเผ็ดกลาง', shortLabel: 'เผ็ดกลาง', priceDelta: 0, isDefault: false, sort: 3 },
        { id: 'MO-SC-HOT',  groupId: 'MG-SAUCE', nameTh: 'น้ำจิ้มเผ็ดมาก',  shortLabel: 'เผ็ดมาก',  priceDelta: 0, isDefault: false, sort: 4 },

        { id: 'MO-PT-N', groupId: 'MG-PORTION', nameTh: 'จานปกติ',                  shortLabel: 'ปกติ',  priceDelta: 0,  isDefault: true,  sort: 1 },
        { id: 'MO-PT-L', groupId: 'MG-PORTION', nameTh: 'จานพิเศษ (เพิ่มครึ่งจาน)', shortLabel: 'พิเศษ', priceDelta: 40, isDefault: false, sort: 2 },

        { id: 'MO-S0',   groupId: 'MG-SWEET', nameTh: 'หวาน 0%',   shortLabel: 'ห.0%',   priceDelta: 0, isDefault: false, sort: 1 },
        { id: 'MO-S50',  groupId: 'MG-SWEET', nameTh: 'หวาน 50%',  shortLabel: 'ห.50%',  priceDelta: 0, isDefault: false, sort: 2 },
        { id: 'MO-S100', groupId: 'MG-SWEET', nameTh: 'หวาน 100%', shortLabel: 'ห.100%', priceDelta: 0, isDefault: true,  sort: 3 },

        { id: 'MO-I-N',  groupId: 'MG-ICE',   nameTh: 'น้ำแข็งปกติ',      shortLabel: 'นข.ปกติ', priceDelta: 0, isDefault: true,  sort: 1 },
        { id: 'MO-I-L',  groupId: 'MG-ICE',   nameTh: 'น้ำแข็งน้อย',      shortLabel: 'นข.น้อย', priceDelta: 0, isDefault: false, sort: 2 },
        { id: 'MO-I-S',  groupId: 'MG-ICE',   nameTh: 'แยกน้ำ / น้ำแข็ง', shortLabel: 'แยกนข.',  priceDelta: 0, isDefault: false, sort: 3 },
    ];

    /**
     * กฎ §11 — ผูกกับ "แบบเสิร์ฟ" (serveType) หรือ "หมวด" (categoryId)
     *   ชุดสุกี้ → น้ำซุป · น้ำจิ้ม
     *   เนื้อ หมู ไก่ → ขนาดจาน
     *   เครื่องดื่มเย็น → หวาน · น้ำแข็ง · ร้อน → หวาน
     */
    const modifierRules = [
        { id: 'R-S1', categoryId: 'C-SET',  groupId: 'MG-SOUP',    sort: 1 },
        { id: 'R-S2', categoryId: 'C-SET',  groupId: 'MG-SAUCE',   sort: 2 },
        { id: 'R-M1', categoryId: 'C-MEAT', groupId: 'MG-PORTION', sort: 1 },
        { id: 'R-I1', serveType: 'ICED',    groupId: 'MG-SWEET',   sort: 1 },
        { id: 'R-I2', serveType: 'ICED',    groupId: 'MG-ICE',     sort: 2 },
        { id: 'R-H1', serveType: 'HOT',     groupId: 'MG-SWEET',   sort: 1 },
    ];

    /* ══════════════════════════════════════════════════════
       PRODUCTS — เมนูตัวอย่างร้านสุกี้
       ------------------------------------------------------
       ⚠️ ชื่อและราคาเป็นตัวอย่างสำหรับเดโม — ต้องให้ร้านยืนยันเมนูจริง
       PS(id, groupTh, nameTh, nameEn, categoryId, ราคา, สถานี)  ของที่มีราคาเดียว
       P(id, groupTh, nameTh, nameEn, categoryId, [ร้อน, เย็น, ปั่น], สถานี)  เครื่องดื่ม
       null = ไม่มีขายแบบนั้น (ห้ามแปลงเป็น 0)
       สถานี: KITCHEN ครัวร้อน (ซุป ของทอด) · PREP ครัวเย็น/จัดจาน (ของสด) · BAR · DESSERT
       ══════════════════════════════════════════════════════ */
    const products = [];
    const P = (id, groupTh, nameTh, nameEn, categoryId, [hot, iced, frappe], station, extra) => {
        const prices = {};
        if (hot    != null) prices.HOT = hot;
        if (iced   != null) prices.ICED = iced;
        if (frappe != null) prices.FRAPPE = frappe;
        products.push(Object.assign({
            id, groupTh, nameTh, nameEn, categoryId, prices,
            station: station || 'BAR', active: true, soldOut: false,
        }, extra || {}));
    };
    const PS = (id, groupTh, nameTh, nameEn, categoryId, price, station, extra) => {
        products.push(Object.assign({
            id, groupTh, nameTh, nameEn, categoryId, prices: { STD: price },
            station, active: true, soldOut: false,
        }, extra || {}));
    };
    const REC = { recommended: true };

    /* ── ชุดสุกี้ — หม้อ + น้ำซุป + ของรวม ── */
    PS('P-ST1', 'ชุดสุกี้', 'ชุดสุกี้ช้างเผือก (หมู)',  'Chang Phueak Suki Set (Pork)', 'C-SET', 259, 'KITCHEN', REC);
    PS('P-ST2', 'ชุดสุกี้', 'ชุดสุกี้รวมมิตร',          'Mixed Suki Set',               'C-SET', 299, 'KITCHEN', REC);
    PS('P-ST3', 'ชุดสุกี้', 'ชุดสุกี้ทะเล',             'Seafood Suki Set',             'C-SET', 349, 'KITCHEN', REC);
    PS('P-ST4', 'ชุดสุกี้', 'ชุดสุกี้เนื้อวากิว',        'Wagyu Suki Set',               'C-SET', 459, 'KITCHEN');

    /* ── เนื้อ หมู ไก่ ── */
    PS('P-MT1', 'เนื้อสัตว์', 'หมูสไลซ์',        'Sliced Pork',       'C-MEAT',  89, 'PREP', REC);
    PS('P-MT2', 'เนื้อสัตว์', 'หมูนุ่มหมัก',      'Marinated Pork',    'C-MEAT',  89, 'PREP');
    PS('P-MT3', 'เนื้อสัตว์', 'เนื้อสไลซ์',       'Sliced Beef',       'C-MEAT', 129, 'PREP');
    PS('P-MT4', 'เนื้อสัตว์', 'เนื้อวากิวสไลซ์',   'Sliced Wagyu',      'C-MEAT', 259, 'PREP');
    PS('P-MT5', 'เนื้อสัตว์', 'ไก่หมัก',          'Marinated Chicken', 'C-MEAT',  79, 'PREP');
    PS('P-MT6', 'เนื้อสัตว์', 'สันคอหมู',         'Pork Collar',       'C-MEAT',  99, 'PREP');

    /* ── ทะเล ── */
    PS('P-SE1', 'ทะเล', 'กุ้งสด',       'Fresh Shrimp', 'C-SEA', 129, 'PREP', REC);
    PS('P-SE2', 'ทะเล', 'ปลาหมึก',      'Squid',        'C-SEA',  99, 'PREP');
    PS('P-SE3', 'ทะเล', 'หอยแมลงภู่',   'Mussels',      'C-SEA',  89, 'PREP');
    PS('P-SE4', 'ทะเล', 'ปลาดอลลี่',    'Dory Fish',    'C-SEA',  89, 'PREP');

    /* ── ผักและเห็ด ── */
    PS('P-VG1', 'ผัก', 'ผักรวม',        'Mixed Vegetables', 'C-VEG', 59, 'PREP');
    PS('P-VG2', 'ผัก', 'ผักกาดขาว',     'Napa Cabbage',     'C-VEG', 39, 'PREP');
    PS('P-VG3', 'ผัก', 'เห็ดรวม',       'Mixed Mushrooms',  'C-VEG', 69, 'PREP');
    PS('P-VG4', 'ผัก', 'ผักบุ้ง',        'Morning Glory',    'C-VEG', 39, 'PREP');
    PS('P-VG5', 'ผัก', 'ข้าวโพดอ่อน',   'Baby Corn',        'C-VEG', 39, 'PREP');

    /* ── ลูกชิ้น เกี๊ยว ── */
    PS('P-BL1', 'ลูกชิ้น', 'ลูกชิ้นปลา',  'Fish Balls',    'C-BALL', 49, 'PREP');
    PS('P-BL2', 'ลูกชิ้น', 'ลูกชิ้นหมู',  'Pork Balls',    'C-BALL', 49, 'PREP');
    PS('P-BL3', 'ลูกชิ้น', 'เกี๊ยวกุ้ง',   'Shrimp Wonton', 'C-BALL', 69, 'PREP', REC);
    PS('P-BL4', 'ลูกชิ้น', 'ไข่ไก่',      'Egg',           'C-BALL', 15, 'PREP');
    PS('P-BL5', 'ลูกชิ้น', 'เต้าหู้ไข่',   'Egg Tofu',      'C-BALL', 39, 'PREP');

    /* ── น้ำซุป (เติม/เปลี่ยน) ── */
    PS('P-SP1', 'น้ำซุป', 'น้ำซุปสุกี้ต้นตำรับ', 'Original Suki Broth', 'C-SOUP', 39, 'KITCHEN');
    PS('P-SP2', 'น้ำซุป', 'น้ำซุปกระดูกหมู',    'Pork Bone Broth',     'C-SOUP', 49, 'KITCHEN');
    PS('P-SP3', 'น้ำซุป', 'น้ำซุปต้มยำ',        'Tom Yum Broth',       'C-SOUP', 49, 'KITCHEN');

    /* ── ข้าวและเส้น ── */
    PS('P-ND1', 'ข้าว เส้น', 'วุ้นเส้น',          'Glass Noodles',        'C-NOODLE', 25, 'PREP');
    PS('P-ND2', 'ข้าว เส้น', 'บะหมี่หยก',         'Jade Noodles',         'C-NOODLE', 25, 'PREP');
    PS('P-ND3', 'ข้าว เส้น', 'ข้าวสวย',           'Steamed Rice',         'C-NOODLE', 15, 'KITCHEN');
    PS('P-ND4', 'ข้าว เส้น', 'ชุดข้าวต้มปิดท้าย',   'Rice Porridge Finish', 'C-NOODLE', 49, 'KITCHEN');

    /* ── ของทานเล่น ── */
    PS('P-AP1', 'ของทานเล่น', 'เกี๊ยวซ่า',     'Gyoza',         'C-APP', 79, 'KITCHEN');
    PS('P-AP2', 'ของทานเล่น', 'ไก่ทอด',       'Fried Chicken', 'C-APP', 89, 'KITCHEN');
    PS('P-AP3', 'ของทานเล่น', 'เฟรนช์ฟรายส์', 'French Fries',  'C-APP', 59, 'KITCHEN');

    /* ── เครื่องดื่ม ── */
    P('P-DR1', 'เครื่องดื่ม', 'ชาเขียวเย็น',  'Iced Green Tea',    'C-DRINK', [null, 45, null]);
    P('P-DR2', 'เครื่องดื่ม', 'ชาไทยเย็น',    'Thai Iced Tea',     'C-DRINK', [null, 45, null]);
    P('P-DR3', 'เครื่องดื่ม', 'น้ำเก๊กฮวย',    'Chrysanthemum Tea', 'C-DRINK', [35, 35, null]);
    P('P-DR4', 'เครื่องดื่ม', 'น้ำลำไย',      'Longan Drink',      'C-DRINK', [null, 35, null]);
    PS('P-DR5', 'เครื่องดื่ม', 'น้ำอัดลม',     'Soft Drink',        'C-DRINK', 30, 'BAR');
    PS('P-DR6', 'เครื่องดื่ม', 'น้ำดื่ม',      'Drinking Water',    'C-DRINK', 15, 'BAR');

    /* ── ของหวาน ── */
    PS('P-DS1', 'ของหวาน', 'ไอศกรีมกะทิ',   'Coconut Ice Cream',       'C-DESSERT', 49, 'DESSERT');
    PS('P-DS2', 'ของหวาน', 'บัวลอยน้ำขิง',   'Bua Loy in Ginger Syrup', 'C-DESSERT', 49, 'DESSERT');
    PS('P-DS3', 'ของหวาน', 'ทับทิมกรอบ',    'Tub Tim Grob',            'C-DESSERT', 49, 'DESSERT');
    PS('P-DS4', 'ของหวาน', 'เฉาก๊วยนมสด',   'Grass Jelly with Milk',   'C-DESSERT', 45, 'DESSERT', { soldOut: true });

    /* ── รอบการขาย (§27) ──────────────────────────────────── */
    const shifts = [{
        id: 'SH-' + T.toISOString().slice(0, 10).replace(/-/g, '') + '-01',
        openedAt: todayAt(8, 0), closedAt: null,
        openedBy: 'U-3', closedBy: null,
        openingCash: 2000, actualCash: null,
        status: 'OPEN',
    }];
    const shiftId = shifts[0].id;

    /* ══════════════════════════════════════════════════════
       ออเดอร์
       ══════════════════════════════════════════════════════ */
    const orders = [], orderItems = [], payments = [], auditLogs = [];
    let seqItem = 0, seqPay = 0, seqAudit = 0;

    const audit = (o, eventType, oldStatus, newStatus, minsAgo, actor, reason) => {
        auditLogs.push({
            id: 'AU-' + (++seqAudit),
            ts: iso(minsAgo),
            eventType, orderId: o,
            oldStatus: oldStatus || null, newStatus: newStatus || null,
            actor: actor || 'U-3', device: 'CASHIER-01',
            reason: reason || null, sourceIp: '192.168.1.31',
        });
    };

    /** spec.items = [[productId, serveType, qty, [optionIds]], ...] */
    const mkOrder = (spec) => {
        const id = 'O-' + spec.no;
        let subtotal = 0;
        const stations = new Set();

        spec.items.forEach(([pid, serveType, qty, optIds]) => {
            const p = products.find((x) => x.id === pid);
            const base = p.prices[serveType];
            if (base == null) throw new Error('seed: ' + pid + ' ไม่มีแบบเสิร์ฟ ' + serveType);

            const mods = (optIds || []).map((oid) => {
                const o = modifierOptions.find((x) => x.id === oid);
                return { groupId: o.groupId, optionId: o.id, label: o.nameTh, shortLabel: o.shortLabel, priceDelta: o.priceDelta };
            });
            const unitPrice = base + mods.reduce((s, m) => s + m.priceDelta, 0);
            subtotal += unitPrice * qty;
            stations.add(p.station);
            orderItems.push({
                id: 'OI-' + (++seqItem), orderId: id, productId: p.id,
                nameSnapshot: p.nameTh, serveType, qty, unitPrice,
                station: p.station, mods,
                itemStatus: spec.itemStatus || 'QUEUED',
            });
        });

        const stationStatus = {};
        [...stations].forEach((s) => { stationStatus[s] = (spec.stationStatus && spec.stationStatus[s]) || 'QUEUED'; });

        orders.push(Object.assign({
            id, orderNo: spec.no, shiftId,
            createdAt: iso(spec.minsAgo),
            kioskId: spec.kiosk, cashierId: spec.cashierId || null,
            status: spec.status, prevStatus: null,
            paymentMethod: spec.method,
            subtotal, discount: 0, total: subtotal,
            stationStatus, reprintCount: 0,
            ts: spec.ts || {},
            cancelReason: spec.cancelReason || null,
        }, spec.extra || {}));

        audit(id, 'ORDER_CREATED', null, 'ORDER_CONFIRMED', spec.minsAgo, 'KIOSK', 'สร้างที่ ' + spec.kiosk);
        return id;
    };

    const pay = (orderId, spec) => {
        payments.push(Object.assign({
            id: 'PM-' + (++seqPay), orderId,
            method: spec.method, amount: spec.amount,
            received: spec.received || null, change: spec.change || null,
            ref: spec.ref || null, bank: spec.bank || null, txAt: spec.txAt || null,
            verifiedBy: spec.verifiedBy || null,
            overrideBy: spec.overrideBy || null, overrideReason: spec.overrideReason || null, overrideAt: spec.overrideAt || null,
            status: spec.status || 'PAID', createdAt: spec.createdAt,
        }));
    };

    const totalOf = (id) => orders.find((o) => o.id === id).total;
    const cashPay = (id, mins) => {
        const amt = totalOf(id), rcv = Math.ceil(amt / 100) * 100;
        return { method: 'CASH', amount: amt, received: rcv, change: rcv - amt, createdAt: iso(mins), verifiedBy: 'U-3' };
    };

    /* ── รอชำระเงินสด (§24) ── */
    mkOrder({ no: 'A118', minsAgo: 3, kiosk: 'KIOSK-02', status: 'WAITING_CASH', method: 'CASH',
        items: [['P-ST1', 'STD', 1, ['MO-SP-ORI', 'MO-SC-MID']], ['P-DR1', 'ICED', 2, ['MO-S50', 'MO-I-N']]] });
    mkOrder({ no: 'A119', minsAgo: 2, kiosk: 'KIOSK-01', status: 'WAITING_CASH', method: 'CASH',
        items: [['P-MT1', 'STD', 2, ['MO-PT-N']], ['P-VG1', 'STD', 1, []]] });
    mkOrder({ no: 'A120', minsAgo: 1, kiosk: 'KIOSK-02', status: 'WAITING_CASH', method: 'CASH',
        items: [['P-AP1', 'STD', 1, []], ['P-DR2', 'ICED', 1, ['MO-S100', 'MO-I-N']]] });

    /* ── รอตรวจสอบการชำระ (§16) ── */
    const rv = mkOrder({ no: 'A117', minsAgo: 9, kiosk: 'KIOSK-01', status: 'PAYMENT_REVIEW', method: 'QR',
        items: [['P-ST2', 'STD', 1, ['MO-SP-TY', 'MO-SC-HOT']], ['P-DS1', 'STD', 1, []]] });
    pay(rv, { method: 'QR', amount: totalOf(rv), ref: 'TX20261130-88421', bank: 'KBANK', txAt: iso(8), status: 'REVIEW', createdAt: iso(9) });
    audit(rv, 'PAYMENT_TIMEOUT', 'WAITING_PAYMENT', 'PAYMENT_TIMEOUT', 8, 'SYSTEM', 'เกิน 60 วินาที');
    audit(rv, 'STATUS_CHANGE', 'PAYMENT_TIMEOUT', 'PAYMENT_REVIEW', 8, 'U-3', 'ลูกค้าแจ้งว่าชำระแล้ว');

    /* ── กำลังทำอยู่ที่ครัว ── */
    const k1 = mkOrder({ no: 'A114', minsAgo: 7, kiosk: 'KIOSK-01', status: 'PREPARING', method: 'QR',
        cashierId: 'U-3',
        items: [['P-ST3', 'STD', 1, ['MO-SP-ORI', 'MO-SC-MILD']], ['P-DR3', 'HOT', 1, ['MO-S50']]],
        ts: { paidAt: iso(6), sentAt: iso(6) } });
    pay(k1, { method: 'QR', amount: totalOf(k1), ref: 'TX20261130-88390', bank: 'SCB', txAt: iso(6), verifiedBy: 'SYSTEM', createdAt: iso(6) });
    audit(k1, 'PAYMENT_VERIFIED', 'WAITING_PAYMENT', 'PAID', 6, 'SYSTEM', 'ตรวจสลิปอัตโนมัติ');
    audit(k1, 'STATUS_CHANGE', 'PAID', 'SENT_TO_KITCHEN', 6, 'SYSTEM', 'ส่งเข้าครัวร้อนและบาร์');

    const k2 = mkOrder({ no: 'A115', minsAgo: 5, kiosk: 'KIOSK-02', status: 'PREPARING', method: 'CASH',
        cashierId: 'U-3',
        items: [['P-MT3', 'STD', 1, ['MO-PT-L']], ['P-SE1', 'STD', 1, []], ['P-DR1', 'ICED', 1, ['MO-S50', 'MO-I-L']]],
        stationStatus: { BAR: 'READY' },
        ts: { paidAt: iso(4), sentAt: iso(4) } });
    pay(k2, cashPay(k2, 4));
    audit(k2, 'PAYMENT_RECEIVED', 'WAITING_CASH', 'PAID', 4, 'U-3', 'รับเงินสด');
    audit(k2, 'STATION_READY', null, null, 2, 'U-4', 'บาร์พร้อมแล้ว — รอครัวเย็น');

    const k3 = mkOrder({ no: 'A116', minsAgo: 11, kiosk: 'KIOSK-01', status: 'PREPARING', method: 'CASH',
        cashierId: 'U-3', items: [['P-AP2', 'STD', 2, []]],
        ts: { paidAt: iso(10), sentAt: iso(10) } });
    pay(k3, cashPay(k3, 10));
    audit(k3, 'PAYMENT_RECEIVED', 'WAITING_CASH', 'PAID', 10, 'U-3', 'รับเงินสด');

    /* ── พร้อมเสิร์ฟ ── */
    const readySpecs = [
        [['P-DR2', 'ICED', 1, ['MO-S50', 'MO-I-N']]],
        [['P-BL3', 'STD', 2, []]],
        [['P-ND3', 'STD', 2, []], ['P-AP3', 'STD', 1, []]],
    ];
    readySpecs.forEach((items, i) => {
        const mins = 15 + i * 2;
        const id = mkOrder({ no: 'A' + (111 + i), minsAgo: mins, kiosk: i % 2 ? 'KIOSK-02' : 'KIOSK-01',
            status: 'READY', method: i % 2 ? 'CASH' : 'QR', cashierId: 'U-3',
            items,
            stationStatus: { BAR: 'READY', PREP: 'READY', KITCHEN: 'READY' },
            itemStatus: 'READY',
            ts: { paidAt: iso(mins - 0.7 - i * 0.4), sentAt: iso(mins - 0.7 - i * 0.4), readyAt: iso(2 + i) } });
        pay(id, i % 2
            ? cashPay(id, mins)
            : { method: 'QR', amount: totalOf(id), ref: 'TX20261130-883' + (10 + i), bank: 'KBANK', txAt: iso(mins), verifiedBy: 'SYSTEM', createdAt: iso(mins) });
        audit(id, 'STATUS_CHANGE', 'PREPARING', 'READY', 2 + i, 'U-4', 'ทุกสถานีพร้อม');
    });

    /* ── เสร็จสิ้นแล้ว (ให้ dashboard/closing มียอดจริง) ── */
    const menuPool = [
        [['P-ST1', 'STD', 1, ['MO-SP-ORI', 'MO-SC-MILD']], ['P-DR6', 'STD', 2, []]],
        [['P-ST2', 'STD', 1, ['MO-SP-BON', 'MO-SC-MID']], ['P-MT1', 'STD', 1, ['MO-PT-N']]],
        [['P-MT3', 'STD', 1, ['MO-PT-N']], ['P-VG1', 'STD', 1, []], ['P-ND1', 'STD', 1, []]],
        [['P-ST3', 'STD', 1, ['MO-SP-TY', 'MO-SC-HOT']], ['P-DR2', 'ICED', 2, ['MO-S50', 'MO-I-N']]],
        [['P-SE1', 'STD', 1, []], ['P-BL3', 'STD', 1, []]],
        [['P-AP1', 'STD', 1, []], ['P-DS2', 'STD', 2, []]],
        [['P-ST4', 'STD', 1, ['MO-SP-ORI', 'MO-SC-NO']], ['P-DS1', 'STD', 1, []]],
        [['P-MT5', 'STD', 2, ['MO-PT-L']], ['P-DR3', 'ICED', 1, ['MO-S50', 'MO-I-N']]],
    ];
    for (let i = 0; i < 24; i++) {
        // i=0 คือใหม่สุด (40 นาทีก่อน) จึงได้เลขสูงสุด — เลขออเดอร์ไล่ตามเวลาจริง
        // ช่วง A081-A104 สงวนไว้ ไม่ให้ชนกับ A105 (ยกเลิก) และ A111+ (ที่ยังทำอยู่)
        const no = 'A' + String(104 - i).padStart(3, '0');
        const mins = 40 + i * 9;
        const method = i % 3 === 0 ? 'CASH' : 'QR';
        // กระจายเวลาแต่ละช่วงให้ต่างกันจริง ไม่งั้นค่าเฉลี่ยบน dashboard ออกมากลมเป๊ะแบบข้อมูลปลอม
        const tWait = 0.6 + (i % 5) * 0.5;
        const tPrep = 2.5 + (i % 6) * 1.1;
        const tPick = 0.8 + (i % 3) * 0.7;
        const id = mkOrder({ no, minsAgo: mins, kiosk: i % 2 ? 'KIOSK-02' : 'KIOSK-01',
            status: 'COMPLETED', method, cashierId: 'U-3',
            items: menuPool[i % menuPool.length],
            stationStatus: { BAR: 'READY', KITCHEN: 'READY', PREP: 'READY', DESSERT: 'READY' },
            itemStatus: 'READY',
            ts: { paidAt: iso(mins - tWait), sentAt: iso(mins - tWait),
                  readyAt: iso(mins - tWait - tPrep), servedAt: iso(mins - tWait - tPrep - tPick) } });
        pay(id, method === 'CASH'
            ? cashPay(id, mins)
            : { method: 'QR', amount: totalOf(id), ref: 'TX20261130-87' + String(100 + i), bank: i % 2 ? 'SCB' : 'KBANK', txAt: iso(mins), verifiedBy: 'SYSTEM', createdAt: iso(mins) });
    }

    /* ── ยกเลิก + คืนเงิน (ให้ closing มีรายการหักจริง) ── */
    const cx = mkOrder({ no: 'A105', minsAgo: 33, kiosk: 'KIOSK-03', status: 'CANCELLED', method: 'CASH',
        items: [['P-DR4', 'ICED', 1, ['MO-S50', 'MO-I-N']]], cancelReason: 'ลูกค้ายกเลิก — รอนานเกินไป' });
    audit(cx, 'STATUS_CHANGE', 'WAITING_CASH', 'CANCELLED', 30, 'U-3', 'ลูกค้ายกเลิก — รอนานเกินไป');

    const rf = mkOrder({ no: 'A080', minsAgo: 256, kiosk: 'KIOSK-01', status: 'REFUNDED', method: 'QR',
        cashierId: 'U-3', items: [['P-MT4', 'STD', 1, ['MO-PT-N']]],
        cancelReason: 'จัดจานผิดรายการ — คืนเงินเต็มจำนวน',
        ts: { paidAt: iso(255) } });
    pay(rf, { method: 'QR', amount: totalOf(rf), ref: 'TX20261130-87055', bank: 'KBANK', txAt: iso(255), verifiedBy: 'SYSTEM', status: 'REFUNDED', createdAt: iso(255) });
    audit(rf, 'STATUS_CHANGE', 'COMPLETED', 'REFUNDED', 240, 'U-2', 'จัดจานผิดรายการ — คืนเงินเต็มจำนวน');

    /* ── เรียงเหตุการณ์ใหม่ล่าสุดอยู่บน ── */
    auditLogs.sort((a, b) => (a.ts < b.ts ? 1 : -1));

    return {
        meta: { schema: 2, seededAt: T.toISOString().slice(0, 10), rev: 1 },
        settings: {
            shopName: 'สุกี้ช้างเผือก',
            brandLogo: 'img/brand/logo.png',   // โลโก้บนหน้าแรกคีออสก์ (ทางเลือกของ rf-brand.css)
            branch: 'สาขาตัวอย่าง (ในห้าง)',
            address: 'ชั้น 4 ศูนย์การค้าตัวอย่าง ต.ตลาดใหญ่ อ.เมือง จ.ภูเก็ต 83000',
            taxId: '0835566001234',
            vatPercent: 7,
            qrTimeoutSec: 60,
            slipMode: 'review',             // review | auto | off — ดู CF_SLIP_MODES
            cashMode: 'A',
            kdsWarnMin: 3,
            kdsDangerMin: 6,
            receiptWidth: '80mm',
            kitchenSlipWidth: '58mm',
            closingWidth: '80mm',
            cashierOverrideLimit: 500,

            /* ── คีออสก์ (§9, §35) — จอสัมผัส 21-32 นิ้ว Full HD ──
               อ่านผ่าน CFKiosk.cfg() ที่ merge DEFAULTS เสมอ
               ฐานข้อมูลเก่าที่ยังไม่มีคีย์พวกนี้จึงไม่พัง และไม่ต้อง bump SCHEMA */
            kioskOrientation: 'PORTRAIT',   // PORTRAIT | LANDSCAPE
            kioskScale: 1,                  // ตัวคูณขนาด: จอ 21" ควรใช้ 1.25, 32" ใช้ 0.95
            kioskFrame: true,               // กรอบจำลอง 9:16 บนจอคอม
            kioskDiningMode: 'ASK',         // ASK = ถามลูกค้า · DINE_IN/TAKE_AWAY = ข้ามหน้าถาม
            kioskUpsell: true,              // หน้าแนะนำเมนูก่อนชำระ (ครั้งเดียวต่อออเดอร์)
            kioskImages: true,              // แสดงรูปสินค้า
            kioskIdleSec: 90,               // ไม่มีการใช้งานแล้วกลับหน้าแรก
            kioskDoneSec: 12,               // ปิดหน้าสรุปออเดอร์อัตโนมัติ
        },
        counters: { orderSeq: 120, auditSeq: seqAudit, paymentSeq: seqPay, itemSeq: seqItem },
        users, devices, categories, products,
        modifierGroups, modifierOptions, modifierRules,
        orders, orderItems, payments, shifts, auditLogs,
    };
}


/* ให้เซิร์ฟเวอร์ require() ไปใช้ seed ฐานข้อมูลจริงได้ — เบราว์เซอร์ข้ามบรรทัดนี้ */
if (typeof module === 'object' && module.exports) module.exports = { CF_SEED };
