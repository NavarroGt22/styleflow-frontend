'use client'

import { useMemo, useState } from 'react'
import {
  ArrowRight,
  BriefcaseBusiness,
  CalendarDays,
  CalendarX2,
  ChevronDown,
  Contact,
  CreditCard,
  DollarSign,
  LifeBuoy,
  Link2,
  Mail,
  Package,
  Repeat,
  Scissors,
  Search,
  Store,
  Timer,
  Users,
} from 'lucide-react'
import type { AdminTab } from '@/lib/admin/types'

type SalonSubTab = 'general' | 'temas' | 'expediente' | 'comissao' | 'fila'

type HelpTarget =
  | { kind: 'tab'; tab: AdminTab; salonSubTab?: SalonSubTab; label: string }
  | { kind: 'mylink'; label: string }

type HelpTopic = {
  id: string
  icon: typeof Scissors
  title: string
  summary: string
  steps: string[]
  tip?: string
  target?: HelpTarget
}

const SUPPORT_EMAIL = 'meucorteja@gmail.com'

const TOPICS: HelpTopic[] = [
  {
    id: 'meu-link',
    icon: Link2,
    title: 'Meu link',
    summary:
      'É o endereço da sua barbearia (app.meucorteja.com/sua-barbearia). Quem abre vê os serviços, os preços e os barbeiros, e agenda ou entra na fila sem baixar app.',
    steps: [
      'Toque em Meu link, no menu do painel.',
      'Confira se o status está online e escolha a modalidade: só agendamento, fila dinâmica ou o padrão do salão.',
      'Copie o link ou baixe o QR code para o balcão, o cartão ou um adesivo.',
      'Use o texto pronto para mandar no WhatsApp, no Instagram e no Facebook.',
    ],
    tip: 'Coloque o link na bio do Instagram e no status do WhatsApp, onde o cliente já procura a barbearia.',
    target: { kind: 'mylink', label: 'Abrir Meu link' },
  },
  {
    id: 'servicos',
    icon: Scissors,
    title: 'Meus Serviços',
    summary: 'A lista do que a barbearia oferece. É ela que aparece para o cliente no seu link.',
    steps: [
      'Cadastre cada serviço com nome, categoria, preço e duração em minutos.',
      'A duração define quanto tempo o horário ocupa na agenda do barbeiro.',
      'Monte combos (ex.: corte + barba) marcando o que o combo já inclui.',
    ],
    tip: 'Durações certas evitam atraso: um corte de 30 minutos cadastrado como 20 aperta o dia inteiro.',
    target: { kind: 'tab', tab: 'services', label: 'Ir para Meus Serviços' },
  },
  {
    id: 'agenda',
    icon: CalendarDays,
    title: 'Agenda',
    summary:
      'Os horários de toda a equipe por dia ou por semana. Quem agenda pelo link já aparece aqui com serviço, horário e barbeiro.',
    steps: [
      'Alterne entre Dia e Semana e filtre por barbeiro.',
      'Toque num horário para ver serviço, barbeiro e contato do cliente.',
      'Acompanhe o status de cada horário: pendente, confirmado, em atendimento, concluído ou cancelado.',
      'Bloqueie um período (almoço, folga, compromisso) para ninguém agendar nele.',
      'Registre um atendimento de quem chegou sem marcar, com serviços e forma de pagamento.',
    ],
    target: { kind: 'tab', tab: 'agenda', label: 'Ir para a Agenda' },
  },
  {
    id: 'cancelados',
    icon: CalendarX2,
    title: 'Cancelados',
    summary: 'Tudo o que foi desmarcado no dia, e por quem.',
    steps: [
      'Escolha o dia e, se quiser, o barbeiro.',
      'Cada horário mostra a origem: cliente cancelou, não compareceu ou barbearia cancelou.',
    ],
    tip: 'Quem falta sempre pode ir para um grupo na aba Clientes e receber uma mensagem de recuperação.',
    target: { kind: 'tab', tab: 'cancelados', label: 'Ir para Cancelados' },
  },
  {
    id: 'fila',
    icon: Timer,
    title: 'Fila Dinâmica',
    summary:
      'Para quem chega sem horário marcado. O cliente entra na fila pelo celular, vê quantos faltam e é avisado no WhatsApp quando chega a vez.',
    steps: [
      'Abra a fila e defina o horário de abertura, o horário limite para entrar e o limite de clientes na espera.',
      'Adicione na mão quem chegou ao balcão: nome, WhatsApp (opcional) e serviços.',
      'Chame o próximo com um toque. Pause ou feche a fila quando precisar.',
    ],
    tip: 'O QR code fixo da fila no balcão deixa o cliente entrar sozinho, sem ninguém digitar.',
    target: { kind: 'tab', tab: 'fila', label: 'Ir para a Fila' },
  },
  {
    id: 'clientes',
    icon: Contact,
    title: 'Clientes',
    summary: 'Todos os clientes da barbearia, com histórico, grupos de fidelidade e cupons.',
    steps: [
      'Na Lista, procure um cliente e veja os atendimentos dele.',
      'Em Grupos, crie uma escada de fidelidade por quantidade de cortes ou prêmios ganhos.',
      'Em Cupons, crie descontos para campanhas.',
      'Coloque um cliente num plano de assinatura direto pelo cadastro dele.',
    ],
    target: { kind: 'tab', tab: 'clientes', label: 'Ir para Clientes' },
  },
  {
    id: 'assinaturas',
    icon: Repeat,
    title: 'Assinaturas',
    summary: 'Planos mensais de corte: o cliente paga por mês e usa conforme as regras do plano.',
    steps: [
      'Crie o plano com os dias cobertos (ex.: segunda a quinta) e quantos cortes valem no ciclo.',
      'Escolha os serviços e os barbeiros que entram no plano.',
      'Acompanhe quem está em dia, com pagamento pendente, vencido ou cancelado.',
    ],
    tip: 'Assinatura enche os dias fracos da semana: limite o plano a eles.',
    target: { kind: 'tab', tab: 'assinaturas', label: 'Ir para Assinaturas' },
  },
  {
    id: 'financeiro',
    icon: DollarSign,
    title: 'Financeiro',
    summary: 'Quanto a barbearia faturou, por período e por barbeiro.',
    steps: [
      'Escolha o período: hoje, ontem, semana, mês, ano ou o ano passado (para o imposto de renda).',
      'Veja o faturamento de cada barbeiro e a comissão.',
      'O dono usa o Caixa & PDV para vendas no balcão e registrar devoluções.',
    ],
    target: { kind: 'tab', tab: 'financeiro', label: 'Ir para o Financeiro' },
  },
  {
    id: 'equipe',
    icon: Users,
    title: 'Equipe',
    summary: 'Quem trabalha na barbearia e o que cada um pode ver no painel.',
    steps: [
      'Cadastre cada barbeiro com telefone, comissão (%), escala de trabalho e tempo de preparação entre atendimentos.',
      'Use o perfil Atendimento para a recepção: ela vê só a agenda e a fila.',
      'Cada barbeiro entra com o próprio acesso e vê o próprio faturamento.',
    ],
    target: { kind: 'tab', tab: 'equipe', label: 'Ir para a Equipe' },
  },
  {
    id: 'estoque',
    icon: Package,
    title: 'Estoque',
    summary: 'Os produtos que a barbearia vende (pomada, óleo, shampoo) e quanto ainda tem.',
    steps: [
      'Cadastre o produto com preço de venda e quantidade.',
      'O painel avisa o que está com estoque baixo ou zerado.',
      'Faça o reestoque quando chegar mercadoria. Cadastrar e reestocar é só com o dono; a equipe pode vender.',
    ],
    target: { kind: 'tab', tab: 'estoque', label: 'Ir para o Estoque' },
  },
  {
    id: 'crm',
    icon: BriefcaseBusiness,
    title: 'CRM e WhatsApp',
    summary:
      'As mensagens automáticas e as campanhas. As mensagens saem do WhatsApp da própria barbearia.',
    steps: [
      'Conecte o WhatsApp: no celular da barbearia, abra WhatsApp → Aparelhos conectados → Conectar um aparelho → Vincular com número de telefone, e digite o PIN que o painel mostra.',
      'Ligue as mensagens automáticas que quiser: confirmação, lembrete antes do horário, remarcação, cancelamento, recuperação de cliente e os avisos da fila.',
      'Edite os textos em Modelos.',
      'Em Campanhas e Disparos, mande uma mensagem para um grupo de clientes.',
    ],
    tip: 'Deixe o lembrete antes do horário sempre ligado: o cliente que esqueceu é avisado e você evita cadeira vazia.',
    target: { kind: 'tab', tab: 'crm', label: 'Ir para o CRM' },
  },
  {
    id: 'salao',
    icon: Store,
    title: 'Salão',
    summary: 'Os dados e as regras da barbearia.',
    steps: [
      'Dados Gerais: nome, contato e a descrição que aparece no seu link.',
      'Estilo / Temas: cores, logo e capa da página do cliente.',
      'Funcionamento: horário de cada dia, dias fechados, modalidade agenda ou fila e regras de atendimento.',
      'Pagamentos: entrada online no agendamento e comissão de produtos da equipe.',
    ],
    target: { kind: 'tab', tab: 'salao', salonSubTab: 'expediente', label: 'Ir para Funcionamento' },
  },
  {
    id: 'plano',
    icon: CreditCard,
    title: 'Plano e pagamento',
    summary: 'Como funciona o teste grátis e a mensalidade do MeuCorteJá.',
    steps: [
      'Toda conta nova começa com 7 dias do Pro grátis, sem cartão.',
      'Para continuar, escolha o plano (Pro ou Empresa) e pague por PIX. O painel libera sozinho quando o pagamento cai.',
      '3 dias antes do vencimento aparece um aviso com o valor e o PIX.',
      'Se a mensalidade atrasar, o painel e o link pausam até o pagamento. Clientes e horários ficam guardados.',
    ],
  },
]

