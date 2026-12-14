import { authFetch } from '@/lib/api'
import type {
  Appointment,
  CanceledAppointmentsResult,
  CustomersListResponse,
  FinancialDailySeries,
  FinancialDashboard,
  FinancialServicesReport,
  FinancialSummary,
  LoyaltyReward,
  LoyaltyRewardType,
  MyProfessionalProfile,
  Product,
  Professional,
  ProfessionalWhatsAppMine,
  ProfessionalWhatsAppUpdate,
  QueueControlState,
  QueueSession,
  SalonSettings,
  Service,
} from './types'

function errorWithStatus(message: string, status: number): Error {
  const err = new Error(message) as Error & { status?: number }
  err.status = status
  return err
}

async function parseJson<T>(response: Response): Promise<T> {
  const raw = await response.text()
  let data: unknown = null
  if (raw) {
    try {
      data = JSON.parse(raw)
    } catch {
      data = null
    }
  }
  if (!response.ok) {
    const payload = (data || {}) as { error?: string; details?: unknown; status?: number }
    if (payload.details && Array.isArray(payload.details)) {
      const first = payload.details[0] as { message?: string; path?: (string | number)[] }
      const field = first?.path?.join('.') || 'campo'
      throw errorWithStatus(
        first?.message ? `${field}: ${first.message}` : payload.error || 'Erro na requisição.',
        response.status,
      )
    }
    if (response.status === 502) {
      throw errorWithStatus(
        payload.error ||
          'Gateway WhatsApp (n8n/Evolution) retornou erro 502. Confira a instance e as execuções do workflow no n8n.',
        502,
      )
    }
    throw errorWithStatus(payload.error || raw || 'Erro na requisição.', response.status)
  }
  return (data ?? {}) as T
}

export function mapService(item: Record<string, unknown>): Service {
  return {
    id: String(item.id),
    name: String(item.name ?? ''),
    // Catálogos antigos guardavam a categoria em description; o campo próprio tem prioridade.
    category: String(item.category || item.description || 'Geral'),
    duration: Number(item.duration ?? 30),
    price: Number(item.price ?? 0),
    active: item.isActive !== false,
    description: item.description ? String(item.description) : null,
    professionalNames: Array.isArray(item.professionalNames)
      ? (item.professionalNames as unknown[]).map(String)
      : [],
    professionalIds: Array.isArray(item.professionalIds)
      ? (item.professionalIds as unknown[]).map(String)
      : [],
    isMine: item.isMine === true,
    standaloneAllowed: item.standaloneAllowed !== false,
    addonAllowed: item.addonAllowed === true,
    comboItemServiceIds: Array.isArray(item.comboItemServiceIds)
      ? (item.comboItemServiceIds as unknown[]).map(String)
      : [],
    addonHostServiceIds: Array.isArray(item.addonHostServiceIds)
      ? (item.addonHostServiceIds as unknown[]).map(String)
      : [],
    isDefaultCutAddon: item.isDefaultCutAddon === true,
  }
}

export async function fetchServices(salonId: string): Promise<Service[]> {
  const response = await authFetch(`/services/manage/${salonId}`)
  const data = await parseJson<Record<string, unknown>[]>(response)
  return Array.isArray(data) ? data.map(mapService) : []
}

export async function createService(payload: {
  salonId: string
  name: string
  price: number
  duration: number
  description?: string
  category?: string
  professionalId?: string
  standaloneAllowed?: boolean
  addonAllowed?: boolean
  isDefaultCutAddon?: boolean
  comboItemServiceIds?: string[]
  addonHostServiceIds?: string[]
}): Promise<Service> {
  const response = await authFetch('/services', {
    method: 'POST',
    body: JSON.stringify({ ...payload, isActive: true }),
  })
  return mapService(await parseJson(response))
}

export async function updateService(
  id: string,
  payload: {
    name?: string
    price?: number
    duration?: number
    description?: string
    category?: string
    isActive?: boolean
    standaloneAllowed?: boolean
    addonAllowed?: boolean
    isDefaultCutAddon?: boolean
    comboItemServiceIds?: string[]
    addonHostServiceIds?: string[]
  },
): Promise<Service> {
  const response = await authFetch(`/services/${id}`, {
    method: 'PUT',
    body: JSON.stringify(payload),
  })
  return mapService(await parseJson(response))
}

