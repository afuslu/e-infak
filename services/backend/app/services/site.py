"""Public website configuration of an organisation (shared theme, per-tenant data).

The website has one design with a few home page templates. Everything that
differs between organisations — name, logo, colours, template, hero, section
order, footer — is data stored on `Organization` and served by /public/site.
"""
import re
from typing import Any, List, Literal, Optional

from pydantic import BaseModel, Field, field_validator

from app.utils.cms import validate_image_url, validate_link
from app.utils.content import sanitize_public_text
from app.utils.i18n import clean_translations, localize

TEMPLATES = {
    "hayir-kapisi": "Hayır Kapısı (varsayılan) — çift satır menü, sepetli bağış kartları, slider ve yasal sayfalar",
    "klasik": "Klasik — tam ekran slider ve altında hızlı bağış formu",
    "kategori": "Kategori — ortalanmış slider, bağış kategorileri ve renkli bantlar",
    "sade": "Sade — ferah, bölünmüş slider ve kampanya odaklı düzen",
    "ramazan": "Ramazan — iftar, fitre ve zekat hesaplayıcısı öne çıkan düzen",
    "kurban": "Kurban — hisse, vekalet ve adım adım kurban süreci düzeni",
    "kurumsal": "Kurumsal Vakıf — şeffaflık, istatistikler ve güven odaklı",
    "acil": "Acil Kriz — öne çıkan acil kampanya ve hızlı bağış düzeni",
    "egitim": "Eğitim & Medrese — burs, hafızlık ve haberler odaklı",
    "su": "Su Kuyusu & Eser — kalıcı eserler, galeri ve kampanyalar odaklı",
}

SECTION_LABELS = {
    "stats": "İstatistikler",
    "categories": "Bağış kategorileri",
    "campaigns": "Kampanyalar",
    "zakat": "Zekat bandı / hesaplayıcı",
    "cta": "Çağrı bandı (ör. Askıda bağış)",
    "news": "Haberler & faaliyetler",
    "trust": "Güven ve iletişim bandı",
    "featured": "Öne çıkan kampanya (acil yardım vitrini)",
    "steps": "Nasıl bağış yapılır? (adımlar)",
    "gallery": "Galeri şeridi",
    "testimonials": "Teşekkür / referans mesajları",
}

DEFAULT_SECTIONS = {
    "hayir-kapisi": ["categories", "stats", "campaigns", "featured", "cta", "steps", "news", "gallery", "testimonials", "zakat", "trust"],
    "klasik": ["stats", "campaigns", "featured", "steps", "news", "zakat", "gallery", "testimonials", "cta", "trust"],
    "kategori": ["categories", "stats", "campaigns", "featured", "cta", "steps", "news", "gallery", "testimonials", "zakat", "trust"],
    "sade": ["campaigns", "featured", "stats", "steps", "news", "gallery", "testimonials", "cta", "trust"],
    "ramazan": ["zakat", "campaigns", "featured", "stats", "steps", "testimonials", "cta", "trust"],
    "kurban": ["featured", "steps", "campaigns", "stats", "gallery", "testimonials", "cta", "trust"],
    "kurumsal": ["stats", "categories", "campaigns", "news", "gallery", "testimonials", "trust"],
    "acil": ["featured", "campaigns", "stats", "steps", "cta", "news", "trust"],
    "egitim": ["campaigns", "stats", "steps", "news", "gallery", "testimonials", "cta", "trust"],
    "su": ["featured", "campaigns", "gallery", "stats", "steps", "testimonials", "cta", "trust"],
}

# Section lists that used to be the defaults. A stored list equal to one of these was never
# customised, so it is read as today's default and such sites get the new sections too.
LEGACY_DEFAULT_SECTIONS = {
    "klasik": [["stats", "campaigns", "zakat", "news", "trust"]],
    "kategori": [["stats", "categories", "campaigns", "cta", "news", "zakat", "trust"]],
    "sade": [["campaigns", "news", "trust"]],
}

SITE_KEYS_KEPT = ("redirects",)

SOCIAL_NETWORKS = ("facebook", "instagram", "x", "youtube", "linkedin", "telegram")

# Flat keys of translatable site texts
SITE_I18N = (
    "tagline", "hero_badge", "hero_title", "hero_subtitle", "hero_cta_label",
    "cta_title", "cta_text", "cta_button_label", "footer_text",
)

_HEX = re.compile(r"^#[0-9a-fA-F]{6}$")

# Fonts self-hosted by the web app (next/font); keys must match apps/web/lib/site-fonts.ts.
FONTS = {
    "public-sans": "Public Sans", "inter": "Inter", "poppins": "Poppins", "montserrat": "Montserrat",
    "nunito": "Nunito", "open-sans": "Open Sans", "lora": "Lora", "merriweather": "Merriweather",
    "playfair": "Playfair Display", "roboto-slab": "Roboto Slab", "cairo": "Cairo", "amiri": "Amiri", "outfit": "Outfit",
}
RADII = ("none", "small", "medium", "large", "pill")
CONTAINERS = {"narrow": 1080, "normal": 1200, "wide": 1320, "full": 1440}
DEFAULT_DESIGN = {
    "body_font": "public-sans", "heading_font": "lora", "radius": "medium", "container": "normal",
    "page_color": "#FAFAF9", "text_color": "#111827", "heading_weight": "700", "heading_case": "normal",
    "cart_style": "drawer", "checkout_style": "split_classic",
    "checkout_micro_addon": False, "checkout_show_faq": False,
    "sticky_mobile_donate": False, "floating_whatsapp": False, "floating_whatsapp_label": "",
}

