"""Mobil Uygulama Yapıcı: the design document of an organisation's donor app.

    {"schema": 1, "theme": {...}, "header": {...}, "tabs": [...], "drawer": [...],
     "pages": [{"id": "home", "title", "blocks": [{"id", "type", "props"}]}]}

Like the site builder, every value is declared here and cleaned on save. The app
(apps/mobile/src/design) and the editor preview (apps/web/components/app-builder)
draw exactly these blocks, looks and icons; tests/test_app_design.py checks that.
Cart, payment and account screens are not designable: they only take the theme.
"""
from __future__ import annotations

import json
import re
from typing import Any, Optional
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.services.blocks import F, BlockError, _fields, _value

SCHEMA = 1
MAX_PAGES = 20
MAX_BLOCKS = 60
MAX_BYTES = 300_000
MAX_DRAWER = 20

_ID = re.compile(r"^[a-zA-Z0-9_-]{4,40}$")
_SLUG = re.compile(r"^[a-zA-Z0-9_-]{1,160}$")
_PHONE = re.compile(r"^\+?\d{3,15}$")
_EMAIL = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")

# Fixed app screens an action may open (apps/mobile/app/(vitrin)).
SCREENS = {
    "home": "Ana sayfa", "bagis-yap": "Bağış yap", "sepet": "Bağış sepeti", "hesabim": "Hesabım",
    "haberler": "Haberler", "zekat": "Zekât hesapla", "iban": "IBAN / Hesap numaraları",
    "makbuz-dogrula": "Makbuz doğrula", "iletisim": "Hakkımızda & İletişim",
    "yardim-basvurusu": "Yardım başvurusu", "formlar": "Formlar", "kampanya-baslat": "Kampanya başlat",
}
ACTIONS = {
    "screen": "Uygulama ekranı", "page": "Kendi sayfam", "campaign": "Kampanya", "news": "Haber",
    "url": "Web adresi", "tel": "Telefon", "whatsapp": "WhatsApp", "email": "E-posta",
}
# A donor must always be able to reach these from the tabs or the drawer.
REQUIRED_SCREENS = ("bagis-yap", "sepet", "hesabim")

ICONS = {
    "home": "Ev", "heart": "Kalp", "hand-heart": "Yardım eli", "shopping-bag": "Sepet", "user": "Kişi",
    "users": "Topluluk", "layout-grid": "Izgara", "book-open": "Kitap", "newspaper": "Gazete",
    "calculator": "Hesap makinesi", "landmark": "Banka", "file-check": "Belge", "info": "Bilgi", "phone": "Telefon",
    "message-circle": "Mesaj", "mail": "E-posta", "map-pin": "Konum", "globe": "Dünya", "gift": "Hediye",
    "star": "Yıldız", "moon": "Hilal", "droplets": "Su", "utensils": "Gıda", "graduation-cap": "Eğitim",
    "stethoscope": "Sağlık", "building": "Bina", "baby": "Çocuk", "calendar": "Takvim", "bell": "Bildirim",
    "image": "Görsel", "video": "Video", "link": "Bağlantı",
}

RADII = {"none": "Köşeli", "small": "Az yuvarlak", "medium": "Yuvarlak", "large": "Çok yuvarlak"}
TEXT_SIZES = {"small": "Küçük", "normal": "Normal", "large": "Büyük"}
TONES = {"": "Yok", "white": "Beyaz", "soft": "Açık ana renk", "brand": "Ana renk", "accent": "Vurgu rengi", "dark": "Koyu"}
SPACES = {"none": "Yok", "small": "Az", "normal": "Normal", "large": "Geniş"}
ALIGN = {"left": "Sola", "center": "Ortaya"}

# Fonts every phone already has: nothing is downloaded, so text never jumps.
FONT_PAIRS = {"system": "Sistem (varsayılan)", "serif": "Klasik (serifli)", "modern": "Modern", "narrow": "Dar"}
# Choices offered before; none of them was ever drawn.
OLD_FONTS = {"inter-lora": "serif", "merriweather": "serif", "playfair": "serif", "nunito": "modern", "poppins": "modern",
             "plus-jakarta": "modern", "rubik": "modern", "outfit": "modern", "cairo": "system"}
SURFACE_STYLES = {
    "soft": "Yumuşak gölge (Soft)", "flat": "Düz çizgili (Flat)", "neumorphic": "Kabartmalı (Neumorphic)",
    "glass": "Cam efektli (Glassmorphism)", "brutalist": "Keskin çerçeveli (Brutalist)",
}

THEME_FIELDS = {
    "primary": F("color", "Ana renk"),
    "accent": F("color", "Vurgu rengi"),
    "background": F("color", "Sayfa zemini", default="#F6F8F7"),
    "surface": F("color", "Kart zemini", default="#FFFFFF"),
    "text": F("color", "Yazı rengi", default="#0F172A"),
    "radius": F("select", "Köşeler", choices=RADII, default="medium"),
    "text_size": F("select", "Yazı boyutu", choices=TEXT_SIZES, default="normal"),
    "font_pair": F("select", "Yazı tipi", choices=FONT_PAIRS, default="system"),
    "surface_style": F("select", "Kart & gölge profili", choices=SURFACE_STYLES, default="flat"),
}
HEADER_FIELDS = {
    "style": F("select", "Üst bar", choices={
        "brand": "Ana renk", "light": "Açık zemin", "transparent": "Şeffaf (hero üstü)", "greeting": "Selamlamalı"}, default="brand"),
    "logo_url": F("image", "Logo (boşsa site logosu)"),
    "title": F("text", "Logo yerine yazı", max=40),
    "show_menu": F("bool", "Menü düğmesi", default=True),
    "show_profile": F("bool", "Profil düğmesi", default=True),
    "tab_style": F("select", "Alt sekme çubuğu", choices={
        "raised": "Yükseltilmiş orta düğme", "flat": "Düz", "pill": "Seçili sekme dolgulu",
        "floating": "Yüzen ada bar", "dark": "Koyu bar", "minimal": "Sade ikon"}, default="raised"),
}
TAB_FIELDS = {
    "label": F("text", "Ad", max=16, required=True),
    "icon": F("icon", "İkon", required=True),
    "action": F("action", "Açılan ekran", required=True, types=["screen", "page"]),
    "highlight": F("bool", "Öne çıkar (tek sekme)"),
}
DRAWER_FIELDS = {
    "label": F("text", "Ad", max=40, required=True),
    "icon": F("icon", "İkon", required=True),
    "action": F("action", "Açılan ekran", required=True),
}

COMMON = {
    "tone": F("select", "Zemin rengi", choices=TONES, default=""),
    "space": F("select", "Üst-alt boşluk", choices=SPACES, default="normal"),
}


def _b(label: str, group: str, icon: str, **fields) -> dict:
    return {"label": label, "group": group, "icon": icon, "fields": {**fields, **COMMON}}


def _title(default: Optional[str] = None):
    return F("text", "Başlık", max=80, **({"default": default} if default else {}))


