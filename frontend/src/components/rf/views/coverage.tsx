'use client'

import { useCallback, useEffect, useState } from 'react'
import { Check, Inbox, Loader2, OctagonAlert } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { TODAY, addDays, label, rangeLabel, startOfWeek } from '@/lib/date'
import { errorMessage, useLookups, useStore } from '@/lib/store'
import { api, type ApiCoverage, type Candidate } from '@/lib/api'
import { mapShift } from '@/lib/mappers'
import { Avatar, BrandMark, Card, CardHeader, EmptyState, Select, Tabs, TextField } from '../primitives'

export function CoverageView() {
  const { teams, pods, brands, processes, employees, updateShift, toast, activity } = useStore()
  const { brand, process } = useLookups()
  const [anchor, setAnchor] = useState(TODAY)
  const [span, setSpan] = useState<'week' | 'day'>('week')
  const [team, setTeam] = useState('all')
  const [pod, setPod] = useState('all')
  const [brandF, setBrandF] = useState('all')
  const [processF, setProcessF] = useState('all')
  const [data, setData] = useState<ApiCoverage | null>(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [expanded, setExpanded] = useState<string | null>(null)
  const [cands, setCands] = useState<Record<string, Candidate[] | 'loading' | string>>({})
  const [assigning, setAssigning] = useState<string | null>(null)

  const start = span === 'week' ? startOfWeek(anchor) : anchor
  const end = span === 'week' ? addDays(start, 6) : anchor

  const load = useCallback(async () => {
    setLoading(true)
    try {
      setData(await api.coverage({ start, end, team_id: team === 'all' ? undefined : team, pod_id: pod === 'all' ? undefined : pod, brand_id: brandF === 'all' ? undefined : brandF, process_id: processF === 'all' ? undefined : processF }))
      setError('')
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setLoading(false)
    }
  }, [start, end, team, pod, brandF, processF])
  useEffect(() => { load() }, [load, activity[0]?.id])

  const expand = async (id: string) => {
    if (expanded === id) return setExpanded(null)
    setExpanded(id)
    setCands((c) => ({ ...c, [id]: 'loading' }))
    try {
      setCands((c) => ({ ...c, [id]: [] }))
      const r = await api.eligible(id)
      setCands((c) => ({ ...c, [id]: r }))
    } catch (e) {
      setCands((c) => ({ ...c, [id]: errorMessage(e) }))
    }
  }

  const assign = async (shiftId: string, c: Candidate) => {
    if (assigning) return
    setAssigning(shiftId)
    try {
      const r = await updateShift(shiftId, { employeeId: String(c.employee_id) })
      toast({ tone: r.warnings.length ? 'warning' : 'success', title: `${c.name} assigned`, description: `Saved to draft ${r.revision.version}. Publish the roster to make it visible to employees.` })
      setExpanded(null)
      await load()
    } catch (e) {
      toast({ tone: 'error', title: 'Could not assign', description: errorMessage(e) })
    } finally {
      setAssigning(null)
    }
  }

  const cellTone = (state: 'under' | 'ok' | 'over', pct: number) => (state === 'over' ? 'bg-primary/12 text-primary' : pct >= 100 ? 'bg-success/15 text-success' : pct >= 80 ? 'bg-warning/15 text-warning-foreground' : 'bg-destructive/12 text-destructive')
  const open = (data?.open_shifts ?? []).map(mapShift)
  const procName = (id: number) => processes.find((p) => p.id === String(id))?.name ?? 'Process'

  return (
    <div className="flex flex-col gap-5 p-6">
      <div className="flex flex-wrap items-end gap-2">
        <Tabs tabs={[{ value: 'week', label: 'Week' }, { value: 'day', label: 'Day' }]} value={span} onChange={setSpan} />
        <TextField label="Date" type="date" value={anchor} onChange={(e) => e.target.value && setAnchor(e.target.value)} className="w-40" />
        <Select label="Team" value={team} onChange={(v) => { setTeam(v); setPod('all') }} options={[{ value: 'all', label: 'All teams' }, ...teams.map((t) => ({ value: String(t.id), label: t.name }))]} className="w-44" />
        <Select label="Pod" value={pod} onChange={setPod} options={[{ value: 'all', label: 'All pods' }, ...pods.filter((p) => team === 'all' || String(p.team_id) === team).map((p) => ({ value: String(p.id), label: p.name }))]} className="w-36" />
        <Select label="Brand" value={brandF} onChange={(v) => { setBrandF(v); setProcessF('all') }} options={[{ value: 'all', label: 'All brands' }, ...brands.map((b) => ({ value: b.id, label: b.name }))]} className="w-40" />
        <Select label="Process" value={processF} onChange={setProcessF} options={[{ value: 'all', label: 'All processes' }, ...processes.filter((p) => brandF === 'all' || p.brandId === brandF).map((p) => ({ value: p.id, label: p.name }))]} className="w-44" />
        {loading && <Loader2 className="mb-2 size-4 animate-spin text-muted-foreground" aria-label="Loading" />}
      </div>
      {error && <p role="alert" className="flex items-center gap-2 rounded-md border border-destructive/25 bg-destructive/5 px-3 py-2 text-[13px] text-destructive"><OctagonAlert className="size-4" /> {error} <Button size="sm" variant="outline" className="ml-auto" onClick={load}>Retry</Button></p>}

      {data && (
        <div className="grid grid-cols-4 gap-px overflow-hidden rounded-lg border border-border bg-border">
          {[['Required seats', data.total_required], ['Assigned', data.total_assigned], ['Coverage', `${data.pct}%`], ['Open shifts', open.length]].map(([k, v]) => (
            <div key={String(k)} className="flex flex-col gap-0.5 bg-card p-3"><span className="text-[11px] text-muted-foreground">{k}</span><span className="text-lg font-semibold text-foreground tabular-nums">{v}</span></div>
          ))}
        </div>
      )}
      {data?.note && <p className="text-xs text-muted-foreground">{data.note}</p>}

      <Card>
        <CardHeader title="Coverage heatmap" description={`Assigned vs required by process · ${rangeLabel(start, end)} · ${data?.understaffed.length ?? 0} understaffed, ${data?.overstaffed.length ?? 0} overstaffed process-days`} />
        <div className="overflow-x-auto px-4 pb-4">
          <table className="w-full border-separate border-spacing-1 text-[13px]">
            <thead>
              <tr>
                <th className="w-56 text-left text-[11px] font-medium text-muted-foreground uppercase">Process</th>
                {(data?.dates ?? []).map((d) => <th key={d} className={cn('text-center text-[11px] font-medium', d === TODAY ? 'text-primary' : 'text-muted-foreground')}>{label(d, { weekday: 'short', day: 'numeric' })}</th>)}
                <th className="text-right text-[11px] font-medium text-muted-foreground uppercase">Total</th>
              </tr>
            </thead>
            <tbody>
              {(data?.rows ?? []).map((r) => {
                const b = brand(String(r.process.brand_id))
                return (
                  <tr key={r.process.id}>
                    <td className="py-1 pr-2"><span className="flex items-center gap-2">{b && <BrandMark color={b.color} />}<span className="truncate text-foreground">{r.process.name}</span><span className="text-[11px] text-muted-foreground">{b?.code}</span></span></td>
                    {data!.dates.map((d) => { const c = r.cells[d]; return <td key={d} className={cn('rounded-md py-2 text-center font-mono text-xs tabular-nums', cellTone(c.state, c.pct))} title={`${c.pct}%${c.state === 'over' ? ' · overstaffed' : ''}${c.open ? ` · ${c.open} open` : ''}`}>{c.assigned}/{c.required}</td> })}
                    <td className="text-right font-mono text-xs font-medium text-foreground tabular-nums">{r.pct}%</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          {data && !data.rows.length && <p className="py-6 text-center text-sm text-muted-foreground">No active processes match these filters.</p>}
        </div>
      </Card>

      <Card>
        <CardHeader title="Open shifts" description="Suggested employees are authorised, qualified, available and not on leave" />
        {open.length === 0 ? (
          <EmptyState icon={<Check />} title="Every shift is covered" description="New gaps appear here when leave is approved or shifts are released." />
        ) : (
          <ul className="divide-y divide-border border-t border-border">
            {open.map((s) => {
              const isOpen = expanded === s.id
              const state = cands[s.id]
              const list = Array.isArray(state) ? state.slice(0, 3) : []
              return (
                <li key={s.id} className="flex flex-col">
                  <div className="flex items-center gap-4 px-4 py-3">
                    <span className="flex size-8 items-center justify-center rounded-md border border-dashed border-destructive/40 text-destructive"><Inbox className="size-4" aria-hidden="true" /></span>
                    <div className="flex min-w-0 flex-1 flex-col">
                      <span className="text-[13px] font-medium text-foreground">{label(s.date, { weekday: 'long', month: 'short', day: 'numeric' })} · {s.type} {s.start}–{s.end}</span>
                      <span className="text-xs text-muted-foreground">{brand(s.brandId)?.name} / {process(s.processId)?.name}{s.note ? ` · ${s.note}` : ''}</span>
                    </div>
                    <Button size="sm" variant="outline" onClick={() => expand(s.id)} aria-expanded={isOpen}>{isOpen ? 'Hide' : 'Find cover'}</Button>
                  </div>
                  {isOpen && (
                    <div className="grid grid-cols-3 gap-3 bg-subtle px-4 py-3">
                      {state === 'loading' && <p className="col-span-3 flex items-center gap-2 text-xs text-muted-foreground"><Loader2 className="size-3 animate-spin" /> Checking eligibility…</p>}
                      {typeof state === 'string' && state !== 'loading' && <p className="col-span-3 text-xs text-destructive">{state}</p>}
                      {list.map((c) => (
                        <div key={c.employee_id} className="flex flex-col gap-2 rounded-lg border border-border bg-card p-3">
                          <div className="flex items-center gap-2"><Avatar name={c.name} tone={employees.find((e) => e.id === String(c.employee_id))?.tone ?? 0} size="sm" /><span className="flex-1 truncate text-[13px] font-medium text-foreground">{c.name}</span></div>
                          <ul className="flex flex-col gap-0.5">
                            {c.reasons.map((r) => <li key={r.text} className={cn('text-[11px]', r.ok ? 'text-muted-foreground' : 'text-warning-foreground')}>{r.ok ? '✓' : '!'} {r.text}</li>)}
                            {c.warnings.map((w) => <li key={w.message} className="text-[11px] text-warning-foreground">! {w.message}</li>)}
                          </ul>
                          <Button size="sm" disabled={assigning === s.id} onClick={() => assign(s.id, c)}>Assign to draft</Button>
                        </div>
                      ))}
                      {Array.isArray(state) && !list.length && <p className="col-span-3 text-xs text-muted-foreground">No eligible employee is free for this shift.</p>}
                    </div>
                  )}
                </li>
              )
            })}
          </ul>
        )}
      </Card>
      {data && (data.understaffed.length > 0) && (
        <Card>
          <CardHeader title="Understaffed" description={`${data.understaffed.length} process-day(s) below the required headcount`} />
          <ul className="divide-y divide-border border-t border-border text-[13px]">
            {data.understaffed.slice(0, 12).map((u) => <li key={u.process_id + u.date} className="flex justify-between px-4 py-2"><span className="text-foreground">{procName(u.process_id)}</span><span className="text-muted-foreground">{label(u.date, { weekday: 'short', month: 'short', day: 'numeric' })} · {u.assigned}/{u.required}</span></li>)}
          </ul>
        </Card>
      )}
    </div>
  )
}
