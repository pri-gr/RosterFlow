'use client'

import { useEffect, useId, useRef, useState } from 'react'
import { ChevronDown, Search, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { ChartColor, LeaveStatus, LeaveType, RosterStatus, ShiftType } from '@/lib/types'

export const chartBg: Record<ChartColor, string> = {
  'chart-1': 'bg-chart-1',
  'chart-2': 'bg-chart-2',
  'chart-3': 'bg-chart-3',
  'chart-4': 'bg-chart-4',
  'chart-5': 'bg-chart-5',
}

export const shiftStyle: Record<ShiftType, { card: string; dot: string; text: string }> = {
  Morning: { card: 'bg-shift-morning/10 border-shift-morning/35 hover:border-shift-morning/70', dot: 'bg-shift-morning', text: 'text-warning-foreground' },
  General: { card: 'bg-shift-general/10 border-shift-general/35 hover:border-shift-general/70', dot: 'bg-shift-general', text: 'text-teal' },
  Evening: { card: 'bg-shift-evening/8 border-shift-evening/30 hover:border-shift-evening/60', dot: 'bg-shift-evening', text: 'text-primary' },
  Night: { card: 'bg-shift-night/10 border-shift-night/30 hover:border-shift-night/60', dot: 'bg-shift-night', text: 'text-shift-night' },
  Custom: { card: 'bg-muted border-border hover:border-muted-foreground/50', dot: 'bg-muted-foreground', text: 'text-muted-foreground' },
}

const avatarTones = [
  'bg-primary/12 text-primary',
  'bg-teal/15 text-teal',
  'bg-warning/18 text-warning-foreground',
  'bg-navy/10 text-navy',
  'bg-success/14 text-success',
]

export function initials(name: string) {
  return name
    .split(' ')
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase()
}

export function Avatar({ name, tone = 0, size = 'md', className }: { name: string; tone?: number; size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl'; className?: string }) {
  const sizes = { xs: 'size-5 text-[9px]', sm: 'size-6 text-[10px]', md: 'size-8 text-xs', lg: 'size-10 text-sm', xl: 'size-16 text-lg' }
  return (
    <span
      aria-hidden="true"
      className={cn('inline-flex shrink-0 items-center justify-center rounded-full font-semibold tracking-tight', avatarTones[tone % avatarTones.length], sizes[size], className)}
    >
      {initials(name)}
    </span>
  )
}

type Tone = 'neutral' | 'primary' | 'teal' | 'success' | 'warning' | 'danger' | 'navy'
const toneClass: Record<Tone, string> = {
  neutral: 'bg-muted text-muted-foreground border-border',
  primary: 'bg-accent text-accent-foreground border-primary/15',
  teal: 'bg-teal/10 text-teal border-teal/20',
  success: 'bg-success/10 text-success border-success/20',
  warning: 'bg-warning/12 text-warning-foreground border-warning/30',
  danger: 'bg-destructive/8 text-destructive border-destructive/20',
  navy: 'bg-navy text-navy-foreground border-navy',
}
const dotClass: Record<Tone, string> = {
  neutral: 'bg-muted-foreground',
  primary: 'bg-primary',
  teal: 'bg-teal',
  success: 'bg-success',
  warning: 'bg-warning',
  danger: 'bg-destructive',
  navy: 'bg-navy-foreground',
}

export function Badge({ tone = 'neutral', dot, children, className }: { tone?: Tone; dot?: boolean; children: React.ReactNode; className?: string }) {
  return (
    <span className={cn('inline-flex h-5 items-center gap-1.5 rounded-md border px-1.5 text-[11px] font-medium whitespace-nowrap', toneClass[tone], className)}>
      {dot && <span className={cn('size-1.5 rounded-full', dotClass[tone])} aria-hidden="true" />}
      {children}
    </span>
  )
}

export function LeaveStatusBadge({ status }: { status: LeaveStatus }) {
  const tone: Tone = status === 'Approved' ? 'success' : status === 'Pending' ? 'warning' : 'danger'
  return (
    <Badge tone={tone} dot>
      {status}
    </Badge>
  )
}

export function RosterStatusBadge({ status }: { status: RosterStatus }) {
  const tone: Tone = status === 'Published' ? 'success' : status === 'Validated' ? 'primary' : 'warning'
  return (
    <Badge tone={tone} dot>
      {status}
    </Badge>
  )
}

export const leaveTypeTone: Record<LeaveType, Tone> = {
  Annual: 'primary',
  Sick: 'danger',
  Casual: 'neutral',
  'Comp-off': 'teal',
  Unavailable: 'neutral',
}

export function BrandMark({ color, className }: { color: ChartColor; className?: string }) {
  return <span aria-hidden="true" className={cn('inline-block size-2 shrink-0 rounded-[3px]', chartBg[color], className)} />
}

export function Card({ className, children, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={cn('rounded-lg border border-border bg-card', className)} {...props}>
      {children}
    </div>
  )
}

export function CardHeader({ title, description, actions, className }: { title: React.ReactNode; description?: React.ReactNode; actions?: React.ReactNode; className?: string }) {
  return (
    <div className={cn('flex items-start justify-between gap-4 border-b border-border px-4 py-3', className)}>
      <div className="flex min-w-0 flex-col gap-0.5">
        <h3 className="text-sm font-semibold text-foreground">{title}</h3>
        {description && <p className="text-xs text-muted-foreground">{description}</p>}
      </div>
      {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
    </div>
  )
}

export function Select({
  label,
  value,
  onChange,
  options,
  className,
  hideLabel = true,
}: {
  label: string
  value: string
  onChange: (v: string) => void
  options: { value: string; label: string }[]
  className?: string
  hideLabel?: boolean
}) {
  const id = useId()
  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      <label htmlFor={id} className={cn('text-xs font-medium text-foreground', hideLabel && 'sr-only')}>
        {label}
      </label>
      <div className="relative">
        <select
          id={id}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="h-8 w-full cursor-pointer appearance-none rounded-md border border-input bg-card pr-7 pl-2.5 text-[13px] text-foreground transition-colors outline-none hover:border-muted-foreground/40 focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/20"
        >
          {options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
        <ChevronDown className="pointer-events-none absolute top-1/2 right-2 size-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
      </div>
    </div>
  )
}

export function TextField({
  label,
  className,
  hint,
  ...props
}: React.InputHTMLAttributes<HTMLInputElement> & { label: string; hint?: string }) {
  const id = useId()
  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      <label htmlFor={id} className="text-xs font-medium text-foreground">
        {label}
      </label>
      <input
        id={id}
        className="h-9 rounded-md border border-input bg-card px-3 text-sm text-foreground outline-none transition-colors placeholder:text-muted-foreground/70 hover:border-muted-foreground/40 focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/20"
        {...props}
      />
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  )
}

export function SearchInput({ value, onChange, placeholder, label, className, onFocus, onBlur }: { value: string; onChange: (v: string) => void; placeholder: string; label: string; className?: string; onFocus?: React.FocusEventHandler<HTMLInputElement>; onBlur?: React.FocusEventHandler<HTMLInputElement> }) {
  return (
    <div className={cn('relative', className)}>
      <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
      <input
        type="search"
        aria-label={label}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onFocus={onFocus}
        onBlur={onBlur}
        placeholder={placeholder}
        className="h-8 w-full rounded-md border border-input bg-card pr-2.5 pl-8 text-[13px] text-foreground outline-none transition-colors placeholder:text-muted-foreground/70 hover:border-muted-foreground/40 focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/20"
      />
    </div>
  )
}

export function Tabs<T extends string>({ tabs, value, onChange, className }: { tabs: { value: T; label: string; count?: number }[]; value: T; onChange: (v: T) => void; className?: string }) {
  return (
    <div role="tablist" className={cn('inline-flex items-center gap-0.5 rounded-md border border-border bg-muted p-0.5', className)}>
      {tabs.map((t) => (
        <button
          key={t.value}
          role="tab"
          type="button"
          aria-selected={value === t.value}
          onClick={() => onChange(t.value)}
          className={cn(
            'inline-flex h-7 items-center gap-1.5 rounded-[5px] px-2.5 text-[13px] font-medium transition-colors',
            value === t.value ? 'bg-card text-foreground shadow-xs' : 'text-muted-foreground hover:text-foreground',
          )}
        >
          {t.label}
          {t.count !== undefined && (
            <span className={cn('rounded px-1 font-mono text-[10px]', value === t.value ? 'bg-accent text-accent-foreground' : 'bg-border/70 text-muted-foreground')}>{t.count}</span>
          )}
        </button>
      ))}
    </div>
  )
}

export function UnderlineTabs<T extends string>({ tabs, value, onChange }: { tabs: { value: T; label: string; count?: number }[]; value: T; onChange: (v: T) => void }) {
  return (
    <div role="tablist" className="flex items-center gap-5 border-b border-border">
      {tabs.map((t) => (
        <button
          key={t.value}
          role="tab"
          type="button"
          aria-selected={value === t.value}
          onClick={() => onChange(t.value)}
          className={cn(
            '-mb-px inline-flex h-9 items-center gap-1.5 border-b-2 text-[13px] font-medium transition-colors',
            value === t.value ? 'border-primary text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground',
          )}
        >
          {t.label}
          {t.count !== undefined && <span className="rounded bg-muted px-1 font-mono text-[10px] text-muted-foreground">{t.count}</span>}
        </button>
      ))}
    </div>
  )
}

function useEscape(open: boolean, onClose: () => void) {
  useEffect(() => {
    if (!open) return
    const handler = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [open, onClose])
}

export function Modal({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  size = 'md',
  icon,
}: {
  open: boolean
  onClose: () => void
  title: string
  description?: React.ReactNode
  children?: React.ReactNode
  footer?: React.ReactNode
  size?: 'sm' | 'md' | 'lg'
  icon?: React.ReactNode
}) {
  useEscape(open, onClose)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (open) ref.current?.focus()
  }, [open])
  if (!open) return null
  const widths = { sm: 'max-w-md', md: 'max-w-lg', lg: 'max-w-2xl' }
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-navy/40 backdrop-blur-[2px] animate-in fade-in-0" onClick={onClose} aria-hidden="true" />
      <div
        ref={ref}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={cn('relative flex max-h-[90vh] w-full flex-col rounded-xl border border-border bg-card shadow-2xl shadow-navy/20 outline-none animate-in fade-in-0 zoom-in-95', widths[size])}
      >
        <div className="flex items-start gap-3 px-5 pt-5 pb-4">
          {icon}
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <h2 className="text-base font-semibold text-foreground text-balance">{title}</h2>
            {description && <div className="text-sm leading-relaxed text-muted-foreground">{description}</div>}
          </div>
          <button type="button" onClick={onClose} className="rounded-md p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground" aria-label="Close dialog">
            <X className="size-4" />
          </button>
        </div>
        {children && <div className="min-h-0 overflow-y-auto px-5 pb-5 scrollbar-thin">{children}</div>}
        {footer && <div className="flex items-center justify-end gap-2 rounded-b-xl border-t border-border bg-subtle px-5 py-3">{footer}</div>}
      </div>
    </div>
  )
}

