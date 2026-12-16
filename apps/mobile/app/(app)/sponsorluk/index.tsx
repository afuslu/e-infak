import React, { useState } from 'react';
import { Text, View } from 'react-native';
import { Stack, useRouter } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { af } from '@/lib/api';
import { call, date, money } from '@/lib/format';
import { useDebounced } from '@/lib/paged';
import { Badge, Btn, Card, Chips, Empty, QueryView, Row, Screen, SearchBar, Sheet, Stat, useUi } from '@/components/ui';
import { confirm, notify, notifyError } from '@/components/toast';
import { space } from '@/theme';

type Pledge = {
  id: string; kind_label: string; title: string | null; donor_id: string; donor_name: string | null; donor_phone: string | null;
  beneficiary_name: string | null; campaign_title: string | null; installment_amount_cents: number; currency: string;
  installment_count: number; start_date: string; status: string; paid_count: number; paid_cents: number;
};
type Beneficiary = {
  id: string; kind_label: string; code: string | null; full_name: string; city: string | null; school: string | null;
  guardian_name: string | null; guardian_phone: string | null; monthly_need_cents: number; status: string; active_pledges: number; sponsors: string[];
};
type Summary = { active_pledges: number; due_this_month: { count: number; amount_cents: number }; paid_this_month: { count: number; amount_cents: number };
  overdue: { count: number; amount_cents: number }; sponsored_beneficiaries: number; waiting_beneficiaries: number };

