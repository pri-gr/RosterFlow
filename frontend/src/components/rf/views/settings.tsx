'use client'

import { useEffect, useState } from 'react'
import { Loader2, Lock } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { addDays, rangeLabel } from '@/lib/date'
import { api, type ApiActivity } from '@/lib/api'
import { stamp } from '@/lib/mappers'
import { errorMessage, useStore } from '@/lib/store'
import { Badge, Card, CardHeader, PageHeader, SearchInput, Select, Switch, TextField, UnderlineTabs, shiftStyle } from '../primitives'
import type { ShiftType } from '@/lib/types'

export function SettingsView() {
  const { versions } = useStore()
  const [tab, setTab] = useState<'rules' | 'history' | 'audit'>('rules')
  return (
    <div className="flex flex-col">
      <PageHeader title="Settings" description="Scheduling rules, roster versions and audit trail">
        <UnderlineTabs tabs={[{ value: 'rules', label: 'Rules & shift templates' }, { value: 'history', label: 'Roster versions', count: versions.length }, { value: 'audit', label: 'Audit log' }]} value={tab} onChange={setTab} />
      </PageHeader>
      <div className="p-6">{tab === 'rules' ? <Rules /> : tab === 'history' ? <History /> : <Audit />}</div>
    </div>
  )
}

function Rules() {
  const { settings, shiftTimes, refreshSettings, refreshActivity, toast } = useStore()
  const [nums, setNums] = useState({ min_rest_hours: '', max_daily_hours: '', max_weekly_hours: '', coverage_target: '' })
  const [saving, setSaving] = useState(false)
  useEffect(() => {
    if (settings) setNums({ min_rest_hours: String(settings.min_rest_hours), max_daily_hours: String(settings.max_daily_hours), max_weekly_hours: String(settings.max_weekly_hours), coverage_target: String(settings.coverage_target) })
  }, [settings])
  if (!settings) return <p className="text-sm text-muted-foreground">Settings are not loaded.</p>

  const save = async (body: Record<string, unknown>, ok: string) => {
    try {
      await api.updateSettings(body)
      await Promise.all([refreshSettings(), refreshActivity()])
      toast({ tone: 'success', title: ok, description: 'Saved to the database and applied to validation immediately.' })
    } catch (e) {
      toast({ tone: 'error', title: 'Setting not saved', description: errorMessage(e) })
      await refreshSettings().catch(() => undefined)
    }
  }
  const rule = (id: string, label: string, hint?: string, disabledReason?: string) => (
    <li key={id} className="flex items-center justify-between gap-4 px-4 py-3">
      <span className="flex flex-col"><span className="text-[13px] text-foreground">{label}</span>{(hint || disabledReason) && <span className="text-[11px] text-muted-foreground">{disabledReason ?? hint}</span>}</span>
      <Switch checked={!!settings.rules[id]} label={label} onChange={(v) => save({ rules: { [id]: v } }, 'Rule updated')} />
    </li>
  )
  const dirty = (['min_rest_hours', 'max_daily_hours', 'max_weekly_hours', 'coverage_target'] as const).some((k) => nums[k] !== String(settings[k]))
  const numField = (k: keyof typeof nums, label: string) => <TextField key={k} label={label} type="number" value={nums[k]} onChange={(e) => setNums({ ...nums, [k]: e.target.value })} />

  return (
    <div className="grid grid-cols-2 gap-5">
      <div className="flex flex-col gap-5">
        <Card>
          <CardHeader title="Scheduling rules" description="Enforced by the server when shifts are saved, validated and published" />
          <ul className="divide-y divide-border border-t border-border">
            {rule('rest', 'Check minimum rest between shifts')}
            {rule('rest_blocking', 'Make rest violations block publishing', 'Off: rest violations are warnings only')}
            {rule('leave', 'Block scheduling during approved leave', 'Off: it becomes a warning')}
            <li className="flex items-center justify-between gap-4 px-4 py-3"><span className="flex flex-col"><span className="text-[13px] text-foreground">Require brand authorisation and process qualification</span><span className="text-[11px] text-muted-foreground">{settings.always_enforced.cert}</span></span><Badge><Lock className="mr-1 inline size-3" aria-hidden="true" />Always on</Badge></li>
            {rule('claim', 'Let eligible agents claim open shifts', undefined, settings.not_enforced.claim)}
            {rule('swap', 'Allow peer shift swaps (manager approval required)', undefined, settings.not_enforced.swap)}
          </ul>
        </Card>
        <Card>
          <CardHeader title="Limits" description="Hours and targets used by validation and coverage reports" />
          <div className="grid grid-cols-2 gap-3 p-4">
            {numField('min_rest_hours', 'Minimum rest (hours)')}
            {numField('max_daily_hours', 'Daily hours warning')}
            {numField('max_weekly_hours', 'Weekly hours limit (blocks)')}
            {numField('coverage_target', 'Coverage target (%)')}
          </div>
          <div className="flex justify-end border-t border-border px-4 py-3">
            <Button size="sm" disabled={!dirty || saving} onClick={async () => { setSaving(true); await save(Object.fromEntries(Object.entries(nums).map(([k, v]) => [k, Number(v)])), 'Limits saved'); setSaving(false) }}>{saving ? 'Saving…' : 'Save limits'}</Button>
          </div>
        </Card>
      </div>
      <Card className="self-start">
        <CardHeader title="Shift templates" description="Default times · overnight shifts end the next day" />
        <ul className="divide-y divide-border border-t border-border">
          {Object.entries(shiftTimes).map(([t, v]) => (
            <li key={t} className="flex items-center gap-3 px-4 py-3">
              <span className={cn('size-2.5 rounded-full', shiftStyle[t as ShiftType]?.dot)} aria-hidden="true" />
              <span className="flex-1 text-[13px] font-medium text-foreground">{t}</span>
              <span className="font-mono text-xs text-muted-foreground">{v.start}–{v.end}</span>
            </li>
          ))}
        </ul>
        <p className="border-t border-border px-4 py-2.5 text-[11px] text-muted-foreground">Managers can also enter custom start and end times on any shift.</p>
      </Card>
    </div>
  )
}

