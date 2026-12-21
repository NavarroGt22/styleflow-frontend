'use client'

/** O PWA serve /offline no lugar da página que falhou; recarregar mantém o link original (ex.: /app/slug/login). */
export default function OfflineRetryButton() {
  return (
    <button
      type="button"
      onClick={() => window.location.reload()}
      className="inline-flex h-11 items-center justify-center rounded-xl bg-slate-100 px-5 text-sm font-semibold text-slate-900"
    >
      Tentar novamente
    </button>
  )
}
