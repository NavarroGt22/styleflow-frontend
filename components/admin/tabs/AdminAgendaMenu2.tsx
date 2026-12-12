'use client'

import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Plus,
  Scissors,
  User,
  UserPlus,
} from 'lucide-react'
import { FormEvent, useEffect, useMemo, useState } from 'react'
import AdminCheckoutModal from '../AdminCheckoutModal'
import { AdminButton, AdminError, AdminLoading, AdminModal, inputClass, labelClass } from '../ui/AdminUi'
import { useConfirm } from '../ui/useConfirm'
import type { AdminTabProps, Appointment, Professional, Service } from '@/lib/admin/types'
import {
  blockAppointment,
  createWalkInAppointment,
  fetchAppointments,
  fetchProfessionals,
  fetchServices,
  updateAppointmentStatus,
} from '@/lib/admin/api'
import { getSessionUser } from '@/lib/auth'

type WalkInPayment = 'PIX' | 'CREDIT_CARD' | 'DEBIT_CARD' | 'CASH'

const SCROLL_HIDE =
  'overflow-x-auto [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden'

type ViewMode = 'day' | 'week'

const ACCENT = 'var(--brand, #d5a85c)'
const DAY_HOURS = Array.from({ length: 11 }, (_, i) => 8 + i) // 08–18
const WEEK_HOURS = Array.from({ length: 9 }, (_, i) => 9 + i) // 09–17
const PRO_COLORS = ['#0d9488', '#7c3aed', '#2563eb', '#c2410c', '#0891b2', '#be185d']

const STATUS_META: Record<
  string,
  { label: string; chip: string; bar: string }
> = {
  CONFIRMED: {
    label: 'Confirmado',
    chip: 'bg-sky-100 text-sky-800 border-sky-200',
    bar: 'bg-sky-500/90 border-sky-600/40 text-white',
  },
  IN_SERVICE: {
    label: 'Em atendimento',
    chip: 'bg-amber-100 text-amber-900 border-amber-200',
    bar: 'bg-amber-400/95 border-amber-500/50 text-amber-950',
  },
  COMPLETED: {
    label: 'Concluído',
    chip: 'bg-emerald-100 text-emerald-800 border-emerald-200',
    bar: 'bg-emerald-500/90 border-emerald-600/40 text-white',
  },
  PENDING: {
    label: 'Pendente',
    chip: 'bg-violet-100 text-violet-800 border-violet-200',
    bar: 'bg-violet-500/90 border-violet-600/40 text-white',
  },
  CANCELED_BY_SALON: {
    label: 'Cancelado',
    chip: 'bg-rose-100 text-rose-800 border-rose-200',
    bar: 'bg-rose-500/90 border-rose-600/40 text-white',
  },
  CANCELED_BY_CLIENT: {
    label: 'Cancelado',
    chip: 'bg-rose-100 text-rose-800 border-rose-200',
    bar: 'bg-rose-500/90 border-rose-600/40 text-white',
  },
  NO_SHOW: {
    label: 'Cancelado',
    chip: 'bg-rose-100 text-rose-800 border-rose-200',
    bar: 'bg-rose-500/90 border-rose-600/40 text-white',
  },
  BLOCKED: {
    label: 'Horário bloqueado',
    chip: 'bg-slate-100 text-slate-700 border-slate-200',
    bar: 'bg-slate-300 border-slate-400/40 text-slate-800',
  },
}

function startOfDay(d: Date) {
  const x = new Date(d)
  x.setHours(0, 0, 0, 0)
  return x
}

function addDays(d: Date, n: number) {
  const x = new Date(d)
  x.setDate(x.getDate() + n)
  return x
}

function startOfWeekMonday(d: Date) {
  const x = startOfDay(d)
  const day = x.getDay()
  const diff = day === 0 ? -6 : 1 - day
  return addDays(x, diff)
}

function sameDay(a: Date, b: Date) {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  )
}

function formatDayLabel(d: Date) {
  return d.toLocaleDateString('pt-BR', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  })
}

function formatWeekRange(start: Date) {
  const end = addDays(start, 6)
  const opts: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'long', year: 'numeric' }
  return `${start.toLocaleDateString('pt-BR', opts).replace(' de ', '–').split('–')[0].trim()}–${end.toLocaleDateString('pt-BR', opts)}`
}

function aptStart(apt: Appointment) {
  return new Date(apt.startTime)
}

