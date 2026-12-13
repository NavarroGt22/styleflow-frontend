'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import type { FinancialDailyPoint } from '@/lib/admin/types'

type Props = {
  days: FinancialDailyPoint[]
  lightMode?: boolean
  brandColor?: string
  /** Dia do mês para alinhar o scroll inicial (ex.: 17). Sem valor = primeiro dia. */
  alignToDay?: number | null
  /** Quantos dias à frente do alinhamento entram na janela inicial. */
  daysAhead?: number
}

const BAR_WIDTH = 26
const BAR_GAP = 12
const CHART_HEIGHT = 150
const WEEKDAYS = ['DOM', 'SEG', 'TER', 'QUA', 'QUI', 'SEX', 'SÁB']

function money(value: number) {
  return `R$ ${value.toFixed(2).replace('.', ',')}`
}

function weekdayOf(ymd: string) {
  return WEEKDAYS[new Date(`${ymd}T12:00:00`).getDay()]
}

function shiftYmd(ymd: string, days: number): string {
  const d = new Date(`${ymd}T12:00:00`)
  d.setDate(d.getDate() + days)
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

function emptyPoint(ymd: string): FinancialDailyPoint {
  return {
    day: Number(ymd.slice(8, 10)),
    date: ymd,
    appointments: 0,
    gross: 0,
    net: 0,
    products: 0,
    barbers: [],
  }
}

/**
 * Mantém o histórico do mês e corta o futuro em "hoje + N dias".
 * Se o horizonte cruzar o mês, completa com dias zerados do mês seguinte.
 */
function buildWindow(days: FinancialDailyPoint[], focusDay: number | null, daysAhead: number) {
  if (!days.length || !focusDay) return days

  const focus = days.find((d) => d.day === focusDay)
  if (!focus) return days

  const horizon = shiftYmd(focus.date, daysAhead)
  const byDate = new Map(days.map((d) => [d.date, d]))
  const result: FinancialDailyPoint[] = days.filter((d) => d.date <= horizon)

  let cursor = days[days.length - 1]?.date ?? focus.date
  while (cursor < horizon) {
    cursor = shiftYmd(cursor, 1)
    if (byDate.has(cursor) || result.some((d) => d.date === cursor)) continue
    result.push(emptyPoint(cursor))
  }

  return result
}

export default function FinancialDailyChart({
  days,
  lightMode = false,
  brandColor = '#d5a85c',
  alignToDay = null,
  daysAhead = 7,
}: Props) {
  const [activeDate, setActiveDate] = useState<string | null>(null)
  const containerRef = useRef<HTMLDivElement>(null)
  const scrollerRef = useRef<HTMLDivElement>(null)

  const chartDays = useMemo(
    () => buildWindow(days, alignToDay, daysAhead),
    [days, alignToDay, daysAhead],
  )

  const hasRevenue = chartDays.some((d) => d.gross > 0)
  const maxGross = Math.max(...chartDays.map((d) => d.gross), 1)
  const active = chartDays.find((d) => d.date === activeDate) ?? null
  const focusDate = alignToDay ? chartDays.find((d) => d.day === alignToDay)?.date ?? null : null
  const monthKey = days[0]?.date?.slice(0, 7) ?? ''

  useEffect(() => {
    if (activeDate === null) return
    function onPointerDown(event: PointerEvent) {
      if (!containerRef.current?.contains(event.target as Node)) setActiveDate(null)
    }
    document.addEventListener('pointerdown', onPointerDown)
    return () => document.removeEventListener('pointerdown', onPointerDown)
  }, [activeDate])

  // Abre com o dia atual na esquerda: os 7 dias à frente ficam na viewport.
  // scrollLeft por índice — scrollIntoView em <g>/<rect> do SVG falha no mobile.
  useEffect(() => {
    if (!hasRevenue || !focusDate || chartDays.length === 0) return
    const scroller = scrollerRef.current
    if (!scroller) return

    const focusIndex = chartDays.findIndex((d) => d.date === focusDate)
    if (focusIndex < 0) return

    let cancelled = false
    let attempts = 0

    const align = () => {
      if (cancelled) return
      attempts += 1
      if (scroller.clientWidth < 40) {
        if (attempts < 16) window.setTimeout(align, 40)
        return
      }
      const step = BAR_WIDTH + BAR_GAP
      const maxScroll = Math.max(0, scroller.scrollWidth - scroller.clientWidth)
      scroller.scrollLeft = Math.min(focusIndex * step, maxScroll)
      setActiveDate(focusDate)
    }

    const id = window.requestAnimationFrame(() => align())
    return () => {
      cancelled = true
      window.cancelAnimationFrame(id)
    }
  }, [chartDays, focusDate, monthKey, hasRevenue])

  const muted = lightMode ? 'text-slate-500' : 'text-slate-400'
  const emptyBar = lightMode ? '#cbd5e1' : '#64748b'
  const axisFill = lightMode ? '#64748b' : '#94a3b8'

  return (
    <div ref={containerRef} className="relative space-y-3">
      {active ? (
        <div
          className={`rounded-xl border px-3 py-2.5 text-xs shadow-lg ${
            lightMode ? 'border-slate-200 bg-white' : 'border-slate-600 bg-[#0f1a2c]'
          }`}
        >
          <p className="font-bold" style={{ color: brandColor }}>
            {weekdayOf(active.date)}, dia {active.day}
          </p>
          <p className={`mt-1 ${muted}`}>
            {active.appointments} atendimento{active.appointments === 1 ? '' : 's'}
          </p>
          {active.barbers && active.barbers.length > 0 ? (
            <div className={`mt-1.5 space-y-0.5 ${muted}`}>
              {active.barbers.map((b) => (
                <p key={b.name}>
                  {b.name}: {b.appointments} · {money(b.gross)}
                </p>
              ))}
            </div>
          ) : null}
          <p className={muted}>Bruto: {money(active.gross)}</p>
          <p className="font-semibold text-emerald-500">Líquido: {money(active.net)}</p>
          <p className={muted}>N/P (produtos): {money(active.products)}</p>
        </div>
      ) : hasRevenue ? (
        <p className={`text-[11px] leading-relaxed ${muted}`}>
          Toque numa barra para ver o resumo do dia. Arraste o gráfico para ver outros dias.
        </p>
      ) : null}

      {!hasRevenue ? (
        <div
          className={`flex min-h-[168px] flex-col items-center justify-center rounded-xl border border-dashed px-4 py-8 text-center ${
            lightMode ? 'border-slate-200 bg-slate-50' : 'border-slate-600 bg-[#142035]/60'
          }`}
        >
          <p className={`text-sm font-semibold ${lightMode ? 'text-slate-700' : 'text-slate-200'}`}>
            Sem faturamento neste período
          </p>
          <p className={`mt-1.5 max-w-[260px] text-[11px] leading-relaxed ${muted}`}>
            Quando houver atendimentos pagos, as barras aparecem aqui por dia.
          </p>
        </div>
      ) : (
        <div
          ref={scrollerRef}
          className="-mx-1 overflow-x-auto overscroll-x-contain px-1 pb-1 scrollbar-none [-webkit-overflow-scrolling:touch]"
        >
          <svg
            role="img"
            aria-label="Faturamento por dia do mês"
            width={chartDays.length * (BAR_WIDTH + BAR_GAP)}
            height={CHART_HEIGHT + 38}
            className="block"
          >
            {/* Linha de base para as barras não “sumirem” no fundo escuro */}
            <line
              x1={0}
              y1={CHART_HEIGHT}
              x2={chartDays.length * (BAR_WIDTH + BAR_GAP)}
              y2={CHART_HEIGHT}
              stroke={lightMode ? '#e2e8f0' : '#475569'}
              strokeWidth={1}
            />
            {chartDays.map((point, index) => {
              const height =
                point.gross > 0
                  ? Math.max((point.gross / maxGross) * CHART_HEIGHT, 8)
                  : 8
              const x = index * (BAR_WIDTH + BAR_GAP)
              const y = CHART_HEIGHT - height
              const selected = activeDate === point.date
              const isToday = focusDate === point.date
              return (
                <g
                  key={point.date}
                  data-chart-date={point.date}
                  data-chart-day={point.day}
                  className="cursor-pointer"
                  onClick={() => setActiveDate(selected ? null : point.date)}
                >
                  <rect
                    x={x - BAR_GAP / 2}
                    y={0}
                    width={BAR_WIDTH + BAR_GAP}
                    height={CHART_HEIGHT + 32}
                    fill="transparent"
                  />
                  <rect
                    x={x}
                    y={y}
                    width={BAR_WIDTH}
                    height={height}
                    rx={6}
                    fill={point.gross > 0 ? brandColor : emptyBar}
                    opacity={point.gross > 0 ? (selected || activeDate === null ? 1 : 0.45) : 0.55}
                    className="transition-opacity"
                  />
                  {isToday ? (
                    <rect
                      x={x - 2}
                      y={CHART_HEIGHT + 4}
                      width={BAR_WIDTH + 4}
                      height={2}
                      rx={1}
                      fill={brandColor}
                    />
                  ) : null}
                  <text
                    x={x + BAR_WIDTH / 2}
                    y={CHART_HEIGHT + 16}
                    textAnchor="middle"
                    fontSize={11}
                    fontWeight={selected || isToday ? 700 : 500}
                    fill={selected || isToday ? brandColor : axisFill}
                  >
                    {point.day}
                  </text>
                  <text
                    x={x + BAR_WIDTH / 2}
                    y={CHART_HEIGHT + 29}
                    textAnchor="middle"
                    fontSize={8}
                    fontWeight={700}
                    letterSpacing={0.3}
                    fill={selected || isToday ? brandColor : lightMode ? '#94a3b8' : '#64748b'}
                  >
                    {weekdayOf(point.date)}
                  </text>
                </g>
              )
            })}
          </svg>
        </div>
      )}
    </div>
  )
}
