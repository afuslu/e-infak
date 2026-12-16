import React, { useState } from 'react';
import { Text, View } from 'react-native';
import { Stack } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { af } from '@/lib/api';
import { call, dateTime, whatsapp } from '@/lib/format';
import { useDebounced } from '@/lib/paged';
import { Badge, Btn, Card, Chips, Empty, Field, QueryView, Row, Screen, SearchBar, Sheet, useUi } from '@/components/ui';
import { notify, notifyError } from '@/components/toast';
import { space } from '@/theme';

type App = { id: string; full_name: string; phone: string; email: string | null; city: string | null; areas: string[]; availability: string | null;
  message: string | null; status: 'new' | 'contacted' | 'accepted' | 'rejected'; staff_notes: string | null; created_at: string };
const STATUS = [
  { value: 'new' as const, label: 'Yeni' }, { value: 'contacted' as const, label: 'Görüşüldü' },
  { value: 'accepted' as const, label: 'Kabul' }, { value: 'rejected' as const, label: 'Red' },
];

/** Web sitesinden gelen gönüllü başvuruları: ara, not düş, durumunu güncelle. */
export default function Volunteers() {
  const ui = useUi();
  const queryClient = useQueryClient();
  const [status, setStatus] = useState<App['status']>('new');
  const [term, setTerm] = useState('');
  const q = useDebounced(term);
  const [open, setOpen] = useState<App | null>(null);
  const [notes, setNotes] = useState('');
  const query = useQuery({ queryKey: ['volunteers', status, q], queryFn: () => af<App[]>('/volunteers', { query: { status, q: q.trim() || undefined } }) });

  const save = async (next: App['status']) => {
    if (!open) return;
    try {
      await af(`/volunteers/${open.id}`, { method: 'PUT', body: { status: next, staff_notes: notes.trim() || null } });
      setOpen(null);
      queryClient.invalidateQueries({ queryKey: ['volunteers'] });
      notify('Başvuru güncellendi.');
    } catch (e) {
      notifyError(e);
    }
  };

  return (
    <Screen onRefresh={() => query.refetch()} refreshing={query.isRefetching}>
      <Stack.Screen options={{ title: 'Gönüllü başvuruları' }} />
      <Chips options={STATUS} value={status} onChange={setStatus} />
      <SearchBar value={term} onChangeText={setTerm} placeholder="Ad, telefon, şehir" />
      <QueryView query={query}>
        {(rows) => rows.length ? <>{rows.map((a) => (
          <Card key={a.id} onPress={() => { setOpen(a); setNotes(a.staff_notes || ''); }}>
            <Text style={[ui.text, { fontWeight: '700' }]}>{a.full_name}</Text>
            <Text style={ui.muted}>{[a.city, a.areas.join(', ')].filter(Boolean).join(' · ')}</Text>
            <Text style={[ui.muted, { fontSize: 12 }]}>{dateTime(a.created_at)}</Text>
          </Card>
        ))}</> : <Empty title="Başvuru yok" />}
      </QueryView>
      <Sheet visible={!!open} onClose={() => setOpen(null)} title={open?.full_name || ''}
        footer={open ? (
          <View style={{ gap: space.sm }}>
            <View style={ui.wrapGap}>
              <Btn title="Ara" variant="outline" small onPress={() => call(open.phone)} />
              <Btn title="WhatsApp" variant="outline" small onPress={() => whatsapp(open.phone)} />
            </View>
            <View style={ui.wrapGap}>
              {STATUS.filter((s) => s.value !== open.status).map((s) => <Btn key={s.value} title={s.label} small variant={s.value === 'accepted' ? 'primary' : 'ghost'} onPress={() => save(s.value)} />)}
            </View>
          </View>
        ) : undefined}>
        {open ? (
          <>
            <Badge label={STATUS.find((s) => s.value === open.status)?.label || open.status} tone="info" />
            <Row label="Telefon" value={open.phone} />
            {open.email ? <Row label="E-posta" value={open.email} /> : null}
            {open.city ? <Row label="Şehir" value={open.city} /> : null}
            {open.areas.length ? <Row label="Alanlar" value={open.areas.join(', ')} /> : null}
            {open.availability ? <Row label="Uygunluk" value={open.availability} /> : null}
            {open.message ? <Text style={ui.muted}>{open.message}</Text> : null}
            <Field label="Personel notu" value={notes} onChangeText={setNotes} multiline />
            <Btn title="Notu kaydet" variant="outline" small onPress={() => save(open.status)} />
          </>
        ) : null}
      </Sheet>
    </Screen>
  );
}
