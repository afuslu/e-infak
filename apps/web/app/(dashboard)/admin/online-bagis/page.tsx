'use client'

/** STK PRO "Online Bağış": card donations from the virtual POS, refreshed every 60 seconds. */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { ArrowRightLeft, Ban, CreditCard, Eye, EyeOff, FileDown, MessageCircle, RefreshCw, ShoppingBasket, UserCog, UserRound } from 'lucide-react'
import { adminGet, adminSend, apiErrorMessage, can, formatMoney, useAdminAccess, whatsappUrl } from '../../../../lib/admin-access'
import { Modal, toast } from '../../../../components/admin/ui'
import { type ListColumn, ListView, RowAction, usePageSize } from '../../../../components/admin/ListView'
import { downloadReceiptPdf } from '../../../../components/admin/ManualReceiptForm'
import { formatPhone } from '../../../../components/admin/donors/types'
import { ChangeStaffDialog, MoveReceiptDialog, RemoveReceiptDialog } from '../../../../components/admin/donors/ReceiptActions'

interface PosRow {
  id: string; receipt_number: string; receipt_seq: number | null; transaction_id: string | null; donor_id: string
  donor_name: string; donor_phone: string | null; amount_cents: number; currency: string; donor_message: string | null
  paid_at: string; status: string; source: string | null; campaign_title: string | null; on_behalf_of: string | null
  issued_by_id: string | null; issued_by_name: string | null; paid_by_name: string | null; movable?: boolean
  removable?: boolean; online?: boolean; bank_matched?: boolean
  quantity?: number; intent?: string | null
  /** Items of the receipt (an online order's basket); the row itself sums them. */
  lines?: PosRow[]
}

const REFRESH = 60
const PROVIDER_LABEL: Record<string, string> = {
  vakifkatilim: 'Vakıf Katılım 3D', ziraatpay: 'Ziraat Katılım 3D', iyzico: 'iyzico', paytr: 'PayTR', nestpay: 'Nestpay 3D',
}
const STATUS: Record<string, [string, string]> = {
  confirmed: ['Başarılı', 'border-emerald-200 bg-emerald-50 text-emerald-700'],
  refunded: ['İade', 'border-sky-200 bg-sky-50 text-sky-700'],
  failed: ['Başarısız', 'border-rose-200 bg-rose-50 text-rose-700'],
  pending: ['Bekliyor', 'border-amber-200 bg-amber-50 text-amber-700'],
}
const EMPTY: Record<string, string> = { q: '', start: '', end: '', status: 'confirmed', min: '', max: '' }