export function SidePanel({
  open,
  onClose,
  title,
  subtitle,
  children,
  footer,
  width = 'w-[440px]',
}: {
  open: boolean
  onClose: () => void
  title: React.ReactNode
  subtitle?: React.ReactNode
  children: React.ReactNode
  footer?: React.ReactNode
  width?: string
}) {
  useEscape(open, onClose)
  if (!open) return null
  return (
    <div className="fixed inset-0 z-40">
      <div className="absolute inset-0 bg-navy/15 animate-in fade-in-0" onClick={onClose} aria-hidden="true" />
      <aside
        role="dialog"
        aria-modal="true"
        className={cn('absolute top-0 right-0 flex h-full max-w-full flex-col border-l border-border bg-card shadow-2xl shadow-navy/15 animate-in slide-in-from-right-8 fade-in-0 duration-200', width)}
      >
        <div className="flex items-start justify-between gap-3 border-b border-border px-5 py-4">
          <div className="flex min-w-0 flex-col gap-1">
            <h2 className="text-base font-semibold text-foreground">{title}</h2>
            {subtitle && <div className="text-xs text-muted-foreground">{subtitle}</div>}
          </div>
          <button type="button" onClick={onClose} className="rounded-md p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground" aria-label="Close panel">
            <X className="size-4" />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto scrollbar-thin">{children}</div>
        {footer && <div className="flex items-center justify-end gap-2 border-t border-border bg-subtle px-5 py-3">{footer}</div>}
      </aside>
    </div>
  )
}

