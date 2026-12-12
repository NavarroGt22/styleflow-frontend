'use client'

import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  Clock,
  Copy,
  DollarSign,
  Pause,
  Play,
  Plus,
  Scissors,
} from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import AdminCheckoutModal from '../AdminCheckoutModal'
import QueuePermanentQrCard from '../QueuePermanentQrCard'
import { AdminButton, AdminEmpty, AdminError, AdminLoading, AdminModal, inputClass, labelClass } from '../ui/AdminUi'
import { useConfirm } from '../ui/useConfirm'
import type {
  AdminTabProps,
  Appointment,
  Professional,
  QueueControlState,
  QueueEntry,
  QueueSession,
  QueueWhatsAppDispatch,
  Service,
} from '@/lib/admin/types'
import { resolveQueuePublicUrl } from '@/lib/admin/platform-urls'
import {
  addWalkInToQueue,
  closeQueueSession,
  fetchMyProfessionalProfile,
  fetchProfessionals,
  fetchQueueSession,
  fetchSalon,
  fetchServices,
  openQueueSession,
  pauseQueueSession,
  reopenQueueSession,
  reorderQueueEntry,
  resumeQueueSession,
  skipQueueEntry,
  startNextInQueue,
} from '@/lib/admin/api'
import { isEffectiveQueueMode } from '@/lib/admin/attendance-mode'
import { getSessionUser } from '@/lib/auth'

function localToday() {
  return new Date().toISOString().slice(0, 10)
}

function QueueTimer({ startedAt, className }: { startedAt?: string | null; className?: string }) {
  const [elapsed, setElapsed] = useState('00:00')
  useEffect(() => {
    if (!startedAt) return
    const start = new Date(startedAt).getTime()
    const tick = () => {
      const diff = Math.max(0, Math.floor((Date.now() - start) / 1000))
      const m = String(Math.floor(diff / 60)).padStart(2, '0')
      const s = String(diff % 60).padStart(2, '0')
      setElapsed(`${m}:${s}`)
    }
    tick()
    const id = setInterval(tick, 1000)
    return () => clearInterval(id)
  }, [startedAt])
  return <span className={className}>{elapsed}</span>
}

function entryName(entry: QueueEntry) {
  return entry.appointment?.customer?.user?.name || entry.customerName || entry.clientName || 'Cliente'
}

function entryService(entry: QueueEntry) {
  const items = entry.appointment?.items as Array<{ name?: string }> | undefined
  if (items?.length) return items.map((row) => row.name).filter(Boolean).join(' + ') || 'Serviço'
  return entry.appointment?.service?.name || entry.serviceName || entry.service?.name || 'Serviço'
}

function latestDispatchForEntry(
  dispatches: QueueWhatsAppDispatch[] | undefined,
  entryId: string,
): QueueWhatsAppDispatch | null {
  if (!dispatches?.length) return null
  let latest: QueueWhatsAppDispatch | null = null
  for (const row of dispatches) {
    if (row.entryId !== entryId) continue
    if (!latest || row.createdAt > latest.createdAt) latest = row
  }
  return latest
}

function queueDispatchEventLabel(event: string) {
  if (event === 'QUEUE_CALLED') return 'chamado'
  if (event === 'QUEUE_NEXT') return 'próximo'
  if (event === 'QUEUE_POSITION') return 'posição'
  return 'aviso'
}

const QUEUE_DISPATCH_UNAVAILABLE = new Set([
  'FLAG_DISABLED',
  'NO_PHONE',
  'STALE_POSITION',
  'ENTRY_NOT_FOUND',
  'GATEWAY_NOT_CONFIGURED',
  'SALON_WHATSAPP_INSTANCE_MISSING',
  'PROFESSIONAL_WHATSAPP_INSTANCE_MISSING',
  'SENDER_RESOLVE_ERROR',
])

