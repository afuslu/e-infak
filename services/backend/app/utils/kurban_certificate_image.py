"""Kurban sertifikası (PNG): paylaşım bağlantısında hissedar başına gösterilen yatay görsel.

İsim kartından farkı: hissedara/firmaya gönderilen, saklanacak bir belge gibi durur. Üstte kurum
logosu, ortada büyük harfle hissedar adı, altında cins ve bir şeritte kurban türü + tarih.
Yazı tipleri ve logo çözümü isim kartıyla ortak (kurban_card_image).
"""
from __future__ import annotations

from datetime import date, datetime
from typing import Any, Optional

from PIL import Image, ImageDraw, ImageFilter

from app.utils.kurban_card_image import _fit, _font, _hex, _logo, _png
from app.utils.kurban_pdf import tr_upper

WIDTH, HEIGHT = 1600, 1200
MARGIN = 70
BLACK = (17, 24, 39)
MUTED = (75, 85, 99)


def _mix(color, toward=(255, 255, 255), ratio: float = 0.85):
    return tuple(int(c + (t - c) * ratio) for c, t in zip(color, toward))


def _wash(primary) -> Image.Image:
    """Suluboya etkisi: bulanık, açık tonlu lekeler."""
    layer = Image.new("RGB", (WIDTH, HEIGHT), "white")
    draw = ImageDraw.Draw(layer)
    for (x0, y0, x1, y1), ratio in (
        ((WIDTH * 0.55, HEIGHT * 0.25, WIDTH * 1.15, HEIGHT * 1.05), 0.78),
        ((WIDTH * 0.70, -HEIGHT * 0.10, WIDTH * 1.10, HEIGHT * 0.45), 0.86),
        ((-WIDTH * 0.15, HEIGHT * 0.55, WIDTH * 0.35, HEIGHT * 1.15), 0.88),
        ((WIDTH * 0.30, HEIGHT * 0.65, WIDTH * 0.75, HEIGHT * 1.10), 0.92),
    ):
        draw.ellipse((x0, y0, x1, y1), fill=_mix(primary, ratio=ratio))
    return layer.filter(ImageFilter.GaussianBlur(90))


def _date_text(value: Any) -> str:
    if isinstance(value, datetime):
        return value.strftime("%d.%m.%Y")
    if isinstance(value, date):
        return value.strftime("%d.%m.%Y")
    return str(value or "")


def _name_lines(draw: ImageDraw.ImageDraw, name: str, max_width: int) -> tuple[list[str], Any]:
    """Ad tek satıra büyük sığıyorsa tek satır; sığmıyorsa iki satıra böler."""
    single = _fit(draw, name, True, 150, max_width, min_size=40)
    words = name.split()
    if single.size >= 96 or len(words) < 2:
        return [name], single
    best: Optional[tuple[list[str], Any]] = None
    for i in range(1, len(words)):
        lines = [" ".join(words[:i]), " ".join(words[i:])]
        widest = max(lines, key=lambda line: draw.textlength(line, font=_font(True, 100)))
        font = _fit(draw, widest, True, 120, max_width, min_size=34)
        if best is None or font.size > best[1].size:
            best = (lines, font)
    return best if best and best[1].size > single.size else ([name], single)


def _pill(draw: ImageDraw.ImageDraw, box, text: str, primary) -> None:
    x0, y0, x1, y1 = box
    draw.rounded_rectangle(box, radius=(y1 - y0) // 2, fill=(255, 255, 255), outline=_mix(primary, ratio=0.35), width=3)
    font = _fit(draw, text, True, 40, int(x1 - x0 - 50), min_size=18)
    draw.text(((x0 + x1) // 2, (y0 + y1) // 2), text, font=font, fill=primary, anchor="mm")


def render_share_certificate(card: dict, org_name: str, organization: Any = None) -> bytes:
    """card: kurban._card_data satırı (name, kurban_type, animal_label, number, country, year, date)."""
    primary = _hex(getattr(organization, "theme_primary_color", None))
    img = _wash(primary)
    draw = ImageDraw.Draw(img)

    # Çerçeve: üst/alt kalın şerit + ince iç çizgi
    draw.rectangle((0, 0, WIDTH, 16), fill=primary)
    draw.rectangle((0, HEIGHT - 16, WIDTH, HEIGHT), fill=primary)
    draw.rectangle((28, 40, WIDTH - 28, HEIGHT - 40), outline=_mix(primary, ratio=0.55), width=3)

    # Logo (yoksa kurum adı)
    y = 80
    logo = _logo(organization)
    if logo is not None:
        logo.thumbnail((420, 170))
        img.paste(logo, ((WIDTH - logo.width) // 2, y), logo)
        y += logo.height + 24
    else:
        title = tr_upper(org_name or "")
        font = _fit(draw, title, True, 64, WIDTH - 2 * MARGIN)
        draw.text((WIDTH // 2, y + 20), title, font=font, fill=primary, anchor="mt")
        y += 20 + font.size + 30

    label = "KURBAN SERTİFİKASI"
    font = _font(True, 34)
    draw.text((WIDTH // 2, y), label, font=font, fill=_mix(primary, toward=(0, 0, 0), ratio=0.1), anchor="mt")
    line_w = draw.textlength(label, font=font)
    mid = y + font.size // 2 + 2
    for sign in (-1, 1):
        start = WIDTH // 2 + sign * (line_w / 2 + 24)
        draw.line((start, mid, start + sign * 160, mid), fill=_mix(primary, ratio=0.4), width=3)

    # Hissedar adı (dikey ortada)
    name = tr_upper(str(card.get("name") or ""))
    lines, name_font = _name_lines(draw, name, WIDTH - 2 * MARGIN - 40)
    line_h = int(name_font.size * 1.15)
    top = int(HEIGHT * 0.53) - (line_h * len(lines)) // 2
    for i, line in enumerate(lines):
        draw.text((WIDTH // 2, top + i * line_h + line_h // 2), line, font=name_font, fill=BLACK, anchor="mm")
    below = top + line_h * len(lines) + 30

    animal = tr_upper(str(card.get("animal_label") or ""))
    if animal:
        draw.text((WIDTH // 2, below), animal, font=_font(True, 46), fill=MUTED, anchor="mt")
        below += 64
    meta = " · ".join(str(x) for x in (
        f"Kurban No: {card['number']}" if card.get("number") else "",
        f"{card['share_number']}. hisse" if card.get("share_number") else "",
        card.get("country"), card.get("year")) if x)
    if meta:
        draw.text((WIDTH // 2, below), meta, font=_fit(draw, meta, False, 34, WIDTH - 2 * MARGIN), fill=MUTED, anchor="mt")

    # Alt şerit: kurban türü + tarih
    band_y0, band_y1 = HEIGHT - 190, HEIGHT - 100
    kind = tr_upper(f"{card['kurban_type']} Kurbanı") if card.get("kurban_type") else "KURBAN"
    _pill(draw, (MARGIN + 40, band_y0, WIDTH // 2 + 160, band_y1), kind, primary)
    date_text = _date_text(card.get("date"))
    if date_text:
        _pill(draw, (WIDTH // 2 + 200, band_y0, WIDTH - MARGIN - 40, band_y1), date_text, primary)
    return _png(img)
