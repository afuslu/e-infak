'use client'

/**
 * Editor preview of the donor app's blocks, in CSS pixels = app points. Mirrors
 * apps/mobile/src/design/blocks.tsx: keep sizes and fallbacks the same there.
 */
import { createContext, useContext, useEffect, useState, type CSSProperties, type ReactNode } from 'react'
import { ChevronDown, ChevronRight, Heart, Phone, Play, ShoppingBag } from 'lucide-react'
import { prayerTimes } from '../../lib/prayer-times'
import { iconOf } from './icons'
import type { AppAction, AppBlock, AppDesign, PreviewData } from './types'

export function onColor(hex: string): string {
  const n = parseInt(hex.slice(1, 7), 16)
  if (Number.isNaN(n)) return '#FFFFFF'
  return (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255 > 0.62 ? '#0F172A' : '#FFFFFF'
}

const RADIUS: Record<string, number> = { none: 0, small: 8, medium: 18, large: 26 }
const SCALE: Record<string, number> = { small: 0.92, normal: 1, large: 1.14 }

/** Same five profiles as the app (apps/mobile/src/design/useAppDesign.tsx). */
function cardOf(profile: string | undefined, surface: string, text: string, line: string): CSSProperties {
  switch (profile) {
    case 'soft': return { border: `1px solid ${line}`, boxShadow: '0 4px 12px rgba(15,23,42,.1)' }
    case 'neumorphic': return { border: '1px solid rgba(255,255,255,.7)', boxShadow: '5px 5px 10px rgba(15,23,42,.2)' }
    case 'glass': return { border: '1px solid rgba(255,255,255,.45)', background: `${surface}B8` }
    case 'brutalist': return { border: `2px solid ${text}`, boxShadow: `4px 4px 0 ${text}` }
    default: return { border: `1px solid ${line}` }
  }
}
const FONTS: Record<string, string> = {
  serif: 'Georgia, serif', modern: '"Avenir Next", "Segoe UI", sans-serif', narrow: '"Avenir Next Condensed", "Arial Narrow", sans-serif',
}

export function brandOf(design: AppDesign, data: PreviewData) {
  const t = design.theme
  const primary: string = t.primary || data.site?.primary_color || '#00533C'
  const accent: string = t.accent || data.site?.accent_color || '#C8922B'
  const text: string = t.text || '#0F172A'
  const radius = RADIUS[t.radius || 'medium'] ?? 18
  const scale = SCALE[t.text_size || 'normal'] ?? 1
  return {
    primary, accent, text, radius,
    onPrimary: onColor(primary), onAccent: onColor(accent),
    bg: (t.background || '#F6F8F7') as string, surface: (t.surface || '#FFFFFF') as string,
    muted: t.text ? `${text}A6` : '#64748B', line: t.text ? `${text}1F` : '#E2E8F0',
    dark: !!t.background && onColor(t.background) === '#FFFFFF', font: FONTS[t.font_pair || ''] as string | undefined,
    card: cardOf(t.surface_style, t.surface || '#FFFFFF', text, t.text ? `${text}1F` : '#E2E8F0'),
    buttonRadius: Math.min(radius, 12), fs: (n: number) => Math.round(n * scale),
    name: (data.site?.name || '') as string,
  }
}
type Brand = ReturnType<typeof brandOf>

const Ctx = createContext<{ b: Brand; data: PreviewData; open: (a?: AppAction) => void } | null>(null)
export function PreviewProvider({ brand, data, open, children }: { brand: Brand; data: PreviewData; open: (a?: AppAction) => void; children: ReactNode }) {
  return <Ctx.Provider value={{ b: brand, data, open }}>{children}</Ctx.Provider>
}
const useP = () => useContext(Ctx)!

type P = { props: Record<string, any>; ink: string }
const listOf = (v: any): any[] => (Array.isArray(v) ? v : [])
const HeroTop = createContext(0)
/** Where a donation block leads when its own link is empty. */
const donateTo = (a?: AppAction): AppAction => (a?.type && a.target ? a : { type: 'screen', target: 'bagis-yap' })
const usable = (a?: AppAction) => !!(a?.type && a.target)
/** Same labels as the app (apps/mobile/src/api/public.ts). */
const CATEGORY: Record<string, string> = {
  kurban: 'Kurban', su: 'Su Kuyusu', gida: 'Gıda / Gazze', egitim: 'Eğitim', zekat: 'Zekat', sadaka: 'Sadaka', insaat: 'İnşaat',
  yetim: 'Yetim', acil: 'Acil Yardım', ramazan: 'Ramazan', genel: 'Genel',
}
const lira = (cents: number) => `${(cents / 100).toLocaleString('tr-TR')} ₺`
const pad: CSSProperties = { padding: '0 16px' }
const row: CSSProperties = { display: 'flex', gap: 8, overflowX: 'auto', padding: '0 16px', scrollbarWidth: 'none' }
const wrap: CSSProperties = { display: 'flex', flexWrap: 'wrap', gap: 8 }
const overlay: CSSProperties = { position: 'absolute', left: 0, right: 0, bottom: 0, padding: 12, background: 'rgba(15,23,42,0.56)' }
const clamp = (n: number): CSSProperties => ({ display: '-webkit-box', WebkitLineClamp: n, WebkitBoxOrient: 'vertical', overflow: 'hidden' })

function Title({ text, ink, right }: { text?: string; ink: string; right?: string }) {
  const { b } = useP()
  if (!text) return null
  return (
    <div style={{ display: 'flex', marginBottom: 6, color: ink, fontSize: b.fs(12) }}>
      <span style={{ flex: 1, fontWeight: 800, letterSpacing: 0.8, opacity: 0.72 }}>{text}</span>
      {right && <span style={{ fontWeight: 600 }}>{right}</span>}
    </div>
  )
}

function Button({ label, action, kind = 'primary', ink, always }: { label?: string; action?: AppAction; kind?: string; ink?: string; always?: boolean }) {
  const { b, open } = useP()
  if (!label || (!always && !usable(action))) return null
  const color = kind === 'accent' ? b.onAccent : kind === 'primary' ? b.onPrimary : ink || b.primary
  return (
    <div role="button" onClick={() => open(action)} style={{
      minHeight: 44, padding: '0 16px', display: 'flex', alignItems: 'center', justifyContent: 'center', textAlign: 'center', cursor: 'pointer',
      background: kind === 'accent' ? b.accent : kind === 'primary' ? b.primary : 'transparent', color, fontSize: b.fs(14), fontWeight: 800,
      borderRadius: b.buttonRadius, border: kind === 'outline' ? `1.5px solid ${color}` : undefined,
    }}>{label}</div>
  )
}

function Cover({ src, height, style }: { src?: string | null; height: number; style?: CSSProperties }) {
  const { b } = useP()
  return src ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt="" style={{ display: 'block', width: '100%', height, objectFit: 'cover', background: b.line, ...style }} />
  ) : (
    <div style={{ height, background: `${b.primary}22`, display: 'flex', alignItems: 'center', justifyContent: 'center', ...style }}><Heart size={24} color={b.primary} /></div>
  )
}

function Bar({ value }: { value: number }) {
  const { b } = useP()
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
      <div style={{ flex: 1, height: 7, borderRadius: 4, background: b.line, overflow: 'hidden' }}><div style={{ width: `${value}%`, height: '100%', background: b.primary }} /></div>
      <span style={{ fontSize: b.fs(12), fontWeight: 700, color: b.text }}>%{value}</span>
    </div>
  )
}

const percent = (c: any): number | null =>
  c.show_collected !== false && c.target_cents > 0 ? Math.min(100, Math.round(((c.collected_cents || 0) * 100) / c.target_cents)) : null

/** Shown in the editor only: in the app such a block stays invisible. */
function Empty({ text }: { text: string }) {
  return <div style={{ ...pad }}><div style={{ border: '1px dashed #94A3B8', borderRadius: 8, padding: 14, fontSize: 12, color: '#64748B', textAlign: 'center' }}>{text}</div></div>
}

function Hero({ props }: P) {
  const { b, data, open } = useP()
  const top = useContext(HeroTop)
  const look = props.look || 'brand'
  const image = props.image_url || (['image', 'glass', 'split'].includes(look) ? data.site?.hero?.image_url : null)
  const onImage = (look === 'image' || look === 'glass') && !!image
  const card = look === 'card' || look === 'split'
  const minimal = look === 'minimal'
  const ink = onImage ? '#FFFFFF' : card || minimal ? b.text : b.onPrimary
  const textAlign = props.align === 'center' ? 'center' : 'left'
  const btn: CSSProperties = { flex: 1, minHeight: 46, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, padding: '0 8px', borderRadius: b.buttonRadius, fontSize: b.fs(14), cursor: 'pointer', textAlign: 'center' }
  const body = (
    <div style={{ position: 'relative', display: 'flex', flexDirection: 'column', gap: 8, textAlign, padding: card ? 16 : 0 }}>
      <div style={{ color: card ? b.primary : ink === '#FFFFFF' ? '#E8D8A0' : ink, fontSize: b.fs(11), fontWeight: 800, letterSpacing: 1.2 }}>{(props.badge || b.name).toLocaleUpperCase('tr-TR')}</div>
      <div style={{ color: ink, fontSize: b.fs(23), lineHeight: `${b.fs(29)}px`, fontWeight: 800 }}>{props.title || data.site?.hero?.title || data.site?.tagline || 'Bir iyilik de sizden'}</div>
      <div style={{ color: ink, opacity: 0.88, fontSize: b.fs(13), lineHeight: `${b.fs(19)}px` }}>{props.text || data.site?.hero?.subtitle || 'Bağışlarınızı güvenle uygulama içinden ulaştırabilirsiniz.'}</div>
      <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
        {props.primary_label && usable(props.primary_action) && <div role="button" onClick={() => open(props.primary_action)} style={{ ...btn, background: b.accent, color: b.onAccent, fontWeight: 800 }}>{props.primary_action.target === 'bagis-yap' && <Heart size={18} />}{props.primary_label}</div>}
        {props.secondary_label && usable(props.secondary_action) && <div role="button" onClick={() => open(props.secondary_action)} style={{ ...btn, color: ink, background: `${ink}1F`, border: `1px solid ${ink}59`, fontWeight: 700 }}>{props.secondary_label}</div>}
      </div>
    </div>
  )
  if (card) return <div style={{ margin: 16, background: b.surface, borderRadius: b.radius, overflow: 'hidden', ...b.card }}>{image && <Cover src={image} height={look === 'split' ? 190 : 150} />}{body}</div>
  if (minimal) return <div style={{ padding: '12px 16px 8px' }}>{body}</div>
  return (
    <div style={{ position: 'relative', background: b.primary, padding: `${top || 4}px 16px ${onImage ? 40 : 24}px`, overflow: 'hidden', ...(onImage ? { minHeight: 268 + top, display: 'flex', flexDirection: 'column', justifyContent: 'flex-end' } : {}), borderRadius: `0 0 ${b.radius + 10}px ${b.radius + 10}px` }}>
      {onImage && <><Cover src={image} height={0} style={{ position: 'absolute', inset: 0, height: '100%' }} /><div style={{ position: 'absolute', inset: 0, background: `rgba(7,18,22,${look === 'glass' ? 0.38 : 0.48})` }} /></>}
      {look === 'glass' ? <div style={{ position: 'relative', background: 'rgba(255,255,255,.16)', border: '1px solid rgba(255,255,255,.28)', borderRadius: Math.max(b.radius, 18), padding: 12 }}>{body}</div> : body}
    </div>
  )
}