export async function deleteService(id: string): Promise<void> {
  const response = await authFetch(`/services/${id}`, { method: 'DELETE' })
  if (!response.ok) {
    const data = await response.json().catch(() => ({}))
    throw new Error(data.error || 'Não foi possível excluir o serviço.')
  }
}

export async function fetchMyProfessionalProfile(): Promise<MyProfessionalProfile> {
  const response = await authFetch('/professionals/me/profile')
  return parseJson(response)
}

export async function updateMySchedule(payload: {
  dayHours?: Record<string, { open: string; close: string }>
  workStart?: string
  workEnd?: string
  bookingCalendarMode?: 'WEEK' | 'TODAY'
}): Promise<MyProfessionalProfile> {
  const response = await authFetch('/professionals/me/schedule', {
    method: 'PUT',
    body: JSON.stringify(payload),
  })
  const data = await parseJson<{ profile: MyProfessionalProfile }>(response)
  return data.profile
}

/** Preferência do barbeiro logado — NÃO altera o padrão do salão. */
export async function updateMyAttendanceMode(
  attendanceMode: 'INHERIT' | 'SCHEDULE' | 'QUEUE',
): Promise<{
  attendanceMode: 'INHERIT' | 'SCHEDULE' | 'QUEUE'
  effectiveMode: 'SCHEDULE' | 'QUEUE'
  salonQueueMode: boolean
  message?: string
  conflicts?: {
    futureAppointments: number
    activeQueueEntries: number
  }
}> {
  const response = await authFetch('/professionals/me/attendance-mode', {
    method: 'PUT',
    body: JSON.stringify({ attendanceMode }),
  })
  return parseJson(response)
}

export async function fetchAppointments(salonId: string): Promise<Appointment[]> {
  const response = await authFetch(`/appointments/salon/${salonId}`)
  return parseJson(response)
}

export async function fetchCanceledAppointments(
  salonId: string,
  filters: { date: string; professionalId?: string },
): Promise<CanceledAppointmentsResult> {
  const params = new URLSearchParams({ date: filters.date })
  if (filters.professionalId) params.set('professionalId', filters.professionalId)
  const response = await authFetch(`/appointments/salon/${salonId}/canceled?${params.toString()}`)
  return parseJson(response)
}

export async function updateAppointmentStatus(id: string, status: string): Promise<void> {
  const response = await authFetch(`/appointments/${id}/status`, {
    method: 'PATCH',
    body: JSON.stringify({ status }),
  })
  await parseJson(response)
}

export async function markAppointmentPaid(appointmentId: string): Promise<{
  status: 'PAID'
  appointmentId: string
  paidAt: string
  amount: number | null
}> {
  const response = await authFetch(`/appointments/${appointmentId}/mark-paid`, { method: 'POST' })
  const data = (await response.json().catch(() => ({}))) as {
    status?: string
    appointmentId?: string
    paidAt?: string | null
    amount?: number | null
    code?: string
    error?: string
  }
  if (response.status === 409 && data.code === 'ALREADY_PAID') {
    return {
      status: 'PAID',
      appointmentId: data.appointmentId || appointmentId,
      paidAt: data.paidAt || new Date().toISOString(),
      amount: data.amount ?? null,
    }
  }
  if (!response.ok) {
    const err = errorWithStatus(data.error || 'Não foi possível registrar o pagamento.', response.status) as Error & {
      code?: string
    }
    err.code = data.code
    throw err
  }
  return {
    status: 'PAID',
    appointmentId: data.appointmentId || appointmentId,
    paidAt: data.paidAt || new Date().toISOString(),
    amount: data.amount ?? null,
  }
}

/** Recebe o restante no balcão (agenda). Não altera status de presença. */
export async function collectRemainingAppointment(
  appointmentId: string,
  payload: {
    method: 'PIX' | 'CREDIT_CARD' | 'DEBIT_CARD' | 'CASH'
    amountCents?: number
    idempotencyKey: string
  },
): Promise<{
  newlyCreated: boolean
  amountPaidCents: number
  balanceCents: number
  paymentStatus: string
}> {
  const response = await authFetch(`/appointments/${appointmentId}/collect-remaining`, {
    method: 'POST',
    body: JSON.stringify(payload),
  })
  return parseJson(response)
}

