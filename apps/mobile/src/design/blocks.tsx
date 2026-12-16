import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { KurbanPlanner, ProductBundle, ShareProject } from './checkoutBlocks';
import { ActivityIndicator, Image, Modal, Pressable, ScrollView, StyleSheet, TextInput, useWindowDimensions, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { ChevronDown, ChevronRight, ChevronUp, Heart, Phone, Play, Plus, ShoppingBag } from 'lucide-react-native';
import {
  CATEGORY_LABELS, fetchContentPosts, fetchDonationCategories, PublicCampaign, resolveMediaUrl,
} from '@/api/public';
import { ACTIVE_TENANT } from '@/config/tenant';
import { notify } from '@/components/toast';
import { call, money, openUrl, toCents } from '@/lib/format';
import { radius, space } from '@/theme';
import { isKnown } from './actions';
import { FontContext, Text } from './Text';
import { percent, useCampaigns, useDonateAmount, useQuickAdd } from './donate';
import { iconOf } from './icons';
import { AppAction, onColor } from './types';
import { Brand, useAction, useBrand } from './useAppDesign';
import {
  AnnouncementBar, BeforeAfter, BentoGrid, ImpactCalculator, ImpactMap, KurbanPicker,
  LiveFeed, MonthlyPledge, PrayerTimes, QuickForm, Testimonials, TrustBadges,
} from './extraBlocks';
import {
  AudioPlayer, BranchCards, CoverflowSlider, CurrencyDonate, CurriculumTabs, EnrollmentCta,
  FaqSearch, FloatingSupport, GiftCertificate, GoalRing, Marquee, MealCounter, OrphanCards,
  PollCard, ReelsFeed, SwipeDeck, TeamGrid, Timeline, WaterWellMap,
} from './proBlocks';
import {
  DailyQuoteCard, DonorMilestones, FitreCounter, FundAllocation, GivingCircle,
  GpsProofCard, LookbookGrid, ToggleDonate,
} from './worldBlocks';

type P = { props: Record<string, any>; ink: string; id?: string };
/** Şeffaf üst bar hero'nun üstündeyken içeriğin başlayacağı boşluk. */
const HeroTop = createContext(0);

const screen = (target: string): AppAction => ({ type: 'screen', target });
const listOf = (value: any): any[] => (Array.isArray(value) ? value : []);

function Title({ text, ink, align, right }: { text?: string; ink: string; align?: string; right?: string }) {
  const b = useBrand();
  if (!text) return null;
  return (
    <View style={s.titleRow}>
      <Text style={[s.sectionTitle, { color: ink, fontSize: b.fs(12), textAlign: align === 'center' ? 'center' : 'left', flex: 1 }]}>{text}</Text>
      {right ? <Text style={{ fontSize: b.fs(12), color: ink, fontWeight: '600' }}>{right}</Text> : null}
    </View>
  );
}

function Button({ label, action, kind = 'primary', icon, onPress, ink }: {
  label?: string; action?: AppAction; kind?: string; icon?: React.ReactNode; onPress?: () => void; ink?: string;
}) {
  const b = useBrand();
  const open = useAction();
  if (!label || (!onPress && !isKnown(action))) return null;
  const fill = kind === 'accent' ? b.accent : kind === 'primary' ? b.primary : 'transparent';
  const color = kind === 'accent' ? b.onAccent : kind === 'primary' ? b.onPrimary : ink || b.primary;
  return (
    <Pressable
      onPress={onPress || (() => open(action))}
      accessibilityRole="button"
      style={[s.button, { backgroundColor: fill, borderRadius: b.buttonRadius, borderWidth: kind === 'outline' ? 1.5 : 0, borderColor: color }]}
    >
      {icon}
      <Text style={{ color, fontSize: b.fs(14), fontWeight: '800', textAlign: 'center', flexShrink: 1 }}>{label}</Text>
    </Pressable>
  );
}

function Cover({ uri, height, style }: { uri?: string | null; height?: number; style?: any }) {
  const b = useBrand();
  return uri ? (
    <Image source={{ uri }} style={[{ width: '100%', height, backgroundColor: b.line }, style]} resizeMode="cover" />
  ) : (
    <View style={[{ width: '100%', height, backgroundColor: `${b.primary}22`, alignItems: 'center', justifyContent: 'center' }, style]}>
      <Heart size={24} color={b.primary} />
    </View>
  );
}

function Bar({ value, track }: { value: number; track?: string }) {
  const b = useBrand();
  return (
    <View style={s.progressWrap}>
      <View style={[s.progressTrack, { backgroundColor: track || b.line }]}>
        <View style={{ height: '100%', borderRadius: 4, width: `${value}%`, backgroundColor: b.primary }} />
      </View>
      <Text style={{ fontSize: b.fs(12), fontWeight: '700', color: b.text }}>%{value}</Text>
    </View>
  );
}

function Hero({ props }: P) {
  const b = useBrand();
  const top = useContext(HeroTop);
  const open = useAction();
  const look = props.look || 'brand';
  const image = resolveMediaUrl(props.image_url || (['image', 'glass', 'split'].includes(look) ? b.site?.hero?.image_url : null), b.site?.url);
  const onImage = (look === 'image' || look === 'glass') && !!image;
  const card = look === 'card' || look === 'split';
  const minimal = look === 'minimal';
  const ink = onImage ? '#FFFFFF' : (card || minimal) ? b.text : b.onPrimary;
  const center = props.align === 'center';
  const PrimaryIcon = props.primary_action?.target === 'bagis-yap' ? Heart : null;
  const light = ink === '#FFFFFF';
  const body = (
    <View style={[s.hero, card && { padding: space.lg }, center && { alignItems: 'center' }]}>
      <Text style={[s.heroKicker, { color: card ? b.primary : light ? '#E8D8A0' : ink, fontSize: b.fs(11) }]}>
        {(props.badge || b.name).toLocaleUpperCase('tr-TR')}
      </Text>
      <Text style={{ color: ink, fontSize: b.fs(23), lineHeight: b.fs(29), fontWeight: '800', textAlign: center ? 'center' : 'left' }}>
        {props.title || b.site?.hero?.title || b.site?.tagline || ACTIVE_TENANT?.tagline || 'Bir iyilik de sizden'}
      </Text>
      <Text style={{ color: ink, opacity: 0.88, fontSize: b.fs(13), lineHeight: b.fs(19), textAlign: center ? 'center' : 'left' }}>
        {props.text || b.site?.hero?.subtitle || ACTIVE_TENANT?.intro || 'Bağışlarınızı güvenle uygulama içinden ulaştırabilirsiniz.'}
      </Text>
      <View style={s.heroActions}>
        {props.primary_label && isKnown(props.primary_action) ? (
          <Pressable onPress={() => open(props.primary_action)} accessibilityRole="button"
            style={[s.heroBtn, { backgroundColor: b.accent, borderRadius: b.buttonRadius }]}>
            {PrimaryIcon ? <PrimaryIcon size={18} color={b.onAccent} /> : null}
            <Text style={{ color: b.onAccent, fontSize: b.fs(14), fontWeight: '800', flexShrink: 1 }}>{props.primary_label}</Text>
          </Pressable>
        ) : null}
        {props.secondary_label && isKnown(props.secondary_action) ? (
          <Pressable onPress={() => open(props.secondary_action)} accessibilityRole="button"
            style={[s.heroBtn, { borderRadius: b.buttonRadius, borderWidth: 1, borderColor: `${ink}59`, backgroundColor: `${ink}1F` }]}>
            <Text style={{ color: ink, fontSize: b.fs(14), fontWeight: '700', flexShrink: 1 }}>{props.secondary_label}</Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
  if (minimal) {
    return (
      <View style={{ paddingHorizontal: space.lg, paddingTop: space.md, paddingBottom: space.sm }}>
        {body}
      </View>
    );
  }
  if (card) {
    return (
      <View style={{ margin: space.lg, backgroundColor: b.surface, borderRadius: b.radius, overflow: 'hidden', ...b.card }}>
        {image ? <Cover uri={image} height={look === 'split' ? 190 : 150} /> : null}
        {body}
      </View>
    );
  }
  return (
    <View style={[s.heroBox, { backgroundColor: b.primary, borderBottomLeftRadius: b.radius + 10, borderBottomRightRadius: b.radius + 10 }, onImage && { minHeight: 268 + top, justifyContent: 'flex-end', paddingBottom: space.xl + 16 }, top ? { marginTop: 0, paddingTop: top } : null]}>
      {onImage ? (
        <>
          <Image source={{ uri: image! }} style={StyleSheet.absoluteFill} resizeMode="cover" />
          <View style={[StyleSheet.absoluteFill, { backgroundColor: look === 'glass' ? 'rgba(7, 18, 22, 0.38)' : 'rgba(7, 18, 22, 0.48)' }]} />
        </>
      ) : null}
      {look === 'glass' ? (
        <View style={{ backgroundColor: 'rgba(255,255,255,0.16)', borderRadius: Math.max(b.radius, 18), borderWidth: 1, borderColor: 'rgba(255,255,255,0.28)', padding: space.md }}>
          {body}
        </View>
      ) : body}
    </View>
  );
}

function Stories({ props, ink }: P) {
  const b = useBrand();
  const open = useAction();
  const items = listOf(props.items).filter((i) => i?.label);
  const [activeIdx, setActiveIdx] = useState<number | null>(null);
  if (!items.length) return null;
  const active = activeIdx !== null ? items[activeIdx] : null;
  const activeUri = active ? resolveMediaUrl(active.image_url, b.site?.url) : null;
  const onTap = (item: any, idx: number) => {
    if (item.title || item.text) setActiveIdx(idx);
    else if (isKnown(item.action)) open(item.action);
  };
  return (
    <View>
      <View style={s.pad}><Title text={props.title} ink={ink} /></View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={[s.row, { paddingVertical: 4 }]}>
        {items.map((item, i) => {
          const uri = resolveMediaUrl(item.image_url, b.site?.url);
          const clickable = Boolean(item.title || item.text || isKnown(item.action));
          return (
            <Pressable
              key={i}
              disabled={!clickable}
              onPress={() => onTap(item, i)}
              accessibilityRole="button"
              style={{ width: 76, alignItems: 'center', gap: 5 }}
            >
              <View style={{ width: 68, height: 68, borderRadius: 34, padding: 2.5, borderWidth: 2.5, borderColor: i % 2 === 0 ? b.primary : b.accent, backgroundColor: b.surface }}>
                {uri ? (
                  <Image source={{ uri }} style={{ width: '100%', height: '100%', borderRadius: 30, backgroundColor: b.line }} resizeMode="cover" />
                ) : (
                  <View style={[s.center, { width: '100%', height: '100%', borderRadius: 30, backgroundColor: `${b.primary}18` }]}>
                    <Heart size={20} color={b.primary} />
                  </View>
                )}
                {item.badge ? (
                  <View style={{ position: 'absolute', bottom: -3, alignSelf: 'center', backgroundColor: b.accent, paddingHorizontal: 5, paddingVertical: 1, borderRadius: 99 }}>
                    <Text style={{ fontSize: 9, fontWeight: '800', color: b.onAccent }}>{item.badge}</Text>
                  </View>
                ) : null}
              </View>
              <Text numberOfLines={1} style={{ fontSize: b.fs(11), fontWeight: '700', color: ink, textAlign: 'center' }}>{item.label}</Text>
            </Pressable>
          );
        })}
      </ScrollView>
      <Modal visible={active !== null} transparent animationType="fade" onRequestClose={() => setActiveIdx(null)}>
        {active ? (
          <View style={{ flex: 1, backgroundColor: '#071216', justifyContent: 'space-between' }}>
            {activeUri ? <Image source={{ uri: activeUri }} style={[StyleSheet.absoluteFill, { opacity: 0.85 }]} resizeMode="cover" /> : null}
            <View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(7,18,22,0.48)' }]} />
            <View style={{ paddingTop: 52, paddingHorizontal: 18, gap: 12 }}>
              <View style={{ flexDirection: 'row', gap: 4 }}>
                {items.map((_, i) => (
                  <View key={i} style={{ flex: 1, height: 3, borderRadius: 2, backgroundColor: i <= (activeIdx ?? 0) ? '#FFFFFF' : 'rgba(255,255,255,0.32)' }} />
                ))}
              </View>
              <View style={s.between}>
                <Text style={{ color: '#FFFFFF', fontSize: b.fs(14), fontWeight: '800' }}>{active.label}</Text>
                <Pressable onPress={() => setActiveIdx(null)} accessibilityRole="button"
                  style={[s.center, { width: 34, height: 34, borderRadius: 17, backgroundColor: 'rgba(0,0,0,0.45)' }]}>
                  <Text style={{ color: '#FFFFFF', fontSize: 16, fontWeight: '800' }}>✕</Text>
                </Pressable>
              </View>
            </View>
            <View style={{ padding: 22, paddingBottom: 42, gap: 10, backgroundColor: 'rgba(7,18,22,0.72)' }}>
              {active.badge ? (
                <View style={{ alignSelf: 'flex-start', backgroundColor: b.accent, paddingHorizontal: 10, paddingVertical: 3, borderRadius: 99 }}>
                  <Text style={{ color: b.onAccent, fontSize: 11, fontWeight: '800' }}>{active.badge}</Text>
                </View>
              ) : null}
              <Text style={{ color: '#FFFFFF', fontSize: b.fs(22), fontWeight: '800' }}>{active.title || active.label}</Text>
              {active.text ? <Text style={{ color: 'rgba(255,255,255,0.9)', fontSize: b.fs(14), lineHeight: b.fs(20) }}>{active.text}</Text> : null}
              <View style={{ flexDirection: 'row', gap: 10, marginTop: 8 }}>
                {isKnown(active.action) ? (
                  <Pressable
                    onPress={() => { const act = active.action; setActiveIdx(null); open(act); }}
                    accessibilityRole="button"
                    style={[s.button, { flex: 1, backgroundColor: b.primary, borderRadius: b.buttonRadius }]}
                  >
                    <Text style={{ color: b.onPrimary, fontSize: b.fs(14), fontWeight: '800' }}>{active.button_label || 'İncele / Bağış Yap'}</Text>
                  </Pressable>
                ) : null}
                {items.length > 1 ? (
                  <Pressable
                    onPress={() => setActiveIdx(((activeIdx ?? 0) + 1) % items.length)}
                    accessibilityRole="button"
                    style={[s.button, { backgroundColor: 'rgba(255,255,255,0.2)', borderRadius: b.buttonRadius }]}
                  >
                    <Text style={{ color: '#FFFFFF', fontSize: b.fs(13), fontWeight: '700' }}>Sonraki ›</Text>
                  </Pressable>
                ) : null}
              </View>
            </View>
          </View>
        ) : null}
      </Modal>
    </View>
  );
}

function BannerSlider({ props }: P) {
  const b = useBrand();
  const open = useAction();
  const { width } = useWindowDimensions();
  const look = props.look || 'overlay';
  const cardW = look === 'peek' ? Math.round(width * 0.78) : look === 'cinematic' ? width : width - space.lg * 2;
  const slides = listOf(props.items).filter((i) => i?.image_url);
  const height = props.height || (look === 'cinematic' ? 210 : 158);
  if (!slides.length) return null;
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} decelerationRate="fast"
      snapToInterval={cardW + (look === 'cinematic' ? 0 : space.sm)} contentContainerStyle={look === 'cinematic' ? undefined : s.row}>
      {slides.map((item, i) => {
        const over = look === 'overlay' || look === 'peek' || look === 'cinematic';
        const texts = look !== 'plain' && (item.title || item.text);
        return (
          <Pressable key={i} disabled={!isKnown(item.action)} onPress={() => open(item.action)}
            accessibilityRole="button" accessibilityLabel={item.title || 'Slayt'}
            style={{ width: cardW, borderRadius: look === 'cinematic' ? 0 : b.radius, overflow: 'hidden', backgroundColor: b.surface }}>
            <Cover uri={resolveMediaUrl(item.image_url, b.site?.url)} height={height} />
            {texts ? (
              <View style={over ? s.bannerOverlay : { padding: space.md }}>
                {item.title ? <Text numberOfLines={2} style={{ color: over ? '#FFFFFF' : b.text, fontSize: b.fs(15), fontWeight: '800' }}>{item.title}</Text> : null}
                {item.text ? <Text numberOfLines={2} style={{ color: over ? 'rgba(255,255,255,0.9)' : b.muted, fontSize: b.fs(12), marginTop: 2 }}>{item.text}</Text> : null}
              </View>
            ) : null}
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

function QuickCategories({ props, ink }: P) {
  const b = useBrand();
  const open = useAction();
  const { data: cats = [] } = useQuery({ queryKey: ['public', 'donation-categories'], queryFn: fetchDonationCategories });
  const { data: campaigns = [] } = useCampaigns();
  if (!cats.length) return null;
  const grid = props.look === 'grid';
  const cards = cats.map((cat) => {
    const img = resolveMediaUrl(cat.image_url, b.site?.url);
    const linked = cat.campaign_id ? campaigns.find((c) => c.id === cat.campaign_id) : undefined;
    return (
      <Pressable key={cat.id} accessibilityRole="button"
        onPress={() => open(linked ? { type: 'campaign', target: linked.slug } : screen('bagis-yap'))}
        style={[s.quickCard, { backgroundColor: b.surface, borderColor: b.line, borderRadius: Math.min(b.radius, 16) }, grid ? { width: '31.5%' } : { width: 118 }]}>
        {img ? (
          <Image source={{ uri: img }} style={[s.quickImg, { borderRadius: Math.min(b.radius, 14) }]} resizeMode="cover" />
        ) : (
          <View style={[s.quickImg, s.center, { borderRadius: Math.min(b.radius, 14), backgroundColor: `${b.primary}14` }]}>
            <Heart size={20} color={b.primary} />
          </View>
        )}
        <Text numberOfLines={2} style={{ fontSize: b.fs(12), fontWeight: '700', color: b.text, textAlign: 'center' }}>{cat.title}</Text>
        {cat.suggested_amounts_cents?.[0] ? (
          <Text style={{ fontSize: b.fs(12), fontWeight: '800', color: b.primary }}>{money(cat.suggested_amounts_cents[0])}</Text>
        ) : null}
      </Pressable>
    );
  });
  return (
    <View>
      <View style={s.pad}><Title text={props.title} ink={ink} /></View>
      {grid ? <View style={[s.pad, s.wrap]}>{cards}</View>
        : <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.row}>{cards}</ScrollView>}
    </View>
  );
}

function CampaignCard({ c, compact, mini }: { c: PublicCampaign; compact?: boolean; mini?: boolean }) {
  const b = useBrand();
  const open = useAction();
  const add = useQuickAdd();
  const img = resolveMediaUrl(c.cover_image_url, b.site?.url);
  const first = c.suggested_amounts_cents?.[0] || c.reference_amounts?.TRY;
  const pct = percent(c);
  const go = () => open({ type: 'campaign', target: c.slug });
  const price = first ? money(first, c.currency || 'TRY') : 'Serbest Tutar';
  if (compact) {
    return (
      <Pressable onPress={go} style={[s.compact, { backgroundColor: b.surface, borderColor: b.line, borderRadius: b.radius }]}>
        <View style={{ width: 72, height: 72, borderRadius: Math.min(b.radius, 14), overflow: 'hidden' }}><Cover uri={img} height={72} /></View>
        <View style={{ flex: 1, gap: 4 }}>
          <Text numberOfLines={2} style={{ fontSize: b.fs(14), fontWeight: '800', color: b.text }}>{c.title}</Text>
          {pct !== null ? <Bar value={pct} /> : null}
          <Text style={{ fontSize: b.fs(13), fontWeight: '800', color: b.primary }}>{price}</Text>
        </View>
        <ChevronRight size={18} color={b.primary} />
      </Pressable>
    );
  }
  if (mini) {
    return (
      <Pressable onPress={go} style={{ flex: 1, backgroundColor: b.surface, borderRadius: Math.min(b.radius, 18), overflow: 'hidden', ...b.card }}>
        <Cover uri={img} height={104} />
        <View style={{ flex: 1, padding: 10, gap: 6 }}>
          <Text numberOfLines={2} style={{ flex: 1, fontSize: b.fs(13), fontWeight: '800', color: b.text }}>{c.title}</Text>
          {pct !== null ? <Bar value={pct} /> : null}
          <Text numberOfLines={1} style={{ fontSize: b.fs(14), fontWeight: '800', color: b.primary }}>{price}</Text>
          <View style={[s.donateBtn, { backgroundColor: b.primary, justifyContent: 'center', paddingHorizontal: 8 }]}>
            <Heart size={14} color={b.onPrimary} />
            <Text numberOfLines={1} style={{ color: b.onPrimary, fontSize: b.fs(12), fontWeight: '800' }}>Bağış Yap</Text>
          </View>
        </View>
      </Pressable>
    );
  }
  return (
    <Pressable onPress={go} style={{ backgroundColor: b.surface, borderRadius: b.radius, overflow: 'hidden', ...b.card }}>
      {img ? <Cover uri={img} height={175} /> : null}
      <View style={{ padding: space.md, gap: 8 }}>
        <View style={s.between}>
          {c.category ? (
            <View style={{ paddingHorizontal: 10, paddingVertical: 3, borderRadius: radius.pill, backgroundColor: `${b.primary}14` }}>
              <Text style={{ fontSize: b.fs(11), fontWeight: '800', color: b.primary }}>{CATEGORY_LABELS[c.category.toLowerCase()] || c.category}</Text>
            </View>
          ) : null}
          {c.country ? <Text style={{ fontSize: b.fs(12), color: b.muted, fontWeight: '600' }}>{c.country}</Text> : null}
        </View>
        <Text style={{ fontSize: b.fs(16), fontWeight: '800', color: b.text }}>{c.title}</Text>
        {c.summary ? <Text numberOfLines={2} style={{ fontSize: b.fs(13), color: b.muted, lineHeight: b.fs(19) }}>{c.summary}</Text> : null}
        {pct !== null ? <Bar value={pct} /> : null}
        <View style={[s.between, { marginTop: 4 }]}>
          <View>
            <Text style={{ fontSize: b.fs(10), color: b.muted, fontWeight: '600' }}>Önerilen Tutar</Text>
            <Text style={{ fontSize: b.fs(16), fontWeight: '800', color: b.primary }}>{price}</Text>
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Pressable onPress={() => add(c)} accessibilityRole="button" accessibilityLabel="Sepete Ekle"
              style={[s.cartMini, { borderColor: b.primary, backgroundColor: b.surface }]}>
              <Plus size={16} color={b.primary} /><ShoppingBag size={15} color={b.primary} />
            </Pressable>
            <Pressable onPress={go} accessibilityRole="button" style={[s.donateBtn, { backgroundColor: b.primary }]}>
              <Heart size={15} color={b.onPrimary} />
              <Text style={{ color: b.onPrimary, fontSize: b.fs(13), fontWeight: '800' }}>Bağış Yap</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Pressable>
  );
}

function CampaignList({ props, ink }: P) {
  const b = useBrand();
  const query = useCampaigns();
  const [cat, setCat] = useState('all');
  const campaigns = query.data ?? [];
  const keys = useMemo(
    () => ['all', ...Array.from(new Set(campaigns.map((c) => (c.category || '').toLowerCase()).filter(Boolean)))],
    [campaigns],
  );
  const matching = cat === 'all' ? campaigns : campaigns.filter((c) => (c.category || '').toLowerCase() === cat);
  const shown = matching.slice(0, props.limit || 100);
  return (
    <View>
      {props.show_filter !== false && keys.length > 1 ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: space.lg, paddingBottom: space.md, gap: 8 }}>
          {keys.map((key) => (
            <Pressable key={key} onPress={() => setCat(key)}
              style={[s.chip, { backgroundColor: cat === key ? b.primary : b.surface, borderColor: cat === key ? b.primary : b.line }]}>
              <Text style={{ fontSize: b.fs(13), fontWeight: '700', color: cat === key ? b.onPrimary : b.text }}>
                {CATEGORY_LABELS[key] || key.toLocaleUpperCase('tr-TR')}
              </Text>
            </Pressable>
          ))}
        </ScrollView>
      ) : null}
      <View style={[s.pad, { gap: space.md }]}>
        <Title text={props.title} ink={ink} right={`${shown.length} kampanya`} />
        {query.isLoading ? <ActivityIndicator size="large" color={b.primary} style={{ marginVertical: 40 }} />
          : shown.length === 0 ? (
            <View style={{ backgroundColor: b.surface, borderRadius: b.radius, padding: space.xl, alignItems: 'center' }}>
              <Text style={{ color: b.muted, fontSize: b.fs(14) }}>Bu kategoride aktif kampanya bulunamadı.</Text>
            </View>
          ) : props.look === 'grid' ? (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
              {shown.map((c) => (
                <View key={c.id} style={{ width: '48.2%' }}>
                  <CampaignCard c={c} mini />
                </View>
              ))}
            </View>
          ) : shown.map((c) => <CampaignCard key={c.id} c={c} compact={props.look === 'compact'} />)}
      </View>
    </View>
  );
}

function CampaignCarousel({ props, ink }: P) {
  const b = useBrand();
  const open = useAction();
  const { data: all = [] } = useCampaigns();
  const picked = listOf(props.campaigns);
  const featured = all.filter((c) => c.is_featured);
  const source = picked.length ? picked.map((id) => all.find((c) => c.id === id)).filter((c): c is PublicCampaign => !!c) : featured.length ? featured : all;
  const shown = source.slice(0, props.limit || 8);
  if (!shown.length) return null;
  const poster = props.look === 'poster';
  return (
    <View>
      <View style={s.pad}><Title text={props.title} ink={ink} /></View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.row}>
        {shown.map((c) => {
          const img = resolveMediaUrl(c.cover_image_url, b.site?.url);
          return (
            <Pressable key={c.id} onPress={() => open({ type: 'campaign', target: c.slug })} accessibilityRole="button"
              style={{ width: poster ? 168 : 220, borderRadius: b.radius, overflow: 'hidden', backgroundColor: b.surface, borderWidth: poster ? 0 : 1, borderColor: b.line }}>
              <Cover uri={img} height={poster ? 232 : 124} />
              <View style={poster ? s.bannerOverlay : { padding: space.md, gap: 6 }}>
                <Text numberOfLines={2} style={{ color: poster ? '#FFFFFF' : b.text, fontSize: b.fs(14), fontWeight: '800' }}>{c.title}</Text>
                {!poster && percent(c) !== null ? <Bar value={percent(c)!} /> : null}
              </View>
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}

function usePicked(id?: string) {
  const { data = [] } = useCampaigns();
  return id ? data.find((c) => c.id === id) : data.find((c) => c.is_featured) || data[0];
}

function FeaturedCampaign({ props }: P) {
  const b = useBrand();
  const c = usePicked(props.campaign);
  if (!c) return null;
  if (props.look !== 'cover') return <View style={s.pad}><CampaignCard c={c} /></View>;
  return (
    <View style={[s.pad]}>
      <View style={{ borderRadius: b.radius, overflow: 'hidden' }}>
        <Cover uri={resolveMediaUrl(c.cover_image_url, b.site?.url)} height={300} />
        <View style={[s.bannerOverlay, { gap: 10, padding: space.lg }]}>
          <Text style={{ color: '#FFFFFF', fontSize: b.fs(20), fontWeight: '800' }}>{c.title}</Text>
          {c.summary ? <Text numberOfLines={2} style={{ color: 'rgba(255,255,255,0.9)', fontSize: b.fs(13) }}>{c.summary}</Text> : null}
          <Button label={props.button_label || 'Bağış Yap'} kind="accent" action={{ type: 'campaign', target: c.slug }} />
        </View>
      </View>
    </View>
  );
}

function Progress({ props }: P) {
  const b = useBrand();
  const open = useAction();
  const c = usePicked(props.campaign);
  const pct = c ? percent(c) : null;
  if (!c || pct === null) return null;
  return (
    <View style={s.pad}>
      <Pressable onPress={() => open({ type: 'campaign', target: c.slug })}
        style={{ backgroundColor: b.surface, borderRadius: b.radius, padding: space.lg, gap: 10, ...b.card }}>
        <Text style={{ fontSize: b.fs(15), fontWeight: '800', color: b.text }}>{props.title || c.title}</Text>
        <Bar value={pct} />
        <Text style={{ fontSize: b.fs(12), color: b.muted }}>{money(c.collected_cents || 0)} / {money(c.target_cents || 0)}</Text>
      </Pressable>
    </View>
  );
}

function QuickDonate({ props }: P) {
  const b = useBrand();
  const add = useQuickAdd();
  const donate = useDonateAmount();
  const { data: campaigns = [] } = useCampaigns();
  // Kampanya seçilmemişse tahmin edilmez (bağış yanlış kaleme gider): tutarla bağış ekranı açılır.
  const c = props.campaign ? campaigns.find((x) => x.id === props.campaign) : undefined;
  const amounts = listOf(props.amounts).map((a) => Number(a?.amount)).filter((n) => n > 0);
  const choices = amounts.length ? amounts : [100, 250, 500];
  const [value, setValue] = useState(String(choices[0]));
  const submit = () => {
    const cents = toCents(value) || 0;
    if (!(cents > 0)) return notify('Geçerli bir tutar girin.');
    if (!c) return donate(cents / 100);
    if (c.min_donation_cents && cents < c.min_donation_cents) return notify(`En az ${money(c.min_donation_cents)} bağışlayabilirsiniz.`);
    add(c, cents);
  };
  const floating = props.look === 'floating';
  return (
    <View style={[s.pad, floating && { marginTop: -32, zIndex: 10 }]}>
      <View style={[
        { backgroundColor: b.surface, borderRadius: Math.max(b.radius, 18), padding: space.lg, gap: space.md, ...b.card },
        floating && { shadowColor: '#000', shadowOpacity: 0.14, shadowRadius: 16, shadowOffset: { width: 0, height: 8 }, elevation: 8 },
      ]}>
        {props.title ? <Text style={{ fontSize: b.fs(17), fontWeight: '800', color: b.text }}>{props.title}</Text> : null}
        {props.text ? <Text style={{ fontSize: b.fs(13), color: b.muted }}>{props.text}</Text> : null}
        {c ? <Text style={{ fontSize: b.fs(12), color: b.primary, fontWeight: '700' }}>{c.title}</Text> : null}
        <View style={s.wrap}>
          {choices.map((n, i) => {
            const on = value === String(n);
            return (
              <Pressable key={i} onPress={() => setValue(String(n))}
                style={[s.chip, { backgroundColor: on ? b.primary : b.surface, borderColor: on ? b.primary : b.line }]}>
                <Text style={{ color: on ? b.onPrimary : b.text, fontWeight: '800', fontSize: b.fs(14) }}>{n} ₺</Text>
              </Pressable>
            );
          })}
        </View>
        <TextInput value={value} onChangeText={setValue} keyboardType="decimal-pad" accessibilityLabel="Bağış tutarı"
          style={{ borderWidth: 1, borderColor: b.line, borderRadius: b.buttonRadius, padding: 12, fontSize: b.fs(16), color: b.text }} />
        <Button label={c ? props.button_label || 'Sepete Ekle' : 'Bağış Kalemini Seç'} onPress={submit} />
      </View>
    </View>
  );
}

function Shortcuts({ props, ink }: P) {
  const b = useBrand();
  const open = useAction();
  const columns = Math.min(4, Math.max(2, props.columns || 4));
  const look = props.look || 'tile';
  const items = listOf(props.items).filter((i) => isKnown(i?.action));
  if (!items.length) return null;
  return (
    <View style={s.pad}>
      <Title text={props.title} ink={ink} />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -4 }}>
        {items.map((item, i) => {
          const Icon = iconOf(item.icon);
          const circle = look === 'circle';
          return (
            <View key={i} style={{ width: `${100 / columns}%`, padding: 4 }}>
              <Pressable onPress={() => open(item.action)} accessibilityRole="button" style={[s.shortcut, !circle && {
                backgroundColor: look === 'outline' ? 'transparent' : b.surface, borderRadius: Math.min(b.radius, 16),
                borderWidth: look === 'outline' ? 1.5 : 1, borderColor: look === 'outline' ? b.primary : b.line,
              }]}>
                <View style={[s.center, { width: 46, height: 46, borderRadius: circle ? 23 : Math.min(b.radius, 12), backgroundColor: circle ? b.primary : `${b.primary}14` }]}>
                  <Icon size={21} color={circle ? b.onPrimary : b.primary} />
                </View>
                <Text numberOfLines={2} style={{ fontSize: b.fs(11), fontWeight: '700', textAlign: 'center', color: circle || look === 'outline' ? ink : b.text }}>{item.label}</Text>
              </Pressable>
            </View>
          );
        })}
      </View>
    </View>
  );
}

function ToolCards({ props }: P) {
  const b = useBrand();
  const open = useAction();
  const items = listOf(props.items).filter((i) => isKnown(i?.action));
  if (!items.length) return null;
  return (
    <View style={[s.pad, s.wrap]}>
      {items.map((item, i) => {
        const Icon = iconOf(item.icon);
        const color = item.color === 'accent' ? b.accent : b.primary;
        return (
          <Pressable key={i} onPress={() => open(item.action)} accessibilityRole="button"
            style={{ flexGrow: 1, flexBasis: '45%', backgroundColor: b.surface, borderRadius: Math.min(b.radius, 16), borderWidth: 1, borderColor: `${color}44`, padding: space.md, gap: 6 }}>
            <View style={[s.center, { width: 38, height: 38, borderRadius: Math.min(b.radius, 12), backgroundColor: `${color}1C` }]}><Icon size={20} color={color} /></View>
            <Text style={{ fontSize: b.fs(14), fontWeight: '800', color: b.text }}>{item.title}</Text>
            {item.text ? <Text style={{ fontSize: b.fs(12), color: b.muted }}>{item.text}</Text> : null}
            <View style={{ alignSelf: 'flex-end' }}><ChevronRight size={16} color={color} /></View>
          </Pressable>
        );
      })}
    </View>
  );
}

function Buttons({ props, ink }: P) {
  return (
    <View style={[s.pad, { gap: space.sm }]}>
      {listOf(props.items).map((item, i) => <Button key={i} label={item.label} action={item.action} kind={item.style || 'primary'} ink={ink} />)}
    </View>
  );
}

function CtaBand({ props }: P) {
  const b = useBrand();
  if (!props.title && !props.text && !props.button_label) return null;
  return (
    <View style={s.pad}>
      <View style={{ backgroundColor: b.primary, borderRadius: b.radius, padding: space.xl, gap: space.md, alignItems: 'center' }}>
        {props.title ? <Text style={{ color: b.onPrimary, fontSize: b.fs(20), fontWeight: '800', textAlign: 'center' }}>{props.title}</Text> : null}
        {props.text ? <Text style={{ color: b.onPrimary, opacity: 0.9, fontSize: b.fs(14), textAlign: 'center' }}>{props.text}</Text> : null}
        <Button label={props.button_label} action={props.action} kind="accent" />
      </View>
    </View>
  );
}

function Heading({ props, ink }: P) {
  const b = useBrand();
  const textAlign = props.align === 'center' ? 'center' : 'left';
  return (
    <View style={[s.pad, { gap: 4 }]}>
      {props.title ? <Text style={{ fontSize: b.fs(20), fontWeight: '800', color: ink, textAlign }}>{props.title}</Text> : null}
      {props.text ? <Text style={{ fontSize: b.fs(14), color: ink, opacity: 0.75, textAlign }}>{props.text}</Text> : null}
    </View>
  );
}

/** Kalın, italik ve bağlantı; HTML çizilmez. */
function inline(text: string, link: string): React.ReactNode[] {
  return text.split(/(\*\*[^*]+\*\*|\*[^*]+\*|\[[^\]]+\]\([^)\s]+\))/g).filter(Boolean).map((part, i) => {
    const href = /^\[([^\]]+)\]\(([^)\s]+)\)$/.exec(part);
    if (href) {
      const safe = /^https?:\/\//i.test(href[2]);
      return <Text key={i} onPress={safe ? () => openUrl(href[2]) : undefined} style={safe ? { color: link, textDecorationLine: 'underline' } : undefined}>{href[1]}</Text>;
    }
    if (/^\*\*.+\*\*$/.test(part)) return <Text key={i} style={{ fontWeight: '800' }}>{part.slice(2, -2)}</Text>;
    if (/^\*.+\*$/.test(part)) return <Text key={i} style={{ fontStyle: 'italic' }}>{part.slice(1, -1)}</Text>;
    return part;
  });
}

function RichText({ props, ink }: P) {
  const b = useBrand();
  const textAlign = props.align === 'center' ? 'center' : 'left';
  const lines = String(props.text || '').split('\n').filter((l) => l.trim());
  return (
    <View style={[s.pad, { gap: 8 }]}>
      {lines.map((line, i) => {
        const head = /^#{2,3}\s+(.*)/.exec(line);
        const item = /^[-*]\s+(.*)/.exec(line);
        return (
          <Text key={i} style={{ color: ink, textAlign, fontSize: b.fs(head ? 17 : 15), lineHeight: b.fs(head ? 24 : 22), fontWeight: head ? '800' : '400', paddingLeft: item ? 12 : 0 }}>
            {item ? '•  ' : ''}{inline(head ? head[1] : item ? item[1] : line, b.primary)}
          </Text>
        );
      })}
    </View>
  );
}

function Faq({ props, ink }: P) {
  const b = useBrand();
  const [open, setOpen] = useState<number | null>(null);
  return (
    <View style={[s.pad, { gap: 8 }]}>
      <Title text={props.title} ink={ink} />
      {listOf(props.items).map((item, i) => (
        <Pressable key={i} onPress={() => setOpen(open === i ? null : i)} accessibilityRole="button" accessibilityState={{ expanded: open === i }}
          style={{ backgroundColor: b.surface, borderRadius: b.buttonRadius, ...b.card, padding: space.md, gap: 8 }}>
          <View style={s.between}>
            <Text style={{ flex: 1, fontSize: b.fs(14), fontWeight: '700', color: b.text }}>{item.question}</Text>
            {open === i ? <ChevronUp size={18} color={b.primary} /> : <ChevronDown size={18} color={b.primary} />}
          </View>
          {open === i ? <Text style={{ fontSize: b.fs(14), color: b.muted, lineHeight: b.fs(21) }}>{item.answer}</Text> : null}
        </Pressable>
      ))}
    </View>
  );
}

function Stats({ props, ink }: P) {
  const b = useBrand();
  const band = props.look === 'band';
  const items = listOf(props.items);
  if (!items.length) return null;
  return (
    <View style={s.pad}>
      <Title text={props.title} ink={ink} />
      <View style={[s.wrap, band && { backgroundColor: b.primary, borderRadius: b.radius, padding: space.md }]}>
        {items.map((item, i) => (
          <View key={i} style={[{ flexGrow: 1, flexBasis: '28%', alignItems: 'center', padding: space.md }, !band && { backgroundColor: b.surface, borderRadius: Math.min(b.radius, 16), ...b.card }]}>
            <Text style={{ fontSize: b.fs(20), fontWeight: '900', color: band ? b.onPrimary : b.primary }}>{item.value}</Text>
            <Text style={{ fontSize: b.fs(11), color: band ? b.onPrimary : b.muted, textAlign: 'center' }}>{item.label}</Text>
          </View>
        ))}
      </View>
    </View>
  );
}

function ContactCard({ props }: P) {
  const b = useBrand();
  const phone = b.site?.contact?.phone;
  return (
    <View style={s.pad}>
      <View style={{ backgroundColor: b.surface, borderRadius: b.radius, padding: space.lg, ...b.card, gap: space.sm }}>
        <Text style={{ fontSize: b.fs(15), fontWeight: '800', color: b.text }}>{props.title || b.name}</Text>
        {phone ? (
          <Pressable onPress={() => call(phone)} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Phone size={16} color={b.primary} />
            <Text style={{ fontSize: b.fs(15), fontWeight: '700', color: b.primary }}>{phone}</Text>
          </Pressable>
        ) : null}
        {props.show_buttons !== false ? (
          <View style={{ flexDirection: 'row', gap: space.sm, marginTop: 6 }}>
            <View style={{ flex: 1 }}><Button label="Makbuz Doğrula" action={screen('makbuz-dogrula')} kind="outline" /></View>
            <View style={{ flex: 1 }}><Button label="Hakkımızda & İletişim" action={screen('iletisim')} kind="outline" ink={b.text} /></View>
          </View>
        ) : null}
      </View>
    </View>
  );
}

function NewsList({ props, ink }: P) {
  const b = useBrand();
  const open = useAction();
  const kind = props.kind || 'all';
  const { data = [] } = useQuery({ queryKey: ['public', 'content-posts', kind], queryFn: () => fetchContentPosts(kind) });
  const posts = data.slice(0, props.limit || 5);
  if (!posts.length) return null;
  const look = props.look || 'list';
  const cards = posts.map((p) => {
    const img = resolveMediaUrl(p.image_url, b.site?.url);
    const row = look === 'list';
    return (
      <Pressable key={p.id} onPress={() => open({ type: 'news', target: p.slug })} accessibilityRole="button"
        style={[{ backgroundColor: b.surface, borderRadius: b.radius, overflow: 'hidden', ...b.card }, row && s.compact, look === 'carousel' && { width: 240 }]}>
        {row ? <View style={{ width: 72, height: 72, borderRadius: Math.min(b.radius, 14), overflow: 'hidden' }}><Cover uri={img} height={72} /></View> : <Cover uri={img} height={140} />}
        <View style={[{ gap: 4 }, row ? { flex: 1 } : { padding: space.md }]}>
          <Text numberOfLines={2} style={{ fontSize: b.fs(14), fontWeight: '800', color: b.text }}>{p.title}</Text>
          {p.summary ? <Text numberOfLines={2} style={{ fontSize: b.fs(12), color: b.muted }}>{p.summary}</Text> : null}
        </View>
      </Pressable>
    );
  });
  return (
    <View>
      <View style={s.pad}><Title text={props.title} ink={ink} /></View>
      {look === 'carousel' ? <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.row}>{cards}</ScrollView>
        : <View style={[s.pad, { gap: space.md }]}>{cards}</View>}
    </View>
  );
}

const RATIOS: Record<string, number> = { '16-9': 16 / 9, '4-3': 4 / 3, '1-1': 1, '3-4': 3 / 4 };

function ImageBlock({ props }: P) {
  const b = useBrand();
  const open = useAction();
  const uri = resolveMediaUrl(props.image_url, b.site?.url);
  if (!uri) return null;
  return (
    <View style={s.pad}>
      <Pressable disabled={!isKnown(props.action)} onPress={() => open(props.action)} accessibilityLabel={props.alt}>
        <Image source={{ uri }} accessibilityLabel={props.alt} resizeMode="cover"
          style={{ width: '100%', aspectRatio: RATIOS[props.ratio || '16-9'] || 16 / 9, borderRadius: b.radius, backgroundColor: b.line }} />
      </Pressable>
    </View>
  );
}

function Gallery({ props, ink }: P) {
  const b = useBrand();
  const grid = (props.look || 'grid') === 'grid';
  const images = listOf(props.items).map((item, i) => {
    const uri = resolveMediaUrl(item?.image_url, b.site?.url);
    return uri ? (
      <Image key={i} source={{ uri }} accessibilityLabel={item.alt} resizeMode="cover"
        style={{ width: grid ? '48%' : 220, flexGrow: grid ? 1 : 0, height: 140, borderRadius: Math.min(b.radius, 16), backgroundColor: b.line }} />
    ) : null;
  }).filter(Boolean);
  if (!images.length) return null;
  return (
    <View>
      <View style={s.pad}><Title text={props.title} ink={ink} /></View>
      {grid ? <View style={[s.pad, s.wrap]}>{images}</View>
        : <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.row}>{images}</ScrollView>}
    </View>
  );
}

