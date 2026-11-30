-- ══════════════════════════════════════════════════════════════════
-- ResFlow HQ 003 — เหตุการณ์ที่ต้องส่งต่อให้สาขา (Beam webhook)
-- เก็บลงฐานเพราะสาขาอาจออฟไลน์ตอน Beam แจ้งมา — สาขากลับมาแล้วต้องได้รับ
-- สาขาไม่เชื่อเนื้อหา: ได้รับแล้วไปถาม Beam เองว่า charge นั้นจ่ายแล้วจริงไหม
-- branch_id ว่างได้ชั่วคราว (สาขายังไม่ได้ส่ง charge นั้นขึ้นมา) — หาให้อีกครั้งตอนสาขามาถามงาน
-- ══════════════════════════════════════════════════════════════════

CREATE TABLE relay_event (
    id            bigserial PRIMARY KEY,
    branch_id     uuid,
    kind          text NOT NULL CHECK (kind IN ('BEAM')),
    payload       jsonb NOT NULL,
    created_at    timestamptz NOT NULL DEFAULT now(),
    delivered_at  timestamptz,
    attempts      integer NOT NULL DEFAULT 0
);
CREATE INDEX ix_relay_pending ON relay_event (branch_id, id) WHERE delivered_at IS NULL;
