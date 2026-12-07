'use client'

/** Receipt corrections on the donor card: remove a receipt with its bank match, move it, merge duplicate cards. */
import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import axios from 'axios'
import { adminApiBase, adminAuthHeaders, adminGet, adminSend, apiErrorMessage, formatMoney } from '../../../lib/admin-access'
import { DonorPicker, type PickedDonor } from '../DonorPicker'
import { inputClass } from '../FormKit'
import { Modal, toast } from '../ui'
import type { DonorDonation } from './types'

const ghost = 'rounded-lg border border-gray-200 px-4 py-2 text-[13px] font-semibold text-gray-700 hover:bg-gray-50'
const primary = 'rounded-lg bg-primary-600 px-4 py-2 text-[13px] font-semibold text-white hover:bg-primary-700 disabled:opacity-50'
const danger = 'rounded-lg bg-rose-600 px-4 py-2 text-[13px] font-semibold text-white hover:bg-rose-700 disabled:opacity-50'

type ReceiptRef = Pick<DonorDonation, 'id' | 'receipt_number' | 'amount_cents' | 'currency'>

const label = (d: ReceiptRef) => `#${d.receipt_number} · ${formatMoney(d.amount_cents, d.currency)}`

export function RemoveReceiptDialog({ donation, lineCount = 1, onClose, onDone }: {
  donation: ReceiptRef & Pick<DonorDonation, 'bank_matched' | 'online'>
  /** Items in the online order's basket; all of them are cancelled together. */
  lineCount?: number
  onClose: () => void; onDone: () => void
}) {
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const title = donation.online ? 'Makbuzu İptal Et' : donation.bank_matched ? 'Makbuz ve Eşleştirme Sil' : 'Makbuzu Sil'

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true)
    try {
      const res = await adminSend<{ transfer_id: string | null }>('post', `/donations/${donation.id}/remove`, { reason: reason.trim() })
      toast.ok(res.data.transfer_id
        ? 'Makbuz iptal edildi; hareket Banka Hareketleri\'nde yeniden eşleşme bekliyor'
        : 'Makbuz iptal edildi')
      onClose()
      onDone()
    } catch (err) {
      toast.error(apiErrorMessage(err, 'Makbuz silinemedi'))
      setBusy(false)
    }
  }

  return (
    <Modal title={title} description={label(donation)} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <p className="text-[13px] text-gray-600">
          Makbuz iptal edilir, tutar toplamlardan düşer.
          {donation.online
            ? ` Kartla alınan para iade edilmez, bankada kalır. Parayı bağışçıya geri göndermek için İade kullanın.${lineCount > 1 ? ` Sepetteki ${lineCount} kalemin hepsi iptal olur.` : ''}`
            : donation.bank_matched
            ? ' Banka hareketi “Eşleşmedi” durumuna döner; Banka Hareketleri\'nden doğru bağışçıya yeniden makbuz ekleyebilirsiniz. Havale birden çok kaleme bölündüyse hepsi iptal olur.'
            : ' Bu makbuza bağlı banka hareketi yok. Makbuz yalnızca yanlış karttaysa silmek yerine “Başka karta taşı” kullanın.'}
        </p>
        <label className="block text-xs font-bold text-gray-600">Neden
          <input autoFocus className={`${inputClass} mt-1`} value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} placeholder="Örn. mükerrer kayıt" />
        </label>
        <div className="flex justify-end gap-2">
          <button type="button" className={ghost} onClick={onClose}>Vazgeç</button>
          <button type="submit" className={danger} disabled={busy || reason.trim().length < 3}>{busy ? 'Siliniyor…' : title}</button>
        </div>
      </form>
    </Modal>
  )
}

