'use client'

import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { useRouter } from 'next/navigation'
import { CalendarClock, Copy, Lock, LogOut, Sparkles, X } from 'lucide-react'
import AdminPageShell from '@/components/admin/AdminPageShell'
import { AdminModal } from '@/components/admin/ui/AdminUi'
import { clearSession, getSessionUser } from '@/lib/auth'
import { supportAdminMarker } from '@/lib/support/client'
import { subscribeToBillingLocked, type BillingLockReason } from '@/lib/admin/billing-lock'
import {
  DEFAULT_BILLING_PLANS,
  PLAN_COPY,
  formatBRL,
  formatDayMonth,
  todayInSaoPaulo,
  type BillingInvoice,
  type BillingPlan,
  type PaidPlanLevel,
} from '@/lib/admin/billing'
import PixCheckoutModal, { usePixCheckout } from './PixCheckoutModal'
import { useBillingStatus } from './useBillingStatus'
import { useCopyToClipboard } from './useCopyToClipboard'

type Props = {
  salonSlug: string
  children: ReactNode
}

function dueDismissKey(tenantKey: string) {
  return `mcj_due_warning_dismissed_${tenantKey}`
}

function readDismissedOn(tenantKey: string): string | null {
  try {
    return localStorage.getItem(dueDismissKey(tenantKey))
  } catch {
    return null
  }
}

/**
 * Cobrança do painel: banner de teste/vencimento, tela de bloqueio e checkout PIX.
 * Só o OWNER consulta /admin/billing/status; qualquer papel vê o bloqueio quando a API responde BILLING_LOCKED.
 */
export default function AdminBillingGate({ salonSlug, children }: Props) {
  const router = useRouter()
  const [sessionUser] = useState(() => getSessionUser())
  const isOwner = sessionUser?.role === 'OWNER' && supportAdminMarker() === null
  const tenantKey = String(sessionUser?.tenant?.id || sessionUser?.tenant?.slug || salonSlug)

  const { status, refresh } = useBillingStatus(isOwner)
  const [eventLock, setEventLock] = useState<{ reason: BillingLockReason | null } | null>(null)
  const [dismissedOn, setDismissedOn] = useState<string | null>(() => readDismissedOn(tenantKey))
  const [planPickerOpen, setPlanPickerOpen] = useState(false)

  const handlePaid = useCallback(() => {
    setEventLock(null)
    void refresh(true)
  }, [refresh])
  const pix = usePixCheckout(handlePaid)

  useEffect(
    () =>
      subscribeToBillingLocked((reason) => {
        setEventLock({ reason })
        if (isOwner) void refresh(true)
      }),
    [isOwner, refresh],
  )

  const locked = Boolean(status?.locked) || eventLock !== null
  const lockReason = status?.lockReason ?? eventLock?.reason ?? null
  const plans = status?.plans ?? DEFAULT_BILLING_PLANS

  const handleLogout = () => {
    clearSession()
    router.replace('/login')
  }

  const dismissDueWarning = () => {
    const today = todayInSaoPaulo()
    try {
      localStorage.setItem(dueDismissKey(tenantKey), today)
    } catch {
      /* modo privado: some só nesta sessão */
    }
    setDismissedOn(today)
  }

  const pickPlan = (level: PaidPlanLevel) => {
    setPlanPickerOpen(false)
    void pix.startChoosePlan(level)
  }

  const showTrialBanner = !locked && Boolean(status?.trial.active)
  const showDueBanner =
    !locked && Boolean(status?.showDueWarning && status.invoice) && dismissedOn !== todayInSaoPaulo()

  return (
    <>
      {locked ? (
        <BillingLockView
          isOwner={isOwner}
          lockReason={lockReason}
          plans={plans}
          invoice={status?.invoice ?? null}
          onChoosePlan={pickPlan}
          onPay={() => void pix.startPay()}
          onLogout={handleLogout}
        />
      ) : (
        <>
          {showTrialBanner && status ? (
            <TrialBanner daysLeft={status.trial.daysLeft} onChoosePlan={() => setPlanPickerOpen(true)} />
          ) : null}
          {showDueBanner && status?.invoice ? (
            <DueWarningBanner
              invoice={status.invoice}
              pixKey={status.pixKey}
              onPay={() => void pix.startPay()}
              onDismiss={dismissDueWarning}
            />
          ) : null}
          {children}
        </>
      )}

      {planPickerOpen ? (
        <AdminModal title="Escolher plano" onClose={() => setPlanPickerOpen(false)}>
          <p className="mb-4 text-sm text-slate-400">
            Pague com PIX e continue usando o painel sem interrupção.
          </p>
          <PlanCards plans={plans} currentLevel={status?.level ?? null} onChoose={pickPlan} />
        </AdminModal>
      ) : null}

      <PixCheckoutModal state={pix.state} onClose={pix.close} onRetry={pix.retry} />
    </>
  )
}