# Ready-made looks: colours + design tokens applied together from the admin page.
THEME_KITS = [
    {"key": "klasik-yesil", "label": "Klasik Yeşil", "primary_color": "#0E7A5F", "accent_color": "#2FA884", "design": DEFAULT_DESIGN},
    {"key": "modern-lacivert", "label": "Modern Lacivert", "primary_color": "#1E3A8A", "accent_color": "#F59E0B",
     "design": {**DEFAULT_DESIGN, "body_font": "inter", "heading_font": "poppins", "radius": "large", "page_color": "#F8FAFC", "text_color": "#0F172A", "heading_weight": "800"}},
    {"key": "sicak-toprak", "label": "Sıcak Toprak", "primary_color": "#9A3412", "accent_color": "#D97706",
     "design": {**DEFAULT_DESIGN, "body_font": "nunito", "heading_font": "merriweather", "radius": "small", "page_color": "#FFFBF5", "text_color": "#292524"}},
    {"key": "zarif-bordo", "label": "Zarif Bordo", "primary_color": "#7F1D1D", "accent_color": "#B45309",
     "design": {**DEFAULT_DESIGN, "body_font": "open-sans", "heading_font": "playfair", "radius": "none", "container": "wide", "page_color": "#FFFFFF", "text_color": "#1C1917"}},
    {"key": "ferah-turkuaz", "label": "Ferah Turkuaz", "primary_color": "#0F766E", "accent_color": "#0EA5E9",
     "design": {**DEFAULT_DESIGN, "body_font": "montserrat", "heading_font": "montserrat", "radius": "pill", "page_color": "#F0FDFA", "text_color": "#134E4A", "heading_weight": "800", "heading_case": "uppercase"}},
    {"key": "gece-mavisi", "label": "Gece Mavisi", "primary_color": "#312E81", "accent_color": "#10B981",
     "design": {**DEFAULT_DESIGN, "body_font": "inter", "heading_font": "roboto-slab", "radius": "medium", "container": "wide", "page_color": "#F5F5F4", "text_color": "#1E1B4B"}},
    {"key": "arabi-altin", "label": "Arabî Altın", "primary_color": "#14532D", "accent_color": "#CA8A04",
     "design": {**DEFAULT_DESIGN, "body_font": "cairo", "heading_font": "amiri", "radius": "medium", "page_color": "#FEFCE8", "text_color": "#1A2E05"}},
    # Deep green + red accents, geometric sans, pill buttons (made for HAKDER's move from STK PRO).
    {"key": "hakder", "label": "Hayır Kapısı (yeşil)", "primary_color": "#136938", "accent_color": "#DC3545",
     "design": {**DEFAULT_DESIGN, "body_font": "outfit", "heading_font": "outfit", "radius": "pill", "container": "wide", "page_color": "#FFFFFF", "text_color": "#0B0B0C", "heading_weight": "700"}},
    # Hicret Derneği: deep emerald + warm antique brass-gold, Lora serif headings & Inter body.
    {"key": "hicret-vakif", "label": "Hicret Vakıf (zümrüt & altın)", "primary_color": "#0E7A5F", "accent_color": "#B47B1E",
     "design": {**DEFAULT_DESIGN, "body_font": "inter", "heading_font": "lora", "radius": "large", "container": "wide", "page_color": "#FBFAF6", "text_color": "#162923", "heading_weight": "700"}},
    {"key": "osmanli-turkuaz", "label": "Osmanlı Çini & Altın", "primary_color": "#0F4C5C", "accent_color": "#D4A373",
     "design": {**DEFAULT_DESIGN, "body_font": "inter", "heading_font": "lora", "radius": "medium", "container": "wide", "page_color": "#FAF8F5", "text_color": "#14212B"}},
    {"key": "endulus-zumrut", "label": "Endülüs Zümrüt & Bakır", "primary_color": "#064E3B", "accent_color": "#B45309",
     "design": {**DEFAULT_DESIGN, "body_font": "inter", "heading_font": "playfair", "radius": "large", "container": "wide", "page_color": "#FCFDFC", "text_color": "#062C22"}},
    {"key": "gazze-acil-kirmizi", "label": "Acil Yardım Kırmızı & Antrasit", "primary_color": "#B91C1C", "accent_color": "#1E293B",
     "design": {**DEFAULT_DESIGN, "body_font": "inter", "heading_font": "poppins", "radius": "medium", "container": "wide", "page_color": "#FFFFFF", "text_color": "#111827", "heading_weight": "800"}},
    {"key": "kudus-tas-altin", "label": "Kudüs Taş & Altın", "primary_color": "#44403C", "accent_color": "#CA8A04",
     "design": {**DEFAULT_DESIGN, "body_font": "nunito", "heading_font": "merriweather", "radius": "small", "page_color": "#FAF7F2", "text_color": "#292524"}},
    {"key": "medine-hurma", "label": "Medine Hurma & Krem", "primary_color": "#78350F", "accent_color": "#15803D",
     "design": {**DEFAULT_DESIGN, "body_font": "cairo", "heading_font": "amiri", "radius": "medium", "page_color": "#FFFBEB", "text_color": "#291D0E"}},
    {"key": "safir-kurumsal", "label": "Safir Kurumsal Vakıf", "primary_color": "#1D4ED8", "accent_color": "#0EA5E9",
     "design": {**DEFAULT_DESIGN, "body_font": "inter", "heading_font": "outfit", "radius": "large", "container": "wide", "page_color": "#F8FAFC", "text_color": "#0F172A"}},
    {"key": "gece-antrasit-altin", "label": "Gece Antrasit & Altın", "primary_color": "#111827", "accent_color": "#EAB308",
     "design": {**DEFAULT_DESIGN, "body_font": "inter", "heading_font": "montserrat", "radius": "medium", "container": "wide", "page_color": "#F9FAFB", "text_color": "#111827", "heading_weight": "800"}},
    {"key": "mor-vefa", "label": "Yetim & Aile Vefa Moru", "primary_color": "#5B21B6", "accent_color": "#F59E0B",
     "design": {**DEFAULT_DESIGN, "body_font": "open-sans", "heading_font": "poppins", "radius": "pill", "page_color": "#FAF5FF", "text_color": "#2E1065"}},
    {"key": "zeytin-dali", "label": "Zeytin Dalı & Doğal Yeşil", "primary_color": "#3F6212", "accent_color": "#84CC16",
     "design": {**DEFAULT_DESIGN, "body_font": "nunito", "heading_font": "lora", "radius": "large", "page_color": "#F7FEE7", "text_color": "#1A2E05"}},
    {"key": "mercan-umut", "label": "Umut Mercan & Deniz", "primary_color": "#BE123C", "accent_color": "#0D9488",
     "design": {**DEFAULT_DESIGN, "body_font": "inter", "heading_font": "outfit", "radius": "large", "page_color": "#FFF1F2", "text_color": "#1F2937"}},
    {"key": "kum-ve-lacivert", "label": "Sahra Kum & Lacivert", "primary_color": "#1E3A8A", "accent_color": "#D97706",
     "design": {**DEFAULT_DESIGN, "body_font": "inter", "heading_font": "roboto-slab", "radius": "medium", "page_color": "#FFFDF7", "text_color": "#1E293B"}},
    {"key": "minimal-monokrom", "label": "Minimal Editoryal Monokrom", "primary_color": "#18181B", "accent_color": "#10B981",
     "design": {**DEFAULT_DESIGN, "body_font": "inter", "heading_font": "playfair", "radius": "none", "container": "wide", "page_color": "#FFFFFF", "text_color": "#18181B"}},
    {"key": "halic-indigo", "label": "Haliç İndigo & Gümüş", "primary_color": "#3730A3", "accent_color": "#38BDF8",
     "design": {**DEFAULT_DESIGN, "body_font": "inter", "heading_font": "outfit", "radius": "large", "container": "wide", "page_color": "#F8FAFC", "text_color": "#1E1B4B"}},
    {"key": "buhara-lapis", "label": "Buhara Lapis & Altın", "primary_color": "#1E40AF", "accent_color": "#F59E0B",
     "design": {**DEFAULT_DESIGN, "body_font": "cairo", "heading_font": "amiri", "radius": "medium", "page_color": "#FFFDF5", "text_color": "#172554"}},
    {"key": "kapadokya-terakota", "label": "Kapadokya Terakota & Krem", "primary_color": "#9A3412", "accent_color": "#0D9488",
     "design": {**DEFAULT_DESIGN, "body_font": "nunito", "heading_font": "lora", "radius": "large", "page_color": "#FFFBF5", "text_color": "#431407"}},
    {"key": "karadeniz-orman", "label": "Karadeniz Orman Yeşili", "primary_color": "#14532D", "accent_color": "#10B981",
     "design": {**DEFAULT_DESIGN, "body_font": "inter", "heading_font": "poppins", "radius": "medium", "container": "wide", "page_color": "#F2FBF5", "text_color": "#052E16"}},
    {"key": "selcuklu-turkuaz", "label": "Selçuklu Turkuaz & Lacivert", "primary_color": "#0E7490", "accent_color": "#0F172A",
     "design": {**DEFAULT_DESIGN, "body_font": "inter", "heading_font": "playfair", "radius": "small", "container": "wide", "page_color": "#F0FDFA", "text_color": "#083344"}},
    {"key": "ramazan-gece-zumrut", "label": "Ramazan Gece & Parlak Altın", "primary_color": "#022C22", "accent_color": "#FACC15",
     "design": {**DEFAULT_DESIGN, "body_font": "inter", "heading_font": "montserrat", "radius": "large", "container": "wide", "page_color": "#FAFAF9", "text_color": "#064E3B", "heading_weight": "800"}},
    {"key": "medrese-kehribar", "label": "Medrese Kehribar & Koyu Kahve", "primary_color": "#78350F", "accent_color": "#F59E0B",
     "design": {**DEFAULT_DESIGN, "body_font": "lora", "heading_font": "amiri", "radius": "medium", "container": "wide", "page_color": "#FFFBEB", "text_color": "#451A03"}},
    {"key": "nil-safir", "label": "Nil Safir & Turkuaz", "primary_color": "#0369A1", "accent_color": "#14B8A6",
     "design": {**DEFAULT_DESIGN, "body_font": "inter", "heading_font": "outfit", "radius": "large", "container": "wide", "page_color": "#F0F9FF", "text_color": "#0C4A6E"}},
    {"key": "sam-tas-zumrut", "label": "Şam Taşı & Zümrüt", "primary_color": "#065F46", "accent_color": "#D97706",
     "design": {**DEFAULT_DESIGN, "body_font": "nunito", "heading_font": "merriweather", "radius": "medium", "page_color": "#FAFAF9", "text_color": "#064E3B"}},
    {"key": "marmara-lacivert", "label": "Marmara Lacivert & Mercan", "primary_color": "#1E293B", "accent_color": "#E11D48",
     "design": {**DEFAULT_DESIGN, "body_font": "inter", "heading_font": "poppins", "radius": "large", "container": "wide", "page_color": "#F8FAFC", "text_color": "#0F172A"}},
    {"key": "anadolu-basak", "label": "Anadolu Başak & Toprak", "primary_color": "#854D0E", "accent_color": "#16A34A",
     "design": {**DEFAULT_DESIGN, "body_font": "open-sans", "heading_font": "lora", "radius": "medium", "page_color": "#FEFCE8", "text_color": "#422006"}},
    {"key": "mekke-altin-siyah", "label": "Mekke Siyah & Parlak Altın", "primary_color": "#09090B", "accent_color": "#EAB308",
     "design": {**DEFAULT_DESIGN, "body_font": "inter", "heading_font": "montserrat", "radius": "small", "container": "wide", "page_color": "#FAFAFA", "text_color": "#09090B", "heading_weight": "800"}},
    {"key": "balkan-yesil", "label": "Balkan Orman & Altın", "primary_color": "#166534", "accent_color": "#CA8A04",
     "design": {**DEFAULT_DESIGN, "body_font": "inter", "heading_font": "playfair", "radius": "large", "container": "wide", "page_color": "#F0FDF4", "text_color": "#14532D"}},
    {"key": "beyaz-minimal-altin", "label": "Saf Beyaz & İnce Altın", "primary_color": "#1F2937", "accent_color": "#B47B1E",
     "design": {**DEFAULT_DESIGN, "body_font": "inter", "heading_font": "playfair", "radius": "none", "container": "wide", "page_color": "#FFFFFF", "text_color": "#111827"}},
    {"key": "bagdat-lacivert-altin", "label": "Bağdat Gece & Altın", "primary_color": "#0F172A", "accent_color": "#D97706",
     "design": {**DEFAULT_DESIGN, "body_font": "inter", "heading_font": "amiri", "radius": "medium", "container": "wide", "page_color": "#F8FAFC", "text_color": "#0F172A"}},
    {"key": "kayseri-erciyes-buzul", "label": "Erciyes Buzul & Koyu Mavi", "primary_color": "#0C4A6E", "accent_color": "#38BDF8",
     "design": {**DEFAULT_DESIGN, "body_font": "inter", "heading_font": "outfit", "radius": "large", "container": "wide", "page_color": "#F0F9FF", "text_color": "#0C4A6E"}},
    {"key": "diyarbakir-bazalt-zumrut", "label": "Bazalt Siyah & Zümrüt", "primary_color": "#18181B", "accent_color": "#10B981",
     "design": {**DEFAULT_DESIGN, "body_font": "nunito", "heading_font": "merriweather", "radius": "medium", "container": "wide", "page_color": "#FAFAFA", "text_color": "#18181B"}},
    {"key": "trabzon-orman-amber", "label": "Karadeniz Orman & Amber", "primary_color": "#14532D", "accent_color": "#F59E0B",
     "design": {**DEFAULT_DESIGN, "body_font": "inter", "heading_font": "poppins", "radius": "large", "container": "wide", "page_color": "#F0FDF4", "text_color": "#052E16"}},
    {"key": "izmir-ege-mercan", "label": "Ege Turkuaz & Mercan", "primary_color": "#0F766E", "accent_color": "#FB7185",
     "design": {**DEFAULT_DESIGN, "body_font": "inter", "heading_font": "inter", "radius": "large", "container": "wide", "page_color": "#F0FDFA", "text_color": "#134E4A"}},
    {"key": "kapadokya-kil-altin", "label": "Kapadokya Kil & Altın", "primary_color": "#7C2D12", "accent_color": "#FBBF24",
     "design": {**DEFAULT_DESIGN, "body_font": "open-sans", "heading_font": "lora", "radius": "medium", "page_color": "#FFFBF5", "text_color": "#431407"}},
    {"key": "bursa-ipek-yesil", "label": "Bursa İpek & Çınar", "primary_color": "#166534", "accent_color": "#84CC16",
     "design": {**DEFAULT_DESIGN, "body_font": "inter", "heading_font": "playfair", "radius": "large", "container": "wide", "page_color": "#F7FEE7", "text_color": "#14532D"}},
    {"key": "urfa-kehribar-tas", "label": "Balıklıgöl Taş & Kehribar", "primary_color": "#44403C", "accent_color": "#F59E0B",
     "design": {**DEFAULT_DESIGN, "body_font": "lora", "heading_font": "amiri", "radius": "medium", "page_color": "#FAFAF9", "text_color": "#292524"}},
    {"key": "erzurum-yakut-lacivert", "label": "Yakut Bordo & Lacivert", "primary_color": "#881337", "accent_color": "#1D4ED8",
     "design": {**DEFAULT_DESIGN, "body_font": "inter", "heading_font": "montserrat", "radius": "small", "container": "wide", "page_color": "#FFF1F2", "text_color": "#4C0519"}},
    {"key": "saf-beyaz-zumrut", "label": "Saf Beyaz & İnce Zümrüt", "primary_color": "#064E3B", "accent_color": "#059669",
     "design": {**DEFAULT_DESIGN, "body_font": "inter", "heading_font": "playfair", "radius": "none", "container": "wide", "page_color": "#FFFFFF", "text_color": "#064E3B"}},
    {"key": "gece-altin-prestij", "label": "Gece Altın Prestij (Koyu)", "primary_color": "#0F172A", "accent_color": "#F59E0B",
     "design": {**DEFAULT_DESIGN, "body_font": "inter", "heading_font": "montserrat", "radius": "large", "container": "wide", "page_color": "#0B1120", "text_color": "#F8FAFC", "heading_weight": "800"}},
    {"key": "bogaz-lacivert-turkuaz", "label": "Boğaz Lacivert & Turkuaz", "primary_color": "#1E3A8A", "accent_color": "#06B6D4",
     "design": {**DEFAULT_DESIGN, "body_font": "inter", "heading_font": "inter", "radius": "large", "container": "wide", "page_color": "#F8FAFC", "text_color": "#0F172A"}},
    {"key": "medine-zumrut-krem", "label": "Medine Zümrüt & Sıcak Krem", "primary_color": "#047857", "accent_color": "#D97706",
     "design": {**DEFAULT_DESIGN, "body_font": "lora", "heading_font": "amiri", "radius": "medium", "container": "wide", "page_color": "#FFFBF2", "text_color": "#064E3B"}},
    {"key": "acil-yardim-kontrast", "label": "Acil Yardım Yüksek Kontrast", "primary_color": "#B91C1C", "accent_color": "#111827",
     "design": {**DEFAULT_DESIGN, "body_font": "inter", "heading_font": "montserrat", "radius": "small", "container": "wide", "page_color": "#FFFFFF", "text_color": "#111827", "heading_weight": "800"}},
    {"key": "kuzey-minimal-gri", "label": "Kuzey Minimal Taş Gri", "primary_color": "#334155", "accent_color": "#0EA5E9",
     "design": {**DEFAULT_DESIGN, "body_font": "inter", "heading_font": "outfit", "radius": "medium", "container": "wide", "page_color": "#F8FAFC", "text_color": "#1E293B"}},
    {"key": "safran-ve-kahve", "label": "Safran Altın & Sıcak Kahve", "primary_color": "#713F12", "accent_color": "#EAB308",
     "design": {**DEFAULT_DESIGN, "body_font": "open-sans", "heading_font": "playfair", "radius": "medium", "container": "wide", "page_color": "#FEFCE8", "text_color": "#422006"}},
    {"key": "modern-indigo-mor", "label": "Modern İndigo & Vefa Moru", "primary_color": "#3730A3", "accent_color": "#A855F7",
     "design": {**DEFAULT_DESIGN, "body_font": "inter", "heading_font": "poppins", "radius": "large", "container": "wide", "page_color": "#F5F3FF", "text_color": "#1E1B4B"}},
    {"key": "ferah-nane-beyaz", "label": "Ferah Nane & Saf Beyaz", "primary_color": "#0D9488", "accent_color": "#F97316",
     "design": {**DEFAULT_DESIGN, "body_font": "nunito", "heading_font": "outfit", "radius": "large", "container": "wide", "page_color": "#FFFFFF", "text_color": "#134E4A"}},
]


