'use client'

import { useEffect, useState } from 'react'
import { Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { Download, FileText, Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { label } from '@/lib/date'
import { api, type ApiReportSummary } from '@/lib/api'
import { errorMessage, useStore } from '@/lib/store'
import { Card, CardHeader, PageHeader } from '../primitives'

const axis = { tickLine: false, axisLine: false, tick: { fontSize: 11, fill: 'var(--color-muted-foreground)' } }
const tip = { contentStyle: { borderRadius: 8, border: '1px solid var(--color-border)', fontSize: 12 } }

export function ReportsView() {
  const { toast, activity } = useStore()
  const [data, setData] = useState<ApiReportSummary | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState<string | null>(null)

  useEffect(() => {
    api.reports().then((d) => { setData(d); setError('') }).catch((e) => setError(errorMessage(e)))
  }, [activity[0]?.id])

  const run = async (id: string, name: string) => {
    if (busy) return
    setBusy(id)
    try {
      const file = await api.download(id, data?.week_start)
      toast({ tone: 'success', title: `${name} downloaded`, description: file })
    } catch (e) {
      toast({ tone: 'error', title: `${name} was not generated`, description: errorMessage(e) })
    } finally {
      setBusy(null)
    }
  }

  const utilisation = (data?.utilisation_by_pod ?? []).map((u) => ({ pod: u.pod.replace('Pod ', ''), utilisation: u.utilisation }))
  const trend = (data?.coverage_trend ?? []).map((t) => ({ ...t, week: label(t.week, { month: 'short', day: 'numeric' }) }))

  return (
    <div className="flex flex-col">
      <PageHeader title="Reports" description={data ? `Derived from the roster in the database · week of ${label(data.week_start, { month: 'short', day: 'numeric' })}` : 'Operational insight for the current and recent rosters'} />
      {error && <p role="alert" className="mx-6 mt-6 rounded-md border border-destructive/25 bg-destructive/5 px-3 py-2 text-[13px] text-destructive">{error}</p>}
      <div className="grid grid-cols-2 gap-5 p-6">
        <Card>
          <CardHeader title="Coverage by process" description="This week, % of required seats filled" />
          <div className="h-64 px-2 pb-3">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data?.coverage_by_process ?? []} layout="vertical" margin={{ left: 24, right: 16 }}>
                <CartesianGrid horizontal={false} stroke="var(--color-border)" />
                <XAxis type="number" domain={[0, 100]} unit="%" {...axis} />
                <YAxis type="category" dataKey="name" width={110} {...axis} />
                <Tooltip cursor={{ fill: 'var(--color-muted)' }} {...tip} />
                <Bar dataKey="coverage" name="Coverage" fill="var(--color-primary)" radius={[0, 3, 3, 0]} barSize={12} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
        <Card>
          <CardHeader title="Utilisation by pod" description="Scheduled hours ÷ contracted hours (scheduled, not actual)" />
          <div className="h-64 px-2 pb-3">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={utilisation} margin={{ left: -12, right: 16, top: 8 }}>
                <CartesianGrid vertical={false} stroke="var(--color-border)" />
                <XAxis dataKey="pod" {...axis} />
                <YAxis unit="%" {...axis} />
                <Tooltip cursor={{ fill: 'var(--color-muted)' }} {...tip} />
                <Bar dataKey="utilisation" name="Utilisation" fill="var(--color-teal)" radius={[3, 3, 0, 0]} barSize={36} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
        <Card>
          <CardHeader title="Coverage trend" description={`Weekly, against ${data?.coverage_target ?? 95}% target · weeks that have a roster`} />
          <div className="h-56 px-2 pb-3">
            {data && !trend.length ? <p className="py-16 text-center text-sm text-muted-foreground">No roster weeks yet.</p> : (
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={trend} margin={{ left: -12, right: 16, top: 8 }}>
                  <CartesianGrid vertical={false} stroke="var(--color-border)" />
                  <XAxis dataKey="week" {...axis} />
                  <YAxis domain={[0, 100]} unit="%" {...axis} />
                  <Tooltip {...tip} />
                  <Line dataKey="coverage" name="Coverage" stroke="var(--color-primary)" strokeWidth={2} dot={{ r: 3 }} />
                  <Line dataKey="target" name="Target" stroke="var(--color-muted-foreground)" strokeDasharray="4 4" dot={false} />
                </LineChart>
              </ResponsiveContainer>
            )}
          </div>
        </Card>
        <Card>
          <CardHeader title="Exports" description="CSV files generated from database records" />
          <ul className="divide-y divide-border border-t border-border">
            {(data?.exports ?? []).map((r) => (
              <li key={r.id} className="flex items-center gap-3 px-4 py-2.5">
                <FileText className="size-4 text-muted-foreground" aria-hidden="true" />
                <span className="flex min-w-0 flex-1 flex-col"><span className="text-[13px] text-foreground">{r.label}</span>{!r.available && <span className="text-[11px] text-muted-foreground">{r.reason}</span>}</span>
                <Button size="sm" variant="ghost" disabled={!r.available || busy !== null} onClick={() => run(r.id, r.label)}>
                  {busy === r.id ? <Loader2 className="animate-spin" /> : <Download />} Export
                </Button>
              </li>
            ))}
          </ul>
          {data && <p className="border-t border-border px-4 py-2.5 text-[11px] text-muted-foreground">{data.attendance_note}</p>}
        </Card>
      </div>
    </div>
  )
}