function VideoBlock({ props, ink }: P) {
  const b = useBrand();
  const v = props.video;
  if (!v?.id) return null;
  const url = v.provider === 'vimeo' ? `https://vimeo.com/${v.id}` : `https://www.youtube.com/watch?v=${v.id}`;
  const cover = resolveMediaUrl(props.image_url, b.site?.url) || (v.provider === 'youtube' ? `https://i.ytimg.com/vi/${v.id}/hqdefault.jpg` : null);
  return (
    <View style={s.pad}>
      <Title text={props.title} ink={ink} />
      <Pressable onPress={() => openUrl(url)} accessibilityRole="button" accessibilityLabel={props.title || 'Videoyu aç'}
        style={{ borderRadius: b.radius, overflow: 'hidden' }}>
        <Cover uri={cover} height={196} />
        <View style={[StyleSheet.absoluteFill, s.center]}>
          <View style={[s.center, { width: 60, height: 60, borderRadius: 30, backgroundColor: b.accent }]}><Play size={26} color={b.onAccent} /></View>
        </View>
      </Pressable>
    </View>
  );
}

function Countdown({ props, ink }: P) {
  const b = useBrand();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const end = props.ends_at ? new Date(props.ends_at).getTime() : NaN;
  if (Number.isNaN(end)) return null;
  const left = Math.max(0, Math.floor((end - now) / 1000));
  if (!left && !props.done_text) return null;
  const parts: [string, number][] = [['Gün', Math.floor(left / 86400)], ['Saat', Math.floor(left / 3600) % 24], ['Dakika', Math.floor(left / 60) % 60], ['Saniye', left % 60]];
  return (
    <View style={[s.pad, { gap: space.sm }]}>
      {props.title ? <Text style={{ fontSize: b.fs(16), fontWeight: '800', color: ink, textAlign: 'center' }}>{props.title}</Text> : null}
      {!left ? <Text style={{ fontSize: b.fs(18), fontWeight: '800', color: ink, textAlign: 'center' }}>{props.done_text}</Text> : (
        <View style={{ flexDirection: 'row', gap: 8 }}>
          {parts.map(([label, value]) => (
            <View key={label} style={{ flex: 1, alignItems: 'center', backgroundColor: b.primary, borderRadius: b.buttonRadius, paddingVertical: 10 }}>
              <Text style={{ fontSize: b.fs(20), fontWeight: '900', color: b.onPrimary }}>{value}</Text>
              <Text style={{ fontSize: b.fs(11), color: b.onPrimary }}>{label}</Text>
            </View>
          ))}
        </View>
      )}
    </View>
  );
}

