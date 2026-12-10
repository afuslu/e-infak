#!/usr/bin/env bash
# İzole E-İnfak Demo Ortamı (demo.e-infak.org) Kurulum & Anonimleştirme Betiği.
#
# Kullanım:
#   sudo bash deploy/docker/demo-kur.sh [--build] [--with-nginx]
#
# Canlı e-infak veritabanından SALT-OKUNUR pg_dump alır, izole einfak_demo
# veritabanına yükler, KVKK + Sanal POS temizliği ile anonimleştirir, altın
# yedek alır ve her gece 04:05 otomatik sıfırlama zamanlayıcısını kurar.

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/../.." && pwd)"
DEMO_DIR="${DEMO_DIR:-/opt/e_infak/demo}"
DEMO_DOMAIN="${DEMO_DOMAIN:-demo.e-infak.org}"
DEMO_KURUM_ADI="${DEMO_KURUM_ADI:-Anadolu İlim ve Kültür Vakfı}"
DEMO_EMAIL_DOMAIN="${DEMO_EMAIL_DOMAIN:-anadoluilim.demo}"
DEMO_DEFAULT_PASSWORD="${DEMO_DEFAULT_PASSWORD:-Demo2026!}"
DO_BUILD=0
DO_NGINX=0

for arg in "$@"; do
    case "${arg}" in
        --build) DO_BUILD=1 ;;
        --with-nginx) DO_NGINX=1 ;;
        *)
            echo "Bilinmeyen parametre: ${arg} (Kullanım: $0 [--build] [--with-nginx])" >&2
            exit 1
            ;;
    esac
done

mkdir -p "${DEMO_DIR}"
cp "${SCRIPT_DIR}/compose.demo.yml" "${DEMO_DIR}/compose.demo.yml"
cp "${SCRIPT_DIR}/demo-sifirla.sh" "${DEMO_DIR}/demo-sifirla.sh"
chmod +x "${DEMO_DIR}/demo-sifirla.sh"

if [[ "${DO_BUILD}" -eq 1 ]]; then
    DEMO_TAG="demo-$(date +%Y%m%d%H%M%S)"
    echo "[0/6] İzole e-infak demo Docker imajları derleniyor (${DEMO_TAG})..."
    docker build --cpus=2 -m 4g -f "${SCRIPT_DIR}/backend.Dockerfile" -t "einfak-backend:${DEMO_TAG}" "${REPO_ROOT}"
    docker build --cpus=2 -m 4g -f "${SCRIPT_DIR}/web.Dockerfile" -t "einfak-web:${DEMO_TAG}" "${REPO_ROOT}"
fi

if [[ -z "${DEMO_TAG:-}" ]]; then
    DEMO_TAG="$(docker images --format '{{.Tag}}' einfak-backend | grep -v '<none>' | head -n 1 || true)"
fi
if [[ -z "${DEMO_TAG}" ]]; then
    echo "HATA: einfak-backend imajı bulunamadı. --build bayrağı ile çalıştırın." >&2
    exit 1
fi

ENV_FILE="${DEMO_DIR}/.env"
if [[ ! -f "${ENV_FILE}" ]]; then
    PG_PASS="$(openssl rand -hex 24)"
    SECRET_KEY="$(openssl rand -hex 36)"
    PROXY_SECRET="$(openssl rand -hex 32)"
    # Geçerli 32-byte urlsafe-base64 Fernet anahtarı
    FERNET_KEY="$(openssl rand -base64 32 | tr '+/' '-_')"
    cat > "${ENV_FILE}" <<EOF
DEMO_MODE=true
DEMO_TAG=${DEMO_TAG}
DEMO_API_PORT=8096
DEMO_WEB_PORT=3096
DEMO_KURUM_ADI="${DEMO_KURUM_ADI}"
DEMO_DEFAULT_PASSWORD="${DEMO_DEFAULT_PASSWORD}"
DEMO_RESET_SAATI=04:05

ENVIRONMENT=production
DEBUG=false
SECRET_KEY=${SECRET_KEY}
TENANT_PROXY_SECRET=${PROXY_SECRET}
CREDENTIALS_ENCRYPTION_KEY=${FERNET_KEY}
BACKEND_CORS_ORIGINS=["https://${DEMO_DOMAIN}"]
PUBLIC_WEB_URL=https://${DEMO_DOMAIN}
PAYMENT_CALLBACK_BASE_URL=https://${DEMO_DOMAIN}
PLATFORM_BASE_DOMAIN=e-infak.org
PAYMENTS_LIVE_ENABLED=false

POSTGRES_DB=einfak_demo
POSTGRES_USER=einfak_demo_user
POSTGRES_PASSWORD=${PG_PASS}
EOF
    chmod 600 "${ENV_FILE}"
    echo "Yeni e-infak demo .env oluşturuldu: ${ENV_FILE}"
else
    sed -i.bak "s/^DEMO_TAG=.*/DEMO_TAG=${DEMO_TAG}/" "${ENV_FILE}"
    rm -f "${ENV_FILE}.bak"
fi

set -a
# shellcheck disable=SC1090
source "${ENV_FILE}"
set +a

echo "[1/6] E-İnfak Demo DB ve Redis başlatılıyor..."
docker compose -p einfak-demo -f "${DEMO_DIR}/compose.demo.yml" --env-file "${ENV_FILE}" up -d db redis

