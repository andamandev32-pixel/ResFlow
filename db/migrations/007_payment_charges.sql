-- ══════════════════════════════════════════════════════════════════
-- ResFlow P3 — การเรียกเก็บเงินผ่านผู้ให้บริการ (Beam) + เครื่อง Beam Bolt
--
-- payment_charge = "ความพยายามเก็บเงิน" หนึ่งครั้ง (QR หนึ่งใบ / สั่งยอดไปเครื่อง Bolt หนึ่งครั้ง)
-- บิลหนึ่งใบมีได้หลาย charge (ลูกค้ายกเลิก QR แล้วเปลี่ยนไปแตะบัตร) แต่ payment ที่ PAID มีได้ใบเดียว
-- (uq_pay_paid เดิม) — การจ่ายสำเร็จทุกช่องทางผ่าน settlePaid() ใน routes/orders.js
-- เครื่องสาขาเป็นฝ่ายถามสถานะจาก Beam เอง (payments/poller.js) ไม่รอ webhook เพราะอยู่หลัง NAT ของห้าง
-- ══════════════════════════════════════════════════════════════════

CREATE TABLE payment_charge (
    id               text PRIMARY KEY,                       -- CG-<สาขา>-<สุ่ม>
    branch_id        uuid NOT NULL REFERENCES branch(id),
    order_id         text NOT NULL REFERENCES cf_order(id),
    provider         text NOT NULL CHECK (provider IN ('BEAM','PROMPTPAY_STATIC')),
    channel          text NOT NULL CHECK (channel IN ('QR','TERMINAL')),
    provider_ref     text,                                   -- Beam chargeId / boltIntentId
    amount           numeric(10,2) NOT NULL CHECK (amount > 0),
    status           text NOT NULL DEFAULT 'PENDING'
                     CHECK (status IN ('PENDING','SUCCEEDED','FAILED','EXPIRED','CANCELED')),
    method           text,                                   -- วิธีที่ลูกค้าจ่ายจริง (QR / CARD / EWALLET) เมื่อสำเร็จ
    device_id        text,                                   -- เครื่องที่เริ่มเก็บเงิน (คีออสก์/POS/QR:โต๊ะ)
    idempotency_key  text NOT NULL,
    failure_code     text,
    expires_at       timestamptz NOT NULL,
    last_polled_at   timestamptz,
    created_at       timestamptz NOT NULL DEFAULT now(),
    settled_at       timestamptz
);
CREATE INDEX ix_charge_pending ON payment_charge (branch_id, id) WHERE status = 'PENDING';
CREATE INDEX ix_charge_order ON payment_charge (order_id);
CREATE UNIQUE INDEX uq_charge_ref ON payment_charge (provider, provider_ref) WHERE provider_ref IS NOT NULL;

-- วิธีชำระใหม่: บัตร (เครื่อง Bolt) และ e-wallet
ALTER TABLE payment DROP CONSTRAINT payment_method_check;
ALTER TABLE payment ADD CONSTRAINT payment_method_check CHECK (method IN ('CASH','QR','CARD','EWALLET'));
ALTER TABLE cf_order DROP CONSTRAINT cf_order_payment_method_check;
ALTER TABLE cf_order ADD CONSTRAINT cf_order_payment_method_check
    CHECK (payment_method IN ('CASH','QR','CARD','EWALLET'));
ALTER TABLE payment ADD COLUMN provider text;              -- BEAM / PROMPTPAY_STATIC / null = เงินสด
ALTER TABLE payment ADD COLUMN provider_ref text;          -- Beam chargeId — ใช้ตอนคืนเงิน

-- เครื่อง Beam Bolt ที่ผูกกับคีออสก์/POS ตัวนี้ (ได้จากการจับคู่ด้วยรหัสบนเครื่อง)
ALTER TABLE device ADD COLUMN bolt_connection_id text;

-- ── trigger ซิงก์ ─────────────────────────────────────────────────
ALTER TABLE payment_charge ADD COLUMN row_rev bigint NOT NULL DEFAULT nextval('global_rev');
ALTER TABLE payment_charge ADD COLUMN updated_at timestamptz NOT NULL DEFAULT now();
CREATE TRIGGER rf_rev BEFORE INSERT OR UPDATE ON payment_charge
    FOR EACH ROW EXECUTE FUNCTION rf_bump_rev();
-- last_polled_at เปลี่ยนทุกไม่กี่วินาทีตอนถาม Beam — ไม่ต้องส่งขึ้น HQ
CREATE TRIGGER rf_outbox AFTER INSERT OR UPDATE OR DELETE ON payment_charge
    FOR EACH ROW EXECUTE FUNCTION rf_outbox('id', 'idempotency_key', 'last_polled_at');

-- bolt_connection_id คือสิทธิ์สั่งยอดไปเครื่อง — ห้ามออกนอกร้าน
DROP TRIGGER rf_outbox ON device;
CREATE TRIGGER rf_outbox AFTER INSERT OR UPDATE OR DELETE ON device
    FOR EACH ROW EXECUTE FUNCTION rf_outbox('id', 'pairing_token_hash,pair_code_hash,bolt_connection_id', 'last_seen_at,ip');
