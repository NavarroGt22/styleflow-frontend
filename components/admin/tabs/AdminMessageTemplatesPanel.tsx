'use client'

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useTransition,
} from 'react'
import {
  Bell,
  Calendar,
  CircleHelp,
  Copy,
  FileText,
  Gift,
  LayoutTemplate,
  Lightbulb,
  ListOrdered,
  Megaphone,
  MoreVertical,
  Plus,
  Search,
  Sparkles,
  Tag,
  Trash2,
  Users,
} from 'lucide-react'
import {
  AdminButton,
  AdminError,
  AdminLoading,
  inputClass,
  labelClass,
} from '../ui/AdminUi'
import { fetchSalon, updateSalon } from '@/lib/admin/api'
import type { SalonSettings } from '@/lib/admin/types'

type CategoryId =
  | 'todos'
  | 'agendamento'
  | 'fila'
  | 'marketing'
  | 'recuperacao'
  | 'fidelizacao'
  | 'outros'

type EnabledFlagKey =
  | 'queueNotifyClient'
  | 'autoMsgBookingEnabled'
  | 'autoMsgCancelSalonEnabled'
  | 'autoMsgCancelClientEnabled'
  | 'autoMsgRescheduleEnabled'
  | 'autoMsgQueueJoinedEnabled'
  | 'autoMsgQueueCalledEnabled'
  | 'autoMsgQueuePositionEnabled'
  | 'autoMsgQueueNextEnabled'
  | 'whatsappWinbackEnabled'

type TemplateItem = {
  id: string
  name: string
  body: string
  category: Exclude<CategoryId, 'todos'>
  system: boolean
  description: string
  salonField?: keyof SalonSettings
  enabledFlag?: EnabledFlagKey
  icon: typeof Calendar
}

const TEMPLATES_KEY = (salonId: string) => `mcj_crm_templates_${salonId}`
const MAX_CHARS = 500
/** Segue a cor/tema do salão (AdminPageShell → --brand). */
const ACCENT = 'var(--brand, #d5a85c)'
const accentSoft = (alpha: number) =>
  `color-mix(in srgb, var(--brand, #d5a85c) ${alpha}%, transparent)`

const DEFAULTS = {
  reminder:
    'Olá {cliente}, seu horário no {estabelecimento} está chegando! Dia {data} às {horario}. Te esperamos!',
  booking:
    'Olá {cliente}! Seu agendamento na {estabelecimento} foi confirmado: {servico} com {barbeiro} no dia {data} às {horario}. Te esperamos!',
  cancelSalon:
    'Agendamento cancelado pelo estabelecimento!!\n\nOlá {cliente}, tudo bem?\nSeu horário {data} às {horario} foi cancelado!!\n\nEm caso de dúvidas, responda essa mensagem!',
  cancelClient:
    'Olá {cliente}, tudo bem?\n\nVocê cancelou seu agendamento do dia {data} às {horario}. Gostaria de remarcar um horário?\n{link}\n\nEstamos esperando você!',
  reschedule:
    'Olá {cliente}, tudo bem?\n\nSeu horário na {estabelecimento} mudou: {servico} com {barbeiro} agora é dia {data} às {horario} (antes era {data_anterior} às {horario_anterior}).\n\nTe esperamos!',
  winback:
    'Opa {cliente}, faz {dias} dias que você não vem na {estabelecimento}. Venha marcar um horário: {link}',
  queuePosition:
    'Olá, {cliente}! Sua posição foi atualizada: agora você é o {posicao}º na fila de espera de {barbeiro}. Acompanhe: {linkFila}',
  queueNext:
    'Olá, {cliente}! Você avançou e agora é o próximo na fila de {barbeiro}, no {estabelecimento}. Aguarde sua chamada para a cadeira. Acompanhe: {linkFila}',
  queueCalled:
    'Olá, {cliente}! Chegou a sua vez com {barbeiro}, no {estabelecimento}. Apresente-se para o atendimento.',
  queueJoined:
    'Olá, {cliente}! Você entrou na fila de {barbeiro}, no {estabelecimento}. Sua posição é {posicao}º. Acompanhe: {linkFila}',
} as const

