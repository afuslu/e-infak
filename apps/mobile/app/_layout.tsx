import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Platform, StyleSheet, Text, View } from 'react-native';
import { Stack, useRouter } from 'expo-router';
import * as Notifications from 'expo-notifications';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { QueryClient, QueryClientProvider, useQueryClient } from '@tanstack/react-query';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { Lock, WifiOff } from 'lucide-react-native';
import { AuthProvider, useAuth } from '@/context/AuthContext';
import { CartProvider } from '@/context/CartContext';
import { ToastHost } from '@/components/toast';
import { Btn, Loading } from '@/components/ui';
import { ForcePassword } from '@/components/ForcePassword';
import { authenticate, biometricEnabled } from '@/lib/biometric';
import { ACTIVE_TENANT, isWhiteLabel } from '@/config/tenant';
import { claimNotification, useLastNotificationData } from '@/lib/lastNotification';
import { openNotificationTarget } from '@/lib/notificationRoute';
import { registerPush, setupNotificationHandler, watchPushTokenRefresh } from '@/lib/notifications';
import { getItem, setItem } from '@/lib/storage';
import { font, space, ThemeProvider, useTheme } from '@/theme';

const KEY_DONOR_ASKED = 'einfak_donor_push_asked';

/** Bağışçı oturumunda HAKDER vitrininden çıkılmadan da push kaydı ve tıklama yönlendirmesi çalışsın. */
function DonorPushEffect() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { donorMe } = useAuth();
  const last = useLastNotificationData();

  useEffect(() => {
    if (Platform.OS === 'web' || donorMe?.push_opt_out) return;
    (async () => {
      const asked = await getItem(KEY_DONOR_ASKED);
      await registerPush(!asked, 'donor').catch(() => undefined);
      if (!asked) await setItem(KEY_DONOR_ASKED, '1');
    })();
    const stopTokenWatch = watchPushTokenRefresh('donor');
    const received = Notifications.addNotificationReceivedListener(() => {
      queryClient.invalidateQueries({ queryKey: ['donor'] });
    });
    return () => {
      stopTokenWatch();
      received.remove();
    };
  }, [queryClient, donorMe?.push_opt_out]);

  useEffect(() => {
    if (Platform.OS === 'web' || !last) return;
    if (!claimNotification(last.id)) return;
    openNotificationTarget(router, last.data, last.actionId, 'donor');
  }, [last, router]);

  return null;
}

// Açılış görseli, oturum ve kilit durumu belli olana kadar kalır; arada boş ekran görünmez.
SplashScreen.preventAutoHideAsync().catch(() => {});
setupNotificationHandler();

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      retry: (count, error: any) => count < 1 && !(error?.status >= 400 && error?.status < 500),
    },
  },
});

