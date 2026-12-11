'use client'

import { FormEvent, ReactNode, useEffect, useMemo, useState } from 'react'
import {
  Check,
  Copy,
  ExternalLink,
  LayoutTemplate,
  Link2,
  Megaphone,
  MessageCircle,
  PencilLine,
  QrCode,
  RefreshCw,
  Send,
  Smartphone,
  Users,
  Wifi,
  WifiOff,
} from 'lucide-react'
import {
  AdminButton,
  AdminError,
  AdminLoading,
  inputClass,
  labelClass,
  sectionClass,
} from '../ui/AdminUi'
import { useConfirm } from '../ui/useConfirm'
import type { AdminTabProps, SalonSettings } from '@/lib/admin/types'
import {
  broadcastSalonWhatsApp,
  connectEvolutionWhatsApp,
  disconnectEvolutionWhatsApp,
  fetchClientGroups,
  fetchEvolutionWhatsAppStatus,
  fetchSalon,
  sendSalonWhatsAppManual,
  testSalonWhatsApp,
  updateSalon,
  type ClientGroup,
  type EvolutionWhatsAppStatus,
} from '@/lib/admin/api'
import { resolveQueuePublicUrl } from '@/lib/admin/platform-urls'

const DEFAULT_TEMPLATE =
  'Olá {cliente}, seu horário no {estabelecimento} está chegando! Dia {data} às {tempo}. Te esperamos!'

const LEGACY_QUEUE_TEMPLATE_HINT = /fila|posi[cç][aã]o|previs[aã]o para as/i

// Mesmo texto padrão do backend (DEFAULT_BOOKING_WHATSAPP_TEMPLATE)
const DEFAULT_BOOKING_TEMPLATE =
  'Olá {cliente}! Seu agendamento na {estabelecimento} foi confirmado: {servico} com {barbeiro} no dia {data} às {horario}. Te esperamos!'

// Mesmos textos padrão do backend (whatsapp-gateway.service.ts)
const DEFAULT_CANCEL_SALON_TEMPLATE =
  'Agendamento cancelado pelo estabelecimento!!\n\n' +
  'Olá {cliente}, tudo bem?\n' +
  'Seu horário {data} às {horario} foi cancelado!!\n\n' +
  'Em caso de dúvidas, responda essa mensagem!'

const DEFAULT_CANCEL_CLIENT_TEMPLATE =
  'Olá {cliente}, tudo bem?\n\n' +
  'Você cancelou seu agendamento do dia {data} às {horario}. Gostaria de remarcar um horário?\n' +
  '{link}\n\n' +
  'Estamos esperando você!'

const DEFAULT_RESCHEDULE_TEMPLATE =
  'Olá {cliente}, tudo bem?\n\n' +
  'Seu horário na {estabelecimento} mudou: {servico} com {barbeiro} agora é dia {data} às {horario} ' +
  '(antes era {data_anterior} às {horario_anterior}).\n\n' +
  'Te esperamos!'

const DEFAULT_PIX_CHARGE_TEMPLATE =
  'Olá {cliente}! Para adiantar o pagamento do seu {servico} na {estabelecimento}, faça um PIX de R$ {valor}.\n\n' +
  'Chave PIX (e-mail): {chave_pix}\n\n' +
  'PIX copia e cola:\n{copia_e_cola}'

const DEFAULT_PAYMENT_CONFIRMED_TEMPLATE =
  '{cliente} seu pagamento foi concluído ✅ te esperamos {data} {servico} {horario}.'

const DEFAULT_WINBACK_TEMPLATE =
  'Opa {cliente}, faz {dias} dias que você não vem na {estabelecimento}. Venha marcar um horário: {link}'

const DEFAULT_QUEUE_POSITION_TEMPLATE =
  'Olá, {cliente}! Sua posição foi atualizada: agora você é o {posicao}º na fila de espera de {barbeiro}. Acompanhe: {linkFila}'

const DEFAULT_QUEUE_NEXT_TEMPLATE =
  'Olá, {cliente}! Você avançou e agora é o próximo na fila de {barbeiro}, no {estabelecimento}. Aguarde sua chamada para a cadeira. Acompanhe: {linkFila}'

const DEFAULT_QUEUE_CALLED_TEMPLATE =
  'Olá, {cliente}! Chegou a sua vez com {barbeiro}, no {estabelecimento}. Apresente-se para o atendimento.'

const PIX_PREVIEW_KEY = 'exemplo@email.com'
const PIX_PREVIEW_COPY = '00020126...EXEMPLO'
const PIX_PREVIEW_AMOUNT = '25,00'

const SYSTEM_TEMPLATE_OPTIONS = [
  { id: 'system-reminder', label: 'Lembrete da agenda (automático)' },
  { id: 'system-booking', label: 'Confirmação de agendamento (automático)' },
  { id: 'system-cancel-salon', label: 'Cancelamento pelo estabelecimento (automático)' },
  { id: 'system-cancel-client', label: 'Cancelamento pelo cliente (automático)' },
  { id: 'system-reschedule', label: 'Remarcação de horário (automático)' },
  { id: 'system-winback', label: 'Recuperação de cliente (automático)' },
  { id: 'system-queue-next', label: 'Fila: você é o próximo (automático)' },
  { id: 'system-queue-position', label: 'Fila: posição atualizada (automático)' },
  { id: 'system-queue-called', label: 'Fila: cliente chamado (automático)' },
] as const

const QUEUE_TOKENS = [
  ['{cliente}', 'Nome'],
  ['{barbeiro}', 'Barbeiro'],
  ['{profissional}', 'Profissional'],
  ['{estabelecimento}', 'Salão'],
  ['{posicao}', 'Posição'],
  ['{linkFila}', 'Link da fila'],
  ['{link}', 'Link'],
] as const

function readQueueAutomation(data: SalonSettings) {
  return {
    positionOn: data.autoMsgQueuePositionEnabled === true,
    nextOn: data.autoMsgQueueNextEnabled === true,
    calledOn: data.autoMsgQueueCalledEnabled === true,
    positionTemplate: data.whatsappQueuePositionTemplate?.trim() || DEFAULT_QUEUE_POSITION_TEMPLATE,
    nextTemplate: data.whatsappQueueNextTemplate?.trim() || DEFAULT_QUEUE_NEXT_TEMPLATE,
    calledTemplate: data.whatsappQueueCalledTemplate?.trim() || DEFAULT_QUEUE_CALLED_TEMPLATE,
  }
}

/** Texto padrão enviado de novo e null no servidor contam como o mesmo valor. */
function queueTemplateIgnored(sent: string, stored: string | null | undefined, fallback: string) {
  const sentValue = sent.trim() || null
  const storedValue = stored?.trim() || null
  if (storedValue === sentValue) return false
  return !(storedValue === null && sentValue === fallback)
}

function parseWinbackDays(value: string) {
  const parsed = Math.round(Number(value))
  if (!Number.isFinite(parsed)) return 30
  return Math.min(365, Math.max(1, parsed))
}

function isSystemTemplate(id: string) {
  return SYSTEM_TEMPLATE_OPTIONS.some((option) => option.id === id)
}

function formatBookingPreview(template: string, estabelecimento: string, link = '', dias = '4') {
  const filaLink = link || 'https://app.suabarbearia.com/fila'
  return template
    .replace(/{cliente}|{nome_cliente}/g, 'João')
    .replace(/{barbeiro}|{profissional}/g, 'Joel')
    .replace(/{servico}/g, 'Corte + barba')
    .replace(/{data_anterior}|{data_antiga}/g, '19/09/2026')
    .replace(/{horario_anterior}|{hora_anterior}/g, '22:00')
    .replace(/{data}|{data_agendamento}/g, '19/09/2026')
    .replace(/{horario}|{hora_agendamento}|{tempo}/g, '19:30')
    .replace(/{dias}/g, dias)
    .replace(/{valor}/g, PIX_PREVIEW_AMOUNT)
    .replace(/{chave_pix}/g, PIX_PREVIEW_KEY)
    .replace(/{copia_e_cola}/g, PIX_PREVIEW_COPY)
    .replace(/{estabelecimento}/g, estabelecimento)
    .replace(/{posicao}/g, '2')
    .replace(/{linkFila}/g, filaLink)
    .replace(/{link}|{link_agendamento}/g, link || filaLink)
}

const APPOINTMENT_TOKENS = [
  ['{cliente}', 'Nome'],
  ['{barbeiro}', 'Barbeiro'],
  ['{servico}', 'Serviço'],
  ['{data}', 'Data'],
  ['{horario}', 'Horário'],
  ['{estabelecimento}', 'Salão'],
] as const

