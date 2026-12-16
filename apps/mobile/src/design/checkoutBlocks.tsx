/**
 * Blocks that take the donation on the page, like the website's Kurban Planlayıcı, Çoklu Ürün
 * Paketi and Hisseli Proje: they put their lines in the cart and open it, where the donor pays;
 * the server checks every line against its campaign again.
 */
import React, { useMemo, useState } from 'react';
import { Image, Pressable, TextInput, View } from 'react-native';
import { Href, useRouter } from 'expo-router';
import { Minus, Plus } from 'lucide-react-native';
import { resolveMediaUrl, type PublicCampaign } from '@/api/public';
import { useCart } from '@/context/CartContext';
import { campaignIntents, needsOnBehalf } from '@/lib/campaignIntents';
import { money } from '@/lib/format';
import { Text } from './Text';
import { useCampaigns } from './donate';
import { useBrand, usePreview } from './useAppDesign';

type P = { props: Record<string, any>; ink: string };
const listOf = (v: any): any[] => (Array.isArray(v) ? v : []);

/** One unit in kuruş: the campaign's own price first, else the block's, else none (as on the website). */
export function unitCents(c: PublicCampaign | undefined, fallbackLira?: number): number | null {
  const mode = c?.donation_options?.mode;
  if (mode && mode !== 'free') {
    if (mode === 'packages') return null;
    return c?.reference_amounts?.TRY || null;
  }
  if (c && !c.allow_custom_amount && c.suggested_amounts_cents?.length) return c.suggested_amounts_cents[0];
  return fallbackLira && fallbackLira > 0 ? Math.round(fallbackLira * 100) : null;
}

export function quantityLimits(c: PublicCampaign | undefined, blockMin = 1): { min: number; max: number } {
  const o = c?.donation_options;
  const counted = o?.mode === 'quantity' || o?.mode === 'share';
  const min = Math.max(1, counted ? o?.min_qty || 1 : 1, blockMin || 1);
  const max = counted ? o?.max_qty || 100 : 100;
  return { min: Math.min(min, max), max };
}

/** Shares already taken: the larger of what staff typed and what donations paid for. */
export function sharesTaken(total: number, typed: number, collectedCents: number, unit: number | null): number {
  const paid = unit && unit > 0 ? Math.floor((collectedCents || 0) / unit) : 0;
  return Math.min(total, Math.max(typed || 0, paid));
}

export function parsePresets(text: string | undefined, fallback = [1, 5, 10]): number[] {
  const nums = String(text || '').split(',').map((s) => Math.floor(Number(s.trim()))).filter((n) => Number.isFinite(n) && n > 0);
  return nums.length ? [...new Set(nums)].slice(0, 6) : fallback;
}

type Line = { c: PublicCampaign; title: string; unit: number; quantity: number; metadata?: Record<string, any>; on_behalf_of?: string; min?: number; max?: number };

function useCheckout() {
  const router = useRouter();
  const preview = usePreview();
  const { addItem, currency } = useCart();
  return (lines: Line[]): string | null => {
    if (preview) {
      preview.blocked('Önizlemede sepete eklenmez.');
      return null;
    }
    if (currency !== 'TRY') return 'Sepet dövizde; bu bağış TL ile alınır. Önce sepetin para birimini TL yapın.';
    for (const l of lines) {
      const limits = quantityLimits(l.c);
      addItem({
        campaign_id: l.c.id, campaign_slug: l.c.slug, campaign_title: l.title, cover_image_url: l.c.cover_image_url,
        unit_amount_cents: l.unit, quantity: l.quantity, metadata: l.metadata || {}, on_behalf_of: l.on_behalf_of,
        locked: Boolean(l.c.donation_options?.mode && l.c.donation_options.mode !== 'free'),
        min_quantity: Math.max(l.min || 1, limits.min), max_quantity: Math.min(l.max || 100, limits.max),
      });
    }
    router.push('/(vitrin)/sepet' as Href);
    return null;
  };
}

