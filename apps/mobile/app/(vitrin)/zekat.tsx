import React, { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Href, useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { Calculator, Heart } from 'lucide-react-native';
import { fetchCampaigns, fetchFxRates, fetchZakatInfo } from '@/api/public';
import { useBrandColors } from '@/components/IddefChrome';
import { useVitrin } from '@/design/vitrin';
import { useCart } from '@/context/CartContext';
import { notify } from '@/components/toast';
import { money, toCents } from '@/lib/format';
import { needsChoice } from '@/lib/donationOptions';
import { radius, space } from '@/theme';

function num(v: string): number {
  const cents = toCents(v);
  return cents && cents > 0 ? cents / 100 : 0;
}

export default function ZakatCalculatorScreen() {
  const v = useVitrin();
  const styles = v.styles(baseStyles);
  const router = useRouter();
  const { primary, accent } = useBrandColors();
  const { addItem, setCurrency } = useCart();

  const zakatQuery = useQuery({
    queryKey: ['public', 'zakat-info'],
    queryFn: fetchZakatInfo,
  });

  const campaignsQuery = useQuery({
    queryKey: ['public', 'campaigns', 'active'],
    queryFn: () => fetchCampaigns({ page_size: 100 }),
  });

  const fxQuery = useQuery({
    queryKey: ['public', 'fx-rates'],
    queryFn: fetchFxRates,
  });

  const [cashTry, setCashTry] = useState('');
  const [cashUsd, setCashUsd] = useState('');
  const [cashEur, setCashEur] = useState('');
  const [goldGrams, setGoldGrams] = useState('');
  const [tradeAssets, setTradeAssets] = useState('');
  const [debts, setDebts] = useState('');

  // Fiyat ya da kur gelmediyse 0 kalır ve hesap yapılmaz; tahmini rakam yanlış zekât gösterir.
  const goldPrice = zakatQuery.data?.gold_price_per_gram || 0;
  const nisapLira = zakatQuery.data?.nisap_amount_lira || goldPrice * 85;
  const usdRate = zakatQuery.data?.usd_rate || Number(fxQuery.data?.rates?.USD?.rate_try) || 0;
  const eurRate = zakatQuery.data?.eur_rate || Number(fxQuery.data?.rates?.EUR?.rate_try) || 0;
  const loading = zakatQuery.isLoading || fxQuery.isLoading;
  const missing = loading ? null
    : !nisapLira ? 'Güncel nisap tutarı alınamadığı için zekat şu an hesaplanamıyor.'
      : num(goldGrams) > 0 && !goldPrice ? 'Güncel altın fiyatı alınamadığı için altınınız hesaba katılamıyor.'
        : (num(cashUsd) > 0 && !usdRate) || (num(cashEur) > 0 && !eurRate) ? 'Güncel döviz kuru alınamadığı için dövizinizi TL karşılığıyla girin.'
          : null;

  const calc = useMemo(() => {
    const totalAssets =
      num(cashTry) +
      num(cashUsd) * usdRate +
      num(cashEur) * eurRate +
      num(goldGrams) * goldPrice +
      num(tradeAssets);
    const totalDebts = num(debts);
    const netWealth = Math.max(0, totalAssets - totalDebts);
    const aboveNisap = nisapLira > 0 && netWealth >= nisapLira;
    const zakatLira = aboveNisap ? netWealth * 0.025 : 0;
    return { totalAssets, totalDebts, netWealth, aboveNisap, zakatLira };
  }, [cashTry, cashUsd, cashEur, goldGrams, tradeAssets, debts, goldPrice, nisapLira, usdRate, eurRate]);

  const canAdd = calc.aboveNisap && !missing && !loading;

  const addZakatToCart = () => {
    const cents = Math.round(calc.zakatLira * 100);
    if (cents < 100) {
      notify('Sepete eklemek için hesaplanan zekat tutarı en az 1 TL olmalıdır.');
      return;
    }
    // The calculated amount only fits a campaign where the donor sets the amount.
    const all = (campaignsQuery.data ?? []).filter((c) => !needsChoice(c));
    const zakatCamp =
      all.find((c) => c.is_zakat) ||
      all.find((c) => (c.category || '').toLowerCase() === 'zekat') ||
      all.find((c) => /zek[aâ]t/.test(c.title.toLocaleLowerCase('tr-TR')));

    if (!zakatCamp) {
      notify('Aktif zekat kampanyası bulunamadı.');
      return;
    }

    const ratesTry: Record<string, number> = {};
    Object.entries(fxQuery.data?.rates || {}).forEach(([k, v]) => {
      ratesTry[k] = Number(v?.rate_try) || 0;
    });
    const currencyError = setCurrency('TRY', ratesTry);
    if (currencyError) {
      notify(currencyError);
      return;
    }
    addItem({
      campaign_id: zakatCamp.id,
      campaign_slug: zakatCamp.slug,
      campaign_title: zakatCamp.title,
      cover_image_url: zakatCamp.cover_image_url,
      unit_amount_cents: cents,
      quantity: 1,
      donor_message: 'Zekat Hesaplayıcı',
    });
    notify('Zekat tutarınız bağış sepetine eklendi.');
    router.push('/(vitrin)/sepet' as Href);
  };

  return (
    <KeyboardAvoidingView
      style={styles.root}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{ padding: space.lg, paddingBottom: 60, gap: space.md }}
        keyboardShouldPersistTaps="handled"
      >
        <View style={[styles.infoBanner, { backgroundColor: primary }]}>
          <View style={styles.infoHead}>
            <Calculator size={20} color="#E8D8A0" />
            <Text style={styles.infoTitle}>Güncel Nisap & Kur Bilgisi</Text>
          </View>
          {loading ? (
            <ActivityIndicator color="#FFFFFF" />
          ) : (
            <View style={styles.ratesGrid}>
              <View style={styles.rateBox}>
                <Text style={styles.rateLabel}>Gram Altın</Text>
                <Text style={styles.rateVal}>{goldPrice ? money(Math.round(goldPrice * 100)) : '—'}</Text>
              </View>
              <View style={styles.rateBox}>
                <Text style={styles.rateLabel}>Nisap</Text>
                <Text style={styles.rateVal}>{nisapLira ? money(Math.round(nisapLira * 100)) : '—'}</Text>
              </View>
            </View>
          )}
        </View>

        <View style={styles.card}>
          <Text style={styles.sectionTitle}>VARLIKLARINIZ</Text>
          <NumField label="Nakit Para (TL)" value={cashTry} onChange={setCashTry} placeholder="0" />
          <View style={styles.twoCol}>
            <View style={{ flex: 1 }}>
              <NumField label={usdRate ? `Dolar ($ · ${usdRate.toFixed(2)} ₺)` : 'Dolar ($)'} value={cashUsd} onChange={setCashUsd} placeholder="0" />
            </View>
            <View style={{ flex: 1 }}>
              <NumField label={eurRate ? `Euro (€ · ${eurRate.toFixed(2)} ₺)` : 'Euro (€)'} value={cashEur} onChange={setCashEur} placeholder="0" />
            </View>
          </View>
          <NumField label="Altın (Gram)" value={goldGrams} onChange={setGoldGrams} placeholder="0" />
          <NumField label="Ticari Mal / Alacaklar (TL)" value={tradeAssets} onChange={setTradeAssets} placeholder="0" />
          <NumField label="Kısa Vadeli Borçlar (TL — Düşülür)" value={debts} onChange={setDebts} placeholder="0" />
        </View>

        {/* Sonuç Kartı */}
        <View style={styles.resultCard}>
          <View style={styles.resRow}>
            <Text style={styles.resLabel}>Toplam Varlık</Text>
            <Text style={styles.resVal}>{money(Math.round(calc.totalAssets * 100))}</Text>
          </View>
          <View style={styles.resRow}>
            <Text style={styles.resLabel}>Net Zekata Tabi Tutar</Text>
            <Text style={styles.resVal}>{money(Math.round(calc.netWealth * 100))}</Text>
          </View>
          <View style={styles.divider} />
          <View style={styles.resRow}>
            <Text style={styles.zakatLabel}>Ödenecek Zekat (%2,5)</Text>
            <Text style={[styles.zakatVal, { color: primary }]}>
              {missing || loading ? '—' : money(Math.round(calc.zakatLira * 100))}
            </Text>
          </View>
          {missing ? (
            <View style={{ gap: 8 }}>
              <Text style={styles.nisapWarn}>{missing}</Text>
              <Pressable onPress={() => { zakatQuery.refetch(); fxQuery.refetch(); }} accessibilityRole="button">
                <Text style={{ color: primary, fontWeight: '800', fontSize: 13 }}>Tekrar dene</Text>
              </Pressable>
            </View>
          ) : !loading && zakatQuery.data?.stale ? (
            <Text style={styles.nisapWarn}>Altın fiyatı birkaç gündür güncellenemedi; sonuç yaklaşıktır.</Text>
          ) : null}
          {!loading && !missing && !calc.aboveNisap && calc.netWealth > 0 ? (
            <Text style={styles.nisapWarn}>
              Net varlığınız nisap miktarı ({money(Math.round(nisapLira * 100))}) altında olduğu için zekat farz değildir.
            </Text>
          ) : null}

          <Pressable
            onPress={addZakatToCart}
            disabled={!canAdd}
            style={[
              styles.ctaBtn,
              { backgroundColor: canAdd ? accent : '#CBD5E1' },
            ]}
          >
            <Heart size={18} color="#FFFFFF" />
            <Text style={styles.ctaText}>Zekatı Sepete Ekle</Text>
          </Pressable>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function NumField({
  label,
  value,
  onChange,
  placeholder,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
}) {
  const v = useVitrin();
  const styles = v.styles(baseStyles);
  return (
    <View style={{ gap: 4 }}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <TextInput
        value={value}
        onChangeText={onChange}
        keyboardType="decimal-pad"
        placeholder={placeholder}
        placeholderTextColor="#94A3B8"
        style={styles.input}
      />
    </View>
  );
}

const baseStyles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#F6F8F7' },
  infoBanner: { borderRadius: 18, padding: space.md, gap: 10 },
  infoHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  infoTitle: { color: '#FFFFFF', fontSize: 15, fontWeight: '800' },
  ratesGrid: { flexDirection: 'row', gap: space.sm },
  rateBox: {
    flex: 1,
    backgroundColor: 'rgba(255,255,255,0.14)',
    borderRadius: 12,
    padding: space.sm,
  },
  rateLabel: { color: '#E8D8A0', fontSize: 11, fontWeight: '700' },
  rateVal: { color: '#FFFFFF', fontSize: 16, fontWeight: '800', marginTop: 2 },

  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    padding: space.md,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    gap: 12,
  },
  sectionTitle: { fontSize: 12, fontWeight: '800', color: '#64748B', letterSpacing: 0.7 },
  twoCol: { flexDirection: 'row', gap: space.sm },
  fieldLabel: { fontSize: 12, fontWeight: '700', color: '#334155' },
  input: {
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: radius.md,
    paddingHorizontal: 12,
    paddingVertical: 11,
    fontSize: 15,
    color: '#0F172A',
    backgroundColor: '#F8FAFC',
  },

  resultCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    padding: space.md,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    gap: 10,
  },
  resRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  resLabel: { fontSize: 13, color: '#475569', fontWeight: '600' },
  resVal: { fontSize: 14, color: '#0F172A', fontWeight: '800' },
  divider: { height: 1, backgroundColor: '#E2E8F0' },
  zakatLabel: { fontSize: 15, fontWeight: '800', color: '#0F172A' },
  zakatVal: { fontSize: 22, fontWeight: '900' },
  nisapWarn: { fontSize: 12, color: '#B45309', lineHeight: 18 },
  ctaBtn: {
    minHeight: 48,
    borderRadius: radius.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginTop: 4,
  },
  ctaText: { color: '#FFFFFF', fontSize: 15, fontWeight: '800' },
});
