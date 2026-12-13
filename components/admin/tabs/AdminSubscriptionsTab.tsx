'use client'

import { FormEvent, useEffect, useMemo, useState } from 'react'
import { AlertTriangle, CheckCircle2, Minus, Plus, XCircle } from 'lucide-react'
import { AdminButton, AdminError, AdminLoading, AdminModal, inputClass, labelClass } from '../ui/AdminUi'
import { useConfirm } from '../ui/useConfirm'
import type { AdminTabProps } from '@/lib/admin/types'
import { authFetch } from '@/lib/api'
import { fetchProfessionals, fetchServices } from '@/lib/admin/api'

const WEEKDAYS = [
  { value: 1, label: 'Seg' },
  { value: 2, label: 'Ter' },
  { value: 3, label: 'Qua' },
  { value: 4, label: 'Qui' },
  { value: 5, label: 'Sex' },
  { value: 6, label: 'Sáb' },
  { value: 0, label: 'Dom' },
]

const COMPANION_SERVICE_ID = '__COMPANION__'

type UsagePace = 'FLEXIBLE' | 'ONCE_PER_WEEK'

type Benefit = {
  serviceId: string
  serviceName?: string
  kind?: 'REGULAR' | 'COMPANION' | string
  granted: number
  reserved: number
  consumed: number
  available: number
  /** Cortes que venceram sem uso (≠ utilizado). */
  forfeited: number
}

function plural(count: number, one: string, many: string) {
  return count === 1 ? one : many
}

/** Ex.: "Corte: 4 concedidos · 1 utilizado · 1 vencido · 0 reservados · 2 disponíveis." */
function benefitBalanceLine(benefit: Benefit, label: string) {
  const forfeited = Number(benefit.forfeited) || 0
  const granted = Number(benefit.granted) || 0
  const consumed = Number(benefit.consumed) || 0
  const reserved = Number(benefit.reserved) || 0
  const available = Number(benefit.available) || 0
  return `${label}: ${granted} ${plural(granted, 'concedido', 'concedidos')} · ${consumed} ${plural(consumed, 'utilizado', 'utilizados')} · ${forfeited} ${plural(forfeited, 'vencido', 'vencidos')} · ${reserved} ${plural(reserved, 'reservado', 'reservados')} · ${available} ${plural(available, 'disponível', 'disponíveis')}.`
}

type Plan = {
  id: string
  name: string
  description?: string | null
  price: number
  availability: 'AVAILABLE' | 'UNAVAILABLE'
  coveredWeekdays: number[]
  blockedServiceIds?: string[]
  usagePace?: UsagePace
  allowsCompanionCuts?: boolean
  companionCutsPerCycle?: number
  items: Array<{ serviceId: string; quantity: number; service?: { name?: string } }>
  professionals: Array<{ professionalId: string; professional?: { user?: { name?: string } } }>
}
type Subscriber = {
  id: string
  planId?: string
  status: string
  name: string
  price: number
  customer: string
  phone?: string | null
  cancelRenewalAt?: string | null
  paymentStatus?: string | null
  cycleOpen?: boolean
  cycleEndsAt?: string | null
  benefits: Benefit[]
}

type SubscriberStatusFilter = 'ALL' | 'ACTIVE' | 'EXPIRED' | 'CANCELED' | 'PENDING_PAYMENT'

function benefitLabel(benefit: Pick<Benefit, 'serviceId' | 'serviceName' | 'kind'>) {
  if (benefit.serviceId === COMPANION_SERVICE_ID || benefit.kind === 'COMPANION') return 'Acompanhamento'
  return benefit.serviceName || 'Serviço'
}

function paceLabel(pace?: string | null) {
  return pace === 'ONCE_PER_WEEK'
    ? 'No máximo 1 corte coberto por semana'
    : 'Qualquer dia coberto até acabar o mês'
}

const BRAND = 'var(--brand, #d5a85c)'

const THREE_DAYS_MS = 3 * 24 * 60 * 60 * 1000

function subscriberAttention(subscriber: Subscriber): string[] {
  const issues: string[] = []
  const status = String(subscriber.status || '').toUpperCase()
  if (status && status !== 'ACTIVE') issues.push(`Status: ${subscriber.status}`)
  const pay = String(subscriber.paymentStatus || '').toUpperCase()
  if (pay && !['PAID', 'CONFIRMED', 'ACTIVE', 'OK', 'APPROVED'].includes(pay)) {
    issues.push(`Pagamento: ${subscriber.paymentStatus}`)
  }
  if (subscriber.cancelRenewalAt) issues.push('Renovação cancelada')
  if (subscriber.cycleOpen === false) issues.push('Sem ciclo aberto')
  if (subscriber.cycleEndsAt) {
    const end = new Date(subscriber.cycleEndsAt).getTime()
    if (Number.isFinite(end)) {
      const left = end - Date.now()
      if (left < 0) issues.push('Ciclo vencido')
      else if (left <= THREE_DAYS_MS) issues.push('Ciclo acaba em breve')
    }
  }
  const exhausted = subscriber.benefits.some(
    (b) => (Number(b.granted) || 0) > 0 && (Number(b.available) || 0) <= 0 && (Number(b.reserved) || 0) <= 0,
  )
  if (exhausted) issues.push('Saldo esgotado')
  return issues
}

const emptyForm = {
  name: '',
  description: '',
  price: '',
  professionalIds: [] as string[],
  coveredWeekdays: [1, 2, 3, 4, 5],
  blockedServiceIds: [] as string[],
  quantities: {} as Record<string, string>,
  usagePace: 'FLEXIBLE' as UsagePace,
  allowsCompanionCuts: false,
  companionCutsPerCycle: '1',
  applyToActiveSubscribers: true,
}

