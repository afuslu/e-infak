import React, { useState } from 'react';
import { Text, View } from 'react-native';
import { Stack } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { af } from '@/lib/api';
import { call, date, money } from '@/lib/format';
import { Badge, Btn, Card, Chips, Empty, QueryView, Screen, SectionTitle, useUi } from '@/components/ui';
import { confirm, notify, notifyError } from '@/components/toast';

type Pkg = { id: string; name: string; contents: string | null; unit_cost_cents: number; stock: number; is_active: boolean; funded_packages: number; planned: number; delivered: number };
type Dist = { id: string; package_name: string; recipient_name: string | null; recipient_phone: string | null; recipient_address: string | null;
  region_name: string | null; quantity: number; status: 'planned' | 'delivered' | 'cancelled'; planned_date: string | null; delivered_at: string | null };

/** Kumanya / gıda kolisi: paketler, stok ve dağıtım listesi; sahada "teslim edildi" işaretlenir. */
export default function AidPackages() {
  const ui = useUi();
  const queryClient = useQueryClient();
  const [status, setStatus] = useState<Dist['status']>('planned');
  const packages = useQuery({ queryKey: ['aid-packages'], queryFn: () => af<Pkg[]>('/aid-packages') });
  const dists = useQuery({ queryKey: ['aid-distributions', status], queryFn: () => af<Dist[]>('/aid-distributions', { query: { status } }) });

  const mark = async (d: Dist, next: Dist['status']) => {
    if (next === 'cancelled' && !(await confirm('Dağıtım iptal edilsin mi?', `${d.recipient_name || ''} · ${d.package_name}`, 'İptal et', true))) return;
    try {
      await af('/aid-distributions/status', { method: 'POST', body: { ids: [d.id], status: next } });
      ['aid-distributions', 'aid-packages'].forEach((key) => queryClient.invalidateQueries({ queryKey: [key] }));
      notify(next === 'delivered' ? 'Teslim edildi olarak işaretlendi.' : next === 'planned' ? 'Yeniden planlandı.' : 'İptal edildi.');
    } catch (e) {
      notifyError(e);
    }
  };

  return (
    <Screen onRefresh={() => { packages.refetch(); dists.refetch(); }} refreshing={dists.isRefetching}>
      <Stack.Screen options={{ title: 'Kumanya / yardım kolisi' }} />
      <SectionTitle>Paketler</SectionTitle>
      <QueryView query={packages}>
        {(rows) => rows.filter((p) => p.is_active).length ? <>{rows.filter((p) => p.is_active).map((p) => (
          <Card key={p.id}>
            <View style={[ui.rowGap, { justifyContent: 'space-between' }]}>
              <Text style={[ui.text, { fontWeight: '700', flex: 1 }]}>{p.name}</Text>
              <Text style={ui.amount}>{money(p.unit_cost_cents)}</Text>
            </View>
            {p.contents ? <Text style={ui.muted} numberOfLines={2}>{p.contents}</Text> : null}
            <Text style={[ui.muted, { fontSize: 12 }]}>Stok {p.stock} · bağışla karşılanan {p.funded_packages} · planlı {p.planned} · teslim {p.delivered}</Text>
          </Card>
        ))}</> : <Empty title="Paket yok" text="Paketler web panelinden tanımlanır." />}
      </QueryView>
      <SectionTitle>Dağıtımlar</SectionTitle>
      <Chips options={[{ value: 'planned' as const, label: 'Planlı' }, { value: 'delivered' as const, label: 'Teslim edildi' }, { value: 'cancelled' as const, label: 'İptal' }]} value={status} onChange={setStatus} />
      <QueryView query={dists}>
        {(rows) => rows.length ? <>{rows.map((d) => (
          <Card key={d.id}>
            <View style={[ui.rowGap, { justifyContent: 'space-between' }]}>
              <Text style={[ui.text, { fontWeight: '700', flex: 1 }]} numberOfLines={1}>{d.recipient_name || '—'}</Text>
              <Badge label={`${d.quantity} × ${d.package_name}`} tone="info" />
            </View>
            {d.recipient_address ? <Text style={ui.muted} numberOfLines={2}>{d.recipient_address}</Text> : null}
            <Text style={[ui.muted, { fontSize: 12 }]}>{d.region_name || ''}{d.planned_date ? ` · plan ${date(d.planned_date)}` : ''}{d.delivered_at ? ` · teslim ${date(d.delivered_at)}` : ''}</Text>
            <View style={ui.wrapGap}>
              {d.recipient_phone ? <Btn title="Ara" variant="ghost" small onPress={() => call(d.recipient_phone!)} /> : null}
              {d.status === 'planned' ? <Btn title="Teslim edildi" small onPress={() => mark(d, 'delivered')} /> : null}
              {d.status === 'planned' ? <Btn title="İptal" variant="ghost" small onPress={() => mark(d, 'cancelled')} /> : null}
              {d.status !== 'planned' ? <Btn title="Yeniden planla" variant="ghost" small onPress={() => mark(d, 'planned')} /> : null}
            </View>
          </Card>
        ))}</> : <Empty title="Dağıtım yok" />}
      </QueryView>
    </Screen>
  );
}