function Gate() {
  const { status, mode, me, platformMe, reload, signOut } = useAuth();
  const { colors } = useTheme();
  const [locked, setLocked] = useState(false);
  const [lockChecked, setLockChecked] = useState(false);
  const away = useRef<number | null>(null);

  const unlock = useCallback(async () => {
    if (await authenticate()) setLocked(false);
  }, []);

  // Açılışta ve arka plandan dönüşte (30 sn'den uzun) biyometrik kilit.
  useEffect(() => {
    if (status !== 'signedIn') {
      setLocked(false);
      setLockChecked(false);
      return;
    }
    let alive = true;
    biometricEnabled().catch(() => false).then((on) => {
      if (!alive) return;
      if (on) {
        setLocked(true);
        unlock();
      }
      setLockChecked(true);
    });
    const subscription = AppState.addEventListener('change', async (state) => {
      if (state === 'background') away.current = Date.now();
      if (state === 'active' && away.current && Date.now() - away.current > 30_000 && (await biometricEnabled())) {
        setLocked(true);
        unlock();
      }
      if (state === 'active') away.current = null;
    });
    return () => {
      alive = false;
      subscription.remove();
    };
  }, [status, unlock]);

  const ready = status === 'signedOut' || status === 'offline' || (status === 'signedIn' && lockChecked);
  useEffect(() => {
    if (ready) SplashScreen.hideAsync().catch(() => {});
  }, [ready]);
  // Ağ yavaşsa açılış görseli takılı kalmasın.
  useEffect(() => {
    const timer = setTimeout(() => SplashScreen.hideAsync().catch(() => {}), 6000);
    return () => clearTimeout(timer);
  }, []);

  // Bağlantı gelince kayıtlı oturumla kendiliğinden devam eder.
  useEffect(() => {
    if (status !== 'offline') return;
    const retry = () => reload().catch(() => {});
    const timer = setInterval(retry, 10_000);
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') retry();
    });
    return () => {
      clearInterval(timer);
      subscription.remove();
    };
  }, [status, reload]);

  if (!ready) {
    return (
      <View style={[styles.center, { backgroundColor: colors.bg }]}>
        <Loading />
      </View>
    );
  }
  if (status === 'offline') {
    return (
      <View style={[styles.center, { backgroundColor: colors.bg }]}>
        <WifiOff size={44} color={colors.muted} />
        <Text style={[styles.lockTitle, { color: colors.text }]}>Bağlantı kurulamadı</Text>
        <Text style={[styles.lockText, { color: colors.muted }]}>Oturumunuz açık. İnternet gelince kaldığınız yerden devam edilir.</Text>
        <Btn title="Tekrar dene" onPress={() => reload().catch(() => {})} />
        <Btn title="Çıkış yap" variant="ghost" onPress={() => signOut()} />
      </View>
    );
  }
  if (locked) {
    const brandName = ACTIVE_TENANT?.name || 'e-İnfak';
    return (
      <View style={[styles.center, { backgroundColor: colors.bg }]}>
        <Lock size={44} color={colors.primary} />
        <Text style={[styles.lockTitle, { color: colors.text }]}>{brandName} kilitli</Text>
        <Text style={[styles.lockText, { color: colors.muted }]}>Devam etmek için kimliğinizi doğrulayın.</Text>
        <Btn title="Kilidi aç" onPress={unlock} />
        <Btn title="Çıkış yap / Şifre ile gir" variant="ghost" onPress={() => signOut()} />
      </View>
    );
  }
  if (status === 'signedIn' && (me?.must_change_password || platformMe?.must_change_password)) return <ForcePassword />;
  const whiteLabel = isWhiteLabel();
  const showVitrin = (status === 'signedIn' && mode === 'donor') || (status !== 'signedIn' && whiteLabel);
  return (
    <>
      {status === 'signedIn' && mode === 'donor' ? <DonorPushEffect /> : null}
      <Stack screenOptions={{ headerShown: false }}>
        <Stack.Protected guard={status === 'signedIn' && mode === 'platform'}>
          <Stack.Screen name="(platform)" />
        </Stack.Protected>
        <Stack.Protected guard={status === 'signedIn' && mode === 'tenant'}>
          <Stack.Screen name="(app)" />
        </Stack.Protected>
        <Stack.Protected guard={showVitrin}>
          <Stack.Screen name="(vitrin)" />
        </Stack.Protected>
        <Stack.Protected guard={status === 'signedIn' && mode === 'donor'}>
          <Stack.Screen name="(donor)" />
        </Stack.Protected>
        <Stack.Protected guard={status !== 'signedIn'}>
          <Stack.Screen
            name="login"
            options={whiteLabel ? { presentation: 'modal' } : undefined}
          />
        </Stack.Protected>
      </Stack>
    </>
  );
}

function ThemedRoot() {
  const { dark } = useTheme();
  return (
    <>
      <StatusBar style={dark ? 'light' : 'dark'} />
      <Gate />
      <ToastHost />
    </>
  );
}

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <ThemeProvider>
        <QueryClientProvider client={queryClient}>
          <AuthProvider>
            <CartProvider>
              <ThemedRoot />
            </CartProvider>
          </AuthProvider>
        </QueryClientProvider>
      </ThemeProvider>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: space.md, padding: space.xl },
  lockTitle: { fontSize: font.xl, fontWeight: '700' },
  lockText: { fontSize: font.md, textAlign: 'center', marginBottom: space.sm },
});
