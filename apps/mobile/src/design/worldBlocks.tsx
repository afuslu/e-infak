import React, { useState } from 'react';
import { Image, Pressable, Share, StyleSheet, View } from 'react-native';
import { Award, MapPin, Minus, Plus, Share2, ShieldCheck, Users } from 'lucide-react-native';
import { resolveMediaUrl } from '@/api/public';
import { openUrl } from '@/lib/format';
import { radius, space } from '@/theme';
import { isKnown } from './actions';
import { Text } from './Text';
import { useDonateAmount } from './donate';
import { useAction, useBrand, usePreview } from './useAppDesign';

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

export function ToggleDonate({ props }: P) {
  const b = useBrand();
  const donate = useDonateAmount();
  const [freq, setFreq] = useState<'once' | 'monthly'>('monthly');
  const raw = listOf(props.amounts).map((a) => Number(a?.amount)).filter((n) => n > 0);
  const choices = raw.length ? raw : [250, 500, 1000, 2500];
  const [amount, setAmount] = useState(choices[0]);
  return (
    <View style={s.pad}>
      <View style={{ backgroundColor: b.surface, borderRadius: Math.max(b.radius, 20), ...b.card, padding: space.lg, gap: 12 }}>
        {props.title ? <Text style={{ fontSize: b.fs(14), fontWeight: '800', color: b.text }}>{props.title}</Text> : null}
        <View style={{ flexDirection: 'row', backgroundColor: `${b.primary}12`, borderRadius: radius.pill, padding: 4 }}>
          {(['once', 'monthly'] as const).map((k) => (
            <Pressable key={k} onPress={() => setFreq(k)} style={{ flex: 1, paddingVertical: 8, borderRadius: radius.pill, backgroundColor: freq === k ? b.primary : 'transparent', alignItems: 'center' }}>
              <Text style={{ fontSize: b.fs(12), fontWeight: '800', color: freq === k ? b.onPrimary : b.primary }}>
                {k === 'once' ? (props.once_label || 'Tek Sefer') : (props.monthly_label || 'Aylık Düzenli')}
              </Text>
            </Pressable>
          ))}
        </View>
        {freq === 'monthly' && props.monthly_hint ? (
          <Text style={{ fontSize: b.fs(11), fontWeight: '700', color: b.accent }}>{props.monthly_hint}</Text>
        ) : null}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {choices.map((n, i) => (
            <Pressable key={i} onPress={() => setAmount(n)} style={{ flex: 1, minWidth: '21%', paddingVertical: 9, borderRadius: 12, borderWidth: 1, borderColor: amount === n ? b.primary : b.line, backgroundColor: amount === n ? `${b.primary}14` : b.surface, alignItems: 'center' }}>
              <Text style={{ fontSize: b.fs(13), fontWeight: '800', color: amount === n ? b.primary : b.text }}>{n.toLocaleString('tr-TR')} ₺</Text>
            </Pressable>
          ))}
        </View>
        <Pressable onPress={() => donate(amount, props.action, 'TRY', { monthly: freq === 'monthly' })} accessibilityRole="button"
          style={{ backgroundColor: b.primary, borderRadius: b.buttonRadius, minHeight: 46, alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ color: b.onPrimary, fontSize: b.fs(14), fontWeight: '800' }}>
            {props.button_label || 'Bağışa Devam Et'} · {amount.toLocaleString('tr-TR')} ₺{freq === 'monthly' ? '/ay' : ''}
          </Text>
        </Pressable>
      </View>
    </View>
  );
}

