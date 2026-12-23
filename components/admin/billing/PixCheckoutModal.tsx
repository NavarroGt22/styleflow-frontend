'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { CheckCircle2, Clock, Copy, QrCode } from 'lucide-react'
import { AdminModal } from '@/components/admin/ui/AdminUi'
import {
  BillingApiError,
  PLAN_COPY,
  choosePlan,
  createPixCharge,
  fetchPixPaymentStatus,
  formatBRL,
  type PaidPlanLevel,
  type PixCharge,
} from '@/lib/admin/billing'
import { useCopyToClipboard } from './useCopyToClipboard'

const POLL_INTERVAL_MS = 4000
const PAID_STATUSES = new Set(['approved', 'paid'])

type PixRequest = { kind: 'plan'; level: PaidPlanLevel } | { kind: 'pay' }

export type PixCheckoutState =
  | { phase: 'idle' }
  | { phase: 'loading'; request: PixRequest }
  | { phase: 'ready'; request: PixRequest; charge: PixCharge }
  | { phase: 'paid'; request: PixRequest }
  | { phase: 'expired'; request: PixRequest }
  | { phase: 'nothing'; request: PixRequest }
  | { phase: 'error'; request: PixRequest; message: string }

function isExpired(expiresAt: string | null): boolean {
  if (!expiresAt) return false
  const at = Date.parse(expiresAt)
  return Number.isFinite(at) && at <= Date.now()
}

function requestTitle(request: PixRequest): string {
  return request.kind === 'plan' ? `Plano ${PLAN_COPY[request.level].name} via PIX` : 'Pagar mensalidade com PIX'
}

/** Fluxo PIX (escolher plano / pagar mensalidade). O estado fica no dono do painel para sobreviver ao desbloqueio. */
export function usePixCheckout(onPaid: () => void) {
  const [state, setState] = useState<PixCheckoutState>({ phase: 'idle' })
  const requestSeq = useRef(0)
  const onPaidRef = useRef(onPaid)
  useEffect(() => {
    onPaidRef.current = onPaid
  }, [onPaid])

  const start = useCallback(async (request: PixRequest) => {
    const seq = ++requestSeq.current
    setState({ phase: 'loading', request })
    try {
      const charge = request.kind === 'plan' ? await choosePlan(request.level) : await createPixCharge()
      if (seq !== requestSeq.current) return
      setState({ phase: 'ready', request, charge })
    } catch (err) {
      if (seq !== requestSeq.current) return
      if (err instanceof BillingApiError && err.code === 'NOTHING_TO_PAY') {
        setState({ phase: 'nothing', request })
        onPaidRef.current()
        return
      }
      setState({
        phase: 'error',
        request,
        message: err instanceof Error ? err.message : 'Não foi possível gerar o PIX.',
      })
    }
  }, [])

  const close = useCallback(() => {
    requestSeq.current++
    setState({ phase: 'idle' })
  }, [])

  const pollId = state.phase === 'ready' ? state.charge.paymentId : null
  const pollExpiresAt = state.phase === 'ready' ? state.charge.expiresAt : null

  useEffect(() => {
    if (!pollId) return
    let stopped = false
    let timer: number | undefined

    const markExpired = () =>
      setState((current) =>
        current.phase === 'ready' && current.charge.paymentId === pollId
          ? { phase: 'expired', request: current.request }
          : current,
      )

    const tick = async () => {
      if (stopped) return
      if (isExpired(pollExpiresAt)) {
        markExpired()
        return
      }
      try {
        const result = await fetchPixPaymentStatus(pollId)
        if (stopped) return
        if (result.paid || PAID_STATUSES.has(result.status.toLowerCase())) {
          setState((current) =>
            current.phase === 'ready' && current.charge.paymentId === pollId
              ? { phase: 'paid', request: current.request }
              : current,
          )
          onPaidRef.current()
          return
        }
        if (result.status.toLowerCase() === 'expired' || result.status.toLowerCase() === 'cancelled') {
          markExpired()
          return
        }
      } catch {
        /* rede instável: tenta no próximo ciclo */
      }
      if (!stopped) timer = window.setTimeout(tick, POLL_INTERVAL_MS)
    }

    timer = window.setTimeout(tick, POLL_INTERVAL_MS)
    return () => {
      stopped = true
      window.clearTimeout(timer)
    }
  }, [pollId, pollExpiresAt])

  return {
    state,
    close,
    startChoosePlan: (level: PaidPlanLevel) => start({ kind: 'plan', level }),
    startPay: () => start({ kind: 'pay' }),
    retry: () => {
      if (state.phase !== 'idle') void start(state.request)
    },
  }
}

