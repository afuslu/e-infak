'use client'

import { useEffect } from 'react'

/**
 * Sunucu bileşenlerinden <html>'e geçici sınıf ekler (ör. telefon alt çubuğu açıkken `has-tabbar`).
 * globals.css yüzen düğmeleri bu sınıflara göre birbirinin üstüne binmeyecek şekilde dizer.
 */
export function HtmlFlag({ name }: { name: string }) {
  useEffect(() => {
    const root = document.documentElement
    root.classList.add(name)
    return () => root.classList.remove(name)
  }, [name])
  return null
}
