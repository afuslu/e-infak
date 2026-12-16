import React, { useEffect, useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, Text, TextInput, View } from 'react-native';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { af } from '@/lib/api';
import { dateTime } from '@/lib/format';
import { Btn, Notice, QueryView, useUi } from '@/components/ui';
import { notifyError } from '@/components/toast';
import { space, useTheme } from '@/theme';
import type { Conversation } from './index';

type Message = { id: string; direction: 'in' | 'out'; kind: string; body: string | null; template_name: string | null; status: string; error: string | null; created_at: string | null };
type Detail = Conversation & { messages: Message[]; donor: { id: string; name: string } | null };

/** Tek konuşma: mesajlar ve yanıt. 24 saat penceresi kapalıysa serbest metin gönderilemez (Meta kuralı). */
export default function WhatsAppConversation() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const ui = useUi();
  const router = useRouter();
  const { colors } = useTheme();
  const queryClient = useQueryClient();
  const scroll = useRef<ScrollView>(null);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const query = useQuery({ queryKey: ['wa-conversation', id], refetchInterval: 10_000, queryFn: () => af<Detail>(`/whatsapp/conversations/${id}`) });

  useEffect(() => {
    if (query.data?.unread_count) {
      af(`/whatsapp/conversations/${id}/read`, { method: 'POST' }).then(() => queryClient.invalidateQueries({ queryKey: ['wa-conversations'] })).catch(() => {});
    }
  }, [id, query.data?.unread_count, queryClient]);

  const send = async () => {
    if (!text.trim()) return;
    setBusy(true);
    try {
      await af(`/whatsapp/conversations/${id}/reply`, { method: 'POST', body: { kind: 'text', text: text.trim() } });
      setText('');
      await query.refetch();
      queryClient.invalidateQueries({ queryKey: ['wa-conversations'] });
    } catch (e) {
      notifyError(e);
    } finally {
      setBusy(false);
    }
  };

  const c = query.data;
  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: colors.bg }} behavior={Platform.OS === 'ios' ? 'padding' : undefined} keyboardVerticalOffset={90}>
      <Stack.Screen options={{ title: c ? c.donor_name || c.contact_name || c.phone : 'WhatsApp' }} />
      <ScrollView ref={scroll} contentContainerStyle={{ padding: space.md, gap: space.sm }} onContentSizeChange={() => scroll.current?.scrollToEnd({ animated: false })}>
        <QueryView query={query}>
          {(d) => (
            <>
              {d.donor ? <Btn title={`Bağışçı kartı: ${d.donor.name}`} variant="ghost" small onPress={() => router.push(`/bagisci/${d.donor!.id}`)} /> : null}
              {d.messages.map((m) => {
                const out = m.direction === 'out';
                return (
                  <View key={m.id} style={{ alignSelf: out ? 'flex-end' : 'flex-start', maxWidth: '85%', backgroundColor: out ? colors.primarySoft : colors.card,
                    borderRadius: 14, padding: 10, borderWidth: 1, borderColor: colors.line }}>
                    <Text style={ui.text}>{m.body || (m.template_name ? `Şablon: ${m.template_name}` : `[${m.kind}]`)}</Text>
                    <Text style={[ui.muted, { fontSize: 11, marginTop: 2 }]}>{dateTime(m.created_at)}{out ? ` · ${m.status}` : ''}</Text>
                    {m.error ? <Text style={{ color: colors.danger, fontSize: 11 }}>{m.error}</Text> : null}
                  </View>
                );
              })}
            </>
          )}
        </QueryView>
      </ScrollView>
      {c && !c.window_open ? <View style={{ padding: space.sm }}><Notice tone="warn" text="Son 24 saatte mesaj gelmedi: serbest metin gönderilemez, şablonla yazmak için web panelini kullanın." /></View> : null}
      {c?.opted_out ? <View style={{ padding: space.sm }}><Notice tone="warn" text="Bu kişi WhatsApp mesajlarını reddetti." /></View> : null}
      <View style={{ flexDirection: 'row', gap: space.sm, padding: space.sm, borderTopWidth: 1, borderColor: colors.line, backgroundColor: colors.card }}>
        <TextInput value={text} onChangeText={setText} placeholder="Mesaj yazın" placeholderTextColor={colors.muted} multiline editable={!!c?.window_open && !c?.opted_out}
          style={{ flex: 1, color: colors.text, maxHeight: 120, paddingHorizontal: 10, paddingVertical: 8, borderWidth: 1, borderColor: colors.line, borderRadius: 12 }} />
        <Btn title="Gönder" small loading={busy} disabled={!c?.window_open || !!c?.opted_out || !text.trim()} onPress={send} />
      </View>
    </KeyboardAvoidingView>
  );
}