const SYSTEM_CATALOG: TemplateItem[] = [
  {
    id: 'system-reminder',
    name: 'Lembrete de agendamento',
    body: DEFAULTS.reminder,
    category: 'agendamento',
    system: true,
    description: 'Aviso automático antes do horário',
    salonField: 'whatsappTemplate',
    enabledFlag: 'queueNotifyClient',
    icon: Bell,
  },
  {
    id: 'system-booking',
    name: 'Confirmação de agendamento',
    body: DEFAULTS.booking,
    category: 'agendamento',
    system: true,
    description: 'Enviada ao confirmar o horário',
    salonField: 'whatsappBookingTemplate',
    enabledFlag: 'autoMsgBookingEnabled',
    icon: Calendar,
  },
  {
    id: 'system-cancel-salon',
    name: 'Cancelamento pelo salão',
    body: DEFAULTS.cancelSalon,
    category: 'agendamento',
    system: true,
    description: 'Quando o estabelecimento cancela',
    salonField: 'whatsappCancelSalonTemplate',
    enabledFlag: 'autoMsgCancelSalonEnabled',
    icon: Calendar,
  },
  {
    id: 'system-cancel-client',
    name: 'Cancelamento pelo cliente',
    body: DEFAULTS.cancelClient,
    category: 'agendamento',
    system: true,
    description: 'Quando o cliente cancela',
    salonField: 'whatsappCancelClientTemplate',
    enabledFlag: 'autoMsgCancelClientEnabled',
    icon: Calendar,
  },
  {
    id: 'system-reschedule',
    name: 'Remarcação de horário',
    body: DEFAULTS.reschedule,
    category: 'agendamento',
    system: true,
    description: 'Aviso de mudança de data/hora',
    salonField: 'whatsappRescheduleTemplate',
    enabledFlag: 'autoMsgRescheduleEnabled',
    icon: Calendar,
  },
  {
    id: 'system-queue-joined',
    name: 'Entrou na fila',
    body: DEFAULTS.queueJoined,
    category: 'fila',
    system: true,
    description: 'Confirmação com a posição ao entrar',
    salonField: 'whatsappQueueJoinedTemplate',
    enabledFlag: 'autoMsgQueueJoinedEnabled',
    icon: Users,
  },
  {
    id: 'system-queue-called',
    name: 'Cliente chamado',
    body: DEFAULTS.queueCalled,
    category: 'fila',
    system: true,
    description: 'Chamada para a cadeira',
    salonField: 'whatsappQueueCalledTemplate',
    enabledFlag: 'autoMsgQueueCalledEnabled',
    icon: Users,
  },
  {
    id: 'system-queue-position',
    name: 'Atualização de posição',
    body: DEFAULTS.queuePosition,
    category: 'fila',
    system: true,
    description: 'Posição na fila dinâmica',
    salonField: 'whatsappQueuePositionTemplate',
    enabledFlag: 'autoMsgQueuePositionEnabled',
    icon: ListOrdered,
  },
  {
    id: 'system-queue-next',
    name: 'Você é o próximo',
    body: DEFAULTS.queueNext,
    category: 'fila',
    system: true,
    description: 'Aviso de próximo na fila',
    salonField: 'whatsappQueueNextTemplate',
    enabledFlag: 'autoMsgQueueNextEnabled',
    icon: Sparkles,
  },
  {
    id: 'system-winback',
    name: 'Recuperação de cliente',
    body: DEFAULTS.winback,
    category: 'recuperacao',
    system: true,
    description: 'Convite após dias sem retorno',
    salonField: 'whatsappWinbackTemplate',
    enabledFlag: 'whatsappWinbackEnabled',
    icon: Gift,
  },
]

const CATEGORIES: { id: CategoryId; label: string }[] = [
  { id: 'todos', label: 'Todos' },
  { id: 'agendamento', label: 'Agendamento' },
  { id: 'fila', label: 'Fila dinâmica' },
  { id: 'marketing', label: 'Marketing' },
  { id: 'recuperacao', label: 'Recuperação' },
  { id: 'fidelizacao', label: 'Fidelização' },
  { id: 'outros', label: 'Outros' },
]

const VARIABLES = [
  ['{cliente}', 'Nome'],
  ['{data}', 'Data'],
  ['{horario}', 'Horário'],
  ['{servico}', 'Serviço'],
  ['{barbeiro}', 'Barbeiro'],
  ['{estabelecimento}', 'Salão'],
  ['{link}', 'Link'],
  ['{posicao}', 'Posição'],
] as const

function loadCustomTemplates(salonId: string): TemplateItem[] {
  try {
    const raw = localStorage.getItem(TEMPLATES_KEY(salonId))
    if (!raw) return []
    const parsed = JSON.parse(raw) as Array<{
      id: string
      name: string
      body: string
      category?: Exclude<CategoryId, 'todos'>
      updatedAt?: string
    }>
    if (!Array.isArray(parsed)) return []
    return parsed.map((t) => ({
      id: t.id,
      name: t.name,
      body: t.body,
      category: t.category || 'marketing',
      system: false,
      description: 'Modelo personalizado',
      icon: Tag,
    }))
  } catch {
    return []
  }
}

function persistCustomTemplates(salonId: string, customs: TemplateItem[]) {
  const payload = customs.map((t) => ({
    id: t.id,
    name: t.name,
    body: t.body,
    category: t.category,
    updatedAt: new Date().toISOString(),
  }))
  localStorage.setItem(TEMPLATES_KEY(salonId), JSON.stringify(payload))
}

function previewMessage(template: string, salonName: string) {
  return template
    .replace(/\{\{nome\}\}|\{cliente\}|\{nome_cliente\}/g, 'Rafael')
    .replace(/\{\{data\}\}|\{data\}|\{data_agendamento\}/g, '20/01/2026')
    .replace(/\{\{horario\}\}|\{horario\}|\{hora_agendamento\}|\{tempo\}/g, '14:30')
    .replace(/\{\{servico\}\}|\{servico\}/g, 'Corte + barba')
    .replace(/\{\{barbeiro\}\}|\{barbeiro\}|\{profissional\}/g, 'Joel')
    .replace(/\{estabelecimento\}/g, salonName)
    .replace(/\{dias\}/g, '15')
    .replace(/\{posicao\}/g, '2')
    .replace(/\{data_anterior\}|\{data_antiga\}/g, '19/01/2026')
    .replace(/\{horario_anterior\}|\{hora_anterior\}/g, '10:00')
    .replace(/\{linkFila\}|\{link\}|\{link_agendamento\}/g, 'https://app.exemplo.com')
}

function bodyFromSalon(item: TemplateItem, salon: SalonSettings | null): string {
  if (!item.salonField || !salon) return item.body
  const value = salon[item.salonField]
  return typeof value === 'string' && value.trim() ? value : item.body
}