BLOCKS: dict[str, dict] = {
    "hero": _b(
        "Karşılama", "Tanıtım", "✨",
        look=F("select", "Görünüm", choices={
            "brand": "Renkli zemin", "image": "Görsel zemin", "card": "Kart",
            "glass": "Cam efektli", "split": "Yarım fotoğraf", "minimal": "Minimal tipografi"}, default="brand"),
        badge=F("text", "Üst yazı", max=60, help="Boşsa kurum adı"),
        title=F("text", "Başlık", max=120, help="Boşsa site sloganı"),
        text=F("textarea", "Metin", max=300),
        image_url=F("image", "Görsel"),
        align=F("select", "Hizalama", choices=ALIGN, default="left"),
        primary_label=F("text", "1. düğme", max=30),
        primary_action=F("action", "1. düğme ne açsın?"),
        secondary_label=F("text", "2. düğme", max=30),
        secondary_action=F("action", "2. düğme ne açsın?"),
    ),
    "stories": _b(
        "Hikaye halkaları", "Tanıtım", "⭕",
        title=_title(),
        items=F("list", "Hikayeler", max_items=12, item_label="label", fields={
            "image_url": F("image", "Görsel"),
            "label": F("text", "Başlık", max=22, required=True),
            "badge": F("text", "Etiket", max=12),
            "title": F("text", "Hikaye başlığı", max=80),
            "text": F("textarea", "Kısa açıklama", max=240),
            "button_label": F("text", "Düğme yazısı", max=30),
            "action": F("action", "Dokununca ne açsın?"),
        }),
    ),
    "banner_slider": _b(
        "Slider", "Tanıtım", "🖼",
        items=F("list", "Slaytlar", max_items=10, item_label="title", fields={
            "image_url": F("image", "Görsel"), "title": F("text", "Başlık", max=80), "text": F("text", "Alt yazı", max=120),
            "action": F("action", "Dokununca ne açsın?")}),
        look=F("select", "Görünüm", choices={
            "overlay": "Yazı görsel üstünde", "below": "Yazı altta", "plain": "Yalnız görsel",
            "peek": "Kenardan taşan (peek)", "cinematic": "Tam genişlik sinematik"}, default="overlay"),
        height=F("number", "Yükseklik", min=100, max=360, default=158),
    ),
    "quick_categories": _b(
        "Hızlı bağış kalemleri", "Bağış", "🎯",
        title=_title("HIZLI BAĞIŞ KATEGORİLERİ"),
        look=F("select", "Görünüm", choices={"row": "Yana kayan", "grid": "Izgara"}, default="row"),
    ),
    "campaign_list": _b(
        "Kampanya listesi", "Bağış", "📋",
        title=_title("BAĞIŞ KAMPANYALARI"),
        look=F("select", "Görünüm", choices={"card": "Büyük kart", "compact": "Küçük satır", "grid": "2'li ızgara"}, default="card"),
        show_filter=F("bool", "Kategori filtresi", default=True),
        limit=F("number", "En fazla kampanya", min=1, max=100, default=100),
    ),
    "campaign_carousel": _b(
        "Kayan kampanyalar", "Bağış", "🎠",
        title=_title(),
        campaigns=F("campaigns", "Kampanyalar", help="Boşsa öne çıkanlar"),
        look=F("select", "Görünüm", choices={"card": "Kart", "poster": "Afiş"}, default="card"),
        limit=F("number", "En fazla", min=1, max=20, default=8),
    ),
    "featured_campaign": _b(
        "Öne çıkan kampanya", "Bağış", "⭐",
        campaign=F("campaign", "Kampanya"),
        look=F("select", "Görünüm", choices={"card": "Kart", "cover": "Tam görsel"}, default="card"),
        button_label=F("text", "Düğme", max=30, default="Bağış Yap"),
    ),
    "progress": _b(
        "Hedef çubuğu", "Bağış", "📶",
        campaign=F("campaign", "Kampanya"),
        title=F("text", "Başlık", max=80, help="Boşsa kampanya adı"),
    ),
    "quick_donate": _b(
        "Hızlı tutar seçimi", "Bağış", "💳",
        look=F("select", "Görünüm", choices={"card": "Kart", "floating": "Hero üstüne yüzen"}, default="card"),
        title=_title("Hızlı Bağış"),
        text=F("textarea", "Metin", max=200),
        campaign=F("campaign", "Kampanya"),
        amounts=F("list", "Tutarlar", max_items=6, item_label="amount", fields={
            "amount": F("number", "Tutar", min=1, max=1_000_000, unit="₺", default=100)}),
        button_label=F("text", "Düğme", max=30, default="Sepete Ekle"),
    ),
    "shortcuts": _b(
        "Kısayollar", "Yönlendirme", "🔳",
        title=_title(),
        look=F("select", "Görünüm", choices={"tile": "Kutu", "circle": "Daire", "outline": "Çerçeveli"}, default="tile"),
        columns=F("number", "Sütun", min=2, max=4, default=4),
        items=F("list", "Kısayollar", max_items=12, item_label="label", fields={
            "icon": F("icon", "İkon"), "label": F("text", "Ad", max=24), "action": F("action", "Ne açsın?")}),
    ),
    "tool_cards": _b(
        "Araç kartları", "Yönlendirme", "🧰",
        items=F("list", "Kartlar", max_items=6, item_label="title", fields={
            "icon": F("icon", "İkon"), "title": F("text", "Başlık", max=30), "text": F("text", "Alt yazı", max=50),
            "color": F("select", "Renk", choices={"primary": "Ana renk", "accent": "Vurgu rengi"}, default="primary"),
            "action": F("action", "Ne açsın?")}),
    ),
    "buttons": _b(
        "Düğmeler", "Yönlendirme", "🔘",
        items=F("list", "Düğmeler", max_items=4, item_label="label", fields={
            "label": F("text", "Yazı", max=40), "action": F("action", "Ne açsın?"),
            "style": F("select", "Stil", choices={"primary": "Ana renk", "accent": "Vurgu rengi", "outline": "Çerçeveli"}, default="primary")}),
    ),
    "cta_band": _b(
        "Çağrı bandı", "Tanıtım", "📣",
        title=_title(), text=F("textarea", "Metin", max=300),
        button_label=F("text", "Düğme", max=30), action=F("action", "Ne açsın?"),
    ),
    "heading": _b(
        "Başlık", "Metin", "🔤",
        title=_title(), text=F("textarea", "Alt yazı", max=200),
        align=F("select", "Hizalama", choices=ALIGN, default="left"),
    ),
    "richtext": _b(
        "Metin", "Metin", "📝",
        text=F("richtext", "Metin", max=10000),
        align=F("select", "Hizalama", choices=ALIGN, default="left"),
    ),
    "faq": _b(
        "Sık sorulanlar", "Metin", "❓",
        title=_title(),
        items=F("list", "Sorular", max_items=20, item_label="question", fields={
            "question": F("text", "Soru", max=160), "answer": F("textarea", "Yanıt", max=1000)}),
    ),
    "stats": _b(
        "Rakamlar", "Güven", "🔢",
        title=_title(),
        look=F("select", "Görünüm", choices={"cards": "Kartlar", "band": "Renkli bant"}, default="cards"),
        items=F("list", "Rakamlar", max_items=6, item_label="label", fields={
            "value": F("text", "Değer", max=16), "label": F("text", "Açıklama", max=40)}),
    ),
    "contact_card": _b(
        "İletişim kartı", "Güven", "☎️",
        title=F("text", "Başlık", max=80, help="Boşsa kurum adı"),
        show_buttons=F("bool", "Makbuz doğrula ve iletişim düğmeleri", default=True),
    ),
    "news_list": _b(
        "Haberler", "İçerik", "📰",
        title=_title("HABERLER"),
        kind=F("select", "Tür", choices={"": "Tümü", "haber": "Haber", "blog": "Blog", "faaliyet": "Faaliyet"}, default=""),
        look=F("select", "Görünüm", choices={"list": "Satır", "card": "Kart", "carousel": "Yana kayan"}, default="list"),
        limit=F("number", "En fazla", min=1, max=20, default=5),
    ),
    "image": _b(
        "Görsel", "İçerik", "🏞",
        image_url=F("image", "Görsel"), alt=F("text", "Görsel açıklaması", max=120),
        ratio=F("select", "Oran", choices={"16-9": "Yatay", "4-3": "Klasik", "1-1": "Kare", "3-4": "Dikey"}, default="16-9"),
        action=F("action", "Dokununca ne açsın?"),
    ),
    "gallery": _b(
        "Galeri", "İçerik", "🖼",
        title=_title(),
        look=F("select", "Görünüm", choices={"grid": "Izgara", "row": "Yana kayan"}, default="grid"),
        items=F("list", "Görseller", max_items=24, item_label="alt", fields={
            "image_url": F("image", "Görsel"), "alt": F("text", "Açıklama", max=80)}),
    ),
    "video": _b(
        "Video", "İçerik", "🎬",
        title=_title(), video=F("video", "YouTube / Vimeo adresi"), image_url=F("image", "Kapak görseli"),
    ),
    "countdown": _b(
        "Geri sayım", "İçerik", "⏳",
        title=_title(), ends_at=F("datetime", "Bitiş"),
        done_text=F("text", "Süre dolunca", max=80),
    ),
    "spacer": _b("Boşluk", "Düzen", "↕️", size=F("number", "Yükseklik", min=4, max=120, default=24)),
    "divider": _b("Ayırıcı", "Düzen", "➖"),
    "announcement_bar": _b(
        "Duyuru şeridi", "Tanıtım", "📣",
        badge=F("text", "Rozet", max=16, default="DUYURU"),
        text=F("text", "Metin", max=120, required=True),
        action=F("action", "Dokununca ne açsın?"),
        style=F("select", "Renk", choices={"accent": "Vurgu", "primary": "Ana renk", "dark": "Koyu", "soft": "Açık"}, default="accent"),
    ),
    "bento_grid": _b(
        "Bento vitrin", "Tanıtım", "🧩",
        title=_title("ÖNE ÇIKAN ALANLAR"),
        items=F("list", "Kutular (ilk kutu büyük)", max_items=5, item_label="title", fields={
            "image_url": F("image", "Görsel"),
            "badge": F("text", "Etiket", max=18),
            "title": F("text", "Başlık", max=40, required=True),
            "subtitle": F("text", "Alt yazı", max=60),
            "action": F("action", "Dokununca ne açsın?"),
        }),
    ),
    "live_feed": _b(
        "Bağış akışı (elle girilir)", "Güven", "⚡",
        title=_title("SON BAĞIŞLAR"),
        items=F("list", "Kayıtlar (KVKK maskeli)", max_items=10, item_label="donor", fields={
            "donor": F("text", "Bağışçı (ör. Ahmet B.)", max=32, required=True),
            "campaign": F("text", "Kampanya", max=50, required=True),
            "amount": F("number", "Tutar", min=1, max=10_000_000, unit="₺", default=500),
            "ago": F("text", "Zaman (ör. 3 dk önce)", max=20),
        }),
    ),
    "trust_badges": _b(
        "Güvence şeridi", "Güven", "🛡",
        title=_title("GÜVENLE BAĞIŞ YAPIN"),
        items=F("list", "Rozetler", max_items=6, item_label="label", fields={
            "icon": F("icon", "İkon"),
            "label": F("text", "Başlık", max=28, required=True),
            "text": F("text", "Kısa not", max=50),
        }),
    ),
    "impact_calculator": _b(
        "Etki hesaplayıcı", "Bağış", "🧮",
        title=_title("BAĞIŞINIZIN ETKİSİ"),
        unit_amount=F("number", "Birim tutar", min=10, max=100_000, unit="₺", default=250),
        unit_label=F("text", "Birim etki (ör. 1 sıcak yemek)", max=60, default="1 ihtiyaç sahibine sıcak öğün"),
        campaign=F("campaign", "Bağlı kampanya"),
        button_label=F("text", "Düğme", max=30, default="Bu Tutarı Bağışla"),
    ),
    "monthly_pledge": _b(
        "Düzenli bağış / hamîlik", "Bağış", "🔁",
        badge=F("text", "Etiket", max=24, default="AYLIK DÜZENLİ DESTEK"),
        title=_title("Bir Yetimin veya Talebenin Hamisi Olun"),
        text=F("textarea", "Açıklama", max=200),
        amount=F("number", "Aylık tutar", min=10, max=1_000_000, unit="₺", default=750),
        button_label=F("text", "Düğme", max=30, default="Aylık Destek Başlat"),
        action=F("action", "Dokununca ne açsın?"),
    ),
    "prayer_times": _b(
        "Namaz vakitleri", "İçerik", "🕌",
        city=F("text", "İl", max=30, default="İstanbul", help="Vakitler her gün bu il merkezine göre hesaplanır (Diyanet ölçüleri, birkaç dakika fark edebilir)."),
    ),
    "kurban_picker": _b(
        "Kurban hisse seçici", "Bağış", "🐑",
        title=_title("VEKALET KURBAN BAĞIŞI"),
        items=F("list", "Kurban seçenekleri", max_items=6, help="Her seçeneği bir kampanyaya bağlayın; fiyat kampanyadan gelir. Boş bırakırsanız yayındaki kurban kampanyaları listelenir.", item_label="label", fields={
            "label": F("text", "Tür (ör. Vacip Hisse)", max=30, required=True),
            "sub": F("text", "Açıklama", max=50),
            "badge": F("text", "Etiket", max=16),
            "action": F("action", "Dokununca ne açsın?"),
        }),
    ),
    # Web'deki "sayfada bağış al" bloklarının uygulama karşılığı: kalemleri sepete koyar, sepet açılır.
    "kurban_planner": _b(
        "Kurban planlayıcı", "Bağış", "🐄",
        title=_title("Kurbanınızı Planlayın"),
        text=F("textarea", "Açıklama", max=200),
        options=F("list", "Kurbanlıklar", max_items=6, item_label="title", help="Her biri bir kurban kampanyasına bağlanır; fiyat ve niyetler kampanyadan gelir.", fields={
            "campaign": F("campaign", "Kampanya", required=True),
            "title": F("text", "Ad (boşsa kampanya adı)", max=40),
            "note": F("text", "Kısa not", max=50),
            "image_url": F("image", "Görsel"),
        }),
        ask_intent=F("bool", "Niyet sorulsun", default=True),
        button_label=F("text", "Düğme", max=30, default="Sepete Ekle ve Öde"),
    ),
    "product_bundle": _b(
        "Çoklu ürün paketi", "Bağış", "🧺",
        title=_title("Paketinizi Oluşturun"),
        text=F("textarea", "Açıklama", max=200),
        items=F("list", "Ürünler", max_items=8, item_label="title", help="Her ürün bir kampanyaya bağlanır; fiyat kampanyadan gelir, yoksa birim tutar kullanılır.", fields={
            "campaign": F("campaign", "Kampanya", required=True),
            "title": F("text", "Ad (boşsa kampanya adı)", max=40),
            "icon": F("text", "Emoji", max=4),
            "unit_amount": F("number", "Birim tutar (kampanyada fiyat yoksa)", min=1, max=1_000_000, unit="₺"),
            "min_qty": F("number", "En az adet", min=1, max=100, default=1),
        }),
        total_label=F("text", "Toplam yazısı", max=30, default="Toplam destek"),
        button_label=F("text", "Düğme", max=30, default="Sepete Ekle ve Öde"),
    ),
    "share_project": _b(
        "Hisseli proje", "Bağış", "🧱",
        title=_title("Bir Hisse de Siz Alın"),
        text=F("textarea", "Açıklama", max=200),
        projects=F("list", "Projeler", max_items=6, item_label="title", help="Her proje bir kampanyaya bağlanır. Satılan hisse, toplanan tutardan hesaplanır.", fields={
            "campaign": F("campaign", "Kampanya", required=True),
            "title": F("text", "Ad (boşsa kampanya adı)", max=40),
            "total_shares": F("number", "Toplam hisse", min=1, max=10_000, default=30),
            "taken_shares": F("number", "Satılmış hisse (elle)", min=0, max=10_000),
            "unit_amount": F("number", "Hisse tutarı (kampanyada fiyat yoksa)", min=1, max=1_000_000, unit="₺"),
        }),
        presets=F("text", "Hazır hisse sayıları", max=30, default="1, 5, 10", help="Virgülle ayırın"),
        allow_names=F("bool", "Hissedar adları sorulsun", default=True),
        button_label=F("text", "Düğme", max=30, default="Hisse Al"),
    ),
    "before_after": _b(
        "Öncesi / Sonrası", "İçerik", "🔄",
        title=_title("SAHADAN DÖNÜŞÜM"),
        before_image=F("image", "Öncesi görseli"),
        after_image=F("image", "Sonrası görseli"),
        before_label=F("text", "Öncesi etiketi", max=20, default="Öncesi"),
        after_label=F("text", "Sonrası etiketi", max=20, default="Sonrası"),
        caption=F("text", "Açıklama", max=140),
    ),
    "testimonials": _b(
        "Sahadan notlar & yorumlar", "Güven", "💬",
        title=_title("GÖNÜLDEN NOTLAR"),
        items=F("list", "Notlar", max_items=8, item_label="author", fields={
            "quote": F("textarea", "Söz / Not", max=200, required=True),
            "author": F("text", "Kişi", max=40, required=True),
            "role": F("text", "Ünvan / Şehir", max=40),
        }),
    ),
    "impact_map": _b(
        "Faaliyet bölgeleri", "Güven", "🗺",
        title=_title("FAALİYET BÖLGELERİMİZ"),
        subtitle=F("text", "Alt yazı", max=100),
        regions=F("list", "Bölgeler", max_items=12, item_label="name", fields={
            "name": F("text", "Bölge / Şehir", max=30, required=True),
            "count": F("text", "Sayı / Etiket", max=20),
        }),
    ),
    "quick_form": _b(
        "Hızlı gönüllü / bilgi formu", "Yönlendirme", "📝",
        title=_title("Gönüllümüz Olun"),
        text=F("textarea", "Açıklama", max=180, default="Bilgilerinizi bırakın, ekibimiz sizinle iletişime geçsin."),
        button_label=F("text", "Düğme", max=30, default="Başvuruyu Gönder"),
        action=F("action", "Gönderilince yönlendir"),
    ),
    "coverflow_slider": _b(
        "3D Kapak Akışı (Coverflow)", "Tanıtım", "🎞",
        title=_title("ÖNE ÇIKAN KARELER"),
        items=F("list", "Kartlar", max_items=10, item_label="title", fields={
            "image_url": F("image", "Görsel"), "title": F("text", "Başlık", max=50, required=True),
            "badge": F("text", "Etiket", max=18), "action": F("action", "Dokununca ne açsın?"),
        }),
    ),
    "swipe_deck": _b(
        "Kart Destesi (Swipeable)", "Tanıtım", "🃏",
        title=_title("KEŞFET"),
        items=F("list", "Kartlar", max_items=8, item_label="title", fields={
            "image_url": F("image", "Görsel"), "title": F("text", "Başlık", max=60, required=True),
            "text": F("textarea", "Açıklama", max=160), "action": F("action", "Dokununca ne açsın?"),
        }),
    ),
    "marquee": _b(
        "Kayan Şerit (Marquee)", "Tanıtım", "📜",
        items=F("list", "Öğeler", max_items=12, item_label="text", fields={
            "text": F("text", "Metin / Sponsor / Duyuru", max=40, required=True),
        }),
        style=F("select", "Renk", choices={"primary": "Ana renk", "dark": "Koyu", "soft": "Açık"}, default="soft"),
    ),
    "reels_feed": _b(
        "Dikey Video Akışı (Reels)", "İçerik", "📱",
        title=_title("SAHADAN KISA VİDEOLAR"),
        items=F("list", "Videolar", max_items=10, item_label="title", fields={
            "image_url": F("image", "Kapak görseli"), "title": F("text", "Başlık", max=60, required=True),
            "duration": F("text", "Süre (ör. 0:45)", max=10), "action": F("action", "Dokununca ne açsın?"),
        }),
    ),
    "audio_player": _b(
        "Sesli Mesaj / Kıraat", "İçerik", "🎧",
        title=_title("Günün Kıraati / Sesli Mesaj"),
        speaker=F("text", "Okuyan / Konuşmacı", max=60),
        duration=F("text", "Süre (ör. 03:24)", max=12),
        audio_url=F("text", "Ses bağlantısı (https://)", max=300, help="Boşsa blok uygulamada görünmez."),
    ),
    "water_well_map": _b(
        "Su Kuyusu Haritası", "Bağış", "💧",
        title=_title("SU KUYUSU COĞRAFYAMIZ"),
        total_wells=F("number", "Toplam kuyu", min=0, max=100_000),
        countries=F("list", "Ülkeler", max_items=12, item_label="name", fields={
            "name": F("text", "Ülke", max=30, required=True),
            "wells": F("number", "Kuyu sayısı", min=1, max=10_000, default=12),
            "amount": F("number", "Hisse / Kuyu tutarı", min=100, max=1_000_000, unit="₺", default=1000),
        }),
        action=F("action", "Bağış düğmesi ne açsın?"),
    ),
    "orphan_cards": _b(
        "Yetim Seçme Kartları", "Bağış", "🧒",
        title=_title("BİR YETİMİN ELİNDEN TUTUN"),
        monthly_amount=F("number", "Aylık hamîlik", min=50, max=100_000, unit="₺", default=750),
        items=F("list", "Kategoriler / Bölgeler", max_items=8, item_label="label", fields={
            "label": F("text", "Bölge / Başlık", max=36, required=True),
            "count": F("text", "Sayı / Not", max=30),
            "image_url": F("image", "Görsel"),
            "action": F("action", "Dokununca ne açsın?"),
        }),
    ),
    "meal_counter": _b(
        "İftar / Kumanya Adet Seçici", "Bağış", "🍲",
        title=_title("SOFRAYA ORTAK OLUN"),
        item_label=F("text", "Kalem adı", max=40, default="1 Kişilik Sıcak Yemek"),
        unit_amount=F("number", "Birim fiyat", min=10, max=100_000, unit="₺", default=150),
        button_label=F("text", "Düğme", max=30, default="Bağışla"),
        action=F("action", "Düğme ne açsın?"),
    ),
    "gift_certificate": _b(
        "Hediye / Sertifika Bağışı", "Bağış", "🎁",
        badge=F("text", "Etiket", max=24, default="SEVDİKLERİNİZ ADINA"),
        title=_title("Adına Hayır Sertifikası Hediye Edin"),
        text=F("textarea", "Açıklama", max=200, default="Doğum günü, kandil ve özel günlerde sevdikleriniz adına fidan, su kuyusu veya yemek bağışlayın."),
        button_label=F("text", "Düğme", max=30, default="Sertifika Oluştur"),
        action=F("action", "Dokununca ne açsın?"),
    ),
    "currency_donate": _b(
        "Çoklu Para Birimi Bağış", "Bağış", "💱",
        title=_title("HIZLI DÖVİZ / TL BAĞIŞI"),
        try_amount=F("number", "TL önerilen", min=10, max=1_000_000, unit="₺", default=500),
        usd_amount=F("number", "USD önerilen", min=1, max=100_000, default=25),
        eur_amount=F("number", "EUR önerilen", min=1, max=100_000, default=25),
        button_label=F("text", "Düğme", max=30, default="Bağışa Devam Et"),
        action=F("action", "Düğme ne açsın?"),
    ),
    "curriculum_tabs": _b(
        "Ders Programı / Müfredat", "Eğitim", "📚",
        title=_title("EĞİTİM BÖLÜMLERİMİZ"),
        items=F("list", "Bölümler", max_items=6, item_label="label", fields={
            "label": F("text", "Sekme (ör. Hafızlık)", max=24, required=True),
            "age": F("text", "Yaş / Süre", max=30),
            "text": F("textarea", "Müfredat özeti", max=220, required=True),
            "action": F("action", "Düğme ne açsın?"),
        }),
    ),
    "branch_cards": _b(
        "Külliye / Şube Kartları", "Eğitim", "🏛",
        title=_title("KÜLLİYE VE ŞUBELERİMİZ"),
        items=F("list", "Şubeler", max_items=12, item_label="name", fields={
            "name": F("text", "Şube adı", max=40, required=True),
            "address": F("text", "Adres / İlçe", max=80),
            "phone": F("text", "Telefon", max=20),
        }),
    ),
    "team_grid": _b(
        "Hoca / Ekip Tanıtımı", "Eğitim", "👥",
        title=_title("EĞİTİM & YÖNETİM KADROMUZ"),
        items=F("list", "Kişiler", max_items=12, item_label="name", fields={
            "name": F("text", "Ad Soyad", max=40, required=True),
            "role": F("text", "Görev", max=40),
            "image_url": F("image", "Fotoğraf"),
        }),
    ),
    "enrollment_cta": _b(
        "Online Kayıt / Başvuru", "Eğitim", "🎓",
        badge=F("text", "Etiket", max=24, default="YENİ DÖNEM KAYIT"),
        title=_title("Medrese & Kurs Ön Kayıt Başvurusu"),
        text=F("textarea", "Açıklama", max=200, default="Sıbyan, İbtida, Hafızlık ve Arapça sınıflarımız için çevrimiçi ön kayıt yapın."),
        button_label=F("text", "Düğme", max=30, default="Ön Kayıt Yap"),
        action=F("action", "Dokununca ne açsın?"),
    ),
    "goal_ring": _b(
        "Dairesel Hedef Sayacı", "Güven", "⭕",
        title=_title("KAMPANYA HEDEFİMİZ"),
        campaign=F("campaign", "Kampanya", help="Seçilirse yüzde ve tutarlar kampanyadan canlı gelir; aşağıdakiler kullanılmaz."),
        percent=F("number", "Tamamlanma (%)", min=0, max=100),
        collected_text=F("text", "Toplanan", max=30),
        target_text=F("text", "Hedef", max=30),
        action=F("action", "Dokununca ne açsın?"),
    ),
    "poll_card": _b(
        "Anket / Oylama Kartı", "Etkileşim", "📊",
        question=F("text", "Soru", max=120, default="Bir sonraki su kuyumuz hangi bölgede açılsın?"),
        options=F("list", "Seçenekler", max_items=5, item_label="label", fields={
            "label": F("text", "Seçenek", max=40, required=True),
        }),
    ),
    "floating_support": _b(
        "WhatsApp / Destek Şeridi", "Yönlendirme", "💬",
        title=_title("Sorunuz mu var?"),
        text=F("text", "Alt yazı", max=80, default="Bağış ve vekalet hattımızdan anında destek alın."),
        button_label=F("text", "Düğme", max=24, default="WhatsApp'tan Yaz"),
        action=F("action", "Dokununca ne açsın?"),
    ),
    "faq_search": _b(
        "Aramalı SSS", "Metin", "🔍",
        title=_title("SIK SORULAN SORULAR"),
        items=F("list", "Sorular", max_items=15, item_label="q", fields={
            "q": F("text", "Soru", max=120, required=True),
            "a": F("textarea", "Cevap", max=400, required=True),
        }),
    ),
    "timeline": _b(
        "Kurum Zaman Çizelgesi", "Güven", "🕰",
        title=_title("TARİHÇEMİZ"),
        items=F("list", "Dönüm noktaları", max_items=10, item_label="year", fields={
            "year": F("text", "Yıl", max=12, required=True),
            "title": F("text", "Başlık", max=60, required=True),
            "text": F("textarea", "Kısa not", max=160),
        }),
    ),
    "toggle_donate": _b(
        "Tek Sefer / Aylık Geçişli Bağış", "Bağış", "🔄",
        title=_title("BAĞIŞ SIKLIĞINI SEÇİN"),
        once_label=F("text", "Tek sefer yazısı", max=20, default="Tek Sefer"),
        monthly_label=F("text", "Aylık yazısı", max=20, default="Aylık Düzenli"),
        monthly_hint=F("text", "Aylık teşvik notu", max=80, default="Aylık düzenli destekle etkini 12 katına çıkar"),
        amounts=F("list", "Tutarlar", max_items=6, item_label="amount", fields={
            "amount": F("number", "Tutar", min=10, max=1_000_000, unit="₺", default=250),
        }),
        button_label=F("text", "Düğme", max=30, default="Bağışa Devam Et"),
        action=F("action", "Düğme ne açsın?"),
    ),
    "fund_allocation": _b(
        "%100 Fon Dağılımı / Şeffaflık", "Güven", "📊",
        title=_title("BAĞIŞINIZ NEREYE GİDİYOR?"),
        subtitle=F("text", "Alt yazı", max=100, default="Her kuruşun hesabını şeffaf biçimde paylaşıyoruz."),
        items=F("list", "Dağılım kalemleri", max_items=5, item_label="label", fields={
            "label": F("text", "Kalem (ör. Doğrudan Saha)", max=40, required=True),
            "percent": F("number", "Yüzde (%)", min=1, max=100, default=94),
        }),
    ),
    "giving_circle": _b(
        "İyilik Halkası / Takım Hedefi", "Etkileşim", "🤝",
        badge=F("text", "Etiket", max=24, default="TAKIM HEDEFİ"),
        title=_title("Aile & Arkadaş İyilik Halkası"),
        text=F("textarea", "Açıklama", max=180, default="Sevdiklerinizle bir araya gelin, ortak bir su kuyusu veya kumanya hedefi tamamlayın."),
        members_text=F("text", "Katılımcı özeti", max=40),
        percent=F("number", "Tamamlanma (%)", min=0, max=100),
        share_text=F("text", "Paylaşım mesajı", max=160, default="İyilik halkamıza katıl, birlikte daha çok aileye ulaşalım!"),
        button_label=F("text", "Düğme", max=30, default="Halkaya Katıl"),
        action=F("action", "Düğme ne açsın?"),
    ),
    "donor_milestones": _b(
        "Kişisel İyilik Özeti & Rozetler", "Etkileşim", "🏅",
        title=_title("İYİLİK YOLCULUĞUNUZ"),
        subtitle=F("text", "Alt yazı", max=100, default="Bağışlarınızla biriken iyilik izleri"),
        badges=F("list", "Rozetler", max_items=6, item_label="label", fields={
            "label": F("text", "Rozet (ör. Su Elçisi)", max=28, required=True),
            "detail": F("text", "Açıklama", max=40),
        }),
        action=F("action", "Tümünü gör bağlantısı"),
    ),
    "gps_proof_card": _b(
        "GPS / Saha Kanıt Kartı", "Güven", "📍",
        title=_title("SAHADAN CANLI KANIT"),
        project_name=F("text", "Proje adı", max=70),
        location_text=F("text", "Konum", max=60),
        coordinates=F("text", "Koordinat (lat,lng)", max=40, help="Ör. 12.1348, 15.0557"),
        date_text=F("text", "Tarih", max=24),
        image_url=F("image", "Teslim fotoğrafı"),
    ),
    "daily_quote_card": _b(
        "Günün Ayeti / Hadisi + Paylaş", "İçerik", "🌙",
        badge=F("text", "Üst yazı", max=24, default="GÜNÜN İLHAMI"),
        quote=F("textarea", "Ayet / Hadis / Hikmetli söz", max=260, default="Veren el, alan elden üstündür."),
        source=F("text", "Kaynak", max=60, default="Buhârî, Zekât 18"),
    ),
    "fitre_counter": _b(
        "Hızlı Fitre / Fidye Sayacı", "Bağış", "🌾",
        title=_title("FİTRE / FİDYE HESAPLA"),
        unit_amount=F("number", "Kişi başı tutar", min=10, max=100_000, unit="₺", default=180),
        unit_label=F("text", "Birim adı", max=30, default="Kişi / Gün"),
        button_label=F("text", "Düğme", max=30, default="Fitremi Bağışla"),
        action=F("action", "Düğme ne açsın?"),
    ),
    "lookbook_grid": _b(
        "Dergi Lookbook / Karşılama", "Tanıtım", "📸",
        title=_title("SAHADAN HİKAYELER"),
        items=F("list", "Dergi kartları", max_items=6, item_label="title", fields={
            "image_url": F("image", "Görsel"),
            "kicker": F("text", "Üst etiket", max=20),
            "title": F("text", "Başlık", max=50, required=True),
            "action": F("action", "Dokununca ne açsın?"),
        }),
    ),
}