def _clean(value: Any, limit: int) -> Optional[str]:
    if value is None or not str(value).strip():
        return None
    return (sanitize_public_text(str(value)) or "").replace("\n", " ")[:limit] or None


class Hero(BaseModel):
    badge: Optional[str] = None
    title: Optional[str] = None
    subtitle: Optional[str] = None
    image_url: Optional[str] = None
    cta_label: Optional[str] = None
    cta_url: Optional[str] = None
    # Add slides for active campaigns (cover image, progress, donate button) after the cover
    slider: bool = True

    @field_validator("badge", "cta_label", mode="before")
    @classmethod
    def short(cls, v):
        return _clean(v, 60)

    @field_validator("title", mode="before")
    @classmethod
    def title_text(cls, v):
        return _clean(v, 140)

    @field_validator("subtitle", mode="before")
    @classmethod
    def subtitle_text(cls, v):
        return _clean(v, 400)

    @field_validator("image_url", mode="before")
    @classmethod
    def image(cls, v):
        return validate_image_url(v)

    @field_validator("cta_url", mode="before")
    @classmethod
    def link(cls, v):
        return validate_link(v) if v and str(v).strip() else None


class CtaBand(BaseModel):
    title: Optional[str] = None
    text: Optional[str] = None
    button_label: Optional[str] = None
    button_url: Optional[str] = None

    @field_validator("title", "button_label", mode="before")
    @classmethod
    def short(cls, v):
        return _clean(v, 80)

    @field_validator("text", mode="before")
    @classmethod
    def body(cls, v):
        return _clean(v, 300)

    @field_validator("button_url", mode="before")
    @classmethod
    def link(cls, v):
        return validate_link(v) if v and str(v).strip() else None


