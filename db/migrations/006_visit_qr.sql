-- ══════════════════════════════════════════════════════════════════
-- ResFlow — ใบ QR ประจำการเข้าร้านแต่ละครั้ง
--
-- เดิม (005) token ของ QR อยู่ที่โต๊ะ แล้วหมุนใหม่ทุกครั้งที่ปิดโต๊ะ
-- ผู้ใช้ต้องการให้ QR "แจกครั้งต่อครั้งที่ลูกค้าเข้าร้าน เพื่อใช้ปิดบิล"
-- → token เป็นของ table_session (การเข้าร้านหนึ่งครั้ง = บิลหนึ่งใบ)
--   ใช้ได้จนปิดบิล ปิดแล้วใช้ไม่ได้ · ไม่ผูกกับโต๊ะ ย้ายโต๊ะแล้วใบเดิมยังใช้ได้
-- ══════════════════════════════════════════════════════════════════

ALTER TABLE table_session ADD COLUMN qr_token text;

-- โต๊ะที่เปิดอยู่ตอนอัปเกรด: ย้าย token ที่ลูกค้าถือใบอยู่มาไว้ที่ session ใบเดิมยังใช้ได้
UPDATE table_session s SET qr_token = t.qr_token
  FROM dining_table t
 WHERE t.id = s.table_id AND s.status <> 'CLOSED' AND t.qr_token IS NOT NULL;

CREATE UNIQUE INDEX uq_session_qr ON table_session (qr_token) WHERE qr_token IS NOT NULL;

DROP INDEX IF EXISTS uq_table_qr;
ALTER TABLE dining_table DROP COLUMN qr_token;

-- qr_token ห้ามออกนอกร้าน — ใครได้ไปก็สั่งเข้าบิลและดูบิลของลูกค้าได้
DROP TRIGGER rf_outbox ON table_session;
CREATE TRIGGER rf_outbox AFTER INSERT OR UPDATE OR DELETE ON table_session
    FOR EACH ROW EXECUTE FUNCTION rf_outbox('id', 'qr_token', '');

-- งานพิมพ์ชนิดใหม่: ใบ QR ที่แจกลูกค้าตอนเปิดโต๊ะ
ALTER TABLE print_job DROP CONSTRAINT print_job_doc_type_check;
ALTER TABLE print_job ADD CONSTRAINT print_job_doc_type_check
    CHECK (doc_type IN ('KITCHEN_SLIP','RECEIPT','PAYMENT_TICKET','CLOSING','VISIT_QR'));
