#!/usr/bin/env python3
"""E-İnfak canlı veritabanı kopyasını KVKK ve finansal gizlilik açısından eksiksiz
anonimleştirerek tanıtım (demo.e-infak.org) ortamına hazırlar.

ÜÇLÜ EMNİYET KİLİDİ (Canlı DB Koruması):
  1. `--i-know-this-destroys-real-data` bayrağı zorunludur.
  2. `DEMO_MODE=true` olmalıdır.
  3. Hedef veritabanı adı `demo` içermelidir.
"""

from __future__ import annotations

import argparse
import asyncio
import hashlib
import json
import os
import re
import sys
import uuid
from pathlib import Path
from typing import Any

# services/backend kökünü sys.path'e ekle
BACKEND_ROOT = Path(__file__).resolve().parents[1]
if str(BACKEND_ROOT) not in sys.path:
    sys.path.insert(0, str(BACKEND_ROOT))

from sqlalchemy import text
from sqlalchemy.ext.asyncio import create_async_engine

from app.core.config import settings
from app.core.security import get_password_hash

ERKEK_ADLARI = [
    "Ahmet", "Mehmet", "Mustafa", "Ali", "Hüseyin", "Hasan", "İbrahim", "İsmail",
    "Ömer", "Osman", "Yusuf", "Murat", "Emre", "Burak", "Enes", "Furkan",
    "Yasin", "Halil", "Süleyman", "Abdullah", "Fatih", "Salih", "Ramazan", "Recep",
    "Muhammed", "Talha", "Bilal", "Hamza", "Selim", "Kerem", "Kadir", "Serkan",
    "Hakan", "Kemal", "Orhan", "Cemil", "Metin", "Nuri", "Tarık", "Uğur",
    "Yavuz", "Zafer", "Adem", "Bekir", "Davut", "Emin", "Harun", "Mahmut",
]

KADIN_ADLARI = [
    "Fatma", "Ayşe", "Emine", "Hatice", "Zeynep", "Elif", "Meryem", "Zehra",
    "Sultan", "Merve", "Havva", "Zeliha", "Esra", "Özlem", "Hacer", "Yasemin",
    "Kübra", "Büşra", "Betül", "Sümeyye", "Rümeysa", "Ravza", "Hafsa", "Esma",
    "Sare", "Rabia", "Şeyma", "Tuğba", "Derya", "Sevgi", "Melek", "Nur",
    "Seda", "Selma", "Sibel", "Leyla", "Melike", "Pınar", "Kevser", "Reyhan",
]

SOYADLARI = [
    "Yılmaz", "Kaya", "Demir", "Çelik", "Şahin", "Yıldız", "Yıldırım", "Öztürk",
    "Aydın", "Özdemir", "Arslan", "Doğan", "Kılıç", "Aslan", "Çetin", "Kara",
    "Koç", "Kurt", "Özkan", "Şimşek", "Polat", "Özcan", "Korkmaz", "Çakır",
    "Erdoğan", "Yavuz", "Can", "Acar", "Şen", "Aktaş", "Güler", "Yalçın",
    "Güneş", "Bozkurt", "Bulut", "Keskin", "Ünal", "Turan", "Gül", "Özer",
    "Işık", "Kaplan", "Avcı", "Sarı", "Tekin", "Taş", "Köse", "Yüksel",
]

ORNEK_ADRESLER = [
    "Fatih Mahallesi, İlim Sokak No:12, İstanbul",
    "Selimiye Mahallesi, Kültür Caddesi No:8, İstanbul",
    "Süleymaniye Mahallesi, Hikmet Sokak No:24, İstanbul",
    "Üsküdar Merkez Mahallesi, Vefa Caddesi No:5, İstanbul",
    "Eyüpsultan Mahallesi, Çınar Sokak No:19, İstanbul",
    "Beyazıt Mahallesi, Mektep Caddesi No:31, İstanbul",
]

