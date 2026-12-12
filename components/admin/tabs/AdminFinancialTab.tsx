'use client'

import {
  CalendarDays,
  ChevronDown,
  Download,
  Lock,
  Scissors,
  ShoppingCart,
  Wallet,
  X,
} from 'lucide-react'
import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  AdminButton,
  AdminEmpty,
  AdminError,
  AdminLoading,
  AdminStat,
  inputClass,
  labelClass,
  sectionClass,
} from '../ui/AdminUi'
import { useConfirm, type ConfirmOptions } from '../ui/useConfirm'
import AdminFinancialOverview from '../financial/AdminFinancialOverview'
import { getSessionUser } from '@/lib/auth'
import type {
  AdminTabProps,
  FinancialDailySeries,
  FinancialDashboard,
  FinancialServicesReport,
  FinancialSummary,
  Product,
  Professional,
} from '@/lib/admin/types'
import {
  closeFinancialRegister,
  fetchFinancialDaily,
  fetchFinancialServices,
  fetchFinancialSummary,
  fetchFinancials,
  fetchProducts,
  fetchProfessionals,
  registerAppointmentRefund,
  sellProduct,
} from '@/lib/admin/api'

const ALL_PROFESSIONALS = '__all__'
const VIEW_STORAGE_KEY = 'admin:financeiro:view'
const AUTO_REFRESH_MS = 2 * 60 * 60 * 1000
const MONTH_SHORT = ['JAN', 'FEV', 'MAR', 'ABR', 'MAI', 'JUN', 'JUL', 'AGO', 'SET', 'OUT', 'NOV', 'DEZ']

function money(value: number) {
  return `R$ ${value.toFixed(2).replace('.', ',')}`
}

function paymentMethodLabel(method?: string | null) {
  switch (String(method || '').toUpperCase()) {
    case 'PIX':
      return 'PIX'
    case 'CREDIT_CARD':
      return 'Cartão crédito'
    case 'DEBIT_CARD':
      return 'Cartão débito'
    case 'CASH':
      return 'Dinheiro'
    default:
      return method || '—'
  }
}

function recordNetAmount(record: { amount: number; netAmount?: number | null }) {
  return record.netAmount != null && Number.isFinite(record.netAmount)
    ? Number(record.netAmount)
    : Number(record.amount) || 0
}

function recordGatewayFee(record: { gatewayFeeAmount?: number | null }) {
  const fee = Number(record.gatewayFeeAmount)
  return Number.isFinite(fee) && fee > 0 ? fee : 0
}

function toYmd(date: Date) {
  // Sempre pelo calendário de São Paulo — toISOString() (UTC) desloca o dia à noite.
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date)
}

function todayYmd() {
  return toYmd(new Date())
}

/** Soma/subtrai dias civis a partir de um YYYY-MM-DD (meio-dia local evita virar o dia). */
function shiftYmd(ymd: string, days: number) {
  const d = new Date(`${ymd}T12:00:00`)
  d.setDate(d.getDate() + days)
  return toYmd(d)
}

/** Últimos 12 meses, do mais antigo para o atual. */
function recentMonths(): { key: string; label: string }[] {
  const now = new Date()
  const list: { key: string; label: string }[] = []
  for (let i = 11; i >= 0; i -= 1) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1)
    const year = d.getFullYear()
    const month = d.getMonth()
    const key = `${year}-${String(month + 1).padStart(2, '0')}`
    const sameYear = year === now.getFullYear()
    list.push({ key, label: sameYear ? MONTH_SHORT[month] : `${MONTH_SHORT[month]} ${String(year).slice(2)}` })
  }
  return list
}

function monthRange(monthKey: string): { from: string; to: string } {
  const [year, month] = monthKey.split('-').map(Number)
  const from = `${monthKey}-01`
  const lastDay = new Date(year, month, 0).getDate()
  return { from, to: `${monthKey}-${String(lastDay).padStart(2, '0')}` }
}

function periodLabel(from: string, to: string): string {
  const fmt = (ymd: string) => new Date(`${ymd}T12:00:00`).toLocaleDateString('pt-BR')
  return from === to ? fmt(from) : `${fmt(from)} a ${fmt(to)}`
}

type PeriodPreset = 'hoje' | 'ontem' | 'semana' | 'mes' | 'sempre' | 'custom'

function rangeForPreset(preset: PeriodPreset): { from?: string; to?: string } {
  const today = todayYmd()
  if (preset === 'sempre') return {}
  if (preset === 'hoje') return { from: today, to: today }
  if (preset === 'ontem') {
    const y = shiftYmd(today, -1)
    return { from: y, to: y }
  }
  if (preset === 'semana') {
    // Segunda → hoje (calendário local a partir do YYYY-MM-DD de SP)
    const d = new Date(`${today}T12:00:00`)
    const day = d.getDay()
    const diff = day === 0 ? 6 : day - 1
    return { from: shiftYmd(today, -diff), to: today }
  }
  if (preset === 'mes') {
    return { from: `${today.slice(0, 7)}-01`, to: today }
  }
  return {}
}