echo "[2/6] Demo DB hazır olması bekleniyor..."
for _ in $(seq 1 30); do
    if docker exec einfak-demo-db-1 pg_isready -U "${POSTGRES_USER}" -d "${POSTGRES_DB}" >/dev/null 2>&1; then
        break
    fi
    sleep 2
done

echo "[3/6] Canlı e-infak veritabanından SALT-OKUNUR kopya alınıyor..."
RAW_DUMP="${DEMO_DIR}/.tmp-live-einfak.dump"
trap 'rm -f "${RAW_DUMP}"' EXIT
docker exec einfak-db-1 pg_dump -U einfak -d einfak \
    --format=custom --no-owner --no-privileges > "${RAW_DUMP}"

echo "[4/6] Kopya izole einfak_demo veritabanına yükleniyor..."
docker compose -p einfak-demo -f "${DEMO_DIR}/compose.demo.yml" --env-file "${ENV_FILE}" stop backend web || true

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
    < "${RAW_DUMP}" || true

rm -f "${RAW_DUMP}"

echo "[5/6] Migration ve KVKK + Sanal POS anonimleştirmesi çalıştırılıyor..."
docker compose -p einfak-demo -f "${DEMO_DIR}/compose.demo.yml" --env-file "${ENV_FILE}" run --rm backend \
    alembic upgrade head || true

docker compose -p einfak-demo -f "${DEMO_DIR}/compose.demo.yml" --env-file "${ENV_FILE}" run --rm \
    -v "${REPO_ROOT}/services/backend/scripts/anonymize_for_demo.py:/app/scripts/anonymize_for_demo.py:ro" \
    backend \
    python /app/scripts/anonymize_for_demo.py \
        --i-know-this-destroys-real-data \
        --kurum-adi "${DEMO_KURUM_ADI}" \
        --domain "${DEMO_EMAIL_DOMAIN}" \
        --subdomain demo \
        --demo-password "${DEMO_DEFAULT_PASSWORD}"

echo "[6/6] Altın yedek (demo-golden.dump) alınıyor ve demo yayına açılıyor..."
docker exec einfak-demo-db-1 pg_dump -U "${POSTGRES_USER}" -d "${POSTGRES_DB}" \
    --format=custom --no-owner --no-privileges > "${DEMO_DIR}/demo-golden.dump"
chmod 600 "${DEMO_DIR}/demo-golden.dump"

docker compose -p einfak-demo -f "${DEMO_DIR}/compose.demo.yml" --env-file "${ENV_FILE}" up -d

if command -v systemctl >/dev/null 2>&1; then
    cat > /etc/systemd/system/e-infak-demo-sifirla.service <<EOF
[Unit]
Description=E-Infak Demo Veritabanini Altin Yedekten Sifirla
After=docker.service

[Service]
Type=oneshot
ExecStart=${DEMO_DIR}/demo-sifirla.sh
EOF

    cat > /etc/systemd/system/e-infak-demo-sifirla.timer <<EOF
[Unit]
Description=Her gece 04:05 E-Infak Demo Sifirlama Zamanlayicisi

[Timer]
OnCalendar=*-*-* 04:05:00
Persistent=true

[Install]
WantedBy=timers.target
EOF

    systemctl daemon-reload
    systemctl enable --now e-infak-demo-sifirla.timer
    echo "Gece 04:05 otomatik sıfırlama zamanlayıcısı (e-infak-demo-sifirla.timer) etkinleştirildi."
fi

if [[ "${DO_NGINX}" -eq 1 ]]; then
    NGINX_AVAIL="/etc/nginx/sites-available/demo.e-infak.conf"
    NGINX_ENABLED="/etc/nginx/sites-enabled/demo.e-infak.conf"
    if [[ ! -f "/etc/letsencrypt/live/${DEMO_DOMAIN}/fullchain.pem" ]]; then
        echo "Geçici HTTP Nginx bloğu ile SSL sertifikası alınıyor (${DEMO_DOMAIN})..."
        mkdir -p /var/www/certbot
        cat > "${NGINX_AVAIL}" <<NGINX_HTTP
server {
    listen 80;
    listen [::]:80;
    server_name ${DEMO_DOMAIN};

    location /.well-known/acme-challenge/ {
        root /var/www/certbot;
    }

    location / {
        return 200 'einfak-demo-ssl-init';
        add_header Content-Type text/plain;
    }
}
NGINX_HTTP
        ln -sf "${NGINX_AVAIL}" "${NGINX_ENABLED}"
        nginx -t && systemctl reload nginx
        certbot certonly --webroot -w /var/www/certbot -d "${DEMO_DOMAIN}" \
            --non-interactive --agree-tos --register-unsafely-without-email
    fi
    cp "${REPO_ROOT}/deploy/nginx/demo.e-infak.conf" "${NGINX_AVAIL}"
    ln -sf "${NGINX_AVAIL}" "${NGINX_ENABLED}"
    nginx -t && systemctl reload nginx
    echo "Nginx + SSL (${DEMO_DOMAIN}) etkinleştirildi."
fi

echo "TAMAMLANDI: E-İnfak Demo ortamı API=127.0.0.1:${DEMO_API_PORT}, WEB=127.0.0.1:${DEMO_WEB_PORT} üzerinde çalışıyor."
