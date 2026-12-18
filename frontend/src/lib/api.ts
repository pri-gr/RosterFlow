const API_BASE = (import.meta.env.VITE_API_BASE_URL || 'http://localhost:8000').replace(/\/$/, '')
let accessToken: string | null = null
export const setAccessToken = (token: string | null) => { accessToken = token }

export interface ApiIssue { kind: string; severity: 'error' | 'warning'; message: string; shift_id?: number }

export class ApiError extends Error {
  status: number
  issues: ApiIssue[]
  /** true when the server could not be reached at all (as opposed to rejecting a request) */
  network: boolean
  constructor(message: string, status = 0, issues: ApiIssue[] = [], network = false) {
    super(message)
    this.status = status
    this.issues = issues
    this.network = network
  }
}

function messageFrom(body: any, status: number): { message: string; issues: ApiIssue[] } {
  const d = body?.detail
  if (typeof d === 'string') return { message: d, issues: [] }
  if (Array.isArray(d)) {
    // FastAPI/pydantic validation errors
    const first = d[0]
    const field = Array.isArray(first?.loc) ? first.loc.filter((x: unknown) => x !== 'body').join('.') : ''
    return { message: `${field ? field + ': ' : ''}${first?.msg ?? 'Invalid input'}`, issues: [] }
  }
  if (d && typeof d === 'object') return { message: d.message || `Request failed (${status})`, issues: d.issues || [] }
  return { message: `Request failed (${status})`, issues: [] }
}

async function raw(path: string, init?: RequestInit): Promise<Response> {
  let response: Response
  try {
    response = await fetch(`${API_BASE}${path}`, {
      ...init,
      headers: { 'Content-Type': 'application/json', ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}), ...(init?.headers || {}) },
    })
  } catch {
    throw new ApiError(`Cannot reach the RosterFlow API at ${API_BASE}. Check that the backend is running.`, 0, [], true)
  }
  if (!response.ok) {
    if (response.status === 401 && accessToken && typeof window !== 'undefined') window.dispatchEvent(new Event('rosterflow:unauthorized'))
    const body = await response.json().catch(() => null)
    const { message, issues } = messageFrom(body, response.status)
    throw new ApiError(message, response.status, issues)
  }
  return response
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  return (await raw(path, init)).json() as Promise<T>
}

const send = (method: string, body?: unknown): RequestInit => ({ method, body: body === undefined ? undefined : JSON.stringify(body) })
const qs = (o: Record<string, string | number | boolean | null | undefined>) => {
  const p = new URLSearchParams()
  Object.entries(o).forEach(([k, v]) => v !== undefined && v !== null && v !== '' && p.set(k, String(v)))
  const s = p.toString()
  return s ? `?${s}` : ''
}