const TPL_MOTION_CSS = `
.tpl-panel .tpl-enter {
  animation: tplRise 420ms cubic-bezier(0.22, 1, 0.36, 1) both;
  animation-delay: var(--tpl-delay, 0ms);
}
.tpl-lift {
  transition: transform 180ms ease, box-shadow 180ms ease, background-color 180ms ease, border-color 180ms ease;
}
.tpl-lift:hover { transform: translateY(-2px); }
.tpl-press:active { transform: translateY(1px) scale(0.98); }
.tpl-help { animation: tplRise 280ms ease-out both; }
.tpl-toast { animation: tplRise 260ms ease-out both; }
.tpl-row {
  animation: tplRise 320ms cubic-bezier(0.22, 1, 0.36, 1) both;
  animation-delay: var(--tpl-delay, 0ms);
}
.tpl-menu { animation: tplPop 160ms ease-out both; transform-origin: top right; }
.tpl-editor { animation: tplRise 300ms ease-out both; }
.tpl-bubble { animation: tplBubble 320ms cubic-bezier(0.22, 1, 0.36, 1) both; }
.tpl-chip:active { transform: scale(0.96); }
.tpl-cat {
  transition: background-color 180ms ease, color 180ms ease, transform 160ms ease;
}
.tpl-cat:hover { transform: translateX(2px); }
@keyframes tplRise {
  from { opacity: 0; transform: translateY(10px); }
  to { opacity: 1; transform: none; }
}
@keyframes tplPop {
  from { opacity: 0; transform: scale(0.94) translateY(-4px); }
  to { opacity: 1; transform: none; }
}
@keyframes tplBubble {
  from { opacity: 0; transform: translateY(8px) scale(0.96); }
  to { opacity: 1; transform: none; }
}
.tpl-reduce .tpl-enter,
.tpl-reduce .tpl-help,
.tpl-reduce .tpl-toast,
.tpl-reduce .tpl-row,
.tpl-reduce .tpl-menu,
.tpl-reduce .tpl-editor,
.tpl-reduce .tpl-bubble { animation: none !important; }
.tpl-reduce .tpl-lift,
.tpl-reduce .tpl-cat,
.tpl-reduce .tpl-chip { transition: none !important; }
.tpl-reduce .tpl-lift:hover,
.tpl-reduce .tpl-cat:hover,
.tpl-reduce .tpl-press:active { transform: none !important; }
@media (prefers-reduced-motion: reduce) {
  .tpl-enter, .tpl-help, .tpl-toast, .tpl-row, .tpl-menu, .tpl-editor, .tpl-bubble { animation: none !important; }
  .tpl-lift, .tpl-cat, .tpl-chip { transition: none !important; }
  .tpl-lift:hover, .tpl-cat:hover, .tpl-press:active { transform: none !important; }
}
`

