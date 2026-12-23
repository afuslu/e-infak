const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
const path = require('node:path');

const dist = process.env.MOBILE_TEST_DIST;
assert.ok(dist, 'MOBILE_TEST_DIST gerekli');

// Hafıza içi localStorage + React Native / Expo modül mock'ları
const store = new Map();
const platform = { OS: 'web' };
let failWrite = false;
class LocalFile {
  constructor(root,name) { this.key = root + name; }
  get exists() { return store.has(this.key); }
  async text() { return store.get(this.key); }
  write(data) {
    store.set(this.key, failWrite ? '{' : data);
    if (failWrite) throw new Error('disk');
  }
  moveSync(target, options) {
    assert.ok(options.overwrite);
    store.set(target.key, store.get(this.key));
    store.delete(this.key);
  }
}
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
};
globalThis.__DEV__ = false;

const origLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === 'react-native') {
    return {
      Platform: platform,
      Linking: { openURL: async () => {} },
    };
  }
  if (request === 'expo-secure-store') {
    return {
      getItemAsync: async (k) => (store.has(k) ? store.get(k) : null),
      setItemAsync: async (k, v) => { store.set(k, String(v)); },
      deleteItemAsync: async (k) => { store.delete(k); },
    };
  }
  if (request === 'expo-file-system') {
    return { File: LocalFile, Paths: { document: '' } };
  }
  if (request.startsWith('@/')) {
    return origLoad.call(this, path.join(dist, request.slice(2)), parent, isMain);
  }
  return origLoad.call(this, request, parent, isMain);
};

const access = require(path.join(dist, 'lib', 'access.js'));
const format = require(path.join(dist, 'lib', 'format.js'));
const api = require(path.join(dist, 'lib', 'api.js'));
const offline = require(path.join(dist, 'lib', 'offlineQueue.js'));
const cart = require(path.join(dist, 'lib', 'cart.js'));
const payment = require(path.join(dist, 'lib', 'paymentState.js'));
const notificationRoute = require(path.join(dist, 'lib', 'notificationRoute.js'));

test('access: yetki ve paket kontrolleri', () => {
  const sample = {
    plan: 'pro',
    features: ['donor_crm', 'sms', 'kurban'],
    addons: [],
    me: {
      id: 'u1',
      role: 'operasyon',
      is_platform_admin: false,
      permissions: [],
      capabilities: ['receipts.create', 'donors.update'],
      modules: ['receipts', 'operations'],
    },
  };
  assert.equal(access.hasFeature(sample, 'kurban'), true);
  assert.equal(access.hasFeature(sample, 'water_well'), false);
  assert.equal(access.hasFeature(sample, undefined), true);
  assert.equal(access.can(sample, 'receipts.create'), true);
  assert.equal(access.can(sample, 'receipts.cancel'), false);
  assert.equal(access.can(null, 'receipts.create'), false);
  assert.equal(access.hasModule(sample, 'receipts'), true);
  assert.equal(access.hasModule(sample, ['finance', 'operations']), true);
  assert.equal(access.hasModule(sample, 'settings'), false);
  assert.equal(access.allowed(sample, 'donor_crm', 'receipts'), true);
  assert.equal(access.allowed(sample, 'water_well', 'receipts'), false);
});

test('format: tutar, tarih, telefon ve IBAN yardımcıları', () => {
  assert.equal(format.toCents('1.250,50'), 125050);
  assert.equal(format.toCents('500'), 50000);
  assert.equal(format.toCents('1250.5'), 125050);
  assert.equal(format.toCents('-10'), null);
  assert.equal(format.toCents('abc'), null);
  assert.equal(format.centsToInput(125050), '1250,50');
  assert.equal(format.centsToInput(50000), '500');
  assert.equal(format.centsToInput(null), '');

  assert.equal(format.trDateToIso('22.11.2026'), '2026-11-22');
  assert.equal(format.trDateToIso('31.02.2026'), null);
  assert.equal(format.isoToTrDate('2026-11-22'), '22.11.2026');

  assert.equal(format.initials('Ahmet Fatih Uslu'), 'AF');
  assert.equal(format.initials(''), '?');
  assert.equal(format.isDialable('0532 111 22 33'), true);
  assert.equal(format.isDialable('0532 *** ** 33'), false);
  assert.equal(format.isDialable('123'), false);

  assert.equal(format.validTrIban('TR33 0006 1005 1978 6457 8413 26'), true);
  assert.equal(format.validTrIban('TR00 0006 1005 1978 6457 8413 26'), false);
  assert.equal(format.daysAgo(0), 'bugün');
  assert.equal(format.daysAgo(1), 'dün');
  assert.equal(format.daysAgo(14), '14 gün önce');
  assert.ok(format.idempotencyKey('test').length >= 16);
});