/**
 * Registra reembolso Pix (ou outro método) feito fora do Mercado Pago.
 * Só grava no ledger — nunca chama refund do gateway.
 */
export async function registerAppointmentRefund(
  appointmentId: string,
  payload: {
    amountCents: number
    refundedAt: string
    method?: 'PIX' | 'CREDIT_CARD' | 'DEBIT_CARD' | 'CASH'
    notes?: string | null
    receiptUrl?: string | null
    idempotencyKey: string
  },
): Promise<{
  recordId: string
  newlyCreated: boolean
  amountRefundedCents: number
  occurredAt: string
  paymentSummary: {
    totalCents: number
    receivedCents: number
    balanceCents: number
    situation: string
  }
}> {
  const response = await authFetch(`/appointments/${appointmentId}/refunds`, {
    method: 'POST',
    body: JSON.stringify(payload),
  })
  return parseJson(response)
}

export async function blockAppointment(payload: {
  salonId: string
  professionalId: string
  startTime: string
  endTime: string
}): Promise<void> {
  const response = await authFetch('/appointments/block', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
  await parseJson(response)
}

/** Corte avulso presencial: COMPLETED + financeiro na hora (sem telefone / fila / slot). */
export async function createWalkInAppointment(payload: {
  salonId: string
  serviceId?: string
  serviceIds?: string[]
  name: string
  paymentMethod?: 'PIX' | 'CREDIT_CARD' | 'DEBIT_CARD' | 'CASH'
  professionalId?: string
}): Promise<Appointment> {
  const response = await authFetch('/appointments/walk-in', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
  return parseJson(response)
}

export async function completeAppointment(
  id: string,
  finalPrice: number,
  paymentMethod = 'PIX',
  products?: Array<{ productId: string; quantity: number }>,
): Promise<void> {
  const response = await authFetch(`/appointments/${id}/complete`, {
    method: 'PUT',
    body: JSON.stringify({ finalPrice, paymentMethod, products: products ?? [] }),
  })
  await parseJson(response)
}

export async function fetchFinancials(
  salonId: string,
  range?: { from?: string; to?: string },
): Promise<FinancialDashboard> {
  const params = new URLSearchParams()
  if (range?.from) params.set('from', range.from)
  if (range?.to) params.set('to', range.to)
  const qs = params.toString()
  const response = await authFetch(`/financials/salon/${salonId}${qs ? `?${qs}` : ''}`)
  return parseJson(response)
}

function reportQuery(filters: {
  from?: string
  to?: string
  month?: string
  professionalId?: string
  appointmentStatus?: string
  paymentStatus?: string
  method?: string
}) {
  const params = new URLSearchParams()
  if (filters.from) params.set('from', filters.from)
  if (filters.to) params.set('to', filters.to)
  if (filters.month) params.set('month', filters.month)
  if (filters.professionalId) params.set('professionalId', filters.professionalId)
  if (filters.appointmentStatus) params.set('appointmentStatus', filters.appointmentStatus)
  if (filters.paymentStatus) params.set('paymentStatus', filters.paymentStatus)
  if (filters.method) params.set('method', filters.method)
  const qs = params.toString()
  return qs ? `?${qs}` : ''
}

export async function fetchFinancialSummary(
  salonId: string,
  filters: {
    from?: string
    to?: string
    professionalId?: string
    appointmentStatus?: string
    paymentStatus?: string
    method?: string
  },
): Promise<FinancialSummary> {
  const response = await authFetch(`/financials/salon/${salonId}/summary${reportQuery(filters)}`)
  return parseJson(response)
}

export async function fetchFinancialDaily(
  salonId: string,
  filters: { month: string; professionalId?: string },
): Promise<FinancialDailySeries> {
  const response = await authFetch(`/financials/salon/${salonId}/daily${reportQuery(filters)}`)
  return parseJson(response)
}

export async function fetchFinancialServices(
  salonId: string,
  filters: { from?: string; to?: string; professionalId?: string },
): Promise<FinancialServicesReport> {
  const response = await authFetch(`/financials/salon/${salonId}/services${reportQuery(filters)}`)
  return parseJson(response)
}

export async function closeFinancialRegister(salonId: string): Promise<void> {
  const response = await authFetch(`/financials/salon/${salonId}/close`, { method: 'POST' })
  await parseJson(response)
}

/** Barbeiros bookable (agenda / booking). */
export async function fetchProfessionals(salonId: string): Promise<Professional[]> {
  const response = await authFetch(`/professionals/${salonId}`)
  return parseJson(response)
}

/** Equipe completa incluindo Atendimento. */
export async function fetchSalonStaff(salonId: string): Promise<Professional[]> {
  const response = await authFetch(`/professionals/salon/${salonId}/staff`)
  return parseJson(response)
}

export async function createProfessional(payload: {
  salonId: string
  name: string
  email: string
  phone?: string
  staffKind?: 'BARBER' | 'RECEPTIONIST'
  commissionRate?: number
  workStart?: string
  workEnd?: string
  prepMinutes?: number
  password?: string
}): Promise<void> {
  const response = await authFetch('/professionals', {
    method: 'POST',
    body: JSON.stringify({
      ...payload,
      staffKind: payload.staffKind || 'BARBER',
      workStart: payload.workStart || '09:00',
      workEnd: payload.workEnd || '18:00',
    }),
  })
  await parseJson(response)
}

export async function updateProfessional(
  id: string,
  payload: {
    name?: string
    phone?: string
    commissionRate?: number
    workStart?: string
    workEnd?: string
    prepMinutes?: number
    password?: string
  },
): Promise<void> {
  const response = await authFetch(`/professionals/${id}`, {
    method: 'PUT',
    body: JSON.stringify(payload),
  })
  await parseJson(response)
}

export async function deleteProfessional(id: string): Promise<void> {
  const response = await authFetch(`/professionals/${id}`, { method: 'DELETE' })
  if (!response.ok) {
    const data = await response.json().catch(() => ({}))
    throw new Error(data.error || 'Não foi possível remover o profissional.')
  }
}

export async function openQueueSession(professionalId: string, date: string): Promise<QueueSession> {
  const response = await authFetch('/queue/session', {
    method: 'POST',
    body: JSON.stringify({ professionalId, date }),
  })
  return parseJson(response)
}

export async function fetchQueueSession(sessionId: string): Promise<QueueSession> {
  const response = await authFetch(`/queue/${sessionId}`)
  return parseJson(response)
}

export async function startNextInQueue(sessionId: string): Promise<void> {
  const response = await authFetch(`/queue/${sessionId}/start`, { method: 'POST' })
  await parseJson(response)
}

export async function reorderQueueEntry(
  sessionId: string,
  entryId: string,
  newPosition: number,
  reason?: string,
): Promise<void> {
  const response = await authFetch(`/queue/${sessionId}/reorder`, {
    method: 'POST',
    body: JSON.stringify({ entryId, newPosition, reason }),
  })
  await parseJson(response)
}

export async function skipQueueEntry(entryId: string, reason?: string): Promise<void> {
  const response = await authFetch(`/queue/entries/${entryId}/skip`, {
    method: 'POST',
    body: JSON.stringify({ reason }),
  })
  await parseJson(response)
}

export async function addWalkInToQueue(
  sessionId: string,
  payload: { name: string; phone?: string; serviceId?: string; serviceIds?: string[] },
): Promise<void> {
  const response = await authFetch(`/queue/${sessionId}/walkin`, {
    method: 'POST',
    body: JSON.stringify(payload),
  })
  await parseJson(response)
}

async function postQueueControl(
  sessionId: string,
  action: 'close' | 'reopen' | 'pause' | 'resume',
): Promise<QueueControlState> {
  const response = await authFetch(`/queue/${sessionId}/${action}`, { method: 'POST' })
  return parseJson(response)
}

export function closeQueueSession(sessionId: string): Promise<QueueControlState> {
  return postQueueControl(sessionId, 'close')
}

export function reopenQueueSession(sessionId: string): Promise<QueueControlState> {
  return postQueueControl(sessionId, 'reopen')
}

export function pauseQueueSession(sessionId: string): Promise<QueueControlState> {
  return postQueueControl(sessionId, 'pause')
}

export function resumeQueueSession(sessionId: string): Promise<QueueControlState> {
  return postQueueControl(sessionId, 'resume')
}

export async function fetchSalon(salonId: string): Promise<SalonSettings> {
  const response = await authFetch(`/establishments/${salonId}`)
  return parseJson(response)
}

export async function updateSalon(salonId: string, data: Record<string, unknown>): Promise<SalonSettings> {
  const response = await authFetch(`/establishments/${salonId}`, {
    method: 'PUT',
    body: JSON.stringify(data),
  })
  const payload = await parseJson<SalonSettings & { establishment?: SalonSettings }>(response)
  return payload.establishment ?? payload
}

/** E-mail PIX em claro. Só o OWNER; o valor fica só na memória de quem revelou. */
export async function revealSalonPixKey(salonId: string): Promise<{ pixKeyEmail: string | null }> {
  const response = await authFetch(`/establishments/${salonId}/pix-key`)
  if (response.status === 503) {
    throw errorWithStatus('Chave PIX indisponível no servidor, tente mais tarde', 503)
  }
  return parseJson(response)
}

export async function testSalonWhatsApp(
  salonId: string,
  phone: string
): Promise<{ message: string; phone: string; gatewayStatus: number }> {
  const response = await authFetch(`/establishments/${salonId}/whatsapp/test`, {
    method: 'POST',
    body: JSON.stringify({ phone }),
  })
  return parseJson(response)
}

export async function sendSalonWhatsAppManual(
  salonId: string,
  phone: string,
  message: string
): Promise<{ message: string; phone: string; gatewayStatus: number; info?: string }> {
  const response = await authFetch(`/establishments/${salonId}/whatsapp/send`, {
    method: 'POST',
    body: JSON.stringify({ phone, message }),
  })
  return parseJson(response)
}

export async function broadcastSalonWhatsApp(
  salonId: string,
  payload: { message: string; target: 'group' | 'all'; groupId?: string }
): Promise<{
  ok: boolean
  info: string
  total: number
  sent: number
  failed: number
  errors?: string[]
}> {
  const response = await authFetch(`/establishments/${salonId}/whatsapp/broadcast`, {
    method: 'POST',
    body: JSON.stringify(payload),
  })
  return parseJson(response)
}

export type WhatsAppDispatchRow = {
  id: string
  source: 'GENERAL' | 'QUEUE'
  event: string
  eventLabel: string
  ok: boolean
  reason: string | null
  /** Número completo (dígitos) quando o admin pode ver. */
  toPhone?: string | null
  toPhoneMasked: string | null
  senderInstance: string | null
  senderSource: string | null
  waitingPosition: number | null
  createdAt: string
}

export type WhatsAppDispatchesResponse = {
  dispatches: WhatsAppDispatchRow[]
  summary: { total: number; failed: number; ok: number }
}

export async function fetchSalonWhatsAppDispatches(
  salonId: string,
  opts?: { limit?: number; onlyFailures?: boolean },
): Promise<WhatsAppDispatchesResponse> {
  const params = new URLSearchParams()
  if (opts?.limit != null) params.set('limit', String(opts.limit))
  if (opts?.onlyFailures) params.set('onlyFailures', '1')
  const qs = params.toString()
  const response = await authFetch(
    `/establishments/${salonId}/whatsapp/dispatches${qs ? `?${qs}` : ''}`,
  )
  return parseJson(response)
}

export type EvolutionWhatsAppStatus = {
  configured: boolean
  connected: boolean
  /** Número da sessão ativa na Evolution (não é o campo cadastrado no formulário). */
  connectedPhone?: string | null
  state: 'open' | 'close' | 'connecting' | 'unknown'
  instanceName: string | null
  label: string
  qrBase64?: string | null
  pairingCode?: string | null
}

export async function fetchEvolutionWhatsAppStatus(
  salonId: string
): Promise<EvolutionWhatsAppStatus> {
  const response = await authFetch(`/establishments/${salonId}/whatsapp/evolution/status`)
  return parseJson(response)
}

export async function connectEvolutionWhatsApp(
  salonId: string,
  phone?: string
): Promise<EvolutionWhatsAppStatus> {
  const response = await authFetch(`/establishments/${salonId}/whatsapp/evolution/connect`, {
    method: 'POST',
    body: JSON.stringify(phone ? { phone } : {}),
  })
  return parseJson(response)
}

export async function disconnectEvolutionWhatsApp(
  salonId: string
): Promise<EvolutionWhatsAppStatus> {
  const response = await authFetch(`/establishments/${salonId}/whatsapp/evolution/disconnect`, {
    method: 'POST',
  })
  return parseJson(response)
}

export async function fetchMyWhatsApp(): Promise<ProfessionalWhatsAppMine> {
  const response = await authFetch('/professionals/me/whatsapp')
  return parseJson(response)
}

export async function updateMyWhatsApp(
  data: ProfessionalWhatsAppUpdate,
): Promise<ProfessionalWhatsAppMine & { message?: string }> {
  const response = await authFetch('/professionals/me/whatsapp', {
    method: 'PUT',
    body: JSON.stringify(data),
  })
  return parseJson(response)
}

export async function fetchMyEvolutionWhatsAppStatus(): Promise<EvolutionWhatsAppStatus> {
  const response = await authFetch('/professionals/me/whatsapp/evolution/status')
  return parseJson(response)
}

export async function connectMyEvolutionWhatsApp(payload: {
  phone: string
  evolutionInstance?: string | null
}): Promise<EvolutionWhatsAppStatus> {
  const response = await authFetch('/professionals/me/whatsapp/evolution/connect', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
  return parseJson(response)
}

export async function disconnectMyEvolutionWhatsApp(): Promise<EvolutionWhatsAppStatus> {
  const response = await authFetch('/professionals/me/whatsapp/evolution/disconnect', {
    method: 'POST',
  })
  return parseJson(response)
}

export async function testMyWhatsApp(
  phone: string
): Promise<{ message: string; phone: string; gatewayStatus: number; instance?: string; source?: string }> {
  const response = await authFetch('/professionals/me/whatsapp/test', {
    method: 'POST',
    body: JSON.stringify({ phone }),
  })
  return parseJson(response)
}

export async function fetchProducts(salonId: string): Promise<Product[]> {
  const response = await authFetch(`/products/salon/${salonId}`)
  return parseJson(response)
}

export async function createProduct(payload: {
  salonId: string
  name: string
  price: number
  costPrice?: number
  stockQuantity: number
  minStockAlert?: number
  isReward?: boolean
}): Promise<Product> {
  const response = await authFetch('/products', {
    method: 'POST',
    body: JSON.stringify({
      ...payload,
      minStockAlert: payload.minStockAlert ?? 5,
      isReward: payload.isReward === true,
    }),
  })
  return parseJson(response)
}

export async function updateProduct(
  id: string,
  payload: {
    name?: string
    price?: number
    costPrice?: number | null
    stockQuantity?: number
    minStockAlert?: number
    isActive?: boolean
    isReward?: boolean
  },
): Promise<Product> {
  const response = await authFetch(`/products/${id}`, {
    method: 'PUT',
    body: JSON.stringify(payload),
  })
  return parseJson(response)
}

export async function softDeleteProduct(id: string): Promise<void> {
  const response = await authFetch(`/products/${id}`, { method: 'DELETE' })
  await parseJson(response)
}

export async function restockProduct(id: string, quantity: number): Promise<Product> {
  const response = await authFetch(`/products/${id}/restock`, {
    method: 'POST',
    body: JSON.stringify({ quantity }),
  })
  return parseJson(response)
}

export async function fetchCustomers(
  salonId: string,
  filters: { q?: string; groupId?: string; professionalId?: string; month?: string } = {},
): Promise<CustomersListResponse> {
  const params = new URLSearchParams()
  if (filters.q?.trim()) params.set('q', filters.q.trim())
  if (filters.groupId) params.set('groupId', filters.groupId)
  if (filters.professionalId) params.set('professionalId', filters.professionalId)
  if (filters.month) params.set('month', filters.month)
  const qs = params.toString()
  const response = await authFetch(`/customers/salon/${salonId}${qs ? `?${qs}` : ''}`)
  return parseJson(response)
}

export async function updateCustomer(
  customerId: string,
  payload: { name: string; phone?: string | null; salonId: string },
): Promise<{ id: string; name: string; phone?: string | null }> {
  const response = await authFetch(`/customers/${customerId}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  })
  return parseJson(response)
}

export async function fetchLoyaltyRewards(salonId: string): Promise<LoyaltyReward[]> {
  const response = await authFetch(`/loyalty/rewards/salon/${salonId}`)
  return parseJson(response)
}

export async function createLoyaltyReward(payload: {
  salonId: string
  title: string
  description?: string
  cutsRequired: number
  rewardType?: LoyaltyRewardType
  productId?: string | null
  groupId?: string | null
}): Promise<LoyaltyReward> {
  const response = await authFetch('/loyalty/rewards', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
  return parseJson(response)
}

export type ClientGroup = {
  id: string
  name: string
  color: string
  description?: string | null
  isActive: boolean
  sortOrder: number
  autoAssign: boolean
  criteriaType?: 'CUTS' | 'REWARDS' | null
  criteriaValue?: number | null
  resetMode: 'LIFETIME' | 'MONTHLY'
  _count?: { members: number; rewards: number }
  rewards?: LoyaltyReward[]
}

export type SalonCoupon = {
  id: string
  code: string
  name: string
  percentOff: number
  maxUsesTotal?: number | null
  maxUsesPerUser?: number | null
  isActive: boolean
  _count?: { redemptions: number }
}

export async function fetchClientGroups(salonId: string): Promise<ClientGroup[]> {
  const response = await authFetch(`/client-groups/salon/${salonId}`)
  return parseJson(response)
}

export async function createClientGroup(payload: Record<string, unknown>): Promise<ClientGroup> {
  const response = await authFetch('/client-groups', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
  return parseJson(response)
}

export async function updateClientGroup(id: string, payload: Record<string, unknown>): Promise<ClientGroup> {
  const response = await authFetch(`/client-groups/${id}`, {
    method: 'PUT',
    body: JSON.stringify(payload),
  })
  return parseJson(response)
}

export async function deleteClientGroup(id: string): Promise<void> {
  const response = await authFetch(`/client-groups/${id}`, { method: 'DELETE' })
  await parseJson(response)
}

export async function fetchCoupons(salonId: string): Promise<SalonCoupon[]> {
  const response = await authFetch(`/coupons/salon/${salonId}`)
  return parseJson(response)
}

export async function createCoupon(payload: Record<string, unknown>): Promise<SalonCoupon> {
  const response = await authFetch('/coupons', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
  return parseJson(response)
}

export async function updateCoupon(id: string, payload: Record<string, unknown>): Promise<SalonCoupon> {
  const response = await authFetch(`/coupons/${id}`, {
    method: 'PUT',
    body: JSON.stringify(payload),
  })
  return parseJson(response)
}

export async function deleteCoupon(id: string): Promise<void> {
  const response = await authFetch(`/coupons/${id}`, { method: 'DELETE' })
  await parseJson(response)
}

export async function updateLoyaltyReward(
  id: string,
  payload: {
    title?: string
    description?: string | null
    cutsRequired?: number
    rewardType?: LoyaltyRewardType
    productId?: string | null
    isActive?: boolean
  },
): Promise<LoyaltyReward> {
  const response = await authFetch(`/loyalty/rewards/${id}`, {
    method: 'PUT',
    body: JSON.stringify(payload),
  })
  return parseJson(response)
}

export async function deleteLoyaltyReward(id: string): Promise<void> {
  const response = await authFetch(`/loyalty/rewards/${id}`, { method: 'DELETE' })
  await parseJson(response)
}

export async function redeemLoyaltyEarn(earnId: string): Promise<void> {
  const response = await authFetch(`/loyalty/earns/${earnId}/redeem`, { method: 'POST' })
  await parseJson(response)
}

export async function sellProduct(payload: {
  salonId: string
  productId: string
  quantity: number
  paymentMethod?: string
  professionalId?: string | null
}): Promise<void> {
  const response = await authFetch('/products/sell', {
    method: 'POST',
    body: JSON.stringify({
      salonId: payload.salonId,
      productId: payload.productId,
      quantity: payload.quantity,
      paymentMethod: payload.paymentMethod || 'PIX',
      professionalId: payload.professionalId || undefined,
    }),
  })
  await parseJson(response)
}

export function normalizeInstagram(value: string): string {
  const trimmed = value.trim()
  if (!trimmed) return ''

  if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
    try {
      const parsed = new URL(trimmed)
      const host = parsed.hostname.replace(/^www\./, '')
      if (host === 'instagram.com') {
        const path = parsed.pathname.replace(/^\/+/, '').replace(/\/+$/, '')
        return path ? `https://www.instagram.com/${path}` : ''
      }
    } catch {
      return trimmed
    }
    return trimmed
  }

  const handle = trimmed.replace(/^@/, '').replace(/^\/+/, '')
  return handle ? `https://www.instagram.com/${handle}` : ''
}
