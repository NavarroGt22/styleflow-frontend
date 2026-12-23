'use client'

import { AlertCircle, Clock } from 'lucide-react'

type Props = {
  accent?: string
  message?: string
}

export function ClientSalonLoading({ accent = '#d5a85c', message = 'Carregando painel...' }: Props) {
  return (
    <div
      className="flex min-h-screen flex-col items-center justify-center bg-[#0b0d0e] p-4 text-slate-300"
      style={{ '--brand': accent } as React.CSSProperties}
    >
      <div
        className="h-10 w-10 rotate-45 rounded-md animate-pulse"
        style={{ backgroundColor: accent }}
      />
      <p className="mt-5 text-sm font-medium text-slate-400">{message}</p>
    </div>
  )
}

export function ClientSalonError({
  accent = '#d5a85c',
  error,
  onRetry,
}: {
  accent?: string
  error: string
  onRetry: () => void
}) {
  return (
    <div
      className="flex min-h-screen items-center justify-center bg-[#0b1224] p-4"
      style={{ '--brand': accent } as React.CSSProperties}
    >
      <div className="w-full max-w-md rounded-2xl border border-red-500/20 bg-[#1d2a3e] p-8 text-center shadow-xl">
        <div className="mx-auto mb-6 flex h-16 w-16 items-center justify-center rounded-2xl bg-red-500/10 text-red-400">
          <AlertCircle size={32} />
        </div>
        <h2 className="mb-2 text-xl font-bold text-white">Painel indisponível</h2>
        <p className="mb-6 text-sm leading-relaxed text-slate-400">{error}</p>
        <button
          type="button"
          onClick={onRetry}
          className="w-full rounded-xl py-3 text-sm font-bold text-[#111] transition hover:brightness-110"
          style={{ backgroundColor: 'var(--brand)' }}
        >
          Tentar novamente
        </button>
      </div>
    </div>
  )
}

export const SALON_UNAVAILABLE_MESSAGE = 'Esta barbearia está temporariamente indisponível.'

/** Barbearia bloqueada por cobrança (API code BILLING_LOCKED): tela amigável, sem cara de erro. */
export function ClientSalonBlocked({ accent = '#D4B77A' }: { accent?: string }) {
  return (
    <div
      className="flex min-h-screen items-center justify-center bg-[#101B2D] p-4"
      style={{ '--brand': accent } as React.CSSProperties}
    >
      <div className="w-full max-w-md rounded-2xl border border-white/10 bg-[#1d2a3e] p-8 text-center shadow-xl">
        <div className="mx-auto mb-6 flex h-16 w-16 items-center justify-center rounded-2xl bg-[#D4B77A]/10 text-[#D4B77A]">
          <Clock size={30} />
        </div>
        <h2 className="mb-2 text-xl font-bold text-[#F7F4EE]">{SALON_UNAVAILABLE_MESSAGE}</h2>
        <p className="text-sm leading-relaxed text-[#A8B2C1]">
          Tente novamente mais tarde ou fale diretamente com a barbearia.
        </p>
      </div>
    </div>
  )
}

export function clientBrandStyles(primaryColor: string) {
  return `
    :root { --brand-primary: ${primaryColor}; --brand: ${primaryColor}; }
    .client-accent-bg { background-color: var(--brand-primary) !important; }
    .client-accent-text { color: var(--brand-primary) !important; }
    .client-accent-border { border-color: var(--brand-primary) !important; }
    .bg-indigo-600, .from-indigo-600, .to-indigo-700 { background-color: var(--brand-primary) !important; }
    .text-indigo-600, .dark\\:text-indigo-400, .text-indigo-500 { color: var(--brand-primary) !important; }
    .border-indigo-600, .dark\\:border-indigo-500 { border-color: var(--brand-primary) !important; }
    .bg-indigo-50\\/50, .bg-indigo-50 { background-color: color-mix(in srgb, var(--brand-primary) 12%, transparent) !important; }
    .ring-indigo-500\\/20 { --tw-ring-color: color-mix(in srgb, var(--brand-primary) 25%, transparent) !important; }
    .focus\\:ring-indigo-500:focus { --tw-ring-color: var(--brand-primary) !important; }
  `
}
