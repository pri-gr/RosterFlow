'use client'

import { useEffect, useState } from 'react'
import { AlertTriangle, Inbox, OctagonAlert, Plus } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { Conflict, Employee, Shift, TimeOff } from '@/lib/types'
import { TODAY, label } from '@/lib/date'
import { useLookups, useStore } from '@/lib/store'
import { shiftHours } from '@/lib/roster'
import { Avatar, BrandMark, coverageTone } from '../primitives'
import { LeaveCard, ShiftCard } from './shift-card'

export type DragPayload = { kind: 'shift'; id: string } | { kind: 'leave'; id: string; grabDate: string; employeeId: string }

interface Props {
  days: string[]
  rows: Employee[]
  shifts: Shift[]
  leaves: TimeOff[]
  conflicts: Map<string, Conflict[]>
  coverage: Record<string, { required: number; assigned: number; open: number; pct: number }>
  selectedShiftId: string | null
  selectedEmployeeId: string | null
  focusConflicts: boolean
  onSelectShift: (id: string) => void
  onSelectLeave: (id: string) => void
  onDrop: (payload: DragPayload, employeeId: string | null, date: string) => void
  onAdd: (employeeId: string | null, date: string) => void
}

const COLS = '236px repeat(7, minmax(128px, 1fr))'

