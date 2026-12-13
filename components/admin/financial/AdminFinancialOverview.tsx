'use client'

import { useMemo, useState } from 'react'
import { Download, FileText, RefreshCw, Undo2 } from 'lucide-react'
import type {
  FinancialDailySeries,
  FinancialServicesReport,
  FinancialSummary,
} from '@/lib/admin/types'
import FinancialDailyChart from '../FinancialDailyChart'

/** Segue a cor/tema do salão (AdminPageShell → --brand). */
const ACCENT = 'var(--brand, #d5a85c)'
const CHART_MODE_KEY = 'admin:financeiro:chartMode'
const DONUT_COLORS = [
  'var(--brand, #d5a85c)',
  '#10b981',
  '#f59e0b',
  '#38bdf8',
  '#f43f5e',
  '#a78bfa',
]

function readChartMode(): 'diario' | 'semanal' {
  if (typeof window === 'undefined') return 'semanal'
  try {
    return window.localStorage.getItem(CHART_MODE_KEY) === 'diario' ? 'diario' : 'semanal'
  } catch {
    return 'semanal'
  }
}

type Props = {
  lightMode?: boolean
  summary: FinancialSummary
  daily: FinancialDailySeries | null
  servicesReport: FinancialServicesReport | null
  scopeLabel: string
  periodLabel: string
  chartAlignDay?: number | null
  updatedAt: Date | null
  generatingPdf: boolean
  isOwner: boolean
  onRefresh: () => void
  onExportCsv: () => void
  onExportPdf: () => void
  onRefund: () => void
  onOpenProfessionalPicker?: () => void
  onOpenDateFilter?: () => void
  presets: { id: string; label: string; selected: boolean; onSelect: () => void }[]
  months: { key: string; label: string; selected: boolean; onSelect: () => void }[]
}

function money(value: number) {
  return value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
}

function weekBuckets(daily: FinancialDailySeries | null) {
  if (!daily?.days.length) return []
  const buckets: { label: string; gross: number; appointments: number }[] = []
  let current: { start: string; end: string; gross: number; appointments: number } | null = null

  for (const day of daily.days) {
    const d = new Date(`${day.date}T12:00:00`)
    const weekday = d.getDay()
    const mondayOffset = weekday === 0 ? -6 : 1 - weekday
    const monday = new Date(d)
    monday.setDate(d.getDate() + mondayOffset)
    const sunday = new Date(monday)
    sunday.setDate(monday.getDate() + 6)
    const start = monday.toISOString().slice(0, 10)
    if (!current || current.start !== start) {
      if (current) {
        buckets.push({
          label: `${current.start.slice(8, 10)}–${current.end.slice(8, 10)}`,
          gross: current.gross,
          appointments: current.appointments,
        })
      }
      current = {
        start,
        end: sunday.toISOString().slice(0, 10),
        gross: day.gross,
        appointments: day.appointments,
      }
    } else {
      current.gross += day.gross
      current.appointments += day.appointments
      current.end = day.date
    }
  }
  if (current) {
    buckets.push({
      label: `${current.start.slice(8, 10)}–${current.end.slice(8, 10)}`,
      gross: current.gross,
      appointments: current.appointments,
    })
  }
  return buckets.slice(-4)
}

