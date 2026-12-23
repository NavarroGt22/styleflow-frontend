import { authFetch } from '@/lib/api'
import { apiUrl } from '@/lib/config'
import { normalizeLockReason, type BillingLockReason } from './billing-lock'

/**
 * Cobrança da plataforma (trial, mensalidade, PIX).
 * Todos os caminhos passam por apiUrl → `${NEXT_PUBLIC_API_URL}/api/v1/...`.
 */
export const BILLING_ENDPOINTS = {
  signup: '/public/signup',
  status: '/admin/billing/status',
  choosePlan: '/admin/billing/choose-plan',
  pix: '/admin/billing/pix',
  pixPayment: (paymentId: string) => `/admin/billing/pix/${encodeURIComponent(paymentId)}`,
} as const

export type PaidPlanLevel = 'PRO' | 'ENTERPRISE'

export type BillingPlan = { level: PaidPlanLevel; price: number; maxStaff: number }

export type BillingInvoice = {
  periodMonth: string
  amountDue: number
  amountPaid: number
  status: 'PENDING' | 'PARTIAL' | 'PAID' | 'OVERDUE'
  dueDate: string
  daysUntilDue: number
}

export type BillingStatus = {
  level: string
  monthlyFee: number
  trial: { active: boolean; endsAt: string | null; daysLeft: number }
  invoice: BillingInvoice | null
  locked: boolean
  lockReason: BillingLockReason | null
  showDueWarning: boolean
  pixKey: string | null
  plans: BillingPlan[]
}

export type PixCharge = {
  paymentId: string
  amount: number
  qrCode: string
  qrCodeBase64: string
  expiresAt: string | null
  status: string
}

export type PixPaymentStatus = { status: string; paid: boolean }

export const DEFAULT_BILLING_PLANS: BillingPlan[] = [
  { level: 'PRO', price: 110, maxStaff: 3 },
  { level: 'ENTERPRISE', price: 250, maxStaff: 20 },
]

export class BillingApiError extends Error {
  status: number
  code: string | null
  lockReason: BillingLockReason | null
  details: unknown

  constructor(message: string, status: number, body: Record<string, unknown>) {
    super(message)
    this.status = status
    this.code = typeof body.code === 'string' ? body.code : null
    this.lockReason = normalizeLockReason(body.lockReason)
    this.details = body.details
  }
}

async function readJson<T>(response: Response, fallbackMessage: string): Promise<T> {
  const body = (await response.json().catch(() => ({}))) as Record<string, unknown>
  if (!response.ok) {
    const message = typeof body.error === 'string' && body.error ? body.error : fallbackMessage
    throw new BillingApiError(message, response.status, body)
  }
  return body as T
}

function normalizeStatus(raw: Partial<BillingStatus>): BillingStatus {
  return {
    level: String(raw.level ?? ''),
    monthlyFee: Number(raw.monthlyFee ?? 0),
    trial: {
      active: Boolean(raw.trial?.active),
      endsAt: raw.trial?.endsAt ?? null,
      daysLeft: Number(raw.trial?.daysLeft ?? 0),
    },
    invoice: raw.invoice ?? null,
    locked: Boolean(raw.locked),
    lockReason: normalizeLockReason(raw.lockReason),
    showDueWarning: Boolean(raw.showDueWarning),
    pixKey: raw.pixKey ?? null,
    plans: Array.isArray(raw.plans) && raw.plans.length > 0 ? raw.plans : DEFAULT_BILLING_PLANS,
  }
}

export async function fetchBillingStatus(): Promise<BillingStatus> {
  const response = await authFetch(BILLING_ENDPOINTS.status)
  return normalizeStatus(await readJson<Partial<BillingStatus>>(response, 'Não foi possível carregar a cobrança.'))
}

export async function choosePlan(level: PaidPlanLevel): Promise<PixCharge> {
  const response = await authFetch(BILLING_ENDPOINTS.choosePlan, {
    method: 'POST',
    body: JSON.stringify({ level }),
  })
  return readJson(response, 'Não foi possível gerar o PIX do plano.')
}

export async function createPixCharge(): Promise<PixCharge> {
  const response = await authFetch(BILLING_ENDPOINTS.pix, { method: 'POST' })
  return readJson(response, 'Não foi possível gerar o PIX.')
}

export async function fetchPixPaymentStatus(paymentId: string): Promise<PixPaymentStatus> {
  const response = await authFetch(BILLING_ENDPOINTS.pixPayment(paymentId))
  const data = await readJson<Partial<PixPaymentStatus>>(response, 'Não foi possível consultar o PIX.')
  return { status: String(data.status ?? ''), paid: data.paid === true }
}

export type SignupPayload = {
  salonName: string
  ownerName: string
  phone: string
  email: string
  password: string
}

export type SignupResponse = {
  token: string
  refreshToken: string
  user: unknown
  salonSlug: string
  adminUrl: string
  clientUrl?: string
}

/** Cadastro público: sem token, mesmo endpoint-base do /auth/login. */
export async function signup(payload: SignupPayload): Promise<SignupResponse> {
  const response = await fetch(apiUrl(BILLING_ENDPOINTS.signup), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Custom-Host': window.location.host },
    body: JSON.stringify(payload),
  })
  return readJson(response, 'Não foi possível criar sua barbearia.')
}

export const PLAN_COPY: Record<PaidPlanLevel, { name: string; perks: (maxStaff: number) => string }> = {
  PRO: { name: 'Pro', perks: (maxStaff) => `Até ${maxStaff} barbeiros` },
  ENTERPRISE: { name: 'Empresa', perks: (maxStaff) => `Até ${maxStaff} barbeiros + assistente de IA` },
}

export function formatBRL(value: number): string {
  return value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
}

/** dd/mm sem deslocar fuso: datas `YYYY-MM-DD` são lidas como dia civil. */
export function formatDayMonth(value: string): string {
  const civil = value.match(/^(\d{4})-(\d{2})-(\d{2})/)
  if (civil && value.length <= 10) return `${civil[3]}/${civil[2]}`
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return date.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', timeZone: 'America/Sao_Paulo' })
}

/** Data de hoje (YYYY-MM-DD) no fuso de São Paulo. */
export function todayInSaoPaulo(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date())
}