test('api: cleanHost, queryString ve errorMessage', async () => {
  assert.equal(api.cleanHost('  HTTPS://OrnekDernek.org/admin  '), 'ornekdernek.org');
  assert.equal(api.cleanHost('hakder'), 'hakder.e-infak.org');
  await api.saveRememberedLogin({ remember: true, identifier: 'hakder@gmail.com', donorContact: '05321112233' });
  const saved = await api.loadRememberedLogin();
  assert.equal(saved.remember, true);
  assert.equal(saved.identifier, 'hakder@gmail.com');
  assert.equal(saved.donorContact, '05321112233');
  await api.saveRememberedLogin({ remember: false });
  const cleared = await api.loadRememberedLogin();
  assert.equal(cleared.remember, false);
  assert.equal(cleared.identifier, undefined);
  assert.equal(api.queryString({ q: 'ali veli', page: 2, empty: '', skip: null }), '?q=ali%20veli&page=2');
  assert.equal(api.queryString({}), '');
  assert.deepEqual(
    api.errorMessage({ detail: { code: 'feature_not_in_plan', message: 'Pakette yok' } }, 403),
    { message: 'Pakette yok', code: 'feature_not_in_plan' }
  );
  assert.equal(api.errorMessage({ detail: 'Organization not found' }, 404).message, 'Kurum bulunamadı ya da etkin değil.');
  assert.equal(api.errorMessage(null, 429).message, 'Çok fazla deneme yapıldı. Lütfen biraz bekleyin.');
  assert.equal(api.errorMessage(null, 500).message, 'Sunucu hatası. Lütfen tekrar deneyin.');
});

test('offlineQueue: senkronizasyon sırasında eklenen kayıt korunur ve çıkışta temizlenir', async () => {
  store.clear();
  offline.setOfflineOwner('hakder:u1');
  const first = await offline.enqueueOffline({
    kind: 'receipt',
    label: 'Ahmet · 500 TL',
    endpoint: '/donations/manual',
    useAf: true,
    body: { amount_cents: 50000 },
  });
  assert.equal((await offline.listOfflineQueue()).length, 1);

  let addedDuringSync = null;
  globalThis.fetch = async () => {
    // Senkronizasyon sürerken araya yeni bir kayıt eklensin:
    if (!addedDuringSync) {
      addedDuringSync = await offline.enqueueOffline({
        kind: 'receipt',
        label: 'Mehmet · 250 TL',
        endpoint: '/donations/manual',
        useAf: true,
        body: { amount_cents: 25000 },
      });
    }
    return { ok: true, status: 201, text: async () => JSON.stringify({ id: 'd1', receipt_number: 'M-1' }) };
  };

  const result = await offline.syncOfflineQueue();
  assert.deepEqual(result, { synced: 1, failed: 0 });

  const remaining = await offline.listOfflineQueue();
  assert.equal(remaining.length, 1);
  assert.equal(remaining[0].id, addedDuringSync.id);
  assert.notEqual(remaining[0].id, first.id);

  await offline.clearOfflineData();
  assert.equal((await offline.listOfflineQueue()).length, 0);
});