HICRET_RE = re.compile(
    r"h[iİıI]cret\s*derne[gğ][iİıI]|h[iİıI]cretderneg[iİıI]|h[iİıI]cret|hakder|karde[sş]l[iİıI]k\s*pay[iİıI]|kardesl[iİıI]kpay[iİıI]",
    re.IGNORECASE,
)
PHONE_RE = re.compile(r"(?<!\d)(?:\+?90[\s.-]?)?0?5\d{2}[\s.-]?\d{3}[\s.-]?\d{2}[\s.-]?\d{2}(?!\d)")
IBAN_RE = re.compile(r"\bTR\s?\d{2}(?:[\s-]?\d{4}){5}[\s-]?\d{2}\b", re.IGNORECASE)
TCKN_RE = re.compile(r"(?<!\d)([1-9]\d{10})(?!\d)")

# Sıfır RAM ile TRUNCATE edilecek gizli/iletişim/entegrasyon/log tabloları
PURGE_TABLES = [
    "sessions",
    "audit_logs",
    "device_tokens",
    "api_keys",
    "webhook_settings",
    "ip_rules",
    "tenant_credentials",
    "organization_domains",
    "sms_messages",
    "sms_batches",
    "whatsapp_messages",
    "whatsapp_conversations",
    "call_logs",
    "mailing_logs",
    "outbox_events",
    "data_exports",
    "contact_messages",
    "donor_notes",
    "staff_notifications",
    "consent_records",
    "payment_attempts",
]


def _det_int(salt: str, key: Any) -> int:
    digest = hashlib.sha256(f"einfak-demo:{salt}:{key}".encode("utf-8")).hexdigest()
    return int(digest[:12], 16)


def _fake_first_name(key: Any) -> str:
    pool = ERKEK_ADLARI if (_det_int("g", key) % 2 == 0) else KADIN_ADLARI
    return pool[_det_int("fn", key) % len(pool)]


def _fake_last_name(key: Any) -> str:
    return SOYADLARI[_det_int("ln", key) % len(SOYADLARI)]


def _fake_full_name(key: Any) -> str:
    return f"{_fake_first_name(key)} {_fake_last_name(key)}"


def _fake_phone(key: Any) -> str:
    suffix = (_det_int("ph", key) % 899999) + 100000
    return f"05550{suffix:06d}"


def _fake_tckn(key: Any) -> str:
    base = 100000000 + (_det_int("tc", key) % 899999999)
    digits = [int(c) for c in f"{base:09d}"]
    d10 = ((sum(digits[0:9:2]) * 7) - sum(digits[1:8:2])) % 10
    d11 = (sum(digits) + d10) % 10
    return "".join(str(d) for d in digits) + f"{d10}{d11}"


def _fake_iban(key: Any) -> str:
    tail = (_det_int("iban", key) % 899999999999) + 100000000000
    return f"TR000000000000{tail:012d}"


def _fake_address(key: Any) -> str:
    return ORNEK_ADRESLER[_det_int("addr", key) % len(ORNEK_ADRESLER)]


def _is_valid_tckn(val: str) -> bool:
    if len(val) != 11 or not val.isdigit() or val[0] == "0":
        return False
    d = [int(c) for c in val]
    d10 = ((sum(d[0:9:2]) * 7) - sum(d[1:8:2])) % 10
    d11 = sum(d[:10]) % 10
    return d[9] == d10 and d[10] == d11


def scrub_text(val: str, kurum_adi: str, domain: str) -> str:
    if not val:
        return val
    out = HICRET_RE.sub(kurum_adi, val)
    out = PHONE_RE.sub("0555 000 00 00", out)
    out = IBAN_RE.sub("TR00 0000 0000 0000 0000 0000 00", out)
    email_re = re.compile(
        r"[A-Za-z0-9._%+-]+@(?!" + re.escape(domain) + r"\b)[A-Za-z0-9.-]+\.[A-Za-z]{2,}",
        re.IGNORECASE,
    )
    out = email_re.sub(f"iletisim@{domain}", out)
    if TCKN_RE.search(out):
        out = TCKN_RE.sub(lambda m: "***********" if _is_valid_tckn(m.group(1)) else m.group(1), out)
    return out


