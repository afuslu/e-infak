import React, { useState } from 'react';
import { Image, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { Check, ChevronRight, Heart, MapPin, ShieldCheck, Sparkles } from 'lucide-react-native';
import { resolveMediaUrl } from '@/api/public';
import { notify } from '@/components/toast';
import { unitCentsOf } from '@/lib/donationOptions';
import { pub } from '@/lib/api';
import { money, openUrl } from '@/lib/format';
import { prayerTimes } from '@/lib/prayerTimes';
import { radius, space } from '@/theme';
import { isKnown } from './actions';
import { Text } from './Text';
import { useCampaigns, useDonateAmount } from './donate';
import { iconOf } from './icons';
import { useAction, useBrand, usePreview } from './useAppDesign';

export type ExtraProps = { props: Record<string, any>; ink: string };

const listOf = (v: any): any[] => (Array.isArray(v) ? v : []);

function SectionHeading({ text, ink, right }: { text?: string; ink: string; right?: string }) {
  const b = useBrand();
  if (!text) return null;
  return (
    <View style={s.titleRow}>
      <Text style={{ fontSize: b.fs(12), fontWeight: '800', letterSpacing: 0.8, opacity: 0.72, color: ink, flex: 1 }}>{text}</Text>
      {right ? <Text style={{ fontSize: b.fs(11), fontWeight: '700', color: b.primary }}>{right}</Text> : null}
    </View>
  );
}

export function AnnouncementBar({ props }: ExtraProps) {
  const b = useBrand();
  const open = useAction();
  if (!props.text) return null;
  const style = props.style || 'accent';
  const bg = style === 'primary' ? b.primary : style === 'dark' ? '#0F172A' : style === 'soft' ? `${b.primary}14` : b.accent;
  const fg = style === 'soft' ? b.primary : '#FFFFFF';
  const clickable = isKnown(props.action);
  return (
    <View style={s.pad}>
      <Pressable disabled={!clickable} onPress={() => open(props.action)} accessibilityRole="button"
        style={{ backgroundColor: bg, borderRadius: Math.min(b.radius, 14), paddingHorizontal: 12, paddingVertical: 10, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        {props.badge ? (
          <View style={{ backgroundColor: style === 'soft' ? b.primary : 'rgba(255,255,255,0.22)', paddingHorizontal: 7, paddingVertical: 2, borderRadius: 99 }}>
            <Text style={{ color: '#FFFFFF', fontSize: 10, fontWeight: '800' }}>{props.badge}</Text>
          </View>
        ) : null}
        <Text numberOfLines={2} style={{ color: fg, fontSize: b.fs(12), fontWeight: '700', flex: 1 }}>{props.text}</Text>
        {clickable ? <ChevronRight size={16} color={fg} /> : null}
      </Pressable>
    </View>
  );
}

export function BentoGrid({ props, ink }: ExtraProps) {
  const b = useBrand();
  const open = useAction();
  const items = listOf(props.items).filter((i) => i?.title);
  if (!items.length) return null;
  const [first, ...rest] = items;
  const card = (item: any, tall: boolean, key: number) => {
    const uri = resolveMediaUrl(item.image_url, b.site?.url);
    const clickable = isKnown(item.action);
    return (
      <Pressable key={key} disabled={!clickable} onPress={() => open(item.action)} accessibilityRole="button"
        style={{ height: tall ? 184 : 118, borderRadius: Math.max(b.radius, 16), overflow: 'hidden', backgroundColor: b.primary, justifyContent: 'flex-end', padding: 14, flex: tall ? undefined : 1 }}>
        {uri ? <Image source={{ uri }} style={StyleSheet.absoluteFill} resizeMode="cover" /> : null}
        <View style={[StyleSheet.absoluteFill, { backgroundColor: uri ? 'rgba(7,18,22,0.5)' : `${b.primary}` }]} />
        {item.badge ? (
          <View style={{ alignSelf: 'flex-start', backgroundColor: b.accent, paddingHorizontal: 7, paddingVertical: 2, borderRadius: 99, marginBottom: 4 }}>
            <Text style={{ color: b.onAccent, fontSize: 10, fontWeight: '800' }}>{item.badge}</Text>
          </View>
        ) : null}
        <Text numberOfLines={2} style={{ color: '#FFFFFF', fontSize: b.fs(tall ? 17 : 13), fontWeight: '800' }}>{item.title}</Text>
        {item.subtitle ? <Text numberOfLines={1} style={{ color: 'rgba(255,255,255,0.85)', fontSize: b.fs(11), marginTop: 2 }}>{item.subtitle}</Text> : null}
      </Pressable>
    );
  };
  return (
    <View style={[s.pad, { gap: space.sm }]}>
      <SectionHeading text={props.title} ink={ink} />
      {card(first, true, 0)}
      {rest.length > 0 ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
          {rest.slice(0, 2).map((item, idx) => card(item, false, idx + 1))}
        </View>
      ) : null}
      {rest.length > 2 ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
          {rest.slice(2, 4).map((item, idx) => card(item, false, idx + 3))}
        </View>
      ) : null}
    </View>
  );
}

export function LiveFeed({ props, ink }: ExtraProps) {
  const b = useBrand();
  const items = listOf(props.items).filter((i) => i?.donor && i?.campaign);
  if (!items.length) return null;
  return (
    <View>
      <View style={s.pad}><SectionHeading text={props.title} ink={ink} /></View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.row}>
        {items.map((item, i) => (
          <View key={i} style={{ backgroundColor: b.surface, borderRadius: Math.min(b.radius, 16), ...b.card, padding: 12, width: 224, gap: 4 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
              <Text style={{ fontSize: b.fs(12), fontWeight: '800', color: b.text }}>{item.donor}</Text>
              {item.ago ? <Text style={{ fontSize: 10, color: b.muted }}>{item.ago}</Text> : null}
            </View>
            <Text numberOfLines={1} style={{ fontSize: b.fs(11), color: b.muted }}>{item.campaign}</Text>
            <Text style={{ fontSize: b.fs(13), fontWeight: '800', color: b.primary }}>{Number(item.amount || 0).toLocaleString('tr-TR')} ₺</Text>
          </View>
        ))}
      </ScrollView>
    </View>
  );
}

export function TrustBadges({ props, ink }: ExtraProps) {
  const b = useBrand();
  const items = listOf(props.items).filter((i) => i?.label);
  if (!items.length) return null;
  return (
    <View style={s.pad}>
      <SectionHeading text={props.title} ink={ink} />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
        {items.map((item, i) => {
          const Icon = item.icon ? iconOf(item.icon) : ShieldCheck;
          return (
            <View key={i} style={{ flex: 1, minWidth: '45%', backgroundColor: b.surface, borderRadius: Math.min(b.radius, 14), ...b.card, padding: 12, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <View style={{ width: 34, height: 34, borderRadius: 10, backgroundColor: `${b.primary}14`, alignItems: 'center', justifyContent: 'center' }}>
                <Icon size={18} color={b.primary} />
              </View>
              <View style={{ flex: 1 }}>
                <Text numberOfLines={1} style={{ fontSize: b.fs(12), fontWeight: '800', color: b.text }}>{item.label}</Text>
                {item.text ? <Text numberOfLines={1} style={{ fontSize: b.fs(10), color: b.muted }}>{item.text}</Text> : null}
              </View>
            </View>
          );
        })}
      </View>
    </View>
  );
}

export function ImpactCalculator({ props }: ExtraProps) {
  const b = useBrand();
  const donate = useDonateAmount();
  const unit = Math.max(10, Number(props.unit_amount || 250));
  const [mult, setMult] = useState(2);
  const total = unit * mult;
  return (
    <View style={s.pad}>
      <View style={{ backgroundColor: b.surface, borderRadius: Math.max(b.radius, 18), ...b.card, padding: space.lg, gap: 12 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Sparkles size={16} color={b.accent} />
          <Text style={{ fontSize: b.fs(13), fontWeight: '800', color: b.text }}>{props.title || 'BAĞIŞINIZIN ETKİSİ'}</Text>
        </View>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          {[1, 2, 4, 8].map((m) => (
            <Pressable key={m} onPress={() => setMult(m)} style={{ flex: 1, paddingVertical: 8, borderRadius: radius.pill, borderWidth: 1, borderColor: mult === m ? b.primary : b.line, backgroundColor: mult === m ? b.primary : b.surface, alignItems: 'center' }}>
              <Text style={{ fontSize: b.fs(12), fontWeight: '800', color: mult === m ? b.onPrimary : b.text }}>{(unit * m).toLocaleString('tr-TR')} ₺</Text>
            </Pressable>
          ))}
        </View>
        <View style={{ backgroundColor: `${b.primary}10`, borderRadius: 12, padding: 12 }}>
          <Text style={{ fontSize: b.fs(14), fontWeight: '800', color: b.primary }}>{total.toLocaleString('tr-TR')} ₺ → {mult} × {props.unit_label || 'ihtiyaç sahibine destek'}</Text>
        </View>
        <Pressable onPress={() => donate(total, null, 'TRY', { campaignId: props.campaign })} accessibilityRole="button"
          style={{ backgroundColor: b.primary, borderRadius: b.buttonRadius, minHeight: 44, alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ color: b.onPrimary, fontSize: b.fs(14), fontWeight: '800' }}>{props.button_label || 'Bu Tutarı Bağışla'}</Text>
        </Pressable>
      </View>
    </View>
  );
}

export function MonthlyPledge({ props }: ExtraProps) {
  const b = useBrand();
  const donate = useDonateAmount();
  const amount = Number(props.amount || 750);
  return (
    <View style={s.pad}>
      <View style={{ backgroundColor: b.primary, borderRadius: Math.max(b.radius, 18), padding: space.lg, gap: 8 }}>
        {props.badge ? (
          <View style={{ alignSelf: 'flex-start', backgroundColor: 'rgba(255,255,255,0.2)', paddingHorizontal: 10, paddingVertical: 3, borderRadius: 99 }}>
            <Text style={{ color: '#FFFFFF', fontSize: 10, fontWeight: '800' }}>{props.badge}</Text>
          </View>
        ) : null}
        <Text style={{ color: b.onPrimary, fontSize: b.fs(18), fontWeight: '800' }}>{props.title || 'Aylık Düzenli Destek'}</Text>
        {props.text ? <Text style={{ color: b.onPrimary, opacity: 0.9, fontSize: b.fs(13), lineHeight: b.fs(19) }}>{props.text}</Text> : null}
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 6 }}>
          <Text style={{ color: b.onPrimary, fontSize: b.fs(20), fontWeight: '900' }}>{amount.toLocaleString('tr-TR')} ₺<Text style={{ fontSize: b.fs(12), fontWeight: '600' }}>/ay</Text></Text>
          <Pressable onPress={() => donate(amount, props.action, 'TRY', { monthly: true })} accessibilityRole="button"
            style={{ backgroundColor: b.accent, paddingHorizontal: 16, paddingVertical: 10, borderRadius: b.buttonRadius }}>
            <Text style={{ color: b.onAccent, fontSize: b.fs(13), fontWeight: '800' }}>{props.button_label || 'Destek Başlat'}</Text>
          </Pressable>
        </View>
      </View>
    </View>
  );
}

export function PrayerTimes({ props }: ExtraProps) {
  const b = useBrand();
  const city = props.city || 'İstanbul';
  const slots = prayerTimes(city);
  if (!slots) return null;
  return (
    <View style={s.pad}>
      <View style={{ backgroundColor: b.surface, borderRadius: Math.max(b.radius, 16), ...b.card, padding: 14, gap: 10 }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <Text style={{ fontSize: b.fs(12), fontWeight: '800', color: b.primary }}>NAMAZ VAKİTLERİ</Text>
          <Text style={{ fontSize: b.fs(12), fontWeight: '700', color: b.muted }}>{city}</Text>
        </View>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 4 }}>
          {slots.map(([name, time]) => (
            <View key={name} style={{ flex: 1, alignItems: 'center', paddingVertical: 6, borderRadius: 10, backgroundColor: `${b.primary}0C` }}>
              <Text style={{ fontSize: 10, fontWeight: '700', color: b.muted }}>{name}</Text>
              <Text style={{ fontSize: b.fs(12), fontWeight: '800', color: b.text, marginTop: 2 }}>{time}</Text>
            </View>
          ))}
        </View>
      </View>
    </View>
  );
}

/**
 * Fiyat her zaman kampanyadan okunur. Tasarımdaki seçenek bir kampanyaya bağlıysa adı ve etiketi
 * kullanılır; hiçbiri bağlı değilse kurumun yayındaki kurban kampanyaları listelenir.
 */
export function KurbanPicker({ props, ink }: ExtraProps) {
  const b = useBrand();
  const open = useAction();
  const { data: campaigns = [] } = useCampaigns();
  const linked = listOf(props.items).flatMap((item) => {
    const c = item?.label && item.action?.type === 'campaign' ? campaigns.find((x) => x.slug === item.action.target) : null;
    return c ? [{ c, label: item.label as string, sub: item.sub as string | undefined, badge: item.badge as string | undefined }] : [];
  });
  const rows = linked.length ? linked : campaigns
    .filter((c) => (c.category || '').toLowerCase() === 'kurban' || (c.campaign_type || '').toLowerCase() === 'kurban')
    .slice(0, 6)
    .map((c) => ({ c, label: c.title, sub: c.country || undefined, badge: undefined as string | undefined }));
  if (!rows.length) return null;
  return (
    <View style={[s.pad, { gap: space.sm }]}>
      <SectionHeading text={props.title} ink={ink} />
      {rows.map(({ c, label, sub, badge }) => {
        const cents = unitCentsOf(c, 'TRY', {}) || c.suggested_amounts_cents?.[0];
        return (
          <Pressable key={c.id} onPress={() => open({ type: 'campaign', target: c.slug })} accessibilityRole="button"
            style={{ backgroundColor: b.surface, borderRadius: Math.min(b.radius, 16), borderWidth: 1, borderColor: badge ? b.primary : b.line, padding: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
            <View style={{ flex: 1, gap: 2 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <Text style={{ fontSize: b.fs(14), fontWeight: '800', color: b.text, flexShrink: 1 }}>{label}</Text>
                {badge ? <View style={{ backgroundColor: b.accent, paddingHorizontal: 6, paddingVertical: 1, borderRadius: 99 }}><Text style={{ color: b.onAccent, fontSize: 9, fontWeight: '800' }}>{badge}</Text></View> : null}
              </View>
              {sub ? <Text style={{ fontSize: b.fs(11), color: b.muted }}>{sub}</Text> : null}
            </View>
            <View style={{ backgroundColor: b.primary, paddingHorizontal: 12, paddingVertical: 8, borderRadius: b.buttonRadius }}>
              <Text style={{ color: b.onPrimary, fontSize: b.fs(13), fontWeight: '800' }}>{cents ? money(cents) : 'İncele'}</Text>
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}

export function BeforeAfter({ props, ink }: ExtraProps) {
  const b = useBrand();
  const [showAfter, setShowAfter] = useState(true);
  const before = resolveMediaUrl(props.before_image, b.site?.url);
  const after = resolveMediaUrl(props.after_image, b.site?.url);
  const uri = showAfter ? (after || before) : (before || after);
  return (
    <View style={[s.pad, { gap: 8 }]}>
      <SectionHeading text={props.title} ink={ink} />
      <View style={{ backgroundColor: b.surface, borderRadius: Math.max(b.radius, 16), overflow: 'hidden', ...b.card }}>
        {uri ? <Image source={{ uri }} style={{ width: '100%', height: 185, backgroundColor: b.line }} resizeMode="cover" /> : (
          <View style={{ height: 140, alignItems: 'center', justifyContent: 'center', backgroundColor: `${b.primary}12` }}>
            <Heart size={28} color={b.primary} />
          </View>
        )}
        <View style={{ padding: 12, gap: 8 }}>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Pressable onPress={() => setShowAfter(false)} style={{ flex: 1, py: 6, paddingVertical: 7, borderRadius: radius.pill, backgroundColor: !showAfter ? b.primary : `${b.primary}12`, alignItems: 'center' } as any}>
              <Text style={{ fontSize: b.fs(12), fontWeight: '800', color: !showAfter ? b.onPrimary : b.primary }}>{props.before_label || 'Öncesi'}</Text>
            </Pressable>
            <Pressable onPress={() => setShowAfter(true)} style={{ flex: 1, paddingVertical: 7, borderRadius: radius.pill, backgroundColor: showAfter ? b.primary : `${b.primary}12`, alignItems: 'center' }}>
              <Text style={{ fontSize: b.fs(12), fontWeight: '800', color: showAfter ? b.onPrimary : b.primary }}>{props.after_label || 'Sonrası'}</Text>
            </Pressable>
          </View>
          {props.caption ? <Text style={{ fontSize: b.fs(12), color: b.muted }}>{props.caption}</Text> : null}
        </View>
      </View>
    </View>
  );
}

export function Testimonials({ props, ink }: ExtraProps) {
  const b = useBrand();
  const items = listOf(props.items).filter((i) => i?.quote);
  if (!items.length) return null;
  return (
    <View>
      <View style={s.pad}><SectionHeading text={props.title} ink={ink} /></View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.row}>
        {items.map((item, i) => (
          <View key={i} style={{ width: 260, backgroundColor: b.surface, borderRadius: Math.max(b.radius, 16), ...b.card, padding: 14, gap: 8 }}>
            <Text style={{ fontSize: b.fs(13), color: b.text, lineHeight: b.fs(19), fontStyle: 'italic' }}>“{item.quote}”</Text>
            <View>
              <Text style={{ fontSize: b.fs(12), fontWeight: '800', color: b.primary }}>{item.author}</Text>
              {item.role ? <Text style={{ fontSize: b.fs(11), color: b.muted }}>{item.role}</Text> : null}
            </View>
          </View>
        ))}
      </ScrollView>
    </View>
  );
}

export function ImpactMap({ props, ink }: ExtraProps) {
  const b = useBrand();
  const regions = listOf(props.regions).filter((r) => r?.name);
  if (!regions.length) return null;
  return (
    <View style={[s.pad, { gap: 8 }]}>
      <SectionHeading text={props.title} ink={ink} />
      {props.subtitle ? <Text style={{ fontSize: b.fs(12), color: b.muted }}>{props.subtitle}</Text> : null}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {regions.map((r, i) => (
          <View key={i} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: b.surface, ...b.card, borderRadius: radius.pill, paddingHorizontal: 12, paddingVertical: 8 }}>
            <MapPin size={14} color={b.primary} />
            <Text style={{ fontSize: b.fs(12), fontWeight: '800', color: b.text }}>{r.name}</Text>
            {r.count ? <Text style={{ fontSize: b.fs(11), fontWeight: '700', color: b.accent }}>· {r.count}</Text> : null}
          </View>
        ))}
      </View>
    </View>
  );
}

export function QuickForm({ props }: ExtraProps) {
  const b = useBrand();
  const open = useAction();
  const preview = usePreview();
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [consent, setConsent] = useState(false);
  const [state, setState] = useState<'idle' | 'sending' | 'sent'>('idle');
  const kvkkUrl = resolveMediaUrl(b.site?.legal?.kvkk_url || '/kvkk', b.site?.url);
  const submit = async () => {
    if (state === 'sending') return;
    if (preview) return preview.blocked('Önizlemede form gönderilmez.');
    if (name.trim().length < 3) return notify('Adınızı ve soyadınızı yazın.');
    if (phone.replace(/\D/g, '').length < 10) return notify('Telefon numaranızı alan koduyla yazın.');
    if (!consent) return notify('Devam etmek için KVKK onayını işaretleyin.');
    setState('sending');
    try {
      await pub('/public/volunteer-applications', {
        method: 'POST',
        body: { full_name: name.trim(), phone: phone.trim(), kvkk_accepted: true, message: `Mobil uygulama: ${props.title || 'Gönüllümüz Olun'}` },
      });
    } catch (error) {
      setState('idle');
      return notify((error as Error).message || 'Gönderilemedi, lütfen tekrar deneyin.');
    }
    setState('sent');
    notify('Başvurunuz alındı, ekibimiz sizinle iletişime geçecektir.');
    if (isKnown(props.action)) open(props.action);
  };
  const field = { borderWidth: 1, borderColor: b.line, borderRadius: b.buttonRadius, padding: 11, fontSize: b.fs(14), color: b.text };
  return (
    <View style={s.pad}>
      <View style={{ backgroundColor: b.surface, borderRadius: Math.max(b.radius, 18), ...b.card, padding: space.lg, gap: 10 }}>
        <Text style={{ fontSize: b.fs(16), fontWeight: '800', color: b.text }}>{props.title || 'Gönüllümüz Olun'}</Text>
        {props.text ? <Text style={{ fontSize: b.fs(12), color: b.muted }}>{props.text}</Text> : null}
        {state === 'sent' ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: `${b.primary}14`, padding: 12, borderRadius: 12 }}>
            <Check size={18} color={b.primary} />
            <Text style={{ fontSize: b.fs(13), fontWeight: '700', color: b.primary }}>Talebiniz alındı, teşekkür ederiz.</Text>
          </View>
        ) : (
          <>
            <TextInput value={name} onChangeText={setName} placeholder="Ad Soyad" placeholderTextColor={b.muted} maxLength={200} autoComplete="name" style={field} />
            <TextInput value={phone} onChangeText={setPhone} placeholder="Telefon (05XX ...)" placeholderTextColor={b.muted} keyboardType="phone-pad" maxLength={32} autoComplete="tel" style={field} />
            <Pressable onPress={() => setConsent((v) => !v)} accessibilityRole="checkbox" accessibilityState={{ checked: consent }} style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 8 }}>
              <View style={{ width: 20, height: 20, borderRadius: 5, borderWidth: 1.5, borderColor: consent ? b.primary : b.muted, backgroundColor: consent ? b.primary : 'transparent', alignItems: 'center', justifyContent: 'center' }}>
                {consent ? <Check size={14} color={b.onPrimary} /> : null}
              </View>
              <Text style={{ flex: 1, fontSize: b.fs(12), color: b.muted }}>
                Kişisel verilerimin başvurumun değerlendirilmesi amacıyla işlenmesine ilişkin{' '}
                <Text onPress={kvkkUrl ? () => (preview ? preview.blocked('Önizlemede bağlantı açılmaz.') : openUrl(kvkkUrl)) : undefined} style={{ color: b.primary, fontWeight: '700', textDecorationLine: 'underline' }}>KVKK aydınlatma metnini</Text> okudum.
              </Text>
            </Pressable>
            <Pressable onPress={submit} disabled={state === 'sending'} accessibilityRole="button"
              style={{ backgroundColor: b.primary, opacity: state === 'sending' ? 0.6 : 1, borderRadius: b.buttonRadius, minHeight: 44, alignItems: 'center', justifyContent: 'center' }}>
              <Text style={{ color: b.onPrimary, fontSize: b.fs(14), fontWeight: '800' }}>{state === 'sending' ? 'Gönderiliyor…' : props.button_label || 'Başvuruyu Gönder'}</Text>
            </Pressable>
          </>
        )}
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  pad: { paddingHorizontal: space.lg },
  row: { paddingHorizontal: space.lg, gap: space.sm },
  titleRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 6 },
});
