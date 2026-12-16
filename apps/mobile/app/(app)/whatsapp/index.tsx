import React, { useState } from 'react';
import { Text, View } from 'react-native';
import { Href, Stack, useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { af } from '@/lib/api';
import { dateTime } from '@/lib/format';
import { useDebounced } from '@/lib/paged';
import { Badge, Card, Chips, Empty, QueryView, Screen, SearchBar, useUi } from '@/components/ui';

export type Conversation = { id: string; phone: string; contact_name: string | null; donor_id: string | null; donor_name: string | null;
  status: 'open' | 'closed'; unread_count: number; last_preview: string | null; last_message_at: string | null; window_open: boolean;
  assigned_name: string | null; opted_out: boolean };

/** WhatsApp gelen kutusu: konuşmalar; dokununca mesajlaşma. */
export default function WhatsAppInbox() {
  const ui = useUi();
  const router = useRouter();
  const [filter, setFilter] = useState<'open' | 'unread' | 'mine' | 'closed'>('open');
  const [term, setTerm] = useState('');
  const q = useDebounced(term);
  const query = useQuery({
    queryKey: ['wa-conversations', filter, q], refetchInterval: 20_000,
    queryFn: () => af<{ total: number; items: Conversation[] }>('/whatsapp/conversations', {
      query: { status: filter === 'closed' ? 'closed' : 'open', unread: filter === 'unread' || undefined, mine: filter === 'mine' || undefined, q: q.trim() || undefined, page_size: 100 },
    }),
  });
  return (
    <Screen onRefresh={() => query.refetch()} refreshing={query.isRefetching}>
      <Stack.Screen options={{ title: 'WhatsApp' }} />
      <Chips options={[{ value: 'open' as const, label: 'Açık' }, { value: 'unread' as const, label: 'Okunmamış' }, { value: 'mine' as const, label: 'Bana atanan' }, { value: 'closed' as const, label: 'Kapalı' }]} value={filter} onChange={setFilter} />
      <SearchBar value={term} onChangeText={setTerm} placeholder="Ad, telefon" />
      <QueryView query={query}>
        {(d) => d.items.length ? <>{d.items.map((c) => (
          <Card key={c.id} onPress={() => router.push(`/whatsapp/${c.id}` as Href)}>
            <View style={[ui.rowGap, { justifyContent: 'space-between' }]}>
              <Text style={[ui.text, { fontWeight: c.unread_count ? '800' : '600', flex: 1 }]} numberOfLines={1}>{c.donor_name || c.contact_name || c.phone}</Text>
              {c.unread_count ? <Badge label={String(c.unread_count)} tone="ok" /> : null}
            </View>
            {c.last_preview ? <Text style={ui.muted} numberOfLines={2}>{c.last_preview}</Text> : null}
            <Text style={[ui.muted, { fontSize: 12 }]}>{dateTime(c.last_message_at)}{c.assigned_name ? ` · ${c.assigned_name}` : ''}{c.window_open ? '' : ' · 24 saat penceresi kapalı'}</Text>
          </Card>
        ))}</> : <Empty title="Konuşma yok" />}
      </QueryView>
    </Screen>
  );
}