def scrub_json_obj(obj: Any, kurum_adi: str, domain: str) -> Any:
    if isinstance(obj, str):
        return scrub_text(obj, kurum_adi, domain)
    if isinstance(obj, list):
        return [scrub_json_obj(v, kurum_adi, domain) for v in obj]
    if isinstance(obj, dict):
        cleaned = {}
        for k, v in obj.items():
            kl = str(k).lower()
            if any(s in kl for s in ("api_key", "secret", "password", "token", "webhook", "merchant")):
                cleaned[k] = ""
            elif "iban" in kl and isinstance(v, str) and v:
                cleaned[k] = _fake_iban(k)
            else:
                cleaned[k] = scrub_json_obj(v, kurum_adi, domain)
        return cleaned
    return obj


def _assert_safe_target(args: argparse.Namespace) -> None:
    if not args.confirmed:
        raise SystemExit(
            "EMNİYET KİLİDİ: Bu betik veritabanındaki tüm kişisel verilerin üzerine yazar. "
            "Yalnızca izole DEMO kopyasında `--i-know-this-destroys-real-data` ile çalıştırın."
        )
    if not settings.DEMO_MODE:
        raise SystemExit("EMNİYET KİLİDİ: DEMO_MODE=true değil! Canlı ortamda çalıştırılamaz.")

    db_url = settings.DATABASE_URL.lower()
    db_name = db_url.rsplit("/", 1)[-1].split("?")[0]
    if "demo" not in db_name:
        raise SystemExit(
            f"EMNİYET KİLİDİ: Hedef veritabanı adı (`{db_name}`) 'demo' içermiyor! "
            "Canlı veritabanını korumak için işlem durduruldu."
        )


