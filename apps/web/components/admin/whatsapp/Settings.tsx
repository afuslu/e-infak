'use client'

import { useEffect, useState } from 'react'
import { BookUser, Copy, Download, KeyRound, QrCode, Trash2 } from 'lucide-react'
import { Card } from '@e-infak/ui'
import { adminBlob, adminGet, adminSend, apiErrorMessage } from '../../../lib/admin-access'
import { Label, ghostButton, inputClass, primaryButton } from '../FormKit'
import { Modal, confirmDialog, toast } from '../ui'
import { Template, Toggle } from './shared'

interface Rule { keywords: string[]; text: string; buttons: string[]; url?: string | null; url_label?: string | null }
interface WaSettings {
  provider?: string
  otp: { enabled: boolean; template: string; language: string }
  notify_staff: boolean
  display_phone: string
  consent: {
    require_opt_in_for_bulk: boolean; checkout_checkbox: boolean; opt_out_keywords: string[]; opt_in_keywords: string[]
    opt_out_reply: string; opt_in_reply: string
  }
  auto_reply: {
    welcome: { enabled: boolean; text: string; buttons: string[] }
    away: { enabled: boolean; text: string; start: string; end: string; days: string[] }
    rules: Rule[]
  }
}

const DAYS: [string, string][] = [['mon', 'Pzt'], ['tue', 'Sal'], ['wed', 'Çar'], ['thu', 'Per'], ['fri', 'Cum'], ['sat', 'Cmt'], ['sun', 'Paz']]
const words = (value: string) => value.split(',').map((w) => w.trim()).filter(Boolean)

function useSettings() {
  const [data, setData] = useState<WaSettings | null>(null)
  useEffect(() => {
    adminGet<WaSettings>('/whatsapp/settings').then((r) => setData(r.data)).catch((err) => toast.error(apiErrorMessage(err)))
  }, [])
  const save = async (patch: Partial<WaSettings>) => {
    try {
      setData((await adminSend<WaSettings>('put', '/whatsapp/settings', patch)).data)
      toast.ok('Kaydedildi')
    } catch (err) {
      toast.error(apiErrorMessage(err, 'Kaydedilemedi'))
    }
  }
  return { data, setData, save }
}

