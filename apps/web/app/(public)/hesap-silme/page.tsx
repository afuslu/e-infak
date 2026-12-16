import type { Metadata } from 'next'
import Link from 'next/link'
import { Identity, LegalShell, loadLegal } from '../../../components/legal/LegalPage'

export const metadata: Metadata = { title: 'Hesap Silme', alternates: { canonical: '/hesap-silme' } }

/** Account deletion page whose address is given to Google Play and the App Store. */
export default async function AccountDeletionPage() {
  const { legal, siteName } = await loadLegal()
  const name = legal?.legal_name || siteName
  return (
    <LegalShell title="Bağışçı Hesabını Silme">
      <p>
        <strong>{name}</strong> mobil uygulamasında veya sitesinde açtığınız bağışçı hesabını istediğiniz zaman silebilirsiniz.
      </p>
      <h2 id="uygulamadan">Uygulamadan silme</h2>
      <ol>
        <li>Uygulamayı açın ve bağışçı hesabınızla giriş yapın.</li>
        <li><strong>Hesabım › Ayarlar</strong> ekranını açın.</li>
        <li>En alttaki <strong>hesabı silme</strong> düğmesine dokunup onaylayın. Hesabınız hemen silinir.</li>
      </ol>
      <h2 id="uygulamasiz">Uygulama olmadan silme</h2>
      <p>
        Uygulama telefonunuzda yoksa <Link href="/iletisim">iletişim sayfasından</Link> hesabınızın silinmesini isteyin; mesajınıza hesabınızdaki
        telefon numarasını veya e-posta adresini yazın. Kimliğinizi doğruladıktan sonra en geç 30 gün içinde silinir.
      </p>
      <h2 id="silinen">Neler silinir?</h2>
      <ul>
        <li>Bağışçı girişiniz ve açık oturumlarınız,</li>
        <li>Kayıtlı kartlarınız ve düzenli bağış talimatlarınız,</li>
        <li>Bildirim aldığınız cihazlar ile SMS ve e-posta izinleriniz.</li>
      </ul>
      <h2 id="saklanan">Neler saklanır?</h2>
      <p>
        Kesilmiş bağış makbuzları ve bunlara ait kayıtlar, dernekler ve vergi mevzuatının öngördüğü süre boyunca saklanır; süre dolunca silinir.
        Ayrıntılar için <Link href="/kvkk">KVKK aydınlatma metnine</Link> bakabilirsiniz.
      </p>
      <h2 id="iletisim">İletişim</h2>
      <Identity legal={legal} siteName={siteName} />
    </LegalShell>
  )
}
