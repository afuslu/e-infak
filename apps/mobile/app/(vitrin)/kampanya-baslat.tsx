import React, { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { createFundraiser } from '@/api/public';
import { Done, ErrorBox, Field, FormScreen, SubmitButton } from '@/components/DonorForm';

/** Kendi iyilik kampanyanı başlat (peer fundraiser), as on the website's /kampanya-baslat. */
export default function StartFundraiserScreen() {
  const [title, setTitle] = useState('');
  const [story, setStory] = useState('');
  const [target, setTarget] = useState('1000');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [error, setError] = useState<string | null>(null);
  const send = useMutation({
    mutationFn: () => createFundraiser({
      title: title.trim(), story: story.trim(), target_lira: Math.max(500, Number(target) || 1000),
      organizer_name: name.trim(), organizer_phone: phone.trim() || undefined, organizer_email: email.trim() || undefined,
    }),
    onError: () => setError('Kampanya başvurusu gönderilemedi. Lütfen tüm alanları kontrol edip tekrar deneyin.'),
  });

  if (send.isSuccess) return <Done title="Başvurunuz Alındı!" text={send.data.message} extra={`Kampanya kodu: ${send.data.slug}`} />;
  const submit = () => {
    setError(null);
    if (title.trim().length < 5) return setError('Başlık en az 5 karakter olmalı.');
    if (story.trim().length < 10) return setError('Kampanyanızı birkaç cümleyle anlatın.');
    if (name.trim().length < 2) return setError('Adınızı yazın.');
    if (!(Number(target) >= 500)) return setError('Hedef en az 500 ₺ olmalı.');
    send.mutate();
  };
  return (
    <FormScreen title="Kendi İyilik Kampanyanı Başlat"
      sub="Doğum gününüz, özel bir gününüz veya bir sevdiğinizin hatırası adına kendi bağış kampanyanızı oluşturun, çevrenizle paylaşın.">
      <Field label="Kampanya başlığı" required value={title} onChangeText={setTitle} maxLength={160} placeholder="Örn. Merhum Babam Adına Su Kuyusu" />
      <Field label="Adınız soyadınız" required value={name} onChangeText={setName} autoComplete="name" />
      <Field label="Telefon" value={phone} onChangeText={setPhone} keyboardType="phone-pad" />
      <Field label="E-posta" value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" />
      <Field label="Hedef tutar (₺)" required value={target} onChangeText={setTarget} keyboardType="number-pad" />
      <Field label="Hikâyeniz" required value={story} onChangeText={setStory} multiline maxLength={2000} placeholder="Neden bu kampanyayı başlatıyorsunuz?" />
      <ErrorBox text={error} />
      <SubmitButton label="Kampanyamı Başlat" busy={send.isPending} onPress={submit} />
    </FormScreen>
  );
}
