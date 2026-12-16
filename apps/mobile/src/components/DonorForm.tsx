/** Shared pieces of the donor app's form screens (yardım başvurusu, formlar, kampanya başlat). */
import React from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View, type TextInputProps } from 'react-native';
import { CheckCircle2 } from 'lucide-react-native';
import { useBrandColors } from '@/components/IddefChrome';
import { radius, space } from '@/theme';

export function FormScreen({ title, sub, children }: { title: string; sub?: string; children: React.ReactNode }) {
  return (
    <KeyboardAvoidingView style={s.root} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={{ padding: space.lg, gap: space.md, paddingBottom: 48 }} keyboardShouldPersistTaps="handled">
        <View style={s.card}>
          <Text style={s.title}>{title}</Text>
          {sub ? <Text style={s.sub}>{sub}</Text> : null}
          {children}
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

export function Field({ label, required, ...input }: { label: string; required?: boolean } & TextInputProps) {
  return (
    <View style={{ gap: 4 }}>
      <Text style={s.label}>{label}{required ? ' *' : ''}</Text>
      <TextInput placeholderTextColor="#94A3B8" accessibilityLabel={label} {...input}
        style={[s.input, input.multiline ? { minHeight: 96, textAlignVertical: 'top' } : null]} />
    </View>
  );
}

export function Toggle({ label, value, onChange }: { label: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <Pressable onPress={() => onChange(!value)} style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }} accessibilityRole="switch" accessibilityState={{ checked: value }}>
      <Switch value={value} onValueChange={onChange} />
      <Text style={[s.sub, { flex: 1 }]}>{label}</Text>
    </Pressable>
  );
}

export function Choices({ label, required, options, value, onChange }: { label: string; required?: boolean; options: [string, string][]; value: string; onChange: (v: string) => void }) {
  const { primary } = useBrandColors();
  return (
    <View style={{ gap: 6 }}>
      <Text style={s.label}>{label}{required ? ' *' : ''}</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
        {options.map(([k, text]) => {
          const on = value === k;
          return (
            <Pressable key={k} onPress={() => onChange(on ? '' : k)} accessibilityRole="button" accessibilityState={{ selected: on }}
              style={[s.chip, on && { backgroundColor: primary, borderColor: primary }]}>
              <Text style={{ fontSize: 13, fontWeight: '700', color: on ? '#FFFFFF' : '#334155' }}>{text}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

export function ErrorBox({ text }: { text: string | null }) {
  return text ? <View style={s.errBox}><Text style={s.errText}>{text}</Text></View> : null;
}

export function SubmitButton({ label, busy, onPress }: { label: string; busy: boolean; onPress: () => void }) {
  const { primary } = useBrandColors();
  return (
    <Pressable onPress={onPress} disabled={busy} accessibilityRole="button" style={[s.btn, { backgroundColor: primary, opacity: busy ? 0.6 : 1 }]}>
      {busy ? <ActivityIndicator color="#FFFFFF" /> : <Text style={s.btnText}>{label}</Text>}
    </Pressable>
  );
}

export function Done({ title, text, extra }: { title: string; text: string; extra?: string }) {
  return (
    <View style={[s.root, { padding: space.lg }]}>
      <View style={[s.card, { alignItems: 'center', backgroundColor: '#ECFDF5', borderColor: '#A7F3D0' }]}>
        <CheckCircle2 size={40} color="#059669" />
        <Text style={s.title}>{title}</Text>
        <Text style={[s.sub, { textAlign: 'center' }]}>{text}</Text>
        {extra ? <Text style={[s.sub, { fontSize: 12 }]}>{extra}</Text> : null}
      </View>
    </View>
  );
}

export const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#F6F8F7' },
  card: { backgroundColor: '#FFFFFF', borderRadius: 18, padding: space.md, borderWidth: 1, borderColor: '#E2E8F0', gap: 12 },
  title: { fontSize: 18, fontWeight: '800', color: '#0F172A' },
  sub: { fontSize: 13, color: '#64748B', lineHeight: 19 },
  label: { fontSize: 12, fontWeight: '700', color: '#334155' },
  input: { borderWidth: 1, borderColor: '#CBD5E1', borderRadius: radius.md, paddingHorizontal: 12, paddingVertical: 11, fontSize: 14, color: '#0F172A', backgroundColor: '#F8FAFC' },
  chip: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 99, borderWidth: 1, borderColor: '#CBD5E1', backgroundColor: '#FFFFFF' },
  errBox: { backgroundColor: '#FEF2F2', borderRadius: radius.md, padding: space.sm, borderWidth: 1, borderColor: '#FECACA' },
  errText: { color: '#B91C1C', fontSize: 13, fontWeight: '600' },
  btn: { minHeight: 48, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' },
  btnText: { color: '#FFFFFF', fontSize: 15, fontWeight: '800' },
});
