'use client'

import { useMemo, useRef, useState } from 'react'
import { Bell, BookOpen, CalendarDays, CircleHelp, Keyboard, LifeBuoy, LogOut, MessageSquare, Search, UserRound } from 'lucide-react'
import type { AdminProfile } from '@/lib/api'
import { cn } from '@/lib/utils'
import { useStore, type View } from '@/lib/store'
import { TODAY, label } from '@/lib/date'
import { Avatar, MenuItem, Popover } from './primitives'

const titles: Record<View, { title: string; description: string }> = {
  overview: { title: 'Overview', description: 'Operational health across brands, processes and pods' },
  schedule: { title: 'Schedule', description: 'Plan, validate and publish the weekly roster' },
  people: { title: 'People', description: 'Directory, eligibility and availability' },
  brands: { title: 'Organisation', description: 'Teams, pods, brands and processes' },
  timeoff: { title: 'Time Off', description: 'Leave requests, approvals and balances' },
  coverage: { title: 'Coverage', description: 'Required versus assigned staffing' },
  timesheets: { title: 'Timesheets', description: 'Scheduled versus worked hours for payroll' },
  reports: { title: 'Reports', description: 'Exports and scheduled reporting' },
  settings: { title: 'Settings', description: 'Workspace, rules, versions and audit' },
}

const pages: { view: View; label: string }[] = [
  { view: 'schedule', label: 'Schedule' },
  { view: 'overview', label: 'Overview' },
  { view: 'timeoff', label: 'Time Off' },
  { view: 'coverage', label: 'Coverage' },
  { view: 'people', label: 'People' },
  { view: 'brands', label: 'Organisation' },
]