function Shell({ title, text, ink, children }: { title?: string; text?: string; ink: string; children: React.ReactNode }) {
  const b = useBrand();
  return (
    <View style={{ paddingHorizontal: 16, paddingVertical: 10 }}>
      <View style={[{ backgroundColor: b.surface, borderRadius: Math.max(b.radius, 16), padding: 14, gap: 10 }, b.card]}>
        {title ? <Text style={{ fontSize: b.fs(16), fontWeight: '800', color: ink || b.text }}>{title}</Text> : null}
        {text ? <Text style={{ fontSize: b.fs(12), color: b.muted, lineHeight: b.fs(18) }}>{text}</Text> : null}
        {children}
      </View>
    </View>
  );
}

function Empty({ text }: { text: string }) {
  const b = useBrand();
  const preview = usePreview();
  if (!preview) return null; // nothing linked yet: the published app shows nothing
  return <Text style={{ margin: 16, padding: 16, borderWidth: 1, borderStyle: 'dashed', borderColor: b.line, borderRadius: 12, textAlign: 'center', color: b.muted, fontSize: 12 }}>{text}</Text>;
}

function Stepper({ value, onChange, min, max }: { value: number; onChange: (n: number) => void; min: number; max: number }) {
  const b = useBrand();
  const dec = () => onChange(value <= min ? 0 : value - 1);
  const inc = () => onChange(value === 0 ? min : Math.min(max, value + 1));
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
      <Pressable onPress={dec} disabled={value === 0} accessibilityLabel="Azalt" accessibilityRole="button"
        style={{ width: 32, height: 32, borderRadius: 16, borderWidth: 1, borderColor: b.line, alignItems: 'center', justifyContent: 'center', opacity: value === 0 ? 0.4 : 1 }}>
        <Minus size={14} color={b.text} />
      </Pressable>
      <Text style={{ minWidth: 24, textAlign: 'center', fontWeight: '800', color: b.text, fontSize: b.fs(14) }}>{value}</Text>
      <Pressable onPress={inc} disabled={value >= max} accessibilityLabel="Artır" accessibilityRole="button"
        style={{ width: 32, height: 32, borderRadius: 16, backgroundColor: b.primary, alignItems: 'center', justifyContent: 'center', opacity: value >= max ? 0.4 : 1 }}>
        <Plus size={14} color={b.onPrimary} />
      </Pressable>
    </View>
  );
}

function PayButton({ label, onPress, disabled }: { label: string; onPress: () => void; disabled?: boolean }) {
  const b = useBrand();
  return (
    <Pressable onPress={onPress} disabled={disabled} accessibilityRole="button"
      style={{ backgroundColor: b.primary, borderRadius: b.buttonRadius, paddingVertical: 13, alignItems: 'center', opacity: disabled ? 0.5 : 1 }}>
      <Text style={{ color: b.onPrimary, fontWeight: '800', fontSize: b.fs(14) }}>{label} →</Text>
    </Pressable>
  );
}

function ErrorText({ text }: { text: string }) {
  return text ? <Text accessibilityRole="alert" style={{ color: '#DC2626', fontSize: 12, fontWeight: '700' }}>{text}</Text> : null;
}

function NameInput({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  const b = useBrand();
  return (
    <TextInput value={value} onChangeText={onChange} placeholder={placeholder} placeholderTextColor={b.muted} maxLength={60}
      accessibilityLabel={placeholder}
      style={{ borderWidth: 1, borderColor: b.line, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, color: b.text, fontSize: b.fs(13) }} />
  );
}

function Chip({ label, on, onPress }: { label: string; on: boolean; onPress: () => void }) {
  const b = useBrand();
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityState={{ selected: on }}
      style={{ paddingHorizontal: 12, paddingVertical: 6, borderRadius: 99, borderWidth: 1, borderColor: on ? b.primary : b.line, backgroundColor: on ? b.primary : 'transparent' }}>
      <Text style={{ fontSize: b.fs(12), fontWeight: '700', color: on ? b.onPrimary : b.text }}>{label}</Text>
    </Pressable>
  );
}