type ModalProps = {
  state: PixCheckoutState
  onClose: () => void
  onRetry: () => void
}

export default function PixCheckoutModal({ state, onClose, onRetry }: ModalProps) {
  if (state.phase === 'idle') return null

  return (
    <AdminModal title={requestTitle(state.request)} onClose={onClose}>
      {state.phase === 'loading' ? (
        <div className="grid place-items-center gap-3 py-10 text-slate-300" role="status">
          <QrCode className="size-10 animate-pulse text-[#D4B77A]" />
          <p className="text-sm">Gerando PIX...</p>
        </div>
      ) : null}

      {state.phase === 'ready' ? <PixChargeView charge={state.charge} /> : null}

      {state.phase === 'paid' ? (
        <div className="grid place-items-center gap-3 py-8 text-center" role="status">
          <CheckCircle2 className="size-12 text-[#8ABA94]" />
          <p className="text-lg font-bold text-white">Pagamento confirmado! Painel liberado.</p>
          <button
            type="button"
            onClick={onClose}
            className="mt-2 h-11 w-full rounded-xl bg-[#D4B77A] text-sm font-bold text-[#101B2D] transition hover:brightness-110"
          >
            Continuar
          </button>
        </div>
      ) : null}

      {state.phase === 'nothing' ? (
        <div className="space-y-4 py-6 text-center">
          <CheckCircle2 className="mx-auto size-10 text-[#8ABA94]" />
          <p className="text-sm text-slate-300">Não há nada a pagar no momento. Sua mensalidade está em dia.</p>
          <button
            type="button"
            onClick={onClose}
            className="h-11 w-full rounded-xl bg-[#D4B77A] text-sm font-bold text-[#101B2D] transition hover:brightness-110"
          >
            Fechar
          </button>
        </div>
      ) : null}

      {state.phase === 'expired' || state.phase === 'error' ? (
        <div className="space-y-4 py-6 text-center">
          <p className={`text-sm ${state.phase === 'error' ? 'text-rose-300' : 'text-slate-300'}`} role="alert">
            {state.phase === 'error' ? state.message : 'Este PIX expirou. Gere um novo código para pagar.'}
          </p>
          <button
            type="button"
            onClick={onRetry}
            className="h-11 w-full rounded-xl bg-[#D4B77A] text-sm font-bold text-[#101B2D] transition hover:brightness-110"
          >
            {state.phase === 'error' ? 'Tentar novamente' : 'Gerar novo PIX'}
          </button>
        </div>
      ) : null}
    </AdminModal>
  )
}

function PixChargeView({ charge }: { charge: PixCharge }) {
  const { copied, copy } = useCopyToClipboard()
  const expiresLabel = charge.expiresAt
    ? new Date(charge.expiresAt).toLocaleTimeString('pt-BR', {
        hour: '2-digit',
        minute: '2-digit',
        timeZone: 'America/Sao_Paulo',
      })
    : null
  const qrSrc = charge.qrCodeBase64.startsWith('data:')
    ? charge.qrCodeBase64
    : `data:image/png;base64,${charge.qrCodeBase64}`

  return (
    <div className="space-y-4 text-slate-200">
      <div className="text-center">
        <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-slate-400">Valor</p>
        <p className="text-3xl font-black text-white">{formatBRL(charge.amount)}</p>
      </div>

      {charge.qrCodeBase64 ? (
        <div className="mx-auto w-fit rounded-2xl bg-white p-3">
          <img src={qrSrc} alt="QR Code PIX" width={208} height={208} className="size-52" />
        </div>
      ) : null}

      <div>
        <label htmlFor="pix-copia-cola" className="mb-2 block text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">
          PIX copia e cola
        </label>
        <div className="flex gap-2">
          <input
            id="pix-copia-cola"
            readOnly
            value={charge.qrCode}
            onFocus={(event) => event.currentTarget.select()}
            className="h-11 min-w-0 flex-1 rounded-xl border border-slate-600 bg-[#142035] px-3 text-xs text-white outline-none"
          />
          <button
            type="button"
            onClick={() => void copy(charge.qrCode)}
            className="inline-flex h-11 shrink-0 items-center gap-1.5 rounded-xl bg-[#D4B77A] px-4 text-xs font-bold text-[#101B2D] transition hover:brightness-110"
          >
            <Copy className="size-4" />
            {copied ? 'Copiado!' : 'Copiar'}
          </button>
        </div>
      </div>

      <div className="flex items-center justify-center gap-2 text-xs text-slate-400" role="status">
        <Clock className="size-3.5" />
        <span>
          Aguardando pagamento{expiresLabel ? ` · expira às ${expiresLabel}` : ''}
        </span>
      </div>
    </div>
  )
}