class Design(BaseModel):
    """Site-wide design tokens, rendered as CSS variables on every public page."""
    body_font: str = DEFAULT_DESIGN["body_font"]
    heading_font: str = DEFAULT_DESIGN["heading_font"]
    radius: Literal["none", "small", "medium", "large", "pill"] = "medium"
    container: Literal["narrow", "normal", "wide", "full"] = "normal"
    page_color: str = DEFAULT_DESIGN["page_color"]
    text_color: str = DEFAULT_DESIGN["text_color"]
    heading_weight: Literal["500", "600", "700", "800", "900"] = "700"
    heading_case: Literal["normal", "uppercase"] = "normal"
    cart_style: Literal[
        "drawer", "page_redirect", "floating_popover", "bottom_sheet", "drawer_upsell",
        "left_drawer", "centered_modal", "top_bar_slide", "mini_pill", "dark_drawer",
        "fullscreen_overlay", "qty_stepper_drawer", "social_proof_drawer", "side_dock",
        "compact_bar", "split_drawer", "receipt_drawer", "floating_pill_drawer",
        "glass_drawer", "emerald_drawer",
        "warm_drawer", "gold_ornate_drawer", "minimal_line_drawer",
        "impact_badge_drawer", "quick_amount_drawer", "high_contrast_drawer",
        "gradient_drawer", "wide_left_drawer", "navy_corporate_drawer",
        "soft_sage_drawer", "floating_card_modal", "summary_top_drawer",
    ] = "drawer"
    checkout_style: Literal[
        "split_classic", "stepper_minimal", "express_single", "dark_luxury", "trust_split", "transfer_first",
        "emerald_charity", "split_reversed", "card_tabs", "compact_mobile", "bento_checkout", "minimal_paper",
        "split_fullscreen", "accordion_steps", "timeline_flow", "glass_gradient", "warm_pastel", "corporate_checkout",
        "one_step_sidebar", "islamic_ornate", "high_contrast", "floating_cards",
        "receipt_preview", "multi_card_grid", "minimal_bordered", "hero_banner_checkout",
        "progress_header_checkout", "card_elevated_split", "magazine_editorial", "pill_rounded_modern",
        "two_column_compact", "ramadan_special", "donor_wall_split", "mobile_app_sheet",
        "quick_preset_checkout", "soft_sage_charity", "split_sticky_dark", "certificate_preview",
        "nordic_clean", "midnight_emerald", "royal_navy_gold", "terracotta_warm",
        "wide_three_column", "top_summary_strip", "split_bordered_classic",
        "impact_counter_checkout", "dua_blessing_header", "minimal_single_focus",
    ] = "split_classic"
    checkout_micro_addon: bool = False
    checkout_show_faq: bool = False
    sticky_mobile_donate: bool = False
    floating_whatsapp: bool = False
    floating_whatsapp_label: str = ""

    @field_validator("floating_whatsapp_label", mode="before")
    @classmethod
    def clean_wa_label(cls, v):
        return _clean(v, 40) or ""

    @field_validator("body_font", "heading_font", mode="before")
    @classmethod
    def font(cls, v):
        if v not in FONTS:
            raise ValueError("Geçersiz yazı tipi")
        return v

    @field_validator("page_color", "text_color", mode="before")
    @classmethod
    def color(cls, v):
        text = str(v or "").strip()
        if not _HEX.fullmatch(text):
            raise ValueError("Renk #RRGGBB biçiminde olmalıdır")
        return text.upper()