export function Popover({
  trigger,
  children,
  align = 'right',
  className,
}: {
  trigger: (props: { open: boolean; toggle: () => void }) => React.ReactNode
  children: (close: () => void) => React.ReactNode
  align?: 'left' | 'right'
  className?: string
}) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEscape(open, () => setOpen(false))
  useEffect(() => {
    if (!open) return
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [open])
  return (
    <div ref={ref} className="relative">
      {trigger({ open, toggle: () => setOpen((o) => !o) })}
      {open && (
        <div
          className={cn(
            'absolute top-full z-50 mt-1.5 rounded-lg border border-border bg-popover shadow-xl shadow-navy/10 animate-in fade-in-0 zoom-in-95 slide-in-from-top-1',
            align === 'right' ? 'right-0' : 'left-0',
            className,
          )}
        >
          {children(() => setOpen(false))}
        </div>
      )}
    </div>
  )
}

export function MenuItem({ icon, children, onClick, danger }: { icon?: React.ReactNode; children: React.ReactNode; onClick?: () => void; danger?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[13px] transition-colors hover:bg-muted [&_svg]:size-4 [&_svg]:text-muted-foreground',
        danger ? 'text-destructive [&_svg]:text-destructive' : 'text-foreground',
      )}
    >
      {icon}
      {children}
    </button>
  )
}

