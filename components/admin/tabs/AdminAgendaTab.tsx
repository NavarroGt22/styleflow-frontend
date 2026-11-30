'use client'

import { CheckCircle2, Clock, Lock, Plus, Scissors, User, UserPlus } from 'lucide-react'
import { FormEvent, useEffect, useMemo, useRef, useState } from 'react'
import AdminCheckoutModal from '../AdminCheckoutModal'
import QueuePermanentQrCard from '../QueuePermanentQrCard'
import { AdminButton, AdminEmpty, AdminError, AdminLoading, AdminModal, inputClass, labelClass } from '../ui/AdminUi'
import { useConfirm } from '../ui/useConfirm'
import type { AdminTabProps, Appointment, Professional, SalonSettings, Service } from '@/lib/admin/types'
import {
  blockAppointment,
  collectRemainingAppointment,
  createWalkInAppointment,
  fetchAppointments,
  fetchProfessionals,
  fetchSalon,
  fetchServices,
  updateAppointmentStatus,
} from '@/lib/admin/api'
import { resolveClientLink } from '@/lib/admin/platform-urls'
import { getAdminSessionUser } from '@/lib/support/client'

type WalkInPayment = 'PIX' | 'CREDIT_CARD' | 'DEBIT_CARD' | 'CASH'

type CollectModalState = {
  apt: Appointment
  afterStatus?: 'CONFIRMED'
}

function formatPhone(phone?: string) {
  if (!phone) return ''
  const digits = phone.replace(/\D/g, '')
  if (digits.length === 11) return `(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7)}`
  if (digits.length === 10) return `(${digits.slice(0, 2)}) ${digits.slice(2, 6)}-${digits.slice(6)}`
  return phone
}

function money(value?: number | null) {
  if (value == null || !Number.isFinite(Number(value))) return ''
  return `R$ ${Number(value).toFixed(2).replace('.', ',')}`
}

function moneyFromCents(cents?: number | null) {
  if (cents == null || !Number.isFinite(Number(cents))) return 'R$ 0,00'
  return money(Number(cents) / 100)
}

function appointmentServicePrice(apt: Appointment) {
  return apt.quotedPrice ?? apt.service?.price ?? null
}

function paymentBalanceCents(apt: Appointment) {
  return Math.max(0, apt.paymentBalanceCents ?? 0)
}

function paymentMethodLabel(apt: Appointment): string | null {
  const fromFr = apt.financialRecord?.paymentMethod
  const mode = apt.paymentMode
  const raw = fromFr || mode
  if (!raw || raw === 'STORE' || raw === 'NONE' || raw === 'CASH') return raw === 'CASH' ? 'Dinheiro' : null
  if (raw === 'PIX') return 'PIX'
  if (raw === 'CARD' || raw === 'CREDIT_CARD') return 'Cartão'
  if (raw === 'DEBIT_CARD') return 'Débito'
  return String(raw)
}

/** Quitado por completo (PARTIAL ≠ pago total). */
function isFullyPaid(apt: Appointment) {
  if (apt.coveredBySubscription || apt.paymentSituation === 'COVERED') return true
  if (apt.paymentSituation === 'PAID') return true
  if (apt.paymentSituation === 'PARTIAL') return false
  if ((apt.paymentBalanceCents ?? 0) > 0) return false
  return Boolean(apt.paidAt) || apt.paymentStatus === 'PAID'
}

/** Já houve recebimento (inclui PARTIAL) — fluxo de presença. */
function hasReceivedPayment(apt: Appointment) {
  if (apt.paymentSituation === 'PARTIAL') return true
  if ((apt.paymentReceivedCents ?? 0) > 0) return true
  return isFullyPaid(apt)
}

function paymentSituationLabel(situation?: string | null) {
  switch (situation) {
    case 'PARTIAL':
      return 'Parcial'
    case 'PAID':
      return 'Pago'
    case 'AWAITING':
      return 'Aguardando'
    case 'EXPIRED':
      return 'Expirado'
    case 'COVERED':
      return 'Assinatura'
    case 'UNPAID':
      return 'Não pago'
    default:
      return null
  }
}