export function MoveReceiptDialog({ donation, donorId, online = false, onClose, onDone }: {
  donation: ReceiptRef; donorId: string; online?: boolean; onClose: () => void; onDone: () => void
}) {
  const [target, setTarget] = useState<PickedDonor | null>(null)
  const [busy, setBusy] = useState(false)
  const same = target?.id === donorId

  const submit = async () => {
    if (!target) return
    setBusy(true)
    try {
      await adminSend('post', `/donations/${donation.id}/move`, { donor_id: target.id })
      toast.ok(`Makbuz ${target.full_name} kartına taşındı`)
      onClose()
      onDone()
    } catch (err) {
      toast.error(apiErrorMessage(err, 'Makbuz taşınamadı'))
      setBusy(false)
    }
  }

  return (
    <Modal title={online ? 'Başka Bağışçıya Eşle' : 'Makbuzu Başka Karta Taşı'} description={label(donation)} onClose={onClose}>
      <div className="space-y-4">
        <p className="text-[13px] text-gray-600">
          {online
            ? 'Kartla ödeme olduğu gibi kalır; makbuz ve tutar seçtiğiniz bağışçının kartına geçer. Ödemeyi yapan kişi makbuzda “ödeyen” olarak saklanır.'
            : 'Makbuz numarası, tutar ve banka eşleşmesi aynı kalır.'} Çok kalemli makbuzun tüm kalemleri birlikte taşınır.
        </p>
        <DonorPicker value={target} onChange={setTarget} label="Doğru bağışçı" />
        {same && <p className="text-[12px] font-semibold text-rose-600">Makbuz zaten bu kartta.</p>}
        <div className="flex justify-end gap-2">
          <button type="button" className={ghost} onClick={onClose}>Vazgeç</button>
          <button type="button" className={primary} disabled={busy || !target || same} onClick={submit}>{busy ? 'Taşınıyor…' : 'Taşı'}</button>
        </div>
      </div>
    </Modal>
  )
}

export function MergeDonorDialog({ donorId, donorName, onClose }: { donorId: string; donorName: string; onClose: () => void }) {
  const router = useRouter()
  const [target, setTarget] = useState<PickedDonor | null>(null)
  const [busy, setBusy] = useState(false)
  const same = target?.id === donorId

  const submit = async () => {
    if (!target) return
    setBusy(true)
    try {
      await adminSend('post', '/donors/merge', { target_id: target.id, source_ids: [donorId] })
      toast.ok('Kartlar birleştirildi')
      router.push(`/admin/bagiscilar/${target.id}`)
    } catch (err) {
      toast.error(apiErrorMessage(err, 'Kartlar birleştirilemedi'))
      setBusy(false)
    }
  }

  return (
    <Modal title="Kartları Birleştir" description={donorName} onClose={onClose}>
      <div className="space-y-4">
        <p className="text-[13px] text-gray-600">
          Bu karttaki tüm makbuz, not ve kayıtlar seçtiğiniz asıl karta taşınır; <strong>bu kart kalıcı olarak silinir</strong>.
          Aynı bağış iki kez kaydedildiyse önce fazla makbuzu silin.
        </p>
        <DonorPicker value={target} onChange={setTarget} label="Kalacak asıl kart" />
        {same && <p className="text-[12px] font-semibold text-rose-600">Farklı bir kart seçin.</p>}
        <div className="flex justify-end gap-2">
          <button type="button" className={ghost} onClick={onClose}>Vazgeç</button>
          <button type="button" className={danger} disabled={busy || !target || same} onClick={submit}>{busy ? 'Birleştiriliyor…' : 'Birleştir'}</button>
        </div>
      </div>
    </Modal>
  )
}

const toCents = (value: string) => Math.round(Number(value.replace(/\./g, '').replace(',', '.')) * 100) || 0
const fromCents = (cents: number) => (cents / 100).toLocaleString('tr-TR', { maximumFractionDigits: 2, useGrouping: false })

