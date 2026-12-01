'use client'

import {
  CalendarDays,
  Clock3,
  DollarSign,
  MapPin,
  MessageCircle,
  Palette,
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
import { resolveAdminLink, resolveClientLink } from '@/lib/admin/platform-urls'
import { externalMarketingLpUrl } from '@/lib/client/marketing-lp'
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

type SubTab = 'general' | 'temas' | 'expediente' | 'comissao' | 'fila'

const subTabs: { id: SubTab; label: string; shortLabel: string; icon: typeof Store }[] = [
  { id: 'general', label: 'Dados Gerais', shortLabel: 'Dados', icon: Store },
  { id: 'temas', label: 'Estilo / Temas', shortLabel: 'Temas', icon: Palette },
  { id: 'expediente', label: 'Funcionamento', shortLabel: 'Horário', icon: Clock3 },
  { id: 'comissao', label: 'Financeiro', shortLabel: 'Financeiro', icon: DollarSign },
  { id: 'fila', label: 'Fila & Agendamento', shortLabel: 'Fila', icon: Users },
]

function onlyDigits(value: string) {
  return value.replace(/\D/g, '')
}

function checkboxClass(lightMode: boolean) {
  return `size-4 cursor-pointer rounded border-indigo-300 text-indigo-600 focus:ring-indigo-500 ${
    lightMode ? '' : 'border-slate-600 bg-slate-800'
  }`
}

function choiceCardClass(lightMode: boolean, selected: boolean) {
  if (selected) {
    return lightMode
      ? 'border-indigo-600 bg-indigo-50/60 ring-1 ring-indigo-600'
      : 'border-indigo-400/70 bg-indigo-950/50 ring-1 ring-indigo-400/50'
  }
  return lightMode ? 'border-slate-200 bg-white' : 'border-slate-600 bg-slate-800'
}

export default function AdminSalonTab({
  salonId,
  lightMode = false,
  initialSalonSubTab,
}: AdminTabProps) {
  const [salon, setSalon] = useState<SalonSettings | null>(null)
  const [subTab, setSubTab] = useState<SubTab>(initialSalonSubTab ?? 'general')

  useEffect(() => {
    if (initialSalonSubTab) setSubTab(initialSalonSubTab)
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

  async function geocodeFromAddress() {
    const query = [form.address, cep ? `CEP ${onlyDigits(cep)}` : '', 'Brasil'].filter(Boolean).join(', ')
    if (!form.address.trim()) {
      setError('Preencha o endereço (ou busque pelo CEP) antes de geocodificar.')
      return
    }
    setGeoBusy(true)
    setError('')
    try {
      const url = `https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(query)}`
      const response = await fetch(url, {
        headers: { Accept: 'application/json' },
      })
      const data = (await response.json()) as Array<{ lat: string; lon: string }>
      if (!data?.[0]) {
        setError('Não achei coordenadas para esse endereço. Use “Usar GPS deste aparelho” na barbearia.')
        return
      }
      setForm((current) => ({
        ...current,
        latitude: data[0].lat,
        longitude: data[0].lon,
      }))
      setSuccess('Coordenadas estimadas pelo endereço. Confira no mapa e salve.')
    } catch {
      setError('Falha ao geocodificar o endereço. Tente o GPS do aparelho.')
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

  if (loading) {
    return (
      <section className={sectionClass(lightMode)}>
        <AdminLoading lightMode={lightMode} />
      </section>
    )
  }

  return (
    <div className="space-y-3 sm:space-y-4">
      <div>
        <h3 className={`text-base font-bold sm:text-lg ${lightMode ? 'text-slate-900' : 'text-white'}`}>
          Configurações do Salão
        </h3>
        <p className={`mt-0.5 text-xs sm:mt-1 sm:text-sm ${lightMode ? 'text-slate-500' : 'text-slate-400'}`}>
          Atualize os dados comerciais e o horário de funcionamento geral do seu salão.
        </p>
      </div>

      {error ? <AdminError message={error} /> : null}
      {success ? <p className="text-sm font-semibold text-emerald-600">{success}</p> : null}

      {/* Abas sempre no topo — grade tocável no mobile, faixa no desktop */}
      <div
        className={`mb-3 grid grid-cols-3 gap-1.5 rounded-xl border p-2 sm:mb-4 sm:flex sm:gap-2 sm:overflow-x-auto sm:overscroll-x-contain sm:p-2.5 sm:scrollbar-none ${
          lightMode ? 'border-slate-200 bg-white' : 'border-slate-700 bg-[#1d2a3e]'
        }`}
        style={{ WebkitOverflowScrolling: 'touch' }}
      >
        {subTabs.map(({ id, label, shortLabel, icon: Icon }) => {
            const active = subTab === id
            return (
              <button
                key={id}
                type="button"
                onClick={() => setSubTab(id)}
                className={`inline-flex min-h-11 w-full items-center justify-center gap-1 rounded-lg px-2 py-2 text-[11px] font-semibold transition sm:min-h-0 sm:w-auto sm:shrink-0 sm:gap-2 sm:rounded-xl sm:px-3.5 sm:py-2.5 sm:text-sm ${
                  active
                    ? 'bg-indigo-600 text-white shadow-md shadow-indigo-600/25'
                    : lightMode
                      ? 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                      : 'bg-[#142035] text-slate-400 hover:text-white'
                }`}
              >
                <Icon className="size-3.5 shrink-0 sm:size-4" />
                <span className="truncate sm:hidden">{shortLabel}</span>
                <span className="hidden sm:inline">{label}</span>
              </button>
            )
          })}
      </div>

      <div className={`grid gap-3 sm:gap-4 ${subTab === 'expediente' ? 'lg:grid-cols-[280px_1fr]' : ''}`}>
        {subTab === 'expediente' ? (
          <>
            {/* Mobile: resumo compacto do expediente de hoje */}
            <div
              className={`flex items-center justify-between gap-3 rounded-xl border px-3 py-2.5 lg:hidden ${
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
            <aside className={`hidden lg:block ${sectionClass(lightMode)}`}>
              <div className="mb-3 flex items-center gap-2.5 sm:mb-4 sm:gap-3">
                <span className="grid size-9 place-items-center rounded-xl bg-slate-800 text-slate-200 sm:size-10">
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
          {subTab === 'general' ? (
            <div className="grid gap-3 sm:grid-cols-3 sm:gap-4">
              <div>
                <label className={labelClass(lightMode)}>Nome do Salão/Barbearia</label>
                <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className={inputClass(lightMode)} />
              </div>
              <div>
                <label className={labelClass(lightMode)}>WhatsApp Comercial</label>
                <input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} className={inputClass(lightMode)} />
                {whatsappLink ? (
                  <a href={whatsappLink} target="_blank" rel="noreferrer" className="mt-1.5 inline-flex text-xs font-semibold text-emerald-600 hover:underline">
                    Testar link do WhatsApp ↗
                  </a>
                ) : null}
              </div>
              <div>
                <label className={labelClass(lightMode)}>Instagram (URL ou Usuário)</label>
                <div className="relative">
                  <InstagramIcon
                    className={`pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 ${lightMode ? 'text-pink-500' : 'text-pink-400'}`}
                    size={16}
                  />
                  <input
                    value={form.instagramUrl}
                    onChange={(e) => setForm({ ...form, instagramUrl: e.target.value })}
                    placeholder="https://instagram.com/seuusuario"
                    className={`${inputClass(lightMode)} pl-10`}
                  />
                </div>
                {instagramLink ? (
                  <a href={instagramLink} target="_blank" rel="noreferrer" className="mt-1.5 inline-flex items-center gap-1 text-xs font-semibold text-pink-500 hover:underline">
                    <InstagramIcon className="text-pink-500" size={14} />
                    Testar link do Instagram ↗
                  </a>
                ) : null}
              </div>
              <div>
                <label className={labelClass(lightMode)}>CEP (Buscar Endereço)</label>
                <input value={cep} onChange={(e) => setCep(e.target.value)} onBlur={lookupCep} placeholder="00000-000" className={inputClass(lightMode)} />
              </div>
              <div className="sm:col-span-2">
                <label className={labelClass(lightMode)}>Endereço Comercial</label>
                <input value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} placeholder="Rua das Flores, 123 - Bairro Centro" className={inputClass(lightMode)} />
              </div>
            </div>
          ) : null}

          {subTab === 'temas' ? (
            <div className="space-y-4">
              <p className={`text-sm ${lightMode ? 'text-slate-500' : 'text-slate-400'}`}>
                Personalize a marca no app de agendamento (login, cores e logo). A LP de marketing fica no site próprio do salão, quando houver.
              </p>
              <div className="grid gap-3 sm:grid-cols-2 sm:gap-4">
                <div>
                  <label className={labelClass(lightMode)}>Nome da Conta / Marca</label>
                  <input value={form.tenantName} onChange={(e) => setForm({ ...form, tenantName: e.target.value })} className={inputClass(lightMode)} />
                </div>
                <div>
                  <label className={labelClass(lightMode)}>Nome Exibido (opcional)</label>
                  <input value={form.customBrandName} onChange={(e) => setForm({ ...form, customBrandName: e.target.value })} placeholder="Ex: BARBEARIA DO RAFAEL" className={inputClass(lightMode)} />
                </div>
                <div>
                  <label className={labelClass(lightMode)}>Slug da página do cliente</label>
                  <input value={form.slug} onChange={(e) => setForm({ ...form, slug: e.target.value })} className={inputClass(lightMode)} />
                  <p className="mt-1 text-xs text-slate-500">Path no app: /app/{form.slug || '...'}</p>
                </div>
                <div>
                  <label className={labelClass(lightMode)}>Cor do app (agenda / login)</label>
                  <div className="flex items-center gap-2">
                    <input type="color" value={form.primaryColor} onChange={(e) => setForm({ ...form, primaryColor: e.target.value })} className="h-11 w-14 cursor-pointer rounded-xl border border-slate-200 bg-white p-1" />
                    <input value={form.primaryColor} onChange={(e) => setForm({ ...form, primaryColor: e.target.value })} className={inputClass(lightMode)} />
                  </div>
                </div>
                <ImageFileUpload lightMode={lightMode} label="Logotipo da Barbearia" value={form.logoUrl} onChange={(logoUrl) => setForm({ ...form, logoUrl })} hint="Aparece no login e no app de agendamento dos clientes." maxMb={2} />
                <ImageFileUpload lightMode={lightMode} label="Favicon (ícone da aba do navegador)" value={form.faviconUrl} onChange={(faviconUrl) => setForm({ ...form, faviconUrl })} hint="Ícone pequeno na aba do navegador no app de agendamento." maxMb={2} accept="image/png,image/x-icon,image/vnd.microsoft.icon,.ico" allowedLabel="ICO ou PNG" previewClassName="object-contain p-2" />
              </div>
              {(() => {
                const slug = form.slug || salon?.slug || ''
                const marketing = externalMarketingLpUrl(slug)
                const clientUrl = resolveClientLink(slug, salon?.tenant?.clientDomain)
                const adminUrl = resolveAdminLink(slug, salon?.tenant?.adminDomain)
                const lpUrl = marketing || (salon?.tenant?.customDomain
                  ? `https://${String(salon.tenant.customDomain).replace(/^https?:\/\//, '')}`
                  : null)
                if (!lpUrl && !salon?.tenant?.clientDomain && !salon?.tenant?.adminDomain) return null
                return (
                  <div className={`rounded-xl border px-4 py-3 text-sm ${lightMode ? 'border-slate-200 bg-slate-50 text-slate-600' : 'border-slate-600 text-slate-300'}`}>
                    <p className="font-semibold">Links públicos da conta</p>
                    <ul className="mt-2 space-y-1.5 text-xs sm:text-sm">
                      {lpUrl ? (
                        <li>
                          <span className="text-slate-500">LP / site: </span>
                          <a href={lpUrl} target="_blank" rel="noreferrer" className="font-medium text-indigo-400 hover:underline">
                            {lpUrl.replace(/^https?:\/\//, '')}
                          </a>
                        </li>
                      ) : null}
                      {salon?.tenant?.clientDomain ? (
                        <li>
                          <span className="text-slate-500">App cliente: </span>
                          <a href={clientUrl} target="_blank" rel="noreferrer" className="font-medium text-indigo-400 hover:underline">
                            {String(salon.tenant.clientDomain).replace(/^https?:\/\//, '')}
                          </a>
                          <span className="text-slate-500"> → /app/{slug || '...'}</span>
                        </li>
                      ) : null}
                      {salon?.tenant?.adminDomain ? (
                        <li>
                          <span className="text-slate-500">Admin: </span>
                          <a href={adminUrl} target="_blank" rel="noreferrer" className="font-medium text-indigo-400 hover:underline">
                            {String(salon.tenant.adminDomain).replace(/^https?:\/\//, '')}
                          </a>
                        </li>
                      ) : null}
                    </ul>
                  </div>
                )
              })()}
            </div>
          ) : null}

          {subTab === 'expediente' ? (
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
              onChangeClosedDayMessage={(value) => setForm({ ...form, closedDayMessage: value })}
              bookingCalendarMode={form.bookingCalendarMode}
              onChangeBookingCalendarMode={(value) => setForm({ ...form, bookingCalendarMode: value })}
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
          ) : null}

          {subTab === 'comissao' ? (
            <div className="space-y-4">
              <div className={`space-y-4 rounded-2xl border p-6 ${lightMode ? 'border-indigo-100 bg-indigo-50/50' : 'border-indigo-900/40 bg-indigo-950/20'}`}>
                <h4 className={`flex items-center gap-2 font-bold ${lightMode ? 'text-slate-900' : 'text-white'}`}>
                  <DollarSign className="size-4 text-indigo-600" /> Pagamento no agendamento online
                </h4>
                <p className={`text-xs ${lightMode ? 'text-slate-500' : 'text-slate-400'}`}>
                  Configuração global do salão (mesma opção do Meu link). Com a entrada de 50% ligada, o cliente escolhe pagar metade agora e o restante na loja.
                </p>
                <label className={`flex cursor-pointer items-start gap-3 text-sm font-medium ${lightMode ? 'text-slate-700' : 'text-slate-300'}`}>
                  <input
                    type="checkbox"
                    className={`${checkboxClass(lightMode)} mt-0.5`}
                    checked={form.allowOnlineDeposit50}
                    onChange={(e) => {
                      const checked = e.target.checked
                      setForm((current) => ({
                        ...current,
                        allowOnlineDeposit50: checked,
                        requireOnlineDeposit: checked ? current.requireOnlineDeposit : false,
                      }))
                    }}
                  />
                  <span>
                    Permitir entrada de 50% no agendamento online
                    <span className={`mt-0.5 block text-xs font-normal ${lightMode ? 'text-slate-500' : 'text-slate-400'}`}>
                      Cliente pode pagar 50% agora (Pix/cartão) e o restante no salão.
                    </span>
                  </span>
                </label>
                <label
                  className={`flex cursor-pointer items-start gap-3 text-sm font-medium ${
                    form.allowOnlineDeposit50
                      ? lightMode
                        ? 'text-slate-700'
                        : 'text-slate-300'
                      : lightMode
                        ? 'text-slate-400'
                        : 'text-slate-500'
                  }`}
                >
                  <input
                    type="checkbox"
                    className={`${checkboxClass(lightMode)} mt-0.5`}
                    checked={form.requireOnlineDeposit}
                    disabled={!form.allowOnlineDeposit50}
                    onChange={(e) => {
                      const checked = e.target.checked
                      setForm((current) => ({
                        ...current,
                        requireOnlineDeposit: checked,
                        allowOnlineDeposit50: checked ? true : current.allowOnlineDeposit50,
                      }))
                    }}
                  />
                  <span>
                    Exigir depósito online
                    <span className={`mt-0.5 block text-xs font-normal ${lightMode ? 'text-slate-500' : 'text-slate-400'}`}>
                      Bloqueia “pagar na loja”; só Pix ou cartão (entrada 50% ou valor total).
                    </span>
                  </span>
                </label>
              </div>

              <div className={`space-y-4 rounded-2xl border p-6 ${lightMode ? 'border-indigo-100 bg-indigo-50/50' : 'border-indigo-900/40 bg-indigo-950/20'}`}>
                <h4 className={`flex items-center gap-2 font-bold ${lightMode ? 'text-slate-900' : 'text-white'}`}>
                  <DollarSign className="size-4 text-indigo-600" /> Comissão sobre Vendas de Produtos Físicos
                </h4>
                <label className={`flex cursor-pointer items-center gap-3 text-sm font-medium ${lightMode ? 'text-slate-700' : 'text-slate-300'}`}>
                  <input type="checkbox" className={checkboxClass(lightMode)} checked={form.productCommissionEnabled} onChange={(e) => setForm({ ...form, productCommissionEnabled: e.target.checked })} />
                  Habilitar repasse de comissão de produtos para a equipe
                </label>
                {form.productCommissionEnabled ? (
                  <div>
                    <label className={labelClass(lightMode)}>Taxa de Comissão Geral de Produtos (%)</label>
                    <input value={form.productCommissionRate} onChange={(e) => setForm({ ...form, productCommissionRate: e.target.value.replace(/\D/g, '') })} placeholder="Ex: 10" className={`${inputClass(lightMode)} sm:w-1/3`} />
                  </div>
                ) : null}
              </div>
            </div>
          ) : null}

          {subTab === 'fila' ? (
            <div className={`space-y-6 rounded-2xl border p-6 ${lightMode ? 'border-indigo-100 bg-indigo-50/50' : 'border-indigo-900/40 bg-indigo-950/20'}`}>
              <div>
                <h4 className={`flex items-center gap-2 font-bold ${lightMode ? 'text-slate-900' : 'text-white'}`}>
                  <Clock3 className="size-4 text-indigo-600" /> Modo de Funcionamento Principal do Estabelecimento
                </h4>
                <p className={`mt-1 text-xs ${lightMode ? 'text-slate-500' : 'text-slate-400'}`}>
                  Padrão do estabelecimento para quem usa “herdar o salão”. Quem já escolheu Agenda ou Fila no Meu link
                  não é sobrescrito por esta alteração.
                </p>
              </div>

              <div className="grid gap-2.5 md:grid-cols-2 sm:gap-3">
                <button type="button" onClick={() => setForm({ ...form, queueMode: false })} className={`rounded-xl border-2 p-3 text-left transition sm:rounded-2xl sm:p-4 ${choiceCardClass(lightMode, !form.queueMode)}`}>
                  <div className="mb-1.5 flex items-center justify-between sm:mb-2">
                    <CalendarDays className={`size-4 sm:size-5 ${!form.queueMode ? 'text-indigo-600' : 'text-slate-400'}`} />
                    <span className={`grid size-3.5 place-items-center rounded-full border-2 sm:size-4 ${!form.queueMode ? 'border-indigo-600 bg-indigo-600' : 'border-slate-300'}`}>{!form.queueMode ? <span className="size-1.5 rounded-full bg-white" /> : null}</span>
                  </div>
                  <p className={`text-sm font-bold sm:text-base ${lightMode ? 'text-slate-900' : 'text-white'}`}>Agenda Comercial (Hora Fixa)</p>
                  <p className={`mt-1.5 text-[11px] leading-relaxed sm:mt-2 sm:text-xs ${lightMode ? 'text-slate-500' : 'text-slate-400'}`}>Clientes reservam horários fixos. O sistema realiza verificação estrita de choque de horários (anti-clash), bloqueando novos agendamentos no mesmo período.</p>
                </button>
                <button type="button" onClick={() => setForm({ ...form, queueMode: true })} className={`rounded-xl border-2 p-3 text-left transition sm:rounded-2xl sm:p-4 ${choiceCardClass(lightMode, form.queueMode)}`}>
                  <div className="mb-1.5 flex items-center justify-between sm:mb-2">
                    <Users className={`size-4 sm:size-5 ${form.queueMode ? 'text-indigo-600' : 'text-slate-400'}`} />
                    <span className={`grid size-3.5 place-items-center rounded-full border-2 sm:size-4 ${form.queueMode ? 'border-indigo-600 bg-indigo-600' : 'border-slate-300'}`}>{form.queueMode ? <span className="size-1.5 rounded-full bg-white" /> : null}</span>
                  </div>
                  <p className={`text-sm font-bold sm:text-base ${lightMode ? 'text-slate-900' : 'text-white'}`}>Fila Dinâmica (Ordem de Chegada)</p>
                  <p className={`mt-1.5 text-[11px] leading-relaxed sm:mt-2 sm:text-xs ${lightMode ? 'text-slate-500' : 'text-slate-400'}`}>Clientes agendam um horário preferencial livremente (sem bloqueio de colisão). O sistema gerencia uma fila sequencial reativa no dia por profissional, com estimativas de tempo ao vivo.</p>
                </button>
              </div>

              {form.queueMode ? (
                <div className="space-y-4 border-t border-indigo-100 pt-4 dark:border-indigo-900/40">
                  <div>
                    <label className={`flex cursor-pointer items-center gap-3 text-sm font-medium ${lightMode ? 'text-slate-700' : 'text-slate-300'}`}>
                      <input type="checkbox" className={checkboxClass(lightMode)} checked={form.queueAutoAdvance} onChange={(e) => setForm({ ...form, queueAutoAdvance: e.target.checked })} />
                      Finalizar automaticamente ao fim do tempo do serviço
                    </label>
                    <p className={`ml-7 mt-1 text-[11px] ${lightMode ? 'text-slate-500' : 'text-slate-400'}`}>
                      Quando ativo, abre o checkout ao terminar a duração do corte. Desativado = finalização manual pelo profissional.
                    </p>
                  </div>
                  <label className={`flex cursor-pointer items-center gap-3 text-sm font-medium ${lightMode ? 'text-slate-700' : 'text-slate-300'}`}>
                    <input type="checkbox" className={checkboxClass(lightMode)} checked={form.queueAllowClientView} onChange={(e) => setForm({ ...form, queueAllowClientView: e.target.checked })} />
                    Permitir consulta pública da fila
                  </label>

                  <div className={`rounded-xl border p-4 ${lightMode ? 'border-slate-200 bg-slate-50' : 'border-slate-600 bg-[#142035]/60'}`}>
                    <div className="mb-2 flex items-center gap-2">
                      <MapPin className={`size-4 ${lightMode ? 'text-indigo-600' : 'text-indigo-400'}`} />
                      <p className={`text-sm font-bold ${lightMode ? 'text-slate-900' : 'text-white'}`}>Fila só perto da loja (GPS)</p>
                    </div>
                    <p className={`mb-3 text-[11px] leading-relaxed ${lightMode ? 'text-slate-500' : 'text-slate-400'}`}>
                      Com latitude/longitude salvas, o cliente precisa estar dentro do raio para entrar na fila. Sem ponto = qualquer lugar (útil no teste local).
                    </p>
                    <div className="mb-3 grid gap-3 sm:grid-cols-3">
                      <div>
                        <label className={labelClass(lightMode)}>Latitude</label>
                        <input
                          value={form.latitude}
                          onChange={(e) => setForm({ ...form, latitude: e.target.value })}
                          placeholder="-23.5505"
                          className={inputClass(lightMode)}
                        />
                      </div>
                      <div>
                        <label className={labelClass(lightMode)}>Longitude</label>
                        <input
                          value={form.longitude}
                          onChange={(e) => setForm({ ...form, longitude: e.target.value })}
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
                          onChange={(e) => setForm({ ...form, queueRadiusMeters: e.target.value })}
                          className={inputClass(lightMode)}
                        />
                        <div className="mt-1.5 flex flex-wrap gap-1.5">
                          {[150, 250, 400, 800].map((m) => (
                            <button
                              key={m}
                              type="button"
                              onClick={() => setForm({ ...form, queueRadiusMeters: String(m) })}
                              className={`rounded-lg border px-2 py-0.5 text-[10px] font-semibold ${
                                form.queueRadiusMeters === String(m)
                                  ? 'border-indigo-500 bg-indigo-50 text-indigo-700'
                                  : lightMode
                                    ? 'border-slate-200 text-slate-600'
                                    : 'border-slate-600 text-slate-300'
                              }`}
                            >
                              {m} m
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                    <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
                      <AdminButton type="button" disabled={geoBusy} onClick={captureAdminGps}>
                        {geoBusy ? 'Aguarde…' : 'Usar GPS deste aparelho'}
                      </AdminButton>
                      <AdminButton type="button" disabled={geoBusy} onClick={geocodeFromAddress}>
                        Estimar pelo endereço
                      </AdminButton>
                      {(form.latitude || form.longitude) && (
                        <AdminButton type="button" onClick={clearGeofence}>
                          Limpar ponto
                        </AdminButton>
                      )}
                      {form.latitude && form.longitude ? (
                        <a
                          href={`https://www.google.com/maps?q=${encodeURIComponent(`${form.latitude},${form.longitude}`)}`}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex h-11 items-center justify-center rounded-xl border border-slate-300 px-4 text-sm font-semibold text-indigo-600 hover:bg-indigo-50"
                        >
                          Ver no mapa ↗
                        </a>
                      ) : null}
                    </div>
                  </div>

                  <label className={`flex cursor-pointer items-center gap-3 text-sm font-medium ${lightMode ? 'text-slate-700' : 'text-slate-300'}`}>
                    <input type="checkbox" className={checkboxClass(lightMode)} checked={form.queueAllowSkip} onChange={(e) => setForm({ ...form, queueAllowSkip: e.target.checked })} />
                    Permitir pulo automático por ausência (No-show)
                  </label>
                  <p className={`text-[11px] leading-relaxed ${lightMode ? 'text-slate-500' : 'text-slate-400'}`}>
                    WhatsApp, n8n e lembretes da agenda ficam na aba <strong>Marketing</strong>.
                  </p>
                </div>
              ) : null}
            </div>
          ) : null}

          <div className="mt-4 flex justify-end sm:mt-6">
            <AdminButton type="submit" disabled={saving}>
              {saving ? 'Salvando...' : 'Salvar Configurações'}
            </AdminButton>
          </div>
        </form>
      </div>
    </div>
  )
}