test('notificationRoute: personel, bağışçı ve platform bildirim yönlendirmeleri', () => {
  const pushed = [];
  const router = { push: (target) => pushed.push(target) };

  // Personel: etkileşimli butonlar, hatırlatma ve modül rotaları
  notificationRoute.openNotificationTarget(router, { donation_id: 'd1', receipt_number: 'BG-1' }, 'open_donation', 'tenant');
  assert.deepEqual(pushed.pop(), { pathname: '/bagis/[id]', params: { id: 'd1', no: 'BG-1' } });

  notificationRoute.openNotificationTarget(router, { type: 'reminder', donor_id: 'dn1' }, undefined, 'tenant');
  assert.deepEqual(pushed.pop(), { pathname: '/bagisci/[id]', params: { id: 'dn1' } });

  notificationRoute.openNotificationTarget(router, { type: 'reminder' }, undefined, 'tenant');
  assert.equal(pushed.pop(), '/hatirlatici');

  notificationRoute.openNotificationTarget(router, { type: 'reminder', route: 'search', donor_id: null }, undefined, 'tenant');
  assert.equal(pushed.pop(), '/hatirlatici');

  notificationRoute.openNotificationTarget(router, { route: 'recurring' }, undefined, 'tenant');
  assert.equal(pushed.pop(), '/duzenli-odemeler');

  // Bağışçı rotaları
  notificationRoute.openNotificationTarget(router, { route: 'donor_kurban' }, undefined, 'donor');
  assert.equal(pushed.pop(), '/(donor)/projelerim');

  notificationRoute.openNotificationTarget(router, { route: 'donor_wells' }, undefined, 'donor');
  assert.equal(pushed.pop(), '/(donor)/su-kuyularim');

  notificationRoute.openNotificationTarget(router, { route: 'donor_subscriptions' }, undefined, 'donor');
  assert.equal(pushed.pop(), '/(donor)/talimatlarim');

  // Platform yöneticisi rotaları
  notificationRoute.openNotificationTarget(router, { route: 'platform_ticket', ticket_id: 't9' }, undefined, 'platform');
  assert.deepEqual(pushed.pop(), { pathname: '/(platform)/talep/[id]', params: { id: 't9' } });

  notificationRoute.openNotificationTarget(router, { route: 'platform_demos' }, undefined, 'platform');
  assert.deepEqual(pushed.pop(), { pathname: '/(platform)/(tabs)/talepler', params: { tab: 'demos' } });

  notificationRoute.openNotificationTarget(router, { route: 'platform_org', org_id: 'o5' }, undefined, 'platform');
  assert.deepEqual(pushed.pop(), { pathname: '/(platform)/kurum/[id]', params: { id: 'o5' } });
});

test('sepet: döviz çevrimi anahtarı yeniler, en az adet korunur', () => {
  const line = { campaign_id: 'c1', campaign_slug: 'c', campaign_title: 'C', unit_amount_cents: 100000, quantity: 1 };
  const item = { ...line, key: cart.makeItemKey(line) };
  assert.equal(cart.currencyFactor('TRY', 'USD', {}), null);
  const usd = cart.convertItems([item], cart.currencyFactor('TRY', 'USD', { USD: 50 }));
  assert.equal(usd[0].unit_amount_cents, 2000);
  assert.equal(usd[0].key, cart.makeItemKey({ ...line, unit_amount_cents: 2000 }));
  // Sonradan eklenen 1000 $ (100000 sent) çevrilmiş 20 $'lık satıra karışmaz.
  assert.notEqual(usd[0].key, item.key);
  // Çevrimde aynı tutara düşen iki satır tek satır olur.
  const near = { ...line, unit_amount_cents: 100100 };
  assert.equal(cart.convertItems([item, { ...near, key: cart.makeItemKey(near) }], 1 / 50).length, 1);
  assert.equal(cart.changeQuantity([{ ...item, quantity: 2, min_quantity: 2 }], item.key, -1)[0].quantity, 2);
  assert.equal(cart.changeQuantity([item], item.key, -1).length, 0);
});