def _check_action(action: Optional[dict], allowed: Optional[list], where: str) -> None:
    if action and allowed and action["type"] not in allowed:
        raise BlockError(f"{where}: burada yalnız uygulama ekranı veya kendi sayfanız açılabilir")


def clean_action(raw: Any) -> Optional[dict]:
    """{"type", "target"}; None when empty. Formats are checked here, existence on publish."""
    if not isinstance(raw, dict):
        raise ValueError("bağlantı biçimi")
    kind, target = raw.get("type"), str(raw.get("target") or "").strip()
    if not kind or not target:
        return None
    if kind not in ACTIONS:
        raise ValueError("bağlantı türü")
    if kind == "screen" and target not in SCREENS:
        raise ValueError("ekran")
    if kind == "page" and not (target == "home" or _ID.fullmatch(target)):
        raise ValueError("sayfa")
    if kind in ("campaign", "news") and not _SLUG.fullmatch(target):
        raise ValueError("kayıt")
    if kind == "url" and not re.fullmatch(r"https://[^\s/]+\.[^\s]+", target):
        raise ValueError("adres https:// ile başlamalı")
    if kind in ("tel", "whatsapp"):
        target = re.sub(r"[\s()\-]", "", target)
        if not _PHONE.fullmatch(target):
            raise ValueError("telefon numarası")
    if kind == "email" and not _EMAIL.fullmatch(target):
        raise ValueError("e-posta")
    return {"type": kind, "target": target[:500]}


