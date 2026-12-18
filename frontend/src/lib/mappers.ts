import type { Activity, Brand, ChartColor, Conflict, Employee, LeaveStatus, LeaveType, Process, RosterVersion, Shift, ShiftType, TimeOff } from './types'
import type { ApiActivity, ApiBrand, ApiEmployee, ApiIssue, ApiLeave, ApiPod, ApiProcess, ApiRevision, ApiShift, ApiTeam } from './api'
import { toDate } from './date'

const CHART: ChartColor[] = ['chart-1', 'chart-2', 'chart-3', 'chart-4', 'chart-5']

export const mapBrand = (b: ApiBrand, i = 0): Brand => ({
  id: String(b.id), name: b.name, code: b.code, color: (CHART.includes(b.color as ChartColor) ? b.color : CHART[i % 5]) as ChartColor,
  active: b.is_active, description: b.description || '', region: b.region || 'Not set',
})

export const mapProcess = (p: ApiProcess): Process => ({
  id: String(p.id), brandId: String(p.brand_id ?? ''), name: p.name, active: p.is_active, required: p.required_staff, sla: p.sla, slaText: p.sla_text,
  goalType: p.service_goal_type, goalPercent: p.service_goal_percent, goalSeconds: p.service_goal_seconds, tatHours: p.turnaround_hours,
})

export function mapEmployee(e: ApiEmployee, ctx: { pods: ApiPod[]; teams: ApiTeam[]; processes: ApiProcess[] }): Employee {
  const qualified = ctx.processes.filter((p) => e.qualified_process_ids.includes(p.id))
  return {
    id: String(e.id), empId: e.employee_code, name: e.full_name, designation: e.designation,
    pod: ctx.pods.find((p) => p.id === e.pod_id)?.name ?? 'No pod', podId: e.pod_id ? String(e.pod_id) : undefined,
    team: ctx.teams.find((t) => t.id === e.team_id)?.name, teamId: e.team_id ? String(e.team_id) : undefined,
    assignments: qualified.map((p) => ({ brandId: String(p.brand_id ?? ''), processId: String(p.id) })),
    status: (e.is_active ? e.employment_status : 'Inactive') as Employee['status'], active: e.is_active,
    availability: e.availability as Employee['availability'], email: e.email, phone: e.phone || '', location: e.location || 'Not set',
    joined: e.joined_on || '', skills: e.skills || [], contractHours: e.contract_hours, tone: e.id % 5, compOff: e.comp_off_balance,
    annualBalance: e.annual_balance, homeBrandId: e.home_brand_id ? String(e.home_brand_id) : undefined,
    authorizedBrandIds: e.authorized_brand_ids.map(String), qualifiedProcessIds: e.qualified_process_ids.map(String),
  }
}

export const mapIssue = (i: ApiIssue): Conflict => ({ kind: i.kind, severity: i.severity, message: i.message })

export const mapShift = (s: ApiShift): Shift => ({
  id: String(s.id), employeeId: s.employee_id ? String(s.employee_id) : null, date: s.date, type: s.shift_type as ShiftType, start: s.start_time, end: s.end_time,
  brandId: String(s.brand_id), processId: String(s.process_id), status: s.status, note: s.notes || undefined,
  teamId: s.team_id ? String(s.team_id) : null, podId: s.pod_id ? String(s.pod_id) : null, breakMinutes: s.break_minutes, paidHours: s.paid_hours,
  overnight: s.overnight, issues: s.issues.map(mapIssue), revisionId: String(s.revision_id), weekStart: s.week_start,
})

export const mapLeave = (l: ApiLeave): TimeOff => ({
  id: String(l.id), employeeId: String(l.employee_id), start: l.start_date, end: l.end_date, type: l.leave_type as LeaveType, status: l.status as LeaveStatus,
  reason: l.reason || '', requestedOn: l.requested_on, decisionNote: l.decision_note, affectedShifts: l.affected_shifts,
  history: l.events.map((e) => ({ at: e.at.slice(0, 10), by: e.actor, action: e.action, note: e.note || undefined })),
})

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
export function stamp(iso: string | null) {
  if (!iso) return ''
  const d = new Date(iso + (iso.endsWith('Z') ? '' : 'Z'))
  return `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}, ${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`
}

export function ago(iso: string) {
  const t = new Date(iso + (iso.endsWith('Z') ? '' : 'Z')).getTime()
  const mins = Math.round((Date.now() - t) / 60000)
  if (mins < 1) return 'Just now'
  if (mins < 60) return `${mins} min ago`
  if (mins < 60 * 24) return `${Math.round(mins / 60)} h ago`
  if (mins < 60 * 48) return 'Yesterday'
  return stamp(iso)
}

export const mapActivity = (a: ApiActivity): Activity => ({
  id: String(a.id), actor: a.actor, action: a.action, target: a.target, at: ago(a.at), kind: (['shift', 'leave', 'publish', 'people', 'config'].includes(a.kind) ? a.kind : 'config') as Activity['kind'],
})

export const mapVersion = (r: ApiRevision): RosterVersion => ({
  id: String(r.id), version: r.status === 'Published' ? r.version : `${r.version} (${r.status.toLowerCase()})`, status: r.status, weekStart: r.week_start,
  week: r.week_start, by: r.published_by || r.last_edited_by || r.created_by, at: stamp(r.published_at || r.created_at), changes: r.changes, note: r.note || '',
})

export function dayOfWeek(date: string) {
  return toDate(date).getUTCDay()
}
