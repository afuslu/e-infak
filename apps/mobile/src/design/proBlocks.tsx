import React, { useState } from 'react';
import { Image, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import {
  ChevronDown, ChevronRight, ChevronUp, Droplets, Gift, Headphones, Heart,
  MapPin, MessageCircle, Minus, Play, Plus, Search, Users,
} from 'lucide-react-native';
import { resolveMediaUrl } from '@/api/public';
import { openUrl } from '@/lib/format';
import { radius, space } from '@/theme';
import { isKnown } from './actions';
import { useAction, useBrand } from './useAppDesign';

type P = { props: Record<string, any>; ink: string };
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
      <View style={{ backgroundColor: b.surface, borderRadius: Math.max(b.radius, 20), overflow: 'hidden', borderWidth: 1, borderColor: b.line }}>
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
              <View style={{ alignSelf: 'flex-end', backgroundColor: 'rgba(0,0,0,0.55)', paddingHorizontal: 7, paddingVertical: 2, borderRadius: 99 }}>
                <Text style={{ color: '#FFFFFF', fontSize: 10, fontWeight: '700' }}>{item.duration || '0:45'}</Text>
              </View>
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
  const [playing, setPlaying] = useState(false);
  return (
    <View style={s.pad}>
      <View style={{ backgroundColor: b.surface, borderRadius: Math.max(b.radius, 18), borderWidth: 1, borderColor: b.line, padding: 14, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <Pressable onPress={() => { setPlaying((v) => !v); if (props.audio_url) openUrl(props.audio_url); }}
          style={{ width: 46, height: 46, borderRadius: 23, backgroundColor: b.primary, alignItems: 'center', justifyContent: 'center' }}>
          <Headphones size={20} color={b.onPrimary} />
        </Pressable>
        <View style={{ flex: 1, gap: 2 }}>
          <Text numberOfLines={1} style={{ fontSize: b.fs(14), fontWeight: '800', color: b.text }}>{props.title || 'Sesli Mesaj'}</Text>
          {props.speaker ? <Text numberOfLines={1} style={{ fontSize: b.fs(11), color: b.muted }}>{props.speaker}</Text> : null}
          <View style={{ height: 4, borderRadius: 2, backgroundColor: `${b.primary}20`, marginTop: 4, overflow: 'hidden' }}>
            <View style={{ height: '100%', width: playing ? '62%' : '18%', backgroundColor: b.primary }} />
          </View>
        </View>
        <Text style={{ fontSize: b.fs(11), fontWeight: '700', color: b.muted }}>{props.duration || '03:24'}</Text>
      </View>
    </View>
  );
}

export function WaterWellMap({ props, ink }: P) {
  const b = useBrand();
  const open = useAction();
  const countries = listOf(props.countries).filter((c) => c?.name);
  return (
    <View style={s.pad}>
      <Head text={props.title} ink={ink} right={`${props.total_wells || 0} Kuyu`} />
      <View style={{ backgroundColor: b.surface, borderRadius: Math.max(b.radius, 18), borderWidth: 1, borderColor: b.line, padding: 14, gap: 10 }}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {countries.map((c, i) => (
            <Pressable key={i} onPress={() => open(isKnown(props.action) ? props.action : { type: 'screen', target: 'bagis-yap' })}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingVertical: 8, borderRadius: 12, backgroundColor: `${b.primary}10` }}>
              <Droplets size={14} color={b.primary} />
              <Text style={{ fontSize: b.fs(12), fontWeight: '800', color: b.text }}>{c.name}</Text>
              <Text style={{ fontSize: b.fs(11), fontWeight: '700', color: b.primary }}>({c.wells})</Text>
            </Pressable>
          ))}
        </View>
      </View>
    </View>
  );
}