// --- Kurban planlayıcı -------------------------------------------------------------------

export function KurbanPlanner({ props, ink }: P) {
  const b = useBrand();
  const { data } = useCampaigns();
  const checkout = useCheckout();
  const options = useMemo(() => listOf(props.options).flatMap((o) => {
    const c = data?.find((x) => x.id === o?.campaign);
    return c ? [{ c, title: o.title || c.title, note: o.note, image: o.image_url || c.cover_image_url, unit: unitCents(c) }] : [];
  }), [props.options, data]);
  const [picked, setPicked] = useState(0);
  const [intent, setIntent] = useState('');
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  if (!options.length) return <Empty text="Kurbanlık ekleyin (her biri bir kampanya)" />;
  const current = options[Math.min(picked, options.length - 1)];
  const intents = props.ask_intent !== false ? campaignIntents(current.c)?.options || [] : [];

  const pay = () => {
    if (current.unit == null) return setError('Bu kampanyada sabit tutar tanımlı değil.');
    if (intents.length && !intent) return setError('Lütfen niyet seçin.');
    if (needsOnBehalf(current.c) && name.trim().length < 2) return setError('Kurbanın kimin adına kesileceğini yazın.');
    setError(checkout([{ c: current.c, title: [current.title, intent].filter(Boolean).join(' · '), unit: current.unit, quantity: 1,
      metadata: intent ? { niyet: intent } : {}, on_behalf_of: name.trim() || undefined }]) || '');
  };

  return (
    <Shell title={props.title} text={props.text} ink={ink}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {options.map((o, i) => {
          const on = i === picked;
          const img = resolveMediaUrl(o.image);
          return (
            <Pressable key={o.c.id + i} onPress={() => { setPicked(i); setIntent(''); setError(''); }} accessibilityRole="button" accessibilityState={{ selected: on }}
              style={{ width: '48%', borderRadius: 14, borderWidth: on ? 2 : 1, borderColor: on ? b.primary : b.line, padding: 8, gap: 4 }}>
              {img ? <Image source={{ uri: img }} style={{ width: '100%', aspectRatio: 4 / 3, borderRadius: 10 }} resizeMode="cover" />
                : <Text style={{ fontSize: 34, textAlign: 'center' }}>🐑</Text>}
              <Text style={{ fontWeight: '800', fontSize: b.fs(13), color: b.text }} numberOfLines={1}>{o.title}</Text>
              {o.note ? <Text style={{ fontSize: b.fs(11), color: b.muted }} numberOfLines={1}>{o.note}</Text> : null}
              <Text style={{ fontWeight: '800', fontSize: b.fs(13), color: b.primary }}>{o.unit != null ? money(o.unit, 'TRY') : '—'}</Text>
            </Pressable>
          );
        })}
      </View>
      {intents.length ? (
        <View style={{ gap: 6 }}>
          <Text style={{ fontSize: b.fs(12), fontWeight: '800', color: b.text }}>Niyet</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
            {intents.map((it) => <Chip key={it} label={it} on={intent === it} onPress={() => { setIntent(it); setError(''); }} />)}
          </View>
        </View>
      ) : null}
      <NameInput value={name} onChange={setName} placeholder="Kimin adına kesilecek? (ad soyad)" />
      <ErrorText text={error} />
      <PayButton label={`${props.button_label || 'Sepete Ekle ve Öde'}${current.unit != null ? ` (${money(current.unit, 'TRY')})` : ''}`} onPress={pay} />
    </Shell>
  );
}

// --- Çoklu ürün paketi -------------------------------------------------------------------

