'use client'

import { CloudOff, Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { StoreProvider, useStore } from '@/lib/store'
import { Sidebar } from './sidebar'
import { Topbar } from './topbar'
import { Toaster } from './toaster'
import { OverviewView } from './views/overview'
import { ScheduleView } from './schedule/schedule-view'
import { PeopleView } from './views/people'
import { BrandsView } from './views/brands'
import { TimeOffView } from './views/time-off'
import { CoverageView } from './views/coverage'
import { TimesheetsView } from './views/timesheets'
import { ReportsView } from './views/reports'
import { SettingsView } from './views/settings'
import { AuthGate } from './auth-gate'
import type { AdminProfile } from '@/lib/api'

function CurrentView() {
  const { view, boot, bootError, retry } = useStore()
  if (boot === 'loading')
    return (
      <div className="flex h-full items-center justify-center gap-2 text-sm text-muted-foreground" role="status">
        <Loader2 className="size-4 animate-spin" aria-hidden="true" /> Loading from the database…
      </div>
    )
  if (boot === 'error')
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 p-10 text-center" role="alert">
        <span className="flex size-12 items-center justify-center rounded-full bg-destructive/10 text-destructive">
          <CloudOff className="size-6" aria-hidden="true" />
        </span>
        <h2 className="text-base font-semibold text-foreground">Can’t load RosterFlow data</h2>
        <p className="max-w-md text-sm text-muted-foreground">{bootError}</p>
        <p className="max-w-md text-xs text-muted-foreground">No sample data is shown, because it would look like saved records. Start the backend and database, then retry.</p>
        <Button onClick={retry}>Retry</Button>
      </div>
    )
  switch (view) {
    case 'overview':
      return <OverviewView />
    case 'schedule':
      return <ScheduleView />
    case 'people':
      return <PeopleView />
    case 'brands':
      return <BrandsView />
    case 'timeoff':
      return <TimeOffView />
    case 'coverage':
      return <CoverageView />
    case 'timesheets':
      return <TimesheetsView />
    case 'reports':
      return <ReportsView />
    case 'settings':
      return <SettingsView />
  }
}

export function AppShell() {
  return (
    <AuthGate>
      {(admin, logout) => <AuthenticatedShell admin={admin} logout={logout} />}
    </AuthGate>
  )
}

function AuthenticatedShell({ admin, logout }: { admin: AdminProfile; logout: () => void }) {
  return (
    <StoreProvider>
      <div className="flex h-dvh min-w-0 overflow-hidden bg-background">
        <Sidebar />
        <div className="flex min-w-0 flex-1 flex-col">
          <Topbar admin={admin} onLogout={logout} />
          <main className="min-h-0 flex-1 overflow-y-auto scrollbar-thin">
            <CurrentView />
          </main>
        </div>
      </div>
      <Toaster />
    </StoreProvider>
  )
}