function aptEnd(apt: Appointment) {
  if (apt.endTime) return new Date(apt.endTime)
  const start = aptStart(apt)
  const mins =
    apt.items?.reduce((sum, row) => sum + Number(row.durationMinutes || 0), 0) || 40
  return new Date(start.getTime() + mins * 60_000)
}

function aptServiceName(apt: Appointment) {
  if (apt.items?.length) return apt.items.map((i) => i.name).filter(Boolean).join(' + ')
  return apt.service?.name || 'Serviço'
}

function aptProId(apt: Appointment) {
  return apt.professionalId || apt.professional?.id || ''
}

function statusVisual(status: string) {
  return STATUS_META[status] || STATUS_META.PENDING
}

function hourLabel(h: number) {
  return `${String(h).padStart(2, '0')}:00`
}

function minutesFromMidnight(d: Date) {
  return d.getHours() * 60 + d.getMinutes()
}

function toLocalDateInput(d: Date) {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

export default function AdminAgendaMenu2({ salonId, lightMode = false }: AdminTabProps) {
  const [view, setView] = useState<ViewMode>('day')
  const [anchorDate, setAnchorDate] = useState(() => startOfDay(new Date()))
  const [items, setItems] = useState<Appointment[]>([])
  const [professionals, setProfessionals] = useState<Professional[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [proFilter, setProFilter] = useState('all')
  const [selected, setSelected] = useState<Appointment | null>(null)
  const [checkoutApt, setCheckoutApt] = useState<Appointment | null>(null)
  const [working, setWorking] = useState(false)
  const [services, setServices] = useState<Service[]>([])
  const [walkInOpen, setWalkInOpen] = useState(false)
  const [walkInSaving, setWalkInSaving] = useState(false)
  const [walkInForm, setWalkInForm] = useState<{
    name: string
    serviceIds: string[]
    paymentMethod: WalkInPayment
    professionalId: string
  }>({ name: '', serviceIds: [], paymentMethod: 'CASH', professionalId: '' })
  const [blockOpen, setBlockOpen] = useState(false)
  const [blocking, setBlocking] = useState(false)
  const [blockForm, setBlockForm] = useState({
    professionalId: '',
    date: '',
    startTime: '',
    endTime: '',
  })
  const { confirm, confirmDialog } = useConfirm(lightMode)
  const sessionUser = getSessionUser()
  const isSalonOperator =
    sessionUser?.role === 'OWNER' ||
    sessionUser?.role === 'SUPER_ADMIN' ||
    sessionUser?.role === 'RECEPTIONIST'

  const weekStart = useMemo(() => startOfWeekMonday(anchorDate), [anchorDate])
  const weekDays = useMemo(() => Array.from({ length: 7 }, (_, i) => addDays(weekStart, i)), [weekStart])

  const proColorMap = useMemo(() => {
    const map = new Map<string, string>()
    professionals.forEach((p, i) => map.set(p.id, PRO_COLORS[i % PRO_COLORS.length]))
    return map
  }, [professionals])

  async function load(silent = false) {
    if (!salonId) return
    if (!silent) setLoading(true)
    setError('')
    try {
      const [apts, pros] = await Promise.all([
        fetchAppointments(salonId),
        fetchProfessionals(salonId),
      ])
      setItems(apts)
      setProfessionals(pros.filter((p) => p.isActive !== false))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao carregar agenda.')
    } finally {
      if (!silent) setLoading(false)
    }
  }

  useEffect(() => {
    void load()
  }, [salonId])

  const visiblePros = useMemo(() => {
    if (proFilter === 'all') return professionals
    return professionals.filter((p) => p.id === proFilter)
  }, [professionals, proFilter])

  const dayAppointments = useMemo(() => {
    return items.filter((apt) => {
      if (['CANCELED_BY_SALON', 'CANCELED_BY_CLIENT', 'NO_SHOW'].includes(apt.status)) return false
      if (!sameDay(aptStart(apt), anchorDate)) return false
      if (proFilter !== 'all' && aptProId(apt) !== proFilter) return false
      return true
    })
  }, [items, anchorDate, proFilter])

  const weekAppointments = useMemo(() => {
    const end = addDays(weekStart, 7)
    return items.filter((apt) => {
      if (['CANCELED_BY_SALON', 'CANCELED_BY_CLIENT', 'NO_SHOW'].includes(apt.status)) return false
      const start = aptStart(apt)
      if (start < weekStart || start >= end) return false
      if (proFilter !== 'all' && aptProId(apt) !== proFilter) return false
      return true
    })
  }, [items, weekStart, proFilter])

  const kpis = useMemo(() => {
    const list = dayAppointments
    const scheduled = list.filter((a) => a.status !== 'BLOCKED').length
    const done = list.filter((a) => a.status === 'COMPLETED').length
    const freeSlots = Math.max(0, visiblePros.length * DAY_HOURS.length - scheduled)
    return { scheduled, done, freeSlots }
  }, [dayAppointments, visiblePros.length])

  async function handleStatus(id: string, status: string) {
    setWorking(true)
    setError('')
    try {
      await updateAppointmentStatus(id, status)
      setSelected(null)
      await load(true)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao atualizar status.')
    } finally {
      setWorking(false)
    }
  }

  async function requestCancel(apt: Appointment) {
    const ok = await confirm({
      message: `Cancelar o agendamento de ${apt.customer?.user?.name || 'cliente'}?`,
      confirmLabel: 'Sim, cancelar',
      cancelLabel: 'Voltar',
      danger: true,
    })
    if (ok) await handleStatus(apt.id, 'CANCELED_BY_SALON')
  }

  function shiftDate(delta: number) {
    if (view === 'day') setAnchorDate((d) => addDays(d, delta))
    else setAnchorDate((d) => addDays(d, delta * 7))
  }

  async function openBlockModal() {
    setError('')
    setBlockOpen(true)
    if (!salonId) return
    try {
      const list = professionals.length ? professionals : await fetchProfessionals(salonId)
      if (!professionals.length) setProfessionals(list.filter((p) => p.isActive !== false))
      setBlockForm((prev) => ({
        ...prev,
        professionalId: prev.professionalId || list[0]?.id || '',
        date: prev.date || toLocalDateInput(anchorDate),
        startTime: prev.startTime || '09:00',
        endTime: prev.endTime || '10:00',
      }))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao carregar profissionais.')
    }
  }

  async function handleBlockSubmit(event: FormEvent) {
    event.preventDefault()
    if (!salonId) return
    if (!blockForm.professionalId || !blockForm.date || !blockForm.startTime || !blockForm.endTime) {
      setError('Preencha todos os campos do bloqueio.')
      return
    }
    const start = new Date(`${blockForm.date}T${blockForm.startTime}:00`)
    const end = new Date(`${blockForm.date}T${blockForm.endTime}:00`)
    if (end <= start) {
      setError('O horário de término deve ser posterior ao início.')
      return
    }
    setBlocking(true)
    setError('')
    try {
      await blockAppointment({
        salonId,
        professionalId: blockForm.professionalId,
        startTime: start.toISOString(),
        endTime: end.toISOString(),
      })
      setBlockOpen(false)
      setBlockForm({
        professionalId: professionals[0]?.id || '',
        date: toLocalDateInput(anchorDate),
        startTime: '09:00',
        endTime: '10:00',
      })
      await load(true)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao bloquear horário.')
    } finally {
      setBlocking(false)
    }
  }

  async function openWalkInModal() {
    setError('')
    setWalkInOpen(true)
    if (!salonId) return
    try {
      const [svcList, profList] = await Promise.all([
        services.length ? Promise.resolve(services) : fetchServices(salonId),
        professionals.length ? Promise.resolve(professionals) : fetchProfessionals(salonId),
      ])
      const activeServices = svcList.filter((s) => s.active !== false)
      if (!services.length) setServices(svcList)
      if (!professionals.length) setProfessionals(profList.filter((p) => p.isActive !== false))
      setWalkInForm({
        name: '',
        serviceIds: activeServices[0]?.id ? [activeServices[0].id] : [],
        paymentMethod: 'CASH',
        professionalId: isSalonOperator ? profList[0]?.id || '' : '',
      })
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao abrir cliente avulso.')
    }
  }

  function toggleWalkInService(serviceId: string) {
    setWalkInForm((prev) => {
      const has = prev.serviceIds.includes(serviceId)
      return {
        ...prev,
        serviceIds: has ? prev.serviceIds.filter((id) => id !== serviceId) : [...prev.serviceIds, serviceId],
      }
    })
  }

  async function handleWalkInSubmit(event: FormEvent) {
    event.preventDefault()
    if (!salonId) return
    const name = walkInForm.name.trim()
    if (name.length < 2) {
      setError('Informe o nome do cliente.')
      return
    }
    if (!walkInForm.serviceIds.length) {
      setError('Selecione pelo menos um serviço.')
      return
    }
    if (isSalonOperator && !walkInForm.professionalId) {
      setError('Selecione o profissional que atendeu.')
      return
    }
    setWalkInSaving(true)
    setError('')
    try {
      await createWalkInAppointment({
        salonId,
        serviceIds: walkInForm.serviceIds,
        serviceId: walkInForm.serviceIds[0],
        name,
        paymentMethod: walkInForm.paymentMethod,
        ...(isSalonOperator ? { professionalId: walkInForm.professionalId } : {}),
      })
      setWalkInOpen(false)
      await load(true)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao registrar cliente avulso.')
    } finally {
      setWalkInSaving(false)
    }
  }

  const shell = lightMode ? 'bg-[#f3f4f6] text-slate-900' : 'bg-transparent text-slate-100'
  const card = lightMode ? 'border-slate-200 bg-white' : 'border-slate-700 bg-slate-900/60'
  const muted = lightMode ? 'text-slate-500' : 'text-slate-400'

  if (loading) return <AdminLoading lightMode={lightMode} />

  return (
    <div className={`space-y-5 ${shell}`}>
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div className="min-w-0">
          <h2 className="text-xl font-bold tracking-tight sm:text-2xl">Agenda de atendimentos</h2>
          <p className={`mt-1 text-sm ${muted}`}>Gerencie os horários da sua equipe</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <AdminButton type="button" className="h-10" onClick={() => void openBlockModal()}>
            <Plus className="size-4" /> Bloquear horário
          </AdminButton>
          <AdminButton type="button" variant="success" className="h-10" onClick={() => void openWalkInModal()}>
            <UserPlus className="size-4" /> Cliente avulso
          </AdminButton>
        </div>
      </div>

      <div className="flex flex-col gap-3 lg:flex-row lg:flex-wrap lg:items-center">
        <label className={`flex w-full flex-col gap-1 text-sm font-medium sm:w-auto sm:flex-row sm:items-center ${muted}`}>
          Barbeiro
          <select
            className={`h-10 w-full rounded-xl border px-3 text-sm sm:ml-2 sm:w-auto ${card}`}
            value={proFilter}
            onChange={(e) => setProFilter(e.target.value)}
          >
            <option value="all">Todos os barbeiros</option>
            {professionals.map((p) => (
              <option key={p.id} value={p.id}>
                {p.user?.name || 'Profissional'}
              </option>
            ))}
          </select>
        </label>

        <div className={`flex w-full items-center justify-between gap-1 rounded-xl border px-1 py-1 sm:w-auto sm:justify-start ${card}`}>
          <button type="button" className="rounded-lg p-2 hover:bg-black/5" onClick={() => shiftDate(-1)} aria-label="Anterior">
            <ChevronLeft className="size-4" />
          </button>
          <span className="min-w-0 flex-1 truncate px-1 text-center text-xs font-semibold sm:min-w-[11rem] sm:text-sm">
            {view === 'day'
              ? `Hoje, ${formatDayLabel(anchorDate)}`
              : formatWeekRange(weekStart)}
          </span>
          <button type="button" className="rounded-lg p-2 hover:bg-black/5" onClick={() => shiftDate(1)} aria-label="Próximo">
            <ChevronRight className="size-4" />
          </button>
          <button
            type="button"
            className="shrink-0 rounded-lg px-2 py-1 text-xs font-bold"
            style={{ color: ACCENT }}
            onClick={() => setAnchorDate(startOfDay(new Date()))}
          >
            Hoje
          </button>
        </div>

        <div className={`inline-flex w-full rounded-xl border p-1 sm:w-auto ${card}`}>
          {(['day', 'week'] as const).map((mode) => (
            <button
              key={mode}
              type="button"
              onClick={() => setView(mode)}
              className={`flex-1 rounded-lg px-3 py-1.5 text-sm font-semibold transition sm:flex-none ${
                view === mode ? 'text-white shadow-sm' : muted
              }`}
              style={view === mode ? { backgroundColor: ACCENT } : undefined}
            >
              {mode === 'day' ? 'Dia' : 'Semana'}
            </button>
          ))}
        </div>
      </div>

      {error ? <AdminError message={error} /> : null}

      {view === 'day' ? (
        <>
          <div className="grid grid-cols-3 gap-3">
            {[
              ['Agendados', kpis.scheduled],
              ['Concluídos', kpis.done],
              ['Horários livres', kpis.freeSlots],
            ].map(([label, value]) => (
              <div key={String(label)} className={`rounded-2xl border p-4 shadow-sm ${card}`}>
                <p className={`text-xs font-semibold uppercase tracking-wide ${muted}`}>{label}</p>
                <p className="mt-2 text-3xl font-bold tabular-nums">{value}</p>
              </div>
            ))}
          </div>

          <div className={`overflow-hidden rounded-2xl border shadow-sm ${card}`}>
            <div className="flex flex-col gap-3 border-b border-slate-200/70 px-4 py-3 dark:border-slate-700 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
              <div className="flex items-center gap-2 text-sm font-bold">
                <CalendarDays className="size-4 shrink-0" style={{ color: ACCENT }} />
                <span className="leading-snug">Agenda de hoje — {formatDayLabel(anchorDate)}</span>
              </div>
              <div className="flex flex-wrap gap-1.5 text-[10px] font-semibold sm:text-[11px]">
                {Object.entries(STATUS_META)
                  .filter(([k]) => ['CONFIRMED', 'PENDING', 'COMPLETED', 'CANCELED_BY_SALON'].includes(k) || k === 'IN_SERVICE')
                  .filter(([k], i, arr) => arr.findIndex((x) => x[1].label === STATUS_META[k].label) === i)
                  .map(([key, meta]) => (
                    <span key={key} className={`rounded-full border px-2 py-0.5 ${meta.chip}`}>
                      {meta.label}
                    </span>
                  ))}
              </div>
            </div>

            {/* Mesma grade do PC no mobile — scroll sem barra visível */}
            <div className={SCROLL_HIDE}>
              <div className="min-w-[960px]">
                <div
                  className="grid border-b"
                  style={{ gridTemplateColumns: `180px repeat(${DAY_HOURS.length}, minmax(72px, 1fr))` }}
                >
                  <div className={`sticky left-0 z-10 border-r px-3 py-2 text-xs font-bold ${card} ${muted}`}>
                    Barbeiro
                  </div>
                  {DAY_HOURS.map((h) => (
                    <div key={h} className={`px-1 py-2 text-center text-[11px] font-semibold ${muted}`}>
                      {hourLabel(h)}
                    </div>
                  ))}
                </div>

                {visiblePros.map((pro) => {
                  const rowApts = dayAppointments.filter((a) => aptProId(a) === pro.id)
                  const dayStartMin = DAY_HOURS[0] * 60
                  const dayEndMin = (DAY_HOURS[DAY_HOURS.length - 1] + 1) * 60
                  return (
                    <div
                      key={pro.id}
                      className="grid border-b"
                      style={{ gridTemplateColumns: '180px 1fr' }}
                    >
                      <div className={`sticky left-0 z-10 flex items-center gap-2 border-r px-3 py-3 ${card}`}>
                        <div
                          className="flex size-9 items-center justify-center rounded-full text-xs font-bold text-white"
                          style={{ backgroundColor: proColorMap.get(pro.id) || ACCENT }}
                        >
                          {(pro.user?.name || '?').slice(0, 1)}
                        </div>
                        <div className="min-w-0">
                          <p className="truncate text-sm font-bold">{pro.user?.name || 'Profissional'}</p>
                          <p className={`text-[10px] font-semibold uppercase ${muted}`}>Ativo</p>
                        </div>
                      </div>
                      <div className="relative min-h-[76px]">
                        <div
                          className="absolute inset-0 grid"
                          style={{ gridTemplateColumns: `repeat(${DAY_HOURS.length}, minmax(72px, 1fr))` }}
                        >
                          {DAY_HOURS.map((h) => (
                            <div
                              key={h}
                              className={`border-r ${lightMode ? 'border-slate-100' : 'border-slate-800'}`}
                            />
                          ))}
                        </div>
                        <div
                          className="pointer-events-none absolute inset-y-0 bg-slate-400/15"
                          style={{
                            left: `${((12 * 60 - dayStartMin) / (dayEndMin - dayStartMin)) * 100}%`,
                            width: `${(60 / (dayEndMin - dayStartMin)) * 100}%`,
                          }}
                        />
                        {rowApts.map((apt) => {
                          const start = aptStart(apt)
                          const end = aptEnd(apt)
                          const s = Math.max(dayStartMin, minutesFromMidnight(start))
                          const e = Math.min(dayEndMin, minutesFromMidnight(end))
                          if (e <= s) return null
                          const left = ((s - dayStartMin) / (dayEndMin - dayStartMin)) * 100
                          const width = ((e - s) / (dayEndMin - dayStartMin)) * 100
                          const visual = statusVisual(apt.status)
                          return (
                            <button
                              key={apt.id}
                              type="button"
                              onClick={() => setSelected(apt)}
                              className={`absolute top-2 bottom-2 z-[1] overflow-hidden rounded-lg border px-2 py-1 text-left shadow-sm transition hover:brightness-105 ${visual.bar}`}
                              style={{ left: `${left}%`, width: `${Math.max(width, 4)}%` }}
                            >
                              {apt.status === 'BLOCKED' ? (
                                <p className="truncate text-[11px] font-bold">Horário bloqueado</p>
                              ) : (
                                <>
                                  <p className="truncate text-[11px] font-bold">
                                    {apt.customer?.user?.name || 'Cliente'}
                                  </p>
                                  <p className="truncate text-[10px] opacity-90">{aptServiceName(apt)}</p>
                                </>
                              )}
                            </button>
                          )
                        })}
                      </div>
                    </div>
                  )
                })}
                {visiblePros.length === 0 ? (
                  <p className={`p-6 text-center text-sm ${muted}`}>Nenhum barbeiro ativo.</p>
                ) : null}
              </div>
            </div>
          </div>
        </>
      ) : (
        <div className={`overflow-hidden rounded-2xl border shadow-sm ${card}`}>
          <div className="flex flex-col gap-3 border-b px-4 py-3 dark:border-slate-700 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" className="rounded-lg border p-1.5" onClick={() => shiftDate(-1)}>
                <ChevronLeft className="size-4" />
              </button>
              <button type="button" className="rounded-lg border p-1.5" onClick={() => shiftDate(1)}>
                <ChevronRight className="size-4" />
              </button>
              <span className="text-sm font-semibold">{formatWeekRange(weekStart)}</span>
              <button
                type="button"
                className="rounded-md border px-2 py-1 text-xs font-bold"
                onClick={() => setAnchorDate(startOfDay(new Date()))}
              >
                Hoje
              </button>
            </div>
            <div className="flex flex-wrap gap-3 text-xs font-semibold">
              {visiblePros.map((p) => (
                <span key={p.id} className="inline-flex items-center gap-1.5">
                  <span
                    className="size-2 rounded-sm"
                    style={{ backgroundColor: proColorMap.get(p.id) || ACCENT }}
                  />
                  {p.user?.name || 'Pro'}
                </span>
              ))}
            </div>
          </div>

          <div className={SCROLL_HIDE}>
            <div
              className="min-w-[980px] grid"
              style={{ gridTemplateColumns: `72px repeat(7, minmax(120px, 1fr))` }}
            >
              <div className={`border-b px-2 py-3 text-center text-xs font-bold ${muted}`}>Hora</div>
              {weekDays.map((day) => (
                <div key={day.toISOString()} className={`border-b px-2 py-3 text-center text-sm font-semibold`}>
                  {day.toLocaleDateString('pt-BR', { weekday: 'long' })}
                  <span
                    className={`ml-1 inline-flex size-6 items-center justify-center rounded-full text-xs font-bold ${
                      sameDay(day, new Date()) ? 'text-white' : ''
                    }`}
                    style={sameDay(day, new Date()) ? { backgroundColor: ACCENT } : undefined}
                  >
                    {day.getDate()}
                  </span>
                </div>
              ))}

              {WEEK_HOURS.map((hour) => (
                <div key={hour} className="contents">
                  <div className={`border-b border-r px-2 py-3 text-xs font-semibold ${muted}`}>{hourLabel(hour)}</div>
                  {weekDays.map((day) => {
                    const slotApts = weekAppointments.filter((apt) => {
                      const s = aptStart(apt)
                      return sameDay(s, day) && s.getHours() === hour
                    })
                    const closedSunday = day.getDay() === 0 && hour === 9
                    return (
                      <div
                        key={`${day.toISOString()}-${hour}`}
                        className={`relative min-h-[72px] border-b border-r p-1 ${
                          lightMode ? 'border-slate-100' : 'border-slate-800'
                        }`}
                      >
                        {closedSunday ? (
                          <span className={`absolute left-2 top-2 rounded-md border px-2 py-0.5 text-[10px] font-bold ${muted}`}>
                            Fechado
                          </span>
                        ) : null}
                        {slotApts.map((apt) => {
                          const color = proColorMap.get(aptProId(apt)) || ACCENT
                          const start = aptStart(apt)
                          const end = aptEnd(apt)
                          return (
                            <button
                              key={apt.id}
                              type="button"
                              onClick={() => setSelected(apt)}
                              className="mb-1 w-full rounded-md border px-2 py-1 text-left text-[11px] shadow-sm"
                              style={{
                                backgroundColor: `${color}22`,
                                borderColor: `${color}66`,
                                color: lightMode ? '#0f172a' : '#e2e8f0',
                              }}
                            >
                              <p className="truncate font-bold">
                                {apt.status === 'BLOCKED'
                                  ? 'Horário bloqueado'
                                  : `${apt.customer?.user?.name || 'Cliente'} · ${aptServiceName(apt)}`}
                              </p>
                              <p className={`truncate ${muted}`}>
                                {start.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}–
                                {end.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })} ·{' '}
                                {apt.professional?.user?.name || 'Barbeiro'}
                              </p>
                            </button>
                          )
                        })}
                      </div>
                    )
                  })}
                </div>
              ))}
            </div>
          </div>

          <div className={`flex flex-wrap items-center justify-between gap-2 border-t px-4 py-2 text-xs ${muted}`}>
            <span>{weekAppointments.length} agendamentos na semana</span>
            <span>Horários de Brasília (UTC−3)</span>
          </div>
        </div>
      )}

      {selected ? (
        <AdminModal
          title={
            selected.status === 'BLOCKED'
              ? 'Horário bloqueado'
              : selected.customer?.user?.name || 'Agendamento'
          }
          onClose={() => setSelected(null)}
          lightMode={lightMode}
        >
          <div className="space-y-3">
            <span className={`inline-flex rounded-full border px-2.5 py-1 text-xs font-bold ${statusVisual(selected.status).chip}`}>
              {statusVisual(selected.status).label}
            </span>
            <dl className={`space-y-2 text-sm ${muted}`}>
              {selected.status !== 'BLOCKED' ? (
              <div className="flex gap-2">
                <Scissors className="size-4 shrink-0" />
                <div>
                  <dt className="font-bold text-inherit">Serviço</dt>
                  <dd>{aptServiceName(selected)}</dd>
                </div>
              </div>
              ) : null}
              <div className="flex gap-2">
                <User className="size-4 shrink-0" />
                <div>
                  <dt className="font-bold text-inherit">Barbeiro</dt>
                  <dd>{selected.professional?.user?.name || '—'}</dd>
                </div>
              </div>
              <div>
                <dt className="font-bold text-inherit">Horário</dt>
                <dd>
                  {aptStart(selected).toLocaleString('pt-BR', {
                    weekday: 'short',
                    day: '2-digit',
                    month: 'short',
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                  {' — '}
                  {aptEnd(selected).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}
                </dd>
              </div>
              {selected.customer?.user?.phone ? (
                <div>
                  <dt className="font-bold text-inherit">Contato</dt>
                  <dd>{selected.customer.user.phone}</dd>
                </div>
              ) : null}
            </dl>

            <div className="flex flex-col gap-2 pt-2">
              {selected.status === 'PENDING' ? (
                <AdminButton
                  disabled={working}
                  variant="success"
                  onClick={() => void handleStatus(selected.id, 'CONFIRMED')}
                >
                  Confirmar / Cliente veio
                </AdminButton>
              ) : null}
              {selected.status === 'CONFIRMED' ? (
                <AdminButton
                  disabled={working}
                  variant="success"
                  onClick={() => {
                    setCheckoutApt(selected)
                    setSelected(null)
                  }}
                >
                  Finalizar & Cobrar
                </AdminButton>
              ) : null}
              {selected.status === 'PENDING' || selected.status === 'CONFIRMED' ? (
                <button
                  type="button"
                  disabled={working}
                  className="rounded-xl border border-rose-400/50 px-3 py-2 text-sm font-bold text-rose-500"
                  onClick={() => void requestCancel(selected)}
                >
                  Cancelar
                </button>
              ) : null}
            </div>
          </div>
        </AdminModal>
      ) : null}

      {checkoutApt && salonId ? (
        <AdminCheckoutModal
          appointment={checkoutApt}
          salonId={salonId}
          lightMode={lightMode}
          onClose={() => setCheckoutApt(null)}
          onSuccess={async () => {
            setCheckoutApt(null)
            await load(true)
          }}
        />
      ) : null}

      {blockOpen ? (
        <AdminModal title="Bloquear horário" onClose={() => setBlockOpen(false)} lightMode={lightMode}>
          <form onSubmit={handleBlockSubmit} className="space-y-4">
            <div>
              <label className={labelClass(lightMode)}>Profissional</label>
              <select
                required
                value={blockForm.professionalId}
                onChange={(e) => setBlockForm({ ...blockForm, professionalId: e.target.value })}
                className={inputClass(lightMode)}
              >
                <option value="" disabled>
                  Selecione um profissional
                </option>
                {professionals.map((prof) => (
                  <option key={prof.id} value={prof.id}>
                    {prof.user?.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className={labelClass(lightMode)}>Data do bloqueio</label>
              <input
                required
                type="date"
                min={toLocalDateInput(new Date())}
                value={blockForm.date}
                onChange={(e) => setBlockForm({ ...blockForm, date: e.target.value })}
                className={inputClass(lightMode)}
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className={labelClass(lightMode)}>Horário início</label>
                <input
                  required
                  type="time"
                  value={blockForm.startTime}
                  onChange={(e) => setBlockForm({ ...blockForm, startTime: e.target.value })}
                  className={inputClass(lightMode)}
                />
              </div>
              <div>
                <label className={labelClass(lightMode)}>Horário término</label>
                <input
                  required
                  type="time"
                  value={blockForm.endTime}
                  onChange={(e) => setBlockForm({ ...blockForm, endTime: e.target.value })}
                  className={inputClass(lightMode)}
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <AdminButton type="button" variant="ghost" onClick={() => setBlockOpen(false)}>
                Cancelar
              </AdminButton>
              <AdminButton type="submit" disabled={blocking}>
                {blocking ? 'Bloqueando...' : 'Confirmar bloqueio'}
              </AdminButton>
            </div>
          </form>
        </AdminModal>
      ) : null}

      {walkInOpen ? (
        <AdminModal
          title="Cliente avulso"
          onClose={() => {
            if (!walkInSaving) setWalkInOpen(false)
          }}
          lightMode={lightMode}
        >
          <form onSubmit={handleWalkInSubmit} className="space-y-4">
            <p className={`text-sm ${muted}`}>
              Registra um atendimento já feito agora — sem horário marcado e sem telefone.
            </p>
            <div>
              <label className={labelClass(lightMode)}>Nome do cliente</label>
              <input
                required
                minLength={2}
                maxLength={80}
                value={walkInForm.name}
                onChange={(e) => setWalkInForm({ ...walkInForm, name: e.target.value })}
                placeholder="Ex.: João"
                className={inputClass(lightMode)}
                autoFocus
              />
            </div>
            <div>
              <label className={labelClass(lightMode)}>Serviços</label>
              <p className={`mb-2 text-[11px] ${muted}`}>Pode marcar mais de um (ex.: corte + barba).</p>
              <div className="max-h-44 space-y-1 overflow-y-auto rounded-xl border border-slate-600 p-2">
                {services
                  .filter((s) => s.active !== false)
                  .map((svc) => {
                    const checked = walkInForm.serviceIds.includes(svc.id)
                    return (
                      <label
                        key={svc.id}
                        className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-sm hover:bg-white/5"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleWalkInService(svc.id)}
                        />
                        <span className="min-w-0 flex-1">{svc.name}</span>
                        <span className="shrink-0 text-xs text-slate-400">
                          {svc.price != null ? `R$ ${Number(svc.price).toFixed(2).replace('.', ',')}` : ''}
                        </span>
                      </label>
                    )
                  })}
              </div>
            </div>
            <div>
              <label className={labelClass(lightMode)}>Forma de pagamento</label>
              <select
                value={walkInForm.paymentMethod}
                onChange={(e) =>
                  setWalkInForm({
                    ...walkInForm,
                    paymentMethod: e.target.value as WalkInPayment,
                  })
                }
                className={inputClass(lightMode)}
              >
                <option value="CASH">Dinheiro</option>
                <option value="PIX">PIX</option>
                <option value="CREDIT_CARD">Cartão crédito</option>
                <option value="DEBIT_CARD">Cartão débito</option>
              </select>
            </div>
            {isSalonOperator ? (
              <div>
                <label className={labelClass(lightMode)}>Profissional que atendeu</label>
                <select
                  required
                  value={walkInForm.professionalId}
                  onChange={(e) => setWalkInForm({ ...walkInForm, professionalId: e.target.value })}
                  className={inputClass(lightMode)}
                >
                  <option value="" disabled>
                    Selecione o profissional
                  </option>
                  {professionals.map((prof) => (
                    <option key={prof.id} value={prof.id}>
                      {prof.user?.name}
                    </option>
                  ))}
                </select>
              </div>
            ) : null}
            <div className="flex justify-end gap-2 pt-2">
              <AdminButton
                type="button"
                variant="ghost"
                disabled={walkInSaving}
                onClick={() => setWalkInOpen(false)}
              >
                Cancelar
              </AdminButton>
              <AdminButton type="submit" disabled={walkInSaving}>
                {walkInSaving ? 'Salvando...' : 'Registrar'}
              </AdminButton>
            </div>
          </form>
        </AdminModal>
      ) : null}
      {confirmDialog}
    </div>
  )
}
