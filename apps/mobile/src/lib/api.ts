import { Platform } from 'react-native';
import { ACTIVE_TENANT } from '@/config/tenant';
import { getItem, removeItem, setItem } from './storage';

// Kurum çözümlemesi: istekler platform adresine gider, backend kurumu Bearer token'daki
// kullanıcıdan bulur (services/backend/app/middleware/tenant.py). Kullanıcı girişte bir
// "kurum adresi" verdiyse istekler o adrese gider ve kurum Host üzerinden çözülür.
const PLATFORM_HOST = process.env.EXPO_PUBLIC_API_HOST || ACTIVE_TENANT?.host || 'e-infak.org';
const FIXED_URL = process.env.EXPO_PUBLIC_API_URL || '';
const DEV_PROXY = __DEV__ && Platform.OS === 'web' && process.env.EXPO_PUBLIC_DEV_PROXY === '1';

const KEY_ACCESS = 'einfak_access_token';
const KEY_REFRESH = 'einfak_refresh_token';
const KEY_HOST = 'einfak_tenant_host';
const KEY_PLATFORM_TOKEN = 'einfak_platform_token';
const KEY_PLATFORM_REFRESH = 'einfak_platform_refresh_token';
const KEY_SIM_ORG = 'einfak_simulating_org';
const KEY_DONOR_ACCESS = 'einfak_donor_access_token';
const KEY_DONOR_REFRESH = 'einfak_donor_refresh_token';
const KEY_REMEMBER = 'einfak_remembered_login';

export type SimOrg = { id: string; name: string; slug: string };
export type RememberedLogin = {
  remember: boolean;
  identifier?: string;
  host?: string;
  donorContact?: string;
};

let accessToken: string | null = null;
let refreshToken: string | null = null;
let platformToken: string | null = null;
let platformRefresh: string | null = null;
let donorAccessToken: string | null = null;
let donorRefreshToken: string | null = null;
let simulatingOrg: SimOrg | null = null;
let host: string = PLATFORM_HOST;
let onSessionLost: (() => void) | null = null;

export class ApiError extends Error {
  status: number;
  code?: string;
  data?: any;
  constructor(status: number, message: string, code?: string, data?: any) {
    super(message);
    this.status = status;
    this.code = code;
    this.data = data;
  }
}

export function setSessionLostHandler(handler: (() => void) | null) {
  onSessionLost = handler;
}

export function cleanHost(value: string): string {
  const cleaned = value.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
  if (cleaned && !cleaned.includes('.') && cleaned !== 'localhost') {
    // Kısa ad her zaman platformun alt alanıdır; kuruma özel uygulamada PLATFORM_HOST derneğin kendi adresidir.
    return `${cleaned}.e-infak.org`;
  }
  return cleaned;
}

export async function loadRememberedLogin(): Promise<RememberedLogin> {
  const raw = await getItem(KEY_REMEMBER);
  if (!raw) return { remember: true };
  try {
    const parsed = JSON.parse(raw);
    return {
      remember: parsed?.remember !== false,
      identifier: typeof parsed?.identifier === 'string' ? parsed.identifier : undefined,
      host: typeof parsed?.host === 'string' ? parsed.host : undefined,
      donorContact: typeof parsed?.donorContact === 'string' ? parsed.donorContact : undefined,
    };
  } catch {
    return { remember: true };
  }
}

export async function saveRememberedLogin(data: RememberedLogin): Promise<void> {
  if (!data.remember) {
    await setItem(KEY_REMEMBER, JSON.stringify({ remember: false }));
    return;
  }
  const current = await loadRememberedLogin();
  const next: RememberedLogin = {
    remember: true,
    identifier: data.identifier !== undefined ? data.identifier : current.identifier,
    host: data.host !== undefined ? data.host : current.host,
    donorContact: data.donorContact !== undefined ? data.donorContact : current.donorContact,
  };
  await setItem(KEY_REMEMBER, JSON.stringify(next));
}

export function currentHost() {
  return host;
}

export function webBase(): string {
  return `https://${host}`;
}

