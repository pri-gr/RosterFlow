'use client'

import { useEffect, useMemo, useState } from 'react'
import { Loader2, Mail, MapPin, Pencil, Phone, Plus, Power } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { TODAY, addDays, label, rangeLabel, startOfWeek } from '@/lib/date'
import { errorMessage, useLookups, useStore } from '@/lib/store'
import { weeklyHours } from '@/lib/roster'
import { api, type ApiEmployeeProfile } from '@/lib/api'
import { stamp } from '@/lib/mappers'
import { Avatar, Badge, BrandMark, Card, LeaveStatusBadge, Modal, PageHeader, SearchInput, Select, SidePanel, shiftStyle } from '../primitives'
import type { ShiftType, LeaveStatus } from '@/lib/types'
import { EmployeeForm } from './employee-form'

const statusTone = { Active: 'success', Probation: 'warning', 'On leave': 'primary', Inactive: 'neutral' } as const
const SORTS = [
  { value: 'name', label: 'Name A–Z' }, { value: 'code', label: 'Employee ID' }, { value: 'hours', label: 'Contract hours' }, { value: 'joined', label: 'Newest first' },
]

export function PeopleView() {
  const { employees, shifts, profileId, openProfile, teams, pods, brands, loadSchedule } = useStore()
  const { brand } = useLookups()
  const [q, setQ] = useState('')
  const [team, setTeam] = useState('all')
  const [pod, setPod] = useState('all')
  const [brandF, setBrandF] = useState('all')
  const [status, setStatus] = useState('all')
  const [sort, setSort] = useState('name')
  const [form, setForm] = useState<'new' | null>(null)

  useEffect(() => { // this-week hours are read from the roster in MySQL
    const wk = startOfWeek(TODAY)
    loadSchedule(wk, addDays(wk, 6)).catch(() => undefined)
  }, [loadSchedule])

  const list = useMemo(() => {
    const term = q.toLowerCase()
    const out = employees.filter(
      (e) =>
        (team === 'all' || e.teamId === team) && (pod === 'all' || e.podId === pod) && (brandF === 'all' || e.authorizedBrandIds?.includes(brandF)) &&
        (status === 'all' || e.status === status) && (!q || `${e.name} ${e.empId} ${e.designation} ${e.email}`.toLowerCase().includes(term)),
    )
    const cmp: Record<string, (a: (typeof out)[number], b: (typeof out)[number]) => number> = {
      name: (a, b) => a.name.localeCompare(b.name), code: (a, b) => a.empId.localeCompare(b.empId),
      hours: (a, b) => b.contractHours - a.contractHours, joined: (a, b) => b.joined.localeCompare(a.joined),
    }
    return [...out].sort(cmp[sort])
  }, [employees, team, pod, brandF, status, q, sort])

  return (
    <div className="flex flex-col">
      <PageHeader title="People" description={`${employees.filter((e) => e.active).length} active employees across ${pods.filter((p) => p.is_active).length} pods`} actions={<Button onClick={() => setForm('new')}><Plus className="size-4" /> Add employee</Button>}>
        <div className="flex flex-wrap items-center gap-2">
          <SearchInput value={q} onChange={setQ} placeholder="Search name, ID, email or role" label="Search people" className="w-64" />
          <Select label="Team" value={team} onChange={(v) => { setTeam(v); setPod('all') }} options={[{ value: 'all', label: 'All teams' }, ...teams.map((t) => ({ value: String(t.id), label: t.name }))]} className="w-44" />
          <Select label="Pod" value={pod} onChange={setPod} options={[{ value: 'all', label: 'All pods' }, ...pods.filter((p) => team === 'all' || String(p.team_id) === team).map((p) => ({ value: String(p.id), label: p.name }))]} className="w-36" />
          <Select label="Brand" value={brandF} onChange={setBrandF} options={[{ value: 'all', label: 'All brands' }, ...brands.map((b) => ({ value: b.id, label: b.name }))]} className="w-40" />
          <Select label="Status" value={status} onChange={setStatus} options={['all', 'Active', 'Probation', 'On leave', 'Inactive'].map((s) => ({ value: s, label: s === 'all' ? 'All statuses' : s }))} className="w-36" />
          <Select label="Sort by" value={sort} onChange={setSort} options={SORTS} className="w-36" />
        </div>
      </PageHeader>
      <div className="p-6">
        {!employees.length && <p className="mb-4 rounded-lg border border-border bg-subtle px-4 py-3 text-xs text-muted-foreground">No employees yet. Create teams, pods, brands and processes under Organisation, then add employees.</p>}
        <Card>
          <table className="w-full text-[13px]">
            <thead>
              <tr className="border-b border-border bg-subtle text-left text-[11px] tracking-wide text-muted-foreground uppercase">
                <th className="px-4 py-2 font-medium">Employee</th><th className="px-4 py-2 font-medium">Team / pod</th><th className="px-4 py-2 font-medium">Brands</th>
                <th className="px-4 py-2 font-medium">Availability</th><th className="px-4 py-2 text-right font-medium">This week</th><th className="px-4 py-2 text-right font-medium">Leave bal.</th><th className="px-4 py-2 font-medium">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {list.map((e) => {
                const hrs = weeklyHours(e.id, TODAY, shifts)
                return (
                  <tr key={e.id} className={cn('cursor-pointer transition-colors hover:bg-muted/40', !e.active && 'opacity-60')} onClick={() => openProfile(e.id)}>
                    <td className="px-4 py-2.5">
                      <span className="flex items-center gap-2.5">
                        <Avatar name={e.name} tone={e.tone} size="sm" />
                        <span className="flex flex-col"><span className="font-medium text-foreground">{e.name}</span><span className="text-[11px] text-muted-foreground">{e.empId} · {e.designation}</span></span>
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-muted-foreground">{e.team ?? '—'}<span className="block text-[11px]">{e.pod}</span></td>
                    <td className="px-4 py-2.5">
                      <span className="flex flex-wrap gap-1">
                        {(e.authorizedBrandIds ?? []).map((id) => brand(id) && <span key={id} className="flex items-center gap-1 rounded border border-border px-1.5 py-0.5 text-[11px] text-foreground"><BrandMark color={brand(id)!.color} /> {brand(id)!.code}</span>)}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-muted-foreground">{e.availability}</td>
                    <td className={cn('px-4 py-2.5 text-right font-mono text-xs tabular-nums', hrs > e.contractHours ? 'text-destructive' : 'text-foreground')}>{hrs.toFixed(1)}/{e.contractHours}h</td>
                    <td className="px-4 py-2.5 text-right font-mono text-xs text-foreground tabular-nums">{e.annualBalance}d</td>
                    <td className="px-4 py-2.5"><Badge tone={statusTone[e.status]} dot>{e.status}</Badge></td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          {!list.length && <p className="px-4 py-10 text-center text-sm text-muted-foreground">No people match these filters.</p>}
        </Card>
      </div>
      <ProfilePanel id={profileId} onClose={() => openProfile(null)} />
      {form && <EmployeeForm employee={null} onClose={() => setForm(null)} onSaved={(id) => { setForm(null); openProfile(id) }} />}
    </div>
  )
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return <section className="flex flex-col gap-2"><h3 className="text-[11px] font-medium tracking-wide text-muted-foreground uppercase">{title}</h3>{children}</section>
}

function ProfilePanel({ id, onClose }: { id: string | null; onClose: () => void }) {
  const { employees, setView, refreshOrg, refreshActivity, toast, teams, activity } = useStore()
  const { brand, process } = useLookups()
  const e = employees.find((x) => x.id === id)
  const [profile, setProfile] = useState<ApiEmployeeProfile | null>(null)
  const [error, setError] = useState('')
  const [editing, setEditing] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const [busy, setBusy] = useState(false)

  // full profile (schedule, time-off history, activity) is read from the API; re-read when the employee or the activity feed changes
  useEffect(() => {
    if (!id) return
    let alive = true
    api.employee(id).then((p) => { if (alive) { setProfile(p); setError('') } }).catch((err) => alive && setError(errorMessage(err)))
    return () => { alive = false }
  }, [id, e?.status, e?.annualBalance, activity[0]?.id])

  if (!e) return null
  const toggleActive = async () => {
    setBusy(true)
    try {
      const r = e.active ? await api.deactivateEmployee(e.id) : await api.reactivateEmployee(e.id)
      await Promise.all([refreshOrg(), refreshActivity()])
      toast({ tone: 'success', title: e.active ? 'Employee deactivated' : 'Employee reactivated', description: e.active ? `Record kept. ${'upcoming_shifts_flagged' in r ? r.upcoming_shifts_flagged : 0} upcoming shift(s) will be flagged when validating the roster.` : undefined })
      setConfirm(false)
    } catch (err) {
      toast({ tone: 'error', title: 'Could not change status', description: errorMessage(err) })
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      <SidePanel
        open onClose={onClose} width="w-[500px]"
        title={<span className="flex items-center gap-3"><Avatar name={e.name} tone={e.tone} size="lg" /><span className="flex flex-col">{e.name}<span className="text-xs font-normal text-muted-foreground">{e.designation} · {e.empId}</span></span></span>}
        footer={<><Button variant="outline" onClick={() => setView('schedule')}>Open in schedule</Button><Button variant="outline" className="ml-auto" onClick={() => setEditing(true)}><Pencil /> Edit</Button><Button variant={e.active ? 'outline' : 'default'} onClick={() => (e.active ? setConfirm(true) : toggleActive())} disabled={busy}><Power /> {e.active ? 'Deactivate' : 'Reactivate'}</Button></>}
      >
        <div className="flex flex-col gap-5 p-5">
          <div className="flex items-center gap-2"><Badge tone={statusTone[e.status]} dot>{e.status}</Badge>{!e.active && <span className="text-xs text-muted-foreground">Record kept for history; cannot be scheduled.</span>}</div>
          <ul className="flex flex-col gap-1.5 text-[13px] text-foreground">
            <li className="flex items-center gap-2"><Mail className="size-3.5 text-muted-foreground" aria-hidden="true" /> {e.email}</li>
            <li className="flex items-center gap-2"><Phone className="size-3.5 text-muted-foreground" aria-hidden="true" /> {e.phone || 'No phone'}</li>
            <li className="flex items-center gap-2"><MapPin className="size-3.5 text-muted-foreground" aria-hidden="true" /> {e.location}{e.joined && <> · joined {label(e.joined, { month: 'short', year: 'numeric' })}</>}</li>
          </ul>
          <dl className="grid grid-cols-3 gap-px overflow-hidden rounded-lg border border-border bg-border">
            {[['Contract', `${e.contractHours}h/wk`], ['Availability', e.availability], ['Team', e.team ?? '—'], ['Pod', e.pod], ['Annual leave', `${e.annualBalance}d`], ['Comp-off', `${e.compOff}d`]].map(([k, v]) => (
              <div key={k} className="flex flex-col gap-0.5 bg-card p-3"><dt className="text-[11px] text-muted-foreground">{k}</dt><dd className="text-[13px] font-semibold text-foreground">{v}</dd></div>
            ))}
          </dl>
          <Section title="Home brand and brand access">
            <p className="text-xs text-muted-foreground">Home brand: <span className="font-medium text-foreground">{brand(e.homeBrandId || '')?.name || 'Not set'}</span></p>
            <ul className="flex flex-wrap gap-1.5">{(e.authorizedBrandIds ?? []).map((bid) => <li key={bid} className="rounded-md border border-border px-2 py-1 text-xs text-foreground">{brand(bid)?.name}</li>)}</ul>
            <p className="text-[11px] text-muted-foreground">Brand access allows working for that client. Process qualification is checked separately.</p>
          </Section>
          <Section title="Qualified processes">
            <ul className="flex flex-wrap gap-1.5">
              {e.assignments.map((a) => <li key={a.processId} className="flex items-center gap-1.5 rounded-md border border-border px-2 py-1 text-xs text-foreground"><BrandMark color={brand(a.brandId)?.color || 'chart-1'} /> {brand(a.brandId)?.code} / {process(a.processId)?.name}</li>)}
              {!e.assignments.length && <li className="text-xs text-muted-foreground">None</li>}
            </ul>
            {e.skills.length > 0 && <div className="flex flex-wrap gap-1">{e.skills.map((s) => <Badge key={s}>{s}</Badge>)}</div>}
          </Section>
          {error && <p className="text-xs text-destructive">{error}</p>}
          {!profile && !error && <p className="flex items-center gap-2 text-xs text-muted-foreground"><Loader2 className="size-3 animate-spin" /> Loading schedule and history…</p>}
          {profile && (
            <>
              <Section title="Upcoming shifts">
                <ul className="flex flex-col divide-y divide-border rounded-lg border border-border">
                  {profile.schedule.filter((s) => s.date >= TODAY).slice(0, 8).map((s) => (
                    <li key={s.id} className="flex items-center gap-2.5 px-3 py-2 text-[13px]">
                      <span className={cn('size-2 rounded-full', shiftStyle[(s.shift_type as ShiftType) in shiftStyle ? (s.shift_type as ShiftType) : 'Custom'].dot)} aria-hidden="true" />
                      <span className="w-24 text-foreground">{label(s.date, { weekday: 'short', month: 'short', day: 'numeric' })}</span>
                      <span className="flex-1 text-muted-foreground">{s.shift_type} {s.start_time}–{s.end_time}</span>
                      <span className="text-xs text-muted-foreground">{process(String(s.process_id))?.name} · {s.status}</span>
                    </li>
                  ))}
                  {!profile.schedule.some((s) => s.date >= TODAY) && <li className="px-3 py-3 text-xs text-muted-foreground">No upcoming shifts.</li>}
                </ul>
              </Section>
              <Section title="Time off">
                <ul className="flex flex-col gap-2">
                  {profile.time_off.map((l) => (
                    <li key={l.id} className="flex items-center justify-between text-[13px]">
                      <span className="text-foreground">{l.leave_type} · <span className="text-muted-foreground">{rangeLabel(l.start_date, l.end_date)}</span></span>
                      <LeaveStatusBadge status={l.status as LeaveStatus} />
                    </li>
                  ))}
                  {!profile.time_off.length && <li className="text-xs text-muted-foreground">No requests.</li>}
                </ul>
              </Section>
              <Section title="Activity">
                <ul className="flex flex-col gap-2 border-l border-border pl-3">
                  {profile.activity.slice(0, 8).map((a) => <li key={a.id} className="text-xs text-muted-foreground"><span className="text-foreground">{a.event}</span> · {a.actor} · {stamp(a.at)}{a.detail && <span className="block">{a.detail}</span>}</li>)}
                  {!profile.activity.length && <li className="text-xs text-muted-foreground">No recorded activity.</li>}
                </ul>
              </Section>
            </>
          )}
        </div>
      </SidePanel>
      {editing && <EmployeeForm employee={e} onClose={() => setEditing(false)} onSaved={() => setEditing(false)} />}
      <Modal open={confirm} onClose={() => setConfirm(false)} size="sm" title={`Deactivate ${e.name}?`} description="The record and history are kept. They can no longer be scheduled; shifts already planned will be flagged when you validate the roster. You can reactivate them at any time."
        footer={<><Button variant="outline" onClick={() => setConfirm(false)}>Cancel</Button><Button variant="destructive" disabled={busy} onClick={toggleActive}>{busy ? 'Saving…' : 'Deactivate'}</Button></>} />
    </>
  )
}