function BannerSlider({ props }: P) {
  const { b } = useP()
  const slides = listOf(props.items).filter((i) => i?.image_url)
  const look = props.look || 'overlay'
  const over = look !== 'plain' && look !== 'below'
  const wide = look === 'cinematic'
  if (!slides.length) return <Empty text="Slayt ekleyin ve görsel seçin." />
  return (
    <div style={wide ? { ...row, gap: 0, padding: 0 } : row}>
      {slides.map((x, i) => (
        <div key={i} style={{ position: 'relative', flex: `0 0 ${look === 'peek' ? '78%' : '100%'}`, borderRadius: wide ? 0 : b.radius, overflow: 'hidden', background: b.surface }}>
          <Cover src={x.image_url} height={props.height || (wide ? 210 : 158)} />
          {look !== 'plain' && (x.title || x.text) && (
            <div style={over ? overlay : { padding: 12 }}>
              <div style={{ color: over ? '#FFF' : b.text, fontSize: b.fs(15), fontWeight: 800 }}>{x.title}</div>
              <div style={{ color: over ? 'rgba(255,255,255,.9)' : b.muted, fontSize: b.fs(12) }}>{x.text}</div>
            </div>
          )}
        </div>
      ))}
    </div>
  )
}

function QuickCategories({ props, ink }: P) {
  const { b, data } = useP()
  if (!data.categories.length) return <Empty text="Hızlı bağış kalemi yok." />
  const grid = props.look === 'grid'
  return (
    <div>
      <div style={pad}><Title text={props.title} ink={ink} /></div>
      <div style={grid ? { ...pad, ...wrap } : row}>
        {data.categories.map((c) => (
          <div key={c.id} style={{ flex: grid ? '0 0 31.5%' : '0 0 118px', background: b.surface, ...b.card, borderRadius: Math.min(b.radius, 16), padding: 8, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6 }}>
            <div style={{ width: 52, height: 52, borderRadius: Math.min(b.radius, 14), overflow: 'hidden' }}><Cover src={c.image_url} height={52} /></div>
            <div style={{ fontSize: b.fs(12), fontWeight: 700, color: b.text, textAlign: 'center', ...clamp(2) }}>{c.title}</div>
            {c.suggested_amounts_cents?.[0] && <div style={{ fontSize: b.fs(12), fontWeight: 800, color: b.primary }}>{lira(c.suggested_amounts_cents[0])}</div>}
          </div>
        ))}
      </div>
    </div>
  )
}

function CampaignCard({ c, compact, mini }: { c: any; compact?: boolean; mini?: boolean }) {
  const { b } = useP()
  const first = c.suggested_amounts_cents?.[0] || c.reference_amounts?.TRY
  const pct = percent(c)
  const price = first ? lira(first) : 'Serbest Tutar'
  if (mini) return (
    <div style={{ background: b.surface, ...b.card, borderRadius: Math.min(b.radius, 18), overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
      <Cover src={c.cover_image_url} height={104} />
      <div style={{ flex: 1, padding: 10, display: 'flex', flexDirection: 'column', gap: 6 }}>
        <div style={{ flex: 1, fontSize: b.fs(13), fontWeight: 800, color: b.text }}><span style={clamp(2)}>{c.title}</span></div>
        {pct !== null && <Bar value={pct} />}
        <div style={{ fontSize: b.fs(14), fontWeight: 800, color: b.primary }}>{price}</div>
        <span style={{ height: 38, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6, background: b.primary, color: b.onPrimary, borderRadius: 99, fontSize: b.fs(12), fontWeight: 800 }}><Heart size={14} />Bağış Yap</span>
      </div>
    </div>
  )
  if (compact) return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: 8, background: b.surface, ...b.card, borderRadius: b.radius }}>
      <div style={{ width: 72, height: 72, flex: 'none', borderRadius: Math.min(b.radius, 14), overflow: 'hidden' }}><Cover src={c.cover_image_url} height={72} /></div>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: b.fs(14), fontWeight: 800, color: b.text, ...clamp(2) }}>{c.title}</div>
        {pct !== null && <Bar value={pct} />}
        <div style={{ fontSize: b.fs(13), fontWeight: 800, color: b.primary }}>{price}</div>
      </div>
      <ChevronRight size={18} color={b.primary} />
    </div>
  )
  return (
    <div style={{ background: b.surface, ...b.card, borderRadius: b.radius, overflow: 'hidden' }}>
      {c.cover_image_url && <Cover src={c.cover_image_url} height={175} />}
      <div style={{ padding: 12, display: 'flex', flexDirection: 'column', gap: 8 }}>
        {c.category && <span style={{ alignSelf: 'flex-start', padding: '3px 10px', borderRadius: 99, background: `${b.primary}14`, color: b.primary, fontSize: b.fs(11), fontWeight: 800 }}>{CATEGORY[c.category] || c.category}</span>}
        <div style={{ fontSize: b.fs(16), fontWeight: 800, color: b.text }}>{c.title}</div>
        {c.summary && <div style={{ fontSize: b.fs(13), color: b.muted, ...clamp(2) }}>{c.summary}</div>}
        {pct !== null && <Bar value={pct} />}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div><div style={{ fontSize: b.fs(10), color: b.muted, fontWeight: 600 }}>Önerilen Tutar</div><div style={{ fontSize: b.fs(16), fontWeight: 800, color: b.primary }}>{price}</div></div>
          <div style={{ display: 'flex', gap: 8 }}>
            <span style={{ height: 38, padding: '0 10px', display: 'flex', alignItems: 'center', border: `1.5px solid ${b.primary}`, borderRadius: 99 }}><ShoppingBag size={15} color={b.primary} /></span>
            <span style={{ height: 38, padding: '0 15px', display: 'flex', alignItems: 'center', gap: 6, background: b.primary, color: b.onPrimary, borderRadius: 99, fontSize: b.fs(13), fontWeight: 800 }}><Heart size={15} />Bağış Yap</span>
          </div>
        </div>
      </div>
    </div>
  )
}

function CampaignList({ props, ink }: P) {
  const { b, data } = useP()
  const keys: string[] = ['TÜMÜ', ...Array.from(new Set(data.campaigns.map((c) => c.category).filter(Boolean)))]
  const shown = data.campaigns.slice(0, props.limit || 100)
  return (
    <div>
      {props.show_filter !== false && keys.length > 1 && (
        <div style={{ ...row, paddingBottom: 12 }}>
          {keys.map((k, i) => <span key={k} style={{ flex: 'none', padding: '8px 14px', borderRadius: 99, fontSize: b.fs(13), fontWeight: 700, border: `1px solid ${i ? b.line : b.primary}`, background: i ? b.surface : b.primary, color: i ? b.text : b.onPrimary }}>{CATEGORY[k] || k.toLocaleUpperCase('tr-TR')}</span>)}
        </div>
      )}
      <div style={{ ...pad, display: 'flex', flexDirection: 'column', gap: 12 }}>
        <Title text={props.title} ink={ink} right={`${shown.length} kampanya`} />
        {props.look === 'grid' && shown.length ? <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>{shown.map((c) => <CampaignCard key={c.id} c={c} mini />)}</div>
          : shown.length ? shown.map((c) => <CampaignCard key={c.id} c={c} compact={props.look === 'compact'} />) : <span style={{ fontSize: 13, color: b.muted }}>Aktif kampanya yok.</span>}
      </div>
    </div>
  )
}

