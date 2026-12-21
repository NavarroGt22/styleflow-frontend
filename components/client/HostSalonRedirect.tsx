'use client'

import { useEffect, useState } from 'react'
import { PRODUCT_NAME } from '@/lib/brand'
import { apiUrl } from '@/lib/client/config'

/** Fallback quando o SSR não conseguiu resolver o domínio: resolve pelo navegador e abre a vitrine. */
export default function HostSalonRedirect() {
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let cancelled = false
    const host = window.location.hostname.toLowerCase()

    async function resolve(attempt: number) {
      try {
        const res = await fetch(apiUrl(`/tenants/resolve-host?host=${encodeURIComponent(host)}`), {
          headers: { Accept: 'application/json' },
          cache: 'no-store',
        })
        if (res.ok) {
          const data = (await res.json()) as { salonSlug?: string }
          if (data?.salonSlug) {
            window.location.replace(`/app/${data.salonSlug}`)
            return
          }
        }
      } catch {
        /* rede instável: tenta de novo abaixo */
      }
      if (cancelled) return
      if (attempt < 2) {
        setTimeout(() => resolve(attempt + 1), 1500)
      } else {
        setFailed(true)
      }
    }

    resolve(0)
    return () => {
      cancelled = true
    }
  }, [])

  return (
    <main className="flex min-h-screen items-center justify-center bg-[#0b0d0e] px-6 text-slate-100">
      <div className="w-full max-w-md text-center">
        <p className="mb-3 text-[10px] font-bold uppercase tracking-[0.3em] text-slate-500">
          {PRODUCT_NAME}
        </p>
        <h1 className="font-serif text-3xl tracking-tight">Abrindo a barbearia…</h1>
        {failed && (
          <>
            <p className="mt-4 text-sm leading-6 text-slate-400">
              Não encontramos o salão deste domínio. Confira o link que a barbearia enviou.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-6 inline-flex h-11 items-center justify-center rounded-xl bg-slate-100 px-5 text-sm font-semibold text-slate-900"
            >
              Tentar novamente
            </button>
          </>
        )}
      </div>
    </main>
  )
}