export default function AdminSubscriptionsTab({ salonId, lightMode = false }: AdminTabProps) {
  const { confirm, confirmDialog } = useConfirm(lightMode)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  const [plans, setPlans] = useState<Plan[]>([])
  const [subscribers, setSubscribers] = useState<Subscriber[]>([])
  const [services, setServices] = useState<Array<{ id: string; name: string; active: boolean }>>([])
  const [professionals, setProfessionals] = useState<Array<{ id: string; name: string }>>([])
  const [form, setForm] = useState(emptyForm)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [noShowConsumes, setNoShowConsumes] = useState(false)
  const [view, setView] = useState<'planos' | 'assinantes'>('planos')
  const [adjustTarget, setAdjustTarget] = useState<{
    subscriberId: string
    serviceId: string
    label: string
    delta: 1 | -1
  } | null>(null)
  const [adjustReason, setAdjustReason] = useState('')
  const [adjustSaving, setAdjustSaving] = useState(false)
  const [adjustError, setAdjustError] = useState('')
  const [subscriberQuery, setSubscriberQuery] = useState('')
  const [subscriberSearch, setSubscriberSearch] = useState('')
  const [subscriberStatus, setSubscriberStatus] = useState<SubscriberStatusFilter>('ALL')
  const [subscriberPlanId, setSubscriberPlanId] = useState('')
  const [subscriberFilter, setSubscriberFilter] = useState<'all' | 'attention'>('all')
  const [selectedSubscriberId, setSelectedSubscriberId] = useState<string | null>(null)

  const activePlans = useMemo(
    () => plans.filter((plan) => plan.availability === 'AVAILABLE').length,
    [plans],
  )
  const attentionRows = useMemo(
    () =>
      subscribers
        .map((row) => ({ row, issues: subscriberAttention(row) }))
        .filter((item) => item.issues.length > 0),
    [subscribers],
  )
  const filteredSubscribers = useMemo(() => {
    return subscribers
      .map((row) => ({ row, issues: subscriberAttention(row) }))
      .filter(({ issues }) => {
        if (subscriberFilter === 'attention' && issues.length === 0) return false
        return true
      })
      .sort((a, b) => b.issues.length - a.issues.length)
  }, [subscribers, subscriberFilter])

  const selectedSubscriber = useMemo(() => {
    if (!filteredSubscribers.length) return null
    return (
      filteredSubscribers.find((item) => item.row.id === selectedSubscriberId) ||
      filteredSubscribers[0]
    )
  }, [filteredSubscribers, selectedSubscriberId])

  useEffect(() => {
    if (!filteredSubscribers.length) {
      setSelectedSubscriberId(null)
      return
    }
    if (!selectedSubscriberId || !filteredSubscribers.some((item) => item.row.id === selectedSubscriberId)) {
      setSelectedSubscriberId(filteredSubscribers[0].row.id)
    }
  }, [filteredSubscribers, selectedSubscriberId])

  const draftIncluded = useMemo(
    () => services.filter((service) => !form.blockedServiceIds.includes(service.id)),
    [services, form.blockedServiceIds],
  )
  const draftCuts = useMemo(
    () =>
      draftIncluded.reduce(
        (sum, service) => sum + Math.max(1, Number(form.quantities[service.id] || '1') || 1),
        0,
      ),
    [draftIncluded, form.quantities],
  )
  const draftDaysLabel = useMemo(
    () =>
      form.coveredWeekdays
        .slice()
        .sort((a, b) => (a === 0 ? 7 : a) - (b === 0 ? 7 : b))
        .map((day) => WEEKDAYS.find((item) => item.value === day)?.label)
        .filter(Boolean)
        .join(', ') || '—',
    [form.coveredWeekdays],
  )

  async function load(filters?: {
    status?: SubscriberStatusFilter
    planId?: string
    q?: string
  }) {
    if (!salonId) return
    const status = filters?.status ?? subscriberStatus
    const planId = filters?.planId ?? subscriberPlanId
    const q = filters?.q ?? subscriberSearch
    setLoading(true)
    setError('')
    try {
      const params = new URLSearchParams()
      params.set('status', status)
      if (planId) params.set('planId', planId)
      if (q.trim()) params.set('q', q.trim())
      const [manageRes, serviceRows, professionalRows] = await Promise.all([
        authFetch(`/subscriptions/salon/${salonId}/manage?${params.toString()}`),
        fetchServices(salonId),
        fetchProfessionals(salonId),
      ])
      const manage = await manageRes.json()
      if (!manageRes.ok) throw new Error(manage.error || 'Não foi possível carregar as assinaturas.')
      setPlans(manage.plans || [])
      setSubscribers(manage.subscribers || [])
      setNoShowConsumes(Boolean(manage.noShowConsumes))
      setServices(serviceRows.map((service) => ({ id: service.id, name: service.name, active: service.active !== false })))
      setProfessionals(
        professionalRows.map((professional) => ({
          id: professional.id,
          name: professional.user?.name || 'Profissional',
        })),
      )
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao carregar.')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [salonId])

  useEffect(() => {
    if (!salonId || view !== 'assinantes') return
    load({ status: subscriberStatus, planId: subscriberPlanId, q: subscriberSearch })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [subscriberStatus, subscriberPlanId, subscriberSearch, view])

  function handleSubscriberSearch(event: FormEvent) {
    event.preventDefault()
    setSubscriberSearch(subscriberQuery.trim())
  }

  function toggleDay(day: number) {
    setForm((current) => ({
      ...current,
      coveredWeekdays: current.coveredWeekdays.includes(day)
        ? current.coveredWeekdays.filter((value) => value !== day)
        : [...current.coveredWeekdays, day],
    }))
  }

  function toggleProfessional(id: string) {
    setForm((current) => ({
      ...current,
      professionalIds: current.professionalIds.includes(id)
        ? current.professionalIds.filter((value) => value !== id)
        : [...current.professionalIds, id],
    }))
  }

  function setServiceIncluded(serviceId: string, included: boolean) {
    setForm((current) => {
      const blocked = new Set(current.blockedServiceIds)
      if (included) blocked.delete(serviceId)
      else blocked.add(serviceId)
      const quantities = { ...current.quantities }
      if (included && (!quantities[serviceId] || Number(quantities[serviceId]) < 1)) {
        quantities[serviceId] = '1'
      }
      return { ...current, blockedServiceIds: [...blocked], quantities }
    })
  }

  function bumpServiceQty(serviceId: string, delta: number) {
    setForm((current) => {
      if (current.blockedServiceIds.includes(serviceId)) return current
      const next = Math.max(1, (Number(current.quantities[serviceId] || '1') || 1) + delta)
      return {
        ...current,
        quantities: { ...current.quantities, [serviceId]: String(next) },
      }
    })
  }

  async function handleSave(event: FormEvent) {
    event.preventDefault()
    if (!salonId) return
    const items = services
      .filter((service) => !form.blockedServiceIds.includes(service.id))
      .map((service) => ({
        serviceId: service.id,
        quantity: Number(form.quantities[service.id] || '1'),
      }))
    if (form.name.trim().length < 2) {
      setError('O nome do plano precisa ter pelo menos 2 letras.')
      return
    }
    if (!(Number(form.price) > 0)) {
      setError('Informe um preço maior que zero.')
      return
    }
    if (form.coveredWeekdays.length === 0) {
      setError('Escolha pelo menos um dia coberto.')
      return
    }
    if (items.some((item) => !Number.isInteger(item.quantity) || item.quantity < 1)) {
      setError('Cada serviço do plano precisa de pelo menos 1 unidade por mês.')
      return
    }
    if (items.length === 0) {
      setError('Inclua pelo menos um serviço no plano.')
      return
    }
    if (form.professionalIds.length === 0) {
      setError('Selecione pelo menos um profissional habilitado.')
      return
    }
    const companionCutsPerCycle = form.allowsCompanionCuts ? Number(form.companionCutsPerCycle || '0') : 0
    if (
      form.allowsCompanionCuts
      && (!Number.isInteger(companionCutsPerCycle) || companionCutsPerCycle < 1 || companionCutsPerCycle > 100)
    ) {
      setError('Com acompanhamento ligado, a quantidade por ciclo precisa ser de 1 a 100.')
      return
    }

    let applyToActiveSubscribers = true
    if (editingId) {
      const ok = await confirm({
        title: 'Salvar alterações do plano',
        message:
          'Isso atualiza também os assinantes ACTIVE deste plano (saldos do ciclo aberto serão ajustados; cortes já usados/reservados não são apagados).',
        confirmLabel: 'Salvar e atualizar assinantes',
        cancelLabel: 'Cancelar',
      })
      if (!ok) return
      applyToActiveSubscribers = true
    }

    setSaving(true)
    setError('')
    setSuccess('')
    try {
      const response = await authFetch(
        editingId
          ? `/subscriptions/salon/${salonId}/plans/${editingId}`
          : `/subscriptions/salon/${salonId}/plans`,
        {
          method: editingId ? 'PUT' : 'POST',
          body: JSON.stringify({
            name: form.name,
            description: form.description,
            price: Number(form.price),
            coveredWeekdays: form.coveredWeekdays,
            blockedServiceIds: form.blockedServiceIds,
            professionalIds: form.professionalIds,
            items,
            usagePace: form.usagePace,
            allowsCompanionCuts: form.allowsCompanionCuts,
            companionCutsPerCycle,
            applyToActiveSubscribers,
          }),
        },
      )
      const data = await response.json()
      if (!response.ok) throw new Error(data.error || 'Não foi possível salvar o plano.')
      setForm(emptyForm)
      setEditingId(null)
      setSuccess(
        editingId
          ? 'Plano atualizado e aplicado aos assinantes ativos.'
          : 'Plano criado. Contratos antigos não mudam quando você editar este plano depois.',
      )
      await load()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao salvar.')
    } finally {
      setSaving(false)
    }
  }

  async function submitAdjust() {
    if (!salonId || !adjustTarget) return
    if (adjustReason.trim().length < 3) {
      setAdjustError('Informe o motivo do ajuste (mín. 3 letras).')
      return
    }
    setAdjustSaving(true)
    setAdjustError('')
    try {
      const res = await authFetch(
        `/subscriptions/salon/${salonId}/subscribers/${adjustTarget.subscriberId}/adjust`,
        {
          method: 'POST',
          body: JSON.stringify({
            serviceId: adjustTarget.serviceId,
            quantity: adjustTarget.delta,
            reason: adjustReason.trim(),
          }),
        },
      )
      const json = (await res.json().catch(() => ({}))) as { error?: string; benefits?: Benefit[] }
      if (!res.ok) {
        setAdjustError(json.error || 'Não foi possível ajustar.')
        return
      }
      if (Array.isArray(json.benefits)) {
        setSubscribers((current) =>
          current.map((row) =>
            row.id === adjustTarget.subscriberId ? { ...row, benefits: json.benefits! } : row,
          ),
        )
      }
      setAdjustTarget(null)
      setAdjustReason('')
      setSuccess(
        adjustTarget.delta > 0
          ? `+1 em ${adjustTarget.label}.`
          : `−1 em ${adjustTarget.label}.`,
      )
    } catch (err) {
      setAdjustError(err instanceof Error ? err.message : 'Não foi possível ajustar.')
    } finally {
      setAdjustSaving(false)
    }
  }

  function startEdit(plan: Plan) {
    const quantities: Record<string, string> = {}
    for (const item of plan.items) quantities[item.serviceId] = String(item.quantity)
    setEditingId(plan.id)
    setForm({
      name: plan.name,
      description: plan.description || '',
      price: String(plan.price),
      professionalIds: plan.professionals.map((row) => row.professionalId),
      coveredWeekdays: plan.coveredWeekdays,
      blockedServiceIds: plan.blockedServiceIds || [],
      quantities,
      usagePace: plan.usagePace === 'ONCE_PER_WEEK' ? 'ONCE_PER_WEEK' : 'FLEXIBLE',
      allowsCompanionCuts: Boolean(plan.allowsCompanionCuts),
      companionCutsPerCycle: String(plan.companionCutsPerCycle ?? 0),
      applyToActiveSubscribers: true,
    })
    setError('')
    setSuccess('')
  }

  async function togglePlan(plan: Plan) {
    if (!salonId) return
    await authFetch(`/subscriptions/salon/${salonId}/plans/${plan.id}/availability`, {
      method: 'POST',
      body: JSON.stringify({ available: plan.availability !== 'AVAILABLE' }),
    })
    await load()
  }

  async function saveNoShow(consumes: boolean) {
    if (!salonId) return
    setNoShowConsumes(consumes)
    await authFetch(`/subscriptions/salon/${salonId}/no-show`, {
      method: 'PUT',
      body: JSON.stringify({ consumes }),
    })
  }

  if (loading) return <AdminLoading lightMode={lightMode} />

  const chipIdle = lightMode
    ? 'border-slate-200 bg-white text-slate-600'
    : 'border-slate-600 bg-slate-900/40 text-slate-300'
  const card = lightMode ? 'border-slate-200 bg-white' : 'border-slate-700 bg-[#1d2a3e]'

  return (
    <div className="space-y-4">
      <div>
        <h3 className={`text-base font-bold sm:text-lg ${lightMode ? 'text-slate-900' : 'text-white'}`}>Assinaturas</h3>
        <p className={`mt-1 text-xs leading-relaxed sm:text-sm ${lightMode ? 'text-slate-500' : 'text-slate-400'}`}>
          Planos de quantidade para os clientes desta barbearia. Não é a mensalidade do MeuCorteJá.
          <span className="mt-1 block">
            A renovação é uma nova cobrança (Pix ou cartão via Mercado Pago) — não é débito automático.
          </span>
        </p>
      </div>
      {error ? <AdminError message={error} /> : null}
      {success ? <p className="text-sm font-semibold text-emerald-500">{success}</p> : null}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          ['Planos ativos', String(activePlans)],
          ['Assinantes', String(subscribers.length)],
          ['Precisam atenção', String(attentionRows.length)],
          ['Planos no total', String(plans.length)],
        ].map(([label, value]) => (
          <div key={label} className={`rounded-2xl border p-3 shadow-sm ${card}`}>
            <p className={`text-[10px] font-bold uppercase tracking-wide ${lightMode ? 'text-slate-500' : 'text-slate-400'}`}>
              {label}
            </p>
            <p className={`mt-1 text-2xl font-bold tabular-nums ${lightMode ? 'text-slate-900' : 'text-white'}`}>
              {value}
            </p>
          </div>
        ))}
      </div>

      {attentionRows.length > 0 ? (
        <button
          type="button"
          onClick={() => {
            setView('assinantes')
            setSubscriberFilter('attention')
          }}
          className={`flex w-full items-start gap-2 rounded-2xl border px-3 py-2.5 text-left text-sm ${
            lightMode
              ? 'border-amber-200 bg-amber-50 text-amber-900'
              : 'border-amber-500/40 bg-amber-500/10 text-amber-100'
          }`}
        >
          <AlertTriangle className="mt-0.5 size-4 shrink-0" />
          <span>
            <strong>{attentionRows.length}</strong>{' '}
            {attentionRows.length === 1 ? 'assinante precisa' : 'assinantes precisam'} de atenção
            (pagamento, ciclo, saldo ou renovação). Toque para filtrar.
          </span>
        </button>
      ) : null}

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => setView('planos')}
          className={`rounded-xl border px-3 py-2 text-sm font-semibold ${
            view === 'planos' ? 'border-transparent text-slate-900' : chipIdle
          }`}
          style={view === 'planos' ? { backgroundColor: BRAND } : undefined}
        >
          Planos
        </button>
        <button
          type="button"
          onClick={() => setView('assinantes')}
          className={`rounded-xl border px-3 py-2 text-sm font-semibold ${
            view === 'assinantes' ? 'border-transparent text-slate-900' : chipIdle
          }`}
          style={view === 'assinantes' ? { backgroundColor: BRAND } : undefined}
        >
          Assinantes
          {attentionRows.length > 0 ? (
            <span className="ml-1.5 rounded-full bg-amber-500/90 px-1.5 py-0.5 text-[10px] font-bold text-slate-900">
              {attentionRows.length}
            </span>
          ) : null}
        </button>
      </div>

      <label className={`flex items-center gap-2 text-sm ${lightMode ? 'text-slate-700' : 'text-slate-300'}`}>
        <input type="checkbox" checked={noShowConsumes} onChange={(e) => saveNoShow(e.target.checked)} />
        Falta do cliente consome o benefício. Desmarcado, a reserva volta se o ciclo ainda estiver aberto.
      </label>

      {view === 'planos' ? (
        <div className="grid gap-4 md:grid-cols-2 md:items-start">
          <form onSubmit={handleSave} className={`space-y-3 rounded-2xl border p-4 ${card}`}>
            <p className={labelClass(lightMode)}>{editingId ? 'Editar plano' : 'Novo plano'}</p>
            <input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Nome" className={inputClass(lightMode)} />
            <textarea
              rows={4}
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              placeholder="Descrição, sem limite de tamanho"
              className={`min-h-28 w-full resize-y rounded-xl border px-3.5 py-2.5 text-sm outline-none focus:border-indigo-400 focus:ring-2 focus:ring-indigo-400/20 ${
                lightMode
                  ? 'border-slate-200 bg-white text-slate-900 placeholder:text-slate-400'
                  : 'border-slate-600 bg-[#142035] text-white placeholder:text-slate-500'
              }`}
            />
            <input required type="number" min="1" step="0.01" value={form.price} onChange={(e) => setForm({ ...form, price: e.target.value })} placeholder="Preço do ciclo" className={inputClass(lightMode)} />
            <div>
              <label className={labelClass(lightMode)} htmlFor="plan-usage-pace">
                Uso dos cortes
              </label>
              <select
                id="plan-usage-pace"
                value={form.usagePace}
                onChange={(event) => setForm({
                  ...form,
                  usagePace: event.target.value === 'ONCE_PER_WEEK' ? 'ONCE_PER_WEEK' : 'FLEXIBLE',
                })}
                className={inputClass(lightMode)}
              >
                <option value="FLEXIBLE">Qualquer dia coberto até acabar o mês</option>
                <option value="ONCE_PER_WEEK">No máximo 1 corte coberto por semana</option>
              </select>
            </div>
            <div className={`rounded-xl border p-3 ${lightMode ? 'border-slate-200' : 'border-slate-600'}`}>
              <p className={labelClass(lightMode)}>Cortes com acompanhamento</p>
              <label className={`mt-1 flex items-center justify-between gap-3 text-sm ${lightMode ? 'text-slate-700' : 'text-slate-300'}`}>
                <span>Permitir acompanhante no ciclo</span>
                <input
                  type="checkbox"
                  role="switch"
                  checked={form.allowsCompanionCuts}
                  onChange={(event) => {
                    const enabled = event.target.checked
                    setForm((current) => ({
                      ...current,
                      allowsCompanionCuts: enabled,
                      companionCutsPerCycle: enabled
                        ? String(Math.max(1, Number(current.companionCutsPerCycle) || 1))
                        : '0',
                    }))
                  }}
                  className="size-4"
                  style={{ accentColor: 'var(--brand, #d5a85c)' }}
                />
              </label>
              {form.allowsCompanionCuts ? (
                <div className="mt-3 flex items-center gap-2">
                  <button
                    type="button"
                    aria-label="Diminuir acompanhamento"
                    onClick={() =>
                      setForm((current) => ({
                        ...current,
                        companionCutsPerCycle: String(
                          Math.max(1, (Number(current.companionCutsPerCycle) || 1) - 1),
                        ),
                      }))
                    }
                    className="grid size-9 place-items-center rounded-lg border border-slate-500/40"
                  >
                    <Minus className="size-4" />
                  </button>
                  <span className="min-w-10 text-center text-sm font-bold">
                    {Math.max(1, Number(form.companionCutsPerCycle) || 1)}
                  </span>
                  <button
                    type="button"
                    aria-label="Aumentar acompanhamento"
                    onClick={() =>
                      setForm((current) => ({
                        ...current,
                        companionCutsPerCycle: String(
                          Math.min(100, (Number(current.companionCutsPerCycle) || 1) + 1),
                        ),
                      }))
                    }
                    className="grid size-9 place-items-center rounded-lg border border-slate-500/40"
                  >
                    <Plus className="size-4" />
                  </button>
                  <span className={`text-xs ${lightMode ? 'text-slate-500' : 'text-slate-400'}`}>
                    por ciclo
                  </span>
                </div>
              ) : null}
            </div>
            <div>
              <p className={labelClass(lightMode)}>Dias cobertos</p>
              <p className={`mb-2 text-xs leading-relaxed ${lightMode ? 'text-slate-500' : 'text-slate-400'}`}>
                Fora desses dias o cliente paga o valor normal do serviço.
                <span className="block">Ex.: só de segunda a quinta.</span>
              </p>
              <div className="flex flex-wrap gap-2">
                {WEEKDAYS.map((day) => {
                  const on = form.coveredWeekdays.includes(day.value)
                  return (
                    <button
                      key={day.value}
                      type="button"
                      onClick={() => toggleDay(day.value)}
                      className={`rounded-lg border px-2 py-1 text-xs font-bold ${
                        on ? 'border-transparent text-slate-900' : chipIdle
                      }`}
                      style={on ? { backgroundColor: BRAND } : undefined}
                    >
                      {day.label}
                    </button>
                  )
                })}
              </div>
            </div>
            <div className="overflow-visible">
              <p className={labelClass(lightMode)}>Serviços do plano</p>
              <p className={`mb-2 text-xs leading-relaxed ${lightMode ? 'text-slate-500' : 'text-slate-400'}`}>
                Marque para incluir no plano e use - / + para a quantidade.
                <span className="block">Desmarcar remove o serviço do plano.</span>
              </p>
              <div className="space-y-2">
                {services.map((service) => {
                  const included = !form.blockedServiceIds.includes(service.id)
                  const qty = Math.max(1, Number(form.quantities[service.id] || '1') || 1)
                  return (
                    <div
                      key={service.id}
                      className={`flex items-start gap-2 rounded-xl border px-2.5 py-2.5 text-sm ${
                        lightMode ? 'border-slate-200' : 'border-slate-600'
                      }`}
                    >
                      <label className="flex min-w-0 flex-1 items-start gap-2">
                        <input
                          type="checkbox"
                          checked={included}
                          onChange={(event) => setServiceIncluded(service.id, event.target.checked)}
                          className="mt-0.5 shrink-0"
                        />
                        <span className="min-w-0 break-words leading-snug">
                          <span className={`block text-[10px] font-semibold uppercase tracking-wide ${lightMode ? 'text-slate-500' : 'text-slate-400'}`}>
                            {included ? 'No plano' : 'Fora do plano'}
                          </span>
                          <span className={lightMode ? 'text-slate-900' : 'text-white'}>
                            {service.name}
                            {service.active ? '' : ' (inativo)'}
                          </span>
                        </span>
                      </label>
                      {included ? (
                        <div className="flex shrink-0 items-center gap-1.5 pt-0.5">
                          <button
                            type="button"
                            aria-label={`Diminuir ${service.name}`}
                            onClick={() => bumpServiceQty(service.id, -1)}
                            className="grid size-8 place-items-center rounded-lg border border-slate-500/40"
                          >
                            <Minus className="size-3.5" />
                          </button>
                          <span className="min-w-7 text-center text-xs font-bold">{qty}</span>
                          <button
                            type="button"
                            aria-label={`Aumentar ${service.name}`}
                            onClick={() => bumpServiceQty(service.id, 1)}
                            className="grid size-8 place-items-center rounded-lg border border-slate-500/40"
                          >
                            <Plus className="size-3.5" />
                          </button>
                        </div>
                      ) : null}
                    </div>
                  )
                })}
              </div>
            </div>
            <div>
              <p className={labelClass(lightMode)}>Profissionais habilitados</p>
              <div className="space-y-1">
                {professionals.map((professional) => (
                  <label key={professional.id} className="flex items-center gap-2 text-sm">
                    <input type="checkbox" checked={form.professionalIds.includes(professional.id)} onChange={() => toggleProfessional(professional.id)} />
                    {professional.name}
                  </label>
                ))}
              </div>
            </div>
            {editingId ? (
              <p className={`text-xs ${lightMode ? 'text-amber-700' : 'text-amber-300'}`}>
                Ao salvar, confirmamos a atualização dos assinantes ACTIVE deste plano.
              </p>
            ) : null}
            <div className="flex flex-wrap gap-2">
              <AdminButton type="submit" disabled={saving}>
                {saving ? 'Salvando...' : editingId ? 'Salvar alterações' : 'Criar plano'}
              </AdminButton>
              {editingId ? (
                <AdminButton type="button" variant="ghost" onClick={() => { setEditingId(null); setForm(emptyForm) }}>
                  Cancelar edição
                </AdminButton>
              ) : null}
            </div>
          </form>
          <aside className="space-y-3 md:sticky md:top-4 md:max-h-[calc(100vh-6rem)] md:overflow-y-auto">
            <div className={`rounded-2xl border p-4 ${card}`}>
              <div className="mb-3 flex items-center justify-between gap-2">
                <p className={`text-xs font-bold uppercase tracking-wide ${lightMode ? 'text-slate-500' : 'text-slate-400'}`}>
                  Planos criados
                </p>
                <span
                  className="rounded-full px-2 py-0.5 text-[10px] font-bold text-slate-900"
                  style={{ backgroundColor: BRAND }}
                >
                  {plans.length}
                </span>
              </div>
              {plans.length === 0 ? (
                <p className={`text-sm leading-relaxed ${lightMode ? 'text-slate-500' : 'text-slate-400'}`}>
                  Nenhum plano ainda. Crie no formulário acima — ele aparece aqui.
                </p>
              ) : (
                <div className="space-y-2">
                  {plans.map((plan) => {
                    const active = plan.availability === 'AVAILABLE'
                    return (
                      <article
                        key={plan.id}
                        className={`rounded-xl border p-3 ${
                          lightMode ? 'border-slate-100 bg-slate-50' : 'border-slate-600 bg-slate-900/40'
                        } ${
                          editingId === plan.id
                            ? 'ring-2 ring-[color-mix(in_srgb,var(--brand,#d5a85c)_55%,transparent)]'
                            : ''
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className={`break-words text-sm font-bold leading-snug ${lightMode ? 'text-slate-900' : 'text-white'}`}>
                              {plan.name}
                            </p>
                            <p className={`mt-0.5 text-xs leading-relaxed ${lightMode ? 'text-slate-500' : 'text-slate-400'}`}>
                              R$ {Number(plan.price).toFixed(2)} / mês · {plan.items.length}{' '}
                              {plan.items.length === 1 ? 'serviço' : 'serviços'}
                            </p>
                          </div>
                          <span
                            className={`shrink-0 rounded-full px-2 py-0.5 text-[9px] font-bold uppercase ${
                              active
                                ? lightMode
                                  ? 'bg-emerald-100 text-emerald-700'
                                  : 'bg-emerald-500/15 text-emerald-300'
                                : lightMode
                                  ? 'bg-rose-100 text-rose-600'
                                  : 'bg-rose-500/15 text-rose-300'
                            }`}
                          >
                            {active ? 'Ativo' : 'Inativo'}
                          </span>
                        </div>
                        <p className={`mt-1.5 break-words text-[11px] leading-relaxed ${lightMode ? 'text-slate-500' : 'text-slate-400'}`}>
                          {plan.items.map((item) => `${item.quantity}x ${item.service?.name || 'serviço'}`).join(' · ') ||
                            'Sem serviços'}
                        </p>
                        <p className={`mt-1 text-[11px] ${lightMode ? 'text-slate-500' : 'text-slate-400'}`}>
                          {plan.coveredWeekdays
                            .map((day) => WEEKDAYS.find((item) => item.value === day)?.label)
                            .filter(Boolean)
                            .join(', ')}
                          {plan.allowsCompanionCuts
                            ? ` · Acomp. ${plan.companionCutsPerCycle ?? 0}x`
                            : ''}
                        </p>
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          <button
                            type="button"
                            onClick={() => startEdit(plan)}
                            className={`inline-flex h-8 items-center rounded-lg border px-2.5 text-[10px] font-bold uppercase ${
                              lightMode ? 'border-slate-200 text-slate-700' : 'border-slate-600 text-slate-200'
                            }`}
                          >
                            Editar
                          </button>
                          <button
                            type="button"
                            onClick={() => togglePlan(plan)}
                            title={
                              active
                                ? 'Indisponibilizar novas contratações'
                                : 'Disponibilizar para novas contratações'
                            }
                            className={`inline-flex h-8 items-center gap-1 rounded-lg border px-2.5 text-[10px] font-bold uppercase ${
                              active
                                ? lightMode
                                  ? 'border-emerald-200 text-emerald-700'
                                  : 'border-emerald-500/40 text-emerald-300'
                                : lightMode
                                  ? 'border-rose-200 text-rose-600'
                                  : 'border-rose-500/40 text-rose-300'
                            }`}
                          >
                            {active ? <CheckCircle2 className="size-3" /> : <XCircle className="size-3" />}
                            {active ? 'Ativo' : 'Inativo'}
                          </button>
                        </div>
                      </article>
                    )
                  })}
                </div>
              )}
            </div>

            <div className={`rounded-2xl border p-4 ${card}`}>
              <p className={`text-[10px] font-bold uppercase tracking-wide ${lightMode ? 'text-slate-500' : 'text-slate-400'}`}>
                Resumo do plano {editingId ? '(editando)' : '(rascunho)'}
              </p>
              <p className={`mt-1 text-sm font-semibold ${lightMode ? 'text-slate-900' : 'text-white'}`}>
                {form.name.trim() || 'Sem nome ainda'}
              </p>
              <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
                <div className={`rounded-xl border p-2 ${lightMode ? 'border-slate-100' : 'border-slate-600'}`}>
                  <p className={lightMode ? 'text-slate-500' : 'text-slate-400'}>Serviços</p>
                  <p className="mt-0.5 font-bold">{draftIncluded.length}</p>
                </div>
                <div className={`rounded-xl border p-2 ${lightMode ? 'border-slate-100' : 'border-slate-600'}`}>
                  <p className={lightMode ? 'text-slate-500' : 'text-slate-400'}>Cortes no ciclo</p>
                  <p className="mt-0.5 font-bold">{draftCuts}</p>
                </div>
                <div className={`rounded-xl border p-2 ${lightMode ? 'border-slate-100' : 'border-slate-600'}`}>
                  <p className={lightMode ? 'text-slate-500' : 'text-slate-400'}>Dias</p>
                  <p className="mt-0.5 font-bold">{draftDaysLabel}</p>
                </div>
                <div className={`rounded-xl border p-2 ${lightMode ? 'border-slate-100' : 'border-slate-600'}`}>
                  <p className={lightMode ? 'text-slate-500' : 'text-slate-400'}>Profissionais</p>
                  <p className="mt-0.5 font-bold">{form.professionalIds.length}</p>
                </div>
              </div>
              <p className={`mt-2 text-[11px] ${lightMode ? 'text-slate-500' : 'text-slate-400'}`}>
                {paceLabel(form.usagePace)}
                {form.allowsCompanionCuts
                  ? ` · Acompanhamento ${Math.max(1, Number(form.companionCutsPerCycle) || 1)}x`
                  : ' · Sem acompanhamento'}
              </p>
            </div>
          </aside>
        </div>
      ) : (
        <div className="space-y-3">
          <form
            onSubmit={handleSubscriberSearch}
            className={`grid gap-2 rounded-2xl border p-3 sm:grid-cols-[1fr_auto] ${
              lightMode ? 'border-slate-200 bg-white' : 'border-slate-700 bg-[#1d2a3e]'
            }`}
          >
            <input
              value={subscriberQuery}
              onChange={(event) => setSubscriberQuery(event.target.value)}
              placeholder="Buscar por nome ou telefone"
              className={inputClass(lightMode)}
            />
            <AdminButton type="submit" variant="ghost">
              Buscar
            </AdminButton>
            <select
              value={subscriberStatus}
              onChange={(event) => setSubscriberStatus(event.target.value as SubscriberStatusFilter)}
              className={inputClass(lightMode)}
            >
              <option value="ALL">Todos os status</option>
              <option value="ACTIVE">Ativos</option>
              <option value="PENDING_PAYMENT">Pagamento pendente</option>
              <option value="EXPIRED">Vencidos / expirados</option>
              <option value="CANCELED">Cancelados</option>
            </select>
            <select
              value={subscriberPlanId}
              onChange={(event) => setSubscriberPlanId(event.target.value)}
              className={inputClass(lightMode)}
            >
              <option value="">Todos os planos</option>
              {plans.map((plan) => (
                <option key={plan.id} value={plan.id}>
                  {plan.name}
                </option>
              ))}
            </select>
          </form>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setSubscriberFilter('all')}
              className={`rounded-lg border px-3 py-1.5 text-[11px] font-bold uppercase ${
                subscriberFilter === 'all'
                  ? 'border-transparent text-slate-900'
                  : lightMode
                    ? 'border-slate-200 text-slate-600'
                    : 'border-slate-600 text-slate-300'
              }`}
              style={subscriberFilter === 'all' ? { backgroundColor: BRAND } : undefined}
            >
              Lista
            </button>
            <button
              type="button"
              onClick={() => setSubscriberFilter('attention')}
              className={`rounded-lg border px-3 py-1.5 text-[11px] font-bold uppercase ${
                subscriberFilter === 'attention'
                  ? 'border-transparent text-slate-900'
                  : lightMode
                    ? 'border-slate-200 text-slate-600'
                    : 'border-slate-600 text-slate-300'
              }`}
              style={subscriberFilter === 'attention' ? { backgroundColor: BRAND } : undefined}
            >
              Precisam atenção ({attentionRows.length})
            </button>
          </div>

          {filteredSubscribers.length === 0 ? (
            <p className="text-sm text-slate-400">Nenhum assinante encontrado com esses filtros.</p>
          ) : (
            <div className="grid gap-4 md:grid-cols-2 md:items-start">
              <div className="space-y-2">
                <p className={`text-[11px] leading-relaxed ${lightMode ? 'text-slate-500' : 'text-slate-400'}`}>
                  Toque em um assinante para ver detalhes e ajustar saldo.
                </p>
                {filteredSubscribers.map(({ row: subscriber, issues }) => {
                  const selected = selectedSubscriber?.row.id === subscriber.id
                  const cycleOpen = subscriber.cycleOpen ?? Boolean(subscriber.cycleEndsAt)
                  return (
                    <button
                      key={subscriber.id}
                      type="button"
                      onClick={() => setSelectedSubscriberId(subscriber.id)}
                      className={`w-full rounded-2xl border p-3 text-left transition ${card} ${
                        selected
                          ? 'ring-2 ring-[color-mix(in_srgb,var(--brand,#d5a85c)_55%,transparent)]'
                          : issues.length
                            ? lightMode
                              ? 'border-amber-200'
                              : 'border-amber-500/40'
                            : ''
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className={`truncate font-bold ${lightMode ? 'text-slate-900' : 'text-white'}`}>
                            {subscriber.customer}
                          </p>
                          <p className={`truncate text-xs ${lightMode ? 'text-slate-500' : 'text-slate-400'}`}>
                            {subscriber.name} · {subscriber.status}
                          </p>
                        </div>
                        {issues.length > 0 ? (
                          <span
                            className={`shrink-0 rounded-full px-2 py-0.5 text-[9px] font-bold uppercase ${
                              lightMode ? 'bg-amber-100 text-amber-800' : 'bg-amber-500/20 text-amber-200'
                            }`}
                          >
                            Atenção
                          </span>
                        ) : null}
                      </div>
                      <p className={`mt-1 text-[11px] ${lightMode ? 'text-slate-500' : 'text-slate-400'}`}>
                        {cycleOpen && subscriber.cycleEndsAt
                          ? `Ciclo até ${new Date(subscriber.cycleEndsAt).toLocaleDateString('pt-BR')}`
                          : 'Sem ciclo aberto'}
                        {subscriber.paymentStatus ? ` · pag. ${subscriber.paymentStatus}` : ''}
                      </p>
                    </button>
                  )
                })}
              </div>

              <aside className={`rounded-2xl border p-4 md:sticky md:top-4 ${card}`}>
                {selectedSubscriber ? (
                  (() => {
                    const { row: subscriber, issues } = selectedSubscriber
                    const cycleOpen = subscriber.cycleOpen ?? Boolean(subscriber.cycleEndsAt)
                    const granted = subscriber.benefits.reduce((s, b) => s + (Number(b.granted) || 0), 0)
                    const used = subscriber.benefits.reduce((s, b) => s + (Number(b.consumed) || 0), 0)
                    const pct = granted > 0 ? Math.min(100, Math.round((used / granted) * 100)) : 0
                    return (
                      <div className="space-y-4">
                        <div>
                          <p className={`text-[10px] font-bold uppercase tracking-wide ${lightMode ? 'text-slate-500' : 'text-slate-400'}`}>
                            Detalhes do assinante
                          </p>
                          <h4 className={`mt-1 text-lg font-bold ${lightMode ? 'text-slate-900' : 'text-white'}`}>
                            {subscriber.customer}
                          </h4>
                          <p className={`text-sm ${lightMode ? 'text-slate-500' : 'text-slate-400'}`}>
                            {subscriber.name}
                            {subscriber.phone ? ` · ${subscriber.phone}` : ''}
                          </p>
                        </div>

                        <div className="flex flex-wrap gap-1.5">
                          <span
                            className="rounded-full px-2.5 py-1 text-[10px] font-bold uppercase text-slate-900"
                            style={{ backgroundColor: BRAND }}
                          >
                            {subscriber.status}
                          </span>
                          <span
                            className={`rounded-full px-2.5 py-1 text-[10px] font-bold uppercase ${
                              lightMode ? 'bg-slate-100 text-slate-700' : 'bg-slate-800 text-slate-200'
                            }`}
                          >
                            Pag. {subscriber.paymentStatus || '—'}
                          </span>
                        </div>

                        {issues.length > 0 ? (
                          <ul className="flex flex-wrap gap-1.5">
                            {issues.map((issue) => (
                              <li
                                key={issue}
                                className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                                  lightMode ? 'bg-amber-50 text-amber-800' : 'bg-amber-500/10 text-amber-100'
                                }`}
                              >
                                <AlertTriangle className="size-3" /> {issue}
                              </li>
                            ))}
                          </ul>
                        ) : null}

                        <div className={`rounded-xl border p-3 text-xs ${lightMode ? 'border-slate-100' : 'border-slate-600'}`}>
                          <p className={lightMode ? 'text-slate-500' : 'text-slate-400'}>
                            {cycleOpen && subscriber.cycleEndsAt
                              ? `Ciclo até ${new Date(subscriber.cycleEndsAt).toLocaleString('pt-BR')}`
                              : 'Sem ciclo aberto'}
                            {!cycleOpen ? ' · ciclo encerrado / não renovado' : ''}
                            {subscriber.cancelRenewalAt ? ' · renovação cancelada' : ''}
                          </p>
                          {granted > 0 ? (
                            <div className="mt-2">
                              <div className="mb-1 flex justify-between text-[11px]">
                                <span className={lightMode ? 'text-slate-500' : 'text-slate-400'}>Uso do ciclo</span>
                                <span className="font-semibold">{pct}% ({used}/{granted})</span>
                              </div>
                              <div className={`h-1.5 overflow-hidden rounded-full ${lightMode ? 'bg-slate-100' : 'bg-slate-800'}`}>
                                <div
                                  className="h-full rounded-full transition-all"
                                  style={{ width: `${pct}%`, backgroundColor: BRAND }}
                                />
                              </div>
                            </div>
                          ) : null}
                        </div>

                        <div>
                          <p className={`mb-2 text-[10px] font-bold uppercase tracking-wide ${lightMode ? 'text-slate-500' : 'text-slate-400'}`}>
                            Benefícios
                          </p>
                          {cycleOpen && subscriber.benefits.length > 0 ? (
                            <ul className="space-y-2">
                              {subscriber.benefits.map((benefit) => {
                                const label = benefitLabel(benefit)
                                const isCompanion =
                                  benefit.serviceId === COMPANION_SERVICE_ID || benefit.kind === 'COMPANION'
                                const displayLabel = isCompanion ? 'Acompanhamento' : label
                                return (
                                  <li
                                    key={benefit.serviceId}
                                    className={`rounded-xl border px-3 py-2 text-xs ${
                                      lightMode ? 'border-slate-200' : 'border-slate-600'
                                    }`}
                                  >
                                    <p className={`font-semibold ${lightMode ? 'text-slate-800' : 'text-slate-100'}`}>
                                      {displayLabel}
                                    </p>
                                    <p className={`mt-0.5 ${lightMode ? 'text-slate-500' : 'text-slate-400'}`}>
                                      Disp. {Number(benefit.available) || 0} · Res. {Number(benefit.reserved) || 0} ·
                                      Uso {Number(benefit.consumed) || 0}
                                      {(Number(benefit.forfeited) || 0) > 0
                                        ? ` · Venc. ${Number(benefit.forfeited) || 0}`
                                        : ''}
                                    </p>
                                    <div className="mt-2 flex gap-1.5">
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setAdjustError('')
                                          setAdjustReason('')
                                          setAdjustTarget({
                                            subscriberId: subscriber.id,
                                            serviceId: benefit.serviceId,
                                            label: displayLabel,
                                            delta: -1,
                                          })
                                        }}
                                        className="rounded-lg border border-rose-400/40 px-2.5 py-1 text-[11px] font-bold text-rose-400"
                                      >
                                        −1
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setAdjustError('')
                                          setAdjustReason('')
                                          setAdjustTarget({
                                            subscriberId: subscriber.id,
                                            serviceId: benefit.serviceId,
                                            label: displayLabel,
                                            delta: 1,
                                          })
                                        }}
                                        className="rounded-lg border border-emerald-400/40 px-2.5 py-1 text-[11px] font-bold text-emerald-400"
                                      >
                                        +1
                                      </button>
                                    </div>
                                  </li>
                                )
                              })}
                            </ul>
                          ) : (
                            <p className="text-xs text-amber-400">
                              Sem benefícios ajustáveis neste momento (ciclo encerrado ou pendente).
                            </p>
                          )}
                        </div>
                      </div>
                    )
                  })()
                ) : (
                  <p className="text-sm text-slate-400">Selecione um assinante na lista.</p>
                )}
              </aside>
            </div>
          )}
        </div>
      )}

      {adjustTarget ? (
        <AdminModal
          title={adjustTarget.delta > 0 ? `Adicionar +1 · ${adjustTarget.label}` : `Remover −1 · ${adjustTarget.label}`}
          onClose={() => {
            if (!adjustSaving) {
              setAdjustTarget(null)
              setAdjustReason('')
              setAdjustError('')
            }
          }}
          lightMode={lightMode}
        >
          <div className="space-y-3">
            <p className={`text-sm ${lightMode ? 'text-slate-600' : 'text-slate-300'}`}>
              Informe o motivo do ajuste (obrigatório).
            </p>
            <input
              autoFocus
              value={adjustReason}
              onChange={(event) => setAdjustReason(event.target.value)}
              placeholder="Ex.: cortesia, correção de saldo…"
              className={inputClass(lightMode)}
            />
            {adjustError ? <p className="text-xs font-semibold text-rose-400">{adjustError}</p> : null}
            <div className="flex justify-end gap-2 pt-1">
              <AdminButton
                type="button"
                variant="ghost"
                disabled={adjustSaving}
                onClick={() => {
                  setAdjustTarget(null)
                  setAdjustReason('')
                  setAdjustError('')
                }}
              >
                Cancelar
              </AdminButton>
              <AdminButton type="button" disabled={adjustSaving} onClick={() => void submitAdjust()}>
                {adjustSaving ? 'Salvando...' : 'Confirmar'}
              </AdminButton>
            </div>
          </div>
        </AdminModal>
      ) : null}
      {confirmDialog}
    </div>
  )
}
