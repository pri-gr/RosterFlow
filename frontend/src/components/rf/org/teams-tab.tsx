'use client'

import { useEffect, useState } from 'react'
import { Pencil, Plus, Power } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { api, type ApiEmployee, type ApiPod, type ApiTeam } from '@/lib/api'
import { errorMessage, useStore } from '@/lib/store'
import { Avatar, Badge, Card, EmptyState, SidePanel, TextField } from '../primitives'
import { FormError, TextArea, headRow, th } from './shared'

export function TeamsTab() {
  const { teams, refreshOrg, refreshActivity, toast } = useStore()
  const [editing, setEditing] = useState<ApiTeam | 'new' | null>(null)
  const [viewing, setViewing] = useState<ApiTeam | null>(null)

  const toggle = async (t: ApiTeam) => {
    try {
      await api.patchTeam(t.id, { is_active: !t.is_active })
      await Promise.all([refreshOrg(), refreshActivity()])
      toast({ tone: 'info', title: `${t.name} ${t.is_active ? 'deactivated' : 'reactivated'}`, description: t.is_active ? 'Its pods and employees are kept; new pods and employees cannot be added to an inactive team.' : undefined })
    } catch (e) {
      toast({ tone: 'error', title: 'Could not change team status', description: errorMessage(e) })
    }
  }

  return (
    <>
      <div className="flex items-center justify-between px-6 pt-5">
        <p className="text-xs text-muted-foreground">Teams group pods. Employees belong to one team and one pod.</p>
        <Button onClick={() => setEditing('new')}><Plus className="size-4" /> Add team</Button>
      </div>
      <div className="p-6">
        <Card>
          {teams.length === 0 ? <EmptyState icon={<Plus className="size-5" />} title="No teams yet" description="Add a team, then create pods inside it." /> : (
            <table className="w-full text-[13px]">
              <thead><tr className={headRow}><th className={th}>Team</th><th className={th}>Pods</th><th className={th}>Active employees</th><th className={th}>Status</th><th className={th} /></tr></thead>
              <tbody className="divide-y divide-border">
                {teams.map((t) => (
                  <tr key={t.id} className="cursor-pointer hover:bg-muted/40" onClick={() => setViewing(t)}>
                    <td className="px-4 py-2.5"><span className="font-medium text-foreground">{t.name}</span><span className="block text-[11px] text-muted-foreground">{t.description}</span></td>
                    <td className="px-4 py-2.5 text-muted-foreground">{t.pod_count}</td>
                    <td className="px-4 py-2.5 text-muted-foreground">{t.employee_count}</td>
                    <td className="px-4 py-2.5"><Badge tone={t.is_active ? 'success' : 'neutral'} dot>{t.is_active ? 'Active' : 'Inactive'}</Badge></td>
                    <td className="px-4 py-2.5 text-right" onClick={(e) => e.stopPropagation()}>
                      <Button size="sm" variant="ghost" onClick={() => setEditing(t)}><Pencil className="size-3.5" /> Edit</Button>
                      <Button size="sm" variant="ghost" onClick={() => toggle(t)}><Power className="size-3.5" /> {t.is_active ? 'Deactivate' : 'Reactivate'}</Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>
      </div>
      {editing && <TeamForm team={editing === 'new' ? null : editing} onClose={() => setEditing(null)} onSaved={async () => { await Promise.all([refreshOrg(), refreshActivity()]); setEditing(null) }} />}
      {viewing && <TeamDetail team={viewing} onClose={() => setViewing(null)} />}
    </>
  )
}

function TeamForm({ team, onClose, onSaved }: { team: ApiTeam | null; onClose: () => void; onSaved: () => Promise<void> }) {
  const { toast } = useStore()
  const [name, setName] = useState(team?.name ?? '')
  const [description, setDescription] = useState(team?.description ?? '')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const save = async () => {
    if (saving) return
    setSaving(true)
    setError('')
    try {
      if (team) await api.patchTeam(team.id, { name, description: description || null })
      else await api.createTeam({ name, description: description || null })
      toast({ tone: 'success', title: team ? 'Team updated' : 'Team created', description: name })
      await onSaved()
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setSaving(false)
    }
  }
  return (
    <SidePanel open onClose={onClose} title={team ? 'Edit team' : 'Add team'} subtitle="Teams contain pods." footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button disabled={saving || name.trim().length < 2} onClick={save}>{saving ? 'Saving…' : 'Save team'}</Button></>}>
      <div className="flex flex-col gap-4 p-5">
        <TextField label="Team name" value={name} onChange={(e) => setName(e.target.value)} maxLength={100} />
        <TextArea label="Description" value={description} onChange={setDescription} />
        <FormError message={error} />
      </div>
    </SidePanel>
  )
}

function TeamDetail({ team, onClose }: { team: ApiTeam; onClose: () => void }) {
  const { openProfile } = useStore()
  const [data, setData] = useState<(ApiTeam & { pods: ApiPod[]; employees: ApiEmployee[] }) | null>(null)
  const [error, setError] = useState('')
  useEffect(() => { api.team(team.id).then(setData).catch((e) => setError(errorMessage(e))) }, [team.id])
  return (
    <SidePanel open onClose={onClose} title={team.name} subtitle={team.description ?? undefined}>
      <div className="flex flex-col gap-5 p-5">
        <FormError message={error} />
        <section className="flex flex-col gap-2">
          <h3 className="text-[11px] font-medium tracking-wide text-muted-foreground uppercase">Pods ({data?.pods.length ?? '…'})</h3>
          <ul className="flex flex-col divide-y divide-border rounded-lg border border-border">
            {(data?.pods ?? []).map((p) => <li key={p.id} className="flex items-center justify-between px-3 py-2 text-[13px]"><span className="text-foreground">{p.name}</span><span className="text-xs text-muted-foreground">{p.employee_count} employees{p.is_active ? '' : ' · inactive'}</span></li>)}
            {data && !data.pods.length && <li className="px-3 py-3 text-xs text-muted-foreground">No pods in this team.</li>}
          </ul>
        </section>
        <section className="flex flex-col gap-2">
          <h3 className="text-[11px] font-medium tracking-wide text-muted-foreground uppercase">Employees ({data?.employees.length ?? '…'})</h3>
          <ul className="flex flex-col divide-y divide-border rounded-lg border border-border">
            {(data?.employees ?? []).map((e) => <li key={e.id}><button type="button" onClick={() => { onClose(); openProfile(String(e.id)) }} className="flex w-full items-center gap-2.5 px-3 py-2 text-left text-[13px] hover:bg-muted"><Avatar name={e.full_name} tone={e.id % 5} size="sm" /><span className="flex-1 text-foreground">{e.full_name}</span><span className="text-xs text-muted-foreground">{e.designation}{e.is_active ? '' : ' · inactive'}</span></button></li>)}
          </ul>
        </section>
      </div>
    </SidePanel>
  )
}