export function AutoReplyTab({ canManage, capabilities }: { canManage: boolean; capabilities: Set<string> }) {
  const { data, setData, save } = useSettings()
  if (!data) return null
  const plainButtons = !capabilities.has('interactive')
  const ar = data.auto_reply
  const set = (patch: Partial<WaSettings['auto_reply']>) => setData({ ...data, auto_reply: { ...ar, ...patch } })
  const setRule = (i: number, patch: Partial<Rule>) => set({ rules: ar.rules.map((r, j) => (j === i ? { ...r, ...patch } : r)) })
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      {plainButtons && <p className="rounded-lg bg-sky-50 p-3 text-xs text-sky-800 lg:col-span-2">Seçili sağlayıcıda (mesajhizmeti) butonlu mesaj yok: butonlar ve bağlantılar mesajın altına seçenek olarak yazılır, bağışçı seçeneği yazarak cevap verir.</p>}
      <Card className="space-y-4 p-6">
        <h2 className="font-bold text-gray-900">Karşılama mesajı</h2>
        <Toggle checked={ar.welcome.enabled} onChange={(v) => set({ welcome: { ...ar.welcome, enabled: v } })} label="İlk kez yazan kişiye otomatik karşılama gönder" />
        <textarea className={`${inputClass} min-h-[90px]`} maxLength={1024} value={ar.welcome.text} onChange={(e) => set({ welcome: { ...ar.welcome, text: e.target.value } })} />
        <Label label="Butonlar (en fazla 3, her biri 20 karakter)" hint="Butonun yazısı bir kuralın anahtar kelimesiyle aynıysa, basınca o kuralın cevabı gider.">
          <div className="grid gap-2 sm:grid-cols-3">
            {[0, 1, 2].map((i) => (
              <input key={i} className={inputClass} maxLength={20} value={ar.welcome.buttons[i] || ''}
                onChange={(e) => { const b = [...ar.welcome.buttons]; b[i] = e.target.value; set({ welcome: { ...ar.welcome, buttons: b.filter((x, j) => x || j < i) } }) }} />
            ))}
          </div>
        </Label>
        <h2 className="pt-2 font-bold text-gray-900">Mesai dışı mesajı</h2>
        <Toggle checked={ar.away.enabled} onChange={(v) => set({ away: { ...ar.away, enabled: v } })} label="Çalışma saatleri dışında otomatik cevap ver" hint="Aynı kişiye 12 saatte en fazla bir kez gider." />
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <input type="time" className={`${inputClass} max-w-[120px]`} value={ar.away.start} onChange={(e) => set({ away: { ...ar.away, start: e.target.value } })} /> –
          <input type="time" className={`${inputClass} max-w-[120px]`} value={ar.away.end} onChange={(e) => set({ away: { ...ar.away, end: e.target.value } })} />
          {DAYS.map(([k, label]) => (
            <label key={k} className="flex items-center gap-1"><input type="checkbox" checked={ar.away.days.includes(k)}
              onChange={(e) => set({ away: { ...ar.away, days: e.target.checked ? [...ar.away.days, k] : ar.away.days.filter((d) => d !== k) } })} />{label}</label>
          ))}
        </div>
        <textarea className={`${inputClass} min-h-[70px]`} maxLength={1024} value={ar.away.text} onChange={(e) => set({ away: { ...ar.away, text: e.target.value } })} />
        <p className="text-xs text-gray-500">Metinlerde {'{kurum}'}, {'{ad}'}, {'{iban}'}, {'{kurum_unvan}'}, {'{odeme_linki}'}, {'{portal}'} kullanılabilir.</p>
      </Card>
      <Card className="space-y-4 p-6">
        <h2 className="font-bold text-gray-900">Anahtar kelime cevapları</h2>
        <p className="text-sm text-gray-600">Bağışçının mesajında kelime geçerse ya da butona basarsa bu cevap gider. Örn. “iban, hesap numarası” → hesap bilgileri.</p>
        {ar.rules.map((rule, i) => (
          <div key={i} className="space-y-2 rounded-xl border p-3">
            <div className="flex gap-2">
              <input className={inputClass} placeholder="Anahtar kelimeler (virgülle)" value={rule.keywords.join(', ')} onChange={(e) => setRule(i, { keywords: words(e.target.value) })} />
              <button type="button" className={ghostButton} onClick={() => set({ rules: ar.rules.filter((_, j) => j !== i) })} aria-label="Kuralı sil"><Trash2 className="h-3.5 w-3.5" /></button>
            </div>
            <textarea className={`${inputClass} min-h-[70px]`} maxLength={1024} placeholder="Cevap" value={rule.text} onChange={(e) => setRule(i, { text: e.target.value })} />
            <div className="grid gap-2 sm:grid-cols-2">
              <input className={inputClass} placeholder="Bağlantı butonu adresi (isteğe bağlı)" value={rule.url || ''} onChange={(e) => setRule(i, { url: e.target.value || null })} />
              <input className={inputClass} maxLength={20} placeholder="Buton yazısı (ör. Bağış yap)" value={rule.url_label || ''} onChange={(e) => setRule(i, { url_label: e.target.value || null })} />
            </div>
          </div>
        ))}
        <button type="button" className={ghostButton} onClick={() => set({ rules: [...ar.rules, { keywords: [], text: '', buttons: [] }] })}>+ Kural ekle</button>
        {canManage && <div><button type="button" className={primaryButton} onClick={() => save({ auto_reply: {
          ...ar, rules: ar.rules.filter((r) => r.text.trim() && r.keywords.length).map((r) => ({ ...r, url: r.url && r.url_label ? r.url : null, url_label: r.url && r.url_label ? r.url_label : null })),
        } })}>Otomatik cevapları kaydet</button></div>}
      </Card>
    </div>
  )
}

interface Book { id?: string; _id?: string; name: string; count?: number; contactCount?: number; permanent?: boolean }
interface BookContact { phone: string; name?: string | null; email?: string | null; tags?: string[] }