function CampaignCarousel({ props, ink }: P) {
  const { b, data } = useP()
  const picked = listOf(props.campaigns)
  const featured = data.campaigns.filter((c) => c.is_featured)
  const source = picked.length ? picked.map((id) => data.campaigns.find((c) => c.id === id)).filter(Boolean) : featured.length ? featured : data.campaigns
  if (!source.length) return <Empty text="Gösterilecek kampanya yok." />
  const poster = props.look === 'poster'
  return (
    <div>
      <div style={pad}><Title text={props.title} ink={ink} /></div>
      <div style={row}>
        {source.slice(0, props.limit || 8).map((c: any) => (
          <div key={c.id} style={{ position: 'relative', flex: `0 0 ${poster ? 168 : 220}px`, borderRadius: b.radius, overflow: 'hidden', background: b.surface, border: poster ? undefined : `1px solid ${b.line}` }}>
            <Cover src={c.cover_image_url} height={poster ? 232 : 124} />
            <div style={poster ? overlay : { padding: 12 }}>
              <div style={{ color: poster ? '#FFF' : b.text, fontSize: b.fs(14), fontWeight: 800, ...clamp(2) }}>{c.title}</div>
              {!poster && percent(c) !== null && <Bar value={percent(c)!} />}
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

function usePicked(id?: string) {
  const { data } = useP()
  return id ? data.campaigns.find((c) => c.id === id) : data.campaigns.find((c) => c.is_featured) || data.campaigns[0]
}

function FeaturedCampaign({ props }: P) {
  const { b } = useP()
  const c = usePicked(props.campaign)
  if (!c) return <Empty text="Kampanya bulunamadı." />
  if (props.look !== 'cover') return <div style={pad}><CampaignCard c={c} /></div>
  return (
    <div style={pad}>
      <div style={{ position: 'relative', borderRadius: b.radius, overflow: 'hidden' }}>
        <Cover src={c.cover_image_url} height={300} />
        <div style={{ ...overlay, padding: 16, display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={{ color: '#FFF', fontSize: b.fs(20), fontWeight: 800 }}>{c.title}</div>
          {c.summary && <div style={{ color: 'rgba(255,255,255,.9)', fontSize: b.fs(13), ...clamp(2) }}>{c.summary}</div>}
          <Button label={props.button_label || 'Bağış Yap'} kind="accent" always />
        </div>
      </div>
    </div>
  )
}

function Progress({ props }: P) {
  const { b } = useP()
  const c = usePicked(props.campaign)
  const pct = c ? percent(c) : null
  if (!c || pct === null) return <Empty text="Hedefi olan bir kampanya seçin." />
  return (
    <div style={pad}>
      <div style={{ background: b.surface, ...b.card, borderRadius: b.radius, padding: 16, display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div style={{ fontSize: b.fs(15), fontWeight: 800, color: b.text }}>{props.title || c.title}</div>
        <Bar value={pct} />
        <div style={{ fontSize: b.fs(12), color: b.muted }}>{lira(c.collected_cents || 0)} / {lira(c.target_cents)}</div>
      </div>
    </div>
  )
}

function Stories({ props, ink }: P) {
  const { b, open } = useP()
  const items = listOf(props.items).filter((i) => i?.label)
  if (!items.length) return <Empty text="Hikaye halkaları ekleyin." />
  return (
    <div>
      <div style={pad}><Title text={props.title} ink={ink} /></div>
      <div style={{ display: 'flex', gap: 10, overflowX: 'auto', padding: '4px 16px' }}>
        {items.map((item, i) => {
          const uri = item.image_url || ''
          return (
            <div key={i} role="button" onClick={() => open(item.action)} style={{ width: 68, flexShrink: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4, cursor: usable(item.action) ? 'pointer' : 'default' }}>
              <div style={{ position: 'relative', width: 62, height: 62, borderRadius: 99, padding: 2.5, border: `2.5px solid ${i % 2 === 0 ? b.primary : b.accent}`, background: b.surface }}>
                {uri ? <img src={uri} alt={item.label} style={{ width: '100%', height: '100%', borderRadius: 99, objectFit: 'cover' }} /> : <div style={{ width: '100%', height: '100%', borderRadius: 99, background: `${b.primary}18` }} />}
                {item.badge && <span style={{ position: 'absolute', bottom: -3, left: '50%', transform: 'translateX(-50%)', background: b.accent, color: b.onAccent, fontSize: 9, fontWeight: 800, padding: '1px 5px', borderRadius: 99, whiteSpace: 'nowrap' }}>{item.badge}</span>}
              </div>
              <span style={{ fontSize: b.fs(11), fontWeight: 700, color: ink, textAlign: 'center', maxWidth: 68, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{item.label}</span>
            </div>
          )
        })}
      </div>
    </div>
  )
}

function QuickDonate({ props }: P) {
  const { b, data } = useP()
  const c = props.campaign ? data.campaigns.find((x) => x.id === props.campaign) : undefined
  const amounts = listOf(props.amounts).map((a) => Number(a?.amount)).filter((n) => n > 0)
  const choices = amounts.length ? amounts : [100, 250, 500]
  const floating = props.look === 'floating'
  return (
    <div style={{ ...pad, ...(floating ? { marginTop: -28, position: 'relative', zIndex: 10 } : {}) }}>
      <div style={{ background: b.surface, ...b.card, borderRadius: Math.max(b.radius, 18), padding: 16, display: 'flex', flexDirection: 'column', gap: 12, ...(floating ? { boxShadow: '0 10px 26px rgba(15,23,42,0.14)' } : {}) }}>
        {props.title && <div style={{ fontSize: b.fs(17), fontWeight: 800, color: b.text }}>{props.title}</div>}
        {props.text && <div style={{ fontSize: b.fs(13), color: b.muted }}>{props.text}</div>}
        {c && <div style={{ fontSize: b.fs(12), fontWeight: 700, color: b.primary }}>{c.title}</div>}
        <div style={wrap}>{choices.map((n, i) => <span key={i} style={{ padding: '8px 14px', borderRadius: 99, fontSize: b.fs(14), fontWeight: 800, border: `1px solid ${i ? b.line : b.primary}`, background: i ? b.surface : b.primary, color: i ? b.text : b.onPrimary }}>{n} ₺</span>)}</div>
        <div style={{ border: `1px solid ${b.line}`, borderRadius: b.buttonRadius, padding: 12, fontSize: b.fs(16), color: b.text }}>{choices[0]}</div>
        <Button label={c ? props.button_label || 'Sepete Ekle' : 'Bağış Kalemini Seç'} always />
      </div>
    </div>
  )
}

function Shortcuts({ props, ink }: P) {
  const { b, open } = useP()
  const columns = Math.min(4, Math.max(2, props.columns || 4))
  const look = props.look || 'tile'
  const items = listOf(props.items).filter((i) => usable(i?.action))
  if (!items.length) return <Empty text="Kısayol ekleyin ve ne açacağını seçin." />
  return (
    <div style={pad}>
      <Title text={props.title} ink={ink} />
      <div style={{ display: 'grid', gridTemplateColumns: `repeat(${columns}, 1fr)`, gap: 8 }}>
        {items.map((item, i) => {
          const Icon = iconOf(item.icon)
          const circle = look === 'circle'
          return (
            <div key={i} role="button" onClick={() => open(item.action)} style={{ cursor: 'pointer', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6, padding: '10px 4px', ...(circle ? {} : { background: look === 'outline' ? 'transparent' : b.surface, borderRadius: Math.min(b.radius, 16), border: look === 'outline' ? `1.5px solid ${b.primary}` : `1px solid ${b.line}` }) }}>
              <span style={{ width: 46, height: 46, borderRadius: circle ? 23 : Math.min(b.radius, 12), background: circle ? b.primary : `${b.primary}14`, display: 'flex', alignItems: 'center', justifyContent: 'center' }}><Icon size={21} color={circle ? b.onPrimary : b.primary} /></span>
              <span style={{ fontSize: b.fs(11), fontWeight: 700, textAlign: 'center', color: circle || look === 'outline' ? ink : b.text }}>{item.label}</span>
            </div>
          )
        })}
      </div>
    </div>
  )
}

function ToolCards({ props }: P) {
  const { b, open } = useP()
  const items = listOf(props.items).filter((i) => usable(i?.action))
  if (!items.length) return <Empty text="Kart ekleyin ve ne açacağını seçin." />
  return (
    <div style={{ ...pad, ...wrap }}>
      {items.map((item, i) => {
        const Icon = iconOf(item.icon)
        const color = item.color === 'accent' ? b.accent : b.primary
        return (
          <div key={i} role="button" onClick={() => open(item.action)} style={{ cursor: 'pointer', flex: '1 1 45%', background: b.surface, border: `1px solid ${color}44`, borderRadius: Math.min(b.radius, 16), padding: 12, display: 'flex', flexDirection: 'column', gap: 6 }}>
            <span style={{ width: 38, height: 38, borderRadius: Math.min(b.radius, 12), background: `${color}1C`, display: 'flex', alignItems: 'center', justifyContent: 'center' }}><Icon size={20} color={color} /></span>
            <span style={{ fontSize: b.fs(14), fontWeight: 800, color: b.text }}>{item.title}</span>
            {item.text && <span style={{ fontSize: b.fs(12), color: b.muted }}>{item.text}</span>}
            <ChevronRight size={16} color={color} style={{ alignSelf: 'flex-end' }} />
          </div>
        )
      })}
    </div>
  )
}

function Buttons({ props, ink }: P) {
  const items = listOf(props.items).filter((i) => i?.label && usable(i.action))
  if (!items.length) return <Empty text="Düğme ekleyin ve ne açacağını seçin." />
  return <div style={{ ...pad, display: 'flex', flexDirection: 'column', gap: 8 }}>{items.map((i, n) => <Button key={n} label={i.label} action={i.action} kind={i.style || 'primary'} ink={ink} />)}</div>
}

function CtaBand({ props }: P) {
  const { b } = useP()
  if (!props.title && !props.text && !props.button_label) return <Empty text="Başlık, metin veya düğme yazın." />
  return (
    <div style={pad}>
      <div style={{ background: b.primary, color: b.onPrimary, borderRadius: b.radius, padding: 24, display: 'flex', flexDirection: 'column', gap: 12, alignItems: 'center', textAlign: 'center' }}>
        {props.title && <div style={{ fontSize: b.fs(20), fontWeight: 800 }}>{props.title}</div>}
        {props.text && <div style={{ fontSize: b.fs(14), opacity: 0.9 }}>{props.text}</div>}
        <Button label={props.button_label} action={props.action} kind="accent" />
      </div>
    </div>
  )
}

function Heading({ props, ink }: P) {
  const { b } = useP()
  if (!props.title && !props.text) return <Empty text="Başlık yazın." />
  return (
    <div style={{ ...pad, textAlign: props.align === 'center' ? 'center' : 'left', color: ink }}>
      {props.title && <div style={{ fontSize: b.fs(20), fontWeight: 800 }}>{props.title}</div>}
      {props.text && <div style={{ fontSize: b.fs(14), opacity: 0.75 }}>{props.text}</div>}
    </div>
  )
}

function inline(text: string, color: string): ReactNode[] {
  return text.split(/(\*\*[^*]+\*\*|\*[^*]+\*|\[[^\]]+\]\([^)\s]+\))/g).filter(Boolean).map((part, i) => {
    const href = /^\[([^\]]+)\]\(([^)\s]+)\)$/.exec(part)
    if (href) return <span key={i} style={{ color, textDecoration: 'underline' }}>{href[1]}</span>
    if (/^\*\*.+\*\*$/.test(part)) return <b key={i}>{part.slice(2, -2)}</b>
    if (/^\*.+\*$/.test(part)) return <i key={i}>{part.slice(1, -1)}</i>
    return part
  })
}

function RichText({ props, ink }: P) {
  const { b } = useP()
  const lines = String(props.text || '').split('\n').filter((l) => l.trim())
  if (!lines.length) return <Empty text="Metin yazın." />
  return (
    <div style={{ ...pad, display: 'flex', flexDirection: 'column', gap: 8, color: ink, textAlign: props.align === 'center' ? 'center' : 'left' }}>
      {lines.map((line, i) => {
        const head = /^#{2,3}\s+(.*)/.exec(line)
        const item = /^[-*]\s+(.*)/.exec(line)
        return <div key={i} style={{ fontSize: b.fs(head ? 17 : 15), lineHeight: `${b.fs(head ? 24 : 22)}px`, fontWeight: head ? 800 : 400, paddingLeft: item ? 12 : 0 }}>{item ? '•  ' : ''}{inline(head ? head[1] : item ? item[1] : line, b.primary)}</div>
      })}
    </div>
  )
}

function Faq({ props, ink }: P) {
  const { b } = useP()
  const [open, setOpen] = useState<number | null>(null)
  if (!listOf(props.items).length) return <Empty text="Soru ekleyin." />
  return (
    <div style={{ ...pad, display: 'flex', flexDirection: 'column', gap: 8 }}>
      <Title text={props.title} ink={ink} />
      {listOf(props.items).map((item, i) => (
        <div key={i} onClick={() => setOpen(open === i ? null : i)} style={{ background: b.surface, ...b.card, borderRadius: b.buttonRadius, padding: 12, cursor: 'pointer' }}>
          <div style={{ display: 'flex', gap: 8, fontSize: b.fs(14), fontWeight: 700, color: b.text }}><span style={{ flex: 1 }}>{item.question}</span><ChevronDown size={18} color={b.primary} style={{ transform: open === i ? 'rotate(180deg)' : undefined }} /></div>
          {open === i && <div style={{ marginTop: 8, fontSize: b.fs(14), color: b.muted, lineHeight: `${b.fs(21)}px` }}>{item.answer}</div>}
        </div>
      ))}
    </div>
  )
}

function Stats({ props, ink }: P) {
  const { b } = useP()
  const band = props.look === 'band'
  const items = listOf(props.items)
  if (!items.length) return <Empty text="Rakam ekleyin." />
  return (
    <div style={pad}>
      <Title text={props.title} ink={ink} />
      <div style={{ ...wrap, ...(band ? { background: b.primary, borderRadius: b.radius, padding: 12 } : {}) }}>
        {items.map((item, i) => (
          <div key={i} style={{ flex: '1 1 28%', textAlign: 'center', padding: 12, ...(band ? {} : { background: b.surface, ...b.card, borderRadius: Math.min(b.radius, 16) }) }}>
            <div style={{ fontSize: b.fs(20), fontWeight: 900, color: band ? b.onPrimary : b.primary }}>{item.value}</div>
            <div style={{ fontSize: b.fs(11), color: band ? b.onPrimary : b.muted }}>{item.label}</div>
          </div>
        ))}
      </div>
    </div>
  )
}

function ContactCard({ props }: P) {
  const { b, data } = useP()
  const phone = data.site?.contact?.phone
  return (
    <div style={pad}>
      <div style={{ background: b.surface, ...b.card, borderRadius: b.radius, padding: 16, display: 'flex', flexDirection: 'column', gap: 8 }}>
        <div style={{ fontSize: b.fs(15), fontWeight: 800, color: b.text }}>{props.title || b.name}</div>
        {phone && <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: b.primary, fontSize: b.fs(15), fontWeight: 700 }}><Phone size={16} />{phone}</div>}
        {props.show_buttons !== false && (
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginTop: 6 }}>
            <Button label="Makbuz Doğrula" kind="outline" always /><Button label="Hakkımızda & İletişim" kind="outline" ink={b.text} always />
          </div>
        )}
      </div>
    </div>
  )
}

function NewsList({ props, ink }: P) {
  const { b, data } = useP()
  const posts = data.news.filter((n) => !props.kind || n.kind === props.kind).slice(0, props.limit || 5)
  if (!posts.length) return <Empty text="Yayında haber yok." />
  const look = props.look || 'list'
  const list = look === 'list'
  return (
    <div>
      <div style={pad}><Title text={props.title} ink={ink} /></div>
      <div style={look === 'carousel' ? row : { ...pad, display: 'flex', flexDirection: 'column', gap: 12 }}>
        {posts.map((p) => (
          <div key={p.id} style={{ background: b.surface, ...b.card, borderRadius: b.radius, overflow: 'hidden', ...(list ? { display: 'flex', alignItems: 'center', gap: 12, padding: 8 } : {}), ...(look === 'carousel' ? { flex: '0 0 240px' } : {}) }}>
            {list ? <div style={{ width: 72, flex: 'none', borderRadius: Math.min(b.radius, 14), overflow: 'hidden' }}><Cover src={p.image_url} height={72} /></div> : <Cover src={p.image_url} height={140} />}
            <div style={{ flex: 1, minWidth: 0, padding: list ? 0 : 12 }}>
              <div style={{ fontSize: b.fs(14), fontWeight: 800, color: b.text, ...clamp(2) }}>{p.title}</div>
              {p.summary && <div style={{ fontSize: b.fs(12), color: b.muted, ...clamp(2) }}>{p.summary}</div>}
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

function ImageBlock({ props }: P) {
  const { b, open } = useP()
  if (!props.image_url) return <Empty text="Görsel seçin." />
  return (
    <div style={pad} onClick={() => usable(props.action) && open(props.action)}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={props.image_url} alt={props.alt || ''} style={{ width: '100%', aspectRatio: String(props.ratio || '16-9').replace('-', '/'), objectFit: 'cover', borderRadius: b.radius, background: b.line }} />
    </div>
  )
}

function Gallery({ props, ink }: P) {
  const { b } = useP()
  const items = listOf(props.items).filter((i) => i?.image_url)
  if (!items.length) return <Empty text="Görsel ekleyin." />
  const grid = (props.look || 'grid') === 'grid'
  return (
    <div>
      <div style={pad}><Title text={props.title} ink={ink} /></div>
      <div style={grid ? { ...pad, ...wrap } : row}>
        {items.map((item, i) => <div key={i} style={{ flex: grid ? '1 1 48%' : '0 0 220px', borderRadius: Math.min(b.radius, 16), overflow: 'hidden' }}><Cover src={item.image_url} height={140} /></div>)}
      </div>
    </div>
  )
}

function VideoBlock({ props, ink }: P) {
  const { b } = useP()
  const v = props.video
  if (!v) return <Empty text="Video adresi girin." />
  return (
    <div style={pad}>
      <Title text={props.title} ink={ink} />
      <div style={{ position: 'relative', borderRadius: b.radius, overflow: 'hidden' }}>
        <Cover src={props.image_url || (v.provider === 'youtube' ? `https://i.ytimg.com/vi/${v.id}/hqdefault.jpg` : null)} height={196} />
        <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <span style={{ width: 60, height: 60, borderRadius: 30, background: b.accent, display: 'flex', alignItems: 'center', justifyContent: 'center' }}><Play size={26} color={b.onAccent} /></span>
        </div>
      </div>
    </div>
  )
}

function Countdown({ props, ink }: P) {
  const { b } = useP()
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t) }, [])
  const end = props.ends_at ? new Date(props.ends_at).getTime() : NaN
  if (Number.isNaN(end)) return <Empty text="Bitiş tarihi seçin." />
  const left = Math.max(0, Math.floor((end - now) / 1000))
  const parts: [string, number][] = [['Gün', Math.floor(left / 86400)], ['Saat', Math.floor(left / 3600) % 24], ['Dakika', Math.floor(left / 60) % 60], ['Saniye', left % 60]]
  return (
    <div style={{ ...pad, color: ink, textAlign: 'center' }}>
      {props.title && <div style={{ fontSize: b.fs(16), fontWeight: 800, marginBottom: 8 }}>{props.title}</div>}
      {!left ? <div style={{ fontSize: b.fs(18), fontWeight: 800 }}>{props.done_text}</div> : (
        <div style={{ display: 'flex', gap: 8 }}>{parts.map(([label, value]) => <div key={label} style={{ flex: 1, background: b.primary, color: b.onPrimary, borderRadius: b.buttonRadius, padding: '10px 0' }}><div style={{ fontSize: b.fs(20), fontWeight: 900 }}>{value}</div><div style={{ fontSize: b.fs(11) }}>{label}</div></div>)}</div>
      )}
    </div>
  )
}

const Spacer = ({ props }: P) => <div style={{ height: props.size || 24 }} />
const Divider = ({ ink }: P) => <div style={pad}><div style={{ height: 1, background: ink, opacity: 0.15 }} /></div>

function AnnouncementBar({ props }: P) {
  const { b, open } = useP()
  if (!props.text) return <Empty text="Duyuru metni girin." />
  const st = props.style || 'accent'
  const bg = st === 'primary' ? b.primary : st === 'dark' ? '#0F172A' : st === 'soft' ? `${b.primary}14` : b.accent
  const fg = st === 'soft' ? b.primary : '#FFFFFF'
  return (
    <div style={pad}>
      <div role="button" onClick={() => open(props.action)} style={{ background: bg, color: fg, borderRadius: Math.min(b.radius, 14), padding: '10px 12px', display: 'flex', alignItems: 'center', gap: 8, cursor: usable(props.action) ? 'pointer' : 'default' }}>
        {props.badge && <span style={{ background: st === 'soft' ? b.primary : 'rgba(255,255,255,0.22)', color: '#FFFFFF', fontSize: 10, fontWeight: 800, padding: '2px 7px', borderRadius: 99 }}>{props.badge}</span>}
        <span style={{ fontSize: b.fs(12), fontWeight: 700, flex: 1 }}>{props.text}</span>
        {usable(props.action) && <ChevronRight size={15} />}
      </div>
    </div>
  )
}

function BentoGrid({ props, ink }: P) {
  const { b, open } = useP()
  const items = listOf(props.items).filter((i) => i?.title)
  if (!items.length) return <Empty text="Bento kutuları ekleyin." />
  const [first, ...rest] = items
  const box = (item: any, tall: boolean, key: number) => {
    const uri = item.image_url || ''
    return (
      <div key={key} role="button" onClick={() => open(item.action)} style={{ position: 'relative', height: tall ? 170 : 110, borderRadius: Math.max(b.radius, 16), overflow: 'hidden', background: b.primary, display: 'flex', flexDirection: 'column', justifyContent: 'flex-end', padding: 12, color: '#FFFFFF', cursor: usable(item.action) ? 'pointer' : 'default' }}>
        {uri && <img src={uri} alt={item.title} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover' }} />}
        <div style={{ position: 'absolute', inset: 0, background: uri ? 'rgba(7,18,22,0.48)' : 'transparent' }} />
        <div style={{ position: 'relative', zIndex: 1 }}>
          {item.badge && <span style={{ display: 'inline-block', background: b.accent, color: b.onAccent, fontSize: 10, fontWeight: 800, padding: '2px 7px', borderRadius: 99, marginBottom: 4 }}>{item.badge}</span>}
          <div style={{ fontSize: b.fs(tall ? 16 : 13), fontWeight: 800 }}>{item.title}</div>
          {item.subtitle && <div style={{ fontSize: b.fs(11), opacity: 0.85 }}>{item.subtitle}</div>}
        </div>
      </div>
    )
  }
  return (
    <div style={{ ...pad, display: 'flex', flexDirection: 'column', gap: 8 }}>
      <Title text={props.title} ink={ink} />
      {box(first, true, 0)}
      {rest.length > 0 && <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>{rest.slice(0, 4).map((it, idx) => box(it, false, idx + 1))}</div>}
    </div>
  )
}

function LiveFeed({ props, ink }: P) {
  const { b } = useP()
  const items = listOf(props.items).filter((i) => i?.donor && i?.campaign)
  if (!items.length) return <Empty text="Bağış akışı öğeleri ekleyin." />
  return (
    <div>
      <div style={pad}><Title text={props.title} ink={ink} /></div>
      <div style={row}>
        {items.map((item, i) => (
          <div key={i} style={{ width: 210, flexShrink: 0, background: b.surface, ...b.card, borderRadius: Math.min(b.radius, 16), padding: 12 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: b.fs(12), fontWeight: 800, color: b.text }}><span>{item.donor}</span><span style={{ fontSize: 10, color: b.muted, fontWeight: 500 }}>{item.ago}</span></div>
            <div style={{ fontSize: b.fs(11), color: b.muted, marginTop: 2 }}>{item.campaign}</div>
            <div style={{ fontSize: b.fs(13), fontWeight: 800, color: b.primary, marginTop: 4 }}>{Number(item.amount || 0).toLocaleString('tr-TR')} ₺</div>
          </div>
        ))}
      </div>
    </div>
  )
}

function TrustBadges({ props, ink }: P) {
  const { b } = useP()
  const items = listOf(props.items).filter((i) => i?.label)
  if (!items.length) return <Empty text="Güvence rozetleri ekleyin." />
  return (
    <div style={pad}>
      <Title text={props.title} ink={ink} />
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
        {items.map((item, i) => {
          const Icon = iconOf(item.icon || 'file-check')
          return (
            <div key={i} style={{ background: b.surface, ...b.card, borderRadius: Math.min(b.radius, 14), padding: 10, display: 'flex', alignItems: 'center', gap: 8 }}>
              <span style={{ width: 32, height: 32, borderRadius: 10, background: `${b.primary}14`, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}><Icon size={16} color={b.primary} /></span>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: b.fs(12), fontWeight: 800, color: b.text }}>{item.label}</div>
                {item.text && <div style={{ fontSize: b.fs(10), color: b.muted }}>{item.text}</div>}
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}

function ImpactCalculator({ props }: P) {
  const { b } = useP()
  const unit = Math.max(10, Number(props.unit_amount || 250))
  return (
    <div style={pad}>
      <div style={{ background: b.surface, ...b.card, borderRadius: Math.max(b.radius, 18), padding: 16, display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div style={{ fontSize: b.fs(13), fontWeight: 800, color: b.text }}>{props.title || 'BAĞIŞINIZIN ETKİSİ'}</div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4,1fr)', gap: 6 }}>
          {[1, 2, 4, 8].map((m, i) => <span key={m} style={{ textAlign: 'center', padding: '7px 4px', borderRadius: 99, fontSize: b.fs(11), fontWeight: 800, background: i === 1 ? b.primary : b.surface, color: i === 1 ? b.onPrimary : b.text, border: `1px solid ${i === 1 ? b.primary : b.line}` }}>{(unit * m).toLocaleString('tr-TR')} ₺</span>)}
        </div>
        <div style={{ background: `${b.primary}10`, borderRadius: 12, padding: 10, fontSize: b.fs(13), fontWeight: 800, color: b.primary }}>{(unit * 2).toLocaleString('tr-TR')} ₺ → 2 × {props.unit_label || 'ihtiyaç sahibine destek'}</div>
        <Button label={props.button_label || 'Bu Tutarı Bağışla'} action={donateTo(props.action)} always />
      </div>
    </div>
  )
}

function MonthlyPledge({ props }: P) {
  const { b, open } = useP()
  return (
    <div style={pad}>
      <div style={{ background: b.primary, color: b.onPrimary, borderRadius: Math.max(b.radius, 18), padding: 16, display: 'flex', flexDirection: 'column', gap: 8 }}>
        {props.badge && <span style={{ alignSelf: 'flex-start', background: 'rgba(255,255,255,0.2)', padding: '2px 8px', borderRadius: 99, fontSize: 10, fontWeight: 800 }}>{props.badge}</span>}
        <div style={{ fontSize: b.fs(17), fontWeight: 800 }}>{props.title || 'Aylık Düzenli Destek'}</div>
        {props.text && <div style={{ fontSize: b.fs(12), opacity: 0.9 }}>{props.text}</div>}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 4 }}>
          <span style={{ fontSize: b.fs(18), fontWeight: 900 }}>{Number(props.amount || 750).toLocaleString('tr-TR')} ₺/ay</span>
          <button type="button" onClick={() => open(donateTo(props.action))} style={{ background: b.accent, color: b.onAccent, border: 0, borderRadius: b.buttonRadius, padding: '8px 14px', fontSize: b.fs(12), fontWeight: 800, cursor: 'pointer' }}>{props.button_label || 'Destek Başlat'}</button>
        </div>
      </div>
    </div>
  )
}

function PrayerTimes({ props }: P) {
  const { b } = useP()
  const city = props.city || 'İstanbul'
  const slots = prayerTimes(city)
  if (!slots) return <Empty text={`“${city}” bulunamadı. Türkiye'den bir il adı yazın.`} />
  return (
    <div style={pad}>
      <div style={{ background: b.surface, ...b.card, borderRadius: Math.max(b.radius, 16), padding: 12 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: b.fs(11), fontWeight: 800, marginBottom: 8 }}><span style={{ color: b.primary }}>NAMAZ VAKİTLERİ</span><span style={{ color: b.muted }}>{city}</span></div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(6,1fr)', gap: 4, textAlign: 'center' }}>
          {slots.map(([n, t]) => <div key={n} style={{ background: `${b.primary}0C`, borderRadius: 8, padding: '5px 2px' }}><div style={{ fontSize: 9, color: b.muted, fontWeight: 700 }}>{n}</div><div style={{ fontSize: b.fs(11), fontWeight: 800, color: b.text }}>{t}</div></div>)}
        </div>
      </div>
    </div>
  )
}

function KurbanPicker({ props, ink }: P) {
  const { b, data, open } = useP()
  // Prices come from the campaigns, as in the app; with nothing linked, the published kurban campaigns are listed.
  const linked = listOf(props.items).flatMap((item) => {
    const c = item?.label && item.action?.type === 'campaign' ? data.campaigns.find((x) => x.slug === item.action.target) : null
    return c ? [{ c, label: item.label, sub: item.sub, badge: item.badge }] : []
  })
  const rows = linked.length ? linked : data.campaigns
    .filter((c) => [c.category, c.campaign_type].some((v) => (v || '').toLowerCase() === 'kurban')).slice(0, 6)
    .map((c) => ({ c, label: c.title, sub: c.country, badge: '' }))
  if (!rows.length) return <Empty text="Seçenekleri kampanyalara bağlayın veya kurban kampanyası yayınlayın." />
  return (
    <div style={{ ...pad, display: 'flex', flexDirection: 'column', gap: 8 }}>
      <Title text={props.title} ink={ink} />
      {rows.map(({ c, label, sub, badge }) => {
        const cents = c.reference_amounts?.TRY || c.suggested_amounts_cents?.[0]
        return (
          <div key={c.id} role="button" onClick={() => open({ type: 'campaign', target: c.slug })} style={{ background: b.surface, border: `1px solid ${badge ? b.primary : b.line}`, borderRadius: Math.min(b.radius, 16), padding: 12, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, cursor: 'pointer' }}>
            <div>
              <div style={{ fontSize: b.fs(13), fontWeight: 800, color: b.text }}>{label} {badge && <span style={{ background: b.accent, color: b.onAccent, fontSize: 9, padding: '1px 6px', borderRadius: 99 }}>{badge}</span>}</div>
              {sub && <div style={{ fontSize: b.fs(11), color: b.muted }}>{sub}</div>}
            </div>
            <span style={{ background: b.primary, color: b.onPrimary, borderRadius: b.buttonRadius, padding: '7px 10px', fontSize: b.fs(12), fontWeight: 800, flexShrink: 0 }}>{cents ? lira(cents) : 'İncele'}</span>
          </div>
        )
      })}
    </div>
  )
}

function BeforeAfter({ props, ink }: P) {
  const { b } = useP()
  const uri = props.after_image || props.before_image || ''
  return (
    <div style={pad}>
      <Title text={props.title} ink={ink} />
      <div style={{ background: b.surface, ...b.card, borderRadius: Math.max(b.radius, 16), overflow: 'hidden' }}>
        {uri ? <img src={uri} alt="" style={{ width: '100%', height: 150, objectFit: 'cover' }} /> : <div style={{ height: 110, background: `${b.primary}12`, display: 'flex', alignItems: 'center', justifyContent: 'center' }}><Heart size={24} color={b.primary} /></div>}
        <div style={{ padding: 10 }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6, textAlign: 'center', fontSize: b.fs(11), fontWeight: 800 }}>
            <span style={{ padding: 6, borderRadius: 99, background: `${b.primary}12`, color: b.primary }}>{props.before_label || 'Öncesi'}</span>
            <span style={{ padding: 6, borderRadius: 99, background: b.primary, color: b.onPrimary }}>{props.after_label || 'Sonrası'}</span>
          </div>
          {props.caption && <div style={{ fontSize: b.fs(11), color: b.muted, marginTop: 6 }}>{props.caption}</div>}
        </div>
      </div>
    </div>
  )
}

function Testimonials({ props, ink }: P) {
  const { b } = useP()
  const items = listOf(props.items).filter((i) => i?.quote)
  if (!items.length) return <Empty text="Sahadan notlar ekleyin." />
  return (
    <div>
      <div style={pad}><Title text={props.title} ink={ink} /></div>
      <div style={row}>
        {items.map((item, i) => (
          <div key={i} style={{ width: 240, flexShrink: 0, background: b.surface, ...b.card, borderRadius: Math.max(b.radius, 16), padding: 12 }}>
            <div style={{ fontSize: b.fs(12), fontStyle: 'italic', color: b.text }}>“{item.quote}”</div>
            <div style={{ fontSize: b.fs(11), fontWeight: 800, color: b.primary, marginTop: 8 }}>{item.author}</div>
            {item.role && <div style={{ fontSize: b.fs(10), color: b.muted }}>{item.role}</div>}
          </div>
        ))}
      </div>
    </div>
  )
}

function ImpactMap({ props, ink }: P) {
  const { b } = useP()
  const regions = listOf(props.regions).filter((r) => r?.name)
  if (!regions.length) return <Empty text="Faaliyet bölgeleri ekleyin." />
  return (
    <div style={pad}>
      <Title text={props.title} ink={ink} />
      {props.subtitle && <div style={{ fontSize: b.fs(11), color: b.muted, marginBottom: 6 }}>{props.subtitle}</div>}
      <div style={wrap}>
        {regions.map((r, i) => <span key={i} style={{ background: b.surface, ...b.card, borderRadius: 99, padding: '6px 11px', fontSize: b.fs(11), fontWeight: 800, color: b.text }}>{r.name}{r.count ? ` · ${r.count}` : ''}</span>)}
      </div>
    </div>
  )
}

function QuickForm({ props }: P) {
  const { b } = useP()
  return (
    <div style={pad}>
      <div style={{ background: b.surface, ...b.card, borderRadius: Math.max(b.radius, 18), padding: 14, display: 'flex', flexDirection: 'column', gap: 8 }}>
        <div style={{ fontSize: b.fs(15), fontWeight: 800, color: b.text }}>{props.title || 'Gönüllümüz Olun'}</div>
        {props.text && <div style={{ fontSize: b.fs(11), color: b.muted }}>{props.text}</div>}
        <div style={{ border: `1px solid ${b.line}`, borderRadius: b.buttonRadius, padding: 9, fontSize: b.fs(12), color: b.muted }}>Ad Soyad</div>
        <div style={{ border: `1px solid ${b.line}`, borderRadius: b.buttonRadius, padding: 9, fontSize: b.fs(12), color: b.muted }}>Telefon (05XX ...)</div>
        <div style={{ display: 'flex', gap: 8, fontSize: b.fs(11), color: b.muted }}><span style={{ width: 18, height: 18, flex: 'none', borderRadius: 5, border: `1.5px solid ${b.muted}` }} />Kişisel verilerimin işlenmesine ilişkin KVKK aydınlatma metnini okudum.</div>
        <Button label={props.button_label || 'Başvuruyu Gönder'} always />
      </div>
    </div>
  )
}

function CoverflowSlider({ props, ink }: P) {
  const { b, open } = useP()
  const items = listOf(props.items).filter((i) => i?.title)
  if (!items.length) return <Empty text="3D kapak kartları ekleyin." />
  return (
    <div>
      <div style={pad}><Title text={props.title} ink={ink} /></div>
      <div style={row}>
        {items.map((it, i) => (
          <div key={i} role="button" onClick={() => usable(it.action) && open(it.action)} style={{ position: 'relative', width: 200, height: 230, flexShrink: 0, borderRadius: Math.max(b.radius, 18), overflow: 'hidden', background: b.primary, color: '#fff', display: 'flex', flexDirection: 'column', justifyContent: 'flex-end', padding: 12 }}>
            {it.image_url && <img src={it.image_url} alt="" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover' }} />}
            <div style={{ position: 'absolute', inset: 0, background: 'rgba(7,18,22,0.45)' }} />
            <div style={{ position: 'relative', zIndex: 1 }}>
              {it.badge && <span style={{ display: 'inline-block', background: b.accent, color: b.onAccent, fontSize: 10, fontWeight: 800, padding: '2px 7px', borderRadius: 99, marginBottom: 4 }}>{it.badge}</span>}
              <div style={{ fontSize: b.fs(15), fontWeight: 800 }}>{it.title}</div>
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

function SwipeDeck({ props, ink }: P) {
  const { b } = useP()
  const items = listOf(props.items).filter((i) => i?.title)
  if (!items.length) return <Empty text="Kart destesi öğeleri ekleyin." />
  const cur = items[0]
  return (
    <div style={pad}>
      <Title text={props.title} ink={ink} right={`1/${items.length}`} />
      <div style={{ background: b.surface, ...b.card, borderRadius: Math.max(b.radius, 18), overflow: 'hidden' }}>
        {cur.image_url ? <img src={cur.image_url} alt="" style={{ width: '100%', height: 150, objectFit: 'cover' }} /> : <div style={{ height: 100, background: `${b.primary}18` }} />}
        <div style={{ padding: 12 }}>
          <div style={{ fontSize: b.fs(15), fontWeight: 800, color: b.text }}>{cur.title}</div>
          {cur.text && <div style={{ fontSize: b.fs(12), color: b.muted, marginTop: 4 }}>{cur.text}</div>}
        </div>
      </div>
    </div>
  )
}

function Marquee({ props }: P) {
  const { b } = useP()
  const items = listOf(props.items).filter((i) => i?.text)
  if (!items.length) return <Empty text="Kayan şerit öğeleri ekleyin." />
  const st = props.style || 'soft'
  const bg = st === 'primary' ? b.primary : st === 'dark' ? '#0F172A' : `${b.primary}12`
  const fg = st === 'soft' ? b.primary : '#FFFFFF'
  return (
    <div style={{ ...row, background: bg, padding: '8px 16px' }}>
      {items.map((it, i) => <span key={i} style={{ padding: '4px 10px', borderRadius: 99, background: st === 'soft' ? '#fff' : 'rgba(255,255,255,0.16)', color: fg, fontSize: b.fs(11), fontWeight: 800, whiteSpace: 'nowrap' }}>{it.text}</span>)}
    </div>
  )
}

function ReelsFeed({ props, ink }: P) {
  const { b, open } = useP()
  const items = listOf(props.items).filter((i) => i?.title)
  if (!items.length) return <Empty text="Kısa videolar ekleyin." />
  return (
    <div>
      <div style={pad}><Title text={props.title} ink={ink} /></div>
      <div style={row}>
        {items.map((it, i) => (
          <div key={i} role="button" onClick={() => usable(it.action) && open(it.action)} style={{ position: 'relative', width: 132, height: 210, flexShrink: 0, borderRadius: Math.max(b.radius, 16), overflow: 'hidden', background: '#0F172A', color: '#fff', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', padding: 10 }}>
            {it.image_url && <img src={it.image_url} alt="" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover', opacity: 0.7 }} />}
            <span style={{ position: 'relative', alignSelf: 'flex-end', fontSize: 10, visibility: it.duration ? undefined : 'hidden', background: 'rgba(0,0,0,0.55)', padding: '2px 6px', borderRadius: 99 }}>{it.duration}</span>
            <span style={{ position: 'relative', alignSelf: 'center', width: 34, height: 34, borderRadius: 99, background: 'rgba(255,255,255,0.28)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}><Play size={14} /></span>
            <span style={{ position: 'relative', fontSize: b.fs(11), fontWeight: 800 }}>{it.title}</span>
          </div>
        ))}
      </div>
    </div>
  )
}

function AudioPlayer({ props }: P) {
  const { b } = useP()
  if (!/^https:\/\//i.test(props.audio_url || '')) return <Empty text="Ses dosyasının https:// ile başlayan bağlantısını girin." />
  return (
    <div style={pad}>
      <div style={{ background: b.surface, ...b.card, borderRadius: Math.max(b.radius, 16), padding: 12, display: 'flex', alignItems: 'center', gap: 10 }}>
        <span style={{ width: 40, height: 40, borderRadius: 99, background: b.primary, color: b.onPrimary, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}><Play size={16} /></span>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: b.fs(13), fontWeight: 800, color: b.text }}>{props.title || 'Sesli Mesaj'}</div>
          {props.speaker && <div style={{ fontSize: b.fs(11), color: b.muted }}>{props.speaker}</div>}
        </div>
        <span style={{ fontSize: b.fs(11), color: b.muted, fontWeight: 700 }}>{props.duration}</span>
      </div>
    </div>
  )
}

function WaterWellMap({ props, ink }: P) {
  const { b, open } = useP()
  const countries = listOf(props.countries).filter((c) => c?.name)
  return (
    <div style={pad}>
      <Title text={props.title} ink={ink} right={props.total_wells ? `${props.total_wells} Kuyu` : undefined} />
      <div style={{ background: b.surface, ...b.card, borderRadius: Math.max(b.radius, 16), padding: 12, ...wrap }}>
        {countries.length ? countries.map((c, i) => <span key={i} role="button" onClick={() => open(donateTo(props.action))} style={{ cursor: 'pointer', padding: '6px 10px', borderRadius: 10, background: `${b.primary}12`, fontSize: b.fs(11), fontWeight: 800, color: b.text }}>{c.name} <strong style={{ color: b.primary }}>({c.wells || 0}){c.amount ? ` · ${Number(c.amount).toLocaleString('tr-TR')} ₺` : ''}</strong></span>) : <Empty text="Ülkeler ekleyin." />}
      </div>
    </div>
  )
}

function OrphanCards({ props, ink }: P) {
  const { b, open } = useP()
  const items = listOf(props.items).filter((i) => i?.label)
  if (!items.length) return <Empty text="Yetim kartları ekleyin." />
  return (
    <div>
      <div style={pad}><Title text={props.title} ink={ink} right={`${Number(props.monthly_amount || 750).toLocaleString('tr-TR')} ₺/ay`} /></div>
      <div style={row}>
        {items.map((it, i) => (
          <div key={i} role="button" onClick={() => open(donateTo(it.action))} style={{ cursor: 'pointer', width: 155, flexShrink: 0, background: b.surface, ...b.card, borderRadius: Math.max(b.radius, 16), overflow: 'hidden' }}>
            {it.image_url ? <img src={it.image_url} alt="" style={{ width: '100%', height: 90, objectFit: 'cover' }} /> : <div style={{ height: 75, background: `${b.primary}15` }} />}
            <div style={{ padding: 10 }}><div style={{ fontSize: b.fs(12), fontWeight: 800, color: b.text }}>{it.label}</div>{it.count && <div style={{ fontSize: b.fs(11), color: b.muted }}>{it.count}</div>}<div style={{ fontSize: b.fs(11), fontWeight: 800, color: b.primary, marginTop: 4 }}>Hamisi Ol →</div></div>
          </div>
        ))}
      </div>
    </div>
  )
}

function MealCounter({ props }: P) {
  const { b } = useP()
  const unit = Math.max(10, Number(props.unit_amount || 150))
  return (
    <div style={pad}>
      <div style={{ background: b.surface, ...b.card, borderRadius: Math.max(b.radius, 16), padding: 14, display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div style={{ fontSize: b.fs(13), fontWeight: 800, color: b.text }}>{props.title || 'SOFRAYA ORTAK OLUN'}</div>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: b.fs(12) }}><span>{props.item_label || '1 Kişilik Sıcak Yemek'}</span><strong style={{ color: b.primary }}>5 × {unit} ₺</strong></div>
        <Button label={`${props.button_label || 'Bağışla'} · ${(5 * unit).toLocaleString('tr-TR')} ₺`} action={donateTo(props.action)} always />
      </div>
    </div>
  )
}

/** Unit price in kuruş as the app computes it: the campaign's own price, else the block's. */
function unitOf(c: any, fallbackLira?: number): number | null {
  const mode = c?.donation_options?.mode
  if (mode && mode !== 'free') return mode === 'packages' ? null : c?.reference_amounts?.TRY || null
  if (c && !c.allow_custom_amount && c.suggested_amounts_cents?.length) return c.suggested_amounts_cents[0]
  return fallbackLira && fallbackLira > 0 ? Math.round(fallbackLira * 100) : null
}

function CheckoutShell({ props, ink, children }: P & { children: ReactNode }) {
  const { b } = useP()
  return (
    <div style={pad}>
      <div style={{ background: b.surface, border: `1px solid ${b.line}`, borderRadius: Math.max(b.radius, 16), padding: 14, display: 'flex', flexDirection: 'column', gap: 10 }}>
        {props.title && <div style={{ fontSize: b.fs(15), fontWeight: 800, color: ink || b.text }}>{props.title}</div>}
        {props.text && <div style={{ fontSize: b.fs(11), color: b.muted }}>{props.text}</div>}
        {children}
        <span style={{ background: b.primary, color: b.onPrimary, borderRadius: b.buttonRadius, padding: '10px 12px', textAlign: 'center', fontSize: b.fs(13), fontWeight: 800 }}>
          {props.button_label || 'Sepete Ekle ve Öde'} →
        </span>
      </div>
    </div>
  )
}

function KurbanPlanner({ props, ink }: P) {
  const { b, data } = useP()
  const rows = listOf(props.options).flatMap((o) => {
    const c = data.campaigns.find((x) => x.id === o?.campaign)
    return c ? [{ c, title: o.title || c.title, note: o.note, unit: unitOf(c) }] : []
  })
  if (!rows.length) return <Empty text="Kurbanlık ekleyin (her biri bir kampanya)" />
  return (
    <CheckoutShell props={props} ink={ink}>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
        {rows.map((r, i) => (
          <div key={r.c.id + i} style={{ border: `${i === 0 ? 2 : 1}px solid ${i === 0 ? b.primary : b.line}`, borderRadius: 12, padding: 8 }}>
            <div style={{ fontSize: 26, textAlign: 'center' }}>🐑</div>
            <div style={{ fontSize: b.fs(12), fontWeight: 800, color: b.text }}>{r.title}</div>
            {r.note && <div style={{ fontSize: b.fs(10), color: b.muted }}>{r.note}</div>}
            <div style={{ fontSize: b.fs(12), fontWeight: 800, color: b.primary }}>{r.unit != null ? lira(r.unit) : '—'}</div>
          </div>
        ))}
      </div>
      <div style={{ border: `1px solid ${b.line}`, borderRadius: 10, padding: '8px 10px', fontSize: b.fs(11), color: b.muted }}>Kimin adına kesilecek? (ad soyad)</div>
    </CheckoutShell>
  )
}

function ProductBundle({ props, ink }: P) {
  const { b, data } = useP()
  const rows = listOf(props.items).flatMap((o) => {
    const c = data.campaigns.find((x) => x.id === o?.campaign)
    return c ? [{ c, title: o.title || c.title, icon: o.icon, unit: unitOf(c, Number(o.unit_amount) || 0) }] : []
  })
  if (!rows.length) return <Empty text="Ürün ekleyin (her biri bir kampanya)" />
  return (
    <CheckoutShell props={props} ink={ink}>
      {rows.map((r, i) => (
        <div key={r.c.id + i} style={{ display: 'flex', alignItems: 'center', gap: 8, border: `1px solid ${b.line}`, borderRadius: 10, padding: 8 }}>
          <span style={{ fontSize: 20 }}>{r.icon || '🎁'}</span>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: b.fs(12), fontWeight: 800, color: b.text }}>{r.title}</div>
            <div style={{ fontSize: b.fs(10), color: b.muted }}>{r.unit != null ? lira(r.unit) : '—'}</div>
          </div>
          <span style={{ fontSize: b.fs(12), fontWeight: 800, color: b.text }}>− 0 +</span>
        </div>
      ))}
      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: b.fs(12), color: b.muted }}>
        <span>{props.total_label || 'Toplam destek'}</span><b style={{ color: b.text }}>0 ₺</b>
      </div>
    </CheckoutShell>
  )
}

function ShareProject({ props, ink }: P) {
  const { b, data } = useP()
  const rows = listOf(props.projects).flatMap((o) => {
    const c = data.campaigns.find((x) => x.id === o?.campaign)
    if (!c) return []
    const unit = unitOf(c, Number(o.unit_amount) || 0)
    const total = Math.max(1, Number(o.total_shares) || 30)
    const paid = unit ? Math.floor((c.collected_cents || 0) / unit) : 0
    return [{ c, title: o.title || c.title, unit, total, taken: Math.min(total, Math.max(Number(o.taken_shares) || 0, paid)) }]
  })
  if (!rows.length) return <Empty text="Proje ekleyin (her biri bir kampanya)" />
  const p = rows[0]
  return (
    <CheckoutShell props={{ ...props, button_label: props.button_label || 'Hisse Al' }} ink={ink}>
      <div style={{ display: 'flex', gap: 8 }}>
        {[['1 HİSSE', p.unit != null ? lira(p.unit) : '—'], ['KALAN', `${p.total - p.taken} / ${p.total}`]].map(([k, v]) => (
          <div key={k} style={{ flex: 1, border: `1px solid ${b.line}`, borderRadius: 10, padding: 8 }}>
            <div style={{ fontSize: 9, fontWeight: 800, color: b.muted }}>{k}</div>
            <div style={{ fontSize: b.fs(14), fontWeight: 900, color: b.text }}>{v}</div>
          </div>
        ))}
      </div>
      <div style={{ height: 6, borderRadius: 3, background: b.line, overflow: 'hidden' }}>
        <div style={{ width: `${Math.round((p.taken / p.total) * 100)}%`, height: 6, background: b.primary }} />
      </div>
    </CheckoutShell>
  )
}

function GiftCertificate({ props }: P) {
  const { b, open } = useP()
  return (
    <div style={pad}>
      <div style={{ background: `${b.accent}18`, border: `1px solid ${b.accent}50`, borderRadius: Math.max(b.radius, 16), padding: 14, display: 'flex', flexDirection: 'column', gap: 6 }}>
        <span style={{ fontSize: 10, fontWeight: 800, color: b.accent }}>{props.badge || 'SEVDİKLERİNİZ ADINA'}</span>
        <div style={{ fontSize: b.fs(15), fontWeight: 800, color: b.text }}>{props.title || 'Hayır Sertifikası Hediye Edin'}</div>
        {props.text && <div style={{ fontSize: b.fs(11), color: b.muted }}>{props.text}</div>}
        <span role="button" onClick={() => open(donateTo(props.action))} style={{ cursor: 'pointer', alignSelf: 'flex-start', background: b.accent, color: b.onAccent, padding: '7px 12px', borderRadius: b.buttonRadius, fontSize: b.fs(12), fontWeight: 800, marginTop: 4 }}>{props.button_label || 'Sertifika Oluştur'}</span>
      </div>
    </div>
  )
}

function CurrencyDonate({ props }: P) {
  const { b } = useP()
  return (
    <div style={pad}>
      <div style={{ background: b.surface, ...b.card, borderRadius: Math.max(b.radius, 16), padding: 14, display: 'flex', flexDirection: 'column', gap: 8 }}>
        <div style={{ fontSize: b.fs(13), fontWeight: 800, color: b.text }}>{props.title || 'HIZLI DÖVİZ / TL BAĞIŞI'}</div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3,1fr)', gap: 6, textAlign: 'center', fontSize: b.fs(11), fontWeight: 800 }}>
          <span style={{ padding: 7, borderRadius: 99, background: b.primary, color: b.onPrimary }}>TRY · {props.try_amount || 500} ₺</span>
          <span style={{ padding: 7, borderRadius: 99, border: `1px solid ${b.line}`, color: b.text }}>USD · ${props.usd_amount || 25}</span>
          <span style={{ padding: 7, borderRadius: 99, border: `1px solid ${b.line}`, color: b.text }}>EUR · €{props.eur_amount || 25}</span>
        </div>
        <Button label={props.button_label || 'Bağışa Devam Et'} action={donateTo(props.action)} always />
      </div>
    </div>
  )
}

function CurriculumTabs({ props, ink }: P) {
  const { b } = useP()
  const items = listOf(props.items).filter((i) => i?.label)
  if (!items.length) return <Empty text="Eğitim bölümleri ekleyin." />
  return (
    <div style={{ ...pad, display: 'flex', flexDirection: 'column', gap: 8 }}>
      <Title text={props.title} ink={ink} />
      <div style={wrap}>{items.map((it, i) => <span key={i} style={{ padding: '6px 12px', borderRadius: 99, fontSize: b.fs(11), fontWeight: 800, background: i === 0 ? b.primary : b.surface, color: i === 0 ? b.onPrimary : b.text, border: `1px solid ${i === 0 ? b.primary : b.line}` }}>{it.label}</span>)}</div>
      <div style={{ background: b.surface, ...b.card, borderRadius: 14, padding: 12 }}>
        <div style={{ fontSize: b.fs(13), fontWeight: 800, color: b.primary }}>{items[0].label} {items[0].age ? `· ${items[0].age}` : ''}</div>
        <div style={{ fontSize: b.fs(12), color: b.muted, marginTop: 4 }}>{items[0].text}</div>
      </div>
    </div>
  )
}

function BranchCards({ props, ink }: P) {
  const { b } = useP()
  const items = listOf(props.items).filter((i) => i?.name)
  if (!items.length) return <Empty text="Şubeler ekleyin." />
  return (
    <div style={{ ...pad, display: 'flex', flexDirection: 'column', gap: 6 }}>
      <Title text={props.title} ink={ink} right={`${items.length} Şube`} />
      {items.map((it, i) => <div key={i} style={{ background: b.surface, ...b.card, borderRadius: 12, padding: 10 }}><div style={{ fontSize: b.fs(12), fontWeight: 800, color: b.text }}>{it.name}</div>{it.address && <div style={{ fontSize: b.fs(11), color: b.muted }}>{it.address}</div>}{it.phone && <div style={{ fontSize: b.fs(11), fontWeight: 700, color: b.primary }}>{it.phone}</div>}</div>)}
    </div>
  )
}

function TeamGrid({ props, ink }: P) {
  const { b } = useP()
  const items = listOf(props.items).filter((i) => i?.name)
  if (!items.length) return <Empty text="Ekip üyeleri ekleyin." />
  return (
    <div>
      <div style={pad}><Title text={props.title} ink={ink} /></div>
      <div style={row}>
        {items.map((it, i) => (
          <div key={i} style={{ width: 120, flexShrink: 0, background: b.surface, ...b.card, borderRadius: 14, padding: 10, textAlign: 'center' }}>
            {it.image_url ? <img src={it.image_url} alt="" style={{ width: 52, height: 52, borderRadius: 99, objectFit: 'cover', margin: '0 auto 6px' }} /> : <div style={{ width: 52, height: 52, borderRadius: 99, background: `${b.primary}18`, margin: '0 auto 6px' }} />}
            <div style={{ fontSize: b.fs(11), fontWeight: 800, color: b.text }}>{it.name}</div>
            {it.role && <div style={{ fontSize: 10, color: b.muted }}>{it.role}</div>}
          </div>
        ))}
      </div>
    </div>
  )
}

function EnrollmentCta({ props }: P) {
  const { b, open } = useP()
  return (
    <div style={pad}>
      <div style={{ background: b.primary, color: b.onPrimary, borderRadius: Math.max(b.radius, 16), padding: 14, display: 'flex', flexDirection: 'column', gap: 6 }}>
        {props.badge && <span style={{ fontSize: 10, fontWeight: 800, color: '#E8D8A0' }}>{props.badge}</span>}
        <div style={{ fontSize: b.fs(16), fontWeight: 800 }}>{props.title || 'Online Kayıt Başvurusu'}</div>
        {props.text && <div style={{ fontSize: b.fs(12), opacity: 0.9 }}>{props.text}</div>}
        <span role="button" onClick={() => open(usable(props.action) ? props.action : { type: 'screen', target: 'iletisim' })} style={{ cursor: 'pointer', alignSelf: 'flex-start', background: b.accent, color: b.onAccent, padding: '7px 14px', borderRadius: b.buttonRadius, fontSize: b.fs(12), fontWeight: 800, marginTop: 4 }}>{props.button_label || 'Ön Kayıt Yap'}</span>
      </div>
    </div>
  )
}

function GoalRing({ props }: P) {
  const { b, data, open } = useP()
  const c = props.campaign ? data.campaigns.find((x) => x.id === props.campaign) : undefined
  const live = c ? percent(c) : null
  if (props.campaign && live === null) return <Empty text="Hedefi olan bir kampanya seçin." />
  if (live === null && props.percent === undefined) return <Empty text="Kampanya seçin veya yüzde yazın." />
  const pct = live ?? Math.min(100, Math.max(0, Number(props.percent || 0)))
  const collected = c ? lira(c.collected_cents || 0) : props.collected_text
  const target = c ? lira(c.target_cents || 0) : props.target_text
  return (
    <div style={pad}>
      <div role="button" onClick={() => open(usable(props.action) ? props.action : c ? { type: 'campaign', target: c.slug } : donateTo())} style={{ background: b.surface, ...b.card, borderRadius: Math.max(b.radius, 16), padding: 14, display: 'flex', alignItems: 'center', gap: 14, cursor: 'pointer' }}>
        <div style={{ width: 64, height: 64, borderRadius: 99, border: `5px solid ${b.primary}`, display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 900, color: b.primary, fontSize: b.fs(15), flexShrink: 0 }}>%{pct}</div>
        <div><div style={{ fontSize: b.fs(11), fontWeight: 800, color: b.muted }}>{props.title || 'KAMPANYA HEDEFİMİZ'}</div>{collected && <div style={{ fontSize: b.fs(16), fontWeight: 900, color: b.text }}>{collected}</div>}{target && <div style={{ fontSize: b.fs(11), color: b.muted }}>Hedef: {target}</div>}</div>
      </div>
    </div>
  )
}

function PollCard({ props }: P) {
  const { b } = useP()
  const opts = listOf(props.options).filter((o) => o?.label)
  if (!opts.length) return <Empty text="Anket seçenekleri ekleyin." />
  return (
    <div style={pad}>
      <div style={{ background: b.surface, ...b.card, borderRadius: Math.max(b.radius, 16), padding: 14, display: 'flex', flexDirection: 'column', gap: 6 }}>
        <div style={{ fontSize: b.fs(13), fontWeight: 800, color: b.text }}>{props.question || 'Anket'}</div>
        {opts.map((o, i) => <div key={i} style={{ padding: 9, borderRadius: 10, border: `1px solid ${b.line}`, background: b.surface, fontSize: b.fs(12), fontWeight: 700, color: b.text }}>{o.label}</div>)}
      </div>
    </div>
  )
}

function FloatingSupport({ props }: P) {
  const { b, open } = useP()
  return (
    <div style={pad}>
      <div role="button" onClick={() => open(usable(props.action) ? props.action : { type: 'screen', target: 'iletisim' })} style={{ cursor: 'pointer', background: '#16A34A', color: '#fff', borderRadius: Math.max(b.radius, 16), padding: 12, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
        <div><div style={{ fontSize: b.fs(13), fontWeight: 800 }}>{props.title || 'Sorunuz mu var?'}</div>{props.text && <div style={{ fontSize: b.fs(11), opacity: 0.9 }}>{props.text}</div>}</div>
        <span style={{ background: '#fff', color: '#16A34A', padding: '5px 10px', borderRadius: 99, fontSize: 11, fontWeight: 800, flexShrink: 0 }}>{props.button_label || 'Yaz'}</span>
      </div>
    </div>
  )
}

function FaqSearch({ props, ink }: P) {
  const { b } = useP()
  const items = listOf(props.items).filter((i) => i?.q)
  return (
    <div style={{ ...pad, display: 'flex', flexDirection: 'column', gap: 6 }}>
      <Title text={props.title} ink={ink} />
      <div style={{ background: b.surface, ...b.card, borderRadius: b.buttonRadius, padding: '8px 10px', fontSize: b.fs(12), color: b.muted }}>Soru ara...</div>
      {items.map((it, i) => <div key={i} style={{ background: b.surface, ...b.card, borderRadius: 10, padding: 10 }}><div style={{ fontSize: b.fs(12), fontWeight: 800, color: b.text }}>{it.q}</div>{i === 0 && <div style={{ fontSize: b.fs(11), color: b.muted, marginTop: 4 }}>{it.a}</div>}</div>)}
    </div>
  )
}

function Timeline({ props, ink }: P) {
  const { b } = useP()
  const items = listOf(props.items).filter((i) => i?.year && i?.title)
  if (!items.length) return <Empty text="Tarihçe maddeleri ekleyin." />
  return (
    <div style={{ ...pad, display: 'flex', flexDirection: 'column', gap: 8 }}>
      <Title text={props.title} ink={ink} />
      {items.map((it, i) => (
        <div key={i} style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
          <span style={{ background: b.primary, color: b.onPrimary, padding: '2px 8px', borderRadius: 99, fontSize: 11, fontWeight: 800, flexShrink: 0 }}>{it.year}</span>
          <div style={{ flex: 1, background: b.surface, ...b.card, borderRadius: 12, padding: 10 }}><div style={{ fontSize: b.fs(12), fontWeight: 800, color: b.text }}>{it.title}</div>{it.text && <div style={{ fontSize: b.fs(11), color: b.muted, marginTop: 2 }}>{it.text}</div>}</div>
        </div>
      ))}
    </div>
  )
}

function ToggleDonate({ props }: P) {
  const { b } = useP()
  const raw = listOf(props.amounts).map((a) => Number(a?.amount)).filter((n) => n > 0)
  const choices = raw.length ? raw : [250, 500, 1000, 2500]
  return (
    <div style={pad}>
      <div style={{ background: b.surface, ...b.card, borderRadius: Math.max(b.radius, 18), padding: 14, display: 'flex', flexDirection: 'column', gap: 10 }}>
        {props.title && <div style={{ fontSize: b.fs(13), fontWeight: 800, color: b.text }}>{props.title}</div>}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', background: `${b.primary}12`, borderRadius: 99, padding: 3, fontSize: b.fs(11), fontWeight: 800, textAlign: 'center' }}>
          <span style={{ padding: 6, color: b.primary }}>{props.once_label || 'Tek Sefer'}</span>
          <span style={{ padding: 6, borderRadius: 99, background: b.primary, color: b.onPrimary }}>{props.monthly_label || 'Aylık Düzenli'}</span>
        </div>
        {props.monthly_hint && <div style={{ fontSize: 10, fontWeight: 700, color: b.accent }}>{props.monthly_hint}</div>}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4,1fr)', gap: 6, textAlign: 'center', fontSize: b.fs(11), fontWeight: 800 }}>
          {choices.slice(0, 4).map((n, i) => <span key={i} style={{ padding: '7px 2px', borderRadius: 10, border: `1px solid ${i === 0 ? b.primary : b.line}`, background: i === 0 ? `${b.primary}14` : b.surface, color: i === 0 ? b.primary : b.text }}>{n} ₺</span>)}
        </div>
        <Button label={`${props.button_label || 'Bağışa Devam Et'} · ${choices[0]} ₺/ay`} action={donateTo(props.action)} always />
      </div>
    </div>
  )
}

function FundAllocation({ props, ink }: P) {
  const { b } = useP()
  const items = listOf(props.items).filter((i) => i?.label)
  if (!items.length) return <Empty text="Fon dağılım kalemleri ekleyin." />
  const pal = [b.primary, b.accent, '#0284C7', '#64748B']
  return (
    <div style={pad}>
      <Title text={props.title} ink={ink} />
      <div style={{ background: b.surface, ...b.card, borderRadius: Math.max(b.radius, 16), padding: 14, display: 'flex', flexDirection: 'column', gap: 8 }}>
        {props.subtitle && <div style={{ fontSize: b.fs(12), color: b.muted }}>{props.subtitle}</div>}
        <div style={{ height: 10, borderRadius: 6, overflow: 'hidden', display: 'flex', background: b.line }}>
          {items.map((it, i) => <div key={i} style={{ flex: Math.max(1, Number(it.percent || 10)), background: pal[i % pal.length] }} />)}
        </div>
        {items.map((it, i) => <div key={i} style={{ display: 'flex', justifyContent: 'space-between', fontSize: b.fs(11), fontWeight: 700 }}><span style={{ color: b.text }}>{it.label}</span><strong style={{ color: pal[i % pal.length] }}>%{it.percent}</strong></div>)}
      </div>
    </div>
  )
}

function GivingCircle({ props }: P) {
  const { b } = useP()
  const pct = Math.min(100, Math.max(0, Number(props.percent || 0)))
  return (
    <div style={pad}>
      <div style={{ background: b.surface, ...b.card, borderRadius: Math.max(b.radius, 18), padding: 14, display: 'flex', flexDirection: 'column', gap: 8 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 10, fontWeight: 800 }}><span style={{ color: b.accent }}>{props.badge || 'TAKIM HEDEFİ'}</span><span style={{ color: b.muted }}>{props.members_text}</span></div>
        <div style={{ fontSize: b.fs(15), fontWeight: 800, color: b.text }}>{props.title || 'İyilik Halkası'}</div>
        {props.text && <div style={{ fontSize: b.fs(11), color: b.muted }}>{props.text}</div>}
        {props.percent !== undefined && <div style={{ height: 7, borderRadius: 4, background: b.line, overflow: 'hidden' }}><div style={{ height: '100%', width: `${pct}%`, background: b.primary }} /></div>}
        <Button label={props.button_label || 'Halkaya Katıl'} action={donateTo(props.action)} always />
      </div>
    </div>
  )
}

function DonorMilestones({ props, ink }: P) {
  const { b } = useP()
  const badges = listOf(props.badges).filter((x) => x?.label)
  return (
    <div style={pad}>
      <Title text={props.title} ink={ink} />
      <div style={{ background: b.surface, ...b.card, borderRadius: Math.max(b.radius, 16), padding: 12, display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
        {props.subtitle && <div style={{ gridColumn: '1 / -1', fontSize: b.fs(12), color: b.muted }}>{props.subtitle}</div>}
        {badges.length ? badges.map((bd, i) => <div key={i} style={{ background: `${b.primary}0E`, borderRadius: 12, padding: 10 }}><div style={{ fontSize: b.fs(11), fontWeight: 800, color: b.text }}>{bd.label}</div>{bd.detail && <div style={{ fontSize: 10, color: b.muted }}>{bd.detail}</div>}</div>) : <Empty text="Rozetler ekleyin." />}
      </div>
    </div>
  )
}

function GpsProofCard({ props, ink }: P) {
  const { b } = useP()
  return (
    <div style={pad}>
      <Title text={props.title} ink={ink} />
      <div style={{ background: b.surface, ...b.card, borderRadius: Math.max(b.radius, 16), overflow: 'hidden' }}>
        {props.image_url && <img src={props.image_url} alt="" style={{ width: '100%', height: 140, objectFit: 'cover' }} />}
        <div style={{ padding: 12 }}>
          <div style={{ fontSize: b.fs(14), fontWeight: 800, color: b.text }}>{props.project_name || 'Tamamlanan Proje'}</div>
          <div style={{ fontSize: b.fs(11), color: b.muted, marginTop: 2 }}>{props.location_text} {props.date_text ? `· ${props.date_text}` : ''}</div>
          {props.coordinates && <div style={{ marginTop: 6, display: 'inline-block', background: `${b.primary}14`, color: b.primary, padding: '4px 10px', borderRadius: 99, fontSize: 11, fontWeight: 800 }}>Haritada Gör ({props.coordinates})</div>}
        </div>
      </div>
    </div>
  )
}

function DailyQuoteCard({ props }: P) {
  const { b } = useP()
  return (
    <div style={pad}>
      <div style={{ background: b.primary, color: b.onPrimary, borderRadius: Math.max(b.radius, 18), padding: 16, display: 'flex', flexDirection: 'column', gap: 8 }}>
        <span style={{ fontSize: 10, fontWeight: 800, color: '#E8D8A0' }}>{props.badge || 'GÜNÜN İLHAMI'}</span>
        <div style={{ fontSize: b.fs(15), fontWeight: 700, lineHeight: 1.45 }}>“{props.quote || 'Veren el, alan elden üstündür.'}”</div>
        {props.source && <div style={{ fontSize: b.fs(11), opacity: 0.8 }}>— {props.source}</div>}
      </div>
    </div>
  )
}

function FitreCounter({ props }: P) {
  const { b } = useP()
  const unit = Math.max(10, Number(props.unit_amount || 180))
  return (
    <div style={pad}>
      <div style={{ background: b.surface, ...b.card, borderRadius: Math.max(b.radius, 16), padding: 14, display: 'flex', flexDirection: 'column', gap: 8 }}>
        <div style={{ fontSize: b.fs(13), fontWeight: 800, color: b.text }}>{props.title || 'FİTRE / FİDYE HESAPLA'}</div>
        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: b.fs(12) }}><span>4 {props.unit_label || 'Kişi'}</span><strong style={{ color: b.primary }}>{(4 * unit).toLocaleString('tr-TR')} ₺</strong></div>
        <Button label={`${props.button_label || 'Fitremi Bağışla'} · ${(4 * unit).toLocaleString('tr-TR')} ₺`} action={donateTo(props.action)} always />
      </div>
    </div>
  )
}

function LookbookGrid({ props, ink }: P) {
  const { b, open } = useP()
  const items = listOf(props.items).filter((i) => i?.title)
  if (!items.length) return <Empty text="Dergi kartları ekleyin." />
  return (
    <div style={pad}>
      <Title text={props.title} ink={ink} />
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
        {items.map((it, i) => (
          <div key={i} role="button" onClick={() => usable(it.action) && open(it.action)} style={{ position: 'relative', height: 170, borderRadius: Math.max(b.radius, 16), overflow: 'hidden', background: b.primary, color: '#fff', display: 'flex', flexDirection: 'column', justifyContent: 'flex-end', padding: 10 }}>
            {it.image_url && <img src={it.image_url} alt="" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover' }} />}
            <div style={{ position: 'absolute', inset: 0, background: 'rgba(7,18,22,0.44)' }} />
            <div style={{ position: 'relative', zIndex: 1 }}>{it.kicker && <div style={{ fontSize: 9, fontWeight: 800, color: '#E8D8A0' }}>{it.kicker}</div>}<div style={{ fontSize: b.fs(12), fontWeight: 800 }}>{it.title}</div></div>
          </div>
        ))}
      </div>
    </div>
  )
}

const BLOCKS: Record<string, (p: P) => ReactNode> = {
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
}

const SPACE: Record<string, number> = { none: 0, small: 6, normal: 12, large: 28 }

export function AppBlockView({ block, heroTop = 0 }: { block: AppBlock; heroTop?: number }) {
  const { b } = useP()
  const View = BLOCKS[block.type]
  if (!View) return null
  const { props } = block
  const tones: Record<string, string> = { white: '#FFFFFF', soft: `${b.primary}12`, brand: b.primary, accent: b.accent, dark: '#0F172A' }
  const bg = tones[props.tone || '']
  const ink = props.tone === 'white' ? '#0F172A' : bg && props.tone !== 'soft' ? onColor(bg) : b.text
  const space = SPACE[props.space || 'normal'] ?? 12
  const y = bg ? space : space / 2
  return <div style={{ background: bg, padding: `${heroTop ? 0 : y}px 0 ${y}px` }}><HeroTop.Provider value={heroTop}><View props={props} ink={ink} /></HeroTop.Provider></div>
}