export default function AdminFinancialOverview({
  lightMode = false,
  summary,
  daily,
  servicesReport,
  scopeLabel,
  periodLabel,
  chartAlignDay = null,
  updatedAt,
  generatingPdf,
  isOwner,
  onRefresh,
  onExportCsv,
  onExportPdf,
  onRefund,
  onOpenProfessionalPicker,
  onOpenDateFilter,
  presets,
  months,
}: Props) {
  const [chartMode, setChartMode] = useState<'diario' | 'semanal'>(readChartMode)

  function changeChartMode(next: 'diario' | 'semanal') {
    setChartMode(next)
    try {
      window.localStorage.setItem(CHART_MODE_KEY, next)
    } catch {
      /* sem storage: só não persiste */
    }
  }

  const title = lightMode ? 'text-slate-900' : 'text-white'
  const muted = lightMode ? 'text-slate-500' : 'text-slate-400'
  const card = lightMode ? 'border-slate-200 bg-white' : 'border-slate-700 bg-slate-900/60'

  const revenue = summary.cash?.totalReceived ?? summary.services.gross
  const appointments = summary.services.appointments
  const ticket = appointments > 0 ? summary.services.gross / appointments : 0
  const weeks = useMemo(() => weekBuckets(daily), [daily])

  const serviceSlices = useMemo(() => {
    const rows = [...(servicesReport?.services || [])].sort((a, b) => b.count - a.count)
    const top = rows.slice(0, 4)
    const rest = rows.slice(4)
    const otherCount = rest.reduce((sum, row) => sum + row.count, 0)
    const otherGross = rest.reduce((sum, row) => sum + row.gross, 0)
    const items = top.map((row) => ({ name: row.name, count: row.count, gross: row.gross }))
    if (otherCount > 0) items.push({ name: 'Outros', count: otherCount, gross: otherGross })
    const total = items.reduce((sum, row) => sum + row.count, 0) || 1
    return items.map((row, index) => ({
      ...row,
      pct: (row.count / total) * 100,
      color: DONUT_COLORS[index % DONUT_COLORS.length],
    }))
  }, [servicesReport])

  const servicesGross = useMemo(
    () => serviceSlices.reduce((sum, slice) => sum + slice.gross, 0),
    [serviceSlices],
  )
  const topSlice = serviceSlices[0] ?? null

  const donutGradient = useMemo(() => {
    if (!serviceSlices.length) {
      // Anel vazio com contraste no tema escuro (antes sumia no card).
      const track = lightMode ? '#e2e8f0' : '#475569'
      const mark = lightMode ? '#cbd5e1' : '#64748b'
      return `conic-gradient(${mark} 0% 8%, ${track} 8% 100%)`
    }
    let cursor = 0
    const parts = serviceSlices.map((slice) => {
      const start = cursor
      cursor += slice.pct
      return `${slice.color} ${start}% ${cursor}%`
    })
    return `conic-gradient(${parts.join(', ')})`
  }, [serviceSlices, lightMode])

  const barbers = servicesReport?.byProfessional || []
  const maxGross = Math.max(...weeks.map((w) => w.gross), 1)

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h3 className={`text-2xl font-bold tracking-tight sm:text-3xl ${title}`}>Financeiro</h3>
          <p className={`mt-1 text-sm ${muted}`}>
            Acompanhe o faturamento e o desempenho da sua barbearia.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onRefresh}
            className={`inline-flex h-10 items-center gap-1.5 rounded-xl border px-3 text-xs font-semibold ${
              lightMode ? 'border-slate-300 bg-white text-slate-700' : 'border-slate-600 text-slate-200'
            }`}
          >
            <RefreshCw className="size-3.5" />
            {updatedAt
              ? `Atualizado ${updatedAt.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`
              : 'Atualizar'}
          </button>
          <button
            type="button"
            onClick={onExportCsv}
            className={`inline-flex h-10 items-center gap-1.5 rounded-xl border px-3 text-sm font-semibold ${
              lightMode ? 'border-slate-300 bg-white text-slate-700' : 'border-slate-600 text-slate-200'
            }`}
          >
            <Download className="size-4" /> Exportar dados
          </button>
          <button
            type="button"
            onClick={onExportPdf}
            disabled={generatingPdf}
            className="inline-flex h-10 items-center gap-1.5 rounded-xl px-3 text-sm font-bold text-slate-900 disabled:opacity-60"
            style={{ backgroundColor: ACCENT }}
          >
            <FileText className="size-4" />
            {generatingPdf ? 'Gerando...' : 'PDF'}
          </button>
        </div>
      </div>

      <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1 scrollbar-none">
        {months.map((month) => (
          <button
            key={month.key}
            type="button"
            onClick={month.onSelect}
            className={`shrink-0 rounded-lg px-3.5 py-2 text-xs font-bold uppercase tracking-wide transition ${
              month.selected
                ? 'text-slate-900 shadow-md'
                : lightMode
                  ? 'border border-slate-200 text-slate-600'
                  : 'border border-slate-600 text-slate-300'
            }`}
            style={month.selected ? { backgroundColor: ACCENT } : undefined}
          >
            {month.label}
          </button>
        ))}
      </div>

      {/* Período curto — sempre visível (Hoje / Semana / Mês) */}
      <div
        className={`grid grid-cols-2 gap-1.5 rounded-xl border p-1.5 sm:inline-flex sm:grid-cols-none ${
          lightMode ? 'border-slate-200 bg-slate-50' : 'border-slate-600 bg-[#142035]'
        }`}
        role="group"
        aria-label="Período do faturamento"
      >
        {presets.map((preset) => (
          <button
            key={preset.id}
            type="button"
            onClick={preset.onSelect}
            className={`min-h-10 rounded-lg px-3 py-2 text-xs font-bold transition sm:min-h-0 sm:py-1.5 ${
              preset.selected
                ? 'text-slate-900 shadow-sm'
                : lightMode
                  ? 'text-slate-600 hover:bg-white'
                  : 'text-slate-300 hover:bg-slate-800/80'
            }`}
            style={preset.selected ? { backgroundColor: ACCENT } : undefined}
          >
            {preset.label}
          </button>
        ))}
        {onOpenDateFilter ? (
          <button
            type="button"
            onClick={onOpenDateFilter}
            className={`min-h-10 rounded-lg border px-3 py-2 text-xs font-semibold sm:min-h-0 sm:py-1.5 ${
              lightMode ? 'border-slate-200 text-slate-600' : 'border-slate-600 text-slate-300'
            }`}
          >
            Personalizado
          </button>
        ) : null}
      </div>

      <div className="flex flex-wrap gap-2">
        {isOwner && onOpenProfessionalPicker ? (
          <button
            type="button"
            onClick={onOpenProfessionalPicker}
            className={`rounded-lg border px-3 py-1.5 text-xs font-semibold ${
              lightMode ? 'border-slate-200 text-slate-600' : 'border-slate-600 text-slate-300'
            }`}
          >
            {scopeLabel}
          </button>
        ) : null}
        <button
          type="button"
          onClick={onRefund}
          className={`inline-flex items-center gap-1 rounded-lg border px-3 py-1.5 text-xs font-semibold ${
            lightMode ? 'border-slate-200 text-slate-600' : 'border-slate-600 text-slate-300'
          }`}
        >
          <Undo2 className="size-3.5" /> Reembolso
        </button>
      </div>

      <p className={`text-xs leading-relaxed ${muted}`}>Período: {periodLabel}</p>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        {[
          ['Faturamento', money(revenue), 'Recebido no período'],
          ['Atendimentos', String(appointments), 'Serviços concluídos'],
          ['Ticket médio', money(ticket), 'Por atendimento'],
          ['Líquido salão', money(summary.services.net), 'Após comissão'],
          ['Assinaturas', money(summary.subscriptions?.net || 0), `${summary.subscriptions?.count || 0} pagamentos`],
        ].map(([label, value, hint]) => (
          <div key={label} className={`rounded-2xl border p-4 shadow-sm ${card}`}>
            <p className={`text-xs font-semibold ${muted}`}>{label}</p>
            <p className={`mt-2 text-2xl font-bold tabular-nums sm:text-3xl ${title}`}>{value}</p>
            <p className={`mt-1 text-[11px] ${muted}`}>{hint}</p>
          </div>
        ))}
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.4fr)_minmax(280px,1fr)]">
        <div className={`rounded-2xl border p-4 shadow-sm sm:p-5 ${card}`}>
          <h4 className={`text-base font-bold ${title}`}>Faturamento por período</h4>
          <div
            className={`mt-3 grid grid-cols-2 gap-1 rounded-xl border p-1 ${
              lightMode ? 'border-slate-200 bg-slate-50' : 'border-slate-600 bg-[#142035]'
            }`}
            role="group"
            aria-label="Visão do gráfico"
          >
            {(['diario', 'semanal'] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => changeChartMode(mode)}
                className={`min-h-10 rounded-lg px-3 py-2 text-xs font-bold transition ${
                  chartMode === mode ? 'text-slate-900 shadow-sm' : muted
                }`}
                style={chartMode === mode ? { backgroundColor: ACCENT } : undefined}
              >
                {mode === 'diario' ? 'Diário' : 'Semanal'}
              </button>
            ))}
          </div>
          <div className="mb-4 mt-4 flex flex-wrap items-end gap-x-2 gap-y-1">
            <p className={`text-2xl font-bold tabular-nums sm:text-3xl ${title}`}>{money(revenue)}</p>
            <p className={`pb-0.5 text-xs leading-relaxed ${muted}`}>{scopeLabel}</p>
          </div>

          {chartMode === 'diario' && daily ? (
            <FinancialDailyChart
              days={daily.days}
              lightMode={lightMode}
              brandColor={ACCENT}
              alignToDay={chartAlignDay}
              daysAhead={7}
            />
          ) : weeks.length ? (
            <div className="space-y-3">
              {weeks.map((week) => (
                <div key={week.label}>
                  <div className="mb-1 flex items-center justify-between text-xs">
                    <span className={muted}>{week.label}</span>
                    <span className={`font-bold tabular-nums ${title}`}>{money(week.gross)}</span>
                  </div>
                  <div className={`h-2 overflow-hidden rounded-full ${lightMode ? 'bg-slate-100' : 'bg-slate-800'}`}>
                    <div
                      className="h-full rounded-full"
                      style={{
                        width: `${Math.max(4, (week.gross / maxGross) * 100)}%`,
                        backgroundColor: ACCENT,
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className={`text-sm ${muted}`}>Sem movimento no período.</p>
          )}
        </div>

        <div className={`rounded-2xl border p-4 shadow-sm sm:p-5 ${card}`}>
          <h4 className={`text-base font-bold ${title}`}>Resumo dos serviços</h4>
          <p className={`mt-1 text-xs leading-relaxed ${muted}`}>
            Participação e faturamento por tipo de atendimento
          </p>
          <div className="mt-5 flex flex-col items-center gap-5">
            <div
              className="relative mx-auto flex size-44 shrink-0 items-center justify-center rounded-full"
              style={{ background: donutGradient }}
              aria-label={`${appointments} atendimentos no período`}
            >
              <div
                className={`flex size-[7.25rem] flex-col items-center justify-center rounded-full text-center shadow-inner ${
                  lightMode ? 'bg-white' : 'bg-[#0f1a2c]'
                }`}
              >
                <p className={`text-3xl font-bold tabular-nums leading-none ${title}`}>{appointments}</p>
                <p className={`mt-1.5 px-2 text-[10px] leading-snug ${muted}`}>
                  {appointments === 1 ? 'atendimento' : 'atendimentos'}
                </p>
              </div>
            </div>
            <ul className="w-full space-y-2.5">
              {serviceSlices.length ? (
                serviceSlices.map((slice) => (
                  <li key={slice.name} className="flex items-start justify-between gap-2 text-sm">
                    <span className="flex min-w-0 items-start gap-2">
                      <span
                        className="mt-1.5 size-2.5 shrink-0 rounded-full"
                        style={{ backgroundColor: slice.color }}
                      />
                      <span className="min-w-0">
                        <span className={`block break-words font-semibold leading-snug ${title}`}>
                          {slice.name}
                        </span>
                        <span className={`block text-[11px] tabular-nums ${muted}`}>
                          {slice.count}× · {money(slice.gross)}
                        </span>
                      </span>
                    </span>
                    <span
                      className="shrink-0 rounded-full px-2 py-0.5 text-[11px] font-bold tabular-nums text-slate-900"
                      style={{ backgroundColor: `color-mix(in srgb, ${slice.color} 35%, white)` }}
                    >
                      {Math.round(slice.pct)}%
                    </span>
                  </li>
                ))
              ) : (
                <li className={`text-center text-sm leading-relaxed ${muted}`}>
                  Nenhum serviço no período.
                </li>
              )}
            </ul>
          </div>

          {serviceSlices.length ? (
            <div className="mt-4 grid grid-cols-2 gap-2">
              <div
                className={`rounded-xl border px-3 py-2.5 ${
                  lightMode ? 'border-slate-200 bg-slate-50' : 'border-slate-700 bg-slate-800/50'
                }`}
              >
                <p className={`text-[10px] font-semibold uppercase tracking-wide ${muted}`}>
                  Faturamento serviços
                </p>
                <p className={`mt-1 text-sm font-bold tabular-nums ${title}`}>{money(servicesGross)}</p>
              </div>
              <div
                className={`rounded-xl border px-3 py-2.5 ${
                  lightMode ? 'border-slate-200 bg-slate-50' : 'border-slate-700 bg-slate-800/50'
                }`}
              >
                <p className={`text-[10px] font-semibold uppercase tracking-wide ${muted}`}>
                  {topSlice ? 'Mais pedido' : 'Ticket médio'}
                </p>
                <p className={`mt-1 truncate text-sm font-bold ${title}`}>
                  {topSlice ? topSlice.name : money(ticket)}
                </p>
                {topSlice ? (
                  <p className={`text-[10px] tabular-nums ${muted}`}>
                    {Math.round(topSlice.pct)}% · {money(topSlice.gross)}
                  </p>
                ) : null}
              </div>
            </div>
          ) : null}
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <div className={`rounded-2xl border p-4 shadow-sm sm:p-5 ${card}`}>
          <h4 className={`text-base font-bold ${title}`}>Desempenho por barbeiro</h4>
          <p className={`mt-1 text-xs ${muted}`}>Receita e ticket médio por profissional</p>
          {barbers.length ? (
            <div className="mt-4 overflow-x-auto">
              <table className="w-full min-w-[420px] text-sm">
                <thead>
                  <tr className={`border-b text-left text-[11px] font-bold uppercase tracking-wide ${muted}`}>
                    <th className="pb-2 pr-3">Barbeiro</th>
                    <th className="pb-2 pr-3">Atendimentos</th>
                    <th className="pb-2 pr-3">Faturamento</th>
                    <th className="pb-2">Ticket médio</th>
                  </tr>
                </thead>
                <tbody>
                  {barbers.map((row) => (
                    <tr key={row.professionalId} className={`border-b last:border-0 ${lightMode ? 'border-slate-100' : 'border-slate-800'}`}>
                      <td className={`py-3 pr-3 font-semibold ${title}`}>{row.name}</td>
                      <td className={`py-3 pr-3 tabular-nums ${muted}`}>{row.count}</td>
                      <td className={`py-3 pr-3 font-semibold tabular-nums ${title}`}>{money(row.gross)}</td>
                      <td className={`py-3 tabular-nums ${muted}`}>
                        {money(row.count > 0 ? row.gross / row.count : 0)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className={`mt-4 text-sm ${muted}`}>Sem dados por barbeiro no período.</p>
          )}
        </div>

        <div className={`rounded-2xl border p-4 shadow-sm sm:p-5 ${card}`}>
          <h4 className={`text-base font-bold ${title}`}>Caixa do período</h4>
          <p className={`mt-1 text-xs ${muted}`}>Recebido, reembolsos e saldo em aberto</p>
          {summary.cash ? (
            <div className="mt-4 grid grid-cols-2 gap-3">
              {[
                ['Recebido', money(summary.cash.totalReceived)],
                ['Reembolsos', money(summary.cash.refundsSum)],
                ['Recebido − reembolsos', money(summary.cash.receivedMinusRefunds)],
                ['Saldo em aberto', money(summary.cash.activeBalanceDue)],
              ].map(([label, value]) => (
                <div
                  key={label}
                  className={`rounded-xl border p-3 ${lightMode ? 'border-slate-200 bg-slate-50' : 'border-slate-700 bg-slate-800/50'}`}
                >
                  <p className={`text-[11px] ${muted}`}>{label}</p>
                  <p className={`mt-1 text-lg font-bold tabular-nums ${title}`}>{value}</p>
                </div>
              ))}
            </div>
          ) : (
            <p className={`mt-4 text-sm ${muted}`}>Sem métricas de caixa neste período.</p>
          )}
          <div className={`mt-4 rounded-xl border px-3 py-3 ${lightMode ? 'border-violet-200 bg-violet-50' : 'border-violet-500/30 bg-violet-950/20'}`}>
            <p className={`text-xs font-bold ${lightMode ? 'text-violet-900' : 'text-violet-200'}`}>
              Assinaturas
            </p>
            <p className={`mt-1 text-xl font-bold ${title}`}>{money(summary.subscriptions?.net || 0)}</p>
            <p className={`mt-1 text-[11px] ${muted}`}>
              Bruto {money(summary.subscriptions?.gross || 0)} · {summary.subscriptions?.count || 0} pagamentos
            </p>
          </div>
        </div>
      </div>
    </div>
  )
}
