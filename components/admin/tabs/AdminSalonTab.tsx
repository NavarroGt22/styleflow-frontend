'use client'

import {
  CalendarDays,
  Clock3,
  DollarSign,
  ExternalLink,
  Lightbulb,
  MapPin,
  MessageCircle,
  Palette,
  Save,
  Store,
  Users,
} from 'lucide-react'
import InstagramIcon from '@/components/icons/InstagramIcon'
import { FormEvent, useEffect, useMemo, useState } from 'react'
import ImageFileUpload from '../ImageFileUpload'
import {
  AdminButton,
  AdminError,
  AdminLoading,
  inputClass,
  labelClass,
  sectionClass,
} from '../ui/AdminUi'
import type { AdminTabProps, SalonSettings } from '@/lib/admin/types'
import { fetchProfessionals, fetchSalon, normalizeInstagram, updateProfessional, updateSalon } from '@/lib/admin/api'
import { resolveClientLink } from '@/lib/admin/platform-urls'
import WeekdayHoursEditor, {
  DEFAULT_CLOSED_DAY_MESSAGE,
  DEFAULT_OPEN_WEEKDAYS,
  type PrepTimeDraft,
} from '../WeekdayHoursEditor'
import {
  type DayHoursMap,
  dayHoursFromLegacy,
  hoursForWeekday,
  legacyRangeFromDayHours,
  openWeekdaysFromDayHours,
  resolveDayHoursFromSalon,
  weekdayInSaoPaulo,
} from '@/lib/day-hours'

type SubTab = 'general' | 'temas' | 'expediente' | 'comissao'

const ACCENT = 'var(--brand, #d5a85c)'

const subTabs: { id: SubTab; label: string; shortLabel: string; icon: typeof Store }[] = [
  { id: 'general', label: 'Dados Gerais', shortLabel: 'Dados', icon: Store },
  { id: 'temas', label: 'Estilo / Temas', shortLabel: 'Temas', icon: Palette },
  { id: 'expediente', label: 'Funcionamento', shortLabel: 'Func.', icon: Clock3 },
  { id: 'comissao', label: 'Pagamentos', shortLabel: 'Pagamentos', icon: DollarSign },
]

function normalizeSalonSubTab(value?: string | null): SubTab {
  if (value === 'temas' || value === 'expediente' || value === 'comissao' || value === 'general') {
    return value
  }
  // Antiga aba "Fila & Agendamento" virou parte de Funcionamento.
  if (value === 'fila') return 'expediente'
  return 'general'
}

const COLOR_PRESETS = [
  { id: 'ouro', label: 'Ouro (padrão)', primary: '#d5a85c', secondary: '#1c1917' },
  { id: 'verde', label: 'Verde clássico', primary: '#16a34a', secondary: '#111827' },
  { id: 'nobre', label: 'Nobre escuro', primary: '#c4a574', secondary: '#0f172a' },
  { id: 'urbano', label: 'Urbano', primary: '#ea580c', secondary: '#171717' },
] as const

const WEEKDAY_LABELS = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado']

const SUBTAB_COPY: Record<SubTab, { title: string; subtitle: string }> = {
  general: {
    title: 'Dados gerais',
    subtitle: 'Gerencie as informações principais da sua barbearia.',
  },
  temas: {
    title: 'Estilo / Temas',
    subtitle: 'Cores, logo e capa da página que o cliente abre pelo link.',
  },
  expediente: {
    title: 'Funcionamento',
    subtitle: 'Horários, modalidade agenda/fila, regras e geofence.',
  },
  comissao: {
    title: 'Pagamentos',
    subtitle: 'Entrada online e comissão de produtos da equipe.',
  },
}

const SALON_MOTION_CSS = `
.salon-panel {
  animation: salonRise 420ms cubic-bezier(0.22, 1, 0.36, 1) both;
}
.salon-enter {
  animation: salonRise 420ms cubic-bezier(0.22, 1, 0.36, 1) both;
  animation-delay: var(--salon-delay, 0ms);
}
.salon-reveal {
  animation: salonRise 320ms cubic-bezier(0.22, 1, 0.36, 1) both;
}
.salon-toast {
  animation: salonRise 260ms ease-out both;
}
.salon-lift {
  transition: transform 180ms ease, box-shadow 180ms ease, background-color 180ms ease, border-color 180ms ease;
}
.salon-lift:hover { transform: translateY(-2px); }
.salon-press:active { transform: translateY(1px) scale(0.98); }
.salon-tab {
  transition: background-color 200ms ease, color 200ms ease, transform 160ms ease, box-shadow 200ms ease;
}
.salon-tab:active { transform: scale(0.97); }
.salon-swatch {
  transition: background-color 280ms ease, box-shadow 200ms ease, transform 180ms ease;
}
.salon-preview-shell {
  transition: background 320ms ease, box-shadow 240ms ease;
}
.salon-preview-btn {
  transition: background-color 280ms ease, color 280ms ease, transform 160ms ease;
}
.salon-bar {
  transition: width 500ms cubic-bezier(0.22, 1, 0.36, 1);
}
@keyframes salonRise {
  from { opacity: 0; transform: translateY(10px); }
  to { opacity: 1; transform: none; }
}
@media (prefers-reduced-motion: reduce) {
  .salon-panel, .salon-enter, .salon-reveal, .salon-toast { animation: none !important; }
  .salon-lift, .salon-tab, .salon-swatch, .salon-preview-shell, .salon-preview-btn, .salon-bar { transition: none !important; }
  .salon-lift:hover, .salon-tab:active, .salon-press:active { transform: none !important; }
}
`

function SwitchRow({
  checked,
  onChange,
  title,
  description,
  lightMode,
}: {
  checked: boolean
  onChange: (value: boolean) => void
  title: string
  description?: string
  lightMode: boolean
}) {
  return (
    <div className="flex items-start justify-between gap-3 py-2.5">
      <div className="min-w-0">
        <p className={`text-sm font-semibold ${lightMode ? 'text-slate-900' : 'text-white'}`}>{title}</p>
        {description ? (
          <p className={`mt-0.5 text-xs ${lightMode ? 'text-slate-500' : 'text-slate-400'}`}>{description}</p>
        ) : null}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={title}
        onClick={() => onChange(!checked)}
        className={`mt-0.5 h-6 w-11 shrink-0 rounded-full p-0.5 transition-colors duration-200 ease-out ${
          checked ? '' : lightMode ? 'bg-slate-300' : 'bg-slate-600'
        }`}
        style={checked ? { backgroundColor: ACCENT } : undefined}
      >
        <span
          className={`block size-5 rounded-full bg-white shadow transition-transform duration-200 ease-out ${
            checked ? 'translate-x-5' : 'translate-x-0'
          }`}
        />
      </button>
    </div>
  )
}

function onlyDigits(value: string) {
  return value.replace(/\D/g, '')
}

function choiceCardClass(lightMode: boolean, selected: boolean) {
  const base = 'salon-lift salon-press'
  if (selected) {
    return `${base} ${
      lightMode
        ? 'border-[color-mix(in_srgb,var(--brand,#d5a85c)_65%,#94a3b8)] bg-[color-mix(in_srgb,var(--brand,#d5a85c)_12%,white)] ring-1 ring-[color-mix(in_srgb,var(--brand,#d5a85c)_50%,transparent)]'
        : 'border-[color-mix(in_srgb,var(--brand,#d5a85c)_50%,#64748b)] bg-[color-mix(in_srgb,var(--brand,#d5a85c)_14%,transparent)] ring-1 ring-[color-mix(in_srgb,var(--brand,#d5a85c)_35%,transparent)]'
    }`
  }
  return `${base} ${lightMode ? 'border-slate-200 bg-white hover:border-slate-300' : 'border-slate-600 bg-slate-800 hover:border-slate-500'}`
}

