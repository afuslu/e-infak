#!/usr/bin/env python3
"""Publish modern photo-hero + story-rings + floating quick-donate mobile app designs
for Hicret Derneği (medrese + aid) and Kardeşlik Payı (humanitarian aid).

Usage:
    docker exec -i einfak-backend-1 python - < scripts/publish_mobile_designs.py
"""
from __future__ import annotations

import asyncio
import sys
from datetime import datetime, timezone

sys.path.insert(0, "/app")

from sqlalchemy import select  # noqa: E402

import app.models  # noqa: E402,F401
from app.core.db import AsyncSessionLocal  # noqa: E402
from app.models.mobile_app import MobileApp, MobileAppRevision  # noqa: E402
from app.models.organization import Organization  # noqa: E402
from app.services.app_design import default_design, validate_design  # noqa: E402


def _hicret_design() -> dict:
    base = default_design()
    base["theme"] = {
        "primary": "#0E7A5F",
        "accent": "#B47B1E",
        "background": "#FBFAF6",
        "surface": "#FFFFFF",
        "text": "#162923",
        "radius": "large",
        "text_size": "normal",
    }
    base["header"] = {
        "style": "light",
        "logo_url": "/images/hicret/logo.png",
        "title": "Hicret Derneği",
        "show_menu": True,
        "show_profile": True,
        "tab_style": "raised",
    }
    base["pages"][0]["blocks"] = [
        {
            "id": "hc-stories-1",
            "type": "stories",
            "props": {
                "space": "small",
                "items": [
                    {"image_url": "/images/hicret/hicret-hero.png", "label": "71 Evler", "badge": "KÜLLİYE", "action": {"type": "screen", "target": "iletisim"}},
                    {"image_url": "/images/hicret/h-hafizlik.png", "label": "Hafızlık", "badge": "YENİ", "action": {"type": "screen", "target": "bagis-yap"}},
                    {"image_url": "/images/hicret/h-sibyan.png", "label": "Sıbyan", "action": {"type": "screen", "target": "bagis-yap"}},
                    {"image_url": "/images/hicret/h-arapca.png", "label": "Arapça", "action": {"type": "screen", "target": "bagis-yap"}},
                    {"image_url": "/images/hicret/h-kurban.png", "label": "Kurban", "badge": "ACİL", "action": {"type": "screen", "target": "bagis-yap"}},
                    {"image_url": "/images/hicret/h-su.png", "label": "Su Kuyusu", "action": {"type": "screen", "target": "bagis-yap"}},
                    {"image_url": "/images/hicret/h-yetim.png", "label": "Yetim", "action": {"type": "screen", "target": "bagis-yap"}},
                ],
            },
        },
        {
            "id": "hc-hero-1",
            "type": "hero",
            "props": {
                "look": "image",
                "space": "none",
                "badge": "1995'TEN BERİ · ESKİŞEHİR",
                "title": "İlimle Yetişen Nesiller, Gönüllere Uzanan İyilik",
                "text": "Hafızlık, Sıbyan, İbtida ve Arapça eğitim halkalarımıza; kurban, su kuyusu ve yetim yardımlarımıza ortak olun.",
                "image_url": "/images/hicret/hicret-hero.png",
                "primary_label": "Bağış Yap",
                "primary_action": {"type": "screen", "target": "bagis-yap"},
                "secondary_label": "IBAN Bilgileri",
                "secondary_action": {"type": "screen", "target": "iban"},
            },
        },
        {
            "id": "hc-qdonate-1",
            "type": "quick_donate",
            "props": {
                "look": "floating",
                "space": "small",
                "title": "Tek Dokunuşla Hızlı Bağış",
                "text": "Talebelerimizin iaşesi ve hayır çalışmalarımız için tutar seçin.",
                "amounts": [{"amount": 250}, {"amount": 500}, {"amount": 1000}, {"amount": 2500}],
                "button_label": "Hemen Sepete Ekle",
            },
        },
        {
            "id": "hc-poster-1",
            "type": "campaign_carousel",
            "props": {
                "title": "EĞİTİM & YARDIM PROJELERİMİZ",
                "look": "poster",
                "limit": 8,
            },
        },
        {
            "id": "hc-qcat-1",
            "type": "quick_categories",
            "props": {
                "title": "HIZLI BAĞIŞ KATEGORİLERİ",
                "look": "grid",
            },
        },
        {
            "id": "hc-clist-1",
            "type": "campaign_list",
            "props": {
                "title": "TÜM BAĞIŞ KAMPANYALARI",
                "look": "compact",
                "show_filter": True,
                "limit": 12,
            },
        },
        {
            "id": "hc-tools-1",
            "type": "tool_cards",
            "props": {
                "items": [
                    {"icon": "calculator", "title": "Zekât Hesapla", "text": "Nisap ve zekât tutarınızı hesaplayın", "color": "primary", "action": {"type": "screen", "target": "zekat"}},
                    {"icon": "landmark", "title": "IBAN / Havale", "text": "Dernek banka hesap numaraları", "color": "accent", "action": {"type": "screen", "target": "iban"}},
                ],
            },
        },
        {
            "id": "hc-news-1",
            "type": "news_list",
            "props": {
                "title": "DUYURULAR & FAALİYETLER",
                "limit": 4,
            },
        },
    ]
    return validate_design(base)


