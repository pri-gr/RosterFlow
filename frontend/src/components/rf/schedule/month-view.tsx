'use client'

import { cn } from '@/lib/utils'
import { TODAY, addDays, label, startOfWeek } from '@/lib/date'
import { useStore } from '@/lib/store'
import { dayCoverage } from '@/lib/roster'
import { coverageTone } from '../primitives'

export function MonthView({ anchor, onPickWeek }: { anchor: string; onPickWeek: (weekStart: string) => void }) {
  const { shifts, processes, leaves } = useStore()
  const monthStart = anchor.slice(0, 8) + '01'
  const gridStart = startOfWeek(monthStart)
  const days = Array.from({ length: 42 }, (_, i) => addDays(gridStart, i))
  const month = anchor.slice(0, 7)

  return (
    <div className="min-h-0 flex-1 overflow-auto p-6 scrollbar-thin">
      <div className="overflow-hidden rounded-lg border border-border bg-card">
        <div className="grid grid-cols-7 border-b border-border bg-subtle">
          {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => (
            <div key={d} className="px-3 py-2 text-[11px] font-medium tracking-wide text-muted-foreground uppercase">
              {d}
            </div>
          ))}
        </div>
        <div className="grid grid-cols-7">
          {days.map((d) => {
            const inMonth = d.slice(0, 7) === month
            const cov = dayCoverage(d, shifts, processes)
            const hasShifts = shifts.some((s) => s.date === d)
            const out = leaves.filter((l) => l.status !== 'Rejected' && d >= l.start && d <= l.end)
            const pending = out.filter((l) => l.status === 'Pending').length
            return (
              <button
                key={d}
                type="button"
                onClick={() => onPickWeek(startOfWeek(d))}
                className={cn('flex min-h-[104px] flex-col gap-1.5 border-r border-b border-border p-2.5 text-left transition-colors hover:bg-muted/60 [&:nth-child(7n)]:border-r-0', !inMonth && 'bg-subtle/60', d === TODAY && 'bg-accent/40')}
              >
                <span className="flex items-center justify-between">
                  <span className={cn('text-sm font-medium tabular-nums', inMonth ? 'text-foreground' : 'text-muted-foreground/60', d === TODAY && 'flex size-6 items-center justify-center rounded-full bg-primary text-primary-foreground')}>
                    {label(d, { day: 'numeric' })}
                  </span>
                  {hasShifts && <span className={cn('font-mono text-[10px] font-medium', coverageTone(cov.pct))}>{cov.pct}%</span>}
                </span>
                {hasShifts ? (
                  <>
                    <span className="text-[11px] text-muted-foreground">
                      {cov.assigned} on shift{cov.open ? ` · ${cov.open} open` : ''}
                    </span>
                    {out.length > 0 && <span className="text-[11px] text-muted-foreground">{out.length} out{pending ? ` · ${pending} pending` : ''}</span>}
                  </>
                ) : (
                  inMonth && <span className="text-[11px] text-muted-foreground/60">Not yet rostered</span>
                )}
              </button>
            )
          })}
        </div>
      </div>
      <p className="mt-3 text-xs text-muted-foreground">Select any day to open its week in the planner.</p>
    </div>
  )
}