export function ProductBundle({ props, ink }: P) {
  const b = useBrand();
  const { data } = useCampaigns();
  const checkout = useCheckout();
  const items = useMemo(() => listOf(props.items).flatMap((o) => {
    const c = data?.find((x) => x.id === o?.campaign);
    if (!c) return [];
    const limits = quantityLimits(c, Number(o.min_qty) || 1);
    return [{ c, title: o.title || c.title, icon: o.icon, unit: unitCents(c, Number(o.unit_amount) || 0), ...limits }];
  }), [props.items, data]);
  const [qty, setQty] = useState<Record<string, number>>({});
  const [error, setError] = useState('');
  if (!items.length) return <Empty text="Ürün ekleyin (her biri bir kampanya)" />;
  const chosen = items.filter((it) => (qty[it.c.id] || 0) > 0);
  const total = chosen.reduce((sum, it) => sum + (it.unit || 0) * (qty[it.c.id] || 0), 0);

  const pay = () => {
    if (!chosen.length) return setError('Lütfen bir ürün seçin.');
    const missing = chosen.find((it) => it.unit == null);
    if (missing) return setError(`${missing.title}: sabit tutar tanımlı değil.`);
    setError(checkout(chosen.map((it) => ({ c: it.c, title: it.title, unit: it.unit as number, quantity: qty[it.c.id], metadata: { birim: 'adet' }, min: it.min, max: it.max }))) || '');
  };

  return (
    <Shell title={props.title} text={props.text} ink={ink}>
      {items.map((it) => (
        <View key={it.c.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: 1, borderColor: b.line, borderRadius: 12, padding: 10 }}>
          <Text style={{ fontSize: 24 }}>{it.icon || '🎁'}</Text>
          <View style={{ flex: 1 }}>
            <Text style={{ fontWeight: '800', fontSize: b.fs(13), color: b.text }} numberOfLines={1}>{it.title}</Text>
            <Text style={{ fontSize: b.fs(11), color: b.muted }}>
              {it.unit != null ? money(it.unit, 'TRY') : '—'}{it.min > 1 ? ` · en az ${it.min}` : ''}
            </Text>
          </View>
          <Stepper value={qty[it.c.id] || 0} min={it.min} max={it.max} onChange={(n) => { setQty((q) => ({ ...q, [it.c.id]: n })); setError(''); }} />
        </View>
      ))}
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <Text style={{ fontSize: b.fs(12), fontWeight: '700', color: b.muted }}>{props.total_label || 'Toplam destek'}</Text>
        <Text style={{ fontSize: b.fs(18), fontWeight: '900', color: b.text }}>{money(total, 'TRY')}</Text>
      </View>
      <ErrorText text={error} />
      <PayButton label={props.button_label || 'Sepete Ekle ve Öde'} onPress={pay} />
    </Shell>
  );
}

// --- Hisseli proje -----------------------------------------------------------------------