function Spacer({ props }: P) {
  return <View style={{ height: props.size || 24 }} />;
}

function Divider({ ink }: P) {
  return <View style={[s.pad]}><View style={{ height: 1, backgroundColor: ink, opacity: 0.15 }} /></View>;
}

const BLOCKS: Record<string, React.ComponentType<P>> = {
  hero: Hero,
  stories: Stories,
  banner_slider: BannerSlider,
  quick_categories: QuickCategories,
  campaign_list: CampaignList,
  campaign_carousel: CampaignCarousel,
  featured_campaign: FeaturedCampaign,
  progress: Progress,
  quick_donate: QuickDonate,
  shortcuts: Shortcuts,
  tool_cards: ToolCards,
  buttons: Buttons,
  cta_band: CtaBand,
  heading: Heading,
  richtext: RichText,
  faq: Faq,
  stats: Stats,
  contact_card: ContactCard,
  news_list: NewsList,
  image: ImageBlock,
  gallery: Gallery,
  video: VideoBlock,
  countdown: Countdown,
  spacer: Spacer,
  divider: Divider,
  announcement_bar: AnnouncementBar,
  bento_grid: BentoGrid,
  live_feed: LiveFeed,
  trust_badges: TrustBadges,
  impact_calculator: ImpactCalculator,
  monthly_pledge: MonthlyPledge,
  prayer_times: PrayerTimes,
  kurban_picker: KurbanPicker,
  kurban_planner: KurbanPlanner,
  product_bundle: ProductBundle,
  share_project: ShareProject,
  before_after: BeforeAfter,
  testimonials: Testimonials,
  impact_map: ImpactMap,
  quick_form: QuickForm,
  coverflow_slider: CoverflowSlider,
  swipe_deck: SwipeDeck,
  marquee: Marquee,
  reels_feed: ReelsFeed,
  audio_player: AudioPlayer,
  water_well_map: WaterWellMap,
  orphan_cards: OrphanCards,
  meal_counter: MealCounter,
  gift_certificate: GiftCertificate,
  currency_donate: CurrencyDonate,
  curriculum_tabs: CurriculumTabs,
  branch_cards: BranchCards,
  team_grid: TeamGrid,
  enrollment_cta: EnrollmentCta,
  goal_ring: GoalRing,
  poll_card: PollCard,
  floating_support: FloatingSupport,
  faq_search: FaqSearch,
  timeline: Timeline,
  toggle_donate: ToggleDonate,
  fund_allocation: FundAllocation,
  giving_circle: GivingCircle,
  donor_milestones: DonorMilestones,
  gps_proof_card: GpsProofCard,
  daily_quote_card: DailyQuoteCard,
  fitre_counter: FitreCounter,
  lookbook_grid: LookbookGrid,
};

