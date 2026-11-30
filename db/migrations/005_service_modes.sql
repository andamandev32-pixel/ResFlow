-- ══════════════════════════════════════════════════════════════════
-- ResFlow P2 — รูปแบบบริการ (จ่ายก่อน / เปิดโต๊ะ) + สั่งได้หลายช่องทาง
--
-- หลักที่ยึด
--   1. ครัวรู้จักแค่ "รอบ" — บิลจ่ายก่อนคือบิลที่มีรอบเดียว (round_no = 1)
--      บิลเปิดโต๊ะมีหลายรอบ แต่ละรอบเข้าครัวทันทีที่สั่ง สถานะครัวแยกจากสถานะบิล
--   2. ทุกช่องทาง (คีออสก์ แท็บเล็ตโต๊ะ QR มือถือ พนักงาน POS) คิดราคาด้วยโค้ดเดียวกัน
--   3. ตารางใหม่ติด trigger rf_rev / rf_outbox แบบเดียวกับ 004 — ซิงก์ขึ้น HQ เอง
-- ══════════════════════════════════════════════════════════════════

-- ── อุปกรณ์: แท็บเล็ตประจำโต๊ะ ─────────────────────────────────────
ALTER TABLE device DROP CONSTRAINT device_kind_check;
ALTER TABLE device ADD CONSTRAINT device_kind_check
    CHECK (kind IN ('KIOSK','CASHIER','KDS','PRINTER','DISPLAY','TABLE'));

-- ── โต๊ะ ──────────────────────────────────────────────────────────
CREATE TABLE dining_table (
    id          text PRIMARY KEY,                    -- T-<สาขา>-<ป้าย>
    branch_id   uuid NOT NULL REFERENCES branch(id),
    zone        text,                                -- ชั้น 1 / ชั้น 2 / ริมกระจก
    label       text NOT NULL,                       -- ป้ายที่ติดบนโต๊ะ เช่น A3
    seats       integer,
    sort        integer NOT NULL DEFAULT 0,
    device_id   text REFERENCES device(id),          -- แท็บเล็ตที่วางบนโต๊ะนี้ (ถ้ามี)
    -- token ใน QR บนโต๊ะ — เปลี่ยนใหม่ทุกครั้งที่ปิดโต๊ะ
    -- QR ที่ลูกค้าถ่ายเก็บไว้จากมื้อก่อนจึงสั่งของเข้าบิลคนอื่นไม่ได้
    qr_token    text,
    active      boolean NOT NULL DEFAULT true,
    created_at  timestamptz NOT NULL DEFAULT now(),
    UNIQUE (branch_id, label)
);
CREATE UNIQUE INDEX uq_table_qr ON dining_table (qr_token) WHERE qr_token IS NOT NULL;

-- ── บิลแบบเปิดโต๊ะ ────────────────────────────────────────────────
ALTER TABLE cf_order ADD COLUMN channel text NOT NULL DEFAULT 'KIOSK'
    CHECK (channel IN ('KIOSK','TABLE_TABLET','TABLE_QR','STAFF','POS'));
ALTER TABLE cf_order ADD COLUMN service_mode text NOT NULL DEFAULT 'PAY_FIRST'
    CHECK (service_mode IN ('PAY_FIRST','OPEN_TABLE'));
ALTER TABLE cf_order ADD COLUMN table_session_id text;     -- ไม่ทำ FK เพราะ session อ้างกลับมาที่บิล
-- ป้ายโต๊ะ (เปิดโต๊ะ) หรือเลขโต๊ะ/เลขป้ายตั้งโต๊ะที่ลูกค้ากรอก (จ่ายก่อน) — snapshot ไว้พิมพ์สลิป
ALTER TABLE cf_order ADD COLUMN table_label text;
ALTER TABLE cf_order ADD COLUMN bill_requested_at timestamptz;

ALTER TABLE cf_order DROP CONSTRAINT cf_order_status_check;
ALTER TABLE cf_order ADD CONSTRAINT cf_order_status_check CHECK (status IN (
    'DRAFT','ORDER_CONFIRMED','WAITING_CASH','WAITING_PAYMENT',
    'PAYMENT_TIMEOUT','PAYMENT_REVIEW','PAYMENT_FAILED','PAID',
    'SENT_TO_KITCHEN','PREPARING','READY','SERVED','COMPLETED',
    'CANCELLED','VOIDED','REFUNDED',
    'OPEN_TAB','BILL_REQUESTED'));
