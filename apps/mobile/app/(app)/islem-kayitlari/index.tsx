import React, { useState } from 'react';
import { Text, View } from 'react-native';
import { Stack, useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { af } from '@/lib/api';
import { dateTime } from '@/lib/format';
import { useDebounced } from '@/lib/paged';
import { Card, Chips, Empty, QueryView, Screen, SearchBar, useUi } from '@/components/ui';

type Log = { id: string; action: string; label: string; details: Record<string, unknown>; user: string; created_at: string; donor_id: string | null };

const summary = (d: Record<string, unknown>) => Object.entries(d || {})
  .filter(([, v]) => v !== null && v !== '' && (typeof v !== 'object' || Array.isArray(v)))
  .slice(0, 4).map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join(', ') : String(v)}`).join(' · ');

/** İşlem geçmişi (kim, ne zaman, ne yaptı) ve dışa aktarımlar (kim hangi listeyi indirdi). */
export default function ActivityLogs() {
  const ui = useUi();
  const router = useRouter();
  const [kind, setKind] = useState<'all' | 'exports'>('all');
  const [term, setTerm] = useState('');
  const q = useDebounced(term);
  const query = useQuery({
    queryKey: ['activity-logs', kind, q],
    queryFn: () => af<{ total: number; items: Log[] }>('/activity-logs', { query: { q: kind === 'exports' ? 'disa_aktar' : q.trim() || undefined, page_size: 100 } }),
  });
  return (
    <Screen onRefresh={() => query.refetch()} refreshing={query.isRefetching}>
      <Stack.Screen options={{ title: 'İşlem geçmişi' }} />
      <Chips options={[{ value: 'all' as const, label: 'Tüm işlemler' }, { value: 'exports' as const, label: 'Dışa aktarımlar' }]} value={kind} onChange={setKind} />
      {kind === 'all' ? <SearchBar value={term} onChangeText={setTerm} placeholder="İşlem, kullanıcı" /> : null}
      <QueryView query={query}>
        {(d) => d.items.length ? (
          <>
            <Text style={ui.muted}>{d.total} kayıt</Text>
            {d.items.map((l) => (
              <Card key={l.id} onPress={l.donor_id ? () => router.push(`/bagisci/${l.donor_id}`) : undefined}>
                <View style={[ui.rowGap, { justifyContent: 'space-between' }]}>
                  <Text style={[ui.text, { fontWeight: '700', flex: 1 }]} numberOfLines={1}>{l.label}</Text>
                </View>
                <Text style={[ui.muted, { fontSize: 12 }]}>{l.user} · {dateTime(l.created_at)}</Text>
                {summary(l.details) ? <Text style={ui.muted} numberOfLines={2}>{summary(l.details)}</Text> : null}
              </Card>
            ))}
          </>
        ) : <Empty title="Kayıt yok" />}
      </QueryView>
    </Screen>
  );
}