export default function AdminMessageTemplatesPanel({
  salonId,
  lightMode = false,
}: {
  salonId?: string
  lightMode?: boolean
}) {
  const [salon, setSalon] = useState<SalonSettings | null>(null)
  const [customs, setCustoms] = useState<TemplateItem[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  const [saving, setSaving] = useState(false)
  const [category, setCategory] = useState<CategoryId>('todos')
  const [query, setQuery] = useState('')
  const [selectedId, setSelectedId] = useState('system-reminder')
  const [draftName, setDraftName] = useState('')
  const [draftCategory, setDraftCategory] = useState<Exclude<CategoryId, 'todos'>>('agendamento')
  const [draftBody, setDraftBody] = useState('')
  const [helpOpen, setHelpOpen] = useState(false)
  const [menuOpenId, setMenuOpenId] = useState<string | null>(null)
  const [, startTransition] = useTransition()
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const [reduceMotion, setReduceMotion] = useState(false)
  const [previewTick, setPreviewTick] = useState(0)
  const [enabledFlags, setEnabledFlags] = useState<Partial<Record<EnabledFlagKey, boolean>>>({})
  const [togglingFlag, setTogglingFlag] = useState<EnabledFlagKey | null>(null)

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)')
    const sync = () => setReduceMotion(mq.matches)
    sync()
    mq.addEventListener?.('change', sync)
    return () => mq.removeEventListener?.('change', sync)
  }, [])

  useEffect(() => {
    if (reduceMotion) return
    setPreviewTick((n) => n + 1)
  }, [selectedId, reduceMotion])

  const load = useCallback(async () => {
    if (!salonId) {
      setLoading(false)
      setError('Salão não identificado.')
      return
    }
    setLoading(true)
    setError('')
    try {
      const [data] = await Promise.all([fetchSalon(salonId)])
      setSalon(data)
      setCustoms(loadCustomTemplates(salonId))
      setEnabledFlags({
        queueNotifyClient: data.queueNotifyClient === true,
        autoMsgBookingEnabled: data.autoMsgBookingEnabled !== false,
        autoMsgCancelSalonEnabled: data.autoMsgCancelSalonEnabled !== false,
        autoMsgCancelClientEnabled: data.autoMsgCancelClientEnabled !== false,
        autoMsgRescheduleEnabled: data.autoMsgRescheduleEnabled !== false,
        autoMsgQueueJoinedEnabled: data.autoMsgQueueJoinedEnabled === true,
        autoMsgQueueCalledEnabled: data.autoMsgQueueCalledEnabled === true,
        autoMsgQueuePositionEnabled: data.autoMsgQueuePositionEnabled === true,
        autoMsgQueueNextEnabled: data.autoMsgQueueNextEnabled === true,
        whatsappWinbackEnabled: data.whatsappWinbackEnabled === true,
      })
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao carregar modelos.')
    } finally {
      setLoading(false)
    }
  }, [salonId])

  useEffect(() => {
    void load()
  }, [load])

  const systemItems = useMemo(
    () =>
      SYSTEM_CATALOG.map((item) => ({
        ...item,
        body: bodyFromSalon(item, salon),
      })),
    [salon],
  )

  const allItems = useMemo(() => [...systemItems, ...customs], [systemItems, customs])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return allItems.filter((item) => {
      if (category !== 'todos' && item.category !== category) return false
      if (!q) return true
      return (
        item.name.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q) ||
        item.body.toLowerCase().includes(q)
      )
    })
  }, [allItems, category, query])

  const selected = allItems.find((t) => t.id === selectedId) ?? filtered[0] ?? allItems[0]

  useEffect(() => {
    if (!selected) return
    setDraftName(selected.name)
    setDraftCategory(selected.category)
    setDraftBody(selected.body)
  }, [selected?.id, selected?.body, selected?.name, selected?.category])

  useEffect(() => {
    if (selected && !filtered.some((t) => t.id === selected.id) && filtered[0]) {
      startTransition(() => setSelectedId(filtered[0].id))
    }
  }, [filtered, selected, startTransition])

  const counts = useMemo(() => {
    const map: Record<CategoryId, number> = {
      todos: allItems.length,
      agendamento: 0,
      fila: 0,
      marketing: 0,
      recuperacao: 0,
      fidelizacao: 0,
      outros: 0,
    }
    for (const item of allItems) map[item.category] += 1
    return map
  }, [allItems])

  const automationCount = systemItems.filter((item) => isEnabled(item)).length
  const mostUsed = systemItems[0]?.name || '—'
  const categoryCount = CATEGORIES.filter((c) => c.id !== 'todos' && counts[c.id] > 0).length

  const salonName = salon?.name || 'Barbearia'
  const preview = previewMessage(draftBody || selected?.body || '', salonName)
  const charCount = draftBody.length

  function selectTemplate(id: string) {
    startTransition(() => {
      setSelectedId(id)
      setMenuOpenId(null)
      setSuccess('')
      setError('')
    })
  }

  function insertVariable(token: string) {
    const el = textareaRef.current
    if (!el) {
      setDraftBody((prev) => `${prev}${token}`)
      return
    }
    const start = el.selectionStart
    const end = el.selectionEnd
    const next = `${draftBody.slice(0, start)}${token}${draftBody.slice(end)}`
    setDraftBody(next.slice(0, MAX_CHARS))
    requestAnimationFrame(() => {
      el.focus()
      const pos = start + token.length
      el.setSelectionRange(pos, pos)
    })
  }

  function createNew() {
    if (!salonId) return
    const id = `tpl_${Date.now()}`
    const next: TemplateItem = {
      id,
      name: 'Novo modelo',
      body: 'Olá {cliente}! ',
      category: 'marketing',
      system: false,
      description: 'Modelo personalizado',
      icon: Megaphone,
    }
    const list = [next, ...customs]
    setCustoms(list)
    persistCustomTemplates(salonId, list)
    setCategory('marketing')
    selectTemplate(id)
    setSuccess('Novo modelo criado. Edite e salve.')
  }

  function duplicateItem(item: TemplateItem, bodyOverride?: string, nameOverride?: string) {
    if (!salonId) return
    const id = `tpl_${Date.now()}`
    const next: TemplateItem = {
      id,
      name: `${(nameOverride ?? item.name).trim() || item.name} (cópia)`,
      body: bodyOverride ?? item.body,
      category: item.category,
      system: false,
      description: 'Cópia do modelo',
      icon: Copy,
    }
    const list = [next, ...customs]
    setCustoms(list)
    persistCustomTemplates(salonId, list)
    selectTemplate(id)
    setSuccess('Modelo duplicado.')
  }

  function deleteItem(itemId: string) {
    if (!salonId) return
    const target = allItems.find((t) => t.id === itemId)
    if (!target || target.system) return
    const list = customs.filter((t) => t.id !== itemId)
    setCustoms(list)
    persistCustomTemplates(salonId, list)
    setSelectedId(systemItems[0]?.id || list[0]?.id || 'system-reminder')
    setSuccess('Modelo excluído.')
  }

  async function saveChanges() {
    if (!salonId || !selected) return
    const name = draftName.trim()
    const body = draftBody.trim()
    if (!name) {
      setError('Informe o nome do modelo.')
      return
    }
    if (!body) {
      setError('Escreva o texto da mensagem.')
      return
    }
    if (body.length > MAX_CHARS) {
      setError(`A mensagem pode ter no máximo ${MAX_CHARS} caracteres.`)
      return
    }

    setSaving(true)
    setError('')
    setSuccess('')
    try {
      if (selected.system && selected.salonField) {
        const updated = await updateSalon(salonId, {
          [selected.salonField]: body,
        } as Partial<SalonSettings>)
        setSalon(updated)
        setSuccess('Alterações do modelo automático salvas.')
      } else {
        const list = customs.map((t) =>
          t.id === selected.id
            ? { ...t, name, body, category: draftCategory, description: 'Modelo personalizado' }
            : t,
        )
        setCustoms(list)
        persistCustomTemplates(salonId, list)
        setSuccess('Modelo salvo.')
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao salvar.')
    } finally {
      setSaving(false)
    }
  }

  function isEnabled(item: TemplateItem): boolean {
    if (!item.enabledFlag) return true
    return enabledFlags[item.enabledFlag] === true
  }

  async function toggleEnabled(item: TemplateItem) {
    if (!salonId || !item.enabledFlag) return
    const flag = item.enabledFlag
    const next = !isEnabled(item)
    setTogglingFlag(flag)
    setError('')
    setEnabledFlags((prev) => ({ ...prev, [flag]: next }))
    try {
      const updated = await updateSalon(salonId, { [flag]: next } as Partial<SalonSettings>)
      setSalon(updated)
      setEnabledFlags((prev) => ({
        ...prev,
        [flag]:
          flag === 'queueNotifyClient'
            ? updated.queueNotifyClient === true
            : flag === 'whatsappWinbackEnabled'
              ? updated.whatsappWinbackEnabled === true
              : flag.startsWith('autoMsgQueue')
                ? updated[flag] === true
                : updated[flag] !== false,
      }))
      setSuccess(next ? `${item.name} ligada.` : `${item.name} desligada.`)
    } catch (err) {
      setEnabledFlags((prev) => ({ ...prev, [flag]: !next }))
      setError(err instanceof Error ? err.message : 'Falha ao atualizar automação.')
    } finally {
      setTogglingFlag(null)
    }
  }

  if (loading) return <AdminLoading lightMode={lightMode} text="Carregando modelos..." />

  const surface = lightMode ? 'border-slate-200 bg-white' : 'border-slate-700 bg-[#121a2b]'
  const muted = lightMode ? 'text-slate-500' : 'text-slate-400'
  const title = lightMode ? 'text-slate-900' : 'text-white'

  return (
    <div className={`tpl-panel space-y-4 sm:space-y-5${reduceMotion ? ' tpl-reduce' : ''}`}>
      <style>{TPL_MOTION_CSS}</style>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="tpl-enter" style={{ ['--tpl-delay' as string]: '0ms' }}>
          <h3 className={`text-lg font-bold ${title}`}>Modelos de Mensagens</h3>
          <p className={`mt-1 text-sm ${muted}`}>
            Crie, edite e organize mensagens prontas para suas campanhas e automações.
          </p>
        </div>
        <div
          className="flex flex-wrap gap-2 tpl-enter"
          style={{ ['--tpl-delay' as string]: '60ms' }}
        >
          <button
            type="button"
            onClick={() => setHelpOpen((v) => !v)}
            className={`tpl-press inline-flex h-11 items-center gap-1.5 rounded-xl border px-3 text-sm font-semibold tpl-lift ${
              lightMode
                ? 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                : 'border-slate-600 text-slate-200 hover:bg-slate-800'
            }`}
          >
            <CircleHelp className="size-4" />
            Como funciona?
          </button>
          <AdminButton
            type="button"
            onClick={createNew}
            className="tpl-press hover:!brightness-110"
            style={{ background: ACCENT }}
          >
            <Plus className="size-4" />
            Novo modelo
          </AdminButton>
        </div>
      </div>

      {helpOpen ? (
        <div
          className={`tpl-help rounded-xl border px-4 py-3 text-sm ${
            lightMode
              ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
              : 'border-emerald-900/40 bg-emerald-950/20 text-emerald-100'
          }`}
        >
          <p className="font-semibold">Como funciona</p>
          <p className={`mt-1 text-xs sm:text-sm ${lightMode ? 'text-emerald-800' : 'text-emerald-100/90'}`}>
            Modelos do sistema alimentam as automações (lembrete, fila, recuperação). Modelos
            personalizados ficam prontos para campanhas e disparos manuais.
          </p>
          <div className="mt-3 flex items-start gap-2">
            <Lightbulb className="mt-0.5 size-4 shrink-0" />
            <ul className="list-disc space-y-0.5 pl-4 text-xs sm:text-sm">
              <li>Use variáveis para personalizar a mensagem.</li>
              <li>Organize por categorias para facilitar o uso.</li>
              <li>Mantenha uma linguagem clara e objetiva.</li>
            </ul>
          </div>
        </div>
      ) : null}

      <div className="grid grid-cols-2 gap-2 sm:gap-3 xl:grid-cols-4">
        {(
          [
            {
              label: 'Modelos criados',
              shortLabel: 'Modelos',
              value: String(allItems.length),
              Icon: FileText,
              tone: 'sky' as const,
            },
            {
              label: 'Categorias',
              shortLabel: 'Categorias',
              value: String(categoryCount),
              Icon: LayoutTemplate,
              tone: 'amber' as const,
            },
            {
              label: 'Em uso nas automações',
              shortLabel: 'Em automações',
              value: String(automationCount),
              Icon: Sparkles,
              tone: 'brand' as const,
            },
            {
              label: 'Mais utilizado',
              shortLabel: 'Mais usado',
              value: mostUsed,
              Icon: Bell,
              tone: 'violet' as const,
              compact: true,
            },
          ] as const
        ).map((kpi, index) => (
          <div
            key={kpi.label}
            className="tpl-enter min-w-0"
            style={{ ['--tpl-delay' as string]: `${80 + index * 55}ms` }}
          >
            <Kpi
              lightMode={lightMode}
              label={kpi.label}
              shortLabel={kpi.shortLabel}
              value={kpi.value}
              Icon={kpi.Icon}
              tone={kpi.tone}
              compact={'compact' in kpi ? kpi.compact : false}
            />
          </div>
        ))}
      </div>

      {error ? <AdminError message={error} /> : null}
      {success ? (
        <p
          className={`tpl-toast rounded-xl border px-4 py-3 text-sm ${
            lightMode
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
              : 'border-emerald-900/50 bg-emerald-950/30 text-emerald-300'
          }`}
        >
          {success}
        </p>
      ) : null}

      <p className={`text-xs ${muted}`}>
        Em cada modelo automático use o interruptor para ligar ou desligar o disparo (como no menu
        antigo). Personalizados não têm automação.
      </p>

      <div className="grid grid-cols-1 items-start gap-3 sm:gap-4 lg:grid-cols-[minmax(160px,200px)_minmax(0,1fr)]">
        {/* Categorias: chips no mobile, coluna no desktop */}
        <aside className={`rounded-2xl border p-2 sm:p-3 ${surface}`}>
          <p className={`mb-2 px-2 text-[10px] font-bold uppercase tracking-wide sm:text-xs ${muted}`}>
            Categorias
          </p>
          <div className="flex gap-1.5 overflow-x-auto overscroll-x-contain touch-pan-x pb-1 lg:block lg:space-y-1 lg:overflow-visible lg:pb-0">
            {CATEGORIES.map((cat) => {
              const active = category === cat.id
              const count = counts[cat.id]
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setCategory(cat.id)}
                  className={`tpl-cat tpl-press inline-flex shrink-0 items-center justify-between gap-2 rounded-xl px-3 py-2 text-left text-xs font-semibold sm:text-sm lg:flex lg:w-full ${
                    active
                      ? 'text-white'
                      : lightMode
                        ? 'text-slate-700 hover:bg-slate-50'
                        : 'text-slate-300 hover:bg-slate-800'
                  }`}
                  style={active ? { background: ACCENT } : undefined}
                >
                  <span className="min-w-0 truncate">{cat.label}</span>
                  <span className={`shrink-0 text-[10px] sm:text-xs ${active ? 'text-white/80' : muted}`}>
                    ({count})
                  </span>
                </button>
              )
            })}
          </div>
        </aside>

        {/* Lista + editor: empilha no celular, 2 colunas no desktop */}
        <div className="grid min-w-0 gap-4 xl:grid-cols-2 xl:items-start">
          <div className={`rounded-2xl border p-3 sm:p-4 ${surface}`}>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h4 className={`text-sm font-bold ${title}`}>
                Modelos <span className={muted}>({filtered.length})</span>
              </h4>
              <div className="relative min-w-[140px] flex-1">
                <Search className={`pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 ${muted}`} />
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Buscar..."
                  className={`${inputClass(lightMode)} !pl-9`}
                />
              </div>
            </div>

            {/* No mobile: sem scroll interno — a página rola com o dedo (scroll nativo). */}
            <div className="space-y-1.5 md:max-h-[min(520px,70vh)] md:overflow-y-auto md:overscroll-contain md:pr-1">
              {filtered.length === 0 ? (
                <p className={`px-2 py-6 text-center text-sm ${muted}`}>Nenhum modelo nesta categoria.</p>
              ) : (
                filtered.map((item, index) => {
                  const Icon = item.icon
                  const active = selected?.id === item.id
                  const on = isEnabled(item)
                  return (
                    <div
                      key={item.id}
                      className="relative tpl-row"
                      style={{ ['--tpl-delay' as string]: `${Math.min(index, 8) * 35}ms` }}
                    >
                      <div
                        className={`tpl-lift flex w-full items-start gap-2 rounded-xl border px-2.5 py-2 sm:gap-3 sm:px-3 sm:py-2.5 ${
                          active
                            ? ''
                            : lightMode
                              ? 'border-transparent hover:border-slate-200 hover:bg-slate-50'
                              : 'border-transparent hover:border-slate-600 hover:bg-slate-800/60'
                        }`}
                        style={
                          active
                            ? {
                                borderColor: ACCENT,
                                background: accentSoft(10),
                                boxShadow: `0 0 0 1px ${accentSoft(35)}`,
                              }
                            : undefined
                        }
                      >
                        <button
                          type="button"
                          onClick={() => selectTemplate(item.id)}
                          className="flex min-w-0 flex-1 items-start gap-2.5 text-left sm:gap-3"
                        >
                          <span
                            className={`mt-0.5 grid size-9 shrink-0 place-items-center rounded-lg ${
                              active
                                ? 'text-white'
                                : lightMode
                                  ? 'bg-slate-100 text-slate-600'
                                  : 'bg-slate-800 text-slate-300'
                            }`}
                            style={active ? { background: ACCENT } : undefined}
                          >
                            <Icon className="size-4" />
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className={`block truncate text-sm font-semibold ${title}`}>
                              {item.name}
                            </span>
                            <span className={`block truncate text-[11px] ${muted}`}>
                              {item.system
                                ? on
                                  ? 'Automação ligada'
                                  : 'Automação desligada'
                                : item.description}
                            </span>
                          </span>
                        </button>
                        {item.enabledFlag ? (
                          <button
                            type="button"
                            role="switch"
                            aria-checked={on}
                            aria-label={`${item.name}: ${on ? 'ligada' : 'desligada'}`}
                            disabled={togglingFlag === item.enabledFlag}
                            onClick={() => void toggleEnabled(item)}
                            className={`relative mt-1 inline-flex h-6 w-11 shrink-0 items-center rounded-full p-0.5 transition-colors disabled:opacity-50 ${
                              on ? '' : lightMode ? 'bg-slate-300' : 'bg-slate-600'
                            }`}
                            style={on ? { background: ACCENT } : undefined}
                          >
                            <span
                              className={`size-5 rounded-full bg-white shadow transition-transform ${
                                on ? 'translate-x-5' : 'translate-x-0'
                              }`}
                            />
                          </button>
                        ) : null}
                        <button
                          type="button"
                          aria-label="Mais opções"
                          onClick={() => setMenuOpenId((id) => (id === item.id ? null : item.id))}
                          className={`mt-0.5 rounded-lg p-1.5 ${muted} hover:bg-black/5`}
                        >
                          <MoreVertical className="size-4" />
                        </button>
                      </div>
                      {menuOpenId === item.id ? (
                        <div
                          className={`tpl-menu absolute right-2 top-9 z-10 min-w-[140px] rounded-xl border py-1 shadow-lg ${surface}`}
                        >
                          <button
                            type="button"
                            className={`block w-full px-3 py-2 text-left text-xs font-semibold ${title} hover:bg-black/5`}
                            onClick={() => {
                              duplicateItem(item)
                              setMenuOpenId(null)
                            }}
                          >
                            Duplicar
                          </button>
                          {!item.system ? (
                            <button
                              type="button"
                              className="block w-full px-3 py-2 text-left text-xs font-semibold text-rose-600 hover:bg-rose-50"
                              onClick={() => {
                                deleteItem(item.id)
                                setMenuOpenId(null)
                              }}
                            >
                              Excluir
                            </button>
                          ) : null}
                        </div>
                      ) : null}
                    </div>
                  )
                })
              )}
            </div>
          </div>

          {selected ? (
            <div key={selected.id} className={`tpl-editor space-y-4`}>
            <div className={`rounded-2xl border p-4 ${surface}`}>
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <h4 className={`text-sm font-bold ${title}`}>Editar modelo</h4>
                {selected.enabledFlag ? (
                  <div className="flex items-center gap-2">
                    <span className={`text-xs font-semibold ${muted}`}>
                      {isEnabled(selected) ? 'Automação ligada' : 'Automação desligada'}
                    </span>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={isEnabled(selected)}
                      aria-label={`Automação ${selected.name}`}
                      disabled={togglingFlag === selected.enabledFlag}
                      onClick={() => void toggleEnabled(selected)}
                      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full p-0.5 transition-colors disabled:opacity-50 ${
                        isEnabled(selected) ? '' : lightMode ? 'bg-slate-300' : 'bg-slate-600'
                      }`}
                      style={isEnabled(selected) ? { background: ACCENT } : undefined}
                    >
                      <span
                        className={`size-5 rounded-full bg-white shadow transition-transform ${
                          isEnabled(selected) ? 'translate-x-5' : 'translate-x-0'
                        }`}
                      />
                    </button>
                  </div>
                ) : null}
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className={labelClass(lightMode)}>Nome do modelo</label>
                  <input
                    value={draftName}
                    onChange={(e) => setDraftName(e.target.value)}
                    disabled={selected.system}
                    className={inputClass(lightMode)}
                  />
                </div>
                <div>
                  <label className={labelClass(lightMode)}>Categoria</label>
                  <select
                    value={draftCategory}
                    onChange={(e) =>
                      setDraftCategory(e.target.value as Exclude<CategoryId, 'todos'>)
                    }
                    disabled={selected.system}
                    className={inputClass(lightMode)}
                  >
                    {CATEGORIES.filter((c) => c.id !== 'todos').map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="mt-3">
                <div className="mb-1.5 flex items-center justify-between">
                  <label className={labelClass(lightMode)}>Mensagem</label>
                  <span className={`text-[11px] tabular-nums ${charCount > MAX_CHARS ? 'text-rose-500' : muted}`}>
                    {charCount}/{MAX_CHARS}
                  </span>
                </div>
                <textarea
                  ref={textareaRef}
                  value={draftBody}
                  onChange={(e) => setDraftBody(e.target.value.slice(0, MAX_CHARS + 20))}
                  rows={6}
                  className={`${inputClass(lightMode)} min-h-[140px] resize-y`}
                />
              </div>

              <div
                className="mt-3 rounded-xl border p-3"
                style={{
                  borderColor: accentSoft(30),
                  background: accentSoft(8),
                }}
              >
                <p className={`mb-2 text-xs font-semibold ${muted}`}>
                  Variáveis disponíveis (clique para inserir)
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {VARIABLES.map(([token, label]) => (
                    <button
                      key={token}
                      type="button"
                      title={label}
                      onClick={() => insertVariable(token)}
                      className="tpl-chip tpl-lift rounded-full border px-2.5 py-1 font-mono text-[11px] font-semibold"
                      style={{
                        borderColor: accentSoft(40),
                        background: accentSoft(14),
                        color: ACCENT,
                      }}
                    >
                      {token}
                    </button>
                  ))}
                </div>
              </div>

              {/* Prévia compacta (mobile / tablet) */}
              <div
                className={`mt-3 rounded-xl border p-3 xl:hidden ${
                  lightMode ? 'border-slate-200 bg-slate-50' : 'border-slate-600 bg-[#0f1a2a]'
                }`}
              >
                <p className={`mb-2 text-[11px] font-bold uppercase tracking-wide ${muted}`}>
                  Prévia
                </p>
                <div className="mx-auto w-full max-w-[320px]">
                  <div
                    key={`m-${previewTick}`}
                    className="tpl-bubble rounded-lg rounded-tl-none bg-[#dcf8c6] px-3 py-2 text-[12px] leading-relaxed text-slate-800 shadow-sm"
                  >
                    <p className="whitespace-pre-wrap break-words">{preview || '…'}</p>
                    <p className="mt-1 text-right text-[9px] text-slate-500">14:30</p>
                  </div>
                </div>
              </div>

              <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
                {!selected.system ? (
                  <button
                    type="button"
                    onClick={() => deleteItem(selected.id)}
                    className="inline-flex items-center gap-1.5 text-sm font-semibold text-rose-600 hover:text-rose-700"
                  >
                    <Trash2 className="size-3.5" />
                    Excluir modelo
                  </button>
                ) : (
                  <span className={`text-xs ${muted}`}>Modelo do sistema (automação)</span>
                )}
                <div className="flex flex-wrap gap-2">
                  <AdminButton
                    type="button"
                    variant="ghost"
                    onClick={() =>
                      duplicateItem(selected, draftBody, draftName.trim() || selected.name)
                    }
                  >
                    <Copy className="size-3.5" />
                    Duplicar
                  </AdminButton>
                  <AdminButton
                    type="button"
                    disabled={saving}
                    onClick={() => void saveChanges()}
                    className="tpl-press hover:!brightness-110"
                    style={{ background: ACCENT }}
                  >
                    {saving ? 'Salvando…' : 'Salvar alterações'}
                  </AdminButton>
                </div>
              </div>
            </div>

            {/* Mock de celular só em telas largas */}
            <aside className={`hidden rounded-2xl border p-4 xl:block ${surface}`}>
              <p className={`mb-3 text-xs font-bold uppercase tracking-wide ${muted}`}>Prévia</p>
              <div className="mx-auto w-[200px]">
                <div
                  className={`overflow-hidden rounded-[2rem] border-4 shadow-xl ${
                    lightMode ? 'border-slate-800 bg-[#0b141a]' : 'border-slate-600 bg-[#0b141a]'
                  }`}
                >
                  <div className="flex items-center justify-center bg-black py-2">
                    <div className="h-1.5 w-16 rounded-full bg-slate-700" />
                  </div>
                  <div className="bg-[#075e54] px-3 py-2.5">
                    <p className="truncate text-sm font-semibold text-white">{salonName}</p>
                    <p className="text-[10px] text-emerald-100/80">WhatsApp · prévia</p>
                  </div>
                  <div
                    className="min-h-[220px] bg-[url('data:image/svg+xml;utf8,<svg xmlns=%22http://www.w3.org/2000/svg%22 width=%2240%22 height=%2240%22><rect fill=%22%23e5ddd5%22 width=%2240%22 height=%2240%22/><circle fill=%22%23d4cbc3%22 cx=%228%22 cy=%228%22 r=%221.2%22/></svg>')] bg-repeat px-3 py-4"
                  >
                    <div
                      key={previewTick}
                      className="tpl-bubble max-w-[90%] rounded-lg rounded-tl-none bg-white px-3 py-2 text-[12px] leading-relaxed text-slate-800 shadow-sm"
                    >
                      <p className="whitespace-pre-wrap break-words">{preview || '…'}</p>
                      <p className="mt-1 text-right text-[9px] text-slate-400">14:30</p>
                    </div>
                  </div>
                </div>
              </div>
            </aside>
            </div>
          ) : (
            <div className={`rounded-2xl border p-6 text-sm ${surface} ${muted}`}>
              Selecione um modelo na lista para editar ao lado.
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

function Kpi({
  lightMode,
  label,
  shortLabel,
  value,
  Icon,
  tone,
  compact,
}: {
  lightMode: boolean
  label: string
  shortLabel?: string
  value: string
  Icon: typeof FileText
  tone: 'sky' | 'amber' | 'brand' | 'violet'
  compact?: boolean
}) {
  const tones = lightMode
    ? {
        sky: 'bg-sky-100 text-sky-700',
        amber: 'bg-amber-100 text-amber-700',
        brand: '',
        violet: 'bg-violet-100 text-violet-700',
      }
    : {
        sky: 'bg-sky-500/20 text-sky-300',
        amber: 'bg-amber-500/20 text-amber-300',
        brand: '',
        violet: 'bg-violet-500/20 text-violet-300',
      }

  return (
    <div
      className={`tpl-lift h-full rounded-2xl border px-3 py-2.5 sm:px-4 sm:py-3 ${
        lightMode ? 'border-slate-200 bg-white' : 'border-slate-700 bg-[#121a2b]'
      }`}
    >
      <div className="flex items-start gap-2.5 sm:gap-3">
        <span
          className={`grid size-8 shrink-0 place-items-center rounded-xl sm:size-9 ${tones[tone]}`}
          style={
            tone === 'brand'
              ? {
                  background: accentSoft(lightMode ? 14 : 22),
                  color: ACCENT,
                }
              : undefined
          }
          aria-hidden
        >
          <Icon className="size-3.5 sm:size-4" strokeWidth={2.25} />
        </span>
        <div className="min-w-0 flex-1">
          <p
            className={`text-[10px] font-semibold uppercase tracking-wide sm:text-[11px] ${
              lightMode ? 'text-slate-500' : 'text-slate-400'
            }`}
          >
            <span className="sm:hidden">{shortLabel || label}</span>
            <span className="hidden sm:inline">{label}</span>
          </p>
          <p
            className={`mt-0.5 font-bold ${
              compact ? 'truncate text-xs sm:text-sm' : 'text-lg tabular-nums sm:text-xl'
            } ${lightMode ? 'text-slate-900' : 'text-white'}`}
            title={compact ? value : undefined}
          >
            {value}
          </p>
        </div>
      </div>
    </div>
  )
}
