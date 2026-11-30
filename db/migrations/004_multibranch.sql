-- ══════════════════════════════════════════════════════════════════
-- ResFlow P1 — ฐานหลายสาขา (ฝั่งเครื่องแม่ข่ายสาขา)
--
-- หลักที่ยึด (docs/PLAN.md หัวข้อสถาปัตยกรรม)
--   1. ฐานหนึ่งก้อน = สาขาเดียว → rf_node บอกว่าฐานนี้เป็นของสาขาไหน
--      เซิร์ฟเวอร์ที่ชี้ผิดฐานต้องสตาร์ทไม่ขึ้น ไม่ใช่ขายปนสาขาเงียบ ๆ
--   2. ทุกแถวที่ต้องซิงก์มี row_rev (จาก global_rev) + updated_at — trigger เป็นคนตั้ง
--      ไม่พึ่งให้ทุก UPDATE ในโค้ดจำเอง
--   3. outbox ถูกเขียนโดย trigger ในทรานแซกชันเดียวกับข้อมูล
--      ทุกเส้นทางเขียน (ออเดอร์ ชำระเงิน เมนู ค่าตั้ง รอบขาย audit) จึงไม่หลุด
--      ซิงก์ทางเดียว สาขา → HQ · ฝั่ง HQ upsert ตาม (branch, entity, entity_id) เอา row_rev มากกว่า
--   4. เมนูและค่าตั้งมีเจ้าของ (source / layer) — ของที่ HQ เป็นเจ้าของ สาขาแก้ไม่ได้
-- ══════════════════════════════════════════════════════════════════

-- ── 1. ฐานนี้เป็นของสาขาไหน (แถวเดียวเสมอ) ─────────────────────────
CREATE TABLE rf_node (
    one        boolean PRIMARY KEY DEFAULT true CHECK (one),
    branch_id  uuid NOT NULL REFERENCES branch(id),
    hq_url     text,                       -- ตั้งตอนจับคู่กับ HQ (P6)
    set_at     timestamptz NOT NULL DEFAULT now()
);
-- ฐานที่มีสาขาเดียวอยู่แล้ว (ฐานพัฒนา) ผูกให้เลย · ฐานใหม่ seed เป็นคนผูก
INSERT INTO rf_node (branch_id)
SELECT id FROM branch WHERE (SELECT count(*) FROM branch) = 1;

-- ── 2. เจ้าของเมนู ─────────────────────────────────────────────────
-- HQ = มาจากเมนูกลาง (สาขาแก้ไม่ได้ ยกเว้นสถานะ "หมด") · BRANCH = สาขาสร้างเอง
ALTER TABLE category        ADD COLUMN source text NOT NULL DEFAULT 'BRANCH' CHECK (source IN ('HQ','BRANCH'));
ALTER TABLE product         ADD COLUMN source text NOT NULL DEFAULT 'BRANCH' CHECK (source IN ('HQ','BRANCH'));
ALTER TABLE modifier_group  ADD COLUMN source text NOT NULL DEFAULT 'BRANCH' CHECK (source IN ('HQ','BRANCH'));
ALTER TABLE modifier_option ADD COLUMN source text NOT NULL DEFAULT 'BRANCH' CHECK (source IN ('HQ','BRANCH'));
ALTER TABLE modifier_rule   ADD COLUMN source text NOT NULL DEFAULT 'BRANCH' CHECK (source IN ('HQ','BRANCH'));

