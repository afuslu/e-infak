import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { af, api } from '@/lib/api';
import { campaignCacheKey, writeOfflineJson } from '@/lib/offlineQueue';
import type { Campaign, StaffUser } from './types';
import { fetchOnBehalfRequired } from './public';

export async function offlineCampaigns(rows: Pick<Campaign, 'id' | 'title' | 'category' | 'campaign_type'>[], key: string) {
  const required = new Set<string>();
  for (let i = 0; i < rows.length; i += 50) {
    if (key !== campaignCacheKey()) return [];
    const ids = await fetchOnBehalfRequired(rows.slice(i, i + 50).map((c) => c.id));
    ids.forEach((id) => required.add(id));
  }
  if (key !== campaignCacheKey()) return [];
  const options = rows.map(({ id, title, category, campaign_type }) => ({
    id, title, category, campaign_type, required: required.has(id),
  }));
  await writeOfflineJson(key, options);
  return options;
}

export function useCampaigns() {
  return useQuery({
    queryKey: ['campaign-options'],
    queryFn: async () => {
      const cache = campaignCacheKey();
      const res = await api<{ items: Campaign[] }>('/campaigns', { query: { page_size: 500 } });
      if (cache && cache === campaignCacheKey() && res?.items?.length) {
        void offlineCampaigns(res.items, cache).catch(() => {});
      }
      return res;
    },
    staleTime: 5 * 60_000,
  });
}

export function useCampaignOptions() {
  const query = useCampaigns();
  return useMemo(() => (query.data?.items || []).map((c) => ({ value: c.id, label: c.title })), [query.data]);
}

export function useStaff(enabled = true) {
  return useQuery({ queryKey: ['staff'], enabled, queryFn: () => af<StaffUser[]>('/users'), staleTime: 60_000 });
}

export function useStaffOptions(enabled = true) {
  const query = useStaff(enabled);
  return useMemo(
    () => (query.data || []).filter((u) => u.is_active).map((u) => ({ value: u.id, label: `${u.first_name} ${u.last_name}`.trim() })),
    [query.data],
  );
}