def _draft_action(raw: Any) -> Optional[dict]:
    """A half-typed link, kept as it is so autosave never loses it; publishing checks it."""
    if not isinstance(raw, dict) or not isinstance(raw.get("type"), str) or raw["type"] not in ACTIONS:
        return None
    return {"type": raw["type"], "target": str(raw.get("target") or "")[:500]}


def _clean(specs: dict, raw: Any, where: str, draft: bool = False) -> dict:
    """Site builder fields plus this builder's `action` and `icon` kinds (also inside lists).

    A draft may miss required values and hold unfinished links."""
    raw = raw if isinstance(raw, dict) else {}
    out: dict = {}
    for key, spec in specs.items():
        value, kind = raw.get(key), spec["kind"]
        if kind not in ("action", "icon", "list"):
            cleaned = _fields({key: {**spec, "required": False} if draft else spec}, raw, where).get(key)
        elif value in (None, "", [], {}):
            cleaned = None
        elif kind == "action":
            try:
                cleaned = clean_action(value)
            except ValueError as exc:
                if not draft:
                    raise BlockError(f"{where}: {spec['label']} geçersiz ({exc})") from exc
                cleaned = _draft_action(value)
            _check_action(cleaned, spec.get("types"), where)
        elif kind == "icon":
            if not isinstance(value, str) or value not in ICONS:
                raise BlockError(f"{where}: ikon geçersiz")
            cleaned = value
        else:
            if not isinstance(value, list):
                raise BlockError(f"{where}: {spec['label']} geçersiz")
            cleaned = [_clean(spec["fields"], item, f"{where} › {i + 1}", draft)
                       for i, item in enumerate(value[: spec["max_items"]]) if isinstance(item, dict)]
        if cleaned is None and spec.get("required") and not draft:
            raise BlockError(f"{where}: {spec['label']} zorunlu")
        if cleaned is not None:
            out[key] = cleaned
    return out