export function FundAllocation({ props, ink }: P) {
  const b = useBrand();
  const items = listOf(props.items).filter((i) => i?.label);
  if (!items.length) return null;
  const palette = [b.primary, b.accent, '#0284C7', '#64748B', '#94A3B8'];
  return (
    <View style={s.pad}>
      <Head text={props.title} ink={ink} />
      <View style={{ backgroundColor: b.surface, borderRadius: Math.max(b.radius, 18), ...b.card, padding: space.lg, gap: 10 }}>
        {props.subtitle ? <Text style={{ fontSize: b.fs(12), color: b.muted }}>{props.subtitle}</Text> : null}
        <View style={{ height: 12, borderRadius: 6, overflow: 'hidden', flexDirection: 'row', backgroundColor: b.line }}>
          {items.map((it, i) => (
            <View key={i} style={{ flex: Math.max(1, Number(it.percent || 10)), backgroundColor: palette[i % palette.length] }} />
          ))}
        </View>
        <View style={{ gap: 6 }}>
          {items.map((it, i) => (
            <View key={i} style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: palette[i % palette.length] }} />
                <Text style={{ fontSize: b.fs(12), fontWeight: '700', color: b.text }}>{it.label}</Text>
              </View>
              <Text style={{ fontSize: b.fs(12), fontWeight: '800', color: palette[i % palette.length] }}>%{it.percent}</Text>
            </View>
          ))}
        </View>
      </View>
    </View>
  );
}

