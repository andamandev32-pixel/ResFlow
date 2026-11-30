-- ══════════════════════════════════════════════════════════════════
-- ResFlow HQ 002 — เมนูกลาง + ค่าตั้งกลาง (HQ เป็นเจ้าของ ส่งลงสาขาอย่างเดียว)
--
-- สาขาดึงภาพเต็มของตัวเองเมื่อ config_state.rev เปลี่ยน (เมนูทั้งเครือหลักร้อยแถว เล็กพอ ไม่ต้องทำ delta)
-- ทุกตารางในไฟล์นี้มี trigger ระดับคำสั่งเพิ่ม rev — แก้อะไรก็ตามสาขาจะรู้ในรอบถัดไป
-- คอลัมน์ตรงกับตารางของสาขา (ยกเว้น branch_id / source / row_rev / sold_out ซึ่งเป็นของสาขา)
-- ══════════════════════════════════════════════════════════════════

CREATE TABLE config_state (
    one  boolean PRIMARY KEY DEFAULT true CHECK (one),
    rev  bigint NOT NULL DEFAULT 1
);
INSERT INTO config_state DEFAULT VALUES;

CREATE FUNCTION hq_config_bump() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    UPDATE config_state SET rev = rev + 1;
    RETURN NULL;
END $$;

CREATE TABLE hq_category (
    id          text PRIMARY KEY,
    name_th     text NOT NULL,
    name_en     text,
    sort        integer NOT NULL DEFAULT 0,
    active      boolean NOT NULL DEFAULT true,
    updated_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE hq_product (
    id           text PRIMARY KEY,
    category_id  text NOT NULL REFERENCES hq_category(id),
    group_th     text,
    name_th      text NOT NULL,
    name_en      text,
    image_url    text,
    art_key      text,
    station      text NOT NULL,
    active       boolean NOT NULL DEFAULT true,
    recommended  boolean NOT NULL DEFAULT false,
    avail_from   time,
    avail_to     time,
    sort         integer NOT NULL DEFAULT 0,
    updated_at   timestamptz NOT NULL DEFAULT now()
);

-- ราคากลาง · ราคาพิเศษรายสาขา (ไม่มี = ใช้ราคากลาง) · สินค้าที่ไม่ขายในบางสาขา
CREATE TABLE hq_price (
    product_id  text NOT NULL REFERENCES hq_product(id) ON DELETE CASCADE,
    serve_type  text NOT NULL,
    price       numeric(10,2) NOT NULL CHECK (price >= 0),
    PRIMARY KEY (product_id, serve_type)
);
CREATE TABLE hq_branch_price (
    hq_branch_id  uuid NOT NULL REFERENCES hq_branch(id) ON DELETE CASCADE,
    product_id    text NOT NULL REFERENCES hq_product(id) ON DELETE CASCADE,
    serve_type    text NOT NULL,
    price         numeric(10,2) NOT NULL CHECK (price >= 0),
    PRIMARY KEY (hq_branch_id, product_id, serve_type)
);
CREATE TABLE hq_product_exclude (
    hq_branch_id  uuid NOT NULL REFERENCES hq_branch(id) ON DELETE CASCADE,
    product_id    text NOT NULL REFERENCES hq_product(id) ON DELETE CASCADE,
    PRIMARY KEY (hq_branch_id, product_id)
);

CREATE TABLE hq_modifier_group (
    id          text PRIMARY KEY,
    name_th     text NOT NULL,
    name_en     text,
    type        text NOT NULL CHECK (type IN ('SINGLE', 'MULTI')),
    required    boolean NOT NULL DEFAULT false,
    sort        integer NOT NULL DEFAULT 0,
    active      boolean NOT NULL DEFAULT true
);
CREATE TABLE hq_modifier_option (
    id           text PRIMARY KEY,
    group_id     text NOT NULL REFERENCES hq_modifier_group(id) ON DELETE CASCADE,
    name_th      text NOT NULL,
    name_en      text,
    short_label  text,
    price_delta  numeric(10,2) NOT NULL DEFAULT 0,
    is_default   boolean NOT NULL DEFAULT false,
    sort         integer NOT NULL DEFAULT 0,
    active       boolean NOT NULL DEFAULT true
);
CREATE TABLE hq_modifier_rule (
    id           text PRIMARY KEY,
    group_id     text NOT NULL REFERENCES hq_modifier_group(id) ON DELETE CASCADE,
    serve_type   text,
    category_id  text,
    sort         integer NOT NULL DEFAULT 0
);

-- ค่าตั้งชั้น HQ: hq_branch_id NULL = ทุกสาขา · ระบุ = เฉพาะสาขานั้น (ทับค่าทุกสาขา)
-- locked = สาขา/เครื่องตั้งทับไม่ได้ · คีย์และกติกาตรวจอยู่ที่ shared/rf-settings.js
CREATE TABLE hq_setting (
    id            bigserial PRIMARY KEY,
    hq_branch_id  uuid REFERENCES hq_branch(id) ON DELETE CASCADE,
    key           text NOT NULL,
    value         jsonb NOT NULL,
    locked        boolean NOT NULL DEFAULT false,
    updated_at    timestamptz NOT NULL DEFAULT now(),
    updated_by    text
);
CREATE UNIQUE INDEX uq_hq_setting_all ON hq_setting (key) WHERE hq_branch_id IS NULL;
CREATE UNIQUE INDEX uq_hq_setting_branch ON hq_setting (hq_branch_id, key) WHERE hq_branch_id IS NOT NULL;

DO $$
DECLARE t text;
BEGIN
    FOREACH t IN ARRAY ARRAY['hq_category','hq_product','hq_price','hq_branch_price','hq_product_exclude',
                             'hq_modifier_group','hq_modifier_option','hq_modifier_rule','hq_setting']
    LOOP
        EXECUTE format('CREATE TRIGGER hq_config_bump AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON %I
                        FOR EACH STATEMENT EXECUTE FUNCTION hq_config_bump()', t);
    END LOOP;
END $$;