function BookContacts({ book, canManage, onClose }: { book: Book; canManage: boolean; onClose: () => void }) {
  const id = book.id || book._id
  const [q, setQ] = useState('')
  const [skip, setSkip] = useState(0)
  const [data, setData] = useState<{ contacts: BookContact[]; total: number } | null>(null)
  const load = () => {
    adminGet<{ contacts: BookContact[]; total: number }>(`/whatsapp/provider/contact-books/${id}`, { search: q.trim() || undefined, skip, limit: 50 })
      .then((r) => setData(r.data)).catch((err) => toast.error(apiErrorMessage(err)))
  }
  useEffect(() => { const t = setTimeout(load, 250); return () => clearTimeout(t) }, [q, skip]) // eslint-disable-line react-hooks/exhaustive-deps
  const remove = async (c: BookContact) => {
    if (!(await confirmDialog({ title: `${c.name || c.phone} rehberden çıkarılsın mı?`, danger: true, confirmLabel: 'Çıkar' }))) return
    try {
      await adminSend('delete', `/whatsapp/provider/contact-books/${id}/contacts/${c.phone}`)
      toast.ok('Kişi çıkarıldı')
      load()
    } catch (err) {
      toast.error(apiErrorMessage(err))
    }
  }
  return (
    <Modal title={`${book.name} · rehber`} onClose={onClose} size="lg">
      <div className="space-y-3">
        <input className={inputClass} placeholder="İsim veya numara ara" value={q} onChange={(e) => { setQ(e.target.value); setSkip(0) }} />
        {data && !data.contacts.length && <p className="text-sm text-gray-500">Kişi bulunamadı.</p>}
        <ul className="divide-y rounded-xl border text-sm">
          {data?.contacts.map((c) => (
            <li key={c.phone} className="flex items-center justify-between gap-2 p-2">
              <span className="min-w-0"><b>{c.name || '—'}</b> <span className="text-gray-500">+{c.phone}</span>{c.email ? <span className="text-xs text-gray-400"> · {c.email}</span> : null}</span>
              {canManage && !book.permanent && <button type="button" className={`${ghostButton} text-red-700`} onClick={() => remove(c)} aria-label="Çıkar"><Trash2 className="h-3.5 w-3.5" /></button>}
            </li>
          ))}
        </ul>
        {data && data.total > 50 && (
          <div className="flex items-center justify-between text-xs text-gray-600">
            <span>{skip + 1}–{Math.min(skip + 50, data.total)} / {data.total.toLocaleString('tr-TR')}</span>
            <span className="flex gap-2">
              <button type="button" className={ghostButton} disabled={skip === 0} onClick={() => setSkip(Math.max(0, skip - 50))}>Önceki</button>
              <button type="button" className={ghostButton} disabled={skip + 50 >= data.total} onClick={() => setSkip(skip + 50)}>Sonraki</button>
            </span>
          </div>
        )}
      </div>
    </Modal>
  )
}