export function OrphanCards({ props, ink }: P) {
  const b = useBrand();
  const open = useAction();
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
            <Pressable key={i} onPress={() => open(isKnown(item.action) ? item.action : { type: 'screen', target: 'bagis-yap' })}
              style={{ width: 170, backgroundColor: b.surface, borderRadius: Math.max(b.radius, 16), overflow: 'hidden', borderWidth: 1, borderColor: b.line }}>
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
  const open = useAction();
  const unit = Math.max(10, Number(props.unit_amount || 150));
  const [qty, setQty] = useState(5);
  return (
    <View style={s.pad}>
      <View style={{ backgroundColor: b.surface, borderRadius: Math.max(b.radius, 18), borderWidth: 1, borderColor: b.line, padding: space.lg, gap: 12 }}>
        <Text style={{ fontSize: b.fs(14), fontWeight: '800', color: b.text }}>{props.title || 'SOFRAYA ORTAK OLUN'}</Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <View>
            <Text style={{ fontSize: b.fs(13), fontWeight: '700', color: b.text }}>{props.item_label || '1 Kişilik Sıcak Yemek'}</Text>
            <Text style={{ fontSize: b.fs(12), color: b.muted }}>{unit.toLocaleString('tr-TR')} ₺ / adet</Text>
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <Pressable onPress={() => setQty((n) => Math.max(1, n - 1))} style={{ width: 34, height: 34, borderRadius: 17, borderWidth: 1, borderColor: b.line, alignItems: 'center', justifyContent: 'center' }}><Minus size={16} color={b.text} /></Pressable>
            <Text style={{ fontSize: b.fs(16), fontWeight: '900', color: b.primary, minWidth: 26, textAlign: 'center' }}>{qty}</Text>
            <Pressable onPress={() => setQty((n) => n + 1)} style={{ width: 34, height: 34, borderRadius: 17, backgroundColor: b.primary, alignItems: 'center', justifyContent: 'center' }}><Plus size={16} color={b.onPrimary} /></Pressable>
          </View>
        </View>
        <Pressable onPress={() => open(isKnown(props.action) ? props.action : { type: 'screen', target: 'bagis-yap' })}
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
  const open = useAction();
  const [cur, setCur] = useState<'TRY' | 'USD' | 'EUR'>('TRY');
  const map = { TRY: `${props.try_amount || 500} ₺`, USD: `$${props.usd_amount || 25}`, EUR: `€${props.eur_amount || 25}` };
  return (
    <View style={s.pad}>
      <View style={{ backgroundColor: b.surface, borderRadius: Math.max(b.radius, 18), borderWidth: 1, borderColor: b.line, padding: space.lg, gap: 10 }}>
        <Text style={{ fontSize: b.fs(14), fontWeight: '800', color: b.text }}>{props.title || 'HIZLI DÖVİZ / TL BAĞIŞI'}</Text>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          {(['TRY', 'USD', 'EUR'] as const).map((k) => (
            <Pressable key={k} onPress={() => setCur(k)} style={{ flex: 1, paddingVertical: 9, borderRadius: radius.pill, borderWidth: 1, borderColor: cur === k ? b.primary : b.line, backgroundColor: cur === k ? b.primary : b.surface, alignItems: 'center' }}>
              <Text style={{ fontSize: b.fs(12), fontWeight: '800', color: cur === k ? b.onPrimary : b.text }}>{k} · {map[k]}</Text>
            </Pressable>
          ))}
        </View>
        <Pressable onPress={() => open(isKnown(props.action) ? props.action : { type: 'screen', target: 'bagis-yap' })}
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
      <View style={{ backgroundColor: b.surface, borderRadius: Math.max(b.radius, 16), borderWidth: 1, borderColor: b.line, padding: 14, gap: 6 }}>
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
        <View key={i} style={{ backgroundColor: b.surface, borderRadius: Math.min(b.radius, 14), borderWidth: 1, borderColor: b.line, padding: 12, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <View style={{ width: 36, height: 36, borderRadius: 10, backgroundColor: `${b.primary}14`, alignItems: 'center', justifyContent: 'center' }}><MapPin size={18} color={b.primary} /></View>
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: b.fs(13), fontWeight: '800', color: b.text }}>{it.name}</Text>
            {it.address ? <Text style={{ fontSize: b.fs(11), color: b.muted }}>{it.address}</Text> : null}
          </View>
          {it.phone ? <Text style={{ fontSize: b.fs(11), fontWeight: '700', color: b.primary }}>{it.phone}</Text> : null}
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
            <View key={i} style={{ width: 132, backgroundColor: b.surface, borderRadius: Math.max(b.radius, 16), borderWidth: 1, borderColor: b.line, padding: 12, alignItems: 'center', gap: 6 }}>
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
  const pct = Math.min(100, Math.max(0, Number(props.percent || 0)));
  return (
    <View style={s.pad}>
      <Pressable onPress={() => open(isKnown(props.action) ? props.action : { type: 'screen', target: 'bagis-yap' })}
        style={{ backgroundColor: b.surface, borderRadius: Math.max(b.radius, 18), borderWidth: 1, borderColor: b.line, padding: space.lg, flexDirection: 'row', alignItems: 'center', gap: 16 }}>
        <View style={{ width: 72, height: 72, borderRadius: 36, borderWidth: 6, borderColor: b.primary, alignItems: 'center', justifyContent: 'center', backgroundColor: `${b.primary}10` }}>
          <Text style={{ fontSize: b.fs(16), fontWeight: '900', color: b.primary }}>%{pct}</Text>
        </View>
        <View style={{ flex: 1, gap: 3 }}>
          <Text style={{ fontSize: b.fs(12), fontWeight: '800', color: b.muted }}>{props.title || 'KAMPANYA HEDEFİMİZ'}</Text>
          <Text style={{ fontSize: b.fs(18), fontWeight: '900', color: b.text }}>{props.collected_text || '740.000 ₺'}</Text>
          <Text style={{ fontSize: b.fs(11), color: b.muted }}>Hedef: {props.target_text || '1.000.000 ₺'}</Text>
        </View>
        <ChevronRight size={18} color={b.primary} />
      </Pressable>
    </View>
  );
}

export function PollCard({ props }: P) {
  const b = useBrand();
  const opts = listOf(props.options).filter((o) => o?.label);
  const [pick, setPick] = useState<number | null>(null);
  if (!opts.length) return null;
  return (
    <View style={s.pad}>
      <View style={{ backgroundColor: b.surface, borderRadius: Math.max(b.radius, 18), borderWidth: 1, borderColor: b.line, padding: space.lg, gap: 10 }}>
        <Text style={{ fontSize: b.fs(14), fontWeight: '800', color: b.text }}>{props.question || 'Anket'}</Text>
        {opts.map((o, i) => (
          <Pressable key={i} onPress={() => setPick(i)} style={{ padding: 11, borderRadius: 12, borderWidth: 1, borderColor: pick === i ? b.primary : b.line, backgroundColor: pick === i ? `${b.primary}14` : b.surface, flexDirection: 'row', justifyContent: 'space-between' }}>
            <Text style={{ fontSize: b.fs(13), fontWeight: '700', color: pick === i ? b.primary : b.text }}>{o.label}</Text>
            {pick !== null ? <Text style={{ fontSize: b.fs(12), fontWeight: '800', color: b.primary }}>{pick === i ? '✓ Seçildi' : ''}</Text> : null}
          </Pressable>
        ))}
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
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: b.surface, borderWidth: 1, borderColor: b.line, borderRadius: b.buttonRadius, paddingHorizontal: 12 }}>
        <Search size={16} color={b.muted} />
        <TextInput value={q} onChangeText={setQ} placeholder="Soru ara..." placeholderTextColor={b.muted} style={{ flex: 1, paddingVertical: 10, fontSize: b.fs(13), color: b.text }} />
      </View>
      {items.map((it, i) => (
        <Pressable key={i} onPress={() => setOpenIdx(openIdx === i ? null : i)} style={{ backgroundColor: b.surface, borderRadius: 12, borderWidth: 1, borderColor: b.line, padding: 12, gap: 6 }}>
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
          <View style={{ flex: 1, backgroundColor: b.surface, borderRadius: 14, borderWidth: 1, borderColor: b.line, padding: 12, marginBottom: 4 }}>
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