def design_of(site: dict) -> dict:
    """Stored design merged over the defaults; invalid leftovers fall back to defaults."""
    stored = site.get("design") if isinstance(site.get("design"), dict) else {}
    try:
        return Design(**{**DEFAULT_DESIGN, **stored}).model_dump()
    except ValueError:
        return Design(**DEFAULT_DESIGN).model_dump()


class Testimonial(BaseModel):
    quote: str
    name: Optional[str] = None
    role: Optional[str] = None

    @field_validator("quote", mode="before")
    @classmethod
    def quote_text(cls, v):
        text = _clean(v, 400)
        if not text:
            raise ValueError("Mesaj boş olamaz")
        return text

    @field_validator("name", "role", mode="before")
    @classmethod
    def short(cls, v):
        return _clean(v, 80)


class SiteAppearance(BaseModel):
    """What an organisation admin may change about its website."""
    template: str = "hayir-kapisi"
    tagline: Optional[str] = None
    primary_color: str = "#136938"
    accent_color: str = "#DC3545"

    @field_validator("template", mode="before")
    @classmethod
    def check_template(cls, v):
        if v not in TEMPLATES:
            raise ValueError("Bilinmeyen şablon")
        return v
    logo_url: Optional[str] = None
    logo_dark_url: Optional[str] = None
    favicon_url: Optional[str] = None
    # STK PRO Görünüm: footer, floating (sticky header) and PDF (receipt) logos; kept in org.site
    footer_logo_url: Optional[str] = None
    floating_logo_url: Optional[str] = None
    pdf_logo_url: Optional[str] = None
    hero: Hero = Field(default_factory=Hero)
    design: Design = Field(default_factory=Design)
    home_sections: List[str] = Field(default_factory=list)
    cta_band: CtaBand = Field(default_factory=CtaBand)
    testimonials: List[Testimonial] = Field(default_factory=list, max_length=12)
    footer_text: Optional[str] = None
    social_links: dict = Field(default_factory=dict)
    show_in_directory: bool = True
    translations: dict = Field(default_factory=dict)

    @field_validator("tagline", mode="before")
    @classmethod
    def tagline_text(cls, v):
        return _clean(v, 120)

    @field_validator("footer_text", mode="before")
    @classmethod
    def footer(cls, v):
        return _clean(v, 400)

    @field_validator("primary_color", "accent_color", mode="before")
    @classmethod
    def color(cls, v):
        text = str(v or "").strip()
        if not _HEX.fullmatch(text):
            raise ValueError("Renk #RRGGBB biçiminde olmalıdır")
        return text.upper()

    @field_validator("logo_url", "logo_dark_url", "favicon_url", "footer_logo_url", "floating_logo_url", "pdf_logo_url", mode="before")
    @classmethod
    def images(cls, v):
        return validate_image_url(v)

    @field_validator("home_sections")
    @classmethod
    def sections(cls, v: List[str]) -> List[str]:
        seen: list[str] = []
        for key in v:
            if key in SECTION_LABELS and key not in seen:
                seen.append(key)
        return seen

    @field_validator("social_links", mode="before")
    @classmethod
    def social(cls, v):
        if not isinstance(v, dict):
            return {}
        result = {}
        for network in SOCIAL_NETWORKS:
            url = str(v.get(network) or "").strip()
            if url:
                if not url.startswith("https://"):
                    raise ValueError(f"{network} bağlantısı https:// ile başlamalıdır")
                result[network] = url[:300]
        return result

    @field_validator("translations", mode="before")
    @classmethod
    def i18n(cls, v):
        return clean_translations(v, SITE_I18N, max_lengths={
            "tagline": 120, "hero_badge": 60, "hero_title": 140, "hero_subtitle": 400, "hero_cta_label": 60,
            "cta_title": 80, "cta_text": 300, "cta_button_label": 80, "footer_text": 400,
        })


