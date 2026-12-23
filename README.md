# e-İnfak — Çoklu Kurum (Multi-Tenant) STK & Bağış Yönetim Platformu

e-İnfak, dernek ve vakıflar için geliştirilmiş çoklu kiracılı (SaaS) bağış, CRM, saha operasyonu, ön muhasebe, site yapıcı ve mobil yönetim platformudur.

## Mimari & Dizin Yapısı

- **`services/backend`** — FastAPI + SQLAlchemy (async) + PostgreSQL + Redis + Celery + Alembic
- **`apps/web`** — Next.js 15 + React 19 + Tailwind CSS 4 (kurum web siteleri, site yapıcı, STK yönetim paneli, SaaS platform konsolu)
- **`apps/mobile`** — Expo / React Native (iOS & Android yönetici/saha uygulaması, ana ekran widget'ları, QR kumbara, çevrimdışı makbuz kuyruğu, push bildirimleri)
- **`packages/ui`**, **`packages/theme`**, **`packages/api-client`** — Ortak UI, tema ve API istemci paketleri
- **`deploy/docker/`** — Üretim Docker Compose, Nginx/SSL ve dağıtım betikleri

## Hızlı Başlangıç (Geliştirme)

Python 3.12 sanal ortamı, Node 22, Corepack ve Docker Compose kullanın. Proje kökünde aşağıdaki komutları çalıştırın.

~~~bash
cp -n services/backend/.env.example services/backend/.env
make install
make dev
~~~

Yerel web 3000, API 8020 portundadır. Makefile PostgreSQL ve Redis hazır olduğunda geçişleri çalıştırır. Tam Docker kurulumu için ayrıca yerel süreç başlatmadan `docker compose up --build` kullanın. Bu kurulumda web 3000, API 8000 portundadır. Web sunucusu konteyner ağından `http://backend:8000` adresini kullanır.

Mobil geliştirme için `cd apps/mobile && npm ci && npx expo start` çalıştırın.

Test için ayrı bir yerel PostgreSQL rolüne `CREATEDB` izni ve adı `_test` ile biten bir bağlantı veritabanı gerekir. `TEST_DATABASE_URL` örneği `postgresql+asyncpg://einfak_test@localhost:5432/einfak_test`. Pytest her çalışmada yeni bir veritabanı oluşturur. Bağlantı veritabanındaki şemayı değiştirmez.

## Kalite Kontrolleri & Testler

```bash
# Web type-check, lint ve test
pnpm --filter @e-infak/web type-check
pnpm --filter @e-infak/web lint
pnpm --filter @e-infak/web test

# Mobil type-check
cd apps/mobile && npm run type-check

# Backend derleme ve pytest
cd services/backend && python -m compileall -q app tests && pytest -q
```

## Üretim Dağıtımı ve Yedekleme

- Üretim kurulumu için [docs/PRODUCTION_DEPLOYMENT.md](docs/PRODUCTION_DEPLOYMENT.md) ve [docs/SUNUCU_KURULUM.md](docs/SUNUCU_KURULUM.md) belgelerine bakın.
- Otomatik PostgreSQL yedekleme ve geri yükleme doğrulaması için `scripts/backup_verify.sh` betiğini cron ile çalıştırabilirsiniz.
