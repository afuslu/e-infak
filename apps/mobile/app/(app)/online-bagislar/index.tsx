import React, { useState } from 'react';
import { Text, View } from 'react-native';
import { Stack, useRouter } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/context/AuthContext';
import { api, af } from '@/lib/api';
import { can } from '@/lib/access';
import { dateTime, money } from '@/lib/format';
import { useDebounced } from '@/lib/paged';
import { Badge, Btn, Card, Chips, Empty, QueryView, Row, Screen, SearchBar, Sheet, useUi } from '@/components/ui';
import { confirm, notify, notifyError } from '@/components/toast';
import { space } from '@/theme';

type Line = { id: string; campaign_title: string | null; amount_cents: number; currency: string; quantity?: number; intent?: string | null; on_behalf_of: string | null; status: string };
type Row_ = Line & {
  receipt_number: string; donor_id: string; donor_name: string; donor_phone: string | null; paid_at: string;
  transaction_id: string | null; issued_by_name: string | null; donor_message: string | null; lines?: Line[];
};
const STATUS = [
  { value: 'confirmed', label: 'Başarılı' }, { value: 'refunded', label: 'İade' }, { value: 'failed', label: 'Başarısız' }, { value: 'pending', label: 'Bekliyor' },
];
const TONE: Record<string, 'ok' | 'info' | 'danger' | 'warn'> = { confirmed: 'ok', refunded: 'info', failed: 'danger', pending: 'warn' };

/** Online (kart) bağışlar: makbuz başına bir satır, sepet kalemleri ayrıntıda; bankadan iade. */
export default function OnlineDonations() {
  const router = useRouter();
  const ui = useUi();
  const { access } = useAuth();
  const queryClient = useQueryClient();
  const [status, setStatus] = useState('confirmed');
  const [term, setTerm] = useState('');
  const q = useDebounced(term);
  const [open, setOpen] = useState<Row_ | null>(null);
  const [busy, setBusy] = useState(false);
  const query = useQuery({
    queryKey: ['online-donations', status, q],
    queryFn: () => af<{ total: number; items: Row_[]; totals?: { currency: string; amount_cents: number }[] }>('/donations', {
      query: { payment_method: 'credit_card', issued_by: 'pos', group: true, status, q: q.trim() || undefined, page_size: 100 },
    }),
  });
  const canRefund = can(access, 'receipts.cancel');

  const refund = async (r: Row_) => {
    const total = (r.lines?.length ? r.lines : [r]).reduce((s, l) => s + l.amount_cents, 0);
    if (!(await confirm('Banka üzerinden iade edilsin mi?', `${r.receipt_number} · ${money(total, r.currency)}\nPara karta geri gönderilir ve makbuz "İade" olur. Bu işlem geri alınamaz.`, 'İade et', true))) return;
    setBusy(true);
    try {
      await api(`/admin/donations/${r.id}/refund`, { method: 'POST' });
      setOpen(null);
      ['online-donations', 'donations', 'inflow', 'stats'].forEach((key) => queryClient.invalidateQueries({ queryKey: [key] }));
      notify('İade bankaya iletildi.');
    } catch (e) {
      notifyError(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen onRefresh={() => query.refetch()} refreshing={query.isRefetching}>
      <Stack.Screen options={{ title: 'Online bağışlar' }} />
      <Chips options={STATUS} value={status} onChange={setStatus} />
      <SearchBar value={term} onChangeText={setTerm} placeholder="Bağışçı, makbuz, işlem no" />
      <QueryView query={query}>
        {(data) => data.items.length ? (
          <>
            <Text style={ui.muted}>{data.total} makbuz{data.totals?.length ? ` · ${data.totals.map((t) => money(t.amount_cents, t.currency)).join(' + ')}` : ''}</Text>
            {data.items.map((r) => (
              <Card key={r.id} onPress={() => setOpen(r)}>
                <View style={[ui.rowGap, { justifyContent: 'space-between' }]}>
                  <Text style={[ui.text, { fontWeight: '700', flex: 1 }]} numberOfLines={1}>{r.donor_name}</Text>
                  <Text style={ui.amount}>{money(r.amount_cents, r.currency)}</Text>
                </View>
                <Text style={ui.muted} numberOfLines={1}>{r.lines?.length ? r.lines.map((l) => l.campaign_title).join(', ') : r.campaign_title}</Text>
                <View style={ui.wrapGap}>
                  <Badge label={STATUS.find((s) => s.value === r.status)?.label || r.status} tone={TONE[r.status] || 'muted'} />
                  <Text style={[ui.muted, { fontSize: 12 }]}>{r.receipt_number} · {dateTime(r.paid_at)}</Text>
                </View>
              </Card>
            ))}
          </>
        ) : <Empty title="Kayıt yok" text="Bu durumda online bağış bulunamadı." />}
      </QueryView>

      <Sheet visible={!!open} onClose={() => setOpen(null)} title={open ? `Makbuz ${open.receipt_number}` : ''}
        footer={open ? (
          <View style={{ gap: space.sm }}>
            <Btn title="Bağışçı kartı" variant="outline" onPress={() => { const id = open.donor_id; setOpen(null); router.push(`/bagisci/${id}`); }} />
            {canRefund && open.status === 'confirmed' ? <Btn title="Bankadan iade et" variant="ghost" loading={busy} onPress={() => refund(open)} /> : null}
          </View>
        ) : undefined}>
        {open ? (
          <>
            <Row label="Bağışçı" value={open.donor_name} />
            {open.donor_phone ? <Row label="Telefon" value={open.donor_phone} /> : null}
            <Row label="Tarih" value={dateTime(open.paid_at)} />
            {open.transaction_id ? <Row label="İşlem no" value={open.transaction_id} /> : null}
            {open.issued_by_name ? <Row label="Personel" value={open.issued_by_name} /> : null}
            <Text style={[ui.muted, { fontWeight: '700' }]}>Sepet</Text>
            {(open.lines?.length ? open.lines : [open]).map((l) => (
              <Card key={l.id}>
                <View style={[ui.rowGap, { justifyContent: 'space-between' }]}>
                  <Text style={[ui.text, { flex: 1 }]}>{l.campaign_title}{l.quantity && l.quantity > 1 ? ` × ${l.quantity}` : ''}</Text>
                  <Text style={ui.amount}>{money(l.amount_cents, l.currency)}</Text>
                </View>
                {l.intent ? <Text style={ui.muted}>Niyet: {l.intent}</Text> : null}
                {l.on_behalf_of ? <Text style={ui.muted}>Adına: {l.on_behalf_of}</Text> : null}
              </Card>
            ))}
            {open.donor_message ? <Text style={ui.muted}>Not: {open.donor_message}</Text> : null}
          </>
        ) : null}
      </Sheet>
    </Screen>
  );
}
