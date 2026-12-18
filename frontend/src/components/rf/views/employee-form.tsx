'use client'

import { useState } from 'react'
import { Button } from '@/components/ui/button'
import type { Employee } from '@/lib/types'
import { api, type EmployeePayload } from '@/lib/api'
import { errorMessage, useStore } from '@/lib/store'
import { Select, SidePanel, TextField } from '../primitives'
import { FormError } from '../org/shared'

const STATUSES = ['Active', 'Probation', 'On leave', 'Inactive']
const AVAIL = ['Full-time', 'Part-time', 'Weekdays only', 'No nights']

interface State {
  code: string; name: string; email: string; phone: string; designation: string; status: string; hours: string; availability: string; location: string
  teamId: string; podId: string; homeBrandId: string; brandIds: string[]; processIds: string[]
}

export function EmployeeForm({ employee, onClose, onSaved }: { employee: Employee | null; onClose: () => void; onSaved: (id: string) => void }) {
  const { teams, pods, brands, processes, refreshOrg, refreshActivity, toast } = useStore()
  const [s, setS] = useState<State>({
    code: employee?.empId ?? '', name: employee?.name ?? '', email: employee?.email ?? '', phone: employee?.phone ?? '', designation: employee?.designation ?? 'Associate',
    status: employee?.status ?? 'Active', hours: String(employee?.contractHours ?? 40), availability: employee?.availability ?? 'Full-time',
    location: employee && employee.location !== 'Not set' ? employee.location : '', teamId: employee?.teamId ?? '', podId: employee?.podId ?? '',
    homeBrandId: employee?.homeBrandId ?? '', brandIds: employee?.authorizedBrandIds ?? [], processIds: employee?.qualifiedProcessIds ?? [],
  })
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const set = (p: Partial<State>) => setS((cur) => ({ ...cur, ...p }))

  const podOptions = pods.filter((p) => (p.is_active || String(p.id) === s.podId) && (!s.teamId || String(p.team_id) === s.teamId))
  const chooseTeam = (teamId: string) => {
    const podOk = !s.podId || pods.find((p) => String(p.id) === s.podId)?.team_id === Number(teamId)
    set({ teamId, podId: teamId && !podOk ? '' : s.podId }) // clear an incompatible pod
  }
  const choosePod = (podId: string) => set({ podId, teamId: pods.find((p) => String(p.id) === podId)?.team_id ? String(pods.find((p) => String(p.id) === podId)!.team_id) : s.teamId })
  // choosing a home brand authorises it but never removes other authorisations
  const chooseHome = (id: string) => set({ homeBrandId: id, brandIds: id && !s.brandIds.includes(id) ? [...s.brandIds, id] : s.brandIds })
  const toggleBrand = (id: string, on: boolean) => {
    if (on) return set({ brandIds: [...s.brandIds, id] })
    const dropped = processes.filter((p) => p.brandId === id).map((p) => p.id)
    set({ brandIds: s.brandIds.filter((b) => b !== id), processIds: s.processIds.filter((p) => !dropped.includes(p)) }) // qualifications need an authorised brand
  }
  const toggleProcess = (id: string, on: boolean) => set({ processIds: on ? [...s.processIds, id] : s.processIds.filter((p) => p !== id) })

  const valid = s.code.trim().length >= 2 && s.name.trim().length >= 2 && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(s.email) && Number(s.hours) >= 1 && Number(s.hours) <= 80

  const save = async () => {
    if (saving) return
    setSaving(true)
    setError('')
    const base = {
      employee_code: s.code.trim(), full_name: s.name.trim(), email: s.email.trim(), phone: s.phone.trim() || null, designation: s.designation.trim() || 'Associate',
      employment_status: s.status, contract_hours: Number(s.hours), availability: s.availability, location: s.location.trim() || null,
      team_id: s.teamId ? Number(s.teamId) : null, pod_id: s.podId ? Number(s.podId) : null, home_brand_id: s.homeBrandId ? Number(s.homeBrandId) : null,
    }
    try {
      let id: string
      if (employee) {
        await api.patchEmployee(employee.id, base)
        await api.replaceAccess(employee.id, { authorized_brand_ids: s.brandIds.map(Number), qualified_process_ids: s.processIds.map(Number) })
        id = employee.id
      } else {
        const payload: EmployeePayload = { ...base, authorized_brand_ids: s.brandIds.map(Number), qualified_process_ids: s.processIds.map(Number) }
        id = String((await api.createEmployee(payload)).id)
      }
      await Promise.all([refreshOrg(), refreshActivity()])
      toast({ tone: 'success', title: employee ? 'Employee updated' : 'Employee added', description: `${s.name} is saved in the database.` })
      onSaved(id)
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setSaving(false)
    }
  }

  return (
    <SidePanel
      open
      onClose={onClose}
      width="w-[520px]"
      title={employee ? 'Edit employee' : 'Add employee'}
      subtitle="Set their team, home brand, and exactly which brands and processes they may work."
      footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button disabled={!valid || saving} onClick={save}>{saving ? 'Saving…' : employee ? 'Save changes' : 'Save employee'}</Button></>}
    >
      <div className="flex flex-col gap-5 p-5">
        <section className="grid grid-cols-2 gap-3">
          <TextField label="Employee ID / code" value={s.code} onChange={(e) => set({ code: e.target.value })} placeholder="RF-1100" />
          <TextField label="Full name" value={s.name} onChange={(e) => set({ name: e.target.value })} />
          <TextField label="Work email" type="email" value={s.email} onChange={(e) => set({ email: e.target.value })} />
          <TextField label="Phone" value={s.phone} onChange={(e) => set({ phone: e.target.value })} />
          <TextField label="Designation" value={s.designation} onChange={(e) => set({ designation: e.target.value })} />
          <TextField label="Location" value={s.location} onChange={(e) => set({ location: e.target.value })} />
          <Select label="Employment status" hideLabel={false} value={s.status} onChange={(v) => set({ status: v })} options={STATUSES.map((x) => ({ value: x, label: x }))} />
          <TextField label="Contract hours / week" type="number" min={1} max={80} value={s.hours} onChange={(e) => set({ hours: e.target.value })} />
          <Select label="Availability" hideLabel={false} value={s.availability} onChange={(v) => set({ availability: v })} options={AVAIL.map((x) => ({ value: x, label: x }))} className="col-span-2" />
        </section>

        <section className="grid grid-cols-2 gap-3">
          <Select label="Home team" hideLabel={false} value={s.teamId} onChange={chooseTeam} options={[{ value: '', label: 'No team' }, ...teams.filter((t) => t.is_active || String(t.id) === s.teamId).map((t) => ({ value: String(t.id), label: t.name }))]} />
          <Select label="Home pod" hideLabel={false} value={s.podId} onChange={choosePod} options={[{ value: '', label: s.teamId ? 'No pod' : 'No pod selected' }, ...podOptions.map((p) => ({ value: String(p.id), label: p.name }))]} />
          <Select label="Home brand" hideLabel={false} value={s.homeBrandId} onChange={chooseHome} className="col-span-2" options={[{ value: '', label: 'No home brand' }, ...brands.filter((b) => b.active || b.id === s.homeBrandId).map((b) => ({ value: b.id, label: b.name }))]} />
        </section>

        <section className="flex flex-col gap-2">
          <h3 className="text-xs font-semibold text-foreground">Brands this employee may work for</h3>
          <p className="text-[11px] text-muted-foreground">Selecting a home brand adds it here. Other authorisations are never removed for you. Unticking a brand also removes that brand’s process qualifications.</p>
          <div className="grid grid-cols-2 gap-1.5">
            {brands.map((b) => (
              <label key={b.id} className="flex items-center gap-2 rounded-md border border-border px-2.5 py-1.5 text-[13px] text-foreground">
                <input type="checkbox" checked={s.brandIds.includes(b.id)} disabled={s.homeBrandId === b.id} onChange={(e) => toggleBrand(b.id, e.target.checked)} />
                {b.name}{!b.active && <span className="text-[11px] text-muted-foreground">(inactive)</span>}{s.homeBrandId === b.id && <span className="text-[11px] text-muted-foreground">(home)</span>}
              </label>
            ))}
          </div>
        </section>

        <section className="flex flex-col gap-2">
          <h3 className="text-xs font-semibold text-foreground">Processes they are qualified for</h3>
          {s.brandIds.length === 0 && <p className="text-xs text-muted-foreground">Authorise at least one brand to choose its processes.</p>}
          {brands.filter((b) => s.brandIds.includes(b.id)).map((b) => (
            <fieldset key={b.id} className="rounded-md border border-border p-2.5">
              <legend className="px-1 text-[11px] font-medium text-muted-foreground">{b.name}</legend>
              <div className="flex flex-col gap-1.5">
                {processes.filter((p) => p.brandId === b.id).map((p) => (
                  <label key={p.id} className="flex items-center gap-2 text-[13px] text-foreground">
                    <input type="checkbox" checked={s.processIds.includes(p.id)} onChange={(e) => toggleProcess(p.id, e.target.checked)} />
                    {p.name}{!p.active && <span className="text-[11px] text-muted-foreground">(inactive)</span>}
                  </label>
                ))}
                {!processes.some((p) => p.brandId === b.id) && <span className="text-xs text-muted-foreground">This brand has no processes yet.</span>}
              </div>
            </fieldset>
          ))}
        </section>
        <FormError message={error} />
      </div>
    </SidePanel>
  )
}
