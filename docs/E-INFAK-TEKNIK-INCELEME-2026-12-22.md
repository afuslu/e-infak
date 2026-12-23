# e-İnfak teknik inceleme raporu

22 Aralık 2026 · Ana dal · İncelenen sürüm `db3e547`

## Yönetici özeti

**Yeni sürümü bu hâliyle yayına almayı önermiyorum.** İlk sırada ödeme ve iade kayıtlarının tutarlılığı, Next.js güncellemesi ve mobil cihazda çevrimdışı kayıtların korunması var. İncelemede canlı veritabanı ve gerçek bağışçı verisi kullanılmadı. Banka ve bildirim denemelerinde sahte servisler kullanıldı. Aşağıdaki tutarlar test verisidir. Canlıda mali kayıp ya da veri ihlali yaşandığına dair bir tespit yoktur.

| Öncelik | Karar | Sorumlu ekip |
|---|---|---|
| P0 · Hemen | Canlı sürümü kontrol et. Etkilenen sürüm kullanılıyorsa güvenlik güncellemesini önceliklendir. İkinci kısmi iade öncesinde banka ile mutabakat yap. Eşzamanlı tahsilat toplamlarını düzelt. | Web, backend, operasyon |
| P1 · İlgili özellik yeniden kullanılmadan | Çevrimdışı kuyruk, tutar ayrıştırma, döviz, makbuz, iptal, veri aktarımı, DERBİS ve zamanlanmış işleri düzelt. | Mobil, web, backend, muhasebe |
| P2 · Sonraki geliştirme dönemi | Kurulum, otomatik test, yedek doğrulama, gözlemleme ve eksik entegrasyon işlerini tamamla. | Geliştirme ve operasyon |

**Kanıt düzeyleri** aşağıda her bulguda belirtilmiştir. “Deney” geçici ortamda gerçek proje kodu çalıştırılarak gözlenen sonucu, “Kod” kaynak dosyalardan izlenen ve canlı etkisi ölçülmeyen durumu, “Duyuru” yayımlanmış sürüm bilgisini ifade eder. Her satırdaki dosya ve satır numarası bu sürüm içindir. API yollarının dosya kökü `services/backend/app/api/v1/`, servislerin kökü `services/backend/app/services/` dizinidir.

## 1. Yayın öncesi engeller

### 1.1 Aynı siparişin ikinci kısmi iadesi kayda geçmiyor · P0 · Deney

İki kalemli, 300 TL tutarında bir kart siparişinde önce 100 TL, ardından kalan 200 TL iade edildi. Sahte sağlayıcı iki çağrıya da olumlu yanıt verdi. İkinci işlemde PostgreSQL `uq_outbox_event_aggregate` benzersizlik kuralı nedeniyle kaydı reddetti. Yeniden okunduğunda siparişte **100 TL iade ve yalnız bir iade kaydı** vardı.

- **Neden** — Her iade aynı sipariş kimliğiyle `payment.refunded` olayı oluşturuyor. Olay türü ve kimlik birlikte tekil. Ayrıca banka çağrısı kalıcı iade kaydı oluşturulmadan önce gerçekleşiyor. Zaman aşımı veya banka onayından sonraki kayıt hatasında sonucun izlenmesi zorlaşıyor.
- **Etkisi** — Aynı sipariş birden çok aşamada iade edildiğinde sağlayıcı kayıtlarıyla panel ayrışabilir. Tek seferde tam iade bu deneydeki ikinci olay çakışmasını üretmez. İkinci çağrıyı körlemesine yinelemek sakıncalıdır.
- **Düzeltme** — Her iadeye kalıcı işlem kimliği ver. İade niyetini ve seçilen kalemleri önce kaydet. Sağlayıcı çağrısı, belirsiz yanıt, sonuç sorgulama ve kesinleştirme adımlarını ayır. Olayı iade kimliğiyle tekilleştir. Aynı işlem tekrarlandığında önceki sonucu döndür.
- **Kabul ölçütü** — 100 + 200 TL sonunda iki farklı iade kaydı ve 300 TL iade toplamı olmalı. Tekrarlanan istek ek banka çağrısı üretmemeli. Yanıt kaybı, veritabanı hatası ve eşzamanlı istekler de sınanmalı.