def _kardeslik_design() -> dict:
    base = default_design()
    base["theme"] = {
        "primary": "#C2181B",
        "accent": "#E2423C",
        "background": "#F6F7F9",
        "surface": "#FFFFFF",
        "text": "#343F52",
        "radius": "large",
        "text_size": "normal",
    }
    base["header"] = {
        "style": "light",
        "logo_url": "/images/kardeslik/logo.png",
        "title": "Kardeşlik Payı",
        "show_menu": True,
        "show_profile": True,
        "tab_style": "raised",
    }
    base["pages"][0]["blocks"] = [
        {
            "id": "kp-stories-1",
            "type": "stories",
            "props": {
                "space": "small",
                "items": [
                    {"image_url": "/images/kardeslik/kp-gida.png", "label": "Kumanya", "badge": "ACİL", "action": {"type": "screen", "target": "bagis-yap"}},
                    {"image_url": "/images/kardeslik/kp-news1.png", "label": "Aşevi", "action": {"type": "screen", "target": "bagis-yap"}},
                    {"image_url": "/images/kardeslik/su-kuyusu.jpg", "label": "Su Kuyusu", "badge": "YENİ", "action": {"type": "screen", "target": "bagis-yap"}},
                    {"image_url": "/images/kardeslik/yetim-sponsorlugu.jpg", "label": "Yetim", "action": {"type": "screen", "target": "bagis-yap"}},
                    {"image_url": "/images/kardeslik/kurban-bagisi.jpg", "label": "Kurban", "action": {"type": "screen", "target": "bagis-yap"}},
                    {"image_url": "/images/kardeslik/kp-fatura.png", "label": "Fatura", "action": {"type": "screen", "target": "bagis-yap"}},
                    {"image_url": "/images/kardeslik/kp-slide-3.png", "label": "Acil Yardım", "action": {"type": "screen", "target": "bagis-yap"}},
                ],
            },
        },
        {
            "id": "kp-hero-1",
            "type": "hero",
            "props": {
                "look": "image",
                "space": "none",
                "badge": "KOMŞUDAN BAŞLAYAN İYİLİK",
                "title": "Bu Topraklarda Kimse Yalnız Kalmasın",
                "text": "Gıda kolisi, aşevi, su kuyusu, yetim sponsorluğu, kurban ve zekât emanetlerinizi güvenle ulaştırın.",
                "image_url": "/images/kardeslik/kp-hero.png",
                "primary_label": "Kardeşlik Payı Ver",
                "primary_action": {"type": "screen", "target": "bagis-yap"},
                "secondary_label": "IBAN Bilgileri",
                "secondary_action": {"type": "screen", "target": "iban"},
            },
        },
        {
            "id": "kp-qdonate-1",
            "type": "quick_donate",
            "props": {
                "look": "floating",
                "space": "small",
                "title": "Hızlı Yardım Bağışı",
                "text": "İhtiyaç sahibi ailelere anında destek olmak için tutar seçin.",
                "amounts": [{"amount": 250}, {"amount": 500}, {"amount": 1000}, {"amount": 2500}],
                "button_label": "Hemen Sepete Ekle",
            },
        },
        {
            "id": "kp-poster-1",
            "type": "campaign_carousel",
            "props": {
                "title": "ÖNE ÇIKAN YARDIM KAMPANYALARI",
                "look": "poster",
                "limit": 8,
            },
        },
        {
            "id": "kp-qcat-1",
            "type": "quick_categories",
            "props": {
                "title": "YARDIM ALANLARIMIZ",
                "look": "grid",
            },
        },
        {
            "id": "kp-clist-1",
            "type": "campaign_list",
            "props": {
                "title": "TÜM YARDIM KAMPANYALARI",
                "look": "compact",
                "show_filter": True,
                "limit": 12,
            },
        },
        {
            "id": "kp-tools-1",
            "type": "tool_cards",
            "props": {
                "items": [
                    {"icon": "calculator", "title": "Zekât Hesapla", "text": "Zekât ve fitre tutarınızı hesaplayın", "color": "primary", "action": {"type": "screen", "target": "zekat"}},
                    {"icon": "landmark", "title": "IBAN / Havale", "text": "Dernek banka hesap numaraları", "color": "accent", "action": {"type": "screen", "target": "iban"}},
                ],
            },
        },
        {
            "id": "kp-news-1",
            "type": "news_list",
            "props": {
                "title": "SAHADAN HABERLER",
                "limit": 4,
            },
        },
    ]
    return validate_design(base)