function StatusBadge({ apt }: { apt: Appointment }) {
  const status = apt.status
  if (apt.coveredBySubscription && status === 'COMPLETED') {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-1 text-xs font-bold text-emerald-400">
        <CheckCircle2 className="size-3" /> Concluído · assinatura
      </span>
    )
  }
  if (apt.coveredBySubscription && (status === 'PENDING' || status === 'CONFIRMED')) {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-1 text-xs font-bold text-emerald-400">
        <CheckCircle2 className="size-3" /> Pago por assinatura
      </span>
    )
  }
  if (status === 'COMPLETED') {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-xs font-medium text-emerald-400">
        <CheckCircle2 className="size-3" /> Concluído
      </span>
    )
  }
  // PARTIAL ≠ “Cliente pagou”: presença fica Pendente/Confirmado; situação vai no badge de pagamento
  if (isFullyPaid(apt) && (status === 'PENDING' || status === 'CONFIRMED')) {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-1 text-xs font-bold text-emerald-400">
        <CheckCircle2 className="size-3" /> Cliente pagou
      </span>
    )
  }
  if (status === 'PENDING') {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-500/30 bg-amber-500/10 px-2.5 py-1 text-xs font-medium text-amber-400">
        <Clock className="size-3" /> Pendente
      </span>
    )
  }
  if (status === 'CONFIRMED') {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-blue-500/30 bg-blue-500/10 px-2.5 py-1 text-xs font-medium text-blue-400">
        <CheckCircle2 className="size-3" /> Confirmado
      </span>
    )
  }
  if (status === 'BLOCKED') {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-500/30 bg-slate-500/10 px-2.5 py-1 text-xs font-medium text-slate-300">
        <Lock className="size-3" /> Bloqueado
      </span>
    )
  }
  return null
}

function PaymentSituationBadge({ apt }: { apt: Appointment }) {
  const situation = apt.paymentSituation
  if (!situation || situation === 'COVERED') return null
  if (apt.coveredBySubscription) return null
  const label = paymentSituationLabel(situation)
  if (!label) return null

  if (situation === 'PARTIAL') {
    return (
      <span className="inline-flex items-center rounded-full border border-amber-500/40 bg-amber-500/15 px-2.5 py-1 text-xs font-bold text-amber-300">
        Pagamento parcial
      </span>
    )
  }
  if (situation === 'PAID') {
    // PENDING/CONFIRMED já usam “Cliente pagou” no StatusBadge
    if (apt.status === 'PENDING' || apt.status === 'CONFIRMED') return null
    return (
      <span className="inline-flex items-center rounded-full border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-1 text-xs font-bold text-emerald-300">
        Pago
      </span>
    )
  }
  if (situation === 'AWAITING') {
    return (
      <span className="inline-flex items-center rounded-full border border-sky-500/40 bg-sky-500/15 px-2.5 py-1 text-xs font-bold text-sky-300">
        Aguardando
      </span>
    )
  }
  if (situation === 'EXPIRED') {
    return (
      <span className="inline-flex items-center rounded-full border border-red-500/40 bg-red-500/15 px-2.5 py-1 text-xs font-bold text-red-300">
        Expirado
      </span>
    )
  }
  if (situation === 'UNPAID') {
    return (
      <span className="inline-flex items-center rounded-full border border-slate-500/40 bg-slate-500/15 px-2.5 py-1 text-xs font-medium text-slate-300">
        Não pago
      </span>
    )
  }
  return null
}

function PaymentMethodBadge({ apt }: { apt: Appointment }) {
  const label = paymentMethodLabel(apt)
  if (!label || !hasReceivedPayment(apt)) return null
  return (
    <span className="inline-flex items-center rounded-full border border-indigo-500/40 bg-indigo-500/15 px-2.5 py-1 text-xs font-bold text-indigo-300">
      {label}
    </span>
  )
}

function PaymentBalanceSummary({ apt, muted }: { apt: Appointment; muted: string }) {
  if (apt.status === 'BLOCKED') return null
  if (
    apt.paymentTotalCents == null &&
    apt.paymentReceivedCents == null &&
    apt.paymentBalanceCents == null
  ) {
    return null
  }
  return (
    <p className={`text-xs ${muted}`}>
      Total {moneyFromCents(apt.paymentTotalCents)} · Recebido {moneyFromCents(apt.paymentReceivedCents)} ·
      Saldo{' '}
      <span className={paymentBalanceCents(apt) > 0 ? 'font-semibold text-amber-400' : 'font-semibold text-emerald-400'}>
        {moneyFromCents(apt.paymentBalanceCents)}
      </span>
    </p>
  )
}

function CollectRemainingButton({
  apt,
  submitting,
  onCollect,
}: {
  apt: Appointment
  submitting: boolean
  onCollect: () => void
}) {
  const balance = paymentBalanceCents(apt)
  if (apt.status === 'BLOCKED' || apt.status === 'COMPLETED') return null
  if (apt.status !== 'PENDING' && apt.status !== 'CONFIRMED') return null
  if (balance <= 0 && apt.paymentSituation !== 'PARTIAL') return null

  return (
    <button
      type="button"
      disabled={balance <= 0 || submitting}
      onClick={onCollect}
      className="min-h-11 w-full rounded-xl border border-amber-500/40 px-3 py-2.5 text-sm font-bold text-amber-400 transition hover:bg-amber-500/10 disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-0 sm:w-auto sm:rounded-lg sm:py-1.5 sm:text-xs"
    >
      {submitting ? 'Recebendo...' : `Receber restante — ${moneyFromCents(balance)}`}
    </button>
  )
}