function TrialBanner({ daysLeft, onChoosePlan }: { daysLeft: number; onChoosePlan: () => void }) {
  const label = daysLeft <= 1 ? 'Último dia de teste' : `Teste grátis: faltam ${daysLeft} dias`
  return (
    <div className="relative z-40 border-b border-[#D4B77A]/30 bg-[#101B2D] text-[#F7F4EE]" role="status">
      <div className="mx-auto flex max-w-[1180px] items-center justify-between gap-3 px-4 py-2 sm:px-8 lg:px-10">
        <p className="flex min-w-0 items-center gap-2 text-xs font-semibold">
          <Sparkles className="size-4 shrink-0 text-[#D4B77A]" />
          <span className="truncate">{label}</span>
        </p>
        <button
          type="button"
          onClick={onChoosePlan}
          className="h-8 shrink-0 rounded-lg bg-[#D4B77A] px-3 text-[11px] font-bold text-[#101B2D] transition hover:brightness-110"
        >
          Escolher plano
        </button>
      </div>
    </div>
  )
}

function dueLabel(daysUntilDue: number, dueDate: string): string {
  const day = formatDayMonth(dueDate)
  if (daysUntilDue < 0) return `Sua mensalidade venceu em ${day}.`
  if (daysUntilDue === 0) return `Sua mensalidade vence hoje (${day}).`
  return `Sua mensalidade vence em ${daysUntilDue} ${daysUntilDue === 1 ? 'dia' : 'dias'} (${day}).`
}

function DueWarningBanner({
  invoice,
  pixKey,
  onPay,
  onDismiss,
}: {
  invoice: BillingInvoice
  pixKey: string | null
  onPay: () => void
  onDismiss: () => void
}) {
  const { copied, copy } = useCopyToClipboard()
  const remaining = Math.max(0, invoice.amountDue - invoice.amountPaid)

  return (
    <div className="relative z-40 border-b border-[#D4B77A]/40 bg-[#1a2538] text-[#F7F4EE]" role="status">
      <div className="mx-auto flex max-w-[1180px] flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:px-8 lg:px-10">
        <div className="flex min-w-0 flex-1 items-start gap-2 text-xs leading-5">
          <CalendarClock className="mt-0.5 size-4 shrink-0 text-[#D4B77A]" />
          <p className="min-w-0">
            {dueLabel(invoice.daysUntilDue, invoice.dueDate)} Valor {formatBRL(remaining)}.
            {pixKey ? (
              <>
                {' '}
                Chave PIX: <span className="break-all font-semibold text-[#D4B77A]">{pixKey}</span>
              </>
            ) : null}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {pixKey ? (
            <button
              type="button"
              onClick={() => void copy(pixKey)}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#A8B2C1]/40 px-3 text-[11px] font-bold text-[#F7F4EE] transition hover:bg-white/5"
            >
              <Copy className="size-3.5" />
              {copied ? 'Copiada!' : 'Copiar chave'}
            </button>
          ) : null}
          <button
            type="button"
            onClick={onPay}
            className="h-8 rounded-lg bg-[#D4B77A] px-3 text-[11px] font-bold text-[#101B2D] transition hover:brightness-110"
          >
            Pagar com PIX
          </button>
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Dispensar aviso até amanhã"
            className="grid size-8 place-items-center rounded-lg text-[#A8B2C1] transition hover:bg-white/5 hover:text-white"
          >
            <X className="size-4" />
          </button>
        </div>
      </div>
    </div>
  )
}

