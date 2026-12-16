import React from 'react';
import { Text, View } from 'react-native';
import { Stack } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { af } from '@/lib/api';
import { date, money } from '@/lib/format';
import { Card, QueryView, Screen, SectionTitle, Stat, useUi } from '@/components/ui';
import { space } from '@/theme';

type Account = { id: string; name: string; kind_label: string; currency: string; balance_cents: number; is_active: boolean; bank_name: string | null; iban: string | null };
type Summary = {
  start: string; end: string; accounts: Account[]; totals_by_currency: Record<string, number>;
  income: { category: string; total_cents: number }[]; expense: { category: string; total_cents: number }[];
  income_cents: number; expense_cents: number; unpaid_expense_cents: number; draft_payroll_cents: number;
  upcoming_cheques?: { id: string; due_date: string; amount_cents: number; currency: string; counterparty: string | null; drawer: string | null; direction_label: string; number: string | null }[];
};

/** Ön muhasebe özeti: kasa/banka bakiyeleri, dönem geliri-gideri, yaklaşan çekler. Kayıt girişi web panelinden. */
export default function Accounting() {
  const ui = useUi();
  const query = useQuery({ queryKey: ['acc-summary'], queryFn: () => af<Summary>('/acc/summary') });
  return (
    <Screen onRefresh={() => query.refetch()} refreshing={query.isRefetching}>
      <Stack.Screen options={{ title: 'Ön muhasebe' }} />
      <QueryView query={query}>
        {(s) => (
          <>
            <Text style={ui.muted}>{date(s.start)} – {date(s.end)}</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
              {Object.entries(s.totals_by_currency).map(([cur, cents]) => <Stat key={cur} label={`Toplam bakiye (${cur})`} value={money(cents, cur)} />)}
              <Stat label="Dönem geliri" value={money(s.income_cents)} />
              <Stat label="Dönem gideri" value={money(s.expense_cents)} />
              {s.unpaid_expense_cents ? <Stat label="Ödenmemiş gider" value={money(s.unpaid_expense_cents)} /> : null}
              {s.draft_payroll_cents ? <Stat label="Taslak bordro" value={money(s.draft_payroll_cents)} /> : null}
            </View>
            <SectionTitle>Kasa ve bankalar</SectionTitle>
            {s.accounts.filter((a) => a.is_active).map((a) => (
              <Card key={a.id}>
                <View style={[ui.rowGap, { justifyContent: 'space-between' }]}>
                  <Text style={[ui.text, { fontWeight: '700', flex: 1 }]}>{a.name}</Text>
                  <Text style={ui.amount}>{money(a.balance_cents, a.currency)}</Text>
                </View>
                <Text style={ui.muted}>{a.kind_label}{a.bank_name ? ` · ${a.bank_name}` : ''}</Text>
              </Card>
            ))}
            {s.income.length ? <SectionTitle>Gelir kalemleri</SectionTitle> : null}
            {s.income.map((i) => <Card key={`in-${i.category}`}><View style={[ui.rowGap, { justifyContent: 'space-between' }]}><Text style={[ui.text, { flex: 1 }]}>{i.category}</Text><Text style={ui.amount}>{money(i.total_cents)}</Text></View></Card>)}
            {s.expense.length ? <SectionTitle>Gider kalemleri</SectionTitle> : null}
            {s.expense.map((i) => <Card key={`out-${i.category}`}><View style={[ui.rowGap, { justifyContent: 'space-between' }]}><Text style={[ui.text, { flex: 1 }]}>{i.category}</Text><Text style={ui.amount}>{money(i.total_cents)}</Text></View></Card>)}
            {s.upcoming_cheques?.length ? <SectionTitle>Yaklaşan çekler</SectionTitle> : null}
            {s.upcoming_cheques?.map((c) => (
              <Card key={c.id}><View style={[ui.rowGap, { justifyContent: 'space-between' }]}>
                <Text style={[ui.text, { flex: 1 }]}>{date(c.due_date)} · {c.direction_label} · {c.counterparty || c.drawer || '—'}</Text>
                <Text style={ui.amount}>{money(c.amount_cents, c.currency)}</Text>
              </View></Card>
            ))}
          </>
        )}
      </QueryView>
    </Screen>
  );
}