export function ScheduleGrid(props: Props) {
  const { days, rows, shifts, leaves, conflicts, coverage, selectedShiftId, selectedEmployeeId, focusConflicts } = props
  const { brand, process } = useLookups()
  const { employeeName } = useStore()
  const [drag, setDrag] = useState<DragPayload | null>(null)
  const [over, setOver] = useState<string | null>(null)
  const [hover, setHover] = useState<{ shift: Shift; rect: DOMRect } | null>(null)

  useEffect(() => {
    if (!selectedEmployeeId) return
    const target = Array.from(document.querySelectorAll<HTMLElement>('[data-employee-row]'))
      .find((element) => element.dataset.employeeRow === selectedEmployeeId)
    target?.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' })
  }, [selectedEmployeeId, rows])

  const openShifts = shifts.filter((s) => !s.employeeId)
  const pods = Array.from(new Set(rows.map((r) => r.pod)))

  const startDrag = (payload: DragPayload) => (e: React.DragEvent) => {
    e.dataTransfer.effectAllowed = 'move'
    e.dataTransfer.setData('text/plain', JSON.stringify(payload))
    setHover(null)
    setTimeout(() => setDrag(payload), 0)
  }
  const endDrag = () => {
    setDrag(null)
    setOver(null)
  }

  const dropAllowed = (employeeId: string | null) => {
    if (!drag) return true
    if (drag.kind === 'leave') return drag.employeeId === employeeId
    return true
  }

  const cellProps = (employeeId: string | null, date: string) => {
    const key = `${employeeId ?? 'open'}:${date}`
    const allowed = dropAllowed(employeeId)
    const highlighted = employeeId !== null && employeeId === selectedEmployeeId
    return {
      onDragOver: (e: React.DragEvent) => {
        if (!allowed) return
        e.preventDefault()
        e.dataTransfer.dropEffect = 'move'
        if (over !== key) setOver(key)
      },
      onDragLeave: () => over === key && setOver(null),
      onDrop: (e: React.DragEvent) => {
        e.preventDefault()
        const raw = e.dataTransfer.getData('text/plain')
        endDrag()
        if (!raw) return
        props.onDrop(JSON.parse(raw) as DragPayload, employeeId, date)
      },
      className: cn(
        'group/cell relative flex min-h-[76px] flex-col gap-1 border-r border-b border-border p-1.5 transition-colors',
        date === TODAY && 'bg-accent/35',
        highlighted && 'bg-teal/10 shadow-[inset_0_0_0_1px_rgba(13,148,136,0.3)]',
        drag && !allowed && 'bg-muted/60',
        over === key && 'bg-primary/8 outline-2 -outline-offset-2 outline-dashed outline-primary/50',
      ),
    }
  }

  const renderCell = (employeeId: string | null, date: string) => {
    const cellShifts = shifts.filter((s) => s.employeeId === employeeId && s.date === date)
    const cellLeaves = employeeId ? leaves.filter((l) => l.employeeId === employeeId && l.status !== 'Rejected' && date >= l.start && date <= l.end) : []
    return (
      <div key={date} {...cellProps(employeeId, date)}>
        {cellLeaves.map((l) => (
          <LeaveCard
            key={l.id}
            leave={l}
            date={date}
            dimmed={focusConflicts && !cellShifts.length}
            dragging={drag?.kind === 'leave' && drag.id === l.id}
            onDragStart={startDrag({ kind: 'leave', id: l.id, grabDate: date, employeeId: l.employeeId })}
            onDragEnd={endDrag}
            onClick={() => props.onSelectLeave(l.id)}
          />
        ))}
        {cellShifts.map((s) => {
          const c = conflicts.get(s.id) ?? []
          return (
            <ShiftCard
              key={s.id}
              shift={s}
              brand={brand(s.brandId)}
              process={process(s.processId)}
              conflicts={c}
              selected={selectedShiftId === s.id}
              dimmed={focusConflicts && c.length === 0 && !!s.employeeId}
              dragging={drag?.kind === 'shift' && drag.id === s.id}
              onClick={() => props.onSelectShift(s.id)}
              onDragStart={startDrag({ kind: 'shift', id: s.id })}
              onDragEnd={endDrag}
              onHover={(rect) => setHover(rect ? { shift: s, rect } : null)}
            />
          )
        })}
        {!drag && (
          <button
            type="button"
            onClick={() => props.onAdd(employeeId, date)}
            aria-label={`Add shift on ${label(date, { weekday: 'long', month: 'short', day: 'numeric' })}`}
            className={cn(
              'flex items-center justify-center rounded-md border border-dashed border-transparent text-muted-foreground/0 transition-all hover:border-border hover:bg-card hover:text-muted-foreground focus-visible:text-muted-foreground group-hover/cell:text-muted-foreground/60',
              cellShifts.length + cellLeaves.length === 0 ? 'min-h-[60px] flex-1' : 'h-5',
            )}
          >
            <Plus className="size-3.5" aria-hidden="true" />
          </button>
        )}
      </div>
    )
  }

  return (
    <div className="relative min-h-0 flex-1 overflow-auto scrollbar-thin">
      <div className="grid min-w-max" style={{ gridTemplateColumns: COLS }}>
        {/* header */}
        <div className="sticky top-0 left-0 z-30 flex items-end border-r border-b border-border bg-card px-4 pb-2">
          <span className="text-[11px] font-medium tracking-wide text-muted-foreground uppercase">Team · {rows.length}</span>
        </div>
        {days.map((d) => {
          const cov = coverage[d]
          const isToday = d === TODAY
          return (
            <div key={d} className={cn('sticky top-0 z-20 flex flex-col gap-1.5 border-r border-b border-border bg-card px-2.5 pt-2.5 pb-2', isToday && 'bg-accent')}>
              <div className="flex items-center justify-between">
                <span className="flex items-baseline gap-1.5">
                  <span className={cn('text-xs font-medium', isToday ? 'text-accent-foreground' : 'text-muted-foreground')}>{label(d, { weekday: 'short' })}</span>
                  <span className={cn('text-sm font-semibold tabular-nums', isToday ? 'text-accent-foreground' : 'text-foreground')}>{label(d, { day: 'numeric' })}</span>
                </span>
                {isToday && <span className="rounded bg-primary px-1.5 py-px text-[10px] font-semibold text-primary-foreground">Today</span>}
              </div>
              <div className="flex items-center gap-1.5">
                <div className="flex h-1 flex-1 gap-px overflow-hidden rounded-full" aria-hidden="true">
                  <div className={cn('h-full rounded-full', cov.pct >= 95 ? 'bg-success' : cov.pct >= 80 ? 'bg-warning' : 'bg-destructive')} style={{ width: `${cov.pct}%` }} />
                  <div className="h-full flex-1 rounded-full bg-border" />
                </div>
                <span className={cn('font-mono text-[10px] font-medium tabular-nums', coverageTone(cov.pct))}>
                  {cov.assigned}/{cov.required}
                </span>
              </div>
            </div>
          )
        })}

        {/* open shifts row */}
        <div className="sticky left-0 z-10 flex items-center gap-2.5 border-r border-b border-border bg-destructive/[0.03] px-4 py-2 backdrop-blur-sm">
          <span className="flex size-8 items-center justify-center rounded-full border border-dashed border-destructive/40 text-destructive">
            <Inbox className="size-3.5" aria-hidden="true" />
          </span>
          <div className="flex min-w-0 flex-col">
            <span className="text-[13px] font-medium text-foreground">Open shifts</span>
            <span className="text-[11px] text-muted-foreground">{openShifts.length ? `${openShifts.length} unfilled · drag to assign` : 'All shifts covered'}</span>
          </div>
        </div>
        {days.map((d) => (
          <div key={d} className="contents">
            {renderCell(null, d)}
          </div>
        ))}

        {pods.map((pod) => (
          <div key={pod} className="contents">
            <div className="sticky left-0 z-10 col-span-1 flex items-center gap-2 border-b border-border bg-subtle px-4 py-1.5">
              <span className="text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">{pod}</span>
              <span className="font-mono text-[10px] text-muted-foreground/70">{rows.filter((r) => r.pod === pod).length}</span>
            </div>
            <div className="col-span-7 border-b border-border bg-subtle" />
            {rows
              .filter((r) => r.pod === pod)
              .map((e) => {
                const hours = shifts.filter((s) => s.employeeId === e.id).reduce((a, s) => a + shiftHours(s), 0)
                const over = hours > e.contractHours
                const empConflicts = shifts.filter((s) => s.employeeId === e.id).some((s) => (conflicts.get(s.id) ?? []).some((c) => c.severity === 'error'))
                return (
                  <div key={e.id} className="contents">
                    <div data-employee-row={e.id} className={cn('sticky left-0 z-10 flex scroll-mt-16 items-center gap-2.5 border-r border-b border-border bg-card px-4 py-2', selectedEmployeeId === e.id && 'bg-teal/10 shadow-[inset_0_0_0_1px_rgba(13,148,136,0.3)]')}>
                      <Avatar name={e.name} tone={e.tone} />
                      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                        <span className="flex items-center gap-1.5">
                          <span className="truncate text-[13px] font-medium text-foreground">{e.name}</span>
                          {empConflicts && <OctagonAlert className="size-3 shrink-0 text-destructive" aria-label="Has conflicts" />}
                        </span>
                        <span className="truncate text-[11px] text-muted-foreground">{e.designation}</span>
                        <div className="flex items-center gap-1.5">
                          <div className="h-0.5 w-12 overflow-hidden rounded-full bg-border" aria-hidden="true">
                            <div className={cn('h-full', over ? 'bg-destructive' : 'bg-primary/60')} style={{ width: `${Math.min(100, (hours / e.contractHours) * 100)}%` }} />
                          </div>
                          <span className={cn('font-mono text-[10px] tabular-nums', over ? 'text-destructive' : 'text-muted-foreground')}>
                            {hours.toFixed(0)}/{e.contractHours}h
                          </span>
                        </div>
                      </div>
                    </div>
                    {days.map((d) => renderCell(e.id, d))}
                  </div>
                )
              })}
          </div>
        ))}
      </div>

      {rows.length === 0 && (
        <div className="flex flex-col items-center gap-1 py-16 text-center">
          <p className="text-sm font-medium text-foreground">No team members match these filters</p>
          <p className="text-xs text-muted-foreground">Try clearing the brand, process or pod filter.</p>
        </div>
      )}

      {hover && !drag && <HoverCard shift={hover.shift} rect={hover.rect} conflicts={conflicts.get(hover.shift.id) ?? []} name={employeeName(hover.shift.employeeId)} />}
    </div>
  )
}

