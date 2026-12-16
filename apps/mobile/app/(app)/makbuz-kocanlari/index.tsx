import React, { useState } from 'react';
import { Text, View } from 'react-native';
import { Stack } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { af } from '@/lib/api';
import { dateTime, money } from '@/lib/format';
import { Badge, Card, Chips, Empty, QueryView, Row, Screen, Sheet, useUi } from '@/components/ui';

type Book = {
  id: string; series: string; start_no: number; end_no: number; next_no: number; branch: string | null; holder_name: string | null;
  status: 'active' | 'closed'; note: string | null; size: number; used: number; voided: number; remaining: number; next_label: string | null;
};
type Sheet_ = { no: number; label: string; state: 'used' | 'cancelled' | 'voided' | 'gap'; receipt_number?: string; donor_name?: string; amount_cents?: number; currency?: string; paid_at?: string; reason?: string };
const STATE: Record<Sheet_['state'], [string, 'ok' | 'warn' | 'danger' | 'muted']> = {
  used: ['Kullanıldı', 'ok'], cancelled: ['İptal', 'warn'], voided: ['İptal (boş)', 'danger'], gap: ['Boş / atlanmış', 'muted'],
};

/** Kâğıt makbuz koçanları: kimde, kaç yaprak kaldı, hangi yaprak hangi makbuza gitti. */
export default function ReceiptBooks() {
  const ui = useUi();
  const [status, setStatus] = useState<'active' | 'closed'>('active');
  const [open, setOpen] = useState<Book | null>(null);
  const query = useQuery({ queryKey: ['receipt-books', 'all'], queryFn: () => af<Book[]>('/receipt-books') });
  const sheets = useQuery({ queryKey: ['receipt-book-sheets', open?.id], enabled: !!open, queryFn: () => af<{ sheets: Sheet_[] }>(`/receipt-books/${open!.id}/sheets`).then((r) => r.sheets) });

  return (
    <Screen onRefresh={() => query.refetch()} refreshing={query.isRefetching}>
      <Stack.Screen options={{ title: 'Makbuz koçanları' }} />
      <Chips options={[{ value: 'active' as const, label: 'Açık' }, { value: 'closed' as const, label: 'Kapalı' }]} value={status} onChange={setStatus} />
      <QueryView query={query}>
        {(data) => {
          const rows = data.filter((b) => b.status === status);
          return rows.length ? rows.map((b) => (
            <Card key={b.id} onPress={() => setOpen(b)}>
              <View style={[ui.rowGap, { justifyContent: 'space-between' }]}>
                <Text style={[ui.text, { fontWeight: '700', flex: 1 }]}>{b.series} · {b.start_no}–{b.end_no}</Text>
                <Badge label={`${b.remaining} kaldı`} tone={b.remaining ? 'info' : 'muted'} />
              </View>
              <Text style={ui.muted}>{b.holder_name || 'Kimseye verilmedi'}{b.branch ? ` · ${b.branch}` : ''}</Text>
              <Text style={[ui.muted, { fontSize: 12 }]}>{b.used} kullanıldı · {b.voided} iptal{b.next_label ? ` · sıradaki ${b.next_label}` : ''}</Text>
            </Card>
          )) : <Empty title="Koçan yok" text="Koçanlar web panelinden eklenir." />;
        }}
      </QueryView>
      <Sheet visible={!!open} onClose={() => setOpen(null)} title={open ? `${open.series} koçanı` : ''}>
        {open ? (
          <>
            <Row label="Numaralar" value={`${open.start_no}–${open.end_no} (${open.size} yaprak)`} />
            <Row label="Zimmet" value={open.holder_name || '—'} />
            {open.note ? <Row label="Not" value={open.note} /> : null}
            <QueryView query={sheets}>
              {(rows) => <>{rows.filter((s) => s.state !== 'gap' || s.no < open.next_no).map((s) => (
                <View key={s.no} style={[ui.rowGap, { justifyContent: 'space-between', paddingVertical: 4 }]}>
                  <Text style={[ui.text, { width: 90 }]}>{s.label}</Text>
                  <Text style={[ui.muted, { flex: 1 }]} numberOfLines={1}>
                    {s.donor_name ? `${s.donor_name} · ${money(s.amount_cents || 0, s.currency)}` : s.reason || ''}{s.paid_at ? ` · ${dateTime(s.paid_at)}` : ''}
                  </Text>
                  <Badge label={STATE[s.state][0]} tone={STATE[s.state][1]} />
                </View>
              ))}</>}
            </QueryView>
          </>
        ) : null}
      </Sheet>
    </Screen>
  );
}
