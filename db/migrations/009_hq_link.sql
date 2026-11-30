-- ══════════════════════════════════════════════════════════════════
-- 009 · ผูกสาขากับคลาวด์ HQ (P6)
-- rf_node ไม่ซิงก์ขึ้น HQ (ไม่มี trigger outbox) — เก็บ token ประจำสาขาที่นี่ได้
-- token คือสิทธิ์ส่งข้อมูลในนามสาขา: ห้าม log ห้ามส่งให้หน้าเว็บ
-- ══════════════════════════════════════════════════════════════════

ALTER TABLE rf_node ADD COLUMN hq_token         text;
ALTER TABLE rf_node ADD COLUMN hq_branch_code   text;
ALTER TABLE rf_node ADD COLUMN hq_paired_at     timestamptz;
ALTER TABLE rf_node ADD COLUMN hq_config_rev    bigint NOT NULL DEFAULT 0;
ALTER TABLE rf_node ADD COLUMN hq_last_push_at  timestamptz;
ALTER TABLE rf_node ADD COLUMN hq_last_pull_at  timestamptz;
ALTER TABLE rf_node ADD COLUMN hq_last_error    text;

-- คิวส่งขึ้น: หยิบแถวที่ยังไม่ส่งตามลำดับ id
CREATE INDEX ix_outbox_unsynced ON outbox (id) WHERE synced_at IS NULL;
