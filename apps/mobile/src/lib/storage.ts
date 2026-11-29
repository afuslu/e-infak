import { Platform } from 'react-native';
import { File, Paths } from 'expo-file-system';
import * as SecureStore from 'expo-secure-store';

// Cihazda SecureStore (Keychain / Keystore); tarayıcı önizlemesinde localStorage.
const web = Platform.OS === 'web';

function cacheFileName(key: string): string {
  const safe = key.replace(/[^a-zA-Z0-9._-]/g, '_');
  return `${safe}.cache.json`;
}

export async function getItem(key: string): Promise<string | null> {
  try {
    if (web) {
      return globalThis.localStorage?.getItem(key) ?? null;
    }
    return await SecureStore.getItemAsync(key);
  } catch {
    return null;
  }
}

export async function setItem(key: string, value: string): Promise<void> {
  try {
    if (web) {
      globalThis.localStorage?.setItem(key, value);
      return;
    }
    await SecureStore.setItemAsync(key, value);
  } catch {
    // SecureStore / localStorage erişim veya boyut hatasında sessizce geçilir.
  }
}

export async function removeItem(key: string): Promise<void> {
  try {
    if (web) {
      globalThis.localStorage?.removeItem(key);
      return;
    }
    await SecureStore.deleteItemAsync(key);
  } catch {
    // Sessizce geçilir.
  }
}

/**
 * 2048-byte SecureStore sınırına takılmayan yerel dosya önbelleği (cihazda Paths.document, web'de localStorage).
 * Büyük JSON verileri (ör. einfak_widget_props) için kullanılır.
 */
export async function getFileCache(key: string): Promise<string | null> {
  try {
    if (web) {
      return globalThis.localStorage?.getItem(key) ?? null;
    }
    const file = new File(Paths.document, cacheFileName(key));
    if (!file.exists) return null;
    return await file.text();
  } catch {
    return null;
  }
}

export async function setFileCache(key: string, value: string): Promise<void> {
  try {
    if (web) {
      globalThis.localStorage?.setItem(key, value);
      return;
    }
    const file = new File(Paths.document, cacheFileName(key));
    file.write(value);
  } catch {
    // Dosya sistemi veya localStorage hatasında sessizce geçilir.
  }
}

/**
 * Widget verisi eskiden SecureStore'daydı (2 KB sınırı); dosya yoksa bir kez eski kayıttan okunur.
 */
export async function getWidgetCache(key: string): Promise<string | null> {
  const fromFile = await getFileCache(key);
  if (fromFile) return fromFile;
  return getItem(key).catch(() => null);
}

export async function removeFileCache(key: string): Promise<void> {
  try {
    if (web) {
      globalThis.localStorage?.removeItem(key);
      return;
    }
    const file = new File(Paths.document, cacheFileName(key));
    if (file.exists) {
      file.delete();
    }
  } catch {
    // Sessizce geçilir.
  }
}