const SPACE: Record<string, number> = { none: 0, small: 6, normal: space.md, large: 28 };

function tone(b: Brand, value?: string): string | null {
  switch (value) {
    case 'white': return '#FFFFFF';
    case 'soft': return `${b.primary}12`;
    case 'brand': return b.primary;
    case 'accent': return b.accent;
    case 'dark': return '#0F172A';
    default: return null;
  }
}

/** Bir sayfanın blokları. Bu sürümün tanımadığı bloklar atlanır. */
export function Blocks({ blocks, heroTop = 0 }: { blocks: { id: string; type: string; props: Record<string, any> }[]; heroTop?: number }) {
  const b = useBrand();
  return (
    <FontContext.Provider value={b.font}>
      {blocks.map((block, index) => {
        const Block = BLOCKS[block.type];
        if (!Block) return null;
        const props = block.props || {};
        const bg = tone(b, props.tone);
        const ink = props.tone === 'white' ? '#0F172A' : bg && props.tone !== 'soft' ? onColor(bg) : b.text;
        // Boş kalan blok (ör. banner yok) boşluk bırakmasın diye dolgu yalnız zemin rengi varken verilir.
        const pad = SPACE[props.space || 'normal'] ?? space.md;
        const top = index === 0 ? heroTop : 0;
        return (
          <View key={block.id} style={[bg ? { backgroundColor: bg, paddingVertical: pad } : { marginVertical: pad / 2 }, top ? { marginTop: 0, paddingTop: 0 } : null]}>
            <HeroTop.Provider value={top}><Block id={block.id} props={props} ink={ink} /></HeroTop.Provider>
          </View>
        );
      })}
    </FontContext.Provider>
  );
}

