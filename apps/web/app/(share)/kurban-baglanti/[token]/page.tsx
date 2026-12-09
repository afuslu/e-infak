'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { useParams } from 'next/navigation'
import axios from 'axios'
import {
  Award, Check, ChevronRight, Clock, Copy, Download, Globe, Landmark, Package, Phone, Play, X,
} from 'lucide-react'

// Same-origin: /api/v1 is rewritten to the backend gateway, so images and JSON pass the CSP.
const API = '/api/v1/public/kurban-link'

type Certificate = {
  id: string
  product_id: string
  name: string
  kurban_type: string
  animal_label?: string | null
  number?: string | null
  date?: string | null
  slaughtered: boolean
  video_count: number
  video_url?: string | null
  image: string
}

type LinkPage = {
  audience: 'reseller' | 'slaughterer' | 'donor'
  audience_label: string
  organization: { name: string; logo_url?: string | null; phone?: string | null; website?: string | null; primary_color: string }
  partner: { name: string; logo_url?: string | null; phone?: string | null; website?: string | null; kind_label?: string } | null
  counterpart?: string | null
  expires_at: string
  date_from?: string | null
  date_to?: string | null
  summary: { orders: number; quantity: number; truncated: boolean }
  products: { id: string; title: string; orders: number; quantity: number; types: { label: string; quantity: number }[] }[]
  bank: { iban: string; account_holder: string; bank_name?: string | null } | null
  certificates: Certificate[]
}

function trDate(value?: string | null) {
  if (!value) return '—'
  const [y, m, d] = value.slice(0, 10).split('-')
  return `${d}.${m}.${y}`
}

function hostOf(url?: string | null) {
  if (!url) return ''
  return url.replace(/^https?:\/\//, '').replace(/\/$/, '')
}

function useCountdown(expiresAt?: string) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [])
  const left = expiresAt ? Math.max(0, new Date(expiresAt).getTime() - now) : 0
  const total = Math.floor(left / 1000)
  return {
    expired: Boolean(expiresAt) && left <= 0,
    days: Math.floor(total / 86400),
    hours: Math.floor((total % 86400) / 3600),
    minutes: Math.floor((total % 3600) / 60),
    seconds: total % 60,
  }
}

function CopyButton({ value }: { value: string }) {
  const [done, setDone] = useState(false)
  return (
    <button
      type="button"
      onClick={() => {
        navigator.clipboard?.writeText(value.replace(/\s+/g, value.startsWith('TR') ? '' : ' ')).then(() => {
          setDone(true)
          setTimeout(() => setDone(false), 1500)
        })
      }}
      className="inline-flex shrink-0 items-center gap-1 text-sm font-semibold text-sky-600 hover:text-sky-700"
    >
      {done ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
      {done ? 'Kopyalandı' : 'Kopyala'}
    </button>
  )
}

function Box({ value, label }: { value: number; label: string }) {
  return (
    <div className="flex flex-col items-center">
      <div className="flex h-14 w-14 items-center justify-center rounded-xl bg-white text-2xl font-bold tabular-nums text-gray-900 shadow-sm sm:h-16 sm:w-16 sm:text-3xl">
        {String(value).padStart(2, '0')}
      </div>
      <span className="mt-1 text-xs text-gray-500">{label}</span>
    </div>
  )
}

function Expired({ message }: { message: string }) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-gray-50 px-4">
      <div className="max-w-md rounded-2xl bg-white p-8 text-center shadow-sm ring-1 ring-gray-100">
        <Clock className="mx-auto h-10 w-10 text-gray-400" />
        <h1 className="mt-4 text-lg font-semibold text-gray-900">{message}</h1>
        <p className="mt-2 text-sm text-gray-500">Yeni bir bağlantı için sizi bu sayfaya yönlendiren kurumla iletişime geçin.</p>
      </div>
    </div>
  )
}