function History() {
  const { versions } = useStore()
  const currentByWeek = new Set<string>()
  return (
    <Card>
      <table className="w-full text-[13px]">
        <thead><tr className="border-b border-border bg-subtle text-left text-[11px] tracking-wide text-muted-foreground uppercase"><th className="px-4 py-2 font-medium">Version</th><th className="px-4 py-2 font-medium">Week</th><th className="px-4 py-2 font-medium">Status</th><th className="px-4 py-2 font-medium">By</th><th className="px-4 py-2 font-medium">When</th><th className="px-4 py-2 text-right font-medium">Changes</th><th className="px-4 py-2 font-medium">Note</th></tr></thead>
        <tbody className="divide-y divide-border">
          {versions.map((v) => {
            const current = v.status === 'Published' && !currentByWeek.has(v.weekStart) && !!currentByWeek.add(v.weekStart)
            return (
              <tr key={v.id}>
                <td className="px-4 py-2.5 font-mono text-xs text-foreground">{v.version.split(' ')[0]}</td>
                <td className="px-4 py-2.5 text-foreground">{rangeLabel(v.weekStart, addDays(v.weekStart, 6))}</td>
                <td className="px-4 py-2.5"><Badge tone={v.status === 'Published' ? (current ? 'success' : 'neutral') : v.status === 'Superseded' ? 'neutral' : 'warning'} dot>{current ? 'Current' : v.status}</Badge></td>
                <td className="px-4 py-2.5 text-muted-foreground">{v.by}</td>
                <td className="px-4 py-2.5 text-muted-foreground">{v.at}</td>
                <td className="px-4 py-2.5 text-right font-mono text-xs text-foreground tabular-nums">{v.changes}</td>
                <td className="px-4 py-2.5 text-xs text-muted-foreground">{v.note}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
      {!versions.length && <p className="px-4 py-10 text-center text-sm text-muted-foreground">No roster versions yet.</p>}
    </Card>
  )
}

function Audit() {
  const { activity } = useStore()
  const [kind, setKind] = useState('all')
  const [q, setQ] = useState('')
  const [rows, setRows] = useState<ApiActivity[]>([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const load = async (offset: number) => {
    setLoading(true)
    try {
      const r = await api.activity({ kind: kind === 'all' ? undefined : kind, q: q || undefined, limit: 50, offset })
      setRows((cur) => (offset ? [...cur, ...r.items] : r.items))
      setTotal(r.total)
      setError('')
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setLoading(false)
    }
  }
  useEffect(() => { const t = setTimeout(() => load(0), 200); return () => clearTimeout(t) }, [kind, q, activity[0]?.id]) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-2">
        <SearchInput value={q} onChange={setQ} placeholder="Search actor, event or target" label="Search audit log" className="w-72" />
        <Select label="Kind" value={kind} onChange={setKind} options={[{ value: 'all', label: 'All events' }, ...['shift', 'publish', 'leave', 'people', 'config'].map((k) => ({ value: k, label: k }))]} className="w-36" />
        <span className="ml-auto text-xs text-muted-foreground">{total} event{total === 1 ? '' : 's'} · stored in the database</span>
      </div>
      {error && <p role="alert" className="text-[13px] text-destructive">{error}</p>}
      <Card>
        <table className="w-full text-[13px]">
          <thead><tr className="border-b border-border bg-subtle text-left text-[11px] tracking-wide text-muted-foreground uppercase"><th className="px-4 py-2 font-medium">Time</th><th className="px-4 py-2 font-medium">Actor</th><th className="px-4 py-2 font-medium">Event</th><th className="px-4 py-2 font-medium">Target / detail</th><th className="px-4 py-2 font-medium">IP</th></tr></thead>
          <tbody className="divide-y divide-border">
            {rows.map((a) => (
              <tr key={a.id}>
                <td className="px-4 py-2.5 font-mono text-xs whitespace-nowrap text-muted-foreground">{stamp(a.at)}</td>
                <td className="px-4 py-2.5 text-foreground">{a.actor}</td>
                <td className="px-4 py-2.5 text-foreground">{a.event}</td>
                <td className="px-4 py-2.5 text-muted-foreground">{a.target}{a.detail && a.detail !== a.target && <span className="block text-[11px]">{a.detail}</span>}</td>
                <td className="px-4 py-2.5 font-mono text-xs text-muted-foreground">{a.ip ?? '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {loading && <p className="flex items-center justify-center gap-2 px-4 py-6 text-xs text-muted-foreground"><Loader2 className="size-3 animate-spin" /> Loading…</p>}
        {!loading && !rows.length && <p className="px-4 py-10 text-center text-sm text-muted-foreground">No events match.</p>}
      </Card>
      {rows.length < total && !loading && <Button variant="outline" size="sm" className="self-center" onClick={() => load(rows.length)}>Load more</Button>}
    </div>
  )
}