def home_sections_of(org) -> list[str]:
    template = org.template if org.template in TEMPLATES else "klasik"
    return _sections((org.site or {}).get("home_sections"), template)


def _sections(stored, template: str) -> list[str]:
    if not stored or stored in LEGACY_DEFAULT_SECTIONS.get(template, ()):
        return list(DEFAULT_SECTIONS[template])
    return [key for key in stored if key in SECTION_LABELS]


def appearance_of(org) -> dict:
    """Current appearance as stored, with template defaults filled in (admin view)."""
    site = org.site or {}
    template = org.template if org.template in TEMPLATES else "klasik"
    return {
        "template": template,
        "tagline": org.tagline,
        "primary_color": org.theme_primary_color or "#059669",
        "accent_color": org.theme_accent_color or "#0D9488",
        "logo_url": org.logo_url,
        "logo_dark_url": org.logo_dark_url,
        "favicon_url": org.favicon_url,
        "footer_logo_url": site.get("footer_logo_url"),
        "floating_logo_url": site.get("floating_logo_url"),
        "pdf_logo_url": site.get("pdf_logo_url"),
        "hero": {"slider": True, **(site.get("hero") or {})},
        "design": design_of(site),
        "home_sections": _sections(site.get("home_sections"), template),
        "cta_band": site.get("cta_band") or {},
        "testimonials": site.get("testimonials") or [],
        "footer_text": site.get("footer_text"),
        "social_links": site.get("social_links") or {},
        "show_in_directory": site.get("show_in_directory", True),
        "translations": site.get("translations") or {},
    }