export function GivingCircle({ props }: P) {
  const b = useBrand();
  const open = useAction();
  const pct = Math.min(100, Math.max(0, Number(props.percent || 0)));
  const preview = usePreview();
  const share = () => preview ? preview.blocked('Önizlemede paylaşılmaz.') : Share.share({ message: props.share_text || `${props.title || 'İyilik Halkası'} — ${b.name}` }).catch(() => {});
  return (
    <View style={s.pad}>
      <View style={{ backgroundColor: b.surface, borderRadius: Math.max(b.radius, 20), ...b.card, padding: space.lg, gap: 10 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <View style={{ backgroundColor: `${b.accent}20`, paddingHorizontal: 10, paddingVertical: 3, borderRadius: 99 }}>
            <Text style={{ color: b.accent, fontSize: 10, fontWeight: '800' }}>{props.badge || 'TAKIM HEDEFİ'}</Text>
          </View>
          {props.members_text ? <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
            <Users size={14} color={b.primary} />
            <Text style={{ fontSize: b.fs(11), fontWeight: '700', color: b.muted }}>{props.members_text}</Text>
          </View> : null}
        </View>
        <Text style={{ fontSize: b.fs(17), fontWeight: '800', color: b.text }}>{props.title || 'İyilik Halkası'}</Text>
        {props.text ? <Text style={{ fontSize: b.fs(12), color: b.muted, lineHeight: b.fs(18) }}>{props.text}</Text> : null}
        {props.percent !== undefined ? <View style={{ height: 8, borderRadius: 4, backgroundColor: b.line, overflow: 'hidden' }}>
          <View style={{ height: '100%', width: `${pct}%`, backgroundColor: b.primary }} />
        </View> : null}
        <View style={{ flexDirection: 'row', gap: 8, marginTop: 2 }}>
          <Pressable onPress={() => open(isKnown(props.action) ? props.action : { type: 'screen', target: 'bagis-yap' })}
            style={{ flex: 1, backgroundColor: b.primary, borderRadius: b.buttonRadius, minHeight: 42, alignItems: 'center', justifyContent: 'center' }}>
            <Text style={{ color: b.onPrimary, fontSize: b.fs(13), fontWeight: '800' }}>{props.button_label || 'Halkaya Katıl'}</Text>
          </Pressable>
          <Pressable onPress={share} style={{ paddingHorizontal: 14, borderRadius: b.buttonRadius, borderWidth: 1, borderColor: b.primary, minHeight: 42, flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Share2 size={15} color={b.primary} />
            <Text style={{ color: b.primary, fontSize: b.fs(12), fontWeight: '800' }}>Paylaş</Text>
          </Pressable>
        </View>
      </View>
    </View>
  );
}

export function DonorMilestones({ props, ink }: P) {
  const b = useBrand();
  const open = useAction();
  const badges = listOf(props.badges).filter((x) => x?.label);
  return (
    <View style={s.pad}>
      <Head text={props.title} ink={ink} />
      <View style={{ backgroundColor: b.surface, borderRadius: Math.max(b.radius, 18), ...b.card, padding: space.lg, gap: 10 }}>
        {props.subtitle ? <Text style={{ fontSize: b.fs(12), color: b.muted }}>{props.subtitle}</Text> : null}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {badges.map((bd, i) => (
            <View key={i} style={{ flex: 1, minWidth: '45%', backgroundColor: `${b.primary}0E`, borderRadius: 14, padding: 10, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Award size={18} color={b.accent} />
              <View style={{ flex: 1 }}>
                <Text numberOfLines={1} style={{ fontSize: b.fs(12), fontWeight: '800', color: b.text }}>{bd.label}</Text>
                {bd.detail ? <Text numberOfLines={1} style={{ fontSize: 10, color: b.muted }}>{bd.detail}</Text> : null}
              </View>
            </View>
          ))}
        </View>
        {isKnown(props.action) ? (
          <Pressable onPress={() => open(props.action)} style={{ alignSelf: 'flex-start' }}>
            <Text style={{ fontSize: b.fs(12), fontWeight: '800', color: b.primary }}>Bağış Geçmişim →</Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

export function GpsProofCard({ props, ink }: P) {
  const b = useBrand();
  const uri = resolveMediaUrl(props.image_url, b.site?.url);
  const coords = String(props.coordinates || '').trim();
  const preview = usePreview();
  const openMap = () => {
    if (preview) return preview.blocked('Önizlemede bağlantı açılmaz.');
    if (coords) openUrl(`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(coords)}`);
  };
  return (
    <View style={s.pad}>
      <Head text={props.title} ink={ink} />
      <View style={{ backgroundColor: b.surface, borderRadius: Math.max(b.radius, 18), overflow: 'hidden', ...b.card }}>
        {uri ? <Image source={{ uri }} style={{ width: '100%', height: 175 }} resizeMode="cover" /> : null}
        <View style={{ padding: 14, gap: 6 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <ShieldCheck size={16} color={b.primary} />
            <Text style={{ fontSize: b.fs(15), fontWeight: '800', color: b.text, flex: 1 }}>{props.project_name || 'Tamamlanan Proje'}</Text>
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
              <MapPin size={13} color={b.muted} />
              <Text style={{ fontSize: b.fs(12), color: b.muted }}>{props.location_text || ''} {props.date_text ? `· ${props.date_text}` : ''}</Text>
            </View>
          </View>
          {coords ? (
            <Pressable onPress={openMap} style={{ alignSelf: 'flex-start', marginTop: 4, backgroundColor: `${b.primary}14`, paddingHorizontal: 12, paddingVertical: 7, borderRadius: radius.pill }}>
              <Text style={{ fontSize: b.fs(12), fontWeight: '800', color: b.primary }}>Haritada Gör ({coords}) →</Text>
            </Pressable>
          ) : null}
        </View>
      </View>
    </View>
  );
}

export function DailyQuoteCard({ props }: P) {
  const b = useBrand();
  const quote = props.quote || 'Veren el, alan elden üstündür.';
  const source = props.source || '';
  const share = () => Share.share({ message: `“${quote}”${source ? ` — ${source}` : ''}\n(${b.name})` }).catch(() => {});
  return (
    <View style={s.pad}>
      <View style={{ backgroundColor: b.primary, borderRadius: Math.max(b.radius, 20), padding: space.lg, gap: 10 }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <Text style={{ color: '#E8D8A0', fontSize: 11, fontWeight: '800', letterSpacing: 1 }}>{props.badge || 'GÜNÜN İLHAMI'}</Text>
          <Pressable onPress={share} style={{ flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: 'rgba(255,255,255,0.18)', paddingHorizontal: 10, paddingVertical: 5, borderRadius: 99 }}>
            <Share2 size={13} color="#FFFFFF" />
            <Text style={{ color: '#FFFFFF', fontSize: 11, fontWeight: '800' }}>Paylaş</Text>
          </Pressable>
        </View>
        <Text style={{ color: b.onPrimary, fontSize: b.fs(16), lineHeight: b.fs(23), fontWeight: '700' }}>“{quote}”</Text>
        {source ? <Text style={{ color: b.onPrimary, opacity: 0.8, fontSize: b.fs(12), fontWeight: '600' }}>— {source}</Text> : null}
      </View>
    </View>
  );
}

export function FitreCounter({ props }: P) {
  const b = useBrand();
  const donate = useDonateAmount();
  const unit = Math.max(10, Number(props.unit_amount || 180));
  const [people, setPeople] = useState(4);
  return (
    <View style={s.pad}>
      <View style={{ backgroundColor: b.surface, borderRadius: Math.max(b.radius, 18), ...b.card, padding: space.lg, gap: 12 }}>
        <Text style={{ fontSize: b.fs(14), fontWeight: '800', color: b.text }}>{props.title || 'FİTRE / FİDYE HESAPLA'}</Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <View>
            <Text style={{ fontSize: b.fs(13), fontWeight: '700', color: b.text }}>{people} {props.unit_label || 'Kişi'}</Text>
            <Text style={{ fontSize: b.fs(11), color: b.muted }}>{unit.toLocaleString('tr-TR')} ₺ / kişi</Text>
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <Pressable onPress={() => setPeople((n) => Math.max(1, n - 1))} style={{ width: 34, height: 34, borderRadius: 17, borderWidth: 1, borderColor: b.line, alignItems: 'center', justifyContent: 'center' }}><Minus size={16} color={b.text} /></Pressable>
            <Text style={{ fontSize: b.fs(16), fontWeight: '900', color: b.primary, minWidth: 24, textAlign: 'center' }}>{people}</Text>
            <Pressable onPress={() => setPeople((n) => Math.min(30, n + 1))} style={{ width: 34, height: 34, borderRadius: 17, backgroundColor: b.primary, alignItems: 'center', justifyContent: 'center' }}><Plus size={16} color={b.onPrimary} /></Pressable>
          </View>
        </View>
        <Pressable onPress={() => donate(people * unit, props.action)}
          style={{ backgroundColor: b.primary, borderRadius: b.buttonRadius, minHeight: 44, alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ color: b.onPrimary, fontSize: b.fs(14), fontWeight: '800' }}>{props.button_label || 'Fitremi Bağışla'} · {(people * unit).toLocaleString('tr-TR')} ₺</Text>
        </Pressable>
      </View>
    </View>
  );
}

export function LookbookGrid({ props, ink }: P) {
  const b = useBrand();
  const open = useAction();
  const items = listOf(props.items).filter((i) => i?.title);
  if (!items.length) return null;
  return (
    <View style={[s.pad, { gap: 8 }]}>
      <Head text={props.title} ink={ink} />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
        {items.map((it, i) => {
          const uri = resolveMediaUrl(it.image_url, b.site?.url);
          return (
            <Pressable key={i} disabled={!isKnown(it.action)} onPress={() => open(it.action)}
              style={{ width: '48.2%', height: 195, borderRadius: Math.max(b.radius, 18), overflow: 'hidden', backgroundColor: b.primary, justifyContent: 'flex-end', padding: 12 }}>
              {uri ? <Image source={{ uri }} style={StyleSheet.absoluteFill} resizeMode="cover" /> : null}
              <View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(7,18,22,0.44)' }]} />
              {it.kicker ? <Text style={{ color: '#E8D8A0', fontSize: 10, fontWeight: '800' }}>{it.kicker}</Text> : null}
              <Text numberOfLines={2} style={{ color: '#FFFFFF', fontSize: b.fs(13), fontWeight: '800', marginTop: 2 }}>{it.title}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  pad: { paddingHorizontal: space.lg },
  titleRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 6 },
});