def _hakder_design() -> dict:
    base = default_design()
    base["theme"] = {
        "primary": "#00533C",
        "accent": "#C8922B",
        "background": "#F6F8F7",
        "surface": "#FFFFFF",
        "text": "#0F172A",
        "radius": "large",
        "text_size": "normal",
    }
    base["header"] = {
        "style": "light",
        "title": "HAKDER",
        "show_menu": True,
        "show_profile": True,
        "tab_style": "raised",
    }
    base["pages"][0]["blocks"] = [
        {
            "id": "hk-stories-1",
            "type": "stories",
            "props": {
                "space": "small",
                "items": [
                    {"image_url": "/images/hakder/hakder-slide-1.webp", "label": "Gazze", "badge": "ACİL", "action": {"type": "screen", "target": "bagis-yap"}},
                    {"image_url": "/images/hakder/hakder-slide-2.webp", "label": "Kurban", "action": {"type": "screen", "target": "bagis-yap"}},
                    {"image_url": "/images/hakder/hakder-slide-3.webp", "label": "Su Kuyusu", "badge": "YENİ", "action": {"type": "screen", "target": "bagis-yap"}},
                    {"image_url": "/images/hakder/hakder-slide-4.webp", "label": "Yetim", "action": {"type": "screen", "target": "bagis-yap"}},
                    {"image_url": "/images/hakder/hakder-slide-5.webp", "label": "Gıda", "action": {"type": "screen", "target": "bagis-yap"}},
                    {"image_url": "/images/hakder/hakder-slide-6.webp", "label": "Eğitim", "action": {"type": "screen", "target": "bagis-yap"}},
                    {"image_url": "/images/hakder/hakder-slide-7.webp", "label": "Zekât", "action": {"type": "screen", "target": "zekat"}},
                ],
            },
        },
        {
            "id": "hk-hero-1",
            "type": "hero",
            "props": {
                "look": "image",
                "space": "none",
                "badge": "HAYIRA AÇILAN KAPI DERNEĞİ",
                "title": "Bir Kapı Aç, Bir Hayat Değiştir",
                "text": "Kurban, su kuyusu, Gazze, eğitim ve acil yardım bağışlarınızı güvenle uygulama içinden ulaştırabilirsiniz.",
                "image_url": "/images/hakder/hakder-slide-8.webp",
                "primary_label": "Bağış Yap",
                "primary_action": {"type": "screen", "target": "bagis-yap"},
                "secondary_label": "IBAN Bilgileri",
                "secondary_action": {"type": "screen", "target": "iban"},
            },
        },
        {
            "id": "hk-qdonate-1",
            "type": "quick_donate",
            "props": {
                "look": "floating",
                "space": "small",
                "title": "Tek Dokunuşla Hızlı Bağış",
                "text": "Acil insani yardım çalışmalarımız için hemen tutar seçin.",
                "amounts": [{"amount": 250}, {"amount": 500}, {"amount": 1000}, {"amount": 2500}],
                "button_label": "Hemen Sepete Ekle",
            },
        },
        {
            "id": "hk-qcat-1",
            "type": "quick_categories",
            "props": {
                "title": "BAĞIŞ KATEGORİLERİ",
                "look": "grid",
            },
        },
        {
            "id": "hk-poster-1",
            "type": "campaign_carousel",
            "props": {
                "title": "ÖNE ÇIKAN KAMPANYALAR",
                "look": "poster",
                "limit": 8,
            },
        },
        {
            "id": "hk-clist-1",
            "type": "campaign_list",
            "props": {
                "title": "KATEGORİYE GÖRE BAĞIŞLAR",
                "look": "compact",
                "show_filter": True,
                "limit": 12,
            },
        },
        {
            "id": "hk-tools-1",
            "type": "tool_cards",
            "props": {
                "items": [
                    {"icon": "calculator", "title": "Zekât Hesapla", "text": "Nisap ve zekât tutarınızı hesaplayın", "color": "primary", "action": {"type": "screen", "target": "zekat"}},
                    {"icon": "landmark", "title": "IBAN / Havale", "text": "Dernek banka hesap numaraları", "color": "accent", "action": {"type": "screen", "target": "iban"}},
                ],
            },
        },
        {
            "id": "hk-news-1",
            "type": "news_list",
            "props": {
                "title": "SAHADAN HABERLER",
                "limit": 4,
            },
        },
    ]
    return validate_design(base)


