import React, { useMemo, useState } from 'react';
import { Text, View } from 'react-native';
import { Stack } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/context/AuthContext';
import { api, af } from '@/lib/api';
import { can } from '@/lib/access';
import { dateTime, money, toCents } from '@/lib/format';
import { useDebounced } from '@/lib/paged';
import { useCampaignOptions, useCampaigns, useStaff } from '@/api/hooks';
import { campaignIntents, needsOnBehalf } from '@/lib/campaignIntents';
import { priceMismatch } from '@/lib/donationOptions';
import { Donor } from '@/api/types';
import { Badge, Btn, Card, Chips, Empty, Field, ListItem, Notice, QueryView, Screen, SearchBar, Select, Sheet, SwitchRow, useUi } from '@/components/ui';
import { confirm, notify, notifyError } from '@/components/toast';
import { space, useTheme } from '@/theme';

type Suggestion = {
  campaign?: { id: string; title: string; reason?: string; confidence?: string } | null;
  note?: string;
  ignored?: string;
};
type Transfer = {
  id: string; booked_at: string; amount_cents: number; currency: string; sender_name: string | null; description: string | null;
  status: 'unmatched' | 'matched' | 'ignored'; suggestion: Suggestion; possible_duplicate: boolean;
  donor: { id: string; name: string; phone: string | null } | null;
  receipts: { donation_id: string; receipt_number: string; campaign_title: string | null; amount_cents: number }[];
};
type Line = { key: number; campaign_id: string | null; amount: string; intent: string; names: string; self: boolean };
type Book = { id: string; name?: string; label?: string; series?: string; next_no?: number; is_active?: boolean; status?: string };
type SmsTemplate = { body: string; event_key?: string | null; campaign_id?: string | null; is_active: boolean };

const STATUSES = [
  { value: 'unmatched' as const, label: 'Bekleyen' },
  { value: 'matched' as const, label: 'Bağışa dönen' },
  { value: 'ignored' as const, label: 'Yok sayılan' },
];
const lira = (cents: number) => (cents / 100).toFixed(2).replace(/\.00$/, '').replace('.', ',');
const splitNames = (text: string) => text.split(/\r?\n|;/).map((n) => n.trim()).filter(Boolean);

/** Same wording as the website's default "havale ulaştı" SMS. */
function defaultSms(name: string, amountCents: number, currency: string, items: string) {
  return `Sayın ${name.trim() || 'Hayırseverimiz'}, ${items || 'bağış'} için gönderdiğiniz ${money(amountCents, currency)} tutarındaki havale bağışınız tarafımıza ulaşmıştır. Allah kabul etsin.`;
}
function fillTemplate(body: string, values: Record<string, string>) {
  return body.replace(/\{(\w+)\}/g, (m, k: string) => (k in values ? values[k] : m)).replace(/[ \t]{2,}/g, ' ').replace(/ +([,.])/g, '$1');
}