/** STK PRO "makbuzu düzenle": one item's campaign and, on staff receipts without a bank/card payment, its amount. */
export function EditReceiptDialog({ donation, onClose, onDone }: {
  donation: ReceiptRef & Pick<DonorDonation, 'campaign_id' | 'amount_editable'>; onClose: () => void; onDone: () => void
}) {
  const [campaigns, setCampaigns] = useState<{ id: string; title: string }[]>([])
  const [campaignId, setCampaignId] = useState(donation.campaign_id || '')
  const [amount, setAmount] = useState(fromCents(donation.amount_cents))
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    axios.get(`${adminApiBase()}/api/v1/campaigns`, { headers: adminAuthHeaders(), params: { page_size: 500 } })
      .then((res) => setCampaigns(res.data.items || []))
      .catch(() => toast.error('Kampanya listesi yüklenemedi'))
  }, [])

  const cents = toCents(amount)
  const changed = campaignId !== (donation.campaign_id || '') || (!!donation.amount_editable && cents !== donation.amount_cents)
  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true)
    try {
      await adminSend('post', `/donations/${donation.id}/edit`, {
        campaign_id: campaignId || null,
        ...(donation.amount_editable ? { amount_cents: cents } : {}),
        reason: reason.trim(),
      })
      toast.ok('Makbuz güncellendi')
      onClose()
      onDone()
    } catch (err) {
      toast.error(apiErrorMessage(err, 'Makbuz güncellenemedi'))
      setBusy(false)
    }
  }

  return (
    <Modal title="Makbuzu Düzenle" description={label(donation)} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <p className="text-[13px] text-gray-600">Makbuz numarası aynı kalır; kampanya ve bağışçı toplamları yeni kaleme ve tutara göre düzeltilir.</p>
        <label className="block text-xs font-bold text-gray-600">Bağış kalemi
          <select autoFocus className={`${inputClass} mt-1`} value={campaignId} onChange={(e) => setCampaignId(e.target.value)}>
            {!campaigns.some((c) => c.id === campaignId) && <option value={campaignId}>{campaignId ? 'Mevcut kalem' : 'Seçin'}</option>}
            {campaigns.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
          </select>
        </label>
        <label className="block text-xs font-bold text-gray-600">Tutar ({donation.currency})
          <input className={`${inputClass} mt-1`} inputMode="decimal" value={amount} disabled={!donation.amount_editable}
            onChange={(e) => setAmount(e.target.value)} />
          {!donation.amount_editable && <span className="mt-1 block font-normal text-gray-500">Tutar banka hareketine veya kart ödemesine bağlı; yalnız kalem değiştirilebilir.</span>}
        </label>
        <label className="block text-xs font-bold text-gray-600">Neden
          <input className={`${inputClass} mt-1`} value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} placeholder="Örn. bağışçı yanlış kalem seçti" />
        </label>
        <div className="flex justify-end gap-2">
          <button type="button" className={ghost} onClick={onClose}>Vazgeç</button>
          <button type="submit" className={primary} disabled={busy || !changed || cents <= 0 || reason.trim().length < 3}>{busy ? 'Kaydediliyor…' : 'Kaydet'}</button>
        </div>
      </form>
    </Modal>
  )
}

/** STK PRO "personel olarak eşle": who the receipt is written to; empty = no staff ("Web"). */
export function ChangeStaffDialog({ donation, currentId, onClose, onDone }: {
  donation: ReceiptRef; currentId: string | null; onClose: () => void; onDone: () => void
}) {
  const [staff, setStaff] = useState<{ id: string; first_name: string; last_name: string; is_active: boolean }[]>([])
  const [value, setValue] = useState(currentId || '')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    adminGet<typeof staff>('/users').then((r) => setStaff(r.data.filter((s) => s.is_active))).catch(() => toast.error('Personel listesi yüklenemedi'))
  }, [])

  const submit = async () => {
    setBusy(true)
    try {
      await adminSend('post', `/donations/${donation.id}/staff`, { user_id: value || null })
      toast.ok('Makbuzun personeli güncellendi')
      onClose()
      onDone()
    } catch (err) {
      toast.error(apiErrorMessage(err, 'Personel değiştirilemedi'))
      setBusy(false)
    }
  }

  return (
    <Modal title="Personel Değiştir" description={label(donation)} onClose={onClose}>
      <div className="space-y-4">
        <p className="text-[13px] text-gray-600">Makbuz seçtiğiniz personelin kestiği makbuz olarak görünür ve personel raporlarına ona yazılır.</p>
        <label className="block text-xs font-bold text-gray-600">Personel
          <select autoFocus className={`${inputClass} mt-1`} value={value} onChange={(e) => setValue(e.target.value)}>
            <option value="">Personel yok (Web)</option>
            {staff.map((s) => <option key={s.id} value={s.id}>{`${s.first_name} ${s.last_name}`.trim()}</option>)}
          </select>
        </label>
        <div className="flex justify-end gap-2">
          <button type="button" className={ghost} onClick={onClose}>Vazgeç</button>
          <button type="button" className={primary} disabled={busy || value === (currentId || '')} onClick={submit}>{busy ? 'Kaydediliyor…' : 'Kaydet'}</button>
        </div>
      </div>
    </Modal>
  )
}