function ContactBooks({ canManage }: { canManage: boolean }) {
  const [books, setBooks] = useState<Book[] | null>(null)
  const [onlyOptedIn, setOnlyOptedIn] = useState(true)
  const [target, setTarget] = useState('')
  const [busy, setBusy] = useState(false)
  const [open, setOpen] = useState<Book | null>(null)
  const load = () => { adminGet<Book[]>('/whatsapp/provider/contact-books').then((r) => setBooks(r.data)).catch((err) => toast.error(apiErrorMessage(err))) }
  useEffect(load, [])
  const exportNow = async () => {
    setBusy(true)
    try {
      const r = await adminSend<{ added: number; skipped: number; total: number }>('post', '/whatsapp/provider/contact-books/export',
        { only_opted_in: onlyOptedIn, book_id: target || null })
      toast.ok(`${r.data.added.toLocaleString('tr-TR')} kişi eklendi${r.data.skipped ? `, ${r.data.skipped.toLocaleString('tr-TR')} kişi zaten vardı` : ''}`)
      load()
    } catch (err) {
      toast.error(apiErrorMessage(err, 'Aktarılamadı'))
    } finally {
      setBusy(false)
    }
  }
  const remove = async (b: Book) => {
    if (!(await confirmDialog({ title: `“${b.name}” rehberi silinsin mi?`, text: 'Rehber ve içindeki kişiler mesajhizmeti’nden silinir.', danger: true, confirmLabel: 'Sil' }))) return
    try {
      await adminSend('delete', `/whatsapp/provider/contact-books/${b.id || b._id}`)
      toast.ok('Rehber silindi')
      load()
    } catch (err) {
      toast.error(apiErrorMessage(err))
    }
  }
  return (
    <Card className="space-y-4 p-6 lg:col-span-2">
      <div>
        <h2 className="flex items-center gap-2 font-bold text-gray-900"><BookUser className="h-5 w-5 text-emerald-600" /> mesajhizmeti rehberi</h2>
        <p className="text-sm text-gray-600">Bağışçılarınızı mesajhizmeti panelindeki rehbere aktarın; panelden kampanya başlatırken bu listeyi seçebilirsiniz. DUR yazanlar hiçbir zaman aktarılmaz.</p>
      </div>
      {books && (
        <ul className="divide-y rounded-xl border text-sm">
          {!books.length && <li className="p-3 text-gray-500">Henüz rehber yok.</li>}
          {books.map((b) => (
            <li key={b.id || b._id} className="flex items-center justify-between p-3">
              <button type="button" className="text-left hover:underline" onClick={() => setOpen(b)}><b>{b.name}</b> · {(b.count ?? b.contactCount ?? 0).toLocaleString('tr-TR')} kişi</button>
              <span className="flex gap-1">
                <button type="button" className={ghostButton} onClick={() => setOpen(b)}>Kişiler</button>
                {canManage && !b.permanent && <button type="button" className={`${ghostButton} text-red-700`} onClick={() => remove(b)} aria-label="Sil"><Trash2 className="h-3.5 w-3.5" /></button>}
              </span>
            </li>
          ))}
        </ul>
      )}
      {canManage && (
        <div className="flex flex-wrap items-end gap-3">
          <Label label="Hedef rehber">
            <select className={inputClass} value={target} onChange={(e) => setTarget(e.target.value)}>
              <option value="">Yeni rehber oluştur</option>
              {books?.map((b) => <option key={b.id || b._id} value={b.id || b._id}>{b.name}</option>)}
            </select>
          </Label>
          <Toggle checked={onlyOptedIn} onChange={setOnlyOptedIn} label="Yalnızca WhatsApp izni verenler" />
          <button type="button" className={primaryButton} disabled={busy} onClick={exportNow}>{busy ? 'Aktarılıyor…' : 'Rehbere aktar'}</button>
        </div>
      )}
      {open && <BookContacts book={open} canManage={canManage} onClose={() => setOpen(null)} />}
    </Card>
  )
}

function OtpSettings({ canManage, data, setData, save, templates }: {
  canManage: boolean; data: WaSettings; setData: (d: WaSettings) => void; save: (p: Partial<WaSettings>) => Promise<void>; templates: Template[]
}) {
  const otp = data.otp || { enabled: false, template: '', language: 'tr' }
  const otpTemplates = templates.filter((t) => t.category === 'AUTHENTICATION' || t.otp)
  return (
    <Card className="space-y-4 p-6 lg:col-span-2">
      <div>
        <h2 className="flex items-center gap-2 font-bold text-gray-900"><KeyRound className="h-5 w-5 text-emerald-600" /> WhatsApp ile giriş kodu</h2>
        <p className="text-sm text-gray-600">Bağışçı ve veli paneline girişte doğrulama kodu SMS yerine WhatsApp’tan gider. WhatsApp’tan gönderilemezse kod otomatik olarak SMS ile gider.</p>
      </div>
      <Toggle checked={otp.enabled} onChange={(v) => setData({ ...data, otp: { ...otp, enabled: v } })} label="Giriş kodlarını WhatsApp’tan gönder" />
      <Label label="Doğrulama şablonu" hint={otpTemplates.length ? undefined : 'Onaylı doğrulama şablonu yok: Şablonlar sekmesinden “Doğrulama (OTP) şablonu oluştur”. Boş bırakılırsa cihazın ilk onaylı OTP şablonu kullanılır.'}>
        <select className={inputClass} value={otp.template} onChange={(e) => setData({ ...data, otp: { ...otp, template: e.target.value } })}>
          <option value="">Otomatik (ilk onaylı OTP şablonu)</option>
          {otpTemplates.map((t) => <option key={`${t.name}-${t.language}`} value={t.name}>{t.name} ({t.language})</option>)}
        </select>
      </Label>
      {canManage && <button type="button" className={primaryButton} onClick={() => save({ otp })}>Kaydet</button>}
    </Card>
  )
}