function PlanCards({
  plans,
  currentLevel,
  onChoose,
}: {
  plans: BillingPlan[]
  currentLevel: string | null
  onChoose: (level: PaidPlanLevel) => void
}) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {plans.map((plan) => {
        const copy = PLAN_COPY[plan.level]
        if (!copy) return null
        const featured = plan.level === 'PRO'
        return (
          <div
            key={plan.level}
            className={`flex flex-col rounded-2xl border p-5 text-left ${
              featured ? 'border-[#D4B77A]/70 bg-[#D4B77A]/[0.06]' : 'border-slate-700 bg-[#142035]'
            }`}
          >
            <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-[#A8B2C1]">
              {copy.name}
              {currentLevel === plan.level ? ' · atual' : ''}
            </p>
            <p className="mt-2 text-white">
              <span className="text-3xl font-black">{formatBRL(plan.price)}</span>
              <span className="text-sm text-[#A8B2C1]">/mês</span>
            </p>
            <p className="mt-2 flex-1 text-sm text-[#F7F4EE]/80">{copy.perks(plan.maxStaff)}</p>
            <button
              type="button"
              onClick={() => onChoose(plan.level)}
              className={`mt-4 h-11 w-full rounded-xl text-sm font-bold transition hover:brightness-110 ${
                featured ? 'bg-[#D4B77A] text-[#101B2D]' : 'bg-[#F7F4EE] text-[#101B2D]'
              }`}
            >
              Escolher {copy.name}
            </button>
          </div>
        )
      })}
    </div>
  )
}

function BillingLockView({
  isOwner,
  lockReason,
  plans,
  invoice,
  onChoosePlan,
  onPay,
  onLogout,
}: {
  isOwner: boolean
  lockReason: BillingLockReason | null
  plans: BillingPlan[]
  invoice: BillingInvoice | null
  onChoosePlan: (level: PaidPlanLevel) => void
  onPay: () => void
  onLogout: () => void
}) {
  const trialEnded = lockReason === 'TRIAL_ENDED'
  const title = trialEnded ? 'Seu teste grátis acabou' : 'Mensalidade em atraso'
  const remaining = invoice ? Math.max(0, invoice.amountDue - invoice.amountPaid) : null

  return (
    <AdminPageShell>
      <main className="flex min-h-screen items-center justify-center px-4 py-10 sm:px-8">
        <div className="w-full max-w-2xl rounded-2xl border border-slate-700/80 bg-[#101B2D]/90 p-6 shadow-2xl shadow-black/30 backdrop-blur-md sm:p-8">
          <div className="mx-auto mb-4 grid size-14 place-items-center rounded-2xl bg-[#D4B77A]/10 text-[#D4B77A]">
            <Lock className="size-7" />
          </div>
          <h1 className="text-center font-serif text-3xl tracking-tight text-[#F7F4EE]">{title}</h1>

          {!isOwner ? (
            <p className="mt-3 text-center text-sm text-[#A8B2C1]">
              O painel está bloqueado. Peça ao responsável pela barbearia para regularizar o acesso.
            </p>
          ) : trialEnded ? (
            <>
              <p className="mb-6 mt-3 text-center text-sm text-[#A8B2C1]">
                Escolha um plano para continuar. Seus dados, agenda e clientes continuam guardados.
              </p>
              <PlanCards plans={plans} currentLevel={null} onChoose={onChoosePlan} />
            </>
          ) : (
            <>
              <p className="mt-3 text-center text-sm text-[#A8B2C1]">
                {remaining !== null && remaining > 0
                  ? `Há ${formatBRL(remaining)} em aberto. Pague com PIX e o painel é liberado na hora.`
                  : 'Pague com PIX e o painel é liberado na hora.'}
              </p>
              <button
                type="button"
                onClick={onPay}
                className="mx-auto mt-6 flex h-12 w-full max-w-sm items-center justify-center rounded-xl bg-[#D4B77A] text-sm font-bold text-[#101B2D] transition hover:brightness-110"
              >
                Pagar com PIX
              </button>
            </>
          )}

          <button
            type="button"
            onClick={onLogout}
            className="mx-auto mt-6 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-rose-300 transition hover:text-rose-200"
          >
            <LogOut className="size-3.5" />
            Sair
          </button>
        </div>
      </main>
    </AdminPageShell>
  )
}