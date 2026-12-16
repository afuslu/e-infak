import React from 'react';
import { Stack, usePathname, useSegments } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useAuth } from '@/context/AuthContext';
import { onColor, type AppDesign } from '@/design/types';
import { useBrand } from '@/design/useAppDesign';
import { lightColors } from '@/theme';

/** Açık sayfanın ilk bloğu hero ise görünümü (şeffaf üst bar onun üstüne biner). */
function heroLook(design: AppDesign, pathname: string): string {
  const id = pathname === '/' ? 'home' : pathname.startsWith('/sayfa/') ? pathname.slice(7) : '';
  const first = design.pages.find((p) => p.id === id)?.blocks[0];
  return first?.type === 'hero' ? first.props?.look || 'brand' : '';
}

export default function VitrinLayout() {
  // Vitrinin renkleri kurumun temasından gelir; telefonun koyu/açık ayarı değiştirmez.
  const { primary, design, dark, bg, surface, text } = useBrand();
  const pathname = usePathname();
  // Üstüne bağışçı paneli veya giriş açıldığında çubuğu o ekranların teması belirler.
  const inVitrin = useSegments()[0] === '(vitrin)';
  const { status } = useAuth();
  const style = design.header.style;
  // Tam ekran ödeme ve renkli üst barlı ekranlarda saat/pil simgeleri üst barın rengine uyar.
  const colored = ['/', '/haberler', '/bagis-yap', '/sepet', '/hesabim', '/odeme'].includes(pathname) || pathname.startsWith('/sayfa');
  const lightBar = pathname === '/odeme' || (colored && style !== 'light' && style !== 'greeting' && onColor(primary) === '#FFFFFF')
    || (dark && (!colored || style === 'light' || style === 'greeting'))
    || (style === 'transparent' && ['image', 'glass'].includes(heroLook(design, pathname)))
    || (pathname === '/hesabim' && status === 'signedIn');
  return (
    <>
    {inVitrin ? <StatusBar style={lightBar ? 'light' : 'dark'} /> : null}
    <Stack
      screenOptions={{
        headerStyle: { backgroundColor: dark ? surface : lightColors.card },
        headerTintColor: dark ? text : primary,
        headerTitleStyle: { color: dark ? text : lightColors.text, fontWeight: '700' },
        headerBackTitle: 'Geri',
        headerShadowVisible: false,
        contentStyle: { backgroundColor: dark ? bg : '#F6F8F7' },
      }}
    >
      <Stack.Screen name="index" options={{ headerShown: false }} />
      <Stack.Screen name="sayfa/[id]" options={{ headerShown: false }} />
      <Stack.Screen name="haberler" options={{ headerShown: false }} />
      <Stack.Screen name="bagis-yap" options={{ headerShown: false }} />
      <Stack.Screen name="sepet" options={{ headerShown: false }} />
      <Stack.Screen name="hesabim" options={{ headerShown: false }} />
      <Stack.Screen name="kampanya/[slug]" options={{ title: 'Kampanya Detayı' }} />
      <Stack.Screen name="haber/[slug]" options={{ title: 'Haber Detayı' }} />
      <Stack.Screen name="odeme" options={{ headerShown: false, presentation: 'fullScreenModal' }} />
      <Stack.Screen name="odeme-sonuc" options={{ title: 'Bağış Sonucu', headerBackVisible: false, gestureEnabled: false }} />
      <Stack.Screen name="zekat" options={{ title: 'Zekat Hesapla' }} />
      <Stack.Screen name="iban" options={{ title: 'IBAN / Hesap Numaraları' }} />
      <Stack.Screen name="makbuz-dogrula" options={{ title: 'Makbuz Doğrula' }} />
      <Stack.Screen name="iletisim" options={{ title: 'Hakkımızda & İletişim' }} />
      <Stack.Screen name="yardim-basvurusu" options={{ title: 'Yardım Başvurusu' }} />
      <Stack.Screen name="formlar" options={{ title: 'Formlar' }} />
      <Stack.Screen name="form/[slug]" options={{ title: 'Form' }} />
      <Stack.Screen name="kampanya-baslat" options={{ title: 'Kampanya Başlat' }} />
    </Stack>
    </>
  );
}