export function ConsentTab({ canManage, capabilities, templates }: { canManage: boolean; capabilities: Set<string>; templates: Template[] }) {
  const { data, setData, save } = useSettings()
  const [stats, setStats] = useState<{ opt_in: number; opt_out: number } | null>(null)
  useEffect(() => { adminGet<{ opt_in: number; opt_out: number }>('/whatsapp/consent/stats').then((r) => setStats(r.data)).catch(() => {}) }, [])
  if (!data) return null
  const c = data.consent
  const set = (patch: Partial<WaSettings['consent']>) => setData({ ...data, consent: { ...c, ...patch } })
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <Card className="space-y-4 p-6">
        <h2 className="font-bold text-gray-900">İzin (opt-in) kuralları</h2>
        {stats && <p className="text-sm text-gray-700"><b>{stats.opt_in.toLocaleString('tr-TR')}</b> bağışçı WhatsApp izni verdi · <b>{stats.opt_out.toLocaleString('tr-TR')}</b> bağışçı istemiyor.</p>}
        <Toggle checked={c.require_opt_in_for_bulk} onChange={(v) => set({ require_opt_in_for_bulk: v })} label="Toplu gönderimde yalnızca izin verenlere gönder"
          hint="Meta, izinsiz toplu mesajlarda numaranın kalitesini düşürür ve hesabı kısıtlayabilir. Açık bırakmanızı öneririz." />
        <Toggle checked={c.checkout_checkbox} onChange={(v) => set({ checkout_checkbox: v })} label="Bağış formunda “WhatsApp’tan bilgilendirilmek istiyorum” kutusu göster" />
        <Toggle checked={data.notify_staff} onChange={(v) => setData({ ...data, notify_staff: v })} label="Yeni mesajda personele bildirim gönder" hint="Konuşma kime atandıysa ona, atanmadıysa SMS yetkisi olanlara." />
      </Card>
      <Card className="space-y-4 p-6">
        <h2 className="font-bold text-gray-900">DUR / BAŞLA kelimeleri</h2>
        <Label label="Çıkış kelimeleri" hint="Bağışçı bunlardan birini yazarsa ona hiçbir mesaj gönderilmez.">
          <input className={inputClass} value={c.opt_out_keywords.join(', ')} onChange={(e) => set({ opt_out_keywords: words(e.target.value) })} />
        </Label>
        <Label label="Çıkış cevabı"><textarea className={`${inputClass} min-h-[60px]`} value={c.opt_out_reply} onChange={(e) => set({ opt_out_reply: e.target.value })} /></Label>
        <Label label="Kayıt kelimeleri" hint="Bunlardan biri izin verildi sayılır.">
          <input className={inputClass} value={c.opt_in_keywords.join(', ')} onChange={(e) => set({ opt_in_keywords: words(e.target.value) })} />
        </Label>
        <Label label="Kayıt cevabı"><textarea className={`${inputClass} min-h-[60px]`} value={c.opt_in_reply} onChange={(e) => set({ opt_in_reply: e.target.value })} /></Label>
        {canManage && <button type="button" className={primaryButton} onClick={() => save({ consent: c, notify_staff: data.notify_staff })}>Kaydet</button>}
      </Card>
      {capabilities.has('otp') && <OtpSettings canManage={canManage} data={data} setData={setData} save={save} templates={templates} />}
      {capabilities.has('contact_books') && <ContactBooks canManage={canManage} />}
    </div>
  )
}