export function CoverageBar({ pct, className, size = 'md' }: { pct: number; className?: string; size?: 'sm' | 'md' }) {
  const color = pct >= 95 ? 'bg-success' : pct >= 80 ? 'bg-warning' : 'bg-destructive'
  return (
    <div
      role="progressbar"
      aria-valuenow={pct}
      aria-valuemin={0}
      aria-valuemax={100}
      className={cn('w-full overflow-hidden rounded-full bg-muted', size === 'sm' ? 'h-1' : 'h-1.5', className)}
    >
      <div className={cn('h-full rounded-full transition-all duration-500', color)} style={{ width: `${pct}%` }} />
    </div>
  )
}

export function coverageTone(pct: number) {
  return pct >= 95 ? 'text-success' : pct >= 80 ? 'text-warning-foreground' : 'text-destructive'
}

export function Switch({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={cn('relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors', checked ? 'bg-primary' : 'bg-input')}
    >
      <span className={cn('inline-block size-4 rounded-full bg-card shadow-sm transition-transform', checked ? 'translate-x-4.5' : 'translate-x-0.5')} />
    </button>
  )
}

export function Stat({ label, value, sub, className }: { label: string; value: React.ReactNode; sub?: React.ReactNode; className?: string }) {
  return (
    <div className={cn('flex flex-col gap-1', className)}>
      <span className="text-xs text-muted-foreground">{label}</span>
      <span className="text-lg font-semibold tracking-tight text-foreground tabular-nums">{value}</span>
      {sub && <span className="text-xs text-muted-foreground">{sub}</span>}
    </div>
  )
}

export function PageHeader({ title, description, actions, children }: { title: string; description?: string; actions?: React.ReactNode; children?: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-4 border-b border-border bg-card px-6 py-4">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h1 className="text-xl font-semibold tracking-tight text-foreground text-balance">{title}</h1>
          {description && <p className="text-sm text-muted-foreground text-pretty">{description}</p>}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
      {children}
    </div>
  )
}

export function EmptyState({ icon, title, description }: { icon: React.ReactNode; title: string; description: string }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 px-6 py-12 text-center">
      <div className="flex size-10 items-center justify-center rounded-lg border border-border bg-muted text-muted-foreground [&_svg]:size-5">{icon}</div>
      <p className="text-sm font-medium text-foreground">{title}</p>
      <p className="max-w-xs text-xs leading-relaxed text-muted-foreground">{description}</p>
    </div>
  )
}
