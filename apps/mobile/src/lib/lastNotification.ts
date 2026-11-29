/** Web önizlemesi: push yoktur. Telefonda lastNotification.native.ts kullanılır. */
export function useLastNotificationData(): {
  id: string;
  data: Record<string, any> | undefined;
  actionId?: string;
} | null {
  return null;
}

const claimed = new Set<string>();

/**
 * Bir bildirim dokunuşu uygulama ömrü boyunca yalnız bir kez işlenir. Son dokunuş kalıcı tutulduğu için
 * mod değişince (simülasyon, yeniden giriş) yeni açılan yerleşim aynı dokunuşu tekrar açmasın.
 */
export function claimNotification(id: string): boolean {
  if (claimed.has(id)) return false;
  claimed.add(id);
  return true;
}
