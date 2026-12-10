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
            "id": "hc-ann-1",
            "type": "announcement_bar",
            "props": {
                "badge": "71 EVLER",
                "text": "Hafızlık, Sıbyan, İbtida ve Arapça eğitim halkalarımıza destek olun",
                "style": "primary",
                "action": {"type": "screen", "target": "bagis-yap"},
            },
        },
        {
            "id": "hc-stories-1",
            "type": "stories",
            "props": {
                "space": "small",
                "items": [
                    {"image_url": "/images/hicret/hicret-hero.png", "label": "71 Evler", "badge": "KÜLLİYE", "title": "71 Evler Külliyesi", "text": "Eskişehir merkez ve 8 şubemizde 4 eğitim bölümüyle ilim halkalarımız sürüyor.", "button_label": "İletişim & Şubeler", "action": {"type": "screen", "target": "iletisim"}},
                    {"image_url": "/images/hicret/h-hafizlik.png", "label": "Hafızlık", "badge": "YENİ", "title": "Hafız Yetiştiriyorum", "text": "Yatılı hafızlık talebelerimizin iaşe ve eğitim masraflarına ortak olun.", "button_label": "Hafız Talebeye Burs", "action": {"type": "screen", "target": "bagis-yap"}},
                    {"image_url": "/images/hicret/h-sibyan.png", "label": "Sıbyan", "title": "Sıbyan Mektebi (4-7 Yaş)", "text": "Minik yavrularımıza sevgi, adap ve Kur'an temelli değerler eğitimi.", "button_label": "Eğitime Destek Ol", "action": {"type": "screen", "target": "bagis-yap"}},
                    {"image_url": "/images/hicret/h-arapca.png", "label": "Arapça", "title": "Arapça & İhtisas", "text": "Klasik medrese usulü sarf, nahiv ve İslami ilimler programı.", "button_label": "Talebeye Destek", "action": {"type": "screen", "target": "bagis-yap"}},
                    {"image_url": "/images/hicret/h-kurban.png", "label": "Kurban", "badge": "ACİL", "title": "Vekalet Kurban", "text": "Adak, akika ve şükür kurbanlarınız kesim videosu eşliğinde ulaştırılır.", "button_label": "Kurban Bağışla", "action": {"type": "screen", "target": "bagis-yap"}},
                    {"image_url": "/images/hicret/h-su.png", "label": "Su Kuyusu", "title": "Afrika Su Kuyusu", "text": "Kurak bölgelerde temiz suya kavuşan köylerde kalıcı sadaka-i cariye.", "button_label": "Su Kuyusu Hissesi", "action": {"type": "screen", "target": "bagis-yap"}},
                    {"image_url": "/images/hicret/h-yetim.png", "label": "Yetim", "title": "Yetim Eğitim Hamiliği", "text": "Yetim yavrularımızın aylık eğitim ve bakım ihtiyaçlarını üstlenin.", "button_label": "Yetim Hamisi Ol", "action": {"type": "screen", "target": "bagis-yap"}},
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
            "id": "hc-prayer-1",
            "type": "prayer_times",
            "props": {"city": "Eskişehir"},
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
            "id": "hc-trust-1",
            "type": "trust_badges",
            "props": {
                "title": "GÜVENLE BAĞIŞ YAPIN",
                "items": [
                    {"icon": "file-check", "label": "Anında Makbuz", "text": "Resmi e-makbuz"},
                    {"icon": "video", "label": "Şeffaf Bilgilendirme", "text": "Fotoğraf & video"},
                    {"icon": "landmark", "label": "3D Güvenli Ödeme", "text": "Banka korumalı"},
                    {"icon": "book-open", "label": "1995'ten Beri", "text": "8 şube · Eskişehir"},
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
            "id": "kp-ann-1",
            "type": "announcement_bar",
            "props": {
                "badge": "ACİL",
                "text": "Gıda kolisi ve aşevi sıcak yemek seferberliğimiz sürüyor",
                "style": "accent",
                "action": {"type": "screen", "target": "bagis-yap"},
            },
        },
        {
            "id": "kp-stories-1",
            "type": "stories",
            "props": {
                "space": "small",
                "items": [
                    {"image_url": "/images/kardeslik/kp-gida.png", "label": "Kumanya", "badge": "ACİL", "title": "Gıda & Kumanya Kolisi", "text": "Temel erzak paketlerini saha ekiplerimizle ihtiyaç sahibi hanelere ulaştırıyoruz.", "button_label": "Kumanya Gönder", "action": {"type": "screen", "target": "bagis-yap"}},
                    {"image_url": "/images/kardeslik/kp-news1.png", "label": "Aşevi", "title": "Aşevi Sıcak Yemek", "text": "Her gün yüzlerce kişiye sıcak yemek ve kardeşlik sofraları ikram ediyoruz.", "button_label": "Sofraya Katıl", "action": {"type": "screen", "target": "bagis-yap"}},
                    {"image_url": "/images/kardeslik/su-kuyusu.jpg", "label": "Su Kuyusu", "badge": "YENİ", "title": "Temiz Su Kuyusu", "text": "Kurak coğrafyalarda temiz içme suyuna kavuşan köylere vesile olun.", "button_label": "Su Kuyusu Hissesi", "action": {"type": "screen", "target": "bagis-yap"}},
                    {"image_url": "/images/kardeslik/yetim-sponsorlugu.jpg", "label": "Yetim", "title": "Yetim Sponsorluğu", "text": "Yetim çocuklarımızın aylık bakım, gıda ve okul ihtiyaçlarını düzenli destekleyin.", "button_label": "Yetim Destekle", "action": {"type": "screen", "target": "bagis-yap"}},
                    {"image_url": "/images/kardeslik/kurban-bagisi.jpg", "label": "Kurban", "title": "Vekalet Kurban & Adak", "text": "Adak, akika ve şükür kurbanlarınız kesim bilgilendirmesiyle yerine ulaşır.", "button_label": "Kurban Bağışla", "action": {"type": "screen", "target": "bagis-yap"}},
                    {"image_url": "/images/kardeslik/kp-fatura.png", "label": "Fatura", "title": "Askıda Fatura & Zekât", "text": "Dar gelirli ailelerin elektrik, doğalgaz ve kira yükünü hafifletelim.", "button_label": "Fatura Destekle", "action": {"type": "screen", "target": "bagis-yap"}},
                    {"image_url": "/images/kardeslik/kp-slide-3.png", "label": "Acil Yardım", "badge": "ACİL", "title": "Kış & Acil Yardım", "text": "Battaniye, yakacak ve acil barınma destekleriyle zor günlerde yanlarındayız.", "button_label": "Acil Yardım Yap", "action": {"type": "screen", "target": "bagis-yap"}},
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
            "id": "kp-impact-1",
            "type": "impact_calculator",
            "props": {
                "title": "BAĞIŞINIZIN ETKİSİ",
                "unit_amount": 250,
                "unit_label": "ihtiyaç sahibi aileye sıcak yemek",
                "button_label": "Bu Tutarı Bağışla",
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
            "id": "kp-trust-1",
            "type": "trust_badges",
            "props": {
                "title": "GÜVENLE BAĞIŞ YAPIN",
                "items": [
                    {"icon": "file-check", "label": "Anında Makbuz", "text": "Resmi e-makbuz"},
                    {"icon": "video", "label": "Saha Raporu", "text": "Şeffaf teslimat"},
                    {"icon": "landmark", "label": "3D Güvenli Ödeme", "text": "Banka korumalı"},
                    {"icon": "hand-heart", "label": "Doğrudan Ulaşım", "text": "Saha ekipleriyle"},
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
            "id": "hk-ann-1",
            "type": "announcement_bar",
            "props": {
                "badge": "GAZZE",
                "text": "Gazze sıcak yemek, su ve acil insani yardım dağıtımları sürüyor",
                "style": "accent",
                "action": {"type": "screen", "target": "bagis-yap"},
            },
        },
        {
            "id": "hk-stories-1",
            "type": "stories",
            "props": {
                "space": "small",
                "items": [
                    {"image_url": "/images/hakder/hakder-slide-1.webp", "label": "Gazze", "badge": "ACİL", "title": "Gazze Acil Yardım", "text": "Gazze'deki kardeşlerimize sıcak yemek, gıda ve tıbbi yardım ulaştırıyoruz.", "button_label": "Gazze'ye Destek Ol", "action": {"type": "screen", "target": "bagis-yap"}},
                    {"image_url": "/images/hakder/hakder-slide-2.webp", "label": "Kurban", "title": "Vekalet Kurban", "text": "Adak, akika ve şükür kurbanlarınız kesim videosu ile ihtiyaç sahiplerine ulaşır.", "button_label": "Kurban Bağışla", "action": {"type": "screen", "target": "bagis-yap"}},
                    {"image_url": "/images/hakder/hakder-slide-3.webp", "label": "Su Kuyusu", "badge": "YENİ", "title": "Afrika Su Kuyusu", "text": "Temiz suya hasret köylerde kalıcı su kuyuları açıyoruz.", "button_label": "Su Kuyusu Hissesi", "action": {"type": "screen", "target": "bagis-yap"}},
                    {"image_url": "/images/hakder/hakder-slide-4.webp", "label": "Yetim", "title": "Yetim Sponsorluğu", "text": "Yetim yavrularımızın aylık bakım ve eğitim ihtiyaçlarını üstlenin.", "button_label": "Yetim Destekle", "action": {"type": "screen", "target": "bagis-yap"}},
                    {"image_url": "/images/hakder/hakder-slide-5.webp", "label": "Gıda", "title": "Gıda & Kumanya", "text": "İhtiyaç sahibi ailelere düzenli gıda kolisi ulaştırıyoruz.", "button_label": "Kumanya Gönder", "action": {"type": "screen", "target": "bagis-yap"}},
                    {"image_url": "/images/hakder/hakder-slide-6.webp", "label": "Eğitim", "title": "Eğitim Desteği", "text": "Öğrencilerin okul ve kırtasiye ihtiyaçlarına destek olun.", "button_label": "Eğitime Destek", "action": {"type": "screen", "target": "bagis-yap"}},
                    {"image_url": "/images/hakder/hakder-slide-7.webp", "label": "Zekât", "title": "Zekât Hesaplama", "text": "Güncel nisap değeri ile zekâtınızı hemen hesaplayıp ulaştırın.", "button_label": "Zekât Hesapla", "action": {"type": "screen", "target": "zekat"}},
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
            "id": "hk-kurban-1",
            "type": "kurban_picker",
            "props": {
                "title": "VEKALET KURBAN SEÇENEKLERİ",
                "items": [
                    {"label": "Adak / Akika / Şükür", "sub": "Video bilgilendirmeli kesim ve dağıtım", "amount": 5500, "badge": "HIZLI", "action": {"type": "screen", "target": "bagis-yap"}},
                    {"label": "Vacip Kurban Hissesi", "sub": "İhtiyaç sahibi ailelere ulaştırılır", "amount": 6500, "action": {"type": "screen", "target": "bagis-yap"}},
                ],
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
            "id": "hk-trust-1",
            "type": "trust_badges",
            "props": {
                "title": "GÜVENLE BAĞIŞ YAPIN",
                "items": [
                    {"icon": "file-check", "label": "Anında Makbuz", "text": "Resmi e-makbuz"},
                    {"icon": "video", "label": "Kesim Videosu", "text": "WhatsApp & SMS"},
                    {"icon": "landmark", "label": "3D Güvenli Ödeme", "text": "Banka korumalı"},
                    {"icon": "globe", "label": "Yurt İçi & Dışı", "text": "Acil yardım ağı"},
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