def _items(raw: Any, specs: dict, where: str, limit: int, draft: bool = False) -> list[dict]:
    if not isinstance(raw, list):
        raise BlockError(f"{where} bir liste olmalı")
    if len(raw) > limit:
        raise BlockError(f"{where}: en fazla {limit} öğe olabilir")
    out, seen = [], set()
    for i, item in enumerate(raw):
        item = item if isinstance(item, dict) else {}
        item_id = str(item.get("id") or "")
        if not _ID.fullmatch(item_id) or item_id in seen:
            raise BlockError(f"{where}: kimlik geçersiz veya tekrar ediyor")
        seen.add(item_id)
        out.append({"id": item_id, **_clean(specs, item, f"{where} › {i + 1}", draft)})
    return out


def validate_design(raw: Any, draft: bool = False) -> dict:
    """The cleaned document. Unknown keys are dropped; anything invalid raises BlockError.

    `draft` lets unfinished work be saved (empty required fields, half-typed links, a required
    screen not linked yet); publishing always runs the full check."""
    if not isinstance(raw, dict):
        raise BlockError("Tasarım geçersiz")
    if len(json.dumps(raw, ensure_ascii=False).encode()) > MAX_BYTES:
        raise BlockError("Tasarım çok büyük; bazı blokları silin")
    tabs = _items(raw.get("tabs"), TAB_FIELDS, "Sekmeler", 5, draft)
    if len(tabs) < 3:
        raise BlockError("En az 3 sekme olmalı")
    if sum(bool(t.get("highlight")) for t in tabs) > 1:
        raise BlockError("Yalnız bir sekme öne çıkarılabilir")
    drawer = _items(raw.get("drawer"), DRAWER_FIELDS, "Yan menü", MAX_DRAWER, draft)
    header = _clean(HEADER_FIELDS, raw.get("header"), "Üst bar", draft)
    # A hidden menu button makes the drawer unreachable, so it does not count then.
    links = [i["action"] for i in tabs + (drawer if header.get("show_menu", True) else []) if i.get("action")]
    reachable = {a["target"] for a in links if a["type"] == "screen"}
    missing = [SCREENS[s] for s in REQUIRED_SCREENS if s not in reachable]
    if missing and not draft:
        raise BlockError(f"Sekmelerde veya açık yan menüde bulunmalı: {', '.join(missing)}")
    raw_pages = raw.get("pages")
    if not isinstance(raw_pages, list) or not raw_pages:
        raise BlockError("Ana sayfa bulunamadı")
    if len(raw_pages) > MAX_PAGES:
        raise BlockError(f"En fazla {MAX_PAGES} sayfa olabilir")
    pages, page_ids, block_ids = [], set(), set()
    for page in raw_pages:
        page = page if isinstance(page, dict) else {}
        page_id = str(page.get("id") or "")
        if not _ID.fullmatch(page_id) or page_id in page_ids:
            raise BlockError("Sayfa kimliği geçersiz veya tekrar ediyor")
        page_ids.add(page_id)
        title = _value(F("text", "Sayfa adı", max=60, required=not draft), page.get("title"), "Sayfa") or ""
        blocks = page.get("blocks")
        if not isinstance(blocks, list) or len(blocks) > MAX_BLOCKS:
            raise BlockError(f"{title}: en fazla {MAX_BLOCKS} blok olabilir")
        cleaned = []
        for block in blocks:
            block = block if isinstance(block, dict) else {}
            spec, block_id = BLOCKS.get(str(block.get("type"))), str(block.get("id") or "")
            if not spec:
                raise BlockError(f"{title}: bilinmeyen blok türü")
            if not _ID.fullmatch(block_id) or block_id in block_ids:
                raise BlockError("Blok kimliği geçersiz veya tekrar ediyor")
            block_ids.add(block_id)
            cleaned.append({"id": block_id, "type": block["type"],
                            "props": _clean(spec["fields"], block.get("props"), f"{title} › {spec['label']}", draft)})
        pages.append({"id": page_id, "title": title, "blocks": cleaned})
    if "home" not in page_ids:
        raise BlockError("Ana sayfa silinemez")
    theme = raw.get("theme") if isinstance(raw.get("theme"), dict) else {}
    if theme.get("font_pair") in OLD_FONTS:
        theme = {**theme, "font_pair": OLD_FONTS[theme["font_pair"]]}
    return {"schema": SCHEMA, "theme": _clean(THEME_FIELDS, theme, "Tema"),
            "header": header, "tabs": tabs, "drawer": drawer, "pages": pages}