const s = StyleSheet.create({
  pad: { paddingHorizontal: space.lg },
  row: { paddingHorizontal: space.lg, gap: space.sm },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  center: { alignItems: 'center', justifyContent: 'center' },
  between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  titleRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 6 },
  sectionTitle: { fontWeight: '800', letterSpacing: 0.8, opacity: 0.72 },
  button: { minHeight: 44, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  heroBox: { marginTop: -1, paddingHorizontal: space.lg, paddingTop: space.xs, paddingBottom: space.xl, overflow: 'hidden' },
  hero: { gap: 8 },
  heroKicker: { fontWeight: '800', letterSpacing: 1.2 },
  heroActions: { flexDirection: 'row', gap: space.sm, marginTop: 10, alignSelf: 'stretch' },
  heroBtn: { flex: 1, minHeight: 46, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 8 },
  bannerOverlay: { position: 'absolute', left: 0, right: 0, bottom: 0, padding: space.md, backgroundColor: 'rgba(15, 23, 42, 0.56)' },
  quickCard: { padding: space.sm, borderWidth: 1, alignItems: 'center', gap: 6 },
  quickImg: { width: 52, height: 52 },
  chip: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: radius.pill, borderWidth: 1 },
  compact: { flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.sm, borderWidth: 1 },
  progressWrap: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  progressTrack: { flex: 1, height: 7, borderRadius: 4, overflow: 'hidden' },
  cartMini: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 2, height: 38, paddingHorizontal: 10, borderRadius: radius.pill, borderWidth: 1.5 },
  donateBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 38, paddingHorizontal: 15, borderRadius: radius.pill },
  shortcut: { alignItems: 'center', gap: 6, paddingVertical: 10, paddingHorizontal: 4 },
});