function baseFor(targetHost: string): string {
  if (DEV_PROXY) return `/__api/${targetHost}/api/v1`;
  if (FIXED_URL) return FIXED_URL.replace(/\/$/, '');
  return `https://${targetHost}/api/v1`;
}

function base(): string {
  return baseFor(host);
}

/** Aktif kurumun API kökü (oturumsuz çağrılar için). */
export function apiBase(): string {
  return base();
}

export async function loadSession(): Promise<boolean> {
  accessToken = await getItem(KEY_ACCESS);
  refreshToken = await getItem(KEY_REFRESH);
  platformToken = await getItem(KEY_PLATFORM_TOKEN);
  platformRefresh = await getItem(KEY_PLATFORM_REFRESH);
  donorAccessToken = await getItem(KEY_DONOR_ACCESS);
  donorRefreshToken = await getItem(KEY_DONOR_REFRESH);
  const simRaw = await getItem(KEY_SIM_ORG);
  if (simRaw) {
    try { simulatingOrg = JSON.parse(simRaw); } catch { simulatingOrg = null; }
  } else {
    simulatingOrg = null;
  }
  host = (await getItem(KEY_HOST)) || PLATFORM_HOST;
  return !!(refreshToken || platformToken || donorRefreshToken);
}

export function getAuthMode(): 'platform' | 'tenant' | 'donor' | null {
  if (accessToken && (refreshToken || simulatingOrg)) return 'tenant';
  if (platformToken) return 'platform';
  if (donorAccessToken || donorRefreshToken) return 'donor';
  if (refreshToken) return 'tenant';
  return null;
}

export function getSimulatingOrg(): SimOrg | null {
  return simulatingOrg;
}

async function saveTokens(access: string, refresh: string) {
  accessToken = access;
  refreshToken = refresh;
  await setItem(KEY_ACCESS, access);
  await setItem(KEY_REFRESH, refresh);
}

async function saveDonorTokens(access: string, refresh: string) {
  donorAccessToken = access;
  donorRefreshToken = refresh;
  await setItem(KEY_DONOR_ACCESS, access);
  await setItem(KEY_DONOR_REFRESH, refresh);
}

export async function clearSession() {
  accessToken = null;
  refreshToken = null;
  platformToken = null;
  platformRefresh = null;
  donorAccessToken = null;
  donorRefreshToken = null;
  simulatingOrg = null;
  host = PLATFORM_HOST;
  await Promise.all([
    removeItem(KEY_ACCESS),
    removeItem(KEY_REFRESH),
    removeItem(KEY_HOST),
    removeItem(KEY_PLATFORM_TOKEN),
    removeItem(KEY_PLATFORM_REFRESH),
    removeItem(KEY_SIM_ORG),
    removeItem(KEY_DONOR_ACCESS),
    removeItem(KEY_DONOR_REFRESH),
  ]);
}

/** FastAPI hata gövdesini (detail: metin | liste | nesne) tek bir Türkçe mesaja çevirir. */
export function errorMessage(body: any, status: number): { message: string; code?: string } {
  const detail = body?.detail ?? body;
  if (typeof detail === 'string' && detail) return { message: translate(detail) };
  if (Array.isArray(detail)) {
    const parts = detail.map((d) => (typeof d === 'string' ? d : d?.msg)).filter(Boolean);
    if (parts.length) return { message: parts.join('\n') };
  }
  if (detail && typeof detail === 'object') {
    const code = typeof detail.code === 'string' ? detail.code : undefined;
    if (code === 'feature_not_in_plan') return { message: detail.message || 'Bu özellik kurumunuzun paketinde yok.', code };
    const text = detail.message || detail.detail || detail.error;
    if (typeof text === 'string') return { message: text, code };
  }
  if (status === 403) return { message: 'Bu işlem için yetkiniz yok.' };
  if (status === 404) return { message: 'Kayıt bulunamadı.' };
  if (status === 429) return { message: 'Çok fazla deneme yapıldı. Lütfen biraz bekleyin.' };
  if (status >= 500) return { message: 'Sunucu hatası. Lütfen tekrar deneyin.' };
  return { message: `İşlem tamamlanamadı (${status}).` };
}