export function ShareProject({ props, ink }: P) {
  const b = useBrand();
  const { data } = useCampaigns();
  const checkout = useCheckout();
  const projects = useMemo(() => listOf(props.projects).flatMap((o) => {
    const c = data?.find((x) => x.id === o?.campaign);
    if (!c) return [];
    const unit = unitCents(c, Number(o.unit_amount) || 0);
    const total = Math.max(1, Number(o.total_shares) || 30);
    return [{ c, title: o.title || c.title, unit, total, taken: sharesTaken(total, Number(o.taken_shares) || 0, c.collected_cents || 0, unit) }];
  }), [props.projects, data]);
  const firstOpen = Math.max(0, projects.findIndex((p) => p.total - p.taken > 0));
  const [pIdx, setPIdx] = useState<number | null>(null);
  const [qty, setQty] = useState(0);
  const [names, setNames] = useState('');
  const [error, setError] = useState('');
  const presets = useMemo(() => parsePresets(props.presets), [props.presets]);
  if (!projects.length) return <Empty text="Proje ekleyin (her biri bir kampanya)" />;
  const project = projects[Math.min(pIdx ?? firstOpen, projects.length - 1)];
  const remaining = Math.max(0, project.total - project.taken);
  const limits = quantityLimits(project.c);
  const limit = Math.min(remaining, limits.max);
  const min = Math.min(limits.min, Math.max(1, limit));
  const askNames = props.allow_names !== false || needsOnBehalf(project.c);
  const setQuantity = (n: number) => { setQty(Math.max(0, Math.min(limit, n))); setError(''); };

  const pay = () => {
    if (project.unit == null) return setError('Bu kampanyada sabit tutar tanımlı değil.');
    if (qty < min) return setError('Lütfen hisse sayısını seçin.');
    const people = names.split(/\r?\n|,/).map((n) => n.trim()).filter(Boolean);
    if (needsOnBehalf(project.c) && !people.length) return setError('Hisselerin kimin adına olduğunu yazın.');
    const metadata: Record<string, any> = { birim: 'hisse', proje: project.title };
    if (askNames && people.length) {
      metadata.hissedarlar = people.join(', ');
      if (people.length > 1) metadata.kurban_names = people;
    }
    setError(checkout([{ c: project.c, title: project.title, unit: project.unit, quantity: qty, metadata,
      on_behalf_of: people[0], min, max: limit }]) || '');
  };

  return (
    <Shell title={props.title} text={props.text} ink={ink}>
      {projects.length > 1 ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
          {projects.map((p, i) => {
            const left = Math.max(0, p.total - p.taken);
            return <Chip key={p.c.id + i} label={`${p.title} · ${left ? `${left} kaldı` : 'Tamamlandı'}`} on={p === project}
              onPress={() => { if (left) { setPIdx(i); setQty(0); setError(''); } }} />;
          })}
        </View>
      ) : null}
      <View style={{ flexDirection: 'row', gap: 8 }}>
        {[['1 hisse', project.unit != null ? money(project.unit, 'TRY') : '—'], ['Kalan', `${remaining} / ${project.total}`]].map(([k, v]) => (
          <View key={k} style={{ flex: 1, borderWidth: 1, borderColor: b.line, borderRadius: 12, padding: 10 }}>
            <Text style={{ fontSize: b.fs(10), fontWeight: '800', color: b.muted }}>{k.toUpperCase()}</Text>
            <Text style={{ fontSize: b.fs(16), fontWeight: '900', color: b.text }}>{v}</Text>
          </View>
        ))}
      </View>
      <View style={{ height: 6, borderRadius: 3, backgroundColor: b.line, overflow: 'hidden' }}>
        <View style={{ width: `${Math.round((project.taken / project.total) * 100)}%`, height: 6, backgroundColor: b.primary }} />
      </View>
      {remaining > 0 ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
            {presets.filter((n) => n <= limit).map((n) => <Chip key={n} label={`${n} hisse`} on={qty === n} onPress={() => setQuantity(n)} />)}
          </View>
          <Stepper value={qty} onChange={setQuantity} min={min} max={limit} />
        </View>
      ) : (
        <Text style={{ fontSize: b.fs(12), fontWeight: '700', color: '#047857' }}>Bu projedeki tüm hisseler alındı.</Text>
      )}
      {askNames && remaining > 0 ? (
        <NameInput value={names} onChange={setNames} placeholder={needsOnBehalf(project.c) ? 'Kimin adına? * (virgülle ayırın)' : 'Hisseler kimin adına? (virgülle ayırın)'} />
      ) : null}
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <Text style={{ fontSize: b.fs(12), fontWeight: '700', color: b.muted }}>Toplam</Text>
        <Text style={{ fontSize: b.fs(18), fontWeight: '900', color: b.text }}>{money((project.unit || 0) * qty, 'TRY')}</Text>
      </View>
      <ErrorText text={error} />
      <PayButton label={props.button_label || 'Hisse Al'} onPress={pay} disabled={!remaining} />
    </Shell>
  );
}
