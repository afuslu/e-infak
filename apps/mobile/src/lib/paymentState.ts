export type PaymentView = 'paid' | 'transfer' | 'refunded' | 'review' | 'pending' | 'failed';

/**
 * Ödeme sonucu ekranında ne gösterileceği. Son söz sunucunundur: banka tarayıcıyı hata adresine
 * döndürse bile sipariş işleniyor/inceleniyorsa "tekrar deneyin" denmez (çift çekim olur).
 * `gaveUp`: yeterince sorulduğu hâlde sipariş hâlâ "pending".
 */
export function paymentView(status: string | undefined, outcome: string | undefined, gaveUp: boolean): PaymentView {
  const st = (status || '').toLowerCase();
  if (st === 'paid') return 'paid';
  if (st === 'refunded' || st === 'partially_refunded' || st === 'chargeback') return 'refunded';
  if (st === 'failed' || st === 'cancelled' || st === 'expired') return 'failed';
  if (st === 'review') return 'review';
  if (st === 'awaiting_transfer' || (!st && outcome === 'transfer')) return 'transfer';
  if (st === 'pending' && outcome === 'fail' && gaveUp) return 'failed';
  return 'pending';
}