function AutoMsgSwitch({
  checked,
  onChange,
  label,
  lightMode,
}: {
  checked: boolean
  onChange: (next: boolean) => void
  label: string
  lightMode: boolean
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className="inline-flex shrink-0 items-center gap-2"
    >
      <span
        className={`text-[10px] font-bold uppercase tracking-wide ${
          checked ? 'text-emerald-400' : lightMode ? 'text-slate-400' : 'text-slate-500'
        }`}
      >
        {checked ? 'Ligada' : 'Desligada'}
      </span>
      <span
        className={`relative inline-flex h-6 w-11 items-center rounded-full p-0.5 transition-colors ${
          checked ? 'bg-emerald-500' : lightMode ? 'bg-slate-300' : 'bg-slate-600'
        }`}
      >
        <span
          className={`size-5 rounded-full bg-white shadow transition-transform duration-200 ${
            checked ? 'translate-x-5' : 'translate-x-0'
          }`}
        />
      </span>
    </button>
  )
}
function AutoTemplateField({
  label,
  hint,
  value,
  onChange,
  defaultValue,
  tokens,
  previewName,
  previewLink,
  previewDays,
  lightMode,
  enabled,
  onEnabledChange,
}: {
  label: string
  hint: ReactNode
  value: string
  onChange: (next: string) => void
  defaultValue: string
  tokens: ReadonlyArray<readonly [string, string]>
  previewName: string
  previewLink?: string
  previewDays?: string
  lightMode: boolean
  enabled: boolean
  onEnabledChange: (next: boolean) => void
}) {
  return (
    <div className="sm:col-span-2">
      <div className="mb-1 flex items-center justify-between gap-3">
        <label className={labelClass(lightMode)}>{label}</label>
        <AutoMsgSwitch checked={enabled} onChange={onEnabledChange} label={label} lightMode={lightMode} />
      </div>
      <p className={`mb-2 text-xs leading-relaxed ${lightMode ? 'text-slate-500' : 'text-slate-400'}`}>{hint}</p>
      <textarea
        value={value}
        onChange={(e) => onChange(e.target.value)}
        rows={5}
        maxLength={1000}
        className={`${inputClass(lightMode)} h-auto py-3`}
        placeholder={defaultValue}
      />
      <div className="mt-2 flex flex-wrap gap-1.5">
        {tokens.map(([token, tokenLabel]) => (
          <button
            key={token}
            type="button"
            onClick={() => onChange(value.includes(token) ? value : `${value.trim()} ${token}`.trim())}
            className={`rounded-lg border px-2 py-0.5 text-[10px] font-semibold ${
              lightMode
                ? 'border-slate-200 text-slate-600 hover:bg-slate-50'
                : 'border-slate-600 text-slate-300 hover:bg-slate-800'
            }`}
          >
            {tokenLabel} {token}
          </button>
        ))}
        <button
          type="button"
          onClick={() => onChange(defaultValue)}
          className={`rounded-lg border px-2 py-0.5 text-[10px] font-semibold ${
            lightMode
              ? 'border-emerald-200 text-emerald-700 hover:bg-emerald-50'
              : 'border-emerald-800 text-emerald-300 hover:bg-emerald-950/40'
          }`}
        >
          Restaurar texto padrão
        </button>
      </div>
      <p className={`mt-2 whitespace-pre-line text-[11px] ${lightMode ? 'text-slate-500' : 'text-slate-400'}`}>
        Prévia: {formatBookingPreview(value || defaultValue, previewName, previewLink, previewDays)}
      </p>
    </div>
  )
}

type SendMode = 'one' | 'group' | 'all'
type ComposeMode = 'template' | 'scratch'
type SavedTemplate = { id: string; name: string; body: string; updatedAt: string }

const TEMPLATES_KEY = (salonId: string) => `mcj_crm_templates_${salonId}`