function HoverCard({ shift, rect, conflicts, name }: { shift: Shift; rect: DOMRect; conflicts: Conflict[]; name: string }) {
  const { brand, process } = useLookups()
  const b = brand(shift.brandId)
  const p = process(shift.processId)
  const left = Math.min(rect.left, (typeof window !== 'undefined' ? window.innerWidth : 1600) - 290)
  const below = rect.bottom + 230 < (typeof window !== 'undefined' ? window.innerHeight : 900)
  return (
    <div
      role="tooltip"
      className="pointer-events-none fixed z-50 w-[272px] rounded-lg border border-border bg-popover p-3 shadow-xl shadow-navy/15 animate-in fade-in-0 zoom-in-95"
      style={below ? { left, top: rect.bottom + 6 } : { left, bottom: window.innerHeight - rect.top + 6 }}
    >
      <div className="flex items-center justify-between">
        <span className="text-[13px] font-semibold text-foreground">{shift.type} shift</span>
        <span className="font-mono text-[11px] text-muted-foreground">{shiftHours(shift)}h paid</span>
      </div>
      <p className="mt-0.5 text-xs text-muted-foreground">
        {name} · {label(shift.date, { weekday: 'short', month: 'short', day: 'numeric' })} · {shift.start}–{shift.end}
      </p>
      <div className="mt-2.5 flex items-center gap-1.5 text-xs text-foreground">
        {b && <BrandMark color={b.color} />}
        {b?.name} <span className="text-muted-foreground">/</span> {p?.name}
      </div>
      <p className="mt-1 text-[11px] text-muted-foreground">Status: {shift.status}{shift.note ? ` · ${shift.note}` : ''}</p>
      {conflicts.length > 0 && (
        <ul className="mt-2.5 flex flex-col gap-1 border-t border-border pt-2.5">
          {conflicts.map((c) => (
            <li key={c.kind} className={cn('flex items-start gap-1.5 text-[11px] leading-snug', c.severity === 'error' ? 'text-destructive' : 'text-warning-foreground')}>
              {c.severity === 'error' ? <OctagonAlert className="mt-px size-3 shrink-0" aria-hidden="true" /> : <AlertTriangle className="mt-px size-3 shrink-0" aria-hidden="true" />}
              {c.message}
            </li>
          ))}
        </ul>
      )}
      <p className="mt-2.5 text-[10px] text-muted-foreground/80">Click to open · Drag to move</p>
    </div>
  )
}