export function Topbar({ admin, onLogout }: { admin: AdminProfile; onLogout: () => void }) {
  const { view, setView, employees, openProfile, leaves, activity, shifts, openShiftCount } = useStore()
  const [q, setQ] = useState('')
  const [focused, setFocused] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const meta = titles[view]

  const results = useMemo(() => {
    const term = q.trim().toLowerCase()
    if (!term) return { people: employees.slice(0, 4), pages: pages.slice(0, 3) }
    return {
      people: employees.filter((e) => `${e.name} ${e.empId} ${e.designation}`.toLowerCase().includes(term)).slice(0, 6),
      pages: pages.filter((p) => p.label.toLowerCase().includes(term)),
    }
  }, [q, employees])

  const conflictCount = shifts.filter((s) => s.issues.some((i) => i.severity === 'error')).length
  const notifications = [
    ...leaves.filter((l) => l.status === 'Pending').slice(0, 3).map((l) => ({
      id: l.id,
      title: `${employees.find((e) => e.id === l.employeeId)?.name} requested ${l.type.toLowerCase()} leave`,
      meta: 'Awaiting your decision',
      unread: true,
      go: 'timeoff' as View,
    })),
    ...(conflictCount ? [{ id: 'n-conflicts', title: `${conflictCount} scheduling conflict${conflictCount > 1 ? 's' : ''} need attention`, meta: 'Found by server-side validation in the loaded weeks', unread: true, go: 'schedule' as View }] : []),
    ...(openShiftCount ? [{ id: 'n-open', title: `${openShiftCount} open shift${openShiftCount > 1 ? 's' : ''} this week need cover`, meta: 'See Coverage for eligible replacements', unread: false, go: 'coverage' as View }] : []),
    ...(activity[0] ? [{ id: 'n-activity', title: `${activity[0].actor} ${activity[0].action} ${activity[0].target}`, meta: activity[0].at, unread: false, go: 'settings' as View }] : []),
  ]
  const unread = notifications.filter((n) => n.unread).length

  return (
    <header className="flex h-14 shrink-0 items-center gap-4 border-b border-border bg-card px-6">
      <div className="flex min-w-0 items-center gap-3">
        <div className="flex min-w-0 flex-col">
          <span className="truncate text-sm font-semibold text-foreground">{meta.title}</span>
          <span className="truncate text-xs text-muted-foreground">{meta.description}</span>
        </div>
        <span className="hidden h-6 w-px bg-border lg:block" aria-hidden="true" />
        <span className="hidden items-center gap-1.5 rounded-md bg-muted px-2 py-1 text-xs text-muted-foreground lg:inline-flex">
          <CalendarDays className="size-3.5" aria-hidden="true" />
          {label(TODAY, { weekday: 'long', month: 'short', day: 'numeric', year: 'numeric' })}
        </span>
      </div>

      <div className="relative ml-auto w-full max-w-sm">
        <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
        <input
          ref={inputRef}
          type="search"
          aria-label="Search people and pages"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onFocus={() => setFocused(true)}
          onBlur={() => setTimeout(() => setFocused(false), 150)}
          placeholder="Search people, pages…"
          className="h-8 w-full rounded-md border border-input bg-subtle pr-12 pl-8 text-[13px] outline-none transition-colors placeholder:text-muted-foreground/70 focus:border-ring focus:bg-card focus:ring-3 focus:ring-ring/20"
        />
        <kbd className="pointer-events-none absolute top-1/2 right-2 -translate-y-1/2 rounded border border-border bg-card px-1 font-mono text-[10px] text-muted-foreground">⌘K</kbd>
        {focused && (
          <div className="absolute top-full right-0 left-0 z-50 mt-1.5 rounded-lg border border-border bg-popover p-1 shadow-xl shadow-navy/10 animate-in fade-in-0 zoom-in-95">
            {results.people.length > 0 && <p className="px-2 py-1.5 text-[11px] font-medium text-muted-foreground">People</p>}
            {results.people.map((e) => (
              <button
                key={e.id}
                type="button"
                onMouseDown={(ev) => ev.preventDefault()}
                onClick={() => {
                  openProfile(e.id)
                  setQ('')
                  inputRef.current?.blur()
                }}
                className="flex w-full items-center gap-2.5 rounded-md px-2 py-1.5 text-left hover:bg-muted"
              >
                <Avatar name={e.name} tone={e.tone} size="sm" />
                <span className="flex-1 text-[13px] text-foreground">{e.name}</span>
                <span className="font-mono text-[11px] text-muted-foreground">{e.empId}</span>
              </button>
            ))}
            {results.pages.length > 0 && <p className="px-2 py-1.5 text-[11px] font-medium text-muted-foreground">Pages</p>}
            {results.pages.map((p) => (
              <button
                key={p.view}
                type="button"
                onMouseDown={(ev) => ev.preventDefault()}
                onClick={() => {
                  setView(p.view)
                  setQ('')
                  inputRef.current?.blur()
                }}
                className="flex w-full items-center gap-2.5 rounded-md px-2 py-1.5 text-left text-[13px] text-foreground hover:bg-muted"
              >
                <span className="flex size-6 items-center justify-center rounded bg-muted text-muted-foreground">
                  <Search className="size-3" aria-hidden="true" />
                </span>
                Go to {p.label}
              </button>
            ))}
            {!results.people.length && !results.pages.length && <p className="px-2 py-4 text-center text-xs text-muted-foreground">No results for “{q}”</p>}
          </div>
        )}
      </div>

      <div className="flex items-center gap-1">
        <Popover
          className="w-96"
          trigger={({ toggle, open }) => (
            <button type="button" onClick={toggle} aria-expanded={open} aria-label={`Notifications, ${unread} unread`} className="relative flex size-8 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground">
              <Bell className="size-4" />
              {unread > 0 && <span className="absolute top-1.5 right-1.5 size-2 rounded-full border-2 border-card bg-destructive" aria-hidden="true" />}
            </button>
          )}
        >
          {(close) => (
            <div className="flex flex-col">
              <div className="flex items-center justify-between border-b border-border px-3 py-2.5">
                <span className="text-sm font-semibold text-foreground">Notifications</span>
                <span className="text-xs text-muted-foreground">{unread} unread</span>
              </div>
              <ul className="flex max-h-96 flex-col overflow-y-auto p-1">
                {notifications.map((n) => (
                  <li key={n.id}>
                    <button
                      type="button"
                      onClick={() => {
                        close()
                        setView(n.go)
                      }}
                      className="flex w-full items-start gap-2.5 rounded-md px-2 py-2 text-left hover:bg-muted"
                    >
                      <span className={cn('mt-1.5 size-1.5 shrink-0 rounded-full', n.unread ? 'bg-primary' : 'bg-transparent')} aria-hidden="true" />
                      <span className="flex flex-col gap-0.5">
                        <span className="text-[13px] leading-snug text-foreground">{n.title}</span>
                        <span className="text-[11px] text-muted-foreground">{n.meta}</span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </Popover>

        <Popover
          className="w-56 p-1"
          trigger={({ toggle, open }) => (
            <button type="button" onClick={toggle} aria-expanded={open} aria-label="Help" className="flex size-8 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground">
              <CircleHelp className="size-4" />
            </button>
          )}
        >
          {(close) => (
            <div className="flex flex-col">
              <MenuItem icon={<BookOpen />} onClick={close}>Documentation</MenuItem>
              <MenuItem icon={<Keyboard />} onClick={close}>Keyboard shortcuts</MenuItem>
              <MenuItem icon={<MessageSquare />} onClick={close}>Send feedback</MenuItem>
              <MenuItem icon={<LifeBuoy />} onClick={close}>Contact support</MenuItem>
            </div>
          )}
        </Popover>

        <Popover
          className="w-48 p-1"
          trigger={({ toggle, open }) => (
            <button type="button" onClick={toggle} aria-expanded={open} aria-label="Profile menu" className="ml-1 rounded-full ring-offset-2 transition-shadow hover:ring-2 hover:ring-border">
              <span className="flex size-7 items-center justify-center rounded-full bg-navy text-[11px] font-semibold text-navy-foreground">{admin.full_name.split(' ').map((part) => part[0]).slice(0, 2).join('').toUpperCase()}</span>
            </button>
          )}
        >
          {(close) => (
            <div className="flex flex-col">
              <div className="border-b border-border px-2 py-2"><p className="truncate text-xs font-semibold text-foreground">{admin.full_name}</p><p className="truncate text-[11px] text-muted-foreground">{admin.email}</p><p className="mt-1 text-[10px] font-medium uppercase tracking-wide text-teal">{admin.role}</p></div>
              <MenuItem icon={<UserRound />} onClick={() => { close(); setView('settings') }}>Profile & preferences</MenuItem>
              <MenuItem icon={<LogOut />} onClick={() => { close(); onLogout() }}>Sign out</MenuItem>
            </div>
          )}
        </Popover>
      </div>
    </header>
  )
}
