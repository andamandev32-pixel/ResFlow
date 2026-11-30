-- ResFlow — สถานีผลิตของร้านอาหาร
--
-- cafeflow มี BAKERY (ร้านกาแฟ) · ร้านสุกี้ไม่มีเบเกอรี่ แต่มีครัวเย็นที่จัดจานของสด
-- จึงแทน BAKERY ด้วย PREP · ชุดค่าต้องตรงกับ CF_STATION_KEYS ใน shared/cf-consts.js
--
-- ชื่อ constraint เป็นชื่อที่ PostgreSQL ตั้งให้เองจาก 001_initial.sql (<table>_<column>_check)

UPDATE device               SET assigned_station = 'PREP' WHERE assigned_station = 'BAKERY';
UPDATE product              SET station = 'PREP' WHERE station = 'BAKERY';
UPDATE order_item           SET station = 'PREP' WHERE station = 'BAKERY';
UPDATE order_station_status SET station = 'PREP' WHERE station = 'BAKERY';

ALTER TABLE device DROP CONSTRAINT IF EXISTS device_assigned_station_check;
ALTER TABLE device ADD CONSTRAINT device_assigned_station_check
    CHECK (assigned_station IN ('KITCHEN','PREP','BAR','DESSERT'));

ALTER TABLE product DROP CONSTRAINT IF EXISTS product_station_check;
ALTER TABLE product ADD CONSTRAINT product_station_check
    CHECK (station IN ('KITCHEN','PREP','BAR','DESSERT'));

ALTER TABLE order_item DROP CONSTRAINT IF EXISTS order_item_station_check;
ALTER TABLE order_item ADD CONSTRAINT order_item_station_check
    CHECK (station IN ('KITCHEN','PREP','BAR','DESSERT'));

ALTER TABLE order_station_status DROP CONSTRAINT IF EXISTS order_station_status_station_check;
ALTER TABLE order_station_status ADD CONSTRAINT order_station_status_station_check
    CHECK (station IN ('KITCHEN','PREP','BAR','DESSERT'));
