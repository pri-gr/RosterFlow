'use client'

import { useEffect, useState } from 'react'
import { AlertTriangle, ArrowRight, Check, CheckCircle2, Clock, Loader2, ShieldCheck, X, XCircle } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { diffDays, label, rangeLabel } from '@/lib/date'
import { errorMessage, useLookups, useStore } from '@/lib/store'
import { api, type ApiLeave, type Candidate } from '@/lib/api'
import { Avatar, Badge, LeaveStatusBadge, Modal, SidePanel, coverageTone, leaveTypeTone } from '../primitives'

const dayLabel = (d: string) => label(d, { weekday: 'short', month: 'short', day: 'numeric' })

export function LeaveReviewPanel({ leaveId, onClose }: { leaveId: string | null; onClose: () => void }) {
  const { leaves } = useStore()
  const leave = leaves.find((l) => l.id === leaveId)
  if (!leave) return null
  return <Inner key={leave.id} leaveId={leave.id} onClose={onClose} />
}

type Affected = NonNullable<ApiLeave['conflicting_shifts']>[number] & { before?: { assigned: number; required: number }; candidates?: Candidate[] }

function Inner({ leaveId, onClose }: { leaveId: string; onClose: () => void }) {
  const { leaves, employees, decideLeave, releaseLeaveShifts, updateShift, refreshOrg, toast } = useStore()
  const { process, brand } = useLookups()
  const leave = leaves.find((l) => l.id === leaveId)!
  const emp = employees.find((e) => e.id === leave.employeeId)!
  const [dialog, setDialog] = useState<'approve' | 'reject' | null>(null)
  const [handling, setHandling] = useState<'reassign' | 'release' | 'keep'>('reassign')
  const [note, setNote] = useState('')
  const [saving, setSaving] = useState(false)
  const [affected, setAffected] = useState<Affected[] | null>(null)
  const [loadError, setLoadError] = useState('')
  const [picks, setPicks] = useState<Record<string, string>>({})

  // Affected shifts, coverage impact and eligible replacements all come from the server.
  useEffect(() => {
    let alive = true
    ;(async () => {
      try {
        const detail = await api.timeOffDetail(leaveId)
        const shiftsInLeave = detail.conflicting_shifts ?? []
        const rows: Affected[] = await Promise.all(
          shiftsInLeave.map(async (s) => {
            const [cov, candidates] = await Promise.all([
              api.coverage({ start: s.date, end: s.date, process_id: String(s.process_id) }),
              api.eligible(s.id).catch(() => [] as Candidate[]),
            ])
            const cell = cov.rows[0]?.cells[s.date]
            return { ...s, before: cell ? { assigned: cell.assigned, required: cell.required } : undefined, candidates: candidates.slice(0, 3) }
          }),
        )
        if (!alive) return
        setAffected(rows)
        setPicks(Object.fromEntries(rows.map((r) => [String(r.id), r.candidates?.[0] ? String(r.candidates[0].employee_id) : ''])))
      } catch (e) {
        if (alive) setLoadError(errorMessage(e))
      }
    })()
    return () => { alive = false }
  }, [leaveId, leave.status])

  const list = affected ?? []
  const pending = leave.status === 'Pending'
  const nDays = diffDays(leave.start, leave.end) + 1

  const approve = async () => {
    if (saving) return
    setSaving(true)
    try {
      await decideLeave(leave.id, 'Approved', note)
      let moved = 0
      let failed = 0
      if (list.length && handling === 'release') moved = (await releaseLeaveShifts(leave.id)).released
      else if (list.length && handling === 'reassign') {
        for (const s of list) {
          const pick = picks[String(s.id)]
          try {
            await updateShift(String(s.id), { employeeId: pick || null })
            if (pick) moved++
          } catch {
            failed++
          }
        }
      }
      await refreshOrg() // leave balances changed
      toast({
        tone: failed ? 'warning' : 'success',
        title: `Leave approved for ${emp.name}`,
        description: list.length
          ? handling === 'reassign'
            ? `${moved} of ${list.length} shift(s) reassigned in the draft roster${failed ? `; ${failed} could not be reassigned and still need attention` : ''}.`
            : handling === 'release'
              ? `${moved} shift(s) moved to open shifts in the draft roster.`
              : `${list.length} shift(s) kept and flagged as conflicts until resolved.`
          : undefined,
      })
      setDialog(null)
      onClose()
    } catch (e) {
      toast({ tone: 'error', title: 'Could not approve request', description: errorMessage(e) })
    } finally {
      setSaving(false)
    }
  }

  const reject = async () => {
    if (saving) return
    setSaving(true)
    try {
      await decideLeave(leave.id, 'Rejected', note)
      toast({ tone: 'info', title: 'Request rejected', description: 'The decision and your note are saved in the request history. Assigned shifts are unchanged.' })
      setDialog(null)
      onClose()
    } catch (e) {
      toast({ tone: 'error', title: 'Could not reject request', description: errorMessage(e) })
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      <SidePanel
        open
        onClose={onClose}
        width="w-[520px]"
        title="Time-off request"
        subtitle={`Submitted ${label(leave.requestedOn, { month: 'short', day: 'numeric', year: 'numeric' })} · request #${leave.id}`}
        footer={
          pending ? (
            <>
              <span className="mr-auto text-xs text-muted-foreground">Approval is an explicit manager decision.</span>
              <Button variant="outline" onClick={() => setDialog('reject')}>
                <X /> Reject
              </Button>
              <Button onClick={() => setDialog('approve')}>
                <Check /> Review & approve
              </Button>
            </>
          ) : (
            <Button variant="outline" onClick={onClose}>
              Close
            </Button>
          )
        }
      >
        <div className="flex flex-col gap-5 p-5">
          <div className="flex items-center gap-3">
            <Avatar name={emp.name} tone={emp.tone} size="lg" />
            <div className="flex min-w-0 flex-1 flex-col">
              <span className="text-sm font-semibold text-foreground">{emp.name}</span>
              <span className="text-xs text-muted-foreground">
                {emp.designation} · {emp.pod}
              </span>
            </div>
            <LeaveStatusBadge status={leave.status} />
          </div>

          <dl className="grid grid-cols-3 gap-px overflow-hidden rounded-lg border border-border bg-border">
            {[
              ['Type', <Badge key="t" tone={leaveTypeTone[leave.type]}>{leave.type}</Badge>],
              ['Dates', rangeLabel(leave.start, leave.end)],
              ['Duration', `${nDays} day${nDays > 1 ? 's' : ''}`],
              ['Annual balance', `${emp.annualBalance} days`],
              ['Comp-off balance', `${emp.compOff} days`],
              ['Shifts affected', affected ? String(list.length) : '…'],
            ].map(([k, v]) => (
              <div key={String(k)} className="flex flex-col gap-1 bg-card p-3">
                <dt className="text-[11px] text-muted-foreground">{k}</dt>
                <dd className="text-[13px] font-medium text-foreground">{v}</dd>
              </div>
            ))}
          </dl>

          <div className="rounded-lg bg-muted px-3 py-2.5">
            <p className="text-[11px] font-medium text-muted-foreground">Reason</p>
            <p className="mt-0.5 text-[13px] leading-relaxed text-foreground">{leave.reason || 'No reason given'}</p>
            {leave.decisionNote && <p className="mt-1.5 text-xs text-muted-foreground">Decision note: {leave.decisionNote}</p>}
          </div>

          <section className="flex flex-col gap-2">
            <h3 className="text-[11px] font-medium tracking-wide text-muted-foreground uppercase">Existing assignments & coverage impact</h3>
            {loadError && <p className="text-xs text-destructive">{loadError}</p>}
            {!affected && !loadError && <p className="flex items-center gap-2 text-xs text-muted-foreground"><Loader2 className="size-3 animate-spin" /> Checking the roster…</p>}
            {affected && list.length === 0 && (
              <div className="flex items-center gap-2 rounded-md border border-success/25 bg-success/5 px-3 py-2.5 text-[13px] text-success">
                <ShieldCheck className="size-4" aria-hidden="true" /> No shifts are assigned during this period. Approving has no coverage impact.
              </div>
            )}
            {list.length > 0 && (
              <ul className="flex flex-col gap-2">
                {list.map((s) => {
                  const p = process(String(s.process_id))
                  const after = s.before ? { assigned: Math.max(0, s.before.assigned - 1), required: s.before.required } : undefined
                  const pct = after && after.required ? Math.round((after.assigned / after.required) * 100) : 100
                  return (
                    <li key={s.id} className="rounded-lg border border-border">
                      <div className="flex items-center justify-between gap-3 px-3 py-2.5">
                        <div className="flex flex-col">
                          <span className="text-[13px] font-medium text-foreground">{dayLabel(s.date)}</span>
                          <span className="text-xs text-muted-foreground">{s.shift_type} {s.start_time}–{s.end_time} · {brand(String(s.brand_id))?.code} / {p?.name}</span>
                        </div>
                        {s.before && after && (
                          <span className="flex items-center gap-1.5 font-mono text-xs tabular-nums">
                            <span className="text-muted-foreground">{s.before.assigned}/{s.before.required}</span>
                            <ArrowRight className="size-3 text-muted-foreground" aria-hidden="true" />
                            <span className={cn('font-medium', coverageTone(pct))}>{after.assigned}/{after.required}</span>
                          </span>
                        )}
                      </div>
                      <div className="flex flex-col gap-1.5 border-t border-border bg-subtle px-3 py-2.5">
                        <span className="text-[11px] font-medium text-muted-foreground">Eligible replacements (authorised, qualified, free)</span>
                        {s.candidates?.length ? (
                          <div className="flex flex-wrap gap-1.5">
                            {s.candidates.map((c) => {
                              const id = String(c.employee_id)
                              return (
                                <button
                                  key={id}
                                  type="button"
                                  aria-pressed={picks[String(s.id)] === id}
                                  onClick={() => setPicks((prev) => ({ ...prev, [String(s.id)]: prev[String(s.id)] === id ? '' : id }))}
                                  className={cn('flex items-center gap-1.5 rounded-full border py-0.5 pr-2.5 pl-0.5 text-xs transition-colors', picks[String(s.id)] === id ? 'border-primary bg-accent text-accent-foreground' : 'border-border bg-card text-foreground hover:bg-muted')}
                                >
                                  <Avatar name={c.name} tone={employees.find((e) => e.id === id)?.tone ?? 0} size="xs" />
                                  {c.name}
                                  <span className="font-mono text-[10px] text-muted-foreground">{c.week_hours.toFixed(0)}h</span>
                                </button>
                              )
                            })}
                          </div>
                        ) : (
                          <span className="flex items-center gap-1.5 text-xs text-warning-foreground"><AlertTriangle className="size-3" aria-hidden="true" /> No eligible replacement available</span>
                        )}
                      </div>
                    </li>
                  )
                })}
              </ul>
            )}
          </section>

          <section className="flex flex-col gap-2">
            <h3 className="text-[11px] font-medium tracking-wide text-muted-foreground uppercase">Approval history</h3>
            <ol className="flex flex-col gap-3 border-l border-border pl-4">
              {leave.history.map((h, i) => (
                <li key={i} className="relative flex flex-col text-xs">
                  <span
                    className={cn(
                      'absolute top-1 -left-[19.5px] size-2 rounded-full border-2 border-card',
                      h.action.startsWith('Approved') || h.action === 'Acknowledged' ? 'bg-success' : h.action.startsWith('Rejected') ? 'bg-destructive' : 'bg-muted-foreground/50',
                    )}
                    aria-hidden="true"
                  />
                  <span className="text-foreground">{h.action}</span>
                  <span className="text-muted-foreground">
                    {h.by} · {label(h.at, { month: 'short', day: 'numeric' })}
                  </span>
                  {h.note && <span className="mt-0.5 text-muted-foreground italic">“{h.note}”</span>}
                </li>
              ))}
              {pending && (
                <li className="relative flex flex-col text-xs">
                  <span className="absolute top-1 -left-[19.5px] size-2 rounded-full border-2 border-warning bg-card" aria-hidden="true" />
                  <span className="flex items-center gap-1 text-warning-foreground">
                    <Clock className="size-3" aria-hidden="true" /> Awaiting manager decision
                  </span>
                </li>
              )}
            </ol>
          </section>
        </div>
      </SidePanel>

      <Modal
        open={dialog === 'approve'}
        onClose={() => setDialog(null)}
        title={`Approve ${leave.type.toLowerCase()} leave for ${emp.name}?`}
        icon={
          <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-success/10 text-success">
            <CheckCircle2 className="size-4.5" />
          </span>
        }
        description={`${rangeLabel(leave.start, leave.end)} · ${nDays} day${nDays > 1 ? 's' : ''}. ${list.length ? `${list.length} assigned shift(s) overlap this request.` : 'No shifts overlap this request.'}`}
        footer={
          <>
            <Button variant="outline" onClick={() => setDialog(null)}>
              Cancel
            </Button>
            <Button disabled={saving || !affected} onClick={approve}>{saving ? 'Saving…' : 'Confirm approval'}</Button>
          </>
        }
      >
        <div className="flex flex-col gap-4">
        {list.length > 0 && (
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-2 text-xs font-medium text-foreground">Overlapping shifts</legend>
            {[
              { v: 'reassign' as const, t: 'Reassign to selected replacements', d: `${Object.values(picks).filter(Boolean).length} of ${list.length} shifts have a replacement selected; the rest go to open shifts.` },
              { v: 'release' as const, t: 'Release all to Open shifts', d: 'Assign backups later from Coverage.' },
              { v: 'keep' as const, t: 'Keep shifts assigned and flag conflicts', d: 'Not recommended — the roster cannot be validated until resolved.' },
            ].map((o) => (
              <label key={o.v} className={cn('flex cursor-pointer items-start gap-2.5 rounded-md border p-3 transition-colors', handling === o.v ? 'border-primary bg-accent/50' : 'border-border hover:bg-muted')}>
                <input type="radio" name="approve-handling" checked={handling === o.v} onChange={() => setHandling(o.v)} className="mt-0.5 accent-primary" />
                <span className="flex flex-col gap-0.5">
                  <span className="text-[13px] font-medium text-foreground">{o.t}</span>
                  <span className="text-xs text-muted-foreground">{o.d}</span>
                </span>
              </label>
            ))}
          </fieldset>
        )}
        <label className="flex flex-col gap-1.5">
          <span className="text-xs font-medium text-foreground">Decision note (optional, saved in the history)</span>
          <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} maxLength={500} className="resize-none rounded-md border border-input bg-card px-3 py-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/20" />
        </label>
        </div>
      </Modal>

      <Modal
        open={dialog === 'reject'}
        onClose={() => setDialog(null)}
        size="sm"
        title="Reject this request?"
        icon={
          <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-destructive/10 text-destructive">
            <XCircle className="size-4.5" />
          </span>
        }
        description="The decision is recorded in the request history. Their assigned shifts stay unchanged."
        footer={
          <>
            <Button variant="outline" onClick={() => setDialog(null)}>
              Cancel
            </Button>
            <Button variant="destructive" disabled={saving} onClick={reject}>
              {saving ? 'Saving…' : 'Reject request'}
            </Button>
          </>
        }
      >
        <label className="flex flex-col gap-1.5">
          <span className="text-xs font-medium text-foreground">Decision note (saved in the history)</span>
          <textarea
            value={note}
            onChange={(e) => setNote(e.target.value)}
            rows={3}
            placeholder="e.g. Fraud Review is below minimum coverage on these dates."
            className="resize-none rounded-md border border-input bg-card px-3 py-2 text-sm outline-none placeholder:text-muted-foreground/70 focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/20"
          />
        </label>
      </Modal>
    </>
  )
}
