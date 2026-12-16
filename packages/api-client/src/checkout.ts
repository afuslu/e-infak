import { useMutation, useQuery } from '@tanstack/react-query'
import { getApiClient } from './client'
import type { CheckoutSessionCreate, CheckoutSessionResponse, CheckoutStatus } from './types'

export function useCreateCheckout() {
  const client = getApiClient()
  return useMutation({
    mutationFn: async (data: CheckoutSessionCreate) => {
      const response = await client.post<CheckoutSessionResponse>('/checkout/sessions', data)
      return response.data
    },
  })
}

export function useCheckoutStatus(checkoutId?: string) {
  const client = getApiClient()
  return useQuery({
    queryKey: ['checkout', checkoutId],
    queryFn: async () => {
      const response = await client.get<CheckoutStatus>(`/checkout/${checkoutId}/status`)
      return response.data
    },
    enabled: Boolean(checkoutId),
    refetchInterval: (query) =>
      ['pending', 'processing'].includes(query.state.data?.status || '') ? 2500 : false,
  })
}

/** Shareholder names a kurban form already put on the cart line (they count as "kimin adına"). */
export function lineHasOwnName(metadata?: Record<string, unknown>): boolean {
  const m = metadata || {}
  const names = m.kurban_names
  return Boolean(
    (Array.isArray(names) && names.some((n) => String(n).trim())) ||
      String(m.hissedarlar ?? '').trim() ||
      String(m.ad_soyad_adina ?? '').trim(),
  )
}

/** Campaigns of these lines that need "kimin adına" (kurban, adak, akika); the server refuses checkout without it. */
export function useOnBehalfRequired(campaignIds: string[]) {
  const client = getApiClient()
  const ids = Array.from(new Set(campaignIds.filter((id) => id && !id.startsWith('preview-')))).sort()
  const query = useQuery({
    queryKey: ['on-behalf-required', ids],
    queryFn: async () => {
      const response = await client.post<{ campaign_ids: string[] }>('/checkout/on-behalf-required', { campaign_ids: ids })
      return new Set(response.data.campaign_ids)
    },
    enabled: ids.length > 0,
    staleTime: 5 * 60_000,
  })
  return query.data ?? new Set<string>()
}
