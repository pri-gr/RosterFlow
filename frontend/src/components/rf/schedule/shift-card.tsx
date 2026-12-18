'use client'

import { AlertTriangle, CircleDashed, Clock, GripVertical, OctagonAlert, Plane, Repeat2, Ban, HeartPulse, CheckCircle2 } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { Brand, Process, Shift, TimeOff } from '@/lib/types'
import type { Conflict } from '@/lib/types'
import { BrandMark, shiftStyle } from '../primitives'

export function ShiftCard({
  shift,
  brand,
  process,
  conflicts,
  selected,
  dimmed,
  onClick,
  onDragStart,
  onDragEnd,
  onHover,
  dragging,
}: {
  shift: Shift
  brand?: Brand
  process?: Process
  conflicts: Conflict[]
  selected?: boolean
  dimmed?: boolean
  dragging?: boolean
  onClick: () => void
  onDragStart: (e: React.DragEvent) => void
  onDragEnd: () => void
  onHover: (rect: DOMRect | null) => void
}) {
  const style = shiftStyle[shift.type]
  const hasError = conflicts.some((c) => c.severity === 'error')
  const hasWarn = !hasError && conflicts.length > 0
  const open = !shift.employeeId
  return (
    <button
      type="button"
      draggable
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      onClick={onClick}
      onMouseEnter={(e) => onHover(e.currentTarget.getBoundingClientRect())}
      onMouseLeave={() => onHover(null)}
      onFocus={(e) => onHover(e.currentTarget.getBoundingClientRect())}
      onBlur={() => onHover(null)}
      aria-label={`${shift.type} shift ${shift.start} to ${shift.end}, ${process?.name ?? ''}${conflicts.length ? `, ${conflicts.length} issue(s)` : ''}`}
      className={cn(
        'group/shift relative flex w-full cursor-grab flex-col gap-1 rounded-md border px-2 py-1.5 text-left transition-all active:cursor-grabbing',
        open ? 'border-dashed border-destructive/40 bg-destructive/5 hover:border-destructive/70' : style.card,
        hasError && 'border-destructive/60 ring-1 ring-destructive/25',
        selected && 'ring-2 ring-primary ring-offset-1',
        dimmed && 'opacity-35',
        dragging && 'scale-[0.97] opacity-40',
      )}
    >
      <div className="flex items-center gap-1.5">
        <span className={cn('size-1.5 shrink-0 rounded-full', style.dot)} aria-hidden="true" />
        <span className="font-mono text-[11px] font-medium text-foreground tabular-nums">
          {shift.start}–{shift.end}
        </span>
        <span className="ml-auto flex items-center gap-0.5">
          {hasError && <OctagonAlert className="size-3 text-destructive" aria-hidden="true" />}
          {hasWarn && <AlertTriangle className="size-3 text-warning" aria-hidden="true" />}
          {shift.status === 'Draft' ? (
            <CircleDashed className="size-3 text-muted-foreground/70" aria-hidden="true" />
          ) : (
            <CheckCircle2 className="size-3 text-success" aria-hidden="true" />
          )}
          <GripVertical className="size-3 text-muted-foreground/0 transition-colors group-hover/shift:text-muted-foreground/60" aria-hidden="true" />
        </span>
      </div>
      <div className="flex min-w-0 items-center gap-1.5">
        {brand && <BrandMark color={brand.color} />}
        <span className="truncate text-[11px] text-muted-foreground">
          <span className="font-medium text-foreground/80">{brand?.code}</span> · {process?.name}
        </span>
      </div>
      {open && <span className="text-[10px] font-semibold tracking-wide text-destructive uppercase">Unfilled</span>}
    </button>
  )
}

const leaveIcon = {
  Annual: Plane,
  Sick: HeartPulse,
  Casual: Clock,
  'Comp-off': Repeat2,
  Unavailable: Ban,
}

export function LeaveCard({
  leave,
  date,
  dimmed,
  dragging,
  onDragStart,
  onDragEnd,
  onClick,
}: {
  leave: TimeOff
  date: string
  dimmed?: boolean
  dragging?: boolean
  onDragStart: (e: React.DragEvent) => void
  onDragEnd: () => void
  onClick: () => void
}) {
  const Icon = leaveIcon[leave.type]
  const pending = leave.status === 'Pending'
  const multi = leave.start !== leave.end
  const pos = !multi ? '' : date === leave.start ? 'Starts' : date === leave.end ? 'Ends' : 'Continues'
  const variant = pending
    ? 'border-dashed border-warning/70 bg-hatch bg-warning/5 text-warning-foreground'
    : leave.type === 'Comp-off'
      ? 'border-teal/30 bg-teal/10 text-teal'
      : leave.type === 'Unavailable'
        ? 'border-border bg-hatch bg-muted text-muted-foreground'
        : 'border-navy/15 bg-navy/[0.06] text-navy'
  const label = leave.type === 'Unavailable' ? 'Unavailable' : leave.type === 'Comp-off' ? 'Comp-off' : `${leave.type} leave`
  return (
    <button
      type="button"
      draggable
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      onClick={onClick}
      aria-label={`${label}, ${leave.status}`}
      className={cn(
        'flex w-full cursor-grab flex-col gap-0.5 rounded-md border px-2 py-1.5 text-left transition-all active:cursor-grabbing hover:brightness-[0.98]',
        variant,
        dimmed && 'opacity-35',
        dragging && 'scale-[0.97] opacity-40',
      )}
    >
      <span className="flex items-center gap-1.5 text-[11px] font-medium">
        <Icon className="size-3" aria-hidden="true" />
        {label}
      </span>
      <span className="flex items-center gap-1 text-[10px] font-semibold tracking-wide uppercase opacity-90">
        {pending ? 'Pending approval' : leave.status}
        {pos && <span className="font-normal normal-case tracking-normal opacity-80">· {pos}</span>}
      </span>
    </button>
  )
}
