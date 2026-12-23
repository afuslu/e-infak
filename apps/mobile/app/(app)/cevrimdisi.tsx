import React, { useCallback, useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';
import { Stack } from 'expo-router';
import { CloudOff, RefreshCw, Trash2 } from 'lucide-react-native';
import { api } from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import { can } from '@/lib/access';
import { dateTime, money, toCents } from '@/lib/format';
import {
  countForeignOfflineItems,
  enqueueOffline,
  campaignCacheKey,
  correctReceiptNames,
  listOfflineQueue,
  readOfflineJson,
  removeOfflineItem,
  stampOfflineReceipt,
  syncOfflineQueue,
  type OfflineItem,
} from '@/lib/offlineQueue';
import { Badge, Btn, Card, Empty, Field, ListItem, Notice, Screen, SectionTitle, Select } from '@/components/ui';
import { confirm, notify } from '@/components/toast';
import { space, useTheme } from '@/theme';

import { needsOnBehalf, type IntentCampaign } from '@/lib/campaignIntents';
import { offlineCampaigns } from '@/api/hooks';

type CampOption = IntentCampaign & {
  id: string;
  title: string;
  category: string | null;
  campaign_type?: string;
  required?: boolean;
};

export default function OfflineQueueScreen() {
  const { colors } = useTheme();
  const { access } = useAuth();
  const canCreate = can(access, 'receipts.create');
  const [items, setItems] = useState<OfflineItem[]>([]);
  const [foreignCount, setForeignCount] = useState(0);
  const [campaigns, setCampaigns] = useState<CampOption[]>([]);
  const [campaignId, setCampaignId] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [donorPhone, setDonorPhone] = useState('');
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');

  const [behalf, setBehalf] = useState('');
  const saveLock = React.useRef(false);
  const [saving, setSaving] = useState(false);
  const [editNames, setEditNames] = useState<Record<string, string[]>>({});
  const selected = campaigns.find((c) => c.id === campaignId);
  const required = selected?.required || needsOnBehalf(selected);

  const load = useCallback(async () => {
    const key = campaignCacheKey();
    if (!key) return;
    try {
      setItems(await listOfflineQueue());
      setForeignCount(await countForeignOfflineItems());
      const cached = await readOfflineJson<CampOption[]>(key, []);
      if (key !== campaignCacheKey()) return;
      if (cached.length) {
        setCampaigns(cached);
        setCampaignId((prev) => prev || cached[0]?.id || null);
      }
      try {
        const res = await api<{ items?: CampOption[] } | CampOption[]>('/campaigns', {
          query: { page_size: 500 },
        });
        const rows = Array.isArray(res) ? res : res.items || [];
        const fresh = await offlineCampaigns(rows, key);
        if (key !== campaignCacheKey()) return;
        setCampaigns(fresh);
        setCampaignId((prev) => (fresh.some((c) => c.id === prev) ? prev : (fresh[0]?.id ?? null)));
      } catch {
        // Çevrimdışıyken önbellekteki kalemler kullanılır.
      }
    } catch (e: any) {
      notify(e.message, 'error');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleSync = async () => {
    setSyncing(true);
    try {
      const res = await syncOfflineQueue({ includeRejected: true });
      const latest = await listOfflineQueue();
      await load();
      if (res.synced > 0 && res.failed === 0) {
        notify(`${res.synced} kayıt başarıyla sunucuya aktarıldı.`);
      } else if (res.synced > 0) {
        notify(`${res.synced} kayıt aktarıldı, ${res.failed} kayıt aktarılamadı.`, 'error');
      } else if (res.failed > 0) {
        const firstErr = latest.find((x) => x.last_error)?.last_error;
        notify(firstErr || 'Sunucuya ulaşılamadı, kayıtlar kuyrukta bekliyor.', 'error');
      }
    } catch (e: any) {
      notify(e.message, 'error');
    } finally {
      setSyncing(false);
    }
  };

  const handleSaveOffline = async () => {
    if (!canCreate) {
      notify('Makbuz kesme yetkiniz yok.', 'error');
      return;
    }
    if (saving || saveLock.current) return;
    if (!selected || selected.required === undefined) {
      notify('Kalemin zorunlu bilgileri doğrulanmadı. Bağlantı varken listeyi yenileyin.', 'error');
      return;
    }
    if (required && behalf.trim().length < 2) {
      notify('Bağışın kimin adına olduğunu yazın.', 'error');
      return;
    }
    const cents = toCents(amount);
    if (!firstName.trim() || !cents || !campaignId) {
      notify('Bağışçı adı, bağış kalemi ve tutar gereklidir.', 'error');
      return;
    }
    const idempotencyKey = `offline-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    const fullName = [firstName.trim(), lastName.trim()].filter(Boolean).join(' ');
    saveLock.current = true;
    setSaving(true);
    try {
      await enqueueOffline({
        kind: 'receipt',
        label: `${fullName} · ${money(cents, 'TRY')}`,
        endpoint: '/donations/manual',
        useAf: true,
        body: stampOfflineReceipt(
          {
            idempotency_key: idempotencyKey,
            donor: {
              first_name: firstName.trim(),
              last_name: lastName.trim() || undefined,
              phone: donorPhone.trim() || undefined,
            },
            lines: [
              {
                campaign_id: campaignId,
                on_behalf_of: behalf.trim() || undefined,
                amount_cents: cents,
                currency: 'TRY',
                quantity: 1,
              },
            ],
            currency: 'TRY',
            payment_method: 'cash',
            status: 'paid',
            note: note.trim() || undefined,
          },
          can(access, 'receipts.backdate'),
        ),
      });
      setBehalf('');
      setFirstName('');
      setLastName('');
      setDonorPhone('');
      setAmount('');
      setNote('');
      await load();
      notify('Çevrimdışı kuyruğa eklendi. İnternet gelince senkronize edebilirsiniz.');
    } catch (e: any) {
      notify(e.message, 'error');
    } finally {
      saveLock.current = false;
      setSaving(false);
    }
  };

  return (
    <Screen onRefresh={load}>
      <Stack.Screen options={{ title: 'Çevrimdışı Saha Kuyruğu' }} />
      {foreignCount > 0 ? (
        <Notice
          tone="warn"
          text={`Bu cihazda başka bir hesaba ait ${foreignCount} gönderilmemiş kayıt var. Hesabı doğrulanmayan kayıtlar gönderilmez.`}
        />
      ) : null}
      <Notice text="İnternet çekmeyen sahalarda elden bağış kayıtlarını burada biriktirebilir, bağlantı geldiğinde tek tıkla sunucuya aktarabilirsiniz." />

      <SectionTitle
        right={
          items.length > 0 ? (
            <Btn
              title="Senkronize Et"
              small
              loading={syncing}
              icon={<RefreshCw size={15} color={colors.white} />}
              onPress={handleSync}
            />
          ) : undefined
        }
      >
        Bekleyen Kayıtlar ({items.length})
      </SectionTitle>

      {items.length === 0 ? (
        <Card>
          <Empty title="Bekleyen kayıt yok" text="Tüm saha kayıtlarınız senkronize." />
        </Card>
      ) : (
        <Card style={{ padding: 0, overflow: 'hidden' }}>
          {items.map((item) => (
            <View key={item.id}>
              <ListItem
                title={item.label}
                subtitle={
                  item.rejected
                    ? `Sunucu reddetti: ${item.last_error}. Düzeltilemiyorsa silin; otomatik denenmez.`
                    : item.last_error
                      ? `Hata: ${item.last_error}`
                      : 'Gönderilmeyi bekliyor'
                }
                meta={dateTime(item.created_at)}
                left={<CloudOff size={18} color={colors.warn} />}
                right={
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    <Badge
                      label={item.rejected ? 'Reddedildi' : 'Bekliyor'}
                      tone={item.rejected ? 'danger' : 'warn'}
                    />
                    <Pressable
                      hitSlop={10}
                      accessibilityRole="button"
                      accessibilityLabel="Kaydı sil"
                      onPress={async () => {
                        if (await confirm('Kayıt silinsin mi?', item.label)) {
                          await removeOfflineItem(item.id);
                          await load();
                        }
                      }}
                    >
                      <Trash2 size={18} color={colors.danger} />
                    </Pressable>
                  </View>
                }
              />
              {canCreate && item.rejected && item.kind === 'receipt' && item.body.lines?.length ? (
                <View style={{ padding: space.md, gap: space.md }}>
                  {item.body.lines.map((line: any, i: number) => (
                    <Field
                      key={i}
                      label={String(i + 1) + '. kalem · Kimin adına'}
                      value={editNames[item.id]?.[i] ?? line.on_behalf_of ?? ''}
                      onChangeText={(value) => {
                        const names = [
                          ...(editNames[item.id] || item.body.lines.map((l: any) => l.on_behalf_of || '')),
                        ];
                        names[i] = value;
                        setEditNames({ ...editNames, [item.id]: names });
                      }}
                    />
                  ))}
                  <Btn
                    title="İsimleri düzelt ve kuyruğa al"
                    small
                    onPress={async () => {
                      try {
                        await correctReceiptNames(item.id, editNames[item.id] || []);
                        await load();
                      } catch (e: any) {
                        notify(e.message, 'error');
                      }
                    }}
                  />
                </View>
              ) : null}
            </View>
          ))}
        </Card>
      )}

      <SectionTitle>Hızlı Çevrimdışı Makbuz Ekle</SectionTitle>
      <Card style={{ gap: space.md }}>
        <Select
          label="Bağış Kalemi"
          value={campaignId}
          options={campaigns.map((c) => ({ value: c.id, label: c.title }))}
          onChange={setCampaignId}
          placeholder="Bağış kalemi seçin"
          searchable
        />
        <Field
          label={required ? 'Kimin adına (zorunlu)' : 'Kimin adına (isteğe bağlı)'}
          value={behalf}
          onChangeText={setBehalf}
        />
        <Field label="Bağışçı Adı" value={firstName} onChangeText={setFirstName} placeholder="Örn. Ahmet" />
        <Field
          label="Bağışçı Soyadı (opsiyonel)"
          value={lastName}
          onChangeText={setLastName}
          placeholder="Örn. Yılmaz"
        />
        <Field
          label="Telefon (opsiyonel)"
          value={donorPhone}
          onChangeText={setDonorPhone}
          keyboardType="phone-pad"
          placeholder="05XX..."
        />
        <Field
          label="Tutar (TL)"
          value={amount}
          onChangeText={setAmount}
          keyboardType="decimal-pad"
          placeholder="500"
        />
        {toCents(amount) ? <Notice text={'Kaydedilecek tutar ' + money(toCents(amount), 'TRY')} /> : null}
        <Field label="Not (opsiyonel)" value={note} onChangeText={setNote} placeholder="Örn. Saha elden bağış" />
        <Btn title="Çevrimdışı Kuyruğa Kaydet" loading={saving} onPress={handleSaveOffline} />
      </Card>
    </Screen>
  );
}