export default function AdminFinancialTab({ salonId, lightMode = false }: AdminTabProps) {
  const { confirm, confirmDialog } = useConfirm(lightMode)
  const sessionUser = getSessionUser()
  const isOwner = sessionUser?.role === 'OWNER' || sessionUser?.role === 'SUPER_ADMIN'

  // A sub-aba escolhida sobrevive a trocar de aba e a recarregar a página.
  // O painel só monta depois do AdminAuthGuard liberar, então ler aqui é seguro.
  const [view, setView] = useState<'faturamento' | 'caixa'>(() => {
    if (typeof window === 'undefined') return 'faturamento'
    return window.localStorage.getItem(VIEW_STORAGE_KEY) === 'caixa' ? 'caixa' : 'faturamento'
  })

  function changeView(next: 'faturamento' | 'caixa') {
    setView(next)
    try {
      window.localStorage.setItem(VIEW_STORAGE_KEY, next)
    } catch {
      /* navegador sem storage: a escolha só não persiste */
    }
  }

  const months = useMemo(recentMonths, [])
  const [monthKey, setMonthKey] = useState(() => months[months.length - 1].key)
  const [professionalId, setProfessionalId] = useState(ALL_PROFESSIONALS)
  const [team, setTeam] = useState<Professional[]>([])

  const [customRange, setCustomRange] = useState<{ from: string; to: string } | null>(null)
  const [filterOpen, setFilterOpen] = useState(false)
  const [professionalPickerOpen, setProfessionalPickerOpen] = useState(false)

  const [summary, setSummary] = useState<FinancialSummary | null>(null)
  const [daily, setDaily] = useState<FinancialDailySeries | null>(null)
  const [servicesReport, setServicesReport] = useState<FinancialServicesReport | null>(null)
  const [reportLoading, setReportLoading] = useState(true)
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null)
  const [reportError, setReportError] = useState('')
  const [generatingPdf, setGeneratingPdf] = useState(false)
  const [refundDialogOpen, setRefundDialogOpen] = useState(false)

  const activeRange = customRange ?? monthRange(monthKey)
  const scopedProfessionalId = professionalId === ALL_PROFESSIONALS ? undefined : professionalId
  const today = todayYmd()
  const chartAlignDay = (() => {
    // Mês corrente: sempre o dia de hoje no calendário de São Paulo.
    if (monthKey === today.slice(0, 7)) return Number(today.slice(8, 10))
    if (customRange) {
      const anchor = customRange.to || customRange.from
      if (anchor?.startsWith(monthKey)) return Number(anchor.slice(8, 10))
    }
    return null
  })()

  const faturamentoPresets: { id: string; label: string; range: () => { from: string; to: string } | null }[] = [
    { id: 'hoje', label: 'Hoje', range: () => ({ from: today, to: today }) },
    {
      id: 'ontem',
      label: 'Ontem',
      range: () => {
        const y = shiftYmd(today, -1)
        return { from: y, to: y }
      },
    },
    {
      id: 'semana',
      label: 'Esta semana',
      range: () => {
        const d = new Date(`${today}T12:00:00`)
        const day = d.getDay()
        const diff = day === 0 ? 6 : day - 1
        return { from: shiftYmd(today, -diff), to: today }
      },
    },
    { id: 'mes', label: 'Este mês', range: () => null },
  ]

  const activeFaturamentoPreset =
    faturamentoPresets.find((preset) => {
      const range = preset.range()
      if (!range) return !customRange
      return customRange?.from === range.from && customRange?.to === range.to
    })?.id ?? (customRange ? 'custom' : 'mes')


  const loadReports = useCallback(async (opts?: { silent?: boolean }) => {
    if (!salonId) {
      setReportLoading(false)
      setReportError('Salão não identificado. Faça login novamente.')
      return
    }
    if (!opts?.silent) setReportLoading(true)
    try {
      const [summaryData, dailyData, servicesData] = await Promise.all([
        fetchFinancialSummary(salonId, { ...activeRange, professionalId: scopedProfessionalId }),
        fetchFinancialDaily(salonId, { month: monthKey, professionalId: scopedProfessionalId }),
        fetchFinancialServices(salonId, { ...activeRange, professionalId: scopedProfessionalId }),
      ])
      setSummary(summaryData)
      setDaily(dailyData)
      setServicesReport(servicesData)
      setUpdatedAt(new Date())
      setReportError('')
    } catch (err) {
      setReportError(err instanceof Error ? err.message : 'Erro ao carregar o faturamento.')
    } finally {
      setReportLoading(false)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [salonId, monthKey, scopedProfessionalId, activeRange.from, activeRange.to])

  useEffect(() => {
    void loadReports()
  }, [loadReports])

  // Recarrega sozinho de 2 em 2 horas, sem spinner e só com a aba visível,
  // para não bater na API com o painel esquecido aberto em outra janela.
  useEffect(() => {
    const interval = window.setInterval(() => {
      if (document.visibilityState === 'visible') void loadReports({ silent: true })
    }, AUTO_REFRESH_MS)
    return () => window.clearInterval(interval)
  }, [loadReports])

  useEffect(() => {
    if (!salonId || !isOwner || team.length) return
    fetchProfessionals(salonId)
      .then(setTeam)
      .catch(() => {
        /* seletor fica só com "toda a barbearia" */
      })
  }, [salonId, isOwner, team.length])

  const scopeLabel = useMemo(() => {
    if (professionalId === ALL_PROFESSIONALS) return isOwner ? 'Balanço da barbearia' : 'Meu balanço'
    return team.find((p) => p.id === professionalId)?.user?.name || 'Profissional'
  }, [professionalId, team, isOwner])

  async function handleGeneratePdf() {
    if (!summary || !salonId) return
    setGeneratingPdf(true)
    try {
      const [{ default: JsPDF }, { default: autoTable }] = await Promise.all([
        import('jspdf'),
        import('jspdf-autotable'),
      ])
      const doc = new JsPDF()
      const title = `Faturamento — ${scopeLabel}`

      doc.setFontSize(16)
      doc.text(title, 14, 18)
      doc.setFontSize(10)
      doc.setTextColor(110)
      doc.text(`Período: ${periodLabel(summary.period.from, summary.period.to)}`, 14, 25)
      doc.text(`Emitido em ${new Date().toLocaleString('pt-BR')}`, 14, 30)
      doc.setTextColor(0)

      const gatewayFees = Number(summary.services.gatewayFees) || 0
      const netAfterGateway =
        summary.services.netAfterGateway != null
          ? Number(summary.services.netAfterGateway)
          : summary.services.gross - gatewayFees

      const cashRows: string[][] = summary.cash
        ? [
            ['Recebido (caixa)', money(summary.cash.totalReceived)],
            ['Reembolsos', money(summary.cash.refundsSum)],
            ['Recebido − reembolsos', money(summary.cash.receivedMinusRefunds)],
            ['Parciais (qtd.)', String(summary.cash.partialCount)],
            ['Saldo em aberto', money(summary.cash.activeBalanceDue)],
          ]
        : []

      autoTable(doc, {
        startY: 38,
        head: [['Resumo', 'Valor']],
        body: [
          ...cashRows,
          ['Valor bruto (serviços)', money(summary.services.gross)],
          ['Taxas gateway (MP)', money(gatewayFees)],
          ['Líquido após gateway', money(netAfterGateway)],
          ['Comissões / líquido barbeiro', money(summary.services.commission)],
          ['Líquido salão (após comissão)', money(summary.services.net)],
          ['Atendimentos', String(summary.services.appointments)],
          ['N/P — produtos do estoque', money(summary.products.revenue)],
          ['Assinaturas — bruto', money(summary.subscriptions?.gross || 0)],
          ['Assinaturas — taxas gateway', money(summary.subscriptions?.gatewayFees || 0)],
          ['Lucro das assinaturas', money(summary.subscriptions?.net || 0)],
          ['Pagamentos de assinatura', String(summary.subscriptions?.count || 0)],
          ['Despesas', money(summary.expenses)],
        ],
      })

      if (daily?.days.some((d) => d.gross > 0)) {
        // Série diária só faz sentido quando o filtro cabe num mês.
        // No anual (IR) o PDF leva o resumo + serviços do período inteiro.
        const sameMonth =
          summary.period.from.slice(0, 7) === summary.period.to.slice(0, 7)
        if (sameMonth) {
          autoTable(doc, {
            head: [['Dia', 'Atendimentos', 'Bruto', 'Líquido', 'N/P']],
            body: daily.days
              .filter((d) => d.gross > 0 || d.products > 0)
              .map((d) => [
                String(d.day),
                String(d.appointments),
                money(d.gross),
                money(d.net),
                money(d.products),
              ]),
          })
        }
      }

      if (servicesReport?.services.length) {
        const showMpFee = servicesReport.services.some((row) => (Number(row.gatewayFees) || 0) > 0)
        autoTable(doc, {
          head: [
            showMpFee
              ? ['Serviço', 'Categoria', 'Qtd.', 'Bruto', 'Taxa MP']
              : ['Serviço', 'Categoria', 'Qtd.', 'Bruto'],
          ],
          body: servicesReport.services.map((row) => {
            const base = [
              row.name,
              row.category || 'Sem categoria',
              String(row.count),
              money(row.gross),
            ]
            if (!showMpFee) return base
            const fee = Number(row.gatewayFees) || 0
            return [...base, fee > 0 ? money(fee) : '—']
          }),
        })
      }

      doc.save(`faturamento-${summary.period.from}-a-${summary.period.to}.pdf`)
    } catch (err) {
      setReportError(err instanceof Error ? err.message : 'Não foi possível gerar o PDF.')
    } finally {
      setGeneratingPdf(false)
    }
  }

  function downloadFaturamentoCsv() {
    if (!summary) return
    const cashRows: string[][] = summary.cash
      ? [
          ['Recebido (caixa)', String(summary.cash.totalReceived)],
          ['Reembolsos', String(summary.cash.refundsSum)],
          ['Recebido − reembolsos', String(summary.cash.receivedMinusRefunds)],
          ['Parciais (qtd.)', String(summary.cash.partialCount)],
          ['Saldo em aberto', String(summary.cash.activeBalanceDue)],
        ]
      : []
    const rows = [
      ['Item', 'Valor'],
      ['Período', periodLabel(summary.period.from, summary.period.to)],
      ['Escopo', scopeLabel],
      ...cashRows,
      ['Serviços — bruto', String(summary.services.gross)],
      ['Serviços — taxas gateway', String(summary.services.gatewayFees || 0)],
      ['Serviços — líquido após gateway', String(summary.services.netAfterGateway ?? summary.services.gross)],
      ['Serviços — líquido do salão', String(summary.services.net)],
      ['Atendimentos', String(summary.services.appointments)],
      ['Assinaturas — bruto', String(summary.subscriptions?.gross || 0)],
      ['Assinaturas — taxas gateway', String(summary.subscriptions?.gatewayFees || 0)],
      ['Lucro das assinaturas', String(summary.subscriptions?.net || 0)],
      ['Pagamentos de assinatura', String(summary.subscriptions?.count || 0)],
      ['Produtos', String(summary.products.revenue)],
      ['Despesas', String(summary.expenses)],
    ]
    const csv = rows.map((row) => row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(',')).join('\n')
    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `faturamento-${summary.period.from}-a-${summary.period.to}.csv`
    link.click()
    URL.revokeObjectURL(url)
  }

  const title = lightMode ? 'text-slate-900' : 'text-white'
  const muted = lightMode ? 'text-slate-500' : 'text-slate-400'
  const cardBorder = lightMode ? 'border-slate-200 bg-white' : 'border-slate-700 bg-[#1d2a3e]'

  return (
    <section className="space-y-4">
      {isOwner ? (
        <div className={`grid grid-cols-2 gap-1 rounded-xl border p-1.5 ${lightMode ? 'border-slate-200 bg-slate-100' : 'border-slate-700 bg-slate-800'}`}>
          {([
            { id: 'caixa', label: 'Caixa & PDV' },
            { id: 'faturamento', label: 'Faturamento' },
          ] as const).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => changeView(item.id)}
              className={`min-h-10 rounded-lg px-3 py-2 text-sm font-bold transition ${
                view === item.id
                  ? lightMode
                    ? 'bg-white shadow-sm'
                    : 'bg-slate-700 text-white shadow-sm'
                  : muted
              }`}
              style={
                view === item.id && lightMode
                  ? { color: 'var(--brand, #008744)' }
                  : undefined
              }
            >
              {item.label}
            </button>
          ))}
        </div>
      ) : null}

      {!isOwner || view === 'faturamento' ? (
        <>
          {reportError ? <AdminError message={reportError} /> : null}
          {reportLoading ? (
            <AdminLoading lightMode={lightMode} text="Carregando financeiro..." />
          ) : summary ? (
            <AdminFinancialOverview
              lightMode={lightMode}
              summary={summary}
              daily={daily}
              servicesReport={servicesReport}
              scopeLabel={scopeLabel}
              periodLabel={periodLabel(summary.period.from, summary.period.to)}
              chartAlignDay={chartAlignDay}
              updatedAt={updatedAt}
              generatingPdf={generatingPdf}
              isOwner={isOwner}
              onRefresh={() => void loadReports({ silent: true })}
              onExportCsv={downloadFaturamentoCsv}
              onExportPdf={() => void handleGeneratePdf()}
              onRefund={() => setRefundDialogOpen(true)}
              onOpenProfessionalPicker={isOwner ? () => setProfessionalPickerOpen(true) : undefined}
              onOpenDateFilter={() => setFilterOpen(true)}
              presets={faturamentoPresets.map((preset) => ({
                id: preset.id,
                label: preset.label,
                selected: activeFaturamentoPreset === preset.id,
                onSelect: () => {
                  const range = preset.range()
                  if (!range) {
                    setCustomRange(null)
                    setMonthKey(today.slice(0, 7))
                    return
                  }
                  setCustomRange(range)
                  setMonthKey(range.to.slice(0, 7))
                },
              }))}
              months={months.map((month) => ({
                key: month.key,
                label: month.label,
                selected: monthKey === month.key && !customRange,
                onSelect: () => {
                  setMonthKey(month.key)
                  setCustomRange(null)
                },
              }))}
            />
          ) : (
            <AdminEmpty lightMode={lightMode} text="Sem dados de faturamento." />
          )}
        </>
      ) : (
        <CashRegisterPanel salonId={salonId} lightMode={lightMode} confirm={confirm} />
      )}

      {filterOpen ? (
        <DateFilterModal
          lightMode={lightMode}
          initial={activeRange}
          onClose={() => setFilterOpen(false)}
          onApply={(range) => {
            setCustomRange(range)
            setFilterOpen(false)
          }}
          onClear={() => {
            setCustomRange(null)
            setFilterOpen(false)
          }}
        />
      ) : null}

      {professionalPickerOpen ? (
        <div className="fixed inset-0 z-[70] flex items-end justify-center sm:items-center">
          <button
            type="button"
            aria-label="Fechar"
            className="absolute inset-0 bg-slate-950/60 backdrop-blur-sm"
            onClick={() => setProfessionalPickerOpen(false)}
          />
          <div
            className={`relative z-[71] max-h-[75vh] w-full overflow-y-auto rounded-t-2xl border p-5 shadow-2xl sm:max-w-md sm:rounded-2xl ${cardBorder}`}
          >
            <div className="mb-4 flex items-start justify-between">
              <div>
                <h3 className={`text-lg font-bold ${title}`}>Balanço</h3>
                <p className={`mt-0.5 text-xs ${muted}`}>De quem você quer ver o faturamento</p>
              </div>
              <button
                type="button"
                aria-label="Fechar"
                onClick={() => setProfessionalPickerOpen(false)}
                className={`grid size-8 place-items-center rounded-lg ${muted}`}
              >
                <X className="size-4" />
              </button>
            </div>
            <div className="space-y-2">
              {[
                { id: ALL_PROFESSIONALS, name: 'Balanço da barbearia', hint: 'Todos os profissionais' },
                ...team.map((p) => ({
                  id: p.id,
                  name: p.user?.name || 'Profissional',
                  hint: `Comissão ${p.commissionRate}%`,
                })),
              ].map((option) => {
                const selected = professionalId === option.id
                return (
                  <button
                    key={option.id}
                    type="button"
                    onClick={() => {
                      setProfessionalId(option.id)
                      setProfessionalPickerOpen(false)
                    }}
                    className={`flex w-full items-center justify-between gap-3 rounded-xl border px-3 py-3 text-left transition ${
                      selected
                        ? 'border-[var(--brand)] bg-[var(--brand)]/10'
                        : lightMode
                          ? 'border-slate-200 hover:bg-slate-50'
                          : 'border-slate-700 hover:bg-slate-800'
                    }`}
                  >
                    <span className="min-w-0">
                      <span className={`block truncate text-sm font-semibold ${title}`}>{option.name}</span>
                      <span className={`block text-[11px] ${muted}`}>{option.hint}</span>
                    </span>
                    <span
                      className={`grid size-5 shrink-0 place-items-center rounded-full border-2 ${
                        selected ? 'border-[var(--brand)]' : lightMode ? 'border-slate-300' : 'border-slate-600'
                      }`}
                    >
                      {selected ? <span className="size-2.5 rounded-full bg-[var(--brand)]" /> : null}
                    </span>
                  </button>
                )
              })}
            </div>
          </div>
        </div>
      ) : null}

      {refundDialogOpen ? (
        <RefundDialog
          lightMode={lightMode}
          onClose={() => setRefundDialogOpen(false)}
          onSuccess={() => {
            setRefundDialogOpen(false)
            void loadReports({ silent: true })
          }}
        />
      ) : null}

      {confirmDialog}
    </section>
  )
}