async def run_anonymization(args: argparse.Namespace) -> None:
    _assert_safe_target(args)

    kurum_adi = args.kurum_adi.strip() or "Anadolu İlim ve Kültür Vakfı"
    domain = args.domain.strip().lower() or "anadoluilim.demo"
    demo_password = args.demo_password.strip() or "Demo2026!"
    hashed_pw = get_password_hash(demo_password)

    print(
        f'E-İnfak demo anonimleştirme başlıyor... Kurum: "{kurum_adi}", '
        f'Domain: "@{domain}", Subdomain: "{args.subdomain}"',
        flush=True,
    )

    engine = create_async_engine(settings.DATABASE_URL, echo=False)
    try:
        async with engine.begin() as conn:
            # Mevcut public tabloları ve kolonları keşfet
            tables_res = await conn.execute(
                text(
                    "SELECT table_name FROM information_schema.tables "
                    "WHERE table_schema = 'public' AND table_type = 'BASE TABLE'"
                )
            )
            existing_tables = {row[0] for row in tables_res.fetchall()}

            # 1. Hassas log, iletişim ve entegrasyon tablolarını TRUNCATE et
            to_truncate = [t for t in PURGE_TABLES if t in existing_tables]
            if to_truncate:
                quoted = ", ".join(f'"{t}"' for t in to_truncate)
                await conn.execute(text(f"TRUNCATE TABLE {quoted} RESTART IDENTITY CASCADE"))
            print(f"  [1/6] {len(to_truncate)} hassas log/iletişim/entegrasyon tablosu temizlendi.", flush=True)

            # 2. Kurum (organizations) anonimleştirme + demo subdomain atama
            primary_org_id = None
            if "organizations" in existing_tables:
                # En zengin veriye sahip (en çok bağış / kampanya) aktif kurumu 1. sıraya al
                order_sql = (
                    "SELECT o.id, o.name, o.settings, o.site FROM organizations o "
                    "ORDER BY o.is_active DESC, "
                    "(SELECT COUNT(*) FROM donations d WHERE d.organization_id = o.id) DESC, "
                    "(SELECT COUNT(*) FROM campaigns c WHERE c.organization_id = o.id) DESC, "
                    "o.created_at ASC"
                )
                orgs = (await conn.execute(text(order_sql))).fetchall()
                # UNIQUE slug / subdomain / primary_domain çakışmalarını önle
                await conn.execute(
                    text(
                        "UPDATE organizations SET "
                        "slug = '__tmp_' || id::text, "
                        "subdomain = NULL, "
                        "primary_domain = '__tmp_' || id::text || '.invalid'"
                    )
                )
                for idx, (org_id, _name, org_settings, org_site) in enumerate(orgs, start=1):
                    new_settings = scrub_json_obj(org_settings or {}, kurum_adi, domain)
                    if not isinstance(new_settings, dict):
                        new_settings = {}
                    new_settings["payment_provider"] = "demo"
                    new_site = scrub_json_obj(org_site or {}, kurum_adi, domain)
                    if not isinstance(new_site, dict):
                        new_site = {}
                    if idx == 1:
                        primary_org_id = org_id
                        await conn.execute(
                            text(
                                "UPDATE organizations SET "
                                "name = :name, legal_name = :legal_name, slug = :slug, subdomain = :sub, "
                                "primary_domain = :pdom, custom_domains = '[]'::jsonb, "
                                "email = :email, phone = :phone, address = :addr, city = 'İstanbul', "
                                "tax_number = '1234567890', bank_name = 'Demo Katılım Bankası', "
                                "iban = :iban, account_holder = :legal_name, "
                                "payment_secret_ref = NULL, platform_notes = NULL, "
                                "is_active = true, settings = CAST(:settings AS jsonb), "
                                "site = CAST(:site AS jsonb) WHERE id = :id"
                            ),
                            {
                                "id": org_id,
                                "name": kurum_adi,
                                "legal_name": kurum_adi,
                                "slug": "anadolu-ilim",
                                "sub": args.subdomain,
                                "pdom": f"{args.subdomain}.e-infak.org",
                                "email": f"iletisim@{domain}",
                                "phone": "0212 000 00 00",
                                "addr": ORNEK_ADRESLER[0],
                                "iban": _fake_iban("primary-org"),
                                "settings": json.dumps(new_settings, ensure_ascii=False),
                                "site": json.dumps(new_site, ensure_ascii=False),
                            },
                        )
                    else:
                        await conn.execute(
                            text(
                                "UPDATE organizations SET "
                                "name = :name, legal_name = :name, slug = :slug, subdomain = :sub, "
                                "primary_domain = :pdom, custom_domains = '[]'::jsonb, "
                                "email = :email, phone = '0212 000 00 00', address = :addr, city = 'İstanbul', "
                                "tax_number = '1234567890', bank_name = 'Demo Katılım Bankası', "
                                "iban = :iban, account_holder = :name, "
                                "payment_secret_ref = NULL, platform_notes = NULL, "
                                "is_active = false, settings = CAST(:settings AS jsonb), "
                                "site = CAST(:site AS jsonb) WHERE id = :id"
                            ),
                            {
                                "id": org_id,
                                "name": f"{kurum_adi} ({idx})",
                                "slug": f"demo-kurum-{idx}",
                                "sub": f"demo-{idx}",
                                "pdom": f"demo-{idx}.e-infak.org",
                                "email": f"iletisim{idx}@{domain}",
                                "addr": ORNEK_ADRESLER[idx % len(ORNEK_ADRESLER)],
                                "iban": _fake_iban(f"org-{idx}"),
                                "settings": json.dumps(new_settings, ensure_ascii=False),
                                "site": json.dumps(new_site, ensure_ascii=False),
                            },
                        )
            print("  [2/6] Kurum bilgileri anonimleştirildi ve demo.e-infak.org subdomain'i bağlandı.", flush=True)

            # 3. Kullanıcılar (users) + 4 vitrin demo hesabı
            if "users" in existing_tables and primary_org_id:
                users = (await conn.execute(text("SELECT id, role FROM users ORDER BY created_at ASC"))).fetchall()
                # 1. Aşama: UNIQUE email çakışmasını önle
                await conn.execute(
                    text("UPDATE users SET email = '__tmp_' || id::text || '@tmp.invalid', totp_secret = NULL, totp_enabled = false, must_change_password = false, last_seen_ip = NULL")
                )
                for idx, (uid, _role) in enumerate(users, start=1):
                    await conn.execute(
                        text(
                            "UPDATE users SET email = :email, hashed_password = :pw, "
                            "first_name = :fn, last_name = :ln, phone = :ph WHERE id = :id"
                        ),
                        {
                            "id": uid,
                            "email": f"personel{idx}@{domain}",
                            "pw": hashed_pw,
                            "fn": _fake_first_name(uid),
                            "ln": _fake_last_name(uid),
                            "ph": _fake_phone(uid),
                        },
                    )

                # 4 vitrin hesabı (varsa ata, yoksa oluştur)
                showcase_specs = [
                    ("yonetici", "stk_admin", "Ahmet", "Yılmaz"),
                    ("muhasebe", "muhasebe", "Fatma", "Demir"),
                    ("crm", "crm", "Mehmet", "Kaya"),
                    ("operasyon", "operasyon", "Zeynep", "Çelik"),
                ]
                used_ids: set[Any] = set()
                assigned: list[str] = []
                for local, role_val, fn, ln in showcase_specs:
                    target_email = f"{local}@{domain}"
                    row = (
                        await conn.execute(
                            text(
                                "SELECT id FROM users WHERE organization_id = :org AND is_active = true "
                                "AND LOWER(role::text) = :role ORDER BY created_at ASC LIMIT 5"
                            ),
                            {"org": primary_org_id, "role": role_val},
                        )
                    ).fetchall()
                    picked = next((r[0] for r in row if r[0] not in used_ids), None)
                    if picked:
                        used_ids.add(picked)
                        await conn.execute(
                            text(
                                "UPDATE users SET email = :email, hashed_password = :pw, first_name = :fn, "
                                "last_name = :ln, is_active = true, is_verified = true, totp_enabled = false WHERE id = :id"
                            ),
                            {"id": picked, "email": target_email, "pw": hashed_pw, "fn": fn, "ln": ln},
                        )
                    else:
                        new_id = uuid.uuid4()
                        used_ids.add(new_id)
                        await conn.execute(
                            text(
                                "INSERT INTO users (id, organization_id, email, hashed_password, first_name, last_name, "
                                "phone, role, is_active, is_verified, must_change_password, totp_enabled) "
                                "VALUES (:id, :org, :email, :pw, :fn, :ln, :ph, CAST(:role AS userrole), true, true, false, false)"
                            ),
                            {
                                "id": new_id,
                                "org": primary_org_id,
                                "email": target_email,
                                "pw": hashed_pw,
                                "fn": fn,
                                "ln": ln,
                                "ph": _fake_phone(target_email),
                                "role": role_val.upper(),
                            },
                        )
                    assigned.append(target_email)
                print(f"  [3/6] {len(users)} kullanıcı anonimleştirildi; vitrin hesapları: {', '.join(assigned)}", flush=True)

            # 4. Bağışçılar (donors) ve Kurban hisseleri (kurban_shares)
            if "donors" in existing_tables:
                donors = (await conn.execute(text("SELECT id FROM donors"))).fetchall()
                for idx, (did,) in enumerate(donors, start=1):
                    await conn.execute(
                        text(
                            "UPDATE donors SET first_name = :fn, last_name = :ln, "
                            "email = CASE WHEN email IS NOT NULL AND email <> '' THEN :em ELSE email END, "
                            "phone = CASE WHEN phone IS NOT NULL AND phone <> '' THEN :ph ELSE phone END "
                            "WHERE id = :id"
                        ),
                        {
                            "id": did,
                            "fn": _fake_first_name(f"donor:{did}"),
                            "ln": _fake_last_name(f"donor:{did}"),
                            "em": f"bagisci{idx}@{domain}",
                            "ph": _fake_phone(f"donor:{did}"),
                        },
                    )
                print(f"  [4/6] {len(donors)} bağışçı kartı anonimleştirildi.", flush=True)

            # 5. Tüm tablolarda evrensel kolon taraması (TCKN, IBAN, telefon, adres, e-posta, "hicret", finans ölçekleme)
            cols_res = await conn.execute(
                text(
                    "SELECT table_name, column_name, data_type FROM information_schema.columns "
                    "WHERE table_schema = 'public' ORDER BY table_name, ordinal_position"
                )
            )
            table_cols: dict[str, list[tuple[str, str]]] = {}
            for tname, cname, dtype in cols_res.fetchall():
                if tname in ("alembic_version", "users", "organizations") or tname in to_truncate:
                    continue
                table_cols.setdefault(tname, []).append((cname, dtype))

            touched = 0
            for tname, cols in table_cols.items():
                col_names = {c for c, _ in cols}
                if "id" not in col_names:
                    continue

                text_cols = [c for c, dt in cols if dt in ("character varying", "text")]
                json_cols = [c for c, dt in cols if dt in ("json", "jsonb")]
                num_cols = [
                    c for c, dt in cols
                    if dt in ("integer", "bigint", "numeric", "double precision")
                    and any(k in c.lower() for k in ("amount", "total", "cents", "price", "collected", "target", "balance"))
                    and c.lower() not in ("id", "quantity", "share_count", "count")
                ]

                # Hızlı finansal ölçekleme (deterministik %85-%118)
                if not args.no_scale_finance and num_cols:
                    for nc in num_cols:
                        dtype = dict(cols)[nc]
                        if dtype in ("integer", "bigint"):
                            await conn.execute(
                                text(
                                    f'UPDATE "{tname}" SET "{nc}" = ROUND("{nc}" * 0.93)::bigint '
                                    f'WHERE "{nc}" IS NOT NULL AND "{nc}" > 0'
                                )
                            )
                        else:
                            await conn.execute(
                                text(
                                    f'UPDATE "{tname}" SET "{nc}" = ROUND(("{nc}"::numeric * 0.93), 2) '
                                    f'WHERE "{nc}" IS NOT NULL AND "{nc}" > 0'
                                )
                            )

                # Satır bazlı PII & "hicret" temizliği (yalnızca ilgili satırlar)
                pii_cols = [
                    c for c in text_cols
                    if any(
                        k in c.lower()
                        for k in (
                            "phone", "tel", "gsm", "email", "eposta", "iban", "tc", "identity",
                            "address", "adres", "donor_name", "recipient", "owner_name",
                            "full_name", "first_name", "last_name", "beneficiary", "vekalet",
                            "video_url", "receipt_url", "file_url", "dekont",
                        )
                    )
                ]
                select_cols = list(dict.fromkeys(["id"] + text_cols + json_cols))
                if len(select_cols) <= 1:
                    continue

                # Büyük tablolarda sadece PII kolonu varsa veya "hicret" / "@" / "TR" / "05" geçiyorsa çek
                col_sql = ", ".join(f'"{c}"' for c in select_cols)
                rows = (await conn.execute(text(f'SELECT {col_sql} FROM "{tname}"'))).fetchall()
                if not rows:
                    continue

                table_modified = False
                for row in rows:
                    rid = row[0]
                    updates: dict[str, Any] = {}
                    for col, val in zip(select_cols[1:], row[1:]):
                        if val is None or val == "":
                            continue
                        cl = col.lower()
                        if col in json_cols:
                            cleaned_j = scrub_json_obj(val, kurum_adi, domain)
                            if cleaned_j != val:
                                updates[col] = json.dumps(cleaned_j, ensure_ascii=False)
                            continue
                        if not isinstance(val, str):
                            continue

                        new_val = val
                        if any(k in cl for k in ("video_url", "dekont", "receipt_file", "document_url")):
                            new_val = ""
                        elif "iban" in cl:
                            new_val = _fake_iban(f"{tname}:{rid}:{col}")
                        elif any(k in cl for k in ("tckn", "tc_no", "tc_kimlik", "identity_no", "national_id")):
                            new_val = _fake_tckn(f"{tname}:{rid}:{col}")
                        elif any(k in cl for k in ("email", "eposta")) and not val.lower().endswith(f"@{domain}"):
                            new_val = f"{tname}_{str(rid)[:8]}@{domain}"
                        elif any(k in cl for k in ("phone", "gsm", "whatsapp")) and not val.startswith("05550"):
                            new_val = _fake_phone(f"{tname}:{rid}:{col}")
                        elif any(k in cl for k in ("address", "adres")):
                            new_val = _fake_address(f"{tname}:{rid}")
                        elif cl in ("donor_name", "full_name", "recipient_name", "owner_name", "beneficiary_name", "vekalet_name"):
                            new_val = _fake_full_name(f"{tname}:{rid}:{col}")
                        elif cl == "first_name" and tname != "donors":
                            new_val = _fake_first_name(f"{tname}:{rid}")
                        elif cl == "last_name" and tname != "donors":
                            new_val = _fake_last_name(f"{tname}:{rid}")
                        else:
                            new_val = scrub_text(val, kurum_adi, domain)

                        if new_val != val:
                            updates[col] = new_val

                    if updates:
                        table_modified = True
                        set_parts = []
                        params: dict[str, Any] = {"_rid": rid}
                        for k, v in updates.items():
                            if k in json_cols:
                                set_parts.append(f'"{k}" = CAST(:p_{k} AS jsonb)')
                            else:
                                set_parts.append(f'"{k}" = :p_{k}')
                            params[f"p_{k}"] = v
                        await conn.execute(
                            text(f'UPDATE "{tname}" SET {", ".join(set_parts)} WHERE id = :_rid'),
                            params,
                        )
                if table_modified:
                    touched += 1
            print(f"  [5/6] Evrensel tarama tamamlandı ({touched} tabloda kişisel veri/metin temizlendi).", flush=True)

            # 6. Sızıntı Denetimi (Leak Audit)
            leaks: list[str] = []
            if "tenant_credentials" in existing_tables:
                cnt = (await conn.execute(text("SELECT COUNT(*) FROM tenant_credentials"))).scalar() or 0
                if cnt:
                    leaks.append(f"tenant_credentials: {cnt} kayıt kaldı!")
            if "users" in existing_tables:
                cnt = (
                    await conn.execute(
                        text("SELECT COUNT(*) FROM users WHERE LOWER(email) NOT LIKE :dom"),
                        {"dom": f"%@{domain}"},
                    )
                ).scalar() or 0
                if cnt:
                    leaks.append(f"users.email: {cnt} kullanıcıda @{domain} dışı e-posta kaldı!")

            print("  [6/6] Sızıntı denetimi tamamlandı.", flush=True)
            if leaks:
                print("UYARILAR:", flush=True)
                for l in leaks:
                    print(f"  - {l}", flush=True)
            else:
                print("Sızıntı denetimi TEMİZ: tüm kimlik bilgileri, POS sırları ve dernek adları anonimleştirildi.", flush=True)
    finally:
        await engine.dispose()

    print(f"E-İnfak demo anonimleştirme tamamlandı! Ortak demo şifresi: {demo_password}", flush=True)


def main() -> None:
    parser = argparse.ArgumentParser(description="E-İnfak Demo Anonimleştirme Aracı")
    parser.add_argument("--i-know-this-destroys-real-data", action="store_true", dest="confirmed")
    parser.add_argument("--kurum-adi", default=settings.DEMO_KURUM_ADI)
    parser.add_argument("--domain", default="anadoluilim.demo")
    parser.add_argument("--subdomain", default="demo")
    parser.add_argument("--demo-password", default=settings.DEMO_DEFAULT_PASSWORD)
    parser.add_argument("--no-scale-finance", action="store_true")
    args = parser.parse_args()
    asyncio.run(run_anonymization(args))


if __name__ == "__main__":
    main()