function queueDispatchStatus(dispatch: QueueWhatsAppDispatch | null): {
  label: string
  tone: 'ok' | 'fail' | 'unavailable' | 'none'
  title: string
} {
  if (!dispatch) return { label: '', tone: 'none', title: '' }
  const kind = queueDispatchEventLabel(dispatch.event)
  if (dispatch.ok) {
    return {
      label: `WhatsApp ${kind}: enviado`,
      tone: 'ok',
      title: 'O aviso saiu. A chamada da fila não depende deste envio.',
    }
  }
  const reason = (dispatch.unavailableReason || '').trim().toUpperCase()
  const unavailable =
    QUEUE_DISPATCH_UNAVAILABLE.has(reason) ||
    reason.includes('INSTANCE_MISSING') ||
    reason.includes('GATEWAY_NOT') ||
    reason.includes('NO_PHONE') ||
    reason.includes('NOT_CONNECTED')
  if (unavailable) {
    return {
      label: `WhatsApp ${kind}: indisponível`,
      tone: 'unavailable',
      title: 'O aviso não foi enviado. A posição na fila continua válida.',
    }
  }
  return {
    label: `WhatsApp ${kind}: falha (fila ok)`,
    tone: 'fail',
    title: 'Falha só no WhatsApp. A chamada ou a posição na fila não foi desfeita.',
  }
}

function QueueWhatsAppStatusBadge({
  dispatch,
  lightMode,
}: {
  dispatch: QueueWhatsAppDispatch | null
  lightMode: boolean
}) {
  const status = queueDispatchStatus(dispatch)
  if (status.tone === 'none') return null
  const className =
    status.tone === 'ok'
      ? lightMode
        ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
        : 'border-emerald-800/50 bg-emerald-950/30 text-emerald-200'
      : status.tone === 'unavailable'
        ? lightMode
          ? 'border-amber-200 bg-amber-50 text-amber-900'
          : 'border-amber-900/40 bg-amber-950/30 text-amber-100'
        : lightMode
          ? 'border-rose-200 bg-rose-50 text-rose-800'
          : 'border-rose-900/40 bg-rose-950/30 text-rose-200'
  return (
    <span
      title={status.title}
      className={`mt-1 inline-flex rounded-md border px-2 py-0.5 text-[10px] font-semibold ${className}`}
    >
      {status.label}
    </span>
  )
}

function entryDuration(entry: QueueEntry) {
  const items = entry.appointment?.items as Array<{ durationMinutes?: number }> | undefined
  if (items?.length) {
    const sum = items.reduce((acc, row) => acc + Number(row.durationMinutes || 0), 0)
    if (sum > 0) return sum
  }
  return entry.appointment?.service?.duration || entry.serviceDuration || entry.service?.duration || 30
}

