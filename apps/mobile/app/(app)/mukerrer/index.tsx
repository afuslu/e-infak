import React, { useState } from 'react';
import { Text, View } from 'react-native';
import { Stack, useRouter } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/context/AuthContext';
import { af } from '@/lib/api';
import { can } from '@/lib/access';
import { date, money } from '@/lib/format';
import { Badge, Btn, Card, Empty, ListItem, Notice, QueryView, Screen, SwitchRow, useUi } from '@/components/ui';
import { confirm, notify, notifyError } from '@/components/toast';

type Brief = { id: string; full_name: string; phone: string | null; email: string | null; city: string | null; total_donations: number;
  total_donated_cents: number; last_donation_at: string | null; created_at: string };
type Group = { reasons: string[]; donors: Brief[] };

/** Aynı telefon / e-posta / TC ile açılmış bağışçı kartları; hedef kartı seçip birleştir. */
export default function DuplicateDonors() {
  const ui = useUi();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { access } = useAuth();
  const [names, setNames] = useState(false);
  const [targets, setTargets] = useState<Record<number, string>>({});
  const query = useQuery({ queryKey: ['donor-duplicates', names], queryFn: () => af<{ groups: Group[]; group_count: number }>('/donors/duplicates', { query: { include_names: names || undefined } }) });
  const canMerge = can(access, 'donors.merge');

  const merge = async (i: number, g: Group) => {
    const target = targets[i] || g.donors[0].id;
    const sources = g.donors.filter((d) => d.id !== target);
    const name = g.donors.find((d) => d.id === target)?.full_name;
    if (!(await confirm(`${sources.length} kart "${name}" kartına birleştirilsin mi?`, 'Bağışlar, notlar ve sponsorluklar hedef karta taşınır, diğer kartlar silinir. Geri alınamaz.', 'Birleştir', true))) return;
    try {
      const r = await af<{ merged: number }>('/donors/merge', { method: 'POST', body: { target_id: target, source_ids: sources.map((d) => d.id) } });
      queryClient.invalidateQueries({ queryKey: ['donor-duplicates'] });
      queryClient.invalidateQueries({ queryKey: ['donors'] });
      notify(`${r.merged} kart birleştirildi.`);
    } catch (e) {
      notifyError(e);
    }
  };

  return (
    <Screen onRefresh={() => query.refetch()} refreshing={query.isRefetching}>
      <Stack.Screen options={{ title: 'Mükerrer bağışçılar' }} />
      {!canMerge ? <Notice tone="warn" text="Listeyi görebilirsiniz; birleştirme yetkiniz yok." /> : null}
      <SwitchRow label="Aynı ad soyadları da göster" value={names} onValueChange={setNames} />
      <QueryView query={query}>
        {(d) => d.groups.length ? (
          <>
            <Text style={ui.muted}>{d.group_count} grup</Text>
            {d.groups.map((g, i) => {
              const target = targets[i] || g.donors[0].id;
              return (
                <Card key={g.donors.map((x) => x.id).join('-')}>
                  <View style={ui.wrapGap}>{g.reasons.map((r) => <Badge key={r} label={`Aynı ${r}`} tone="warn" />)}</View>
                  {g.donors.map((x) => (
                    <ListItem key={x.id} title={`${x.id === target ? '● ' : ''}${x.full_name}`}
                      subtitle={[x.phone, x.city, `${x.total_donations} bağış · ${money(x.total_donated_cents)}`, x.last_donation_at ? `son ${date(x.last_donation_at)}` : null].filter(Boolean).join(' · ')}
                      onPress={() => (canMerge ? setTargets((t) => ({ ...t, [i]: x.id })) : router.push(`/bagisci/${x.id}`))} />
                  ))}
                  {canMerge ? <Btn title="Seçili karta (●) birleştir" small onPress={() => merge(i, g)} /> : null}
                </Card>
              );
            })}
          </>
        ) : <Empty title="Mükerrer kart yok" />}
      </QueryView>
    </Screen>
  );
}
