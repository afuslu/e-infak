import { ACTIVE_TENANT } from '@/config/tenant';
import { money } from '@/lib/format';
import type { Inflow } from '@/api/inflow';
import type { HexColor, WidgetThemeStyle } from './palette';

export type ChannelColorKey = 'emerald' | 'blue' | 'amber' | 'violet' | 'teal';

export type WidgetChannelItem = {
  key: string;
  label: string;
  amount: string;
  count: number;
  percent: number;
  colorKey: ChannelColorKey;
};

export type WidgetSparkPoint = {
  label: string;
  amount: string;
  ratio: number;
  isToday: boolean;
};

export type WidgetTransferItem = {
  id: string;
  sender: string;
  initials: string;
  amount: string;
  time: string;
  ambiguous: boolean;
};

export type WidgetTaskItem = {
  id: string;
  title: string;
  dueLabel: string;
  overdue: boolean;
  inProgress: boolean;
};

export type WidgetCampaignInfo = {
  title: string;
  percent: number;
  collected: string;
  target: string;
  remaining: string;
  summary: string;
};

/** Ana ekran widget'ına giden veri: tüm metinler ve oranlar önceden hesaplanmıştır. */
export type WidgetProps = {
  org: string;
  scheme: string;
  themeStyle: WidgetThemeStyle;
  brandPrimary?: string;
  total: string;
  monthTotal?: string;
  monthCount?: string;
  weekTotal?: string;
  count: string;
  change: string;
  changeLabel?: string;
  up: boolean;
  unreadCount?: number;
  channels?: WidgetChannelItem[];
  otherCurrencies?: string;
  sparkline?: WidgetSparkPoint[];
  lines: string[];
  waiting: string;
  waitingCount?: number;
  waitingTotal?: string;
  transfers?: WidgetTransferItem[];
  tasksOpen?: number;
  tasksOverdue?: number;
  tasks?: WidgetTaskItem[];
  campaign?: WidgetCampaignInfo | null;
  dark?: boolean;
  updated: string;
  updatedAt?: string;
  signedOut: boolean;
};

/** Oturum gerektirmeyen Bağışçı / Vitrin (`EinfakDonor`) widget verisi. */
export type DonorWidgetProps = {
  org: string;
  scheme: string;
  themeStyle: WidgetThemeStyle;
  brandPrimary?: HexColor | string;
  campaignId?: string;
  campaignSlug?: string;
  campaignTitle: string;
  campaignSummary?: string;
  collected: string;
  target: string;
  remaining: string;
  percent: number;
  hasTarget: boolean;
  summary: string;
  dark?: boolean;
  updated: string;
  updatedAt?: string;
};

export type RawPublicCampaign = {
  id?: string;
  slug?: string;
  title?: string;
  display_name?: string | null;
  summary?: string | null;
  category?: string | null;
  currency?: string;
  target_cents?: number;
  target_amount_cents?: number;
  collected_cents?: number;
  collected_amount_cents?: number;
  progress_percentage?: number;
  percent?: number;
  is_featured?: boolean;
  show_collected?: boolean;
};

export type WidgetBundleResponse = {
  today: {
    total_cents: number;
    count: number;
    channels: Array<{ key: string; label: string; total_cents: number; count: number }>;
    other_currencies?: Array<{ currency: string; count: number; total_cents: number }>;
    previous_total_cents: number;
    previous_count: number;
  };
  month: { total_cents: number; count: number };
  last_7_days?: Array<{
    date: string;
    label: string;
    total_cents: number;
    count: number;
    is_today: boolean;
  }>;
  pending_transfers: {
    count: number;
    total_cents: number;
    items: Array<{ id: string; sender: string; amount_cents: number; booked_at: string; status?: string }>;
  };
  tasks: {
    open_count: number;
    overdue_count: number;
    items: Array<{ id: string; title: string; status?: string; due_date: string | null; overdue: boolean }>;
  };
  campaign: {
    id: string;
    title: string;
    target_cents: number;
    collected_cents: number;
    remaining_cents?: number;
    percent: number;
  } | null;
  unread_notifications: number;
  updated_at: string;
};

