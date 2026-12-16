import React, { useState } from 'react';
import { Text, View } from 'react-native';
import { Stack, useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { af } from '@/lib/api';
import { call, dateTime, money } from '@/lib/format';
import { Badge, Btn, Card, Chips, Empty, QueryView, Screen, SectionTitle, Stat, useUi } from '@/components/ui';
import { notify, notifyError } from '@/components/toast';
import { space } from '@/theme';

type Call = { id: string; direction: 'in' | 'out'; phone: string | null; status: string; status_label: string; talk_seconds: number | null;
  note: string | null; donor_id: string | null; donor_name: string | null; started_by: string | null; started_at: string | null };
type Stats = { incoming: number; outgoing: number; missed: number; talk_seconds: number };
type QueueItem = { donor_id: string; full_name: string; phone: string; city: string | null; priority: 'high' | 'medium' | 'normal'; category: string;
  reasons: string[]; suggested_script: string; total_cents: number; days_since_last: number | null; last_campaign: string | null };
type Account = { configured: boolean; my_extension: string | null };
const mins = (s: number) => `${Math.floor(s / 60)} dk ${s % 60} sn`;

/** Santral: aranacaklar (akıllı sıra), son çağrılar; santral kuruluysa dahiliden arar, değilse telefondan. */
export default function CallCenter() {
  const ui = useUi();
  const router = useRouter();
  const [tab, setTab] = useState<'queue' | 'calls'>('queue');
  const [missed, setMissed] = useState(false);
  const account = useQuery({ queryKey: ['call-center-account'], queryFn: () => af<Account>('/call-center/account').catch(() => ({ configured: false, my_extension: null })) });
  const stats = useQuery({ queryKey: ['call-center-stats'], queryFn: () => af<Stats>('/call-center/stats') });
  const queue = useQuery({ queryKey: ['call-center-queue'], enabled: tab === 'queue', queryFn: () => af<{ items: QueueItem[] }>('/call-center/smart-queue') });
  const calls = useQuery({ queryKey: ['call-center-calls', missed], enabled: tab === 'calls',
    queryFn: () => af<{ total: number; items: Call[] }>('/call-center/calls', { query: { days: 7, status: missed ? 'missed' : undefined, page_size: 100 } }) });
  const viaPbx = !!(account.data?.configured && account.data.my_extension);

  const dial = async (phone: string | null, donorId?: string | null) => {
    if (!phone && !donorId) return;
    if (!viaPbx) return phone ? call(phone) : undefined;
    try {
      await af('/call-center/call', { method: 'POST', body: { donor_id: donorId || undefined, phone: phone || undefined } });
      notify(`Santral dahilinizi (${account.data?.my_extension}) çalıyor; açınca karşı taraf aranır.`);
    } catch (e) {
      notifyError(e);
    }
  };

  const s = stats.data;
  return (
    <Screen onRefresh={() => { stats.refetch(); (tab === 'queue' ? queue : calls).refetch(); }} refreshing={queue.isRefetching || calls.isRefetching}>
      <Stack.Screen options={{ title: 'Çağrı merkezi' }} />
      {s ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
          <Stat label="Gelen" value={String(s.incoming)} /><Stat label="Giden" value={String(s.outgoing)} />
          <Stat label="Cevapsız" value={String(s.missed)} /><Stat label="Konuşma" value={mins(s.talk_seconds)} />
        </View>
      ) : null}
      <Text style={ui.muted}>{viaPbx ? `Aramalar santralden, dahili ${account.data?.my_extension} ile yapılır.` : 'Santral dahiliniz yok; aramalar telefonunuzdan yapılır.'}</Text>
      <Chips options={[{ value: 'queue' as const, label: 'Aranacaklar' }, { value: 'calls' as const, label: 'Son çağrılar' }]} value={tab} onChange={setTab} />
      {tab === 'queue' ? (
        <QueryView query={queue}>
          {(d) => d.items.length ? <>{d.items.map((i) => (
            <Card key={i.donor_id} onPress={() => router.push(`/bagisci/${i.donor_id}`)}>
              <View style={[ui.rowGap, { justifyContent: 'space-between' }]}>
                <Text style={[ui.text, { fontWeight: '700', flex: 1 }]}>{i.full_name}</Text>
                <Badge label={i.category} tone={i.priority === 'high' ? 'danger' : i.priority === 'medium' ? 'warn' : 'muted'} />
              </View>
              <Text style={ui.muted}>{i.reasons.join(' · ')}</Text>
              <Text style={[ui.muted, { fontSize: 12 }]}>Toplam {money(i.total_cents)}{i.days_since_last != null ? ` · ${i.days_since_last} gün önce` : ''}{i.last_campaign ? ` · ${i.last_campaign}` : ''}</Text>
              {i.suggested_script ? <Text style={[ui.muted, { fontStyle: 'italic' }]}>“{i.suggested_script}”</Text> : null}
              <Btn title="Ara" small onPress={() => dial(i.phone, i.donor_id)} />
            </Card>
          ))}</> : <Empty title="Aranacak kimse yok" />}
        </QueryView>
      ) : (
        <>
          <Chips options={[{ value: 'all', label: 'Hepsi' }, { value: 'missed', label: 'Cevapsız' }]} value={missed ? 'missed' : 'all'} onChange={(v) => setMissed(v === 'missed')} />
          <QueryView query={calls}>
            {(d) => d.items.length ? <>{d.items.map((c) => (
              <Card key={c.id} onPress={c.donor_id ? () => router.push(`/bagisci/${c.donor_id}`) : undefined}>
                <View style={[ui.rowGap, { justifyContent: 'space-between' }]}>
                  <Text style={[ui.text, { fontWeight: '700', flex: 1 }]} numberOfLines={1}>{c.direction === 'in' ? '↙' : '↗'} {c.donor_name || c.phone || '—'}</Text>
                  <Badge label={c.status_label} tone={c.status === 'missed' ? 'danger' : 'muted'} />
                </View>
                <Text style={[ui.muted, { fontSize: 12 }]}>{dateTime(c.started_at)}{c.talk_seconds ? ` · ${mins(c.talk_seconds)}` : ''}{c.started_by ? ` · ${c.started_by}` : ''}</Text>
                {c.note ? <Text style={ui.muted}>{c.note}</Text> : null}
                {c.phone ? <Btn title="Geri ara" variant="ghost" small onPress={() => dial(c.phone, c.donor_id)} /> : null}
              </Card>
            ))}</> : <Empty title="Çağrı yok" />}
          </QueryView>
        </>
      )}
    </Screen>
  );
}