export default function Transfers() {
  const queryClient = useQueryClient();
  const { access } = useAuth();
  const { colors } = useTheme();
  const ui = useUi();
  const campaigns = useCampaignOptions();
  const campaignList = useCampaigns().data?.items;
  const campaignOf = (id: string | null) => campaignList?.find((c) => c.id === id);
  const [status, setStatus] = useState<Transfer['status']>('unmatched');
  const [listTerm, setListTerm] = useState('');
  const listQ = useDebounced(listTerm);
  const query = useQuery({
    queryKey: ['incoming-transfers', status, listQ],
    queryFn: () => api<{ total: number; items: Transfer[] }>('/admin/incoming-transfers', {
      query: { status, limit: 100, q: listQ.trim() || undefined },
    }),
  });

  const canPickStaff = can(access, 'receipts.for_others');
  const staff = useStaff(canPickStaff);
  const books = useQuery({ queryKey: ['receipt-books'], queryFn: () => af<Book[]>('/receipt-books').catch(() => [] as Book[]) });
  const templates = useQuery({ queryKey: ['sms-templates'], queryFn: () => af<SmsTemplate[]>('/sms/templates').catch(() => [] as SmsTemplate[]) });

  const [open, setOpen] = useState<Transfer | null>(null);
  const [donor, setDonor] = useState<{ id: string; name: string } | null>(null);
  const [newDonor, setNewDonor] = useState(false);
  const [newName, setNewName] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [lines, setLines] = useState<Line[]>([]);
  const [note, setNote] = useState('');
  const [bookId, setBookId] = useState<string | null>(null);
  const [staffId, setStaffId] = useState<string | null>(null);
  const [sendReceipt, setSendReceipt] = useState(true);
  const [smsBody, setSmsBody] = useState<string | null>(null); // null: the suggested text, untouched
  const [term, setTerm] = useState('');
  const [busy, setBusy] = useState(false);
  const q = useDebounced(term);
  const search = useQuery({
    queryKey: ['donor-search', q], enabled: !!open && !donor && !newDonor && q.trim().length >= 2,
    queryFn: () => af<{ items: Donor[] }>('/donors', { query: { q: q.trim(), page_size: 8, sort: 'name' } }),
  });

  const start = (t: Transfer) => {
    setOpen(t);
    // The server no longer guesses the donor (it picked the wrong people): staff always choose.
    setDonor(null);
    const campaignId = t.suggestion?.campaign?.id || null;
    setLines([{ key: 1, campaign_id: campaignId, amount: lira(t.amount_cents), intent: campaignIntents(campaignOf(campaignId))?.initial || '', names: '', self: false }]);
    setNewDonor(false);
    setNewName(t.sender_name || '');
    setNewPhone('');
    setNote(t.description || '');
    setBookId(null);
    setStaffId(null);
    setTerm('');
    setSendReceipt(true);
    setSmsBody(null);
  };

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ['incoming-transfers'] });
    queryClient.invalidateQueries({ queryKey: ['inflow'] });
    queryClient.invalidateQueries({ queryKey: ['donations'] });
  };

  const setLine = (k: number, patch: Partial<Line>) => setLines((all) => all.map((l) => (l.key === k ? { ...l, ...patch } : l)));
  const donorName = (donor ? donor.name : newName).trim();
  /** "Bağışı yapanın adına" uses the donor's name, read at submit so a donor change is followed. */
  const namesOf = (l: Line) => (l.self ? (donorName ? [donorName] : []) : splitNames(l.names));
  const sum = lines.reduce((s, l) => s + (toCents(l.amount) || 0), 0);
  const diff = open ? open.amount_cents - sum : 0;
  const bookOptions = (books.data || []).filter((b) => b.is_active !== false && (!b.status || b.status === 'active'))
    .map((b) => ({ value: b.id, label: b.name || b.label || b.series || 'Koçan', hint: b.series && b.next_no ? `Sıradaki: ${b.series}-${String(b.next_no).padStart(4, '0')}` : undefined }));
  const staffOptions = (staff.data || []).filter((p) => p.is_active)
    .map((p) => ({ value: p.id, label: p.full_name || `${p.first_name} ${p.last_name}`.trim() || p.email }));

  const suggestedSms = useMemo(() => {
    if (!open) return '';
    const name = (donor ? donor.name : newName).trim() || 'Hayırseverimiz';
    const items = lines.map((l) => campaignOf(l.campaign_id)?.title).filter(Boolean).join(', ');
    const active = (templates.data || []).filter((t) => t.is_active);
    const single = lines.length === 1 ? lines[0].campaign_id : null;
    const template = (single && active.find((t) => t.campaign_id === single)) || active.find((t) => t.event_key === 'havale_eslesti');
    if (!template) return defaultSms(name, open.amount_cents, open.currency, items);
    return fillTemplate(template.body, {
      ad_soyad: name, ad: name.split(/\s+/)[0] || name, tutar: lira(open.amount_cents),
      para_birimi: (open.currency || 'TRY').toUpperCase() === 'TRY' ? 'TL' : open.currency, bagis_kalemi: items || 'bağış', makbuz_no: '',
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, donor, newName, lines, templates.data, campaignList]);

  const approve = async () => {
    if (!open) return;
    if (lines.some((l) => !l.campaign_id || !((toCents(l.amount) || 0) > 0))) return notify('Her kalem için bağış kalemi ve tutar girin.', 'error');
    if (diff !== 0) return notify(`Kalemlerin toplamı havale tutarına eşit olmalı (fark ${money(diff, open.currency)}).`, 'error');
    if (lines.some((l) => campaignIntents(campaignOf(l.campaign_id))?.required && !l.intent)) return notify('Niyet seçin.', 'error');
    if (lines.some((l) => needsOnBehalf(campaignOf(l.campaign_id)) && !namesOf(l).length)) {
      return notify('Kurban / adak / akika kaleminde kimin adına kesileceğini (hissedar isimlerini) yazın.', 'error');
    }
    if (!donor && !(newDonor && newName.trim().length >= 2)) return notify('Bağışçı seçin ya da yeni bağışçı adını yazın.', 'error');
    if (!donor && newPhone.replace(/\D/g, '').length < 10) return notify('Yeni bağışçı için telefon numarası girin.', 'error');
    const mismatches = lines.map((l) => {
      const c = campaignOf(l.campaign_id);
      const why = priceMismatch(c, toCents(l.amount) || 0, open.currency);
      return why && c ? `${c.title}: ${why}` : null;
    }).filter(Boolean);
    if (mismatches.length && !(await confirm('Tutar kampanyanın fiyatıyla uyuşmuyor', `${mismatches.join('\n')}\n\nYine de makbuz kesilsin mi?`, 'Yine de kaydet'))) return;
    setBusy(true);
    try {
      const body = {
        lines: lines.map((l) => {
          const c = campaignOf(l.campaign_id);
          const names = namesOf(l);
          return {
            campaign_id: l.campaign_id, amount_cents: toCents(l.amount), on_behalf_of: names[0] || null,
            kurban_type: campaignIntents(c) ? l.intent || null : null, kurban_names: needsOnBehalf(c) ? names : [],
          };
        }),
        campaign_id: lines[0].campaign_id,
        on_behalf_of: namesOf(lines[0])[0] || null,
        donor_id: donor?.id,
        new_donor: !donor ? { full_name: newName.trim(), phone: newPhone.trim() } : undefined,
        note: note.trim() || null,
        receipt_book_id: bookId,
        issued_by_id: staffId,
        send_receipt: sendReceipt,
        sms_body: sendReceipt && smsBody !== null && smsBody.trim() ? smsBody.trim() : null,
      };
      const result = await api<{ receipt_number: string }>(`/admin/incoming-transfers/${open.id}/approve`, { method: 'POST', body });
      setOpen(null);
      refresh();
      notify(`Havale bağışa dönüştü: ${result.receipt_number}`);
    } catch (e) {
      notifyError(e);
    } finally {
      setBusy(false);
    }
  };

  const post = async (t: Transfer, action: 'ignore' | 'unignore' | 'unmatch', done: string) => {
    try {
      const result = await api<{ cancelled_receipts?: string[] }>(`/admin/incoming-transfers/${t.id}/${action}`, { method: 'POST', body: action === 'unmatch' ? {} : undefined });
      setOpen(null);
      refresh();
      notify(result?.cancelled_receipts?.length ? `${done} İptal edilen makbuz: ${result.cancelled_receipts.join(', ')}` : done);
    } catch (e) {
      notifyError(e);
    }
  };
  const ignore = async (t: Transfer) => {
    if (await confirm('Bu hareket yok sayılsın mı?', 'Bağış olmayan hareketler (iade, virman vb.) için kullanın.', 'Yok say', true)) post(t, 'ignore', 'Hareket yok sayıldı.');
  };
  const unmatch = async (t: Transfer) => {
    const list = t.receipts.map((r) => r.receipt_number).join(', ');
    if (await confirm('Eşleşme kaldırılsın mı?', `Bu havaleden kesilen makbuzlar iptal edilir (${list}) ve havale yeniden bekleyenlere döner.`, 'Eşleşmeyi kaldır', true)) {
      post(t, 'unmatch', 'Eşleşme kaldırıldı.');
    }
  };

  const onCard = (t: Transfer) => {
    if (t.status === 'unmatched') return can(access, 'bank.approve') ? () => start(t) : undefined;
    return undefined;
  };

  return (
    <Screen onRefresh={() => query.refetch()} refreshing={query.isRefetching}>
      <Stack.Screen options={{ title: 'Havaleler' }} />
      <Chips options={STATUSES} value={status} onChange={setStatus} />
      <SearchBar value={listTerm} onChangeText={setListTerm} placeholder="Gönderen, açıklama" />
      {status === 'unmatched' && !can(access, 'bank.approve') ? <Notice tone="warn" text="Havaleleri görebilirsiniz; onaylama yetkiniz yok." /> : null}
      <QueryView query={query}>
        {(data) => data.items.length ? (
          <>
            <Text style={ui.muted}>{data.total} havale · toplam {money(data.items.reduce((s, t) => s + (t.currency === 'TRY' ? t.amount_cents : 0), 0))}</Text>
            {data.items.map((t) => (
              <Card key={t.id} onPress={onCard(t)}>
                <View style={[ui.rowGap, { justifyContent: 'space-between' }]}>
                  <Text style={[ui.text, { fontWeight: '700', flex: 1 }]} numberOfLines={1}>{t.sender_name || 'Gönderen bilinmiyor'}</Text>
                  <Text style={ui.amount}>{money(t.amount_cents, t.currency)}</Text>
                </View>
                {t.description ? <Text style={ui.muted} numberOfLines={2}>{t.description}</Text> : null}
                <Text style={[ui.muted, { fontSize: 12 }]}>{dateTime(t.booked_at)}</Text>
                {t.status === 'matched' ? (
                  <Text style={[ui.muted, { fontSize: 12 }]}>
                    {t.donor?.name || '—'} · {t.receipts.map((r) => `${r.receipt_number}${r.campaign_title ? ` (${r.campaign_title})` : ''}`).join(', ')}
                  </Text>
                ) : null}
                {t.status === 'ignored' && t.suggestion?.ignored ? <Text style={[ui.muted, { fontSize: 12 }]}>{t.suggestion.ignored}</Text> : null}
                <View style={ui.wrapGap}>
                  {t.status === 'unmatched' && t.suggestion?.campaign ? <Badge label={t.suggestion.campaign.title} tone="info" /> : null}
                  {t.possible_duplicate ? <Badge label="Mükerrer olabilir" tone="danger" /> : null}
                </View>
                {t.status === 'matched' && can(access, 'bank.unmatch') ? <Btn title="Eşleşmeyi kaldır" variant="ghost" small onPress={() => unmatch(t)} /> : null}
                {t.status === 'ignored' && can(access, 'bank.ignore') ? <Btn title="Yok saymayı geri al" variant="ghost" small onPress={() => post(t, 'unignore', 'Hareket yeniden bekleyenlerde.')} /> : null}
              </Card>
            ))}
          </>
        ) : <Empty title={status === 'unmatched' ? 'Bekleyen havale yok' : 'Kayıt yok'} text={status === 'unmatched' ? 'Banka senkronunda eşleşmeyen havaleler burada görünür.' : 'Bu durumda havale bulunamadı.'} />}
      </QueryView>

      <Sheet visible={!!open} onClose={() => setOpen(null)} title={open ? `${money(open.amount_cents, open.currency)} havale` : ''}
        footer={open ? (
          <View style={{ gap: space.sm }}>
            <Btn title="Onayla ve makbuz kes" onPress={approve} loading={busy} />
            {can(access, 'bank.ignore') ? <Btn title="Yok say" variant="ghost" onPress={() => ignore(open)} /> : null}
          </View>
        ) : undefined}>
        {open ? (
          <>
            <Text style={ui.text}>{open.sender_name}</Text>
            {open.description ? <Text style={ui.muted}>{open.description}</Text> : null}
            <Text style={[ui.muted, { fontWeight: '700', color: colors.text }]}>Bağışçı</Text>
            {donor ? (
              <ListItem title={donor.name} right={<Btn title="Değiştir" variant="ghost" small onPress={() => setDonor(null)} />} />
            ) : newDonor ? (
              <>
                <Field label="Yeni bağışçı adı" value={newName} onChangeText={setNewName} autoCapitalize="words" />
                <Field label="Telefon (zorunlu)" value={newPhone} onChangeText={setNewPhone} keyboardType="phone-pad" placeholder="05xx xxx xx xx" />
                <Btn title="Kayıtlı bağışçı ara" variant="ghost" small onPress={() => setNewDonor(false)} />
              </>
            ) : (
              <>
                <SearchBar value={term} onChangeText={setTerm} placeholder="Ad, telefon" />
                {(search.data?.items || []).map((d) => <ListItem key={d.id} title={d.full_name} subtitle={d.phone} onPress={() => setDonor({ id: d.id, name: d.full_name })} />)}
                <Btn title="Gönderen adıyla yeni bağışçı" variant="outline" small onPress={() => setNewDonor(true)} />
              </>
            )}

            {lines.map((l, i) => {
              const c = campaignOf(l.campaign_id);
              const intents = campaignIntents(c);
              const behalf = needsOnBehalf(c);
              const mismatch = c ? priceMismatch(c, toCents(l.amount) || 0, open.currency) : null;
              return (
                <View key={l.key} style={{ gap: space.sm, borderTopWidth: i ? 1 : 0, borderColor: colors.line, paddingTop: i ? space.sm : 0 }}>
                  <View style={[ui.rowGap, { justifyContent: 'space-between' }]}>
                    <Text style={[ui.muted, { fontWeight: '700', color: colors.text }]}>{lines.length > 1 ? `Kalem ${i + 1}` : 'Bağış kalemi'}</Text>
                    {lines.length > 1 ? <Btn title="Kaldır" variant="ghost" small onPress={() => setLines((all) => all.filter((x) => x.key !== l.key))} /> : null}
                  </View>
                  <Select label="Kampanya" value={l.campaign_id} options={campaigns} searchable
                    onChange={(campaign_id) => setLine(l.key, { campaign_id, intent: campaignIntents(campaignOf(campaign_id))?.initial || '' })} />
                  {lines.length > 1 ? <Field label="Tutar (₺)" value={l.amount} onChangeText={(amount) => setLine(l.key, { amount })} keyboardType="decimal-pad" /> : null}
                  {intents ? (
                    <Select label={intents.required ? 'Niyet' : 'Niyet (isteğe bağlı)'} value={l.intent || null} allowClear
                      options={intents.options.map((o) => ({ value: o, label: o }))} onChange={(intent) => setLine(l.key, { intent: intent || '' })} />
                  ) : null}
                  <SwitchRow label="Bağışı yapanın adına" value={l.self} onValueChange={(self) => setLine(l.key, { self })} />
                  {l.self ? (
                    <Text style={ui.muted}>Kimin adına: {donorName || 'önce bağışçıyı seçin'}</Text>
                  ) : (
                    <Field label={behalf ? 'Kimin adına (zorunlu) — hisse başına bir satır' : 'Kimin adına (isteğe bağlı)'} value={l.names}
                      onChangeText={(names) => setLine(l.key, { names })} autoCapitalize="words" multiline={behalf}
                      placeholder={behalf ? 'Ahmet Yılmaz\nAyşe Yılmaz' : undefined} />
                  )}
                  {mismatch ? <Notice tone="warn" text={mismatch} /> : null}
                </View>
              );
            })}
            <View style={[ui.rowGap, { justifyContent: 'space-between' }]}>
              <Btn title="+ Kalem ekle (böl)" variant="outline" small
                onPress={() => setLines((all) => [...all, { key: Date.now(), campaign_id: null, amount: diff > 0 ? lira(diff) : '', intent: '', names: '', self: false }])} />
              {lines.length > 1 ? <Text style={[ui.muted, { color: diff ? colors.danger : colors.text }]}>{diff ? `Fark: ${money(diff, open.currency)}` : 'Toplam tutuyor'}</Text> : null}
            </View>

            {bookOptions.length ? <Select label="Makbuz koçanı (isteğe bağlı)" value={bookId} options={bookOptions} onChange={setBookId} allowClear /> : null}
            {canPickStaff && staffOptions.length ? <Select label="Personel (boşsa siz)" value={staffId} options={staffOptions} onChange={setStaffId} allowClear searchable /> : null}
            <Field label="Not" value={note} onChangeText={setNote} multiline />
            <SwitchRow label="Bağışçıya makbuz SMS'i gönder" value={sendReceipt} onValueChange={setSendReceipt} />
            {sendReceipt ? (
              <Field label="SMS metni" value={smsBody ?? suggestedSms} onChangeText={setSmsBody} multiline
                hint={smsBody === null ? 'Değiştirmezseniz otomatik "bağış ulaştı" SMS\'i gider.' : 'Bu metin gönderilecek.'} />
            ) : null}
          </>
        ) : null}
      </Sheet>
    </Screen>
  );
}
