#!/usr/bin/env bash
# PostgreSQL yedekleme ve otomatik geri yükleme (restore) doğrulama betiği.
# Kullanım: DATABASE_URL=postgresql://... ALERT_WEBHOOK_URL=https://... ./scripts/backup_verify.sh
set -euo pipefail
umask 077

BACKUP_DIR="${BACKUP_DIR:-./backups}"
RETENTION_DAYS="${RETENTION_DAYS:-14}"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)_$$"
DUMP_FILE="${BACKUP_DIR}/einfak_${STAMP}.dump"
VERIFY_DB="${VERIFY_DB:-einfak_verify_$(date +%s)_$$_$RANDOM}"

notify_alert() {
  local msg="$1"
  echo "[ALERT] $msg" >&2
  if [[ -n "${ALERT_WEBHOOK_URL:-}" ]]; then
    curl -fsS -X POST -H 'Content-Type: application/json' \
      -d "{\"text\":\"[e-İnfak Backup] ${msg}\"}" \
      "${ALERT_WEBHOOK_URL}" >/dev/null 2>&1 || true
  fi
}

trap 'notify_alert "Yedekleme veya doğrulama başarısız oldu (${STAMP})"' ERR

mkdir -p "${BACKUP_DIR}"
DB_URL="${DATABASE_URL:?DATABASE_URL tanımlı olmalıdır}"
# SQLAlchemy asyncpg URL'sini libpq formatına çevir
PG_URL="${DB_URL/postgresql+asyncpg:\/\//postgresql:\/\/}"

echo "[1/4] pg_dump alınıyor -> ${DUMP_FILE}"
pg_dump --format=custom --no-owner --no-acl "${PG_URL}" --file="${DUMP_FILE}"

if [[ ! -s "${DUMP_FILE}" ]]; then
  notify_alert "Yedek dosyası boş: ${DUMP_FILE}"
  exit 1
fi

echo "[2/4] Arşiv bütünlüğü kontrol ediliyor (pg_restore --list)"
pg_restore --list "${DUMP_FILE}" >/dev/null

if [[ "${VERIFY_RESTORE:-true}" == "true" ]]; then
  [[ "$VERIFY_DB" =~ ^[a-z][a-z0-9_]{0,62}$ ]] || { echo "Geçersiz doğrulama hedefi" >&2; exit 1; }
  base="${PG_URL%%\?*}"
  options="${PG_URL#"$base"}"
  [[ "$base" == postgresql://*/* && "$options" != *dbname=* ]] || { echo "Geçersiz PostgreSQL adresi" >&2; exit 1; }
  target="${base%/*}/${VERIFY_DB}${options}"
  echo "[3/4] Geçici veritabanına geri yükleme testi ($VERIFY_DB)"
  # CREATE must succeed first. PostgreSQL refuses both the source and all existing names.
  psql -X "$PG_URL" -v ON_ERROR_STOP=1 -c "CREATE DATABASE \"$VERIFY_DB\" TEMPLATE template0"
  cleanup() {
    psql -X "$PG_URL" -v ON_ERROR_STOP=1 -c "DROP DATABASE \"$VERIFY_DB\""
  }
  trap cleanup EXIT
  actual="$(psql -X "$target" -v ON_ERROR_STOP=1 -tAc 'SELECT current_database()')"
  [[ "$actual" == "$VERIFY_DB" ]] || { echo "Doğrulama hedefi uyuşmuyor" >&2; exit 1; }
  pg_restore --exit-on-error --no-owner --no-acl --dbname="$target" "$DUMP_FILE"
  TABLE_COUNT="$(psql -X "$target" -v ON_ERROR_STOP=1 -tAc "SELECT count(*) FROM information_schema.tables WHERE table_schema='public';")"
  cleanup
  trap - EXIT
  echo "Doğrulanan tablo sayısı: ${TABLE_COUNT}"
  if [[ "${TABLE_COUNT:-0}" -lt 5 ]]; then
    notify_alert "Geri yükleme doğrulamasında yetersiz tablo: ${TABLE_COUNT}"
    exit 1
  fi
fi

echo "[4/4] ${RETENTION_DAYS} günden eski yedekler temizleniyor"
find "${BACKUP_DIR}" -name 'einfak_*.dump' -type f -mtime +"${RETENTION_DAYS}" -delete

echo "Yedekleme ve doğrulama tamamlandı: ${DUMP_FILE}"
