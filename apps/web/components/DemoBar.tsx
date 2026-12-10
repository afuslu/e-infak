'use client'

import Link from 'next/link'
import { useEffect, useState } from 'react'
import axios from 'axios'
import { ShieldCheck } from 'lucide-react'
import { adminApiBase } from '../lib/admin-access'

interface DemoInfo {
  demo_mode: boolean
  kurum_adi?: string
  reset_saati?: string
}

const CACHE_KEY = 'einfak_demo_info_v1'

export function DemoBar() {
  const [info, setInfo] = useState<DemoInfo | null>(null)

  useEffect(() => {
    try {
      const cached = sessionStorage.getItem(CACHE_KEY)
      if (cached) {
        setInfo(JSON.parse(cached) as DemoInfo)
        return
      }
    } catch {
      // ignore storage errors
    }

    let active = true
    axios
      .get<DemoInfo>(`${adminApiBase()}/api/v1/public/demo-info`)
      .then((res) => {
        if (!active) return
        const data: DemoInfo = res.data?.demo_mode ? res.data : { demo_mode: false }
        setInfo(data)
        try {
          sessionStorage.setItem(CACHE_KEY, JSON.stringify(data))
        } catch {
          // ignore
        }
      })
      .catch(() => {
        if (active) setInfo({ demo_mode: false })
      })
    return () => {
      active = false
    }
  }, [])

  if (!info?.demo_mode) return null

  return (
    <div
      role="status"
      className="w-full border-b border-amber-300/80 bg-gradient-to-r from-amber-50 via-amber-100/80 to-emerald-50 px-3 py-1.5 text-xs text-amber-950"
    >
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1 rounded-md bg-amber-600 px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-white">
            <ShieldCheck className="h-3 w-3" /> DEMO
          </span>
          <span className="font-bold">{info.kurum_adi || 'Anadolu İlim ve Kültür Vakfı'}</span>
          <span className="hidden text-amber-900/80 sm:inline">
            · Gerçek kart çekilmez · Her gece {info.reset_saati || '04:00'}&apos;te sıfırlanır
          </span>
        </div>
        <div className="flex items-center gap-2">
          <Link
            href="/"
            className="rounded-lg border border-amber-300 bg-white/90 px-2.5 py-1 text-[11px] font-bold text-gray-800 transition hover:border-emerald-500 hover:bg-emerald-50"
          >
            Bağış Sitesi
          </Link>
          <Link
            href="/giris"
            className="rounded-lg bg-emerald-700 px-2.5 py-1 text-[11px] font-bold text-white transition hover:bg-emerald-800"
          >
            Yönetim Paneli (Tek Tıkla Gir)
          </Link>
        </div>
      </div>
    </div>
  )
}
