'use client'

import { Clock, Settings } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import AdminCheckoutModal from '../AdminCheckoutModal'
import QueuePermanentQrCard from '../QueuePermanentQrCard'
import AdminQueueBoard from '../queue/AdminQueueBoard'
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
  updateMyAttendanceMode,
  updateSalon,
} from '@/lib/admin/api'
import { isEffectiveQueueMode } from '@/lib/admin/attendance-mode'
import { getSessionUser } from '@/lib/auth'

/** Data civil da fila em America/Sao_Paulo. toISOString() vira o dia seguinte depois das 21h. */
function localToday() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date())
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
  if (event === 'QUEUE_JOINED') return 'entrou na fila'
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

export default function AdminQueueTab({
  salonId,
  lightMode = false,
  salonSlug,
  onNavigateTab,
  onOpenMyLink,
}: AdminTabProps) {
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
    openTime?: string | null
    closeTime?: string | null
    queueOpenTime?: string | null
    queueEntryCutoffTime?: string | null
    queueMaxWaiting?: number | null
    autoMsgQueueNextEnabled?: boolean
    autoMsgQueuePositionEnabled?: boolean
    autoMsgQueueCalledEnabled?: boolean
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
  const [walkInPhone, setWalkInPhone] = useState('')
  const [walkInServiceIds, setWalkInServiceIds] = useState<string[]>([])
  const [checkoutApt, setCheckoutApt] = useState<Appointment | null>(null)
  const [checkoutAction, setCheckoutAction] = useState<'complete' | 'completeAndNext' | null>(null)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [settingsSaving, setSettingsSaving] = useState(false)
  const [settingsOpenTime, setSettingsOpenTime] = useState('09:00')
  const [settingsCutoff, setSettingsCutoff] = useState('19:00')
  const [settingsMaxWaiting, setSettingsMaxWaiting] = useState('')
  const [attendanceFixing, setAttendanceFixing] = useState(false)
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
      setSettingsOpenTime(salonData.queueOpenTime || salonData.openTime || '09:00')
      setSettingsCutoff(salonData.queueEntryCutoffTime || salonData.closeTime || '19:00')
      setSettingsMaxWaiting(
        salonData.queueMaxWaiting != null && salonData.queueMaxWaiting > 0
          ? String(salonData.queueMaxWaiting)
          : '',
      )
      setProfessionals(team)
      setServices(svc.filter((s) => s.active))
      if (myProfile?.id) setMyProfessionalId(myProfile.id)
      const queuePros = team.filter((pro) => isEffectiveQueueMode(pro, salonData))
      const preferredId =
        (!isOwner && !isReceptionist && myProfile?.id && team.some((pro) => pro.id === myProfile.id)
          ? myProfile.id
          : null) ||
        (isOwner || isReceptionist ? queuePros[0]?.id || team[0]?.id || '' : '') ||
        queuePros[0]?.id ||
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
    const phoneDigits = walkInPhone.replace(/\D/g, '')
    if (phoneDigits && (phoneDigits.length < 10 || phoneDigits.length > 13)) {
      setError('Telefone inválido. Use DDD + número, ou deixe em branco.')
      return
    }
    setWorking(true)
    setError('')
    try {
      await addWalkInToQueue(session.id, {
        name: walkInName.trim(),
        ...(phoneDigits ? { phone: phoneDigits } : {}),
        serviceIds: walkInServiceIds,
        serviceId: walkInServiceIds[0],
      })
      setWalkInOpen(false)
      setWalkInName('')
      setWalkInPhone('')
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

  const isSelfSelected = Boolean(myProfessionalId && selectedProf === myProfessionalId)
  const anyProfessionalInQueue = professionals.some((pro) => isEffectiveQueueMode(pro, salon))
  const salonSupportsQueue = Boolean(salon.queueMode) || anyProfessionalInQueue
  const canManageQueueSettings = isOwner || isReceptionist

  function openQueueSettings() {
    setSettingsOpenTime(salon?.queueOpenTime || salon?.openTime || '09:00')
    setSettingsCutoff(salon?.queueEntryCutoffTime || salon?.closeTime || '19:00')
    setSettingsMaxWaiting(
      salon?.queueMaxWaiting != null && salon.queueMaxWaiting > 0 ? String(salon.queueMaxWaiting) : '',
    )
    setSettingsOpen(true)
  }

  return (
    <div>
      {error ? (
        <div className="mb-4">
          <AdminError message={error} />
        </div>
      ) : null}

      {!salonSupportsQueue ? (
        <div
          className={`rounded-2xl border p-8 text-center shadow-sm ${
            lightMode ? 'border-gray-100 bg-white' : 'border-slate-700 bg-slate-800'
          }`}
        >
          <Clock className="mx-auto mb-4 size-12 text-slate-400" />
          <h2 className={`mb-2 text-xl font-bold ${lightMode ? 'text-gray-900' : 'text-white'}`}>
            Fila dinâmica desligada no salão
          </h2>
          <p className={`mx-auto mb-6 max-w-md text-sm ${lightMode ? 'text-gray-500' : 'text-slate-400'}`}>
            O padrão do estabelecimento está em agenda e nenhum barbeiro escolheu fila no Meu Link. Ative a
            fila em Meu Salão (padrão) ou em Meu Link (só o seu atendimento).
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2">
            {isOwner ? (
              <AdminButton onClick={() => onNavigateTab?.('salao', { salonSubTab: 'expediente' })}>
                Ir para Configurações do Salão
              </AdminButton>
            ) : null}
            {onOpenMyLink ? (
              <AdminButton type="button" onClick={onOpenMyLink}>
                Abrir Meu Link
              </AdminButton>
            ) : null}
          </div>
        </div>
      ) : (
        <>
          <div
            className={`mb-5 rounded-2xl border p-4 shadow-sm ${
              lightMode ? 'border-slate-200 bg-white' : 'border-slate-700 bg-slate-900/60'
            }`}
          >
            <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:gap-4">
              <div className="min-w-0 flex-1">
                <label className="mb-2 block text-xs font-bold uppercase tracking-wider text-slate-500">
                  Selecionar profissional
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
              </div>
              {salon.queueAllowClientView !== false && publicUrl ? (
                <div className="flex shrink-0 flex-wrap items-center gap-2 sm:pb-0.5">
                  <AdminButton
                    type="button"
                    className="h-11 text-xs"
                    onClick={() => {
                      void navigator.clipboard.writeText(publicUrl)
                    }}
                  >
                    Copiar link da fila
                  </AdminButton>
                </div>
              ) : null}
            </div>
            {isOwner || isReceptionist ? (
              <p className={`mt-2 text-[11px] ${lightMode ? 'text-slate-500' : 'text-slate-400'}`}>
                Meu Link é individual: você pode operar a fila de quem está em fila dinâmica, mesmo se o seu
                próprio link estiver em agenda.
              </p>
            ) : null}
            {salon.queueAllowClientView !== false && publicUrl ? (
              <details className="mt-3">
                <summary
                  className={`cursor-pointer text-xs font-semibold ${
                    lightMode ? 'text-slate-600' : 'text-slate-400'
                  }`}
                >
                  QR Code permanente
                </summary>
                <div className="mt-3">
                  <QueuePermanentQrCard
                    url={publicUrl}
                    salonName={salon.name}
                    lightMode={lightMode}
                    description="Imprima uma vez — o mesmo QR vale ao fechar e reabrir a fila."
                  />
                </div>
              </details>
            ) : null}
          </div>

          {!selectedProf ? (
            <AdminEmpty
              lightMode={lightMode}
              text="Selecione um profissional da equipe acima para gerenciar a fila."
            />
          ) : !selectedInQueueMode ? (
            <div
              className={`flex flex-col items-center rounded-2xl border p-10 text-center shadow-sm ${
                lightMode ? 'border-gray-100 bg-white' : 'border-slate-700 bg-slate-800'
              }`}
            >
              <Clock className="mb-4 size-10 text-slate-400" />
              <h3 className={`mb-2 font-bold ${lightMode ? 'text-gray-900' : 'text-white'}`}>
                Este barbeiro está em agenda
              </h3>
              <p className={`mb-6 max-w-md text-sm ${lightMode ? 'text-gray-500' : 'text-slate-400'}`}>
                {isSelfSelected
                  ? salon.queueMode
                    ? 'O salão já está em fila dinâmica, mas o seu Meu Link está em “Somente Agendamento” e sobrescreve o padrão. Volte para “Padrão do salão” (ou Fila dinâmica) no Meu Link — isso não muda a configuração do salão.'
                    : 'Seu Meu Link está em agendamento. Para abrir a sua fila, escolha “Fila dinâmica” no Meu Link — isso não altera o padrão do salão nem o link dos outros.'
                  : salon.queueMode
                    ? 'O salão está em fila, mas este profissional escolheu agenda no Meu Link e sobrescreve o padrão. Escolha outro com “· fila” ou peça que ele volte ao padrão do salão.'
                    : 'O profissional selecionado está em agenda com horário. Escolha outro barbeiro com “· fila” ou peça que ele altere a modalidade no próprio Meu Link.'}
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2">
                {canManageQueueSettings ? (
                  <button
                    type="button"
                    onClick={openQueueSettings}
                    className={`inline-flex h-10 items-center gap-1.5 rounded-xl border px-3 text-sm font-semibold ${
                      lightMode
                        ? 'border-slate-300 text-slate-700 hover:bg-slate-50'
                        : 'border-slate-600 text-slate-200 hover:bg-slate-700/50'
                    }`}
                  >
                    <Settings className="size-4" />
                    Configurações
                  </button>
                ) : null}
                {isSelfSelected && salon.queueMode ? (
                  <AdminButton
                    type="button"
                    disabled={attendanceFixing}
                    onClick={() => {
                      void (async () => {
                        setAttendanceFixing(true)
                        setError('')
                        try {
                          await updateMyAttendanceMode('INHERIT')
                          setProfessionals((current) =>
                            current.map((pro) =>
                              pro.id === selectedProf ? { ...pro, attendanceMode: 'INHERIT' } : pro,
                            ),
                          )
                        } catch (err) {
                          setError(
                            err instanceof Error
                              ? err.message
                              : 'Não foi possível voltar ao padrão do salão.',
                          )
                        } finally {
                          setAttendanceFixing(false)
                        }
                      })()
                    }}
                  >
                    {attendanceFixing ? 'Aplicando…' : 'Seguir padrão do salão'}
                  </AdminButton>
                ) : null}
                {isSelfSelected && onOpenMyLink ? (
                  <AdminButton type="button" onClick={onOpenMyLink}>
                    Abrir Meu Link
                  </AdminButton>
                ) : null}
                {!isSelfSelected && anyProfessionalInQueue ? (
                  <p className={`w-full text-xs ${lightMode ? 'text-slate-500' : 'text-slate-400'}`}>
                    Use o seletor acima para trocar para um barbeiro em fila.
                  </p>
                ) : null}
              </div>
            </div>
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
              <div className="flex flex-wrap items-center justify-center gap-2">
                {canManageQueueSettings ? (
                  <button
                    type="button"
                    onClick={openQueueSettings}
                    className={`inline-flex h-10 items-center gap-1.5 rounded-xl border px-3 text-sm font-semibold ${
                      lightMode
                        ? 'border-slate-300 text-slate-700 hover:bg-slate-50'
                        : 'border-slate-600 text-slate-200 hover:bg-slate-700/50'
                    }`}
                  >
                    <Settings className="size-4" />
                    Configurações
                  </button>
                ) : null}
                <AdminButton onClick={() => loadSession(selectedProf)} disabled={working}>
                  Abrir Fila de Hoje
                </AdminButton>
              </div>
            </div>
          ) : (
            <AdminQueueBoard
              lightMode={lightMode}
              session={session}
              waiting={waiting}
              activeEntry={activeEntry}
              queuePaused={queuePaused}
              queueClosed={queueClosed}
              working={working}
              professionalName={selectedProfessional?.user?.name}
              openTime={salon.queueOpenTime || salon.openTime}
              entryCutoffTime={salon.queueEntryCutoffTime}
              maxWaiting={salon.queueMaxWaiting}
              onAddClient={() => setWalkInOpen(true)}
              onPause={() => void handlePause()}
              onResume={() => void runQueueControl('resume')}
              onCloseQueue={() => void handleCloseQueue()}
              onReopenQueue={() => void runQueueControl('reopen')}
              onCallNext={() => void handleStartNext()}
              onFinishActive={() => activeEntry && openCheckout(activeEntry, 'complete')}
              onSkip={(entryId) => void handleSkip(entryId)}
              onReorder={(entryId, pos) => void handleReorder(entryId, pos)}
              onOpenSettings={canManageQueueSettings ? openQueueSettings : undefined}
              whatsappBadge={(entryId) => (
                <QueueWhatsAppStatusBadge
                  dispatch={latestDispatchForEntry(recentDispatches, entryId)}
                  lightMode={lightMode}
                />
              )}
              entryName={entryName}
              entryService={entryService}
              entryDuration={entryDuration}
            />
          )}
        </>
      )}

      {settingsOpen ? (
        <AdminModal
          title="Configurações da fila dinâmica"
          onClose={() => setSettingsOpen(false)}
          lightMode={lightMode}
        >
          <div className="space-y-4">
            <p className={`text-xs leading-relaxed ${lightMode ? 'text-slate-500' : 'text-slate-400'}`}>
              A abertura define a partir de quando dá para entrar. O horário limite só bloqueia novas
              entradas — a fila não fecha sozinha; quem já está continua até o barbeiro fechar. O limite
              conta só quem está com número na espera (não quem já está cortando).
            </p>
            <div>
              <label className={labelClass(lightMode)}>Horário de abertura</label>
              <input
                type="time"
                value={settingsOpenTime}
                onChange={(e) => setSettingsOpenTime(e.target.value)}
                className={inputClass(lightMode)}
              />
              <p className={`mt-1 text-[11px] ${lightMode ? 'text-slate-500' : 'text-slate-400'}`}>
                Ex.: 09:00 — a partir desse horário a fila aceita entradas.
              </p>
            </div>
            <div>
              <label className={labelClass(lightMode)}>Horário limite para entrar</label>
              <input
                type="time"
                value={settingsCutoff}
                onChange={(e) => setSettingsCutoff(e.target.value)}
                className={inputClass(lightMode)}
              />
              <p className={`mt-1 text-[11px] ${lightMode ? 'text-slate-500' : 'text-slate-400'}`}>
                Ex.: 19:00 — depois disso ninguém entra; a sessão só fecha quando você clicar em Fechar.
              </p>
            </div>
            <div>
              <label className={labelClass(lightMode)}>Limite de clientes na espera</label>
              <input
                type="number"
                min={1}
                max={200}
                placeholder="Ilimitado"
                value={settingsMaxWaiting}
                onChange={(e) => setSettingsMaxWaiting(e.target.value)}
                className={inputClass(lightMode)}
              />
              <p className={`mt-1 text-[11px] ${lightMode ? 'text-slate-500' : 'text-slate-400'}`}>
                Ex.: 9 — no máximo 9 com número na fila. Deixe vazio para ilimitado.
              </p>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setSettingsOpen(false)} className="text-sm text-slate-500">
                Cancelar
              </button>
              <AdminButton
                disabled={settingsSaving || !salonId}
                onClick={() => {
                  void (async () => {
                    if (!salonId) return
                    setSettingsSaving(true)
                    setError('')
                    try {
                      const maxRaw = settingsMaxWaiting.trim()
                      const maxVal = maxRaw === '' ? null : Math.min(200, Math.max(1, Number(maxRaw) || 0))
                      const updated = await updateSalon(salonId, {
                        queueOpenTime: settingsOpenTime || null,
                        queueEntryCutoffTime: settingsCutoff || null,
                        queueMaxWaiting: maxVal && maxVal > 0 ? maxVal : null,
                      })
                      setSalon((current) => (current ? { ...current, ...updated } : updated))
                      setSettingsOpen(false)
                    } catch (err) {
                      setError(err instanceof Error ? err.message : 'Não foi possível salvar.')
                    } finally {
                      setSettingsSaving(false)
                    }
                  })()
                }}
              >
                {settingsSaving ? 'Salvando...' : 'Salvar'}
              </AdminButton>
            </div>
          </div>
        </AdminModal>
      ) : null}

      {walkInOpen ? (
        <AdminModal
          title="Adicionar na Fila"
          onClose={() => {
            setWalkInOpen(false)
            setWalkInPhone('')
          }}
          lightMode={lightMode}
        >
          <div className="space-y-3">
            <div>
              <label className={labelClass(lightMode)}>Nome do cliente</label>
              <input
                value={walkInName}
                onChange={(e) => setWalkInName(e.target.value)}
                className={inputClass(lightMode)}
                autoComplete="name"
              />
            </div>
            <div>
              <label className={labelClass(lightMode)}>WhatsApp (opcional)</label>
              <input
                type="tel"
                value={walkInPhone}
                onChange={(e) => setWalkInPhone(e.target.value)}
                placeholder="(71) 99999-9999"
                className={inputClass(lightMode)}
                autoComplete="tel"
              />
              <p className={`mt-1 text-[11px] ${lightMode ? 'text-slate-500' : 'text-slate-400'}`}>
                Sem número: entra na fila normalmente. Com número: recebe avisos (entrou na fila, posição, próximo,
                chamado).
              </p>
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
              <button
                type="button"
                onClick={() => {
                  setWalkInOpen(false)
                  setWalkInPhone('')
                }}
                className="text-sm text-slate-500"
              >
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