// ---------------------------------------------------------------- types
export type ApiTeam = { id: number; name: string; description: string | null; is_active: boolean; pod_count: number; employee_count: number }
export type ApiPod = { id: number; name: string; team_id: number | null; team_name: string | null; is_active: boolean; employee_count: number }
export type ApiBrand = { id: number; name: string; code: string; description: string | null; region: string; color: string; is_active: boolean; process_count: number; authorized_employee_count: number }
export type ApiProcess = {
  id: number; name: string; brand_id: number | null; description: string | null; required_staff: number
  service_goal_type: 'answer' | 'tat'; service_goal_percent: number | null; service_goal_seconds: number | null; turnaround_hours: number | null
  sla: string; sla_text: string; is_active: boolean; qualified_employee_count: number
}
export type ApiEmployee = {
  id: number; employee_code: string; full_name: string; email: string; phone: string | null; designation: string; employment_status: string
  contract_hours: number; availability: string; location: string | null; joined_on: string | null; skills: string[]; comp_off_balance: number
  annual_balance: number; team_id: number | null; pod_id: number | null; home_brand_id: number | null; authorized_brand_ids: number[]
  qualified_process_ids: number[]; is_active: boolean
}
export type ApiShift = {
  id: number; revision_id: number; week_start: string; employee_id: number | null; date: string; shift_type: string; start_time: string; end_time: string
  overnight: boolean; break_minutes: number; paid_hours: number; team_id: number | null; pod_id: number | null; brand_id: number; process_id: number
  notes: string | null; status: 'Draft' | 'Published'; source_shift_id: number | null; issues: ApiIssue[]
}
export type ApiRevision = {
  id: number; week_start: string; version_no: number; version: string; status: string; note: string | null; changes: number; created_by: string
  created_at: string; last_edited_by: string | null; validated_by: string | null; validated_at: string | null; published_by: string | null
  published_at: string | null; shift_count: number | null
}
export type ApiWeek = { week_start: string; revision: ApiRevision | null; status: 'Draft' | 'Validated' | 'Published'; has_open_draft: boolean; published_version: string | null }
export type ApiLeave = {
  id: number; employee_id: number; start_date: string; end_date: string; leave_type: string; status: string; reason: string | null
  requested_on: string; decided_by: string | null; decided_at: string | null; decision_note: string | null
  events: { at: string; actor: string; action: string; note: string | null }[]
  affected_shifts?: number
  conflicting_shifts?: { id: number; date: string; shift_type: string; start_time: string; end_time: string; brand_id: number; process_id: number }[]
}
export type ApiActivity = { id: number; at: string; actor: string; kind: string; event: string; action: string; target: string; detail: string | null; ip: string | null }
export type ApiSettings = {
  rules: Record<string, boolean>; min_rest_hours: number; max_daily_hours: number; max_weekly_hours: number; coverage_target: number
  shift_templates: Record<string, { start: string; end: string }>; not_enforced: Record<string, string>; always_enforced: Record<string, string>
}
export type ShiftPayload = {
  employee_id: number | null; date: string; shift_type: string; start_time: string; end_time: string; break_minutes: number
  team_id: number | null; pod_id: number | null; brand_id: number; process_id: number; notes?: string | null
}
export type EmployeePayload = {
  employee_code: string; full_name: string; email: string; phone?: string | null; designation: string; employment_status: string
  contract_hours: number; availability: string; location?: string | null; skills?: string[]; team_id: number | null; pod_id: number | null
  home_brand_id: number | null; authorized_brand_ids: number[]; qualified_process_ids: number[]
}
export type Proposal = {
  shift_id: number; can_apply: boolean; changes: { field: string; from: string; to: string }[]; issues: ApiIssue[]
  revision_status: string; affects_published: boolean; note: string
}
export type Candidate = {
  employee_id: number; name: string; designation: string; pod_id: number | null; same_pod: boolean; week_hours: number; contract_hours: number
  warnings: ApiIssue[]; reasons: { ok: boolean; text: string }[]
}
export type ApiCoverage = {
  start: string; end: string; dates: string[]; total_required: number; total_assigned: number; pct: number; org_filtered: boolean; note: string | null
  rows: { process: ApiProcess; cells: Record<string, { required: number; assigned: number; open: number; pct: number; state: 'under' | 'ok' | 'over' }>; required: number; assigned: number; pct: number }[]
  understaffed: { process_id: number; date: string; required: number; assigned: number }[]
  overstaffed: { process_id: number; date: string; required: number; assigned: number }[]
  open_shifts: ApiShift[]
}
export type ApiReportSummary = {
  week_start: string; coverage_by_process: { name: string; coverage: number }[]; coverage_target: number
  utilisation_by_pod: { pod_id: number; pod: string; scheduled_hours: number; contract_hours: number; utilisation: number; overtime_hours: number }[]
  coverage_trend: { week: string; coverage: number; target: number }[]; approved_leave_days_by_month: Record<string, Record<string, number>>
  attendance_note: string; exports: { id: string; label: string; available: boolean; reason?: string }[]
}
export type ApiTimesheets = {
  week_start: string; days: string[]; published_version: string | null; actual_available: boolean; note: string
  rows: { employee_id: number; name: string; contract_hours: number; scheduled_by_day: number[]; scheduled_total: number; scheduled_over_contract: number; actual_hours: number | null }[]
}
export type ApiEmployeeProfile = ApiEmployee & {
  schedule: { id: number; date: string; shift_type: string; start_time: string; end_time: string; brand_id: number; process_id: number; status: string }[]
  time_off: ApiLeave[]; activity: ApiActivity[] & { id: number }[]
}

