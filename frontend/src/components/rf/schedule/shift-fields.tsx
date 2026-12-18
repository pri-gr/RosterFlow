'use client'

import { useId, useMemo } from 'react'
import { cn } from '@/lib/utils'
import { SHIFT_TYPES, type Conflict, type ShiftType } from '@/lib/types'
import { hoursBetween } from '@/lib/date'
import { useStore } from '@/lib/store'
import { Select, TextField, shiftStyle } from '../primitives'

export interface ShiftFormState {
  employeeId: string
  teamId: string
  podId: string
  brandId: string
  processId: string
  date: string
  type: string
  start: string
  end: string
  breakMinutes: string
  note: string
}

export const defaultBreak = (start: string, end: string) => (hoursBetween(start, end) >= 9 ? 60 : 30)

/**
 * All dependent selections for a shift:
 *  team → pods · pod → team · employee → home team/pod defaults and authorised brands / qualified processes
 *  brand → processes · template → times/break · times → template or Custom.
 * The server re-validates everything; this only keeps the choices coherent.
 */
export function ShiftFields({ value, onChange, issues }: { value: ShiftFormState; onChange: (v: ShiftFormState) => void; issues?: Conflict[] }) {
  const { employees, teams, pods, brands, processes, shiftTimes } = useStore()
  const emp = employees.find((e) => e.id === value.employeeId)
  const notesId = useId()

  const set = (patch: Partial<ShiftFormState>) => onChange({ ...value, ...patch })

  const employeeOptions = useMemo(
    () =>
      employees
        .filter((e) => e.active && (!value.teamId || e.teamId === value.teamId) && (!value.podId || e.podId === value.podId || e.id === value.employeeId) || e.id === value.employeeId)
        .map((e) => ({ value: e.id, label: `${e.name} — ${e.pod}` })),
    [employees, value.teamId, value.podId, value.employeeId],
  )
  const podOptions = pods.filter((p) => (p.is_active || String(p.id) === value.podId) && (!value.teamId || String(p.team_id) === value.teamId))
  const brandOptions = brands.filter((b) => (b.active && (!emp || emp.authorizedBrandIds?.includes(b.id))) || b.id === value.brandId)
  const processOptions = processes.filter(
    (p) => p.brandId === value.brandId && ((p.active && (!emp || emp.qualifiedProcessIds?.includes(p.id))) || p.id === value.processId),
  )

  const chooseEmployee = (id: string) => {
    const e = employees.find((x) => x.id === id)
    if (!e) return set({ employeeId: '' })
    const authorised = e.authorizedBrandIds ?? []
    let brandId = value.brandId
    if (!authorised.includes(brandId)) brandId = e.homeBrandId && authorised.includes(e.homeBrandId) ? e.homeBrandId : authorised[0] ?? ''
    let processId = value.processId
    if (!(e.qualifiedProcessIds ?? []).includes(processId) || processes.find((p) => p.id === processId)?.brandId !== brandId)
      processId = processes.find((p) => p.brandId === brandId && p.active && e.qualifiedProcessIds?.includes(p.id))?.id ?? ''
    onChange({ ...value, employeeId: id, teamId: e.teamId ?? '', podId: e.podId ?? '', brandId, processId })
  }
  const chooseTeam = (teamId: string) => {
    const podOk = !value.podId || pods.find((p) => String(p.id) === value.podId)?.team_id === Number(teamId)
    set({ teamId, podId: teamId && !podOk ? '' : value.podId })
  }
  const choosePod = (podId: string) => {
    const pod = pods.find((p) => String(p.id) === podId)
    set({ podId, teamId: pod?.team_id ? String(pod.team_id) : value.teamId })
  }
  const chooseBrand = (brandId: string) => {
    const keep = processes.find((p) => p.id === value.processId)?.brandId === brandId
    const next = processes.find((p) => p.brandId === brandId && p.active && (!emp || emp.qualifiedProcessIds?.includes(p.id)))?.id ?? ''
    set({ brandId, processId: keep ? value.processId : next })
  }
  const chooseType = (type: string) => {
    if (type === 'Custom' || !shiftTimes[type]) return set({ type })
    const { start, end } = shiftTimes[type]
    set({ type, start, end, breakMinutes: String(defaultBreak(start, end)) })
  }
  const times = (start: string, end: string) => {
    const match = Object.entries(shiftTimes).find(([, t]) => t.start === start && t.end === end)?.[0]
    set({ start, end, type: match ?? 'Custom', breakMinutes: String(defaultBreak(start, end)) })
  }
  const overnight = value.start && value.end && value.end <= value.start

  return (
    <div className="flex flex-col gap-4">
      <Select
        label="Employee"
        hideLabel={false}
        value={value.employeeId}
        onChange={chooseEmployee}
        options={[{ value: '', label: 'Leave unassigned (open shift)' }, ...employeeOptions]}
      />
      {emp && <p className="-mt-2 text-[11px] text-muted-foreground">Home: {emp.team ?? 'no team'} / {emp.pod}. Brand and process choices are limited to what {emp.name.split(' ')[0]} is authorised and qualified for.</p>}
      <div className="grid grid-cols-2 gap-3">
        <Select label="Team" hideLabel={false} value={value.teamId} onChange={chooseTeam} options={[{ value: '', label: 'Any team' }, ...teams.filter((t) => t.is_active || String(t.id) === value.teamId).map((t) => ({ value: String(t.id), label: t.name }))]} />
        <Select label="Pod" hideLabel={false} value={value.podId} onChange={choosePod} options={[{ value: '', label: value.teamId ? 'Any pod in team' : 'Any pod' }, ...podOptions.map((p) => ({ value: String(p.id), label: p.name }))]} />
        <Select label="Brand" hideLabel={false} value={value.brandId} onChange={chooseBrand} options={[{ value: '', label: 'Select brand' }, ...brandOptions.map((b) => ({ value: b.id, label: b.name }))]} />
        <Select label="Process" hideLabel={false} value={value.processId} onChange={(processId) => set({ processId })} options={[{ value: '', label: value.brandId ? 'Select process' : 'Select a brand first' }, ...processOptions.map((p) => ({ value: p.id, label: p.name }))]} />
      </div>
      <TextField label="Date" type="date" value={value.date} onChange={(e) => set({ date: e.target.value })} />
      <div role="radiogroup" aria-label="Shift type" className="grid grid-cols-5 gap-1.5">
        {[...SHIFT_TYPES, 'Custom' as ShiftType].map((t) => (
          <button
            key={t}
            type="button"
            role="radio"
            aria-checked={value.type === t}
            onClick={() => chooseType(t)}
            className={cn('flex flex-col items-start gap-1 rounded-md border px-2 py-2 text-left transition-colors', value.type === t ? 'border-primary bg-accent/60' : 'border-border hover:bg-muted')}
          >
            <span className="flex items-center gap-1.5 text-xs font-medium text-foreground">
              <span className={cn('size-1.5 rounded-full', shiftStyle[t].dot)} aria-hidden="true" />
              {t}
            </span>
            <span className="font-mono text-[10px] text-muted-foreground">{t === 'Custom' ? 'set below' : shiftTimes[t] ? `${shiftTimes[t].start}–${shiftTimes[t].end}` : ''}</span>
          </button>
        ))}
      </div>
      <div className="grid grid-cols-3 gap-3">
        <TextField label="Start" type="time" value={value.start} onChange={(e) => times(e.target.value, value.end)} />
        <TextField label="End" type="time" value={value.end} onChange={(e) => times(value.start, e.target.value)} hint={overnight ? 'Ends next day' : undefined} />
        <TextField label="Break (min)" type="number" min={0} max={240} step={5} value={value.breakMinutes} onChange={(e) => set({ breakMinutes: e.target.value })} />
      </div>
      <div className="flex flex-col gap-1.5">
        <label htmlFor={notesId} className="text-xs font-medium text-foreground">Notes</label>
        <textarea id={notesId} rows={2} maxLength={500} value={value.note} onChange={(e) => set({ note: e.target.value })} placeholder="Optional" className="rounded-md border border-input bg-card px-3 py-2 text-sm text-foreground outline-none placeholder:text-muted-foreground/70 focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/20" />
      </div>
      {issues && issues.length > 0 && (
        <ul className="flex flex-col gap-1 rounded-md border border-warning/35 bg-warning/8 px-3 py-2" aria-live="polite">
          {issues.map((c, i) => (
            <li key={c.kind + i} className={cn('text-xs', c.severity === 'error' ? 'text-destructive' : 'text-warning-foreground')}>
              {c.severity === 'error' ? '✕' : '!'} {c.message}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