def apply_appearance(org, payload: SiteAppearance) -> None:
    org.template = payload.template
    org.tagline = payload.tagline
    org.theme_primary_color = payload.primary_color
    org.theme_accent_color = payload.accent_color
    org.logo_url = payload.logo_url
    org.logo_dark_url = payload.logo_dark_url
    org.favicon_url = payload.favicon_url
    # Keys this form does not own (redirect table, …) survive an appearance save.
    kept = {k: v for k, v in (org.site or {}).items() if k in SITE_KEYS_KEPT}
    org.site = {
        **kept,
        "hero": payload.hero.model_dump(exclude_none=True),
        "design": payload.design.model_dump(),
        "home_sections": payload.home_sections or DEFAULT_SECTIONS[payload.template],
        "cta_band": payload.cta_band.model_dump(exclude_none=True),
        "testimonials": [t.model_dump(exclude_none=True) for t in payload.testimonials],
        "footer_text": payload.footer_text,
        "social_links": payload.social_links,
        "show_in_directory": payload.show_in_directory,
        "translations": payload.translations,
        "footer_logo_url": payload.footer_logo_url,
        "floating_logo_url": payload.floating_logo_url,
        "pdf_logo_url": payload.pdf_logo_url,
    }


def public_site(org, settings_row, lang: Optional[str]) -> dict:
    """Everything the website needs to render an organisation, in the requested language."""
    data = appearance_of(org)
    flat = {
        "tagline": data["tagline"],
        "hero_badge": data["hero"].get("badge"),
        "hero_title": data["hero"].get("title"),
        "hero_subtitle": data["hero"].get("subtitle"),
        "hero_cta_label": data["hero"].get("cta_label"),
        "cta_title": data["cta_band"].get("title"),
        "cta_text": data["cta_band"].get("text"),
        "cta_button_label": data["cta_band"].get("button_label"),
        "footer_text": data["footer_text"],
    }
    localize(flat, data["translations"], lang, SITE_I18N)
    return {
        "slug": org.slug,
        "name": org.name,
        "lang": flat.pop("lang"),
        "template": data["template"],
        "tagline": flat["tagline"],
        "primary_color": data["primary_color"],
        "accent_color": data["accent_color"],
        "logo_url": data["logo_url"],
        "logo_dark_url": data["logo_dark_url"],
        "favicon_url": data["favicon_url"] or data["logo_url"],
        "footer_logo_url": data["footer_logo_url"],
        "floating_logo_url": data["floating_logo_url"],
        "design": data["design"],
        "hero": {
            "badge": flat["hero_badge"], "title": flat["hero_title"], "subtitle": flat["hero_subtitle"],
            "image_url": data["hero"].get("image_url"), "cta_label": flat["hero_cta_label"],
            "cta_url": data["hero"].get("cta_url"), "slider": data["hero"]["slider"] is not False,
        },
        "sections": data["home_sections"],
        "cta_band": {
            "title": flat["cta_title"], "text": flat["cta_text"], "button_label": flat["cta_button_label"],
            "button_url": data["cta_band"].get("button_url"),
        },
        "testimonials": data["testimonials"],
        "footer_text": flat["footer_text"],
        "social_links": data["social_links"],
        "languages": (settings_row.languages if settings_row else None) or ["tr"],
        "seo": {
            "title": settings_row.seo_title if settings_row else None,
            "description": settings_row.seo_description if settings_row else None,
            "keywords": settings_row.seo_keywords if settings_row else None,
        },
        "contact": {
            "phone": settings_row.contact_phone if settings_row else None,
            "email": settings_row.contact_email if settings_row else None,
            "address": settings_row.contact_address if settings_row else None,
        },
        "legal": legal_of(org, settings_row),
        "whatsapp_optin": bool((((org.settings or {}).get("whatsapp") or {}).get("consent") or {}).get("checkout_checkbox")),
    }


def legal_of(org, settings_row) -> dict:
    """Legal identity and document links shown in the footer, checkout and legal pages."""
    def field(name):
        return getattr(settings_row, name, None) if settings_row else None

    return {
        "legal_name": org.legal_name or org.name,
        "address": field("contact_address") or org.address,
        "phone": field("contact_phone") or getattr(org, "phone", None),
        "email": field("contact_email") or getattr(org, "email", None),
        "tax_office": field("tax_office"),
        "tax_number": org.tax_number,
        "registry_no": field("registry_no"),
        "kvkk_url": field("kvkk_url") or "/kvkk",
        "terms_url": field("terms_url") or "/bagis-kosullari#mesafeli-bagis-sozlesmesi",
        "preinfo_url": field("preinfo_url") or "/bagis-kosullari#on-bilgilendirme",
        "refund_url": field("refund_url") or "/bagis-kosullari",
        "privacy_url": "/gizlilik",
        "tax_deduction_eligible": bool(field("tax_deduction_eligible")),
    }
