'use client'

import { useEffect, useState } from 'react'
import { Minus, Pencil, Plus, Users } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { TODAY, addDays, startOfWeek } from '@/lib/date'
import type { Brand, Process } from '@/lib/types'
import { api, type ApiEmployee } from '@/lib/api'
import { errorMessage, useStore } from '@/lib/store'
import { Avatar, Badge, BrandMark, Card, CoverageBar, Select, SidePanel, Switch, TextField, coverageTone } from '../primitives'
import { FormError, TextArea } from './shared'

export function BrandsTab() {
  const { brands, processes, employees, refreshOrg, refreshActivity, toast } = useStore()
  const [brandForm, setBrandForm] = useState<Brand | 'new' | null>(null)
  const [processForm, setProcessForm] = useState<{ process: Process | null; brandId: string } | null>(null)
  const [authorised, setAuthorised] = useState<Brand | null>(null)
  const [weekPct, setWeekPct] = useState<Record<string, number>>({})

  // coverage for the current week comes from the database, not from whatever the schedule view loaded
  useEffect(() => {
    const wk = startOfWeek(TODAY)
    api.coverage({ start: wk, end: addDays(wk, 6) }).then((c) => setWeekPct(Object.fromEntries(c.rows.map((r) => [String(r.process.id), r.pct])))).catch(() => undefined)
  }, [processes])

  const patch = async (what: 'brand' | 'process', id: string, body: Record<string, unknown>, ok: string) => {
    try {
      if (what === 'brand') await api.patchBrand(id, body)
      else await api.patchProcess(id, body)
      await Promise.all([refreshOrg(), refreshActivity()])
      toast({ tone: 'info', title: ok })
    } catch (e) {
      toast({ tone: 'error', title: 'Could not save change', description: errorMessage(e) })
    }
  }

  return (
    <>
      <div className="flex items-center justify-between px-6 pt-5">
        <p className="text-xs text-muted-foreground">Client brands, the processes they need, and the minimum staffing and service goal for each.</p>
        <Button onClick={() => setBrandForm('new')}><Plus className="size-4" /> Add brand</Button>
      </div>
      <div className="grid grid-cols-2 gap-5 p-6">
        {!brands.length && <Card className="col-span-2 p-8 text-center"><p className="text-sm font-medium text-foreground">No brands yet.</p><p className="mt-1 text-xs text-muted-foreground">Add a brand, then add the processes employees work on.</p></Card>}
        {brands.map((b) => {
          const ps = processes.filter((p) => p.brandId === b.id)
          const agents = employees.filter((e) => e.authorizedBrandIds?.includes(b.id)).length
          return (
            <Card key={b.id} className={cn(!b.active && 'opacity-60')}>
              <div className="flex items-start gap-3 border-b border-border p-4">
                <BrandMark color={b.color} className="mt-1.5 size-2.5" />
                <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="flex items-center gap-2">
                    <h2 className="text-sm font-semibold text-foreground">{b.name}</h2>
                    <Badge>{b.code}</Badge>
                    <span className="text-xs text-muted-foreground">{b.region}</span>
                  </span>
                  <p className="text-xs leading-relaxed text-muted-foreground">{b.description}</p>
                  <button type="button" onClick={() => setAuthorised(b)} className="flex w-fit items-center gap-1 text-xs text-primary hover:underline"><Users className="size-3" /> {agents} authorised employee{agents === 1 ? '' : 's'} · {ps.length} process{ps.length === 1 ? '' : 'es'}</button>
                </div>
                <Button variant="ghost" size="icon-sm" aria-label={`Edit ${b.name}`} onClick={() => setBrandForm(b)}><Pencil /></Button>
                <Switch checked={b.active} label={`${b.name} active`} onChange={(v) => patch('brand', b.id, { is_active: v }, `${b.name} ${v ? 'reactivated' : 'deactivated'}`)} />
              </div>
              <div className="flex justify-end border-b border-border px-4 py-2"><Button variant="outline" size="sm" disabled={!b.active} onClick={() => setProcessForm({ process: null, brandId: b.id })}><Plus className="size-3.5" /> Add process</Button></div>
              <ul className="divide-y divide-border">
                {ps.map((p) => {
                  const pct = weekPct[p.id] ?? 0
                  return (
                    <li key={p.id} className="flex items-center gap-3 px-4 py-2.5">
                      <div className="flex min-w-0 flex-1 flex-col">
                        <span className="text-[13px] font-medium text-foreground">{p.name}</span>
                        <span className="text-[11px] text-muted-foreground">Service goal: {p.slaText}</span>
                      </div>
                      <div className="flex w-28 flex-col gap-1">
                        <span className={cn('text-right font-mono text-[11px] tabular-nums', coverageTone(pct))}>{pct}% this week</span>
                        <CoverageBar pct={pct} size="sm" />
                      </div>
                      <div className="flex items-center gap-1" aria-label={`Required headcount for ${p.name}`}>
                        <Button variant="outline" size="icon-xs" aria-label="Decrease" disabled={p.required <= 0} onClick={() => patch('process', p.id, { required_staff: p.required - 1 }, `${p.name}: ${p.required - 1} required`)}><Minus /></Button>
                        <span className="w-7 text-center font-mono text-sm text-foreground tabular-nums">{p.required}</span>
                        <Button variant="outline" size="icon-xs" aria-label="Increase" onClick={() => patch('process', p.id, { required_staff: p.required + 1 }, `${p.name}: ${p.required + 1} required`)}><Plus /></Button>
                      </div>
                      <Button variant="ghost" size="icon-sm" aria-label={`Edit ${p.name}`} onClick={() => setProcessForm({ process: p, brandId: p.brandId })}><Pencil /></Button>
                      <Switch checked={p.active} label={`${p.name} active`} onChange={(v) => patch('process', p.id, { is_active: v }, `${p.name} ${v ? 'reactivated' : 'deactivated'}`)} />
                    </li>
                  )
                })}
                {!ps.length && <li className="px-4 py-3 text-xs text-muted-foreground">No processes yet.</li>}
              </ul>
            </Card>
          )
        })}
      </div>
      {brandForm && <BrandForm brand={brandForm === 'new' ? null : brandForm} onClose={() => setBrandForm(null)} />}
      {processForm && <ProcessForm {...processForm} onClose={() => setProcessForm(null)} />}
      {authorised && <AuthorisedPanel brand={authorised} onClose={() => setAuthorised(null)} />}
    </>
  )
}

