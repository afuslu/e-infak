'use client'

import { useRef, useState } from 'react'
import { FileText, Film, ImageIcon, Upload, X } from 'lucide-react'
import { adminSend, apiErrorMessage } from '../../../lib/admin-access'
import { Label, ghostButton, inputClass } from '../FormKit'
import { toast } from '../ui'

export interface Template {
  id?: string
  name: string
  language: string
  status?: string
  category: string
  body: string
  param_count: number
  header_text?: string | null
  header_format?: string | null
  otp?: boolean
  footer?: string | null
  buttons?: { type: string; text: string; url?: string | null; phone_number?: string | null }[]
  rejected_reason?: string | null
  quality?: string | null
}

export type MessageStatus = 'queued' | 'sent' | 'delivered' | 'read' | 'failed' | 'received'

export interface Message {
  id: string
  phone: string
  donor_name: string | null
  kind: string
  template_name: string | null
  body: string | null
  status: MessageStatus
  error: string | null
  created_at: string | null
  batch_id: string | null
  direction: 'in' | 'out'
  source: string
  media: { id?: string; link?: string; mime_type?: string; filename?: string; latitude?: number; longitude?: number; voice?: boolean } | null
  interactive: { type?: string; body?: string; id?: string; title?: string; buttons?: { id: string; title: string }[]; display_text?: string; url?: string; response?: string } | null
  fallback_sms: boolean
  read_at: string | null
  delivered_at: string | null
}

export const STATUS: Record<MessageStatus, [string, string]> = {
  queued: ['Kuyrukta', 'bg-gray-100 text-gray-700'],
  sent: ['Gönderildi', 'bg-sky-100 text-sky-800'],
  delivered: ['İletildi', 'bg-emerald-100 text-emerald-800'],
  read: ['Okundu', 'bg-emerald-600 text-white'],
  failed: ['Başarısız', 'bg-red-100 text-red-700'],
  received: ['Gelen', 'bg-violet-100 text-violet-800'],
}

export const TEMPLATE_STATUS: Record<string, [string, string]> = {
  APPROVED: ['Onaylı', 'bg-emerald-100 text-emerald-800'],
  PENDING: ['Onay bekliyor', 'bg-amber-100 text-amber-800'],
  REJECTED: ['Reddedildi', 'bg-red-100 text-red-700'],
  PAUSED: ['Duraklatıldı', 'bg-orange-100 text-orange-800'],
  DISABLED: ['Devre dışı', 'bg-gray-200 text-gray-700'],
  IN_APPEAL: ['İtirazda', 'bg-sky-100 text-sky-800'],
}

export const VARIABLE_HINT = '{ad}, {ad_soyad}, {tutar}, {bagis_kalemi}, {makbuz_no}, {kurum}, {portal}, {video}, {odeme_linki}, {iban} gibi değişkenler kullanılabilir.'

export const when = (iso: string | null | undefined) =>
  (iso ? new Date(iso).toLocaleString('tr-TR', { dateStyle: 'short', timeStyle: 'short' }) : '—')

