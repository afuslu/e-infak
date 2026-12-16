import React from 'react';
import { ActivityIndicator, Pressable, ScrollView, Text, View } from 'react-native';
import { Href, useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { ChevronRight, FileText } from 'lucide-react-native';
import { fetchSiteForms } from '@/api/public';
import { useBrandColors } from '@/components/IddefChrome';
import { s } from '@/components/DonorForm';
import { space } from '@/theme';

/** Forms the organisation built in Web Sitesi → Form (gönüllü, burs, etkinlik kaydı…). */
export default function FormsScreen() {
  const router = useRouter();
  const { primary } = useBrandColors();
  const { data, isLoading, error } = useQuery({ queryKey: ['public', 'forms'], queryFn: fetchSiteForms });
  return (
    <ScrollView style={s.root} contentContainerStyle={{ padding: space.lg, gap: space.sm }}>
      {isLoading ? <ActivityIndicator color={primary} /> : null}
      {error ? <Text style={s.errText}>Formlar yüklenemedi.</Text> : null}
      {data && !data.length ? <Text style={s.sub}>Şu an doldurulabilecek bir form yok.</Text> : null}
      {data?.map((f) => (
        <Pressable key={f.slug} onPress={() => router.push(`/(vitrin)/form/${f.slug}` as Href)} accessibilityRole="button"
          style={[s.card, { flexDirection: 'row', alignItems: 'center' }]}>
          <FileText size={22} color={primary} />
          <View style={{ flex: 1 }}>
            <Text style={[s.title, { fontSize: 15 }]}>{f.title}</Text>
            {f.description ? <Text style={s.sub} numberOfLines={2}>{f.description}</Text> : null}
          </View>
          <ChevronRight size={18} color="#94A3B8" />
        </Pressable>
      ))}
    </ScrollView>
  );
}