export default function OnlineDonationsPage() {
  const { data: access } = useAdminAccess()
  const [filters, setFilters] = useState(EMPTY)
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = usePageSize('online-donations', 10)
  const [data, setData] = useState<{ total: number; totals: { currency: string; count: number; total_cents: number }[]; items: PosRow[] }>({ total: 0, totals: [], items: [] })
  const [loading, setLoading] = useState(true)
  const [showTotal, setShowTotal] = useState(false)
  const [countdown, setCountdown] = useState(REFRESH)
  const busy = useRef(false)
  const [moving, setMoving] = useState<PosRow | null>(null)
  const [staffing, setStaffing] = useState<PosRow | null>(null)
  const [basket, setBasket] = useState<PosRow | null>(null)
  const [removing, setRemoving] = useState<PosRow | null>(null)
  const [autoStaff, setAutoStaff] = useState<boolean | null>(null)
  const canFix = can(access, 'receipts.cancel')
  const canStaff = can(access, 'receipts.for_others')
  const canSettings = can(access, 'settings.manage')

  useEffect(() => {
    adminGet<{ auto_staff: boolean }>('/donations-online-settings').then((r) => setAutoStaff(r.data.auto_staff)).catch(() => {})
  }, [])
  const toggleAutoStaff = async () => {
    const next = !autoStaff
    try {
      const res = await adminSend<{ auto_staff: boolean }>('put', '/donations-online-settings', { auto_staff: next })
      setAutoStaff(res.data.auto_staff)
      toast.ok(next ? 'Online makbuzlar bağışçının temsilcisine yazılacak' : 'Online makbuzlar artık personele otomatik yazılmayacak')
    } catch (err) {
      toast.error(apiErrorMessage(err, 'Ayar kaydedilemedi'))
    }
  }

  const params = useMemo(() => {
    const toCents = (v: string) => (v ? Math.round(Number(v.replace(/\./g, '').replace(',', '.')) * 100) || undefined : undefined)
    return {
      payment_method: 'credit_card', issued_by: 'pos', group: true, page, page_size: pageSize,
      q: filters.q || undefined, start: filters.start || undefined, end: filters.end || undefined,
      status: filters.status || undefined, min_amount_cents: toCents(filters.min), max_amount_cents: toCents(filters.max),
    }
  }, [filters, page, pageSize])

  const load = useCallback(async (quiet = false) => {
    if (busy.current) return
    busy.current = true
    if (!quiet) setLoading(true)
    try {
      const res = await adminGet<typeof data>('/donations', params)
      setData({ total: res.data.total || 0, totals: res.data.totals || [], items: res.data.items || [] })
    } catch (err) {
      if (!quiet) toast.error(apiErrorMessage(err, 'Online bağışlar yüklenemedi'))
    } finally {
      busy.current = false
      setLoading(false)
      setCountdown(REFRESH)
    }
  }, [params])
  useEffect(() => { load() }, [load])

  // STK PRO: "Otomatik yenileme: 60 sn" — counts down and reloads quietly while the tab is visible.
  useEffect(() => {
    const t = setInterval(() => {
      if (document.visibilityState !== 'visible') return
      setCountdown((c) => {
        if (c <= 1) { load(true); return REFRESH }
        return c - 1
      })
    }, 1000)
    return () => clearInterval(t)
  }, [load])

  const columns: ListColumn<PosRow>[] = [
    { key: 'order', header: 'Sipariş ID', render: (r) => <span className="whitespace-nowrap font-mono text-[12px] text-emerald-700">{r.transaction_id || r.receipt_number}</span> },
    {
      key: 'donor', header: 'Bağışçı', filter: { type: 'text', param: 'q', placeholder: 'Ad, telefon, makbuz' },
      render: (r) => (
        <div className="whitespace-nowrap">
          <Link href={`/admin/bagiscilar/${r.donor_id}`} className="font-bold uppercase text-emerald-700 hover:underline">{r.donor_name}</Link>
          {r.paid_by_name && <div className="text-[11px] text-gray-500">Ödeyen: {r.paid_by_name}</div>}
        </div>
      ),
    },
    { key: 'phone', header: 'Cep Telefon', render: (r) => <span className="whitespace-nowrap tabular-nums">{formatPhone(r.donor_phone) || '—'}</span> },
    {
      key: 'amount', header: 'Tutar', align: 'right', filter: { type: 'numberrange', min: 'min', max: 'max' },
      render: (r) => <span className="whitespace-nowrap font-bold tabular-nums text-emerald-700">{formatMoney(r.amount_cents, r.currency)}</span>,
    },
    {
      key: 'campaign', header: 'Bağış Kalemi',
      render: (r) => (r.lines?.length ?? 1) > 1 ? (
        <button type="button" onClick={() => setBasket(r)}
          className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-emerald-200 bg-emerald-50 px-2 py-1 text-[12px] font-semibold text-emerald-700 hover:bg-emerald-100">
          <ShoppingBasket className="h-3.5 w-3.5" aria-hidden="true" /> Sepet ({r.lines!.length} kalem)
        </button>
      ) : (
        <div className="max-w-[240px]">
          <span className="line-clamp-1 font-semibold text-gray-800">{r.campaign_title || '—'}</span>
          {r.on_behalf_of && <div className="line-clamp-1 text-[11px] text-gray-500">Adına: {r.on_behalf_of}</div>}
        </div>
      ),
    },
    { key: 'note', header: 'Bağış Notu', render: (r) => <span title={r.donor_message || undefined} className="line-clamp-1 max-w-[260px] text-gray-600">{r.donor_message || '—'}</span> },
    {
      key: 'date', header: 'İşlem Tarihi', filter: { type: 'daterange', from: 'start', to: 'end' },
      render: (r) => <span className="whitespace-nowrap tabular-nums">{new Date(r.paid_at).toLocaleString('tr-TR', { dateStyle: 'short', timeStyle: 'medium' })}</span>,
    },
    { key: 'receipt', header: 'Makbuz', render: (r) => <span className="rounded-md border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 text-[12px] font-semibold text-emerald-700">#{r.receipt_seq || r.receipt_number.slice(-6)}</span> },
    { key: 'staff', header: 'Personel', render: (r) => <span className="whitespace-nowrap text-gray-700">{r.issued_by_name || 'Web'}</span> },
    { key: 'bank', header: 'Banka', render: (r) => <span className="whitespace-nowrap">{PROVIDER_LABEL[r.source || ''] || r.source || '—'}</span> },
    {
      key: 'status', header: 'Durum', filter: { type: 'select', param: 'status', options: Object.entries(STATUS).map(([k, [l]]) => ({ value: k, label: l })) },
      render: (r) => { const [l, c] = STATUS[r.status] || [r.status, '']; return <span className={`rounded-md border px-1.5 py-0.5 text-[12px] font-semibold ${c}`}>{l}</span> },
    },
  ]

  const success = data.totals.reduce((n, t) => n + t.count, 0)
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary-50 text-primary-700"><CreditCard className="h-5 w-5" /></div>
        <h1 className="text-2xl font-bold text-gray-900">Online Bağış</h1>
        <div className="ms-auto flex items-center gap-2 rounded-xl border border-gray-200 bg-white px-3 py-1.5 text-[13px]">
          <span className="flex h-7 w-7 items-center justify-center rounded-full border-2 border-primary-500 text-[11px] font-bold tabular-nums text-primary-700">{countdown}</span>
          <span className="font-semibold text-gray-700">Otomatik yenileme: {REFRESH} sn</span>
          <button type="button" onClick={() => load()} className="ms-1 inline-flex items-center gap-1 rounded-lg bg-primary-50 px-2.5 py-1 font-semibold text-primary-700 hover:bg-primary-100">
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} /> Şimdi yenile
          </button>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {([
          ['confirmed', 'Başarılı'],
          ['failed', 'Başarısız / Yarım Kalan'],
          ['pending', 'Bekleyen'],
          ['refunded', 'İade'],
          ['', 'Tümü'],
        ] as const).map(([val, lbl]) => (
          <button
            key={val || 'all'}
            type="button"
            onClick={() => { setFilters((f) => ({ ...f, status: val })); setPage(1) }}
            className={`rounded-full border px-3 py-1.5 text-xs font-semibold transition ${
              filters.status === val
                ? val === 'failed'
                  ? 'border-rose-600 bg-rose-600 text-white'
                  : 'border-primary-600 bg-primary-600 text-white'
                : 'border-gray-200 bg-white text-gray-600 hover:border-gray-300 hover:bg-gray-50'
            }`}
          >
            {lbl}
          </button>
        ))}
        {autoStaff !== null && (
          <label className={`ms-auto inline-flex items-center gap-2 text-xs font-semibold text-gray-600 ${canSettings ? 'cursor-pointer' : 'opacity-70'}`}
            title={canSettings ? '' : 'Değiştirmek için kurum ayarları yetkisi gerekir'}>
            <input type="checkbox" className="h-4 w-4 accent-primary-600" checked={autoStaff} disabled={!canSettings} onChange={toggleAutoStaff} />
            Online makbuzları bağışçının temsilcisine otomatik yaz
          </label>
        )}
        {can(access, 'receipts.view_all') && (
          <Link href="/admin/basarisiz-odemeler" className="rounded-full border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-700 hover:border-rose-300">Banka hataları ve nedenleri →</Link>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-slate-200/80 bg-white px-5 py-3.5 text-[13.5px] text-gray-500">
        <span>{STATUS[filters.status]?.[0] || 'Toplam'} işlem: <b className="tabular-nums text-gray-900">{success.toLocaleString('tr-TR')}</b> · özet her yenilemede güncellenir</span>
        {(can(access, 'bank.totals') || can(access, 'receipts.view_all')) && (
          <button type="button" onClick={() => setShowTotal((v) => !v)} className="ms-auto inline-flex items-center gap-1.5 font-semibold text-gray-700 hover:text-gray-900">
            Toplam Tutar{showTotal ? `: ${data.totals.map((t) => formatMoney(t.total_cents, t.currency)).join(' · ') || formatMoney(0)}` : ''}
            {showTotal ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
          </button>
        )}
      </div>
      <ListView storageKey="online-donations" columns={columns} rows={data.items} total={data.total} loading={loading} rowKey={(r) => r.id}
        page={page} pageSize={pageSize} onPage={setPage} onPageSize={(n) => { setPageSize(n); setPage(1) }}
        filters={filters} onApplyFilters={(f) => { setFilters(f); setPage(1) }}
        rowActions={(r) => {
          const isFailedOrPending = r.status === 'failed' || r.status === 'pending'
          const origin = typeof window !== 'undefined' ? window.location.origin : ''
          const amountStr = formatMoney(r.amount_cents, r.currency)
          const isBasket = (r.lines?.length ?? 1) > 1
          const campStr = r.campaign_title ? ` (${r.campaign_title})` : ''
          const wa = r.donor_phone
            ? whatsappUrl(
                r.donor_phone,
                isFailedOrPending
                  ? `Selamün aleyküm ${r.donor_name}, ${amountStr} tutarındaki${campStr} online bağış işleminizin tamamlanamadığını gördük. Dilerseniz buradan tekrar deneyebilir veya Havale/EFT ile tamamlayabilirsiniz: ${origin}/bagis/sepetim?odeme=havale`
                  : `Selamün aleyküm ${r.donor_name}, ${amountStr} tutarındaki${campStr} bağışınız için çok teşekkür ederiz. Allah kabul etsin.`,
              )
            : null
          return (
            <>
              {wa && (
                <RowAction
                  label={isFailedOrPending ? 'WhatsApp ile kurtar' : 'WhatsApp teşekkür'}
                  icon={MessageCircle}
                  tone="success"
                  onClick={() => window.open(wa, '_blank', 'noopener,noreferrer')}
                />
              )}
              <RowAction label="Sepeti göster" icon={ShoppingBasket} onClick={() => setBasket(r)} />
              {!isFailedOrPending && !isBasket && (
                <RowAction label="Makbuz PDF" icon={FileDown} tone="success" onClick={() => downloadReceiptPdf(r.id, r.receipt_number).catch(() => toast.error('PDF indirilemedi'))} />
              )}
              {r.status === 'confirmed' && canFix && (
                <RowAction label="Başka bağışçıya eşle" icon={ArrowRightLeft} onClick={() => setMoving(r)} />
              )}
              {r.status === 'confirmed' && canStaff && (
                <RowAction label="Personel değiştir" icon={UserCog} onClick={() => setStaffing(r)} />
              )}
              <RowAction label="Bağışçı kartı" icon={UserRound} href={`/admin/bagiscilar/${r.donor_id}`} />
              {r.status === 'confirmed' && r.removable && canFix && (
                <RowAction label="Makbuzu iptal et (para iade edilmez)" icon={Ban} tone="danger" onClick={() => setRemoving(r)} />
              )}
            </>
          )
        }}
        empty="Online bağış yok" />
      {moving && <MoveReceiptDialog donation={moving} donorId={moving.donor_id} online onClose={() => setMoving(null)} onDone={() => load()} />}
      {basket && (
        <Modal title={`Sepet — ${basket.transaction_id || `#${basket.receipt_seq ?? ''}`}`} size="lg" onClose={() => setBasket(null)}
          description={`${basket.donor_name} · ${formatMoney(basket.amount_cents, basket.currency)}`}>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[13px]">
              <thead className="border-b border-gray-200 text-[12px] text-gray-500">
                <tr>
                  <th className="py-2 pe-3 font-semibold">Kampanya</th>
                  <th className="py-2 pe-3 text-right font-semibold">Adet</th>
                  <th className="py-2 pe-3 text-right font-semibold">Tutar</th>
                  <th className="py-2 pe-3 font-semibold">Adına</th>
                  <th className="py-2 pe-3 font-semibold">Bağış Notu</th>
                  <th className="py-2"><span className="sr-only">Makbuz PDF</span></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {(basket.lines?.length ? basket.lines : [basket]).map((l) => (
                  <tr key={l.id}>
                    <td className="py-2 pe-3 font-semibold text-gray-800">
                      {l.campaign_title || '—'}
                      {l.intent && <span className="ms-1 text-[11px] font-normal text-gray-500">({l.intent})</span>}
                    </td>
                    <td className="py-2 pe-3 text-right tabular-nums">{l.quantity || 1}</td>
                    <td className="py-2 pe-3 text-right font-semibold tabular-nums text-emerald-700">{formatMoney(l.amount_cents, l.currency)}</td>
                    <td className="py-2 pe-3 text-gray-700">{l.on_behalf_of || '—'}</td>
                    <td className="py-2 pe-3 text-gray-600">{l.donor_message || '—'}</td>
                    <td className="py-2 text-right">
                      {l.status === 'confirmed' && (
                        <button type="button" aria-label={`${l.campaign_title || 'Kalem'} makbuz PDF`}
                          onClick={() => downloadReceiptPdf(l.id, l.receipt_number).catch(() => toast.error('PDF indirilemedi'))}
                          className="rounded-lg p-1.5 text-emerald-700 hover:bg-emerald-50">
                          <FileDown className="h-4 w-4" aria-hidden="true" />
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="border-t border-gray-200">
                <tr>
                  <td className="py-2 pe-3 font-semibold text-gray-700">Toplam</td>
                  <td />
                  <td className="py-2 pe-3 text-right font-bold tabular-nums text-emerald-700">{formatMoney(basket.amount_cents, basket.currency)}</td>
                  <td colSpan={3} />
                </tr>
              </tfoot>
            </table>
          </div>
        </Modal>
      )}
      {removing && (
        <RemoveReceiptDialog donation={removing} lineCount={removing.lines?.length || 1}
          onClose={() => setRemoving(null)} onDone={() => load()} />
      )}
      {staffing && <ChangeStaffDialog donation={staffing} currentId={staffing.issued_by_id} onClose={() => setStaffing(null)} onDone={() => load()} />}
    </div>
  )
}
