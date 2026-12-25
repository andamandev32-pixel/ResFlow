#!/usr/bin/env bash
# ══════════════════════════════════════════════════════════════════
# ResFlow — กู้คืนฐานข้อมูล
#
#   ops/restore.sh                     กู้จากไฟล์ล่าสุดใน backup/
#   ops/restore.sh backup/xxx.dump     กู้จากไฟล์ที่ระบุ
#   ops/restore.sh --yes               ไม่ต้องถามยืนยัน (ใช้ในสคริปต์อัตโนมัติ)
#
# ⚠️ คำสั่งนี้แทนข้อมูลปัจจุบันทั้งหมดด้วยไฟล์สำรอง
#    ใช้ตอนเครื่องพัง ย้ายเครื่อง หรือซ้อมกู้เท่านั้น
#
# กู้ลงฐานชั่วคราวก่อน ตรวจผ่านแล้วจึงสลับชื่อ — ไฟล์เสีย/กู้ไม่ครบ ฐานเดิมไม่ถูกแตะ
# ฐานก่อนกู้ถูกเก็บไว้หนึ่งชุดชื่อ <ฐาน>_before_restore
# ══════════════════════════════════════════════════════════════════
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

CONTAINER="${RF_DB_CONTAINER:-resflow-db}"
DB="${PGDATABASE:-resflow}"
USER="${PGUSER:-resflow}"
OUT_DIR="${RF_BACKUP_DIR:-$ROOT/backup}"

FILE=""
ASSUME_YES=0
for arg in "$@"; do
    case "$arg" in
        --yes|-y) ASSUME_YES=1 ;;
        *) FILE="$arg" ;;
    esac
done

if [ -z "$FILE" ]; then
    FILE="$(ls -1t "$OUT_DIR"/resflow-*.dump 2>/dev/null | head -1 || true)"
fi
if [ -z "$FILE" ] || [ ! -f "$FILE" ]; then
    echo "!! ไม่พบไฟล์สำรอง — ระบุไฟล์เอง หรือรัน ops/backup.sh ก่อน" >&2
    exit 1
fi

echo "จะกู้จาก: $FILE"
[ -f "$FILE.counts" ] && { echo "   ไฟล์นี้บันทึกไว้ว่ามี:"; sed 's/^/     /' "$FILE.counts"; }

# รอฐานข้อมูลพร้อม — เครื่องเพิ่งบูตอาจยังไม่ขึ้น
for i in $(seq 1 60); do
    if docker exec "$CONTAINER" pg_isready -U "$USER" -d postgres > /dev/null 2>&1; then break; fi
    [ "$i" = 60 ] && { echo "!! ฐานข้อมูลไม่พร้อมภายใน 60 วินาที" >&2; exit 1; }
    sleep 1
done

if [ "$ASSUME_YES" != 1 ]; then
    echo
    echo "!! ข้อมูลปัจจุบันในฐาน '$DB' จะถูกแทนที่ด้วยไฟล์สำรอง"
    printf "พิมพ์ YES เพื่อยืนยัน: "
    read -r ans
    [ "$ans" = "YES" ] || { echo "ยกเลิก"; exit 1; }
fi

echo "กำลังกู้..."
TMPDB="${DB}_restore_tmp"
KEEP="${DB}_before_restore"
sql() { docker exec -e PGOPTIONS=--client-min-messages=warning "$CONTAINER" psql -U "$USER" -d postgres -v ON_ERROR_STOP=1 -q -c "$1" > /dev/null; }
drop_db() { sql "DROP DATABASE IF EXISTS \"$1\" WITH (FORCE);"; }
fail() {
    echo "!! $1" >&2
    echo "   ฐาน '$DB' ยังเป็นข้อมูลเดิม ไม่ได้ถูกแตะ · ดูรายละเอียดที่ /tmp/cf-restore.log" >&2
    drop_db "$TMPDB" || true
    exit 1
}

drop_db "$TMPDB"
sql "CREATE DATABASE \"$TMPDB\";"
docker exec -i "$CONTAINER" pg_restore -U "$USER" -d "$TMPDB" --no-owner --no-acl --exit-on-error \
    < "$FILE" > /tmp/cf-restore.log 2>&1 || fail "กู้จากไฟล์ไม่สำเร็จ (ไฟล์เสียหรือไม่ครบ)"

AFTER="/tmp/cf-restore-counts"
docker exec "$CONTAINER" psql -U "$USER" -d "$TMPDB" -v ON_ERROR_STOP=1 -t -A -F',' -c "
SELECT 'cf_order', count(*) FROM cf_order
UNION ALL SELECT 'order_item', count(*) FROM order_item
UNION ALL SELECT 'payment', count(*) FROM payment
UNION ALL SELECT 'product', count(*) FROM product
UNION ALL SELECT 'product_price', count(*) FROM product_price
UNION ALL SELECT 'shift', count(*) FROM shift
UNION ALL SELECT 'audit_log', count(*) FROM audit_log
ORDER BY 1;" > "$AFTER" || fail "ไฟล์สำรองมีตารางไม่ครบ"

echo "   กู้แล้วมี:"
sed 's/^/     /' "$AFTER"

if [ -f "$FILE.counts" ]; then
    if diff -q "$FILE.counts" "$AFTER" > /dev/null; then
        echo "   ✓ ตรงกับตอนสำรองทุกตาราง"
    else
        diff "$FILE.counts" "$AFTER" >&2 || true
        fail "จำนวนแถวไม่ตรงกับตอนสำรอง"
    fi
fi

# สลับชื่อ — ปิดรับการเชื่อมต่อก่อน ไม่งั้น API ที่ยังเปิดอยู่ต่อกลับเข้ามาระหว่างเปลี่ยนชื่อ
drop_db "$KEEP"
HAD=$(docker exec "$CONTAINER" psql -U "$USER" -d postgres -t -A -c "SELECT 1 FROM pg_database WHERE datname = '$DB';")
if [ "$HAD" = "1" ]; then
    sql "ALTER DATABASE \"$DB\" ALLOW_CONNECTIONS false;"
    sql "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = '$DB' AND pid <> pg_backend_pid();"
    sql "ALTER DATABASE \"$DB\" RENAME TO \"$KEEP\";" || { sql "ALTER DATABASE \"$DB\" ALLOW_CONNECTIONS true;"; fail "สลับฐานไม่สำเร็จ"; }
fi
if ! sql "ALTER DATABASE \"$TMPDB\" RENAME TO \"$DB\";"; then
    sql "ALTER DATABASE \"$KEEP\" RENAME TO \"$DB\";"
    sql "ALTER DATABASE \"$DB\" ALLOW_CONNECTIONS true;"
    fail "สลับฐานไม่สำเร็จ"
fi
if [ "$HAD" = "1" ]; then
    sql "ALTER DATABASE \"$KEEP\" ALLOW_CONNECTIONS true;"
    echo "   ข้อมูลก่อนกู้เก็บไว้ในฐาน '$KEEP'"
fi

echo
echo "กู้เสร็จแล้ว — สตาร์ท API ใหม่ด้วย: cd api && npm start"
