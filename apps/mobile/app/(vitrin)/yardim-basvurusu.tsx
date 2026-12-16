import React, { useState } from 'react';
import { Text } from 'react-native';
import { useMutation } from '@tanstack/react-query';
import { sendHelpRequest } from '@/api/public';
import { Choices, Done, ErrorBox, Field, FormScreen, SubmitButton, Toggle, s } from '@/components/DonorForm';
import { ApiError } from '@/lib/api';

const HOUSING: [string, string][] = [['rent', 'Kirada'], ['owner', 'Ev sahibi'], ['relative', 'Akraba yanında'], ['free', 'Ücretsiz / lojman'], ['other', 'Diğer']];
const EMPTY = { full_name: '', phone: '', national_id: '', city: '', district: '', neighborhood: '', address: '', household_size: '', income: '', housing_status: '', needs: '' };

/** Yardım başvurusu, as on the website's /yardim-basvurusu. */
export default function HelpRequestScreen() {
  const [f, setF] = useState(EMPTY);
  const [kvkk, setKvkk] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (k: keyof typeof EMPTY) => (v: string) => setF((x) => ({ ...x, [k]: v }));

  const send = useMutation({
    mutationFn: () => sendHelpRequest({
      full_name: f.full_name.trim(), phone: f.phone.trim(), national_id: f.national_id.trim() || null,
      city: f.city.trim(), district: f.district.trim(), neighborhood: f.neighborhood.trim() || null, address: f.address.trim(),
      household_size: Number(f.household_size),
      monthly_income_cents: f.income ? Math.round(Number(f.income.replace(',', '.')) * 100) : null,
      housing_status: f.housing_status || null, needs: f.needs.trim(), kvkk_accepted: kvkk, website: '',
    }),
    onError: (e) => {
      const status = e instanceof ApiError ? e.status : 0;
      setError(status === 429 ? 'Çok fazla deneme yapıldı, lütfen biraz sonra tekrar deneyin.'
        : status === 403 ? 'Kurumumuz şu an uygulama üzerinden yardım başvurusu almıyor. Lütfen bizi arayın.'
        : status === 422 ? 'Lütfen alanları kontrol edin (TC kimlik no 11 haneli olmalı).'
        : (e as Error)?.message || 'Başvuru gönderilemedi, lütfen tekrar deneyin.');
    },
  });

  const submit = () => {
    setError(null);
    if (f.full_name.trim().length < 3) return setError('Ad soyad yazın.');
    if (f.phone.replace(/\D/g, '').length < 10) return setError('Geçerli bir telefon yazın.');
    if (!f.city.trim() || !f.district.trim() || !f.address.trim()) return setError('İl, ilçe ve adres zorunludur.');
    if (!(Number(f.household_size) >= 1)) return setError('Hanedeki kişi sayısını yazın.');
    if (f.needs.trim().length < 10) return setError('İhtiyacınızı birkaç cümleyle anlatın.');
    if (!kvkk) return setError('Devam etmek için KVKK aydınlatma metnini onaylayın.');
    send.mutate();
  };

  if (send.isSuccess) {
    return <Done title="Başvurunuz alındı" text="Ekibimiz başvurunuzu inceleyip sizinle telefonla iletişime geçecek. Gerekirse ev ziyareti yapılacaktır." />;
  }
  return (
    <FormScreen title="Yardım Başvurusu" sub="Bilgileriniz yalnızca başvurunuzu değerlendirmek için kullanılır.">
      <Field label="Ad soyad" required value={f.full_name} onChangeText={set('full_name')} autoComplete="name" />
      <Field label="Telefon" required value={f.phone} onChangeText={set('phone')} keyboardType="phone-pad" placeholder="05xx xxx xx xx" />
      <Field label="TC kimlik no" value={f.national_id} onChangeText={set('national_id')} keyboardType="number-pad" maxLength={11} />
      <Field label="İl" required value={f.city} onChangeText={set('city')} />
      <Field label="İlçe" required value={f.district} onChangeText={set('district')} />
      <Field label="Mahalle" value={f.neighborhood} onChangeText={set('neighborhood')} />
      <Field label="Adres" required value={f.address} onChangeText={set('address')} multiline />
      <Field label="Hanedeki kişi sayısı" required value={f.household_size} onChangeText={set('household_size')} keyboardType="number-pad" />
      <Field label="Aylık hane geliri (₺)" value={f.income} onChangeText={set('income')} keyboardType="decimal-pad" />
      <Choices label="Konut durumu" options={HOUSING} value={f.housing_status} onChange={set('housing_status')} />
      <Field label="İhtiyacınız" required value={f.needs} onChangeText={set('needs')} multiline placeholder="Durumunuzu ve ihtiyacınızı kısaca anlatın" />
      <Toggle label="KVKK aydınlatma metnini okudum, kişisel verilerimin başvurumun değerlendirilmesi için işlenmesini onaylıyorum." value={kvkk} onChange={setKvkk} />
      <ErrorBox text={error} />
      <SubmitButton label="Başvuruyu Gönder" busy={send.isPending} onPress={submit} />
      <Text style={[s.sub, { fontSize: 11 }]}>Acil durumlarda kurumumuzu telefonla arayabilirsiniz.</Text>
    </FormScreen>
  );
}