export default function AdminQueueTab({ salonId, lightMode = false, salonSlug, onNavigateTab }: AdminTabProps) {
  const { confirm, confirmDialog } = useConfirm(lightMode)
  const sessionUser = getSessionUser()
  const isReceptionist = sessionUser?.role === 'RECEPTIONIST'
  const isOwner = sessionUser?.role === 'OWNER' || sessionUser?.role === 'SUPER_ADMIN'
  const [salon, setSalon] = useState<{
    name?: string
    queueMode?: boolean
    slug?: string
    queueAutoAdvance?: boolean
    queueAllowClientView?: boolean
    tenant?: {
      clientDomain?: string | null
      customDomain?: string | null
    }
  } | null>(null)
  const [professionals, setProfessionals] = useState<Professional[]>([])
  const [services, setServices] = useState<Service[]>([])
  const [selectedProf, setSelectedProf] = useState('')
  const [myProfessionalId, setMyProfessionalId] = useState<string | null>(null)
  const [session, setSession] = useState<QueueSession | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [working, setWorking] = useState(false)
  const [walkInOpen, setWalkInOpen] = useState(false)
  const [walkInName, setWalkInName] = useState('')
  const [walkInServiceIds, setWalkInServiceIds] = useState<string[]>([])
  const [checkoutApt, setCheckoutApt] = useState<Appointment | null>(null)
  const [checkoutAction, setCheckoutAction] = useState<'complete' | 'completeAndNext' | null>(null)
  const autoFinishTriggeredRef = useRef<string | null>(null)

  const selectedProfessional = useMemo(
    () => professionals.find((pro) => pro.id === selectedProf) ?? null,
    [professionals, selectedProf],
  )
  const selectedInQueueMode = isEffectiveQueueMode(selectedProfessional, salon)

  async function loadBase() {
    if (!salonId) {
      setLoading(false)
      setError('Salão não identificado.')
      return
    }
    setLoading(true)
    setError('')
    try {
      const [salonData, team, svc, myProfile] = await Promise.all([
        fetchSalon(salonId),
        fetchProfessionals(salonId),
        fetchServices(salonId),
        fetchMyProfessionalProfile().catch(() => null),
      ])
      setSalon(salonData)
      setProfessionals(team)
      setServices(svc.filter((s) => s.active))
      if (myProfile?.id) setMyProfessionalId(myProfile.id)
      const preferredId =
        (!isOwner && !isReceptionist && myProfile?.id && team.some((pro) => pro.id === myProfile.id)
          ? myProfile.id
          : null) ||
        team[0]?.id ||
        ''
      if (!selectedProf && preferredId) setSelectedProf(preferredId)
      if (!walkInServiceIds.length && svc[0]) setWalkInServiceIds([svc[0].id])
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao carregar fila.')
    } finally {
      setLoading(false)
    }
  }

  async function loadSession(professionalId: string) {
    if (!professionalId) return
    try {
      const opened = await openQueueSession(professionalId, localToday())
      if (!opened?.id) {
        setSession(null)
        return
      }
      // POST /queue/session devolve a sessão do dia sem o flag `paused`. O GET é a fonte do contrato.
      try {
        setSession(await fetchQueueSession(opened.id))
      } catch {
        setSession(opened)
      }
    } catch {
      setSession(null)
    }
  }

  useEffect(() => {
    loadBase()
  }, [salonId])

  useEffect(() => {
    if (selectedInQueueMode && selectedProf) loadSession(selectedProf)
    else setSession(null)
  }, [selectedProf, selectedInQueueMode])

  const waiting = useMemo(
    () => (session?.entries ?? []).filter((e) => e.status === 'WAITING'),
    [session],
  )
  const activeEntry = useMemo(
    () => (session?.entries ?? []).find((e) => e.status === 'IN_PROGRESS') ?? null,
    [session],
  )
  const recentDispatches = session?.recentWhatsAppDispatches

  // Finalização automática ao fim do tempo do serviço (quando queueAutoAdvance estiver ativo)
  useEffect(() => {
    if (!salon?.queueAutoAdvance || !activeEntry || checkoutApt) {
      if (!activeEntry) autoFinishTriggeredRef.current = null
      return
    }
    if (autoFinishTriggeredRef.current === activeEntry.id) return

    const durationMin = entryDuration(activeEntry)
    const startMs = activeEntry.actualStart ? new Date(activeEntry.actualStart).getTime() : NaN
    if (!Number.isFinite(startMs)) return

    const check = () => {
      if (Date.now() - startMs >= durationMin * 60 * 1000) {
        autoFinishTriggeredRef.current = activeEntry.id
        openCheckout(activeEntry, 'complete')
        setError('Tempo do serviço encerrado. Confirme o pagamento para o valor entrar no financeiro.')
      }
    }

    check()
    const id = window.setInterval(check, 1000)
    return () => window.clearInterval(id)
  }, [salon?.queueAutoAdvance, activeEntry, checkoutApt])

  const publicUrl = useMemo(() => {
    const slug = salonSlug || salon?.slug
    if (!slug) return ''
    return resolveQueuePublicUrl(slug, {
      clientDomain: salon?.tenant?.clientDomain,
      customDomain: salon?.tenant?.customDomain,
    })
  }, [salonSlug, salon?.slug, salon?.tenant?.clientDomain, salon?.tenant?.customDomain])

  function openCheckout(entry: QueueEntry, action: 'complete' | 'completeAndNext') {
    const apt = entry.appointment
    if (!apt) {
      setError('Agendamento não encontrado para este atendimento.')
      return
    }
    setCheckoutAction(action)
    setCheckoutApt(apt)
  }

  const queueClosed = session?.isOpen === false
  const queuePaused = session?.paused === true
  const entriesBlocked = Boolean(session) && (queueClosed || queuePaused)

  function applyControlState(state: QueueControlState) {
    setSession((current) =>
      current
        ? {
            ...current,
            isOpen: state.isOpen,
            paused: state.paused,
            pausedAt: state.pausedAt,
            pauseAppointmentId: state.pauseAppointmentId,
            pauseAppointment: state.pauseAppointment,
          }
        : current,
    )
  }

  async function refreshOpenSession() {
    if (!session?.id) return
    const fresh = await fetchQueueSession(session.id)
    setSession(fresh)
  }

  async function runQueueControl(action: 'close' | 'reopen' | 'pause' | 'resume') {
    if (!session?.id) return
    setWorking(true)
    setError('')
    try {
      const call =
        action === 'close'
          ? closeQueueSession
          : action === 'reopen'
            ? reopenQueueSession
            : action === 'pause'
              ? pauseQueueSession
              : resumeQueueSession
      applyControlState(await call(session.id))
      await refreshOpenSession()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível atualizar a fila.')
      try {
        await refreshOpenSession()
      } catch {
        /* mantém o estado já aplicado */
      }
    } finally {
      setWorking(false)
    }
  }

  async function handlePause() {
    const ok = await confirm({
      title: 'Pausar a fila?',
      message:
        'Isso bloqueia o horário até você retomar. Ninguém entra na fila e o próximo cliente não é chamado.',
      confirmLabel: 'Sim, pausar',
    })
    if (!ok) return
    await runQueueControl('pause')
  }

  async function handleCloseQueue() {
    const ok = await confirm({
      title: 'Fechar a fila?',
      message:
        'As entradas encerram por hoje. Quem já está na fila continua, e você ainda pode chamar o próximo se a fila não estiver pausada.',
      confirmLabel: 'Sim, fechar',
    })
    if (!ok) return
    await runQueueControl('close')
  }

  async function handleStartNext() {
    if (!session?.id) return
    if (queuePaused) {
      setError('A fila está pausada. Não é possível chamar o próximo até retomar.')
      return
    }
    if (activeEntry) {
      openCheckout(activeEntry, 'completeAndNext')
      return
    }
    setWorking(true)
    try {
      await startNextInQueue(session.id)
      await loadSession(selectedProf)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao chamar próximo.')
    } finally {
      setWorking(false)
    }
  }

  async function handleWalkIn() {
    if (!session?.id || !walkInName.trim() || !walkInServiceIds.length) return
    if (entriesBlocked) {
      setError(
        queuePaused
          ? 'A fila está pausada. Ninguém entra até o bloqueio ser removido.'
          : 'A fila está fechada. Entradas encerradas.',
      )
      return
    }
    setWorking(true)
    try {
      await addWalkInToQueue(session.id, {
        name: walkInName.trim(),
        serviceIds: walkInServiceIds,
        serviceId: walkInServiceIds[0],
      })
      setWalkInOpen(false)
      setWalkInName('')
      await loadSession(selectedProf)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao adicionar na fila.')
    } finally {
      setWorking(false)
    }
  }

  async function handleSkip(entryId: string) {
    const ok = await confirm({
      message: 'Registrar ausência e pular este cliente? Ele sai da vez e o próximo é chamado.',
      confirmLabel: 'Sim, pular',
    })
    if (!ok) return
    try {
      await skipQueueEntry(entryId, 'Cliente Ausente')
      await loadSession(selectedProf)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao pular cliente.')
    }
  }

  async function handleReorder(entryId: string, newPosition: number) {
    if (!session?.id) return
    try {
      await reorderQueueEntry(session.id, entryId, newPosition, 'Ajuste rápido')
      await loadSession(selectedProf)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao reordenar.')
    }
  }

  if (loading) return <AdminLoading lightMode={lightMode} />
  if (!salon) {
    return error ? <AdminError message={error} /> : <AdminLoading lightMode={lightMode} />
  }

  if (!selectedInQueueMode) {
    const isSelf = Boolean(myProfessionalId && selectedProf === myProfessionalId)
    return (
      <div className="space-y-8">
        <div
          className={`rounded-2xl border p-8 text-center shadow-sm ${
            lightMode ? 'border-gray-100 bg-white' : 'border-slate-700 bg-slate-800'
          }`}
        >
          <Clock className="mx-auto mb-4 size-12 text-slate-400" />
          <h2 className={`mb-2 text-xl font-bold ${lightMode ? 'text-gray-900' : 'text-white'}`}>
            Fila dinâmica indisponível neste contexto
          </h2>
          <p className={`mx-auto mb-6 max-w-md text-sm ${lightMode ? 'text-gray-500' : 'text-slate-400'}`}>
            {isSelf
              ? 'Seu atendimento está em agenda com horário (ou herdando o padrão do salão). Em Meu link, escolha “Fila dinâmica” para atender sem hora marcada — isso não altera o padrão do estabelecimento.'
              : salon?.queueMode
                ? 'O profissional selecionado está em agenda com horário. Escolha outro barbeiro ou peça que ele altere a modalidade em Meu link.'
                : 'O padrão do salão está em agenda. O dono pode ativar a fila em Meu Salão, ou o barbeiro pode escolher “Fila dinâmica” no próprio Meu link.'}
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2">
            {isOwner ? (
              <AdminButton onClick={() => onNavigateTab?.('salao', { salonSubTab: 'fila' })}>
                Ir para Configurações do Salão
              </AdminButton>
            ) : null}
            {professionals.length > 1 ? (
              <select
                value={selectedProf}
                onChange={(e) => setSelectedProf(e.target.value)}
                className={inputClass(lightMode)}
              >
                {professionals.map((pro) => (
                  <option key={pro.id} value={pro.id}>
                    {pro.user?.name || 'Profissional'}
                    {isEffectiveQueueMode(pro, salon) ? ' · fila' : ' · agenda'}
                  </option>
                ))}
              </select>
            ) : null}
          </div>
        </div>
      </div>
    )
  }

  return (
    <div>
      <div className="mb-8 mt-4">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className={`text-3xl font-bold tracking-tight ${lightMode ? 'text-gray-900' : 'text-white'}`}>
            Painel de Fila Dinâmica
          </h1>
          {session && queuePaused ? (
            <span className="rounded-full border border-amber-500/40 bg-amber-500/15 px-2.5 py-1 text-[10px] font-black uppercase tracking-wider text-amber-700 dark:text-amber-200">
              Pausada
            </span>
          ) : null}
          {session && queueClosed ? (
            <span className="rounded-full border border-rose-500/40 bg-rose-500/10 px-2.5 py-1 text-[10px] font-black uppercase tracking-wider text-rose-700 dark:text-rose-200">
              Fechada
            </span>
          ) : null}
        </div>
        <p className={`mt-1 ${lightMode ? 'text-gray-500' : 'text-slate-400'}`}>
          {session && queuePaused && queueClosed
            ? 'Fila fechada e pausada. Ninguém entra e o próximo não é chamado até reabrir e retomar.'
            : session && queuePaused
              ? 'Fila pausada (horário bloqueado). Ninguém entra e o próximo não é chamado até retomar.'
              : session && queueClosed
                ? 'Fila fechada — entradas encerradas. Quem já está na fila continua; você ainda pode chamar o próximo.'
                : 'Gerencie a fila de clientes do dia por profissional em tempo real.'}
        </p>
      </div>

      {error ? (
        <div className="mb-4">
          <AdminError message={error} />
        </div>
      ) : null}

      <div
        className={`mb-8 flex flex-col gap-6 rounded-2xl border p-6 shadow-sm md:flex-row md:items-end md:justify-between ${
          lightMode ? 'border-gray-100 bg-white' : 'border-slate-700 bg-slate-800'
        }`}
      >
        <div className="flex flex-1 flex-col gap-4 sm:flex-row sm:items-end">
          <div className="w-full sm:max-w-xs">
            <label className="mb-2 block text-xs font-bold uppercase tracking-wider text-slate-500">
              Selecionar Profissional
            </label>
            <select
              value={selectedProf}
              onChange={(e) => setSelectedProf(e.target.value)}
              className={inputClass(lightMode)}
            >
              <option value="" disabled>
                Selecione um profissional
              </option>
              {professionals.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.user?.name}
                  {isEffectiveQueueMode(p, salon) ? ' · fila' : ' · agenda'}
                </option>
              ))}
            </select>
            {isReceptionist ? (
              <p className={`mt-1.5 text-[11px] ${lightMode ? 'text-slate-500' : 'text-slate-400'}`}>
                Atendimento: você opera a fila de qualquer barbeiro do salão.
              </p>
            ) : null}
          </div>
          {session ? (
            <div className="flex flex-wrap items-center gap-2">
              <span
                title={
                  queuePaused
                    ? 'Fila pausada: ninguém entra até retomar.'
                    : queueClosed
                      ? 'Fila fechada: entradas encerradas.'
                      : undefined
                }
              >
                <AdminButton
                  variant="success"
                  onClick={() => setWalkInOpen(true)}
                  disabled={working || entriesBlocked}
                  className="h-11"
                >
                  <Plus className="size-4" /> Adicionar na Fila
                </AdminButton>
              </span>
              {queuePaused ? (
                <AdminButton variant="success" onClick={() => runQueueControl('resume')} disabled={working} className="h-11">
                  <Play className="size-4" /> Retomar
                </AdminButton>
              ) : (
                <AdminButton variant="warning" onClick={handlePause} disabled={working} className="h-11">
                  <Pause className="size-4" /> Pausar (bloquear)
                </AdminButton>
              )}
              {queueClosed ? (
                <AdminButton onClick={() => runQueueControl('reopen')} disabled={working} className="h-11">
                  Reabrir fila
                </AdminButton>
              ) : (
                <AdminButton variant="danger" onClick={handleCloseQueue} disabled={working} className="h-11">
                  Fechar fila
                </AdminButton>
              )}
            </div>
          ) : null}
        </div>

        {salon.queueAllowClientView !== false && publicUrl ? (
          <div
            className={`flex flex-1 flex-col gap-4 rounded-xl border p-4 sm:flex-row sm:items-center sm:justify-between ${
              lightMode ? 'border-indigo-100 bg-indigo-50/50' : 'border-indigo-900/40 bg-indigo-950/20'
            }`}
          >
            <div className="min-w-0">
              <span className="block text-xs font-bold uppercase tracking-wider text-indigo-500">Link Público da Fila</span>
              <span className="mt-1 block break-all text-[11px] font-medium text-slate-500">{publicUrl}</span>
            </div>
            <AdminButton
              onClick={() => {
                navigator.clipboard.writeText(publicUrl)
              }}
              className="h-10 shrink-0 text-xs"
            >
              <Copy className="size-3.5" /> Copiar Link
            </AdminButton>
          </div>
        ) : null}
      </div>

      {salon.queueAllowClientView !== false && publicUrl ? (
        <div className="mb-8">
          <QueuePermanentQrCard url={publicUrl} salonName={salon.name} lightMode={lightMode} />
        </div>
      ) : null}

      {!selectedProf ? (
        <AdminEmpty lightMode={lightMode} text="Selecione um profissional da equipe acima para gerenciar a fila." />
      ) : !session ? (
        <div
          className={`flex flex-col items-center rounded-2xl border p-12 text-center shadow-sm ${
            lightMode ? 'border-gray-100 bg-white' : 'border-slate-700 bg-slate-800'
          }`}
        >
          <Clock className="mb-4 size-10 text-slate-400" />
          <h3 className={`mb-2 font-bold ${lightMode ? 'text-gray-900' : 'text-white'}`}>Fila Fechada</h3>
          <p className="mb-6 max-w-sm text-sm text-slate-500">
            Não há nenhuma sessão de fila de hoje aberta para este profissional no momento.
          </p>
          <AdminButton onClick={() => loadSession(selectedProf)} disabled={working}>
            Abrir Fila de Hoje
          </AdminButton>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-8 lg:grid-cols-3">
          <div className="space-y-6">
            <h3 className="text-sm font-bold uppercase tracking-wider text-slate-500">Atendimento em Andamento</h3>
            {activeEntry ? (
              <div className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-indigo-500 to-purple-600 p-6 text-white shadow-xl shadow-indigo-500/20">
                <Scissors className="pointer-events-none absolute right-0 top-0 size-32 translate-x-4 -translate-y-4 opacity-10" />
                <span className="rounded-md bg-white/20 px-2 py-0.5 text-[9px] font-black uppercase tracking-widest">
                  Atendimento Ativo
                </span>
                <h2 className="mt-4 text-2xl font-black leading-tight">{entryName(activeEntry)}</h2>
                <p className="mt-1 text-xs font-semibold text-white/80">{entryService(activeEntry)}</p>
                <div className="mt-2">
                  <QueueWhatsAppStatusBadge
                    dispatch={latestDispatchForEntry(recentDispatches, activeEntry.id)}
                    lightMode={false}
                  />
                </div>
                <div className="mt-8 flex items-center justify-between rounded-xl border border-white/15 bg-white/10 p-4 backdrop-blur-md">
                  <div>
                    <span className="block text-xs font-bold text-white/70">Tempo decorrido:</span>
                    <span className="text-[10px] text-white/50">
                      Duração prevista: {entryDuration(activeEntry)} min
                      {salon.queueAutoAdvance ? ' · finalização automática' : ' · finalização manual'}
                    </span>
                  </div>
                  <QueueTimer
                    startedAt={activeEntry.actualStart}
                    className="animate-pulse font-mono text-2xl font-bold tracking-wider"
                  />
                </div>
                <div className="mt-6 space-y-3">
                  <button
                    type="button"
                    onClick={() => openCheckout(activeEntry, 'complete')}
                    className="flex w-full items-center justify-center gap-2 rounded-xl border border-white bg-white py-3 font-bold text-indigo-900 shadow-lg transition active:scale-95"
                  >
                    <DollarSign className="size-4" /> Finalizar & Cobrar
                  </button>
                  <button
                    type="button"
                    onClick={handleStartNext}
                    disabled={queuePaused || working}
                    className="flex w-full items-center justify-center gap-2 rounded-xl border border-white/20 bg-white/10 py-3 font-bold text-white transition hover:bg-white/20 active:scale-95 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <Play className="size-4" /> Cobrar & Chamar Próximo
                  </button>
                  {queuePaused ? (
                    <p className="text-center text-[11px] font-semibold text-amber-100">
                      Fila pausada: o próximo não é chamado até retomar.
                    </p>
                  ) : null}
                  <button
                    type="button"
                    onClick={() => handleSkip(activeEntry.id)}
                    className="flex w-full items-center justify-center gap-2 rounded-xl border border-rose-500/30 bg-rose-600/35 py-3 font-bold text-white transition hover:bg-rose-600/50 active:scale-95"
                  >
                    <AlertCircle className="size-4" /> Registrar Ausência (Pular)
                  </button>
                </div>
              </div>
            ) : (
              <div
                className={`flex flex-col items-center rounded-2xl border p-8 text-center shadow-sm ${
                  queuePaused
                    ? lightMode
                      ? 'border-amber-200 bg-amber-50'
                      : 'border-amber-700/50 bg-amber-950/30'
                    : queueClosed
                      ? lightMode
                        ? 'border-rose-200 bg-rose-50'
                        : 'border-rose-800/50 bg-rose-950/20'
                      : lightMode
                        ? 'border-gray-100 bg-white'
                        : 'border-slate-700 bg-slate-800'
                }`}
              >
                {queuePaused ? (
                  <Pause className="mb-3 size-8 text-amber-500" />
                ) : (
                  <Play className="mb-3 size-8 animate-bounce text-indigo-500" />
                )}
                <h4 className={`font-bold ${lightMode ? 'text-gray-900' : 'text-white'}`}>
                  {queuePaused ? 'Fila pausada (horário bloqueado)' : 'Nenhum Cliente em Andamento'}
                </h4>
                <p className="mt-1 mb-4 text-xs text-slate-500">
                  {queuePaused && queueClosed
                    ? 'Ninguém entra e o próximo não é chamado. A fila também está fechada.'
                    : queuePaused
                      ? 'Ninguém entra e o próximo não é chamado até você retomar.'
                      : queueClosed
                        ? 'Fila fechada — entradas encerradas. Você ainda pode chamar quem já está na espera.'
                        : 'Inicie o dia de atendimento chamando o primeiro cliente da lista.'}
                </p>
                {waiting.length > 0 && !queuePaused ? (
                  <AdminButton onClick={handleStartNext} disabled={working}>
                    <Play className="size-4" /> Chamar Primeiro Cliente
                  </AdminButton>
                ) : null}
              </div>
            )}
          </div>

          <div className="space-y-6 lg:col-span-2">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold uppercase tracking-wider text-slate-500">
                Próximos na Fila (Lista de Espera)
              </h3>
              <span className="text-xs font-semibold text-slate-500">{waiting.length} clientes aguardando</span>
            </div>
            {waiting.length === 0 ? (
              <AdminEmpty lightMode={lightMode} text="Nenhum cliente aguardando na fila." />
            ) : (
              <div className="space-y-3">
                {waiting.map((entry, index) => {
                  const estTime = entry.estimatedStart
                    ? new Date(entry.estimatedStart).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
                    : '--:--'
                  return (
                    <div
                      key={entry.id}
                      className={`flex flex-col gap-4 rounded-xl border p-4 shadow-sm sm:flex-row sm:items-center sm:justify-between ${
                        lightMode ? 'border-gray-100 bg-white' : 'border-slate-700/60 bg-slate-800'
                      }`}
                    >
                      <div className="flex items-center gap-4">
                        <div className="flex size-10 items-center justify-center rounded-lg bg-slate-100 font-bold text-slate-700 dark:bg-slate-700 dark:text-slate-300">
                          {index + 1}º
                        </div>
                        <div>
                          <h4 className={`font-bold ${lightMode ? 'text-gray-900' : 'text-white'}`}>{entryName(entry)}</h4>
                          <p className="mt-0.5 text-xs text-slate-500">
                            {entryService(entry)} • Duração: {entryDuration(entry)} min
                            {index === 0 ? ' · próximo (aguarde a chamada)' : ''}
                          </p>
                          <QueueWhatsAppStatusBadge
                            dispatch={latestDispatchForEntry(recentDispatches, entry.id)}
                            lightMode={lightMode}
                          />
                        </div>
                      </div>
                      <div className="flex items-center gap-4">
                        <div className="text-right">
                          <span className="block text-[10px] font-bold text-slate-500">Previsão</span>
                          <span className="text-sm font-extrabold text-indigo-600 dark:text-indigo-400">{estTime}</span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={index === 0 || queueClosed}
                            title={queueClosed ? 'Reordenar só com a fila aberta.' : 'Subir na fila'}
                            onClick={() => handleReorder(entry.id, index)}
                            className="rounded-lg border border-indigo-100 p-1.5 text-indigo-600 disabled:opacity-30 dark:border-indigo-900/40 dark:text-indigo-400"
                          >
                            <ArrowUp className="size-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={index === waiting.length - 1 || queueClosed}
                            title={queueClosed ? 'Reordenar só com a fila aberta.' : 'Descer na fila'}
                            onClick={() => handleReorder(entry.id, index + 2)}
                            className="rounded-lg border border-indigo-100 p-1.5 text-indigo-600 disabled:opacity-30 dark:border-indigo-900/40 dark:text-indigo-400"
                          >
                            <ArrowDown className="size-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleSkip(entry.id)}
                            className="rounded-lg px-2 py-1 text-xs font-bold text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/20"
                          >
                            Ausente
                          </button>
                        </div>
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {walkInOpen ? (
        <AdminModal title="Adicionar na Fila" onClose={() => setWalkInOpen(false)} lightMode={lightMode}>
          <div className="space-y-3">
            <div>
              <label className={labelClass(lightMode)}>Nome do cliente</label>
              <input value={walkInName} onChange={(e) => setWalkInName(e.target.value)} className={inputClass(lightMode)} />
            </div>
            <div>
              <label className={labelClass(lightMode)}>Serviços</label>
              <p className={`mb-2 text-[11px] ${lightMode ? 'text-slate-500' : 'text-slate-400'}`}>
                Pode marcar mais de um.
              </p>
              <div className="max-h-44 space-y-1 overflow-y-auto rounded-xl border border-slate-600 p-2">
                {services.map((s) => {
                  const checked = walkInServiceIds.includes(s.id)
                  return (
                    <label key={s.id} className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-sm">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          setWalkInServiceIds((current) =>
                            checked ? current.filter((id) => id !== s.id) : [...current, s.id],
                          )
                        }
                      />
                      <span className="min-w-0 flex-1">{s.name}</span>
                      <span className="shrink-0 text-xs opacity-70">{s.duration} min</span>
                    </label>
                  )
                })}
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setWalkInOpen(false)} className="text-sm text-slate-500">
                Cancelar
              </button>
              <AdminButton onClick={handleWalkIn} disabled={working}>
                {working ? 'Adicionando...' : 'Confirmar'}
              </AdminButton>
            </div>
          </div>
        </AdminModal>
      ) : null}

      {checkoutApt && salonId ? (
        <AdminCheckoutModal
          appointment={checkoutApt}
          salonId={salonId}
          lightMode={lightMode}
          onClose={() => {
            setCheckoutApt(null)
            setCheckoutAction(null)
          }}
          onSuccess={async () => {
            if (checkoutAction === 'completeAndNext' && session?.id) {
              if (session.paused) {
                setError('Pagamento registrado. A fila está pausada, então o próximo não foi chamado.')
              } else {
                try {
                  await startNextInQueue(session.id)
                } catch {
                  /* payment ok */
                }
              }
            }
            await loadSession(selectedProf)
          }}
        />
      ) : null}
      {confirmDialog}
    </div>
  )
}
