-- ══════════════════════════════════════════════════════════════════
-- ResFlow HQ 001 — ผู้ใช้ส่วนกลาง · ทะเบียนสาขา · กระจกข้อมูลจากสาขา
--
-- หลัก
--   1. ไม่มี FK ไปยังข้อมูลของสาขา (TODO C1) — ข้อมูลมาไม่เป็นลำดับ ลูกอาจมาก่อนแม่
--   2. mirror เก็บแถวล่าสุดของทุกตารางที่สาขาซิงก์ขึ้นมา ตามกุญแจ (สาขา, ตาราง, id)
--      รับเฉพาะ row_rev ที่ใหม่กว่า — ส่งซ้ำ/ส่งสลับลำดับก็ได้ผลเดียวกัน
--   3. สาขาเป็นเจ้าของข้อมูลการขาย HQ อ่านอย่างเดียว ไม่เคยแก้แถวใน mirror
-- ══════════════════════════════════════════════════════════════════

CREATE TABLE hq_user (
    id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    username       text NOT NULL UNIQUE,
    password_hash  text NOT NULL,
    name           text NOT NULL,
    role           text NOT NULL DEFAULT 'ADMIN' CHECK (role IN ('OWNER', 'ADMIN', 'VIEWER')),
    active         boolean NOT NULL DEFAULT true,
    created_at     timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE hq_session (
    token_hash   text PRIMARY KEY,                 -- sha256 ของ token ใน cookie — ฐานรั่วก็สวมสิทธิ์ไม่ได้
    user_id      uuid NOT NULL REFERENCES hq_user(id) ON DELETE CASCADE,
    expires_at   timestamptz NOT NULL,
    created_at   timestamptz NOT NULL DEFAULT now()
);

-- ── ทะเบียนสาขา ──────────────────────────────────────────────────
-- สร้างที่หน้า HQ ก่อน (code + ชื่อ) แล้วสาขาจับคู่ด้วยรหัสครั้งเดียว
-- branch_id = uuid ของสาขาในฐานของสาขาเอง (ผูกตอนจับคู่) — ใช้เป็นกุญแจของ mirror
CREATE TABLE hq_branch (
    id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    code             text NOT NULL UNIQUE CHECK (code ~ '^[A-Z0-9_]{2,16}$'),
    name             text NOT NULL,
    branch_id        uuid UNIQUE,
    token_hash       text UNIQUE,
    pair_code_hash   text,
    pair_expires_at  timestamptz,
    paired_at        timestamptz,
    last_seen_at     timestamptz,
    last_push_at     timestamptz,
    last_pull_at     timestamptz,
    outbox_pending   integer,
    agent_version    text,
    active           boolean NOT NULL DEFAULT true,
    created_at       timestamptz NOT NULL DEFAULT now()
);

-- ── กระจกข้อมูล ──────────────────────────────────────────────────
CREATE TABLE mirror (
    branch_id    uuid NOT NULL,
    entity       text NOT NULL,
    entity_id    text NOT NULL,
    row_rev      bigint NOT NULL,
    op           text NOT NULL CHECK (op IN ('insert', 'update', 'delete')),
    deleted      boolean NOT NULL DEFAULT false,
    payload      jsonb NOT NULL,
    received_at  timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (branch_id, entity, entity_id)
);
CREATE INDEX ix_mirror_entity ON mirror (entity, branch_id);
-- รายงาน: บิลตามวันขาย · รายการตามบิล · การชำระตามบิล · หาสาขาจากเลข charge ของ Beam
CREATE INDEX ix_mirror_order_date ON mirror (branch_id, (payload ->> 'business_date')) WHERE entity = 'cf_order';
CREATE INDEX ix_mirror_item_order ON mirror ((payload ->> 'order_id')) WHERE entity = 'order_item';
CREATE INDEX ix_mirror_pay_order ON mirror ((payload ->> 'order_id')) WHERE entity = 'payment';
CREATE INDEX ix_mirror_charge_ref ON mirror ((payload ->> 'provider_ref')) WHERE entity = 'payment_charge';

-- ชุดที่รับแล้ว — สาขาส่งชุดเดิมซ้ำ (เน็ตหลุดตอนรอคำตอบ) ได้คำตอบเดิม ไม่ upsert ซ้ำ
CREATE TABLE ingest_batch (
    branch_id        uuid NOT NULL,
    idempotency_key  text NOT NULL,
    rows             integer NOT NULL,
    received_at      timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (branch_id, idempotency_key)
);