function AppointmentActions({
  apt,
  collecting,
  onConfirm,
  onCancel,
  onCheckout,
  onUnblock,
  onNoShow,
  onCollectRemaining,
}: {
  apt: Appointment
  collecting: boolean
  onConfirm: () => void
  onCancel: () => void
  onCheckout: () => void
  onUnblock: () => void
  onNoShow: () => void
  onCollectRemaining: () => void
}) {
  const requestCancel = onCancel
  const paid = hasReceivedPayment(apt)

  // Pago (total ou parcial): permanece na agenda; barbeiro marca presença ou falta
  if (paid && (apt.status === 'PENDING' || apt.status === 'CONFIRMED')) {
    return (
      <div className="flex flex-wrap gap-2">
        {apt.status === 'PENDING' ? (
          <button
            type="button"
            onClick={onConfirm}
            className="min-h-11 flex-1 rounded-xl border border-blue-500/40 px-3 py-2.5 text-sm font-bold text-blue-400 transition hover:bg-blue-500/10 sm:min-h-0 sm:flex-none sm:rounded-lg sm:py-1.5 sm:text-xs"
          >
            Cliente veio
          </button>
        ) : (
          <button
            type="button"
            onClick={onCheckout}
            className="min-h-11 flex-1 rounded-xl bg-emerald-500 px-3 py-2.5 text-sm font-bold text-white shadow-sm transition hover:bg-emerald-600 sm:min-h-0 sm:flex-none sm:rounded-lg sm:py-1.5 sm:text-xs"
          >
            Finalizar
          </button>
        )}
        <button
          type="button"
          onClick={onNoShow}
          className="min-h-11 flex-1 rounded-xl border border-red-500/40 px-3 py-2.5 text-sm font-bold text-red-400 transition hover:bg-red-500/10 sm:min-h-0 sm:flex-none sm:rounded-lg sm:py-1.5 sm:text-xs"
        >
          Cliente não veio
        </button>
        <CollectRemainingButton apt={apt} submitting={collecting} onCollect={onCollectRemaining} />
      </div>
    )
  }

  return (
    <div className="flex flex-wrap gap-2">
      {apt.status === 'PENDING' && (
        <>
          <button
            type="button"
            onClick={onConfirm}
            className="min-h-11 flex-1 rounded-xl border border-blue-500/40 px-3 py-2.5 text-sm font-bold text-blue-400 transition hover:bg-blue-500/10 sm:min-h-0 sm:flex-none sm:rounded-lg sm:py-1.5 sm:text-xs"
          >
            Confirmar
          </button>
          <button
            type="button"
            onClick={requestCancel}
            className="min-h-11 flex-1 rounded-xl border border-red-500/40 px-3 py-2.5 text-sm font-bold text-red-400 transition hover:bg-red-500/10 sm:min-h-0 sm:flex-none sm:rounded-lg sm:py-1.5 sm:text-xs"
          >
            Cancelar
          </button>
        </>
      )}
      {apt.status === 'CONFIRMED' && (
        <>
          {(
            <button
              type="button"
              onClick={onCheckout}
              className="min-h-11 flex-1 rounded-xl bg-emerald-500 px-3 py-2.5 text-sm font-bold text-white shadow-sm transition hover:bg-emerald-600 sm:min-h-0 sm:flex-none sm:rounded-lg sm:py-1.5 sm:text-xs"
            >
              Finalizar & Cobrar
            </button>
          )}
          <button
            type="button"
            onClick={requestCancel}
            className="min-h-11 flex-1 rounded-xl border border-red-500/40 px-3 py-2.5 text-sm font-bold text-red-400 transition hover:bg-red-500/10 sm:min-h-0 sm:flex-none sm:rounded-lg sm:py-1.5 sm:text-xs"
          >
            Cancelar
          </button>
        </>
      )}
      {apt.status === 'BLOCKED' && (
        <button
          type="button"
          onClick={onUnblock}
          className="min-h-11 w-full rounded-xl border border-slate-500/40 px-3 py-2.5 text-sm font-bold text-slate-300 transition hover:bg-slate-700/40 sm:min-h-0 sm:w-auto sm:rounded-lg sm:py-1.5 sm:text-xs"
        >
          Desbloquear
        </button>
      )}
      <CollectRemainingButton apt={apt} submitting={collecting} onCollect={onCollectRemaining} />
    </div>
  )
}

