import { FormEvent, ReactNode, useEffect, useState } from 'react'
import { CalendarDays, Eye, EyeOff, LockKeyhole, ShieldCheck } from 'lucide-react'
import { ApiError, api, setAccessToken, type AdminProfile } from '@/lib/api'

const TOKEN_KEY = 'rosterflow.admin.access-token'

export function AuthGate({ children }: { children: (admin: AdminProfile, logout: () => void) => ReactNode }) {
  const [admin, setAdmin] = useState<AdminProfile | null>(null)
  const [checking, setChecking] = useState(true)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    const onUnauthorized = () => { sessionStorage.removeItem(TOKEN_KEY); setAccessToken(null); setAdmin(null) }
    window.addEventListener('rosterflow:unauthorized', onUnauthorized)
    const token = sessionStorage.getItem(TOKEN_KEY)
    if (!token) { setChecking(false); return () => window.removeEventListener('rosterflow:unauthorized', onUnauthorized) }
    setAccessToken(token)
    api.me().then(setAdmin).catch(() => {
      sessionStorage.removeItem(TOKEN_KEY)
      setAccessToken(null)
    }).finally(() => setChecking(false))
    return () => window.removeEventListener('rosterflow:unauthorized', onUnauthorized)
  }, [])

  const logout = () => {
    void api.logout().catch(() => undefined)
    sessionStorage.removeItem(TOKEN_KEY)
    setAccessToken(null)
    setAdmin(null)
    setPassword('')
  }

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    setError('')
    setBusy(true)
    try {
      const result = await api.login(email.trim(), password)
      sessionStorage.setItem(TOKEN_KEY, result.access_token)
      setAccessToken(result.access_token)
      setAdmin(result.admin)
      setPassword('')
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Unable to sign in. Check the API connection and try again.')
    } finally { setBusy(false) }
  }

  if (checking) return <div className="flex min-h-dvh items-center justify-center bg-background text-sm text-muted-foreground">Checking secure session…</div>
  if (admin) return <>{children(admin, logout)}</>

  return (
    <main className="relative flex min-h-dvh items-center justify-center overflow-hidden bg-[#f5f7fa] px-4 py-10">
      <div className="pointer-events-none absolute -top-40 -right-28 size-[28rem] rounded-full bg-teal-100/60 blur-3xl" />
      <div className="pointer-events-none absolute -bottom-48 -left-28 size-[30rem] rounded-full bg-blue-100/60 blur-3xl" />
      <section className="relative grid w-full max-w-[920px] overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-[0_24px_80px_-35px_rgba(15,35,60,0.28)] md:grid-cols-[1fr_0.9fr]">
        <div className="hidden flex-col justify-between bg-[#102b46] p-10 text-white md:flex">
          <div>
            <div className="flex items-center gap-2.5"><span className="flex size-9 items-center justify-center rounded-xl bg-white/10"><CalendarDays className="size-5" /></span><span className="text-lg font-semibold tracking-tight">RosterFlow</span></div>
            <div className="mt-24 max-w-sm"><p className="text-xs font-semibold uppercase tracking-[0.18em] text-teal-300">Workforce operations</p><h1 className="mt-4 text-3xl font-semibold leading-tight tracking-tight">Plan every shift. Keep every team in sync.</h1><p className="mt-4 text-sm leading-6 text-slate-300">A single workspace for schedules, people, coverage and workforce operations.</p></div>
          </div>
          <div className="flex items-center gap-2 text-xs text-slate-300"><ShieldCheck className="size-4 text-teal-300" /> Secure administrator access</div>
        </div>
        <div className="flex flex-col justify-center px-7 py-10 sm:px-12">
          <div className="mb-8 md:hidden"><div className="flex items-center gap-2 text-lg font-semibold text-slate-900"><CalendarDays className="size-5 text-teal-700" />RosterFlow</div></div>
          <div className="mb-7"><div className="flex size-11 items-center justify-center rounded-xl bg-slate-100 text-slate-700"><LockKeyhole className="size-5" /></div><h2 className="mt-5 text-2xl font-semibold tracking-tight text-slate-900">Admin sign in</h2><p className="mt-2 text-sm leading-6 text-slate-500">Sign in with the administrator account created for this workspace.</p></div>
          <form onSubmit={submit} className="space-y-5">
            <div><label htmlFor="admin-email" className="mb-1.5 block text-sm font-medium text-slate-700">Email address</label><input id="admin-email" type="email" autoComplete="username" required value={email} onChange={e => setEmail(e.target.value)} className="h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 outline-none transition focus:border-teal-600 focus:ring-3 focus:ring-teal-600/10" placeholder="admin@company.com" /></div>
            <div><label htmlFor="admin-password" className="mb-1.5 block text-sm font-medium text-slate-700">Password</label><div className="relative"><input id="admin-password" type={showPassword ? 'text' : 'password'} autoComplete="current-password" required value={password} onChange={e => setPassword(e.target.value)} className="h-11 w-full rounded-lg border border-slate-300 bg-white px-3 pr-11 text-sm text-slate-900 outline-none transition focus:border-teal-600 focus:ring-3 focus:ring-teal-600/10" placeholder="Enter your password" /><button type="button" onClick={() => setShowPassword(v => !v)} aria-label={showPassword ? 'Hide password' : 'Show password'} className="absolute inset-y-0 right-0 flex w-10 items-center justify-center text-slate-400 hover:text-slate-700">{showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}</button></div></div>
            {error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-700">{error}</p>}
            <button disabled={busy} type="submit" className="flex h-11 w-full items-center justify-center rounded-lg bg-[#102b46] px-4 text-sm font-semibold text-white transition hover:bg-[#183d60] disabled:cursor-not-allowed disabled:opacity-60">{busy ? 'Signing in…' : 'Sign in securely'}</button>
          </form>
          <p className="mt-6 text-center text-xs leading-5 text-slate-400">Access is restricted to authorised administrators. Contact your system administrator if you need an account.</p>
        </div>
      </section>
    </main>
  )
}
