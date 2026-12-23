export type BillingLockReason = 'TRIAL_ENDED' | 'OVERDUE'

const BILLING_LOCKED_EVENT = 'mcj:billing-locked'

export function normalizeLockReason(value: unknown): BillingLockReason | null {
  return value === 'TRIAL_ENDED' || value === 'OVERDUE' ? value : null
}

/** Avisa o painel que a API recusou a chamada por cobrança (code BILLING_LOCKED). */
export function notifyBillingLocked(lockReason: BillingLockReason | null) {
  if (typeof window === 'undefined') return
  window.dispatchEvent(new CustomEvent(BILLING_LOCKED_EVENT, { detail: { lockReason } }))
}

export function subscribeToBillingLocked(
  listener: (lockReason: BillingLockReason | null) => void,
): () => void {
  const handler = (event: Event) => {
    const detail = (event as CustomEvent<{ lockReason?: unknown }>).detail
    listener(normalizeLockReason(detail?.lockReason))
  }
  window.addEventListener(BILLING_LOCKED_EVENT, handler)
  return () => window.removeEventListener(BILLING_LOCKED_EVENT, handler)
}

/** 402/403 com code BILLING_LOCKED: o status HTTP varia, o code é a fonte da verdade. */
export async function detectBillingLock(response: Response): Promise<void> {
  if (response.status !== 402 && response.status !== 403) return
  try {
    const body = (await response.clone().json()) as { code?: unknown; lockReason?: unknown }
    if (body?.code === 'BILLING_LOCKED') notifyBillingLocked(normalizeLockReason(body.lockReason))
  } catch {
    /* corpo não-JSON: não é bloqueio de cobrança */
  }
}
