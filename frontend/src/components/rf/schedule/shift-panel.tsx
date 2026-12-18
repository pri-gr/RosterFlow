'use client'

import { useEffect, useMemo, useState } from 'react'
import { AlertTriangle, ArrowUpRight, Check, CircleDashed, Clock, Loader2, OctagonAlert, Trash2, UserMinus, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { label } from '@/lib/date'
import { ApiError, errorMessage, useLookups, useStore } from '@/lib/store'
import { api, type Candidate } from '@/lib/api'
import { mapIssue, stamp } from '@/lib/mappers'
import type { Conflict } from '@/lib/types'
import { Avatar, Badge, BrandMark, Modal, SidePanel, shiftStyle } from '../primitives'
import { ShiftFields, type ShiftFormState } from './shift-fields'

export function ShiftPanel({ shiftId, onClose, onSelect }: { shiftId: string | null; onClose: () => void; onSelect: (id: string) => void }) {
  const { shifts } = useStore()
  const shift = shifts.find((s) => s.id === shiftId)
  if (!shift) return null
  return <ShiftPanelInner key={shift.id} shiftId={shift.id} onClose={onClose} onSelect={onSelect} />
}

function ShiftPanelInner({ shiftId, onClose, onSelect }: { shiftId: string; onClose: () => void; onSelect: (id: string) => void }) {
  const { shifts, employees, weeks, updateShift, removeShift, toast, openProfile } = useStore()
  const { brand, process } = useLookups()
  const shift = shifts.find((s) => s.id === shiftId)!
  const initial = useMemo<ShiftFormState>(
    () => ({
      employeeId: shift.employeeId ?? '', teamId: shift.teamId ?? '', podId: shift.podId ?? '', brandId: shift.brandId, processId: shift.processId, date: shift.date,
      type: shift.type, start: shift.start, end: shift.end, breakMinutes: String(shift.breakMinutes), note: shift.note ?? '',
    }),
    [shift],
  )
  const [form, setForm] = useState<ShiftFormState>(initial)
  const [saveIssues, setSaveIssues] = useState<Conflict[]>([])
  const [saving, setSaving] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [candidates, setCandidates] = useState<Candidate[] | null>(null)
  const [candErr, setCandErr] = useState('')

  const emp = employees.find((e) => e.id === shift.employeeId)
  const b = brand(shift.brandId)
  const dirty = JSON.stringify(form) !== JSON.stringify(initial)
  const revision = weeks[shift.weekStart]?.revision

  useEffect(() => {
    let alive = true
    setCandidates(null)
    setCandErr('')
    api.eligible(shift.id).then((c) => alive && setCandidates(c)).catch((e) => alive && setCandErr(errorMessage(e)))
    return () => { alive = false }
  }, [shift.id, shift.employeeId, shift.date, shift.start, shift.end, shift.processId])

  const apply = async (patch: Parameters<typeof updateShift>[1], okTitle: string, okDescription?: string) => {
    if (saving) return
    setSaving(true)
    setSaveIssues([])
    try {
      const r = await updateShift(shift.id, patch)
      toast({ tone: r.warnings.length ? 'warning' : 'success', title: okTitle, description: r.warnings.length ? r.warnings[0].message : okDescription ?? `Saved to draft ${r.revision.version}.` })
      if (String(r.shift.id) !== shift.id) onSelect(String(r.shift.id))
    } catch (e) {
      if (e instanceof ApiError && e.issues.length) setSaveIssues(e.issues.map(mapIssue))
      toast({ tone: 'error', title: 'Change not saved', description: errorMessage(e) })
    } finally {
      setSaving(false)
    }
  }

  const save = () =>
    apply(
      {
        employeeId: form.employeeId || null, date: form.date, type: form.type, start: form.start, end: form.end, breakMinutes: Number(form.breakMinutes) || 0,
        teamId: form.teamId || undefined, podId: form.podId || null, brandId: form.brandId, processId: form.processId, note: form.note,
      },
      'Shift updated',
    )

  const shown = saveIssues.length ? saveIssues : shift.issues
  return (
    <>
      <SidePanel
        open
        onClose={onClose}
        width="w-[520px]"
        title={
          <span className="flex items-center gap-2">
            <span className={cn('size-2 rounded-full', shiftStyle[shift.type].dot)} aria-hidden="true" />
            {shift.type} shift
          </span>
        }
        subtitle={`${label(shift.date, { weekday: 'long', month: 'long', day: 'numeric' })} · ${shift.start}–${shift.end}${shift.overnight ? ' (+1 day)' : ''} · ${shift.paidHours}h paid`}
        footer={
          <>
            <Button variant="ghost" className="mr-auto text-destructive hover:bg-destructive/10 hover:text-destructive" onClick={() => setConfirmDelete(true)}>
              <Trash2 /> Remove from draft
            </Button>
            {shift.employeeId && (
              <Button variant="outline" disabled={saving} onClick={() => apply({ employeeId: null }, 'Shift released to open shifts', 'Coverage for this day has decreased.')}>
                <UserMinus /> Release
              </Button>
            )}
            <Button disabled={!dirty || saving} onClick={save}>
              {saving ? <Loader2 className="animate-spin" /> : <Check />} Save changes
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-5 p-5">
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge tone={shift.status === 'Published' ? 'success' : 'warning'} dot>{shift.status === 'Published' ? 'Published' : 'Unpublished change'}</Badge>
            {b && <Badge><BrandMark color={b.color} /> {b.name}</Badge>}
            {!shift.employeeId && <Badge tone="danger">Unfilled</Badge>}
          </div>

          {shown.length > 0 && (
            <div className="flex flex-col gap-1.5">
              {shown.map((c, i) => (
                <div key={c.kind + i} className={cn('flex items-start gap-2 rounded-md border px-3 py-2 text-[13px]', c.severity === 'error' ? 'border-destructive/25 bg-destructive/5 text-destructive' : 'border-warning/35 bg-warning/8 text-warning-foreground')}>
                  {c.severity === 'error' ? <OctagonAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" /> : <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />}
                  {c.message}
                </div>
              ))}
            </div>
          )}

          {emp && (
            <button type="button" onClick={() => openProfile(emp.id)} className="flex items-center gap-3 rounded-lg border border-border p-3 text-left transition-colors hover:bg-muted">
              <Avatar name={emp.name} tone={emp.tone} size="lg" />
              <div className="flex min-w-0 flex-1 flex-col">
                <span className="text-sm font-medium text-foreground">{emp.name}</span>
                <span className="text-xs text-muted-foreground">{emp.designation} · {emp.team ?? 'No team'} / {emp.pod} · {emp.empId}</span>
              </div>
              <ArrowUpRight className="size-4 text-muted-foreground" aria-hidden="true" />
            </button>
          )}

          <section className="flex flex-col gap-3">
            <h3 className="text-[11px] font-medium tracking-wide text-muted-foreground uppercase">Shift details</h3>
            <ShiftFields value={form} onChange={setForm} />
          </section>

          <section className="flex flex-col gap-2">
            <div className="flex items-center justify-between">
              <h3 className="text-[11px] font-medium tracking-wide text-muted-foreground uppercase">{shift.employeeId ? 'Eligible replacements' : 'Eligible employees'}</h3>
              <span className="text-[11px] text-muted-foreground">Authorised, qualified and free</span>
            </div>
            {candidates === null && !candErr && <p className="flex items-center gap-2 text-xs text-muted-foreground"><Loader2 className="size-3 animate-spin" /> Checking eligibility…</p>}
            {candErr && <p className="text-xs text-destructive">{candErr}</p>}
            {candidates?.length === 0 && <p className="text-xs text-muted-foreground">No employee is eligible for this shift.</p>}
            <ul className="flex flex-col gap-1.5">
              {(candidates ?? []).slice(0, 5).map((c) => {
                const e = employees.find((x) => x.id === String(c.employee_id))
                return (
                  <li key={c.employee_id} className="flex items-center gap-2.5 rounded-md border border-border p-2.5">
                    <Avatar name={c.name} tone={e?.tone ?? 0} size="sm" />
                    <div className="flex min-w-0 flex-1 flex-col">
                      <span className="truncate text-[13px] font-medium text-foreground">{c.name}</span>
                      <span className="flex items-center gap-1 truncate text-[11px] text-muted-foreground">
                        {c.warnings.length === 0 ? <><Check className="size-3 text-success" aria-hidden="true" /> Fully eligible · {c.week_hours.toFixed(0)}h this week</> : <><AlertTriangle className="size-3 text-warning" aria-hidden="true" /> {c.warnings[0].message}</>}
                      </span>
                    </div>
                    <Button size="sm" variant="outline" disabled={saving} onClick={() => apply({ employeeId: String(c.employee_id) }, `Assigned to ${c.name}`, `${shift.type} · ${process(shift.processId)?.name}`)}>
                      Assign
                    </Button>
                  </li>
                )
              })}
            </ul>
          </section>

          <section className="flex flex-col gap-2">
            <h3 className="text-[11px] font-medium tracking-wide text-muted-foreground uppercase">Roster revision</h3>
            {revision ? (
              <ol className="flex flex-col gap-2.5 border-l border-border pl-4">
                <li className="relative text-xs text-muted-foreground">
                  <span className="absolute top-1 -left-[19.5px] size-2 rounded-full border-2 border-card bg-primary" aria-hidden="true" />
                  <span className="flex items-center gap-1.5 text-foreground"><Clock className="size-3" aria-hidden="true" /> {revision.status === 'Published' ? `Published in ${revision.version}` : `In ${revision.version} (${revision.status.toLowerCase()})`}</span>
                  {revision.status === 'Published' ? `${revision.published_by} · ${stamp(revision.published_at)}` : `Last edited by ${revision.last_edited_by ?? revision.created_by} · ${stamp(revision.created_at)} created`}
                </li>
                {shift.note && (
                  <li className="relative text-xs text-muted-foreground">
                    <span className="absolute top-1 -left-[19.5px] size-2 rounded-full border-2 border-card bg-muted-foreground/40" aria-hidden="true" />
                    <span className="flex items-center gap-1.5 text-foreground"><CircleDashed className="size-3" aria-hidden="true" /> Note</span>
                    {shift.note}
                  </li>
                )}
              </ol>
            ) : <p className="text-xs text-muted-foreground">No revision information.</p>}
          </section>
        </div>
      </SidePanel>
      <Modal
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        size="sm"
        title="Remove this shift from the draft?"
        icon={<span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-destructive/10 text-destructive"><X className="size-4.5" /></span>}
        description="The shift is removed from the draft roster only. If this week is already published, the published schedule is unchanged until you publish the draft."
        footer={
          <>
            <Button variant="outline" onClick={() => setConfirmDelete(false)}>Cancel</Button>
            <Button
              variant="destructive"
              disabled={saving}
              onClick={async () => {
                setSaving(true)
                try {
                  await removeShift(shift.id)
                  toast({ tone: 'success', title: 'Shift removed from draft' })
                  setConfirmDelete(false)
                  onClose()
                } catch (e) {
                  toast({ tone: 'error', title: 'Could not remove shift', description: errorMessage(e) })
                } finally {
                  setSaving(false)
                }
              }}
            >
              Remove shift
            </Button>
          </>
        }
      />
    </>
  )
}