function BrandForm({ brand, onClose }: { brand: Brand | null; onClose: () => void }) {
  const { brands, refreshOrg, refreshActivity, toast } = useStore()
  const [name, setName] = useState(brand?.name ?? '')
  const [code, setCode] = useState(brand?.code ?? '')
  const [region, setRegion] = useState(brand?.region === 'Not set' ? '' : brand?.region ?? '')
  const [description, setDescription] = useState(brand?.description ?? '')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const save = async () => {
    if (saving) return
    setSaving(true)
    setError('')
    try {
      if (brand) await api.patchBrand(brand.id, { name, code, region: region || 'Not set', description })
      else await api.createBrand({ name, code, region: region || 'Not set', description, color: `chart-${(brands.length % 5) + 1}` })
      await Promise.all([refreshOrg(), refreshActivity()])
      toast({ tone: 'success', title: brand ? 'Brand updated' : 'Brand created', description: name })
      onClose()
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setSaving(false)
    }
  }
  return (
    <SidePanel open onClose={onClose} title={brand ? 'Edit brand' : 'Add brand'} subtitle="A client account that owns processes." footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button disabled={saving || name.trim().length < 2 || code.trim().length < 2} onClick={save}>{saving ? 'Saving…' : 'Save brand'}</Button></>}>
      <div className="flex flex-col gap-4 p-5">
        <TextField label="Brand name" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} />
        <TextField label="Short code" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} maxLength={20} hint="Unique, e.g. NWT" />
        <TextField label="Region" value={region} onChange={(e) => setRegion(e.target.value)} maxLength={80} />
        <TextArea label="Description" value={description} onChange={setDescription} />
        <FormError message={error} />
      </div>
    </SidePanel>
  )
}

