import type { Process, Shift, TimeOff } from './types'
import { startOfWeek, weekDays } from './date'

/** Paid hours of a shift (server-computed when available). */
export function shiftHours(s: Pick<Shift, 'paidHours'>) {
  return s.paidHours
}

export function leaveOn<T extends Pick<TimeOff, 'employeeId' | 'status' | 'start' | 'end'>>(employeeId: string, date: string, leaves: T[]): T | undefined {
  return leaves.find((t) => t.employeeId === employeeId && t.status !== 'Rejected' && date >= t.start && date <= t.end)
}

export function weeklyHours(employeeId: string, anyDate: string, shifts: Shift[]) {
  const days = weekDays(startOfWeek(anyDate))
  return shifts.filter((s) => s.employeeId === employeeId && days.includes(s.date)).reduce((acc, s) => acc + s.paidHours, 0)
}

/** Coverage derived from the shifts loaded from MySQL; required staff comes from each process's configuration. */
export function dayCoverage(date: string, shifts: Shift[], processes: Process[], processFilter?: (p: Process) => boolean) {
  const active = processes.filter((p) => p.active && (!processFilter || processFilter(p)))
  const required = active.reduce((a, p) => a + p.required, 0)
  const ids = new Set(active.map((p) => p.id))
  const assigned = shifts.filter((s) => s.date === date && s.employeeId && ids.has(s.processId)).length
  const open = shifts.filter((s) => s.date === date && !s.employeeId && ids.has(s.processId)).length
  return { required, assigned, open, pct: required ? Math.min(100, Math.round((assigned / required) * 100)) : 100 }
}

export function processCoverage(date: string | string[], process: Process, shifts: Shift[]) {
  const dates = Array.isArray(date) ? date : [date]
  const assigned = shifts.filter((s) => dates.includes(s.date) && s.employeeId && s.processId === process.id).length
  const required = process.required * dates.length
  return { assigned, required, pct: required ? Math.min(100, Math.round((assigned / required) * 100)) : 100 }
}
