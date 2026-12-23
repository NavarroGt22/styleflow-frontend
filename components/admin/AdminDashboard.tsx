'use client'

import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { useRouter } from 'next/navigation'
import {
  CalendarDays,
  CalendarX2,
  Camera,
  CircleHelp,
  Contact,
  DollarSign,
  Link2,
  Lock,
  Menu,
  MessageCircle,
  Moon,
  Package,
  Plus,
  Scissors,
  Repeat,
  Store,
  Sun,
  Timer,
  Users,
  X,
  BriefcaseBusiness,
} from 'lucide-react'
import { PRODUCT_NAME, PRODUCT_NAME_UPPER } from '@/lib/brand'
import { useTenantFavicon } from '@/lib/client/useTenant'
import { apiUrl } from '@/lib/config'
import {
  clearSession,
  getSessionToken,
  getSessionUser,
  resolveSalonForSlug,
  setSession,
  type SessionUser,
} from '@/lib/auth'
import { TENANT_LEVEL_LABELS, type TenantLevel } from '@/lib/admin/tenant-plans'
import AdminServicesTab from './tabs/AdminServicesTab'
import AdminSubscriptionsTab from './tabs/AdminSubscriptionsTab'
import AdminAgendaTab from './tabs/AdminAgendaTab'
import AdminAgendaMenu2 from './tabs/AdminAgendaMenu2'
import AdminCancelledTab from './tabs/AdminCancelledTab'
import { fetchSalon } from '@/lib/admin/api'
import AdminFinancialTab from './tabs/AdminFinancialTab'
import AdminTeamTab from './tabs/AdminTeamTab'
import AdminStockTab from './tabs/AdminStockTab'
import AdminQueueTab from './tabs/AdminQueueTab'
import AdminSalonTab from './tabs/AdminSalonTab'
import AdminClientsTab from './tabs/AdminClientsTab'
import AdminCrmTab from './tabs/AdminCrmTab'
import AdminHelpTab from './tabs/AdminHelpTab'
import AdminMyLinkPanel from './AdminMyLinkPanel'
import AdminPageShell from './AdminPageShell'
import type { AdminTab, AdminDashboardProps } from '@/lib/admin/types'

const DEFAULT_BRAND = '#d5a85c'

/**
 * ownerOnly espelha as permissões do backend (config/permissions.ts):
 * FINANCIAL_VIEW_ALL, STAFF_MANAGE, SETTINGS_EDIT, LOYALTY_MANAGE → só OWNER/SUPER_ADMIN.
 * RECEPTIONIST (Atendimento): só agenda e fila (visão operacional do salão).
 */
const tabs: { id: AdminTab; label: string; icon: typeof Scissors; ownerOnly?: boolean }[] = [
  { id: 'services', label: 'Meus Serviços', icon: Scissors },
  { id: 'assinaturas', label: 'Assinaturas', icon: Repeat, ownerOnly: true },
  { id: 'agenda', label: 'Agenda', icon: CalendarDays },
  { id: 'cancelados', label: 'Cancelados', icon: CalendarX2 },
  { id: 'clientes', label: 'Clientes', icon: Contact },
  // Funcionário entra para ver o próprio faturamento; o caixa/PDV continua só do dono, dentro da aba.
  { id: 'financeiro', label: 'Financeiro', icon: DollarSign },
  { id: 'equipe', label: 'Equipe', icon: Users, ownerOnly: true },
  { id: 'estoque', label: 'Estoque', icon: Package },
  { id: 'fila', label: 'Fila Dinâmica', icon: Timer },
  { id: 'crm', label: 'CRM', icon: BriefcaseBusiness },
  { id: 'salao', label: 'Salão', icon: Store, ownerOnly: true },
  { id: 'ajuda', label: 'Ajuda', icon: CircleHelp },
]

const RECEPTIONIST_TAB_IDS = new Set<AdminTab>(['agenda', 'fila', 'ajuda'])

function resolveBrandColor(options: {
  prop?: string
  salon?: { primaryColor?: string | null; tenant?: { primaryColor?: string | null } }
  tenant?: { primaryColor?: string | null }
  fetched?: string | null
}): string {
  return (
    options.prop ||
    options.fetched ||
    options.salon?.primaryColor ||
    options.salon?.tenant?.primaryColor ||
    options.tenant?.primaryColor ||
    DEFAULT_BRAND
  )
}

