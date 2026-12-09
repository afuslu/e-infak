'use client'

import { Suspense, useCallback, useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import {
  Bell, CalendarClock, CheckCheck, Copy, FileText, Inbox as InboxIcon, KeyRound, Link2, ListChecks, MessageSquareReply, Phone,
  RefreshCw, Send, ShieldCheck, Users,
} from 'lucide-react'
import { Card } from '@e-infak/ui'
import { adminGet, adminSend, apiErrorMessage, hasModule, useAdminAccess } from '../../../../lib/admin-access'
import { Label, ghostButton, inputClass, primaryButton } from '../../../../components/admin/FormKit'
import {
  EmptyState, PageHeader, Pagination, StatCard, TBody, THead, Table, Tabs, Td, Th, Tr, WhatsAppIcon, confirmDialog, toast,
} from '../../../../components/admin/ui'
import { EventsTab, TemplatesTab } from '../../../../components/admin/whatsapp/Automations'
import { CallProvider, CallsTab } from '../../../../components/admin/whatsapp/Calls'
import { Inbox } from '../../../../components/admin/whatsapp/Inbox'
import { AutoReplyTab, ConsentTab, LinksTab } from '../../../../components/admin/whatsapp/Settings'
import { HeaderMedia, Message, STATUS, Template, TemplateFields, when } from '../../../../components/admin/whatsapp/shared'

interface Account {
  provider: 'meta' | 'mesajhizmeti'
  chosen_provider: 'meta' | 'mesajhizmeti'
  providers: { key: 'meta' | 'mesajhizmeti'; label: string }[]
  fields: { key: string; label: string; secret: boolean; optional: boolean }[]
  capabilities: string[]
  configured: boolean
  values: Record<string, string | null>
  webhook_url: string | null
  verify_token: string | null
  can_list_templates: boolean
  signed_webhooks: boolean
}
interface Health {
  display_phone_number?: string; verified_name?: string; quality_rating?: string; messaging_limit_tier?: string
  name_status?: string; code_verification_status?: string; error?: string
  // mesajhizmeti
  provider?: string; balance?: number; group_name?: string; connected?: boolean; can_send_templates?: boolean
  devices?: { id: string; name?: string; phone?: string; connected: boolean; status?: string; templates: boolean }[]
}
interface Options { kinds: { key: string; label: string }[]; lists?: { id: string; name: string; count: number }[]; tags: string[]; cities: string[]; campaigns: { id: string; title: string }[]; kurban_years: number[] }
interface Stats { counts: Record<string, number>; total: number; received: number; unread_conversations: number }

type Tab = 'inbox' | 'send' | 'bulk' | 'events' | 'templates' | 'auto' | 'consent' | 'links' | 'calls' | 'log' | 'account'
const TABS: Tab[] = ['inbox', 'send', 'bulk', 'events', 'templates', 'auto', 'consent', 'links', 'calls', 'log', 'account']
const TIER: Record<string, string> = {
  TIER_50: 'Günde 50 kişi', TIER_250: 'Günde 250 kişi', TIER_1K: 'Günde 1.000 kişi', TIER_10K: 'Günde 10.000 kişi',
  TIER_100K: 'Günde 100.000 kişi', TIER_UNLIMITED: 'Sınırsız',
}
const QUALITY: Record<string, [string, string]> = {
  GREEN: ['Yüksek', 'text-emerald-700'], YELLOW: ['Orta', 'text-amber-700'], RED: ['Düşük', 'text-red-700'], UNKNOWN: ['Bilinmiyor', 'text-gray-600'],
}

export default function WhatsAppPageWrapper() {
  return (
    <Suspense fallback={<p className="py-12 text-center text-sm text-gray-500">Yükleniyor…</p>}>
      <WhatsAppPage />
    </Suspense>
  )
}

function WhatsAppPage() {
  const params = useSearchParams()
  const initialTab = params.get('tab') as Tab | null
  const [tab, setTab] = useState<Tab>(initialTab && TABS.includes(initialTab) ? initialTab : 'inbox')
  const [account, setAccount] = useState<Account | null>(null)
  const [templates, setTemplates] = useState<Template[]>([])
  const [stats, setStats] = useState<Stats | null>(null)
  const [log, setLog] = useState<{ status: string; days?: number }>({ status: '' })
  const { data: access } = useAdminAccess()
  const canManage = !access || hasModule(access, 'settings')
  const openLog = (status: string) => { setLog({ status, days: 30 }); setTab('log') }

  const loadTemplates = useCallback(() => {
    adminGet<Template[]>('/whatsapp/templates').then((r) => setTemplates(r.data)).catch((err) => toast.error(apiErrorMessage(err, 'Şablonlar alınamadı')))
  }, [])
  const loadAccount = useCallback(async () => {
    try {
      const acc = (await adminGet<Account>('/whatsapp/account')).data
      setAccount(acc)
      if (!acc.configured) setTab('account')
      if (acc.can_list_templates) loadTemplates()
    } catch (err) {
      toast.error(apiErrorMessage(err, 'WhatsApp hesabı okunamadı'))
    }
  }, [loadTemplates])
  useEffect(() => {
    loadAccount()
    adminGet<Stats>('/whatsapp/stats').then((r) => setStats(r.data)).catch(() => {})
  }, [loadAccount])

  const configured = !!account?.configured
  const caps = useMemo(() => new Set(account?.capabilities || []), [account])
  const canCall = configured && caps.has('calls')
  const [balance, setBalance] = useState<Health | null>(null)
  useEffect(() => {
    if (!configured || !caps.has('balance')) { setBalance(null); return }
    adminGet<Health>('/whatsapp/account/health').then((r) => setBalance(r.data)).catch(() => setBalance(null))
  }, [configured, caps])
  useEffect(() => { if (tab === 'calls' && account && !caps.has('calls')) setTab('inbox') }, [tab, account, caps])
  return (
    <CallProvider enabled={canCall}>
      <div className="space-y-6">
        <PageHeader
          title={<span className="flex items-center gap-2"><WhatsAppIcon className="h-6 w-6 text-emerald-600" /> WhatsApp Business</span>}
          description="Bağışçılarla WhatsApp’tan yazışın, bağış ve makbuz bildirimlerini otomatik gönderin, şablon ve toplu mesajları yönetin, gelen aramaları cevaplayın."
        />
        {balance && balance.balance !== undefined && !balance.error && (
          <button type="button" onClick={() => setTab('account')}
            className={`flex w-full flex-wrap items-center gap-x-4 gap-y-1 rounded-xl border px-4 py-2 text-left text-sm ${Number(balance.balance) <= 0 ? 'border-red-200 bg-red-50 text-red-800' : 'border-emerald-200 bg-emerald-50 text-emerald-900'}`}>
            <span>mesajhizmeti bakiyesi: <b>{Number(balance.balance).toLocaleString('tr-TR', { maximumFractionDigits: 2 })}</b></span>
            {balance.display_phone_number && <span>Numara: +{balance.display_phone_number}</span>}
            <span>{balance.connected ? 'Meta bağlantısı var' : <b>Meta bağlantısı yok: mesajlar gitmez</b>}</span>
            {Number(balance.balance) <= 0 && <b>Bakiye bitti: WhatsApp mesajları gönderilemiyor, SMS yedeği devrede.</b>}
          </button>
        )}
        {stats && (
          <div className="grid gap-3 sm:grid-cols-5">
            <StatCard label="Okunmamış konuşma" value={stats.unread_conversations.toLocaleString('tr-TR')} tone={stats.unread_conversations ? 'brand' : 'neutral'} icon={InboxIcon} onClick={() => setTab('inbox')} />
            <StatCard label="Gelen mesaj (30 gün)" value={stats.received.toLocaleString('tr-TR')} icon={MessageSquareReply} onClick={() => setTab('inbox')} />
            <StatCard label="Giden (30 gün)" value={stats.total.toLocaleString('tr-TR')} icon={Send} onClick={() => openLog('')} />
            <StatCard label="Okundu" value={stats.counts.read.toLocaleString('tr-TR')} tone="good" icon={CheckCheck} onClick={() => openLog('read')} />
            <StatCard label="Başarısız" value={stats.counts.failed.toLocaleString('tr-TR')} tone={stats.counts.failed ? 'bad' : 'neutral'} onClick={() => openLog('failed')} />
          </div>
        )}
        <Tabs<Tab> value={tab} onChange={setTab} tabs={[
          { key: 'inbox', label: 'Gelen Kutusu', icon: InboxIcon, count: stats?.unread_conversations || undefined },
          { key: 'send', label: 'Tekli Gönder', icon: Send },
          { key: 'bulk', label: 'Toplu Gönderim', icon: Users },
          { key: 'events', label: 'Otomatik Bildirimler', icon: Bell },
          { key: 'templates', label: 'Şablonlar', icon: FileText },
          { key: 'auto', label: 'Otomatik Cevaplar', icon: MessageSquareReply },
          { key: 'consent', label: 'İzinler', icon: ShieldCheck },
          { key: 'links', label: 'Bağlantı & QR', icon: Link2 },
          ...(account && !caps.has('calls') ? [] : [{ key: 'calls' as Tab, label: 'Aramalar', icon: Phone }]),
          { key: 'log', label: 'Gönderim Kaydı', icon: ListChecks },
          { key: 'account', label: 'Hesap Ayarları', icon: KeyRound },
        ]} />
        {tab === 'inbox' && <Inbox templates={templates} configured={configured} initialId={params.get('c')} canCall={caps.has('calls')} />}
        {tab === 'send' && <SingleSend templates={templates} configured={configured} />}
        {tab === 'bulk' && <BulkSend templates={templates} configured={configured} campaigns={caps.has('campaigns')} onSent={() => setTab('log')} />}
        {tab === 'events' && <EventsTab templates={templates} onTemplatesChanged={loadTemplates} />}
        {tab === 'templates' && <TemplatesTab canManage={canManage} capabilities={caps} />}
        {tab === 'auto' && <AutoReplyTab canManage={canManage} capabilities={caps} />}
        {tab === 'consent' && <ConsentTab canManage={canManage} capabilities={caps} templates={templates} />}
        {tab === 'links' && <LinksTab canManage={canManage} />}
        {tab === 'calls' && <CallsTab configured={configured} />}
        {tab === 'log' && (
          <div className="space-y-6">
            <MessageLog key={`${log.status}-${log.days}`} initialStatus={log.status} initialDays={log.days} />
            {configured && caps.has('campaigns') && <ProviderCampaigns />}
          </div>
        )}
        {tab === 'account' && account && <AccountForm account={account} onSaved={loadAccount} />}
      </div>
    </CallProvider>
  )
}

function SingleSend({ templates, configured }: { templates: Template[]; configured: boolean }) {
  const [phone, setPhone] = useState('')
  const [kind, setKind] = useState<'template' | 'text'>('template')
  const [name, setName] = useState('')
  const [params, setParams] = useState<string[]>([])
  const [text, setText] = useState('')
  const [header, setHeader] = useState<HeaderMedia | null>(null)
  const [busy, setBusy] = useState(false)
  const send = async () => {
    setBusy(true)
    try {
      await adminSend('post', '/whatsapp/send', { phone, kind, template_name: kind === 'template' ? name : null, params, text: kind === 'text' ? text : null, header_media: kind === 'template' ? header : null })
      toast.ok('Mesaj gönderildi')
      setText('')
    } catch (err) {
      toast.error(apiErrorMessage(err, 'Mesaj gönderilemedi'))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Card className="max-w-2xl space-y-4 p-6">
      <Label label="Telefon"><input className={inputClass} value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="05xx xxx xx xx" /></Label>
      <div className="flex gap-2">
        <button type="button" className={kind === 'template' ? primaryButton : ghostButton} onClick={() => setKind('template')}>Şablon</button>
        <button type="button" className={kind === 'text' ? primaryButton : ghostButton} onClick={() => setKind('text')}>Serbest metin</button>
      </div>
      {kind === 'template'
        ? <TemplateFields templates={templates} name={name} setName={setName} params={params} setParams={setParams} header={header} setHeader={setHeader} />
        : (
          <Label label="Mesaj" hint="Serbest metin yalnızca bağışçı size son 24 saat içinde yazdıysa iletilir; aksi halde Meta reddeder.">
            <textarea className={`${inputClass} min-h-[120px]`} value={text} onChange={(e) => setText(e.target.value)} maxLength={4096} />
          </Label>
        )}
      <button type="button" className={`${primaryButton} flex items-center gap-2`} disabled={busy || !configured || !phone.trim() || (kind === 'template' ? !name : !text.trim())} onClick={send}>
        <Send className="h-4 w-4" /> {busy ? 'Gönderiliyor…' : 'Gönder'}
      </button>
      {!configured && <p className="text-sm text-amber-700">Önce “Hesap Ayarları” sekmesinden WhatsApp hesabını tanımlayın.</p>}
    </Card>
  )
}

const localInput = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16)

function BulkSend({ templates, configured, campaigns, onSent }: { templates: Template[]; configured: boolean; campaigns: boolean; onSent: () => void }) {
  const [header, setHeader] = useState<HeaderMedia | null>(null)
  const [viaCampaign, setViaCampaign] = useState(false)
  const [when_, setWhen] = useState('')
  const [campaignName, setCampaignName] = useState('')
  const [options, setOptions] = useState<Options | null>(null)
  const [kind, setKind] = useState('active_donors')
  const [months, setMonths] = useState('6')
  const [tag, setTag] = useState('')
  const [city, setCity] = useState('')
  const [campaignId, setCampaignId] = useState('')
  const [listId, setListId] = useState('')
  const [year, setYear] = useState('')
  const [numbers, setNumbers] = useState('')
  const [name, setName] = useState('')
  const [params, setParams] = useState<string[]>([])
  const [preview, setPreview] = useState<{ recipients: number; audience: string; stats: Record<string, number> } | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    adminGet<Options>('/sms/audience-options').then((r) => {
      setOptions(r.data)
      setYear(String(r.data.kurban_years[0] || new Date().getFullYear()))
    }).catch((err) => toast.error(apiErrorMessage(err, 'Hedef kitle seçenekleri yüklenemedi')))
  }, [])
  const audience = useMemo(() => ({
    kind, months: Number(months) || 6, tag: tag || null, city: city || null, campaign_id: campaignId || null,
    list_id: listId || null, year: Number(year) || null, numbers: kind === 'numbers' ? numbers : null,
  }), [kind, months, tag, city, campaignId, listId, year, numbers])
  useEffect(() => {
    setPreview(null)
    if (!name || (kind === 'numbers' && !numbers.trim()) || (kind === 'list' && !listId)) return
    const t = setTimeout(() => {
      adminSend<{ recipients: number; audience: string; stats: Record<string, number> }>('post', '/whatsapp/bulk', { kind: 'template', template_name: name, params, audience, dry_run: true })
        .then((r) => setPreview(r.data)).catch(() => {})
    }, 400)
    return () => clearTimeout(t)
  }, [audience, name, params, kind, numbers, listId])

  const send = async () => {
    const scheduled = viaCampaign && when_ ? new Date(when_) : null
    const whenText = scheduled ? ` · ${scheduled.toLocaleString('tr-TR', { dateStyle: 'medium', timeStyle: 'short' })} tarihinde` : ''
    if (!preview || !(await confirmDialog({ title: `${preview.recipients.toLocaleString('tr-TR')} kişiye WhatsApp gönderilsin mi?`, text: `${preview.audience} · şablon: ${name}${whenText}${viaCampaign ? ' · mesajhizmeti kampanyası' : ''}`, confirmLabel: scheduled ? 'Zamanla' : 'Gönder' }))) return
    setBusy(true)
    try {
      const r = await adminSend<{ queued: number; campaigns?: { campaign_id?: string; error?: string }[] }>('post', '/whatsapp/bulk', {
        kind: 'template', template_name: name, params, audience, header_media: header,
        via_campaign: viaCampaign, scheduled_at: scheduled ? scheduled.toISOString() : null, campaign_name: campaignName.trim() || null,
      })
      const failed = r.data.campaigns?.find((c) => c.error)
      if (failed) toast.error(`Kampanyanın bir kısmı başlatılamadı: ${failed.error}`)
      toast.ok(viaCampaign
        ? `${r.data.queued.toLocaleString('tr-TR')} kişilik kampanya ${scheduled ? 'zamanlandı' : 'başlatıldı'}`
        : `${r.data.queued.toLocaleString('tr-TR')} mesaj kuyruğa alındı`)
      onSent()
    } catch (err) {
      toast.error(apiErrorMessage(err, 'Toplu gönderim başlatılamadı'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <Card className="space-y-4 p-6">
        <h2 className="font-bold text-gray-900">Kime?</h2>
        <Label label="Hedef kitle">
          <select className={inputClass} value={kind} onChange={(e) => setKind(e.target.value)}>
            {(options?.kinds || []).map((k) => <option key={k.key} value={k.key}>{k.label}</option>)}
          </select>
        </Label>
        {(kind === 'active_donors' || kind === 'lapsed_donors') && <Label label="Ay"><input className={inputClass} type="number" min={1} value={months} onChange={(e) => setMonths(e.target.value)} /></Label>}
        {kind === 'tag' && <Label label="Etiket"><select className={inputClass} value={tag} onChange={(e) => setTag(e.target.value)}><option value="">Seçin</option>{options?.tags.map((t) => <option key={t}>{t}</option>)}</select></Label>}
        {kind === 'city' && <Label label="Şehir"><select className={inputClass} value={city} onChange={(e) => setCity(e.target.value)}><option value="">Seçin</option>{options?.cities.map((c) => <option key={c}>{c}</option>)}</select></Label>}
        {kind === 'campaign' && <Label label="Bağış kalemi"><select className={inputClass} value={campaignId} onChange={(e) => setCampaignId(e.target.value)}><option value="">Seçin</option>{options?.campaigns.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}</select></Label>}
        {kind === 'list' && <Label label="Kayıtlı liste"><select className={inputClass} value={listId} onChange={(e) => setListId(e.target.value)}><option value="">Seçin</option>{(options?.lists || []).map((l) => <option key={l.id} value={l.id}>{l.name} ({l.count})</option>)}</select></Label>}
        {kind === 'kurban' && <Label label="Yıl"><select className={inputClass} value={year} onChange={(e) => setYear(e.target.value)}>{options?.kurban_years.map((y) => <option key={y}>{y}</option>)}</select></Label>}
        {kind === 'numbers' && <Label label="Numaralar" hint="Her satıra bir numara"><textarea className={`${inputClass} min-h-[120px]`} value={numbers} onChange={(e) => setNumbers(e.target.value)} /></Label>}
      </Card>
      <Card className="space-y-4 p-6">
        <h2 className="font-bold text-gray-900">Ne?</h2>
        <TemplateFields templates={templates} name={name} setName={setName} params={params} setParams={setParams} header={header} setHeader={setHeader} />
        {campaigns && (
          <div className="space-y-3 rounded-xl border p-3">
            <label className="flex cursor-pointer items-start gap-3">
              <input type="checkbox" className="mt-1 h-4 w-4 accent-emerald-600" checked={viaCampaign} onChange={(e) => setViaCampaign(e.target.checked)} />
              <span>
                <span className="flex items-center gap-1 text-sm font-semibold text-gray-900"><CalendarClock className="h-4 w-4 text-emerald-700" /> mesajhizmeti kampanyası olarak gönder</span>
                <span className="block text-xs text-gray-500">Gönderimi mesajhizmeti üstlenir; 30 güne kadar ileri tarihe zamanlanabilir, sayaçlar “Gönderim Kaydı”ndaki kampanya tablosunda görünür. Kampanya mesajlarında SMS yedeği yoktur.</span>
              </span>
            </label>
            {viaCampaign && (
              <div className="space-y-3">
                <Label label="Gönderim zamanı" hint="Boş bırakılırsa hemen başlar.">
                  <input type="datetime-local" className={inputClass} value={when_} min={localInput(new Date())}
                    max={localInput(new Date(Date.now() + 30 * 86400000))} onChange={(e) => setWhen(e.target.value)} />
                </Label>
                <Label label="Kampanya adı (isteğe bağlı)"><input className={inputClass} maxLength={120} value={campaignName} onChange={(e) => setCampaignName(e.target.value)} placeholder="ör. Kurban 2027 duyurusu" /></Label>
              </div>
            )}
          </div>
        )}
        {preview && (
          <p className="rounded-lg bg-gray-50 p-3 text-sm text-gray-700">
            <b>{preview.recipients.toLocaleString('tr-TR')}</b> kişiye gidecek
            {preview.stats.no_phone ? ` · ${preview.stats.no_phone} kişinin telefonu yok` : ''}
            {preview.stats.no_consent ? ` · ${preview.stats.no_consent} kişi mesaj istemiyor` : ''}
            {preview.stats.no_whatsapp_consent ? ` · ${preview.stats.no_whatsapp_consent} kişi WhatsApp izni vermedi / DUR yazdı` : ''}
          </p>
        )}
        <button type="button" className={`${primaryButton} flex items-center gap-2`} disabled={busy || !configured || !preview?.recipients} onClick={send}>
          <Send className="h-4 w-4" /> {busy ? 'Gönderiliyor…' : viaCampaign && when_ ? 'Kampanyayı zamanla' : viaCampaign ? 'Kampanyayı başlat' : 'Toplu Gönder'}
        </button>
      </Card>
    </div>
  )
}

function MessageLog({ initialStatus, initialDays }: { initialStatus: string; initialDays?: number }) {
  const [days, setDays] = useState(initialDays)
  const [status, setStatus] = useState(initialStatus)
  const [q, setQ] = useState('')
  const [page, setPage] = useState(1)
  const [data, setData] = useState<{ total: number; items: Message[] } | null>(null)
  const load = useCallback(() => {
    adminGet<{ total: number; items: Message[] }>('/whatsapp/messages', { days, status: status || undefined, q: q.trim() || undefined, page, page_size: 50 })
      .then((r) => setData(r.data)).catch((err) => toast.error(apiErrorMessage(err)))
  }, [status, q, page, days])
  useEffect(() => { const t = setTimeout(load, 250); return () => clearTimeout(t) }, [load])
  const waiting = data?.items.some((m) => m.status === 'queued')
  useEffect(() => {
    if (!waiting) return
    const t = setInterval(load, 5000)
    return () => clearInterval(t)
  }, [waiting, load])
  const cancel = async (batchId: string) => {
    if (!(await confirmDialog('Bu toplu gönderimin kuyruktaki mesajları iptal edilsin mi?'))) return
    try {
      const r = await adminSend<{ cancelled: number }>('post', `/whatsapp/batches/${batchId}/cancel`)
      toast.ok(`${r.data.cancelled} mesaj iptal edildi`)
      load()
    } catch (err) {
      toast.error(apiErrorMessage(err))
    }
  }
  return (
    <Card className="space-y-4 p-4">
      {days && <p className="text-xs text-gray-500">Son {days} gün gösteriliyor. <button type="button" className="font-bold text-primary-700" onClick={() => { setDays(undefined); setPage(1) }}>Tümünü göster</button></p>}
      <div className="flex flex-wrap items-center gap-2">
        <select className={`${inputClass} max-w-[180px]`} value={status} onChange={(e) => { setStatus(e.target.value); setPage(1) }}>
          <option value="">Tüm durumlar</option>
          {Object.entries(STATUS).map(([k, [label]]) => <option key={k} value={k}>{label}</option>)}
        </select>
        <input className={`${inputClass} max-w-xs`} placeholder="Telefon, isim veya şablon" value={q} onChange={(e) => { setQ(e.target.value); setPage(1) }} />
        <button type="button" className={`${ghostButton} flex items-center gap-1`} onClick={load}><RefreshCw className="h-3.5 w-3.5" /> Yenile</button>
      </div>
      {data && !data.items.length ? <EmptyState icon={ListChecks} title="Henüz mesaj yok" /> : (
        <Table>
          <THead><Tr><Th>Tarih</Th><Th>Alıcı</Th><Th>İçerik</Th><Th>Durum</Th><Th /></Tr></THead>
          <TBody>
            {data?.items.map((m) => (
              <Tr key={m.id}>
                <Td className="whitespace-nowrap text-gray-500">{when(m.created_at)}</Td>
                <Td><div className="font-medium">{m.donor_name || '—'}</div><div className="text-xs text-gray-500">{m.phone}</div></Td>
                <Td className="max-w-md">
                  <div className="text-xs font-semibold text-gray-500">{m.kind === 'template' ? `Şablon: ${m.template_name}` : m.kind === 'text' ? 'Serbest metin' : m.kind}{m.source === 'event' ? ' · otomatik bildirim' : ''}{m.fallback_sms ? ' · yerine SMS gitti' : ''}</div>
                  <div className="truncate text-sm">{m.body}</div>
                  {m.error && <div className="text-xs text-red-600">{m.error}</div>}
                </Td>
                <Td><span className={`rounded-full px-2 py-0.5 text-xs font-bold ${STATUS[m.status][1]}`}>{STATUS[m.status][0]}</span></Td>
                <Td>{m.status === 'queued' && m.batch_id && <button type="button" className={ghostButton} onClick={() => cancel(m.batch_id!)}>Toplu gönderimi durdur</button>}</Td>
              </Tr>
            ))}
          </TBody>
        </Table>
      )}
      {data && <Pagination page={page} pages={Math.ceil(data.total / 50)} total={data.total} onChange={setPage} />}
    </Card>
  )
}

const MH_STATUS: Record<string, [string, string]> = {
  scheduled: ['Zamanlandı', 'bg-sky-100 text-sky-800'], running: ['Gönderiliyor', 'bg-amber-100 text-amber-800'],
  paused: ['Duraklatıldı', 'bg-orange-100 text-orange-800'], completed: ['Tamamlandı', 'bg-emerald-100 text-emerald-800'],
  cancelled: ['İptal', 'bg-gray-100 text-gray-700'], failed: ['Başarısız', 'bg-red-100 text-red-800'],
}
interface ProviderCampaign {
  campaignId: string; name?: string; templateName?: string; status: string; total?: number; sent?: number
  delivered?: number; read?: number; failed?: number; skipped?: number; createdAt?: string; scheduledAt?: string
}

function ProviderCampaigns() {
  const [data, setData] = useState<{ total: number; campaigns: ProviderCampaign[] } | null>(null)
  const [error, setError] = useState('')
  const load = useCallback(() => {
    adminGet<{ total: number; campaigns: ProviderCampaign[] }>('/whatsapp/provider/campaigns', { limit: 50 })
      .then((r) => { setData(r.data); setError('') }).catch((err) => setError(apiErrorMessage(err)))
  }, [])
  useEffect(() => { load() }, [load])
  const act = async (c: ProviderCampaign, action: 'stop' | 'delete') => {
    const question = action === 'stop' ? 'Kampanyanın kalan gönderimleri durdurulsun mu? Gönderilmiş mesajlar geri alınamaz.' : 'Kampanya kaydı mesajhizmeti’nden silinsin mi?'
    if (!(await confirmDialog(question))) return
    try {
      if (action === 'stop') await adminSend('post', `/whatsapp/provider/campaigns/${c.campaignId}/stop`)
      else await adminSend('delete', `/whatsapp/provider/campaigns/${c.campaignId}`)
      toast.ok(action === 'stop' ? 'Kampanya durduruldu' : 'Kampanya silindi')
      load()
    } catch (err) {
      toast.error(apiErrorMessage(err))
    }
  }
  return (
    <Card className="space-y-3 p-4">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="font-bold text-gray-900">mesajhizmeti kampanyaları</h2>
          <p className="text-xs text-gray-500">mesajhizmeti panelinden başlatılan toplu gönderimler ve sayaçları.</p>
        </div>
        <button type="button" className={`${ghostButton} flex items-center gap-1`} onClick={load}><RefreshCw className="h-3.5 w-3.5" /> Yenile</button>
      </div>
      {error && <p className="text-sm text-red-700">{error}</p>}
      {data && !data.campaigns.length ? <p className="text-sm text-gray-500">Kampanya yok.</p> : data && (
        <Table>
          <THead><Tr><Th>Kampanya</Th><Th>Durum</Th><Th>Alıcı</Th><Th>Gönderildi</Th><Th>İletildi</Th><Th>Okundu</Th><Th>Başarısız</Th><Th /></Tr></THead>
          <TBody>
            {data.campaigns.map((c) => {
              const [label, tone] = MH_STATUS[c.status] || [c.status, 'bg-gray-100 text-gray-700']
              return (
                <Tr key={c.campaignId}>
                  <Td><div className="font-medium">{c.name || c.templateName || c.campaignId}</div><div className="text-xs text-gray-500">{when(c.scheduledAt || c.createdAt || null)}</div></Td>
                  <Td><span className={`rounded-full px-2 py-0.5 text-xs font-bold ${tone}`}>{label}</span></Td>
                  <Td>{c.total ?? '—'}</Td><Td>{c.sent ?? '—'}</Td><Td>{c.delivered ?? '—'}</Td><Td>{c.read ?? '—'}</Td><Td>{c.failed ?? '—'}</Td>
                  <Td className="whitespace-nowrap">
                    {['scheduled', 'running', 'paused'].includes(c.status)
                      ? <button type="button" className={ghostButton} onClick={() => act(c, 'stop')}>Durdur</button>
                      : <button type="button" className={ghostButton} onClick={() => act(c, 'delete')}>Sil</button>}
                  </Td>
                </Tr>
              )
            })}
          </TBody>
        </Table>
      )}
    </Card>
  )
}

function AccountForm({ account: saved, onSaved }: { account: Account; onSaved: () => void }) {
  const [account, setAccount] = useState<Account>(saved)
  useEffect(() => { setAccount(saved) }, [saved])
  const initial = (acc: Account) => Object.fromEntries(acc.fields.map((f) => [f.key, f.secret ? '' : acc.values[f.key] || '']))
  const [values, setValues] = useState<Record<string, string>>(() => initial(saved))
  const [busy, setBusy] = useState(false)
  const isMh = account.provider === 'mesajhizmeti'
  const switching = account.provider !== saved.chosen_provider
  const pick = async (provider: Account['provider']) => {
    if (provider === account.provider) return
    try {
      const acc = (await adminGet<Account>('/whatsapp/account', { provider })).data
      setAccount(acc)
      setValues(initial(acc))
      setHealth(null)
    } catch (err) {
      toast.error(apiErrorMessage(err))
    }
  }
  const save = async () => {
    setBusy(true)
    try {
      await adminSend('put', '/whatsapp/account', { provider: account.provider, values })
      toast.ok(switching ? `WhatsApp mesajları artık ${account.providers.find((p) => p.key === account.provider)?.label} üzerinden gidecek` : 'WhatsApp hesabı kaydedildi')
      onSaved()
    } catch (err) {
      toast.error(apiErrorMessage(err, 'Kaydedilemedi'))
    } finally {
      setBusy(false)
    }
  }
  const [health, setHealth] = useState<Health | null>(null)
  const [checking, setChecking] = useState(false)
  const checkHealth = useCallback(() => {
    setChecking(true)
    adminGet<Health>('/whatsapp/account/health').then((r) => setHealth(r.data)).catch((err) => setHealth({ error: apiErrorMessage(err) }))
      .finally(() => setChecking(false))
  }, [])
  useEffect(() => { if (saved.configured) checkHealth() }, [saved.configured, checkHealth])
  const copy = (text: string) => navigator.clipboard.writeText(text).then(() => toast.ok('Kopyalandı'))
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <Card className="space-y-4 p-6">
        <div>
          <h2 className="font-bold text-gray-900">WhatsApp sağlayıcısı</h2>
          <p className="text-xs text-gray-500">Mesajlar seçtiğiniz sağlayıcı üzerinden gider. SMS’ler her durumda SMS sağlayıcınızdan gönderilir.</p>
        </div>
        <div className="grid gap-2 sm:grid-cols-2">
          {account.providers.map((p) => (
            <button key={p.key} type="button" onClick={() => pick(p.key)}
              className={`rounded-xl border-2 p-3 text-left text-sm ${account.provider === p.key ? 'border-emerald-600 bg-emerald-50' : 'border-gray-200 hover:border-gray-300'}`}>
              <div className="font-bold text-gray-900">{p.label}</div>
              <div className="text-xs text-gray-500">{p.key === 'meta' ? 'Meta’nın kendi API’si; butonlu mesaj ve arama dahil' : 'Türk sağlayıcı; TL bakiye, WhatsApp ile giriş kodu, kampanya ve rehber'}</div>
              {saved.chosen_provider === p.key && <div className="mt-1 text-xs font-bold text-emerald-700">Şu an kullanılan</div>}
            </button>
          ))}
        </div>
        {switching && <p className="rounded-lg bg-amber-50 p-2 text-xs text-amber-800">Kaydettiğinizde WhatsApp mesajları bu sağlayıcıya geçer. Diğer sağlayıcının bilgileri silinmez; istediğiniz zaman geri dönebilirsiniz.</p>}
        {account.fields.map((f) => (
          <Label key={f.key} label={f.label + (f.optional ? ' (isteğe bağlı)' : '')} hint={f.secret && account.values[f.key] ? `Kayıtlı (${account.values[f.key]}). Değiştirmek için yenisini yazın.` : undefined}>
            <input className={inputClass} type={f.secret ? 'password' : 'text'} value={values[f.key] ?? ''} autoComplete="off"
              onChange={(e) => setValues({ ...values, [f.key]: e.target.value })} />
          </Label>
        ))}
        <div className="flex flex-wrap gap-2">
          <button type="button" className={primaryButton} disabled={busy} onClick={save}>{busy ? 'Kaydediliyor…' : switching ? 'Kaydet ve bu sağlayıcıya geç' : 'Kaydet'}</button>
          {saved.configured && !switching && <button type="button" className={`${ghostButton} flex items-center gap-1`} disabled={checking} onClick={checkHealth}><RefreshCw className="h-3.5 w-3.5" /> {checking ? 'Kontrol ediliyor…' : 'Bağlantıyı test et'}</button>}
        </div>
        {health && !switching && (
          <div className="space-y-1 rounded-xl border p-3 text-sm">
            <b>{isMh ? 'Hesap durumu' : 'Numara durumu'}</b>
            {health.error && <p className="text-red-700">{health.error}</p>}
            {!health.error && !isMh && (
              <>
                <div>{health.verified_name} · {health.display_phone_number}</div>
                <div>Kalite: <span className={QUALITY[health.quality_rating || 'UNKNOWN']?.[1]}>{QUALITY[health.quality_rating || 'UNKNOWN']?.[0] || health.quality_rating}</span></div>
                <div>Mesaj limiti: {TIER[health.messaging_limit_tier || ''] || health.messaging_limit_tier || '—'}</div>
                {health.name_status && health.name_status !== 'APPROVED' && <div className="text-amber-700">Görünen ad onayı: {health.name_status}</div>}
              </>
            )}
            {isMh && health.balance !== undefined && (
              <>
                <div>Bakiye: <b className={(health.balance ?? 0) <= 0 ? 'text-red-700' : 'text-emerald-700'}>{Number(health.balance).toLocaleString('tr-TR', { maximumFractionDigits: 2 })}</b>{health.group_name ? ` · ${health.group_name}` : ''}</div>
                {health.display_phone_number && <div>{health.verified_name} · {health.display_phone_number} · {health.connected ? <span className="text-emerald-700">Meta bağlantısı var</span> : <span className="text-red-700">Meta bağlantısı yok</span>}</div>}
                {health.connected && health.can_send_templates === false && <div className="text-amber-700">Bu cihaz şablon/kampanya gönderemiyor.</div>}
                {!!health.devices?.length && (
                  <div className="pt-1 text-xs text-gray-500">Gruptaki cihazlar: {health.devices.map((d) => `${d.name || d.phone} (ID ${d.id})`).join(', ')}</div>
                )}
              </>
            )}
          </div>
        )}
      </Card>
      <Card className="space-y-4 p-6 text-sm text-gray-700">
        <h2 className="font-bold text-gray-900">Kurulum</h2>
        {isMh ? (
          <ol className="list-decimal space-y-2 pl-5">
            <li><b>mesajhizmeti.com.tr</b> panelinde WhatsApp cihazınızın (numaranızın) bağlı olduğundan emin olun.</li>
            <li>Cihaz kartındaki <b>API</b> düğmesinden grup anahtarı (<code>mh_grp_…</code>) oluşturun; yalnızca bir kez gösterilir.</li>
            <li>Anahtarı ve cihaz ID’sini (veya cihazın telefon numarasını) buraya girip kaydedin, sonra <b>Bağlantıyı test et</b>’e basın.</li>
            <li>Panelin API penceresindeki <b>Webhook</b> bölümüne aşağıdaki adresi yapıştırın, <b>message</b> ve <b>status</b> olaylarını açın. Panelin verdiği <code>whsec_…</code> anahtarını “Webhook gizli anahtarı” alanına girin.</li>
            <li>Panelden “test” gönderin; ardından telefonunuzdan numaraya yazın, mesaj Gelen Kutusu’na düşmelidir.</li>
            <li>“Otomatik Bildirimler” sekmesinden hazır şablonları onaya gönderin; onaylanınca bildirimler WhatsApp’tan gider, olmazsa SMS gider.</li>
          </ol>
        ) : (
          <ol className="list-decimal space-y-2 pl-5">
            <li><b>developers.facebook.com</b>’da bir Meta uygulaması açıp <b>WhatsApp</b> ürününü ekleyin; kurumun (WhatsApp uygulamasına bağlı olmayan) numarasını tanımlayın.</li>
            <li>Business Manager › Sistem kullanıcıları’ndan <b>whatsapp_business_messaging</b> ve <b>whatsapp_business_management</b> izinli kalıcı bir anahtar üretin.</li>
            <li>Telefon numarası kimliğini, WABA kimliğini ve Uygulama › Ayarlar › Temel’deki <b>App secret</b>’ı buraya girip kaydedin.</li>
            <li>WhatsApp › Yapılandırma’da aşağıdaki Webhook adresini ve doğrulama anahtarını girin; <b>messages</b>, <b>message_template_status_update</b> ve (arama için) <b>calls</b> alanlarına abone olun.</li>
            <li>“Otomatik Bildirimler” sekmesinden hazır şablonları tek tıkla onaya gönderin.</li>
          </ol>
        )}
        {isMh && (
          <p className="rounded-lg bg-sky-50 p-2 text-xs text-sky-800">mesajhizmeti’nde butonlu/listeli mesaj, okundu bilgisi, WhatsApp araması ve şablon silme yoktur: otomatik cevaplardaki butonlar metnin altına seçenek olarak yazılır, Aramalar sekmesi gizlenir.</p>
        )}
        {!account.signed_webhooks && account.configured && <p className="rounded-lg bg-amber-50 p-2 text-xs text-amber-800">{isMh ? 'Webhook gizli anahtarı (whsec_…) girilmedi' : 'App secret girilmedi'}: gelen webhook’ların gerçekten {isMh ? 'mesajhizmeti' : 'Meta'}’den geldiği imzayla doğrulanamıyor.</p>}
        {account.webhook_url ? (
          <div className="space-y-2">
            <Label label={isMh ? 'Webhook adresi' : 'Webhook adresi (Callback URL)'}>
              <div className="flex gap-2"><input readOnly className={inputClass} value={account.webhook_url} /><button type="button" className={ghostButton} onClick={() => copy(account.webhook_url!)}><Copy className="h-4 w-4" /></button></div>
            </Label>
            {!isMh && (
              <Label label="Doğrulama anahtarı (Verify token)">
                <div className="flex gap-2"><input readOnly className={inputClass} value={account.verify_token || ''} /><button type="button" className={ghostButton} onClick={() => copy(account.verify_token || '')}><Copy className="h-4 w-4" /></button></div>
              </Label>
            )}
          </div>
        ) : <p className="text-amber-700">Webhook adresi, bilgileri ilk kaydettiğinizde oluşur.</p>}
      </Card>
    </div>
  )
}
