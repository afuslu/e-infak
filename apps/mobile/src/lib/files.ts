import { Platform } from 'react-native';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import {
  absoluteApiUrl,
  ApiError,
  apiBlob,
  authHeader,
  dfBlob,
  donorAuthHeader,
  ensureFreshDonorToken,
  ensureFreshPlatformToken,
  ensureFreshToken,
  pfBlob,
  platformAuthHeader,
  Query,
} from './api';

function safePdfName(filename: string): string {
  const cleaned = filename.replace(/[\\/]+/g, '_').replace(/[^a-zA-Z0-9._-]/g, '_');
  return cleaned.toLowerCase().endsWith('.pdf') ? cleaned : `${cleaned}.pdf`;
}

async function downloadAndSharePdf(url: string, filename: string, headers: Record<string, string>): Promise<void> {
  const safe = safePdfName(filename);
  const target = new File(Paths.cache, safe);
  if (target.exists) target.delete();
  const file = await File.downloadFileAsync(url, target, { headers });
  const bytes = await file.bytes();
  // Sunucu 4xx/5xx JSON döndürdüyse bozuk .pdf paylaşmak yerine gerçek hatayı fırlat.
  if (bytes.length < 5 || bytes[0] !== 0x25 || bytes[1] !== 0x50 || bytes[2] !== 0x44 || bytes[3] !== 0x46) {
    let msg = 'PDF dosyası indirilemedi.';
    try {
      const parsed = JSON.parse(await file.text());
      if (parsed?.detail) msg = String(parsed.detail);
    } catch {}
    if (file.exists) file.delete();
    throw new ApiError(400, msg);
  }
  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(file.uri, { mimeType: 'application/pdf', dialogTitle: safe });
  }
}

/** Kimlik doğrulamalı bir PDF'i indirir; tarayıcıda yeni sekmede açar, cihazda paylaşım sayfasını açar. */
export async function openPdf(path: string, filename: string, query?: Query): Promise<void> {
  if (Platform.OS === 'web') {
    const blob = await apiBlob(path, query);
    const url = URL.createObjectURL(blob);
    globalThis.open?.(url, '_blank');
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    return;
  }
  await ensureFreshToken();
  await downloadAndSharePdf(absoluteApiUrl(path, query), filename, authHeader());
}

/** Platform operatörü oturumuyla PDF indirir/paylaşır (`/api/v1/platform` altı). */
export async function openPlatformPdf(path: string, filename: string, query?: Query): Promise<void> {
  if (Platform.OS === 'web') {
    const blob = await pfBlob(path, query);
    const url = URL.createObjectURL(blob);
    globalThis.open?.(url, '_blank');
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    return;
  }
  await ensureFreshPlatformToken();
  await downloadAndSharePdf(absoluteApiUrl(`/platform${path}`, query), filename, platformAuthHeader());
}

/** Bağışçı oturumuyla PDF indirir/paylaşır (`/api/v1/portal` altı). */
export async function openDonorPdf(path: string, filename: string, query?: Query): Promise<void> {
  if (Platform.OS === 'web') {
    const blob = await dfBlob(path, query);
    const url = URL.createObjectURL(blob);
    globalThis.open?.(url, '_blank');
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    return;
  }
  await ensureFreshDonorToken();
  await downloadAndSharePdf(absoluteApiUrl(`/portal${path}`, query), filename, donorAuthHeader());
}
