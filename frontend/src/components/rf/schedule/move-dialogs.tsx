'use client'

import { useEffect, useMemo, useState } from 'react'
import { AlertTriangle, ArrowRight, CalendarClock, Info, Loader2, OctagonAlert, ShieldAlert } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { addDays, diffDays, label, rangeLabel } from '@/lib/date'
import { errorMessage, useLookups, useStore } from '@/lib/store'
import { api, type Proposal } from '@/lib/api'
import { mapIssue } from '@/lib/mappers'
import { leaveOn, processCoverage, weeklyHours } from '@/lib/roster'
import { Avatar, Modal, coverageTone } from '../primitives'

const dayLabel = (d: string) => label(d, { weekday: 'short', month: 'short', day: 'numeric' })

export interface PendingShiftMove {
  shiftId: string
  toEmployeeId: string | null
  toDate: string
}

function Delta({ label: l, before, after, suffix = '' }: { label: string; before: string; after: string; suffix?: string }) {
  return (
    <div className="flex items-center justify-between gap-3 py-2 text-[13px]">
      <span className="text-muted-foreground">{l}</span>
      <span className="flex items-center gap-2 font-mono text-xs tabular-nums">
        <span className="text-muted-foreground">{before}{suffix}</span>
        <ArrowRight className="size-3 text-muted-foreground" aria-hidden="true" />
        <span className="font-medium text-foreground">{after}{suffix}</span>
      </span>
    </div>
  )
}

