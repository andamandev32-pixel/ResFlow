/**
 * ResFlow — SEED DATA (เดโมร้านสุกี้ช้างเผือก · สุกี้จานเดียว น้ำ/แห้ง)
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
        { id: 'U-6', username: 'waiter',  password: 'demo', name: 'สมศรี ร.',   role: 'WAITER',  active: true, overrideLimit: 0 },
    ];

    /* ── อุปกรณ์ (§30) ─────────────────────────────────────── */
    const devices = [
        { id: 'KIOSK-01',   type: 'KIOSK',   name: 'คีออสก์ 01',      ip: '192.168.1.21', assignedStation: null,  assignedCashier: 'CASHIER-01', lastSeen: iso(0),   status: 'ONLINE' },
        { id: 'KIOSK-02',   type: 'KIOSK',   name: 'คีออสก์ 02',      ip: '192.168.1.22', assignedStation: null,  assignedCashier: 'CASHIER-01', lastSeen: iso(0),   status: 'ONLINE' },
        { id: 'KIOSK-03',   type: 'KIOSK',   name: 'คีออสก์ 03',      ip: '192.168.1.23', assignedStation: null,  assignedCashier: 'CASHIER-01', lastSeen: iso(42),  status: 'OFFLINE' },
        { id: 'CASHIER-01', type: 'CASHIER', name: 'เคาน์เตอร์ 01',   ip: '192.168.1.31', assignedStation: null,  assignedCashier: null,         lastSeen: iso(0),   status: 'ONLINE' },
        { id: 'BAR-KDS',    type: 'KDS',     name: 'จอครัว — บาร์',   ip: '192.168.1.41', assignedStation: 'BAR', assignedCashier: null,         lastSeen: iso(0),   status: 'ONLINE' },
        { id: 'HOT-KDS',    type: 'KDS',     name: 'จอครัว — ครัวร้อน', ip: '192.168.1.43', assignedStation: 'KITCHEN', assignedCashier: null,     lastSeen: iso(0),   status: 'ONLINE' },
        { id: 'BAR-PRN',    type: 'PRINTER', name: 'เครื่องพิมพ์บาร์', ip: '192.168.1.51', assignedStation: 'BAR', assignedCashier: null,         lastSeen: iso(1),   status: 'ONLINE' },
        { id: 'DISPLAY-01', type: 'DISPLAY', name: 'จอแสดงคิว',       ip: '192.168.1.61', assignedStation: null,  assignedCashier: null,         lastSeen: iso(95),  status: 'OFFLINE' },
    ];

    /* ── หมวดเมนู (§10) — ร้านสุกี้จานเดียว (น้ำ/แห้ง) ───────── */
    const categories = [
        { id: 'C-SUKI',    nameTh: 'สุกี้',              nameEn: 'Suki',            sort: 1, active: true },
        { id: 'C-SUKI-SP', nameTh: 'สุกี้พิเศษ',          nameEn: 'Special Suki',    sort: 2, active: true },
        { id: 'C-SIDE',    nameTh: 'ข้าวและของเพิ่ม',     nameEn: 'Rice & Add-ons',  sort: 3, active: true },
        { id: 'C-APP',     nameTh: 'ของทานเล่น',         nameEn: 'Appetizers',      sort: 4, active: true },
        { id: 'C-DRINK',   nameTh: 'เครื่องดื่ม',         nameEn: 'Drinks',          sort: 5, active: true },
        { id: 'C-DESSERT', nameTh: 'ของหวาน',            nameEn: 'Desserts',        sort: 6, active: true },
    ];

    /* ── กลุ่มตัวเลือก + ตัวเลือก (§11) ──────────────────────
       สุกี้จานเดียว: พ่อครัวตัดสินใจจาก "แบบ" กับ "เส้น" ก่อนอย่างอื่น
       ลำดับกลุ่ม (sort ของกฎ) = ลำดับที่ขึ้นบนสลิปครัว — เซิร์ฟเวอร์เรียงให้ตามนี้เสมอ */
    const modifierGroups = [
        { id: 'MG-STYLE',  nameTh: 'แบบ', nameEn: 'Style',            type: 'SINGLE', required: true },
        { id: 'MG-NOODLE', nameTh: 'เส้น', nameEn: 'Noodles',            type: 'SINGLE', required: true },
        { id: 'MG-SAUCE',  nameTh: 'น้ำจิ้ม', nameEn: 'Dipping sauce',          type: 'SINGLE', required: true },
        { id: 'MG-SIZE',   nameTh: 'ขนาด', nameEn: 'Size',           type: 'SINGLE', required: false },
        { id: 'MG-ADD',    nameTh: 'เพิ่ม', nameEn: 'Add',            type: 'MULTI',  required: false },
        { id: 'MG-NO',     nameTh: 'ไม่ใส่', nameEn: 'Without',           type: 'MULTI',  required: false },
        { id: 'MG-SWEET',  nameTh: 'ระดับความหวาน', nameEn: 'Sweetness',   type: 'SINGLE', required: true },
        { id: 'MG-ICE',    nameTh: 'น้ำแข็ง', nameEn: 'Ice',         type: 'SINGLE', required: true },
    ];

    const modifierOptions = [
        { id: 'MO-ST-SOUP', groupId: 'MG-STYLE', nameTh: 'สุกี้น้ำ', nameEn: 'Suki soup',  shortLabel: 'น้ำ',  priceDelta: 0, isDefault: true,  sort: 1 },
        { id: 'MO-ST-DRY',  groupId: 'MG-STYLE', nameTh: 'สุกี้แห้ง', nameEn: 'Dry suki', shortLabel: 'แห้ง', priceDelta: 0, isDefault: false, sort: 2 },

        { id: 'MO-ND-GLASS', groupId: 'MG-NOODLE', nameTh: 'วุ้นเส้น', nameEn: 'Glass noodles',   shortLabel: 'วุ้นเส้น', priceDelta: 0, isDefault: true,  sort: 1 },
        { id: 'MO-ND-EGG',   groupId: 'MG-NOODLE', nameTh: 'บะหมี่', nameEn: 'Egg noodles',     shortLabel: 'บะหมี่',   priceDelta: 0, isDefault: false, sort: 2 },
        { id: 'MO-ND-NONE',  groupId: 'MG-NOODLE', nameTh: 'ไม่ใส่เส้น', nameEn: 'No noodles', shortLabel: 'ไม่เส้น',  priceDelta: 0, isDefault: false, sort: 3 },

        { id: 'MO-SC-NO',   groupId: 'MG-SAUCE', nameTh: 'น้ำจิ้มไม่เผ็ด', nameEn: 'Not spicy',  shortLabel: 'ไม่เผ็ด',  priceDelta: 0, isDefault: false, sort: 1 },
        { id: 'MO-SC-MILD', groupId: 'MG-SAUCE', nameTh: 'น้ำจิ้มเผ็ดน้อย', nameEn: 'Mild', shortLabel: 'เผ็ดน้อย', priceDelta: 0, isDefault: true,  sort: 2 },
        { id: 'MO-SC-MID',  groupId: 'MG-SAUCE', nameTh: 'น้ำจิ้มเผ็ดกลาง', nameEn: 'Medium spicy', shortLabel: 'เผ็ดกลาง', priceDelta: 0, isDefault: false, sort: 3 },
        { id: 'MO-SC-HOT',  groupId: 'MG-SAUCE', nameTh: 'น้ำจิ้มเผ็ดมาก', nameEn: 'Very spicy',  shortLabel: 'เผ็ดมาก',  priceDelta: 0, isDefault: false, sort: 4 },

        { id: 'MO-SZ-N', groupId: 'MG-SIZE', nameTh: 'ธรรมดา', nameEn: 'Regular', shortLabel: 'ธรรมดา', priceDelta: 0,  isDefault: true,  sort: 1 },
        { id: 'MO-SZ-L', groupId: 'MG-SIZE', nameTh: 'พิเศษ', nameEn: 'Large',  shortLabel: 'พิเศษ',  priceDelta: 20, isDefault: false, sort: 2 },

        { id: 'MO-AD-MEAT', groupId: 'MG-ADD', nameTh: 'เพิ่มเนื้อสัตว์', nameEn: 'Extra meat', shortLabel: '+เนื้อ', priceDelta: 30, isDefault: false, sort: 1 },
        { id: 'MO-AD-EGG',  groupId: 'MG-ADD', nameTh: 'เพิ่มไข่', nameEn: 'Extra egg',       shortLabel: '+ไข่',   priceDelta: 10, isDefault: false, sort: 2 },
        { id: 'MO-AD-VEG',  groupId: 'MG-ADD', nameTh: 'เพิ่มผัก', nameEn: 'Extra vegetables',       shortLabel: '+ผัก',   priceDelta: 10, isDefault: false, sort: 3 },

        { id: 'MO-NO-EGG',   groupId: 'MG-NO', nameTh: 'ไม่ใส่ไข่', nameEn: 'No egg',          shortLabel: 'ไม่ไข่',     priceDelta: 0, isDefault: false, sort: 1 },
        { id: 'MO-NO-MG',    groupId: 'MG-NO', nameTh: 'ไม่ใส่ผักบุ้ง', nameEn: 'No morning glory',      shortLabel: 'ไม่ผักบุ้ง', priceDelta: 0, isDefault: false, sort: 2 },
        { id: 'MO-NO-HERB',  groupId: 'MG-NO', nameTh: 'ไม่ใส่ต้นหอมผักชี', nameEn: 'No spring onion / coriander', shortLabel: 'ไม่ผักชี',   priceDelta: 0, isDefault: false, sort: 3 },

        { id: 'MO-S0',   groupId: 'MG-SWEET', nameTh: 'หวาน 0%', nameEn: 'Sweet 0%',   shortLabel: 'ห.0%',   priceDelta: 0, isDefault: false, sort: 1 },
        { id: 'MO-S50',  groupId: 'MG-SWEET', nameTh: 'หวาน 50%', nameEn: 'Sweet 50%',  shortLabel: 'ห.50%',  priceDelta: 0, isDefault: false, sort: 2 },
        { id: 'MO-S100', groupId: 'MG-SWEET', nameTh: 'หวาน 100%', nameEn: 'Sweet 100%', shortLabel: 'ห.100%', priceDelta: 0, isDefault: true,  sort: 3 },

        { id: 'MO-I-N',  groupId: 'MG-ICE',   nameTh: 'น้ำแข็งปกติ', nameEn: 'Regular ice',      shortLabel: 'นข.ปกติ', priceDelta: 0, isDefault: true,  sort: 1 },
        { id: 'MO-I-L',  groupId: 'MG-ICE',   nameTh: 'น้ำแข็งน้อย', nameEn: 'Less ice',      shortLabel: 'นข.น้อย', priceDelta: 0, isDefault: false, sort: 2 },
        { id: 'MO-I-S',  groupId: 'MG-ICE',   nameTh: 'แยกน้ำ / น้ำแข็ง', nameEn: 'Ice on the side', shortLabel: 'แยกนข.',  priceDelta: 0, isDefault: false, sort: 3 },
    ];

    /**
     * กฎ §11 — ผูกกับ "หมวด" (categoryId) หรือ "แบบเสิร์ฟ" (serveType)
     *   สุกี้ทุกหมวด → แบบ · เส้น · น้ำจิ้ม · ขนาด · เพิ่ม · ไม่ใส่ (ตามลำดับนี้บนสลิปครัว)
     *   เครื่องดื่มเย็น → หวาน · น้ำแข็ง · ร้อน → หวาน
     */
    const modifierRules = [];
    ['C-SUKI', 'C-SUKI-SP'].forEach((cat, ci) => {
        ['MG-STYLE', 'MG-NOODLE', 'MG-SAUCE', 'MG-SIZE', 'MG-ADD', 'MG-NO'].forEach((g, gi) => {
            modifierRules.push({ id: `R-${ci + 1}${gi + 1}`, categoryId: cat, groupId: g, sort: gi + 1 });
        });
    });
    modifierRules.push(
        { id: 'R-I1', serveType: 'ICED', groupId: 'MG-SWEET', sort: 1 },
        { id: 'R-I2', serveType: 'ICED', groupId: 'MG-ICE',   sort: 2 },
        { id: 'R-H1', serveType: 'HOT',  groupId: 'MG-SWEET', sort: 1 },
    );

    /* ══════════════════════════════════════════════════════
       PRODUCTS — เมนูตัวอย่างร้านสุกี้จานเดียว
       ------------------------------------------------------
       ⚠️ ชื่อและราคาเป็นตัวอย่างสำหรับเดโม — ต้องให้ร้านยืนยันเมนูจริง
       สุกี้หนึ่งจาน = เลือกเนื้อสัตว์ (สินค้า) แล้วเลือกน้ำ/แห้ง เส้น ความเผ็ด (ตัวเลือก)
       PS(id, groupTh, nameTh, nameEn, categoryId, ราคา, สถานี)  ของที่มีราคาเดียว
       P(id, groupTh, nameTh, nameEn, categoryId, [ร้อน, เย็น, ปั่น], สถานี)  เครื่องดื่ม
       null = ไม่มีขายแบบนั้น (ห้ามแปลงเป็น 0)
       สถานี: KITCHEN ครัวร้อน (ผัด/ลวกสุกี้ ของทอด) · BAR · DESSERT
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

    /* ── สุกี้ ── */
    PS('P-SK1', 'สุกี้', 'สุกี้หมู',     'Pork Suki',         'C-SUKI', 59, 'KITCHEN', REC);
    PS('P-SK2', 'สุกี้', 'สุกี้ไก่',     'Chicken Suki',      'C-SUKI', 59, 'KITCHEN');
    PS('P-SK3', 'สุกี้', 'สุกี้หมูนุ่ม',  'Tender Pork Suki',  'C-SUKI', 69, 'KITCHEN', REC);
    PS('P-SK4', 'สุกี้', 'สุกี้เนื้อ',    'Beef Suki',         'C-SUKI', 89, 'KITCHEN');

    /* ── สุกี้พิเศษ ── */
    PS('P-SS1', 'สุกี้พิเศษ', 'สุกี้ทะเล',              'Seafood Suki',             'C-SUKI-SP',  99, 'KITCHEN', REC);
    PS('P-SS2', 'สุกี้พิเศษ', 'สุกี้กุ้ง',               'Shrimp Suki',              'C-SUKI-SP', 109, 'KITCHEN');
    PS('P-SS3', 'สุกี้พิเศษ', 'สุกี้รวมมิตร',            'Mixed Suki',               'C-SUKI-SP', 119, 'KITCHEN', REC);
    PS('P-SS4', 'สุกี้พิเศษ', 'สุกี้ทะเลรวมมิตรจัมโบ้',   'Jumbo Mixed Seafood Suki', 'C-SUKI-SP', 149, 'KITCHEN');

    /* ── ข้าวและของเพิ่ม ── */
    PS('P-SD1', 'ของเพิ่ม', 'ข้าวสวย',      'Steamed Rice',   'C-SIDE', 10, 'KITCHEN');
    PS('P-SD2', 'ของเพิ่ม', 'ไข่ดาว',       'Fried Egg',      'C-SIDE', 10, 'KITCHEN');
    PS('P-SD3', 'ของเพิ่ม', 'เกี๊ยวกุ้ง',     'Shrimp Wonton',  'C-SIDE', 39, 'KITCHEN');
    PS('P-SD4', 'ของเพิ่ม', 'ลูกชิ้นปลา',    'Fish Balls',     'C-SIDE', 29, 'KITCHEN');

    /* ── ของทานเล่น ── */
    PS('P-AP1', 'ของทานเล่น', 'เกี๊ยวทอด',     'Fried Wonton',  'C-APP', 49, 'KITCHEN');
    PS('P-AP2', 'ของทานเล่น', 'ไก่ทอด',       'Fried Chicken', 'C-APP', 69, 'KITCHEN');
    PS('P-AP3', 'ของทานเล่น', 'เฟรนช์ฟรายส์', 'French Fries',  'C-APP', 49, 'KITCHEN');

    /* ── เครื่องดื่ม ── */
    P('P-DR1', 'เครื่องดื่ม', 'ชาเขียวเย็น',  'Iced Green Tea',    'C-DRINK', [null, 35, null]);
    P('P-DR2', 'เครื่องดื่ม', 'ชาไทยเย็น',    'Thai Iced Tea',     'C-DRINK', [null, 35, null]);
    P('P-DR3', 'เครื่องดื่ม', 'น้ำเก๊กฮวย',    'Chrysanthemum Tea', 'C-DRINK', [25, 25, null]);
    P('P-DR4', 'เครื่องดื่ม', 'น้ำลำไย',      'Longan Drink',      'C-DRINK', [null, 25, null]);
    PS('P-DR5', 'เครื่องดื่ม', 'น้ำอัดลม',     'Soft Drink',        'C-DRINK', 20, 'BAR');
    PS('P-DR6', 'เครื่องดื่ม', 'น้ำดื่ม',      'Drinking Water',    'C-DRINK', 10, 'BAR');

    /* ── ของหวาน ── */
    PS('P-DS1', 'ของหวาน', 'ไอศกรีมกะทิ',   'Coconut Ice Cream',       'C-DESSERT', 39, 'DESSERT');
    PS('P-DS2', 'ของหวาน', 'บัวลอยน้ำขิง',   'Bua Loy in Ginger Syrup', 'C-DESSERT', 39, 'DESSERT');
    PS('P-DS3', 'ของหวาน', 'ทับทิมกรอบ',    'Tub Tim Grob',            'C-DESSERT', 39, 'DESSERT');
    PS('P-DS4', 'ของหวาน', 'เฉาก๊วยนมสด',   'Grass Jelly with Milk',   'C-DESSERT', 35, 'DESSERT', { soldOut: true });

    /* ── รูปตัวอย่างของเมนู (สร้างด้วย Canva AI โทนขาวแดงตามโลโก้ร้าน) ──
       ไฟล์อยู่ที่ app/img/menu/<ชื่อ>.jpg 600×600 · path สัมพัทธ์แบบเดียวกับ brandLogo
       ร้านอัปโหลดรูปจริงที่หน้าเมนูแล้วจะแทนที่ค่านี้ · รูปโหลดไม่ขึ้น = ภาพวาด SVG เดิม */
    const IMG = {
        'P-SK1': 'suki-pork',     'P-SK2': 'suki-chicken',  'P-SK3': 'suki-pork-tender', 'P-SK4': 'suki-beef',
        'P-SS1': 'suki-seafood',  'P-SS2': 'suki-shrimp',   'P-SS3': 'suki-mixed',       'P-SS4': 'suki-jumbo',
        'P-SD1': 'rice',          'P-SD2': 'fried-egg',     'P-SD3': 'shrimp-wonton',    'P-SD4': 'fish-balls',
        'P-AP1': 'fried-wonton',  'P-AP2': 'fried-chicken', 'P-AP3': 'french-fries',
        'P-DR1': 'green-tea',     'P-DR2': 'thai-tea',      'P-DR3': 'chrysanthemum',    'P-DR4': 'longan',
        'P-DR5': 'soft-drink',    'P-DR6': 'water',
        'P-DS1': 'coconut-ice-cream', 'P-DS2': 'bua-loy', 'P-DS3': 'tub-tim-grob',      'P-DS4': 'grass-jelly',
    };
    for (const p of products) if (IMG[p.id]) p.imageUrl = 'img/menu/' + IMG[p.id] + '.jpg';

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
    // สุกี้หนึ่งจานต้องมี แบบ · เส้น · น้ำจิ้ม เสมอ (กลุ่มบังคับ)
    const SUKI = (style, noodle, sauce, extra) =>
        ['MO-ST-' + style, 'MO-ND-' + noodle, 'MO-SC-' + sauce].concat(extra || []);
    const ICED = ['MO-S50', 'MO-I-N'];

    mkOrder({ no: 'A118', minsAgo: 3, kiosk: 'KIOSK-02', status: 'WAITING_CASH', method: 'CASH',
        items: [['P-SK1', 'STD', 1, SUKI('SOUP', 'GLASS', 'MID')], ['P-DR1', 'ICED', 2, ICED]] });
    mkOrder({ no: 'A119', minsAgo: 2, kiosk: 'KIOSK-01', status: 'WAITING_CASH', method: 'CASH',
        items: [['P-SK3', 'STD', 2, SUKI('DRY', 'EGG', 'MILD', ['MO-AD-EGG'])], ['P-SD1', 'STD', 2, []]] });
    mkOrder({ no: 'A120', minsAgo: 1, kiosk: 'KIOSK-02', status: 'WAITING_CASH', method: 'CASH',
        items: [['P-AP1', 'STD', 1, []], ['P-DR2', 'ICED', 1, ['MO-S100', 'MO-I-N']]] });

    /* ── รอตรวจสอบการชำระ (§16) ── */
    const rv = mkOrder({ no: 'A117', minsAgo: 9, kiosk: 'KIOSK-01', status: 'PAYMENT_REVIEW', method: 'QR',
        items: [['P-SS3', 'STD', 1, SUKI('SOUP', 'GLASS', 'HOT', ['MO-SZ-L'])], ['P-DS1', 'STD', 1, []]] });
    pay(rv, { method: 'QR', amount: totalOf(rv), ref: 'TX20261130-88421', bank: 'KBANK', txAt: iso(8), status: 'REVIEW', createdAt: iso(9) });
    audit(rv, 'PAYMENT_TIMEOUT', 'WAITING_PAYMENT', 'PAYMENT_TIMEOUT', 8, 'SYSTEM', 'เกิน 60 วินาที');
    audit(rv, 'STATUS_CHANGE', 'PAYMENT_TIMEOUT', 'PAYMENT_REVIEW', 8, 'U-3', 'ลูกค้าแจ้งว่าชำระแล้ว');

    /* ── กำลังทำอยู่ที่ครัว ── */
    const k1 = mkOrder({ no: 'A114', minsAgo: 7, kiosk: 'KIOSK-01', status: 'PREPARING', method: 'QR',
        cashierId: 'U-3',
        items: [['P-SS1', 'STD', 1, SUKI('DRY', 'GLASS', 'MILD')], ['P-DR3', 'HOT', 1, ['MO-S50']]],
        ts: { paidAt: iso(6), sentAt: iso(6) } });
    pay(k1, { method: 'QR', amount: totalOf(k1), ref: 'TX20261130-88390', bank: 'SCB', txAt: iso(6), verifiedBy: 'SYSTEM', createdAt: iso(6) });
    audit(k1, 'PAYMENT_VERIFIED', 'WAITING_PAYMENT', 'PAID', 6, 'SYSTEM', 'ตรวจสลิปอัตโนมัติ');
    audit(k1, 'STATUS_CHANGE', 'PAID', 'SENT_TO_KITCHEN', 6, 'SYSTEM', 'ส่งเข้าครัวร้อนและบาร์');

    const k2 = mkOrder({ no: 'A115', minsAgo: 5, kiosk: 'KIOSK-02', status: 'PREPARING', method: 'CASH',
        cashierId: 'U-3',
        items: [['P-SK4', 'STD', 1, SUKI('SOUP', 'NONE', 'NO', ['MO-NO-MG'])], ['P-SK2', 'STD', 1, SUKI('SOUP', 'GLASS', 'MILD')],
                ['P-DR1', 'ICED', 1, ['MO-S50', 'MO-I-L']]],
        stationStatus: { BAR: 'READY' },
        ts: { paidAt: iso(4), sentAt: iso(4) } });
    pay(k2, cashPay(k2, 4));
    audit(k2, 'PAYMENT_RECEIVED', 'WAITING_CASH', 'PAID', 4, 'U-3', 'รับเงินสด');
    audit(k2, 'STATION_READY', null, null, 2, 'U-4', 'บาร์พร้อมแล้ว — รอครัวร้อน');

    const k3 = mkOrder({ no: 'A116', minsAgo: 11, kiosk: 'KIOSK-01', status: 'PREPARING', method: 'CASH',
        cashierId: 'U-3', items: [['P-AP2', 'STD', 2, []]],
        ts: { paidAt: iso(10), sentAt: iso(10) } });
    pay(k3, cashPay(k3, 10));
    audit(k3, 'PAYMENT_RECEIVED', 'WAITING_CASH', 'PAID', 10, 'U-3', 'รับเงินสด');

    /* ── พร้อมเสิร์ฟ ── */
    const readySpecs = [
        [['P-SK1', 'STD', 1, SUKI('DRY', 'GLASS', 'MID')], ['P-DR2', 'ICED', 1, ICED]],
        [['P-SD3', 'STD', 2, []]],
        [['P-SS2', 'STD', 1, SUKI('SOUP', 'EGG', 'MILD')], ['P-AP3', 'STD', 1, []]],
    ];
    readySpecs.forEach((items, i) => {
        const mins = 15 + i * 2;
        const id = mkOrder({ no: 'A' + (111 + i), minsAgo: mins, kiosk: i % 2 ? 'KIOSK-02' : 'KIOSK-01',
            status: 'READY', method: i % 2 ? 'CASH' : 'QR', cashierId: 'U-3',
            items,
            stationStatus: { BAR: 'READY', KITCHEN: 'READY' },
            itemStatus: 'READY',
            ts: { paidAt: iso(mins - 0.7 - i * 0.4), sentAt: iso(mins - 0.7 - i * 0.4), readyAt: iso(2 + i) } });
        pay(id, i % 2
            ? cashPay(id, mins)
            : { method: 'QR', amount: totalOf(id), ref: 'TX20261130-883' + (10 + i), bank: 'KBANK', txAt: iso(mins), verifiedBy: 'SYSTEM', createdAt: iso(mins) });
        audit(id, 'STATUS_CHANGE', 'PREPARING', 'READY', 2 + i, 'U-4', 'ทุกสถานีพร้อม');
    });

    /* ── เสร็จสิ้นแล้ว (ให้ dashboard/closing มียอดจริง) ── */
    const menuPool = [
        [['P-SK1', 'STD', 1, SUKI('SOUP', 'GLASS', 'MILD')], ['P-DR6', 'STD', 1, []]],
        [['P-SK3', 'STD', 2, SUKI('DRY', 'GLASS', 'MID')]],
        [['P-SS1', 'STD', 1, SUKI('SOUP', 'EGG', 'HOT')], ['P-SD1', 'STD', 1, []]],
        [['P-SS3', 'STD', 1, SUKI('DRY', 'GLASS', 'MILD', ['MO-SZ-L'])], ['P-DR2', 'ICED', 2, ICED]],
        [['P-SK2', 'STD', 1, SUKI('SOUP', 'NONE', 'NO')], ['P-SD3', 'STD', 1, []]],
        [['P-AP1', 'STD', 1, []], ['P-DS2', 'STD', 2, []]],
        [['P-SS4', 'STD', 1, SUKI('SOUP', 'GLASS', 'MID', ['MO-AD-MEAT'])], ['P-DS1', 'STD', 1, []]],
        [['P-SK4', 'STD', 2, SUKI('DRY', 'EGG', 'MILD')], ['P-DR3', 'ICED', 1, ICED]],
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
            stationStatus: { BAR: 'READY', KITCHEN: 'READY', DESSERT: 'READY' },
            itemStatus: 'READY',
            ts: { paidAt: iso(mins - tWait), sentAt: iso(mins - tWait),
                  readyAt: iso(mins - tWait - tPrep), servedAt: iso(mins - tWait - tPrep - tPick) } });
        pay(id, method === 'CASH'
            ? cashPay(id, mins)
            : { method: 'QR', amount: totalOf(id), ref: 'TX20261130-87' + String(100 + i), bank: i % 2 ? 'SCB' : 'KBANK', txAt: iso(mins), verifiedBy: 'SYSTEM', createdAt: iso(mins) });
    }

    /* ── ยกเลิก + คืนเงิน (ให้ closing มีรายการหักจริง) ── */
    const cx = mkOrder({ no: 'A105', minsAgo: 33, kiosk: 'KIOSK-03', status: 'CANCELLED', method: 'CASH',
        items: [['P-DR4', 'ICED', 1, ICED]], cancelReason: 'ลูกค้ายกเลิก — รอนานเกินไป' });
    audit(cx, 'STATUS_CHANGE', 'WAITING_CASH', 'CANCELLED', 30, 'U-3', 'ลูกค้ายกเลิก — รอนานเกินไป');

    const rf = mkOrder({ no: 'A080', minsAgo: 256, kiosk: 'KIOSK-01', status: 'REFUNDED', method: 'QR',
        cashierId: 'U-3', items: [['P-SS2', 'STD', 1, SUKI('SOUP', 'GLASS', 'MILD')]],
        cancelReason: 'ทำผิดแบบ (สั่งแห้ง ได้น้ำ) — คืนเงินเต็มจำนวน',
        ts: { paidAt: iso(255) } });
    pay(rf, { method: 'QR', amount: totalOf(rf), ref: 'TX20261130-87055', bank: 'KBANK', txAt: iso(255), verifiedBy: 'SYSTEM', status: 'REFUNDED', createdAt: iso(255) });
    audit(rf, 'STATUS_CHANGE', 'COMPLETED', 'REFUNDED', 240, 'U-2', 'ทำผิดแบบ (สั่งแห้ง ได้น้ำ) — คืนเงินเต็มจำนวน');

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
            slipMode: 'auto',           // review | auto | off — ดู CF_SLIP_MODES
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
            kioskOfflineWaitSec: 90,        // เน็ตหลุดตอนกดชำระ: รอส่งออเดอร์นานสุดก่อนให้ไปสั่งที่เคาน์เตอร์
        },
        counters: { orderSeq: 120, auditSeq: seqAudit, paymentSeq: seqPay, itemSeq: seqItem },
        users, devices, categories, products,
        modifierGroups, modifierOptions, modifierRules,
        orders, orderItems, payments, shifts, auditLogs,
    };
}


/* ให้เซิร์ฟเวอร์ require() ไปใช้ seed ฐานข้อมูลจริงได้ — เบราว์เซอร์ข้ามบรรทัดนี้ */
if (typeof module === 'object' && module.exports) module.exports = { CF_SEED };
