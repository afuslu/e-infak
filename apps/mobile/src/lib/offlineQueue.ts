import { Platform } from 'react-native';
import { File, Paths } from 'expo-file-system';
import { api, af, ApiError } from '@/lib/api';
import { dateTime, todayIso } from '@/lib/format';

const KEY_OFFLINE_QUEUE = 'einfak_offline_queue_v1';
const KEY_CACHED_CAMPAIGNS = 'einfak_offline_campaigns_v1';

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
export function stampOfflineReceipt<T extends { paid_on?: string; note?: string }>(
  body: T,
  canBackdate: boolean,
): T {
  const stamp = `Sahada çevrimdışı alındı: ${dateTime(new Date().toISOString())}`;
  return {
    ...body,
    paid_on: body.paid_on || (canBackdate ? todayIso() : undefined),
    note: [body.note, stamp].filter(Boolean).join(' · '),
  };
}

/** AuthContext oturum değiştikçe çağırır; personel oturumu yoksa null. */
export function setOfflineOwner(owner: string | null) {
  if (currentOwner !== owner) generation++;
  currentOwner = owner;
}

let generation = 0;
let writes = Promise.resolve();

export function campaignCacheKey() {
  return currentOwner ? KEY_CACHED_CAMPAIGNS + '_' + encodeURIComponent(currentOwner) : null;
}

function mutate<T>(action: (list: OfflineItem[]) => T): Promise<T> {
  const operation = writes.then(async () => {
    const list = await readAllQueue();
    const value = action(list);
    await writeOfflineJson(KEY_OFFLINE_QUEUE, list);
    return value;
  });
  writes = operation.then(
    () => {},
    () => {},
  );
  return operation;
}

async function readAllQueue(): Promise<OfflineItem[]> {
  const list = await readOfflineJson<OfflineItem[]>(KEY_OFFLINE_QUEUE, []);
  if (!Array.isArray(list) || list.some((i) => !i?.id || !i.body || !i.endpoint))
    throw new Error('Saha kayıtları okunamadı. Veri korunuyor.');
  return list;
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
      return raw === null ? fallback : (JSON.parse(raw) as T);
    }
    const file = new File(Paths.document, `${key}.json`);
    if (!file.exists) return fallback;
    const raw = await file.text();
    return raw === null ? fallback : (JSON.parse(raw) as T);
  } catch {
    if (key === KEY_OFFLINE_QUEUE) throw new Error('Saha kuyruğu okunamadı. Kayıtların üzerine yazılmadı.');
    return fallback;
  }
}

export async function writeOfflineJson(key: string, value: unknown): Promise<void> {
  const raw = JSON.stringify(value);
  if (Platform.OS === 'web') {
    globalThis.localStorage.setItem(key, raw);
    return;
  }
  const file = new File(Paths.document, `${key}.json`);
  if (key !== KEY_OFFLINE_QUEUE) {
    file.write(raw);
    return;
  }
  // Stage a complete replacement before touching the last committed queue.
  const staging = new File(Paths.document, key + '.next.json');
  staging.write(raw);
  staging.moveSync(file, { overwrite: true });
}

/** Bu oturuma ait bekleyen kayıtlar. */
export async function listOfflineQueue(): Promise<OfflineItem[]> {
  const session = generation;
  await writes;
  const rows = await readAllQueue();
  return session === generation && currentOwner ? rows.filter((i) => i.owner === currentOwner) : [];
}

/** Bu cihazda başka bir hesabın (veya kurumun) gönderilmemiş kayıt sayısı. */
export async function countForeignOfflineItems(): Promise<number> {
  await writes;
  return (await readAllQueue()).filter((item) => !item.owner || item.owner !== currentOwner).length;
}

export async function enqueueOffline(item: Omit<OfflineItem, 'id' | 'created_at'>): Promise<OfflineItem> {
  if (!currentOwner) throw new Error('Çevrimdışı kayıt için personel oturumu gerekli.');
  const next: OfflineItem = {
    ...item,
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    created_at: new Date().toISOString(),
    owner: currentOwner,
  };
  // FIFO sırası korunur: sahada kesilen makbuzlar kronolojik sırayla sunucuya gönderilir.
  return mutate((list) => {
    list.push(next);
    return next;
  });
}

