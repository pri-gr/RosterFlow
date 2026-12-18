'use client'

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import type { Activity, Brand, Employee, Process, RosterStatus, RosterVersion, Shift, ShiftTemplates, TimeOff } from './types'
import { TODAY, addDays, setToday, startOfWeek } from './date'
import { ApiError, api, type ApiPod, type ApiSettings, type ApiTeam, type ApiWeek, type ApiIssue, type ApiProcess } from './api'
import { mapActivity, mapBrand, mapEmployee, mapLeave, mapProcess, mapShift, mapVersion } from './mappers'

export type View = 'overview' | 'schedule' | 'people' | 'brands' | 'timeoff' | 'coverage' | 'timesheets' | 'reports' | 'settings'

export interface Toast {
  id: number
  title: string
  description?: string
  tone: 'success' | 'info' | 'warning' | 'error'
  action?: { label: string; onClick: () => void }
}

export interface ShiftInput {
  employeeId: string | null
  date: string
  type: string
  start: string
  end: string
  breakMinutes: number
  teamId: string | null
  podId: string | null
  brandId: string
  processId: string
  note?: string | null
}

const ME = 'Jordan Ellis'
const num = (s: string | null | undefined) => (s ? Number(s) : null)

export const errorMessage = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong')

function useStoreValue() {
  const [view, setView] = useState<View>('schedule')
  const [profileId, setProfileId] = useState<string | null>(null)
  const [boot, setBoot] = useState<'loading' | 'ready' | 'error'>('loading')
  const [bootError, setBootError] = useState('')

  const [teams, setTeams] = useState<ApiTeam[]>([])
  const [pods, setPods] = useState<ApiPod[]>([])
  const [apiProcesses, setApiProcesses] = useState<ApiProcess[]>([])
  const [brands, setBrands] = useState<Brand[]>([])
  const [processes, setProcesses] = useState<Process[]>([])
  const [employees, setEmployees] = useState<Employee[]>([])
  const [leaves, setLeaves] = useState<TimeOff[]>([])
  const [shifts, setShifts] = useState<Shift[]>([])
  const [weeks, setWeeks] = useState<Record<string, ApiWeek>>({})
  const [calendarLeave, setCalendarLeave] = useState<{ id: string; employeeId: string; start: string; end: string; status: string }[]>([])
  const [scheduleLoading, setScheduleLoading] = useState(false)
  const [scheduleError, setScheduleError] = useState('')
  const [activity, setActivity] = useState<Activity[]>([])
  const [versions, setVersions] = useState<RosterVersion[]>([])
  const [settings, setSettings] = useState<ApiSettings | null>(null)
  const [shiftTimes, setShiftTimes] = useState<ShiftTemplates>({})
  const [toasts, setToasts] = useState<Toast[]>([])
  const toastId = useRef(0)
  const range = useRef<[string, string] | null>(null)
  const [openShiftCount, setOpenShiftCount] = useState(0)

  const toast = useCallback((t: Omit<Toast, 'id'>) => {
    const id = ++toastId.current
    setToasts((prev) => [...prev, { ...t, id }])
    setTimeout(() => setToasts((prev) => prev.filter((x) => x.id !== id)), t.tone === 'error' ? 8000 : 5000)
  }, [])
  const dismissToast = useCallback((id: number) => setToasts((p) => p.filter((t) => t.id !== id)), [])

  // ---------------------------------------------------------------- refreshers (the database is the only source of truth)
  const refreshOrg = useCallback(async () => {
    const [t, p, b, pr, e] = await Promise.all([api.teams(), api.pods(), api.brands(), api.processes(), api.employees()])
    setTeams(t)
    setPods(p)
    setApiProcesses(pr)
    setBrands(b.map(mapBrand))
    setProcesses(pr.map(mapProcess))
    setEmployees(e.map((x) => mapEmployee(x, { pods: p, teams: t, processes: pr })))
  }, [])
  const refreshLeaves = useCallback(async () => setLeaves((await api.timeOff()).map(mapLeave)), [])
  const refreshActivity = useCallback(async () => setActivity((await api.activity({ limit: 40 })).items.map(mapActivity)), [])
  const refreshVersions = useCallback(async () => setVersions((await api.revisions()).map(mapVersion)), [])
  const refreshBadges = useCallback(async () => {
    const wk = startOfWeek(TODAY)
    const c = await api.coverage({ start: wk, end: addDays(wk, 6) })
    setOpenShiftCount(c.open_shifts.length)
  }, [])
  const refreshSettings = useCallback(async () => {
    const s = await api.settings()
    setSettings(s)
    setShiftTimes(s.shift_templates)
  }, [])

  const loadSchedule = useCallback(async (start: string, end: string) => {
    range.current = [start, end]
    setScheduleLoading(true)
    try {
      const r = await api.schedule(start, end)
      if (range.current?.[0] !== start || range.current?.[1] !== end) return // a newer request superseded this one
      setShifts(r.shifts.map(mapShift))
      setWeeks(Object.fromEntries(r.weeks.map((w) => [w.week_start, w])))
      setCalendarLeave(r.leave.map((l) => ({ id: String(l.id), employeeId: String(l.employee_id), start: l.start_date, end: l.end_date, status: l.status })))
      setScheduleError('')
    } catch (e) {
      setScheduleError(errorMessage(e))
      throw e
    } finally {
      setScheduleLoading(false)
    }
  }, [])
  const refreshSchedule = useCallback(async () => {
    if (range.current) await loadSchedule(range.current[0], range.current[1])
  }, [loadSchedule])

  /** After any roster mutation: schedule, activity feed and version history are all re-read from MySQL. */
  const afterRosterChange = useCallback(async () => {
    await Promise.all([refreshSchedule(), refreshActivity(), refreshVersions(), refreshBadges().catch(() => undefined)])
  }, [refreshSchedule, refreshActivity, refreshVersions, refreshBadges])

  const bootstrap = useCallback(async () => {
    setBoot('loading')
    try {
      const meta = await api.meta()
      setToday(meta.focus_date)
      setShiftTimes(meta.shift_templates)
      await Promise.all([refreshOrg(), refreshLeaves(), refreshActivity(), refreshVersions(), refreshSettings(), refreshBadges()])
      setBoot('ready')
      setBootError('')
    } catch (e) {
      setBootError(errorMessage(e))
      setBoot('error')
    }
  }, [refreshOrg, refreshLeaves, refreshActivity, refreshVersions, refreshSettings, refreshBadges])

  useEffect(() => {
    bootstrap()
  }, [bootstrap])

  // ---------------------------------------------------------------- roster actions
  const toPayload = (s: ShiftInput) => ({
    employee_id: num(s.employeeId), date: s.date, shift_type: s.type, start_time: s.start, end_time: s.end, break_minutes: s.breakMinutes,
    team_id: num(s.teamId), pod_id: num(s.podId), brand_id: Number(s.brandId), process_id: Number(s.processId), notes: s.note || null,
  })
  const previewShift = useCallback((s: ShiftInput) => api.previewShift(toPayload(s)), [])
  const addShift = useCallback(async (s: ShiftInput) => {
    const r = await api.createShift(toPayload(s))
    await afterRosterChange()
    return r
  }, [afterRosterChange])

  const updateShift = useCallback(async (id: string, p: Partial<ShiftInput>) => {
    const body: Record<string, unknown> = {}
    if (p.employeeId === null) body.unassign = true
    else if (p.employeeId !== undefined) body.employee_id = Number(p.employeeId)
    if (p.date) body.date = p.date
    if (p.type) body.shift_type = p.type
    if (p.start) body.start_time = p.start
    if (p.end) body.end_time = p.end
    if (p.breakMinutes !== undefined) body.break_minutes = p.breakMinutes
    if (p.teamId) body.team_id = Number(p.teamId)
    if (p.podId) body.pod_id = Number(p.podId)
    if (p.podId === null) body.clear_pod = true
    if (p.brandId) body.brand_id = Number(p.brandId)
    if (p.processId) body.process_id = Number(p.processId)
    if (p.note !== undefined) body.notes = p.note ?? ''
    const r = await api.updateShift(id, body)
    await afterRosterChange()
    return r
  }, [afterRosterChange])

  const removeShift = useCallback(async (id: string) => {
    await api.removeShift(id)
    await afterRosterChange()
  }, [afterRosterChange])

  const validateWeek = useCallback(async (week: string) => {
    const r = await api.validateWeek(week)
    await afterRosterChange()
    return r
  }, [afterRosterChange])
  const saveDraft = useCallback(async (week: string, note?: string) => {
    const r = await api.saveDraft(week, note)
    await afterRosterChange()
    return r
  }, [afterRosterChange])
  const publishWeek = useCallback(async (week: string, note?: string) => {
    const r = await api.publishWeek(week, note)
    await afterRosterChange()
    return r
  }, [afterRosterChange])

  // ---------------------------------------------------------------- leave actions
  const createLeave = useCallback(async (d: { employeeId: string; start: string; end: string; type: string; reason?: string }) => {
    const r = await api.createTimeOff({ employee_id: Number(d.employeeId), start_date: d.start, end_date: d.end, leave_type: d.type, reason: d.reason || null })
    await Promise.all([refreshLeaves(), refreshActivity(), refreshSchedule().catch(() => undefined)])
    return r
  }, [refreshLeaves, refreshActivity, refreshSchedule])
  const decideLeave = useCallback(async (id: string, decision: 'Approved' | 'Rejected', note?: string) => {
    const r = await api.decideTimeOff(id, { decision, note: note || null })
    await Promise.all([refreshLeaves(), refreshActivity(), refreshSchedule().catch(() => undefined)])
    return r
  }, [refreshLeaves, refreshActivity, refreshSchedule])
  const rescheduleLeave = useCallback(async (id: string, start: string, end: string) => {
    const r = await api.rescheduleTimeOff(id, { start_date: start, end_date: end })
    await Promise.all([refreshLeaves(), refreshActivity(), refreshSchedule().catch(() => undefined)])
    return r
  }, [refreshLeaves, refreshActivity, refreshSchedule])
  const releaseLeaveShifts = useCallback(async (id: string) => {
    const r = await api.releaseShifts(id)
    await afterRosterChange()
    return r
  }, [afterRosterChange])

  const employeeName = useCallback((id: string | null) => (id ? employees.find((e) => e.id === id)?.name ?? 'Unknown' : 'Open shift'), [employees])
  const rosterStatus = useMemo(() => Object.fromEntries(Object.entries(weeks).map(([k, w]) => [k, w.status])) as Record<string, RosterStatus>, [weeks])

  return {
    me: ME, boot, bootError, retry: bootstrap, view, setView, profileId,
    openProfile: (id: string | null) => { setProfileId(id); if (id) setView('people') },
    teams, pods, apiProcesses, brands, processes, employees, leaves, shifts, weeks, rosterStatus, calendarLeave, scheduleLoading, scheduleError,
    activity, versions, settings, shiftTimes, openShiftCount, toasts, toast, dismissToast, employeeName,
    refreshOrg, refreshLeaves, refreshActivity, refreshVersions, refreshSettings, loadSchedule, refreshSchedule, afterRosterChange,
    previewShift, addShift, updateShift, removeShift, validateWeek, saveDraft, publishWeek,
    createLeave, decideLeave, rescheduleLeave, releaseLeaveShifts,
  }
}

type Store = ReturnType<typeof useStoreValue>
const StoreContext = createContext<Store | null>(null)

export function StoreProvider({ children }: { children: React.ReactNode }) {
  const value = useStoreValue()
  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>
}

export function useStore() {
  const ctx = useContext(StoreContext)
  if (!ctx) throw new Error('useStore must be used within StoreProvider')
  return ctx
}

export function useLookups() {
  const { brands, processes, pods, teams } = useStore()
  return useMemo(
    () => ({
      brand: (id: string) => brands.find((b) => b.id === id),
      process: (id: string) => processes.find((p) => p.id === id),
      pod: (id: string | null | undefined) => pods.find((p) => String(p.id) === id),
      team: (id: string | null | undefined) => teams.find((t) => String(t.id) === id),
    }),
    [brands, processes, pods, teams],
  )
}

export { ApiError }
export type { ApiIssue }