export function ShiftMoveDialog({ move, onClose }: { move: PendingShiftMove | null; onClose: () => void }) {
  const { shifts, leaves, employees, updateShift, toast } = useStore()
  const { brand, process } = useLookups()
  const [proposal, setProposal] = useState<Proposal | null>(null)
  const [loadError, setLoadError] = useState('')
  const [saving, setSaving] = useState(false)

  const shift = move ? shifts.find((s) => s.id === move.shiftId) : undefined

  // Ask the server to validate the proposed move. Nothing is saved by this call.
  useEffect(() => {
    if (!move) return
    let alive = true
    setProposal(null)
    setLoadError('')
    api
      .proposeShift(move.shiftId, move.toEmployeeId ? { employee_id: Number(move.toEmployeeId), date: move.toDate } : { unassign: true, date: move.toDate })
      .then((p) => alive && setProposal(p))
      .catch((e) => alive && setLoadError(errorMessage(e)))
    return () => { alive = false }
  }, [move])

  const impact = useMemo(() => {
    if (!move || !shift) return null
    const sim = { ...shift, employeeId: move.toEmployeeId, date: move.toDate }
    const simShifts = shifts.map((s) => (s.id === shift.id ? sim : s))
    const p = process(shift.processId)!
    return {
      p,
      srcBefore: processCoverage(shift.date, p, shifts), srcAfter: processCoverage(shift.date, p, simShifts),
      dstBefore: processCoverage(move.toDate, p, shifts), dstAfter: processCoverage(move.toDate, p, simShifts),
      hoursBefore: move.toEmployeeId ? weeklyHours(move.toEmployeeId, move.toDate, shifts) : 0,
      hoursAfter: move.toEmployeeId ? weeklyHours(move.toEmployeeId, move.toDate, simShifts) : 0,
      pendingAtTarget: move.toEmployeeId ? leaveOn(move.toEmployeeId, move.toDate, leaves) : undefined,
    }
  }, [move, shift, shifts, leaves, process])

  if (!move || !shift || !impact) return null
  const { p } = impact
  const conflicts = (proposal?.issues ?? []).map(mapIssue)
  const errors = conflicts.filter((c) => c.severity === 'error')
  const warnings = conflicts.filter((c) => c.severity === 'warning')
  const sameDay = shift.date === move.toDate
  const reassign = shift.employeeId !== move.toEmployeeId
  const toEmp = employees.find((e) => e.id === move.toEmployeeId)
  const fromEmp = employees.find((e) => e.id === shift.employeeId)

  const apply = async () => {
    if (saving || !proposal?.can_apply) return
    setSaving(true)
    const prev = { employeeId: shift.employeeId, date: shift.date }
    try {
      const r = await updateShift(shift.id, { employeeId: move.toEmployeeId, date: move.toDate })
      toast({
        tone: r.warnings.length ? 'warning' : 'success',
        title: 'Change saved to draft roster',
        description: `${shift.type} · ${p.name} → ${toEmp ? toEmp.name : 'Open shifts'}, ${dayLabel(move.toDate)}. The published schedule is unchanged until you publish.`,
        action: {
          label: 'Undo',
          onClick: () => updateShift(String(r.shift.id), prev).then(() => toast({ tone: 'info', title: 'Change undone' })).catch((e) => toast({ tone: 'error', title: 'Could not undo', description: errorMessage(e) })),
        },
      })
      onClose()
    } catch (e) {
      toast({ tone: 'error', title: 'Change not saved', description: errorMessage(e) })
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      size="md"
      title={errors.length ? 'This move is not allowed' : 'Confirm shift change'}
      icon={
        <span className={cn('flex size-9 shrink-0 items-center justify-center rounded-lg', errors.length ? 'bg-destructive/10 text-destructive' : 'bg-accent text-primary')}>
          {errors.length ? <ShieldAlert className="size-4.5" /> : <CalendarClock className="size-4.5" />}
        </span>
      }
      description="Review the impact before applying. Changes are saved to the draft roster and are not visible to employees until published."
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={saving || !proposal?.can_apply} onClick={apply}>
            {saving ? 'Saving…' : 'Save to draft'}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-3 rounded-lg border border-border bg-subtle p-3">
          <div className="flex min-w-0 items-center gap-2">
            {fromEmp ? <Avatar name={fromEmp.name} tone={fromEmp.tone} size="sm" /> : <span className="size-6 rounded-full border border-dashed border-destructive/50" />}
            <div className="flex min-w-0 flex-col">
              <span className="truncate text-[13px] font-medium text-foreground">{fromEmp?.name ?? 'Open shift'}</span>
              <span className="text-[11px] text-muted-foreground">{dayLabel(shift.date)}</span>
            </div>
          </div>
          <ArrowRight className="size-4 text-muted-foreground" aria-hidden="true" />
          <div className="flex min-w-0 items-center gap-2">
            {toEmp ? <Avatar name={toEmp.name} tone={toEmp.tone} size="sm" /> : <span className="size-6 rounded-full border border-dashed border-destructive/50" />}
            <div className="flex min-w-0 flex-col">
              <span className="truncate text-[13px] font-medium text-foreground">{toEmp?.name ?? 'Open shifts'}</span>
              <span className="text-[11px] text-muted-foreground">{dayLabel(move.toDate)}</span>
            </div>
          </div>
        </div>
        <p className="-mt-1 text-xs text-muted-foreground">
          {shift.type} {shift.start}–{shift.end} · {brand(shift.brandId)?.name} / {p.name}
        </p>

        {!proposal && !loadError && (
          <p className="flex items-center gap-2 text-xs text-muted-foreground" role="status"><Loader2 className="size-3.5 animate-spin" /> Validating against leave, qualifications, availability and rest rules…</p>
        )}
        {loadError && <p className="rounded-md border border-destructive/25 bg-destructive/5 px-3 py-2 text-[13px] text-destructive">{loadError}</p>}
        {proposal?.affects_published && (
          <div className="flex items-start gap-2 rounded-md border border-border bg-muted px-3 py-2 text-xs leading-relaxed text-muted-foreground">
            <Info className="mt-0.5 size-3.5 shrink-0 text-primary" aria-hidden="true" />
            This week is published. The change is saved into a new draft revision; the published schedule stays as it is.
          </div>
        )}
        {(errors.length > 0 || warnings.length > 0) && (
          <ul className="flex flex-col gap-1.5">
            {errors.map((c) => (
              <li key={c.kind} className="flex items-start gap-2 rounded-md border border-destructive/25 bg-destructive/5 px-3 py-2 text-[13px] text-destructive">
                <OctagonAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                {c.message}
              </li>
            ))}
            {warnings.map((c) => (
              <li key={c.kind} className="flex items-start gap-2 rounded-md border border-warning/35 bg-warning/8 px-3 py-2 text-[13px] text-warning-foreground">
                <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                {c.message}
              </li>
            ))}
          </ul>
        )}

        {impact.pendingAtTarget?.status === 'Pending' && (
          <div className="flex items-start gap-2 rounded-md border border-border bg-muted px-3 py-2 text-xs leading-relaxed text-muted-foreground">
            <Info className="mt-0.5 size-3.5 shrink-0 text-primary" aria-hidden="true" />
            The pending {impact.pendingAtTarget.type.toLowerCase()} request stays pending. Approving it later will ask you how to handle this shift — nothing is approved or removed automatically.
          </div>
        )}

        <div className="rounded-lg border border-border">
          <p className="border-b border-border px-3 py-2 text-[11px] font-medium tracking-wide text-muted-foreground uppercase">Impact preview</p>
          <div className="divide-y divide-border px-3">
            {!sameDay && <Delta label={`${p.name} · ${dayLabel(shift.date)}`} before={`${impact.srcBefore.assigned}/${impact.srcBefore.required}`} after={`${impact.srcAfter.assigned}/${impact.srcAfter.required}`} />}
            <Delta label={`${p.name} · ${dayLabel(move.toDate)}`} before={`${impact.dstBefore.assigned}/${impact.dstBefore.required}`} after={`${impact.dstAfter.assigned}/${impact.dstAfter.required}`} />
            {toEmp && <Delta label={`${toEmp.name.split(' ')[0]}'s weekly hours`} before={impact.hoursBefore.toFixed(1)} after={impact.hoursAfter.toFixed(1)} suffix="h" />}
            {reassign && fromEmp && <div className="py-2 text-xs text-muted-foreground">The change becomes visible to {fromEmp.name} and {toEmp?.name ?? 'the open shift pool'} only after the roster is published.</div>}
          </div>
        </div>
        {impact.srcAfter.pct < 100 && !sameDay && (
          <p className={cn('text-xs', coverageTone(impact.srcAfter.pct))}>
            {dayLabel(shift.date)} will drop to {impact.srcAfter.pct}% coverage for {p.name}.
          </p>
        )}
      </div>
    </Modal>
  )
}

export interface PendingLeaveMove {
  leaveId: string
  delta: number
}

export function LeaveMoveDialog({ move, onClose }: { move: PendingLeaveMove | null; onClose: () => void }) {
  const { leaves, shifts, employees, rescheduleLeave, releaseLeaveShifts, toast } = useStore()
  const { process } = useLookups()
  const [handling, setHandling] = useState<'keep' | 'release'>('keep')
  const [saving, setSaving] = useState(false)

  const leave = move ? leaves.find((l) => l.id === move.leaveId) : undefined
  if (!move || !leave) return null
  const newStart = addDays(leave.start, move.delta)
  const newEnd = addDays(leave.end, move.delta)
  const emp = employees.find((e) => e.id === leave.employeeId)!
  const affected = shifts.filter((s) => s.employeeId === leave.employeeId && s.date >= newStart && s.date <= newEnd)
  const pending = leave.status === 'Pending'
  const days = diffDays(newStart, newEnd) + 1

  const apply = async () => {
    if (saving) return
    setSaving(true)
    try {
      await rescheduleLeave(leave.id, newStart, newEnd)
      let released = 0
      if (!pending && handling === 'release' && affected.length) released = (await releaseLeaveShifts(leave.id)).released
      toast({
        tone: 'success',
        title: pending ? 'Request dates updated — still pending' : 'Time off rescheduled',
        description: pending
          ? 'Moving a request does not approve it. Decide it in Time Off.'
          : released
            ? `${released} shift(s) moved to open shifts in the draft roster.`
            : affected.length
              ? `${affected.length} overlapping shift(s) are flagged as conflicts.`
              : undefined,
      })
      onClose()
    } catch (e) {
      toast({ tone: 'error', title: 'Could not reschedule time off', description: errorMessage(e) })
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={pending ? 'Reschedule pending request?' : 'Reschedule approved time off?'}
      icon={
        <span className={cn('flex size-9 shrink-0 items-center justify-center rounded-lg', pending ? 'bg-warning/15 text-warning-foreground' : 'bg-accent text-primary')}>
          <CalendarClock className="size-4.5" />
        </span>
      }
      description={
        <>
          {emp.name} · {leave.type} · <span className="text-foreground">{rangeLabel(leave.start, leave.end)}</span> → <span className="font-medium text-foreground">{rangeLabel(newStart, newEnd)}</span> ({days} day{days > 1 ? 's' : ''})
        </>
      }
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={saving} onClick={apply}>{saving ? 'Saving…' : pending ? 'Update request dates' : 'Reschedule time off'}</Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        {pending && (
          <div className="flex items-start gap-2.5 rounded-md border border-warning/40 bg-warning/8 p-3 text-[13px] leading-relaxed text-warning-foreground">
            <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            <span>
              Moving a request does <strong className="font-semibold">not</strong> approve it. It stays pending, and any shifts on the new dates remain assigned until you make an explicit decision in Time Off.
            </span>
          </div>
        )}

        <div className="rounded-lg border border-border">
          <p className="border-b border-border px-3 py-2 text-[11px] font-medium tracking-wide text-muted-foreground uppercase">
            Shifts on new dates · {affected.length}
          </p>
          {affected.length ? (
            <ul className="divide-y divide-border">
              {affected.map((s) => (
                <li key={s.id} className="flex items-center justify-between px-3 py-2 text-[13px]">
                  <span className="text-foreground">{dayLabel(s.date)}</span>
                  <span className="text-xs text-muted-foreground">
                    {s.type} {s.start}–{s.end} · {process(s.processId)?.name}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="px-3 py-3 text-xs text-muted-foreground">No shifts are assigned on the new dates.</p>
          )}
        </div>

        {!pending && affected.length > 0 && (
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-2 text-xs font-medium text-foreground">How should overlapping shifts be handled?</legend>
            {[
              { v: 'keep' as const, t: 'Keep shifts and flag as conflicts', d: 'Resolve manually from the schedule before publishing.' },
              { v: 'release' as const, t: 'Release shifts to Open shifts', d: 'Coverage drops until a backup is assigned.' },
            ].map((o) => (
              <label key={o.v} className={cn('flex cursor-pointer items-start gap-2.5 rounded-md border p-3 transition-colors', handling === o.v ? 'border-primary bg-accent/50' : 'border-border hover:bg-muted')}>
                <input type="radio" name="handling" checked={handling === o.v} onChange={() => setHandling(o.v)} className="mt-0.5 accent-primary" />
                <span className="flex flex-col gap-0.5">
                  <span className="text-[13px] font-medium text-foreground">{o.t}</span>
                  <span className="text-xs text-muted-foreground">{o.d}</span>
                </span>
              </label>
            ))}
          </fieldset>
        )}
      </div>
    </Modal>
  )
}
