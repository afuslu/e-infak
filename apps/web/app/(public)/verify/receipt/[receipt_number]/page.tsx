'use client'

import { errorMessage } from '../../../../../lib/api-error'
import { useState, useEffect } from 'react'
import { useParams, useSearchParams } from 'next/navigation'
import axios from 'axios'
import Link from 'next/link'
import { Card, Button } from '@e-infak/ui'

/** Bağışçıya ham değer ("credit_card") yerine Türkçe ödeme tipi gösterilir. */
const PAYMENT_METHOD_LABELS: Record<string, string> = {
  credit_card: 'Kredi / Banka Kartı',
  card: 'Kredi / Banka Kartı',
  bank_transfer: 'Havale / EFT',
  cash: 'Nakit',
  pos: 'POS',
  sms: 'SMS Bağışı',
  mail_order: 'Mail Order',
  check: 'Çek',
}

interface ReceiptData {
  status: string
  receipt_number: string
  donor_name: string | null
  code_verified?: boolean
  currency?: string
  amount_lira: number
  created_at: string
  payment_method: string
}

export default function PublicVerifyReceiptPage() {
  const params = useParams()
  const receiptNumber = params.receipt_number as string
  const code = (useSearchParams().get('k') || '').trim()
  const codeQuery = code ? `?k=${encodeURIComponent(code)}` : ''
  
  const [data, setData] = useState<ReceiptData | null>(null)
  const [loading, setLoading] = useState(false)
  const [errorMsg, setErrorMsg] = useState('')

  const API_BASE = (typeof window !== 'undefined' ? window.location.origin : '') || process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8020'

  useEffect(() => {
    if (!receiptNumber) return
    
    const verifyReceipt = async () => {
      setLoading(true)
      setErrorMsg('')
      try {
        const res = await axios.get(`${API_BASE}/api/v1/public/receipts/${encodeURIComponent(receiptNumber)}${codeQuery}`)
        setData(res.data)
      } catch (err: any) {
        console.error(err)
        setErrorMsg(errorMessage(err, 'Makbuz doğrulanamadı. Geçersiz veya hatalı numara.'))
      } finally {
        setLoading(false)
      }
    }
    
    verifyReceipt()
  }, [receiptNumber, API_BASE, codeQuery])

  return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
      <div className="w-full max-w-lg space-y-6">
        
        {/* Verification Card */}
        <Card className="p-8 border border-gray-200 shadow-xl space-y-6 bg-white rounded-3xl relative overflow-hidden">
          {/* Decorative Security Ribbons */}
          <div className="absolute top-0 right-0 h-16 w-16 bg-[#1B5E20] rotate-45 translate-x-8 -translate-y-8" />
          
          <div className="text-center space-y-2">
            <h1 className="text-2xl font-black tracking-tight text-gray-900">E-İnfak Makbuz Doğrulama</h1>
            <p className="text-xs text-gray-400 font-bold uppercase tracking-widest">Makbuz Doğrulama</p>
          </div>

          {loading ? (
            <div className="py-12 text-center space-y-3">
              <div className="mx-auto h-10 w-10 animate-spin rounded-full border-4 border-emerald-200 border-t-[#1B5E20]" />
              <p className="text-xs text-gray-400 font-bold">Makbuz Sorgulanıyor...</p>
            </div>
          ) : errorMsg ? (
            <div className="py-8 text-center space-y-4">
              <div className="mx-auto h-16 w-16 bg-red-50 text-red-600 rounded-full flex items-center justify-center text-3xl font-black">
                ⚠️
              </div>
              <div className="space-y-1">
                <h3 className="font-bold text-red-600 text-sm">Geçersiz Makbuz Numarası</h3>
                <p className="text-xs text-gray-500 max-w-xs mx-auto leading-relaxed">{errorMsg}</p>
              </div>
            </div>
          ) : data ? (
            <div className="space-y-6 animate-fade-in">
              {/* Checkmark Status */}
              {data.status === 'valid' ? (
                <div className="text-center space-y-2 py-2">
                  <div className="mx-auto h-16 w-16 bg-emerald-50 text-emerald-600 rounded-full flex items-center justify-center text-3xl font-bold">
                    ✓
                  </div>
                  <h3 className="text-emerald-800 font-bold text-sm uppercase tracking-wide">✓ Kayıtlarda Doğrulandı</h3>
                </div>
              ) : (
                <div className="text-center space-y-2 py-2">
                  <div className="mx-auto h-16 w-16 bg-amber-50 text-amber-600 rounded-full flex items-center justify-center text-3xl font-bold">
                    !
                  </div>
                  <h3 className="text-amber-800 font-bold text-sm uppercase tracking-wide">
                    {data.status === 'cancelled' ? 'Bu makbuz iptal edilmiştir' : 'Bu bağış iade edilmiştir'}
                  </h3>
                  <p className="text-xs text-gray-500">Makbuz kurum kayıtlarında mevcuttur ancak artık geçerli değildir.</p>
                </div>
              )}

              {/* Data Table */}
              <div className="p-4 bg-slate-50 rounded-2xl border border-slate-100 space-y-3 text-xs leading-relaxed text-gray-600">
                <div className="flex justify-between items-center border-b pb-2">
                  <span className="font-bold text-gray-400 uppercase text-[10px]">Makbuz No</span>
                  <span className="font-mono font-bold text-gray-900">{data.receipt_number}</span>
                </div>
                <div className="flex justify-between items-center border-b pb-2">
                  <span className="font-bold text-gray-400 uppercase text-[10px]">Bağışçı</span>
                  <span className="font-bold text-gray-900">{data.donor_name ?? 'Doğrulama koduyla görünür'}</span>
                </div>
                <div className="flex justify-between items-center border-b pb-2">
                  <span className="font-bold text-gray-400 uppercase text-[10px]">Bağış Tarihi</span>
                  <span className="font-bold text-gray-900">{new Date(data.created_at).toLocaleDateString('tr-TR', { timeZone: 'Europe/Istanbul' })}</span>
                </div>
                <div className="flex justify-between items-center border-b pb-2">
                  <span className="font-bold text-gray-400 uppercase text-[10px]">Ödeme Tipi</span>
                  <span className="font-bold text-gray-900">{PAYMENT_METHOD_LABELS[String(data.payment_method || '').toLowerCase()] || data.payment_method || '—'}</span>
                </div>
                <div className="flex justify-between items-center pt-1">
                  <span className="font-bold text-gray-400 uppercase text-[10px]">Bağış Tutarı</span>
                  <span className="font-black text-emerald-700 text-lg">{data.amount_lira.toLocaleString('tr-TR', { style: 'currency', currency: data.currency || 'TRY' })}</span>
                </div>
              </div>

              {!data.code_verified && (
                <p className="rounded-xl bg-amber-50 px-3 py-2 text-xs leading-5 text-amber-800">
                  Makbuz kayıtlarda bulundu. Bağışçı adını görmek ve PDF indirmek için makbuzdaki karekodu okutun
                  ya da doğrulama sayfasına makbuzdaki doğrulama kodunu da girin.
                </p>
              )}
              {data.code_verified && (
              <a
                href={`${API_BASE}/api/v1/public/receipts/${encodeURIComponent(receiptNumber)}/pdf${codeQuery}`}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center justify-center gap-2 w-full rounded-xl bg-[#1B5E20] hover:bg-[#154a19] text-white text-sm font-bold py-3 transition-colors"
              >
                <span>⬇</span> Makbuzu PDF İndir
              </a>
              )}

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="flex items-center justify-center gap-1.5 rounded-xl border border-gray-200 bg-white hover:bg-gray-50 text-gray-700 text-xs font-bold py-2.5 transition-colors"
                >
                  <span>🖨️</span> Yazdır
                </button>
                <a
                  href={`https://wa.me/?text=${encodeURIComponent(`Bağış Makbuzu Doğrulama (#${data.receipt_number} - ${data.amount_lira.toLocaleString('tr-TR')} ₺): ${typeof window !== 'undefined' ? window.location.href : ''}`)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center justify-center gap-1.5 rounded-xl border border-green-200 bg-green-50 hover:bg-green-100 text-green-800 text-xs font-bold py-2.5 transition-colors"
                >
                  WhatsApp&apos;ta Paylaş
                </a>
              </div>

              {/* Legal Note */}
              <p className="text-[10px] text-gray-400 text-center leading-relaxed italic">
                * Bu belge, dernek muhasebe sistemindeki resmi kayıtlar esas alınarak dijital olarak imzalanmış ve doğrulanmıştır.
              </p>
            </div>
          ) : null}

          <div className="pt-2 flex justify-center">
            <Link href="/" className="w-full">
              <Button variant="outline" className="w-full border-gray-300 text-gray-600 hover:bg-gray-50 text-xs py-2.5">
                Ana Sayfaya Dön
              </Button>
            </Link>
          </div>
        </Card>
      </div>
    </div>
  )
}
