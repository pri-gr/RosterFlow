'use client'

import {
  BarChart3,
  CalendarRange,
  Check,
  ChevronsUpDown,
  Clock3,
  FileBarChart,
  Layers3,
  LayoutDashboard,
  LogOut,
  Palmtree,
  Settings,
  ShieldCheck,
  UserCog,
  Users,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { useStore, type View } from '@/lib/store'
import { Avatar, MenuItem, Popover } from './primitives'

const nav: { view: View; label: string; icon: React.ElementType }[] = [
  { view: 'overview', label: 'Overview', icon: LayoutDashboard },
  { view: 'schedule', label: 'Schedule', icon: CalendarRange },
  { view: 'people', label: 'People', icon: Users },
  { view: 'brands', label: 'Organisation', icon: Layers3 },
  { view: 'timeoff', label: 'Time Off', icon: Palmtree },
  { view: 'coverage', label: 'Coverage', icon: ShieldCheck },
  { view: 'timesheets', label: 'Timesheets', icon: Clock3 },
  { view: 'reports', label: 'Reports', icon: FileBarChart },
]

const workspaces = [{ name: 'RosterFlow', meta: 'Workforce management' }]

export function Logo() {
  return (
    <div className="flex items-center gap-2.5">
      <span className="relative flex size-7 items-center justify-center rounded-md bg-sidebar-primary">
        <span className="grid grid-cols-2 gap-0.5" aria-hidden="true">
          <span className="size-1.5 rounded-[1px] bg-sidebar-primary-foreground" />
          <span className="size-1.5 rounded-[1px] bg-sidebar-primary-foreground/50" />
          <span className="size-1.5 rounded-[1px] bg-sidebar-primary-foreground/50" />
          <span className="size-1.5 rounded-[1px] bg-sidebar-primary-foreground" />
        </span>
      </span>
      <span className="text-[15px] font-semibold tracking-tight text-sidebar-accent-foreground">RosterFlow</span>
    </div>
  )
}

export function Sidebar() {
  const { view, setView, leaves, openShiftCount, toast, me, openProfile } = useStore()
  const pending = leaves.filter((l) => l.status === 'Pending').length
  const open = openShiftCount

  return (
    <aside className="flex h-dvh w-60 shrink-0 flex-col bg-sidebar text-sidebar-foreground">
      <div className="flex h-14 items-center px-4">
        <Logo />
      </div>

      <div className="px-3 pb-3">
        <Popover
          align="left"
          className="w-56 p-1"
          trigger={({ toggle, open: isOpen }) => (
            <button
              type="button"
              onClick={toggle}
              aria-expanded={isOpen}
              className="flex w-full items-center gap-2.5 rounded-md border border-sidebar-border bg-sidebar-accent/50 px-2.5 py-2 text-left transition-colors hover:bg-sidebar-accent"
            >
              <span className="flex size-6 items-center justify-center rounded bg-sidebar-border text-[10px] font-semibold text-sidebar-accent-foreground">RF</span>
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate text-[13px] font-medium text-sidebar-accent-foreground">RosterFlow</span>
                <span className="truncate text-[11px] text-sidebar-muted">Workforce management</span>
              </span>
              <ChevronsUpDown className="size-3.5 text-sidebar-muted" aria-hidden="true" />
            </button>
          )}
        >
          {(close) => (
            <div className="flex flex-col">
              <p className="px-2 py-1.5 text-[11px] font-medium text-muted-foreground">Workspaces</p>
              {workspaces.map((w, i) => (
                <button
                  key={w.name}
                  type="button"
                  onClick={() => {
                    close()
                    if (i !== 0) toast({ tone: 'info', title: `${w.name} is read-only in this demo`, description: 'Switch workspaces from the admin console.' })
                  }}
                  className="flex items-center gap-2 rounded-md px-2 py-1.5 text-left hover:bg-muted"
                >
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="text-[13px] text-foreground">{w.name}</span>
                    <span className="text-[11px] text-muted-foreground">{w.meta}</span>
                  </span>
                  {i === 0 && <Check className="size-4 text-primary" aria-hidden="true" />}
                </button>
              ))}
            </div>
          )}
        </Popover>
      </div>

      <nav aria-label="Primary" className="flex flex-1 flex-col gap-0.5 overflow-y-auto px-3 scrollbar-thin">
        <p className="px-2 pt-2 pb-1.5 text-[11px] font-medium tracking-wide text-sidebar-muted uppercase">Workspace</p>
        {nav.map(({ view: v, label, icon: Icon }) => {
          const active = view === v
          const count = v === 'timeoff' ? pending : v === 'coverage' ? open : undefined
          return (
            <button
              key={v}
              type="button"
              onClick={() => {
                setView(v)
                if (v === 'people') openProfile(null)
              }}
              aria-current={active ? 'page' : undefined}
              className={cn(
                'group relative flex h-8 items-center gap-2.5 rounded-md px-2 text-[13px] font-medium transition-colors',
                active ? 'bg-sidebar-accent text-sidebar-accent-foreground' : 'text-sidebar-foreground/80 hover:bg-sidebar-accent/60 hover:text-sidebar-accent-foreground',
              )}
            >
              {active && <span className="absolute top-1.5 bottom-1.5 -left-3 w-0.5 rounded-r bg-sidebar-primary" aria-hidden="true" />}
              <Icon className={cn('size-4', active ? 'text-sidebar-primary' : 'text-sidebar-muted group-hover:text-sidebar-foreground')} aria-hidden="true" />
              <span className="flex-1 text-left">{label}</span>
              {count ? (
                <span className={cn('rounded px-1.5 font-mono text-[10px]', v === 'timeoff' ? 'bg-warning/20 text-warning' : 'bg-destructive/25 text-sidebar-accent-foreground')}>{count}</span>
              ) : null}
            </button>
          )
        })}
        <p className="px-2 pt-5 pb-1.5 text-[11px] font-medium tracking-wide text-sidebar-muted uppercase">Admin</p>
        <button
          type="button"
          onClick={() => setView('settings')}
          aria-current={view === 'settings' ? 'page' : undefined}
          className={cn(
            'group relative flex h-8 items-center gap-2.5 rounded-md px-2 text-[13px] font-medium transition-colors',
            view === 'settings' ? 'bg-sidebar-accent text-sidebar-accent-foreground' : 'text-sidebar-foreground/80 hover:bg-sidebar-accent/60 hover:text-sidebar-accent-foreground',
          )}
        >
          {view === 'settings' && <span className="absolute top-1.5 bottom-1.5 -left-3 w-0.5 rounded-r bg-sidebar-primary" aria-hidden="true" />}
          <Settings className={cn('size-4', view === 'settings' ? 'text-sidebar-primary' : 'text-sidebar-muted')} aria-hidden="true" />
          Settings
        </button>
      </nav>

      <div className="mx-3 mb-3 rounded-md border border-sidebar-border p-3">
        <div className="flex items-center justify-between">
          <span className="text-[11px] text-sidebar-muted">Week coverage</span>
          <span className="font-mono text-[11px] text-sidebar-accent-foreground">91%</span>
        </div>
        <div className="mt-2 h-1 overflow-hidden rounded-full bg-sidebar-border">
          <div className="h-full w-[91%] rounded-full bg-sidebar-primary" />
        </div>
        <button type="button" onClick={() => setView('coverage')} className="mt-2 flex items-center gap-1 text-[11px] text-sidebar-foreground hover:text-sidebar-accent-foreground">
          <BarChart3 className="size-3" aria-hidden="true" /> {open} unfilled shifts
        </button>
      </div>

      <div className="border-t border-sidebar-border p-3">
        <Popover
          align="left"
          className="bottom-full top-auto mb-1.5 w-52 p-1"
          trigger={({ toggle, open: isOpen }) => (
            <button type="button" onClick={toggle} aria-expanded={isOpen} className="flex w-full items-center gap-2.5 rounded-md p-1.5 text-left transition-colors hover:bg-sidebar-accent">
              <span className="flex size-8 items-center justify-center rounded-full bg-sidebar-primary text-xs font-semibold text-sidebar-primary-foreground">JE</span>
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate text-[13px] font-medium text-sidebar-accent-foreground">{me}</span>
                <span className="truncate text-[11px] text-sidebar-muted">Operations Manager</span>
              </span>
              <ChevronsUpDown className="size-3.5 text-sidebar-muted" aria-hidden="true" />
            </button>
          )}
        >
          {(close) => (
            <div className="flex flex-col">
              <div className="flex items-center gap-2 px-2 py-2">
                <Avatar name={me} tone={0} size="sm" />
                <div className="flex flex-col">
                  <span className="text-[13px] font-medium text-foreground">{me}</span>
                  <span className="text-[11px] text-muted-foreground">jordan.ellis@meridian.co</span>
                </div>
              </div>
              <div className="my-1 h-px bg-border" />
              <MenuItem icon={<UserCog />} onClick={() => { close(); setView('settings') }}>Account settings</MenuItem>
              <MenuItem icon={<LogOut />} onClick={() => { close(); toast({ tone: 'info', title: 'Sign-out disabled in prototype' }) }}>Sign out</MenuItem>
            </div>
          )}
        </Popover>
      </div>
    </aside>
  )
}
