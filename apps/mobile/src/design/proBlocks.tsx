import React, { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Image, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import {
  ChevronDown, ChevronRight, ChevronUp, Droplets, Gift, Headphones, Heart,
  MapPin, MessageCircle, Minus, Play, Plus, Search, Users,
} from 'lucide-react-native';
import { resolveMediaUrl } from '@/api/public';
import { notify } from '@/components/toast';
import { fetchOrgSettings, type SupportedCurrency } from '@/api/public';
import { pub } from '@/lib/api';
import { call, money, openUrl } from '@/lib/format';
import { getItem, setItem } from '@/lib/storage';
import { radius, space } from '@/theme';
import { isKnown } from './actions';
import { Text } from './Text';
import { percent, useCampaigns, useDonateAmount } from './donate';
import { useAction, useBrand, usePreview } from './useAppDesign';

type P = { props: Record<string, any>; ink: string; id?: string };
const listOf = (v: any): any[] => (Array.isArray(v) ? v : []);

function Head({ text, ink, right }: { text?: string; ink: string; right?: string }) {
  const b = useBrand();
  if (!text) return null;
  return (
    <View style={s.titleRow}>
      <Text style={{ fontSize: b.fs(12), fontWeight: '800', letterSpacing: 0.8, opacity: 0.72, color: ink, flex: 1 }}>{text}</Text>
      {right ? <Text style={{ fontSize: b.fs(11), fontWeight: '700', color: b.primary }}>{right}</Text> : null}
    </View>
  );
}

export function CoverflowSlider({ props, ink }: P) {
  const b = useBrand();
  const open = useAction();
  const items = listOf(props.items).filter((i) => i?.title);
  if (!items.length) return null;
  return (
    <View>
      <View style={s.pad}><Head text={props.title} ink={ink} /></View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={[s.row, { paddingVertical: 6 }]}>
        {items.map((item, i) => {
          const uri = resolveMediaUrl(item.image_url, b.site?.url);
          return (
            <Pressable key={i} disabled={!isKnown(item.action)} onPress={() => open(item.action)} accessibilityRole="button"
              style={{ width: 220, height: 260, borderRadius: Math.max(b.radius, 20), overflow: 'hidden', backgroundColor: b.primary, justifyContent: 'flex-end', padding: 14, shadowColor: '#000', shadowOpacity: 0.22, shadowRadius: 12, shadowOffset: { width: 0, height: 6 }, elevation: 7 }}>
              {uri ? <Image source={{ uri }} style={StyleSheet.absoluteFill} resizeMode="cover" /> : null}
              <View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(7,18,22,0.44)' }]} />
              {item.badge ? <View style={{ alignSelf: 'flex-start', backgroundColor: b.accent, paddingHorizontal: 8, paddingVertical: 2, borderRadius: 99, marginBottom: 6 }}><Text style={{ color: b.onAccent, fontSize: 10, fontWeight: '800' }}>{item.badge}</Text></View> : null}
              <Text numberOfLines={2} style={{ color: '#FFFFFF', fontSize: b.fs(16), fontWeight: '800' }}>{item.title}</Text>
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}

export function SwipeDeck({ props, ink }: P) {
  const b = useBrand();
  const open = useAction();
  const items = listOf(props.items).filter((i) => i?.title);
  const [idx, setIdx] = useState(0);
  if (!items.length) return null;
  const cur = items[idx % items.length];
  const uri = resolveMediaUrl(cur.image_url, b.site?.url);
  return (
    <View style={s.pad}>
      <Head text={props.title} ink={ink} right={`${(idx % items.length) + 1}/${items.length}`} />
      <View style={{ backgroundColor: b.surface, borderRadius: Math.max(b.radius, 20), overflow: 'hidden', ...b.card }}>
        {uri ? <Image source={{ uri }} style={{ width: '100%', height: 180 }} resizeMode="cover" /> : (
          <View style={{ height: 130, backgroundColor: `${b.primary}18`, alignItems: 'center', justifyContent: 'center' }}><Heart size={28} color={b.primary} /></View>
        )}
        <View style={{ padding: 14, gap: 6 }}>
          <Text style={{ fontSize: b.fs(16), fontWeight: '800', color: b.text }}>{cur.title}</Text>
          {cur.text ? <Text style={{ fontSize: b.fs(12), color: b.muted, lineHeight: b.fs(18) }}>{cur.text}</Text> : null}
          <View style={{ flexDirection: 'row', gap: 8, marginTop: 6 }}>
            {isKnown(cur.action) ? (
              <Pressable onPress={() => open(cur.action)} style={{ flex: 1, backgroundColor: b.primary, borderRadius: b.buttonRadius, paddingVertical: 10, alignItems: 'center' }}>
                <Text style={{ color: b.onPrimary, fontSize: b.fs(13), fontWeight: '800' }}>İncele</Text>
              </Pressable>
            ) : null}
            <Pressable onPress={() => setIdx((n) => n + 1)} style={{ paddingHorizontal: 16, borderRadius: b.buttonRadius, borderWidth: 1, borderColor: b.line, paddingVertical: 10, alignItems: 'center' }}>
              <Text style={{ color: b.text, fontSize: b.fs(13), fontWeight: '700' }}>Sonraki ›</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </View>
  );
}

export function Marquee({ props }: P) {
  const b = useBrand();
  const items = listOf(props.items).filter((i) => i?.text);
  if (!items.length) return null;
  const st = props.style || 'soft';
  const bg = st === 'primary' ? b.primary : st === 'dark' ? '#0F172A' : `${b.primary}12`;
  const fg = st === 'soft' ? b.primary : '#FFFFFF';
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: space.lg, gap: 8, paddingVertical: 6 }} style={{ backgroundColor: bg }}>
      {items.map((item, i) => (
        <View key={i} style={{ paddingHorizontal: 12, paddingVertical: 5, borderRadius: 99, backgroundColor: st === 'soft' ? '#FFFFFF' : 'rgba(255,255,255,0.14)' }}>
          <Text style={{ color: fg, fontSize: b.fs(12), fontWeight: '800' }}>{item.text}</Text>
        </View>
      ))}
    </ScrollView>
  );
}

export function ReelsFeed({ props, ink }: P) {
  const b = useBrand();
  const open = useAction();
  const items = listOf(props.items).filter((i) => i?.title);
  if (!items.length) return null;
  return (
    <View>
      <View style={s.pad}><Head text={props.title} ink={ink} /></View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.row}>
        {items.map((item, i) => {
          const uri = resolveMediaUrl(item.image_url, b.site?.url);
          return (
            <Pressable key={i} disabled={!isKnown(item.action)} onPress={() => open(item.action)} accessibilityRole="button"
              style={{ width: 144, height: 236, borderRadius: Math.max(b.radius, 18), overflow: 'hidden', backgroundColor: '#0F172A', justifyContent: 'space-between', padding: 10 }}>
              {uri ? <Image source={{ uri }} style={StyleSheet.absoluteFill} resizeMode="cover" /> : null}
              <View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(0,0,0,0.34)' }]} />
              {item.duration ? (
                <View style={{ alignSelf: 'flex-end', backgroundColor: 'rgba(0,0,0,0.55)', paddingHorizontal: 7, paddingVertical: 2, borderRadius: 99 }}>
                  <Text style={{ color: '#FFFFFF', fontSize: 10, fontWeight: '700' }}>{item.duration}</Text>
                </View>
              ) : <View />}
              <View style={{ alignSelf: 'center', width: 42, height: 42, borderRadius: 21, backgroundColor: 'rgba(255,255,255,0.28)', alignItems: 'center', justifyContent: 'center' }}>
                <Play size={18} color="#FFFFFF" />
              </View>
              <Text numberOfLines={2} style={{ color: '#FFFFFF', fontSize: b.fs(12), fontWeight: '800' }}>{item.title}</Text>
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}

export function AudioPlayer({ props }: P) {
  const b = useBrand();
  const preview = usePreview();
  const url = /^https:\/\//i.test(props.audio_url || '') ? props.audio_url : null;
  if (!url) return null;
  return (
    <View style={s.pad}>
      <View style={{ backgroundColor: b.surface, borderRadius: Math.max(b.radius, 18), ...b.card, padding: 14, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <Pressable onPress={() => (preview ? preview.blocked('Önizlemede bağlantı açılmaz.') : openUrl(url))} accessibilityRole="button" accessibilityLabel="Dinle"
          style={{ width: 46, height: 46, borderRadius: 23, backgroundColor: b.primary, alignItems: 'center', justifyContent: 'center' }}>
          <Headphones size={20} color={b.onPrimary} />
        </Pressable>
        <View style={{ flex: 1, gap: 2 }}>
          <Text numberOfLines={1} style={{ fontSize: b.fs(14), fontWeight: '800', color: b.text }}>{props.title || 'Sesli Mesaj'}</Text>
          {props.speaker ? <Text numberOfLines={1} style={{ fontSize: b.fs(11), color: b.muted }}>{props.speaker}</Text> : null}
        </View>
        {props.duration ? <Text style={{ fontSize: b.fs(11), fontWeight: '700', color: b.muted }}>{props.duration}</Text> : null}
      </View>
    </View>
  );
}

export function WaterWellMap({ props, ink }: P) {
  const b = useBrand();
  const donate = useDonateAmount();
  const countries = listOf(props.countries).filter((c) => c?.name);
  return (
    <View style={s.pad}>
      <Head text={props.title} ink={ink} right={props.total_wells ? `${props.total_wells} Kuyu` : undefined} />
      <View style={{ backgroundColor: b.surface, borderRadius: Math.max(b.radius, 18), ...b.card, padding: 14, gap: 10 }}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {countries.map((c, i) => (
            <Pressable key={i} onPress={() => donate(Number(c.amount || 0), props.action)}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingVertical: 8, borderRadius: 12, backgroundColor: `${b.primary}10` }}>
              <Droplets size={14} color={b.primary} />
              <Text style={{ fontSize: b.fs(12), fontWeight: '800', color: b.text }}>{c.name}</Text>
              <Text style={{ fontSize: b.fs(11), fontWeight: '700', color: b.primary }}>({c.wells || 0}){c.amount ? ` · ${Number(c.amount).toLocaleString('tr-TR')} ₺` : ''}</Text>
            </Pressable>
          ))}
        </View>
      </View>
    </View>
  );
}

export function OrphanCards({ props, ink }: P) {
  const b = useBrand();
  const donate = useDonateAmount();
  const items = listOf(props.items).filter((i) => i?.label);
  if (!items.length) return null;
  const monthly = Number(props.monthly_amount || 750);
  return (
    <View>
      <View style={s.pad}><Head text={props.title} ink={ink} right={`${monthly.toLocaleString('tr-TR')} ₺/ay`} /></View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.row}>
        {items.map((item, i) => {
          const uri = resolveMediaUrl(item.image_url, b.site?.url);
          return (
            <Pressable key={i} onPress={() => donate(monthly, item.action, 'TRY', { monthly: true })}
              style={{ width: 170, backgroundColor: b.surface, borderRadius: Math.max(b.radius, 16), overflow: 'hidden', ...b.card }}>
              {uri ? <Image source={{ uri }} style={{ width: '100%', height: 105 }} resizeMode="cover" /> : <View style={{ height: 90, backgroundColor: `${b.primary}15`, alignItems: 'center', justifyContent: 'center' }}><Heart size={22} color={b.primary} /></View>}
              <View style={{ padding: 10, gap: 4 }}>
                <Text numberOfLines={1} style={{ fontSize: b.fs(13), fontWeight: '800', color: b.text }}>{item.label}</Text>
                {item.count ? <Text style={{ fontSize: b.fs(11), color: b.muted }}>{item.count}</Text> : null}
                <Text style={{ fontSize: b.fs(12), fontWeight: '800', color: b.primary }}>Hamisi Ol →</Text>
              </View>
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}

export function MealCounter({ props }: P) {
  const b = useBrand();
  const donate = useDonateAmount();
  const unit = Math.max(10, Number(props.unit_amount || 150));
  const [qty, setQty] = useState(5);
  return (
    <View style={s.pad}>
      <View style={{ backgroundColor: b.surface, borderRadius: Math.max(b.radius, 18), ...b.card, padding: space.lg, gap: 12 }}>
        <Text style={{ fontSize: b.fs(14), fontWeight: '800', color: b.text }}>{props.title || 'SOFRAYA ORTAK OLUN'}</Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <View>
            <Text style={{ fontSize: b.fs(13), fontWeight: '700', color: b.text }}>{props.item_label || '1 Kişilik Sıcak Yemek'}</Text>
            <Text style={{ fontSize: b.fs(12), color: b.muted }}>{unit.toLocaleString('tr-TR')} ₺ / adet</Text>
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <Pressable onPress={() => setQty((n) => Math.max(1, n - 1))} style={{ width: 34, height: 34, borderRadius: 17, borderWidth: 1, borderColor: b.line, alignItems: 'center', justifyContent: 'center' }}><Minus size={16} color={b.text} /></Pressable>
            <Text style={{ fontSize: b.fs(16), fontWeight: '900', color: b.primary, minWidth: 26, textAlign: 'center' }}>{qty}</Text>
            <Pressable onPress={() => setQty((n) => Math.min(100, n + 1))} style={{ width: 34, height: 34, borderRadius: 17, backgroundColor: b.primary, alignItems: 'center', justifyContent: 'center' }}><Plus size={16} color={b.onPrimary} /></Pressable>
          </View>
        </View>
        <Pressable onPress={() => donate(qty * unit, props.action)}
          style={{ backgroundColor: b.primary, borderRadius: b.buttonRadius, minHeight: 44, alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ color: b.onPrimary, fontSize: b.fs(14), fontWeight: '800' }}>{props.button_label || 'Bağışla'} · {(qty * unit).toLocaleString('tr-TR')} ₺</Text>
        </Pressable>
      </View>
    </View>
  );
}

export function GiftCertificate({ props }: P) {
  const b = useBrand();
  const open = useAction();
  return (
    <View style={s.pad}>
      <View style={{ backgroundColor: `${b.accent}18`, borderRadius: Math.max(b.radius, 18), borderWidth: 1, borderColor: `${b.accent}50`, padding: space.lg, gap: 8 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Gift size={18} color={b.accent} />
          <Text style={{ fontSize: 11, fontWeight: '800', color: b.accent }}>{props.badge || 'SEVDİKLERİNİZ ADINA'}</Text>
        </View>
        <Text style={{ fontSize: b.fs(17), fontWeight: '800', color: b.text }}>{props.title || 'Hayır Sertifikası Hediye Edin'}</Text>
        {props.text ? <Text style={{ fontSize: b.fs(12), color: b.muted, lineHeight: b.fs(18) }}>{props.text}</Text> : null}
        <Pressable onPress={() => open(isKnown(props.action) ? props.action : { type: 'screen', target: 'bagis-yap' })}
          style={{ alignSelf: 'flex-start', backgroundColor: b.accent, paddingHorizontal: 16, paddingVertical: 10, borderRadius: b.buttonRadius, marginTop: 4 }}>
          <Text style={{ color: b.onAccent, fontSize: b.fs(13), fontWeight: '800' }}>{props.button_label || 'Sertifika Oluştur'}</Text>
        </Pressable>
      </View>
    </View>
  );
}

export function CurrencyDonate({ props }: P) {
  const b = useBrand();
  const donate = useDonateAmount();
  const [cur, setCur] = useState<SupportedCurrency>('TRY');
  // Kurumun tahsil edemediği para birimi gösterilmez.
  const { data: settings } = useQuery({ queryKey: ['public', 'org-settings'], queryFn: fetchOrgSettings });
  const allowed = settings?.enabled_payment_currencies || ['TRY'];
  const currencies = (['TRY', 'USD', 'EUR'] as const).filter((k) => k === 'TRY' || allowed.includes(k));
  const map = { TRY: `${props.try_amount || 500} ₺`, USD: `$${props.usd_amount || 25}`, EUR: `€${props.eur_amount || 25}` };
  return (
    <View style={s.pad}>
      <View style={{ backgroundColor: b.surface, borderRadius: Math.max(b.radius, 18), ...b.card, padding: space.lg, gap: 10 }}>
        <Text style={{ fontSize: b.fs(14), fontWeight: '800', color: b.text }}>{props.title || 'HIZLI DÖVİZ / TL BAĞIŞI'}</Text>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          {currencies.map((k) => (
            <Pressable key={k} onPress={() => setCur(k)} style={{ flex: 1, paddingVertical: 9, borderRadius: radius.pill, borderWidth: 1, borderColor: cur === k ? b.primary : b.line, backgroundColor: cur === k ? b.primary : b.surface, alignItems: 'center' }}>
              <Text style={{ fontSize: b.fs(12), fontWeight: '800', color: cur === k ? b.onPrimary : b.text }}>{k} · {map[k]}</Text>
            </Pressable>
          ))}
        </View>
        <Pressable onPress={() => donate({ TRY: Number(props.try_amount || 500), USD: Number(props.usd_amount || 25), EUR: Number(props.eur_amount || 25) }[cur], props.action, cur)}
          style={{ backgroundColor: b.primary, borderRadius: b.buttonRadius, minHeight: 44, alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ color: b.onPrimary, fontSize: b.fs(14), fontWeight: '800' }}>{props.button_label || 'Bağışa Devam Et'} ({map[cur]})</Text>
        </Pressable>
      </View>
    </View>
  );
}

export function CurriculumTabs({ props, ink }: P) {
  const b = useBrand();
  const open = useAction();
  const items = listOf(props.items).filter((i) => i?.label);
  const [idx, setIdx] = useState(0);
  if (!items.length) return null;
  const active = items[idx] || items[0];
  return (
    <View style={[s.pad, { gap: 8 }]}>
      <Head text={props.title} ink={ink} />
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
        {items.map((it, i) => (
          <Pressable key={i} onPress={() => setIdx(i)} style={{ paddingHorizontal: 14, paddingVertical: 8, borderRadius: radius.pill, backgroundColor: i === idx ? b.primary : b.surface, borderWidth: 1, borderColor: i === idx ? b.primary : b.line }}>
            <Text style={{ fontSize: b.fs(12), fontWeight: '800', color: i === idx ? b.onPrimary : b.text }}>{it.label}</Text>
          </Pressable>
        ))}
      </ScrollView>
      <View style={{ backgroundColor: b.surface, borderRadius: Math.max(b.radius, 16), ...b.card, padding: 14, gap: 6 }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <Text style={{ fontSize: b.fs(15), fontWeight: '800', color: b.primary }}>{active.label}</Text>
          {active.age ? <Text style={{ fontSize: b.fs(11), fontWeight: '700', color: b.accent }}>{active.age}</Text> : null}
        </View>
        <Text style={{ fontSize: b.fs(13), color: b.muted, lineHeight: b.fs(19) }}>{active.text}</Text>
        {isKnown(active.action) ? (
          <Pressable onPress={() => open(active.action)} style={{ alignSelf: 'flex-start', marginTop: 4 }}>
            <Text style={{ fontSize: b.fs(12), fontWeight: '800', color: b.primary }}>Detayları İncele →</Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

export function BranchCards({ props, ink }: P) {
  const b = useBrand();
  const items = listOf(props.items).filter((i) => i?.name);
  if (!items.length) return null;
  return (
    <View style={[s.pad, { gap: 8 }]}>
      <Head text={props.title} ink={ink} right={`${items.length} Şube`} />
      {items.map((it, i) => (
        <View key={i} style={{ backgroundColor: b.surface, borderRadius: Math.min(b.radius, 14), ...b.card, padding: 12, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <View style={{ width: 36, height: 36, borderRadius: 10, backgroundColor: `${b.primary}14`, alignItems: 'center', justifyContent: 'center' }}><MapPin size={18} color={b.primary} /></View>
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: b.fs(13), fontWeight: '800', color: b.text }}>{it.name}</Text>
            {it.address ? <Text style={{ fontSize: b.fs(11), color: b.muted }}>{it.address}</Text> : null}
          </View>
          {it.phone ? <Text onPress={() => call(it.phone)} style={{ fontSize: b.fs(11), fontWeight: '700', color: b.primary }}>{it.phone}</Text> : null}
        </View>
      ))}
    </View>
  );
}

export function TeamGrid({ props, ink }: P) {
  const b = useBrand();
  const items = listOf(props.items).filter((i) => i?.name);
  if (!items.length) return null;
  return (
    <View>
      <View style={s.pad}><Head text={props.title} ink={ink} /></View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.row}>
        {items.map((it, i) => {
          const uri = resolveMediaUrl(it.image_url, b.site?.url);
          return (
            <View key={i} style={{ width: 132, backgroundColor: b.surface, borderRadius: Math.max(b.radius, 16), ...b.card, padding: 12, alignItems: 'center', gap: 6 }}>
              {uri ? <Image source={{ uri }} style={{ width: 64, height: 64, borderRadius: 32 }} resizeMode="cover" /> : (
                <View style={{ width: 64, height: 64, borderRadius: 32, backgroundColor: `${b.primary}14`, alignItems: 'center', justifyContent: 'center' }}><Users size={24} color={b.primary} /></View>
              )}
              <Text numberOfLines={1} style={{ fontSize: b.fs(12), fontWeight: '800', color: b.text, textAlign: 'center' }}>{it.name}</Text>
              {it.role ? <Text numberOfLines={1} style={{ fontSize: b.fs(10), color: b.muted, textAlign: 'center' }}>{it.role}</Text> : null}
            </View>
          );
        })}
      </ScrollView>
    </View>
  );
}

export function EnrollmentCta({ props }: P) {
  const b = useBrand();
  const open = useAction();
  return (
    <View style={s.pad}>
      <View style={{ backgroundColor: b.primary, borderRadius: Math.max(b.radius, 18), padding: space.lg, gap: 8 }}>
        {props.badge ? <Text style={{ color: '#E8D8A0', fontSize: 11, fontWeight: '800' }}>{props.badge}</Text> : null}
        <Text style={{ color: b.onPrimary, fontSize: b.fs(18), fontWeight: '800' }}>{props.title || 'Online Kayıt Başvurusu'}</Text>
        {props.text ? <Text style={{ color: b.onPrimary, opacity: 0.9, fontSize: b.fs(13) }}>{props.text}</Text> : null}
        <Pressable onPress={() => open(isKnown(props.action) ? props.action : { type: 'screen', target: 'iletisim' })}
          style={{ alignSelf: 'flex-start', backgroundColor: b.accent, paddingHorizontal: 16, paddingVertical: 10, borderRadius: b.buttonRadius, marginTop: 4 }}>
          <Text style={{ color: b.onAccent, fontSize: b.fs(13), fontWeight: '800' }}>{props.button_label || 'Ön Kayıt Yap'}</Text>
        </Pressable>
      </View>
    </View>
  );
}

export function GoalRing({ props }: P) {
  const b = useBrand();
  const open = useAction();
  const { data: campaigns = [] } = useCampaigns();
  const campaign = props.campaign ? campaigns.find((c) => c.id === props.campaign) : undefined;
  const live = campaign ? percent(campaign) : null;
  if (props.campaign ? live === null : props.percent === undefined) return null;
  const pct = live ?? Math.min(100, Math.max(0, Number(props.percent || 0)));
  const collected = campaign ? money(campaign.collected_cents || 0) : props.collected_text;
  const target = campaign ? money(campaign.target_cents || 0) : props.target_text;
  return (
    <View style={s.pad}>
      <Pressable onPress={() => open(isKnown(props.action) ? props.action : campaign ? { type: 'campaign', target: campaign.slug } : { type: 'screen', target: 'bagis-yap' })}
        style={{ backgroundColor: b.surface, borderRadius: Math.max(b.radius, 18), ...b.card, padding: space.lg, flexDirection: 'row', alignItems: 'center', gap: 16 }}>
        <View style={{ width: 72, height: 72, borderRadius: 36, borderWidth: 6, borderColor: b.primary, alignItems: 'center', justifyContent: 'center', backgroundColor: `${b.primary}10` }}>
          <Text style={{ fontSize: b.fs(16), fontWeight: '900', color: b.primary }}>%{pct}</Text>
        </View>
        <View style={{ flex: 1, gap: 3 }}>
          <Text style={{ fontSize: b.fs(12), fontWeight: '800', color: b.muted }}>{props.title || 'KAMPANYA HEDEFİMİZ'}</Text>
          {collected ? <Text style={{ fontSize: b.fs(18), fontWeight: '900', color: b.text }}>{collected}</Text> : null}
          {target ? <Text style={{ fontSize: b.fs(11), color: b.muted }}>Hedef: {target}</Text> : null}
        </View>
        <ChevronRight size={18} color={b.primary} />
      </Pressable>
    </View>
  );
}

type PollResult = { total: number; counts: Record<string, number> };
const KEY_VOTER = 'einfak_poll_voter';

/** Bu telefonun rastgele kimliği: bir telefon bir oy verir. */
async function voterId(): Promise<string> {
  const saved = await getItem(KEY_VOTER);
  if (saved) return saved;
  const part = () => Math.random().toString(36).slice(2, 12).padEnd(10, '0');
  const id = `${part()}${part()}`;
  await setItem(KEY_VOTER, id);
  return id;
}

export function PollCard({ props, id }: P) {
  const b = useBrand();
  const preview = usePreview();
  const opts = listOf(props.options).filter((o) => o?.label);
  const [pick, setPick] = useState<string | null>(null);
  const [result, setResult] = useState<PollResult | null>(null);
  const [busy, setBusy] = useState(false);
  const pickKey = `einfak_poll_${id}`;
  useEffect(() => {
    if (preview || !id) return;
    let alive = true;
    getItem(pickKey).then(async (saved) => {
      if (!alive || !saved) return;
      setPick(saved);
      const r = await pub<PollResult>(`/public/app-poll/${id}`).catch(() => null);
      if (alive && r) setResult(r);
    });
    return () => { alive = false; };
  }, [preview, id, pickKey]);
  if (!opts.length) return null;
  const vote = async (label: string) => {
    if (preview) return preview.blocked('Önizlemede oy verilmez.');
    if (busy) return;
    setBusy(true);
    try {
      setResult(await pub<PollResult>(`/public/app-poll/${id}`, { method: 'POST', body: { option: label, voter: await voterId() } }));
      setPick(label);
      await setItem(pickKey, label);
    } catch (error) {
      notify((error as Error).message || 'Oyunuz kaydedilemedi.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <View style={s.pad}>
      <View style={{ backgroundColor: b.surface, borderRadius: Math.max(b.radius, 18), ...b.card, padding: space.lg, gap: 10 }}>
        <Text style={{ fontSize: b.fs(14), fontWeight: '800', color: b.text }}>{props.question || 'Anket'}</Text>
        {opts.map((o, i) => {
          const on = pick === o.label;
          const pct = result && result.total > 0 ? Math.round(((result.counts[o.label] || 0) * 100) / result.total) : 0;
          return (
            <Pressable key={i} onPress={() => vote(o.label)} disabled={busy} accessibilityRole="radio" accessibilityState={{ selected: on }}
              style={{ borderRadius: 12, borderWidth: 1, borderColor: on ? b.primary : b.line, overflow: 'hidden' }}>
              {result ? <View style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: `${pct}%`, backgroundColor: `${b.primary}1F` }} /> : null}
              <View style={{ padding: 11, flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
                <Text style={{ flex: 1, fontSize: b.fs(13), fontWeight: '700', color: on ? b.primary : b.text }}>{on ? '✓ ' : ''}{o.label}</Text>
                {result ? <Text style={{ fontSize: b.fs(12), fontWeight: '800', color: b.primary }}>%{pct}</Text> : null}
              </View>
            </Pressable>
          );
        })}
        {result ? <Text style={{ fontSize: b.fs(11), color: b.muted }}>{result.total} oy</Text> : null}
      </View>
    </View>
  );
}

export function FloatingSupport({ props }: P) {
  const b = useBrand();
  const open = useAction();
  return (
    <View style={s.pad}>
      <Pressable onPress={() => open(isKnown(props.action) ? props.action : { type: 'screen', target: 'iletisim' })}
        style={{ backgroundColor: '#16A34A', borderRadius: Math.max(b.radius, 18), padding: 14, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <View style={{ width: 42, height: 42, borderRadius: 21, backgroundColor: 'rgba(255,255,255,0.2)', alignItems: 'center', justifyContent: 'center' }}><MessageCircle size={22} color="#FFFFFF" /></View>
        <View style={{ flex: 1 }}>
          <Text style={{ color: '#FFFFFF', fontSize: b.fs(14), fontWeight: '800' }}>{props.title || 'Sorunuz mu var?'}</Text>
          {props.text ? <Text style={{ color: 'rgba(255,255,255,0.9)', fontSize: b.fs(11) }}>{props.text}</Text> : null}
        </View>
        <View style={{ backgroundColor: '#FFFFFF', paddingHorizontal: 10, paddingVertical: 6, borderRadius: 99 }}>
          <Text style={{ color: '#16A34A', fontSize: 11, fontWeight: '800' }}>{props.button_label || 'Yaz'}</Text>
        </View>
      </Pressable>
    </View>
  );
}

export function FaqSearch({ props, ink }: P) {
  const b = useBrand();
  const [q, setQ] = useState('');
  const [openIdx, setOpenIdx] = useState<number | null>(0);
  const items = listOf(props.items).filter((i) => i?.q && (!q.trim() || `${i.q} ${i.a}`.toLowerCase().includes(q.trim().toLowerCase())));
  return (
    <View style={[s.pad, { gap: 8 }]}>
      <Head text={props.title} ink={ink} />
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: b.surface, ...b.card, borderRadius: b.buttonRadius, paddingHorizontal: 12 }}>
        <Search size={16} color={b.muted} />
        <TextInput value={q} onChangeText={setQ} placeholder="Soru ara..." placeholderTextColor={b.muted} style={{ flex: 1, paddingVertical: 10, fontSize: b.fs(13), color: b.text }} />
      </View>
      {items.map((it, i) => (
        <Pressable key={i} onPress={() => setOpenIdx(openIdx === i ? null : i)} style={{ backgroundColor: b.surface, borderRadius: 12, ...b.card, padding: 12, gap: 6 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <Text style={{ flex: 1, fontSize: b.fs(13), fontWeight: '800', color: b.text }}>{it.q}</Text>
            {openIdx === i ? <ChevronUp size={16} color={b.primary} /> : <ChevronDown size={16} color={b.muted} />}
          </View>
          {openIdx === i ? <Text style={{ fontSize: b.fs(12), color: b.muted, lineHeight: b.fs(18) }}>{it.a}</Text> : null}
        </Pressable>
      ))}
    </View>
  );
}

export function Timeline({ props, ink }: P) {
  const b = useBrand();
  const items = listOf(props.items).filter((i) => i?.year && i?.title);
  if (!items.length) return null;
  return (
    <View style={[s.pad, { gap: 10 }]}>
      <Head text={props.title} ink={ink} />
      {items.map((it, i) => (
        <View key={i} style={{ flexDirection: 'row', gap: 12 }}>
          <View style={{ alignItems: 'center', width: 54 }}>
            <View style={{ backgroundColor: b.primary, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 99 }}>
              <Text style={{ color: b.onPrimary, fontSize: 11, fontWeight: '800' }}>{it.year}</Text>
            </View>
            {i < items.length - 1 ? <View style={{ width: 2, flex: 1, backgroundColor: `${b.primary}30`, marginTop: 4 }} /> : null}
          </View>
          <View style={{ flex: 1, backgroundColor: b.surface, borderRadius: 14, ...b.card, padding: 12, marginBottom: 4 }}>
            <Text style={{ fontSize: b.fs(13), fontWeight: '800', color: b.text }}>{it.title}</Text>
            {it.text ? <Text style={{ fontSize: b.fs(12), color: b.muted, marginTop: 2 }}>{it.text}</Text> : null}
          </View>
        </View>
      ))}
    </View>
  );
}

const s = StyleSheet.create({
  pad: { paddingHorizontal: space.lg },
  row: { paddingHorizontal: space.lg, gap: space.sm },
  titleRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 6 },
});