export async function hasPendingOfflineQueue(): Promise<boolean> {
  const list = await listOfflineQueue();
  return list.length > 0;
}

export async function removeOfflineItem(id: string): Promise<void> {
  const owner = currentOwner;
  if (!owner) return;
  await mutate((list) => {
    const index = list.findIndex((i) => i.owner === owner && i.id === id);
    if (index !== -1) list.splice(index, 1);
  });
}

/** Yalnız açıkça istenen temizlik içindir. Çıkışta bekleyen tahsilatlar korunur. */
export async function clearOfflineData(): Promise<void> {
  const owner = currentOwner;
  const cache = campaignCacheKey();
  if (!owner || !cache) return;
  await mutate((list) => {
    for (let i = list.length - 1; i >= 0; i--) if (list[i].owner === owner) list.splice(i, 1);
  });
  await writeOfflineJson(cache, []);
}

export async function correctReceiptNames(id: string, names: string[]) {
  const owner = currentOwner;
  await mutate((list) => {
    const item = list.find((i) => i.owner === owner && i.id === id);
    if (
      !owner ||
      !item?.rejected ||
      item.kind !== 'receipt' ||
      activeSync ||
      names.length !== item.body.lines?.length ||
      !names.some((n) => n.trim())
    )
      throw new Error('Kayıt düzeltilemedi. Kuyruğu yenileyip tekrar deneyin.');
    item.body.lines = item.body.lines.map((line: Record<string, unknown>, i: number) => ({
      ...line,
      on_behalf_of: names[i].trim() || undefined,
    }));
    delete item.rejected;
    delete item.last_error;
  });
}

let activeSync: Promise<{ synced: number; failed: number }> | null = null;

/** `includeRejected`: kullanıcı elle "Senkronize et" dediğinde reddedilenler de bir kez daha denenir. */
export async function syncOfflineQueue({ includeRejected = false }: { includeRejected?: boolean } = {}): Promise<{
  synced: number;
  failed: number;
}> {
  if (activeSync) return activeSync;
  const owner = currentOwner;
  const session = generation;
  const validSession = () => !!owner && generation === session && currentOwner === owner;
  activeSync = (async () => {
    const snapshot = (await listOfflineQueue()).filter(
      (item) => item.owner === owner && (includeRejected || !item.rejected),
    );
    if (!snapshot.length) return { synced: 0, failed: 0 };

    const syncedIds = new Set<string>();
    const errors = new Map<string, string>();
    const rejectedIds = new Set<string>();

    for (const item of snapshot) {
      if (!validSession()) break;
      try {
        const send = item.useAf ? af : api;
        await send(item.endpoint, { method: 'POST', body: item.body, validSession });
        syncedIds.add(item.id);
      } catch (e: any) {
        errors.set(item.id, e?.message || 'Bağlantı hatası');
        if (isPermanentRejection(e)) rejectedIds.add(item.id);
        // Sunucuya ulaşılamıyorsa kalan kayıtları denemek yalnız zaman kaybıdır.
        if (e instanceof ApiError && e.status === 0) break;
      }
    }

    // Senkronizasyon sürerken eklenen yeni kayıtları kaybetmemek için güncel listeyi yeniden oku.
    await mutate((list) => {
      for (let i = list.length - 1; i >= 0; i--) {
        const item = list[i];
        if (item.owner !== owner) continue;
        if (syncedIds.has(item.id)) list.splice(i, 1);
        else if (errors.has(item.id)) {
          item.last_error = errors.get(item.id);
          item.rejected = rejectedIds.has(item.id);
        }
      }
    });
    return { synced: syncedIds.size, failed: errors.size };
  })();
  try {
    return await activeSync;
  } finally {
    activeSync = null;
  }
}
