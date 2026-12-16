import React, { useState } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useMutation, useQuery } from '@tanstack/react-query';
import { fetchSiteForm, submitSiteForm, type SiteFormField } from '@/api/public';
import { Choices, Done, ErrorBox, Field, FormScreen, SubmitButton, Toggle, s } from '@/components/DonorForm';

const KEYBOARD: Partial<Record<SiteFormField['type'], 'email-address' | 'phone-pad' | 'decimal-pad'>> = {
  email: 'email-address', phone: 'phone-pad', number: 'decimal-pad',
};

/** One site form, filled in the app; the server checks every field again. */
export default function SiteFormScreen() {
  const { slug } = useLocalSearchParams<{ slug: string }>();
  const { data: form, isLoading, error: loadError } = useQuery({ queryKey: ['public', 'form', slug], queryFn: () => fetchSiteForm(String(slug)), enabled: !!slug });
  const [data, setData] = useState<Record<string, string | boolean>>({});
  const [error, setError] = useState<string | null>(null);
  const set = (k: string) => (v: string | boolean) => setData((d) => ({ ...d, [k]: v }));
  const send = useMutation({
    mutationFn: () => submitSiteForm(String(slug), data),
    onError: (e) => setError((e as Error)?.message || 'Gönderilemedi, lütfen tekrar deneyin.'),
  });

  if (isLoading) return <View style={[s.root, { justifyContent: 'center' }]}><ActivityIndicator /></View>;
  if (!form) return <View style={[s.root, { padding: 24 }]}><Text style={s.errText}>{loadError ? 'Form bulunamadı.' : ''}</Text></View>;
  if (send.isSuccess) return <Done title={form.title} text={send.data?.message || form.success_message || 'Teşekkürler, bilgileriniz alındı.'} />;

  const submit = () => {
    setError(null);
    const missing = form.fields.find((f) => f.required && (f.type === 'checkbox' ? !data[f.key] : !String(data[f.key] ?? '').trim()));
    if (missing) return setError(`${missing.label}: zorunlu`);
    send.mutate();
  };

  return (
    <>
      <Stack.Screen options={{ title: form.title }} />
      <FormScreen title={form.title} sub={form.description || undefined}>
        {form.fields.map((f) => {
          const value = data[f.key];
          if (f.type === 'checkbox') return <Toggle key={f.key} label={`${f.label}${f.required ? ' *' : ''}`} value={!!value} onChange={set(f.key)} />;
          if (f.type === 'select' || f.type === 'radio') {
            return <Choices key={f.key} label={f.label} required={f.required} options={f.options.map((o) => [o, o])} value={String(value ?? '')} onChange={set(f.key)} />;
          }
          return (
            <Field key={f.key} label={f.label} required={f.required} value={String(value ?? '')} onChangeText={set(f.key)}
              placeholder={f.placeholder || (f.type === 'date' ? 'GG.AA.YYYY' : undefined)} multiline={f.type === 'textarea'}
              keyboardType={KEYBOARD[f.type]} autoCapitalize={f.type === 'email' ? 'none' : undefined} />
          );
        })}
        <ErrorBox text={error} />
        <SubmitButton label={form.submit_label || 'Gönder'} busy={send.isPending} onPress={submit} />
      </FormScreen>
    </>
  );
}
