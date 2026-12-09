'use client'

import { useCallback, useEffect, useState } from 'react'
import { Button, Card } from '@e-infak/ui'
import { Ban, Building2, Copy, ExternalLink, Link2, Pencil, Plus, Trash2, Truck } from 'lucide-react'
import { apiErrorMessage, v1Get, v1Send, whatsappUrl } from '../../../lib/admin-access'
import { DonorPicker, type PickedDonor } from '../DonorPicker'
import { ImageField } from '../ImageField'
import { Label, TextInput, inputClass } from '../FormKit'
import { EmptyState, Modal, TBody, THead, Table, Td, Th, Tr, WhatsAppIcon, confirmDialog, toast } from '../ui'

export type PartnerKind = 'reseller' | 'slaughterer'
export type LinkAudience = PartnerKind | 'donor'

export interface KurbanPartner {
  id: string
  kind: PartnerKind
  kind_label: string
  name: string
  logo_url: string | null
  phone: string | null
  website: string | null
  bank_name: string | null
  iban: string | null
  account_holder: string | null
  notes: string | null
  is_active: boolean
  share_count: number
}

export interface KurbanShareLink {
  id: string
  token: string
  path: string
  audience: LinkAudience
  audience_label: string
  partner_name: string | null
  donor_name: string | null
  campaign_ids: string[]
  date_from: string | null
  date_to: string | null
  expires_at: string
  state: 'active' | 'expired' | 'revoked'
  view_count: number
  last_viewed_at: string | null
  created_at: string
}

const KIND_LABEL: Record<PartnerKind, string> = { reseller: 'Bayi / aracı', slaughterer: 'Kesimci firma' }
const AUDIENCE_HELP: Record<LinkAudience, string> = {
  reseller: 'Bayinin getirdiği hisseler, sertifikalar ve videolar. Sayfada derneğin IBAN bilgisi görünür.',
  slaughterer: 'Kesimi bu firmaya verilen kampanyaların hisseleri. Sayfada firmanın IBAN bilgisi görünür.',
  donor: 'Yalnız bu bağışçının hisseleri, sertifikaları ve videoları. IBAN gösterilmez.',
}
const DURATIONS = [
  { hours: 24, label: '24 saat' },
  { hours: 24 * 7, label: '7 gün' },
  { hours: 24 * 30, label: '30 gün' },
  { hours: 24 * 90, label: '90 gün' },
]

export function linkUrl(path: string) {
  return typeof window === 'undefined' ? path : `${window.location.origin}${path}`
}

function remaining(iso: string) {
  const ms = new Date(iso).getTime() - Date.now()
  if (ms <= 0) return 'doldu'
  const h = Math.round(ms / 3_600_000)
  if (h >= 48) return `${Math.round(h / 24)} gün`
  if (h >= 1) return `${h} saat`
  return `${Math.max(1, Math.floor(ms / 60_000))} dk`
}

export function usePartners() {
  const [partners, setPartners] = useState<KurbanPartner[]>([])
  const [loading, setLoading] = useState(true)
  const reload = useCallback(() => {
    setLoading(true)
    return v1Get<{ items: KurbanPartner[] }>('/kurban/partners')
      .then((res) => setPartners(res.data.items))
      .catch(() => setPartners([]))
      .finally(() => setLoading(false))
  }, [])
  useEffect(() => { reload() }, [reload])
  return { partners, loading, reload }
}

// --- Firmalar ------------------------------------------------------------------------------

const emptyPartner = {
  kind: 'reseller' as PartnerKind, name: '', logo_url: '', phone: '', website: '', bank_name: '', iban: '',
  account_holder: '', notes: '', is_active: true,
}

