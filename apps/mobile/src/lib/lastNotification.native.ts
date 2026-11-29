import * as Notifications from 'expo-notifications';

/** Dokunulan son bildirim (uygulama kapalıyken açılanlar ve etkileşimli aksiyon butonları dahil). */
export function useLastNotificationData(): {
  id: string;
  data: Record<string, any> | undefined;
  actionId?: string;
} | null {
  const last = Notifications.useLastNotificationResponse();
  if (!last) return null;
  return {
    id: `${last.notification.request.identifier}:${last.actionIdentifier}`,
    data: last.notification.request.content.data as Record<string, any> | undefined,
    actionId: last.actionIdentifier === Notifications.DEFAULT_ACTION_IDENTIFIER ? undefined : last.actionIdentifier,
  };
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