export default function AdminDashboard({
  salonSlug,
  brandName,
  unitName,
  ownerName,
  salonId,
  primaryColor,
}: AdminDashboardProps) {
  const router = useRouter()
  const sessionUser = getSessionUser()
  const salonFromSession = sessionUser ? resolveSalonForSlug(sessionUser, salonSlug) : null

  // Sem dado do salão, cai na marca do produto — nunca no nome de outra barbearia.
  const resolvedBrand = brandName ?? salonFromSession?.name ?? PRODUCT_NAME
  const resolvedUnit = unitName ?? salonFromSession?.name ?? 'Painel'
  const resolvedOwner = ownerName ?? sessionUser?.name ?? ''
  const brandUpper = resolvedBrand.toUpperCase()
  const [tenantLevel, setTenantLevel] = useState<TenantLevel>(() => {
    const level = sessionUser?.tenant?.level
    if (level === 'FREE' || level === 'BASIC' || level === 'PRO' || level === 'ENTERPRISE') return level
    return 'BASIC'
  })
  const planLabel = TENANT_LEVEL_LABELS[tenantLevel]
  const canUseInventory =
    sessionUser?.role === 'SUPER_ADMIN' ||
    tenantLevel === 'PRO' ||
    tenantLevel === 'ENTERPRISE' ||
    Boolean(sessionUser?.tenant?.inventoryEnabled)
  const isOwner = sessionUser?.role === 'OWNER' || sessionUser?.role === 'SUPER_ADMIN'
  const isReceptionist = sessionUser?.role === 'RECEPTIONIST'
  /** Barbeiro/funcionário com perfil profissional (ou dono) pode abrir Meu link. */
  const canOpenMyLink =
    isOwner ||
    sessionUser?.role === 'PROFESSIONAL' ||
    Boolean(sessionUser?.professionalProfile)
  const visibleTabs = tabs.filter((tab) => {
    if (tab.id === 'estoque' && !canUseInventory) return false
    if (tab.id === 'crm' && !(isOwner || canOpenMyLink)) return false
    if (isReceptionist) return RECEPTIONIST_TAB_IDS.has(tab.id)
    if (tab.ownerOnly && !isOwner) return false
    return true
  })
  const canRenderTab = (tab: AdminTab) => visibleTabs.some((t) => t.id === tab)

  const [resolvedSalonId, setResolvedSalonId] = useState<string | undefined>(salonId ?? salonFromSession?.id)
  const [fetchedBrandColor, setFetchedBrandColor] = useState<string | null>(null)
  const [tenantIconUrl, setTenantIconUrl] = useState<string | null>(null)
  /** Layout da agenda: banco + cache local; ?agendaLayout= forçado na branch de design. */
  const [agendaLayout, setAgendaLayout] = useState<'menu1' | 'menu2'>(() => {
    if (typeof window === 'undefined') return 'menu1'
    const forced = new URLSearchParams(window.location.search).get('agendaLayout')
    if (forced === 'menu2' || forced === 'menu1') return forced
    try {
      const cached = localStorage.getItem(`mcj_agenda_layout_${salonSlug}`)
      if (cached === 'menu2' || cached === 'menu1') return cached
    } catch {
      /* ignore */
    }
    return 'menu1'
  })

  function applyAgendaLayout(next: 'menu1' | 'menu2') {
    setAgendaLayout(next)
    try {
      localStorage.setItem(`mcj_agenda_layout_${salonSlug}`, next)
    } catch {
      /* ignore */
    }
  }
  const [activeTab, setActiveTab] = useState<AdminTab>(isReceptionist ? 'agenda' : 'services')
  const [lightMode, setLightMode] = useState(false)
  const [mobileNavOpen, setMobileNavOpen] = useState(false)
  const [myLinkOpen, setMyLinkOpen] = useState(false)

  useEffect(() => {
    if (!visibleTabs.some((tab) => tab.id === activeTab)) {
      setActiveTab(visibleTabs[0]?.id ?? 'agenda')
    }
  }, [activeTab, visibleTabs])
  const [salonSubTab, setSalonSubTab] = useState<
    'general' | 'temas' | 'expediente' | 'comissao' | 'fila' | undefined
  >()

  useTenantFavicon(tenantIconUrl)

  // Atualiza plano da sessão (Super Admin pode ter mudado BASIC → PRO sem novo login)
  useEffect(() => {
    let cancelled = false
    async function refreshPlan() {
      const token = getSessionToken()
      const refreshToken = typeof window !== 'undefined' ? sessionStorage.getItem('refreshToken') : null
      if (!token || !refreshToken) return
      try {
        const res = await fetch(apiUrl('/auth/me'), {
          headers: { Authorization: `Bearer ${token}` },
        })
        if (!res.ok) return
        const data = await res.json()
        const user = (data?.user ?? data) as SessionUser
        const level = user?.tenant?.level
        if (cancelled || !user) return
        if (level === 'FREE' || level === 'BASIC' || level === 'PRO' || level === 'ENTERPRISE') {
          setTenantLevel(level)
        }
        const current = getSessionUser()
        setSession(token, refreshToken, {
          ...(current || user),
          ...user,
          tenant: {
            ...(current?.tenant || {}),
            ...(user.tenant || {}),
          },
        })
      } catch {
        /* mantém sessão local */
      }
    }
    void refreshPlan()
    return () => {
      cancelled = true
    }
  }, [])

  const handleNavigateTab = (
    tab: AdminTab,
    options?: { salonSubTab?: 'general' | 'temas' | 'expediente' | 'comissao' | 'fila' },
  ) => {
    if (!canRenderTab(tab)) return
    setActiveTab(tab)
    setMobileNavOpen(false)
    setSalonSubTab(tab === 'salao' ? options?.salonSubTab : undefined)
  }

  const brandColor = resolveBrandColor({
    prop: primaryColor,
    salon: salonFromSession ?? undefined,
    tenant: sessionUser?.tenant,
    fetched: fetchedBrandColor,
  })

  useEffect(() => {
    let cancelled = false

    async function resolveSalon() {
      try {
        const response = await fetch(apiUrl(`/queue/public/${salonSlug}`))
        if (!response.ok) return
        const data = await response.json()
        const id = data?.salon?.id ?? data?.salonId ?? data?.id
        const color =
          data?.tenant?.primaryColor ??
          data?.salon?.tenant?.primaryColor ??
          data?.primaryColor ??
          null
        const icon =
          (typeof data?.tenant?.faviconUrl === 'string' && data.tenant.faviconUrl) ||
          (typeof data?.tenant?.logoUrl === 'string' && data.tenant.logoUrl) ||
          null

        if (!cancelled) {
          // Sempre preferir o id do slug público — sessão antiga pode ter salonId
          // desatualizado e a aba Meus Serviços fica vazia sem erro.
          if (typeof id === 'string' && id.trim()) {
            setResolvedSalonId(id.trim())
          }
          if (!primaryColor && typeof color === 'string' && color.trim()) {
            setFetchedBrandColor(color.trim())
          }
          if (icon) setTenantIconUrl(icon)
          const layoutFromPublic = data?.salon?.adminAgendaLayout
          if (layoutFromPublic === 'menu2' || layoutFromPublic === 'menu1') {
            applyAgendaLayout(layoutFromPublic)
          }
        }
      } catch {
        /* fallback */
      }
    }

    resolveSalon()
    return () => {
      cancelled = true
    }
  }, [salonSlug, primaryColor, resolvedSalonId])

  useEffect(() => {
    // Override local na branch de design: /admin/leleco?agendaLayout=menu2
    if (typeof window !== 'undefined') {
      const forced = new URLSearchParams(window.location.search).get('agendaLayout')
      if (forced === 'menu2' || forced === 'menu1') {
        applyAgendaLayout(forced)
        return
      }
    }
    if (!resolvedSalonId) return
    let cancelled = false
    fetchSalon(resolvedSalonId)
      .then((salon) => {
        if (cancelled) return
        // Só aplica se a API trouxer o campo — evita sobrescrever cache com menu1
        // quando a resposta vier sem adminAgendaLayout.
        if (salon.adminAgendaLayout === 'menu2' || salon.adminAgendaLayout === 'menu1') {
          applyAgendaLayout(salon.adminAgendaLayout)
        }
      })
      .catch(() => {
        // Mantém cache/localStorage — não volta para menu1 se a API falhar.
      })
    return () => {
      cancelled = true
    }
  }, [resolvedSalonId, salonSlug])

  useEffect(() => {
    if (!mobileNavOpen) return
    const body = document.body
    const html = document.documentElement
    const scrollY = window.scrollY
    const prevBody = {
      overflow: body.style.overflow,
      position: body.style.position,
      top: body.style.top,
      left: body.style.left,
      right: body.style.right,
      width: body.style.width,
    }
    const prevHtmlOverflow = html.style.overflow
    // iOS Safari: overflow:hidden sozinho não trava o scroll — fixa o body.
    body.style.overflow = 'hidden'
    body.style.position = 'fixed'
    body.style.top = `-${scrollY}px`
    body.style.left = '0'
    body.style.right = '0'
    body.style.width = '100%'
    html.style.overflow = 'hidden'
    return () => {
      body.style.overflow = prevBody.overflow
      body.style.position = prevBody.position
      body.style.top = prevBody.top
      body.style.left = prevBody.left
      body.style.right = prevBody.right
      body.style.width = prevBody.width
      html.style.overflow = prevHtmlOverflow
      window.scrollTo(0, scrollY)
    }
  }, [mobileNavOpen])

  const handleLogout = () => {
    clearSession()
    router.push('/login')
  }

  const shellClass = lightMode ? '!bg-slate-100 !text-slate-950' : ''

  return (
    <AdminPageShell variant="client" className={shellClass} brandColor={brandColor}>
      <main className={`min-h-screen px-4 py-5 transition-colors sm:px-8 lg:px-10 ${lightMode ? 'text-slate-950' : 'text-slate-100'}`}>
        <div className="mx-auto max-w-[1180px]">
          {/* Mobile: hambúrguer à esquerda + barra Admin | Desktop: só a barra Admin */}
          <div className="mb-5 flex items-center gap-2.5">
            <button
              type="button"
              aria-label={mobileNavOpen ? 'Fechar menu' : 'Abrir menu'}
              aria-expanded={mobileNavOpen}
              onClick={() => setMobileNavOpen((v) => !v)}
              className={`relative z-[60] grid size-11 shrink-0 place-items-center rounded-xl transition md:hidden ${
                lightMode
                  ? 'border border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                  : 'border border-slate-700 bg-[#142035] text-slate-200 hover:bg-slate-800'
              }`}
              style={{ WebkitTapHighlightColor: 'transparent', touchAction: 'manipulation' }}
            >
              {mobileNavOpen ? <X className="size-5" /> : <Menu className="size-5" />}
            </button>

            <header
              className={`flex min-w-0 flex-1 items-center justify-between rounded-xl border px-4 py-3 text-[10px] font-bold ${
                lightMode ? 'border-slate-300 bg-white' : 'border-slate-700 bg-[#1d2a3e]'
              }`}
            >
              <span className={`flex min-w-0 items-center gap-2 ${lightMode ? 'text-slate-600' : 'text-slate-300'}`}>
                <span className="size-2 shrink-0 rounded-full bg-[var(--brand)] shadow-[0_0_8px_var(--brand)]" />
                <span className="truncate">
                  {isReceptionist ? 'Atendimento' : 'Admin'}: {resolvedOwner}
                </span>
                {isReceptionist ? (
                  <span className="hidden shrink-0 rounded-full bg-sky-100 px-2 py-0.5 text-[9px] font-bold uppercase tracking-wide text-sky-800 sm:inline">
                    Atendimento
                  </span>
                ) : null}
              </span>
              <button
                type="button"
                onClick={handleLogout}
                className="shrink-0 uppercase tracking-wide text-rose-400 transition-colors hover:text-rose-300"
              >
                Sair
              </button>
            </header>
          </div>

          <section className={`mb-6 border-b pb-5 text-center ${lightMode ? 'border-slate-300' : 'border-slate-700'}`}>
            <div className="mx-auto mb-2 flex size-10 items-center justify-center rounded-lg border border-[var(--brand)]/60 bg-[var(--brand)]/10 text-[var(--brand)]">
              <Scissors className="size-5 -rotate-45" />
            </div>
            <p
              className="mx-auto mb-1 w-fit rounded px-2 py-0.5 text-[8px] font-bold tracking-wide text-white"
              style={{ backgroundColor: 'var(--brand, #d5a85c)' }}
            >
              {brandUpper} · {PRODUCT_NAME_UPPER}
            </p>
            <h1 className={`text-lg font-bold ${lightMode ? 'text-slate-900' : 'text-white'}`}>{resolvedBrand}</h1>
            <p className={`mt-1 text-[9px] ${lightMode ? 'text-slate-500' : 'text-slate-400'}`}>
              {resolvedUnit} · Plano {planLabel} · /{salonSlug}
            </p>
          </section>

          <div className="mb-6 flex flex-wrap items-center justify-center gap-2">
            <button
              type="button"
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-[10px] font-bold uppercase tracking-wide transition ${
                lightMode
                  ? 'border-slate-300 text-slate-600 hover:bg-slate-50'
                  : 'border-slate-600 text-slate-300 hover:bg-slate-800/80'
              }`}
            >
              <Plus className="size-3.5" />
              Adicionar unidade
            </button>
            {canOpenMyLink ? (
              <button
                type="button"
                onClick={() => setMyLinkOpen(true)}
                className={`hidden items-center gap-1.5 rounded-lg border px-3 py-2 text-[10px] font-bold uppercase tracking-wide transition md:inline-flex ${
                  lightMode
                    ? 'border-slate-300 text-slate-700 hover:bg-slate-50'
                    : 'border-slate-600 text-slate-300 hover:bg-slate-800'
                }`}
              >
                <Link2 className="size-3.5" />
                Meu link
              </button>
            ) : null}
            {isOwner ? (
              <button
                type="button"
                onClick={() => handleNavigateTab('crm')}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3 py-2 text-[10px] font-bold uppercase tracking-wide text-[#10251f] transition hover:bg-emerald-400"
              >
                <MessageCircle className="size-3.5" />
                WhatsApp
              </button>
            ) : null}
            {isOwner ? (
              <button
                type="button"
                className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-[10px] font-bold uppercase tracking-wide transition ${
                  lightMode
                    ? 'border-slate-300 text-slate-700 hover:bg-slate-50'
                    : 'border-slate-600 text-slate-300 hover:bg-slate-800'
                }`}
              >
                <Camera className="size-3.5" />
                Instagram
              </button>
            ) : null}
            <button
              type="button"
              aria-label="Alternar tema"
              onClick={() => setLightMode((value) => !value)}
              className={`grid size-9 place-items-center rounded-full transition ${
                lightMode ? 'bg-slate-200 text-slate-700' : 'bg-[#1d2a3e] text-slate-300 hover:bg-[#142035]'
              }`}
            >
              {lightMode ? <Moon className="size-4" /> : <Sun className="size-4" />}
            </button>
            <button
              type="button"
              aria-label="Alterar senha"
              className={`grid size-9 place-items-center rounded-full transition ${
                lightMode ? 'bg-slate-200 text-slate-700' : 'bg-[#1d2a3e] text-slate-300 hover:bg-[#142035]'
              }`}
            >
              <Lock className="size-4" />
            </button>
          </div>

          <div className="mb-4 text-center">
            <h2 className="text-xl font-black tracking-tight">
              {isReceptionist ? 'Painel de Atendimento' : 'Painel Administrativo'}
            </h2>
            <p className={`mt-1 text-[10px] ${lightMode ? 'text-slate-600' : 'text-slate-400'}`}>
              Bem-vindo(a),{' '}
              <strong className={lightMode ? 'text-slate-900' : 'text-white'}>{resolvedOwner}</strong>
              {isReceptionist ? (
                <>
                  {' '}
                  · <span className="font-bold text-sky-500">Atendimento</span>
                </>
              ) : null}
            </p>
          </div>

          {/* Portal no body: Safari iOS quebra fixed dentro de overflow-x-hidden do shell. */}
          {mobileNavOpen && typeof document !== 'undefined'
            ? createPortal(
                <div
                  className="fixed inset-0 z-[200] md:hidden"
                  role="dialog"
                  aria-modal="true"
                  aria-label="Menu de funções"
                  style={{
                    // Cobrir safe-area / barra do Safari
                    paddingTop: 'env(safe-area-inset-top)',
                    paddingBottom: 'env(safe-area-inset-bottom)',
                  }}
                >
                  <button
                    type="button"
                    aria-label="Fechar menu"
                    className="absolute inset-0 bg-black/60"
                    onClick={() => setMobileNavOpen(false)}
                  />
                  <aside
                    className={`absolute inset-y-0 left-0 flex w-[min(100%,300px)] max-w-[85vw] flex-col border-r shadow-2xl ${
                      lightMode
                        ? 'border-slate-200 bg-white text-slate-900'
                        : 'border-slate-700 bg-[#0b1224] text-slate-100'
                    }`}
                    style={{
                      paddingTop: 'env(safe-area-inset-top)',
                      paddingBottom: 'env(safe-area-inset-bottom)',
                      // Evita transform/animation que no Safari às vezes deixa o painel fora da tela
                      WebkitTransform: 'translateZ(0)',
                      transform: 'translateZ(0)',
                    }}
                  >
                    <div
                      className={`flex items-center justify-between border-b px-4 py-4 ${
                        lightMode ? 'border-slate-200' : 'border-slate-700'
                      }`}
                    >
                      <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-slate-400">
                        Funções
                      </p>
                      <button
                        type="button"
                        aria-label="Fechar menu"
                        onClick={() => setMobileNavOpen(false)}
                        className={`grid size-9 place-items-center rounded-lg transition ${
                          lightMode ? 'hover:bg-slate-100' : 'hover:bg-[#1d2a3e]'
                        }`}
                      >
                        <X className="size-4" />
                      </button>
                    </div>
                    <nav
                      aria-label="Navegação administrativa mobile"
                      className="flex-1 space-y-1 overflow-y-auto overscroll-contain p-3 [-webkit-overflow-scrolling:touch]"
                    >
                      {canOpenMyLink ? (
                        <button
                          type="button"
                          onClick={() => {
                            setMobileNavOpen(false)
                            setMyLinkOpen(true)
                          }}
                          className={`flex w-full items-center gap-3 rounded-xl border px-3 py-3 text-left text-sm font-medium transition ${
                            lightMode
                              ? 'border-transparent text-slate-600 hover:bg-slate-50'
                              : 'border-transparent text-slate-300 hover:bg-[#1d2a3e]/70'
                          }`}
                        >
                          <Link2 className="size-4 shrink-0" />
                          <span className="flex-1">Meu link</span>
                        </button>
                      ) : null}
                      {visibleTabs.map(({ id, label, icon: Icon }) => {
                        const selected = activeTab === id
                        return (
                          <button
                            key={id}
                            type="button"
                            onClick={() => {
                              handleNavigateTab(id)
                            }}
                            className={`flex w-full min-h-11 items-center gap-3 rounded-xl border px-3 py-3 text-left text-sm font-medium transition ${
                              selected
                                ? lightMode
                                  ? 'border-slate-900 bg-slate-50 text-slate-900'
                                  : 'border-white/80 bg-[#1d2a3e] text-white'
                                : lightMode
                                  ? 'border-transparent text-slate-600 hover:bg-slate-50'
                                  : 'border-transparent text-slate-300 hover:bg-[#1d2a3e]/70'
                            }`}
                          >
                            <Icon
                              className={`size-4 shrink-0 ${selected ? 'text-[var(--brand)]' : ''}`}
                            />
                            <span className="flex-1">{label}</span>
                          </button>
                        )
                      })}
                    </nav>
                  </aside>
                </div>,
                document.body,
              )
            : null}

          {/* Desktop / tablet: horizontal tabs */}
          <nav
            aria-label="Navegação administrativa"
            className={`mb-8 hidden gap-4 overflow-x-auto scrollbar-none border-b md:flex ${
              lightMode ? 'border-gray-200' : 'border-slate-700'
            }`}
          >
            {visibleTabs.map(({ id, label, icon: Icon }) => {
              const selected = activeTab === id
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => handleNavigateTab(id)}
                  className={`flex shrink-0 items-center gap-2 whitespace-nowrap border-b-2 pb-3 text-sm font-medium transition-colors ${
                    selected
                      ? 'border-[var(--brand)] text-[var(--brand)]'
                      : lightMode
                        ? 'border-transparent text-gray-500 hover:text-gray-700'
                        : 'border-transparent text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <Icon className="size-4" />
                  {label}
                </button>
              )
            })}
          </nav>

          <section className="pt-2">
            {!resolvedSalonId ? (
              <div className={`rounded-xl border border-dashed p-8 text-center text-[10px] font-bold uppercase tracking-wide ${lightMode ? 'border-slate-300 text-slate-500' : 'border-slate-600 text-slate-400'}`}>
                Identificando salão... Se demorar, saia e entre novamente.
              </div>
            ) : (
              <>
                {activeTab === 'services' && canRenderTab('services') && (
                  <AdminServicesTab salonId={resolvedSalonId} lightMode={lightMode} />
                )}
                {activeTab === 'assinaturas' && canRenderTab('assinaturas') && (
                  <AdminSubscriptionsTab salonId={resolvedSalonId} lightMode={lightMode} />
                )}
                {activeTab === 'agenda' && canRenderTab('agenda') && (
                  agendaLayout === 'menu2' ? (
                    <AdminAgendaMenu2 salonId={resolvedSalonId} lightMode={lightMode} />
                  ) : (
                    <AdminAgendaTab salonId={resolvedSalonId} lightMode={lightMode} />
                  )
                )}
                {activeTab === 'cancelados' && canRenderTab('cancelados') && (
                  <AdminCancelledTab salonId={resolvedSalonId} lightMode={lightMode} />
                )}
                {activeTab === 'clientes' && canRenderTab('clientes') && (
                  <AdminClientsTab
                    salonId={resolvedSalonId}
                    lightMode={lightMode}
                    onNavigateTab={handleNavigateTab}
                  />
                )}
                {activeTab === 'financeiro' && canRenderTab('financeiro') && (
                  <AdminFinancialTab salonId={resolvedSalonId} lightMode={lightMode} />
                )}
                {activeTab === 'equipe' && canRenderTab('equipe') && (
                  <AdminTeamTab salonId={resolvedSalonId} lightMode={lightMode} />
                )}
                {activeTab === 'estoque' && canRenderTab('estoque') && (
                  <AdminStockTab salonId={resolvedSalonId} lightMode={lightMode} />
                )}
                {activeTab === 'fila' && canRenderTab('fila') && (
                  <AdminQueueTab
                    salonId={resolvedSalonId}
                    salonSlug={salonSlug}
                    lightMode={lightMode}
                    onNavigateTab={handleNavigateTab}
                    onOpenMyLink={() => setMyLinkOpen(true)}
                  />
                )}
                {activeTab === 'crm' && canRenderTab('crm') && (
                  <AdminCrmTab
                    salonId={resolvedSalonId}
                    salonSlug={salonSlug}
                    lightMode={lightMode}
                  />
                )}
                {activeTab === 'salao' && canRenderTab('salao') && (
                  <AdminSalonTab
                    salonId={resolvedSalonId}
                    lightMode={lightMode}
                    initialSalonSubTab={salonSubTab}
                  />
                )}
                {activeTab === 'ajuda' && canRenderTab('ajuda') && (
                  <AdminHelpTab
                    lightMode={lightMode}
                    visibleTabIds={visibleTabs.map((tab) => tab.id)}
                    canOpenMyLink={canOpenMyLink}
                    onNavigateTab={handleNavigateTab}
                    onOpenMyLink={() => setMyLinkOpen(true)}
                  />
                )}
              </>
            )}
          </section>
        </div>
      </main>

      {myLinkOpen && resolvedSalonId ? (
        <AdminMyLinkPanel
          salonId={resolvedSalonId}
          salonSlug={salonSlug}
          lightMode={lightMode}
          canEditSalonLink={isOwner}
          queueFeatureEnabled
          onClose={() => setMyLinkOpen(false)}
        />
      ) : null}
    </AdminPageShell>
  )
}
