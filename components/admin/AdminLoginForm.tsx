'use client'

import { FormEvent, useEffect, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { ArrowUpRight, Eye, EyeOff, Scissors } from 'lucide-react'
import { apiUrl } from '@/lib/config'
import { clearSession, setSession, type SessionUser } from '@/lib/auth'
import {
  clearLoginLockout,
  formatLockoutRemaining,
  forceLoginLockout,
  getLoginLockout,
  recordFailedLogin,
} from '@/lib/admin/login-lockout'
import { PRODUCT_NAME_UPPER } from '@/lib/brand'
import { useTenantFavicon } from '@/lib/client/useTenant'
import { isAdminCustomHost, isPlatformHost } from '@/lib/client/domains'
import AdminPageShell from './AdminPageShell'

/** Credenciais fixas só para teste em localhost (não alteram a senha da API de produção). */
const LOCAL_TEST_EMAIL = 'admin.teste@leleco.com.br'
const LOCAL_TEST_PASSWORD = '12345678'

type AdminLoginBranding = {
  name?: string | null
  customBrandName?: string | null
  logoUrl?: string | null
  faviconUrl?: string | null
}

/** Sessão local fixa do Leleco — só para teste em localhost, sem JWT da API. */
function buildLocalhostTestSession(): {
  token: string
  refreshToken: string
  user: SessionUser
} {
  const salonSession = {
    id: '5de954d1-1cf2-47f1-a519-feb15e522efa',
    name: 'Leleco Barbes',
    slug: 'leleco',
    primaryColor: '#d5a85c',
  }

  return {
    token: 'localhost-dev-token',
    refreshToken: 'localhost-dev-refresh',
    user: {
      id: 'localhost-test-owner',
      name: 'Joel Teste (localhost)',
      email: LOCAL_TEST_EMAIL,
      role: 'OWNER',
      salons: [salonSession],
      tenant: {
        id: 'e6e69c4f-a2c2-4a26-9335-19b7e582aac9',
        slug: 'leleco',
        name: 'Leleco',
        adminLocked: false,
        primaryColor: '#d5a85c',
        level: 'PRO',
      },
    },
  }
}

const inputClass =
  'h-12 w-full rounded-xl border border-slate-600 bg-[#142035] px-4 text-sm text-white outline-none transition-colors placeholder:text-slate-500 focus:border-indigo-400 focus:ring-1 focus:ring-indigo-400'

async function parseLoginResponse(response: Response) {
  const contentType = response.headers.get('content-type') || ''
  const isJson = contentType.includes('application/json')

  if (!isJson) {
    throw new Error(
      `Não foi possível conectar à API (${response.status}). Verifique se o backend está online e se NEXT_PUBLIC_API_URL está configurada.`,
    )
  }

  return response.json() as Promise<{ error?: string; token?: string; refreshToken?: string; user?: unknown }>
}

export default function AdminLoginForm() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [error, setError] = useState('')
  const [info, setInfo] = useState('')
  const [lockoutRemainingMs, setLockoutRemainingMs] = useState(0)
  const [loading, setLoading] = useState(false)
  const [isLocalHost, setIsLocalHost] = useState(false)
  const [branding, setBranding] = useState<AdminLoginBranding | null>(null)

  const sessionExpired = searchParams.get('reason') === 'session_expired'
  const wrongHost = searchParams.get('reason') === 'wrong_host'
  const lockout = getLoginLockout(email)
  const isLocked = !isLocalHost && (lockout.locked || lockoutRemainingMs > 0)
  const brandLabel = branding?.customBrandName || branding?.name || null
  useTenantFavicon(branding?.faviconUrl || branding?.logoUrl || null)

  useEffect(() => {
    const host = window.location.hostname
    const local = host === 'localhost' || host === '127.0.0.1'
    setIsLocalHost(local)
    if (local) {
      setEmail((current) => current || LOCAL_TEST_EMAIL)
      setPassword((current) => current || LOCAL_TEST_PASSWORD)
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    const nextPath = searchParams.get('next') || ''

    async function loadTenantBranding() {
      const host = window.location.hostname
      const slugFromNext = nextPath.match(/^\/admin\/([^/?#]+)/)?.[1] || null
      const onPlatform = isPlatformHost(host)
      // Em host white-label a marca é SEMPRE a do host (o `next` pode ser de outra barbearia).
      // Em host de plataforma o host não identifica tenant; usa só o slug do `next`.
      const candidates = (onPlatform ? [slugFromNext] : [host]).filter(Boolean) as string[]

      for (const key of candidates) {
        // Query primeiro (API nova); path como plano B (API antiga em produção resolve o host).
        const urls = [
          apiUrl(`/tenants/by-subdomain?host=${encodeURIComponent(key)}`),
          apiUrl(`/tenants/by-subdomain/${encodeURIComponent(key)}`),
        ]
        for (const url of urls) {
          try {
            const res = await fetch(url)
            if (!res.ok) continue
            const tenant = (await res.json()) as AdminLoginBranding
            if (!cancelled) {
              setBranding(tenant)
              if (tenant.customBrandName || tenant.name) {
                document.title = tenant.customBrandName || tenant.name || PRODUCT_NAME_UPPER
              }
            }
            return
          } catch {
            /* tenta próxima variante */
          }
        }
      }

      // Plano B no white-label: a fila pública resolve o tenant pelo X-Custom-Host
      // (cobre API antiga sem a variante ?host= do by-subdomain).
      if (!onPlatform) {
        try {
          const res = await fetch(apiUrl('/queue/public'), {
            headers: { 'X-Custom-Host': window.location.host },
          })
          if (res.ok) {
            const data = await res.json()
            const tenant = (data?.tenant || null) as AdminLoginBranding | null
            if (!cancelled && tenant) {
              setBranding(tenant)
              if (tenant.customBrandName || tenant.name) {
                document.title = tenant.customBrandName || tenant.name || PRODUCT_NAME_UPPER
              }
              return
            }
          }
        } catch {
          /* mantém favicon padrão MeuCorteJá */
        }
      }

      if (!slugFromNext) return
      try {
        const res = await fetch(apiUrl(`/queue/public/${encodeURIComponent(slugFromNext)}`))
        if (!res.ok) return
        const data = await res.json()
        const tenant = (data?.tenant || null) as AdminLoginBranding | null
        if (!cancelled && tenant) {
          setBranding(tenant)
          if (tenant.customBrandName || tenant.name) {
            document.title = tenant.customBrandName || tenant.name || PRODUCT_NAME_UPPER
          }
        }
      } catch {
        /* mantém favicon padrão MeuCorteJá */
      }
    }

    loadTenantBranding()
    return () => {
      cancelled = true
    }
  }, [searchParams])

  useEffect(() => {
    if (sessionExpired) {
      setInfo('Por segurança, confirme sua senha novamente. A sessão do painel expira a cada 30 minutos.')
      return
    }
    if (wrongHost) {
      setError('Esta conta não pode usar este painel. Entre com o e-mail da barbearia deste domínio.')
    }
  }, [sessionExpired, wrongHost])

  // Em localhost, limpa lockout para não travar o ambiente de teste
  useEffect(() => {
    if (!isLocalHost) return
    clearLoginLockout('admin.teste@leleco.com.br')
    if (email.trim()) clearLoginLockout(email)
    setLockoutRemainingMs(0)
    setError((prev) =>
      prev.includes('bloqueada') || prev.includes('Bloqueio') || prev.includes('Aguarde') ? '' : prev,
    )
  }, [email, isLocalHost])

  useEffect(() => {
    if (isLocalHost) {
      setLockoutRemainingMs(0)
      return
    }

    const current = getLoginLockout(email)
    if (!current.locked) {
      setLockoutRemainingMs(0)
      return
    }

    setLockoutRemainingMs(current.remainingMs)
    const timer = window.setInterval(() => {
      const next = getLoginLockout(email)
      setLockoutRemainingMs(next.remainingMs)
    }, 1000)

    return () => window.clearInterval(timer)
  }, [email, isLocalHost])

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault()
    setError('')
    setInfo(sessionExpired ? 'Por segurança, confirme sua senha novamente. A sessão do painel expira a cada 30 minutos.' : '')

    if (isLocalHost) {
      clearLoginLockout(email)
    }

    const currentLockout = getLoginLockout(email)
    if (!isLocalHost && currentLockout.locked) {
      setLockoutRemainingMs(currentLockout.remainingMs)
      setError(`Muitas tentativas incorretas. Aguarde ${formatLockoutRemaining(currentLockout.remainingMs)} para tentar novamente.`)
      return
    }

    setLoading(true)

    const normalizedEmail = email.trim().toLowerCase()
    const isLocalTestLogin =
      isLocalHost &&
      normalizedEmail === LOCAL_TEST_EMAIL &&
      password === LOCAL_TEST_PASSWORD

    try {
      // Em localhost, essas credenciais abrem o painel sem depender da senha da API de produção.
      if (isLocalTestLogin) {
        clearLoginLockout(email)
        const localSession = buildLocalhostTestSession()
        setSession(localSession.token, localSession.refreshToken, localSession.user)
        const next = searchParams.get('next')
        const nextSlug = next?.match(/^\/admin\/([^/?#]+)/)?.[1]
        router.replace(nextSlug === 'leleco' && next ? next : '/admin/leleco')
        return
      }

      const response = await fetch(apiUrl('/auth/login'), {
        method: 'POST',
        // X-Custom-Host: o backend amarra o login ao endereço do painel.
        // admin.lelecobarbes.com só aceita contas do Leleco; SUPER_ADMIN só na plataforma.
        headers: { 'Content-Type': 'application/json', 'X-Custom-Host': window.location.host },
        body: JSON.stringify({ email, password }),
      })
      const data = await parseLoginResponse(response)

      if (!response.ok) {
        if (response.status === 403) {
          // Endereço errado para esta conta: não é senha errada, não conta no bloqueio.
          throw new Error(data.error || 'Esta conta não pode entrar por este endereço.')
        }

        if (response.status === 429) {
          if (isLocalHost) {
            clearLoginLockout(email)
            throw new Error(
              data.error ||
                'API de produção bloqueou o login por 10 minutos. Em localhost use admin.teste@leleco.com.br / 12345678.',
            )
          }
          const nextLockout = forceLoginLockout(email)
          setLockoutRemainingMs(nextLockout.remainingMs)
          throw new Error(data.error || 'Muitas tentativas incorretas. Aguarde 10 minutos.')
        }

        if (response.status === 401) {
          if (isLocalHost) {
            throw new Error(
              data.error ||
                'E-mail ou senha incorretos. Em localhost use admin.teste@leleco.com.br / 12345678.',
            )
          }
          const nextLockout = recordFailedLogin(email)
          if (nextLockout.locked) {
            setLockoutRemainingMs(nextLockout.remainingMs)
            throw new Error(`Senha incorreta. Conta bloqueada por 10 minutos após ${3} tentativas.`)
          }
          throw new Error(
            data.error ||
              `E-mail ou senha incorretos. Restam ${nextLockout.attemptsLeft} tentativa(s) antes do bloqueio.`,
          )
        }

        throw new Error(data.error || 'Não foi possível entrar.')
      }

      if (!data.token || !data.refreshToken || !data.user) {
        throw new Error('Resposta de login inválida.')
      }

      const user = data.user as {
        role: string
        professionalProfile?: { salon?: { slug?: string } }
        salons?: { slug: string }[]
      }

      if (user.role === 'CUSTOMER') {
        throw new Error('Este portal é exclusivo para donos, barbeiros e atendimento.')
      }

      clearLoginLockout(email)
      setSession(data.token, data.refreshToken, user as Parameters<typeof setSession>[2])

      const next = searchParams.get('next')

      if (user.role === 'SUPER_ADMIN') {
        // Tenta cookie Master (BFF /api/platform/session). Se a API Contabo ainda
        // não tiver /platform-management/session, o PlatformShell cai no JWT.
        try {
          await fetch('/api/platform/session', {
            method: 'POST',
            headers: { 'content-type': 'application/json', 'x-platform-csrf': '1' },
            credentials: 'same-origin',
            cache: 'no-store',
            body: JSON.stringify({ email, password }),
          })
        } catch {
          /* PlatformShell faz fallback para SUPER_ADMIN no sessionStorage */
        }
        const destination = next?.startsWith('/platform/') ? next : '/platform/super'
        // Hard nav: garante que o layout Master valide a sessão do zero.
        window.location.assign(destination)
        return
      }

      const ownSlugs = new Set<string>(
        [user.professionalProfile?.salon?.slug, ...(user.salons ?? []).map((s) => s.slug)].filter(
          (slug): slug is string => Boolean(slug),
        ),
      )
      const nextSlug = next?.match(/^\/admin\/([^/?#]+)/)?.[1]
      const onWhiteLabelAdmin = isAdminCustomHost(window.location.hostname)

      // White-label: o backend já validou o host no /auth/login.
      // Destino = salão da sessão (confiável). queue/public é só preferência, com timeout.
      if (onWhiteLabelAdmin) {
        let hostSalonSlug: string | null = null
        try {
          const ac = new AbortController()
          const timer = window.setTimeout(() => ac.abort(), 4000)
          const queueRes = await fetch(apiUrl('/queue/public'), {
            headers: { 'X-Custom-Host': window.location.host },
            signal: ac.signal,
          })
          window.clearTimeout(timer)
          if (queueRes.ok) {
            const queueData = (await queueRes.json()) as { salon?: { slug?: string } }
            hostSalonSlug = queueData.salon?.slug ?? null
          }
        } catch {
          /* usa salão da sessão */
        }

        const destination =
          (hostSalonSlug && ownSlugs.has(hostSalonSlug) ? hostSalonSlug : null) ||
          (nextSlug && ownSlugs.has(nextSlug) ? nextSlug : null) ||
          user.professionalProfile?.salon?.slug ||
          user.salons?.[0]?.slug ||
          null

        if (!destination) {
          clearSession()
          throw new Error('Esta conta não está vinculada a nenhuma unidade neste painel.')
        }

        router.replace(`/admin/${destination}`)
        return
      }

      // `next` só é respeitado se apontar para um salão desta conta — nunca para o de outra barbearia.
      if (nextSlug && ownSlugs.has(nextSlug)) {
        router.replace(next as string)
        return
      }

      const salonSlug = user.professionalProfile?.salon?.slug ?? user.salons?.[0]?.slug
      if (!salonSlug) {
        clearSession()
        throw new Error('Esta conta não está vinculada a nenhuma unidade. Fale com o suporte.')
      }
      router.replace(`/admin/${salonSlug}`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível entrar.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <AdminPageShell variant="premium">
      <main className="flex min-h-screen items-center justify-center px-5 py-10 sm:px-8">
        <div className="relative w-full max-w-md animate-[fade-in-up_700ms_ease-out_both]">
          <div className="mb-8 flex items-center gap-4">
            <div className="flex size-14 items-center justify-center overflow-hidden rounded-xl bg-slate-700 text-white shadow-lg shadow-black/20">
              {branding?.logoUrl ? (
                <img src={branding.logoUrl} alt={brandLabel || 'Logo'} className="size-full object-cover" />
              ) : (
                <Scissors className="size-6 -rotate-45 text-white" strokeWidth={1.5} />
              )}
            </div>
            <div>
              <p className="mb-1 text-[10px] font-semibold tracking-[0.3em] text-slate-400">
                {brandLabel ? brandLabel.toUpperCase() : PRODUCT_NAME_UPPER}
              </p>
              <p className="font-serif text-xl tracking-wide text-white">Painel Admin</p>
            </div>
          </div>

          <div className="rounded-2xl border border-slate-700/80 bg-slate-900/70 p-6 shadow-2xl shadow-black/30 backdrop-blur-md sm:p-8">
            <div className="mb-8">
              <p className="mb-3 text-[10px] font-bold uppercase tracking-[0.18em] text-slate-400">Área restrita</p>
              <h1 className="font-serif text-4xl leading-tight tracking-[-0.03em] text-white sm:text-[2.6rem]">
                Bem-vindo ao{' '}
                <span className="italic text-slate-300">
                  painel.
                </span>
              </h1>
              <p className="mt-4 text-sm leading-6 text-slate-400">
                Entre com suas credenciais de dono ou profissional para gerenciar o salão.
              </p>
            </div>

            <form className="space-y-5" onSubmit={handleSubmit}>
              <div>
                <label htmlFor="email" className="mb-2 block text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">
                  E-mail
                </label>
                <input
                  id="email"
                  type="email"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  required
                  disabled={isLocked || loading}
                  className={inputClass}
                />
              </div>

              <div>
                <label htmlFor="password" className="mb-2 block text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">
                  Senha
                </label>
                <div className="relative">
                  <input
                    id="password"
                    type={showPassword ? 'text' : 'password'}
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    required
                    disabled={isLocked || loading}
                    className={`${inputClass} pr-11`}
                  />
                  <button
                    type="button"
                    aria-label={showPassword ? 'Ocultar senha' : 'Mostrar senha'}
                    onClick={() => setShowPassword((value) => !value)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 transition-colors hover:text-white"
                  >
                    {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                  </button>
                </div>
              </div>

              {info ? <p className="text-sm text-amber-300/90">{info}</p> : null}
              {error ? <p className="text-sm text-rose-400">{error}</p> : null}
              {isLocked ? (
                <p className="text-sm text-rose-300">
                  Bloqueio ativo. Tente novamente em {formatLockoutRemaining(lockoutRemainingMs)}.
                </p>
              ) : null}

              <button
                type="submit"
                disabled={loading || isLocked}
                className="group flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-slate-100 text-sm font-semibold text-slate-900 shadow-lg shadow-black/20 transition-all hover:-translate-y-0.5 hover:bg-white disabled:pointer-events-none disabled:opacity-60"
              >
                {loading ? 'Entrando...' : 'Entrar no painel'}
                {!loading ? (
                  <ArrowUpRight className="size-4 transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
                ) : null}
              </button>
            </form>
          </div>
        </div>
      </main>
    </AdminPageShell>
  )
}