function loadSavedTemplates(salonId: string): SavedTemplate[] {
  try {
    const raw = localStorage.getItem(TEMPLATES_KEY(salonId))
    if (!raw) return []
    const parsed = JSON.parse(raw) as SavedTemplate[]
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

function persistSavedTemplates(salonId: string, list: SavedTemplate[]) {
  localStorage.setItem(TEMPLATES_KEY(salonId), JSON.stringify(list))
}

function onlyDigits(value: string) {
  return value.replace(/\D/g, '')
}

function formatPreview(
  template: string,
  cliente: string,
  tempo: string,
  estabelecimento: string,
  data: string,
  posicao: string | number = 1
) {
  return template
    .replace(/{cliente}/g, cliente)
    .replace(/{posicao}/g, String(posicao))
    .replace(/{tempo}/g, tempo)
    .replace(/{data}/g, data)
    .replace(/{estabelecimento}/g, estabelecimento)
}

function modeChipClass(lightMode: boolean, active: boolean) {
  if (active) {
    return lightMode
      ? 'border-emerald-600 bg-emerald-50 text-emerald-800'
      : 'border-emerald-500/70 bg-emerald-950/40 text-emerald-300'
  }
  return lightMode
    ? 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
    : 'border-slate-600 bg-[#142035] text-slate-300 hover:bg-slate-800'
}

function EvolutionStatusBadge({
  status,
  lightMode,
}: {
  status: EvolutionWhatsAppStatus | null
  lightMode: boolean
}) {
  if (!status) {
    return (
      <span
        className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium ${
          lightMode ? 'border-slate-200 text-slate-500' : 'border-slate-600 text-slate-400'
        }`}
      >
        …
      </span>
    )
  }
  if (!status.configured) {
    return (
      <span
        className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium ${
          lightMode
            ? 'border-amber-200 bg-amber-50 text-amber-800'
            : 'border-amber-900/40 bg-amber-950/30 text-amber-200'
        }`}
      >
        <WifiOff className="size-3.5" /> Servidor sem Evolution
      </span>
    )
  }
  if (status.connected) {
    return (
      <span className="inline-flex flex-col items-end gap-0.5">
        <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-1 text-xs font-medium text-emerald-400">
          <Wifi className="size-3.5" /> Instance conectada
        </span>
        {status.connectedPhone ? (
          <span className={`text-[10px] ${lightMode ? 'text-slate-500' : 'text-slate-400'}`}>
            Sessão: {status.connectedPhone}
          </span>
        ) : null}
      </span>
    )
  }
  if (status.state === 'connecting') {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-500/40 bg-amber-500/10 px-2.5 py-1 text-xs font-medium text-amber-400">
        <QrCode className="size-3.5" /> Aguardando QR
      </span>
    )
  }
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium ${
        lightMode ? 'border-slate-200 text-slate-600' : 'border-slate-600 text-slate-300'
      }`}
    >
      <WifiOff className="size-3.5" /> Instance desconectada
    </span>
  )
}

export default function AdminMarketingTab({
  salonId,
  salonSlug,
  lightMode = false,
  crmPanel = 'all',
  hideOuterHeader = false,
}: AdminTabProps & {
  salonSlug?: string
  crmPanel?: 'all' | 'marketing' | 'webhook'
  hideOuterHeader?: boolean
}) {
  const showWebhook = crmPanel === 'all' || crmPanel === 'webhook'
  const showMarketing = crmPanel === 'all' || crmPanel === 'marketing'

  const [composeMode, setComposeMode] = useState<ComposeMode>('template')
  const [savedTemplates, setSavedTemplates] = useState<SavedTemplate[]>([])
  const [selectedTemplateId, setSelectedTemplateId] = useState('system-reminder')
  const [templateDraftName, setTemplateDraftName] = useState('')
  const [managingTemplates, setManagingTemplates] = useState(false)

  const [salon, setSalon] = useState<SalonSettings | null>(null)
  const [groups, setGroups] = useState<ClientGroup[]>([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [sending, setSending] = useState(false)
  const [testing, setTesting] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')

  const [remindEnabled, setRemindEnabled] = useState(false)
  const [remindMinutes, setRemindMinutes] = useState('10')
  const [autoBookingEnabled, setAutoBookingEnabled] = useState(true)
  const [autoPixChargeEnabled, setAutoPixChargeEnabled] = useState(false)
  const [autoPaymentConfirmedEnabled, setAutoPaymentConfirmedEnabled] = useState(true)
  const [autoCancelSalonEnabled, setAutoCancelSalonEnabled] = useState(true)
  const [autoCancelClientEnabled, setAutoCancelClientEnabled] = useState(true)
  const [autoRescheduleEnabled, setAutoRescheduleEnabled] = useState(true)
  const [autoQueuePositionEnabled, setAutoQueuePositionEnabled] = useState(false)
  const [autoQueueNextEnabled, setAutoQueueNextEnabled] = useState(false)
  const [autoQueueCalledEnabled, setAutoQueueCalledEnabled] = useState(false)
  const { confirm, confirmDialog } = useConfirm(lightMode)
  const [template, setTemplate] = useState(DEFAULT_TEMPLATE)
  const [bookingTemplate, setBookingTemplate] = useState(DEFAULT_BOOKING_TEMPLATE)
  const [cancelSalonTemplate, setCancelSalonTemplate] = useState(DEFAULT_CANCEL_SALON_TEMPLATE)
  const [cancelClientTemplate, setCancelClientTemplate] = useState(DEFAULT_CANCEL_CLIENT_TEMPLATE)
  const [rescheduleTemplate, setRescheduleTemplate] = useState(DEFAULT_RESCHEDULE_TEMPLATE)
  const [winbackTemplate, setWinbackTemplate] = useState(DEFAULT_WINBACK_TEMPLATE)
  const [winbackEnabled, setWinbackEnabled] = useState(false)
  const [winbackDays, setWinbackDays] = useState('30')
  const [pixChargeTemplate, setPixChargeTemplate] = useState(DEFAULT_PIX_CHARGE_TEMPLATE)
  const [paymentConfirmedTemplate, setPaymentConfirmedTemplate] = useState(DEFAULT_PAYMENT_CONFIRMED_TEMPLATE)
  const [queuePositionTemplate, setQueuePositionTemplate] = useState(DEFAULT_QUEUE_POSITION_TEMPLATE)
  const [queueNextTemplate, setQueueNextTemplate] = useState(DEFAULT_QUEUE_NEXT_TEMPLATE)
  const [queueCalledTemplate, setQueueCalledTemplate] = useState(DEFAULT_QUEUE_CALLED_TEMPLATE)
  const [gatewayUrl, setGatewayUrl] = useState('')
  const [gatewayToken, setGatewayToken] = useState('')
  const [evolutionInstance, setEvolutionInstance] = useState('')

  const [sendMode, setSendMode] = useState<SendMode>('one')
  const [selectedGroupId, setSelectedGroupId] = useState('')
  const [manualPhone, setManualPhone] = useState('')
  const [manualMessage, setManualMessage] = useState('')
  const [testPhone, setTestPhone] = useState('')

  const [evoStatus, setEvoStatus] = useState<EvolutionWhatsAppStatus | null>(null)
  const [evoQr, setEvoQr] = useState<string | null>(null)
  const [evoPairingCode, setEvoPairingCode] = useState<string | null>(null)
  const [pairingCopied, setPairingCopied] = useState(false)
  const [evoPhone, setEvoPhone] = useState('')
  const [evoBusy, setEvoBusy] = useState(false)
  const [showEvoQr, setShowEvoQr] = useState(false)

  const publicUrl = useMemo(() => {
    const slug = salonSlug || salon?.slug
    if (!slug) return ''
    return resolveQueuePublicUrl(slug, {
      clientDomain: salon?.tenant?.clientDomain,
      customDomain: salon?.tenant?.customDomain,
    })
  }, [salon, salonSlug])

  const queuePlanLimited = ['FREE', 'BASIC'].includes((salon?.tenant?.level || '').toUpperCase())

  const selectedGroup = useMemo(
    () => groups.find((g) => g.id === selectedGroupId) ?? null,
    [groups, selectedGroupId]
  )

  async function loadEvolutionStatus(silent = false) {
    if (!salonId) return
    try {
      const status = await fetchEvolutionWhatsAppStatus(salonId)
      setEvoStatus(status)
      if (status.connected) {
        setEvoQr(null)
        setEvoPairingCode(null)
      }
    } catch (err) {
      if (!silent) {
        setError(err instanceof Error ? err.message : 'Erro ao consultar WhatsApp.')
      }
    }
  }

  async function load() {
    if (!salonId) {
      setLoading(false)
      setError('Salão não identificado.')
      return
    }
    setLoading(true)
    setError('')
    try {
      const [data, groupList] = await Promise.all([
        fetchSalon(salonId),
        fetchClientGroups(salonId).catch(() => [] as ClientGroup[]),
      ])
      setSalon(data)
      const activeGroups = groupList.filter((g) => g.isActive !== false)
      setGroups(activeGroups)
      setRemindEnabled(Boolean(data.queueNotifyClient))
      setRemindMinutes(String(data.appointmentRemindMinutes ?? 10))
      setAutoBookingEnabled(data.autoMsgBookingEnabled !== false)
      setAutoPixChargeEnabled(data.autoMsgPixChargeEnabled === true)
      setAutoPaymentConfirmedEnabled(data.autoMsgPaymentConfirmedEnabled !== false)
      setAutoCancelSalonEnabled(data.autoMsgCancelSalonEnabled !== false)
      setAutoCancelClientEnabled(data.autoMsgCancelClientEnabled !== false)
      setAutoRescheduleEnabled(data.autoMsgRescheduleEnabled !== false)
      const queueAutomation = readQueueAutomation(data)
      setAutoQueuePositionEnabled(queueAutomation.positionOn)
      setAutoQueueNextEnabled(queueAutomation.nextOn)
      setAutoQueueCalledEnabled(queueAutomation.calledOn)
      const loadedTemplate = data.whatsappTemplate || DEFAULT_TEMPLATE
      // Templates antigos de fila → troca pelo texto padrão da agenda
      setTemplate(
        LEGACY_QUEUE_TEMPLATE_HINT.test(loadedTemplate) ? DEFAULT_TEMPLATE : loadedTemplate
      )
      setBookingTemplate(data.whatsappBookingTemplate?.trim() || DEFAULT_BOOKING_TEMPLATE)
      setCancelSalonTemplate(data.whatsappCancelSalonTemplate?.trim() || DEFAULT_CANCEL_SALON_TEMPLATE)
      setCancelClientTemplate(data.whatsappCancelClientTemplate?.trim() || DEFAULT_CANCEL_CLIENT_TEMPLATE)
      setRescheduleTemplate(data.whatsappRescheduleTemplate?.trim() || DEFAULT_RESCHEDULE_TEMPLATE)
      setWinbackTemplate(data.whatsappWinbackTemplate?.trim() || DEFAULT_WINBACK_TEMPLATE)
      setWinbackEnabled(data.whatsappWinbackEnabled === true)
      setWinbackDays(String(data.whatsappWinbackDays ?? 30))
      setPixChargeTemplate(data.whatsappPixChargeTemplate?.trim() || DEFAULT_PIX_CHARGE_TEMPLATE)
      setPaymentConfirmedTemplate(
        data.whatsappPaymentConfirmedTemplate?.trim() || DEFAULT_PAYMENT_CONFIRMED_TEMPLATE,
      )
      setQueuePositionTemplate(queueAutomation.positionTemplate)
      setQueueNextTemplate(queueAutomation.nextTemplate)
      setQueueCalledTemplate(queueAutomation.calledTemplate)
      setGatewayUrl(data.whatsappGatewayUrl || '')
      setGatewayToken(data.whatsappGatewayToken || '')
      setEvolutionInstance(data.whatsappEvolutionInstance || '')
      setEvoPhone((current) => current || data.phone || '')
      setSelectedGroupId((current) => current || activeGroups[0]?.id || '')
      await loadEvolutionStatus(true)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao carregar Marketing.')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    load()
  }, [salonId])

  useEffect(() => {
    if (!salonId) return
    const list = loadSavedTemplates(salonId)
    setSavedTemplates(list)
  }, [salonId])

  useEffect(() => {
    if (!showMarketing || composeMode !== 'template') return
    const systemBodies: Record<string, string> = {
      'system-reminder': template,
      'system-booking': bookingTemplate,
      'system-cancel-salon': cancelSalonTemplate,
      'system-cancel-client': cancelClientTemplate,
      'system-reschedule': rescheduleTemplate,
      'system-winback': winbackTemplate,
      'system-queue-next': queueNextTemplate,
      'system-queue-position': queuePositionTemplate,
      'system-queue-called': queueCalledTemplate,
    }
    const systemBody = systemBodies[selectedTemplateId]
    if (systemBody !== undefined) {
      setManualMessage(systemBody)
      return
    }
    const found = savedTemplates.find((t) => t.id === selectedTemplateId)
    if (found) setManualMessage(found.body)
  }, [
    showMarketing,
    composeMode,
    selectedTemplateId,
    savedTemplates,
    template,
    bookingTemplate,
    cancelSalonTemplate,
    cancelClientTemplate,
    rescheduleTemplate,
    winbackTemplate,
    queueNextTemplate,
    queuePositionTemplate,
    queueCalledTemplate,
  ])

  useEffect(() => {
    if (!salonId || (!evoQr && !evoPairingCode) || evoStatus?.connected) return
    const id = window.setInterval(() => {
      void loadEvolutionStatus(true)
    }, 4000)
    return () => window.clearInterval(id)
  }, [salonId, evoQr, evoPairingCode, evoStatus?.connected])

  function insertLink(url: string, label?: string) {
    const chunk = label ? `${label}: ${url}` : url
    setManualMessage((current) => (current.trim() ? `${current.trim()}\n\n${chunk}` : chunk))
  }

  async function handleConnectWhatsApp() {
    if (!salonId) return
    const digits = onlyDigits(evoPhone)
    if (digits.length < 10) {
      setError('Informe o celular do WhatsApp do salão (com DDD) para gerar o código de pareamento.')
      return
    }
    setEvoBusy(true)
    setError('')
    setSuccess('')
    try {
      await updateSalon(salonId, { phone: digits })
      const result = await connectEvolutionWhatsApp(salonId, digits)
      setEvoStatus(result)
      setEvoQr(result.qrBase64 || null)
      setEvoPairingCode(result.pairingCode || null)
      setPairingCopied(false)
      setShowEvoQr(false)
      if (result.connected) {
        setSuccess('WhatsApp conectado na Evolution.')
      } else if (result.pairingCode) {
        setSuccess('Código gerado. No celular: WhatsApp → Aparelhos conectados → Vincular com número.')
      } else if (result.qrBase64) {
        setSuccess('Abra este admin no computador/tablet para escanear o QR, ou tente de novo com o número.')
        setShowEvoQr(true)
      } else {
        setSuccess(result.label || 'Aguardando conexão…')
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao gerar pareamento da Evolution.')
    } finally {
      setEvoBusy(false)
    }
  }

  async function handleDisconnectWhatsApp() {
    if (!salonId) return
    const ok = await confirm({
      message: 'Desconectar o WhatsApp deste salão na Evolution? Os disparos automáticos param até reconectar.',
      confirmLabel: 'Sim, desconectar',
    })
    if (!ok) return
    setEvoBusy(true)
    setError('')
    setSuccess('')
    try {
      const result = await disconnectEvolutionWhatsApp(salonId)
      setEvoStatus(result)
      setEvoQr(null)
      setEvoPairingCode(null)
      setSuccess('WhatsApp desconectado.')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao desconectar.')
    } finally {
      setEvoBusy(false)
    }
  }

  async function handleSaveConfig(event: FormEvent) {
    event.preventDefault()
    if (!salonId) return
    setSaving(true)
    setError('')
    setSuccess('')
    try {
      const minutes = Number(remindMinutes) || 10
      const phoneDigits = onlyDigits(evoPhone)
      const instanceTrim = evolutionInstance.trim()
      if (instanceTrim && (/https?:\/\//i.test(instanceTrim) || instanceTrim.includes('/'))) {
        setError('Instance Evolution inválida: use só o nome (ex.: mcj_guiito), não a URL do n8n.')
        setSaving(false)
        return
      }
      const updated = await updateSalon(salonId, {
        phone: phoneDigits.length >= 10 ? phoneDigits : evoPhone.trim() || null,
        queueNotifyClient: remindEnabled,
        autoMsgBookingEnabled: autoBookingEnabled,
        autoMsgPixChargeEnabled: autoPixChargeEnabled,
        autoMsgPaymentConfirmedEnabled: autoPaymentConfirmedEnabled,
        autoMsgCancelSalonEnabled: autoCancelSalonEnabled,
        autoMsgCancelClientEnabled: autoCancelClientEnabled,
        autoMsgRescheduleEnabled: autoRescheduleEnabled,
        autoMsgQueuePositionEnabled: autoQueuePositionEnabled,
        autoMsgQueueNextEnabled: autoQueueNextEnabled,
        autoMsgQueueCalledEnabled: autoQueueCalledEnabled,
        appointmentRemindMinutes: minutes,
        whatsappTemplate: template,
        whatsappBookingTemplate: bookingTemplate.trim() || null,
        whatsappCancelSalonTemplate: cancelSalonTemplate.trim() || null,
        whatsappCancelClientTemplate: cancelClientTemplate.trim() || null,
        whatsappRescheduleTemplate: rescheduleTemplate.trim() || null,
        whatsappWinbackTemplate: winbackTemplate.trim() || null,
        whatsappWinbackEnabled: winbackEnabled,
        whatsappWinbackDays: parseWinbackDays(winbackDays),
        whatsappPixChargeTemplate: pixChargeTemplate.trim() || null,
        whatsappPaymentConfirmedTemplate: paymentConfirmedTemplate.trim() || null,
        whatsappQueuePositionTemplate: queuePositionTemplate.trim() || null,
        whatsappQueueNextTemplate: queueNextTemplate.trim() || null,
        whatsappQueueCalledTemplate: queueCalledTemplate.trim() || null,
        whatsappGatewayUrl: gatewayUrl.trim() || null,
        whatsappGatewayToken: gatewayToken.trim() || null,
        whatsappEvolutionInstance: evolutionInstance.trim() || null,
      })
      setSalon(updated)
      setEvoPhone(updated.phone || evoPhone)
      setEvolutionInstance(updated.whatsappEvolutionInstance || '')
      setGatewayUrl(updated.whatsappGatewayUrl || gatewayUrl)
      const queueSaved = readQueueAutomation(updated)
      setAutoQueuePositionEnabled(queueSaved.positionOn)
      setAutoQueueNextEnabled(queueSaved.nextOn)
      setAutoQueueCalledEnabled(queueSaved.calledOn)
      setQueuePositionTemplate(queueSaved.positionTemplate)
      setQueueNextTemplate(queueSaved.nextTemplate)
      setQueueCalledTemplate(queueSaved.calledTemplate)
      const queueIgnored =
        autoQueuePositionEnabled !== queueSaved.positionOn ||
        autoQueueNextEnabled !== queueSaved.nextOn ||
        autoQueueCalledEnabled !== queueSaved.calledOn ||
        queueTemplateIgnored(
          queuePositionTemplate,
          updated.whatsappQueuePositionTemplate,
          DEFAULT_QUEUE_POSITION_TEMPLATE,
        ) ||
        queueTemplateIgnored(queueNextTemplate, updated.whatsappQueueNextTemplate, DEFAULT_QUEUE_NEXT_TEMPLATE) ||
        queueTemplateIgnored(queueCalledTemplate, updated.whatsappQueueCalledTemplate, DEFAULT_QUEUE_CALLED_TEMPLATE)
      const baseSuccess =
        crmPanel === 'webhook'
          ? `Webhook salvo${updated.whatsappEvolutionInstance ? ` (instance: ${updated.whatsappEvolutionInstance})` : ''}.`
          : 'Configurações de Marketing salvas.'
      setSuccess(
        queueIgnored
          ? `${baseSuccess} Os avisos da fila não foram gravados neste salvar (o servidor manteve os valores anteriores). Nos planos Free e Basic isso é esperado.`
          : baseSuccess,
      )
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao salvar.')
    } finally {
      setSaving(false)
    }
  }

  async function saveWinbackSettings() {
    if (!salonId) return
    const days = parseWinbackDays(winbackDays)
    const text =
      (composeMode === 'template' && selectedTemplateId === 'system-winback'
        ? manualMessage.trim()
        : winbackTemplate.trim()) || DEFAULT_WINBACK_TEMPLATE
    setSaving(true)
    setError('')
    setSuccess('')
    try {
      const updated = await updateSalon(salonId, {
        whatsappWinbackEnabled: winbackEnabled,
        whatsappWinbackDays: days,
        whatsappWinbackTemplate: text,
      })
      setSalon(updated)
      setWinbackDays(String(updated.whatsappWinbackDays ?? days))
      setWinbackTemplate(updated.whatsappWinbackTemplate?.trim() || text)
      setWinbackEnabled(updated.whatsappWinbackEnabled === true)
      setSuccess('Recuperação de cliente salva.')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao salvar a recuperação.')
    } finally {
      setSaving(false)
    }
  }

  function saveCurrentAsTemplate() {
    if (!salonId) return
    const name = templateDraftName.trim() || `Template ${savedTemplates.length + 1}`
    const body = manualMessage.trim()
    if (!body) {
      setError('Escreva a mensagem antes de salvar o template.')
      return
    }
    const next: SavedTemplate = {
      id: `tpl_${Date.now()}`,
      name,
      body,
      updatedAt: new Date().toISOString(),
    }
    const list = [next, ...savedTemplates]
    setSavedTemplates(list)
    persistSavedTemplates(salonId, list)
    setSelectedTemplateId(next.id)
    setTemplateDraftName('')
    setComposeMode('template')
    setSuccess(`Template "${name}" salvo.`)
  }

  function deleteSelectedTemplate() {
    if (!salonId || isSystemTemplate(selectedTemplateId)) return
    const list = savedTemplates.filter((t) => t.id !== selectedTemplateId)
    setSavedTemplates(list)
    persistSavedTemplates(salonId, list)
    setSelectedTemplateId('system-reminder')
    setSuccess('Template removido.')
  }

  async function handleManualSend(event: FormEvent) {
    event.preventDefault()
    if (!salonId) return
    if (!manualMessage.trim()) {
      setError('Escreva a mensagem.')
      return
    }
    if (!gatewayUrl.trim()) {
      setError('Salve a URL do webhook n8n antes de disparar.')
      return
    }

    setSending(true)
    setError('')
    setSuccess('')
    try {
      await updateSalon(salonId, {
        whatsappGatewayUrl: gatewayUrl.trim() || null,
        whatsappGatewayToken: gatewayToken.trim() || null,
        whatsappEvolutionInstance: evolutionInstance.trim() || null,
      })

      if (sendMode === 'one') {
        const digits = onlyDigits(manualPhone)
        if (digits.length < 10) {
          setError('Informe um celular válido com DDD.')
          return
        }
        await sendSalonWhatsAppManual(salonId, digits, manualMessage.trim())
        setSuccess('Mensagem enviada ao n8n. Confira o WhatsApp do destinatário.')
        return
      }

      const targetLabel =
        sendMode === 'group'
          ? `o grupo "${selectedGroup?.name || 'selecionado'}" (${selectedGroup?._count?.members ?? '?'} membros)`
          : 'todos os clientes com telefone'

      const ok = await confirm({
        title: 'Enviar disparo?',
        message: (
          <>
            Enviar esta mensagem para <strong>{targetLabel}</strong>?
            <br />
            <span className="text-xs opacity-80">
              Cada cliente recebe um WhatsApp individual via n8n (não é um grupo do WhatsApp).
            </span>
          </>
        ),
        confirmLabel: 'Sim, enviar',
        danger: false,
      })
      if (!ok) return

      const result = await broadcastSalonWhatsApp(salonId, {
        message: manualMessage.trim(),
        target: sendMode === 'all' ? 'all' : 'group',
        groupId: sendMode === 'group' ? selectedGroupId : undefined,
      })
      setSuccess(result.info || `Enviados: ${result.sent}/${result.total}`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao enviar.')
    } finally {
      setSending(false)
    }
  }

  if (loading) return <AdminLoading lightMode={lightMode} text="Carregando CRM..." />

  return (
    <div className={hideOuterHeader ? 'space-y-4 sm:space-y-5' : 'space-y-4 sm:space-y-5'}>
      {!hideOuterHeader ? (
      <div className="flex items-start gap-3">
        <div
          className={`grid size-10 place-items-center rounded-xl ${
            lightMode ? 'bg-emerald-50 text-emerald-700' : 'bg-emerald-950/40 text-emerald-400'
          }`}
        >
          <Megaphone className="size-5" />
        </div>
        <div>
          <h3 className={`text-base font-bold sm:text-lg ${lightMode ? 'text-slate-900' : 'text-white'}`}>
            Marketing · WhatsApp
          </h3>
          <p className={`mt-1 text-xs sm:text-sm ${lightMode ? 'text-slate-500' : 'text-slate-400'}`}>
            Parear número (Evolution), n8n, disparos e lembrete da agenda. O QR da fila do cliente fica na aba
            Fila.
          </p>
        </div>
      </div>
      ) : null}

      {error ? <AdminError message={error} /> : null}
      {success ? (
        <p
          className={`rounded-xl border px-4 py-3 text-sm ${
            lightMode
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
              : 'border-emerald-900/50 bg-emerald-950/30 text-emerald-300'
          }`}
        >
          {success}
        </p>
      ) : null}

      {showWebhook ? (
      <>
      <div className={sectionClass(lightMode)}>
        <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
          <div>
            <h4
              className={`text-sm font-bold uppercase tracking-wide ${
                lightMode ? 'text-slate-700' : 'text-slate-300'
              }`}
            >
              1. Conectar WhatsApp (Evolution)
            </h4>
            <p className={`mt-1 max-w-xl text-xs ${lightMode ? 'text-slate-500' : 'text-slate-400'}`}>
              O badge é da <strong>instance Evolution</strong>, não do número digitado. Para celular: use o{' '}
              <strong>código de pareamento</strong>. O QR da fila do cliente continua na aba Fila.
            </p>
          </div>
          <EvolutionStatusBadge status={evoStatus} lightMode={lightMode} />
        </div>

        {evoStatus?.instanceName ? (
          <p className={`mb-3 text-[11px] ${lightMode ? 'text-slate-400' : 'text-slate-500'}`}>
            Instância: <code className="rounded bg-black/10 px-1 py-0.5">{evoStatus.instanceName}</code>
          </p>
        ) : null}

        {!evoStatus?.configured ? (
          <p
            className={`rounded-xl border px-3 py-3 text-xs ${
              lightMode
                ? 'border-amber-200 bg-amber-50 text-amber-900'
                : 'border-amber-900/40 bg-amber-950/20 text-amber-100'
            }`}
          >
            A Evolution ainda não está ligada neste servidor (faltam <code>EVOLUTION_API_URL</code> e{' '}
            <code>EVOLUTION_API_KEY</code>). Com a VPS no ar (HTTPS <code>evo.…</code> ou API na mesma máquina),
            o botão passa a gerar o código aqui.
          </p>
        ) : null}

        <div className="mb-3 max-w-sm">
          <label className={labelClass(lightMode)}>Número cadastrado (para gerar PIN)</label>
          <input
            type="tel"
            value={evoPhone}
            onChange={(e) => setEvoPhone(e.target.value)}
            placeholder="(71) 98888-0000"
            className={inputClass(lightMode)}
            disabled={evoBusy}
          />
          <p className="mt-1 text-[11px] text-slate-400">
            Campo do formulário para pareamento — não prova sozinho que a sessão está ativa. O badge acima
            reflete a instance.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <AdminButton
            type="button"
            disabled={evoBusy || !salonId || evoStatus?.configured === false}
            onClick={handleConnectWhatsApp}
          >
            {evoBusy ? (
              'Aguarde…'
            ) : evoStatus?.connected ? (
              <>
                <RefreshCw className="size-3.5" /> Reconectar / atualizar
              </>
            ) : (
              <>
                <Smartphone className="size-3.5" /> Gerar código de pareamento
              </>
            )}
          </AdminButton>
          {evoStatus?.connected || evoQr || evoPairingCode ? (
            <AdminButton type="button" variant="ghost" disabled={evoBusy} onClick={handleDisconnectWhatsApp}>
              Desconectar
            </AdminButton>
          ) : null}
          <AdminButton
            type="button"
            variant="ghost"
            disabled={evoBusy || !salonId}
            onClick={() => loadEvolutionStatus(false)}
          >
            Atualizar status
          </AdminButton>
        </div>

        {evoPairingCode ? (
          <div
            className={`mt-4 rounded-xl border p-4 ${
              lightMode ? 'border-emerald-200 bg-emerald-50' : 'border-emerald-900/40 bg-emerald-950/30'
            }`}
          >
            <p className={`text-xs font-semibold ${lightMode ? 'text-emerald-900' : 'text-emerald-200'}`}>
              PIN de 8 caracteres (formato ABCD-EFGH)
            </p>
            <ol className={`mt-2 list-decimal space-y-1 pl-4 text-[11px] ${lightMode ? 'text-emerald-800' : 'text-emerald-100/90'}`}>
              <li>Abra o WhatsApp neste mesmo celular</li>
              <li>Menu → Aparelhos conectados → Conectar um aparelho</li>
              <li>
                Escolha <strong>Vincular com número de telefone</strong>
              </li>
              <li>Digite ou cole o PIN abaixo (só 8 letras/números)</li>
            </ol>

            <p className="mt-4 text-center font-mono text-3xl font-black tracking-[0.2em] text-emerald-400 sm:text-4xl">
              {evoPairingCode}
            </p>

            <button
              type="button"
              onClick={async () => {
                try {
                  // WhatsApp tem 8 caixas — copia sem hífen
                  await navigator.clipboard.writeText(evoPairingCode.replace(/[^A-Za-z0-9]/g, ''))
                  setPairingCopied(true)
                  window.setTimeout(() => setPairingCopied(false), 2200)
                } catch {
                  setError('Não foi possível copiar. Segure o código e escolha Copiar.')
                }
              }}
              className="mt-3 inline-flex items-center gap-2 text-sm font-semibold text-emerald-400 transition hover:text-emerald-300 active:scale-[0.98]"
            >
              {pairingCopied ? <Check className="size-4" /> : <Copy className="size-4" />}
              {pairingCopied ? 'Código copiado!' : 'Copiar código'}
            </button>

            <p className={`mt-2 text-[11px] ${lightMode ? 'text-emerald-700/80' : 'text-slate-400'}`}>
              O status atualiza sozinho após vincular.
            </p>
          </div>
        ) : null}

        {evoQr ? (
          <div className="mt-3">
            <button
              type="button"
              onClick={() => setShowEvoQr((v) => !v)}
              className={`text-xs font-semibold underline-offset-2 hover:underline ${
                lightMode ? 'text-slate-600' : 'text-slate-400'
              }`}
            >
              {showEvoQr ? 'Ocultar QR (PC/tablet)' : 'Tenho computador/tablet — mostrar QR'}
            </button>
            {showEvoQr ? (
              <div
                className={`mt-3 flex flex-col items-center gap-3 rounded-xl border p-4 ${
                  lightMode ? 'border-slate-200 bg-white' : 'border-slate-600 bg-[#0f1a2a]'
                }`}
              >
                <p className={`text-center text-xs ${lightMode ? 'text-slate-600' : 'text-slate-300'}`}>
                  Abra o admin no PC/tablet e escaneie com o WhatsApp do celular (não funciona na mesma tela).
                </p>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={evoQr}
                  alt="QR Code WhatsApp Evolution"
                  className="size-56 rounded-lg bg-white p-2 shadow-sm"
                />
              </div>
            ) : null}
          </div>
        ) : null}
      </div>

      <form onSubmit={handleSaveConfig} className={sectionClass(lightMode)}>
        <h4
          className={`mb-4 text-sm font-bold uppercase tracking-wide ${
            lightMode ? 'text-slate-700' : 'text-slate-300'
          }`}
        >
          2. Conexão n8n
        </h4>
        <div className="grid gap-3 sm:grid-cols-2 sm:gap-4">
          <div className="sm:col-span-2">
            <label className={labelClass(lightMode)}>URL do webhook n8n</label>
            <input
              type="url"
              value={gatewayUrl}
              onChange={(e) => setGatewayUrl(e.target.value)}
              placeholder="https://seu-n8n.app/webhook/styleflow-whatsapp"
              className={inputClass(lightMode)}
            />
          </div>
          <div className="sm:col-span-2">
            <label className={labelClass(lightMode)}>Token do gateway (opcional)</label>
            <input
              type="password"
              value={gatewayToken}
              onChange={(e) => setGatewayToken(e.target.value)}
              placeholder="apikey / Bearer"
              className={inputClass(lightMode)}
            />
          </div>
          <div className="sm:col-span-2">
            <label className={labelClass(lightMode)}>Instance Evolution do salão</label>
            <input
              type="text"
              value={evolutionInstance}
              onChange={(e) => setEvolutionInstance(e.target.value)}
              placeholder="mcj_guiito"
              className={inputClass(lightMode)}
              autoComplete="off"
              spellCheck={false}
            />
            <p className={`mt-1 text-xs ${lightMode ? 'text-slate-500' : 'text-slate-400'}`}>
              Só o <strong>nome da instance</strong> na Evolution (ex.: <code>mcj_guiito</code>) —{' '}
              <strong>não</strong> cole a URL do webhook n8n. É o remetente padrão quando o profissional
              herda o WhatsApp do salão.
            </p>
            {/https?:\/\//i.test(evolutionInstance) || evolutionInstance.includes('/') ? (
              <p className="mt-1 text-xs text-amber-300">
                Isso parece uma URL. Apague e coloque só o nome da instance (sem https://).
              </p>
            ) : null}
          </div>
          <div className="sm:col-span-2">
            <div className="mb-1 flex items-center justify-between gap-3">
              <label className={labelClass(lightMode)}>Texto do lembrete automático (agenda)</label>
              <AutoMsgSwitch
                checked={remindEnabled}
                onChange={setRemindEnabled}
                label="Lembrete automático"
                lightMode={lightMode}
              />
            </div>
            <p className={`mb-2 text-xs leading-relaxed ${lightMode ? 'text-slate-500' : 'text-slate-400'}`}>
              Quando o horário do cliente estiver perto (ex.: corte às <strong>09:00</strong> e aviso com{' '}
              <strong>10 min</strong> → envia ~<strong>08:50</strong>), o sistema monta a mensagem sozinho com
              nome, data e hora do agendamento. Nome e telefone vêm da <strong>Agenda</strong> /{' '}
              <strong>Clientes</strong> — você não digita isso aqui.
            </p>
            <textarea
              value={template}
              onChange={(e) => setTemplate(e.target.value)}
              rows={3}
              className={`${inputClass(lightMode)} h-auto py-3`}
              placeholder={DEFAULT_TEMPLATE}
            />
            <div className="mt-2 flex flex-wrap gap-1.5">
              {(
                [
                  ['{cliente}', 'Nome'],
                  ['{data}', 'Data'],
                  ['{tempo}', 'Horário'],
                  ['{estabelecimento}', 'Salão'],
                ] as const
              ).map(([token, label]) => (
                <button
                  key={token}
                  type="button"
                  onClick={() => setTemplate((t) => (t.includes(token) ? t : `${t.trim()} ${token}`.trim()))}
                  className={`rounded-lg border px-2 py-0.5 text-[10px] font-semibold ${
                    lightMode
                      ? 'border-slate-200 text-slate-600 hover:bg-slate-50'
                      : 'border-slate-600 text-slate-300 hover:bg-slate-800'
                  }`}
                >
                  {label} {token}
                </button>
              ))}
              <button
                type="button"
                onClick={() => setTemplate(DEFAULT_TEMPLATE)}
                className={`rounded-lg border px-2 py-0.5 text-[10px] font-semibold ${
                  lightMode
                    ? 'border-emerald-200 text-emerald-700 hover:bg-emerald-50'
                    : 'border-emerald-800 text-emerald-300 hover:bg-emerald-950/40'
                }`}
              >
                Restaurar texto padrão
              </button>
            </div>
            <p className="mt-1 text-[11px] text-slate-400">
              Variáveis preenchidas no envio: {'{cliente}'}, {'{data}'}, {'{tempo}'}, {'{estabelecimento}'}
            </p>
          </div>

          <div className="sm:col-span-2">
            <div className="mb-1 flex items-center justify-between gap-3">
              <label className={labelClass(lightMode)}>Mensagem de confirmação de agendamento (automática)</label>
              <AutoMsgSwitch
                checked={autoBookingEnabled}
                onChange={setAutoBookingEnabled}
                label="Confirmação de agendamento"
                lightMode={lightMode}
              />
            </div>
            <p className={`mb-2 text-xs leading-relaxed ${lightMode ? 'text-slate-500' : 'text-slate-400'}`}>
              Enviada na hora em que o cliente <strong>marca o corte</strong>. Escreva o texto do seu jeito: o
              sistema troca as variáveis pelo nome do cliente, barbeiro, serviço, data e horário.
            </p>
            <textarea
              value={bookingTemplate}
              onChange={(e) => setBookingTemplate(e.target.value)}
              rows={4}
              maxLength={1000}
              className={`${inputClass(lightMode)} h-auto py-3`}
              placeholder={DEFAULT_BOOKING_TEMPLATE}
            />
            <div className="mt-2 flex flex-wrap gap-1.5">
              {(
                [
                  ['{cliente}', 'Nome'],
                  ['{barbeiro}', 'Barbeiro'],
                  ['{servico}', 'Serviço'],
                  ['{data}', 'Data'],
                  ['{horario}', 'Horário'],
                  ['{estabelecimento}', 'Salão'],
                ] as const
              ).map(([token, label]) => (
                <button
                  key={token}
                  type="button"
                  onClick={() =>
                    setBookingTemplate((t) => (t.includes(token) ? t : `${t.trim()} ${token}`.trim()))
                  }
                  className={`rounded-lg border px-2 py-0.5 text-[10px] font-semibold ${
                    lightMode
                      ? 'border-slate-200 text-slate-600 hover:bg-slate-50'
                      : 'border-slate-600 text-slate-300 hover:bg-slate-800'
                  }`}
                >
                  {label} {token}
                </button>
              ))}
              <button
                type="button"
                onClick={() => setBookingTemplate(DEFAULT_BOOKING_TEMPLATE)}
                className={`rounded-lg border px-2 py-0.5 text-[10px] font-semibold ${
                  lightMode
                    ? 'border-emerald-200 text-emerald-700 hover:bg-emerald-50'
                    : 'border-emerald-800 text-emerald-300 hover:bg-emerald-950/40'
                }`}
              >
                Restaurar texto padrão
              </button>
            </div>
            <p className={`mt-2 text-[11px] ${lightMode ? 'text-slate-500' : 'text-slate-400'}`}>
              Prévia: {formatBookingPreview(bookingTemplate || DEFAULT_BOOKING_TEMPLATE, salon?.name || 'Barbearia')}
            </p>
          </div>

          <AutoTemplateField
            lightMode={lightMode}
            label="Mensagem de cancelamento feito pelo salão (automática)"
            hint={
              <>
                Enviada quando <strong>você ou a equipe</strong> clica em Cancelar na Agenda. O cliente é avisado
                na hora de que o horário dele não vai acontecer.
              </>
            }
            value={cancelSalonTemplate}
            onChange={setCancelSalonTemplate}
            defaultValue={DEFAULT_CANCEL_SALON_TEMPLATE}
            tokens={APPOINTMENT_TOKENS}
            previewName={salon?.name || 'Barbearia'}
            enabled={autoCancelSalonEnabled}
            onEnabledChange={setAutoCancelSalonEnabled}
          />

          <AutoTemplateField
            lightMode={lightMode}
            label="Mensagem de cancelamento feito pelo cliente (automática)"
            hint={
              <>
                Enviada quando <strong>o próprio cliente</strong> desmarca pelo app. Use {'{link}'} para mandar o
                link de agendamento e convidar a remarcar.
              </>
            }
            value={cancelClientTemplate}
            onChange={setCancelClientTemplate}
            defaultValue={DEFAULT_CANCEL_CLIENT_TEMPLATE}
            tokens={[...APPOINTMENT_TOKENS, ['{link}', 'Link de agendar']] as const}
            previewName={salon?.name || 'Barbearia'}
            previewLink={publicUrl || 'https://app.suabarbearia.com'}
            enabled={autoCancelClientEnabled}
            onEnabledChange={setAutoCancelClientEnabled}
          />

          <AutoTemplateField
            lightMode={lightMode}
            label="Mensagem de horário remarcado (automática)"
            hint={
              <>
                Enviada quando o cliente troca o corte para outro horário vago do mesmo dia. Use{' '}
                {'{data_anterior}'} e {'{horario_anterior}'} para mostrar como era antes.
              </>
            }
            value={rescheduleTemplate}
            onChange={setRescheduleTemplate}
            defaultValue={DEFAULT_RESCHEDULE_TEMPLATE}
            tokens={
              [
                ...APPOINTMENT_TOKENS,
                ['{horario_anterior}', 'Horário antigo'],
              ] as const
            }
            previewName={salon?.name || 'Barbearia'}
            enabled={autoRescheduleEnabled}
            onEnabledChange={setAutoRescheduleEnabled}
          />

          <AutoTemplateField
            lightMode={lightMode}
            label="Cobrança PIX (automática)"
            hint={
              <>
                Desligada por padrão: o cliente paga no app (Mercado Pago). Se ligar, envia QR/chave PIX pelo
                WhatsApp (chave manual legada no servidor).
              </>
            }
            value={pixChargeTemplate}
            onChange={setPixChargeTemplate}
            defaultValue={DEFAULT_PIX_CHARGE_TEMPLATE}
            tokens={
              [
                ['{cliente}', 'Nome'],
                ['{servico}', 'Serviço'],
                ['{valor}', 'Valor'],
                ['{chave_pix}', 'Chave'],
                ['{copia_e_cola}', 'Copia e cola'],
                ['{estabelecimento}', 'Salão'],
              ] as const
            }
            previewName={salon?.name || 'Barbearia'}
            enabled={autoPixChargeEnabled}
            onEnabledChange={setAutoPixChargeEnabled}
          />

          <AutoTemplateField
            lightMode={lightMode}
            label="Pagamento confirmado (recibo automático)"
            hint={<>Enviada quando o cliente paga pelo app (Mercado Pago) ou o pagamento é confirmado.</>}
            value={paymentConfirmedTemplate}
            onChange={setPaymentConfirmedTemplate}
            defaultValue={DEFAULT_PAYMENT_CONFIRMED_TEMPLATE}
            tokens={
              [
                ['{cliente}', 'Nome'],
                ['{data}', 'Data'],
                ['{servico}', 'Serviço'],
                ['{horario}', 'Horário'],
              ] as const
            }
            previewName={salon?.name || 'Barbearia'}
            enabled={autoPaymentConfirmedEnabled}
            onEnabledChange={setAutoPaymentConfirmedEnabled}
          />
        </div>

        <div
          className={`mt-5 rounded-xl border p-4 ${
            lightMode ? 'border-slate-200 bg-slate-50' : 'border-slate-600 bg-[#142035]/60'
          }`}
        >
          <h4 className={`mb-2 text-sm font-bold ${lightMode ? 'text-slate-900' : 'text-white'}`}>
            3. Automação da fila dinâmica
          </h4>
          <p className={`mb-3 text-[11px] leading-relaxed ${lightMode ? 'text-slate-500' : 'text-slate-400'}`}>
            Disparadas pelo webhook do CRM quando a fila muda (chamar, pular, sair, reordenar). Se o avanço
            tornar o cliente o <strong>próximo</strong>, vale só a mensagem de próximo — a de posição genérica
            não sai junto.
          </p>
          {queuePlanLimited ? (
            <p
              className={`mb-3 rounded-xl border px-3 py-2 text-xs ${
                lightMode
                  ? 'border-slate-200 bg-white text-slate-600'
                  : 'border-slate-600 bg-[#0f1a2a] text-slate-300'
              }`}
            >
              Plano {salon?.tenant?.level}: estes interruptores e textos ficam visíveis, mas o salvar não
              grava a automação da fila. A persistência vale nos planos Pro e Enterprise.
            </p>
          ) : null}
          {!evoStatus?.connected ? (
            <p
              className={`mb-4 rounded-xl border px-3 py-2 text-xs ${
                lightMode
                  ? 'border-amber-200 bg-amber-50 text-amber-900'
                  : 'border-amber-900/40 bg-amber-950/20 text-amber-100'
              }`}
            >
              WhatsApp sem conexão ativa: os interruptores ficam visíveis, mas a automação da fila
              <strong> não está operacional</strong> até a instance Evolution estar conectada.
            </p>
          ) : null}
          <div className="space-y-4">
            <AutoTemplateField
              lightMode={lightMode}
              label="Fila: você é o próximo"
              hint={
                <>
                  Quando o cliente vira o 1º da espera. Texto deve pedir para <strong>aguardar a chamada</strong>
                  — ainda não é a vez de se apresentar.
                </>
              }
              value={queueNextTemplate}
              onChange={setQueueNextTemplate}
              defaultValue={DEFAULT_QUEUE_NEXT_TEMPLATE}
              tokens={QUEUE_TOKENS}
              previewName={salon?.name || 'Barbearia'}
              previewLink={publicUrl || undefined}
              enabled={autoQueueNextEnabled}
              onEnabledChange={setAutoQueueNextEnabled}
            />
            <AutoTemplateField
              lightMode={lightMode}
              label="Fila: posição atualizada"
              hint={
                <>
                  Quando a posição de espera muda e o cliente <strong>não</strong> é o próximo. Use{' '}
                  {'{posicao}'} para o número na espera.
                </>
              }
              value={queuePositionTemplate}
              onChange={setQueuePositionTemplate}
              defaultValue={DEFAULT_QUEUE_POSITION_TEMPLATE}
              tokens={QUEUE_TOKENS}
              previewName={salon?.name || 'Barbearia'}
              previewLink={publicUrl || undefined}
              enabled={autoQueuePositionEnabled}
              onEnabledChange={setAutoQueuePositionEnabled}
            />
            <AutoTemplateField
              lightMode={lightMode}
              label="Fila: cliente chamado"
              hint={
                <>
                  Quando o barbeiro chama o cliente (<strong>IN_PROGRESS</strong>). Peça para se apresentar à
                  cadeira.
                </>
              }
              value={queueCalledTemplate}
              onChange={setQueueCalledTemplate}
              defaultValue={DEFAULT_QUEUE_CALLED_TEMPLATE}
              tokens={QUEUE_TOKENS}
              previewName={salon?.name || 'Barbearia'}
              enabled={autoQueueCalledEnabled}
              onEnabledChange={setAutoQueueCalledEnabled}
            />
          </div>
        </div>

        <div
          className={`mt-5 rounded-xl border p-4 ${
            lightMode ? 'border-slate-200 bg-slate-50' : 'border-slate-600 bg-[#142035]/60'
          }`}
        >
          <h4 className={`mb-3 text-sm font-bold ${lightMode ? 'text-slate-900' : 'text-white'}`}>
            4. Automação da agenda
          </h4>
          <p className={`mb-3 text-[11px] leading-relaxed ${lightMode ? 'text-slate-500' : 'text-slate-400'}`}>
            O lembrete usa o interruptor ao lado do texto acima. Desligá-lo não desliga as outras mensagens.
            Ex.: cliente agendou às 9:00 e você escolhe 10 min → a mensagem sai por volta das 8:50.
          </p>
          <div className="max-w-xs">
            <label className={labelClass(lightMode)}>Minutos antes do horário</label>
            <input
              type="number"
              min={2}
              max={180}
              value={remindMinutes}
              onChange={(e) => setRemindMinutes(e.target.value)}
              disabled={!remindEnabled}
              className={inputClass(lightMode)}
            />
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {[5, 10, 15, 30].map((m) => (
                <button
                  key={m}
                  type="button"
                  disabled={!remindEnabled}
                  onClick={() => setRemindMinutes(String(m))}
                  className={`rounded-lg border px-2 py-0.5 text-[10px] font-semibold disabled:opacity-40 ${
                    remindMinutes === String(m)
                      ? 'border-emerald-500 bg-emerald-50 text-emerald-700'
                      : lightMode
                        ? 'border-slate-200 text-slate-600'
                        : 'border-slate-600 text-slate-300'
                  }`}
                >
                  {m} min
                </button>
              ))}
            </div>
          </div>
          {remindEnabled ? (
            <p className={`mt-3 text-[11px] ${lightMode ? 'text-slate-500' : 'text-slate-400'}`}>
              Prévia: {formatPreview(template, 'João', '09:00', salon?.name || 'Barbearia', '10/09/2026')}
            </p>
          ) : null}
        </div>

        <div className="mt-4 sm:col-span-2">
          <AutoTemplateField
            lightMode={lightMode}
            label="Recuperação de cliente (automática)"
            hint={
              <>
                Para quem já cortou e não voltou. Com <strong>{parseWinbackDays(winbackDays)} dias</strong>, a
                mensagem sai quando faz esse tempo desde o último corte e leva o link da página. Quem já tem
                horário marcado não recebe.
              </>
            }
            value={winbackTemplate}
            onChange={setWinbackTemplate}
            defaultValue={DEFAULT_WINBACK_TEMPLATE}
            tokens={
              [
                ['{cliente}', 'Nome'],
                ['{dias}', 'Dias sem cortar'],
                ['{estabelecimento}', 'Salão'],
                ['{link}', 'Link da página'],
              ] as const
            }
            previewName={salon?.name || 'Barbearia'}
            previewLink={publicUrl || 'https://app.suabarbearia.com'}
            previewDays={String(parseWinbackDays(winbackDays))}
            enabled={winbackEnabled}
            onEnabledChange={setWinbackEnabled}
          />
          <div className="mt-3 max-w-xs">
            <label className={labelClass(lightMode)}>Dias após o último corte</label>
            <input
              type="number"
              min={1}
              max={365}
              value={winbackDays}
              onChange={(e) => setWinbackDays(e.target.value)}
              className={inputClass(lightMode)}
            />
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {[4, 7, 15, 30, 60].map((days) => (
                <button
                  key={days}
                  type="button"
                  onClick={() => setWinbackDays(String(days))}
                  className={`rounded-lg border px-2 py-0.5 text-[10px] font-semibold disabled:opacity-40 ${
                    parseWinbackDays(winbackDays) === days
                      ? 'border-emerald-500 bg-emerald-50 text-emerald-700'
                      : lightMode
                        ? 'border-slate-200 text-slate-600'
                        : 'border-slate-600 text-slate-300'
                  }`}
                >
                  {days} dias
                </button>
              ))}
            </div>
            <p className={`mt-2 text-[11px] ${lightMode ? 'text-slate-500' : 'text-slate-400'}`}>
              Ex.: 4 dias manda “faz 4 dias que você não vem” e o link para agendar.
            </p>
          </div>
        </div>

        <div
          className={`mt-4 rounded-xl border p-3 ${
            lightMode ? 'border-slate-200 bg-white' : 'border-slate-600 bg-[#0f1a2a]'
          }`}
        >
          <p className="mb-2 text-[11px] font-bold uppercase tracking-wide text-slate-400">Testar webhook</p>
          <div className="flex flex-col gap-2 sm:flex-row">
            <input
              type="tel"
              value={testPhone}
              onChange={(e) => setTestPhone(e.target.value)}
              placeholder="(11) 99999-9999"
              className={inputClass(lightMode)}
            />
            <AdminButton
              type="button"
              disabled={testing || !salonId}
              onClick={async () => {
                const digits = onlyDigits(testPhone)
                if (digits.length < 10) {
                  setError('Informe um celular com DDD para testar.')
                  return
                }
                if (!gatewayUrl.trim()) {
                  setError('Informe a URL do webhook n8n.')
                  return
                }
                setTesting(true)
                setError('')
                setSuccess('')
                try {
                  await updateSalon(salonId!, {
                    whatsappGatewayUrl: gatewayUrl.trim() || null,
                    whatsappGatewayToken: gatewayToken.trim() || null,
                    whatsappEvolutionInstance: evolutionInstance.trim() || null,
                    whatsappTemplate: template,
                    whatsappBookingTemplate: bookingTemplate.trim() || null,
                    whatsappCancelSalonTemplate: cancelSalonTemplate.trim() || null,
                    whatsappCancelClientTemplate: cancelClientTemplate.trim() || null,
                    whatsappRescheduleTemplate: rescheduleTemplate.trim() || null,
                    queueNotifyClient: remindEnabled,
                    appointmentRemindMinutes: Number(remindMinutes) || 10,
                  })
                  await testSalonWhatsApp(salonId!, digits)
                  setSuccess('Teste enviado. Verifique o WhatsApp.')
                } catch (err) {
                  setError(err instanceof Error ? err.message : 'Falha no teste.')
                } finally {
                  setTesting(false)
                }
              }}
            >
              {testing ? 'Enviando…' : 'Testar'}
            </AdminButton>
          </div>
        </div>

        <div className="mt-4 flex justify-end">
          <AdminButton type="submit" disabled={saving}>
            {saving ? 'Salvando…' : 'Salvar Webhook'}
          </AdminButton>
        </div>
      </form>
      </>
      ) : null}

      {showMarketing ? (
      <>
      <div className={sectionClass(lightMode)}>
        <h4
          className={`mb-3 text-sm font-bold uppercase tracking-wide ${
            lightMode ? 'text-slate-700' : 'text-slate-300'
          }`}
        >
          Como montar a mensagem
        </h4>
        <div className="grid gap-3 sm:grid-cols-2">
          <button
            type="button"
            onClick={() => setComposeMode('template')}
            className={`rounded-xl border p-4 text-left transition ${
              composeMode === 'template'
                ? 'border-indigo-500 bg-indigo-500/10'
                : lightMode
                  ? 'border-slate-200 bg-slate-50'
                  : 'border-slate-600 bg-[#142035]/50'
            }`}
          >
            <p className={`flex items-center gap-2 text-sm font-bold ${lightMode ? 'text-slate-900' : 'text-white'}`}>
              <LayoutTemplate className="size-4 text-indigo-400" /> Usar template
            </p>
            <p className={`mt-1 text-[11px] ${lightMode ? 'text-slate-500' : 'text-slate-400'}`}>
              Lista de templates salvos (inclui os textos automáticos).
            </p>
          </button>
          <button
            type="button"
            onClick={() => {
              setComposeMode('scratch')
              setManualMessage('')
            }}
            className={`rounded-xl border p-4 text-left transition ${
              composeMode === 'scratch'
                ? 'border-indigo-500 bg-indigo-500/10'
                : lightMode
                  ? 'border-slate-200 bg-slate-50'
                  : 'border-slate-600 bg-[#142035]/50'
            }`}
          >
            <p className={`flex items-center gap-2 text-sm font-bold ${lightMode ? 'text-slate-900' : 'text-white'}`}>
              <PencilLine className="size-4 text-violet-400" /> Criar na hora
            </p>
            <p className={`mt-1 text-[11px] ${lightMode ? 'text-slate-500' : 'text-slate-400'}`}>
              Escreve a mensagem agora e escolhe o público para enviar.
            </p>
          </button>
        </div>

        {composeMode === 'template' ? (
          <div className="mt-4 space-y-3">
            <div>
              <label className={labelClass(lightMode)}>Selecionar template</label>
              <select
                value={selectedTemplateId}
                onChange={(e) => setSelectedTemplateId(e.target.value)}
                className={inputClass(lightMode)}
              >
                {SYSTEM_TEMPLATE_OPTIONS.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.label}
                  </option>
                ))}
                {savedTemplates.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </div>
            {selectedTemplateId === 'system-winback' ? (
              <div
                className={`space-y-3 rounded-xl border p-3 ${
                  lightMode ? 'border-emerald-200 bg-emerald-50' : 'border-emerald-900/40 bg-emerald-950/20'
                }`}
              >
                <div className="flex items-center justify-between gap-3">
                  <p className={`text-sm font-bold ${lightMode ? 'text-slate-900' : 'text-white'}`}>
                    Dias após o último corte
                  </p>
                  <AutoMsgSwitch
                    checked={winbackEnabled}
                    onChange={setWinbackEnabled}
                    label="Recuperação de cliente"
                    lightMode={lightMode}
                  />
                </div>
                <p className={`text-xs leading-relaxed ${lightMode ? 'text-slate-600' : 'text-slate-300'}`}>
                  Escolha quantos dias sem cortar disparam a mensagem. Com 4, quem cortou há 4 dias recebe um
                  convite com o link da página. Quem já marcou outro horário não recebe.
                </p>
                <input
                  type="number"
                  min={1}
                  max={365}
                  value={winbackDays}
                  onChange={(e) => setWinbackDays(e.target.value)}
                  className={inputClass(lightMode)}
                  aria-label="Dias após o último corte"
                />
                <div className="flex flex-wrap gap-1.5">
                  {[4, 7, 15, 30, 60].map((days) => (
                    <button
                      key={days}
                      type="button"
                      onClick={() => setWinbackDays(String(days))}
                      className={`rounded-lg border px-2 py-0.5 text-[10px] font-semibold ${
                        parseWinbackDays(winbackDays) === days
                          ? lightMode
                            ? 'border-emerald-500 bg-emerald-100 text-emerald-800'
                            : 'border-emerald-500 bg-emerald-500/15 text-emerald-300'
                          : lightMode
                            ? 'border-slate-200 text-slate-600'
                            : 'border-slate-600 text-slate-300'
                      }`}
                    >
                      {days} dias
                    </button>
                  ))}
                </div>
                <p className={`text-[11px] ${lightMode ? 'text-slate-500' : 'text-slate-400'}`}>
                  Prévia:{' '}
                  {formatBookingPreview(
                    winbackTemplate || DEFAULT_WINBACK_TEMPLATE,
                    salon?.name || 'Barbearia',
                    publicUrl || 'https://app.suabarbearia.com',
                    String(parseWinbackDays(winbackDays)),
                  )}
                </p>
                <AdminButton type="button" disabled={saving} onClick={() => void saveWinbackSettings()}>
                  {saving ? 'Salvando…' : 'Salvar recuperação'}
                </AdminButton>
              </div>
            ) : null}
            <button
              type="button"
              onClick={() => setManagingTemplates((v) => !v)}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold ${
                lightMode
                  ? 'border-slate-300 text-slate-700 hover:bg-slate-50'
                  : 'border-slate-600 text-slate-200 hover:bg-slate-800'
              }`}
            >
              <ExternalLink className="size-3.5" />
              {managingTemplates ? 'Fechar templates' : 'Gerenciar templates'}
            </button>
            {managingTemplates ? (
              <div
                className={`space-y-3 rounded-xl border p-3 ${
                  lightMode ? 'border-slate-200 bg-white' : 'border-slate-600 bg-[#0f1a2a]'
                }`}
              >
                <p className={`text-xs ${lightMode ? 'text-slate-500' : 'text-slate-400'}`}>
                  Salve mensagens para promoção, retorno etc. Os textos automáticos (lembrete, confirmação,
                  cancelamentos, remarcação e recuperação) editam-se na aba Webhook. O prazo da recuperação
                  aparece ao selecionar esse template.
                </p>
                <input
                  value={templateDraftName}
                  onChange={(e) => setTemplateDraftName(e.target.value)}
                  placeholder="Nome do template (ex: Confirmação de agendamento)"
                  className={inputClass(lightMode)}
                />
                <div className="flex flex-wrap gap-2">
                  <AdminButton type="button" onClick={saveCurrentAsTemplate}>
                    Salvar mensagem atual como template
                  </AdminButton>
                  {!isSystemTemplate(selectedTemplateId) ? (
                    <AdminButton type="button" variant="ghost" onClick={deleteSelectedTemplate}>
                      Excluir selecionado
                    </AdminButton>
                  ) : null}
                </div>
              </div>
            ) : null}
          </div>
        ) : null}
      </div>

      <form onSubmit={handleManualSend} className={sectionClass(lightMode)}>
        <div className="mb-4 flex items-center gap-2">
          <Send className={`size-4 ${lightMode ? 'text-emerald-600' : 'text-emerald-400'}`} />
          <h4
            className={`text-sm font-bold uppercase tracking-wide ${
              lightMode ? 'text-slate-700' : 'text-slate-300'
            }`}
          >
            4. Disparo (manual / massa)
          </h4>
        </div>
        <p className={`mb-3 text-xs ${lightMode ? 'text-slate-500' : 'text-slate-400'}`}>
          Use os grupos da aba <strong>Clientes</strong>. O envio é um WhatsApp por pessoa (não cria/entra em
          grupo do WhatsApp). Use {'{cliente}'} e {'{estabelecimento}'} na mensagem em massa.
        </p>

        <div className="mb-4 flex flex-wrap gap-2">
          {(
            [
              { id: 'one' as const, label: '1 número' },
              { id: 'group' as const, label: 'Grupo de clientes' },
              { id: 'all' as const, label: 'Todos com telefone' },
            ] as const
          ).map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setSendMode(opt.id)}
              className={`rounded-xl border px-3 py-2 text-xs font-bold transition ${modeChipClass(
                lightMode,
                sendMode === opt.id
              )}`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        {publicUrl ? (
          <div className="mb-3 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => insertLink(publicUrl, 'Agende aqui')}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold ${
                lightMode
                  ? 'border-slate-200 text-slate-700 hover:bg-slate-50'
                  : 'border-slate-600 text-slate-200 hover:bg-slate-800'
              }`}
            >
              <Link2 className="size-3.5" />
              Inserir link da página
            </button>
            <button
              type="button"
              onClick={() => insertLink(publicUrl, 'Fila / agendamento')}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold ${
                lightMode
                  ? 'border-slate-200 text-slate-700 hover:bg-slate-50'
                  : 'border-slate-600 text-slate-200 hover:bg-slate-800'
              }`}
            >
              <MessageCircle className="size-3.5" />
              Inserir link da fila
            </button>
          </div>
        ) : null}

        <div className="grid gap-3">
          {sendMode === 'one' ? (
            <div>
              <label className={labelClass(lightMode)}>Celular do cliente</label>
              <input
                type="tel"
                value={manualPhone}
                onChange={(e) => setManualPhone(e.target.value)}
                placeholder="(11) 99999-9999"
                className={inputClass(lightMode)}
              />
            </div>
          ) : null}

          {sendMode === 'group' ? (
            <div>
              <label className={labelClass(lightMode)}>Grupo (aba Clientes)</label>
              {groups.length === 0 ? (
                <p
                  className={`rounded-xl border px-3 py-3 text-xs ${
                    lightMode
                      ? 'border-amber-200 bg-amber-50 text-amber-800'
                      : 'border-amber-900/40 bg-amber-950/20 text-amber-200'
                  }`}
                >
                  Nenhum grupo ainda. Crie em <strong>Clientes → Grupos</strong> e vincule os clientes.
                </p>
              ) : (
                <>
                  <select
                    value={selectedGroupId}
                    onChange={(e) => setSelectedGroupId(e.target.value)}
                    className={inputClass(lightMode)}
                  >
                    {groups.map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.name} ({g._count?.members ?? 0} membros)
                      </option>
                    ))}
                  </select>
                  {selectedGroup ? (
                    <p
                      className={`mt-1.5 flex items-center gap-1.5 text-[11px] ${
                        lightMode ? 'text-slate-500' : 'text-slate-400'
                      }`}
                    >
                      <Users className="size-3.5" />
                      Dispara para membros com telefone válido neste grupo.
                    </p>
                  ) : null}
                </>
              )}
            </div>
          ) : null}

          {sendMode === 'all' ? (
            <p
              className={`rounded-xl border px-3 py-3 text-xs ${
                lightMode
                  ? 'border-slate-200 bg-slate-50 text-slate-600'
                  : 'border-slate-600 bg-[#142035]/60 text-slate-300'
              }`}
            >
              Envia para os clientes da lista (com celular), até 150 números por disparo. Ideal para promoções.
            </p>
          ) : null}

          <div>
            <label className={labelClass(lightMode)}>Mensagem</label>
            <textarea
              value={manualMessage}
              onChange={(e) => setManualMessage(e.target.value)}
              rows={5}
              placeholder={
                sendMode === 'one'
                  ? `Oi! Tudo bem? Segue o link para agendar na ${salon?.name || 'barbearia'}:`
                  : `Olá {cliente}! Novidade na {estabelecimento}: agende pelo link abaixo.`
              }
              className={`${inputClass(lightMode)} h-auto py-3`}
              maxLength={2000}
            />
            <p className="mt-1 text-right text-[11px] text-slate-400">{manualMessage.length}/2000</p>
          </div>
        </div>

        <div className="mt-4 flex justify-end">
          <AdminButton type="submit" disabled={sending || (sendMode === 'group' && groups.length === 0)}>
            {sending
              ? 'Enviando…'
              : sendMode === 'one'
                ? 'Enviar via n8n'
                : sendMode === 'group'
                  ? 'Disparar para o grupo'
                  : 'Disparar para todos'}
          </AdminButton>
        </div>
      </form>
      </>
      ) : null}
      {confirmDialog}
    </div>
  )
}
