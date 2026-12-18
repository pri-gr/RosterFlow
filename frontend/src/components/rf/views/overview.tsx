'use client'

import { useEffect, useState } from 'react'
import { Area, AreaChart, CartesianGrid, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { ArrowRight, CalendarRange, Inbox, OctagonAlert, Palmtree } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { TODAY, addDays, label, rangeLabel, startOfWeek, weekDays } from '@/lib/date'
import { errorMessage, useStore } from '@/lib/store'
import { api, type ApiCoverage, type ApiReportSummary } from '@/lib/api'
import { Avatar, Badge, BrandMark, Card, CardHeader, CoverageBar, coverageTone, leaveTypeTone } from '../primitives'
import { LeaveReviewPanel } from '../time-off/leave-review'

export function OverviewView() {
  const { shifts, leaves, employees, brands, activity, setView, loadSchedule, settings } = useStore()
  const [review, setReview] = useState<string | null>(null)
  const [todayCov, setTodayCov] = useState<ApiCoverage | null>(null)
  const [report, setReport] = useState<ApiReportSummary | null>(null)
  const [error, setError] = useState('')
  const week = weekDays(startOfWeek(TODAY))
  useEffect(() => {
    const wk = startOfWeek(TODAY)
    loadSchedule(wk, addDays(wk, 6)).catch(() => undefined)
    api.coverage({ start: TODAY, end: TODAY }).then(setTodayCov).catch((e) => setError(errorMessage(e)))
    api.reports().then(setReport).catch((e) => setError(errorMessage(e)))
  }, [loadSchedule, activity[0]?.id])
  const today = { pct: todayCov?.pct ?? 0, assigned: todayCov?.total_assigned ?? 0, required: todayCov?.total_required ?? 0 }
  const out = leaves.filter((l) => l.status === 'Approved' && TODAY >= l.start && TODAY <= l.end)
  const pending = leaves.filter((l) => l.status === 'Pending')
  const weekShifts = shifts.filter((s) => week.includes(s.date))
  const open = weekShifts.filter((s) => !s.employeeId).length
  const conflicts = weekShifts.filter((s) => s.issues.some((c) => c.severity === 'error')).length

  const kpis = [
    { label: 'Coverage today', value: `${today.pct}%`, sub: `${today.assigned} of ${today.required} seats`, tone: coverageTone(today.pct), go: 'coverage' as const },
    { label: 'Out today', value: out.length, sub: 'Approved leave', go: 'timeoff' as const },
    { label: 'Pending approvals', value: pending.length, sub: 'Need a decision', tone: pending.length ? 'text-warning-foreground' : undefined, go: 'timeoff' as const },
    { label: 'Open shifts', value: open, sub: 'This week', tone: open ? 'text-destructive' : undefined, go: 'coverage' as const },
    { label: 'Conflicts', value: conflicts, sub: 'Block publishing', tone: conflicts ? 'text-destructive' : undefined, go: 'schedule' as const },
  ]

  return (
    <div className="flex flex-col gap-5 p-6">
      <div className="grid grid-cols-5 overflow-hidden rounded-lg border border-border bg-card">
        {kpis.map((k, i) => (
          <button key={k.label} type="button" onClick={() => setView(k.go)} className={cn('flex flex-col gap-1 p-4 text-left transition-colors hover:bg-muted/50', i > 0 && 'border-l border-border')}>
            <span className="text-xs text-muted-foreground">{k.label}</span>
            <span className={cn('text-2xl font-semibold tracking-tight tabular-nums', k.tone ?? 'text-foreground')}>{k.value}</span>
            <span className="text-xs text-muted-foreground">{k.sub}</span>
          </button>
        ))}
      </div>

      <div className="grid grid-cols-3 gap-5">
        <Card className="col-span-2">
          <CardHeader title="Weekly coverage" description={`Assigned seats against requirement · target ${settings?.coverage_target ?? 95}%`} actions={<Badge tone="primary">Weeks with a roster</Badge>} />
          {error && <p className="px-4 pb-2 text-xs text-destructive">{error}</p>}
          {report && !report.coverage_trend.length && <p className="px-4 py-16 text-center text-sm text-muted-foreground">No roster weeks yet.</p>}
          <div className="h-60 px-2 pb-3">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={(report?.coverage_trend ?? []).map((t) => ({ ...t, week: label(t.week, { month: 'short', day: 'numeric' }) }))} margin={{ top: 10, right: 16, left: -12, bottom: 0 }}>
                <defs>
                  <linearGradient id="cov" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="var(--color-primary)" stopOpacity={0.18} />
                    <stop offset="100%" stopColor="var(--color-primary)" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid vertical={false} stroke="var(--color-border)" />
                <XAxis dataKey="week" tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: 'var(--color-muted-foreground)' }} />
                <YAxis domain={[0, 100]} tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: 'var(--color-muted-foreground)' }} unit="%" />
                <Tooltip contentStyle={{ borderRadius: 8, border: '1px solid var(--color-border)', fontSize: 12 }} />
                <Area type="monotone" dataKey="coverage" name="Coverage" stroke="var(--color-primary)" strokeWidth={2} fill="url(#cov)" dot={{ r: 3, fill: 'var(--color-card)', strokeWidth: 2 }} />
                <Line type="monotone" dataKey="target" name="Target" stroke="var(--color-muted-foreground)" strokeDasharray="4 4" dot={false} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card>
          <CardHeader
            title="Pending approvals"
            description="Oldest first"
            actions={
              <Button variant="ghost" size="sm" onClick={() => setView('timeoff')}>
                All <ArrowRight />
              </Button>
            }
          />
          <ul className="flex flex-col divide-y divide-border">
            {pending.slice(0, 5).map((l) => {
              const e = employees.find((x) => x.id === l.employeeId)!
              return (
                <li key={l.id}>
                  <button type="button" onClick={() => setReview(l.id)} className="flex w-full items-center gap-3 px-4 py-2.5 text-left transition-colors hover:bg-muted/50">
                    <Avatar name={e.name} tone={e.tone} size="sm" />
                    <div className="flex min-w-0 flex-1 flex-col">
                      <span className="truncate text-[13px] font-medium text-foreground">{e.name}</span>
                      <span className="text-[11px] text-muted-foreground">{rangeLabel(l.start, l.end)}</span>
                    </div>
                    <Badge tone={leaveTypeTone[l.type]}>{l.type}</Badge>
                  </button>
                </li>
              )
            })}
            {!pending.length && <li className="px-4 py-6 text-center text-xs text-muted-foreground">You&apos;re all caught up.</li>}
          </ul>
        </Card>
      </div>

      <div className="grid grid-cols-3 gap-5">
        <Card className="col-span-2">
          <CardHeader title="Today by process" description="Live staffing against minimum requirement" />
          <table className="w-full text-[13px]">
            <thead>
              <tr className="border-y border-border bg-subtle text-left text-[11px] tracking-wide text-muted-foreground uppercase">
                <th className="px-4 py-2 font-medium">Process</th>
                <th className="px-4 py-2 font-medium">SLA</th>
                <th className="px-4 py-2 text-right font-medium">Staffed</th>
                <th className="w-48 px-4 py-2 font-medium">Coverage</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {(todayCov?.rows ?? [])
                .map((r) => {
                  const p = r.process
                  const b = brands.find((x) => x.id === String(p.brand_id))!
                  const c = { assigned: r.assigned, required: r.required, pct: r.pct }
                  return (
                    <tr key={p.id}>
                      <td className="px-4 py-2.5">
                        <span className="flex items-center gap-2">
                          <BrandMark color={b.color} />
                          <span className="text-foreground">{p.name}</span>
                          <span className="text-xs text-muted-foreground">{b.code}</span>
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-xs text-muted-foreground">{p.sla}</td>
                      <td className={cn('px-4 py-2.5 text-right font-mono text-xs tabular-nums', coverageTone(c.pct))}>
                        {c.assigned}/{c.required}
                      </td>
                      <td className="px-4 py-2.5">
                        <CoverageBar pct={c.pct} size="sm" />
                      </td>
                    </tr>
                  )
                })}
            </tbody>
          </table>
        </Card>

        <div className="flex flex-col gap-5">
          <Card>
            <CardHeader title="Out today" description={`${out.length} people`} />
            <ul className="flex flex-col gap-2 px-4 pb-4">
              {out.map((l) => {
                const e = employees.find((x) => x.id === l.employeeId)!
                return (
                  <li key={l.id} className="flex items-center gap-2.5">
                    <Avatar name={e.name} tone={e.tone} size="sm" />
                    <span className="flex-1 truncate text-[13px] text-foreground">{e.name}</span>
                    <span className="text-[11px] text-muted-foreground">{l.type}</span>
                  </li>
                )
              })}
              {!out.length && <li className="text-xs text-muted-foreground">Everyone is in today.</li>}
            </ul>
          </Card>
          <Card>
            <CardHeader title="Recent activity" />
            <ol className="flex flex-col gap-3 px-4 pb-4">
              {activity.slice(0, 5).map((a) => (
                <li key={a.id} className="flex gap-2.5 text-xs">
                  <span className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded bg-muted text-muted-foreground [&_svg]:size-3">
                    {a.kind === 'leave' ? <Palmtree /> : a.kind === 'publish' ? <CalendarRange /> : a.kind === 'shift' ? <Inbox /> : <OctagonAlert />}
                  </span>
                  <span className="leading-relaxed text-muted-foreground">
                    <span className="font-medium text-foreground">{a.actor}</span> {a.action} <span className="text-foreground">{a.target}</span>
                    <span className="block text-[11px]">{a.at}</span>
                  </span>
                </li>
              ))}
            </ol>
          </Card>
        </div>
      </div>

      <LeaveReviewPanel leaveId={review} onClose={() => setReview(null)} />
    </div>
  )
}