export function LinksTab({ canManage }: { canManage: boolean }) {
  const { data, setData, save } = useSettings()
  const [campaigns, setCampaigns] = useState<{ id: string; title: string }[]>([])
  const [campaignId, setCampaignId] = useState('')
  const [text, setText] = useState('')
  const [link, setLink] = useState<{ url: string; text: string; code: string | null } | null>(null)
  const [qr, setQr] = useState<string | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    adminGet<{ campaigns: { id: string; title: string }[] }>('/sms/audience-options').then((r) => setCampaigns(r.data.campaigns)).catch(() => {})
  }, [])
  useEffect(() => {
    if (!data?.display_phone) return
    const params = { campaign_id: campaignId || undefined, text: text.trim() || undefined }
    const t = setTimeout(async () => {
      try {
        setLink((await adminGet<{ url: string; text: string; code: string | null }>('/whatsapp/link', params)).data)
        const blob = await adminBlob('/whatsapp/qr', params)
        setQr((old) => { if (old) URL.revokeObjectURL(old); return URL.createObjectURL(blob) })
        setError('')
      } catch (err) {
        setError(apiErrorMessage(err))
      }
    }, 400)
    return () => clearTimeout(t)
  }, [campaignId, text, data?.display_phone])
  if (!data) return null
  const copy = (value: string) => navigator.clipboard.writeText(value).then(() => toast.ok('Kopyalandı'))
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <Card className="space-y-4 p-6">
        <h2 className="font-bold text-gray-900">WhatsApp bağlantısı ve QR kod</h2>
        <p className="text-sm text-gray-600">Afiş, broşür, kumbara, sosyal medya için: okutan kişi hazır mesajla kurumunuza yazar. Kampanya seçerseniz mesaja kod eklenir ve gelen kutusunda hangi kampanyadan geldiği görünür.</p>
        <Label label="Kurumun WhatsApp numarası" hint="Hesap Ayarları’nda bağlantı kontrol edilince Meta’dan otomatik dolar.">
          <div className="flex gap-2">
            <input className={inputClass} value={data.display_phone} onChange={(e) => setData({ ...data, display_phone: e.target.value })} placeholder="90850…" />
            {canManage && <button type="button" className={ghostButton} onClick={() => save({ display_phone: data.display_phone })}>Kaydet</button>}
          </div>
        </Label>
        <Label label="Kampanya (isteğe bağlı)">
          <select className={inputClass} value={campaignId} onChange={(e) => setCampaignId(e.target.value)}>
            <option value="">Genel</option>
            {campaigns.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
          </select>
        </Label>
        <Label label="Hazır mesaj (isteğe bağlı)"><input className={inputClass} maxLength={400} value={text} onChange={(e) => setText(e.target.value)} placeholder="Merhaba, bağış yapmak istiyorum." /></Label>
        {error && <p className="text-sm text-amber-800">{error}</p>}
        {link && (
          <div className="space-y-2">
            <div className="flex gap-2"><input readOnly className={inputClass} value={link.url} /><button type="button" className={ghostButton} onClick={() => copy(link.url)}><Copy className="h-4 w-4" /></button></div>
            {link.text && <p className="rounded-lg bg-emerald-50 p-2 text-xs text-emerald-900">{link.text}</p>}
          </div>
        )}
      </Card>
      <Card className="flex flex-col items-center justify-center gap-4 p-6">
        {qr ? (
          <>
            <img src={qr} alt="WhatsApp QR kodu" className="h-64 w-64" />
            <a href={qr} download={`whatsapp-qr${link?.code ? `-${link.code.toLowerCase()}` : ''}.svg`} className={`${primaryButton} flex items-center gap-2`}><Download className="h-4 w-4" /> SVG indir (baskıya uygun)</a>
          </>
        ) : <div className="flex flex-col items-center gap-2 text-gray-400"><QrCode className="h-16 w-16" /><span className="text-sm">Numara girildiğinde QR kod burada oluşur</span></div>}
      </Card>
    </div>
  )
}