function translate(text: string): string {
  if (text === 'Organization not found' || text === 'Organization not found or inactive') return 'Kurum bulunamadı ya da etkin değil.';
  if (text === 'Not authenticated' || text === 'Could not validate credentials') return 'Oturum doğrulanamadı.';
  return text;
}

async function parse(response: Response): Promise<any> {
  const text = await response.text();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

type Refresh = 'ok' | 'rejected' | 'unreachable';
let refreshing: Promise<Refresh> | null = null;

/** Yalnızca sunucu anahtarı reddederse oturum biter; ağ kesintisi ya da sunucu hatası oturumu silmez. */
async function exchange(path: string, token: string | null, save: (access: string, refresh: string) => Promise<void>): Promise<Refresh> {
  if (!token) return 'rejected';
  try {
    const response = await fetch(`${base()}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refresh_token: token, remember: true }),
    });
    if (response.status === 401 || response.status === 403) return 'rejected';
    if (!response.ok) return 'unreachable';
    const data = await response.json();
    if (!data?.access_token || !data?.refresh_token) return 'unreachable';
    if (path === '/auth/refresh' && token !== refreshToken) return 'unreachable';
    await save(data.access_token, data.refresh_token);
    return 'ok';
  } catch {
    return 'unreachable';
  }
}

const unreachable = () => new ApiError(0, 'Sunucuya ulaşılamadı. İnternet bağlantınızı kontrol edin.');

/** Eşzamanlı 401'lerde tek yenileme yapılır. */
function refreshOnce(): Promise<Refresh> {
  if (!refreshing) {
    refreshing = exchange('/auth/refresh', refreshToken, saveTokens).finally(() => {
      refreshing = null;
    });
  }
  return refreshing;
}

export type Query = Record<string, string | number | boolean | null | undefined>;

export function queryString(query?: Query): string {
  if (!query) return '';
  const parts: string[] = [];
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === null || value === '') continue;
    parts.push(`${encodeURIComponent(key)}=${encodeURIComponent(String(value))}`);
  }
  return parts.length ? `?${parts.join('&')}` : '';
}

type Options = { method?: string; body?: unknown; query?: Query; auth?: boolean; validSession?: () => boolean };

async function send(path: string, options: Options, retry: boolean): Promise<Response> {
  const checkSession = () => {
    if (options.validSession && !options.validSession()) throw new ApiError(401, 'Oturum değişti.');
  };
  checkSession();
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';
  if (options.auth !== false && accessToken) headers.Authorization = `Bearer ${accessToken}`;
  let response: Response;
  try {
    response = await fetch(`${base()}${path}${queryString(options.query)}`, {
      method: options.method || 'GET',
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });
  } catch {
    throw new ApiError(0, 'Sunucuya ulaşılamadı. İnternet bağlantınızı kontrol edin.');
  }
  if (response.status === 401 && options.auth !== false && retry) {
    checkSession();
    if (simulatingOrg) {
      try {
        await renewSimulationOnce(simulatingOrg.id);
        return send(path, options, false);
      } catch (err: any) {
        if (!err?.status || err.status >= 500) throw unreachable();
        throw err;
      }
    }
    const renewed = await refreshOnce();
    checkSession();
    if (renewed === 'ok') return send(path, options, false);
    if (renewed === 'unreachable') throw unreachable();
    await clearSession();
    onSessionLost?.();
    throw new ApiError(401, 'Oturumunuz sona erdi. Lütfen yeniden giriş yapın.');
  }
  return response;
}

/** `/api/v1` altındaki bir yola istek atar; yol `/` ile başlar. */
export async function api<T = any>(path: string, options: Options = {}): Promise<T> {
  const response = await send(path, options, true);
  const body = await parse(response);
  if (!response.ok) {
    const { message, code } = errorMessage(body, response.status);
    throw new ApiError(response.status, message, code, body);
  }
  return body as T;
}

/** `/api/v1/admin-features` altındaki yollar için kısayol. */
export const af = <T = any>(path: string, options: Options = {}) => api<T>(`/admin-features${path}`, options);

/** Kimlik doğrulamalı dosya indirme (ör. makbuz PDF). Blob döner. */
export async function apiBlob(path: string, query?: Query): Promise<Blob> {
  const response = await send(path, { query }, true);
  if (!response.ok) {
    const { message, code } = errorMessage(await parse(response), response.status);
    throw new ApiError(response.status, message, code);
  }
  return response.blob();
}

export function authHeader(): Record<string, string> {
  return accessToken ? { Authorization: `Bearer ${accessToken}` } : {};
}

export function platformAuthHeader(): Record<string, string> {
  return platformToken ? { Authorization: `Bearer ${platformToken}` } : {};
}

export function donorAuthHeader(): Record<string, string> {
  return donorAccessToken ? { Authorization: `Bearer ${donorAccessToken}` } : {};
}

export async function updatePlatformToken(token: string): Promise<void> {
  platformToken = token;
  await setItem(KEY_PLATFORM_TOKEN, token);
}

export async function pfBlob(path: string, query?: Query): Promise<Blob> {
  const headers: Record<string, string> = {};
  if (platformToken) headers.Authorization = `Bearer ${platformToken}`;
  let response: Response;
  try {
    response = await fetch(`${base()}/platform${path}${queryString(query)}`, { headers });
  } catch {
    throw new ApiError(0, 'Sunucuya ulaşılamadı. İnternet bağlantınızı kontrol edin.');
  }
  if (!response.ok) {
    const { message, code } = errorMessage(await parse(response), response.status);
    throw new ApiError(response.status, message, code);
  }
  return response.blob();
}

export async function dfBlob(path: string, query?: Query): Promise<Blob> {
  const headers: Record<string, string> = {};
  if (donorAccessToken) headers.Authorization = `Bearer ${donorAccessToken}`;
  let response: Response;
  try {
    response = await fetch(`${base()}/portal${path}${queryString(query)}`, { headers });
  } catch {
    throw new ApiError(0, 'Sunucuya ulaşılamadı. İnternet bağlantınızı kontrol edin.');
  }
  if (!response.ok) {
    const { message, code } = errorMessage(await parse(response), response.status);
    throw new ApiError(response.status, message, code);
  }
  return response.blob();
}

export function absoluteApiUrl(path: string, query?: Query): string {
  return `${base()}${path}${queryString(query)}`;
}

/** Access token'ı tazeler (dosya indirmeden önce süresi dolmuş olabilir). */
export async function ensureFreshToken(): Promise<void> {
  await api('/auth/me');
}

export async function ensureFreshPlatformToken(): Promise<void> {
  await pf('/me');
}

export async function ensureFreshDonorToken(): Promise<void> {
  await df('/me/profile');
}

export const MULTI_ORG_MESSAGE = 'birden fazla kurumda';

export async function login(emailOrPhone: string, password: string, tenantHost?: string, totpCode?: string): Promise<void> {
  const nextHost = tenantHost ? cleanHost(tenantHost) : PLATFORM_HOST;
  let response: Response;
  try {
    response = await fetch(`${baseFor(nextHost)}/auth/login`, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: emailOrPhone.trim(),
        password,
        remember: true,
        ...(totpCode?.trim() ? { totp_code: totpCode.trim() } : {}),
      }),
    });
  } catch {
    throw unreachable();
  }
  const data = await parse(response);
  if (!response.ok) {
    const { message, code } = errorMessage(data, response.status);
    throw new ApiError(response.status, message, code, data);
  }
  host = nextHost;
  platformToken = null;
  platformRefresh = null;
  donorAccessToken = null;
  donorRefreshToken = null;
  simulatingOrg = null;
  await Promise.all([
    removeItem(KEY_PLATFORM_TOKEN),
    removeItem(KEY_PLATFORM_REFRESH),
    removeItem(KEY_SIM_ORG),
    removeItem(KEY_DONOR_ACCESS),
    removeItem(KEY_DONOR_REFRESH),
  ]);
  await saveTokens(data.access_token, data.refresh_token);
  if (host !== PLATFORM_HOST) await setItem(KEY_HOST, host);
  else await removeItem(KEY_HOST);
}

/** Platform operatörü (/api/v1/platform/auth/login) girişi. */
export async function platformLogin(email: string, password: string, totpCode?: string): Promise<void> {
  let response: Response;
  try {
    response = await fetch(`${baseFor(PLATFORM_HOST)}/platform/auth/login`, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: email.trim(),
        password,
        remember: true,
        ...(totpCode?.trim() ? { totp_code: totpCode.trim() } : {}),
      }),
    });
  } catch {
    throw new ApiError(0, 'Sunucuya ulaşılamadı. İnternet bağlantınızı kontrol edin.');
  }
  const body = await parse(response);
  if (!response.ok) {
    const { message, code } = errorMessage(body, response.status);
    throw new ApiError(response.status, message, code, body);
  }
  host = PLATFORM_HOST;
  accessToken = null;
  refreshToken = null;
  donorAccessToken = null;
  donorRefreshToken = null;
  simulatingOrg = null;
  platformToken = body.access_token;
  platformRefresh = body.refresh_token ?? null;
  if (platformRefresh) await setItem(KEY_PLATFORM_REFRESH, platformRefresh);
  await Promise.all([
    removeItem(KEY_ACCESS),
    removeItem(KEY_REFRESH),
    removeItem(KEY_HOST),
    removeItem(KEY_SIM_ORG),
    removeItem(KEY_DONOR_ACCESS),
    removeItem(KEY_DONOR_REFRESH),
    setItem(KEY_PLATFORM_TOKEN, body.access_token),
  ]);
}

let donorRefreshing: Promise<Refresh> | null = null;

function refreshDonorOnce(): Promise<Refresh> {
  if (!donorRefreshing) {
    donorRefreshing = exchange('/portal/refresh', donorRefreshToken, saveDonorTokens).finally(() => {
      donorRefreshing = null;
    });
  }
  return donorRefreshing;
}

/** Bağışçı doğrulama kodu gönderimi (/api/v1/portal/send-otp). Kurum adı zorunlu değildir; backend otomatik bulur. */
export async function sendDonorOtp(contact: string, tenantHost?: string): Promise<{ channel: 'sms' | 'email'; message: string }> {
  const nextHost = tenantHost?.trim() ? cleanHost(tenantHost) : PLATFORM_HOST;
  const trimmed = contact.trim();
  const isEmail = trimmed.includes('@');
  let response: Response;
  try {
    response = await fetch(`${baseFor(nextHost)}/portal/send-otp`, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify(isEmail ? { email: trimmed } : { phone: trimmed }),
    });
  } catch {
    throw new ApiError(0, 'Sunucuya ulaşılamadı. İnternet bağlantınızı kontrol edin.');
  }
  const body = await parse(response);
  if (!response.ok) {
    const { message, code } = errorMessage(body, response.status);
    throw new ApiError(response.status, message, code, body);
  }
  host = nextHost;
  return {
    channel: body?.channel === 'email' ? 'email' : 'sms',
    message: body?.message || 'Doğrulama kodu gönderildi.',
  };
}

/** Bağışçı şifreli girişi (/api/v1/portal/login). */
export async function loginDonorPassword(identifier: string, password: string, tenantHost?: string): Promise<void> {
  const nextHost = tenantHost?.trim() ? cleanHost(tenantHost) : PLATFORM_HOST;
  let response: Response;
  try {
    response = await fetch(`${baseFor(nextHost)}/portal/login`, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: identifier.trim(), password }),
    });
  } catch {
    throw new ApiError(0, 'Sunucuya ulaşılamadı. İnternet bağlantınızı kontrol edin.');
  }
  const body = await parse(response);
  if (!response.ok) {
    const { message, code } = errorMessage(body, response.status);
    throw new ApiError(response.status, message, code, body);
  }
  host = nextHost;
  accessToken = null;
  refreshToken = null;
  platformToken = null;
  platformRefresh = null;
  simulatingOrg = null;
  await Promise.all([
    removeItem(KEY_ACCESS),
    removeItem(KEY_REFRESH),
    removeItem(KEY_PLATFORM_TOKEN),
    removeItem(KEY_PLATFORM_REFRESH),
    removeItem(KEY_SIM_ORG),
  ]);
  if (host !== PLATFORM_HOST) await setItem(KEY_HOST, host);
  else await removeItem(KEY_HOST);
  await saveDonorTokens(body.access_token, body.refresh_token);
}

/** Bağışçı doğrulama kodu onayı (/api/v1/portal/verify-otp). */
export async function verifyDonorOtp(contact: string, otpCode: string, tenantHost?: string): Promise<void> {
  const nextHost = tenantHost?.trim() ? cleanHost(tenantHost) : PLATFORM_HOST;
  const trimmed = contact.trim();
  const isEmail = trimmed.includes('@');
  let response: Response;
  try {
    response = await fetch(`${baseFor(nextHost)}/portal/verify-otp`, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...(isEmail ? { email: trimmed } : { phone: trimmed }),
        code: otpCode.trim(),
      }),
    });
  } catch {
    throw new ApiError(0, 'Sunucuya ulaşılamadı. İnternet bağlantınızı kontrol edin.');
  }
  const body = await parse(response);
  if (!response.ok) {
    const { message, code } = errorMessage(body, response.status);
    throw new ApiError(response.status, message, code, body);
  }
  host = nextHost;
  accessToken = null;
  refreshToken = null;
  platformToken = null;
  platformRefresh = null;
  simulatingOrg = null;
  await Promise.all([
    removeItem(KEY_ACCESS),
    removeItem(KEY_REFRESH),
    removeItem(KEY_PLATFORM_TOKEN),
    removeItem(KEY_PLATFORM_REFRESH),
    removeItem(KEY_SIM_ORG),
  ]);
  if (host !== PLATFORM_HOST) await setItem(KEY_HOST, host);
  else await removeItem(KEY_HOST);
  await saveDonorTokens(body.access_token, body.refresh_token);
}

/** Bağışçı Portalı API (/api/v1/portal/...) istekleri. */
export const df = <T = any>(path: string, options: Options = {}) => donorCall<T>(`/portal${path}`, options);

/**
 * Herkese açık vitrin istekleri. Ortak uygulama platform adresine bağlandığı için kurum yalnızca
 * oturumdaki anahtardan bulunur; bu yüzden oturum varsa anahtar eklenir. Misafir anahtarsız gider.
 * Açık bir ucun hatası oturumu hiçbir zaman kapatmaz; bunu yalnızca oturum uçları yapar.
 */
export async function pub<T = any>(path: string, options: Options = {}, retry = true): Promise<T> {
  const mode = getAuthMode();
  const token = mode === 'donor' ? donorAccessToken : mode === 'tenant' ? accessToken : null;
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;
  let response: Response;
  try {
    response = await fetch(`${base()}${path}${queryString(options.query)}`, {
      method: options.method || 'GET',
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });
  } catch {
    throw unreachable();
  }
  if (response.status === 401 && retry && (mode === 'donor' || mode === 'tenant')) {
    if ((await (mode === 'donor' ? refreshDonorOnce() : refreshOnce())) === 'ok') return pub<T>(path, options, false);
  }
  const body = await parse(response);
  if (!response.ok) {
    const { message, code } = errorMessage(body, response.status);
    throw new ApiError(response.status, message, code, body);
  }
  return body as T;
}

async function donorCall<T = any>(path: string, options: Options = {}, retry = true): Promise<T> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';
  if (options.auth !== false && donorAccessToken) headers.Authorization = `Bearer ${donorAccessToken}`;
  let response: Response;
  try {
    response = await fetch(`${base()}${path}${queryString(options.query)}`, {
      method: options.method || 'GET',
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });
  } catch {
    throw new ApiError(0, 'Sunucuya ulaşılamadı. İnternet bağlantınızı kontrol edin.');
  }
  if (response.status === 401 && options.auth !== false && retry) {
    const renewed = await refreshDonorOnce();
    if (renewed === 'ok') return donorCall<T>(path, options, false);
    if (renewed === 'unreachable') throw unreachable();
    await clearSession();
    onSessionLost?.();
    throw new ApiError(401, 'Bağışçı oturumunuz sona erdi. Lütfen yeniden giriş yapın.');
  }
  const body = await parse(response);
  if (!response.ok) {
    const { message, code } = errorMessage(body, response.status);
    throw new ApiError(response.status, message, code, body);
  }
  return body as T;
}

let platformRefreshing: Promise<Refresh> | null = null;

function refreshPlatformOnce(): Promise<Refresh> {
  if (!platformRefreshing) {
    platformRefreshing = exchange('/platform/auth/refresh', platformRefresh, async (access, refresh) => {
      platformToken = access;
      platformRefresh = refresh;
      await Promise.all([setItem(KEY_PLATFORM_TOKEN, access), setItem(KEY_PLATFORM_REFRESH, refresh)]);
    }).finally(() => {
      platformRefreshing = null;
    });
  }
  return platformRefreshing;
}

/** Platform API (/api/v1/platform/...) istekleri. */
export async function pf<T = any>(path: string, options: Options = {}, retry = true): Promise<T> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';
  if (options.auth !== false && platformToken) headers.Authorization = `Bearer ${platformToken}`;
  let response: Response;
  try {
    response = await fetch(`${base()}/platform${path}${queryString(options.query)}`, {
      method: options.method || 'GET',
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });
  } catch {
    throw new ApiError(0, 'Sunucuya ulaşılamadı. İnternet bağlantınızı kontrol edin.');
  }
  const body = await parse(response);
  if (response.status === 401 && options.auth !== false) {
    const renewed = retry ? await refreshPlatformOnce() : 'rejected';
    if (renewed === 'ok') return pf<T>(path, options, false);
    if (renewed === 'unreachable') throw unreachable();
    await clearSession();
    onSessionLost?.();
    throw new ApiError(401, 'Platform oturumunuz sona erdi. Lütfen yeniden giriş yapın.');
  }
  if (!response.ok) {
    const { message, code } = errorMessage(body, response.status);
    throw new ApiError(response.status, message, code, body);
  }
  return body as T;
}

/** Platform operatörü seçili kurumun yönetici paneline simülasyon oturumu ile geçer. */
let renewingSimulation: Promise<SimOrg> | null = null;

/** Süresi dolan simülasyon belirteci tek istekle yenilenir; paralel 401'ler aynı yenilemeyi bekler. */
function renewSimulationOnce(orgId: string): Promise<SimOrg> {
  if (!renewingSimulation) {
    renewingSimulation = startOrgSimulation(orgId, true).finally(() => {
      renewingSimulation = null;
    });
  }
  return renewingSimulation;
}

export async function startOrgSimulation(orgId: string, renew = false): Promise<SimOrg> {
  const data = await pf<{ token: string; organization: SimOrg }>(`/organizations/${orgId}/support-session`, {
    method: 'POST',
    body: { inline: true, ...(renew ? { renew: true } : {}) },
  });
  accessToken = data.token;
  refreshToken = null;
  simulatingOrg = data.organization;
  host = PLATFORM_HOST;
  await Promise.all([
    setItem(KEY_ACCESS, data.token),
    removeItem(KEY_REFRESH),
    removeItem(KEY_HOST),
    setItem(KEY_SIM_ORG, JSON.stringify(data.organization)),
  ]);
  return data.organization;
}

export async function exitOrgSimulation(): Promise<void> {
  accessToken = null;
  refreshToken = null;
  simulatingOrg = null;
  host = PLATFORM_HOST;
  await Promise.all([removeItem(KEY_ACCESS), removeItem(KEY_REFRESH), removeItem(KEY_HOST), removeItem(KEY_SIM_ORG)]);
}
