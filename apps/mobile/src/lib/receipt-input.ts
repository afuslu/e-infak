/** TR ve EN makbuz girişleri. Yalnız geçerli üçlü gruplar ve en fazla iki ondalık. */
export function parseCents(text: string): number | null {
  const raw = text.trim().replace(/^[₺$€]\s*|\s*(?:[₺$€]|TRY|USD|EUR|TL|CHF|SAR|GBP)$/gi, '');
  let normalized: string;
  if (/^\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?$/.test(raw)) normalized = raw.replace(/\./g, '').replace(',', '.');
  else if (/^\d{1,3}(?:,\d{3})+\.\d{1,2}$/.test(raw)) normalized = raw.replace(/,/g, '');
  else if (/^\d+(?:[.,]\d{1,2})?$/.test(raw)) normalized = raw.replace(',', '.');
  else return null;
  const [whole, fraction = ''] = normalized.split('.');
  const amount = Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
  return Number.isSafeInteger(amount) && amount <= 2147483647 ? amount : null;
}

export function dialNumber(phone?: string | null): string | null {
  const raw = phone
    ?.trim()
    .replace(/[\s().-]/g, '')
    .replace(/^00/, '+');
  if (!raw) return null;
  if (/^\+[1-9]\d{7,14}$/.test(raw)) return raw;
  if (/^90[1-9]\d{9}$/.test(raw)) return '+' + raw;
  if (/^0?[1-9]\d{9}$/.test(raw)) return '+90' + raw.replace(/^0/, '');
  return null;
}