/** Sponsorluklar (taahhütler) ve sponsor bekleyen öğrenci / yetim / hocalar. */
export default function Sponsorship() {
  const ui = useUi();
  const router = useRouter();
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<'pledges' | 'beneficiaries'>('pledges');
  const [status, setStatus] = useState('active');
  const [term, setTerm] = useState('');
  const q = useDebounced(term);
  const [open, setOpen] = useState<Pledge | null>(null);
  const summary = useQuery({ queryKey: ['pledges-summary'], queryFn: () => af<Summary>('/pledges/summary') });
  const pledges = useQuery({ queryKey: ['pledges', status], enabled: tab === 'pledges',
    queryFn: () => af<Pledge[]>('/pledges', { query: { status } }) });
  const fold = (v: string | null | undefined) => (v || '').toLocaleLowerCase('tr');
  const matches = (p: Pledge) => !q.trim() || [p.donor_name, p.donor_phone, p.beneficiary_name, p.campaign_title].some((v) => fold(v).includes(fold(q.trim())));
  const people = useQuery({ queryKey: ['beneficiaries', q], enabled: tab === 'beneficiaries',
    queryFn: () => af<Beneficiary[]>('/beneficiaries', { query: { q: q.trim() || undefined } }) });

  const cancel = async (p: Pledge) => {
    if (!(await confirm('Sponsorluk sonlandırılsın mı?', 'Kalan taksitler iptal edilir; ödenenler kalır.', 'Sonlandır', true))) return;
    try {
      await af(`/pledges/${p.id}/status`, { method: 'PUT', body: { status: 'cancelled' } });
      setOpen(null);
      queryClient.invalidateQueries({ queryKey: ['pledges'] });
      queryClient.invalidateQueries({ queryKey: ['pledges-summary'] });
      notify('Sponsorluk sonlandırıldı.');
    } catch (e) {
      notifyError(e);
    }
  };

  const s = summary.data;
  return (
    <Screen onRefresh={() => { summary.refetch(); (tab === 'pledges' ? pledges : people).refetch(); }} refreshing={pledges.isRefetching || people.isRefetching}>
      <Stack.Screen options={{ title: 'Sponsorluk' }} />
      {s ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
          <Stat label="Aktif sponsorluk" value={String(s.active_pledges)} />
          <Stat label="Bu ay tahsil" value={money(s.paid_this_month.amount_cents)} sub={`${s.paid_this_month.count} / ${s.due_this_month.count} taksit`} />
          <Stat label="Geciken" value={money(s.overdue.amount_cents)} sub={`${s.overdue.count} taksit`} />
          <Stat label="Sponsor bekleyen" value={String(s.waiting_beneficiaries)} sub={`${s.sponsored_beneficiaries} kişinin sponsoru var`} />
        </View>
      ) : null}
      <Chips options={[{ value: 'pledges' as const, label: 'Sponsorluklar' }, { value: 'beneficiaries' as const, label: 'Öğrenci / yetimler' }]} value={tab} onChange={setTab} />
      <SearchBar value={term} onChangeText={setTerm} placeholder={tab === 'pledges' ? 'Bağışçı, öğrenci' : 'Ad, kod, okul'} />
      {tab === 'pledges' ? (
        <>
          <Chips options={[{ value: 'active', label: 'Aktif' }, { value: 'completed', label: 'Tamamlanan' }, { value: 'cancelled', label: 'Sonlanan' }]} value={status} onChange={setStatus} />
          <QueryView query={pledges}>
            {(all) => { const rows = all.filter(matches); return rows.length ? rows.map((p) => (
              <Card key={p.id} onPress={() => setOpen(p)}>
                <View style={[ui.rowGap, { justifyContent: 'space-between' }]}>
                  <Text style={[ui.text, { fontWeight: '700', flex: 1 }]} numberOfLines={1}>{p.donor_name || '—'}</Text>
                  <Text style={ui.amount}>{money(p.installment_amount_cents, p.currency)}/ay</Text>
                </View>
                <Text style={ui.muted} numberOfLines={1}>{p.kind_label}{p.beneficiary_name ? ` · ${p.beneficiary_name}` : p.campaign_title ? ` · ${p.campaign_title}` : ''}</Text>
                <Text style={[ui.muted, { fontSize: 12 }]}>{p.paid_count}/{p.installment_count} taksit ödendi · başlangıç {date(p.start_date)}</Text>
              </Card>
            )) : <Empty title="Sponsorluk yok" />; }}
          </QueryView>
        </>
      ) : (
        <QueryView query={people}>
          {(rows) => rows.length ? rows.map((b) => (
            <Card key={b.id}>
              <View style={[ui.rowGap, { justifyContent: 'space-between' }]}>
                <Text style={[ui.text, { fontWeight: '700', flex: 1 }]} numberOfLines={1}>{b.full_name}{b.code ? ` (${b.code})` : ''}</Text>
                <Badge label={b.active_pledges ? `${b.active_pledges} sponsor` : 'Sponsor bekliyor'} tone={b.active_pledges ? 'ok' : 'warn'} />
              </View>
              <Text style={ui.muted}>{b.kind_label}{b.school ? ` · ${b.school}` : ''}{b.city ? ` · ${b.city}` : ''}</Text>
              {b.monthly_need_cents ? <Text style={[ui.muted, { fontSize: 12 }]}>Aylık ihtiyaç {money(b.monthly_need_cents)}{b.sponsors.length ? ` · ${b.sponsors.join(', ')}` : ''}</Text> : null}
              {b.guardian_phone ? <Btn title={`Veli: ${b.guardian_name || b.guardian_phone}`} variant="ghost" small onPress={() => call(b.guardian_phone!)} /> : null}
            </Card>
          )) : <Empty title="Kayıt yok" />}
        </QueryView>
      )}
      <Sheet visible={!!open} onClose={() => setOpen(null)} title={open?.title || open?.kind_label || ''}
        footer={open ? (
          <View style={{ gap: space.sm }}>
            <Btn title="Bağışçı kartı" variant="outline" onPress={() => { const id = open.donor_id; setOpen(null); router.push(`/bagisci/${id}`); }} />
            {open.donor_phone ? <Btn title="Ara" variant="outline" onPress={() => call(open.donor_phone!)} /> : null}
            {open.status === 'active' ? <Btn title="Sponsorluğu sonlandır" variant="ghost" onPress={() => cancel(open)} /> : null}
          </View>
        ) : undefined}>
        {open ? (
          <>
            <Row label="Bağışçı" value={open.donor_name || '—'} />
            {open.beneficiary_name ? <Row label="Kime" value={open.beneficiary_name} /> : null}
            {open.campaign_title ? <Row label="Kampanya" value={open.campaign_title} /> : null}
            <Row label="Taksit" value={`${money(open.installment_amount_cents, open.currency)} × ${open.installment_count}`} />
            <Row label="Ödenen" value={`${open.paid_count} taksit · ${money(open.paid_cents, open.currency)}`} />
            <Row label="Başlangıç" value={date(open.start_date)} />
          </>
        ) : null}
      </Sheet>
    </Screen>
  );
}