export default function KurbanLinkPage() {
  const params = useParams<{ token: string }>()
  const token = params?.token || ''
  const [data, setData] = useState<LinkPage | null>(null)
  const [error, setError] = useState('')
  const [open, setOpen] = useState<Record<string, boolean>>({})
  const [preview, setPreview] = useState<Certificate | null>(null)

  useEffect(() => {
    if (!token) return
    axios
      .get<LinkPage>(`${API}/${encodeURIComponent(token)}`)
      .then((res) => setData(res.data))
      .catch((err) => setError(err?.response?.status === 410 ? 'Bu bağlantının süresi dolmuş.' : 'Bu bağlantı geçersiz.'))
  }, [token])

  const countdown = useCountdown(data?.expires_at)
  const close = useCallback(() => setPreview(null), [])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [close])

  const groups = useMemo(() => {
    if (!data) return []
    return data.products.map((p) => ({ ...p, items: data.certificates.filter((c) => c.product_id === p.id) }))
  }, [data])

  if (error) return <Expired message={error} />
  if (!data) {
    return <div className="flex min-h-screen items-center justify-center bg-gray-50 text-sm text-gray-500">Yükleniyor…</div>
  }
  if (countdown.expired) return <Expired message="Bu bağlantının süresi dolmuş." />

  const org = data.organization
  const color = org.primary_color || '#065f46'
  const counterpartLabel = data.audience === 'donor' ? 'Bağışçı' : data.partner?.kind_label || 'Firma'
  const counterpart = data.audience === 'donor' ? data.counterpart : `${data.counterpart} — ${org.name}`
  const expiresText = new Date(data.expires_at).toLocaleString('tr-TR', {
    day: 'numeric', month: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit',
  })

  return (
    <div className="min-h-screen bg-gray-50 px-3 py-6 sm:px-6 sm:py-10">
      <div className="mx-auto max-w-5xl space-y-5">
        {/* Üst kart */}
        <section className="overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-gray-100">
          <div className="h-1.5" style={{ background: `linear-gradient(90deg, ${color}, #2dd4bf, #3b82f6)` }} />
          <div className="flex flex-col gap-6 p-5 sm:flex-row sm:items-center sm:justify-between sm:p-7">
            <div>
              {org.logo_url ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={org.logo_url} alt={org.name} className="h-14 max-w-[220px] object-contain" />
              ) : (
                <h1 className="text-2xl font-bold" style={{ color }}>{org.name}</h1>
              )}
              <div className="mt-4 flex flex-wrap gap-2">
                {org.phone && (
                  <a href={`tel:${org.phone.replace(/\s+/g, '')}`} className="inline-flex items-center gap-2 rounded-full bg-gray-100 px-3 py-1.5 text-sm text-gray-700 hover:bg-gray-200">
                    <Phone className="h-4 w-4" /> {org.phone}
                  </a>
                )}
                {org.website && (
                  <a href={org.website} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 rounded-full bg-gray-100 px-3 py-1.5 text-sm text-gray-700 hover:bg-gray-200">
                    <Globe className="h-4 w-4" /> {hostOf(org.website)}
                  </a>
                )}
              </div>
            </div>
            <div className="rounded-2xl bg-emerald-50 p-4 ring-1 ring-emerald-100 sm:min-w-[250px]">
              <p className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-emerald-600">
                <Clock className="h-4 w-4" /> Bağlantının kalan süresi
              </p>
              <div className="mt-3 flex items-start justify-center gap-2">
                {countdown.days > 0 && (<><Box value={countdown.days} label="gün" /><span className="pt-4 font-bold text-emerald-400">:</span></>)}
                <Box value={countdown.hours} label="saat" />
                <span className="pt-4 font-bold text-emerald-400">:</span>
                <Box value={countdown.minutes} label="dakika" />
                <span className="pt-4 font-bold text-emerald-400">:</span>
                <Box value={countdown.seconds} label="saniye" />
              </div>
              <p className="mt-2 text-center text-xs text-gray-500">{expiresText} tarihinde kapanır</p>
            </div>
          </div>
          <dl className="grid grid-cols-2 border-t border-gray-100 sm:grid-cols-4">
            {[
              [counterpartLabel, counterpart || '—', false],
              ['Tarih aralığı', `${trDate(data.date_from)} – ${trDate(data.date_to)}`, false],
              ['Sipariş', data.summary.orders, true],
              ['Toplam adet', data.summary.quantity, true],
            ].map(([label, value, big], i) => (
              <div key={String(label)} className={`px-5 py-4 ${i % 2 ? 'border-l' : ''} ${i > 1 ? 'border-t sm:border-t-0' : ''} ${i === 2 ? 'sm:border-l' : ''} border-gray-100`}>
                <dt className="text-xs font-medium uppercase tracking-wide text-gray-500">{label}</dt>
                <dd className={`mt-1 font-semibold text-gray-900 ${big ? 'text-xl' : 'text-sm'}`}>{value}</dd>
              </div>
            ))}
          </dl>
        </section>

        <div className={`grid gap-5 ${data.bank ? 'md:grid-cols-2' : ''}`}>
          {/* Alınan ürünler */}
          <section className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-gray-100">
            <h2 className="flex items-center gap-2 font-semibold text-gray-900">
              <Package className="h-5 w-5 text-emerald-600" /> Alınan ürünler
            </h2>
            <table className="mt-4 w-full text-sm">
              <thead>
                <tr className="border-b border-gray-100 text-left text-xs text-gray-500">
                  <th className="pb-2 font-medium">Ürün</th>
                  <th className="pb-2 text-right font-medium">Sipariş</th>
                  <th className="pb-2 pl-4 text-right font-medium">Adet</th>
                </tr>
              </thead>
              <tbody>
                {data.products.map((p) => (
                  <ProductRow key={p.id} product={p} open={!!open[p.id]} toggle={() => setOpen((o) => ({ ...o, [p.id]: !o[p.id] }))} />
                ))}
                {data.products.length === 0 && (
                  <tr><td colSpan={3} className="py-6 text-center text-gray-400">Bu bağlantıda henüz kayıt yok.</td></tr>
                )}
              </tbody>
              {data.products.length > 0 && (
                <tfoot>
                  <tr className="font-semibold text-gray-900">
                    <td className="pt-3">Toplam</td>
                    <td className="pt-3 text-right">{data.summary.orders}</td>
                    <td className="pt-3 pl-4 text-right">{data.summary.quantity}</td>
                  </tr>
                </tfoot>
              )}
            </table>
          </section>

          {/* Hesap bilgisi */}
          {data.bank && (
            <section className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-gray-100">
              <h2 className="flex items-center gap-2 font-semibold text-gray-900">
                <Landmark className="h-5 w-5 text-emerald-600" /> Hesap bilgisi
              </h2>
              <div className="mt-4 space-y-3">
                {[
                  ['IBAN', data.bank.iban, true],
                  ['Alıcı ünvanı', data.bank.account_holder, true],
                  ['Banka', data.bank.bank_name, false],
                ].filter(([, v]) => v).map(([label, value, copy]) => (
                  <div key={String(label)} className="flex items-center justify-between gap-3 rounded-xl border border-gray-200 px-4 py-3">
                    <div className="min-w-0">
                      <p className="text-xs text-gray-500">{label}</p>
                      <p className="mt-0.5 break-all font-semibold text-gray-900">{value}</p>
                    </div>
                    {copy && <CopyButton value={String(value)} />}
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>

        {/* Sertifikalar */}
        <section className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-gray-100">
          <h2 className="flex items-center gap-2 font-semibold text-gray-900">
            <Award className="h-5 w-5 text-emerald-600" /> Sertifikalar
            <span className="rounded-full bg-gray-100 px-2 py-0.5 text-xs font-medium text-gray-600">{data.certificates.length}</span>
          </h2>
          {data.summary.truncated && (
            <p className="mt-2 text-xs text-amber-600">Liste çok uzun olduğu için ilk {data.certificates.length} kayıt gösteriliyor.</p>
          )}
          {groups.map((g) => (
            <div key={g.id} className="mt-5">
              <div className="mb-3 flex flex-wrap items-center gap-2 border-l-4 border-emerald-500 pl-3">
                <h3 className="font-semibold text-gray-900">{g.title}</h3>
                <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-700">
                  {g.items.length} sertifika · {g.quantity} adet
                </span>
              </div>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
                {g.items.map((c) => (
                  <CertificateCard key={c.id} cert={c} onOpen={() => setPreview(c)} />
                ))}
              </div>
            </div>
          ))}
          {data.certificates.length === 0 && <p className="mt-4 text-sm text-gray-400">Henüz sertifika yok.</p>}
        </section>

        <p className="pb-4 text-center text-xs text-gray-400">{org.name} · e-infak</p>
      </div>

      {preview && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4" onClick={close} role="dialog" aria-modal="true">
          <div className="w-full max-w-3xl overflow-hidden rounded-2xl bg-white" onClick={(e) => e.stopPropagation()}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={preview.image} alt={`${preview.name} sertifikası`} className="w-full" />
            <div className="flex flex-wrap items-center justify-between gap-3 p-4">
              <div>
                <p className="font-semibold text-gray-900">{preview.name}</p>
                <p className="text-sm text-gray-500">{[preview.animal_label, `${preview.kurban_type} Kurbanı`, preview.number && `No: ${preview.number}`].filter(Boolean).join(' · ')}</p>
              </div>
              <div className="flex gap-2">
                {preview.video_url && (
                  <a href={preview.video_url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-2 text-sm font-semibold text-white hover:bg-emerald-700">
                    <Play className="h-4 w-4" /> Videoyu izle
                  </a>
                )}
                <a href={`${preview.image}?download=1`} className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 px-3 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-50">
                  <Download className="h-4 w-4" /> İndir
                </a>
                <button type="button" onClick={close} className="rounded-lg border border-gray-200 p-2 text-gray-500 hover:bg-gray-50" aria-label="Kapat">
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

function ProductRow({ product, open, toggle }: { product: LinkPage['products'][number]; open: boolean; toggle: () => void }) {
  return (
    <>
      <tr className="cursor-pointer border-b border-gray-100 hover:bg-gray-50" onClick={toggle}>
        <td className="py-3">
          <span className="inline-flex items-center gap-1.5 text-gray-800">
            <ChevronRight className={`h-4 w-4 text-gray-400 transition-transform ${open ? 'rotate-90' : ''}`} />
            {product.title}
          </span>
        </td>
        <td className="py-3 text-right text-gray-600">{product.orders}</td>
        <td className="py-3 pl-4 text-right font-semibold text-gray-900">{product.quantity}</td>
      </tr>
      {open && product.types.map((t) => (
        <tr key={t.label} className="border-b border-gray-50 text-xs text-gray-500">
          <td className="py-2 pl-7">{t.label}</td>
          <td />
          <td className="py-2 pl-4 text-right">{t.quantity}</td>
        </tr>
      ))}
    </>
  )
}

function CertificateCard({ cert, onOpen }: { cert: Certificate; onOpen: () => void }) {
  return (
    <div className="overflow-hidden rounded-xl bg-white shadow-sm ring-1 ring-gray-200 transition hover:shadow-md">
      <button type="button" onClick={onOpen} className="block w-full bg-gray-50" aria-label={`${cert.name} sertifikasını aç`}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={cert.image} alt="" loading="lazy" className="aspect-[4/3] w-full object-cover" />
      </button>
      <div className="flex items-center justify-between gap-2 px-3 py-2.5">
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-gray-900">{cert.name}</p>
          <p className="truncate text-xs text-gray-500">{[cert.animal_label, `${cert.kurban_type} Kurbanı`].filter(Boolean).join(' ')}</p>
        </div>
        {cert.video_url ? (
          <a href={cert.video_url} target="_blank" rel="noopener noreferrer" className="relative shrink-0 rounded-full p-1.5 text-teal-500 ring-1 ring-gray-200 hover:bg-teal-50" aria-label="Kesim videosu">
            <Play className="h-5 w-5 fill-current" />
            {cert.video_count > 0 && (
              <span className="absolute -right-1.5 -top-1.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-teal-600 px-1 text-[10px] font-bold text-white">{cert.video_count}</span>
            )}
          </a>
        ) : (
          <span className="hidden shrink-0 text-[11px] text-gray-400 sm:inline">{cert.slaughtered ? 'Kesildi' : 'Kesim bekliyor'}</span>
        )}
      </div>
    </div>
  )
}