export default function AdminSalonTab({
  salonId,
  lightMode = false,
  initialSalonSubTab,
}: AdminTabProps) {
  const [salon, setSalon] = useState<SalonSettings | null>(null)
  const [subTab, setSubTab] = useState<SubTab>(() => normalizeSalonSubTab(initialSalonSubTab))

  useEffect(() => {
    if (initialSalonSubTab) setSubTab(normalizeSalonSubTab(initialSalonSubTab))
  }, [initialSalonSubTab])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  const [cep, setCep] = useState('')
  const [geoBusy, setGeoBusy] = useState(false)
  const [form, setForm] = useState({
    name: '',
    phone: '',
    instagramUrl: '',
    address: '',
    latitude: '' as string,
    longitude: '' as string,
    queueRadiusMeters: '250',
    openTime: '09:00',
    closeTime: '18:00',
    openWeekdays: DEFAULT_OPEN_WEEKDAYS as number[],
    dayHours: dayHoursFromLegacy(DEFAULT_OPEN_WEEKDAYS, '09:00', '18:00') as DayHoursMap,
    closedDayMessage: DEFAULT_CLOSED_DAY_MESSAGE,
    bookingCalendarMode: 'WEEK' as 'WEEK' | 'TODAY',
    tenantName: '',
    customBrandName: '',
    slug: '',
    primaryColor: '#d5a85c',
    secondaryColor: '#1c1917',
    historyText: '',
    lpSinceYear: '',
    logoUrl: '',
    heroImageUrl: '',
    faviconUrl: '',
    productCommissionEnabled: false,
    productCommissionRate: '10',
    allowOnlineDeposit50: false,
    requireOnlineDeposit: false,
    queueMode: false,
    queueAutoAdvance: false,
    queueAllowClientView: true,
    queueAllowSkip: false,
    loyaltyResetMode: 'LIFETIME' as 'LIFETIME' | 'MONTHLY',
    bookingSlotIntervalMinutes: 30,
  })
  const [prepDrafts, setPrepDrafts] = useState<PrepTimeDraft[]>([])

  function applySalonData(data: SalonSettings) {
    setSalon(data)
    setCep(data.cep || '')
    const dayHours = resolveDayHoursFromSalon(data)
    const range = legacyRangeFromDayHours(dayHours)
    setForm({
      name: data.name || '',
      phone: data.phone || '',
      instagramUrl: data.instagramUrl || '',
      address: data.address || '',
      latitude: data.latitude != null ? String(data.latitude) : '',
      longitude: data.longitude != null ? String(data.longitude) : '',
      queueRadiusMeters: String(data.queueRadiusMeters ?? 250),
      openTime: range.openTime,
      closeTime: range.closeTime,
      openWeekdays: openWeekdaysFromDayHours(dayHours),
      dayHours,
      closedDayMessage: data.closedDayMessage || DEFAULT_CLOSED_DAY_MESSAGE,
      bookingCalendarMode: data.bookingCalendarMode === 'TODAY' ? 'TODAY' : 'WEEK',
      tenantName: data.tenant?.name || '',
      customBrandName: data.tenant?.customBrandName || '',
      slug: data.slug || '',
      primaryColor: data.tenant?.primaryColor || '#d5a85c',
      secondaryColor: data.tenant?.secondaryColor || '#1c1917',
      historyText: data.tenant?.historyText || '',
      lpSinceYear: data.tenant?.lpSinceYear ? String(data.tenant.lpSinceYear) : '',
      logoUrl: data.tenant?.logoUrl || '',
      heroImageUrl: data.tenant?.heroImageUrl || '',
      faviconUrl: data.tenant?.faviconUrl || '',
      productCommissionEnabled: Boolean(data.productCommissionEnabled),
      productCommissionRate: String(data.productCommissionRate ?? 10),
      allowOnlineDeposit50: Boolean(data.allowOnlineDeposit50),
      requireOnlineDeposit: Boolean(data.allowOnlineDeposit50) && Boolean(data.requireOnlineDeposit),
      queueMode: Boolean(data.queueMode),
      queueAutoAdvance: Boolean(data.queueAutoAdvance),
      queueAllowClientView: data.queueAllowClientView !== false,
      queueAllowSkip: Boolean(data.queueAllowSkip),
      loyaltyResetMode: data.loyaltyResetMode === 'MONTHLY' ? 'MONTHLY' : 'LIFETIME',
      bookingSlotIntervalMinutes: [5, 10, 15, 20, 25, 30, 60].includes(Number(data.bookingSlotIntervalMinutes))
        ? Number(data.bookingSlotIntervalMinutes)
        : 30,
    })
  }

  async function load() {
    if (!salonId) {
      setLoading(false)
      setError('Salão não identificado. Faça login novamente.')
      return
    }
    setLoading(true)
    setError('')
    try {
      const [salonData, professionals] = await Promise.all([
        fetchSalon(salonId),
        fetchProfessionals(salonId).catch(() => []),
      ])
      applySalonData(salonData)
      setPrepDrafts(
        professionals.map((professional) => ({
          id: professional.id,
          name: professional.user?.name || 'Profissional',
          prepMinutes: String(professional.prepMinutes ?? 0),
        })),
      )
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao carregar salão.')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    load()
  }, [salonId])

  const whatsappLink = useMemo(() => {
    const digits = onlyDigits(form.phone)
    return digits ? `https://wa.me/55${digits}` : ''
  }, [form.phone])

  const instagramLink = useMemo(() => normalizeInstagram(form.instagramUrl), [form.instagramUrl])

  async function lookupCep() {
    const clean = onlyDigits(cep)
    if (clean.length !== 8) return
    try {
      const response = await fetch(`https://viacep.com.br/ws/${clean}/json/`)
      const data = await response.json()
      if (data.erro) return
      const address = [data.logradouro, data.bairro, data.localidade, data.uf].filter(Boolean).join(' - ')
      setForm((current) => ({ ...current, address: address || current.address }))
      // ViaCEP só preenche texto — em seguida tenta o pino no mapa.
      if (address) void geocodeFromAddress(address)
    } catch {
      /* ignore */
    }
  }

  async function captureAdminGps() {
    setGeoBusy(true)
    setError('')
    try {
      const coords = await new Promise<GeolocationPosition>((resolve, reject) => {
        if (!navigator.geolocation) {
          reject(new Error('Geolocalização indisponível neste navegador.'))
          return
        }
        navigator.geolocation.getCurrentPosition(resolve, reject, {
          enableHighAccuracy: true,
          timeout: 15000,
        })
      })
      setForm((current) => ({
        ...current,
        latitude: String(coords.coords.latitude),
        longitude: String(coords.coords.longitude),
      }))
      setSuccess('Coordenadas capturadas do GPS deste aparelho. Salve as configurações.')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível obter o GPS.')
    } finally {
      setGeoBusy(false)
    }
  }

  async function geocodeFromAddress(addressOverride?: string) {
    const addressText = (addressOverride ?? form.address).trim()
    const query = [addressText, cep ? `CEP ${onlyDigits(cep)}` : '', 'Brasil'].filter(Boolean).join(', ')
    if (!addressText) {
      setError('Preencha o endereço (ou busque pelo CEP) antes de geocodificar.')
      return
    }
    setGeoBusy(true)
    setError('')
    try {
      const url = `https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(query)}`
      const response = await fetch(url, {
        headers: {
          Accept: 'application/json',
        },
      })
      if (!response.ok) {
        throw new Error('Serviço de mapa indisponível no momento.')
      }
      const data = (await response.json()) as Array<{ lat: string; lon: string }>
      if (!data?.[0]?.lat || !data?.[0]?.lon) {
        setError('Não achei coordenadas para esse endereço. Tente “Usar GPS” no local da barbearia.')
        return
      }
      setForm((current) => ({
        ...current,
        latitude: String(data[0].lat),
        longitude: String(data[0].lon),
      }))
      setSuccess('Pino no mapa estimado. Confira em “Ver no mapa” e salve as alterações.')
    } catch {
      setError('Falha ao estimar o mapa (rede/bloqueio). Use “Usar GPS” na barbearia e salve.')
    } finally {
      setGeoBusy(false)
    }
  }

  function clearGeofence() {
    setForm((current) => ({ ...current, latitude: '', longitude: '' }))
    setSuccess('Geofence desativado (sem ponto). Salve para aplicar — join sem GPS.')
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    if (!salonId) return
    setSaving(true)
    setError('')
    setSuccess('')
    try {
      const latRaw = form.latitude.trim()
      const lngRaw = form.longitude.trim()
      const latitude = latRaw === '' ? null : Number(latRaw)
      const longitude = lngRaw === '' ? null : Number(lngRaw)
      if (latRaw && (!Number.isFinite(latitude) || latitude! < -90 || latitude! > 90)) {
        throw new Error('Latitude inválida.')
      }
      if (lngRaw && (!Number.isFinite(longitude) || longitude! < -180 || longitude! > 180)) {
        throw new Error('Longitude inválida.')
      }

      const range = legacyRangeFromDayHours(form.dayHours)
      const updated = await updateSalon(salonId, {
        name: form.name,
        phone: onlyDigits(form.phone),
        address: form.address,
        cep: onlyDigits(cep) || null,
        latitude,
        longitude,
        queueRadiusMeters: Number(form.queueRadiusMeters) || 250,
        dayHours: form.dayHours,
        openTime: range.openTime,
        closeTime: range.closeTime,
        openWeekdays: openWeekdaysFromDayHours(form.dayHours),
        closedDayMessage: form.closedDayMessage.trim() || DEFAULT_CLOSED_DAY_MESSAGE,
        bookingCalendarMode: form.bookingCalendarMode,
        instagramUrl: normalizeInstagram(form.instagramUrl) || null,
        slug: form.slug,
        queueMode: form.queueMode,
        queueAutoAdvance: form.queueAutoAdvance,
        queueAllowClientView: form.queueAllowClientView,
        queueAllowSkip: form.queueAllowSkip,
        productCommissionEnabled: form.productCommissionEnabled,
        productCommissionRate: Number(form.productCommissionRate) || 10,
        allowOnlineDeposit50: form.allowOnlineDeposit50,
        requireOnlineDeposit: form.allowOnlineDeposit50 ? form.requireOnlineDeposit : false,
        primaryColor: form.primaryColor,
        secondaryColor: form.secondaryColor || null,
        customBrandName: form.customBrandName.trim() || null,
        historyText: form.historyText.slice(0, 800),
        tenantName: form.tenantName,
        lpSinceYear: form.lpSinceYear?.trim() || null,
        logoUrl: form.logoUrl || null,
        heroImageUrl: form.heroImageUrl || null,
        faviconUrl: form.faviconUrl || null,
        loyaltyResetMode: form.loyaltyResetMode,
        bookingSlotIntervalMinutes: form.bookingSlotIntervalMinutes,
      })
      await Promise.all(
        prepDrafts.map((professional) => {
          const minutes = Math.min(240, Math.max(0, Math.floor(Number(professional.prepMinutes) || 0)))
          return updateProfessional(professional.id, { prepMinutes: minutes })
        }),
      )
      if (
        form.allowOnlineDeposit50 === true &&
        updated.allowOnlineDeposit50 !== true
      ) {
        throw new Error(
          'A API não gravou a entrada de 50%. O backend/migration de depósito ainda não está em produção — peça o deploy da API (styleflow-backend) e a migration salon_online_deposit_50.',
        )
      }
      applySalonData(updated)
      setSuccess('Configurações salvas com sucesso.')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao salvar.')
    } finally {
      setSaving(false)
    }
  }

  const openDaysCount = useMemo(() => openWeekdaysFromDayHours(form.dayHours).length, [form.dayHours])

  const hoursSummary = useMemo(() => {
    const openDays = openWeekdaysFromDayHours(form.dayHours)
    if (!openDays.length) return 'Nenhum dia aberto'
    const samples = openDays.map((d) => hoursForWeekday(form.dayHours, d))
    const first = samples.find(Boolean)
    const same =
      first &&
      samples.every((h) => h && h.open === first.open && h.close === first.close)
    if (same && first) {
      const labels = openDays.map((d) => WEEKDAY_LABELS[d]?.slice(0, 3) || String(d))
      return `${labels[0]}–${labels[labels.length - 1]}: ${first.open} – ${first.close}`
    }
    return `${openDays.length} dias com horário próprio`
  }, [form.dayHours])

  const profileScore = useMemo(() => {
    const checks = [
      Boolean(form.name.trim()),
      Boolean(onlyDigits(form.phone).length >= 10),
      Boolean(form.address.trim()),
      Boolean(form.instagramUrl.trim()),
      Boolean(form.logoUrl),
      Boolean(form.heroImageUrl),
      Boolean(form.historyText.trim()),
      openDaysCount > 0,
      Boolean(form.latitude && form.longitude),
      Boolean(form.slug.trim()),
    ]
    const done = checks.filter(Boolean).length
    return Math.round((done / checks.length) * 100)
  }, [form, openDaysCount])

  const activeChannels = useMemo(() => {
    const list: string[] = []
    if (onlyDigits(form.phone).length >= 10) list.push('WhatsApp')
    if (form.instagramUrl.trim()) list.push('Instagram')
    if (form.slug.trim()) list.push('Site / link')
    if (form.address.trim()) list.push('Endereço')
    return list
  }, [form.phone, form.instagramUrl, form.slug, form.address])

  const publicPreviewUrl = useMemo(() => {
    const slug = form.slug || salon?.slug || ''
    return resolveClientLink(slug, salon?.tenant?.clientDomain)
  }, [form.slug, salon?.slug, salon?.tenant?.clientDomain])

  const hasMapPin = Boolean(form.latitude.trim() && form.longitude.trim())

  const title = lightMode ? 'text-slate-900' : 'text-white'
  const muted = lightMode ? 'text-slate-500' : 'text-slate-400'
  const card = lightMode ? 'border-slate-200 bg-white' : 'border-slate-700 bg-[#1d2a3e]'

  if (loading) {
    return (
      <section className={sectionClass(lightMode)}>
        <AdminLoading lightMode={lightMode} />
      </section>
    )
  }

  const headerCopy = SUBTAB_COPY[subTab]

  return (
    <div className="space-y-3 sm:space-y-4">
      <style dangerouslySetInnerHTML={{ __html: SALON_MOTION_CSS }} />
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h3 className={`text-base font-bold sm:text-lg ${title}`}>{headerCopy.title}</h3>
          <p className={`mt-0.5 text-xs sm:mt-1 sm:text-sm ${muted}`}>{headerCopy.subtitle}</p>
        </div>
        {subTab === 'general' || subTab === 'temas' ? (
          <div className="flex flex-wrap gap-2">
            <a
              href={publicPreviewUrl}
              target="_blank"
              rel="noreferrer"
              className={`salon-lift salon-press inline-flex h-10 items-center gap-1.5 rounded-xl border px-3 text-sm font-semibold ${
                lightMode ? 'border-slate-200 text-slate-700' : 'border-slate-600 text-slate-200'
              }`}
            >
              <ExternalLink className="size-3.5" /> Visualizar página
            </a>
          </div>
        ) : null}
      </div>

      {error ? <AdminError message={error} /> : null}
      {success ? (
        <p className="salon-toast text-sm font-semibold text-emerald-600">{success}</p>
      ) : null}

      {/* Abas — 2×2 no mobile (4 abas), faixa no desktop */}
      <div
        className={`mb-3 grid grid-cols-2 gap-1.5 rounded-xl border p-2 sm:mb-4 sm:flex sm:gap-2 sm:overflow-x-auto sm:overscroll-x-contain sm:p-2.5 sm:scrollbar-none ${
          lightMode ? 'border-slate-200 bg-white' : 'border-slate-700 bg-[#1d2a3e]'
        }`}
        style={{ WebkitOverflowScrolling: 'touch' }}
        role="tablist"
        aria-label="Seções do salão"
      >
        {subTabs.map(({ id, label, shortLabel, icon: Icon }) => {
            const active = subTab === id
            return (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setSubTab(id)}
                className={`salon-tab inline-flex min-h-11 w-full items-center justify-center gap-1 rounded-lg px-2 py-2 text-[11px] font-semibold sm:min-h-0 sm:w-auto sm:shrink-0 sm:gap-2 sm:rounded-xl sm:px-3.5 sm:py-2.5 sm:text-sm ${
                  active
                    ? 'text-slate-900 shadow-md'
                    : lightMode
                      ? 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                      : 'bg-[#142035] text-slate-400 hover:text-white'
                }`}
                style={active ? { backgroundColor: ACCENT } : undefined}
              >
                <Icon className="size-3.5 shrink-0 sm:size-4" />
                <span className="truncate sm:hidden">{shortLabel}</span>
                <span className="hidden sm:inline">{label}</span>
              </button>
            )
          })}
      </div>

      {subTab === 'general' ? (
        <form key="general" onSubmit={handleSubmit} className="salon-panel space-y-3">
          <div className="flex justify-end">
            <AdminButton type="submit" disabled={saving} className="salon-press h-10">
              <Save className="size-4" />
              {saving ? 'Salvando...' : 'Salvar alterações'}
            </AdminButton>
          </div>
          <div className="grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-4">
            {[
              {
                label: 'Perfil completo',
                value: `${profileScore}%`,
                hint: profileScore >= 90 ? 'Quase pronto' : 'Complete logo, capa e horário',
                bar: profileScore,
              },
              {
                label: 'Horário configurado',
                value: `${openDaysCount} dias`,
                hint: hoursSummary,
              },
              {
                label: 'Canais ativos',
                value: String(activeChannels.length),
                hint: activeChannels.length ? activeChannels.join(', ') : 'Nenhum canal',
              },
              {
                label: 'Última atualização',
                value: 'agora',
                hint: 'Salve para publicar as mudanças',
              },
            ].map((kpi, index) => (
              <div
                key={kpi.label}
                className={`salon-enter salon-lift rounded-2xl border p-3 sm:p-4 ${card}`}
                style={{ ['--salon-delay' as string]: `${index * 55}ms` }}
              >
                <p className={`text-[11px] font-semibold uppercase tracking-wide ${muted}`}>{kpi.label}</p>
                <p className={`mt-2 text-2xl font-bold tracking-tight ${title}`}>{kpi.value}</p>
                {'bar' in kpi && typeof kpi.bar === 'number' ? (
                  <div className={`mt-2 h-1.5 overflow-hidden rounded-full ${lightMode ? 'bg-slate-100' : 'bg-slate-800'}`}>
                    <div
                      className="salon-bar h-full rounded-full"
                      style={{ width: `${kpi.bar}%`, backgroundColor: ACCENT }}
                    />
                  </div>
                ) : null}
                <p className={`mt-1 text-xs ${muted}`}>{kpi.hint}</p>
              </div>
            ))}
          </div>

          <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1.35fr)_minmax(280px,0.9fr)]">
            <div className="space-y-4">
              <div className={`salon-enter rounded-2xl border p-4 sm:p-5 ${card}`} style={{ ['--salon-delay' as string]: '80ms' }}>
                <h4 className={`text-base font-bold ${title}`}>Informações da barbearia</h4>
                <p className={`mt-1 text-xs ${muted}`}>Nome, contato e texto que aparece no perfil público.</p>
                <div className="mt-4 grid gap-3 sm:grid-cols-2">
                  <div className="sm:col-span-2">
                    <label className={labelClass(lightMode)}>Nome da barbearia</label>
                    <input
                      value={form.name}
                      onChange={(e) => setForm({ ...form, name: e.target.value })}
                      className={inputClass(lightMode)}
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className={labelClass(lightMode)}>Nome fantasia</label>
                    <input
                      value={form.customBrandName}
                      onChange={(e) => setForm({ ...form, customBrandName: e.target.value })}
                      placeholder="Ex.: Exemplo Barber Shop"
                      className={inputClass(lightMode)}
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className={labelClass(lightMode)}>Descrição curta</label>
                    <textarea
                      rows={3}
                      maxLength={800}
                      value={form.historyText}
                      onChange={(e) => setForm({ ...form, historyText: e.target.value })}
                      placeholder="Conte em poucas linhas o estilo da casa…"
                      className={`${inputClass(lightMode)} h-auto py-3`}
                    />
                  </div>
                  <div>
                    <label className={labelClass(lightMode)}>Telefone / WhatsApp</label>
                    <input
                      value={form.phone}
                      onChange={(e) => setForm({ ...form, phone: e.target.value })}
                      className={inputClass(lightMode)}
                    />
                    {whatsappLink ? (
                      <a
                        href={whatsappLink}
                        target="_blank"
                        rel="noreferrer"
                        className="mt-1.5 inline-flex text-xs font-semibold text-emerald-600 hover:underline"
                      >
                        Testar WhatsApp ↗
                      </a>
                    ) : null}
                  </div>
                  <div>
                    <label className={labelClass(lightMode)}>Instagram</label>
                    <div className="relative">
                      <InstagramIcon
                        className={`pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 ${
                          lightMode ? 'text-pink-500' : 'text-pink-400'
                        }`}
                        size={16}
                      />
                      <input
                        value={form.instagramUrl}
                        onChange={(e) => setForm({ ...form, instagramUrl: e.target.value })}
                        placeholder="@seuusuario"
                        className={`${inputClass(lightMode)} pl-10`}
                      />
                    </div>
                  </div>
                </div>
              </div>

              <div className={`salon-enter rounded-2xl border p-4 sm:p-5 ${card}`} style={{ ['--salon-delay' as string]: '120ms' }}>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <h4 className={`text-base font-bold ${title}`}>Endereço e localização</h4>
                    <p className={`mt-1 text-xs ${muted}`}>Usado no mapa público e na fila por proximidade.</p>
                  </div>
                  <span
                    className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                      hasMapPin
                        ? 'bg-emerald-100 text-emerald-800'
                        : lightMode
                          ? 'bg-amber-50 text-amber-800'
                          : 'bg-amber-500/15 text-amber-200'
                    }`}
                  >
                    {hasMapPin ? 'No mapa' : 'Sem pino'}
                  </span>
                </div>
                <div className="mt-4 grid gap-3 sm:grid-cols-3">
                  <div>
                    <label className={labelClass(lightMode)}>CEP</label>
                    <input
                      value={cep}
                      onChange={(e) => setCep(e.target.value)}
                      onBlur={lookupCep}
                      placeholder="00000-000"
                      className={inputClass(lightMode)}
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className={labelClass(lightMode)}>Endereço</label>
                    <input
                      value={form.address}
                      onChange={(e) => setForm((current) => ({ ...current, address: e.target.value }))}
                      placeholder="Rua, número — bairro"
                      className={inputClass(lightMode)}
                    />
                  </div>
                </div>
                <div className="mt-3 flex flex-wrap gap-2">
                  <AdminButton type="button" disabled={geoBusy} onClick={() => void geocodeFromAddress()}>
                    {geoBusy ? 'Localizando…' : 'Estimar no mapa'}
                  </AdminButton>
                  <AdminButton type="button" disabled={geoBusy} onClick={() => void captureAdminGps()}>
                    {geoBusy ? 'Aguarde…' : 'Usar GPS'}
                  </AdminButton>
                  {hasMapPin ? (
                    <a
                      href={`https://www.google.com/maps?q=${encodeURIComponent(`${form.latitude},${form.longitude}`)}`}
                      target="_blank"
                      rel="noreferrer"
                      className={`inline-flex h-11 items-center gap-1.5 rounded-xl border px-3 text-sm font-semibold ${
                        lightMode ? 'border-slate-200 text-slate-700' : 'border-slate-600 text-slate-200'
                      }`}
                    >
                      <MapPin className="size-3.5" /> Ver no mapa
                    </a>
                  ) : null}
                </div>
                {hasMapPin ? (
                  <p className={`mt-2 text-xs ${muted}`}>
                    Pino: {form.latitude}, {form.longitude} — lembre de <strong>salvar</strong> para gravar.
                  </p>
                ) : (
                  <p className={`mt-2 text-xs ${muted}`}>
                    CEP sozinho não coloca no mapa. Clique em <strong>Estimar no mapa</strong> ou <strong>Usar GPS</strong>.
                  </p>
                )}
              </div>

              <div className={`rounded-2xl border p-4 sm:p-5 ${card}`}>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <h4 className={`text-base font-bold ${title}`}>Horários de funcionamento</h4>
                    <p className={`mt-1 text-xs ${muted}`}>{hoursSummary}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSubTab('expediente')}
                    className="text-xs font-bold underline"
                    style={{ color: ACCENT }}
                  >
                    Editar horário
                  </button>
                </div>
                <ul className={`mt-3 divide-y ${lightMode ? 'divide-slate-100' : 'divide-slate-700'}`}>
                  {WEEKDAY_LABELS.map((label, day) => {
                    const slot = hoursForWeekday(form.dayHours, day)
                    return (
                      <li key={label} className="flex items-center justify-between gap-3 py-2 text-sm">
                        <span className={title}>{label}</span>
                        {slot ? (
                          <span className={`tabular-nums ${muted}`}>
                            {slot.open} – {slot.close}
                          </span>
                        ) : (
                          <span
                            className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                              lightMode ? 'bg-slate-100 text-slate-600' : 'bg-slate-800 text-slate-300'
                            }`}
                          >
                            Fechado
                          </span>
                        )}
                      </li>
                    )
                  })}
                </ul>
                <div className={`mt-3 border-t pt-2 ${lightMode ? 'border-slate-100' : 'border-slate-700'}`}>
                  <SwitchRow
                    lightMode={lightMode}
                    checked={form.queueMode}
                    onChange={(v) => setForm({ ...form, queueMode: v })}
                    title="Aceitar fila dinâmica"
                    description="Padrão do salão para quem herda a modalidade."
                  />
                </div>
              </div>
            </div>

            <div className="space-y-4">
              <div
                className={`salon-enter rounded-2xl border p-4 sm:p-5 ${card}`}
                style={{ ['--salon-delay' as string]: '100ms' }}
              >
                <div className="flex items-center justify-between gap-2">
                  <h4 className={`text-base font-bold ${title}`}>Identidade visual</h4>
                  <button
                    type="button"
                    onClick={() => setSubTab('temas')}
                    className="text-xs font-bold underline"
                    style={{ color: ACCENT }}
                  >
                    Mais opções
                  </button>
                </div>
                <div className="mt-4 space-y-3">
                  <ImageFileUpload
                    lightMode={lightMode}
                    label="Logo"
                    value={form.logoUrl}
                    onChange={(logoUrl) => setForm((current) => ({ ...current, logoUrl }))}
                    hint="Ícone redondo no app, login e prévia do perfil."
                    maxMb={2}
                  />
                  <ImageFileUpload
                    lightMode={lightMode}
                    label="Capa"
                    value={form.heroImageUrl}
                    onChange={(heroImageUrl) => setForm((current) => ({ ...current, heroImageUrl }))}
                    hint="Foto de fundo (banner) da página que o cliente abre pelo link — aparece atrás do nome e dos botões Agendar / Fila."
                    maxMb={2}
                  />
                </div>
              </div>

              <div
                className={`salon-enter rounded-2xl border p-4 sm:p-5 ${card}`}
                style={{ ['--salon-delay' as string]: '150ms' }}
              >
                <h4 className={`text-base font-bold ${title}`}>Prévia do perfil</h4>
                <p className={`mt-1 text-xs ${muted}`}>Como o cliente vê no celular.</p>
                <div className="mx-auto mt-4 w-full max-w-[240px]">
                  <div
                    className={`overflow-hidden rounded-[1.75rem] border-4 shadow-xl ${
                      lightMode ? 'border-slate-900' : 'border-slate-600'
                    }`}
                  >
                    <div
                      className="salon-preview-shell relative px-3 pb-4 pt-8"
                      style={{
                        background: form.heroImageUrl
                          ? `linear-gradient(180deg, rgba(0,0,0,.35), rgba(0,0,0,.75)), url(${form.heroImageUrl}) center/cover`
                          : `linear-gradient(160deg, color-mix(in srgb, ${ACCENT} 50%, #0b1224), #0b1224 75%)`,
                      }}
                    >
                      <div className="absolute left-1/2 top-2 h-1.5 w-14 -translate-x-1/2 rounded-full bg-white/25" />
                      <div className="flex flex-col items-center text-center text-white">
                        {form.logoUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={form.logoUrl}
                            alt=""
                            className="mb-2 size-12 rounded-full object-cover ring-2 ring-white/40"
                          />
                        ) : (
                          <span
                            className="mb-2 grid size-12 place-items-center rounded-full text-sm font-bold text-slate-900"
                            style={{ backgroundColor: ACCENT }}
                          >
                            {(form.name || 'B').slice(0, 1).toUpperCase()}
                          </span>
                        )}
                        <p className="truncate text-sm font-bold">{form.name || 'Sua barbearia'}</p>
                        <p className="mt-0.5 line-clamp-2 text-[10px] text-white/75">
                          {form.historyText || 'Cortes e barba com estilo.'}
                        </p>
                      </div>
                      <div className="mt-3 space-y-1.5">
                        <div
                          className="rounded-lg px-2 py-2 text-center text-[11px] font-bold text-slate-900"
                          style={{ backgroundColor: ACCENT }}
                        >
                          Agendar horário
                        </div>
                        {form.queueMode ? (
                          <div className="rounded-lg border border-white/30 px-2 py-2 text-center text-[11px] font-bold text-white">
                            Entrar na fila
                          </div>
                        ) : null}
                      </div>
                      <div className="mt-3 rounded-lg bg-white/95 p-2 text-left text-slate-800">
                        <p className="flex items-center gap-1 text-[10px] text-slate-500">
                          <MapPin className="size-3" />
                          <span className="truncate">{form.address || 'Endereço'}</span>
                        </p>
                        <p className="mt-1 flex items-center gap-1 text-[10px] text-slate-500">
                          <Clock3 className="size-3" />
                          <span className="truncate">{hoursSummary}</span>
                        </p>
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              <div
                className={`salon-enter rounded-2xl border p-4 sm:p-5 ${card}`}
                style={{ ['--salon-delay' as string]: '200ms' }}
              >
                <h4 className={`text-base font-bold ${title}`}>Preferências</h4>
                <div className={`mt-2 divide-y ${lightMode ? 'divide-slate-100' : 'divide-slate-700'}`}>
                  <div className="flex items-start justify-between gap-3 py-2.5">
                    <div>
                      <p className={`text-sm font-semibold ${title}`}>Endereço no mapa</p>
                      <p className={`mt-0.5 text-xs ${muted}`}>
                        {hasMapPin
                          ? 'Pino pronto — salve para publicar'
                          : 'Use Estimar no mapa ou GPS (CEP sozinho não basta)'}
                      </p>
                    </div>
                    <span
                      className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-bold ${
                        hasMapPin
                          ? 'bg-emerald-100 text-emerald-800'
                          : lightMode
                            ? 'bg-slate-100 text-slate-600'
                            : 'bg-slate-800 text-slate-300'
                      }`}
                    >
                      {hasMapPin ? 'Ativo' : 'Pendente'}
                    </span>
                  </div>
                  <div className="flex items-start justify-between gap-3 py-2.5">
                    <div>
                      <p className={`text-sm font-semibold ${title}`}>Botão do WhatsApp</p>
                      <p className={`mt-0.5 text-xs ${muted}`}>Ativo com telefone cadastrado</p>
                    </div>
                    <span
                      className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-bold ${
                        onlyDigits(form.phone).length >= 10
                          ? 'bg-emerald-100 text-emerald-800'
                          : lightMode
                            ? 'bg-slate-100 text-slate-600'
                            : 'bg-slate-800 text-slate-300'
                      }`}
                    >
                      {onlyDigits(form.phone).length >= 10 ? 'Ativo' : 'Pendente'}
                    </span>
                  </div>
                  <SwitchRow
                    lightMode={lightMode}
                    checked={form.queueMode}
                    onChange={(v) => setForm({ ...form, queueMode: v })}
                    title="Aceitar fila dinâmica"
                    description="Padrão do estabelecimento"
                  />
                  <SwitchRow
                    lightMode={lightMode}
                    checked={form.queueAllowClientView}
                    onChange={(v) => setForm({ ...form, queueAllowClientView: v })}
                    title="Consulta pública da fila"
                    description="Cliente vê a posição no link"
                  />
                </div>
                <p className={`mt-2 text-[11px] ${muted}`}>
                  Mais detalhes de horário e fila ficam em <strong>Funcionamento</strong>. O link público fica no{' '}
                  <strong>Meu Link</strong>.
                </p>
              </div>
            </div>
          </div>

          <div
            className="salon-enter flex gap-3 rounded-2xl border px-4 py-3"
            style={{
              borderColor: `color-mix(in srgb, ${ACCENT} 35%, transparent)`,
              backgroundColor: `color-mix(in srgb, ${ACCENT} 12%, transparent)`,
              ['--salon-delay' as string]: '180ms',
            }}
          >
            <Lightbulb className="mt-0.5 size-4 shrink-0" style={{ color: ACCENT }} />
            <div className={`text-xs leading-relaxed ${lightMode ? 'text-slate-700' : 'text-slate-200'}`}>
              <p className="font-bold">Dicas de uso</p>
              <ul className="mt-1 list-disc space-y-0.5 pl-4">
                <li>Mantenha horários atualizados para evitar no-shows.</li>
                <li>Use logo e capa nítidos — isso eleva a confiança no link.</li>
                <li>Compartilhe o Meu Link nas redes e no Google.</li>
              </ul>
            </div>
          </div>

          <div className="flex justify-end">
            <AdminButton type="submit" disabled={saving} className="salon-press h-11">
              <Save className="size-4" />
              {saving ? 'Salvando...' : 'Salvar alterações'}
            </AdminButton>
          </div>
        </form>
      ) : (
      <div
        key={subTab}
        className={`salon-panel grid gap-3 sm:gap-4 ${subTab === 'expediente' ? 'lg:grid-cols-[280px_1fr]' : ''}`}
      >
        {subTab === 'expediente' ? (
          <>
            {/* Mobile: resumo compacto do expediente de hoje */}
            <div
              className={`salon-enter flex items-center justify-between gap-3 rounded-xl border px-3 py-2.5 lg:hidden ${
                lightMode ? 'border-slate-200 bg-white' : 'border-slate-700 bg-[#1d2a3e]'
              }`}
            >
              <div className="min-w-0">
                <p className={`truncate text-sm font-bold ${lightMode ? 'text-slate-900' : 'text-white'}`}>
                  {form.name || 'Salão'}
                </p>
                <p className="text-[11px] text-slate-500">Expediente de hoje</p>
              </div>
              <span
                className="inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold"
                style={{ borderColor: `${form.primaryColor}55`, color: form.primaryColor }}
              >
                <Clock3 className="size-3.5" />
                {(() => {
                  const todayHours = hoursForWeekday(form.dayHours, weekdayInSaoPaulo())
                  return todayHours
                    ? `${todayHours.open}–${todayHours.close}`
                    : 'Fechado'
                })()}
              </span>
            </div>

            {/* Desktop: card lateral completo */}
            <aside className={`salon-enter hidden lg:block ${sectionClass(lightMode)}`} style={{ ['--salon-delay' as string]: '60ms' }}>
              <div className="mb-3 flex items-center gap-2.5 sm:mb-4 sm:gap-3">
                <span
                  className="grid size-9 place-items-center rounded-xl text-slate-200 sm:size-10"
                  style={{ backgroundColor: `color-mix(in srgb, ${form.primaryColor || ACCENT} 35%, #1e293b)` }}
                >
                  <Store className="size-4 sm:size-5" />
                </span>
                <div>
                  <p className={`text-sm font-bold sm:text-base ${lightMode ? 'text-slate-900' : 'text-white'}`}>{form.name || 'Salão'}</p>
                  <p className="text-xs text-slate-500">@{form.slug || 'slug'}</p>
                </div>
              </div>
              <div className="space-y-2.5 text-sm sm:space-y-3">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">WhatsApp Comercial</p>
                  <p className={lightMode ? 'text-slate-700' : 'text-slate-300'}>{form.phone || 'Não cadastrado'}</p>
                </div>
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">Endereço</p>
                  <p className={lightMode ? 'text-slate-700' : 'text-slate-300'}>{form.address || 'Não cadastrado'}</p>
                </div>
                <div>
                  <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-400">
                    Expediente de hoje
                  </p>
                  <span
                    className="inline-flex items-center gap-1.5 rounded-full border border-slate-600 px-3 py-1 text-xs font-semibold text-slate-200"
                    style={{ borderColor: `${form.primaryColor}55`, color: form.primaryColor }}
                  >
                    <Clock3 className="size-3.5" />
                    {(() => {
                      const todayHours = hoursForWeekday(form.dayHours, weekdayInSaoPaulo())
                      return todayHours
                        ? `${todayHours.open} às ${todayHours.close}`
                        : 'Fechado hoje'
                    })()}
                  </span>
                </div>
              </div>
              {whatsappLink ? (
                <a
                  href={whatsappLink}
                  target="_blank"
                  rel="noreferrer"
                  className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-xl border border-emerald-300 bg-white px-3 py-2 text-sm font-semibold text-emerald-600 hover:bg-emerald-50 sm:mt-5 sm:py-2.5"
                >
                  <MessageCircle className="size-4" />
                  Testar Link do WhatsApp
                </a>
              ) : null}
            </aside>
          </>
        ) : null}

        <form onSubmit={handleSubmit} className={sectionClass(lightMode)}>
          {subTab === 'temas' ? (
            <div className="space-y-4">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0">
                  <h4 className={`text-base font-bold ${title}`}>Estilo e temas</h4>
                  <p className={`mt-0.5 text-sm ${muted}`}>
                    Cores, logo e capa da página pública — o que o cliente vê no link.
                  </p>
                </div>
                <div className="flex shrink-0 flex-wrap gap-2">
                  <AdminButton type="submit" disabled={saving} className="salon-press h-10">
                    <Save className="size-4" />
                    {saving ? 'Salvando...' : 'Salvar'}
                  </AdminButton>
                  <button
                    type="button"
                    onClick={() =>
                      setForm((current) => ({
                        ...current,
                        primaryColor: '#d5a85c',
                        secondaryColor: '#1c1917',
                      }))
                    }
                    className={`salon-lift salon-press inline-flex h-10 items-center rounded-xl border px-3 text-sm font-semibold ${
                      lightMode ? 'border-slate-200 text-slate-700' : 'border-slate-600 text-slate-200'
                    }`}
                  >
                    Restaurar padrão
                  </button>
                  <a
                    href={publicPreviewUrl}
                    target="_blank"
                    rel="noreferrer"
                    className={`salon-lift salon-press inline-flex h-10 items-center gap-1.5 rounded-xl border px-3 text-sm font-semibold ${
                      lightMode ? 'border-slate-200 text-slate-700' : 'border-slate-600 text-slate-200'
                    }`}
                  >
                    <ExternalLink className="size-3.5" /> Visualizar página
                  </a>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-4">
                {[
                  ['Cor principal', form.primaryColor],
                  ['Cor secundária', form.secondaryColor],
                  ['Logo', form.logoUrl ? 'Definido' : 'Pendente'],
                  ['Capa', form.heroImageUrl ? 'Definida' : 'Pendente'],
                ].map(([label, value], index) => (
                  <div
                    key={label}
                    className={`salon-enter rounded-2xl border p-3 ${lightMode ? 'border-slate-200 bg-slate-50' : 'border-slate-600 bg-[#0f1a2c]'}`}
                    style={{ ['--salon-delay' as string]: `${index * 45}ms` }}
                  >
                    <p className={`text-[11px] font-semibold uppercase ${muted}`}>{label}</p>
                    <div className="mt-2 flex items-center gap-2">
                      {label.startsWith('Cor') ? (
                        <span
                          className="salon-swatch size-5 rounded-md border border-black/10"
                          style={{ backgroundColor: String(value) }}
                        />
                      ) : null}
                      <p className={`truncate text-sm font-bold ${title}`}>{value}</p>
                    </div>
                  </div>
                ))}
              </div>

              <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(260px,320px)]">
                <div className="space-y-4">
                  <div>
                    <p className={`mb-2 text-sm font-bold ${title}`}>Paletas prontas</p>
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                      {COLOR_PRESETS.map((preset) => {
                        const active =
                          form.primaryColor.toLowerCase() === preset.primary.toLowerCase() &&
                          form.secondaryColor.toLowerCase() === preset.secondary.toLowerCase()
                        return (
                          <button
                            key={preset.id}
                            type="button"
                            onClick={() =>
                              setForm((current) => ({
                                ...current,
                                primaryColor: preset.primary,
                                secondaryColor: preset.secondary,
                              }))
                            }
                            className={`rounded-xl border-2 p-3 text-left transition ${choiceCardClass(lightMode, active)}`}
                          >
                            <div className="mb-2 flex gap-1">
                              <span className="salon-swatch size-5 rounded-full shadow-sm" style={{ backgroundColor: preset.primary }} />
                              <span className="salon-swatch size-5 rounded-full shadow-sm" style={{ backgroundColor: preset.secondary }} />
                            </div>
                            <p className={`text-xs font-bold ${title}`}>{preset.label}</p>
                          </button>
                        )
                      })}
                    </div>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <label className={labelClass(lightMode)}>Cor principal</label>
                      <div className="flex items-center gap-2">
                        <input
                          type="color"
                          value={form.primaryColor}
                          onChange={(e) =>
                            setForm((current) => ({ ...current, primaryColor: e.target.value }))
                          }
                          className="h-11 w-14 cursor-pointer rounded-xl border border-slate-200 bg-white p-1"
                        />
                        <input
                          value={form.primaryColor}
                          onChange={(e) =>
                            setForm((current) => ({ ...current, primaryColor: e.target.value }))
                          }
                          className={inputClass(lightMode)}
                        />
                      </div>
                    </div>
                    <div>
                      <label className={labelClass(lightMode)}>Cor secundária</label>
                      <div className="flex items-center gap-2">
                        <input
                          type="color"
                          value={form.secondaryColor}
                          onChange={(e) =>
                            setForm((current) => ({ ...current, secondaryColor: e.target.value }))
                          }
                          className="h-11 w-14 cursor-pointer rounded-xl border border-slate-200 bg-white p-1"
                        />
                        <input
                          value={form.secondaryColor}
                          onChange={(e) =>
                            setForm((current) => ({ ...current, secondaryColor: e.target.value }))
                          }
                          className={inputClass(lightMode)}
                        />
                      </div>
                    </div>
                    <div>
                      <label className={labelClass(lightMode)}>Nome da conta / marca</label>
                      <input
                        value={form.tenantName}
                        onChange={(e) => setForm((current) => ({ ...current, tenantName: e.target.value }))}
                        className={inputClass(lightMode)}
                      />
                    </div>
                    <div>
                      <label className={labelClass(lightMode)}>Nome exibido (opcional)</label>
                      <input
                        value={form.customBrandName}
                        onChange={(e) =>
                          setForm((current) => ({ ...current, customBrandName: e.target.value }))
                        }
                        placeholder="Ex: BARBEARIA DO RAFAEL"
                        className={inputClass(lightMode)}
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className={labelClass(lightMode)}>Slug da página do cliente</label>
                      <input
                        value={form.slug}
                        onChange={(e) => setForm((current) => ({ ...current, slug: e.target.value }))}
                        className={inputClass(lightMode)}
                      />
                      <p className={`mt-1 text-xs ${muted}`}>Path no app: /app/{form.slug || '…'}</p>
                    </div>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2">
                    <ImageFileUpload
                      lightMode={lightMode}
                      label="Logo"
                      value={form.logoUrl}
                      onChange={(logoUrl) => setForm((current) => ({ ...current, logoUrl }))}
                      hint="Ícone no login e no perfil público."
                      maxMb={2}
                    />
                    <ImageFileUpload
                      lightMode={lightMode}
                      label="Capa (banner)"
                      value={form.heroImageUrl}
                      onChange={(heroImageUrl) => setForm((current) => ({ ...current, heroImageUrl }))}
                      hint="Fundo da página do link do cliente."
                      maxMb={2}
                    />
                    <ImageFileUpload
                      lightMode={lightMode}
                      label="Favicon"
                      value={form.faviconUrl}
                      onChange={(faviconUrl) => setForm((current) => ({ ...current, faviconUrl }))}
                      hint="Ícone da aba do navegador."
                      maxMb={2}
                      accept="image/png,image/x-icon,image/vnd.microsoft.icon,.ico"
                      allowedLabel="ICO ou PNG"
                      previewClassName="object-contain p-2"
                    />
                  </div>
                </div>

                <aside
                  className={`salon-enter sticky top-4 rounded-2xl border p-4 ${
                    lightMode ? 'border-slate-200 bg-slate-50' : 'border-slate-600 bg-[#0f1a2c]'
                  }`}
                  style={{ ['--salon-delay' as string]: '120ms' }}
                >
                  <p className={`text-sm font-bold ${title}`}>Prévia</p>
                  <p className={`mt-1 text-xs ${muted}`}>Atualiza conforme você edita.</p>
                  <div className="mx-auto mt-4 w-full max-w-[220px]">
                    <div
                      className={`overflow-hidden rounded-[1.6rem] border-4 shadow-lg ${
                        lightMode ? 'border-slate-900' : 'border-slate-500'
                      }`}
                    >
                      <div
                        className="salon-preview-shell px-3 pb-4 pt-8 text-white"
                        style={{
                          background: form.heroImageUrl
                            ? `linear-gradient(180deg, rgba(0,0,0,.3), rgba(0,0,0,.78)), url(${form.heroImageUrl}) center/cover`
                            : `linear-gradient(160deg, ${form.primaryColor}, ${form.secondaryColor})`,
                        }}
                      >
                        <div className="flex flex-col items-center text-center">
                          {form.logoUrl ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={form.logoUrl} alt="" className="mb-2 size-11 rounded-full object-cover" />
                          ) : (
                            <span
                              className="salon-swatch mb-2 grid size-11 place-items-center rounded-full text-sm font-bold"
                              style={{ backgroundColor: form.primaryColor, color: form.secondaryColor }}
                            >
                              {(form.name || 'B').slice(0, 1).toUpperCase()}
                            </span>
                          )}
                          <p className="text-sm font-bold">{form.customBrandName || form.name || 'Sua barbearia'}</p>
                        </div>
                        <div
                          className="salon-preview-btn mt-3 rounded-lg px-2 py-2 text-center text-[11px] font-bold"
                          style={{ backgroundColor: form.primaryColor, color: form.secondaryColor }}
                        >
                          Agendar horário
                        </div>
                        {form.queueMode ? (
                          <div className="salon-reveal mt-1.5 rounded-lg border border-white/40 px-2 py-2 text-center text-[11px] font-bold">
                            Entrar na fila
                          </div>
                        ) : null}
                      </div>
                    </div>
                  </div>
                </aside>
              </div>
            </div>
          ) : null}

          {subTab === 'expediente' ? (
            <div className="space-y-4">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0">
                  <h4 className={`text-base font-bold ${title}`}>Funcionamento</h4>
                  <p className={`mt-0.5 text-sm ${muted}`}>
                    Horários, modalidade (agenda/fila), regras e geofence. A fila do dia fica na aba Fila do menu.
                  </p>
                </div>
                <AdminButton type="submit" disabled={saving} className="salon-press h-10 shrink-0">
                  <Save className="size-4" />
                  {saving ? 'Salvando...' : 'Salvar'}
                </AdminButton>
              </div>

              <div
                className={`salon-enter rounded-2xl border p-4 ${lightMode ? 'border-slate-200 bg-slate-50' : 'border-slate-600 bg-[#0f1a2c]'}`}
                style={{ ['--salon-delay' as string]: '40ms' }}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className={`text-sm font-bold ${title}`}>Horário de atendimento</p>
                    <p className={`mt-1 text-xs ${muted}`}>{hoursSummary}</p>
                  </div>
                  <span
                    className="rounded-full px-2.5 py-0.5 text-[11px] font-bold text-slate-900"
                    style={{ backgroundColor: ACCENT }}
                  >
                    {openDaysCount} dias
                  </span>
                </div>
              </div>

              <div className="salon-enter" style={{ ['--salon-delay' as string]: '90ms' }}>
                <p className={`mb-2 text-sm font-bold ${title}`}>Modalidade de atendimento</p>
                <p className={`mb-3 text-xs ${muted}`}>
                  Padrão do salão para quem herda no Meu Link. Não sobrescreve escolha individual do barbeiro.
                </p>
                <div className="grid gap-2 sm:grid-cols-2">
                  <button
                    type="button"
                    onClick={() => setForm((current) => ({ ...current, queueMode: false }))}
                    className={`rounded-xl border-2 p-3 text-left ${choiceCardClass(lightMode, !form.queueMode)}`}
                  >
                    <CalendarDays className="mb-2 size-4" style={{ color: !form.queueMode ? ACCENT : undefined }} />
                    <p className={`text-sm font-bold ${title}`}>Agendamento</p>
                    <p className={`mt-1 text-[11px] ${muted}`}>Por horário marcado</p>
                  </button>
                  <button
                    type="button"
                    onClick={() => setForm((current) => ({ ...current, queueMode: true }))}
                    className={`rounded-xl border-2 p-3 text-left ${choiceCardClass(lightMode, form.queueMode)}`}
                  >
                    <Users className="mb-2 size-4" style={{ color: form.queueMode ? ACCENT : undefined }} />
                    <p className={`text-sm font-bold ${title}`}>Fila dinâmica</p>
                    <p className={`mt-1 text-[11px] ${muted}`}>Por ordem de chegada</p>
                  </button>
                </div>
              </div>

              <div
                className={`salon-enter rounded-2xl border px-4 ${lightMode ? 'border-slate-200' : 'border-slate-600'}`}
                style={{ ['--salon-delay' as string]: '140ms' }}
              >
                <SwitchRow
                  lightMode={lightMode}
                  checked={form.queueAllowClientView}
                  onChange={(v) => setForm((current) => ({ ...current, queueAllowClientView: v }))}
                  title="Consulta pública da fila"
                  description="Cliente vê a posição pelo link"
                />
                <SwitchRow
                  lightMode={lightMode}
                  checked={form.queueAutoAdvance}
                  onChange={(v) => setForm((current) => ({ ...current, queueAutoAdvance: v }))}
                  title="Finalizar ao fim do tempo do serviço"
                  description="Abre checkout automaticamente"
                />
                <SwitchRow
                  lightMode={lightMode}
                  checked={form.queueAllowSkip}
                  onChange={(v) => setForm((current) => ({ ...current, queueAllowSkip: v }))}
                  title="Pulo por ausência (no-show)"
                  description="Avança a fila se o cliente não aparecer"
                />
              </div>

              {form.queueMode ? (
                <div
                  className={`salon-reveal rounded-2xl border p-4 ${lightMode ? 'border-slate-200 bg-slate-50' : 'border-slate-600 bg-[#0f1a2c]'}`}
                >
                  <div className="mb-2 flex items-center gap-2">
                    <MapPin className="size-4" style={{ color: ACCENT }} />
                    <p className={`text-sm font-bold ${title}`}>Fila só perto da loja (GPS)</p>
                  </div>
                  <p className={`mb-3 text-[11px] ${muted}`}>
                    Com pino salvo, o cliente precisa estar no raio. Sem pino = entra de qualquer lugar.
                  </p>
                  <div className="mb-3 grid gap-3 sm:grid-cols-3">
                    <div>
                      <label className={labelClass(lightMode)}>Latitude</label>
                      <input
                        value={form.latitude}
                        onChange={(e) => setForm((current) => ({ ...current, latitude: e.target.value }))}
                        placeholder="-23.5505"
                        className={inputClass(lightMode)}
                      />
                    </div>
                    <div>
                      <label className={labelClass(lightMode)}>Longitude</label>
                      <input
                        value={form.longitude}
                        onChange={(e) => setForm((current) => ({ ...current, longitude: e.target.value }))}
                        placeholder="-46.6333"
                        className={inputClass(lightMode)}
                      />
                    </div>
                    <div>
                      <label className={labelClass(lightMode)}>Raio (metros)</label>
                      <input
                        type="number"
                        min={50}
                        max={5000}
                        step={50}
                        value={form.queueRadiusMeters}
                        onChange={(e) =>
                          setForm((current) => ({ ...current, queueRadiusMeters: e.target.value }))
                        }
                        className={inputClass(lightMode)}
                      />
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        {[150, 250, 400, 800].map((m) => (
                          <button
                            key={m}
                            type="button"
                            onClick={() =>
                              setForm((current) => ({ ...current, queueRadiusMeters: String(m) }))
                            }
                            className={`salon-press rounded-lg border px-2 py-0.5 text-[10px] font-semibold transition-colors duration-150 ${
                              form.queueRadiusMeters === String(m)
                                ? 'border-transparent text-slate-900'
                                : lightMode
                                  ? 'border-slate-200 text-slate-600 hover:border-slate-300'
                                  : 'border-slate-600 text-slate-300 hover:border-slate-500'
                            }`}
                            style={
                              form.queueRadiusMeters === String(m) ? { backgroundColor: ACCENT } : undefined
                            }
                          >
                            {m} m
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                  <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
                    <AdminButton type="button" disabled={geoBusy} onClick={() => void captureAdminGps()}>
                      {geoBusy ? 'Aguarde…' : 'Usar GPS deste aparelho'}
                    </AdminButton>
                    <AdminButton type="button" disabled={geoBusy} onClick={() => void geocodeFromAddress()}>
                      Estimar pelo endereço
                    </AdminButton>
                    {hasMapPin ? (
                      <AdminButton type="button" onClick={clearGeofence}>
                        Limpar ponto
                      </AdminButton>
                    ) : null}
                    {hasMapPin ? (
                      <a
                        href={`https://www.google.com/maps?q=${encodeURIComponent(`${form.latitude},${form.longitude}`)}`}
                        target="_blank"
                        rel="noreferrer"
                        className={`inline-flex h-11 items-center justify-center rounded-xl border px-4 text-sm font-semibold ${
                          lightMode ? 'border-slate-200 text-slate-700' : 'border-slate-600 text-slate-200'
                        }`}
                      >
                        Ver no mapa ↗
                      </a>
                    ) : null}
                  </div>
                </div>
              ) : null}

              <WeekdayHoursEditor
                lightMode={lightMode}
                brandColor={form.primaryColor || '#d5a85c'}
                embedded
                dayHours={form.dayHours}
                onChangeDayHours={(next) => {
                  const range = legacyRangeFromDayHours(next)
                  setForm((current) => ({
                    ...current,
                    dayHours: next,
                    openWeekdays: openWeekdaysFromDayHours(next),
                    openTime: range.openTime,
                    closeTime: range.closeTime,
                  }))
                }}
                closedDayMessage={form.closedDayMessage}
                onChangeClosedDayMessage={(value) =>
                  setForm((current) => ({ ...current, closedDayMessage: value }))
                }
                bookingCalendarMode={form.bookingCalendarMode}
                onChangeBookingCalendarMode={(value) =>
                  setForm((current) => ({ ...current, bookingCalendarMode: value }))
                }
                slotIntervalMinutes={form.bookingSlotIntervalMinutes}
                onChangeSlotIntervalMinutes={(minutes) =>
                  setForm((current) => ({ ...current, bookingSlotIntervalMinutes: minutes }))
                }
                prepDrafts={prepDrafts}
                onChangePrepMinutes={(id, minutes) =>
                  setPrepDrafts((current) =>
                    current.map((professional) =>
                      professional.id === id ? { ...professional, prepMinutes: minutes } : professional,
                    ),
                  )
                }
              />

              <p className={`text-xs ${muted}`}>
                Avisos automáticos ficam em <strong>CRM / Modelos</strong>. Operação do dia: aba{' '}
                <strong>Fila</strong> do menu.
              </p>
            </div>
          ) : null}

          {subTab === 'comissao' ? (
            <div className="space-y-4">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0">
                  <h4 className={`text-base font-bold ${title}`}>Pagamentos e comissões</h4>
                  <p className={`mt-0.5 text-sm ${muted}`}>
                    Entrada online e comissão de produtos. Pix/cartão vêm do gateway (Mercado Pago).
                  </p>
                </div>
                <AdminButton type="submit" disabled={saving} className="salon-press h-10 shrink-0">
                  <Save className="size-4" />
                  {saving ? 'Salvando...' : 'Salvar'}
                </AdminButton>
              </div>

              <div className="grid gap-4 lg:grid-cols-2">
                <div
                  className={`salon-enter salon-lift rounded-2xl border p-4 sm:p-5 ${lightMode ? 'border-slate-200' : 'border-slate-600'}`}
                  style={{ ['--salon-delay' as string]: '40ms' }}
                >
                  <h5 className={`flex items-center gap-2 text-sm font-bold ${title}`}>
                    <DollarSign className="size-4" style={{ color: ACCENT }} /> Pagamentos online
                  </h5>
                  <p className={`mt-1 text-xs ${muted}`}>
                    Processados pelo parceiro de pagamento da conta.
                  </p>
                  <div className="mt-3 space-y-1">
                    <SwitchRow
                      lightMode={lightMode}
                      checked={form.allowOnlineDeposit50}
                      onChange={(v) =>
                        setForm((current) => ({
                          ...current,
                          allowOnlineDeposit50: v,
                          requireOnlineDeposit: v ? current.requireOnlineDeposit : false,
                        }))
                      }
                      title="Permitir entrada de 50%"
                      description="Cliente paga metade agora e o resto na loja"
                    />
                    <SwitchRow
                      lightMode={lightMode}
                      checked={form.requireOnlineDeposit}
                      onChange={(v) =>
                        setForm((current) => ({
                          ...current,
                          requireOnlineDeposit: v,
                          allowOnlineDeposit50: v ? true : current.allowOnlineDeposit50,
                        }))
                      }
                      title="Exigir depósito online"
                      description="Bloqueia “pagar na loja”"
                    />
                  </div>
                </div>

                <div
                  className={`salon-enter salon-lift rounded-2xl border p-4 sm:p-5 ${lightMode ? 'border-slate-200' : 'border-slate-600'}`}
                  style={{ ['--salon-delay' as string]: '100ms' }}
                >
                  <h5 className={`flex items-center gap-2 text-sm font-bold ${title}`}>
                    <Users className="size-4" style={{ color: ACCENT }} /> Comissões da equipe
                  </h5>
                  <p className={`mt-1 text-xs ${muted}`}>
                    Comissão por barbeiro fica em Equipe. Aqui: produtos físicos.
                  </p>
                  <div className="mt-3 space-y-3">
                    <SwitchRow
                      lightMode={lightMode}
                      checked={form.productCommissionEnabled}
                      onChange={(v) =>
                        setForm((current) => ({ ...current, productCommissionEnabled: v }))
                      }
                      title="Usar comissão em produtos"
                      description="Repasse sobre venda de estoque"
                    />
                    {form.productCommissionEnabled ? (
                      <div className="salon-reveal">
                        <label className={labelClass(lightMode)}>Percentual padrão (%)</label>
                        <input
                          value={form.productCommissionRate}
                          onChange={(e) =>
                            setForm((current) => ({
                              ...current,
                              productCommissionRate: e.target.value.replace(/\D/g, ''),
                            }))
                          }
                          placeholder="10"
                          className={`${inputClass(lightMode)} max-w-[140px]`}
                        />
                      </div>
                    ) : null}
                    <p className={`text-xs ${muted}`}>
                      Exemplo: produto R$ 50 × {form.productCommissionRate || 0}% = R${' '}
                      {((50 * (Number(form.productCommissionRate) || 0)) / 100).toFixed(2).replace('.', ',')}
                    </p>
                    <p className={`text-xs ${muted}`}>
                      Comissão de serviço por profissional: aba <strong>Equipe</strong>.
                    </p>
                  </div>
                </div>
              </div>
            </div>
          ) : null}

          <div className="mt-3 flex justify-end border-t border-slate-700/60 pt-3 sm:mt-4">
            <AdminButton type="submit" disabled={saving} className="salon-press h-10">
              <Save className="size-4" />
              {saving ? 'Salvando...' : 'Salvar Configurações'}
            </AdminButton>
          </div>
        </form>
      </div>
      )}
    </div>
  )
}
