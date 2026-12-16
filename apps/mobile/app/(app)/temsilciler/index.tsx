import React from 'react';
import { Text, View } from 'react-native';
import { Stack } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { af } from '@/lib/api';
import { money } from '@/lib/format';
import { Badge, Card, Empty, QueryView, Screen, useUi } from '@/components/ui';

type Rep = { id: string; name: string; email: string; is_active: boolean; donor_count: number; total_donated_cents: number };

/** Temsilciler: bağışçısı atanmış panel kullanıcıları ve bağışçılarının toplamı. */
export default function Representatives() {
  const ui = useUi();
  const query = useQuery({ queryKey: ['representatives'], queryFn: () => af<Rep[]>('/representatives') });
  return (
    <Screen onRefresh={() => query.refetch()} refreshing={query.isRefetching}>
      <Stack.Screen options={{ title: 'Temsilciler' }} />
      <QueryView query={query}>
        {(rows) => rows.length ? <>{[...rows].sort((a, b) => b.total_donated_cents - a.total_donated_cents).map((r) => (
          <Card key={r.id}>
            <View style={[ui.rowGap, { justifyContent: 'space-between' }]}>
              <Text style={[ui.text, { fontWeight: '700', flex: 1 }]}>{r.name}</Text>
              {!r.is_active ? <Badge label="Pasif" /> : null}
            </View>
            <Text style={ui.muted}>{r.donor_count.toLocaleString('tr-TR')} bağışçı · {money(r.total_donated_cents)}</Text>
          </Card>
        ))}</> : <Empty title="Temsilci yok" text="Bağışçılara temsilci atandığında burada görünür." />}
      </QueryView>
    </Screen>
  );
}
