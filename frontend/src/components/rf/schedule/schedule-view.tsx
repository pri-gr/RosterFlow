'use client'

import { useEffect, useMemo, useState } from 'react'
import { AlertTriangle, CheckCircle2, ChevronLeft, ChevronRight, CircleDashed, History, Loader2, OctagonAlert, Plus, Save, Send, ShieldCheck, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import type { Conflict } from '@/lib/types'
import { TODAY, addDays, diffDays, label, rangeLabel, startOfWeek, weekDays } from '@/lib/date'
import { ApiError, errorMessage, useStore } from '@/lib/store'
import { dayCoverage } from '@/lib/roster'
import { mapIssue } from '@/lib/mappers'
import type { ApiIssue } from '@/lib/api'
import { Avatar, Modal, RosterStatusBadge, SearchInput, Select, Switch, Tabs, shiftStyle } from '../primitives'
import { ScheduleGrid, type DragPayload } from './schedule-grid'
import { LeaveMoveDialog, ShiftMoveDialog, type PendingLeaveMove, type PendingShiftMove } from './move-dialogs'
import { ShiftPanel } from './shift-panel'
import { AddShiftDialog } from './add-shift-dialog'
import { MonthView } from './month-view'
import { LeaveReviewPanel } from '../time-off/leave-review'

export function ScheduleView() {
  const store = useStore()
  const { employees, shifts, leaves, brands, processes, teams, pods, weeks, loadSchedule, scheduleLoading, scheduleError, validateWeek, saveDraft, publishWeek, toast } = store
  const [weekStart, setWeekStart] = useState(startOfWeek(TODAY))
  const [mode, setMode] = useState<'week' | 'month'>('week')
  const [brandF, setBrandF] = useState('all')
  const [processF, setProcessF] = useState('all')
  const [podF, setPodF] = useState('all')
  const [teamF, setTeamF] = useState('all')
  const [busy, setBusy] = useState<'validate' | 'save' | 'publish' | null>(null)
  const [report, setReport] = useState<{ issues: ApiIssue[]; errors: number; warnings: number } | null>(null)
  const [publishError, setPublishError] = useState('')
  const [q, setQ] = useState('')
  const [selectedEmployeeId, setSelectedEmployeeId] = useState<string | null>(null)
  const [searchOpen, setSearchOpen] = useState(false)
  const [focusConflicts, setFocusConflicts] = useState(false)
  const [selectedShift, setSelectedShift] = useState<string | null>(null)
  const [selectedLeave, setSelectedLeave] = useState<string | null>(null)
  const [shiftMove, setShiftMove] = useState<PendingShiftMove | null>(null)
  const [leaveMove, setLeaveMove] = useState<PendingLeaveMove | null>(null)
  const [addTarget, setAddTarget] = useState<{ employeeId: string | null; date: string } | null>(null)
  const [dialog, setDialog] = useState<'validate' | 'publish' | null>(null)

  const days = weekDays(weekStart)
  const weekInfo = weeks[weekStart]
  const status = weekInfo?.status ?? 'Draft'
  const hasOpenDraft = !!weekInfo?.has_open_draft

  // Load the visible range from the database (the whole 6-week grid in month view).
  useEffect(() => {
    const first = mode === 'week' ? weekStart : startOfWeek(weekStart.slice(0, 8) + '01')
    const last = mode === 'week' ? addDays(weekStart, 6) : addDays(first, 41)
    loadSchedule(first, last).catch(() => undefined)
  }, [mode, weekStart, loadSchedule])

  const weekShifts = useMemo(
    () =>
      shifts.filter(
        (s) => days.includes(s.date) && (brandF === 'all' || s.brandId === brandF) && (processF === 'all' || s.processId === processF),
      ),
    [shifts, days, brandF, processF],
  )

  const rows = useMemo(
    () =>
      employees.filter((e) => {
        if (e.status === 'Inactive') return false
        if (teamF !== 'all' && e.teamId !== teamF) return false
        if (podF !== 'all' && e.podId !== podF) return false
        if (brandF !== 'all' && !e.assignments.some((a) => a.brandId === brandF)) return false
        if (processF !== 'all' && !e.assignments.some((a) => a.processId === processF)) return false
        if (selectedEmployeeId && e.id !== selectedEmployeeId) return false
        if (q && !`${e.name} ${e.empId} ${e.designation}`.toLowerCase().includes(q.toLowerCase())) return false
        return true
      }),
    [employees, teamF, podF, brandF, processF, q, selectedEmployeeId],
  )

  const employeeMatches = useMemo(() => {
    const term = q.trim().toLowerCase()
    if (!term) return []
    return employees.filter((e) => e.status !== 'Inactive' && e.name.toLowerCase().includes(term)).slice(0, 8)
  }, [employees, q])

  const conflicts = useMemo(() => {
    // conflicts come from the server's validation engine
    const m = new Map<string, Conflict[]>()
    shifts.filter((s) => days.includes(s.date)).forEach((s) => s.issues.length && m.set(s.id, s.issues))
    return m
  }, [shifts, days])

  const coverage = useMemo(() => {
    const filter = (p: (typeof processes)[number]) => (brandF === 'all' || p.brandId === brandF) && (processF === 'all' || p.id === processF)
    return Object.fromEntries(days.map((d) => [d, dayCoverage(d, shifts, processes, filter)]))
  }, [days, shifts, processes, brandF, processF])

  const issues = useMemo(() => {
    const list: { shiftId: string; c: Conflict }[] = []
    conflicts.forEach((cs, id) => cs.forEach((c) => list.push({ shiftId: id, c })))
    return list
  }, [conflicts])
  const errorCount = issues.filter((i) => i.c.severity === 'error').length
  const warnCount = issues.length - errorCount
  const openCount = shifts.filter((s) => days.includes(s.date) && !s.employeeId).length
  const weekAll = shifts.filter((s) => days.includes(s.date))
  const draftCount = weekAll.filter((s) => s.status === 'Draft').length

  const onDrop = (payload: DragPayload, employeeId: string | null, date: string) => {
    if (payload.kind === 'shift') {
      const s = shifts.find((x) => x.id === payload.id)
      if (!s || (s.employeeId === employeeId && s.date === date)) return
      setShiftMove({ shiftId: s.id, toEmployeeId: employeeId, toDate: date })
    } else {
      if (payload.employeeId !== employeeId) {
        toast({ tone: 'warning', title: 'Time off belongs to one employee', description: 'Drag it along the same row to change dates.' })
        return
      }
      const delta = diffDays(payload.grabDate, date)
      if (delta !== 0) setLeaveMove({ leaveId: payload.id, delta })
    }
  }

  const validate = async () => {
    if (busy) return
    setBusy('validate')
    try {
      const r = await validateWeek(weekStart)
      setReport({ issues: r.issues, errors: r.errors, warnings: r.warnings })
      if (r.errors === 0) toast({ tone: 'success', title: 'Roster validated', description: r.warnings ? `${r.warnings} warning(s) remain — they won't block publishing.` : 'No conflicts found. Ready to publish.' })
      setDialog('validate')
    } catch (e) {
      toast({ tone: 'error', title: 'Validation failed', description: errorMessage(e) })
    } finally {
      setBusy(null)
    }
  }

  const save = async () => {
    if (busy) return
    setBusy('save')
    try {
      const r = await saveDraft(weekStart)
      toast({ tone: 'success', title: 'Draft saved', description: `${r.version} · ${r.changes} change(s). Not visible to employees until published.` })
    } catch (e) {
      toast({ tone: 'error', title: 'Draft not saved', description: errorMessage(e) })
    } finally {
      setBusy(null)
    }
  }

  const publish = async () => {
    if (busy) return
    setBusy('publish')
    setPublishError('')
    try {
      const r = await publishWeek(weekStart)
      toast({ tone: 'success', title: `Roster ${r.version} published`, description: `${r.changes} change(s) are now the employee-visible schedule.`, action: { label: 'View history', onClick: () => store.setView('settings') } })
      setDialog(null)
    } catch (e) {
      if (e instanceof ApiError && e.issues.length) setReport({ issues: e.issues, errors: e.issues.filter((i) => i.severity === 'error').length, warnings: e.issues.filter((i) => i.severity === 'warning').length })
      setPublishError(errorMessage(e))
    } finally {
      setBusy(null)
    }
  }

  const brandOptions = [{ value: 'all', label: 'All brands' }, ...brands.filter((b) => b.active).map((b) => ({ value: b.id, label: b.name }))]
  const processOptions = [
    { value: 'all', label: 'All processes' },
    ...processes.filter((p) => p.active && (brandF === 'all' || p.brandId === brandF)).map((p) => ({ value: p.id, label: p.name })),
  ]
  const filtersActive = brandF !== 'all' || processF !== 'all' || podF !== 'all' || teamF !== 'all' || q || selectedEmployeeId

  return (
    <div className="flex h-full flex-col">
      <div className="flex flex-col gap-3 border-b border-border bg-card px-6 py-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1">
            <Button variant="outline" size="icon-sm" aria-label="Previous" onClick={() => setWeekStart(mode === 'week' ? addDays(weekStart, -7) : startOfWeek(addDays(weekStart.slice(0, 8) + '01', -1)))}>
              <ChevronLeft />
            </Button>
            <Button variant="outline" size="icon-sm" aria-label="Next" onClick={() => setWeekStart(mode === 'week' ? addDays(weekStart, 7) : startOfWeek(addDays(weekStart.slice(0, 8) + '01', 35)))}>
              <ChevronRight />
            </Button>
          </div>
          <h1 className="text-lg font-semibold tracking-tight text-foreground tabular-nums">
            {mode === 'week' ? rangeLabel(days[0], days[6]) : label(days[3], { month: 'long', year: 'numeric' })}
          </h1>
          <Button variant="ghost" size="sm" onClick={() => setWeekStart(startOfWeek(TODAY))} disabled={weekStart === startOfWeek(TODAY)}>
            Today
          </Button>
          {mode === 'week' && <RosterStatusBadge status={status} />}
          {scheduleLoading && <Loader2 className="size-4 animate-spin text-muted-foreground" aria-label="Loading schedule" />}
          {mode === 'week' && draftCount > 0 && hasOpenDraft && (
            <span className="flex items-center gap-1 text-xs text-muted-foreground">
              <CircleDashed className="size-3" aria-hidden="true" /> {draftCount} unpublished change{draftCount > 1 ? 's' : ''}
            </span>
          )}

          <div className="ml-auto flex items-center gap-2">
            <Tabs tabs={[{ value: 'week', label: 'Week' }, { value: 'month', label: 'Month' }]} value={mode} onChange={setMode} />
            {mode === 'week' && (
              <>
                <span className="mx-1 h-5 w-px bg-border" aria-hidden="true" />
                <Button variant="outline" size="sm" onClick={() => setAddTarget({ employeeId: null, date: days.includes(TODAY) ? TODAY : days[0] })}>
                  <Plus /> Add shift
                </Button>
                <Button variant="outline" size="sm" disabled={!hasOpenDraft || busy !== null} title={hasOpenDraft ? undefined : 'No unsaved changes for this week'} onClick={save}>
                  {busy === 'save' ? <Loader2 className="animate-spin" /> : <Save />} Save draft
                </Button>
                <Button variant="outline" size="sm" disabled={busy !== null} onClick={validate}>
                  {busy === 'validate' ? <Loader2 className="animate-spin" /> : <ShieldCheck />} Validate
                </Button>
                <Button size="sm" disabled={!hasOpenDraft || busy !== null} title={hasOpenDraft ? undefined : 'Nothing to publish: no draft changes'} onClick={() => { setPublishError(''); setDialog('publish') }}>
                  <Send /> Publish
                </Button>
              </>
            )}
          </div>
        </div>

        {mode === 'week' && (
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative w-48">
              <SearchInput
                value={q}
                onChange={(value) => { setQ(value); setSelectedEmployeeId(null); setSearchOpen(true) }}
                placeholder="Find employee"
                label="Find employee"
                className="w-full"
                onFocus={() => { if (q.trim()) setSearchOpen(true) }}
                onBlur={() => window.setTimeout(() => setSearchOpen(false), 150)}
              />
              {searchOpen && employeeMatches.length > 0 && (
                <div className="absolute top-full left-0 z-40 mt-1 max-h-64 w-64 overflow-y-auto rounded-lg border border-border bg-popover p-1 shadow-xl shadow-navy/10">
                  {employeeMatches.map((employee) => (
                    <button
                      key={employee.id}
                      type="button"
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={() => {
                        setQ(employee.name)
                        setSelectedEmployeeId(employee.id)
                        setBrandF('all')
                        setProcessF('all')
                        setPodF('all')
                        setTeamF('all')
                        setSearchOpen(false)
                      }}
                      className="flex w-full items-center justify-between gap-3 rounded-md px-2.5 py-2 text-left text-[13px] text-foreground hover:bg-muted focus-visible:bg-muted focus-visible:outline-none"
                    >
                      <span className="truncate">{employee.name}</span>
                      <span className="shrink-0 text-[11px] text-muted-foreground">{employee.designation}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
            <Select label="Brand" value={brandF} onChange={(v) => { setBrandF(v); setProcessF('all') }} options={brandOptions} className="w-40" />
            <Select label="Process" value={processF} onChange={setProcessF} options={processOptions} className="w-44" />
            <Select label="Team" value={teamF} onChange={(v) => { setTeamF(v); setPodF('all') }} options={[{ value: 'all', label: 'All teams' }, ...teams.filter((t) => t.is_active).map((t) => ({ value: String(t.id), label: t.name }))]} className="w-44" />
            <Select label="Pod" value={podF} onChange={setPodF} options={[{ value: 'all', label: 'All pods' }, ...pods.filter((p) => p.is_active && (teamF === 'all' || String(p.team_id) === teamF)).map((p) => ({ value: String(p.id), label: p.name }))]} className="w-36" />
            {filtersActive && (
              <Button variant="ghost" size="sm" onClick={() => { setBrandF('all'); setProcessF('all'); setPodF('all'); setTeamF('all'); setQ(''); setSelectedEmployeeId(null); setSearchOpen(false) }}>
                <X /> Clear
              </Button>
            )}

            <div className="ml-auto flex items-center gap-4">
              <div className="hidden items-center gap-3 xl:flex" aria-label="Legend">
                {(Object.keys(shiftStyle) as (keyof typeof shiftStyle)[]).map((t) => (
                  <span key={t} className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                    <span className={cn('size-2 rounded-full', shiftStyle[t].dot)} aria-hidden="true" /> {t}
                  </span>
                ))}
                <span className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                  <span className="size-2.5 rounded-sm border border-dashed border-warning bg-hatch" aria-hidden="true" /> Pending leave
                </span>
              </div>
              <button
                type="button"
                onClick={() => setDialog('validate')}
                className={cn('flex items-center gap-1.5 rounded-md border px-2 py-1 text-xs font-medium transition-colors', errorCount ? 'border-destructive/25 bg-destructive/5 text-destructive hover:bg-destructive/10' : warnCount ? 'border-warning/30 bg-warning/8 text-warning-foreground' : 'border-success/25 bg-success/5 text-success')}
              >
                {errorCount ? <OctagonAlert className="size-3.5" aria-hidden="true" /> : warnCount ? <AlertTriangle className="size-3.5" aria-hidden="true" /> : <CheckCircle2 className="size-3.5" aria-hidden="true" />}
                {errorCount ? `${errorCount} conflict${errorCount > 1 ? 's' : ''}` : warnCount ? `${warnCount} warning${warnCount > 1 ? 's' : ''}` : 'No conflicts'}
                {errorCount > 0 && warnCount > 0 && <span className="font-normal text-muted-foreground">· {warnCount} warnings</span>}
              </button>
              <label className="flex items-center gap-2 text-xs text-muted-foreground">
                <Switch checked={focusConflicts} onChange={setFocusConflicts} label="Highlight issues only" />
                Highlight issues
              </label>
            </div>
          </div>
        )}
      </div>

      {scheduleError && (
        <div role="alert" className="flex items-center gap-3 border-b border-destructive/25 bg-destructive/5 px-6 py-2 text-[13px] text-destructive">
          <OctagonAlert className="size-4 shrink-0" aria-hidden="true" /> {scheduleError}
          <Button size="sm" variant="outline" className="ml-auto" onClick={() => loadSchedule(mode === 'week' ? weekStart : startOfWeek(weekStart.slice(0, 8) + '01'), mode === 'week' ? addDays(weekStart, 6) : addDays(startOfWeek(weekStart.slice(0, 8) + '01'), 41)).catch(() => undefined)}>Retry</Button>
        </div>
      )}
      {mode === 'week' ? (
        <ScheduleGrid
          days={days}
          rows={rows}
          shifts={weekShifts}
          leaves={leaves}
          conflicts={conflicts}
          coverage={coverage}
          selectedShiftId={selectedShift}
          selectedEmployeeId={selectedEmployeeId}
          focusConflicts={focusConflicts}
          onSelectShift={setSelectedShift}
          onSelectLeave={setSelectedLeave}
          onDrop={onDrop}
          onAdd={(employeeId, date) => setAddTarget({ employeeId, date })}
        />
      ) : (
        <MonthView
          anchor={days[3]}
          onPickWeek={(w) => {
            setWeekStart(w)
            setMode('week')
          }}
        />
      )}

      <ShiftPanel shiftId={selectedShift} onClose={() => setSelectedShift(null)} onSelect={setSelectedShift} />
      <LeaveReviewPanel leaveId={selectedLeave} onClose={() => setSelectedLeave(null)} />
      <ShiftMoveDialog move={shiftMove} onClose={() => setShiftMove(null)} />
      <LeaveMoveDialog move={leaveMove} onClose={() => setLeaveMove(null)} />
      <AddShiftDialog target={addTarget} onClose={() => setAddTarget(null)} />

      <Modal
        open={dialog === 'validate'}
        onClose={() => setDialog(null)}
        size="lg"
        title={(report?.errors ?? errorCount) ? `${report?.errors ?? errorCount} conflict${(report?.errors ?? errorCount) > 1 ? 's' : ''} must be resolved before publishing` : 'Roster passes validation'}
        icon={
          <span className={cn('flex size-9 shrink-0 items-center justify-center rounded-lg', (report?.errors ?? errorCount) ? 'bg-destructive/10 text-destructive' : 'bg-success/10 text-success')}>
            {(report?.errors ?? errorCount) ? <OctagonAlert className="size-4.5" /> : <ShieldCheck className="size-4.5" />}
          </span>
        }
        description={`${rangeLabel(days[0], days[6])} · ${weekAll.length} shifts · ${openCount} open · ${report?.warnings ?? warnCount} warning(s) · checked by the server`}
        footer={
          <>
            <Button variant="outline" onClick={() => setDialog(null)}>
              Close
            </Button>
            {!(report?.errors ?? errorCount) && hasOpenDraft && (
              <Button onClick={() => { setPublishError(''); setDialog('publish') }}>
                <Send /> Continue to publish
              </Button>
            )}
          </>
        }
      >
        {(report ? report.issues.length : issues.length) === 0 ? (
          <p className="text-sm text-muted-foreground">No conflicts or warnings were found for this week.</p>
        ) : (
          <ul className="flex flex-col divide-y divide-border rounded-lg border border-border">
            {(report ? report.issues.map((i) => ({ shiftId: String(i.shift_id), c: mapIssue(i) })) : issues)
              .sort((a, b) => (a.c.severity === b.c.severity ? 0 : a.c.severity === 'error' ? -1 : 1))
              .map(({ shiftId, c }) => {
                const s = shifts.find((x) => x.id === shiftId)
                if (!s) return null
                const e = employees.find((x) => x.id === s.employeeId)
                return (
                  <li key={shiftId + c.kind} className="flex items-center gap-3 px-3 py-2.5">
                    {c.severity === 'error' ? <OctagonAlert className="size-4 shrink-0 text-destructive" aria-hidden="true" /> : <AlertTriangle className="size-4 shrink-0 text-warning" aria-hidden="true" />}
                    {e && <Avatar name={e.name} tone={e.tone} size="sm" />}
                    <div className="flex min-w-0 flex-1 flex-col">
                      <span className="text-[13px] text-foreground">{c.message}</span>
                      <span className="text-[11px] text-muted-foreground">
                        {e?.name} · {label(s.date, { weekday: 'short', month: 'short', day: 'numeric' })} · {s.type} {s.start}–{s.end}
                      </span>
                    </div>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setDialog(null)
                        setSelectedShift(shiftId)
                      }}
                    >
                      Resolve
                    </Button>
                  </li>
                )
              })}
          </ul>
        )}
      </Modal>

      <Modal
        open={dialog === 'publish'}
        onClose={() => setDialog(null)}
        title={`Publish roster for ${rangeLabel(days[0], days[6])}?`}
        icon={
          <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-accent text-primary">
            <Send className="size-4.5" />
          </span>
        }
        description="This makes the draft the published schedule that employees see. The server validates it again first, and the previous version is kept in history."
        footer={
          <>
            <Button variant="outline" onClick={() => setDialog(null)}>
              Cancel
            </Button>
            <Button disabled={busy === 'publish'} onClick={publish}>{busy === 'publish' ? 'Publishing…' : 'Publish roster'}</Button>
          </>
        }
      >
        <div className="flex flex-col gap-3">
          {publishError && <p role="alert" className="rounded-md border border-destructive/25 bg-destructive/5 px-3 py-2 text-[13px] text-destructive">{publishError}</p>}
          <dl className="grid grid-cols-3 gap-px overflow-hidden rounded-lg border border-border bg-border">
            {[
              ['Shifts', weekAll.length],
              ['Changes', draftCount],
              ['Employees scheduled', new Set(weekAll.map((s) => s.employeeId).filter(Boolean)).size],
            ].map(([k, v]) => (
              <div key={String(k)} className="flex flex-col gap-0.5 bg-card p-3">
                <dt className="text-[11px] text-muted-foreground">{k}</dt>
                <dd className="text-lg font-semibold text-foreground tabular-nums">{v}</dd>
              </div>
            ))}
          </dl>
          {openCount > 0 && (
            <p className="flex items-start gap-2 rounded-md border border-warning/35 bg-warning/8 px-3 py-2 text-xs text-warning-foreground">
              <AlertTriangle className="mt-px size-3.5 shrink-0" aria-hidden="true" /> {openCount} shift(s) are still unfilled. They will stay open in the published roster; assign them from Coverage.
            </p>
          )}
          {warnCount > 0 && (
            <p className="flex items-start gap-2 rounded-md bg-muted px-3 py-2 text-xs text-muted-foreground">
              <AlertTriangle className="mt-px size-3.5 shrink-0" aria-hidden="true" /> {warnCount} warning(s) remain, including pending leave requests that still need a decision.
            </p>
          )}
          <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <History className="size-3.5" aria-hidden="true" /> Currently published: {weekInfo?.published_version ?? 'nothing yet for this week'}
          </p>
        </div>
      </Modal>
    </div>
  )
}