function defaultRefundedAtLocal() {
  const d = new Date()
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

/** datetime-local → ISO com offset (Zod .datetime()). */
function localDateTimeToIso(value: string) {
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return ''
  return d.toISOString()
}

function reaisToCents(raw: string) {
  const normalized = raw.trim().replace(/\s/g, '').replace(',', '.')
  const reais = Number(normalized)
  if (!Number.isFinite(reais) || reais <= 0) return null
  return Math.round(reais * 100)
}

function RefundDialog({
  lightMode,
  onClose,
  onSuccess,
}: {
  lightMode: boolean
  onClose: () => void
  onSuccess: () => void
}) {
  const idempotencyRef = useRef<string | null>(null)
  const [appointmentId, setAppointmentId] = useState('')
  const [amountReais, setAmountReais] = useState('')
  const [refundedAt, setRefundedAt] = useState(defaultRefundedAtLocal)
  const [notes, setNotes] = useState('')
  const [receiptUrl, setReceiptUrl] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    if (submitting) return

    const id = appointmentId.trim()
    if (!id) {
      setError('Informe o ID do agendamento.')
      return
    }
    const amountCents = reaisToCents(amountReais)
    if (amountCents == null) {
      setError('Informe um valor válido em R$.')
      return
    }
    const refundedAtIso = localDateTimeToIso(refundedAt)
    if (!refundedAtIso) {
      setError('Informe a data/hora da devolução.')
      return
    }

    if (!idempotencyRef.current) {
      idempotencyRef.current = `refund:${id}:${Date.now()}`
    }

    setSubmitting(true)
    setError('')
    try {
      await registerAppointmentRefund(id, {
        amountCents,
        refundedAt: refundedAtIso,
        method: 'PIX',
        notes: notes.trim() || null,
        receiptUrl: receiptUrl.trim() || null,
        idempotencyKey: idempotencyRef.current,
      })
      idempotencyRef.current = null
      onSuccess()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao registrar reembolso.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="fixed inset-0 z-[70] flex items-end justify-center sm:items-center">
      <button
        type="button"
        aria-label="Fechar"
        className="absolute inset-0 bg-slate-950/60 backdrop-blur-sm"
        onClick={onClose}
      />
      <div
        className={`relative z-[71] max-h-[90vh] w-full overflow-y-auto rounded-t-2xl border p-5 shadow-2xl sm:max-w-md sm:rounded-2xl ${
          lightMode ? 'border-slate-200 bg-white' : 'border-slate-700 bg-[#1d2a3e]'
        }`}
      >
        <div className="mb-4 flex items-start justify-between gap-3">
          <div>
            <h3 className={`text-lg font-bold ${lightMode ? 'text-slate-900' : 'text-white'}`}>
              Registrar reembolso realizado
            </h3>
            <p className={`mt-0.5 text-xs ${lightMode ? 'text-slate-500' : 'text-slate-400'}`}>
              Só registra o Pix devolvido fora do Mercado Pago — não estorna no gateway.
            </p>
          </div>
          <button
            type="button"
            aria-label="Fechar"
            onClick={onClose}
            className={`grid size-8 place-items-center rounded-lg ${lightMode ? 'text-slate-500' : 'text-slate-400'}`}
          >
            <X className="size-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3">
          <div>
            <label className={labelClass(lightMode)}>ID do agendamento</label>
            <input
              type="text"
              value={appointmentId}
              onChange={(e) => {
                setAppointmentId(e.target.value)
                idempotencyRef.current = null
              }}
              className={inputClass(lightMode)}
              placeholder="Cole o ID do horário"
              required
              autoComplete="off"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={labelClass(lightMode)}>Valor (R$)</label>
              <input
                type="text"
                inputMode="decimal"
                value={amountReais}
                onChange={(e) => {
                  setAmountReais(e.target.value)
                  idempotencyRef.current = null
                }}
                className={inputClass(lightMode)}
                placeholder="0,00"
                required
              />
            </div>
            <div>
              <label className={labelClass(lightMode)}>Método</label>
              <input type="text" value="PIX" readOnly className={inputClass(lightMode)} />
            </div>
          </div>
          <div>
            <label className={labelClass(lightMode)}>Data/hora da devolução</label>
            <input
              type="datetime-local"
              value={refundedAt}
              onChange={(e) => {
                setRefundedAt(e.target.value)
                idempotencyRef.current = null
              }}
              className={inputClass(lightMode)}
              required
            />
          </div>
          <div>
            <label className={labelClass(lightMode)}>Notas (opcional)</label>
            <textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className={`${inputClass(lightMode)} min-h-[72px] resize-y`}
              maxLength={500}
              rows={3}
            />
          </div>
          <div>
            <label className={labelClass(lightMode)}>URL do comprovante (opcional)</label>
            <input
              type="url"
              value={receiptUrl}
              onChange={(e) => setReceiptUrl(e.target.value)}
              className={inputClass(lightMode)}
              placeholder="https://..."
            />
          </div>

          {error ? <AdminError message={error} /> : null}

          <div className="flex items-center justify-end gap-2 pt-1">
            <AdminButton type="button" variant="ghost" onClick={onClose} className="h-10 px-3 text-xs">
              Cancelar
            </AdminButton>
            <AdminButton type="submit" disabled={submitting} className="h-10 px-3 text-xs">
              {submitting ? 'Registrando...' : 'Registrar reembolso'}
            </AdminButton>
          </div>
        </form>
      </div>
    </div>
  )
}

function DateFilterModal({
  lightMode,
  initial,
  onApply,
  onClear,
  onClose,
}: {
  lightMode: boolean
  initial: { from: string; to: string }
  onApply: (range: { from: string; to: string }) => void
  onClear: () => void
  onClose: () => void
}) {
  const [from, setFrom] = useState(initial.from)
  const [to, setTo] = useState(initial.to)

  const presets = [
    {
      id: 'ontem',
      label: 'Dia anterior',
      range: () => {
        const y = shiftYmd(todayYmd(), -1)
        return { from: y, to: y }
      },
    },
    { id: 'hoje', label: 'Hoje', range: () => ({ from: todayYmd(), to: todayYmd() }) },
    {
      id: 'semana',
      label: 'Últimos 7 dias',
      range: () => ({ from: shiftYmd(todayYmd(), -6), to: todayYmd() }),
    },
    {
      id: 'mes',
      label: 'Últimos 30 dias',
      range: () => ({ from: shiftYmd(todayYmd(), -29), to: todayYmd() }),
    },
    {
      id: 'ano',
      label: 'Este ano',
      range: () => {
        const year = Number(todayYmd().slice(0, 4))
        return { from: `${year}-01-01`, to: todayYmd() }
      },
    },
    {
      id: 'ano-passado',
      label: 'Ano passado (IR)',
      range: () => {
        const year = Number(todayYmd().slice(0, 4)) - 1
        return { from: `${year}-01-01`, to: `${year}-12-31` }
      },
    },
  ]

  const activePresetId =
    presets.find((preset) => {
      const range = preset.range()
      return range.from === from && range.to === to
    })?.id ?? null

  return (
    <div className="fixed inset-0 z-[70] flex items-end justify-center sm:items-center">
      <button type="button" aria-label="Fechar" className="absolute inset-0 bg-slate-950/60 backdrop-blur-sm" onClick={onClose} />
      <div
        className={`relative z-[71] w-full rounded-t-2xl border p-5 shadow-2xl sm:max-w-md sm:rounded-2xl ${
          lightMode ? 'border-slate-200 bg-white' : 'border-slate-700 bg-[#1d2a3e]'
        }`}
      >
        <h3 className={`mb-4 text-lg font-bold ${lightMode ? 'text-slate-900' : 'text-white'}`}>
          Período do balanço
        </h3>

        <div className="mb-4 grid grid-cols-2 gap-2">
          {presets.map((preset) => {
            const selected = activePresetId === preset.id
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => {
                  const range = preset.range()
                  setFrom(range.from)
                  setTo(range.to)
                  // Aplica na hora: sem isso o usuário fechava o modal achando
                  // que o atalho já tinha filtrado, e o balanço seguia no mês.
                  onApply(range)
                }}
                className={`rounded-lg border px-3 py-2 text-xs font-semibold transition ${
                  selected
                    ? 'border-indigo-500 bg-indigo-500/20 text-indigo-200'
                    : lightMode
                      ? 'border-slate-200 text-slate-600'
                      : 'border-slate-600 text-slate-300'
                }`}
              >
                {preset.label}
              </button>
            )
          })}
        </div>

        <p className={`mb-4 text-[11px] leading-relaxed ${lightMode ? 'text-slate-500' : 'text-slate-400'}`}>
          Use <strong className={lightMode ? 'text-slate-700' : 'text-slate-300'}>Ano passado (IR)</strong> para
          baixar o balanço do ano-calendário completo e declarar o imposto de renda.
        </p>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className={labelClass(lightMode)}>De</label>
            <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className={inputClass(lightMode)} />
          </div>
          <div>
            <label className={labelClass(lightMode)}>Até</label>
            <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className={inputClass(lightMode)} />
          </div>
        </div>

        <div className="mt-5 flex items-center justify-end gap-2">
          <AdminButton variant="ghost" onClick={onClear} className="h-10 px-3 text-xs">
            Voltar para o mês
          </AdminButton>
          <AdminButton onClick={() => onApply({ from, to })} disabled={!from || !to} className="h-10 px-3 text-xs">
            Aplicar
          </AdminButton>
        </div>
      </div>
    </div>
  )
}

