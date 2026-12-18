export type ShiftType = 'Morning' | 'General' | 'Evening' | 'Night' | 'Custom'
export type ShiftStatus = 'Published' | 'Draft'
export type LeaveType = 'Annual' | 'Sick' | 'Casual' | 'Comp-off' | 'Unavailable'
export type LeaveStatus = 'Pending' | 'Approved' | 'Rejected'
export type RosterStatus = 'Draft' | 'Validated' | 'Published'
export type ChartColor = 'chart-1' | 'chart-2' | 'chart-3' | 'chart-4' | 'chart-5'

export interface Brand {
  id: string
  name: string
  code: string
  color: ChartColor
  active: boolean
  description: string
  region: string
}

export interface Process {
  id: string
  brandId: string
  name: string
  active: boolean
  required: number
  sla: string
  slaText: string
  goalType: 'answer' | 'tat'
  goalPercent: number | null
  goalSeconds: number | null
  tatHours: number | null
}

export interface Assignment {
  brandId: string
  processId: string
}

export interface Employee {
  id: string
  empId: string
  name: string
  designation: string
  pod: string
  assignments: Assignment[]
  status: 'Active' | 'Probation' | 'On leave' | 'Inactive'
  availability: 'Full-time' | 'Part-time' | 'Weekdays only' | 'No nights'
  email: string
  phone: string
  location: string
  joined: string
  skills: string[]
  contractHours: number
  tone: number
  compOff: number
  annualBalance: number
  homeBrandId?: string
  authorizedBrandIds?: string[]
  qualifiedProcessIds?: string[]
  podId?: string
  teamId?: string
  team?: string
  active: boolean
}

export interface Shift {
  id: string
  employeeId: string | null
  date: string
  type: ShiftType
  start: string
  end: string
  brandId: string
  processId: string
  status: ShiftStatus
  note?: string
  teamId?: string | null
  podId?: string | null
  breakMinutes: number
  paidHours: number
  overnight: boolean
  issues: Conflict[]
  revisionId: string
  weekStart: string
}

export type ConflictKind = string
export interface Conflict {
  kind: ConflictKind
  severity: 'error' | 'warning'
  message: string
}

export interface LeaveEvent {
  at: string
  by: string
  action: string
  note?: string
}

export interface TimeOff {
  id: string
  employeeId: string
  start: string
  end: string
  type: LeaveType
  status: LeaveStatus
  reason: string
  requestedOn: string
  history: LeaveEvent[]
  decisionNote?: string | null
  affectedShifts?: number
}

export interface Activity {
  id: string
  actor: string
  action: string
  target: string
  at: string
  kind: 'shift' | 'leave' | 'publish' | 'people' | 'config'
}

export interface RosterVersion {
  id: string
  status: string
  weekStart: string
  version: string
  week: string
  by: string
  at: string
  changes: number
  note: string
}

export const SHIFT_TYPES: ShiftType[] = ['Morning', 'General', 'Evening', 'Night']
export type ShiftTemplates = Record<string, { start: string; end: string }>