def _walk_actions(value: Any):
    if isinstance(value, dict):
        if set(value) == {"type", "target"}:
            yield value
        else:
            for inner in value.values():
                yield from _walk_actions(inner)
    elif isinstance(value, list):
        for inner in value:
            yield from _walk_actions(inner)


async def check_targets(db: AsyncSession, org_id: UUID, design: dict) -> None:
    """Publishing only: pages, campaigns and news the design opens must exist in this organisation."""
    from app.models.campaign import Campaign
    from app.models.content_post import ContentPost

    page_ids = {p["id"] for p in design["pages"]}
    slugs: dict[str, set[str]] = {"campaign": set(), "news": set()}
    for action in _walk_actions({k: design[k] for k in ("tabs", "drawer", "pages")}):
        if action["type"] == "page" and action["target"] not in page_ids:
            raise BlockError("Bir bağlantı silinmiş bir sayfayı açıyor; bağlantıyı düzeltin")
        if action["type"] in slugs:
            slugs[action["type"]].add(action["target"])
    for kind, model, label in (("campaign", Campaign, "kampanya"), ("news", ContentPost, "haber")):
        if not slugs[kind]:
            continue
        found = set((await db.execute(select(model.slug).where(
            model.organization_id == org_id, model.slug.in_(slugs[kind])))).scalars().all())
        lost = sorted(slugs[kind] - found)
        if lost:
            raise BlockError(f"Bağlantıdaki {label} bulunamadı: {lost[0]}")
    wanted: set[str] = set()
    for page in design["pages"]:
        for block in page["blocks"]:
            props = block["props"]
            wanted.update(props.get("campaigns") or [])
            if props.get("campaign"):
                wanted.add(props["campaign"])
    if wanted:
        ids = [UUID(v) for v in wanted]
        found = set((await db.execute(select(Campaign.id).where(
            Campaign.organization_id == org_id, Campaign.id.in_(ids)))).scalars().all())
        if len(found) != len(ids):
            raise BlockError("Bir blokta seçili kampanya artık yok; kampanyayı yeniden seçin")