const SHORT: Record<string, string> = {
  online: 'Online POS',
  online_transfer: 'Online Havale',
  transfer: 'Havale/EFT',
  cash: 'Nakit',
  pos: 'Fiziki POS',
  money_box: 'Kumbara',
  dues: 'Aidat',
  sms: 'SMS',
};

const CHANNEL_COLOR: Record<string, ChannelColorKey> = {
  online: 'emerald',
  online_transfer: 'teal',
  transfer: 'blue',
  cash: 'amber',
  pos: 'violet',
  money_box: 'teal',
  dues: 'blue',
  sms: 'amber',
};

const MONTHS_TR = ['Oca', 'Şub', 'Mar', 'Nis', 'May', 'Haz', 'Tem', 'Ağu', 'Eyl', 'Eki', 'Kas', 'Ara'];

export function defaultScheme(): string {
  return ACTIVE_TENANT?.scheme || 'einfak';
}

export function defaultBrandName(): string {
  return ACTIVE_TENANT?.name || 'e-İnfak';
}

function istanbulDateTimeParts(d: Date): {
  year: string;
  month: string;
  day: string;
  hour: string;
  minute: string;
} {
  const parts = new Intl.DateTimeFormat('tr-TR', {
    timeZone: 'Europe/Istanbul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(d);
  const pick = (type: string) => parts.find((p) => p.type === type)?.value || '';
  return {
    year: pick('year'),
    month: pick('month').padStart(2, '0'),
    day: pick('day').padStart(2, '0'),
    hour: pick('hour').padStart(2, '0'),
    minute: pick('minute').padStart(2, '0'),
  };
}

function formatIstanbulTime(iso: string | undefined | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const p = istanbulDateTimeParts(d);
  return `${p.hour}:${p.minute}`;
}

/** Aynı günse `"SS:DD"`, farklı bir güne aitse `"GG.AA SS:DD"` döner. */
export function formatWidgetUpdated(iso: string | undefined | null, now: Date = new Date()): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const target = istanbulDateTimeParts(d);
  const current = istanbulDateTimeParts(now);
  if (target.year === current.year && target.month === current.month && target.day === current.day) {
    return `${target.hour}:${target.minute}`;
  }
  return `${target.day}.${target.month} ${target.hour}:${target.minute}`;
}

export function refreshCachedUpdated<T extends { updated: string; updatedAt?: string }>(item: T): T {
  if (!item.updatedAt) return item;
  const formatted = formatWidgetUpdated(item.updatedAt);
  return formatted ? { ...item, updated: formatted } : item;
}

function makeInitials(name: string): string {
  const parts = (name || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'HV';
  if (parts.length === 1) return parts[0].slice(0, 2).toLocaleUpperCase('tr-TR');
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toLocaleUpperCase('tr-TR');
}

function formatDueLabel(dueDate: string | null | undefined, _overdue: boolean): string {
  if (!dueDate) return 'Tarihsiz';
  const parts = dueDate.slice(0, 10).split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return dueDate.slice(0, 10);
  const dueUtc = Date.UTC(parts[0], parts[1] - 1, parts[2]);
  const nowStr = new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/Istanbul' });
  const nowParts = nowStr.split('-').map(Number);
  const todayUtc = Date.UTC(nowParts[0], nowParts[1] - 1, nowParts[2]);
  const diffDays = Math.round((dueUtc - todayUtc) / 86_400_000);
  if (diffDays === 0) return 'Bugün';
  if (diffDays === 1) return 'Yarın';
  if (diffDays === -1) return 'Dün gecikti';
  if (diffDays < -1) return `${Math.abs(diffDays)}g gecikti`;
  if (diffDays <= 7) return `${diffDays} gün kaldı`;
  return `${parts[2]} ${MONTHS_TR[parts[1] - 1] || ''}`.trim();
}

function mapChannels(
  rawChannels: Array<{ key: string; label: string; total_cents: number; count: number }>,
  totalCents: number
): WidgetChannelItem[] {
  const denom = Math.max(1, totalCents);
  return rawChannels.slice(0, 4).map((c, idx) => {
    const fallbackOrder: ChannelColorKey[] = ['emerald', 'blue', 'amber', 'violet'];
    return {
      key: c.key,
      label: SHORT[c.key] || c.label,
      amount: money(c.total_cents),
      count: c.count,
      percent: Math.max(2, Math.min(100, Math.round((c.total_cents * 100) / denom))),
      colorKey: CHANNEL_COLOR[c.key] || fallbackOrder[idx % fallbackOrder.length],
    };
  });
}

function mapOtherCurrencies(
  others?: Array<{ currency: string; count: number; total_cents: number }>
): string {
  if (!others || others.length === 0) return '';
  return others
    .slice(0, 3)
    .map((o) => money(o.total_cents, o.currency))
    .join(' · ');
}

function fallbackSparkline(todayCents: number, yesterdayCents: number): WidgetSparkPoint[] {
  const labels = ['G-6', 'G-5', 'G-4', 'G-3', 'Önceki', 'Dün', 'Bugün'];
  const vals = [0, 0, 0, 0, 0, yesterdayCents, todayCents];
  const peak = Math.max(1, ...vals);
  return vals.map((v, idx) => ({
    label: labels[idx],
    amount: money(v),
    ratio: v > 0 ? Math.max(12, Math.round((v * 100) / peak)) : 6,
    isToday: idx === vals.length - 1,
  }));
}

export function widgetProps(
  inflow: Inflow,
  org: string,
  dark = false,
  themeStyle: WidgetThemeStyle = 'system'
): WidgetProps {
  const before = inflow.previous_total_cents;
  const pct = before ? Math.round(((inflow.total_cents - before) / before) * 100) : null;
  const time = formatWidgetUpdated(inflow.updated_at);
  const channels = mapChannels(inflow.channels || [], inflow.total_cents);
  return {
    org: org || defaultBrandName(),
    scheme: defaultScheme(),
    themeStyle,
    brandPrimary: ACTIVE_TENANT?.primaryColor,
    total: money(inflow.total_cents),
    count: `${inflow.count} bağış`,
    change: pct === null ? '' : `${pct >= 0 ? '▲' : '▼'} %${Math.abs(pct)}`,
    changeLabel: pct === null ? '' : 'düne göre',
    up: pct === null || pct >= 0,
    unreadCount: inflow.unread_notifications ?? 0,
    channels,
    otherCurrencies: mapOtherCurrencies(inflow.other_currencies),
    sparkline: fallbackSparkline(inflow.total_cents, before),
    lines: channels.slice(0, 3).map((c) => `${c.label} ${c.amount}`),
    waiting: inflow.waiting_transfers.count ? `${inflow.waiting_transfers.count} havale bekliyor` : '',
    waitingCount: inflow.waiting_transfers.count,
    waitingTotal: money(inflow.waiting_transfers.total_cents),
    dark,
    updated: time,
    updatedAt: inflow.updated_at,
    signedOut: false,
  };
}

/**
 * `/mobile/widget-bundle` isteği düşüp `/mobile/inflow` veya özet `props` fallback'i kullanıldığında
 * önbellekteki `transfers`, `tasks`, `campaign`, `monthTotal` alanlarının silinmesini önler.
 */
export function mergeFallbackWithCache(fallback: WidgetProps, cached?: WidgetProps | null): WidgetProps {
  if (!cached || cached.signedOut) return fallback;
  return {
    ...fallback,
    monthTotal: fallback.monthTotal ?? cached.monthTotal,
    monthCount: fallback.monthCount ?? cached.monthCount,
    weekTotal: fallback.weekTotal ?? cached.weekTotal,
    transfers: fallback.transfers ?? cached.transfers,
    tasks: fallback.tasks ?? cached.tasks,
    tasksOpen: fallback.tasksOpen ?? cached.tasksOpen,
    tasksOverdue: fallback.tasksOverdue ?? cached.tasksOverdue,
    campaign: fallback.campaign !== undefined ? fallback.campaign : cached.campaign,
  };
}

export function bundleToWidgetProps(
  bundle: WidgetBundleResponse,
  org: string,
  dark = false,
  themeStyle: WidgetThemeStyle = 'system'
): WidgetProps {
  const before = bundle.today.previous_total_cents;
  const pct = before ? Math.round(((bundle.today.total_cents - before) / before) * 100) : null;
  const time = formatWidgetUpdated(bundle.updated_at);
  const channels = mapChannels(bundle.today.channels || [], bundle.today.total_cents);

  let sparkline: WidgetSparkPoint[];
  let weekTotalCents = 0;
  if (bundle.last_7_days && bundle.last_7_days.length > 0) {
    const peak = Math.max(1, ...bundle.last_7_days.map((d) => d.total_cents));
    weekTotalCents = bundle.last_7_days.reduce((acc, d) => acc + (d.total_cents || 0), 0);
    sparkline = bundle.last_7_days.map((d) => ({
      label: d.label,
      amount: money(d.total_cents),
      ratio: d.total_cents > 0 ? Math.max(12, Math.round((d.total_cents * 100) / peak)) : 6,
      isToday: d.is_today,
    }));
  } else {
    sparkline = fallbackSparkline(bundle.today.total_cents, before);
    weekTotalCents = bundle.today.total_cents + before;
  }

  const remainingCents = bundle.campaign
    ? bundle.campaign.remaining_cents ?? Math.max(0, bundle.campaign.target_cents - bundle.campaign.collected_cents)
    : 0;

  return {
    org: org || defaultBrandName(),
    scheme: defaultScheme(),
    themeStyle,
    brandPrimary: ACTIVE_TENANT?.primaryColor,
    total: money(bundle.today.total_cents),
    monthTotal: money(bundle.month.total_cents),
    monthCount: `${bundle.month.count} bağış`,
    weekTotal: money(weekTotalCents),
    count: `${bundle.today.count} bağış`,
    change: pct === null ? '' : `${pct >= 0 ? '▲' : '▼'} %${Math.abs(pct)}`,
    changeLabel: pct === null ? '' : 'düne göre',
    up: pct === null || pct >= 0,
    unreadCount: bundle.unread_notifications || 0,
    channels,
    otherCurrencies: mapOtherCurrencies(bundle.today.other_currencies),
    sparkline,
    lines: channels.slice(0, 3).map((c) => `${c.label} ${c.amount}`),
    waiting: bundle.pending_transfers.count ? `${bundle.pending_transfers.count} havale bekliyor` : '',
    waitingCount: bundle.pending_transfers.count,
    waitingTotal: money(bundle.pending_transfers.total_cents),
    transfers: (bundle.pending_transfers.items || []).slice(0, 4).map((t) => ({
      id: t.id,
      sender: t.sender,
      initials: makeInitials(t.sender),
      amount: money(t.amount_cents),
      time: formatIstanbulTime(t.booked_at),
      ambiguous: String(t.status || '').toLowerCase() === 'ambiguous',
    })),
    tasksOpen: bundle.tasks.open_count,
    tasksOverdue: bundle.tasks.overdue_count,
    tasks: (bundle.tasks.items || []).slice(0, 4).map((t) => ({
      id: t.id,
      title: t.title,
      dueLabel: formatDueLabel(t.due_date, t.overdue),
      overdue: t.overdue,
      inProgress: t.status === 'in_progress',
    })),
    campaign: bundle.campaign
      ? {
          title: bundle.campaign.title,
          percent: bundle.campaign.percent,
          collected: money(bundle.campaign.collected_cents),
          target: money(bundle.campaign.target_cents),
          remaining: money(remainingCents),
          summary: `${money(bundle.campaign.collected_cents)} / ${money(bundle.campaign.target_cents)}`,
        }
      : null,
    dark,
    updated: time,
    updatedAt: bundle.updated_at,
    signedOut: false,
  };
}

export function selectFeaturedPublicCampaign(items: RawPublicCampaign[]): RawPublicCampaign | null {
  if (!items || items.length === 0) return null;
  const targetOf = (c: RawPublicCampaign) => Number(c.target_cents ?? c.target_amount_cents ?? 0) || 0;
  return (
    items.find((c) => c.is_featured && targetOf(c) > 0) ||
    items.find((c) => c.is_featured) ||
    items.find((c) => targetOf(c) > 0) ||
    items[0] ||
    null
  );
}

export function campaignToDonorWidgetProps(
  campaign: RawPublicCampaign | null,
  org: string,
  dark = false,
  themeStyle: WidgetThemeStyle = 'system',
  brandPrimary?: string | null,
  updatedIso: string = new Date().toISOString()
): DonorWidgetProps {
  const resolvedOrg = org || defaultBrandName();
  const resolvedPrimary = brandPrimary || ACTIVE_TENANT?.primaryColor;
  const updated = formatWidgetUpdated(updatedIso);

  if (!campaign) {
    return {
      org: resolvedOrg,
      scheme: defaultScheme(),
      themeStyle,
      brandPrimary: resolvedPrimary,
      campaignTitle: 'İyiliğe Ortak Olun',
      campaignSummary: 'Zekât, sadaka ve insani yardım bağışlarınızı güvenle ulaştırın.',
      collected: '₺0',
      target: '',
      remaining: '',
      percent: 0,
      hasTarget: false,
      summary: 'Zekât, sadaka ve insani yardım bağışlarınızı güvenle ulaştırın.',
      dark,
      updated,
      updatedAt: updatedIso,
    };
  }

  const currency = campaign.currency || 'TRY';
  const targetCents = Math.max(0, Number(campaign.target_cents ?? campaign.target_amount_cents ?? 0) || 0);
  const collectedCents = Math.max(0, Number(campaign.collected_cents ?? campaign.collected_amount_cents ?? 0) || 0);
  const showCollected = campaign.show_collected !== false;
  const hasTarget = targetCents > 0 && showCollected;
  const rawPct =
    typeof campaign.percent === 'number'
      ? campaign.percent
      : typeof campaign.progress_percentage === 'number'
        ? campaign.progress_percentage
        : hasTarget
          ? (collectedCents * 100) / Math.max(1, targetCents)
          : 0;
  const percent = hasTarget ? Math.min(100, Math.max(0, Math.round(rawPct))) : 0;
  const collected = money(collectedCents, currency);
  const target = hasTarget ? money(targetCents, currency) : '';
  const remaining = hasTarget ? money(Math.max(0, targetCents - collectedCents), currency) : '';
  const title = (campaign.display_name || campaign.title || 'Güncel Kampanya').trim();
  const summary = hasTarget
    ? `${collected} / ${target}`
    : showCollected && collectedCents > 0
      ? `Toplanan: ${collected}`
      : (campaign.summary || 'Bağış ve zekât katkılarınızla iyiliği büyütün.').trim();

  return {
    org: resolvedOrg,
    scheme: defaultScheme(),
    themeStyle,
    brandPrimary: resolvedPrimary,
    campaignId: campaign.id,
    campaignSlug: campaign.slug,
    campaignTitle: title,
    campaignSummary: campaign.summary || undefined,
    collected,
    target,
    remaining,
    percent,
    hasTarget,
    summary,
    dark,
    updated,
    updatedAt: updatedIso,
  };
}

export const DEFAULT_DONOR_WIDGET_PROPS: DonorWidgetProps = {
  org: defaultBrandName(),
  scheme: defaultScheme(),
  themeStyle: 'system',
  brandPrimary: ACTIVE_TENANT?.primaryColor,
  campaignTitle: 'İyiliğe Ortak Olun',
  campaignSummary: 'Zekât, sadaka ve insani yardım bağışlarınızı güvenle ulaştırın.',
  collected: '₺0',
  target: '',
  remaining: '',
  percent: 0,
  hasTarget: false,
  summary: 'Zekât, sadaka ve insani yardım bağışlarınızı güvenle ulaştırın.',
  dark: false,
  updated: '',
};

export const SIGNED_OUT: WidgetProps = {
  org: defaultBrandName(),
  scheme: defaultScheme(),
  themeStyle: 'system',
  brandPrimary: ACTIVE_TENANT?.primaryColor,
  total: '—',
  monthTotal: '—',
  monthCount: '0 bağış',
  weekTotal: '—',
  count: 'Giriş yapın',
  change: '',
  changeLabel: '',
  up: true,
  unreadCount: 0,
  channels: [],
  otherCurrencies: '',
  sparkline: [],
  lines: [],
  waiting: '',
  waitingCount: 0,
  waitingTotal: '—',
  transfers: [],
  tasksOpen: 0,
  tasksOverdue: 0,
  tasks: [],
  campaign: null,
  dark: false,
  updated: '',
  signedOut: true,
};