const FIRST_STEPS: { label: string; target: HelpTarget }[] = [
  { label: 'Ajuste os horários de funcionamento', target: { kind: 'tab', tab: 'salao', salonSubTab: 'expediente', label: 'Funcionamento' } },
  { label: 'Cadastre os serviços e os preços', target: { kind: 'tab', tab: 'services', label: 'Meus Serviços' } },
  { label: 'Cadastre os barbeiros da equipe', target: { kind: 'tab', tab: 'equipe', label: 'Equipe' } },
  { label: 'Conecte o WhatsApp da barbearia', target: { kind: 'tab', tab: 'crm', label: 'CRM' } },
  { label: 'Divulgue o seu link', target: { kind: 'mylink', label: 'Meu link' } },
]

type Props = {
  lightMode?: boolean
  visibleTabIds: AdminTab[]
  canOpenMyLink: boolean
  onNavigateTab: (tab: AdminTab, options?: { salonSubTab?: SalonSubTab }) => void
  onOpenMyLink: () => void
}

function normalize(text: string): string {
  return text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
}

export default function AdminHelpTab({ lightMode, visibleTabIds, canOpenMyLink, onNavigateTab, onOpenMyLink }: Props) {
  const [query, setQuery] = useState('')
  const [openId, setOpenId] = useState<string | null>('meu-link')

  const canReach = (target?: HelpTarget) => {
    if (!target) return true
    if (target.kind === 'mylink') return canOpenMyLink
    return visibleTabIds.includes(target.tab)
  }

  const go = (target: HelpTarget) => {
    if (target.kind === 'mylink') onOpenMyLink()
    else onNavigateTab(target.tab, target.salonSubTab ? { salonSubTab: target.salonSubTab } : undefined)
  }

  const topics = useMemo(() => {
    const available = TOPICS.filter((t) => canReach(t.target))
    const q = normalize(query.trim())
    if (!q) return available
    return available.filter((t) => normalize([t.title, t.summary, ...t.steps, t.tip ?? ''].join(' ')).includes(q))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, visibleTabIds, canOpenMyLink])

  const firstSteps = FIRST_STEPS.filter((s) => canReach(s.target))

  const cardBg = lightMode ? 'border-slate-200 bg-white' : 'border-slate-700 bg-[#1d2a3e]'
  const muted = lightMode ? 'text-slate-500' : 'text-slate-400'
  const title = lightMode ? 'text-slate-900' : 'text-white'
  const body = lightMode ? 'text-slate-700' : 'text-slate-200'
  const inputBg = lightMode
    ? 'border-slate-300 bg-white text-slate-900 placeholder:text-slate-400'
    : 'border-slate-600 bg-[#0b1224] text-white placeholder:text-slate-500'
  const linkBtn =
    'inline-flex min-h-10 items-center gap-2 rounded-lg px-3 text-sm font-semibold text-[var(--brand)] transition hover:bg-[var(--brand)]/10'

  return (
    <div className="animate-in slide-in-from-bottom-4 duration-500">
      <div className="mb-5 mt-2 sm:mb-8 sm:mt-4">
        <p className={`text-xs font-semibold uppercase tracking-wide ${muted}`}>Central de ajuda</p>
        <h1 className={`text-2xl font-bold tracking-tight sm:text-3xl ${title}`}>Como usar o painel</h1>
        <p className={`mt-1 text-sm ${muted}`}>O que cada parte do MeuCorteJá faz e como configurar, passo a passo.</p>
      </div>

      {firstSteps.length >= 3 && !query ? (
        <section className={`mb-6 rounded-2xl border p-5 ${cardBg}`} aria-labelledby="help-first-steps">
          <h2 id="help-first-steps" className={`text-lg font-bold ${title}`}>
            Primeiros passos
          </h2>
          <p className={`mt-0.5 text-sm ${muted}`}>Faça nesta ordem e a barbearia já pode receber clientes pelo link.</p>
          <ol className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {firstSteps.map((step, index) => (
              <li key={step.label}>
                <button
                  type="button"
                  onClick={() => go(step.target)}
                  className={`flex w-full min-h-12 items-center gap-3 rounded-xl border px-3 py-2 text-left text-sm font-medium transition ${
                    lightMode ? 'border-slate-200 hover:bg-slate-50' : 'border-slate-600 hover:bg-[#0b1224]'
                  } ${body}`}
                >
                  <span className="grid size-7 shrink-0 place-items-center rounded-full bg-[var(--brand)] text-xs font-bold text-[#0b1224]">
                    {index + 1}
                  </span>
                  <span className="flex-1">{step.label}</span>
                  <ArrowRight className={`size-4 shrink-0 ${muted}`} aria-hidden="true" />
                </button>
              </li>
            ))}
          </ol>
        </section>
      ) : null}

      <label htmlFor="help-search" className="sr-only">
        Procurar na ajuda
      </label>
      <div className="relative mb-4">
        <Search className={`pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 ${muted}`} aria-hidden="true" />
        <input
          id="help-search"
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Procurar: link, fila, WhatsApp, comissão..."
          className={`h-12 w-full rounded-xl border pl-10 pr-3 text-base outline-none focus:border-[var(--brand)] ${inputBg}`}
        />
      </div>

      {topics.length === 0 ? (
        <div className={`rounded-2xl border border-dashed py-12 text-center ${lightMode ? 'border-slate-300' : 'border-slate-600'}`}>
          <p className={`text-sm font-bold ${title}`}>Nada encontrado para “{query}”.</p>
          <p className={`mx-auto mt-1 max-w-xs text-xs ${muted}`}>Tente outra palavra ou fale com o suporte abaixo.</p>
        </div>
      ) : (
        <ul className="space-y-3">
          {topics.map((topic) => {
            const Icon = topic.icon
            const open = openId === topic.id || Boolean(query.trim())
            const panelId = `help-panel-${topic.id}`
            return (
              <li key={topic.id} className={`rounded-2xl border ${cardBg}`}>
                <button
                  type="button"
                  aria-expanded={open}
                  aria-controls={panelId}
                  onClick={() => setOpenId(openId === topic.id ? null : topic.id)}
                  className="flex w-full items-center gap-3 p-4 text-left"
                >
                  <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-[var(--brand)]/15 text-[var(--brand)]">
                    <Icon className="size-5" aria-hidden="true" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className={`block text-base font-bold ${title}`}>{topic.title}</span>
                    <span className={`mt-0.5 block text-sm ${muted} ${open ? '' : 'line-clamp-1'}`}>{topic.summary}</span>
                  </span>
                  <ChevronDown
                    className={`size-5 shrink-0 transition-transform ${muted} ${open ? 'rotate-180' : ''}`}
                    aria-hidden="true"
                  />
                </button>
                {open ? (
                  <div id={panelId} className="px-4 pb-4 sm:pl-[4.25rem]">
                    <ol className={`list-decimal space-y-1.5 pl-5 text-sm leading-relaxed ${body}`}>
                      {topic.steps.map((step) => (
                        <li key={step}>{step}</li>
                      ))}
                    </ol>
                    {topic.tip ? (
                      <p
                        className={`mt-3 rounded-xl border-l-4 border-[var(--brand)] px-3 py-2 text-sm ${
                          lightMode ? 'bg-slate-50 text-slate-700' : 'bg-[#0b1224] text-slate-200'
                        }`}
                      >
                        <strong className="font-semibold">Dica: </strong>
                        {topic.tip}
                      </p>
                    ) : null}
                    {topic.target ? (
                      <div className="mt-3">
                        <button type="button" onClick={() => go(topic.target!)} className={linkBtn}>
                          {topic.target.label}
                          <ArrowRight className="size-4" aria-hidden="true" />
                        </button>
                      </div>
                    ) : null}
                  </div>
                ) : null}
              </li>
            )
          })}
        </ul>
      )}

      <section className={`mt-6 flex flex-col gap-3 rounded-2xl border p-5 sm:flex-row sm:items-center ${cardBg}`} aria-labelledby="help-support">
        <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-[var(--brand)]/15 text-[var(--brand)]">
          <LifeBuoy className="size-5" aria-hidden="true" />
        </span>
        <div className="flex-1">
          <h2 id="help-support" className={`text-base font-bold ${title}`}>
            Ainda com dúvida?
          </h2>
          <p className={`text-sm ${muted}`}>Fale com o suporte do MeuCorteJá. Diga o nome da barbearia e o que aconteceu.</p>
        </div>
        <a
          href={`mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent('Ajuda com o painel MeuCorteJá')}`}
          className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-[var(--brand)] px-4 text-sm font-bold text-[#0b1224] transition hover:opacity-90"
        >
          <Mail className="size-4" aria-hidden="true" />
          {SUPPORT_EMAIL}
        </a>
      </section>
    </div>
  )
}
