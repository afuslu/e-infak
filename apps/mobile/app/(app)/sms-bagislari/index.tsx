import React, { useState } from 'react';
import { Text, View } from 'react-native';
import { Stack, useRouter } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { af } from '@/lib/api';
import { dateTime, money } from '@/lib/format';
import { useDebounced } from '@/lib/paged';
import { useCampaignOptions } from '@/api/hooks';
import { Badge, Btn, Card, Chips, Empty, QueryView, Screen, SearchBar, Select, Sheet, Stat, useUi } from '@/components/ui';
import { confirm, notify, notifyError } from '@/components/toast';
import { space } from '@/theme';

type Rec = { id: string; ref: string; phone: string | null; amount_cents: number; keyword: string | null; operator: string | null; received_at: string | null;
  status: 'recorded' | 'unmatched' | 'ignored' | 'error'; error: string | null; campaign_title: string | null; donor_id: string | null; donor_name: string | null };
type Stats = { count: number; total_cents: number; unmatched: number; keywords: { keyword: string; count: number; total_cents: number }[] };
const STATUS = [
  { value: 'unmatched' as const, label: 'Eşleşmedi' }, { value: 'recorded' as const, label: 'Kaydedildi' },
  { value: 'ignored' as const, label: 'Yok sayıldı' }, { value: 'error' as const, label: 'Hata' },
];

/** Kısa mesajla gelen bağışlar: anahtar kelimesi tanınmayanlar bir kampanyaya atanır ya da yok sayılır. */
export default function SmsDonations() {
  const ui = useUi();
  const router = useRouter();
  const queryClient = useQueryClient();
  const campaigns = useCampaignOptions();
  const [status, setStatus] = useState<Rec['status']>('unmatched');
  const [term, setTerm] = useState('');
  const q = useDebounced(term);
  const [open, setOpen] = useState<Rec | null>(null);
  const [campaignId, setCampaignId] = useState<string | null>(null);
  const stats = useQuery({ queryKey: ['sms-donation-stats'], queryFn: () => af<Stats>('/sms-donations/stats', { query: { days: 30 } }) });
  const query = useQuery({ queryKey: ['sms-donations', status, q],
    queryFn: () => af<{ total: number; items: Rec[] }>('/sms-donations/records', { query: { status, q: q.trim() || undefined, days: 365, page_size: 100 } }) });
  const refresh = () => ['sms-donations', 'sms-donation-stats'].forEach((key) => queryClient.invalidateQueries({ queryKey: [key] }));

  const assign = async () => {
    if (!open || !campaignId) return notify('Kampanya seçin.', 'error');
    try {
      await af(`/sms-donations/records/${open.id}/assign`, { method: 'POST', body: { campaign_id: campaignId } });
      setOpen(null);
      refresh();
      notify('Bağış kaydedildi.');
    } catch (e) {
      notifyError(e);
    }
  };
  const ignore = async (r: Rec) => {
    if (!(await confirm('Bu SMS yok sayılsın mı?', `${r.phone || ''} · ${money(r.amount_cents)}`, 'Yok say', true))) return;
    try {
      await af(`/sms-donations/records/${r.id}/ignore`, { method: 'POST' });
      setOpen(null);
      refresh();
    } catch (e) {
      notifyError(e);
    }
  };

  const s = stats.data;
  return (
    <Screen onRefresh={() => { stats.refetch(); query.refetch(); }} refreshing={query.isRefetching}>
      <Stack.Screen options={{ title: 'SMS bağışları' }} />
      {s ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
          <Stat label="Son 30 gün" value={money(s.total_cents)} sub={`${s.count} SMS`} />
          <Stat label="Eşleşmeyen" value={String(s.unmatched)} />
        </View>
      ) : null}
      <Chips options={STATUS} value={status} onChange={setStatus} />
      <SearchBar value={term} onChangeText={setTerm} placeholder="Telefon, anahtar kelime" />
      <QueryView query={query}>
        {(d) => d.items.length ? <>{d.items.map((r) => (
          <Card key={r.id} onPress={r.status === 'unmatched' ? () => { setOpen(r); setCampaignId(null); } : r.donor_id ? () => router.push(`/bagisci/${r.donor_id}`) : undefined}>
            <View style={[ui.rowGap, { justifyContent: 'space-between' }]}>
              <Text style={[ui.text, { fontWeight: '700', flex: 1 }]} numberOfLines={1}>{r.donor_name || r.phone || '—'}</Text>
              <Text style={ui.amount}>{money(r.amount_cents)}</Text>
            </View>
            <View style={ui.wrapGap}>
              {r.keyword ? <Badge label={r.keyword} tone="info" /> : null}
              {r.campaign_title ? <Text style={ui.muted}>{r.campaign_title}</Text> : null}
            </View>
            <Text style={[ui.muted, { fontSize: 12 }]}>{dateTime(r.received_at)}{r.operator ? ` · ${r.operator}` : ''}</Text>
            {r.error ? <Text style={[ui.muted, { fontSize: 12 }]}>{r.error}</Text> : null}
          </Card>
        ))}</> : <Empty title="Kayıt yok" />}
      </QueryView>
      <Sheet visible={!!open} onClose={() => setOpen(null)} title={open ? `${money(open.amount_cents)} SMS bağışı` : ''}
        footer={open ? (
          <View style={{ gap: space.sm }}>
            <Btn title="Kampanyaya ata ve kaydet" onPress={assign} />
            <Btn title="Yok say" variant="ghost" onPress={() => ignore(open)} />
          </View>
        ) : undefined}>
        {open ? (
          <>
            <Text style={ui.text}>{open.phone} · “{open.keyword || 'anahtar kelime yok'}”</Text>
            <Select label="Kampanya" value={campaignId} options={campaigns} onChange={setCampaignId} searchable />
          </>
        ) : null}
      </Sheet>
    </Screen>
  );
}
