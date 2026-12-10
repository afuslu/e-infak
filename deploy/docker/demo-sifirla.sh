#!/usr/bin/env bash
# E-İnfak Demo ortamını (demo.e-infak.org) her gece 04:05'te veya manuel çağrıldığında
# temizlenmiş altın yedekten (demo-golden.dump) sıfırlar.
# Canlı e-infak ve e-medrese ortamlarına KESİNLİKLE dokunmaz.

set -euo pipefail

DEMO_DIR="${DEMO_DIR:-/opt/e_infak/demo}"
ENV_FILE="${DEMO_DIR}/.env"
GOLDEN_DUMP="${DEMO_DIR}/demo-golden.dump"
COMPOSE_FILE="${DEMO_DIR}/compose.demo.yml"

if [[ ! -f "${ENV_FILE}" ]] || [[ ! -f "${GOLDEN_DUMP}" ]]; then
    echo "HATA: ${ENV_FILE} veya ${GOLDEN_DUMP} bulunamadı." >&2
    exit 1
fi

set -a
# shellcheck disable=SC1090
source "${ENV_FILE}"
set +a

if [[ "${POSTGRES_DB:-}" != *demo* ]]; then
    echo "EMNİYET KİLİDİ: POSTGRES_DB (${POSTGRES_DB:-}) 'demo' içermiyor!" >&2
    exit 1
fi

echo "[$(date '+%F %T')] E-İnfak demo sıfırlama başlıyor (DB: ${POSTGRES_DB})..."

docker compose -p einfak-demo -f "${COMPOSE_FILE}" --env-file "${ENV_FILE}" stop backend web

docker exec -i einfak-demo-db-1 psql -U "${POSTGRES_USER}" -d postgres -v ON_ERROR_STOP=1 <<SQL
SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = '${POSTGRES_DB}' AND pid <> pg_backend_pid();
DROP DATABASE IF EXISTS "${POSTGRES_DB}";
CREATE DATABASE "${POSTGRES_DB}" OWNER "${POSTGRES_USER}";
SQL

docker exec -i einfak-demo-db-1 pg_restore \
    -U "${POSTGRES_USER}" \
    -d "${POSTGRES_DB}" \
    --no-owner \
    --no-privileges \
    < "${GOLDEN_DUMP}"

docker exec einfak-demo-redis-1 redis-cli FLUSHALL >/dev/null

docker compose -p einfak-demo -f "${COMPOSE_FILE}" --env-file "${ENV_FILE}" start backend web

echo "[$(date '+%F %T')] E-İnfak demo sıfırlama tamamlandı."