test('ödeme sonucu: sunucu işliyor/inceliyorsa başarısız denmez', () => {
  const v = payment.paymentView;
  assert.equal(v('processing', 'fail', true), 'pending');
  assert.equal(v('review', 'fail', true), 'review');
  assert.equal(v('pending', 'fail', false), 'pending');
  assert.equal(v('pending', 'fail', true), 'failed');
  assert.equal(v('failed', 'ok', false), 'failed');
  assert.equal(v('paid', 'fail', true), 'paid');
  assert.equal(v('refunded', undefined, false), 'refunded');
  assert.equal(v(undefined, 'transfer', false), 'transfer');
  assert.equal(v(undefined, 'fail', true), 'pending');
});

test('tenants: tüm white-label kurumların varlık, EAS ve Expo yapılandırması geçerli', () => {
  const fs = require('node:fs');
  const mobileRoot = path.resolve(__dirname, '..');
  const tenants = require(path.join(mobileRoot, 'src/config/tenants.json'));
  const eas = require(path.join(mobileRoot, 'eas.json'));
  const baseExpo = require(path.join(mobileRoot, 'app.json')).expo;
  const appConfig = require(path.join(mobileRoot, 'app.config.js'));

  for (const slug of ['hakder', 'hicret-dernegi', 'kardeslik-payi']) {
    const profile = tenants[slug];
    assert.ok(profile, `${slug} tenants.json içinde tanımlı olmalı`);
    assert.equal(profile.slug, slug);
    for (const file of ['icon.png', 'adaptive-icon.png', 'splash.png']) {
      const full = path.join(mobileRoot, 'assets/tenants', slug, file);
      assert.ok(fs.existsSync(full), `${slug}/${file} eksik`);
    }
    assert.ok(eas.build[`${slug}-preview`], `${slug}-preview EAS profili eksik`);
    assert.ok(eas.build[`${slug}-production`], `${slug}-production EAS profili eksik`);
    assert.equal(eas.build[`${slug}-production`].env.EXPO_PUBLIC_TENANT, slug);
    assert.equal(eas.build[`${slug}-production`].env.EXPO_PUBLIC_API_HOST, profile.host);

    const prevTenant = process.env.EXPO_PUBLIC_TENANT;
    try {
      process.env.EXPO_PUBLIC_TENANT = slug;
      const resolved = appConfig({ config: baseExpo });
      assert.equal(resolved.name, profile.name);
      assert.equal(resolved.scheme, profile.scheme);
      assert.equal(resolved.android.package, profile.packageAndroid);
      assert.equal(resolved.ios.bundleIdentifier, profile.bundleIos);
    } finally {
      if (prevTenant === undefined) delete process.env.EXPO_PUBLIC_TENANT;
      else process.env.EXPO_PUBLIC_TENANT = prevTenant;
    }
  }
});

const entry = {kind:'receipt', label:'Örnek', endpoint:'/donations/manual', useAf:true,
  body:{idempotency_key:'trial', lines:[{amount_cents:10000}]}};
test('Makbuzlarda uluslararası tutarlar ve numaralar', () => {
  for (const s of ['1.250,50', '1250.50', '1,250.50']) assert.equal(format.toCents(s),125050);
  assert.equal(format.toCents('12.50'),1250);
  assert.equal(format.toCents('1.250'),125000);
  for (const s of ['12.3.4,56', '1e3', '-1', '1,234', '0.0.0', '1 2', '']) assert.equal(format.toCents(s), null);
  assert.ok(format.isDialable('+44 20 7123 4567'));
  assert.ok(!format.isDialable('0532 *** 22 33'));
});

test('Saha kuyruğuna eşzamanlı ekleme ve silme kayıp oluşturmaz', async () => {
  store.clear();
  offline.setOfflineOwner('a:1');
  const rows = await Promise.all(Array.from({length:30}, () => offline.enqueueOffline(entry)));
  assert.equal((await offline.listOfflineQueue()).length,30);
  await Promise.all([offline.removeOfflineItem(rows[1].id), offline.enqueueOffline(entry)]);
  assert.equal((await offline.listOfflineQueue()).length,30);
  const promise=offline.enqueueOffline(entry);
  const cache=offline.campaignCacheKey();
  offline.setOfflineOwner('b:2');
  assert.equal((await promise).owner,'a:1');
  assert.notEqual(cache, offline.campaignCacheKey());
  assert.equal((await offline.listOfflineQueue()).length,0);
  assert.equal(await offline.countForeignOfflineItems(),31);
});

