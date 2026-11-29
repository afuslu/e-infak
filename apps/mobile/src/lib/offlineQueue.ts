import { Platform } from 'react-native';
import { File, Paths } from 'expo-file-system';
import { api, af, ApiError } from '@/lib/api';
import { dateTime, todayIso } from '@/lib/format';

const KEY_OFFLINE_QUEUE = 'einfak_offline_queue_v1';
export const KEY_CACHED_CAMPAIGNS = 'einfak_offline_campaigns_v1';

export type OfflineItem = {
  id: string;
  kind: 'receipt' | 'money_box_collection';
  label: string;
  endpoint: string;
  useAf: boolean;
  body: Record<string, any>;
  created_at: string;
  last_error?: string;
  /** Kaydı kuyruğa ekleyen oturum (`kurum:kullanıcı`); başka hesapla açılan oturum bu kaydı göndermez. */
  owner?: string;
  /** Sunucu kalıcı olarak reddetti (doğrulama, silinmiş kalem): otomatik yeniden denenmez. */
  rejected?: boolean;
};

let currentOwner: string | null = null;

/**
 * Çevrimdışı makbuz günler sonra senkron olabilir: tahsilat günü korunur.
 * Geriye tarihli makbuz yetkisi olmayan personelde sunucu geçmiş tarihi reddedeceği için
 * gün yalnız açıklamaya yazılır.
 */
export function stampOfflineReceipt<T extends { paid_on?: string; note?: string }>(body: T, canBackdate: boolean): T {
  const stamp = `Sahada çevrimdışı alındı: ${dateTime(new Date().toISOString())}`;
  return {
    ...body,
    paid_on: body.paid_on || (canBackdate ? todayIso() : undefined),
    note: [body.note, stamp].filter(Boolean).join(' · '),
  };
}

/** AuthContext oturum değiştikçe çağırır; personel oturumu yoksa null. */
export function setOfflineOwner(owner: string | null) {
  currentOwner = owner;
}

/** Eski sürümde sahipsiz eklenen kayıtlar o cihazın mevcut oturumuna ait sayılır. */
const isMine = (item: OfflineItem) => !!currentOwner && (!item.owner || item.owner === currentOwner);

async function readAllQueue(): Promise<OfflineItem[]> {
  return readOfflineJson<OfflineItem[]>(KEY_OFFLINE_QUEUE, []);
}

/** 401/403/408/429 geçicidir (oturum, zaman aşımı, hız sınırı); diğer 4xx kalıcı rettir. */
function isPermanentRejection(e: unknown): boolean {
  if (!(e instanceof ApiError)) return false;
  return e.status >= 400 && e.status < 500 && ![401, 403, 408, 429].includes(e.status);
}

/** SecureStore 2048-byte limitine takılmadan yerel dosya (veya web localStorage) depolaması. */
export async function readOfflineJson<T>(key: string, fallback: T): Promise<T> {
  try {
    if (Platform.OS === 'web') {
      const raw = globalThis.localStorage?.getItem(key);
      return raw ? (JSON.parse(raw) as T) : fallback;
    }
    const file = new File(Paths.document, `${key}.json`);
    if (!file.exists) return fallback;
    const raw = await file.text();
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

export async function writeOfflineJson(key: string, value: unknown): Promise<void> {
  const raw = JSON.stringify(value);
  if (Platform.OS === 'web') {
    globalThis.localStorage?.setItem(key, raw);
    return;
  }
  const file = new File(Paths.document, `${key}.json`);
  file.write(raw);
}

/** Bu oturuma ait bekleyen kayıtlar. */
export async function listOfflineQueue(): Promise<OfflineItem[]> {
  return (await readAllQueue()).filter(isMine);
}

/** Bu cihazda başka bir hesabın (veya kurumun) gönderilmemiş kayıt sayısı. */
export async function countForeignOfflineItems(): Promise<number> {
  return (await readAllQueue()).filter((item) => !isMine(item)).length;
}

export async function enqueueOffline(
  item: Omit<OfflineItem, 'id' | 'created_at'>
): Promise<OfflineItem> {
  if (!currentOwner) throw new Error('Çevrimdışı kayıt için personel oturumu gerekli.');
  const list = await readAllQueue();
  const next: OfflineItem = {
    ...item,
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    created_at: new Date().toISOString(),
    owner: currentOwner,
  };
  // FIFO sırası korunur: sahada kesilen makbuzlar kronolojik sırayla sunucuya gönderilir.
  await writeOfflineJson(KEY_OFFLINE_QUEUE, [...list, next]);
  return next;
}

export async function hasPendingOfflineQueue(): Promise<boolean> {
  const list = await listOfflineQueue();
  return list.length > 0;
}

export async function removeOfflineItem(id: string): Promise<void> {
  const list = await readAllQueue();
  await writeOfflineJson(KEY_OFFLINE_QUEUE, list.filter((i) => i.id !== id || !isMine(i)));
}

/** Çıkışta bu oturumun kuyruğu ve kampanya önbelleği silinir; başka hesapların kayıtları korunur. */
export async function clearOfflineData(): Promise<void> {
  try {
    const list = await readAllQueue();
    await writeOfflineJson(KEY_OFFLINE_QUEUE, list.filter((i) => !isMine(i)));
    await writeOfflineJson(KEY_CACHED_CAMPAIGNS, []);
  } catch {
    // Sessizce geçilir.
  }
}

let activeSync: Promise<{ synced: number; failed: number }> | null = null;

/** `includeRejected`: kullanıcı elle "Senkronize et" dediğinde reddedilenler de bir kez daha denenir. */
export async function syncOfflineQueue(
  { includeRejected = false }: { includeRejected?: boolean } = {},
): Promise<{ synced: number; failed: number }> {
  if (activeSync) return activeSync;
  activeSync = (async () => {
    const snapshot = (await listOfflineQueue()).filter((item) => includeRejected || !item.rejected);
    if (!snapshot.length) return { synced: 0, failed: 0 };

    const syncedIds = new Set<string>();
    const errors = new Map<string, string>();
    const rejectedIds = new Set<string>();

    for (const item of snapshot) {
      try {
        if (item.useAf) {
          await af(item.endpoint, { method: 'POST', body: item.body });
        } else {
          await api(item.endpoint, { method: 'POST', body: item.body });
        }
        syncedIds.add(item.id);
      } catch (e: any) {
        errors.set(item.id, e?.message || 'Bağlantı hatası');
        if (isPermanentRejection(e)) rejectedIds.add(item.id);
        // Sunucuya ulaşılamıyorsa kalan kayıtları denemek yalnız zaman kaybıdır.
        if (e instanceof ApiError && e.status === 0) break;
      }
    }

    // Senkronizasyon sürerken eklenen yeni kayıtları kaybetmemek için güncel listeyi yeniden oku.
    const latest = await readAllQueue();
    const remaining = latest
      .filter((item) => !syncedIds.has(item.id))
      .map((item) => (errors.has(item.id)
        ? { ...item, last_error: errors.get(item.id), rejected: rejectedIds.has(item.id) }
        : item));

    await writeOfflineJson(KEY_OFFLINE_QUEUE, remaining);
    return { synced: syncedIds.size, failed: errors.size };
  })();
  try {
    return await activeSync;
  } finally {
    activeSync = null;
  }
}
