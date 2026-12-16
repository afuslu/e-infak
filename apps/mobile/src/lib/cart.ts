/** Sepet kalemlerinin saf kuralları (CartContext kullanır; testlerde tek başına denenir). */
import type { SupportedCurrency } from '@/api/public';

export type CartItem = {
  key: string;
  campaign_id: string;
  campaign_slug: string;
  campaign_title: string;
  cover_image_url?: string | null;
  unit_amount_cents: number;
  quantity: number;
  on_behalf_of?: string;
  on_behalf_of_phone?: string;
  donor_message?: string;
  metadata?: Record<string, any>;
  /** Price set by the campaign: not converted when the currency changes, the donor chooses again. */
  locked?: boolean;
  min_quantity?: number;
  max_quantity?: number;
};

export type AddItemInput = Omit<CartItem, 'key'>;

/** Hissedar adları bir kurban formundan geldiyse "kimin adına" sayılır. */
export function lineHasOwnName(item: Pick<CartItem, 'on_behalf_of' | 'metadata'>): boolean {
  const m = item.metadata || {};
  const names = m.kurban_names;
  return Boolean(
    (item.on_behalf_of || '').trim() ||
      (Array.isArray(names) && names.some((n) => String(n).trim())) ||
      String(m.hissedarlar ?? '').trim() ||
      String(m.ad_soyad_adina ?? '').trim(),
  );
}

/** "Ali\nVeli" → hisse başına isim; ilki kalemin "kimin adına"sı olur. */
export function withNames(item: CartItem, text: string): Pick<CartItem, 'on_behalf_of' | 'metadata'> {
  const names = text.split(/\r?\n|;/).map((n) => n.trim()).filter(Boolean).slice(0, 700);
  const { kurban_names: _old, ...rest } = item.metadata || {};
  return {
    on_behalf_of: names[0] || '',
    metadata: names.length > 1 ? { ...rest, kurban_names: names } : rest,
  };
}

export function makeItemKey(item: AddItemInput): string {
  const metaSig = item.metadata && Object.keys(item.metadata).length ? JSON.stringify(item.metadata) : '';
  return [
    item.campaign_id,
    item.unit_amount_cents,
    (item.on_behalf_of || '').trim().toLowerCase(),
    (item.donor_message || '').trim().toLowerCase(),
    metaSig,
  ].join('|');
}

/** `rates`: 1 birim = kaç TL. Kur yoksa null. */
export function currencyFactor(from: SupportedCurrency, to: SupportedCurrency, rates?: Record<string, number>): number | null {
  const tryPer = (cur: SupportedCurrency) => (cur === 'TRY' ? 1 : rates?.[cur] || 0);
  const a = tryPer(from);
  const b = tryPer(to);
  return a > 0 && b > 0 ? a / b : null;
}

/**
 * Tutarları yeni para birimine çevirir. Anahtar tutarı da içerdiği için yeniden kurulur:
 * eski anahtar kalırsa sonra eklenen bağış çevrilmiş satıra yanlış fiyatla karışır.
 */
export function convertItems(items: CartItem[], factor: number): CartItem[] {
  const out: CartItem[] = [];
  for (const item of items) {
    const next = { ...item, unit_amount_cents: Math.max(100, Math.round((item.unit_amount_cents * factor) / 100) * 100) };
    next.key = makeItemKey(next);
    const same = out.find((x) => x.key === next.key);
    if (same) same.quantity = Math.min(same.max_quantity || 100, same.quantity + next.quantity);
    else out.push(next);
  }
  return out;
}

/** En az adetli kampanyada (ör. en az 2 hisse) eksi düğmesi alt sınırda durur; kalemi çöp düğmesi siler. */
export function changeQuantity(items: CartItem[], key: string, delta: number): CartItem[] {
  return items
    .map((item) => {
      if (item.key !== key) return item;
      const min = item.min_quantity && item.min_quantity > 1 ? item.min_quantity : 0;
      return { ...item, quantity: Math.max(min, Math.min(item.max_quantity || 100, item.quantity + delta)) };
    })
    .filter((item) => item.quantity > 0);
}
