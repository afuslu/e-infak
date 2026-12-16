import { useCallback } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Href, useRouter } from 'expo-router';
import { notify } from '@/components/toast';
import { useCart } from '@/context/CartContext';
import { needsChoice } from '@/lib/donationOptions';
import { fetchCampaigns, type PublicCampaign, type SupportedCurrency } from '@/api/public';
import { isKnown, routeOf } from './actions';
import type { AppAction } from './types';
import { useAction, usePreview } from './useAppDesign';

export const useCampaigns = () =>
  useQuery({ queryKey: ['public', 'campaigns', 'active'], queryFn: () => fetchCampaigns({ page_size: 100 }) });

export const percent = (c: PublicCampaign) =>
  c.show_collected !== false && c.target_cents && c.target_cents > 0
    ? Math.min(100, Math.round(((c.collected_cents || 0) * 100) / c.target_cents))
    : null;

type DonateOptions = {
  /** Bağlı kampanya (kimlik); düğmenin eyleminden önce gelir. */
  campaignId?: string;
  monthly?: boolean;
};

/** Tutarı bağış ekranına taşır. Bloğun düğmesi bir kampanyaya bağlıysa o kampanya açılır. */
export function useDonateAmount() {
  const router = useRouter();
  const open = useAction();
  const preview = usePreview();
  const { data: campaigns } = useCampaigns();
  return useCallback(
    (amount: number, action?: AppAction | null, currency: SupportedCurrency = 'TRY', options: DonateOptions = {}) => {
      if (preview) return preview.blocked('Önizlemede bu ekran açılmaz.');
      const linked = options.campaignId ? campaigns?.find((c) => c.id === options.campaignId) : undefined;
      const target: AppAction = linked ? { type: 'campaign', target: linked.slug }
        : isKnown(action) ? action : { type: 'screen', target: 'bagis-yap' };
      const donates = target.type === 'campaign' || (target.type === 'screen' && target.target === 'bagis-yap');
      if (!donates || !(amount > 0)) return open(target);
      router.push(`${routeOf(target)}?tutar=${Math.round(amount * 100)}&para=${currency}${options.monthly ? '&aylik=1' : ''}` as Href);
    },
    [router, open, preview, campaigns],
  );
}

/** Kampanyayı tek dokunuşla sepete ekler; `cents` TL'dir. Tutar belli değilse kampanya sayfası açılır. */
export function useQuickAdd() {
  const { addItem, currency } = useCart();
  const open = useAction();
  const preview = usePreview();
  return (c: PublicCampaign, cents?: number) => {
    if (preview) return preview.blocked('Önizlemede sepete eklenmez.');
    const amount = cents || c.suggested_amounts_cents?.[0] || c.reference_amounts?.TRY;
    // Sepet dövizdeyken TL tutarı eklenemez; kampanya sayfası doğru tutarı gösterir.
    if (needsChoice(c) || c.checkout_fields_schema?.some((f) => f.required) || !amount || currency !== 'TRY') {
      return open({ type: 'campaign', target: c.slug });
    }
    addItem({
      campaign_id: c.id,
      campaign_slug: c.slug,
      campaign_title: c.title,
      cover_image_url: c.cover_image_url,
      unit_amount_cents: amount,
      quantity: 1,
    });
    notify(`${c.title} bağış sepetine eklendi.`);
  };
}
