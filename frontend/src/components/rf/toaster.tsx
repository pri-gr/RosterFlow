'use client'

import { AlertTriangle, CheckCircle2, Info, X, XCircle } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useStore } from '@/lib/store'

const icons = {
  success: <CheckCircle2 className="size-4 text-success" aria-hidden="true" />,
  info: <Info className="size-4 text-primary" aria-hidden="true" />,
  warning: <AlertTriangle className="size-4 text-warning" aria-hidden="true" />,
  error: <XCircle className="size-4 text-destructive" aria-hidden="true" />,
}

export function Toaster() {
  const { toasts, dismissToast } = useStore()
  return (
    <div aria-live="polite" className="pointer-events-none fixed right-5 bottom-5 z-[60] flex w-[360px] flex-col gap-2">
      {toasts.map((t) => (
        <div
          key={t.id}
          role="status"
          className={cn('pointer-events-auto flex items-start gap-3 rounded-lg border border-border bg-card p-3 shadow-xl shadow-navy/10 animate-in slide-in-from-bottom-4 fade-in-0')}
        >
          <span className="mt-0.5">{icons[t.tone]}</span>
          <div className="flex min-w-0 flex-1 flex-col gap-0.5">
            <p className="text-[13px] font-medium text-foreground">{t.title}</p>
            {t.description && <p className="text-xs leading-relaxed text-muted-foreground">{t.description}</p>}
            {t.action && (
              <button
                type="button"
                onClick={() => {
                  t.action?.onClick()
                  dismissToast(t.id)
                }}
                className="mt-1 self-start text-xs font-medium text-primary hover:underline"
              >
                {t.action.label}
              </button>
            )}
          </div>
          <button type="button" onClick={() => dismissToast(t.id)} aria-label="Dismiss notification" className="rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground">
            <X className="size-3.5" />
          </button>
        </div>
      ))}
    </div>
  )
}