def _screen(target: str) -> dict:
    return {"type": "screen", "target": target}


def _block(block_id: str, block_type: str, **props) -> dict:
    """Titles are stored, not implied, so an organisation can also remove them."""
    title = BLOCKS[block_type]["fields"].get("title", {}).get("default")
    return {"id": block_id, "type": block_type, "props": {**({"title": title} if title else {}), **props}}


_HERO = dict(primary_label="Hızlı Bağış Yap", primary_action=_screen("bagis-yap"),
             secondary_label="Zekat Hesapla", secondary_action=_screen("zekat"))
_TOOLS = [
    {"icon": "calculator", "title": "Zekat Hesapla", "text": "Güncel TCMB altın & nisap", "color": "accent", "action": _screen("zekat")},
    {"icon": "landmark", "title": "IBAN Bilgileri", "text": "Tek tıkla kopyala", "color": "primary", "action": _screen("iban")},
]
_SHORTCUTS = [
    {"icon": "heart", "label": "Bağış Yap", "action": _screen("bagis-yap")},
    {"icon": "calculator", "label": "Zekât", "action": _screen("zekat")},
    {"icon": "landmark", "label": "IBAN", "action": _screen("iban")},
    {"icon": "newspaper", "label": "Haberler", "action": _screen("haberler")},
]


def default_design() -> dict:
    """Today's built-in storefront; mirrored by apps/mobile/src/design/defaultDesign.json."""
    return {
        "schema": SCHEMA, "theme": {}, "header": {},
        "tabs": [
            {"id": "tab-home", "label": "Anasayfa", "icon": "home", "action": _screen("home")},
            {"id": "tab-news", "label": "Haberler", "icon": "book-open", "action": _screen("haberler")},
            {"id": "tab-donate", "label": "Bağış Yap", "icon": "heart", "action": _screen("bagis-yap"), "highlight": True},
            {"id": "tab-cart", "label": "Bağış Sepeti", "icon": "shopping-bag", "action": _screen("sepet")},
            {"id": "tab-account", "label": "Hesabım", "icon": "layout-grid", "action": _screen("hesabim")},
        ],
        "drawer": [
            {"id": f"menu-{i}", "label": label, "icon": icon, "action": _screen(target)}
            for i, (label, icon, target) in enumerate((
                ("Anasayfa", "home", "home"), ("Hızlı Bağış Yap", "heart", "bagis-yap"),
                ("Bağış Sepetim", "shopping-bag", "sepet"), ("Zekat Hesapla", "calculator", "zekat"),
                ("IBAN / Hesap Numaraları", "landmark", "iban"), ("Haberler & Faaliyetler", "book-open", "haberler"),
                ("Makbuz Doğrula", "file-check", "makbuz-dogrula"), ("Hakkımızda & İletişim", "info", "iletisim")))
        ],
        "pages": [{"id": "home", "title": "Ana sayfa", "blocks": [
            _block("home-hero", "hero", **_HERO, space="none"),
            _block("home-banners", "banner_slider"),
            _block("home-cats", "quick_categories"),
            _block("home-campaigns", "campaign_list"),
            _block("home-tools", "tool_cards", items=_TOOLS),
            _block("home-contact", "contact_card"),
        ]}],
    }


THEMES = [
    {"key": key, "label": label, "theme": {"primary": p, "accent": a, "background": bg, "surface": surf, "text": t, "radius": r}}
    for key, label, p, a, bg, surf, t, r in (
        ("zumrut", "Zümrüt & Altın", "#00533C", "#C8922B", "#F6F8F7", "#FFFFFF", "#0F172A", "medium"),
        ("hicret", "Hicret Vakıf", "#0E7A5F", "#B47B1E", "#FBFAF6", "#FFFFFF", "#162923", "large"),
        ("kardeslik", "Kardeşlik Kırmızı", "#C2181B", "#E2423C", "#F6F7F9", "#FFFFFF", "#343F52", "large"),
        ("gece", "Gece Mavisi", "#1E3A8A", "#F59E0B", "#F5F7FB", "#FFFFFF", "#0F172A", "large"),
        ("bordo", "Bordo & Kehribar", "#7F1D1D", "#B45309", "#FAF7F5", "#FFFFFF", "#1C1917", "small"),
        ("turkuaz", "Turkuaz & Mercan", "#0F766E", "#EA580C", "#F2FAF9", "#FFFFFF", "#134E4A", "large"),
        ("grafit", "Grafit Minimal", "#1F2937", "#DC2626", "#F4F4F5", "#FFFFFF", "#18181B", "none"),
        ("mor", "Mor & Gül", "#5B21B6", "#DB2777", "#F8F6FC", "#FFFFFF", "#1E1B4B", "large"),
        ("koyu-zumrut", "Koyu Zümrüt (Dark)", "#10B981", "#F59E0B", "#071A14", "#0E2920", "#F8FAFC", "large"),
        ("koyu-bordo", "Koyu Bordo (Dark)", "#EF4444", "#F59E0B", "#180A0B", "#261214", "#FAF5F5", "large"),
        ("koyu-gece", "Koyu Gece (Dark)", "#3B82F6", "#FBBF24", "#0B1120", "#131C31", "#F1F5F9", "large"),
        ("zeytin", "Zeytin & Toprak", "#4D7C0F", "#CA8A04", "#F7F9F2", "#FFFFFF", "#1A2E05", "medium"),
        ("col-altini", "Çöl Altını", "#92400E", "#D97706", "#FFFBEB", "#FFFFFF", "#451A03", "medium"),
        ("safir", "Safir & Gümüş", "#0369A1", "#0284C7", "#F0F9FF", "#FFFFFF", "#0C4A6E", "large"),
        ("indigo", "İndigo Modern", "#4338CA", "#EC4899", "#F5F3FF", "#FFFFFF", "#1E1B4B", "large"),
        ("mercan", "Sıcak Mercan", "#C2410C", "#F59E0B", "#FFF7ED", "#FFFFFF", "#431407", "large"),
    )
]

