'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { CalendarPlus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import type { Conflict } from '@/lib/types'
import { label } from '@/lib/date'
import { ApiError, errorMessage, useStore } from '@/lib/store'
import { mapIssue } from '@/lib/mappers'
import { Modal } from '../primitives'
import { ShiftFields, defaultBreak, type ShiftFormState } from './shift-fields'

export function AddShiftDialog({ target, onClose }: { target: { employeeId: string | null; date: string } | null; onClose: () => void }) {
  if (!target) return null
  return <Inner key={`${target.employeeId}-${target.date}`} target={target} onClose={onClose} />
}

function initialState(target: { employeeId: string | null; date: string }, store: ReturnType<typeof useStore>): ShiftFormState {
  const { employees, brands, processes, shiftTimes } = store
  const emp = employees.find((e) => e.id === target.employeeId)
  const tpl = shiftTimes.General ?? { start: '09:00', end: '18:00' }
  const brandId = emp?.homeBrandId ?? emp?.authorizedBrandIds?.[0] ?? brands.find((b) => b.active)?.id ?? ''
  const processId = processes.find((p) => p.brandId === brandId && p.active && (!emp || emp.qualifiedProcessIds?.includes(p.id)))?.id ?? ''
  return {
    employeeId: emp?.id ?? '', teamId: emp?.teamId ?? '', podId: emp?.podId ?? '', brandId, processId, date: target.date, type: 'General',
    start: tpl.start, end: tpl.end, breakMinutes: String(defaultBreak(tpl.start, tpl.end)), note: '',
  }
}

function Inner({ target, onClose }: { target: { employeeId: string | null; date: string }; onClose: () => void }) {
  const store = useStore()
  const { addShift, previewShift, toast } = store
  const [form, setForm] = useState<ShiftFormState>(() => initialState(target, store))
  const [issues, setIssues] = useState<Conflict[]>([])
  const [serverMsg, setServerMsg] = useState('')
  const [canSave, setCanSave] = useState(false)
  const [saving, setSaving] = useState(false)
  const seq = useRef(0)

  const complete = !!form.brandId && !!form.processId && !!form.date && !!form.start && !!form.end && form.start !== form.end
  const input = useMemo(
    () => ({
      employeeId: form.employeeId || null, date: form.date, type: form.type, start: form.start, end: form.end, breakMinutes: Number(form.breakMinutes) || 0,
      teamId: form.teamId || null, podId: form.podId || null, brandId: form.brandId, processId: form.processId, note: form.note,
    }),
    [form],
  )

  // live server-side validation (debounced); nothing is saved by a preview
  useEffect(() => {
    if (!complete) {
      setIssues([])
      setCanSave(false)
      return
    }
    const id = ++seq.current
    const t = setTimeout(async () => {
      try {
        const r = await previewShift(input)
        if (id !== seq.current) return
        setIssues(r.issues.map(mapIssue))
        setCanSave(r.can_save)
        setServerMsg('')
      } catch (e) {
        if (id !== seq.current) return
        setIssues([])
        setCanSave(false)
        setServerMsg(errorMessage(e))
      }
    }, 250)
    return () => clearTimeout(t)
  }, [complete, input, previewShift])

  const submit = async () => {
    if (saving) return
    setSaving(true)
    try {
      const r = await addShift(input)
      toast({ tone: r.warnings.length ? 'warning' : 'success', title: 'Shift saved to draft roster', description: r.warnings.length ? `${r.warnings.length} warning(s): ${r.warnings[0].message}` : `Draft ${r.revision.version} · not visible to employees until published.` })
      onClose()
    } catch (e) {
      if (e instanceof ApiError && e.issues.length) setIssues(e.issues.map(mapIssue))
      toast({ tone: 'error', title: 'Shift not saved', description: errorMessage(e) })
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title="Add shift"
      icon={
        <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-accent text-primary">
          <CalendarPlus className="size-4.5" />
        </span>
      }
      description={form.date ? label(form.date, { weekday: 'long', month: 'long', day: 'numeric' }) : 'Choose a date'}
      footer={
        <>
          {serverMsg && <span className="mr-auto text-xs text-destructive">{serverMsg}</span>}
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button disabled={!complete || !canSave || saving} onClick={submit}>{saving ? 'Saving…' : 'Add to draft'}</Button>
        </>
      }
    >
      <ShiftFields value={form} onChange={setForm} issues={issues} />
    </Modal>
  )
}
