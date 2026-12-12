'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import QRCode from 'qrcode'
import {
  ArrowLeft,
  CalendarDays,
  Check,
  Copy,
  Download,
  HelpCircle,
  Lightbulb,
  Link2,
  Mail,
  MapPin,
  MessageCircle,
  MessageSquare,
  MoreHorizontal,
  Pencil,
  Send,
  Share2,
  Users,
  X,
} from 'lucide-react'
import {
  fetchMyProfessionalProfile,
  fetchSalon,
  updateMyAttendanceMode,
  updateSalon,
} from '@/lib/admin/api'
import { resolveClientLink, isRealCustomDomain } from '@/lib/admin/platform-urls'
import type { MyProfessionalProfile, ProfessionalAttendanceMode, SalonSettings } from '@/lib/admin/types'
import { AdminError, AdminLoading, inputClass } from './ui/AdminUi'

type Props = {
  salonId: string
  salonSlug: string
  lightMode?: boolean
  onClose: () => void
  /** Dono pode editar parâmetros do link do salão; barbeiro só compartilha + modalidade própria. */
  canEditSalonLink?: boolean
  /** false = esconde opção Fila (plano sem tabs.queue). */
  queueFeatureEnabled?: boolean
}

type View = 'share' | 'config' | 'qr'

const ACCENT = 'var(--brand, #d5a85c)'
const MAX_DAYS_OPTIONS = [7, 15, 30, 45, 60, 90, 180, 365]
const ADVANCE_OPTIONS = [0, 15, 30, 60, 120, 180, 360, 720, 1440, 2880]
const EXTRA_TEXT_LIMIT = 120
const SHARE_TEXT_LIMIT = 600
const DEFAULT_SHARE_TEMPLATE = [
  'Olá, tudo bem?',
  '',
  'Se deseja *agendar algum de nossos serviços* na {estabelecimento}, use nosso link de agendamento abaixo. É rápido e fácil.',
  '',
  '✅ {link}',
].join('\n')

function advanceLabel(minutes: number, zeroLabel: string): string {
  if (!minutes) return zeroLabel
  if (minutes < 60) return `${minutes} minutos antes`
  if (minutes % 1440 === 0) {
    const days = minutes / 1440
    return days === 1 ? '1 dia antes' : `${days} dias antes`
  }
  const hours = minutes / 60
  return hours === 1 ? '1 hora antes' : `${hours} horas antes`
}

function buildShareMessage(template: string, link: string, salonName: string): string {
  const text = (template.trim() || DEFAULT_SHARE_TEMPLATE)
    .replaceAll('{estabelecimento}', salonName)
    .replaceAll('{link}', link)
  // Se o barbeiro apagou o {link} do texto, o endereço ainda precisa ir junto
  return text.includes(link) ? text : `${text}\n\n${link}`
}

function FacebookGlyph() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className="size-5 fill-[#1877f2]">
      <path d="M22 12.06C22 6.5 17.52 2 12 2S2 6.5 2 12.06c0 5 3.66 9.15 8.44 9.94v-7.03H7.9v-2.91h2.54V9.85c0-2.52 1.49-3.91 3.77-3.91 1.09 0 2.24.2 2.24.2v2.46h-1.26c-1.24 0-1.63.78-1.63 1.57v1.89h2.78l-.45 2.91h-2.33V22c4.78-.79 8.44-4.94 8.44-9.94Z" />
    </svg>
  )
}

function Toggle({
  checked,
  onChange,
  title,
  description,
  lightMode,
  disabled = false,
}: {
  checked: boolean
  onChange: (value: boolean) => void
  title: string
  description: string
  lightMode: boolean
  disabled?: boolean
}) {
  return (
    <div
      className={`rounded-2xl border p-4 ${
        lightMode ? 'border-slate-200 bg-white' : 'border-slate-700 bg-[#142035]'
      } ${disabled ? 'opacity-55' : ''}`}
    >
      <div className="flex items-start gap-3">
        <button
          type="button"
          role="switch"
          aria-checked={checked}
          aria-label={title}
          disabled={disabled}
          onClick={() => {
            if (!disabled) onChange(!checked)
          }}
          className={`mt-0.5 h-6 w-11 shrink-0 rounded-full p-0.5 transition disabled:cursor-not-allowed ${
            checked ? '' : lightMode ? 'bg-slate-300' : 'bg-slate-600'
          }`}
          style={checked ? { backgroundColor: ACCENT } : undefined}
        >
          <span
            className={`block size-5 rounded-full bg-white shadow transition-transform ${
              checked ? 'translate-x-5' : 'translate-x-0'
            }`}
          />
        </button>
        <div className="min-w-0">
          <p className={`text-sm font-semibold ${lightMode ? 'text-slate-900' : 'text-white'}`}>{title}</p>
          <p className={`mt-1 text-xs leading-relaxed ${lightMode ? 'text-slate-500' : 'text-slate-400'}`}>
            {description}
          </p>
        </div>
      </div>
    </div>
  )
}

function attendanceChoiceClass(lightMode: boolean, selected: boolean) {
  if (selected) {
    return lightMode
      ? 'border-[color-mix(in_srgb,var(--brand,#d5a85c)_70%,#94a3b8)] bg-[color-mix(in_srgb,var(--brand,#d5a85c)_12%,white)] ring-1 ring-[color-mix(in_srgb,var(--brand,#d5a85c)_55%,transparent)]'
      : 'border-[color-mix(in_srgb,var(--brand,#d5a85c)_55%,#64748b)] bg-[color-mix(in_srgb,var(--brand,#d5a85c)_14%,transparent)] ring-1 ring-[color-mix(in_srgb,var(--brand,#d5a85c)_40%,transparent)]'
  }
  return lightMode ? 'border-slate-200 bg-white' : 'border-slate-600 bg-[#0f1a2c]'
}

function InstagramGlyph() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className="size-5">
      <defs>
        <linearGradient id="ig" x1="0%" y1="100%" x2="100%" y2="0%">
          <stop offset="0%" stopColor="#f58529" />
          <stop offset="50%" stopColor="#dd2a7b" />
          <stop offset="100%" stopColor="#515bd4" />
        </linearGradient>
      </defs>
      <path
        fill="url(#ig)"
        d="M7 2h10a5 5 0 0 1 5 5v10a5 5 0 0 1-5 5H7a5 5 0 0 1-5-5V7a5 5 0 0 1 5-5Zm5 5a5 5 0 1 0 0 10 5 5 0 0 0 0-10Zm6.5-.9a1.1 1.1 0 1 0 0 2.2 1.1 1.1 0 0 0 0-2.2Z"
      />
    </svg>
  )
}