TEMPLATES = [
    {"key": "modern-hikaye", "label": "Modern fotoğraf & hikayeler", "blocks": [
        _block("tpl-0001", "stories", space="small", items=[
            {"label": "Acil Yardım", "badge": "ACİL", "title": "Acil İnsani Yardım", "text": "İhtiyaç sahiplerine hızlı destek ulaştırın.", "button_label": "Bağış Yap", "action": _screen("bagis-yap")},
            {"label": "Kurban", "title": "Vekalet Kurban", "text": "Adak, akika ve şükür kurbanlarınız yerine ulaşsın.", "button_label": "Kurban Bağışla", "action": _screen("bagis-yap")},
            {"label": "Su Kuyusu", "badge": "YENİ", "title": "Temiz Su Kuyusu", "text": "Kalıcı sadaka-i cariye ile suya kavuşturun.", "button_label": "Destek Ol", "action": _screen("bagis-yap")},
            {"label": "Zekât", "title": "Zekât Hesaplama", "text": "Güncel nisap ile zekâtınızı hesaplayın.", "button_label": "Hesapla", "action": _screen("zekat")},
        ]),
        _block("tpl-0002", "hero", look="image", space="none", **_HERO),
        _block("tpl-0003", "quick_donate", look="floating", space="small", title="Tek Dokunuşla Hızlı Bağış", amounts=[{"amount": v} for v in (250, 500, 1000, 2500)], button_label="Hemen Sepete Ekle"),
        _block("tpl-0004", "quick_categories", title="BAĞIŞ KATEGORİLERİ", look="grid"),
        _block("tpl-0005", "campaign_carousel", title="ÖNE ÇIKAN KAMPANYALAR", look="poster"),
        _block("tpl-0006", "campaign_list", title="TÜM KAMPANYALAR", look="compact", show_filter=True, limit=12),
        _block("tpl-0007", "tool_cards", items=_TOOLS),
    ]},
    {"key": "klasik", "label": "Klasik vitrin", "blocks": default_design()["pages"][0]["blocks"]},
    {"key": "sade", "label": "Sade", "blocks": [
        _block("tpl-0001", "hero", look="card", **_HERO), _block("tpl-0002", "shortcuts", items=_SHORTCUTS),
        _block("tpl-0003", "campaign_list", look="compact"), _block("tpl-0004", "contact_card")]},
    {"key": "kampanya", "label": "Kampanya odaklı", "blocks": [
        _block("tpl-0001", "banner_slider", height=200), _block("tpl-0002", "featured_campaign", look="cover"),
        _block("tpl-0003", "campaign_carousel", title="Öne çıkanlar", look="poster"),
        _block("tpl-0004", "campaign_list"), _block("tpl-0005", "contact_card")]},
    {"key": "hizli", "label": "Hızlı bağış", "blocks": [
        _block("tpl-0001", "quick_donate", title="Bugün bir iyilik yap", amounts=[{"amount": v} for v in (100, 250, 500, 1000)]),
        _block("tpl-0002", "quick_categories", look="grid"), _block("tpl-0003", "campaign_list", look="compact"),
        _block("tpl-0004", "tool_cards", items=_TOOLS)]},
    {"key": "haber", "label": "Haber ağırlıklı", "blocks": [
        _block("tpl-0001", "banner_slider"), _block("tpl-0002", "shortcuts", look="circle", items=_SHORTCUTS),
        _block("tpl-0003", "news_list", look="carousel"), _block("tpl-0004", "campaign_carousel", title="Kampanyalar"),
        _block("tpl-0005", "contact_card")]},
    {"key": "ramazan", "label": "Ramazan", "blocks": [
        _block("tpl-0001", "hero", title="Ramazan bereketini paylaşın", **_HERO),
        _block("tpl-0002", "countdown", title="Ramazan'a kalan süre", done_text="Ramazanınız mübarek olsun"),
        _block("tpl-0003", "tool_cards", items=_TOOLS), _block("tpl-0004", "quick_categories", look="grid"),
        _block("tpl-0005", "campaign_list")]},
    {"key": "medrese", "label": "Medrese & İlim Vakfı", "blocks": [
        _block("tpl-0001", "announcement_bar", badge="KAYIT", text="Yeni dönem hafızlık ve sıbyan kayıtları başladı", action=_screen("iletisim")),
        _block("tpl-0002", "hero", look="image", space="none", **_HERO),
        _block("tpl-0003", "quick_donate", look="floating", space="small", title="Talebeye Destek Ol", amounts=[{"amount": v} for v in (250, 500, 1000, 2500)]),
        _block("tpl-0004", "prayer_times", city="İstanbul"),
        _block("tpl-0005", "quick_categories", look="grid"),
        _block("tpl-0006", "monthly_pledge", title="Hafız Talebe Hamisi Olun", amount=1000, action=_screen("bagis-yap")),
        _block("tpl-0007", "trust_badges", items=[
            {"icon": "file-check", "label": "Anında Makbuz", "text": "Resmi e-makbuz"},
            {"icon": "video", "label": "Şeffaf Rapor", "text": "Saha bilgilendirmesi"},
            {"icon": "landmark", "label": "3D Güvenli", "text": "Banka korumalı"},
        ]),
    ]},
    {"key": "acil-yardim", "label": "Acil İnsani Yardım", "blocks": [
        _block("tpl-0001", "announcement_bar", badge="ACİL", text="Acil insani yardım seferberliği sürüyor", action=_screen("bagis-yap")),
        _block("tpl-0002", "hero", look="image", space="none", **_HERO),
        _block("tpl-0003", "quick_donate", look="floating", space="small", title="Hızlı Yardım Bağışı", amounts=[{"amount": v} for v in (250, 500, 1000, 2500)]),
        _block("tpl-0004", "impact_calculator", unit_amount=250, unit_label="1 aileye sıcak yemek"),
        _block("tpl-0005", "quick_categories", look="grid"),
        _block("tpl-0006", "campaign_list", look="grid", show_filter=True, limit=10),
        _block("tpl-0007", "impact_map", regions=[{"name": "Türkiye", "count": "81 İl"}, {"name": "Gazze", "count": "Acil"}, {"name": "Afrika", "count": "Su Kuyusu"}]),
    ]},
    {"key": "bento", "label": "Bento Süper Uygulama", "blocks": [
        _block("tpl-0001", "hero", look="minimal", **_HERO),
        _block("tpl-0002", "bento_grid", items=[
            {"badge": "ÖNE ÇIKAN", "title": "Acil Yardım", "subtitle": "Hızlı destek", "action": _screen("bagis-yap")},
            {"title": "Su Kuyusu", "subtitle": "Kalıcı eser", "action": _screen("bagis-yap")},
            {"title": "Yetim", "subtitle": "Aylık hami", "action": _screen("bagis-yap")},
        ]),
        _block("tpl-0004", "campaign_carousel", title="Kampanyalar", look="poster"),
        _block("tpl-0005", "quick_form", action=_screen("iletisim")),
    ]},
    {"key": "koyu-vakif", "label": "Koyu Premium Vakıf", "blocks": [
        _block("tpl-0001", "hero", look="glass", tone="dark", **_HERO),
        _block("tpl-0002", "stats", tone="dark"),
        _block("tpl-0003", "campaign_carousel", title="Öne Çıkan Projeler", look="poster"),
        _block("tpl-0005", "contact_card"),
    ]},
    {"key": "kurban-sezonu", "label": "Kurban Sezonu", "blocks": [
        _block("tpl-0001", "announcement_bar", badge="KURBAN", text="Vekalet kurban kayıtları açıldı", action=_screen("bagis-yap")),
        _block("tpl-0002", "hero", look="image", space="none", title="Kurbanınız Kardeşliğe Vesile Olsun", **_HERO),
        _block("tpl-0003", "kurban_picker"),
        _block("tpl-0004", "countdown", title="Bayrama Kalan Süre", done_text="Kurban Bayramınız mübarek olsun"),
        _block("tpl-0005", "trust_badges", items=[
            {"icon": "video", "label": "Kesim Videosu", "text": "WhatsApp & SMS"},
            {"icon": "file-check", "label": "Resmi Makbuz", "text": "Anında teslim"},
        ]),
    ]},
]


def catalog() -> dict:
    return {
        "blocks": BLOCKS, "theme": THEME_FIELDS, "header": HEADER_FIELDS, "tab": TAB_FIELDS, "drawer": DRAWER_FIELDS,
        "actions": ACTIONS, "screens": SCREENS, "required_screens": list(REQUIRED_SCREENS), "icons": ICONS,
        "themes": THEMES, "templates": TEMPLATES, "default": default_design(),
        "limits": {"pages": MAX_PAGES, "blocks": MAX_BLOCKS, "drawer": MAX_DRAWER, "tabs_min": 3, "tabs_max": 5},
    }
