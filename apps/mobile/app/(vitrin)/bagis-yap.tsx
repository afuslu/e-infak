import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Href, useLocalSearchParams, useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { Heart, Search, ShoppingBag } from 'lucide-react-native';
import { CATEGORY_LABELS, fetchCampaigns, fetchFxRates, fetchOrgSettings, PublicCampaign } from '@/api/public';
import { IddefBottomBar, IddefHeader, useBrandColors } from '@/components/IddefChrome';
import { useVitrin } from '@/design/vitrin';
import { useCart } from '@/context/CartContext';
import { notify } from '@/components/toast';
import { centsToInput, money, toCents } from '@/lib/format';
import { allowsMonthly, minCentsOf, needsChoice } from '@/lib/donationOptions';
import { radius, space } from '@/theme';

export default function QuickDonateScreen() {
  const v = useVitrin();
  const styles = v.styles(baseStyles);
  const router = useRouter();
  const { primary, accent } = useBrandColors();
  const { addItem, currency, setCurrency } = useCart();
  const params = useLocalSearchParams<{ tutar?: string; para?: string; aylik?: string }>();

  const [search, setSearch] = useState('');
  const [selectedCat, setSelectedCat] = useState('all');
  const [customInputs, setCustomInputs] = useState<Record<string, string>>({});

  const campaignsQuery = useQuery({
    queryKey: ['public', 'campaigns', 'active'],
    queryFn: () => fetchCampaigns({ page_size: 100 }),
  });

  const fxQuery = useQuery({
    queryKey: ['public', 'fx-rates'],
    queryFn: fetchFxRates,
    staleTime: 10 * 60_000,
  });
  const orgQuery = useQuery({ queryKey: ['public', 'org-settings'], queryFn: fetchOrgSettings });

  const fxRate = useMemo(() => {
    if (currency === 'TRY') return 1;
    const r = Number(fxQuery.data?.rates?.[currency]?.rate_try) || 0;
    return r > 0 ? r : 0;
  }, [currency, fxQuery.data]);

  // Ana sayfadaki bir bloktan gelen tutar (kuruş) ve para birimi.
  const wantedCur = params.para === 'USD' || params.para === 'EUR' ? params.para : 'TRY';
  const wantedCents = Number(params.tutar) > 0 ? Math.round(Number(params.tutar)) : 0;
  const [dropped, setDropped] = useState(false);
  const wantedKey = `${params.tutar}|${params.para}`;
  const handledRef = useRef('');
  useEffect(() => {
    if (!wantedCents || handledRef.current === wantedKey || currency === wantedCur) return;
    if (fxQuery.isLoading || orgQuery.isLoading) return;
    handledRef.current = wantedKey;
    const enabled = orgQuery.data?.enabled_payment_currencies || ['TRY'];
    const rates: Record<string, number> = {};
    Object.entries(fxQuery.data?.rates || {}).forEach(([k, v]) => { rates[k] = Number(v?.rate_try) || 0; });
    const error = enabled.includes(wantedCur) ? setCurrency(wantedCur, rates) : `Kurum ${wantedCur} ile bağış almıyor.`;
    if (error) {
      setDropped(true);
      notify(error);
    }
  }, [wantedCents, wantedKey, wantedCur, currency, fxQuery.isLoading, fxQuery.data, orgQuery.isLoading, orgQuery.data, setCurrency]);
  const presetCents = wantedCents && !dropped && currency === wantedCur ? wantedCents : 0;

  const all = campaignsQuery.data ?? [];
  // Aylık istenmişse yalnız düzenli bağışa açık kampanyalar listelenir; hiç yoksa hepsi.
  const wantsMonthly = !!presetCents && params.aylik === '1';
  const monthlyOnes = useMemo(() => all.filter(allowsMonthly), [all]);
  const campaigns = wantsMonthly && monthlyOnes.length ? monthlyOnes : all;
  const monthly = wantsMonthly && monthlyOnes.length > 0;
  const viaPage = (c: PublicCampaign) => needsChoice(c) || monthly;
  const campaignHref = (c: PublicCampaign) =>
    `/(vitrin)/kampanya/${encodeURIComponent(c.slug)}${presetCents ? `?tutar=${presetCents}&para=${currency}${monthly ? '&aylik=1' : ''}` : ''}` as Href;

  const categoryKeys = useMemo(() => {
    const set = new Set<string>();
    campaigns.forEach((c) => {
      if (c.category) set.add(c.category.toLowerCase());
    });
    return ['all', ...Array.from(set)];
  }, [campaigns]);

  const filtered = useMemo(() => {
    const q = search.trim().toLocaleLowerCase('tr-TR');
    return campaigns.filter((c) => {
      if (selectedCat !== 'all' && (c.category || '').toLowerCase() !== selectedCat) return false;
      if (!q) return true;
      return (
        c.title.toLocaleLowerCase('tr-TR').includes(q) ||
        (c.summary || '').toLocaleLowerCase('tr-TR').includes(q)
      );
    });
  }, [campaigns, selectedCat, search]);

  const presetsFor = (c: PublicCampaign): number[] => {
    const ref = c.reference_amounts?.[currency];
    if (currency !== 'TRY' && ref) return [ref];
    const base = c.suggested_amounts_cents?.length ? c.suggested_amounts_cents.slice(0, 4) : [25000];
    if (currency === 'TRY') return base;
    if (!fxRate) return [];
    return base.map((amt) => Math.max(100, Math.round(amt / fxRate / 100) * 100));
  };

  const getCentsFor = (c: PublicCampaign): number => {
    const typed = customInputs[c.id];
    if (typed !== undefined && typed.trim() !== '') {
      return toCents(typed) || 0;
    }
    if (presetCents && c.allow_custom_amount !== false && !c.fixed_amount) return presetCents;
    const p = presetsFor(c);
    if (p.length > 0) return p[0];
    if (currency === 'TRY') return c.min_donation_cents || 10000;
    if (fxRate > 0) {
      const base = c.min_donation_cents || 10000;
      return Math.max(100, Math.round(base / fxRate / 100) * 100);
    }
    return 0;
  };

  const addQuick = (c: PublicCampaign, goCart: boolean) => {
    if (viaPage(c)) {
      router.push(campaignHref(c));
      return;
    }
    const cents = getCentsFor(c);
    if (c.checkout_fields_schema?.some((f) => f.required)) {
      router.push(campaignHref(c));
      return;
    }
    const min = minCentsOf(c, currency, { [currency]: fxRate });
    if (cents < min) {
      notify(`Minimum tutar ${money(min, currency)} olmalıdır.`);
      return;
    }
    addItem({
      campaign_id: c.id,
      campaign_slug: c.slug,
      campaign_title: c.title,
      cover_image_url: c.cover_image_url,
      unit_amount_cents: cents,
      quantity: 1,
    });
    if (goCart) {
      router.push('/(vitrin)/sepet' as Href);
    } else {
      notify(`${c.title} sepete eklendi.`);
    }
  };

  return (
    <KeyboardAvoidingView style={styles.root} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <IddefHeader title="Hızlı Bağış Yap" />

      <View style={[styles.searchWrap, { backgroundColor: primary }]}>
        <View style={styles.searchBox}>
          <Search size={18} color={v.fg('#64748B')} />
          <TextInput
            value={search}
            onChangeText={setSearch}
            placeholder="Kurban, su kuyusu, zekat, Gazze ara..."
            placeholderTextColor="#94A3B8"
            style={styles.searchInput}
          />
        </View>
      </View>

      {presetCents ? (
        <View style={[styles.presetNote, { backgroundColor: `${primary}12` }]}>
          <Text style={[styles.cardSub, { marginTop: 0, color: primary, fontWeight: '800' }]}>
            {money(presetCents, currency)}{monthly ? ' / ay' : ''} bağışlıyorsunuz. Bağışınızın gideceği kalemi seçin.
            {wantsMonthly && !monthly && !campaignsQuery.isLoading ? ' Şu an aylık bağışa açık kampanya yok; bağışınız tek seferlik olur.' : ''}
          </Text>
        </View>
      ) : null}

      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{ paddingBottom: 118 }}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          <RefreshControl
            refreshing={campaignsQuery.isRefetching}
            onRefresh={() => campaignsQuery.refetch()}
            tintColor={primary}
          />
        }
      >
        {categoryKeys.length > 1 ? (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.catRow}
          >
            {categoryKeys.map((cat) => {
              const active = selectedCat === cat;
              return (
                <Pressable
                  key={cat}
                  onPress={() => setSelectedCat(cat)}
                  style={[
                    styles.catChip,
                    active
                      ? { backgroundColor: primary, borderColor: primary }
                      : { backgroundColor: v.bg('#FFFFFF'), borderColor: v.line('#DCE4E0') },
                  ]}
                >
                  <Text style={[styles.catText, { color: active ? '#FFFFFF' : v.fg('#334155') }]}>
                    {CATEGORY_LABELS[cat] || cat.toLocaleUpperCase('tr-TR')}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
        ) : null}

        <View style={styles.list}>
          {campaignsQuery.isLoading ? (
            <ActivityIndicator size="large" color={primary} style={{ marginTop: 40 }} />
          ) : campaignsQuery.isError ? (
            <View style={[styles.emptyBox, { gap: 10 }]}>
              <Text style={styles.emptyText}>Kampanyalar yüklenemedi.</Text>
              <Pressable
                onPress={() => campaignsQuery.refetch()}
                style={{ paddingHorizontal: 18, paddingVertical: 10, borderRadius: 10, backgroundColor: primary }}
              >
                <Text style={{ color: '#FFFFFF', fontWeight: '700' }}>Tekrar Dene</Text>
              </Pressable>
            </View>
          ) : filtered.length === 0 ? (
            <View style={styles.emptyBox}>
              <Text style={styles.emptyText}>Aramanızla eşleşen kampanya bulunamadı.</Text>
            </View>
          ) : (
            filtered.map((c) => {
              const presets = presetsFor(c);
              const currentCents = getCentsFor(c);
              return (
                <View key={c.id} style={styles.card}>
                  <Pressable onPress={() => router.push(campaignHref(c))}>
                    <Text style={styles.cardTitle}>{c.title}</Text>
                    {c.summary ? (
                      <Text style={styles.cardSub} numberOfLines={2}>
                        {c.summary}
                      </Text>
                    ) : null}
                  </Pressable>

                  {viaPage(c) ? null : <View style={styles.presetRow}>
                    {presets.map((amt) => {
                      const active = currentCents === amt;
                      return (
                        <Pressable
                          key={amt}
                          onPress={() =>
                            setCustomInputs((prev) => ({
                              ...prev,
                              [c.id]: String(Math.round(amt / 100)),
                            }))
                          }
                          style={[
                            styles.presetBtn,
                            active
                              ? { backgroundColor: primary, borderColor: primary }
                              : { backgroundColor: v.bg('#F8FAFC'), borderColor: v.line('#CBD5E1') },
                          ]}
                        >
                          <Text style={[styles.presetText, { color: active ? '#FFFFFF' : v.fg('#0F172A') }]}>
                            {money(amt, currency)}
                          </Text>
                        </Pressable>
                      );
                    })}
                    {c.allow_custom_amount !== false && !c.fixed_amount ? (
                      <TextInput
                        value={customInputs[c.id] ?? (presetCents ? centsToInput(presetCents) : '')}
                        onChangeText={(v) => setCustomInputs((prev) => ({ ...prev, [c.id]: v }))}
                        keyboardType="decimal-pad"
                        placeholder="Tutar"
                        placeholderTextColor="#94A3B8"
                        style={styles.inlineInput}
                      />
                    ) : null}
                  </View>}

                  <View style={styles.actions}>
                    <Pressable
                      onPress={() => addQuick(c, false)}
                      style={[styles.outlineBtn, { borderColor: primary }]}
                    >
                      <ShoppingBag size={16} color={primary} />
                      <Text style={[styles.outlineBtnText, { color: primary }]}>{viaPage(c) ? 'Seçenekler' : 'Sepete Ekle'}</Text>
                    </Pressable>
                    <Pressable
                      onPress={() => addQuick(c, true)}
                      style={[styles.fillBtn, { backgroundColor: accent }]}
                    >
                      <Heart size={16} color="#FFFFFF" />
                      <Text style={styles.fillBtnText}>Hemen Öde</Text>
                    </Pressable>
                  </View>
                </View>
              );
            })
          )}
        </View>
      </ScrollView>

      <IddefBottomBar active="donate" />
    </KeyboardAvoidingView>
  );
}

const baseStyles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#F6F8F7' },
  searchWrap: {
    paddingHorizontal: space.lg,
    paddingBottom: space.md,
    borderBottomLeftRadius: 22,
    borderBottomRightRadius: 22,
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#FFFFFF',
    borderRadius: radius.md,
    paddingHorizontal: 12,
    height: 44,
  },
  searchInput: { flex: 1, fontSize: 14, color: '#0F172A' },
  presetNote: { marginHorizontal: space.lg, marginTop: space.md, padding: 12, borderRadius: radius.md },
  catRow: { paddingHorizontal: space.lg, paddingVertical: space.md, gap: 8 },
  catChip: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: radius.pill, borderWidth: 1 },
  catText: { fontSize: 13, fontWeight: '700' },
  list: { paddingHorizontal: space.lg, gap: space.md },
  emptyBox: { backgroundColor: '#FFFFFF', borderRadius: 16, padding: space.xl, alignItems: 'center' },
  emptyText: { color: '#64748B', fontSize: 14 },
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    padding: space.md,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    gap: 10,
  },
  cardTitle: { fontSize: 16, fontWeight: '800', color: '#0F172A' },
  cardSub: { fontSize: 13, color: '#64748B', marginTop: 3, lineHeight: 18 },
  presetRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, alignItems: 'center' },
  presetBtn: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: radius.md, borderWidth: 1 },
  presetText: { fontSize: 13, fontWeight: '700' },
  inlineInput: {
    minWidth: 86,
    height: 36,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: radius.md,
    paddingHorizontal: 10,
    fontSize: 13,
    color: '#0F172A',
    backgroundColor: '#F8FAFC',
  },
  actions: { flexDirection: 'row', gap: space.sm, marginTop: 2 },
  outlineBtn: {
    flex: 1,
    minHeight: 42,
    borderRadius: radius.md,
    borderWidth: 1.5,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  outlineBtnText: { fontSize: 13, fontWeight: '800' },
  fillBtn: {
    flex: 1,
    minHeight: 42,
    borderRadius: radius.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  fillBtnText: { color: '#FFFFFF', fontSize: 13, fontWeight: '800' },
});