DESIGNS = {
    "hakder": _hakder_design,
    "hicret-dernegi": _hicret_design,
    "kardeslik-payi": _kardeslik_design,
}


async def main() -> None:
    now = datetime.now(timezone.utc)
    async with AsyncSessionLocal() as db:
        for slug, builder in DESIGNS.items():
            org = (await db.execute(select(Organization).where(Organization.slug == slug))).scalar_one_or_none()
            if not org:
                print(f"- {slug}: kurum bulunamadı, atlandı")
                continue
            design = builder()
            row = (await db.execute(select(MobileApp).where(MobileApp.organization_id == org.id))).scalar_one_or_none()
            if row is None:
                row = MobileApp(organization_id=org.id, version=0)
                db.add(row)
                await db.flush()
            if row.config:
                db.add(MobileAppRevision(
                    mobile_app_id=row.id,
                    organization_id=org.id,
                    config=row.config,
                    created_by="tasarım-v2-story-hero",
                    note="Yeni fotoğraf hero + hikaye tasarımı öncesi",
                ))
            row.config = design
            row.draft = None
            row.version = (row.version or 0) + 1
            row.published_at = now
            row.published_by = "tasarım-v2-story-hero"
            db.add(MobileAppRevision(
                mobile_app_id=row.id,
                organization_id=org.id,
                config=design,
                created_by="tasarım-v2-story-hero",
                note="Tam ekran fotoğraf hero + hikaye halkaları + yüzen hızlı bağış",
            ))
            print(f"yayınlandı: {slug} mobil tasarım (v{row.version}, {len(design['pages'][0]['blocks'])} blok)")
        await db.commit()


if __name__ == "__main__":
    asyncio.run(main())