export default function AdminAgendaTab({ salonId, lightMode = false }: AdminTabProps) {
  const [items, setItems] = useState<Appointment[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  const [filter, setFilter] = useState<'PENDING' | 'COMPLETED'>('PENDING')
  const [checkoutApt, setCheckoutApt] = useState<Appointment | null>(null)
  const [salon, setSalon] = useState<SalonSettings | null>(null)
  const [collectModal, setCollectModal] = useState<CollectModalState | null>(null)
  const [collectMethod, setCollectMethod] = useState<WalkInPayment>('CASH')
  const [collectSubmitting, setCollectSubmitting] = useState(false)
  const collectIdempotencyRef = useRef<string | null>(null)
  const { confirm, confirmDialog } = useConfirm(lightMode)
  const sessionUser = getAdminSessionUser()
  /** Dono/admin/atendimento: visão do salão (escolhe barbeiro no avulso / bloqueio). */
  const isSalonOperator =
    sessionUser?.role === 'OWNER' ||
    sessionUser?.role === 'SUPER_ADMIN' ||
    sessionUser?.role === 'RECEPTIONIST'
  const isOwner = isSalonOperator

  const bookingUrl = useMemo(() => {
    const slug = salon?.slug
    if (!slug) return ''
    return resolveClientLink(slug, salon?.tenant?.clientDomain)
  }, [salon?.slug, salon?.tenant?.clientDomain])

  useEffect(() => {
    if (!salonId) return
    let cancelled = false
    fetchSalon(salonId)
      .then((data) => {
        if (!cancelled) setSalon(data)
      })
      .catch(() => {
        /* QR opcional — agenda continua sem o card */
      })
    return () => {
      cancelled = true
    }
  }, [salonId])

  function openCollectModal(apt: Appointment, afterStatus?: 'CONFIRMED') {
    collectIdempotencyRef.current = `collect:${apt.id}:${Date.now()}`
    setCollectMethod('CASH')
    setCollectModal({ apt, afterStatus })
    setError('')
  }

  function closeCollectModal() {
    if (collectSubmitting) return
    setCollectModal(null)
    collectIdempotencyRef.current = null
  }

  async function requestCancel(apt: Appointment) {
    const ok = await confirm({
      message:
        apt.status === 'CONFIRMED'
          ? 'Tem certeza que gostaria de cancelar essa confirmação / finalizar a cobrança?'
          : `Cancelar o agendamento de ${apt.customer?.user?.name || 'cliente'}? O horário ficará vago.`,
      confirmLabel: 'Sim, cancelar',
      cancelLabel: 'Voltar',
    })
    // Cancelar: só status — sem refund / collect
    if (ok) handleStatus(apt.id, 'CANCELED_BY_SALON')
  }

  async function requestNoShow(apt: Appointment) {
    const ok = await confirm({
      message: `Confirma que ${apt.customer?.user?.name || 'o cliente'} não veio? O horário vai para cancelados (falta).`,
      confirmLabel: 'Cliente não veio',
      cancelLabel: 'Voltar',
      danger: true,
    })
    // Não veio: só status — sem refund
    if (ok) handleStatus(apt.id, 'NO_SHOW')
  }

  async function requestConfirmPresence(apt: Appointment) {
    const balance = paymentBalanceCents(apt)
    if (balance > 0) {
      const paidRemaining = await confirm({
        title: 'Cliente veio',
        message: `Pagou os ${moneyFromCents(balance)} restantes?`,
        confirmLabel: 'Sim, pagou',
        cancelLabel: 'Não',
        danger: false,
      })
      if (paidRemaining) {
        openCollectModal(apt, 'CONFIRMED')
        return
      }
    }
    await handleStatus(apt.id, 'CONFIRMED')
  }

  async function requestUnblock(apt: Appointment) {
    const ok = await confirm({
      message: 'Desbloquear este horário? Ele volta a ficar disponível para agendamento.',
      confirmLabel: 'Sim, desbloquear',
      danger: false,
    })
    if (ok) handleStatus(apt.id, 'CANCELED_BY_SALON')
  }

  async function handleCollectSubmit(event: FormEvent) {
    event.preventDefault()
    if (!collectModal || collectSubmitting) return
    const { apt, afterStatus } = collectModal
    const balance = paymentBalanceCents(apt)
    if (balance <= 0) {
      setError('Não há saldo a receber neste horário.')
      return
    }

    if (!collectIdempotencyRef.current) {
      collectIdempotencyRef.current = `collect:${apt.id}:${Date.now()}`
    }
    const idempotencyKey = collectIdempotencyRef.current

    setCollectSubmitting(true)
    setError('')
    try {
      const result = await collectRemainingAppointment(apt.id, {
        method: collectMethod,
        idempotencyKey,
      })
      setItems((current) =>
        current.map((row) =>
          row.id === apt.id
            ? {
                ...row,
                paymentReceivedCents: result.amountPaidCents,
                paymentBalanceCents: result.balanceCents,
                paymentSituation: result.balanceCents <= 0 ? 'PAID' : 'PARTIAL',
                paymentStatus: result.paymentStatus,
                paidAt: result.balanceCents <= 0 ? row.paidAt || new Date().toISOString() : row.paidAt,
              }
            : row,
        ),
      )
      setCollectModal(null)
      collectIdempotencyRef.current = null
      setSuccess(
        result.balanceCents <= 0
          ? 'Restante recebido — horário quitado.'
          : `Recebido. Saldo restante: ${moneyFromCents(result.balanceCents)}.`,
      )
      if (afterStatus === 'CONFIRMED') {
        await handleStatus(apt.id, 'CONFIRMED')
      }
      await load({ silent: true })
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao receber restante.')
    } finally {
      setCollectSubmitting(false)
    }
  }
  const [blockOpen, setBlockOpen] = useState(false)
  const [professionals, setProfessionals] = useState<Professional[]>([])
  const [blocking, setBlocking] = useState(false)
  const [blockForm, setBlockForm] = useState({
    professionalId: '',
    date: '',
    startTime: '',
    endTime: '',
  })

  const [walkInOpen, setWalkInOpen] = useState(false)
  const [walkInSaving, setWalkInSaving] = useState(false)
  const [services, setServices] = useState<Service[]>([])
  const [walkInForm, setWalkInForm] = useState<{
    name: string
    serviceIds: string[]
    paymentMethod: WalkInPayment
    professionalId: string
  }>({
    name: '',
    serviceIds: [],
    paymentMethod: 'CASH',
    professionalId: '',
  })

  const localToday = useMemo(() => {
    const d = new Date()
    const y = d.getFullYear()
    const m = String(d.getMonth() + 1).padStart(2, '0')
    const day = String(d.getDate()).padStart(2, '0')
    return `${y}-${m}-${day}`
  }, [])

  async function openBlockModal() {
    setError('')
    setSuccess('')
    setBlockOpen(true)
    try {
      if (!salonId) return
      const list = professionals.length ? professionals : await fetchProfessionals(salonId)
      if (!professionals.length) setProfessionals(list)
      setBlockForm((prev) => ({
        ...prev,
        professionalId: prev.professionalId || list[0]?.id || '',
        date: prev.date || localToday,
      }))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao carregar profissionais.')
    }
  }

  async function openWalkInModal() {
    setError('')
    setSuccess('')
    setWalkInOpen(true)
    if (!salonId) return
    try {
      const [svcList, profList] = await Promise.all([
        services.length ? Promise.resolve(services) : fetchServices(salonId),
        isOwner
          ? professionals.length
            ? Promise.resolve(professionals)
            : fetchProfessionals(salonId)
          : Promise.resolve(professionals),
      ])
      const activeServices = svcList.filter((s) => s.active)
      if (!services.length) setServices(svcList)
      if (isOwner && !professionals.length) setProfessionals(profList)
      setWalkInForm((prev) => ({
        ...prev,
        name: '',
        serviceIds: prev.serviceIds.length
          ? prev.serviceIds
          : activeServices[0]?.id
            ? [activeServices[0].id]
            : [],
        paymentMethod: 'CASH',
        professionalId: isOwner ? prev.professionalId || profList[0]?.id || '' : '',
      }))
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
    if (isOwner && !walkInForm.professionalId) {
      setError('Selecione o profissional que atendeu.')
      return
    }

    setWalkInSaving(true)
    setError('')
    setSuccess('')
    try {
      await createWalkInAppointment({
        salonId,
        serviceIds: walkInForm.serviceIds,
        serviceId: walkInForm.serviceIds[0],
        name,
        paymentMethod: walkInForm.paymentMethod,
        ...(isOwner ? { professionalId: walkInForm.professionalId } : {}),
      })
      setWalkInOpen(false)
      setWalkInForm({
        name: '',
        serviceIds: [],
        paymentMethod: 'CASH',
        professionalId: isOwner ? professionals[0]?.id || '' : '',
      })
      setFilter('COMPLETED')
      setSuccess('Cliente avulso registrado.')
      await load({ silent: true })
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao registrar cliente avulso.')
    } finally {
      setWalkInSaving(false)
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
      setBlockForm({ professionalId: professionals[0]?.id || '', date: '', startTime: '', endTime: '' })
      await load({ silent: true })
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao bloquear horário.')
    } finally {
      setBlocking(false)
    }
  }

  async function load(opts?: { silent?: boolean }) {
    if (!salonId) {
      setLoading(false)
      setError('Salão não identificado. Faça login novamente.')
      return
    }
    if (!opts?.silent) {
      setLoading(true)
    }
    setError('')
    try {
      const data = await fetchAppointments(salonId)
      setItems(data.sort((a, b) => new Date(a.startTime).getTime() - new Date(b.startTime).getTime()))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao carregar agenda.')
    } finally {
      if (!opts?.silent) {
        setLoading(false)
      }
    }
  }

  useEffect(() => {
    load()
  }, [salonId])

  const filtered = useMemo(
    () =>
      items.filter((apt) =>
        filter === 'PENDING'
          ? apt.status === 'PENDING' || apt.status === 'CONFIRMED' || apt.status === 'BLOCKED'
          : apt.status === 'COMPLETED',
      ),
    [items, filter],
  )

  const pendingCount = items.filter((a) => a.status === 'PENDING' || a.status === 'CONFIRMED').length

  async function handleStatus(id: string, status: string) {
    const previous = items
    // Atualiza a lista na hora — sem “recarregar” a tela inteira
    setItems((current) => {
      if (status.startsWith('CANCELED')) {
        return current.filter((apt) => apt.id !== id)
      }
      return current.map((apt) => (apt.id === id ? { ...apt, status } : apt))
    })
    setError('')
    try {
      await updateAppointmentStatus(id, status)
    } catch (err) {
      setItems(previous)
      setError(err instanceof Error ? err.message : 'Erro ao atualizar agendamento.')
    }
  }

  function handleCheckoutSuccess(appointmentId: string) {
    setItems((current) =>
      current.map((apt) => (apt.id === appointmentId ? { ...apt, status: 'COMPLETED' } : apt)),
    )
    setCheckoutApt(null)
    void load({ silent: true })
  }

  const cardBg = lightMode ? 'border-slate-200 bg-white' : 'border-slate-700 bg-[#1d2a3e]'
  const muted = lightMode ? 'text-slate-500' : 'text-slate-400'
  const title = lightMode ? 'text-slate-900' : 'text-white'

  return (
    <div className="animate-in slide-in-from-bottom-4 duration-500">
      <div className="mb-5 mt-2 flex flex-col gap-4 sm:mb-8 sm:mt-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className={`text-2xl font-bold tracking-tight sm:text-3xl ${title}`}>Agenda do Dia</h1>
          <p className={`mt-1 text-sm ${muted}`}>
            Acompanhe quem agendou horário com o seu salão.
            {pendingCount > 0 ? ` (${pendingCount} pendente${pendingCount > 1 ? 's' : ''})` : ''}
          </p>
        </div>

        <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:items-center sm:gap-3">
          <button
            type="button"
            onClick={openBlockModal}
            className="inline-flex min-h-11 w-full items-center justify-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-bold text-white shadow-md hover:bg-indigo-500 sm:min-h-0 sm:w-auto sm:py-2"
          >
            <Plus className="size-4" /> Bloquear Horário
          </button>
          {(
            <button
              type="button"
              onClick={() => void openWalkInModal()}
              className={`inline-flex min-h-11 w-full items-center justify-center gap-1.5 rounded-xl border px-4 py-2.5 text-sm font-bold shadow-sm sm:min-h-0 sm:w-auto sm:py-2 ${
                lightMode
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                  : 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20'
              }`}
            >
              <UserPlus className="size-4" /> Cliente avulso
            </button>
          )}
          <div
            className={`grid grid-cols-2 gap-1 rounded-xl border p-1.5 ${
              lightMode ? 'border-gray-200 bg-gray-100' : 'border-slate-700 bg-slate-800'
            }`}
          >
            <button
              type="button"
              onClick={() => setFilter('PENDING')}
              className={`min-h-10 rounded-lg px-3 py-2 text-sm font-bold transition-all ${
                filter === 'PENDING'
                  ? lightMode
                    ? 'bg-white text-indigo-600 shadow-sm'
                    : 'bg-slate-700 text-blue-400 shadow-sm'
                  : lightMode
                    ? 'text-gray-500'
                    : 'text-slate-400'
              }`}
            >
              Pendentes
            </button>
            <button
              type="button"
              onClick={() => setFilter('COMPLETED')}
              className={`min-h-10 rounded-lg px-3 py-2 text-sm font-bold transition-all ${
                filter === 'COMPLETED'
                  ? lightMode
                    ? 'bg-white text-emerald-600 shadow-sm'
                    : 'bg-slate-700 text-emerald-400 shadow-sm'
                  : lightMode
                    ? 'text-gray-500'
                    : 'text-slate-400'
              }`}
            >
              Concluídos
            </button>
          </div>
        </div>
      </div>

      {bookingUrl ? (
        <div className="mb-6">
          <QueuePermanentQrCard
            url={bookingUrl}
            salonName={salon?.name}
            lightMode={lightMode}
            variant="booking"
          />
        </div>
      ) : null}

      {error ? (
        <div className="mb-4">
          <AdminError message={error} />
        </div>
      ) : null}
      {success ? (
        <p className="mb-4 text-sm font-semibold text-emerald-500">{success}</p>
      ) : null}

      {loading ? (
        <AdminLoading lightMode={lightMode} />
      ) : filtered.length === 0 ? (
        <AdminEmpty
          lightMode={lightMode}
          text={filter === 'PENDING' ? 'Ainda não há agendamentos pendentes.' : 'Nenhum agendamento concluído.'}
        />
      ) : (
        <>
          {/* Mobile: cards */}
          <div className="space-y-3 md:hidden">
            {filtered.map((apt) => {
              const dateLabel = new Date(apt.startTime).toLocaleDateString('pt-BR', {
                day: '2-digit',
                month: '2-digit',
              })
              const timeLabel = new Date(apt.startTime).toLocaleTimeString('pt-BR', {
                hour: '2-digit',
                minute: '2-digit',
              })

              return (
                <article key={apt.id} className={`rounded-2xl border p-4 ${cardBg}`}>
                  <div className="mb-3 flex items-start justify-between gap-3">
                    <div>
                      <p className="text-lg font-black text-[var(--brand,#d5a85c)]">{timeLabel}</p>
                      <p className={`text-xs font-medium ${muted}`}>{dateLabel}</p>
                    </div>
                    <div className="flex flex-col items-end gap-1">
                      <StatusBadge apt={apt} />
                      <PaymentSituationBadge apt={apt} />
                      <PaymentMethodBadge apt={apt} />
                    </div>
                  </div>

                  {apt.status === 'BLOCKED' ? (
                    <p className={`mb-3 flex items-center gap-1.5 text-sm italic ${muted}`}>
                      <Lock className="size-3.5" /> Horário Bloqueado
                    </p>
                  ) : (
                    <div className="mb-3 space-y-2">
                      <div className="flex items-center gap-2">
                        <User className={`size-4 shrink-0 ${muted}`} />
                        <div className="min-w-0">
                          <p className={`truncate text-sm font-semibold ${title}`}>
                            {apt.customer?.user?.name || 'Cliente'}
                          </p>
                          {apt.customer?.user?.phone ? (
                            <p className={`text-xs ${muted}`}>{formatPhone(apt.customer.user.phone)}</p>
                          ) : null}
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <Scissors className={`size-4 shrink-0 ${muted}`} />
                        <div className="min-w-0">
                          <p className={`truncate text-sm font-semibold ${title}`}>
                            {apt.items?.length
                              ? apt.items.map((item) => item.name).join(' + ')
                              : apt.service?.name || '-'}
                          </p>
                          {appointmentServicePrice(apt) != null ? (
                            <div className={`text-xs ${muted}`}>
                              {apt.discountAmount ? (
                                <p className="line-through opacity-70">{money(apt.service?.price)}</p>
                              ) : null}
                              <p className={apt.discountAmount ? 'text-emerald-400 font-semibold' : ''}>
                                {money(appointmentServicePrice(apt))}
                              </p>
                              {apt.discountAmount ? (
                                <p className="text-emerald-400">
                                  Cupom: -{apt.discountPercent ?? 0}% (−{money(apt.discountAmount)})
                                </p>
                              ) : null}
                            </div>
                          ) : null}
                        </div>
                      </div>
                      <p className={`text-xs ${muted}`}>
                        Profissional:{' '}
                        <span className={title}>{apt.professional?.user?.name || 'Não informado'}</span>
                      </p>
                      <PaymentBalanceSummary apt={apt} muted={muted} />
                    </div>
                  )}

                  <AppointmentActions
                    apt={apt}
                    collecting={collectSubmitting && collectModal?.apt.id === apt.id}
                    onConfirm={() => void requestConfirmPresence(apt)}
                    onCancel={() => requestCancel(apt)}
                    onCheckout={() => setCheckoutApt(apt)}
                    onUnblock={() => requestUnblock(apt)}
                    onNoShow={() => void requestNoShow(apt)}
                    onCollectRemaining={() => openCollectModal(apt)}
                  />
                </article>
              )
            })}
          </div>

          {/* Desktop: table */}
          <div
            className={`hidden overflow-hidden rounded-2xl border shadow-sm md:block ${
              lightMode ? 'border-gray-100 bg-white' : 'border-slate-700 bg-slate-800'
            }`}
          >
            <div className="scrollbar-none overflow-x-auto [-webkit-overflow-scrolling:touch]">
              <table className="w-full min-w-[720px] border-collapse text-left">
                <thead>
                  <tr
                    className={`border-b text-sm font-semibold ${
                      lightMode
                        ? 'border-gray-100 bg-gray-50 text-gray-600'
                        : 'border-slate-700 bg-slate-800/50 text-slate-300'
                    }`}
                  >
                    <th className="p-4">Data/Hora</th>
                    <th className="p-4">Cliente</th>
                    <th className="p-4">Serviço</th>
                    <th className="p-4">Profissional</th>
                    <th className="p-4">Status</th>
                    <th className="p-4 text-right">Ações</th>
                  </tr>
                </thead>
                <tbody className={`divide-y ${lightMode ? 'divide-gray-100' : 'divide-slate-700'}`}>
                  {filtered.map((apt) => (
                    <tr key={apt.id} className={lightMode ? 'hover:bg-gray-50/50' : 'hover:bg-slate-700/50'}>
                      <td className="p-4">
                        <div className={`font-medium ${title}`}>
                          {new Date(apt.startTime).toLocaleDateString('pt-BR', {
                            day: '2-digit',
                            month: '2-digit',
                          })}
                        </div>
                        <div className="text-sm font-bold text-indigo-500">
                          {new Date(apt.startTime).toLocaleTimeString('pt-BR', {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </div>
                      </td>
                      <td className="p-4">
                        {apt.status === 'BLOCKED' ? (
                          <div className="flex items-center gap-1.5 italic text-slate-400">
                            <Lock className="size-3.5" /> Horário Bloqueado
                          </div>
                        ) : (
                          <>
                            <div className={`font-medium ${title}`}>
                              {apt.customer?.user?.name || 'Cliente'}
                            </div>
                            <div className="text-sm text-slate-500">
                              {formatPhone(apt.customer?.user?.phone)}
                            </div>
                          </>
                        )}
                      </td>
                      <td className="p-4">
                        <div className={`font-medium ${title}`}>{apt.service?.name || '-'}</div>
                        {appointmentServicePrice(apt) != null ? (
                          <div className="text-sm text-slate-500">
                            {apt.discountAmount ? (
                              <div className="line-through opacity-70">{money(apt.service?.price)}</div>
                            ) : null}
                            <div className={apt.discountAmount ? 'font-semibold text-emerald-400' : ''}>
                              {money(appointmentServicePrice(apt))}
                            </div>
                            {apt.discountAmount ? (
                              <div className="text-xs text-emerald-400">
                                Cupom: -{apt.discountPercent ?? 0}% (−{money(apt.discountAmount)})
                              </div>
                            ) : null}
                          </div>
                        ) : null}
                      </td>
                      <td className={`p-4 ${lightMode ? 'text-gray-700' : 'text-slate-300'}`}>
                        {apt.professional?.user?.name || 'Não informado'}
                      </td>
                      <td className="p-4">
                        <div className="flex flex-col gap-1.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <StatusBadge apt={apt} />
                            <PaymentSituationBadge apt={apt} />
                            <PaymentMethodBadge apt={apt} />
                          </div>
                          <PaymentBalanceSummary apt={apt} muted={muted} />
                        </div>
                      </td>
                      <td className="p-4">
                        <div className="flex justify-end">
                          <AppointmentActions
                            apt={apt}
                            collecting={collectSubmitting && collectModal?.apt.id === apt.id}
                            onConfirm={() => void requestConfirmPresence(apt)}
                            onCancel={() => requestCancel(apt)}
                            onCheckout={() => setCheckoutApt(apt)}
                            onUnblock={() => requestUnblock(apt)}
                            onNoShow={() => void requestNoShow(apt)}
                            onCollectRemaining={() => openCollectModal(apt)}
                          />
                        </div>
                      </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </>
      )}

      {checkoutApt && salonId ? (
        <AdminCheckoutModal
          appointment={checkoutApt}
          salonId={salonId}
          lightMode={lightMode}
          onClose={() => setCheckoutApt(null)}
          onSuccess={() => handleCheckoutSuccess(checkoutApt.id)}
        />
      ) : null}

      {collectModal ? (
        <AdminModal
          title="Receber restante"
          onClose={closeCollectModal}
          lightMode={lightMode}
        >
          <form onSubmit={handleCollectSubmit} className="space-y-4">
            <p className={`text-sm ${muted}`}>
              Cobrar {moneyFromCents(paymentBalanceCents(collectModal.apt))} de{' '}
              {collectModal.apt.customer?.user?.name || 'cliente'} no balcão. Não conclui o corte.
            </p>
            <div>
              <label className={labelClass(lightMode)}>Forma de pagamento</label>
              <select
                value={collectMethod}
                onChange={(e) => setCollectMethod(e.target.value as WalkInPayment)}
                className={inputClass(lightMode)}
                disabled={collectSubmitting}
              >
                <option value="CASH">Dinheiro</option>
                <option value="PIX">PIX</option>
                <option value="CREDIT_CARD">Cartão crédito</option>
                <option value="DEBIT_CARD">Cartão débito</option>
              </select>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <AdminButton type="button" variant="ghost" disabled={collectSubmitting} onClick={closeCollectModal}>
                Cancelar
              </AdminButton>
              <AdminButton type="submit" disabled={collectSubmitting || paymentBalanceCents(collectModal.apt) <= 0}>
                {collectSubmitting ? 'Recebendo...' : `Confirmar — ${moneyFromCents(paymentBalanceCents(collectModal.apt))}`}
              </AdminButton>
            </div>
          </form>
        </AdminModal>
      ) : null}

      {blockOpen ? (
        <AdminModal title="Bloquear Horário" onClose={() => setBlockOpen(false)} lightMode={lightMode}>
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
              <label className={labelClass(lightMode)}>Data do Bloqueio</label>
              <input
                required
                type="date"
                min={localToday}
                value={blockForm.date}
                onChange={(e) => setBlockForm({ ...blockForm, date: e.target.value })}
                className={inputClass(lightMode)}
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className={labelClass(lightMode)}>Horário Início</label>
                <input
                  required
                  type="time"
                  value={blockForm.startTime}
                  onChange={(e) => setBlockForm({ ...blockForm, startTime: e.target.value })}
                  className={inputClass(lightMode)}
                />
              </div>
              <div>
                <label className={labelClass(lightMode)}>Horário Término</label>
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
                {blocking ? 'Bloqueando...' : 'Confirmar Bloqueio'}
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
                  .filter((s) => s.active)
                  .map((svc) => {
                    const checked = walkInForm.serviceIds.includes(svc.id)
                    return (
                      <label key={svc.id} className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-sm hover:bg-white/5">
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
            {isOwner ? (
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