// ---------------------------------------------------------------- client
export type AdminProfile = { id: number; email: string; full_name: string; role: string }
export type LoginResponse = { access_token: string; token_type: string; expires_at: string; admin: AdminProfile }

export const api = {
  login: (email: string, password: string) => request<LoginResponse>('/api/v1/auth/login', send('POST', { email, password })),
  me: () => request<AdminProfile>('/api/v1/auth/me'),
  logout: () => request<{ logged_out: boolean }>('/api/v1/auth/logout', send('POST')),
  meta: () => request<{ server_date: string; focus_date: string; shift_templates: Record<string, { start: string; end: string }> }>('/api/v1/meta'),
  health: () => request<{ status: string }>('/health/db'),

  teams: () => request<ApiTeam[]>('/api/v1/teams'),
  team: (id: number | string) => request<ApiTeam & { pods: ApiPod[]; employees: ApiEmployee[] }>(`/api/v1/teams/${id}`),
  createTeam: (d: { name: string; description?: string | null }) => request<ApiTeam>('/api/v1/teams', send('POST', d)),
  patchTeam: (id: number | string, d: Partial<{ name: string; description: string | null; is_active: boolean }>) => request<ApiTeam>(`/api/v1/teams/${id}`, send('PATCH', d)),

  pods: () => request<ApiPod[]>('/api/v1/pods'),
  pod: (id: number | string) => request<ApiPod & { employees: ApiEmployee[] }>(`/api/v1/pods/${id}`),
  createPod: (d: { name: string; team_id: number }) => request<ApiPod>('/api/v1/pods', send('POST', d)),
  patchPod: (id: number | string, d: Partial<{ name: string; team_id: number; is_active: boolean }>) => request<ApiPod>(`/api/v1/pods/${id}`, send('PATCH', d)),

  brands: () => request<ApiBrand[]>('/api/v1/brands'),
  brand: (id: number | string) => request<ApiBrand & { processes: ApiProcess[]; authorized_employees: ApiEmployee[] }>(`/api/v1/brands/${id}`),
  createBrand: (d: { name: string; code: string; description?: string | null; region?: string; color?: string }) => request<ApiBrand>('/api/v1/brands', send('POST', d)),
  patchBrand: (id: number | string, d: Partial<{ name: string; code: string; description: string | null; region: string; color: string; is_active: boolean }>) => request<ApiBrand>(`/api/v1/brands/${id}`, send('PATCH', d)),

  processes: () => request<ApiProcess[]>('/api/v1/processes'),
  createProcess: (d: Record<string, unknown>) => request<ApiProcess>('/api/v1/processes', send('POST', d)),
  patchProcess: (id: number | string, d: Record<string, unknown>) => request<ApiProcess>(`/api/v1/processes/${id}`, send('PATCH', d)),

  employees: () => request<ApiEmployee[]>('/api/v1/employees'),
  employee: (id: number | string) => request<ApiEmployeeProfile>(`/api/v1/employees/${id}`),
  createEmployee: (d: EmployeePayload) => request<ApiEmployee>('/api/v1/employees', send('POST', d)),
  patchEmployee: (id: number | string, d: Record<string, unknown>) => request<ApiEmployee>(`/api/v1/employees/${id}`, send('PATCH', d)),
  replaceAccess: (id: number | string, d: { authorized_brand_ids: number[]; qualified_process_ids: number[] }) => request<ApiEmployee>(`/api/v1/employees/${id}/access`, send('PUT', d)),
  deactivateEmployee: (id: number | string) => request<ApiEmployee & { upcoming_shifts_flagged: number }>(`/api/v1/employees/${id}/deactivate`, send('POST')),
  reactivateEmployee: (id: number | string) => request<ApiEmployee>(`/api/v1/employees/${id}/reactivate`, send('POST')),

  schedule: (start: string, end: string) => request<{ start: string; end: string; weeks: ApiWeek[]; shifts: ApiShift[]; leave: { id: number; employee_id: number; start_date: string; end_date: string; leave_type: string; status: string }[] }>(`/api/v1/schedule${qs({ start, end })}`),
  previewShift: (d: ShiftPayload) => request<{ can_save: boolean; issues: ApiIssue[]; team_id: number | null; pod_id: number | null }>('/api/v1/shifts/preview', send('POST', d)),
  createShift: (d: ShiftPayload) => request<{ shift: ApiShift; revision: ApiRevision; warnings: ApiIssue[] }>('/api/v1/shifts', send('POST', d)),
  updateShift: (id: number | string, d: Record<string, unknown>) => request<{ shift: ApiShift; revision: ApiRevision; warnings: ApiIssue[] }>(`/api/v1/shifts/${id}`, send('PATCH', d)),
  removeShift: (id: number | string) => request<{ removed: boolean }>(`/api/v1/shifts/${id}`, send('DELETE')),
  proposeShift: (id: number | string, d: Record<string, unknown>) => request<Proposal>(`/api/v1/shifts/${id}/propose`, send('POST', d)),
  eligible: (id: number | string) => request<Candidate[]>(`/api/v1/shifts/${id}/eligible`),

  validateWeek: (week: string) => request<{ status: string; issues: ApiIssue[]; errors: number; warnings: number; revision: ApiRevision | null }>(`/api/v1/roster/weeks/${week}/validate`, send('POST')),
  saveDraft: (week: string, note?: string) => request<ApiRevision>(`/api/v1/roster/weeks/${week}/save-draft`, send('POST', { note })),
  publishWeek: (week: string, note?: string) => request<ApiRevision>(`/api/v1/roster/weeks/${week}/publish`, send('POST', { confirm: true, note })),
  discardDraft: (week: string) => request<{ discarded: boolean }>(`/api/v1/roster/weeks/${week}/discard-draft`, send('POST')),
  revisions: () => request<ApiRevision[]>('/api/v1/roster/revisions'),

  timeOff: () => request<ApiLeave[]>('/api/v1/time-off'),
  timeOffDetail: (id: number | string) => request<ApiLeave>(`/api/v1/time-off/${id}`),
  createTimeOff: (d: { employee_id: number; start_date: string; end_date: string; leave_type: string; reason?: string | null }) => request<ApiLeave>('/api/v1/time-off', send('POST', d)),
  decideTimeOff: (id: number | string, d: { decision: 'Approved' | 'Rejected'; note?: string | null }) => request<ApiLeave>(`/api/v1/time-off/${id}/decision`, send('POST', d)),
  rescheduleTimeOff: (id: number | string, d: { start_date: string; end_date: string }) => request<ApiLeave>(`/api/v1/time-off/${id}/reschedule`, send('POST', d)),
  releaseShifts: (id: number | string) => request<{ released: number }>(`/api/v1/time-off/${id}/release-shifts`, send('POST')),

  coverage: (p: { start: string; end: string; team_id?: string; pod_id?: string; brand_id?: string; process_id?: string }) => request<ApiCoverage>(`/api/v1/coverage${qs(p)}`),
  reports: (week_start?: string) => request<ApiReportSummary>(`/api/v1/reports/summary${qs({ week_start })}`),
  timesheets: (week_start: string) => request<ApiTimesheets>(`/api/v1/timesheets${qs({ week_start })}`),
  settings: () => request<ApiSettings>('/api/v1/settings'),
  updateSettings: (d: Record<string, unknown>) => request<ApiSettings>('/api/v1/settings', send('PUT', d)),
  activity: (p: { kind?: string; q?: string; limit?: number; offset?: number } = {}) => request<{ total: number; items: ApiActivity[] }>(`/api/v1/activity${qs(p)}`),

  /** Fetch a CSV from the server and hand it to the browser as a real download. Resolves only when a file was produced. */
  async download(report: string, start?: string, end?: string): Promise<string> {
    const res = await raw(`/api/v1/reports/export/${report}${qs({ start, end })}`)
    const blob = await res.blob()
    if (!blob.size) throw new ApiError('The server returned an empty file.')
    const cd = res.headers.get('Content-Disposition') || ''
    const name = /filename="?([^";]+)"?/.exec(cd)?.[1] || `${report}.csv`
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = name
    document.body.appendChild(a)
    a.click()
    a.remove()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
    return name
  },
}
