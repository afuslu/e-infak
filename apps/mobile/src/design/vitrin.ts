import { Brand, useBrand } from './useAppDesign';

/**
 * Sepet, bağış, hesap gibi sabit ekranlar açık renklerle yazılmıştır. Kurum koyu bir tema seçtiyse
 * bu renkler temaya çevrilir; açık temalarda hiçbir şey değişmez.
 */
const BG: Record<string, 'surface' | 'bg' | 'soft'> = { '#FFFFFF': 'surface', '#F6F8F7': 'bg', '#F8FAFC': 'soft', '#F1F5F9': 'soft', '#E2E8F0': 'soft' };
const FG: Record<string, 'text' | 'muted'> = {
  '#0F172A': 'text', '#1E293B': 'text', '#334155': 'text', '#475569': 'muted', '#64748B': 'muted', '#94A3B8': 'muted',
};
const LINE = new Set(['#E2E8F0', '#CBD5E1', '#DCE4E0', '#F1F5F9', '#94A3B8']);

const cache = new WeakMap<object, { key: string; styles: any }>();

export function useVitrin() {
  const b = useBrand();
  const bg = (hex: string): string => {
    const to = b.dark ? BG[hex] : undefined;
    return to === 'soft' ? `${b.text}14` : to === 'surface' ? b.surface : to === 'bg' ? b.bg : hex;
  };
  const fg = (hex: string): string => {
    const to = b.dark ? FG[hex] : undefined;
    return to ? b[to] : hex;
  };
  const line = (hex: string): string => (b.dark && LINE.has(hex) ? `${b.text}2E` : hex);
  function styles<T extends object>(base: T): T {
    if (!b.dark) return base;
    const key = keyOf(b);
    const hit = cache.get(base);
    if (hit?.key === key) return hit.styles;
    const out: any = {};
    for (const [name, style] of Object.entries(base)) {
      const next: any = { ...(style as object) };
      for (const prop of Object.keys(next)) {
        if (typeof next[prop] !== 'string') continue;
        if (prop === 'backgroundColor') next[prop] = bg(next[prop]);
        else if (prop === 'color') next[prop] = fg(next[prop]);
        else if (/^border.*Color$/.test(prop)) next[prop] = line(next[prop]);
      }
      out[name] = next;
    }
    cache.set(base, { key, styles: out });
    return out;
  }
  return { bg, fg, line, styles, dark: b.dark };
}

const keyOf = (b: Brand) => [b.bg, b.surface, b.text, b.muted].join('|');