CREATE INDEX ix_order_session ON cf_order (table_session_id) WHERE table_session_id IS NOT NULL;

CREATE TABLE table_session (
    id          text PRIMARY KEY,
    branch_id   uuid NOT NULL REFERENCES branch(id),
    table_id    text NOT NULL REFERENCES dining_table(id),
    order_id    text NOT NULL REFERENCES cf_order(id),
    status      text NOT NULL CHECK (status IN ('OPEN','BILL_REQUESTED','CLOSED')),
    guests      integer,
    opened_by   text REFERENCES app_user(id),
    opened_at   timestamptz NOT NULL DEFAULT now(),
    closed_at   timestamptz
);
-- โต๊ะหนึ่งเปิดได้ทีละบิล
CREATE UNIQUE INDEX uq_session_one_open ON table_session (table_id) WHERE status <> 'CLOSED';

-- ── รอบที่สั่ง ────────────────────────────────────────────────────
CREATE TABLE order_round (
    order_id     text NOT NULL REFERENCES cf_order(id) ON DELETE CASCADE,
    round_no     integer NOT NULL,
    channel      text NOT NULL CHECK (channel IN ('KIOSK','TABLE_TABLET','TABLE_QR','STAFF','POS')),
    device_id    text,
    user_id      text REFERENCES app_user(id),
    -- กดสั่งซ้ำ / retry ตอน Wi-Fi สะดุด ต้องได้รอบเดิม ไม่ใช่รอบใหม่
    client_uuid  uuid NOT NULL,
    subtotal     numeric(10,2) NOT NULL DEFAULT 0,
    created_at   timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (order_id, round_no),
    UNIQUE (order_id, client_uuid)
);

ALTER TABLE order_item ADD COLUMN round_no integer NOT NULL DEFAULT 1;

-- สถานะครัวเป็นราย "รอบ × สถานี"
ALTER TABLE order_station_status ADD COLUMN round_no integer NOT NULL DEFAULT 1;
ALTER TABLE order_station_status DROP CONSTRAINT order_station_status_pkey;
ALTER TABLE order_station_status ADD PRIMARY KEY (order_id, round_no, station);

-- ── trigger ซิงก์ ─────────────────────────────────────────────────
-- กุญแจของ order_station_status เปลี่ยน → ติด trigger ใหม่
DROP TRIGGER rf_outbox ON order_station_status;
CREATE TRIGGER rf_outbox AFTER INSERT OR UPDATE OR DELETE ON order_station_status
    FOR EACH ROW EXECUTE FUNCTION rf_outbox('order_id,round_no,station', '', '');

DO $$
DECLARE
    spec text[];
    specs text[][] := ARRAY[
        -- qr_token ห้ามออกนอกร้าน — ใครได้ไปก็สั่งเข้าบิลโต๊ะได้
        ARRAY['dining_table',  'id',                'qr_token', ''],
        ARRAY['table_session', 'id',                '',         ''],
        ARRAY['order_round',   'order_id,round_no', '',         '']];
BEGIN
    FOREACH spec SLICE 1 IN ARRAY specs LOOP
        EXECUTE format('ALTER TABLE %I ADD COLUMN row_rev bigint NOT NULL DEFAULT nextval(''global_rev'')', spec[1]);
        EXECUTE format('ALTER TABLE %I ADD COLUMN updated_at timestamptz NOT NULL DEFAULT now()', spec[1]);
        EXECUTE format('CREATE TRIGGER rf_rev BEFORE INSERT OR UPDATE ON %I
                        FOR EACH ROW EXECUTE FUNCTION rf_bump_rev()', spec[1]);
        EXECUTE format('CREATE TRIGGER rf_outbox AFTER INSERT OR UPDATE OR DELETE ON %I
                        FOR EACH ROW EXECUTE FUNCTION rf_outbox(%L, %L, %L)',
                       spec[1], spec[2], spec[3], spec[4]);
    END LOOP;
END $$;