/** Caixa do dia + PDV: continua exclusivo do dono, como sempre foi. */
function CashRegisterPanel({
  salonId,
  lightMode,
  confirm,
}: {
  salonId?: string
  lightMode: boolean
  confirm: (options: ConfirmOptions | string) => Promise<boolean>
}) {
  const [data, setData] = useState<FinancialDashboard | null>(null)
  const [products, setProducts] = useState<Product[]>([])
  const [team, setTeam] = useState<Professional[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [closing, setClosing] = useState(false)
  const [selling, setSelling] = useState(false)
  const [period, setPeriod] = useState<PeriodPreset>('hoje')
  const [customFrom, setCustomFrom] = useState('')
  const [customTo, setCustomTo] = useState('')
  const [pos, setPos] = useState({ productId: '', professionalId: '', quantity: '1', paymentMethod: 'PIX' })

  const activeRange = useMemo(() => {
    if (period === 'custom') return { from: customFrom || undefined, to: customTo || undefined }
    return rangeForPreset(period)
  }, [period, customFrom, customTo])

  async function load(opts?: { silent?: boolean }) {
    if (!salonId) {
      setLoading(false)
      setError('Salão não identificado. Faça login novamente.')
      return
    }
    if (!opts?.silent) setLoading(true)
    setError('')
    try {
      const range = period === 'custom'
        ? { from: customFrom || undefined, to: customTo || undefined }
        : rangeForPreset(period)
      const [financials, productList, professionals] = await Promise.all([
        fetchFinancials(salonId, range),
        fetchProducts(salonId),
        fetchProfessionals(salonId),
      ])
      setData(financials)
      setProducts(productList.filter((p) => p.isActive !== false))
      setTeam(professionals)
      if (!pos.productId && productList[0]) {
        setPos((current) => ({ ...current, productId: productList[0].id }))
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao carregar financeiro.')
    } finally {
      if (!opts?.silent) setLoading(false)
    }
  }

  useEffect(() => {
    load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [salonId, period, customFrom, customTo])

  const selectedProduct = useMemo(() => products.find((p) => p.id === pos.productId) ?? null, [products, pos.productId])
  const quantity = Math.max(1, Number(pos.quantity) || 1)
  const unitPrice = selectedProduct?.price ?? 0
  const subtotal = unitPrice * quantity

  const presets: { id: PeriodPreset; label: string }[] = [
    { id: 'hoje', label: 'Hoje' },
    { id: 'ontem', label: 'Ontem' },
    { id: 'semana', label: 'Esta semana' },
    { id: 'mes', label: 'Este mês' },
    { id: 'sempre', label: 'Sempre' },
  ]

  function downloadCsv() {
    if (!data) return

    const toRow = (
      tipo: string,
      record: (typeof data.recentRecords)[number],
      descricao: string,
      profissional: string
    ) => {
      const fee = record.isExpense ? 0 : recordGatewayFee(record)
      const liquido = record.isExpense ? Number(record.amount) || 0 : recordNetAmount(record)
      return [
        tipo,
        descricao,
        profissional,
        paymentMethodLabel(record.paymentMethod),
        String(record.amount),
        String(fee),
        String(liquido),
        new Date(record.createdAt).toLocaleString('pt-BR'),
      ]
    }

    const cutRows = data.recentRecords
      .filter((record) => !record.isExpense && record.appointment)
      .map((record) =>
        toRow(
          'Corte',
          record,
          record.appointment?.service?.name || 'Serviço',
          record.appointment?.professional?.user?.name || ''
        )
      )
    const productRows = data.recentRecords
      .filter((record) => !record.isExpense && record.productSale)
      .map((record) =>
        toRow(
          'Produto',
          record,
          record.productSale?.product?.name || 'Produto',
          record.productSale?.professional?.user?.name || ''
        )
      )
    const isSubscription = (record: (typeof data.recentRecords)[number]) =>
      !record.isExpense &&
      !record.appointment &&
      !record.productSale &&
      String(record.description || '').startsWith('Assinatura')

    const subscriptionRows = data.recentRecords.filter(isSubscription).map((record) =>
      toRow('Assinatura', record, record.description || 'Assinatura', '')
    )
    const otherRows = data.recentRecords
      .filter((record) => (record.isExpense || (!record.appointment && !record.productSale)) && !isSubscription(record))
      .map((record) =>
        toRow(
          record.isExpense ? 'Saída' : 'Entrada',
          record,
          record.description ||
            record.appointment?.service?.name ||
            record.productSale?.product?.name ||
            'Movimentação',
          ''
        )
      )

    const income = data.recentRecords.filter((r) => !r.isExpense)
    const subscriptionGross = data.recentRecords.filter(isSubscription).reduce((sum, record) => sum + (Number(record.amount) || 0), 0)
    const subscriptionNet = data.recentRecords.filter(isSubscription).reduce((sum, record) => sum + recordNetAmount(record), 0)
    const gatewayFeesTotal = income.reduce((sum, r) => sum + recordGatewayFee(r), 0)
    const netAfterGatewayTotal = income.reduce((sum, r) => sum + recordNetAmount(r), 0)

    const rows = [
      ['Tipo', 'Descrição', 'Profissional', 'Forma', 'Bruto', 'Taxa gateway', 'Líquido', 'Data'],
      ...cutRows,
      ...productRows,
      ...subscriptionRows,
      ...otherRows,
      [],
      ['Resumo', '', '', '', '', '', '', ''],
      ['Faturamento bruto', '', '', '', String(data.totalRevenue), '', '', ''],
      ['Assinaturas — bruto', '', '', '', String(subscriptionGross), '', '', ''],
      ['Lucro das assinaturas', '', '', '', '', '', String(subscriptionNet), ''],
      ['Taxas Mercado Pago', '', '', '', '', String(gatewayFeesTotal), '', ''],
      ['Líquido após gateway', '', '', '', '', '', String(netAfterGatewayTotal), ''],
      ['Comissões', '', '', '', '', '', String(data.totalCommissions), ''],
      ['Lucro', '', '', '', '', '', String(data.netProfit), ''],
      ['Cortes concluídos (caixa aberto)', '', '', '', '', '', String(data.completedCuts ?? 0), ''],
    ]
    const csv = rows.map((row) => row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(',')).join('\n')
    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `fechamento-caixa-${new Date().toISOString().slice(0, 10)}.csv`
    link.click()
    URL.revokeObjectURL(url)
  }

  async function handleClose() {
    if (!salonId) return
    const ok = await confirm({
      message: 'Fechar o caixa do dia e baixar o relatório? Depois de fechado, as vendas de hoje ficam consolidadas.',
      confirmLabel: 'Sim, fechar caixa',
      danger: false,
    })
    if (!ok) return
    setClosing(true)
    try {
      downloadCsv()
      await closeFinancialRegister(salonId)
      await load({ silent: true })
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao fechar caixa.')
    } finally {
      setClosing(false)
    }
  }

  async function handlePosSale(event: FormEvent) {
    event.preventDefault()
    if (!salonId || !pos.productId) return
    setSelling(true)
    setError('')
    try {
      await sellProduct({
        salonId,
        productId: pos.productId,
        quantity,
        paymentMethod: pos.paymentMethod,
        professionalId: pos.professionalId || null,
      })
      setPos((current) => ({ ...current, quantity: '1' }))
      await load({ silent: true })
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro na venda rápida.')
    } finally {
      setSelling(false)
    }
  }

  const entradas = useMemo(
    () => (data?.recentRecords || []).filter((r) => !r.isExpense).reduce((s, r) => s + (Number(r.amount) || 0), 0),
    [data],
  )
  const saidas = useMemo(
    () => (data?.recentRecords || []).filter((r) => r.isExpense).reduce((s, r) => s + (Number(r.amount) || 0), 0),
    [data],
  )
  const brandChip = {
    borderColor: 'var(--brand, #008744)',
    background: 'color-mix(in srgb, var(--brand, #008744) 14%, transparent)',
    color: 'var(--brand, #008744)',
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex items-start gap-3">
          <div
            className="grid size-10 place-items-center rounded-xl text-white"
            style={{ background: 'var(--brand, #008744)' }}
          >
            <Wallet className="size-5" />
          </div>
          <div>
            <h3 className={`text-lg font-bold ${lightMode ? 'text-slate-900' : 'text-white'}`}>
              Caixa
            </h3>
            <p className={`mt-1 text-sm ${lightMode ? 'text-slate-500' : 'text-slate-400'}`}>
              Controle abertura, fechamento e movimentações do caixa da barbearia.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <AdminButton variant="ghost" onClick={downloadCsv} disabled={!data || loading}>
            <Download className="size-4" />
            Exportar
          </AdminButton>
          <AdminButton
            variant="success"
            onClick={handleClose}
            disabled={closing || loading}
            className="!bg-[var(--brand,#008744)] hover:!brightness-110"
          >
            <Lock className="size-4" />
            {closing ? 'Fechando...' : 'Fechar caixa'}
          </AdminButton>
        </div>
      </div>

      <div className={sectionClass(lightMode)}>
        <div className="mb-3 flex items-center gap-2">
          <CalendarDays className="size-4" style={{ color: 'var(--brand, #008744)' }} />
          <h4 className={`text-sm font-bold ${lightMode ? 'text-slate-900' : 'text-white'}`}>Período</h4>
        </div>
        <div className="mb-3 flex flex-wrap gap-2">
          {presets.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setPeriod(item.id)}
              className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
                period === item.id
                  ? ''
                  : lightMode
                    ? 'border-slate-200 text-slate-600'
                    : 'border-slate-600 text-slate-300'
              }`}
              style={period === item.id ? brandChip : undefined}
            >
              {item.label}
            </button>
          ))}
          <button
            type="button"
            onClick={() => setPeriod('custom')}
            className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
              period === 'custom'
                ? ''
                : lightMode
                  ? 'border-slate-200 text-slate-600'
                  : 'border-slate-600 text-slate-300'
            }`}
            style={period === 'custom' ? brandChip : undefined}
          >
            Personalizado
          </button>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className={labelClass(lightMode)}>Data inicial</label>
            <input
              type="date"
              value={period === 'custom' ? customFrom : activeRange.from || ''}
              onChange={(e) => {
                setPeriod('custom')
                setCustomFrom(e.target.value)
              }}
              className={inputClass(lightMode)}
            />
          </div>
          <div>
            <label className={labelClass(lightMode)}>Data final</label>
            <input
              type="date"
              value={period === 'custom' ? customTo : activeRange.to || ''}
              onChange={(e) => {
                setPeriod('custom')
                setCustomTo(e.target.value)
              }}
              className={inputClass(lightMode)}
            />
          </div>
        </div>
      </div>

      {error ? <AdminError message={error} /> : null}

      {loading ? (
        <AdminLoading lightMode={lightMode} />
      ) : data ? (
        <div className="grid gap-4 lg:grid-cols-[1.4fr_0.8fr]">
          <div className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
              <AdminStat lightMode={lightMode} label="Saldo / faturamento" value={money(data.totalRevenue)} />
              <AdminStat lightMode={lightMode} label="Entradas no período" value={money(entradas)} tone="success" />
              <AdminStat lightMode={lightMode} label="Saídas no período" value={money(saidas)} tone="danger" />
              <AdminStat lightMode={lightMode} label="Lucro líquido" value={money(data.netProfit)} tone="success" />
              <AdminStat lightMode={lightMode} label="Cortes concluídos" value={String(data.completedCuts ?? 0)} />
            </div>

            <div className={sectionClass(lightMode)}>
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <h4 className={`text-sm font-bold ${lightMode ? 'text-slate-900' : 'text-white'}`}>
                  Movimentações do caixa
                </h4>
                <span
                  className="rounded-full px-2.5 py-0.5 text-[11px] font-semibold text-white"
                  style={{ background: 'var(--brand, #008744)' }}
                >
                  Aberto
                </span>
              </div>
              {data.recentRecords.length ? (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[560px] text-left text-sm">
                    <thead>
                      <tr
                        className={`border-b text-[11px] uppercase tracking-wide ${
                          lightMode ? 'border-slate-200 text-slate-500' : 'border-slate-700 text-slate-400'
                        }`}
                      >
                        <th className="px-2 py-2 font-semibold">Data</th>
                        <th className="px-2 py-2 font-semibold">Descrição</th>
                        <th className="px-2 py-2 font-semibold">Categoria</th>
                        <th className="px-2 py-2 font-semibold">Pagamento</th>
                        <th className="px-2 py-2 font-semibold text-right">Valor</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.recentRecords.slice(0, 20).map((record) => {
                        const isProduct = Boolean(record.productSale)
                        const isCut = Boolean(record.appointment)
                        const isSub =
                          !record.isExpense &&
                          !record.appointment &&
                          !record.productSale &&
                          String(record.description || '').startsWith('Assinatura')
                        const category = record.isExpense
                          ? 'Despesa'
                          : isCut
                            ? 'Atendimento'
                            : isProduct
                              ? 'Produto'
                              : isSub
                                ? 'Assinatura'
                                : 'Entrada'
                        const catClass =
                          category === 'Atendimento'
                            ? 'bg-emerald-50 text-emerald-700'
                            : category === 'Produto'
                              ? 'bg-sky-50 text-sky-700'
                              : category === 'Despesa'
                                ? 'bg-rose-50 text-rose-700'
                                : 'bg-violet-50 text-violet-700'
                        const serviceName =
                          record.appointment?.service?.name ||
                          record.productSale?.product?.name ||
                          record.description ||
                          'Movimentação'
                        const barberName =
                          record.appointment?.professional?.user?.name ||
                          record.productSale?.professional?.user?.name ||
                          null
                        return (
                          <tr
                            key={record.id}
                            className={`border-b last:border-0 ${
                              lightMode ? 'border-slate-100' : 'border-slate-800'
                            }`}
                          >
                            <td
                              className={`whitespace-nowrap px-2 py-2.5 text-xs ${
                                lightMode ? 'text-slate-500' : 'text-slate-400'
                              }`}
                            >
                              {new Date(record.createdAt).toLocaleString('pt-BR', {
                                day: '2-digit',
                                month: '2-digit',
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                            </td>
                            <td className="px-2 py-2.5">
                              <p className={`font-medium ${lightMode ? 'text-slate-800' : 'text-slate-100'}`}>
                                {serviceName}
                              </p>
                              {barberName ? (
                                <p className={`text-[11px] ${lightMode ? 'text-slate-500' : 'text-slate-400'}`}>
                                  {barberName}
                                </p>
                              ) : null}
                            </td>
                            <td className="px-2 py-2.5">
                              <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${catClass}`}>
                                {category}
                              </span>
                            </td>
                            <td className={`px-2 py-2.5 text-xs ${lightMode ? 'text-slate-600' : 'text-slate-300'}`}>
                              {paymentMethodLabel(record.paymentMethod)}
                            </td>
                            <td
                              className={`px-2 py-2.5 text-right font-semibold tabular-nums ${
                                record.isExpense ? 'text-rose-500' : 'text-emerald-600'
                              }`}
                            >
                              {record.isExpense ? '−' : '+'}
                              {money(record.amount)}
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                  {data.recentRecords.length > 20 ? (
                    <p className={`mt-2 text-xs ${lightMode ? 'text-slate-500' : 'text-slate-400'}`}>
                      Mostrando 20 de {data.recentRecords.length}. O CSV inclui todos.
                    </p>
                  ) : null}
                </div>
              ) : (
                <AdminEmpty lightMode={lightMode} text="Nenhum valor no período selecionado." />
              )}
            </div>
          </div>

          <aside className={sectionClass(lightMode)}>
            <div className="mb-4 flex items-start gap-3">
              <span
                className="grid size-10 place-items-center rounded-xl text-white"
                style={{ background: 'var(--brand, #008744)' }}
              >
                <ShoppingCart className="size-5" />
              </span>
              <div>
                <h4 className={`text-sm font-bold ${lightMode ? 'text-slate-900' : 'text-white'}`}>
                  Caixa rápido (PDV)
                </h4>
                <p className={`text-xs ${lightMode ? 'text-slate-500' : 'text-slate-400'}`}>
                  Venda expressa de balcão
                </p>
              </div>
            </div>

            <form onSubmit={handlePosSale} className="space-y-3">
              <div>
                <label className={labelClass(lightMode)}>Produto</label>
                <select
                  value={pos.productId}
                  onChange={(e) => setPos({ ...pos, productId: e.target.value })}
                  className={inputClass(lightMode)}
                  required
                >
                  <option value="">Selecione um produto</option>
                  {products.map((product) => (
                    <option key={product.id} value={product.id}>
                      {product.name} · {money(product.price)}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className={labelClass(lightMode)}>Vendedor / Barbeiro (opcional)</label>
                <select
                  value={pos.professionalId}
                  onChange={(e) => setPos({ ...pos, professionalId: e.target.value })}
                  className={inputClass(lightMode)}
                >
                  <option value="">Sem comissão / Salão</option>
                  {team.map((member) => (
                    <option key={member.id} value={member.id}>
                      {member.user?.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className={labelClass(lightMode)}>Quantidade</label>
                  <input
                    type="number"
                    min="1"
                    value={pos.quantity}
                    onChange={(e) => setPos({ ...pos, quantity: e.target.value })}
                    className={inputClass(lightMode)}
                  />
                </div>
                <div>
                  <label className={labelClass(lightMode)}>Pagamento</label>
                  <select
                    value={pos.paymentMethod}
                    onChange={(e) => setPos({ ...pos, paymentMethod: e.target.value })}
                    className={inputClass(lightMode)}
                  >
                    <option value="PIX">PIX</option>
                    <option value="CASH">Dinheiro</option>
                    <option value="CREDIT_CARD">Crédito</option>
                    <option value="DEBIT_CARD">Débito</option>
                  </select>
                </div>
              </div>

              <div className={`rounded-xl border p-3 text-sm ${lightMode ? 'border-slate-200 bg-slate-50' : 'border-slate-600'}`}>
                <p className={lightMode ? 'text-slate-500' : 'text-slate-400'}>Preço unitário: {money(unitPrice)}</p>
                <p className={`mt-1 font-bold ${lightMode ? 'text-slate-900' : 'text-white'}`}>
                  Subtotal: {money(subtotal)}
                </p>
              </div>

              <AdminButton
                type="submit"
                variant="success"
                disabled={selling || !pos.productId}
                className="w-full !bg-[var(--brand,#008744)] hover:!brightness-110"
              >
                <Scissors className="size-4" />
                {selling ? 'Confirmando...' : 'Confirmar venda rápida'}
              </AdminButton>
            </form>
          </aside>
        </div>
      ) : (
        <AdminEmpty lightMode={lightMode} text="Sem dados financeiros." />
      )}
    </div>
  )
}