export default function AdminMyLinkPanel({
  salonId,
  salonSlug,
  lightMode = false,
  onClose,
  canEditSalonLink = true,
  queueFeatureEnabled = true,
}: Props) {
  const [view, setView] = useState<View>('share')
  const [salon, setSalon] = useState<SalonSettings | null>(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  const [copied, setCopied] = useState<'link' | 'text' | null>(null)
  const [qrDataUrl, setQrDataUrl] = useState('')
  const [moreOpen, setMoreOpen] = useState(false)
  const [toast, setToast] = useState('')
  const [myProfile, setMyProfile] = useState<MyProfessionalProfile | null>(null)
  const [attendanceMode, setAttendanceMode] = useState<ProfessionalAttendanceMode>('INHERIT')
  const [attendanceSaving, setAttendanceSaving] = useState(false)

  const [form, setForm] = useState({
    slug: salonSlug,
    bookingLinkEnabled: true,
    bookingMaxDaysAhead: 45,
    bookingMinAdvanceMinutes: 0,
    bookingAllowClientCancel: true,
    bookingCancelMinMinutes: 0,
    bookingAllowClientReschedule: true,
    bookingSuccessGif: true,
    bookingExtraText: '',
    bookingShareMessage: '',
    bookingPrimaryColor: '',
    bookingSlotIntervalMinutes: 30,
    allowOnlineDeposit50: false,
    requireOnlineDeposit: false,
  })

  const applySalon = useCallback((data: SalonSettings) => {
    setSalon(data)
    const allow = data.allowOnlineDeposit50 ?? false
    const require = allow ? (data.requireOnlineDeposit ?? false) : false
    setForm({
      slug: data.slug || '',
      bookingLinkEnabled: data.bookingLinkEnabled ?? true,
      bookingMaxDaysAhead: data.bookingMaxDaysAhead ?? 45,
      bookingMinAdvanceMinutes: data.bookingMinAdvanceMinutes ?? 0,
      bookingAllowClientCancel: data.bookingAllowClientCancel ?? true,
      bookingCancelMinMinutes: data.bookingCancelMinMinutes ?? 0,
      bookingAllowClientReschedule: data.bookingAllowClientReschedule ?? true,
      bookingSuccessGif: data.bookingSuccessGif ?? true,
      bookingExtraText: data.bookingExtraText || '',
      bookingShareMessage: data.bookingShareMessage || '',
      bookingPrimaryColor: data.bookingPrimaryColor || data.tenant?.primaryColor || '#d5a85c',
      bookingSlotIntervalMinutes: data.bookingSlotIntervalMinutes ?? 30,
      allowOnlineDeposit50: allow,
      requireOnlineDeposit: require,
    })
  }, [])

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    Promise.all([
      fetchSalon(salonId).catch((err: Error) => {
        throw err
      }),
      fetchMyProfessionalProfile().catch(() => null),
    ])
      .then(([salonData, profile]) => {
        if (cancelled) return
        applySalon(salonData)
        if (profile) {
          setMyProfile(profile)
          setAttendanceMode(profile.attendanceMode || 'INHERIT')
        } else {
          setMyProfile(null)
        }
        setError('')
      })
      .catch((err: Error) => {
        if (!cancelled) setError(err.message || 'Não foi possível carregar as configurações do link.')
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [salonId, applySalon])

  async function saveAttendanceMode(next: ProfessionalAttendanceMode) {
    if (attendanceSaving || next === attendanceMode) return
    if (next === 'QUEUE' && !queueFeatureEnabled) {
      setError('Fila dinâmica não está disponível no plano atual.')
      return
    }
    setAttendanceSaving(true)
    setError('')
    setSuccess('')
    try {
      const result = await updateMyAttendanceMode(next)
      setAttendanceMode(result.attendanceMode)
      setMyProfile((current) =>
        current
          ? {
              ...current,
              attendanceMode: result.attendanceMode,
              effectiveMode: result.effectiveMode,
              salonQueueMode: result.salonQueueMode,
            }
          : current,
      )
      const conflicts =
        (result.conflicts?.futureAppointments || 0) > 0 || (result.conflicts?.activeQueueEntries || 0) > 0
          ? ' Há agendamentos ou fila ativa — revise a agenda se precisar.'
          : ''
      setSuccess((result.message || 'Preferência salva.') + conflicts)
      window.setTimeout(() => setSuccess(''), 4000)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível salvar a modalidade.')
    } finally {
      setAttendanceSaving(false)
    }
  }

  useEffect(() => {
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = prev
    }
  }, [])

  const publicLink = useMemo(
    () => resolveClientLink(salon?.slug || salonSlug, salon?.tenant?.clientDomain),
    [salon?.slug, salon?.tenant?.clientDomain, salonSlug]
  )
  // Domínio white-label ainda inclui /app/:slug no path
  const usesCustomDomain = useMemo(() => {
    const probe = resolveClientLink('__slug__', salon?.tenant?.clientDomain)
    return isRealCustomDomain(salon?.tenant?.clientDomain) && !probe.includes('/app/__slug__')
  }, [salon?.tenant?.clientDomain])
  const linkPrefix = useMemo(() => {
    const probe = resolveClientLink('__slug__', salon?.tenant?.clientDomain)
    if (usesCustomDomain) return `${probe.replace(/\/$/, '')}/`
    return probe.replace('__slug__/login', '').replace('__slug__', '')
  }, [salon?.tenant?.clientDomain, usesCustomDomain])

  const shareMessage = useMemo(
    () => buildShareMessage(form.bookingShareMessage, publicLink, salon?.name || 'nossa barbearia'),
    [form.bookingShareMessage, publicLink, salon?.name]
  )

  useEffect(() => {
    if (!publicLink) return
    let cancelled = false
    QRCode.toDataURL(publicLink, {
      width: 512,
      margin: 2,
      errorCorrectionLevel: 'M',
      color: { dark: '#0b0d0e', light: '#ffffff' },
    })
      .then((png) => {
        if (!cancelled) setQrDataUrl(png)
      })
      .catch(() => {
        if (!cancelled) setError('Não foi possível gerar o QR Code.')
      })
    return () => {
      cancelled = true
    }
  }, [publicLink])

  function showToast(message: string) {
    setToast(message)
    window.setTimeout(() => setToast(''), 2200)
  }

  async function copy(value: string, kind: 'link' | 'text') {
    try {
      await navigator.clipboard.writeText(value)
      setCopied(kind)
      showToast(kind === 'link' ? 'Link copiado.' : 'Texto copiado.')
      window.setTimeout(() => setCopied(null), 2000)
    } catch {
      setError('Não foi possível copiar. Copie manualmente.')
    }
  }

  function openShareTarget(url: string) {
    window.open(url, '_blank', 'noopener,noreferrer')
  }

  async function shareFromDevice() {
    try {
      await navigator.share({ title: salon?.name || 'Meu link', text: shareMessage, url: publicLink })
      setMoreOpen(false)
    } catch {
      /* usuário cancelou o menu do aparelho */
    }
  }

  function downloadQr() {
    if (!qrDataUrl) return
    const a = document.createElement('a')
    a.href = qrDataUrl
    a.download = `meu-link-${(salon?.slug || salonSlug).replace(/\s+/g, '-')}.png`
    a.click()
  }

  async function handleSave() {
    setSaving(true)
    setError('')
    setSuccess('')
    try {
      const slug = form.slug.trim().toLowerCase()
      const allowDeposit = form.allowOnlineDeposit50
      const requireDeposit = allowDeposit ? form.requireOnlineDeposit : false
      const payload: Record<string, unknown> = {
        bookingLinkEnabled: form.bookingLinkEnabled,
        bookingMaxDaysAhead: form.bookingMaxDaysAhead,
        bookingMinAdvanceMinutes: form.bookingMinAdvanceMinutes,
        bookingAllowClientCancel: form.bookingAllowClientCancel,
        bookingCancelMinMinutes: form.bookingCancelMinMinutes,
        bookingAllowClientReschedule: form.bookingAllowClientReschedule,
        bookingSuccessGif: form.bookingSuccessGif,
        bookingExtraText: form.bookingExtraText.trim() || null,
        bookingShareMessage: form.bookingShareMessage.trim() || null,
        bookingPrimaryColor: form.bookingPrimaryColor || null,
        bookingSlotIntervalMinutes: form.bookingSlotIntervalMinutes,
        allowOnlineDeposit50: allowDeposit,
        requireOnlineDeposit: requireDeposit,
      }
      if (slug && slug !== salon?.slug) payload.slug = slug

      const updated = await updateSalon(salonId, payload)
      if (allowDeposit && updated.allowOnlineDeposit50 !== true) {
        throw new Error(
          'A API não gravou a entrada de 50%. O backend/migration de depósito ainda não está em produção — peça o deploy da API (styleflow-backend) e a migration salon_online_deposit_50.',
        )
      }
      applySalon(updated)
      setSuccess('Configurações do link salvas.')
      window.setTimeout(() => setSuccess(''), 3000)
    } catch (err) {
      setError((err as Error).message || 'Não foi possível salvar as configurações.')
    } finally {
      setSaving(false)
    }
  }

  const surface = lightMode ? 'bg-slate-50 text-slate-900' : 'bg-[#0b1224] text-slate-100'
  const mutedText = lightMode ? 'text-slate-500' : 'text-slate-400'
  const titleText = lightMode ? 'text-slate-900' : 'text-white'
  const card = lightMode ? 'border-slate-200 bg-white' : 'border-slate-700 bg-[#142035]'
  const groupLabel = `mb-2 block text-[10px] font-bold uppercase tracking-[0.14em] ${
    lightMode ? 'text-slate-500' : 'text-slate-400'
  }`
  const selectClass = `${inputClass(lightMode)} appearance-none`

  const effectiveMode: 'QUEUE' | 'SCHEDULE' =
    myProfile?.effectiveMode === 'QUEUE' || myProfile?.effectiveMode === 'SCHEDULE'
      ? myProfile.effectiveMode
      : attendanceMode === 'QUEUE'
        ? 'QUEUE'
        : attendanceMode === 'SCHEDULE'
          ? 'SCHEDULE'
          : myProfile?.salonQueueMode || salon?.queueMode
            ? 'QUEUE'
            : 'SCHEDULE'

  const kpiCards = [
    {
      label: 'Status do link',
      value: form.bookingLinkEnabled ? 'Online' : 'Off',
      hint: form.bookingLinkEnabled ? 'Recebendo clientes' : 'Agendamento pausado',
    },
    {
      label: 'Janela de agenda',
      value: `${form.bookingMaxDaysAhead}d`,
      hint: 'Dias à frente no link',
    },
    {
      label: 'Modalidade',
      value: effectiveMode === 'QUEUE' ? 'Fila' : 'Agenda',
      hint: queueFeatureEnabled ? 'Como o cliente te encontra' : 'Fila indisponível no plano',
    },
    {
      label: 'Intervalo',
      value: `${form.bookingSlotIntervalMinutes} min`,
      hint: 'Entre horários no booking',
    },
  ]

  return (
    <div className="fixed inset-0 z-[80] overflow-y-auto" role="dialog" aria-modal="true" aria-label="Meu link">
      <div className={`min-h-full ${surface}`}>
        <div
          className={`mx-auto w-full px-4 pb-28 pt-5 ${
            view === 'share' ? 'max-w-[1180px]' : 'max-w-lg sm:max-w-xl'
          }`}
        >
          <div className="mb-4 flex items-center justify-between">
            <button
              type="button"
              aria-label={view === 'share' ? 'Fechar' : 'Voltar'}
              onClick={() => (view === 'share' ? onClose() : setView('share'))}
              className={`grid size-9 place-items-center rounded-xl transition ${
                lightMode ? 'text-slate-600 hover:bg-slate-200' : 'text-slate-300 hover:bg-white/10'
              }`}
            >
              <ArrowLeft className="size-5" />
            </button>
            <button
              type="button"
              aria-label="Fechar"
              onClick={onClose}
              className={`grid size-9 place-items-center rounded-xl transition ${
                lightMode ? 'text-slate-600 hover:bg-slate-200' : 'text-slate-300 hover:bg-white/10'
              }`}
            >
              <X className="size-5" />
            </button>
          </div>

          {error ? (
            <div className="mb-4">
              <AdminError message={error} />
            </div>
          ) : null}
          {success ? (
            <p className="mb-4 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-sm font-medium text-emerald-500">
              {success}
            </p>
          ) : null}

          {loading ? (
            <AdminLoading lightMode={lightMode} text="Carregando link..." />
          ) : view === 'share' ? (
            <>
              <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div>
                  <div className="flex items-center gap-2">
                    <Link2 className="size-5" style={{ color: ACCENT }} />
                    <h2 className={`text-2xl font-bold tracking-tight sm:text-3xl ${titleText}`}>Meu Link</h2>
                  </div>
                  <p className={`mt-1 max-w-xl text-sm ${mutedText}`}>
                    Seu link exclusivo para agendamentos, fila dinâmica e informações da barbearia.
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  {canEditSalonLink ? (
                    <button
                      type="button"
                      onClick={() => setView('config')}
                      className={`inline-flex h-10 items-center gap-1.5 rounded-xl border px-3 text-sm font-semibold ${
                        lightMode ? 'border-slate-200 text-slate-700' : 'border-slate-600 text-slate-200'
                      }`}
                    >
                      <Pencil className="size-3.5" /> Configurar
                    </button>
                  ) : null}
                  <button
                    type="button"
                    onClick={() =>
                      document.getElementById('meu-link-dicas')?.scrollIntoView({ behavior: 'smooth' })
                    }
                    className="inline-flex h-10 items-center gap-1.5 rounded-xl px-3 text-sm font-bold text-slate-900"
                    style={{ backgroundColor: ACCENT }}
                  >
                    <HelpCircle className="size-3.5" /> Como funciona?
                  </button>
                </div>
              </div>

              <div className="mb-5 grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-4">
                {kpiCards.map((kpi) => (
                  <div key={kpi.label} className={`rounded-2xl border p-3 sm:p-4 ${card}`}>
                    <p className={`text-[11px] font-semibold uppercase tracking-wide ${mutedText}`}>{kpi.label}</p>
                    <p className={`mt-2 text-2xl font-bold tracking-tight ${titleText}`}>{kpi.value}</p>
                    <p className={`mt-1 text-xs ${mutedText}`}>{kpi.hint}</p>
                  </div>
                ))}
              </div>

              <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(280px,340px)]">
                <div className="space-y-4">
                  <div className={`rounded-2xl border p-4 sm:p-5 ${card}`}>
                    <h3 className={`text-base font-bold ${titleText}`}>Seu link da barbearia</h3>
                    <p className={`mt-1 text-xs ${mutedText}`}>
                      Compartilhe no WhatsApp, redes ou imprima o QR no balcão.
                    </p>
                    <div
                      className={`mt-4 flex flex-col gap-2 overflow-hidden rounded-xl border sm:flex-row sm:items-stretch ${
                        lightMode ? 'border-slate-200 bg-slate-50' : 'border-slate-600 bg-[#0f1a2c]'
                      }`}
                    >
                      <p className={`flex min-w-0 flex-1 items-center truncate px-3 py-3 text-xs sm:text-sm ${mutedText}`}>
                        {publicLink}
                      </p>
                      <button
                        type="button"
                        onClick={() => copy(publicLink, 'link')}
                        className="inline-flex shrink-0 items-center justify-center gap-1.5 px-4 py-3 text-sm font-bold text-slate-900 sm:rounded-none"
                        style={{ backgroundColor: ACCENT }}
                      >
                        {copied === 'link' ? <Check className="size-4" /> : <Copy className="size-4" />}
                        {copied === 'link' ? 'Copiado!' : 'Copiar link'}
                      </button>
                    </div>
                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                      <span className={`inline-flex items-center gap-2 text-xs font-medium ${mutedText}`}>
                        <span
                          className={`size-2 rounded-full ${form.bookingLinkEnabled ? 'bg-emerald-500' : 'bg-rose-500'}`}
                        />
                        Link {form.bookingLinkEnabled ? 'online' : 'desativado'}
                      </span>
                    </div>
                    <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
                      {[
                        {
                          key: 'whatsapp',
                          label: 'WhatsApp',
                          icon: <MessageCircle className="size-5 text-emerald-500" />,
                          onClick: () =>
                            openShareTarget(`https://wa.me/?text=${encodeURIComponent(shareMessage)}`),
                        },
                        {
                          key: 'instagram',
                          label: 'Instagram',
                          icon: <InstagramGlyph />,
                          onClick: () => {
                            void copy(publicLink, 'link')
                            showToast('Link copiado — cole na bio ou story.')
                            if (salon?.instagramUrl) openShareTarget(salon.instagramUrl)
                          },
                        },
                        {
                          key: 'facebook',
                          label: 'Facebook',
                          icon: <FacebookGlyph />,
                          onClick: () =>
                            openShareTarget(
                              `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(publicLink)}`,
                            ),
                        },
                        {
                          key: 'more',
                          label: 'Outros',
                          icon: <MoreHorizontal className="size-5 text-slate-700" />,
                          onClick: () => setMoreOpen(true),
                        },
                      ].map((action) => (
                        <button
                          key={action.key}
                          type="button"
                          onClick={action.onClick}
                          className={`flex flex-col items-center gap-1.5 rounded-xl border px-2 py-3 transition ${
                            lightMode
                              ? 'border-slate-200 hover:bg-slate-50'
                              : 'border-slate-600 hover:bg-white/5'
                          }`}
                        >
                          <span className="grid size-10 place-items-center rounded-xl bg-white shadow-sm">
                            {action.icon}
                          </span>
                          <span className={`text-[11px] font-semibold ${titleText}`}>{action.label}</span>
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className={`rounded-2xl border p-4 sm:p-5 ${card}`}>
                    <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                      <div>
                        <h3 className={`text-base font-bold ${titleText}`}>QR Code</h3>
                        <p className={`mt-1 text-xs ${mutedText}`}>Ideal para balcão, cartão e adesivo.</p>
                        <button
                          type="button"
                          onClick={downloadQr}
                          disabled={!qrDataUrl}
                          className="mt-3 inline-flex items-center gap-1.5 text-sm font-bold disabled:opacity-50"
                          style={{ color: ACCENT }}
                        >
                          <Download className="size-4" /> Baixar QR Code
                        </button>
                        <button
                          type="button"
                          onClick={() => setView('qr')}
                          className={`mt-2 block text-xs font-semibold underline ${mutedText}`}
                        >
                          Ver em tela cheia
                        </button>
                      </div>
                      <div className="mx-auto w-fit rounded-2xl bg-white p-3 shadow-sm sm:mx-0">
                        {qrDataUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={qrDataUrl} alt="QR Code do link de agendamento" className="size-36" />
                        ) : (
                          <div className="grid size-36 place-items-center text-xs text-slate-400">Gerando…</div>
                        )}
                      </div>
                    </div>
                  </div>

                  {myProfile ? (
                    <div className={`rounded-2xl border p-4 sm:p-5 ${card}`}>
                      <h3 className={`text-base font-bold ${titleText}`}>Modalidade de atendimento</h3>
                      <p className={`mt-1 text-xs ${mutedText}`}>
                        Vale só para o seu atendimento. Se não escolher, segue o padrão do salão.
                      </p>
                      <div className="mt-3 grid gap-2 sm:grid-cols-3" role="radiogroup" aria-label="Modalidade">
                        {(
                          [
                            {
                              id: 'SCHEDULE' as const,
                              title: 'Somente Agendamento',
                              hint: 'Cliente marca horário',
                              Icon: CalendarDays,
                            },
                            {
                              id: 'QUEUE' as const,
                              title: 'Fila Dinâmica',
                              hint: queueFeatureEnabled
                                ? 'Ordem de chegada online'
                                : 'Indisponível no plano',
                              Icon: Users,
                              disabled: !queueFeatureEnabled,
                            },
                            {
                              id: 'INHERIT' as const,
                              title: 'Padrão do salão',
                              hint: myProfile.salonQueueMode
                                ? 'Hoje o salão está em fila'
                                : 'Hoje o salão está em agenda',
                              Icon: Share2,
                            },
                          ] as const
                        ).map(({ id, title, hint, Icon, ...rest }) => {
                          const disabled = 'disabled' in rest ? Boolean(rest.disabled) : false
                          const selected = attendanceMode === id
                          return (
                            <button
                              key={id}
                              type="button"
                              role="radio"
                              aria-checked={selected}
                              disabled={disabled || attendanceSaving}
                              onClick={() => void saveAttendanceMode(id)}
                              className={`flex w-full flex-col items-start gap-2 rounded-xl border-2 p-3 text-left transition disabled:cursor-not-allowed disabled:opacity-50 ${attendanceChoiceClass(lightMode, selected)}`}
                            >
                              <div className="flex w-full items-center justify-between gap-2">
                                <Icon
                                  className="size-4 shrink-0"
                                  style={{ color: selected ? ACCENT : undefined }}
                                />
                                <span
                                  className={`grid size-4 shrink-0 place-items-center rounded-full border-2 ${
                                    selected ? 'border-transparent' : 'border-slate-300'
                                  }`}
                                  style={selected ? { backgroundColor: ACCENT, borderColor: ACCENT } : undefined}
                                >
                                  {selected ? <Check className="size-2.5 text-slate-900" /> : null}
                                </span>
                              </div>
                              <span className={`text-sm font-semibold ${titleText}`}>{title}</span>
                              <span className={`text-[11px] leading-relaxed ${mutedText}`}>{hint}</span>
                            </button>
                          )
                        })}
                      </div>
                      <p className={`mt-3 text-[11px] ${mutedText}`}>
                        Efeito agora:{' '}
                        <strong className={lightMode ? 'text-slate-700' : 'text-slate-200'}>
                          {effectiveMode === 'QUEUE' ? 'fila dinâmica' : 'agenda com horário'}
                        </strong>
                        {attendanceSaving ? ' · salvando…' : ''}
                      </p>
                    </div>
                  ) : null}

                  <div className={`rounded-2xl border p-4 sm:p-5 ${card}`}>
                    <div className="mb-3 flex items-center justify-between gap-2">
                      <div>
                        <h3 className={`text-base font-bold ${titleText}`}>Configurações do link</h3>
                        <p className={`mt-1 text-xs ${mutedText}`}>Atalhos do que o cliente vê e pode fazer.</p>
                      </div>
                      {canEditSalonLink ? (
                        <button
                          type="button"
                          onClick={() => setView('config')}
                          className={`text-xs font-bold underline ${mutedText}`}
                        >
                          Ver todas
                        </button>
                      ) : null}
                    </div>
                    <div className="space-y-2">
                      <Toggle
                        lightMode={lightMode}
                        checked={form.bookingLinkEnabled}
                        disabled={!canEditSalonLink}
                        onChange={(v) => setForm((f) => ({ ...f, bookingLinkEnabled: v }))}
                        title="Receber agendamentos pelo link"
                        description="Desative para pausar novos bookings sem apagar o link."
                      />
                      <Toggle
                        lightMode={lightMode}
                        checked={form.bookingAllowClientCancel}
                        disabled={!canEditSalonLink}
                        onChange={(v) => setForm((f) => ({ ...f, bookingAllowClientCancel: v }))}
                        title="Cliente pode cancelar"
                        description="Permite cancelar horários ainda em aberto."
                      />
                      <Toggle
                        lightMode={lightMode}
                        checked={form.bookingAllowClientReschedule}
                        disabled={!canEditSalonLink}
                        onChange={(v) => setForm((f) => ({ ...f, bookingAllowClientReschedule: v }))}
                        title="Cliente pode remarcar"
                        description="Troca por outro horário vago do mesmo dia."
                      />
                      <Toggle
                        lightMode={lightMode}
                        checked={form.bookingSuccessGif}
                        disabled={!canEditSalonLink}
                        onChange={(v) => setForm((f) => ({ ...f, bookingSuccessGif: v }))}
                        title="Comemoração ao confirmar"
                        description="Animação no fim do agendamento."
                      />
                    </div>
                    {canEditSalonLink ? (
                      <button
                        type="button"
                        onClick={handleSave}
                        disabled={saving}
                        className="mt-4 inline-flex h-11 w-full items-center justify-center rounded-xl text-sm font-bold text-slate-900 disabled:opacity-60 sm:w-auto sm:px-6"
                        style={{ backgroundColor: ACCENT }}
                      >
                        {saving ? 'Salvando…' : 'Salvar atalhos'}
                      </button>
                    ) : null}
                  </div>

                  <div
                    className={`rounded-2xl border p-4 ${
                      lightMode ? 'border-slate-200 bg-white' : 'border-slate-700 bg-[#142035]'
                    }`}
                  >
                    <div className="mb-2 flex items-center justify-between gap-2">
                      <h4 className={`text-sm font-bold ${titleText}`}>Texto de compartilhamento</h4>
                      <div className="flex shrink-0 items-center gap-1">
                        {canEditSalonLink ? (
                          <button
                            type="button"
                            onClick={() => setView('config')}
                            className={`flex h-8 items-center gap-1 rounded-lg px-2 text-xs font-bold transition ${
                              lightMode ? 'text-slate-500 hover:bg-slate-100' : 'text-slate-300 hover:bg-white/10'
                            }`}
                          >
                            <Pencil className="size-3.5" /> Editar
                          </button>
                        ) : null}
                        <button
                          type="button"
                          aria-label="Copiar texto de compartilhamento"
                          onClick={() => copy(shareMessage, 'text')}
                          className={`grid size-8 place-items-center rounded-lg transition ${
                            lightMode ? 'text-slate-500 hover:bg-slate-100' : 'text-slate-300 hover:bg-white/10'
                          }`}
                        >
                          {copied === 'text' ? (
                            <Check className="size-4 text-emerald-500" />
                          ) : (
                            <Copy className="size-4" />
                          )}
                        </button>
                      </div>
                    </div>
                    <p className={`whitespace-pre-wrap break-words text-xs leading-relaxed ${mutedText}`}>
                      {shareMessage}
                    </p>
                  </div>
                </div>

                <aside className={`rounded-2xl border p-4 sm:p-5 lg:sticky lg:top-4 ${card}`}>
                  <h3 className={`text-base font-bold ${titleText}`}>Prévia no celular</h3>
                  <p className={`mt-1 text-xs ${mutedText}`}>Como o cliente enxerga o link.</p>
                  <div className="mx-auto mt-4 w-full max-w-[260px]">
                    <div
                      className={`overflow-hidden rounded-[2rem] border-4 shadow-xl ${
                        lightMode ? 'border-slate-900 bg-slate-900' : 'border-slate-600 bg-black'
                      }`}
                    >
                      <div
                        className="relative px-4 pb-5 pt-10"
                        style={{
                          background: `linear-gradient(160deg, color-mix(in srgb, ${ACCENT} 55%, #0b1224), #0b1224 70%)`,
                        }}
                      >
                        <div className="absolute left-1/2 top-2 h-1.5 w-16 -translate-x-1/2 rounded-full bg-white/20" />
                        <p className="truncate text-center text-sm font-bold text-white">
                          {salon?.name || 'Sua barbearia'}
                        </p>
                        <p className="mt-1 text-center text-[10px] text-white/70">Agende ou entre na fila</p>
                        <div className="mt-4 space-y-2">
                          <div
                            className="rounded-xl px-3 py-2.5 text-center text-xs font-bold text-slate-900"
                            style={{ backgroundColor: ACCENT }}
                          >
                            Agendar horário
                          </div>
                          {queueFeatureEnabled || effectiveMode === 'QUEUE' ? (
                            <div className="rounded-xl border border-white/30 px-3 py-2.5 text-center text-xs font-bold text-white">
                              Entrar na fila
                            </div>
                          ) : null}
                        </div>
                        <div className="mt-4 flex justify-center gap-3">
                          {[MessageCircle, MapPin, Share2].map((Icon, i) => (
                            <span
                              key={i}
                              className="grid size-9 place-items-center rounded-full bg-white/10 text-white"
                            >
                              <Icon className="size-3.5" />
                            </span>
                          ))}
                        </div>
                        <div className="mt-4 rounded-xl bg-white/95 p-3 text-slate-900">
                          <p className="text-[10px] font-bold uppercase tracking-wide text-slate-500">Serviços</p>
                          <div className="mt-2 flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold">Corte masculino</span>
                            <span className="text-xs font-bold" style={{ color: ACCENT }}>
                              R$ 45
                            </span>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                  <a
                    href={publicLink}
                    target="_blank"
                    rel="noreferrer"
                    className="mt-4 inline-flex w-full items-center justify-center gap-1.5 text-sm font-bold"
                    style={{ color: ACCENT }}
                  >
                    Abrir link público
                  </a>
                </aside>
              </div>

              <div
                id="meu-link-dicas"
                className="mt-5 flex gap-3 rounded-2xl border px-4 py-3"
                style={{
                  borderColor: `color-mix(in srgb, ${ACCENT} 35%, transparent)`,
                  backgroundColor: `color-mix(in srgb, ${ACCENT} 12%, transparent)`,
                }}
              >
                <Lightbulb className="mt-0.5 size-4 shrink-0" style={{ color: ACCENT }} />
                <div className={`text-xs leading-relaxed ${lightMode ? 'text-slate-700' : 'text-slate-200'}`}>
                  <p className="font-bold">Dicas de uso</p>
                  <ul className="mt-1 list-disc space-y-0.5 pl-4">
                    <li>Divulgue o link no Instagram, WhatsApp e Google.</li>
                    <li>Mantenha serviços e horários atualizados.</li>
                    <li>Use o QR Code no balcão e no cartão de visita.</li>
                  </ul>
                </div>
              </div>
            </>
          ) : view === 'qr' ? (
            <>
              <p className={`text-xs ${mutedText}`}>QR Code</p>
              <h2 className={`mb-5 text-3xl font-bold tracking-tight ${titleText}`}>Meu link</h2>
            <div
              className={`rounded-2xl border p-5 text-center ${
                lightMode ? 'border-slate-200 bg-white' : 'border-slate-700 bg-[#142035]'
              }`}
            >
              <div className="mx-auto w-fit rounded-xl bg-white p-3">
                {qrDataUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={qrDataUrl} alt="QR Code do link de agendamento" className="size-56" />
                ) : (
                  <div className="grid size-56 place-items-center text-xs text-slate-400">Gerando…</div>
                )}
              </div>
              <p className={`mt-3 break-all text-xs ${mutedText}`}>{publicLink}</p>
              <button
                type="button"
                onClick={downloadQr}
                disabled={!qrDataUrl}
                className="mt-4 inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-[var(--brand,#d5a85c)] px-4 text-sm font-bold text-white disabled:opacity-50"
              >
                <Download className="size-4" /> Baixar PNG
              </button>
            </div>
            </>
          ) : (
            <>
              <p className={`text-xs ${mutedText}`}>Configurar</p>
              <h2 className={`mb-3 text-3xl font-bold tracking-tight ${titleText}`}>Meu link</h2>
              <p className={`mb-4 text-center text-sm ${mutedText}`}>
                Ajuste os campos abaixo para configurar parâmetros de seu link.
              </p>

              <div className="space-y-4">
                <Toggle
                  lightMode={lightMode}
                  checked={form.bookingLinkEnabled}
                  onChange={(v) => setForm((f) => ({ ...f, bookingLinkEnabled: v }))}
                  title="Receber agendamentos pelo link"
                  description="Desativando essa função você estará desligando seu link de agendamento."
                />

                <div>
                  <span className={groupLabel}>Link personalizado</span>
                  <div
                    className={`overflow-hidden rounded-xl border ${
                      lightMode ? 'border-slate-200' : 'border-slate-600'
                    }`}
                  >
                    <p
                      className={`break-all px-3 py-2 text-[11px] leading-relaxed sm:text-xs ${
                        lightMode ? 'bg-slate-100 text-slate-500' : 'bg-[#0f1a2c] text-slate-400'
                      }`}
                    >
                      {linkPrefix}
                    </p>
                    <input
                      value={form.slug}
                      onChange={(e) =>
                        setForm((f) => ({
                          ...f,
                          slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ''),
                        }))
                      }
                      placeholder="seu-link-de-agendamento"
                      className={`${inputClass(lightMode)} rounded-none border-0 border-t ${
                        lightMode ? 'border-slate-200' : 'border-slate-600'
                      } focus:ring-0`}
                      aria-label="Slug do link de agendamento"
                    />
                  </div>
                  <p className={`mt-1.5 break-all text-xs ${mutedText}`}>
                    Resultado: {linkPrefix}
                    <span className={lightMode ? 'text-slate-800' : 'text-slate-200'}>{form.slug || '…'}</span>
                  </p>
                  <p className={`mt-1 text-xs ${mutedText}`}>
                    {usesCustomDomain
                      ? 'Você usa domínio próprio: o link compartilhado é a raiz do seu domínio, o nome abaixo vale para os links internos.'
                      : 'Escolha um nome único para o seu link e torne sua página mais profissional.'}
                  </p>
                </div>

                <div>
                  <span className={groupLabel}>Período máximo para agendar</span>
                  <select
                    value={form.bookingMaxDaysAhead}
                    onChange={(e) => setForm((f) => ({ ...f, bookingMaxDaysAhead: Number(e.target.value) }))}
                    className={selectClass}
                  >
                    {MAX_DAYS_OPTIONS.map((days) => (
                      <option key={days} value={days}>
                        Até {days} dias corridos no futuro
                      </option>
                    ))}
                  </select>
                  <p className={`mt-1.5 text-xs ${mutedText}`}>
                    O tempo máximo futuro em que a agenda fica disponível para o cliente agendar um horário.
                  </p>
                </div>

                <div>
                  <span className={groupLabel}>Antecedência mínima para agendar</span>
                  <select
                    value={form.bookingMinAdvanceMinutes}
                    onChange={(e) => setForm((f) => ({ ...f, bookingMinAdvanceMinutes: Number(e.target.value) }))}
                    className={selectClass}
                  >
                    {ADVANCE_OPTIONS.map((minutes) => (
                      <option key={minutes} value={minutes}>
                        {advanceLabel(minutes, 'Não exigir antecedência')}
                      </option>
                    ))}
                  </select>
                  <p className={`mt-1.5 text-xs leading-relaxed ${mutedText}`}>
                    <strong className={lightMode ? 'text-slate-700' : 'text-slate-300'}>
                      Evite agendamento em cima da hora:
                    </strong>{' '}
                    configure um tempo mínimo para agendar, ou seja, o tempo mínimo necessário entre seu cliente
                    agendar e o início do atendimento.
                  </p>
                </div>

                <div>
                  <span className={groupLabel}>Intervalo entre opções de horário</span>
                  <select
                    value={form.bookingSlotIntervalMinutes}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, bookingSlotIntervalMinutes: Number(e.target.value) }))
                    }
                    className={selectClass}
                  >
                    {[5, 10, 15, 20, 25, 30, 60].map((minutes) => (
                      <option key={minutes} value={minutes}>
                        {minutes} minutos
                      </option>
                    ))}
                  </select>
                  <p className={`mt-1.5 text-xs leading-relaxed ${mutedText}`}>
                    Define os horários de início exibidos ao cliente. A disponibilidade considera a duração
                    completa do atendimento.
                  </p>
                </div>

                <div>
                  <span className={groupLabel}>Cor da página de agendamento</span>
                  <div className="flex items-center gap-3">
                    <input
                      type="color"
                      aria-label="Cor da página de agendamento"
                      value={form.bookingPrimaryColor || '#d5a85c'}
                      onChange={(e) => setForm((f) => ({ ...f, bookingPrimaryColor: e.target.value }))}
                      className="h-14 w-full cursor-pointer rounded-2xl border-0 bg-transparent p-0"
                    />
                  </div>
                  <p className={`mt-1.5 text-xs leading-relaxed ${mutedText}`}>
                    Vale só para a página que o cliente abre pelo link. O painel e o resto do sistema continuam com a
                    cor da marca, que fica em Salão → Design.
                  </p>
                  {salon?.bookingPrimaryColor ? (
                    <button
                      type="button"
                      onClick={() =>
                        setForm((f) => ({ ...f, bookingPrimaryColor: salon?.tenant?.primaryColor || '#d5a85c' }))
                      }
                      className="mt-2 text-xs font-bold text-[var(--brand,#d5a85c)] underline"
                    >
                      Usar a cor da marca
                    </button>
                  ) : null}
                </div>

                <Toggle
                  lightMode={lightMode}
                  checked={form.bookingAllowClientCancel}
                  onChange={(v) => setForm((f) => ({ ...f, bookingAllowClientCancel: v }))}
                  title="Cancelar agendamento pelo app"
                  description="Seus clientes poderão cancelar os agendamentos ainda em aberto em nome deles?"
                />

                <div>
                  <span className={groupLabel}>Antecedência para cancelamento</span>
                  <select
                    value={form.bookingCancelMinMinutes}
                    onChange={(e) => setForm((f) => ({ ...f, bookingCancelMinMinutes: Number(e.target.value) }))}
                    disabled={!form.bookingAllowClientCancel}
                    className={`${selectClass} disabled:opacity-50`}
                  >
                    {ADVANCE_OPTIONS.map((minutes) => (
                      <option key={minutes} value={minutes}>
                        {advanceLabel(minutes, 'Até o início do agendamento')}
                      </option>
                    ))}
                  </select>
                  <p className={`mt-1.5 text-xs leading-relaxed ${mutedText}`}>
                    <strong className={lightMode ? 'text-slate-700' : 'text-slate-300'}>
                      Evite cancelamentos em cima da hora:
                    </strong>{' '}
                    o tempo mínimo de antecedência para o cliente cancelar um agendamento.
                  </p>
                </div>

                <Toggle
                  lightMode={lightMode}
                  checked={form.bookingAllowClientReschedule}
                  onChange={(v) => setForm((f) => ({ ...f, bookingAllowClientReschedule: v }))}
                  title="Remarcar horário pelo app"
                  description="Seus clientes poderão trocar o corte por outro horário vago do mesmo dia (e recebem aviso no WhatsApp)?"
                />

                <Toggle
                  lightMode={lightMode}
                  checked={form.bookingSuccessGif}
                  onChange={(v) => setForm((f) => ({ ...f, bookingSuccessGif: v }))}
                  title="Comemoração no final do agendamento"
                  description="Seus clientes verão uma animação de comemoração após a confirmação do agendamento?"
                />

                <Toggle
                  lightMode={lightMode}
                  checked={form.allowOnlineDeposit50}
                  onChange={(v) =>
                    setForm((f) => ({
                      ...f,
                      allowOnlineDeposit50: v,
                      requireOnlineDeposit: v ? f.requireOnlineDeposit : false,
                    }))
                  }
                  title="Permitir entrada de 50% no agendamento online"
                  description="O cliente pode escolher pagar 50% agora (Pix/cartão) e o restante no salão."
                />

                <Toggle
                  lightMode={lightMode}
                  checked={form.requireOnlineDeposit}
                  disabled={!form.allowOnlineDeposit50}
                  onChange={(v) =>
                    setForm((f) => ({
                      ...f,
                      requireOnlineDeposit: v,
                      allowOnlineDeposit50: v ? true : f.allowOnlineDeposit50,
                    }))
                  }
                  title="Exigir depósito online"
                  description="O cliente não pode escolher “pagar na loja”; só Pix ou cartão (entrada 50% ou valor total)."
                />

                <div>
                  <div className="mb-2 flex items-center justify-between">
                    <span className={`${groupLabel} mb-0`}>Texto adicional</span>
                    <span className={`text-[10px] font-semibold ${mutedText}`}>
                      {form.bookingExtraText.length}/{EXTRA_TEXT_LIMIT}
                    </span>
                  </div>
                  <textarea
                    rows={3}
                    maxLength={EXTRA_TEXT_LIMIT}
                    value={form.bookingExtraText}
                    onChange={(e) => setForm((f) => ({ ...f, bookingExtraText: e.target.value }))}
                    placeholder="Ex.: Chegue 5 minutos antes do seu horário."
                    className={`${inputClass(lightMode)} h-auto py-3`}
                  />
                  <p className={`mt-1.5 text-xs ${mutedText}`}>
                    Mensagem exibida para o cliente na página de agendamento.
                  </p>
                </div>

                <div>
                  <div className="mb-2 flex items-center justify-between">
                    <span className={`${groupLabel} mb-0`}>Texto do compartilhamento</span>
                    <span className={`text-[10px] font-semibold ${mutedText}`}>
                      {form.bookingShareMessage.length}/{SHARE_TEXT_LIMIT}
                    </span>
                  </div>
                  <textarea
                    rows={7}
                    maxLength={SHARE_TEXT_LIMIT}
                    value={form.bookingShareMessage}
                    onChange={(e) => setForm((f) => ({ ...f, bookingShareMessage: e.target.value }))}
                    placeholder={DEFAULT_SHARE_TEMPLATE}
                    className={`${inputClass(lightMode)} h-auto py-3 leading-relaxed`}
                  />
                  <p className={`mt-1.5 text-xs leading-relaxed ${mutedText}`}>
                    É a mensagem enviada quando você compartilha o link no WhatsApp ou copia o texto. Use{' '}
                    <strong className={lightMode ? 'text-slate-700' : 'text-slate-300'}>{'{link}'}</strong> no lugar do
                    endereço e{' '}
                    <strong className={lightMode ? 'text-slate-700' : 'text-slate-300'}>
                      {'{estabelecimento}'}
                    </strong>{' '}
                    no lugar do nome da barbearia. Deixe em branco para voltar ao texto padrão.
                  </p>
                  {form.bookingShareMessage.trim() ? (
                    <button
                      type="button"
                      onClick={() => setForm((f) => ({ ...f, bookingShareMessage: '' }))}
                      className="mt-2 text-xs font-bold text-[var(--brand,#d5a85c)] underline"
                    >
                      Restaurar texto padrão
                    </button>
                  ) : null}
                </div>
              </div>
            </>
          )}
        </div>

        {view === 'config' && !loading ? (
          <div
            className={`fixed inset-x-0 bottom-0 border-t p-3 ${
              lightMode ? 'border-slate-200 bg-white/95' : 'border-slate-700 bg-[#0b1224]/95'
            } backdrop-blur`}
          >
            <div className="mx-auto max-w-lg">
              <button
                type="button"
                onClick={handleSave}
                disabled={saving}
                className="h-12 w-full rounded-xl bg-[var(--brand,#d5a85c)] text-sm font-bold uppercase tracking-wide text-white disabled:opacity-60"
              >
                {saving ? 'Salvando…' : 'Salvar'}
              </button>
            </div>
          </div>
        ) : null}
      </div>

      {moreOpen ? (
        <div className="fixed inset-0 z-[90] flex items-end justify-center sm:items-center">
          <button
            type="button"
            aria-label="Fechar"
            className="absolute inset-0 bg-slate-950/60 backdrop-blur-sm"
            onClick={() => setMoreOpen(false)}
          />
          <div
            className={`relative z-[91] w-full rounded-t-2xl border p-5 shadow-2xl sm:max-w-md sm:rounded-2xl ${
              lightMode ? 'border-slate-200 bg-white' : 'border-slate-700 bg-[#1d2a3e]'
            }`}
          >
            <div className="mb-4 flex items-start justify-between">
              <div>
                <h3 className="text-lg font-bold">Compartilhar em</h3>
                <p className={`mt-0.5 text-xs ${mutedText}`}>O texto vai junto com o link.</p>
              </div>
              <button
                type="button"
                aria-label="Fechar"
                onClick={() => setMoreOpen(false)}
                className={`grid size-8 place-items-center rounded-lg ${mutedText}`}
              >
                <X className="size-4" />
              </button>
            </div>

            <div className="space-y-2">
              {[
                ...(typeof navigator !== 'undefined' && typeof navigator.share === 'function'
                  ? [
                      {
                        key: 'device',
                        label: 'Abrir menu do aparelho',
                        hint: 'Usa os apps instalados no celular',
                        icon: <Share2 className="size-4" />,
                        onClick: shareFromDevice,
                      },
                    ]
                  : []),
                {
                  key: 'telegram',
                  label: 'Telegram',
                  hint: 'Abre o Telegram Web ou o app',
                  icon: <Send className="size-4" />,
                  onClick: () => {
                    openShareTarget(
                      `https://t.me/share/url?url=${encodeURIComponent(publicLink)}&text=${encodeURIComponent(shareMessage)}`
                    )
                    setMoreOpen(false)
                  },
                },
                {
                  key: 'sms',
                  label: 'SMS',
                  hint: 'Abre o aplicativo de mensagens',
                  icon: <MessageSquare className="size-4" />,
                  onClick: () => {
                    window.location.href = `sms:?&body=${encodeURIComponent(shareMessage)}`
                    setMoreOpen(false)
                  },
                },
                {
                  key: 'email',
                  label: 'E-mail',
                  hint: 'Abre o programa de e-mail',
                  icon: <Mail className="size-4" />,
                  onClick: () => {
                    const subject = encodeURIComponent(`Agende seu horário na ${salon?.name || 'nossa barbearia'}`)
                    window.location.href = `mailto:?subject=${subject}&body=${encodeURIComponent(shareMessage)}`
                    setMoreOpen(false)
                  },
                },
                {
                  key: 'copy-text',
                  label: 'Copiar texto com o link',
                  hint: 'Cole onde quiser',
                  icon: <Copy className="size-4" />,
                  onClick: () => {
                    void copy(shareMessage, 'text')
                    setMoreOpen(false)
                  },
                },
                {
                  key: 'copy-link',
                  label: 'Copiar só o link',
                  hint: publicLink,
                  icon: <Copy className="size-4" />,
                  onClick: () => {
                    void copy(publicLink, 'link')
                    setMoreOpen(false)
                  },
                },
              ].map((option) => (
                <button
                  key={option.key}
                  type="button"
                  onClick={option.onClick}
                  className={`flex w-full items-center gap-3 rounded-xl border px-3 py-3 text-left transition ${
                    lightMode ? 'border-slate-200 hover:bg-slate-50' : 'border-slate-700 hover:bg-slate-800'
                  }`}
                >
                  <span
                    className={`grid size-9 shrink-0 place-items-center rounded-lg ${
                      lightMode ? 'bg-slate-100 text-slate-700' : 'bg-[#0f1a2c] text-slate-200'
                    }`}
                  >
                    {option.icon}
                  </span>
                  <span className="min-w-0">
                    <span className="block text-sm font-semibold">{option.label}</span>
                    <span className={`block truncate text-[11px] ${mutedText}`}>{option.hint}</span>
                  </span>
                </button>
              ))}
            </div>
          </div>
        </div>
      ) : null}

      {toast ? (
        <p className="pointer-events-none fixed inset-x-0 bottom-24 z-[95] mx-auto w-fit rounded-full bg-slate-900 px-4 py-2 text-xs font-semibold text-white shadow-xl">
          {toast}
        </p>
      ) : null}
    </div>
  )
}