-- ── 3. ค่าตั้ง 3 ชั้น: HQ → สาขา → เครื่อง ──────────────────────────
-- ชั้น HQ กับชั้นสาขาอยู่ตารางเดียวกัน แยกด้วย layer · ชั้นเครื่องอยู่ device_setting
-- locked ใช้กับแถวชั้น HQ เท่านั้น: ล็อกแล้วสาขาและเครื่องตั้งทับไม่ได้
-- กติกาว่าคีย์ไหนตั้งชั้นไหนได้ อยู่ที่ shared/rf-settings.js
ALTER TABLE app_setting ADD COLUMN layer  text NOT NULL DEFAULT 'BRANCH' CHECK (layer IN ('HQ','BRANCH'));
ALTER TABLE app_setting ADD COLUMN locked boolean NOT NULL DEFAULT false;
ALTER TABLE app_setting ADD CONSTRAINT app_setting_lock_hq_only CHECK (NOT locked OR layer = 'HQ');
ALTER TABLE app_setting DROP CONSTRAINT app_setting_pkey;
ALTER TABLE app_setting ADD PRIMARY KEY (branch_id, key, layer);

CREATE TABLE device_setting (
    device_id   text NOT NULL REFERENCES device(id) ON DELETE CASCADE,
    key         text NOT NULL,
    value       jsonb NOT NULL,
    updated_at  timestamptz NOT NULL DEFAULT now(),
    updated_by  text,
    PRIMARY KEY (device_id, key)
);

-- ── 4. row_rev + updated_at ให้ทุกตารางที่ซิงก์ ──────────────────────
-- ตารางที่ไม่ซิงก์: order_seq print_job session idempotency change_log outbox rf_node
-- (print_job มี bytea ของงานพิมพ์ · session มี token · ที่เหลือเป็นของภายในเครื่อง)
DO $$
DECLARE t text;
BEGIN
    FOREACH t IN ARRAY ARRAY[
        'branch','app_user','device','category','product','product_price',
        'modifier_group','modifier_option','modifier_rule','app_setting','device_setting',
        'shift','cf_order','order_item','order_item_modifier','order_station_status',
        'payment','payment_qr','payment_slip','audit_log']
    LOOP
        EXECUTE format('ALTER TABLE %I ADD COLUMN IF NOT EXISTS row_rev bigint NOT NULL DEFAULT nextval(''global_rev'')', t);
        EXECUTE format('ALTER TABLE %I ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now()', t);
    END LOOP;
END $$;

CREATE FUNCTION rf_bump_rev() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    NEW.row_rev := nextval('global_rev');
    IF TG_OP = 'UPDATE' THEN NEW.updated_at := now(); END IF;
    RETURN NEW;
END $$;

-- ── 5. outbox อัตโนมัติ ──────────────────────────────────────────────
-- อาร์กิวเมนต์ของ trigger:
--   [0] คอลัมน์ที่เป็นกุญแจ คั่นด้วย , (ตารางที่กุญแจหลายคอลัมน์ต่อด้วย :)
--   [1] คอลัมน์ที่ห้ามออกนอกเครื่อง (รหัสผ่าน token) — ตัดออกจาก payload
--   [2] คอลัมน์ที่เปลี่ยนบ่อยแต่ HQ ไม่ต้องรู้ (heartbeat) — ถ้าเปลี่ยนแค่พวกนี้ ไม่เขียน outbox
-- ตารางที่ไม่มี branch_id (ตารางลูก) ใช้สาขาจาก rf_node
-- ไม่มีสาขาให้ผูก = ปฏิเสธการเขียน ดีกว่าขายไปแล้วซิงก์ไม่ได้
CREATE FUNCTION rf_outbox() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    rec     jsonb;
    keys    text[] := string_to_array(TG_ARGV[0], ',');
    secret  text[] := CASE WHEN TG_NARGS > 1 AND TG_ARGV[1] <> '' THEN string_to_array(TG_ARGV[1], ',') ELSE '{}' END;
    noise   text[] := CASE WHEN TG_NARGS > 2 AND TG_ARGV[2] <> '' THEN string_to_array(TG_ARGV[2], ',') ELSE '{}' END;
    parts   text[] := '{}';
    k       text;
    br      uuid;
    rr      bigint;
    body    jsonb;