function ProcessForm({ process, brandId, onClose }: { process: Process | null; brandId: string; onClose: () => void }) {
  const { brands, refreshOrg, refreshActivity, toast } = useStore()
  const [name, setName] = useState(process?.name ?? '')
  const [parent, setParent] = useState(brandId)
  const [required, setRequired] = useState(String(process?.required ?? 1))
  const [goalType, setGoalType] = useState<'answer' | 'tat'>(process?.goalType ?? 'answer')
  const [percent, setPercent] = useState(String(process?.goalPercent ?? 80))
  const [seconds, setSeconds] = useState(String(process?.goalSeconds ?? 20))
  const [hours, setHours] = useState(String(process?.tatHours ?? 24))
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const save = async () => {
    if (saving) return
    setSaving(true)
    setError('')
    const body: Record<string, unknown> = {
      name, brand_id: Number(parent), required_staff: Number(required), service_goal_type: goalType,
      ...(goalType === 'answer' ? { service_goal_percent: Number(percent), service_goal_seconds: Number(seconds) } : { turnaround_hours: Number(hours) }),
    }
    try {
      if (process) await api.patchProcess(process.id, body)
      else await api.createProcess(body)
      await Promise.all([refreshOrg(), refreshActivity()])
      toast({ tone: 'success', title: process ? 'Process updated' : 'Process created', description: name })
      onClose()
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setSaving(false)
    }
  }
  return (
    <SidePanel open onClose={onClose} title={process ? 'Edit process' : 'Add process'} subtitle="The work a brand needs employees to handle." footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button disabled={saving || name.trim().length < 2 || !parent || Number(required) < 0} onClick={save}>{saving ? 'Saving…' : 'Save process'}</Button></>}>
      <div className="flex flex-col gap-4 p-5">
        <TextField label="Process name" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} />
        <Select label="Parent brand" hideLabel={false} value={parent} onChange={setParent} options={[{ value: '', label: 'Select a brand' }, ...brands.filter((b) => b.active || b.id === parent).map((b) => ({ value: b.id, label: b.name }))]} />
        <TextField label="Minimum employees required per day" type="number" min={0} max={500} value={required} onChange={(e) => setRequired(e.target.value)} />
        <Select label="Service goal type" hideLabel={false} value={goalType} onChange={(v) => setGoalType(v as 'answer' | 'tat')} options={[{ value: 'answer', label: 'Answer within a time (contact centre)' }, { value: 'tat', label: 'Turnaround time (back office)' }]} />
        {goalType === 'answer' ? (
          <div className="grid grid-cols-2 gap-3">
            <TextField label="Percent of contacts" type="number" min={1} max={100} value={percent} onChange={(e) => setPercent(e.target.value)} />
            <TextField label="Within (seconds)" type="number" min={1} value={seconds} onChange={(e) => setSeconds(e.target.value)} />
          </div>
        ) : (
          <TextField label="Turnaround (hours)" type="number" min={1} value={hours} onChange={(e) => setHours(e.target.value)} />
        )}
        <FormError message={error} />
      </div>
    </SidePanel>
  )
}

function AuthorisedPanel({ brand, onClose }: { brand: Brand; onClose: () => void }) {
  const { openProfile } = useStore()
  const [list, setList] = useState<ApiEmployee[] | null>(null)
  const [error, setError] = useState('')
  useEffect(() => { api.brand(brand.id).then((d) => setList(d.authorized_employees)).catch((e) => setError(errorMessage(e))) }, [brand.id])
  return (
    <SidePanel open onClose={onClose} title={`${brand.name} — authorised employees`} subtitle="Employees allowed to work for this brand">
      <div className="flex flex-col gap-3 p-5">
        <FormError message={error} />
        <ul className="flex flex-col divide-y divide-border rounded-lg border border-border">
          {(list ?? []).map((e) => <li key={e.id}><button type="button" onClick={() => { onClose(); openProfile(String(e.id)) }} className="flex w-full items-center gap-2.5 px-3 py-2 text-left text-[13px] hover:bg-muted"><Avatar name={e.full_name} tone={e.id % 5} size="sm" /><span className="flex-1 text-foreground">{e.full_name}</span><span className="text-xs text-muted-foreground">{e.designation}{e.is_active ? '' : ' · inactive'}</span></button></li>)}
          {list && !list.length && <li className="px-3 py-3 text-xs text-muted-foreground">Nobody is authorised for this brand yet.</li>}
        </ul>
      </div>
    </SidePanel>
  )
}