export const clock = (iso: string | null | undefined) =>
  (iso ? new Date(iso).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' }) : '')

export interface HeaderMedia { type: 'image' | 'video' | 'document'; link?: string | null; id?: string | null; filename?: string | null }

const HEADER_KIND: Record<string, HeaderMedia['type']> = { IMAGE: 'image', VIDEO: 'video', DOCUMENT: 'document' }
const HEADER_ACCEPT: Record<HeaderMedia['type'], string> = { image: 'image/jpeg,image/png', video: 'video/mp4', document: 'application/pdf' }
const HEADER_LABEL: Record<HeaderMedia['type'], string> = { image: 'Görsel', video: 'Video', document: 'Belge (PDF)' }

/** The file shown above a template's text when the template has an image / video / document header. */
export function HeaderMediaPicker({ kind, value, onChange }: { kind: HeaderMedia['type']; value: HeaderMedia | null; onChange: (v: HeaderMedia | null) => void }) {
  const input = useRef<HTMLInputElement | null>(null)
  const [busy, setBusy] = useState(false)
  const Icon = kind === 'image' ? ImageIcon : kind === 'video' ? Film : FileText
  const upload = async (file: File) => {
    setBusy(true)
    try {
      const form = new FormData()
      form.append('file', file)
      const r = await adminSend<HeaderMedia>('post', '/whatsapp/upload', form)
      onChange({ ...r.data, type: kind })
      toast.ok('Dosya yüklendi')
    } catch (err) {
      toast.error(apiErrorMessage(err, 'Dosya yüklenemedi'))
    } finally {
      setBusy(false)
      if (input.current) input.current.value = ''
    }
  }
  const preview = value?.link && kind === 'image'
  return (
    <div className="space-y-2 rounded-xl border border-dashed border-emerald-300 bg-emerald-50/50 p-3">
      <div className="flex items-center gap-2 text-sm font-semibold text-gray-800"><Icon className="h-4 w-4 text-emerald-700" /> Şablon başlığı: {HEADER_LABEL[kind]}</div>
      {value ? (
        <div className="flex items-center gap-3">
          {preview ? <img src={value.link!} alt="" className="h-16 w-16 rounded-lg object-cover" /> : <Icon className="h-10 w-10 text-gray-400" />}
          <div className="min-w-0 flex-1 truncate text-xs text-gray-600">{value.filename || value.link || 'Yüklendi'}</div>
          <button type="button" className={ghostButton} onClick={() => onChange(null)} aria-label="Kaldır"><X className="h-3.5 w-3.5" /></button>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <input ref={input} type="file" className="hidden" accept={HEADER_ACCEPT[kind]} onChange={(e) => { const f = e.target.files?.[0]; if (f) upload(f) }} />
          <button type="button" className={`${ghostButton} flex items-center gap-1`} disabled={busy} onClick={() => input.current?.click()}>
            <Upload className="h-3.5 w-3.5" /> {busy ? 'Yükleniyor…' : 'Dosya yükle'}
          </button>
          <span className="text-xs text-gray-500">veya</span>
          <input className={`${inputClass} min-w-[200px] flex-1`} placeholder="https://… bağlantısı yapıştırın"
            onBlur={(e) => { const v = e.target.value.trim(); if (v.startsWith('https://')) onChange({ type: kind, link: v, filename: kind === 'document' ? v.split('/').pop() || null : null }) }} />
        </div>
      )}
      {!value && <p className="text-xs text-gray-500">Boş bırakılırsa şablonun onayda kullanılan dosyası gider (sağlayıcı destekliyorsa).</p>}
    </div>
  )
}

export function TemplateFields({ templates, name, setName, params, setParams, header, setHeader }: {
  templates: Template[]; name: string; setName: (v: string) => void; params: string[]; setParams: (v: string[]) => void
  header?: HeaderMedia | null; setHeader?: (v: HeaderMedia | null) => void
}) {
  const current = templates.find((t) => t.name === name)
  const headerKind = current?.header_format ? HEADER_KIND[current.header_format] : undefined
  return (
    <div className="space-y-3">
      <Label label="Onaylı şablon" hint={templates.length ? undefined : 'Şablonlar Meta’da onaylanır; listelemek için WABA ID gerekir. Adını elle de yazabilirsiniz.'}>
        {templates.length ? (
          <select className={inputClass} value={name} onChange={(e) => {
            setName(e.target.value)
            const t = templates.find((x) => x.name === e.target.value)
            setParams(Array.from({ length: t?.param_count || 0 }, (_, i) => params[i] || ''))
          }}>
            <option value="">Şablon seçin</option>
            {templates.map((t) => <option key={`${t.name}-${t.language}`} value={t.name}>{t.name} ({t.language}, {t.category})</option>)}
          </select>
        ) : (
          <input className={inputClass} value={name} onChange={(e) => setName(e.target.value)} placeholder="ör. kurban_kesildi" />
        )}
      </Label>
      {headerKind && setHeader && <HeaderMediaPicker kind={headerKind} value={header?.type === headerKind ? header : null} onChange={setHeader} />}
      {current?.body && <p className="whitespace-pre-wrap rounded-lg bg-emerald-50 p-3 text-sm text-emerald-900">{current.body}</p>}
      {params.map((p, i) => (
        <Label key={i} label={`Değişken {{${i + 1}}}`} hint={i === 0 ? VARIABLE_HINT : undefined}>
          <input className={inputClass} value={p} onChange={(e) => setParams(params.map((x, j) => (j === i ? e.target.value : x)))} />
        </Label>
      ))}
      <button type="button" className={ghostButton} onClick={() => setParams([...params, ''])}>+ Değişken ekle</button>
    </div>
  )
}

/** A small on/off switch with a label, used on the settings tabs. */
export function Toggle({ checked, onChange, label, hint }: { checked: boolean; onChange: (v: boolean) => void; label: string; hint?: string }) {
  return (
    <label className="flex cursor-pointer items-start gap-3">
      <input type="checkbox" className="mt-1 h-4 w-4 accent-emerald-600" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>
        <span className="block text-sm font-semibold text-gray-900">{label}</span>
        {hint && <span className="block text-xs text-gray-500">{hint}</span>}
      </span>
    </label>
  )
}
