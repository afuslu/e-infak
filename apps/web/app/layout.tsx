import type { Metadata } from 'next'
import { headers } from 'next/headers'
import '@fontsource-variable/merriweather'
import './globals.css'
import { Providers } from './providers'
import { DemoBar } from '../components/DemoBar'
import { DonationCart } from '../components/DonationCart'
import { SiteWidgets } from '../components/site/SiteWidgets'
import { VersionWatcher } from '../components/VersionWatcher'
import { brandCssVariables } from '@e-infak/theme'
import { getSite } from '../lib/public-content'
import { isRtl } from '../lib/i18n'
import { fontVariables } from '../lib/site-fonts'
import { localizedPath } from '../lib/locale-path'

export async function generateMetadata(): Promise<Metadata> {
  const requestHeaders = await headers()
  const host = requestHeaders.get('host') || ''
  const protocol = requestHeaders.get('x-forwarded-proto') || 'https'
  const metadataBase = host ? new URL(`${protocol}://${host}`) : undefined
  const site = await getSite()
  const pathname = requestHeaders.get('x-pathname') || '/'
  // Pages that only make sense for one visitor (payments, portals, panels) stay out of search engines.
  const PRIVATE = ['/admin', '/giris', '/sifre', '/platform', '/portal', '/bagis/basarili', '/bagis/hata', '/bagis/sepetim', '/verify/receipt', '/site-yapici-cerceve', '/kurban-baglanti']
  const robots = PRIVATE.some((p) => pathname === p || pathname.startsWith(`${p}/`) || pathname.startsWith(p)) ? { index: false, follow: false } : undefined
  // Each page is its own canonical address (pages with query-dependent content set their own).
  const canonical = pathname
  if (!site) {
    return {
      robots,
      metadataBase,
      title: { default: 'e-infak.org — Online Bağış Platformu', template: '%s | e-infak.org' },
      description: 'Dernek ve vakıflar için bağış sitesi, online ödeme, havale eşleştirme, makbuz, SMS ve bağışçı yönetimi tek panelde.',
      icons: { icon: '/images/e-infak/mark.png', apple: '/images/e-infak/mark.png' },
      openGraph: {
        title: 'e-infak.org — Online Bağış Platformu',
        description: 'Dernek ve vakıflar için bağış sitesi, online ödeme, havale eşleştirme, makbuz, SMS ve bağışçı yönetimi tek panelde.',
        type: 'website',
        url: '/',
        siteName: 'e-infak.org',
        images: [{ url: '/og-einfak', width: 1200, height: 630, alt: 'e-infak.org' }],
      },
      alternates: { canonical },
    }
  }
  // hreflang: every site language has its own address (/en/…); Turkish is the default (x-default).
  const prefix = requestHeaders.get('x-locale-prefix')
  const languages = (site.languages || []).length > 1
    ? Object.fromEntries([...site.languages.map((l) => [l, localizedPath(pathname, l)]), ['x-default', pathname]])
    : undefined
  const localizedCanonical = prefix ? localizedPath(pathname, prefix) : canonical
  // Organisation SEO settings (Site Ayarları) win over the generated defaults.
  const title = site.seo.title || site.name
  const description = site.seo.description || site.hero.subtitle || site.tagline || undefined
  return {
    metadataBase,
    title: { default: title, template: `%s | ${site.name}` },
    description,
    keywords: site.seo.keywords ? site.seo.keywords.split(',').map((k) => k.trim()).filter(Boolean) : undefined,
    icons: site.favicon_url ? { icon: site.favicon_url } : undefined,
    alternates: { canonical: localizedCanonical, languages },
    robots,
    openGraph: {
      title, description, type: 'website', url: localizedCanonical, siteName: site.name,
      images: site.hero.image_url ? [site.hero.image_url] : site.logo_url ? [site.logo_url] : undefined,
    },
  }
}

export default async function RootLayout({
  children,
}: {
  children: React.ReactNode
}) {
  const requestHeaders = await headers()
  const locale = requestHeaders.get('x-locale') || 'tr'
  const pathname = requestHeaders.get('x-pathname') || '/'
  const site = await getSite()
  // Organisation colours are rendered here so the first paint is already themed.
  const brandStyle = site ? (brandCssVariables(site.primary_color, site.accent_color) as React.CSSProperties) : undefined
  const showCart = Boolean(site) || pathname.startsWith('/bagis/sepetim')
  return (
    <html lang={locale} dir={isRtl(locale) ? 'rtl' : 'ltr'} className={fontVariables}>
      <body className="font-sans" style={brandStyle}>
        <Providers>
          <DemoBar />
          {children}
          {showCart && <DonationCart cartStyle={site?.design?.cart_style} />}
          {site && <SiteWidgets />}
          <VersionWatcher />
        </Providers>
      </body>
    </html>
  )
}
