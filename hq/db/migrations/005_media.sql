-- รูปสินค้าที่อัปโหลดที่ HQ · เก็บในฐาน (สำรองไปกับฐาน ไม่ต้องมีดิสก์ถาวรบนคลาวด์) · รูปถูกย่อที่เบราว์เซอร์แล้ว
-- name = sha256 ของเนื้อ 32 ตัว + นามสกุล → สาขาดาวน์โหลดไปเก็บที่ /media/products/<name> และตรวจความครบจากชื่อ
CREATE TABLE hq_media (
    name        text PRIMARY KEY,
    data        bytea NOT NULL,
    created_at  timestamptz NOT NULL DEFAULT now()
);
