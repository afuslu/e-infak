import React, { createContext, useContext, useMemo } from 'react';
import { Platform, type ViewStyle } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { Href, useRouter } from 'expo-router';
import { File, Paths } from 'expo-file-system';
import { fetchAppDesign, fetchPublicSite } from '@/api/public';
import { ACTIVE_TENANT } from '@/config/tenant';
import { useAuth } from '@/context/AuthContext';
import { openExternal, routeOf } from './actions';
import defaultDesign from './defaultDesign.json';
import { fontOf } from './Text';
import { AppAction, AppDesign, onColor, usableDesign } from './types';

export const DEFAULT_DESIGN = defaultDesign as unknown as AppDesign;

type Override = { design: AppDesign; openPage: (id: string) => void; blocked: (text: string) => void };
const OverrideContext = createContext<Override | null>(null);

/** Yetkilinin taslak önizlemesi: tasarım dışarıdan verilir, bağış ve dış bağlantılar çalışmaz. */
export function DesignPreview({ value, children }: { value: Override; children: React.ReactNode }) {
  return <OverrideContext.Provider value={value}>{children}</OverrideContext.Provider>;
}

export const usePreview = () => useContext(OverrideContext);

// Belge SecureStore sınırını (2 KB) aşar; dosyada tutulur.
const fileName = (key: string) => `einfak_design_${key.replace(/[^a-z0-9_-]/gi, '')}.json`;

async function readCached(key: string): Promise<AppDesign | null> {
  try {
    let raw: string | null = null;
    if (Platform.OS === 'web') raw = globalThis.localStorage?.getItem(fileName(key)) ?? null;
    else {
      const file = new File(Paths.document, fileName(key));
      raw = file.exists ? await file.text() : null;
    }
    const parsed = raw ? JSON.parse(raw) : null;
    return usableDesign(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function writeCached(key: string, design: AppDesign | null) {
  try {
    const raw = JSON.stringify(design);
    if (Platform.OS === 'web') globalThis.localStorage?.setItem(fileName(key), raw);
    else new File(Paths.document, fileName(key)).write(raw);
  } catch {}
}

/** Yayındaki tasarım; önce cihazdaki kopya, sonra sunucu. Hiçbiri yoksa gömülü tasarım. */
export function useAppDesign(): { design: AppDesign; ready: boolean; refetch: () => void } {
  const override = usePreview();
  const { site } = useAuth();
  const key = ACTIVE_TENANT?.slug || site?.slug || '';
  const cached = useQuery({
    queryKey: ['app-design', key, 'cached'],
    queryFn: () => readCached(key),
    enabled: !override && !!key,
    staleTime: Infinity,
  });
  const live = useQuery({
    queryKey: ['app-design', key, 'live'],
    queryFn: async () => {
      const design = await fetchAppDesign();
      const usable = usableDesign(design) ? design : null;
      if (key) writeCached(key, usable);
      return usable;
    },
    enabled: !override,
    staleTime: 60_000,
  });
  if (override) return { design: override.design, ready: true, refetch: () => {} };
  const design = live.isSuccess ? live.data : cached.data;
  return {
    design: design || DEFAULT_DESIGN,
    // Kopya varsa beklenmez; yoksa sunucu yanıtı (veya hatası) beklenir ki tasarım sonradan değişip sıçramasın.
    ready: !!design || live.isSuccess || live.isError,
    refetch: () => void live.refetch(),
  };
}

const RADIUS = { none: 0, small: 8, medium: 18, large: 26 };
/** Kart görünümü; temadaki "Kart & gölge profili". */
function cardOf(profile: string | undefined, surface: string, text: string, line: string): ViewStyle {
  const flat: ViewStyle = { borderWidth: 1, borderColor: line };
  switch (profile) {
    case 'soft': return { ...flat, shadowColor: '#0F172A', shadowOpacity: 0.1, shadowRadius: 12, shadowOffset: { width: 0, height: 4 }, elevation: 3 };
    case 'neumorphic': return { borderWidth: 1, borderColor: 'rgba(255,255,255,0.7)', shadowColor: '#0F172A', shadowOpacity: 0.2, shadowRadius: 10, shadowOffset: { width: 5, height: 5 }, elevation: 6 };
    case 'glass': return { borderWidth: 1, borderColor: 'rgba(255,255,255,0.45)', backgroundColor: `${surface}B8` };
    case 'brutalist': return { borderWidth: 2, borderColor: text, shadowColor: text, shadowOpacity: 1, shadowRadius: 0, shadowOffset: { width: 4, height: 4 } };
    default: return flat;
  }
}

/** Zemin koyu mu? */
const isDark = (hex: string) => onColor(hex) === '#FFFFFF' && hex.length >= 7;

const SCALE = { small: 0.92, normal: 1, large: 1.14 };

/** Tema: tasarım > kuruma özel uygulama ayarı > site renkleri. */
export function useBrand() {
  const { design, ready, refetch } = useAppDesign();
  const siteQuery = useQuery({
    queryKey: ['public', 'site', ACTIVE_TENANT?.slug || 'default'],
    queryFn: fetchPublicSite,
    staleTime: 5 * 60_000,
  });
  const site = siteQuery.data;
  const t = design.theme;
  const primary = t.primary || ACTIVE_TENANT?.primaryColor || site?.primary_color || '#00533C';
  const accent = t.accent || ACTIVE_TENANT?.accentColor || site?.accent_color || '#C8922B';
  const text = t.text || '#0F172A';
  const scale = SCALE[t.text_size || 'normal'] ?? 1;
  const r = RADIUS[t.radius || 'medium'] ?? 18;
  return {
    design, ready, refetch, site, siteQuery, primary, accent, text,
    onPrimary: onColor(primary),
    onAccent: onColor(accent),
    bg: t.background || '#F6F8F7',
    surface: t.surface || '#FFFFFF',
    dark: !!t.background && isDark(t.background),
    font: fontOf(t.font_pair),
    card: cardOf(t.surface_style, t.surface || '#FFFFFF', text, t.text ? `${text}1F` : '#E2E8F0'),
    muted: t.text ? `${text}A6` : '#64748B',
    line: t.text ? `${text}1F` : '#E2E8F0',
    radius: r,
    buttonRadius: Math.min(r, 12),
    fs: (size: number) => Math.round(size * scale),
    name: ACTIVE_TENANT?.fullName || site?.name || ACTIVE_TENANT?.name || '',
  };
}
export type Brand = ReturnType<typeof useBrand>;

/** Bir eylemi çalıştırır. */
export function useAction() {
  const router = useRouter();
  const preview = usePreview();
  return useMemo(
    () => (action: AppAction | null | undefined, replace = false) => {
      if (!action) return;
      if (preview) {
        if (action.type === 'page') return preview.openPage(action.target);
        if (action.type === 'screen' && action.target === 'home') return preview.openPage('home');
        return preview.blocked('Önizlemede bu ekran açılmaz.');
      }
      const route = routeOf(action);
      if (!route) return openExternal(action);
      if (replace) router.replace(route as Href);
      else router.push(route as Href);
    },
    [router, preview],
  );
}
