'use client'

import { useId } from 'react'

export function TextArea({ label, value, onChange, rows = 2, placeholder }: { label: string; value: string; onChange: (v: string) => void; rows?: number; placeholder?: string }) {
  const id = useId()
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-xs font-medium text-foreground">{label}</label>
      <textarea id={id} rows={rows} maxLength={500} value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} className="rounded-md border border-input bg-card px-3 py-2 text-sm text-foreground outline-none placeholder:text-muted-foreground/70 focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/20" />
    </div>
  )
}

export function FormError({ message }: { message: string }) {
  if (!message) return null
  return <p role="alert" className="rounded-md border border-destructive/25 bg-destructive/5 px-3 py-2 text-[13px] text-destructive">{message}</p>
}

export const th = 'px-4 py-2 font-medium'
export const headRow = 'border-b border-border bg-subtle text-left text-[11px] tracking-wide text-muted-foreground uppercase'