Kaynaklar — [İade akışı](../services/backend/app/api/v1/checkout.py#L854) 854–968, [olay tekillik kuralı](../services/backend/app/models/automation.py#L36), [kurulumdaki kural](../services/backend/alembic/versions/e5f6a7b8c9d0_full_automation_foundation.py#L81).

### 1.2 İki ödeme onaylanıyor, özetlerde biri kayboluyor · P0 · Deney

Aynı bağışçı ve kampanya için 100 ve 200 TL tutarlı **farklı iki siparişi** iki ayrı veritabanı oturumunda önceden yükledim. İki onayı art arda tamamladım. Her iki bağış satırı korundu.

| Ölçüm | Beklenen | Gözlenen |
|---|---:|---:|
| Bağış satırlarının toplamı | 300 TL | 300 TL |
| Kampanyanın toplanan tutarı | 300 TL | 200 TL |
| Bağışçının toplamı | 300 TL | 200 TL |
| Bağışçının bağış sayısı | 2 | 1 |

Sipariş kilidi aynı siparişin tekrar işlenmesini önlüyor. Farklı siparişlerin paylaştığı kampanya ve bağışçı değerleri daha önce belleğe alınmış olabiliyor. Uygulama eski değer üzerine ekleyip sonucu yazıyor. Makbuz sıra kilidi bu eski nesneleri yenilemiyor.

**Düzeltme ve kontrol** — Sayaçları veritabanında atomik güncelle veya satırları tutarlı sırayla kilitleyip değerlerini yeniden yükle. Aynı yaklaşımı iade, iptal ve bağışçı değişikliğinde uygula. Önce salt okunur karşılaştırma raporu üret. Kur dönüşümü ve geçmiş içe aktarımları dikkate almadan bütün toplamları topluca yeniden yazma. İki farklı sipariş ve aynı siparişe iki bildirim senaryolarını ayrı test et.

Kaynaklar — [Sipariş yükleme](../services/backend/app/api/v1/checkout.py#L197) 197–223, [onay](../services/backend/app/api/v1/checkout.py#L261) 261–355, [toplam güncellemeleri](../services/backend/app/services/fx.py#L44) 44–81.

### 1.3 Kritik web bağımlılığı ve eski backend paketleri · P0 / P1 · Duyuru ve sürüm kontrolü

- Web, App Router ve [Next.js 15.1.0](../apps/web/package.json#L24) kullanıyor. Kurulu paket ve derleme çıktısı da 15.1.0. [Next.js’in CVE-2025-66478 duyurusu](https://nextjs.org/blog/CVE-2025-66478) bu sürüm ailesinde kritik uzaktan kod çalıştırma riskini bildiriyor. 15.1.9 bu duyurudaki ilk düzeltmedir. [Sonraki güvenlik güncellemelerini](https://nextjs.org/blog/security-update-2025-12-11) de kapsayan, desteklenen güncel yamalı sürüme geçilmeli.
- [Backend bağımlılıklarında](../services/backend/requirements.txt#L4) `python-multipart==0.0.6` sabitlenmiş. [GitHub güvenlik duyurusu](https://github.com/advisories/GHSA-59g5-xgcq-4qw3) 0.0.18 öncesini yüksek öncelikli hizmet kesintisi riski kapsamında gösteriyor. FastAPI, Starlette ve yükleme paketlerinin uyumu birlikte sınanmalı.
- **İlk kontrol** — Üretim imajındaki sürümü ve dağıtım tarihini doğrula. Etkilenmiş internet erişimli bir kurulum varsa sağlayıcı duyurusundaki anahtar yenileme tavsiyesini değerlendir. Düzeltilmiş imajda ödeme yönlendirmesi, dosya yükleme, sayfa oluşturma ve kurum alan adı ayrımını tekrar sına.

Bu bölüm seçili doğrudan bağımlılıkları kapsar. Tüm geçişli paketlerin güncel güvenlik envanteri çıkarılmadı. Sunucuya güvenlik denemesi yapılmadı.

## 2. Mobil saha ve para girişi

### 2.1 Çevrimdışı makbuzların kaybı ve hesap değişimi · P1 · Deney

Mevcut mobil testlerin kullandığı bellek içi saklama ve sahte HTTP yanıtlarıyla iki ayrı senaryo çalıştırıldı.

| İşlem | Gözlenen | Beklenen |
|---|---|---|
| Aynı anda iki kayıt ekleme | İki çağrı da başarılı döndü, listede yalnız ikinci kayıt kaldı. | İki özgün kayıt kalmalı. |
| A hesabının iki kaydı gönderilirken ilk yanıt sırasında B hesabına geçiş | İkinci istek B adresine yöneldi. Sahte sunucu başarı döndürünce A kuyruğu tamamen boşaldı. | Hesap değişince gönderim durmalı ve A’nın ikinci kaydı A için beklemeli. |

İkinci deney istemcideki yönlendirmeyi kanıtlar. Gerçek sunucunun farklı kuruma ait bir kaydı kabul ettiği sınanmadı. Eski, sahibi belirtilmemiş satırlar da oturum açan kullanıcıya ait sayılıyor. Dosya okuma hatası boş listeye dönüşüyor. Bozuk dosya üzerine sonraki kayıt yazılırsa kurtarma zorlaşır.

**Düzeltme** — Ekleme, silme ve eşitleme sonunda yazma işlemlerini tek sıra veya yerel veritabanı işlemiyle koru. Kuyrukları kurum ve kullanıcıya göre ayır. Her gönderim öncesi oturumun değişmediğini doğrula. Okunamayan veriyi sakla ve kullanıcıyı uyar. Eski sahipsiz kayıtlar için doğrulanmış eşleştirme yap. Fiziksel cihazda çift dokunma, bağlantı kopması, yeniden açılış ve hesap değişimi testleri ekle.

Kaynaklar — [Kuyruk](../apps/mobile/src/lib/offlineQueue.ts#L46) 46–80, 94–176, [istek gönderimi](../apps/mobile/src/lib/api.ts#L270), [oturum](../apps/mobile/src/context/AuthContext.tsx#L125).

### 2.2 Aynı tutar web ve mobilde farklı kaydedilebiliyor · P1 · Deney

Aşağıdaki değerler doğrudan iki tutar işlevinin sonuçlarıdır. Ekranda gösterim için kuruşlar TL’ye çevrildi.

| Yazılan | Web elle makbuz | Mobil | Değerlendirme |
|---|---:|---:|---|
| `12,50` | 12,50 TL | 12,50 TL | Uyumlu |
| `12.50` | 1.250,00 TL | 12,50 TL | 100 kat fark |
| `1.250,50` | 1.250,50 TL | 1.250,50 TL | Uyumlu |
| `1,250.50` | 1,25 TL | 1,25 TL | İngilizce biçimde yazılmış 1.250,50 yanlış okunuyor |
| `12.3.4,56` | 1.234,56 TL | 1.234,56 TL | Hatalı biçim kabul ediliyor |

**Düzeltme** — Her iki uygulamada aynı kuralları ve test tablosunu kullan. Binlik gruplamayı ve en fazla iki ondalık haneyi doğrula. Belirsiz biçimleri reddet veya kullanıcıya açıkça onaylat. Kayıttan önce para birimiyle birlikte hesaplanan tutarı göster. Aynı kalıbı kullanan diğer finans formlarını da gözden geçir.

Kaynaklar — [Web formu](../apps/web/components/admin/ManualReceiptForm.tsx#L21) 21, 111–115, 171, [mobil dönüştürücü](../apps/mobile/src/lib/format.ts#L37).

### 2.3 Hızlı çevrimdışı kurban makbuzu sonradan reddediliyor · P1 · Deney ve kod

Hızlı çevrimdışı ekran kampanya için yalnız kimlik ve başlık saklıyor. “Kimin adına” alanı gönderilmiyor. Kurban tipinde bu içerikle elle makbuz servisi 422 döndürdü. Reddedilmiş satır için listede yeniden deneme ve silme var, düzeltme yok. Standart mobil makbuz ekranında ad alanı bulunuyor.

**Düzeltme** — Kampanya için zorunlu alanları çevrimdışı sakla ve kayıt anında iste. Bilgi güvenilir değilse ilgili kampanyada hızlı kaydı kapat. Reddedilen kaydı silmeden düzenleme ve tekrar gönderme sun.

Kaynaklar — [Hızlı makbuz](../apps/mobile/app/%28app%29/cevrimdisi.tsx#L53) 53, 99–123, 165–211, [zorunluluk kuralı](../services/backend/app/services/donation_hooks.py#L132) 132–159.

## 3. Makbuzlar, bağışçı kartları ve raporlar

### 3.1 Ortak telefon kullanan kişiler tek kartta birleşiyor · P1 · Deney

Elle makbuzda “yeni bağışçı” olarak önce Ali, ardından Zeynep adlarıyla aynı örnek telefon kullanıldı. İki kaydın da bağışçı kimliği ve bağlı kartın adı **Ali** oldu. Kod telefon veya e-posta eşleşmelerinden ilkini seçiyor. İnternet ödeme akışında ayrıca ad denetimi var. Aile bireyleri veya ortak iletişim numarası kullanan kurumlarda makbuz yanlış kişiyle ilişkilendirilebilir.

**Öneri** — Çelişen ad veya iletişim verisi varsa görevliye olası eşleşmeleri göster. Yeni kart açma ve var olanı seçme kararını açıkça al. Telefon ve e-posta farklı kartlara işaret ettiğinde otomatik seçim yapılmasın. Geçmiş kayıtlar için değişiklikten önce şüpheli eşleşmeleri listele.

Kaynaklar — [Elle kayıt](../services/backend/app/api/v1/crm.py#L1614) 1614–1638, [internet ödemesi](../services/backend/app/api/v1/checkout.py#L140) 140–183.

### 3.2 E-posta, PDF ve panel farklı tutar gösteriyor · P1 · Deney

Gerçek makbuz oluşturma kodu ve PDF çizim çağrıları kullanıldı. E-posta gönderimi test işlevine yönlendirildi.

| Girdi | Deneyde gözlenen sonuç |
|---|---|
| 10 EUR + 20 EUR | PDF tutarı 30 EUR. E-posta gövdesi yalnız ilk kalemi “10.0 ₺” olarak gösterdi. |
| 100 TL + 20 USD | API tek toplam olarak 12.000 alt birim döndürdü. PDF iki satırı çizdi ama toplam kutusunda ilk kalemin 100 TL’sini kullandı. |
| 15 adet 1 TL’lik satır | PDF toplamı 15 TL, çizilen kalem sayısı 14. E-posta gövdesinde 1 TL yazıyordu. API 30 satıra izin veriyor. |
| 50 GBP | PDF tutarı GBP cinsindeydi. E-posta 50 TL gösterdi. TL kampanya ilerlemesi ve bağışçı toplamına katkı sıfırdı. |

**Düzeltme** — Makbuz verisini tek bir serviste üret. Para birimi başına ayrı toplam, bütün satırlar ve gerçek ödeme tarihi e-posta, PDF, WhatsApp önizlemesi ve ekranlarda aynı olmalı. Farklı dövizlerin ham tutarlarını toplama. Çok satırlı PDF’de sayfalama ve sayfa taşması kontrolü ekle. Testlerde 1, 14, 15 ve 30 satır ile Türkçe uzun adları kullan.

Kaynaklar — [Elle makbuz](../services/backend/app/api/v1/crm.py#L1497) 1497–1505, 1678–1712, [e-posta](../services/backend/app/tasks.py#L155) 155–258, [PDF verisi](../services/backend/app/services/receipt_lines.py#L60), [PDF çizimi](../services/backend/app/utils/receipt_pdf.py#L525) 525–564, [web önizlemesi](../apps/web/components/admin/ManualReceiptForm.tsx#L410).

### 3.3 Döviz çevrilemediğinde özetlere sıfır yansıyor · P1 · Deney ve kod

Mobilde ve elle makbuz API’sinde TRY, USD, EUR, GBP, SAR ve CHF kabul ediliyor. Kur servisi TRY, USD ve EUR ile sınırlı. Kur bilgisi yoksa veya yedi günden eskiyse USD ve EUR da çevrilemiyor. Deneyde 50 GBP kaydı ve güncel kur bulunmayan EUR kaydı, TL kampanya toplamına sıfır ekledi. Bağışın özgün tutarı korunuyor. Geçmiş tarihli işlemlerde kullanılan kur da işlem tarihine göre seçilmiyor.

**Öneri** — Desteklenen para birimlerini tüm katmanlarda eşitle. Dönüşümü eksik kayıtları görünür bir bekleme durumuna al. Kullanılan kur, kaynak ve tarih saklansın. Eksik kur tamamlanınca tutar yalnız bir kere uygulansın. Çevrim politikası muhasebe sorumlusuyla netleştirilsin.

Kaynaklar — [Mobil para birimleri](../apps/mobile/src/api/types.ts#L114), [API](../services/backend/app/api/v1/crm.py#L1477), [kur servisi](../services/backend/app/services/fx.py#L11), [kur kaynağı](../services/backend/app/utils/tcmb.py#L73).

### 3.4 İptal edilen makbuz için başarı mesajı hazırlanıyor · P1 · Deney

Gönderim açık bir makbuzu oluşturdum ve arka plan görevi çalışmadan iptal ettim. Gönderim olayı beklemede kaldı. Görev çağrıldığında “başarıyla alınmıştır” ifadesi bulunan bir e-posta üretildi ve makbuz SMS işlevi çağrıldı. E-posta ve SMS sağlayıcıları taklit edildi. Gerçek teslimat gerçekleşmedi.

İptal yolu bekleyen SMS satırlarını iptal ediyor. Sonradan çalışan makbuz olayı bağışın güncel durumunu doğrulamadan yeniden bildirim hazırlayabiliyor. Ayrıca SMS oluşturma hatası yakalandığında görev başarı döndürebiliyor. E-posta hatası ise SMS adımından önce görevi kesiyor.

**Öneri** — İptalde bekleyen makbuz olayını da kapat. Gönderimden hemen önce geçerli durumu tekrar kontrol et. E-posta ve SMS’in sonuçlarını ayrı takip et. İptal veya iade sonrası başarı bildirimi üretilmediğini, tek kanal tekrarında diğerinin yinelenmediğini test et.

Kaynaklar — [İptal](../services/backend/app/api/v1/crm.py#L1812), [gönderim](../services/backend/app/tasks.py#L155) 155–283, [olay işleme](../services/backend/app/tasks.py#L529) 529–548.

### 3.5 Kumbara kartı ile rapor tutarsız · P1 · Deney

Tek 100 TL tahsilatı iptal ettikten sonra kumbara özetinde **1 tahsilat ve 100 TL**, aynı dönemin raporunda **0 tahsilat ve 0 TL** kaldı. Kart sorgusu TRY tahsilatlarını topluyor. Rapor yalnız onaylı bağışı olan tahsilatları alıyor. Son toplama tarihi de iptalden sonra kontrol edilmeli.

**Öneri** — Kart, liste, sıralama ve raporlarda aynı geçerlilik koşulunu kullan. İptal geçmişte görünür kalsın. Net toplam, adet ve hatırlatma tarihi son geçerli tahsilata göre hesaplansın.

Kaynak — [Kumbara sorguları](../services/backend/app/api/v1/field_ops.py#L136) 136–156, 306–338.

### 3.6 DERBİS CSV indirmeleri çalışmıyor · P1 · Deney ve kod

Raporlar ekranındaki üç dışa aktarma işlevini boş ama geçişleri tamamlanmış veritabanında doğrudan çağırdım.

| Seçim | Gerçek sonuç | Gereken düzeltme |
|---|---|---|
| Makbuzlar | `NameError: Response` | Yanıt sınıfını modülde kullanılabilir yap ve çıktı içeriğini doğrula. |
| Üyeler | `NameError: Response` | Ayrıca `member_no`, `joined_on` kullan. Ad ve iletişim alanlarını bağlı bağışçıdan al. Geçersiz alan adları boş metne dönüşüyor. |
| Yardımlar | `AttributeError: AidDistribution.distributed_at` | Modelde `delivered_at` var. Teslim durumunu, bölge kaynağını ve tutar hesabını doğrula. Modelde doğrudan `amount_cents` bulunmuyor. |

**Kabul ölçütü** — Her seçenek boş ve dolu veri setinde indirilebilmeli. Türkçe karakterler, tarih sınırları, izin verilen sütunlar, kalem sayısı ve tutarlar örnek veriyle birebir karşılaştırılmalı. Muhasebe ekranındaki ayrı `/finance/derbis-export` bu hatanın kapsamına dahil edilmedi.

Kaynaklar — [Üç düğme](../apps/web/app/%28dashboard%29/admin/raporlar/page.tsx#L733), [CSV üretimi](../services/backend/app/api/v1/reports.py#L999) 999–1084, [üye modeli](../services/backend/app/models/membership.py#L16), [yardım modeli](../services/backend/app/models/field_ops.py#L147).

### 3.7 DERBİS yıl özeti dövizleri topluyor ve koçanları eksik sayıyor · P1 · Deney

Aynı kurumda A-3 ve A-4 yapraklarıyla 100 TL ve 20 USD tahsilat yapıldı. Yıl özeti gelir olarak 12.000 alt birim, kullanılmış yaprak olarak **0** döndürdü. PDF şablonu bu tutara TL etiketi ekliyor. Özet, geliri ödeme yöntemine ve gideri kategoriye göre topluyor. Para birimi ayrımı yok. Yaprak adedi sıradaki numara ile başlangıç arasındaki farktan türetiliyor. İlk boş yaprağın sonrasından seçilen numaralar ve zayi yapraklar bu hesabı bozabilir.

**Öneri** — Yıl ve kurum bazında gerçek makbuzlardan benzersiz koçan-yaprak çiftlerini say. İptal ve zayi için ayrı ölçü tanımla. Dönemi Türkiye saat dilimiyle sınırla. Dövizleri ayrı raporla veya kayıtlı dönüşüm politikasına göre TL karşılığı üret. 31 Aralık ve 1 Ocak sınırı ile önceki yıllardan gelen koçanları test et.

Kaynaklar — [Yıllık özet](../services/backend/app/api/v1/reports.py#L685) 685–756, [PDF](../services/backend/app/api/v1/reports.py#L955) 955–996, [koçan numaralandırması](../services/backend/app/services/receipt_books.py#L35).

## 4. Veritabanı sınırları ve tekrarlanan işlemler

### 4.1 Kurumlar arası aynı dosya içe aktarımında hata · P1 · Deney

Aynı tek satırlık CSV, iki farklı deneme kurumuna aktarıldı. Birinci kurumda bir kayıt oluştu. İkincide `ix_donations_idempotency_key` benzersizlik hatası alındı. Dosya özeti ve satır numarasından üretilen anahtar kurum içermiyor. Sorgu kurum bazlı, veritabanı benzersizliği ise bütün kurumları kapsıyor.

**Düzeltme** — Tekillik kapsamını bütün yollarda aynı yap. Tercihen kurum ve işlem anahtarını birlikte tekilleştir. Kumbara tekrar kontrolünü de aynı kurum ve doğru işlemle sınırla. Aynı dosya aynı kuruma ikinci kez yüklendiğinde yeni kayıt oluşmamalı, farklı kuruma ilk yükleme başarıyla tamamlanmalı.

Kaynaklar — [Aktarım](../services/backend/app/api/v1/data_tools.py#L436), [benzersiz sütun](../services/backend/app/models/donation.py#L171), [kumbara tekrar kontrolü](../services/backend/app/api/v1/field_ops.py#L269).

### 4.2 Geçerli görünen uzun işlem anahtarı kaydedilemiyor · P1 · Deney

Elle makbuz girişinde 100 karakterli işlem anahtarı doğrulamadan geçti. Sunucu başına `manual:` ve çoklu kalemlerde sonuna satır numarası ekliyor. Veritabanı 100 karakterden uzun değeri `StringDataRightTruncationError` ile reddetti.

**Düzeltme** — Dahili anahtarı sabit uzunluğa getir veya saklama alanını tüm ekleri karşılayacak şekilde düzenle. Elle makbuz, aidat ve kumbara için 16, 100 ve 101 karakter sınırlarını tek ve çok satırlı isteklerle sına.

Kaynaklar — [İstek doğrulaması](../services/backend/app/api/v1/crm.py#L1498) 1498, 1566, 1670, [veritabanı](../services/backend/app/models/donation.py#L171).

### 4.3 Kampanya ve bağışçı toplamlarında sayı sınırı · P1 · Deney

Kampanyanın toplamını 21.474.836,00 TL olarak hazırlayıp 100 TL ekledim. Yeni toplam 2.147.493.600 kuruş olunca yazma işlemi `value out of int32 range` hatası verdi. Bu alanların saklayabildiği üst değer **21.474.836,47 TL**. Bu sınır birikmiş kampanya ve bağışçı toplamları için de geçerli. [PostgreSQL tamsayı sınırları](https://www.postgresql.org/docs/15/datatype-numeric.html) bu alanın aralığını gösteriyor.

**Öneri** — Kampanya hedefi, tahsilat, bağışçı toplamı ve diğer birikimli parasal alanları 64 bit tamsayıya taşı. Büyük tablolarda geçişin kilit etkisini dene. Ödeme sağlayıcısına gitmeden önce sipariş toplamını ve API sınırlarını doğrula. Üretimde sınıra yakın değerleri salt okunur olarak say.

Kaynaklar — [Kampanya](../services/backend/app/models/campaign.py#L75), [bağışçı](../services/backend/app/models/donation.py#L61), [ödeme siparişi](../services/backend/app/models/payment.py#L35).

## 5. Yönetim ekranları ve arka plan görevleri

### 5.1 Planlı iki görev başlayamıyor · P1 · Deney

[Celery zamanlamasında](../services/backend/app/tasks.py#L1120) tanımlı iki görev doğrudan çalıştırıldığında `NameError: _run_async` ile durdu.

| Görev | Beklenen iş | Ek uyumsuzluk |
|---|---|---|
| `check_platform_subscriptions_task` | Günlük kontrol, süresi geçen aboneliklerin işaretlenmesi, yaklaşan bitiş uyarısı | İçerideki `_session` da tanımsız. |
| `recover_abandoned_donations_task` | Bir veya iki saat önce yarım kalan uygun bağışlar için hatırlatma | `_session` tanımsız. Ödeme modelinde `donor_phone` yok. Doğrudan SMS nesnesi oluşturulurken zorunlu `seq_no` atanmıyor. |

**Düzeltme** — Diğer görevlerdeki oturum ve asenkron çalıştırma biçimiyle uyumlu hâle getir. Bağışçı ilişkisini ve mevcut SMS kuyruğunu kullan. Hatırlatma politikasını, iletişim tercihlerini, yinelenmeme ve sonradan ödenen sipariş koşullarını doğrula. Geçmişteki kayıtları topluca mesaj göndermeden önce incele. Bu bulgu personelin kişisel hatırlatıcı görevinden ayrıdır.

Kaynaklar — [Görevler](../services/backend/app/tasks.py#L1131) 1131–1235, [ödeme modeli](../services/backend/app/models/payment.py#L25), [SMS kuyruğu](../services/backend/app/models/sms_message.py#L20).

### 5.2 Düzenli bağışların tarih filtresi hata veriyor · P1 · Deney

Aynı boş kurumda tarihsiz liste çağrısı başarılı oldu. Sadece başlangıç veya sadece bitiş tarihi gönderildiğinde iki çağrıda da `NameError: time` oluştu. Web ekranı bu alanları gönderiyor. Tarih türünü doğru içe aktar. Gün sınırlarını ürünün Türkiye saat dilimiyle tutarlı seç. Her iki filtreyi ayrı ve birlikte, gece yarısına yakın kayıtlarla test et.

Kaynaklar — [Düzenli bağışlar ekranı](../apps/web/app/%28dashboard%29/admin/subscriptions/page.tsx#L221), [liste sorgusu](../services/backend/app/api/v1/admin_features.py#L1054) 1054–1057.

### 5.3 Statik kontroldeki kalan iki uyarı · P2 · Kod

- [Planlı SMS düzenleme](../services/backend/app/api/v1/sms.py#L945) — Kurum nesnesi yoksa çalışacak yedek dalında `settings` tanımsız. Normal kurum kaydıyla bu yol çalışmayabilir. Kurum bulunamadığında açık hata döndürülmeli.
- [Muhasebe özeti](../services/backend/app/api/v1/accounting.py#L1108) — Yerel tür açıklamasındaki `Any` içe aktarılmamış. Bu tek başına çalışma zamanı hatası kanıtı değildir.

### 5.4 Bağışçı dışa aktarımı iki kez tanımlı · P2 · Kayıt ve kod kontrolü

`POST /api/v1/portal/me/export/{fmt}` çalışan uygulamanın yönlendirme tablosunda iki kez kayıtlı. [İlk tanım](../services/backend/app/api/v1/donor_portal.py#L1082) ve [ikinci tanım](../services/backend/app/api/v1/donor_portal.py#L1236) aynı gövdeye sahip. İleride yalnız birini değiştirmek, testin ve gerçek isteğin farklı işleve ulaşmasına neden olabilir. Tek tanıma indir ve yöntem-yol çiftleri için otomatik tekillik kontrolü ekle.

### 5.5 Tamamlanmamış entegrasyonlar · P2 · Kod

- [Ekstre servisleri](../services/backend/app/banking/connectors.py#L14) — Vakıf Katılım, Kuveyt Türk ve Ziraat Katılım için ayrı bağlayıcılar bulunuyor. Albaraka Türk, Türkiye Finans, Emlak Katılım, Ziraat Bankası, VakıfBank, Halkbank, Türkiye İş Bankası, Garanti BBVA, Akbank, Yapı Kredi, QNB ve Enpara dosya aktarımına dayanıyor. Bu durum sanal POS desteğinden ayrı değerlendirilmeli. Panelde canlı bağlantı ve dosya içe aktarımı kapsamı açıkça gösterilmeli.
- [Kuruma özel Android yapılandırması](../apps/mobile/app.config.js#L29) — Depoda ana uygulama ve Hakder için Google Services dosyaları var. Hicret Derneği ve Kardeşlik Payı için kuruma özel dosyalar bulunmadığında yapılandırma bu alanı kaldırıyor. Harici derleme ortamı ve fiziksel cihazda bildirim teslimatı doğrulanmalı. Bu dosyaların yerel eksikliği canlı bildirimin kesinlikle çalışmadığını göstermez.
- [V3](../v3/README.md) — Ayrı geliştirme önizlemesi. Başarılı testleri ana uygulamanın ödeme hazırlığı olarak sayılmadı. README’deki henüz bulunmadığı belirtilen bazı oturum ve veritabanı bileşenlerinin artık kaynakları var. Belge güncellenmeli.

## 6. Kurulum, test güvenliği ve operasyon

| Konu | Tespit | Öneri |
|---|---|---|
| Test veritabanı | [conftest.py](../services/backend/tests/conftest.py#L47) ilk bağlantıda `public` şemasını alt nesneleriyle siliyor. Hedef değişkeninin gerçekten geçici veritabanı olduğu denetlenmiyor. | Her çalışmada benzersiz test veritabanı ve ayrı rol kullan. İzinli test hedefi dışına çıkıldığında koşuyu durdur. |
| Geri yükleme betiği | [backup_verify.sh](../scripts/backup_verify.sh#L40) doğrulama için verilen isimdeki mevcut veritabanını başta ve sonda siliyor. Bu çalışmada yeni ve izole hedef kullanıldı. | Kaynakla eşit veya önceden var olan hedefi reddet. Benzersiz isim oluştur. Yalnız bu çalışmada oluşturulan geçici hedefi temizle. |
| Yerel Docker kurulumu | [Dockerfile.dev](../apps/web/Dockerfile.dev#L9) kurulumdan önce `packages/api-client/package.json` dosyasını kopyalamıyor. Web bu paketi `workspace:*` ile istiyor. [Geliştirme Compose](../docker-compose.yml#L70) web konteynerindeki sunucuya `localhost:8000` veriyor. | Eksik paket bildirimini ve kilit dosyasını ilk kurulum katmanına ekle. Üretimdeki gibi `INTERNAL_API_URL=http://backend:8000` tanımla. Temiz Docker kurulumu ayrıca sınanmalı. |
| Hızlı başlangıç | [README](../README.md) kökte .env oluşturuyor. [Backend ayarları](../services/backend/app/core/config.py) çalışılan dizinde .env arıyor. [Makefile](../Makefile) ile README’nin port seçimi de farklı. | Tek bir başlangıç yolu belirle. Gerekli değişkenleri ilgili sürece açıkça geçir. Yerel ve Docker portlarını ayrı göster. |
| Sağlık ve geri dönüş | [Sağlık yanıtı](../services/backend/app/main.py#L178) sabit “healthy” dönüyor. [Dağıtım](../deploy/docker/dagit.sh#L64) migration sonrası önceki imajlara geri dönebiliyor. Önceki şemaya otomatik dönüş yapılmıyor. | Süreç canlılığı ile hizmete hazır olmayı ayır. Veritabanı, kuyruk, görev gecikmesi ve son başarılı yedek izlensin. Şema değişiklikleri önceki sürümle uyumlu dağıtılsın. |
| Otomatik kontroller | [Quality iş akışı](../.github/workflows/quality.yml#L25) web testlerini ve mobil tip kontrolünü çalıştırıyor. Mobil testler, üretim web derlemesi, boş veritabanından geçiş ve tanımsız Python isimleri kapsam dışı. | İlgili adımları ekle. pnpm kurulumunu pnpm önbellek adımından önce yap. Python sürümünü üretimle de eşleştir. |
| Derleme çıktısı | `apps/web/tsconfig.tsbuildinfo` Git tarafından izleniyor. | Yeniden üretilebilen dosyayı ayrı bir bakım değişikliğinde izleme dışına al. |
| Hatırlatıcılar | [Masaüstü bildirimi](../apps/web/lib/reminders.ts#L20) bildirim metnine numara ekliyor. Maskeleme ve arama davranışı değişmiş. | Paylaşılan veya kilitli ekranda telefon görünürlüğü için tercih sun. Sınırlı yetki, maskeli numara, yurt dışı numara ve arama bağlantısını web ile mobilde birlikte test et. |

Sunucu tarafındaki [ayrı geri yükleme testi](../deploy/backup/geri-yukleme-testi.sh) geçici PostgreSQL konteyneri ve arşiv kontrolleri içeriyor. Canlı Drive yedekleri, zamanlayıcıların güncel durumu ve gerçek kurtarma süresi bu incelemede ölçülmedi.

## 7. Kontrol sonuçları ve kapsam

İncelenen sürümde Git tarafından izlenen 1.454 dosya, backend uygulamasında 214 Python dosyası, web tarafında 130 sayfa dosyası ve mobil uygulama dizininde düzen dosyaları dahil 105 TSX dosyası bulunuyor. İnceleme, proje envanteri ve otomatik kontrollerle birlikte ödeme, CRM, makbuz, bildirim, raporlama, mobil saha, geçişler ve dağıtım yollarına odaklandı. Her ekran tek tek elle denenmedi.

| Kontrol | Sonuç | Açıklama |
|---|---|---|
| Backend ana testleri | **604 geçti, 2 başarısız** | 606 test, 383 uyarı, 450,49 saniye. İki hatanın ayrı incelemesi aşağıda. |
| Web birim testleri | **12/12 geçti** | Kurban toplu giriş, niyet, hızlı ödeme ve arama yardımcıları. |
| Mobil birim testleri | **8/8 geçti** | Yetki, biçimleme, API, kuyruk, bildirim, sepet, ödeme görünümü ve kurum ayarları. |
| V3 testleri | **47/47 geçti** | Node 24 ile ayrı önizleme paketi. |
| Web üretim derlemesi | **Başarılı** | Next.js 15.1.0, 114/114 statik sayfa oluştu. İlk ağsız deneme Google Fonts aşamasında durdu. Yazı tipleri indirilebildiğinde tamamlandı. |
| Tip denetimi ve lint | **Başarılı** | Web derlemesinde TypeScript, ayrıca Next lint ve mobil TypeScript. |
| Mobil paketleme | **İki platformda başarılı** | Expo ile iOS ve Android uygulama paketlerinin JavaScript/Hermes çıktısı üretildi. İmzalı mağaza derlemesi ve cihaz testi kapsam dışıydı. |
| Python derleme ve bağımlılık kontrolü | **Başarılı** | Uygulama, test ve geçiş dosyaları derlendi. pip check eksik zorunlu bağımlılık bildirmedi. Çalışma sırasında Requests uyumluluk uyarısı ve eski API kullanım uyarıları görüldü. |
| Seçili Python statik kuralları | **9 F821 bulgusu** | Tanımsız isimler. Dokuz satır aynı sayıda bağımsız arıza anlamına gelmiyor. |
| Alembic | **77 geçiş tamamlandı** | Tek uç sürüm `apppoll000001`. Modeldeki 118 tablo ve sütunlar mevcut. Sürüm tablosuyla birlikte 119 tablo. |
| Yedek ve geri yükleme | **119 tablo geri yüklendi** | Geçici kurulumda `scripts/backup_verify.sh` çalıştırıldı. Gerçek müşteri yedeği kullanılmadı. |
| Kabuk betikleri | **17 dosyada sözdizimi geçti** | Dağıtım veya gerçek zamanlayıcı çalıştırılmadı. |
| API eşleşmesi | **Bir yinelenen yönlendirme** | Çalışma zamanında 776 yönlendirme kaydı incelendi. Ayrıca 479 web ve 236 mobil çağrı örüntüsü statik olarak karşılaştırıldı. Dinamik yollar ve yanıt şemaları tam kapsamlı doğrulanmadı. |

Ana grupların toplamı **673 testin 671’i geçti, 2’si ilk tam koşuda başarısız oldu**. Ek deneyler bu sayılara dahil değildir. Ek deneylerde bazı hatalar gözlem amacıyla yakalandığı için test betiğinin başarıyla tamamlanması, ürün davranışının doğru olduğu anlamına gelmez.

### Başarısız testlerin ayrımı

1. [Webhook ve video HTTP testi](../services/backend/tests/test_channels.py#L276) tam grupta ilk HTTP çağrısında farklı asenkron döngüye bağlı PostgreSQL bağlantı hatası verdi. Tek başına geçti. Önce [anket testi](../services/backend/tests/test_app_design.py#L227) çalıştırıldığında hata yeniden oluştu. Testlerin kullandığı uygulama bağlantı havuzu, test oturumundan ayrı. Her HTTP testi için tutarlı bağlantı ömrü sağlanmalı. Bu sonuç canlı video servisinde kesinti kanıtı değildir.
2. [Personel bildirim kutusu](../services/backend/tests/test_staff_notify.py#L234) ilk sırada 30 TL beklerken 10 TL gördü. İki başarısız test birlikte tekrarlandığında ikisi de geçti. [Sorgu](../services/backend/app/api/v1/mobile.py#L147) yalnız oluşturma tarihine göre sıralıyor. [Model](../services/backend/app/models/staff_notification.py#L29) aynı veritabanı işlemi içinde eşit zaman üretebilen `now()` kullanıyor. Bu, sıralamadaki kararsızlığı açıklayabilecek güçlü bir neden. [PostgreSQL zaman işlevleri](https://www.postgresql.org/docs/15/functions-datetime.html) bu davranışı tanımlıyor. Oluş sırasını ifade eden artan bir alanla sıralamayı kararlı hâle getir. Eşit zamanlı çok sayfalı listeyi tekrar tekrar sına.

### İncelemenin sınırları

- Backend için Python 3.12 ve yalnız yerel sokete bağlı PostgreSQL 15.15 kullanıldı. Üretim Compose dosyası PostgreSQL 16, CI Python 3.11 tanımlıyor. Bu sürüm kombinasyonlarında da tekrar edilmeli.
- Web ve mobil mevcut yerel bağımlılıklarla denendi. Temiz Docker imajı, canlı Redis ve Celery worker, harici bankalar, SMS, WhatsApp, e-posta ve push sağlayıcıları uçtan uca sınanmadı.
- Finansal örneklerde doğrudan uygulama işlevleri, gerçek PostgreSQL işlemleri ve taklit dış servisler kullanıldı. Gerçek trafik, yük ve cihaz koşullarında hata sıklığı ölçülmedi.
- Yalnız rapor dosyası proje dizinine eklendi. Uygulama kaynakları, veritabanı geçişleri ve kullanıcıya ait değişiklikler düzenlenmedi. Ek deneyler geçici kopyada yürütüldü.

### İnceleme ortamının kapanışı

Testler tamamlandı. Geçici PostgreSQL sunucusunu durdurma komutu, çalışma alanı kredisi tükendiği için otomatik onay incelemesinden geçemedi. Son kontrolde yalnız geçici dizinde yerel soket kullanan test sunucusu çalışıyordu. Ağ üzerinden bağlantı kabul etmiyor. İnceleme kopyaları geçici dizinde kaldı. Bu test sunucusunu kapatma komutu aşağıdadır.

```sh
pg_ctl -D /tmp/einfak-audit.FOoDYx/pg -m fast -w stop
```

## 8. Uygulama sırası ve kapanış ölçütleri

**Bugün**

1. Yayındaki imaj sürümünü saptayıp gerekliyse yamalı Next.js sürümünü dağıtım öncesi doğrula. Form yükleme paketlerini de güncelle.
2. Aynı siparişin birden fazla iadesini sağlayıcı kayıtlarıyla karşılaştır. Belirsiz sonuçlarda öncelikle banka durumunu sorgula. Kısmi iade akışını ve ödeme toplamlarını düzeltmeden yeni sürümü onaylama.
3. Kurum ve para birimi bazında onaylı bağış, iade, kampanya, bağışçı ve muhasebe toplamlarını karşılaştıran salt okunur bir fark listesi oluştur. Kur farklarını ve geçmiş aktarım kayıtlarını ayrıca göster.
4. Çevrimdışı saha ekiplerine aktarım tamamlanmadan hesap değiştirmemelerini, kuyruğu boşaltmadan uygulama verisini silmemelerini ve makbuz tutarını onaydan önce kontrol etmelerini bildir.

**İlk düzeltme paketinde**

- Önce burada tekrarlanan finansal hataları kalıcı regresyon testlerine dönüştür. İki aşamalı iade, iki ayrı sipariş, tutar sınırı, aynı dosyanın iki kurumda kullanılması ve ortak telefon senaryolarına öncelik ver.
- Kur politikası, tüm satırların PDF’ye basılması, iptal edilmiş makbuzun bildirimden çıkarılması ve DERBİS çıktılarını birlikte ele al. Muhasebe sorumlusu örnek raporu kaynak satırlarıyla karşılaştırsın.
- Mobil kuyruğu atomik ve hesaba bağlı hâle getir. Reddedilen kayıtta düzenleme sun. Uçak modu, yeniden başlatma ve hesap değişimi denemelerini fiziksel cihazda yap.
- Planlı görevleri ve tarih filtrelerini düzelt. Test ortamında çalıştırılan her görev için son başarılı çalışma zamanı ve işlenen kayıt sayısını izle.

**Yayın onayı için henüz tamamlanması gereken kontrol listesi**

- [ ] Tam test grubu ve önceki iki hata farklı sırada tekrar geçti.
- [ ] Sağlayıcı test ortamında bir tam iade, iki kısmi iade, tekrar gönderim ve yanıt kaybı sonrası sonuçlar yerel kayıtlarla aynı.
- [ ] Eşzamanlı işlemlerden sonra bağış satırları, kampanya, bağışçı ve muhasebe raporları tutarlı.
- [ ] Makbuz, e-posta ve indirmeler bütün satırları ve doğru para birimlerini taşıyor. İptal edilen işlem için başarı mesajı çıkmıyor.
- [ ] Geçiş ve geri yükleme üretime denk bir hazırlık ortamında denendi. Mobil test, web derlemesi ve temel statik kontroller otomatik iş akışına eklendi.
