'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { BillingApiError, fetchBillingStatus, DEFAULT_BILLING_PLANS, type BillingStatus } from '@/lib/admin/billing'

const REFRESH_MIN_INTERVAL_MS = 5 * 60 * 1000

const LOCKED_FALLBACK: BillingStatus = {
  level: '',
  monthlyFee: 0,
  trial: { active: false, endsAt: null, daysLeft: 0 },
  invoice: null,
  locked: true,
  lockReason: null,
  showDueWarning: false,
  pixKey: null,
  plans: DEFAULT_BILLING_PLANS,
}

/** Status de cobrança do dono: carrega ao abrir e ao voltar para a aba (no máximo a cada 5 min). */
export function useBillingStatus(enabled: boolean) {
  const [status, setStatus] = useState<BillingStatus | null>(null)
  const lastFetchAt = useRef(0)
  const inFlight = useRef(false)
  const forceQueued = useRef(false)

  const refresh = useCallback(
    async function run(force = false): Promise<void> {
      if (!enabled) return
      if (inFlight.current) {
        if (force) forceQueued.current = true
        return
      }
      if (!force && Date.now() - lastFetchAt.current < REFRESH_MIN_INTERVAL_MS) return
      inFlight.current = true
      lastFetchAt.current = Date.now()
      try {
        setStatus(await fetchBillingStatus())
      } catch (err) {
        if (err instanceof BillingApiError && err.code === 'BILLING_LOCKED') {
          setStatus((current) => ({ ...(current ?? LOCKED_FALLBACK), locked: true, lockReason: err.lockReason }))
        }
        // Outros erros (API antiga sem /admin/billing, rede): painel segue sem banner.
      } finally {
        inFlight.current = false
      }
      if (forceQueued.current) {
        forceQueued.current = false
        await run(true)
      }
    },
    [enabled],
  )

  useEffect(() => {
    if (!enabled) return
    void refresh(true)
    const onFocus = () => {
      if (document.visibilityState === 'visible') void refresh()
    }
    window.addEventListener('focus', onFocus)
    document.addEventListener('visibilitychange', onFocus)
    return () => {
      window.removeEventListener('focus', onFocus)
      document.removeEventListener('visibilitychange', onFocus)
    }
  }, [enabled, refresh])

  return { status, refresh }
}
