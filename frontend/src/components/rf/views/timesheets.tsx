'use client'

import { useEffect, useState } from 'react'
import { ChevronLeft, ChevronRight, Download, Info, Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { TODAY, addDays, label, rangeLabel, startOfWeek } from '@/lib/date'
import { api, type ApiTimesheets } from '@/lib/api'
import { errorMessage, useStore } from '@/lib/store'
import { Avatar, Badge, Card, PageHeader } from '../primitives'

export function TimesheetsView() {
  const { employees, toast, activity } = useStore()
  const [week, setWeek] = useState(addDays(startOfWeek(TODAY), -7))
  const [data, setData] = useState<ApiTimesheets | null>(null)
  const [error, setError] = useState('')
  const [exporting, setExporting] = useState(false)

  useEffect(() => {
    setData(null)
    api.timesheets(week).then((d) => { setData(d); setError('') }).catch((e) => setError(errorMessage(e)))
  }, [week, activity[0]?.id])

  const exportCsv = async () => {
    setExporting(true)
    try {
      const file = await api.download('timesheets', week)
      toast({ tone: 'success', title: 'Timesheets exported', description: file })
    } catch (e) {
      toast({ tone: 'error', title: 'Export failed', description: errorMessage(e) })
    } finally {
      setExporting(false)
    }
  }

  return (
    <div className="flex flex-col">
      <PageHeader
        title="Timesheets"
        description={`Week ${rangeLabel(week, addDays(week, 6))} · scheduled hours from the ${data?.published_version ? `published roster ${data.published_version}` : 'published roster (none for this week)'}`}
        actions={
          <>
            <Button variant="outline" size="icon-sm" aria-label="Previous week" onClick={() => setWeek(addDays(week, -7))}><ChevronLeft /></Button>
            <Button variant="outline" size="icon-sm" aria-label="Next week" onClick={() => setWeek(addDays(week, 7))}><ChevronRight /></Button>
            <Button variant="outline" size="sm" disabled={exporting || !data} onClick={exportCsv}>{exporting ? <Loader2 className="animate-spin" /> : <Download />} Export CSV</Button>
          </>
        }
      />
      <div className="flex flex-col gap-4 p-6">
        <p className="flex items-start gap-2 rounded-lg border border-border bg-subtle px-4 py-3 text-xs text-muted-foreground"><Info className="mt-px size-3.5 shrink-0 text-primary" aria-hidden="true" /> {data?.note ?? 'Actual worked hours are not available: attendance is not tracked yet. The hours below are scheduled hours.'}</p>
        {error && <p role="alert" className="rounded-md border border-destructive/25 bg-destructive/5 px-3 py-2 text-[13px] text-destructive">{error}</p>}
        {!data && !error && <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" /> Loading…</p>}
        {data && (
          <Card>
            <table className="w-full text-[13px]">
              <thead>
                <tr className="border-b border-border bg-subtle text-left text-[11px] tracking-wide text-muted-foreground uppercase">
                  <th className="px-4 py-2 font-medium">Employee</th>
                  {data.days.map((d) => <th key={d} className="px-2 py-2 text-center font-medium">{label(d, { weekday: 'short', day: 'numeric' })}</th>)}
                  <th className="px-4 py-2 text-right font-medium">Scheduled</th>
                  <th className="px-4 py-2 text-right font-medium">Over contract</th>
                  <th className="px-4 py-2 text-right font-medium">Actual worked</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {data.rows.map((r) => {
                  const e = employees.find((x) => x.id === String(r.employee_id))
                  return (
                    <tr key={r.employee_id}>
                      <td className="px-4 py-2"><span className="flex items-center gap-2.5"><Avatar name={r.name} tone={e?.tone ?? 0} size="sm" /><span className="text-foreground">{r.name}</span></span></td>
                      {r.scheduled_by_day.map((h, i) => <td key={i} className={cn('px-2 py-2 text-center font-mono text-xs tabular-nums', h ? 'text-foreground' : 'text-muted-foreground/50')}>{h ? h.toFixed(1) : '—'}</td>)}
                      <td className="px-4 py-2 text-right font-mono text-xs font-medium text-foreground tabular-nums">{r.scheduled_total.toFixed(1)}h</td>
                      <td className={cn('px-4 py-2 text-right font-mono text-xs tabular-nums', r.scheduled_over_contract ? 'text-warning-foreground' : 'text-muted-foreground')}>{r.scheduled_over_contract ? `+${r.scheduled_over_contract.toFixed(1)}h` : '—'}</td>
                      <td className="px-4 py-2 text-right"><Badge>Not available</Badge></td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </Card>
        )}
      </div>
    </div>
  )
}
