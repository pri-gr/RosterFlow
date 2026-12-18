'use client'

import { useEffect, useMemo, useState } from 'react'
import { Plus } from 'lucide-react'
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { Button } from '@/components/ui/button'
import type { LeaveStatus, LeaveType } from '@/lib/types'
import { TODAY, addDays, diffDays, label, rangeLabel } from '@/lib/date'
import { errorMessage, useStore } from '@/lib/store'
import { api } from '@/lib/api'
import { Avatar, Badge, Card, CardHeader, LeaveStatusBadge, Modal, SearchInput, Select, TextField, UnderlineTabs, leaveTypeTone } from '../primitives'
import { LeaveReviewPanel } from '../time-off/leave-review'

export function TimeOffView() {
  const { leaves, employees, createLeave, toast } = useStore()
  const [trend, setTrend] = useState<{ month: string; annual: number; sick: number; compOff: number; other: number }[]>([])
  const [trendError, setTrendError] = useState('')
  useEffect(() => {
    api.reports().then((r) => {
      const months = Object.keys(r.approved_leave_days_by_month).sort().slice(-6)
      setTrend(months.map((m) => { const d = r.approved_leave_days_by_month[m]; return { month: label(m + '-01', { month: 'short' }), annual: d.Annual ?? 0, sick: d.Sick ?? 0, compOff: d['Comp-off'] ?? 0, other: (d.Casual ?? 0) + (d.Unavailable ?? 0) } }))
      setTrendError('')
    }).catch((e) => setTrendError(errorMessage(e)))
  }, [leaves])
  const [tab, setTab] = useState<LeaveStatus | 'all'>('Pending')
  const [type, setType] = useState('all')
  const [q, setQ] = useState('')
  const [review, setReview] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)

  const list = useMemo(
    () =>
      leaves
        .filter((l) => (tab === 'all' || l.status === tab) && (type === 'all' || l.type === type))
        .filter((l) => !q || employees.find((e) => e.id === l.employeeId)?.name.toLowerCase().includes(q.toLowerCase()))
        .sort((a, b) => a.start.localeCompare(b.start)),
    [leaves, tab, type, q, employees],
  )
  const count = (s: LeaveStatus) => leaves.filter((l) => l.status === s).length

  return (
    <div className="flex flex-col gap-5 p-6">
      <div className="grid grid-cols-3 gap-5">
        <Card className="col-span-2">
          <CardHeader title="Approved leave" description="Days by type · months with approved leave" />
          {trendError && <p className="px-4 pb-3 text-xs text-destructive">{trendError}</p>}
          {!trendError && !trend.length && <p className="px-4 py-10 text-center text-sm text-muted-foreground">No approved leave recorded yet.</p>}
          {trend.length > 0 && <div className="h-52 px-2 pb-3">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={trend} margin={{ top: 4, right: 12, left: -18, bottom: 0 }}>
                <CartesianGrid vertical={false} stroke="var(--color-border)" />
                <XAxis dataKey="month" tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: 'var(--color-muted-foreground)' }} />
                <YAxis tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: 'var(--color-muted-foreground)' }} />
                <Tooltip cursor={{ fill: 'var(--color-muted)' }} contentStyle={{ borderRadius: 8, border: '1px solid var(--color-border)', fontSize: 12 }} />
                <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 11 }} />
                <Bar dataKey="annual" name="Annual" stackId="a" fill="var(--color-primary)" />
                <Bar dataKey="sick" name="Sick" stackId="a" fill="var(--color-destructive)" />
                <Bar dataKey="compOff" name="Comp-off" stackId="a" fill="var(--color-teal)" />
                <Bar dataKey="other" name="Other" stackId="a" fill="var(--color-muted-foreground)" radius={[3, 3, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>}
        </Card>
        <Card>
          <CardHeader title="Upcoming absences" description="Next 14 days" />
          <ul className="flex flex-col gap-2.5 px-4 pb-4">
            {leaves
              .filter((l) => l.status !== 'Rejected' && l.end >= TODAY && l.start <= addDays(TODAY, 14))
              .slice(0, 6)
              .map((l) => {
                const e = employees.find((x) => x.id === l.employeeId)
                if (!e) return null
                return (
                  <li key={l.id} className="flex items-center gap-2.5">
                    <Avatar name={e.name} tone={e.tone} size="sm" />
                    <div className="flex min-w-0 flex-1 flex-col">
                      <span className="truncate text-[13px] text-foreground">{e.name}</span>
                      <span className="text-[11px] text-muted-foreground">{rangeLabel(l.start, l.end)}</span>
                    </div>
                    <LeaveStatusBadge status={l.status} />
                  </li>
                )
              })}
          </ul>
        </Card>
      </div>

      <Card>
        <div className="flex items-center justify-between gap-3 px-4 pt-2">
          <UnderlineTabs
            tabs={[
              { value: 'Pending', label: 'Pending', count: count('Pending') },
              { value: 'Approved', label: 'Approved', count: count('Approved') },
              { value: 'Rejected', label: 'Rejected', count: count('Rejected') },
              { value: 'all', label: 'All requests' },
            ]}
            value={tab}
            onChange={setTab}
          />
          <div className="flex items-center gap-2">
            <SearchInput value={q} onChange={setQ} placeholder="Search employee" label="Search employee" className="w-48" />
            <Select label="Type" value={type} onChange={setType} options={[{ value: 'all', label: 'All types' }, ...(['Annual', 'Sick', 'Casual', 'Comp-off', 'Unavailable'] as LeaveType[]).map((t) => ({ value: t, label: t }))]} className="w-36" />
            <Button size="sm" onClick={() => setCreating(true)}>
              <Plus /> Log time off
            </Button>
          </div>
        </div>
        <table className="w-full text-[13px]">
          <thead>
            <tr className="border-y border-border bg-subtle text-left text-[11px] tracking-wide text-muted-foreground uppercase">
              <th className="px-4 py-2 font-medium">Employee</th>
              <th className="px-4 py-2 font-medium">Type</th>
              <th className="px-4 py-2 font-medium">Dates</th>
              <th className="px-4 py-2 font-medium">Shifts affected</th>
              <th className="px-4 py-2 font-medium">Requested</th>
              <th className="px-4 py-2 font-medium">Status</th>
              <th className="px-4 py-2" />
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {list.map((l) => {
              const e = employees.find((x) => x.id === l.employeeId)
              if (!e) return null
              const affected = l.affectedShifts ?? 0
              const days = diffDays(l.start, l.end) + 1
              return (
                <tr key={l.id} className="cursor-pointer transition-colors hover:bg-muted/40" onClick={() => setReview(l.id)}>
                  <td className="px-4 py-2.5">
                    <span className="flex items-center gap-2.5">
                      <Avatar name={e.name} tone={e.tone} size="sm" />
                      <span className="flex flex-col">
                        <span className="font-medium text-foreground">{e.name}</span>
                        <span className="text-[11px] text-muted-foreground">{e.pod}</span>
                      </span>
                    </span>
                  </td>
                  <td className="px-4 py-2.5">
                    <Badge tone={leaveTypeTone[l.type]}>{l.type}</Badge>
                  </td>
                  <td className="px-4 py-2.5 text-foreground">
                    {rangeLabel(l.start, l.end)} <span className="text-xs text-muted-foreground">· {days}d</span>
                  </td>
                  <td className="px-4 py-2.5">{affected ? <span className="text-warning-foreground">{affected} shift{affected > 1 ? 's' : ''}</span> : <span className="text-muted-foreground">None</span>}</td>
                  <td className="px-4 py-2.5 text-muted-foreground">{label(l.requestedOn, { month: 'short', day: 'numeric' })}</td>
                  <td className="px-4 py-2.5">
                    <LeaveStatusBadge status={l.status} />
                  </td>
                  <td className="px-4 py-2.5 text-right">
                    <Button size="sm" variant={l.status === 'Pending' ? 'default' : 'ghost'} onClick={(ev) => { ev.stopPropagation(); setReview(l.id) }}>
                      {l.status === 'Pending' ? 'Review' : 'View'}
                    </Button>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
        {!list.length && <p className="px-4 py-10 text-center text-sm text-muted-foreground">No requests match these filters.</p>}
      </Card>

      <LeaveReviewPanel leaveId={review} onClose={() => setReview(null)} />
      {creating && (
        <CreateLeave
          onClose={() => setCreating(false)}
          onCreate={async (d) => {
            try {
              const r = await createLeave(d)
              toast({ tone: 'success', title: 'Request created as Pending', description: r.conflicting_shifts?.length ? `${r.conflicting_shifts.length} scheduled shift(s) fall in these dates. Review and approve to resolve them.` : 'Review and approve it to update the roster.' })
              setCreating(false)
              setTab('Pending')
            } catch (e) {
              toast({ tone: 'error', title: 'Request not created', description: errorMessage(e) })
            }
          }}
        />
      )}
    </div>
  )
}

function CreateLeave({ onClose, onCreate }: { onClose: () => void; onCreate: (d: { employeeId: string; type: LeaveType; start: string; end: string; reason: string }) => Promise<void> }) {
  const { employees } = useStore()
  const active = employees.filter((e) => e.active)
  const [employeeId, setEmployeeId] = useState(active[0]?.id ?? '')
  const [type, setType] = useState<LeaveType>('Annual')
  const [start, setStart] = useState(addDays(TODAY, 7))
  const [end, setEnd] = useState(addDays(TODAY, 8))
  const [reason, setReason] = useState('')
  const [saving, setSaving] = useState(false)
  const valid = !!employeeId && end >= start
  return (
    <Modal
      open
      onClose={onClose}
      title="Log time off"
      description="Requests created on behalf of an employee start as Pending."
      footer={
        <>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button disabled={!valid || saving} onClick={async () => { setSaving(true); try { await onCreate({ employeeId, type, start, end, reason }) } finally { setSaving(false) } }}>
            {saving ? 'Saving…' : 'Create request'}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <Select label="Employee" hideLabel={false} value={employeeId} onChange={setEmployeeId} options={active.map((e) => ({ value: e.id, label: e.name }))} />
        <Select label="Type" hideLabel={false} value={type} onChange={(v) => setType(v as LeaveType)} options={(['Annual', 'Sick', 'Casual', 'Comp-off', 'Unavailable'] as LeaveType[]).map((t) => ({ value: t, label: t }))} />
        <div className="grid grid-cols-2 gap-3">
          <TextField label="Start" type="date" value={start} onChange={(e) => setStart(e.target.value)} />
          <TextField label="End" type="date" value={end} min={start} onChange={(e) => setEnd(e.target.value)} />
        </div>
        {!valid && <p className="text-xs text-destructive">End date must be on or after the start date.</p>}
        <TextField label="Reason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Optional" />
      </div>
    </Modal>
  )
}