test('Hesap değişince sonraki istek ve 401 tekrarı durur', async () => {
  for (const status of [201,401]) {
    store.clear();
    offline.setOfflineOwner('a:1');
    await offline.enqueueOffline(entry);
    await offline.enqueueOffline(entry);
    let calls=0;
    globalThis.fetch=async () => {
      calls++;
      offline.setOfflineOwner('b:2');
      return {ok:status===201, status, text:async ()=>'{}'};
    };
    await offline.syncOfflineQueue();
    assert.equal(calls,1);
    assert.equal(await offline.countForeignOfflineItems(),status===201?1:2);
  }
});

test('Sahipsiz kayıt gönderilmez, bozuk kayıt ezilmez', async () => {
  store.clear();
  const key='einfak_offline_queue_v1';
  store.set(key, JSON.stringify([{...entry,id:'eski'}]));
  assert.equal((await offline.listOfflineQueue()).length,0);
  assert.equal(await offline.countForeignOfflineItems(),1);
  store.set(key,'{');
  await assert.rejects(offline.enqueueOffline(entry));
  assert.equal(store.get(key),'{');
});

test('Reddedilmiş makbuza isim eklenirken işlem anahtarı ve tutar korunur', async () => {
  store.clear();
  await offline.enqueueOffline(entry);
  globalThis.fetch=async()=>({ok:false,status:422,text:async()=>'{}'});
  await offline.syncOfflineQueue();
  const [item]=await offline.listOfflineQueue();
  assert.ok(item.rejected);
  await offline.correctReceiptNames(item.id,['Ada']);
  const [edited]=await offline.listOfflineQueue();
  assert.deepEqual(edited.body.lines,[{amount_cents:10000,on_behalf_of:'Ada'}]);
  assert.equal(edited.body.idempotency_key,'trial');
  assert.ok(!edited.rejected);
});

test('Kuruma özel Android üretim derlemesi yanlış Firebase paketini kabul etmez', () => {
  const saved={...process.env};
  try {
    process.env.EXPO_PUBLIC_TENANT='hicret-dernegi';
    process.env.EAS_BUILD_PLATFORM='android';
    process.env.EAS_BUILD_PROFILE='hicret-dernegi-production';
    process.env.TENANT_GOOGLE_SERVICES_FILE='./google-services.json';
    const config=require('../app.config.js');
    assert.throws(()=>config({config:{}}), /Firebase|eksik/);
    process.env.TENANT_GOOGLE_SERVICES_FILE='./missing-example.json';
    assert.throws(()=>config({config:{}}), /eksik/);
  } finally {process.env=saved;}
});

test('Expo Router, SVG seçici ve iOS plist bağımlılıkları', () => {
  assert.equal(require('query-string').parse('ad=Ay%C5%9Fe%20Can').ad,'Ayşe Can');
  const plist = require('simple-plist');
  assert.equal(plist.parse(plist.stringify({version:'1'})).version,'1');
  assert.equal(typeof require('css-select').compile('svg > path:first-child'),'function');
});

test('Yerel yazma kesilirse son sağlam kuyruk yeniden açılabilir', async () => {
  store.clear();
  platform.OS = 'android';
  offline.setOfflineOwner('deneme:1');
  try {
    const first = await offline.enqueueOffline(entry);
    failWrite = true;
    await assert.rejects(offline.enqueueOffline(entry));
    offline.setOfflineOwner(null);
    offline.setOfflineOwner('deneme:1');
    assert.deepEqual((await offline.listOfflineQueue()).map((i) => i.id), [first.id]);
  } finally {
    platform.OS = 'web';
    failWrite = false;
  }
});
