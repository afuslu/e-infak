import React from 'react';
import { ActivityIndicator, RefreshControl, ScrollView, Text, View } from 'react-native';
import { useQueryClient } from '@tanstack/react-query';
import { IddefBottomBar, IddefHeader } from '@/components/IddefChrome';
import { Blocks } from './blocks';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { resolveMediaUrl } from '@/api/public';
import { useBrand, usePreview } from './useAppDesign';
import { onColor } from './types';

/** Tasarımdaki bir sayfa: üst bar, bloklar, sekmeler. */
export function PageScreen({ pageId }: { pageId: string }) {
  const b = useBrand();
  const client = useQueryClient();
  const [refreshing, setRefreshing] = React.useState(false);
  const page = b.design.pages.find((p) => p.id === pageId);
  const insets = useSafeAreaInsets();
  const preview = usePreview();
  const [scrolled, setScrolled] = React.useState(false);
  // Şeffaf bar yalnız sayfa renkli bir hero ile başlıyorsa üste biner; kaydırınca ana renge döner.
  const first = page?.blocks[0];
  const look = first?.props?.look || 'brand';
  const overlay = b.ready && b.design.header.style === 'transparent' && first?.type === 'hero' && ['brand', 'image', 'glass'].includes(look);
  const photo = overlay && look !== 'brand' && !!resolveMediaUrl(first?.props?.image_url || b.site?.hero?.image_url, b.site?.url);
  const headerHeight = (preview ? 10 : insets.top + 8) + 44 + 12;
  const refresh = async () => {
    setRefreshing(true);
    b.refetch();
    await client.invalidateQueries({ queryKey: ['public'] }).catch(() => {});
    setRefreshing(false);
  };
  const header = (
    <View style={overlay ? { position: 'absolute', top: 0, left: 0, right: 0 } : undefined}>
      <IddefHeader title={pageId === 'home' ? undefined : page?.title} transparent={overlay && !scrolled} overlayInk={photo ? '#FFFFFF' : onColor(b.primary)} />
    </View>
  );
  return (
    <View style={{ flex: 1, backgroundColor: b.bg }}>
      {overlay ? null : header}
      {!b.ready ? <ActivityIndicator size="large" color={b.primary} style={{ marginTop: 60 }} /> : (
        <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingBottom: 118 }} showsVerticalScrollIndicator={false}
          onScroll={overlay ? (e) => setScrolled(e.nativeEvent.contentOffset.y > 24) : undefined} scrollEventThrottle={32}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={b.primary} progressViewOffset={overlay ? headerHeight : 0} />}>
          {page ? <Blocks blocks={page.blocks} heroTop={overlay ? headerHeight : 0} />
            : <Text style={{ padding: 32, textAlign: 'center', color: b.muted }}>Bu sayfa artık yayında değil.</Text>}
        </ScrollView>
      )}
      {overlay ? header : null}
      <IddefBottomBar page={pageId} />
    </View>
  );
}
