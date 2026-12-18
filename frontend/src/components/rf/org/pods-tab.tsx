'use client'

import { useEffect, useState } from 'react'
import { Pencil, Plus, Power } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { api, type ApiEmployee, type ApiPod } from '@/lib/api'
import { errorMessage, useStore } from '@/lib/store'
import { Avatar, Badge, Card, EmptyState, Select, SidePanel, TextField } from '../primitives'
import { FormError, headRow, th } from './shared'

export function PodsTab() {
  const { pods, teams, refreshOrg, refreshActivity, toast } = useStore()
  const [editing, setEditing] = useState<ApiPod | 'new' | null>(null)
  const [viewing, setViewing] = useState<ApiPod | null>(null)
  const [teamF, setTeamF] = useState('all')
  const list = pods.filter((p) => teamF === 'all' || String(p.team_id) === teamF)

  const toggle = async (p: ApiPod) => {
    try {
      await api.patchPod(p.id, { is_active: !p.is_active })
      await Promise.all([refreshOrg(), refreshActivity()])
      toast({ tone: 'info', title: `${p.name} ${p.is_active ? 'deactivated' : 'reactivated'}` })
    } catch (e) {
      toast({ tone: 'error', title: 'Could not change pod status', description: errorMessage(e) })
    }
  }

  return (
    <>
      <div className="flex items-center justify-between gap-3 px-6 pt-5">
        <Select label="Team" value={teamF} onChange={setTeamF} options={[{ value: 'all', label: 'All teams' }, ...teams.map((t) => ({ value: String(t.id), label: t.name }))]} className="w-52" />
        <Button onClick={() => setEditing('new')} disabled={!teams.some((t) => t.is_active)} title={teams.some((t) => t.is_active) ? undefined : 'Create an active team first'}><Plus className="size-4" /> Add pod</Button>
      </div>
      <div className="p-6">
        <Card>
          {list.length === 0 ? <EmptyState icon={<Plus className="size-5" />} title="No pods" description="Pods always belong to a team. Add a team first, then add pods to it." /> : (
            <table className="w-full text-[13px]">
              <thead><tr className={headRow}><th className={th}>Pod</th><th className={th}>Team</th><th className={th}>Active employees</th><th className={th}>Status</th><th className={th} /></tr></thead>
              <tbody className="divide-y divide-border">
                {list.map((p) => (
                  <tr key={p.id} className="cursor-pointer hover:bg-muted/40" onClick={() => setViewing(p)}>
                    <td className="px-4 py-2.5 font-medium text-foreground">{p.name}</td>
                    <td className="px-4 py-2.5 text-muted-foreground">{p.team_name ?? <span className="text-destructive">No team</span>}</td>
                    <td className="px-4 py-2.5 text-muted-foreground">{p.employee_count}</td>
                    <td className="px-4 py-2.5"><Badge tone={p.is_active ? 'success' : 'neutral'} dot>{p.is_active ? 'Active' : 'Inactive'}</Badge></td>
                    <td className="px-4 py-2.5 text-right" onClick={(e) => e.stopPropagation()}>
                      <Button size="sm" variant="ghost" onClick={() => setEditing(p)}><Pencil className="size-3.5" /> Edit</Button>
                      <Button size="sm" variant="ghost" onClick={() => toggle(p)}><Power className="size-3.5" /> {p.is_active ? 'Deactivate' : 'Reactivate'}</Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>
      </div>
      {editing && <PodForm pod={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
      {viewing && <PodDetail pod={viewing} onClose={() => setViewing(null)} />}
    </>
  )
}

function PodForm({ pod, onClose }: { pod: ApiPod | null; onClose: () => void }) {
  const { teams, refreshOrg, refreshActivity, toast } = useStore()
  const [name, setName] = useState(pod?.name ?? '')
  const [teamId, setTeamId] = useState(pod?.team_id ? String(pod.team_id) : '')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const moving = !!pod && !!teamId && Number(teamId) !== pod.team_id
  const save = async () => {
    if (saving) return
    setSaving(true)
    setError('')
    try {
      if (pod) await api.patchPod(pod.id, { name, team_id: Number(teamId) })
      else await api.createPod({ name, team_id: Number(teamId) })
      await Promise.all([refreshOrg(), refreshActivity()])
      toast({ tone: 'success', title: pod ? 'Pod updated' : 'Pod created', description: `${name} · ${teams.find((t) => String(t.id) === teamId)?.name}` })
      onClose()
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setSaving(false)
    }
  }
  return (
    <SidePanel open onClose={onClose} title={pod ? 'Edit pod' : 'Add pod'} subtitle="Every pod belongs to a team." footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button disabled={saving || name.trim().length < 2 || !teamId} onClick={save}>{saving ? 'Saving…' : 'Save pod'}</Button></>}>
      <div className="flex flex-col gap-4 p-5">
        <TextField label="Pod name" value={name} onChange={(e) => setName(e.target.value)} maxLength={100} />
        <Select label="Parent team" hideLabel={false} value={teamId} onChange={setTeamId} options={[{ value: '', label: 'Select a team' }, ...teams.filter((t) => t.is_active || String(t.id) === teamId).map((t) => ({ value: String(t.id), label: t.name }))]} />
        {moving && <p className="rounded-md bg-muted px-3 py-2 text-xs text-muted-foreground">Moving this pod also moves its {pod?.employee_count} active employee(s) and the pod’s unpublished draft shifts to the new team. Published rosters are not changed.</p>}
        <FormError message={error} />
      </div>
    </SidePanel>
  )
}

function PodDetail({ pod, onClose }: { pod: ApiPod; onClose: () => void }) {
  const { openProfile } = useStore()
  const [employees, setEmployees] = useState<ApiEmployee[] | null>(null)
  const [error, setError] = useState('')
  useEffect(() => { api.pod(pod.id).then((d) => setEmployees(d.employees)).catch((e) => setError(errorMessage(e))) }, [pod.id])
  return (
    <SidePanel open onClose={onClose} title={pod.name} subtitle={pod.team_name ?? 'No team'}>
      <div className="flex flex-col gap-3 p-5">
        <FormError message={error} />
        <h3 className="text-[11px] font-medium tracking-wide text-muted-foreground uppercase">Employees ({employees?.length ?? '…'})</h3>
        <ul className="flex flex-col divide-y divide-border rounded-lg border border-border">
          {(employees ?? []).map((e) => <li key={e.id}><button type="button" onClick={() => { onClose(); openProfile(String(e.id)) }} className="flex w-full items-center gap-2.5 px-3 py-2 text-left text-[13px] hover:bg-muted"><Avatar name={e.full_name} tone={e.id % 5} size="sm" /><span className="flex-1 text-foreground">{e.full_name}</span><span className="text-xs text-muted-foreground">{e.designation}{e.is_active ? '' : ' · inactive'}</span></button></li>)}
          {employees && !employees.length && <li className="px-3 py-3 text-xs text-muted-foreground">No employees in this pod.</li>}
        </ul>
      </div>
    </SidePanel>
  )
}
