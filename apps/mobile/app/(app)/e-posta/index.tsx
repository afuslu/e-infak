import React from 'react';
import { Text, View } from 'react-native';
import { Stack } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { af } from '@/lib/api';
import { dateTime } from '@/lib/format';
import { Badge, Btn, Card, Empty, QueryView, Screen, useUi } from '@/components/ui';
import { confirm, notify, notifyError } from '@/components/toast';

type Batch = { id: string; seq_no: number; source: string; subject: string; total: number; sent: number; failed: number; queued: number;
  status: string; send_after: string; created_at: string; created_by: string | null };
const LABEL: Record<string, [string, 'ok' | 'warn' | 'danger' | 'info' | 'muted']> = {
  queued: ['Sırada', 'info'], sending: ['Gönderiliyor', 'info'], done: ['Tamamlandı', 'ok'], completed: ['Tamamlandı', 'ok'],
  cancelled: ['İptal', 'muted'], failed: ['Hatalı', 'danger'], scheduled: ['Zamanlandı', 'warn'],
};

/** Toplu e-posta gönderimleri: durum, iptal ve hatalıları yeniden deneme. */
export default function MailBatches() {
  const ui = useUi();
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey: ['mail-batches'], refetchInterval: 30_000, queryFn: () => af<{ total: number; items: Batch[] }>('/mail/batches', { query: { page_size: 100 } }) });
  const act = async (b: Batch, action: 'cancel' | 'retry') => {
    if (action === 'cancel' && !(await confirm('Gönderim durdurulsun mu?', `${b.subject}\nSıradaki ${b.queued} e-posta gönderilmez.`, 'Durdur', true))) return;
    try {
      await af(`/mail/batches/${b.id}/${action}`, { method: 'POST' });
      queryClient.invalidateQueries({ queryKey: ['mail-batches'] });
      notify(action === 'cancel' ? 'Gönderim durduruldu.' : 'Hatalı e-postalar yeniden sıraya alındı.');
    } catch (e) {
      notifyError(e);
    }
  };
  return (
    <Screen onRefresh={() => query.refetch()} refreshing={query.isRefetching}>
      <Stack.Screen options={{ title: 'E-posta gönderimleri' }} />
      <QueryView query={query}>
        {(d) => d.items.length ? <>{d.items.map((b) => {
          const [label, tone] = LABEL[b.status] || [b.status, 'muted' as const];
          return (
            <Card key={b.id}>
              <View style={[ui.rowGap, { justifyContent: 'space-between' }]}>
                <Text style={[ui.text, { fontWeight: '700', flex: 1 }]} numberOfLines={2}>#{b.seq_no} {b.subject}</Text>
                <Badge label={label} tone={tone} />
              </View>
              <Text style={ui.muted}>{b.sent}/{b.total} gönderildi{b.failed ? ` · ${b.failed} hatalı` : ''}{b.queued ? ` · ${b.queued} sırada` : ''}</Text>
              <Text style={[ui.muted, { fontSize: 12 }]}>{dateTime(b.created_at)}{b.created_by ? ` · ${b.created_by}` : ''}</Text>
              <View style={ui.wrapGap}>
                {b.queued ? <Btn title="Durdur" variant="ghost" small onPress={() => act(b, 'cancel')} /> : null}
                {b.failed ? <Btn title="Hatalıları yeniden dene" variant="ghost" small onPress={() => act(b, 'retry')} /> : null}
              </View>
            </Card>
          );
        })}</> : <Empty title="Gönderim yok" text="Toplu e-postalar web panelinden hazırlanır." />}
      </QueryView>
    </Screen>
  );
}
