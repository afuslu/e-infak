'use client'

import { useEffect, useRef, useState, type ReactNode } from 'react'

/**
 * Üst menü açılır öğesi: masaüstünde hover/focus ile, dokunmatik ekranda `data-dd-toggle`
 * işaretli düğmeye dokununca açılır (iOS Safari düğmeye dokununca odak vermez, hover da yoktur).
 */
export function TapDropdown({ className, children }: { className: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)

  useEffect(() => {
    if (!open) return
    const close = (event: PointerEvent) => {
      if (!ref.current?.contains(event.target as Node)) setOpen(false)
    }
    document.addEventListener('pointerdown', close)
    return () => document.removeEventListener('pointerdown', close)
  }, [open])

  return (
    <div
      ref={ref}
      className={className}
      data-open={open ? 'true' : undefined}
      onClick={(event) => {
        const target = event.target as HTMLElement
        if (target.closest('[data-dd-toggle]')) {
          event.preventDefault()
          setOpen((v) => !v)
        } else if (target.closest('a')) {
          setOpen(false)
        }
      }}
    >
      {children}
    </div>
  )
}