function PartnerModal({ initial, onClose, onSaved }: {
  initial: KurbanPartner | null
  onClose: () => void
  onSaved: () => void
}) {
  const [form, setForm] = useState(() => (initial ? {
    kind: initial.kind, name: initial.name, logo_url: initial.logo_url || '', phone: initial.phone || '',
    website: initial.website || '', bank_name: initial.bank_name || '', iban: initial.iban || '',
    account_holder: initial.account_holder || '', notes: initial.notes || '', is_active: initial.is_active,
  } : emptyPartner))
  const [saving, setSaving] = useState(false)
  const set = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) => setForm((f) => ({ ...f, [key]: value }))

  const save = async () => {
    if (form.name.trim().length < 2) return toast.error('Firma adını yazın.')
    setSaving(true)
    try {
      if (initial) await v1Send('put', `/kurban/partners/${initial.id}`, form)
      else await v1Send('post', '/kurban/partners', form)
      toast.ok(initial ? 'Firma güncellendi.' : 'Firma eklendi.')
      onSaved()
      onClose()
    } catch (err) {
      toast.error(apiErrorMessage(err, 'Firma kaydedilemedi'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal
      title={initial ? 'Firmayı düzenle' : 'Yeni firma'}
      description="Bayi: size hisse getiren aracı. Kesimci: kesimi yaptırdığınız tedarikçi."
      onClose={onClose}
      size="lg"
      footer={(
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose}>Vazgeç</Button>
          <Button type="button" disabled={saving} onClick={save}>{saving ? 'Kaydediliyor…' : 'Kaydet'}</Button>
        </div>
      )}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Label label="Firma türü">
          <select className={inputClass} value={form.kind} onChange={(e) => set('kind', e.target.value as PartnerKind)}>
            <option value="reseller">Bayi / aracı</option>
            <option value="slaughterer">Kesimci firma</option>
          </select>
        </Label>
        <TextInput label="Firma adı" value={form.name} onChange={(v) => set('name', v)} maxLength={200} />
        <TextInput label="Telefon" value={form.phone} onChange={(v) => set('phone', v)} maxLength={30} />
        <TextInput label="Web sitesi" value={form.website} onChange={(v) => set('website', v)} maxLength={200} placeholder="ornek.com.tr" />
        <div className="sm:col-span-2">
          <ImageField label="Logo" value={form.logo_url} onChange={(v) => set('logo_url', v)} />
        </div>
        <TextInput label="IBAN" value={form.iban} onChange={(v) => set('iban', v)} maxLength={40} placeholder="TR.."
          hint={form.kind === 'reseller' ? 'Bayi bağlantısında derneğin IBAN’ı gösterilir; bu alan yalnız kayıt içindir.' : 'Kesimci bağlantısında bu IBAN gösterilir.'} />
        <TextInput label="Banka" value={form.bank_name} onChange={(v) => set('bank_name', v)} maxLength={120} />
        <TextInput label="Alıcı ünvanı" value={form.account_holder} onChange={(v) => set('account_holder', v)} maxLength={200} />
        <Label label="Durum">
          <select className={inputClass} value={form.is_active ? '1' : '0'} onChange={(e) => set('is_active', e.target.value === '1')}>
            <option value="1">Aktif</option>
            <option value="0">Pasif</option>
          </select>
        </Label>
        <div className="sm:col-span-2">
          <Label label="Not">
            <textarea className={`${inputClass} resize-y`} rows={2} value={form.notes} maxLength={1000} onChange={(e) => set('notes', e.target.value)} />
          </Label>
        </div>
      </div>
    </Modal>
  )
}

export function KurbanPartnersTab({ canWrite, canDelete, partners, loading, reload, onCreateLink }: {
  canWrite: boolean
  canDelete: boolean
  partners: KurbanPartner[]
  loading: boolean
  reload: () => void
  onCreateLink: (partner: KurbanPartner) => void
}) {
  const [editing, setEditing] = useState<KurbanPartner | null | 'new'>(null)

  const remove = async (p: KurbanPartner) => {
    if (!(await confirmDialog({ title: `${p.name} silinsin mi?`, text: 'Hisselerdeki ve kampanyalardaki bağı kaldırılır, bu firmanın paylaşım bağlantıları kapanır.' }))) return
    try {
      await v1Send('delete', `/kurban/partners/${p.id}`)
      toast.ok('Firma silindi.')
      reload()
    } catch (err) {
      toast.error(apiErrorMessage(err, 'Firma silinemedi'))
    }
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-slate-500">
          Bayilere getirdikleri hisseleri, kesimci firmalara siparişlerinizi süreli bir bağlantıyla gösterebilirsiniz.
        </p>
        {canWrite && (
          <Button type="button" size="sm" onClick={() => setEditing('new')}>
            <Plus className="mr-1.5 h-3.5 w-3.5" /> Firma ekle
          </Button>
        )}
      </div>
      <Card className="overflow-hidden rounded-2xl border border-slate-200/80 p-0 shadow-xs">
        {!loading && partners.length === 0 ? (
          <EmptyState icon={Building2} title="Henüz firma yok" text="Bayi ya da kesimci firma ekleyerek başlayın." />
        ) : (
          <div className="overflow-x-auto">
            <Table inset>
              <THead className="bg-slate-50/80">
                <Tr>
                  <Th>Firma</Th>
                  <Th>Tür</Th>
                  <Th>İletişim</Th>
                  <Th>Hesap</Th>
                  <Th className="text-right">Hisse</Th>
                  <Th className="text-right">İşlem</Th>
                </Tr>
              </THead>
              <TBody>
                {partners.map((p) => (
                  <Tr key={p.id} className={p.is_active ? '' : 'opacity-60'}>
                    <Td>
                      <div className="flex items-center gap-3">
                        {p.logo_url ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={p.logo_url} alt="" className="h-8 w-12 rounded object-contain" />
                        ) : (
                          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-100 text-slate-400">
                            {p.kind === 'slaughterer' ? <Truck className="h-4 w-4" /> : <Building2 className="h-4 w-4" />}
                          </div>
                        )}
                        <div>
                          <div className="font-bold text-slate-900">{p.name}</div>
                          {!p.is_active && <div className="text-[11px] text-slate-400">Pasif</div>}
                        </div>
                      </div>
                    </Td>
                    <Td>
                      <span className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-bold ${p.kind === 'slaughterer' ? 'bg-amber-50 text-amber-800' : 'bg-sky-50 text-sky-800'}`}>
                        {p.kind_label}
                      </span>
                    </Td>
                    <Td className="text-xs text-slate-600">
                      <div>{p.phone || '—'}</div>
                      {p.website && <div className="text-slate-400">{p.website}</div>}
                    </Td>
                    <Td className="text-xs text-slate-600">
                      {p.iban ? (<><div className="whitespace-nowrap font-mono">{p.iban}</div><div className="text-slate-400">{p.bank_name}</div></>) : '—'}
                    </Td>
                    <Td className="text-right font-bold">{p.kind === 'reseller' ? p.share_count : '—'}</Td>
                    <Td className="text-right">
                      <div className="inline-flex items-center gap-2">
                        {canWrite && (
                          <button type="button" onClick={() => onCreateLink(p)}
                            className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 px-2.5 py-1 text-xs font-bold text-emerald-700 hover:bg-emerald-50">
                            <Link2 className="h-3.5 w-3.5" /> Bağlantı
                          </button>
                        )}
                        {canWrite && (
                          <button type="button" onClick={() => setEditing(p)} className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-50" aria-label="Düzenle">
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                        )}
                        {canDelete && (
                          <button type="button" onClick={() => remove(p)} className="rounded-lg border border-slate-200 p-1.5 text-red-600 hover:bg-red-50" aria-label="Sil">
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </Td>
                  </Tr>
                ))}
              </TBody>
            </Table>
          </div>
        )}
      </Card>
      {editing && (
        <PartnerModal initial={editing === 'new' ? null : editing} onClose={() => setEditing(null)} onSaved={reload} />
      )}
    </div>
  )
}

// --- Bağlantı oluşturma -----------------------------------------------------------------

export function CreateLinkModal({ partners, campaigns, initial, onClose, onCreated }: {
  partners: KurbanPartner[]
  campaigns: { id: string; title: string }[]
  initial?: { audience?: LinkAudience; partnerId?: string; donor?: PickedDonor | null; campaignId?: string }
  onClose: () => void
  onCreated: (link: KurbanShareLink) => void
}) {
  const [audience, setAudience] = useState<LinkAudience>(initial?.audience || 'reseller')
  const [partnerId, setPartnerId] = useState(initial?.partnerId || '')
  const [donor, setDonor] = useState<PickedDonor | null>(initial?.donor || null)
  const [campaignId, setCampaignId] = useState(initial?.campaignId || '')
  const [dateFrom, setDateFrom] = useState('')
  const [dateTo, setDateTo] = useState('')
  const [hours, setHours] = useState(24)
  const [saving, setSaving] = useState(false)
  const [created, setCreated] = useState<KurbanShareLink | null>(null)
  const options = partners.filter((p) => p.kind === audience && p.is_active)

  const save = async () => {
    if (audience === 'donor' ? !donor : !partnerId) return toast.error(audience === 'donor' ? 'Bağışçı seçin.' : 'Firma seçin.')
    setSaving(true)
    try {
      const res = await v1Send<KurbanShareLink>('post', '/kurban/links', {
        audience,
        partner_id: audience === 'donor' ? null : partnerId,
        donor_id: audience === 'donor' ? donor?.id : null,
        campaign_ids: campaignId ? [campaignId] : [],
        date_from: dateFrom || null,
        date_to: dateTo || null,
        hours,
      })
      setCreated(res.data)
      onCreated(res.data)
    } catch (err) {
      toast.error(apiErrorMessage(err, 'Bağlantı oluşturulamadı'))
    } finally {
      setSaving(false)
    }
  }

  if (created) {
    const url = linkUrl(created.path)
    const phone = audience === 'donor' ? donor?.phone : partners.find((p) => p.id === partnerId)?.phone
    const wa = whatsappUrl(phone, `Kurban bilgileriniz, sertifikalarınız ve kesim videolarınız için bağlantı: ${url}`)
    return (
      <Modal title="Bağlantı hazır" description={`${remaining(created.expires_at)} boyunca açık kalır.`} onClose={onClose}
        footer={<div className="flex justify-end"><Button type="button" onClick={onClose}>Tamam</Button></div>}>
        <div className="space-y-3">
          <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 p-2.5">
            <input readOnly value={url} className="min-w-0 flex-1 bg-transparent text-sm text-slate-700 outline-none" onFocus={(e) => e.target.select()} />
            <button type="button" className="inline-flex items-center gap-1 text-xs font-bold text-sky-700"
              onClick={() => navigator.clipboard.writeText(url).then(() => toast.ok('Bağlantı kopyalandı.'))}>
              <Copy className="h-3.5 w-3.5" /> Kopyala
            </button>
          </div>
          <div className="flex flex-wrap gap-2">
            {wa && (
              <a href={wa} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50">
                <WhatsAppIcon className="h-4 w-4" /> WhatsApp ile gönder
              </a>
            )}
            <a href={url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50">
              <ExternalLink className="h-4 w-4" /> Sayfayı aç
            </a>
          </div>
        </div>
      </Modal>
    )
  }

  return (
    <Modal
      title="Paylaşım bağlantısı oluştur"
      description="Giriş istemeyen, süresi dolunca kapanan bir sayfa: özet, ürünler, sertifikalar ve kesim videoları."
      onClose={onClose}
      size="lg"
      footer={(
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose}>Vazgeç</Button>
          <Button type="button" disabled={saving} onClick={save}>{saving ? 'Oluşturuluyor…' : 'Bağlantı oluştur'}</Button>
        </div>
      )}
    >
      <div className="space-y-4">
        <div className="grid gap-2 sm:grid-cols-3">
          {(['reseller', 'slaughterer', 'donor'] as LinkAudience[]).map((a) => (
            <button key={a} type="button" onClick={() => { setAudience(a); setPartnerId('') }}
              className={`rounded-xl border p-3 text-left text-sm transition ${audience === a ? 'border-emerald-500 bg-emerald-50 ring-1 ring-emerald-500' : 'border-slate-200 hover:border-slate-300'}`}>
              <div className="font-bold text-slate-900">{a === 'donor' ? 'Bağışçı' : KIND_LABEL[a]}</div>
            </button>
          ))}
        </div>
        <p className="rounded-lg bg-slate-50 p-2.5 text-xs text-slate-600">{AUDIENCE_HELP[audience]}</p>

        {audience === 'donor' ? (
          <DonorPicker value={donor} onChange={setDonor} />
        ) : (
          <Label label={audience === 'reseller' ? 'Bayi' : 'Kesimci firma'}
            hint={options.length === 0 ? 'Bu türde firma yok; önce Firmalar sekmesinden ekleyin.' : undefined}>
            <select className={inputClass} value={partnerId} onChange={(e) => setPartnerId(e.target.value)}>
              <option value="">Seçin…</option>
              {options.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </Label>
        )}

        <div className="grid gap-4 sm:grid-cols-3">
          <Label label="Kampanya">
            <select className={inputClass} value={campaignId} onChange={(e) => setCampaignId(e.target.value)}>
              <option value="">Tüm kampanyalar</option>
              {campaigns.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
            </select>
          </Label>
          <Label label="Başlangıç (isteğe bağlı)">
            <input type="date" className={inputClass} value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} />
          </Label>
          <Label label="Bitiş (isteğe bağlı)">
            <input type="date" className={inputClass} value={dateTo} onChange={(e) => setDateTo(e.target.value)} />
          </Label>
        </div>

        <Label label="Geçerlilik süresi">
          <div className="flex flex-wrap gap-2">
            {DURATIONS.map((d) => (
              <button key={d.hours} type="button" onClick={() => setHours(d.hours)}
                className={`rounded-lg border px-3 py-1.5 text-xs font-bold ${hours === d.hours ? 'border-emerald-500 bg-emerald-50 text-emerald-800' : 'border-slate-200 text-slate-600 hover:border-slate-300'}`}>
                {d.label}
              </button>
            ))}
          </div>
        </Label>
      </div>
    </Modal>
  )
}

// --- Bağlantı listesi --------------------------------------------------------------------

export function KurbanLinksTab({ canWrite, partners, campaigns }: {
  canWrite: boolean
  partners: KurbanPartner[]
  campaigns: { id: string; title: string }[]
}) {
  const [links, setLinks] = useState<KurbanShareLink[]>([])
  const [loading, setLoading] = useState(true)
  const [creating, setCreating] = useState(false)

  const reload = useCallback(() => {
    setLoading(true)
    v1Get<{ items: KurbanShareLink[] }>('/kurban/links')
      .then((res) => setLinks(res.data.items))
      .catch((err) => toast.error(apiErrorMessage(err, 'Bağlantılar yüklenemedi')))
      .finally(() => setLoading(false))
  }, [])
  useEffect(() => { reload() }, [reload])

  const revoke = async (link: KurbanShareLink) => {
    if (!(await confirmDialog({ title: 'Bağlantı iptal edilsin mi?', text: 'Sayfa hemen kapanır; aynı bağlantı yeniden açılamaz.', confirmLabel: 'İptal et' }))) return
    try {
      await v1Send('post', `/kurban/links/${link.id}/revoke`)
      toast.ok('Bağlantı iptal edildi.')
      reload()
    } catch (err) {
      toast.error(apiErrorMessage(err, 'Bağlantı iptal edilemedi'))
    }
  }

  const stateBadge = (link: KurbanShareLink) => {
    if (link.state === 'revoked') return <span className="rounded-full bg-red-50 px-2 py-0.5 text-[11px] font-bold text-red-700">İptal</span>
    if (link.state === 'expired') return <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-500">Süresi doldu</span>
    return <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-bold text-emerald-700">{remaining(link.expires_at)} kaldı</span>
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-slate-500">Oluşturduğunuz paylaşım bağlantıları; kaç kez açıldıklarını buradan izleyebilirsiniz.</p>
        {canWrite && (
          <Button type="button" size="sm" onClick={() => setCreating(true)}>
            <Plus className="mr-1.5 h-3.5 w-3.5" /> Bağlantı oluştur
          </Button>
        )}
      </div>
      <Card className="overflow-hidden rounded-2xl border border-slate-200/80 p-0 shadow-xs">
        {!loading && links.length === 0 ? (
          <EmptyState icon={Link2} title="Henüz bağlantı yok" text="Bir bayiye, kesimci firmaya ya da bağışçıya süreli bağlantı gönderin." />
        ) : (
          <div className="overflow-x-auto">
            <Table inset>
              <THead className="bg-slate-50/80">
                <Tr>
                  <Th>Kime</Th>
                  <Th>Tür</Th>
                  <Th>Durum</Th>
                  <Th className="text-right">Açılma</Th>
                  <Th>Oluşturma</Th>
                  <Th className="text-right">İşlem</Th>
                </Tr>
              </THead>
              <TBody>
                {links.map((link) => (
                  <Tr key={link.id}>
                    <Td className="font-bold text-slate-900">{link.partner_name || link.donor_name || '—'}</Td>
                    <Td className="text-xs text-slate-600">{link.audience_label}</Td>
                    <Td>{stateBadge(link)}</Td>
                    <Td className="text-right font-bold">{link.view_count}</Td>
                    <Td className="text-xs text-slate-500">{new Date(link.created_at).toLocaleString('tr-TR', { dateStyle: 'short', timeStyle: 'short' })}</Td>
                    <Td className="text-right">
                      <div className="inline-flex items-center gap-2">
                        {link.state === 'active' && (
                          <>
                            <button type="button" className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-bold text-sky-700 hover:bg-sky-50"
                              onClick={() => navigator.clipboard.writeText(linkUrl(link.path)).then(() => toast.ok('Bağlantı kopyalandı.'))}>
                              <Copy className="h-3.5 w-3.5" /> Kopyala
                            </button>
                            <a href={linkUrl(link.path)} target="_blank" rel="noreferrer" className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-50" aria-label="Aç">
                              <ExternalLink className="h-3.5 w-3.5" />
                            </a>
                            {canWrite && (
                              <button type="button" onClick={() => revoke(link)} className="rounded-lg border border-slate-200 p-1.5 text-red-600 hover:bg-red-50" aria-label="İptal et">
                                <Ban className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </>
                        )}
                      </div>
                    </Td>
                  </Tr>
                ))}
              </TBody>
            </Table>
          </div>
        )}
      </Card>
      {creating && (
        <CreateLinkModal partners={partners} campaigns={campaigns} onClose={() => setCreating(false)} onCreated={() => reload()} />
      )}
    </div>
  )
}

// --- Kampanya ayarı: kesimci firma --------------------------------------------------------

export function SlaughterPartnerCard({ campaignId, value, partners, onSaved }: {
  campaignId: string
  value: string | null
  partners: KurbanPartner[]
  onSaved: () => void
}) {
  const [selected, setSelected] = useState(value || '')
  const [saving, setSaving] = useState(false)
  useEffect(() => setSelected(value || ''), [value])
  const options = partners.filter((p) => p.kind === 'slaughterer')

  const save = async () => {
    setSaving(true)
    try {
      await v1Send('put', `/kurban/campaigns/${campaignId}/slaughter-partner`, { slaughter_partner_id: selected || null })
      toast.ok('Kesimci firma kaydedildi.')
      onSaved()
    } catch (err) {
      toast.error(apiErrorMessage(err, 'Kesimci firma kaydedilemedi'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Card className="rounded-2xl border border-slate-200/80 p-6 shadow-xs">
      <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900"><Truck className="h-4 w-4" /> Kesimci firma</h3>
      <p className="mt-1 text-xs text-slate-500">Bu kampanyanın kesimini yapan firma. Kesimci bağlantısı bu kampanyanın hisselerini gösterir.</p>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <select className={`${inputClass} max-w-sm`} value={selected} onChange={(e) => setSelected(e.target.value)}>
          <option value="">— Seçilmedi</option>
          {options.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
        <Button type="button" size="sm" disabled={saving || selected === (value || '')} onClick={save}>Kaydet</Button>
      </div>
      {options.length === 0 && <p className="mt-2 text-xs text-slate-400">Firmalar sekmesinden bir kesimci firma ekleyin.</p>}
    </Card>
  )
}

// --- Hisselere toplu bayi atama ------------------------------------------------------------

export function SharePartnerPicker({ shareIds, partners, onDone }: {
  shareIds: string[]
  partners: KurbanPartner[]
  onDone: () => void
}) {
  const [value, setValue] = useState('')
  const resellers = partners.filter((p) => p.kind === 'reseller' && p.is_active)
  if (resellers.length === 0) return null
  const apply = async () => {
    try {
      await v1Send('post', '/kurban/shares/partner', { share_ids: shareIds, partner_id: value === '-' ? null : value })
      toast.ok(value === '-' ? 'Bayi bağı kaldırıldı.' : 'Bayi atandı.')
      setValue('')
      onDone()
    } catch (err) {
      toast.error(apiErrorMessage(err, 'Bayi atanamadı'))
    }
  }
  return (
    <div className="flex items-center gap-2">
      <select
        className="h-9 rounded-xl border border-emerald-300 bg-white px-3 text-xs font-bold text-slate-800 outline-none focus:border-emerald-500"
        value={value}
        onChange={(e) => setValue(e.target.value)}
      >
        <option value="">Bayi ata…</option>
        {resellers.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        <option value="-">Bayi bağını kaldır</option>
      </select>
      <Button type="button" size="sm" variant="outline" disabled={!value} onClick={apply}>Bayiyi uygula</Button>
    </div>
  )
}