BEGIN
    IF TG_OP = 'UPDATE' THEN
        IF (to_jsonb(NEW) - noise - 'row_rev' - 'updated_at')
         = (to_jsonb(OLD) - noise - 'row_rev' - 'updated_at') THEN
            RETURN NULL;
        END IF;
    END IF;

    rec := CASE WHEN TG_OP = 'DELETE' THEN to_jsonb(OLD) ELSE to_jsonb(NEW) END;
    FOREACH k IN ARRAY keys LOOP parts := parts || (rec ->> k); END LOOP;

    br := CASE WHEN TG_TABLE_NAME = 'branch' THEN (rec ->> 'id')::uuid
               ELSE COALESCE((rec ->> 'branch_id')::uuid, (SELECT branch_id FROM rf_node)) END;
    IF br IS NULL THEN
        RAISE EXCEPTION 'ฐานนี้ยังไม่ได้ผูกกับสาขา (rf_node ว่าง) — รัน npm run seed หรือสตาร์ทเซิร์ฟเวอร์ก่อน';
    END IF;

    IF TG_OP = 'DELETE' THEN
        body := '{}'::jsonb;
        FOREACH k IN ARRAY keys LOOP body := body || jsonb_build_object(k, rec -> k); END LOOP;
        rr := nextval('global_rev');
    ELSE
        body := rec - secret;
        rr := (rec ->> 'row_rev')::bigint;
    END IF;

    INSERT INTO outbox (branch_id, entity, entity_id, op, payload, row_rev)
    VALUES (br, TG_TABLE_NAME, array_to_string(parts, ':'), lower(TG_OP), body, rr);
    RETURN NULL;
END $$;

-- ติด trigger: [ตาราง, กุญแจ, คอลัมน์ลับ, คอลัมน์ที่เปลี่ยนบ่อย]
DO $$
DECLARE
    spec text[];
    specs text[][] := ARRAY[
        ARRAY['branch',               'id',                 '',                                     ''],
        ARRAY['app_user',             'id',                 'password_hash,pin_hash',               ''],
        ARRAY['device',               'id',                 'pairing_token_hash,pair_code_hash',    'last_seen_at,ip'],
        ARRAY['category',             'id',                 '',                                     ''],
        ARRAY['product',              'id',                 '',                                     ''],
        ARRAY['product_price',        'product_id,serve_type', '',                                  ''],
        ARRAY['modifier_group',       'id',                 '',                                     ''],
        ARRAY['modifier_option',      'id',                 '',                                     ''],
        ARRAY['modifier_rule',        'id',                 '',                                     ''],
        ARRAY['app_setting',          'key,layer',          '',                                     ''],
        ARRAY['device_setting',       'device_id,key',      '',                                     ''],
        ARRAY['shift',                'id',                 '',                                     ''],
        ARRAY['cf_order',             'id',                 '',                                     ''],
        ARRAY['order_item',           'id',                 '',                                     ''],
        ARRAY['order_item_modifier',  'id',                 '',                                     ''],
        ARRAY['order_station_status', 'order_id,station',   '',                                     ''],
        ARRAY['payment',              'id',                 '',                                     ''],
        ARRAY['payment_qr',           'id',                 '',                                     ''],
        ARRAY['payment_slip',         'id',                 'ocr_raw',                              ''],
        ARRAY['audit_log',            'id',                 '',                                     '']];
BEGIN
    FOREACH spec SLICE 1 IN ARRAY specs LOOP
        EXECUTE format('CREATE TRIGGER rf_rev BEFORE INSERT OR UPDATE ON %I
                        FOR EACH ROW EXECUTE FUNCTION rf_bump_rev()', spec[1]);
        EXECUTE format('CREATE TRIGGER rf_outbox AFTER INSERT OR UPDATE OR DELETE ON %I
                        FOR EACH ROW EXECUTE FUNCTION rf_outbox(%L, %L, %L)',
                       spec[1], spec[2], spec[3], spec[4]);
    END LOOP;
END $$;

CREATE INDEX ix_outbox_entity ON outbox (entity, entity_id);
