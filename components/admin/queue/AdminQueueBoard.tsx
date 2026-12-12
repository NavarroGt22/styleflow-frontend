'use client'

import {
  ArrowDown,
  ArrowUp,
  Pause,
  Play,
  Plus,
  Settings,
  SkipForward,
} from 'lucide-react'
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import type { QueueEntry, QueueSession } from '@/lib/admin/types'

/** Segue a cor/tema do salão (AdminPageShell → --brand). */
const ACCENT = 'var(--brand, #d5a85c)'

type Props = {
  lightMode?: boolean
  session: QueueSession
  waiting: QueueEntry[]
  activeEntry: QueueEntry | null
  queuePaused: boolean
  queueClosed: boolean
  working: boolean
  professionalName?: string
  openTime?: string | null
  entryCutoffTime?: string | null
  maxWaiting?: number | null
  onAddClient: () => void
  onPause: () => void
  onResume: () => void
  onCloseQueue: () => void
  onReopenQueue: () => void
  onCallNext: () => void
  onFinishActive: () => void
  onSkip: (entryId: string) => void
  onReorder: (entryId: string, newPosition: number) => void
  onOpenSettings?: () => void
  whatsappBadge?: (entryId: string) => ReactNode
  entryName: (entry: QueueEntry) => string
  entryService: (entry: QueueEntry) => string
  entryDuration: (entry: QueueEntry) => number
}

function QueueTimer({ startedAt }: { startedAt?: string | null }) {
  const [elapsed, setElapsed] = useState('00:00')
  useEffect(() => {
    if (!startedAt) return
    const start = new Date(startedAt).getTime()
    const tick = () => {
      const diff = Math.max(0, Math.floor((Date.now() - start) / 1000))
      const m = String(Math.floor(diff / 60)).padStart(2, '0')
      const s = String(diff % 60).padStart(2, '0')
      setElapsed(`${m}:${s}`)
    }
    tick()
    const id = setInterval(tick, 1000)
    return () => clearInterval(id)
  }, [startedAt])
  return <span className="font-mono text-lg font-bold tabular-nums">{elapsed}</span>
}

function remainingMinutes(entry: QueueEntry, durationMin: number) {
  if (!entry.actualStart) return durationMin
  const elapsed = Math.floor((Date.now() - new Date(entry.actualStart).getTime()) / 60000)
  return Math.max(0, durationMin - elapsed)
}

function formatEta(totalMin: number) {
  if (totalMin < 60) return `~ ${totalMin} min`
  const h = Math.floor(totalMin / 60)
  const m = totalMin % 60
  return m ? `~ ${h}h ${m}min` : `~ ${h}h`
}

export default function AdminQueueBoard({
  lightMode = false,
  session,
  waiting,
  activeEntry,
  queuePaused,
  queueClosed,
  working,
  professionalName,
  openTime,
  entryCutoffTime,
  maxWaiting,
  onAddClient,
  onPause,
  onResume,
  onCloseQueue,
  onReopenQueue,
  onCallNext,
  onFinishActive,
  onSkip,
  onReorder,
  onOpenSettings,
  whatsappBadge,
  entryName,
  entryService,
  entryDuration,
}: Props) {
  const title = lightMode ? 'text-slate-900' : 'text-white'
  const muted = lightMode ? 'text-slate-500' : 'text-slate-400'
  const card = lightMode ? 'border-slate-200 bg-white' : 'border-slate-700 bg-slate-900/60'
  const queueOpen = !queueClosed && !queuePaused

  const completedToday = useMemo(
    () =>
      (session.entries ?? []).filter((e) =>
        ['COMPLETED', 'DONE', 'FINISHED'].includes(String(e.status || '').toUpperCase()),
      ).length,
    [session.entries],
  )

  const avgMinutes = useMemo(() => {
    const durations = (session.entries ?? [])
      .filter((e) => e.status === 'WAITING' || e.status === 'IN_PROGRESS' || e.status === 'COMPLETED')
      .map((e) => entryDuration(e))
    if (!durations.length) return 0
    return Math.round(durations.reduce((a, b) => a + b, 0) / durations.length)
  }, [session.entries, entryDuration])

  const estimatedTotal = useMemo(() => {
    const waitSum = waiting.reduce((sum, e) => sum + entryDuration(e), 0)
    const activeLeft = activeEntry ? remainingMinutes(activeEntry, entryDuration(activeEntry)) : 0
    return waitSum + activeLeft
  }, [waiting, activeEntry, entryDuration])

  const activeDuration = activeEntry ? entryDuration(activeEntry) : 0
  const activeLeft = activeEntry ? remainingMinutes(activeEntry, activeDuration) : 0
  const activeProgress =
    activeEntry && activeDuration > 0 ? Math.min(100, ((activeDuration - activeLeft) / activeDuration) * 100) : 0

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className={`text-2xl font-bold tracking-tight sm:text-3xl ${title}`}>Fila Dinâmica</h2>
            {queuePaused ? (
              <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-[10px] font-bold uppercase text-amber-800">
                Pausada
              </span>
            ) : null}
            {queueClosed ? (
              <span className="rounded-full bg-rose-100 px-2.5 py-0.5 text-[10px] font-bold uppercase text-rose-800">
                Fechada
              </span>
            ) : null}
          </div>
          <p className={`mt-1 max-w-2xl text-sm ${muted}`}>
            Organize os atendimentos por ordem de chegada e mantenha seus clientes informados em tempo real.
            {professionalName ? ` · ${professionalName}` : ''}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div
            className={`inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-bold ${
              queueOpen
                ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                : lightMode
                  ? 'border-slate-200 bg-slate-50 text-slate-600'
                  : 'border-slate-600 text-slate-300'
            }`}
          >
            <span className={`size-2 rounded-full ${queueOpen ? 'bg-emerald-500' : 'bg-slate-400'}`} />
            {queueOpen ? 'Fila aberta' : queuePaused ? 'Fila pausada' : 'Fila fechada'}
          </div>
          {queuePaused ? (
            <button
              type="button"
              disabled={working}
              onClick={onResume}
              className="inline-flex h-10 items-center gap-1.5 rounded-xl px-3 text-sm font-bold text-slate-900"
              style={{ backgroundColor: ACCENT }}
            >
              <Play className="size-4" /> Retomar
            </button>
          ) : (
            <button
              type="button"
              disabled={working || !session}
              onClick={onPause}
              className={`inline-flex h-10 items-center gap-1.5 rounded-xl border px-3 text-sm font-semibold ${
                lightMode ? 'border-slate-300 bg-white text-slate-700' : 'border-slate-600 text-slate-200'
              }`}
            >
              <Pause className="size-4" /> Pausar fila
            </button>
          )}
          {queueClosed ? (
            <button
              type="button"
              disabled={working}
              onClick={onReopenQueue}
              className={`inline-flex h-10 items-center gap-1.5 rounded-xl border px-3 text-sm font-semibold ${
                lightMode ? 'border-slate-300 bg-white' : 'border-slate-600'
              }`}
            >
              Reabrir
            </button>
          ) : (
            <button
              type="button"
              disabled={working}
              onClick={onCloseQueue}
              className={`inline-flex h-10 items-center gap-1.5 rounded-xl border px-3 text-sm font-semibold ${
                lightMode ? 'border-rose-200 text-rose-700' : 'border-rose-500/40 text-rose-300'
              }`}
            >
              Fechar
            </button>
          )}
          {onOpenSettings ? (
            <button
              type="button"
              onClick={onOpenSettings}
              className={`inline-flex h-10 items-center gap-1.5 rounded-xl border px-3 text-sm font-semibold ${
                lightMode ? 'border-slate-300 bg-white text-slate-700' : 'border-slate-600 text-slate-200'
              }`}
            >
              <Settings className="size-4" /> Configurações
            </button>
          ) : null}
        </div>
      </div>

      {/* KPIs + em atendimento ao lado do tempo estimado */}
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        {[
          ['Na fila', String(waiting.length)],
          ['Atendidos hoje', String(completedToday)],
          ['Tempo médio', avgMinutes ? `${avgMinutes} min` : '—'],
          ['Tempo estimado (final)', estimatedTotal ? formatEta(estimatedTotal) : '—'],
        ].map(([label, value]) => (
          <div key={label} className={`rounded-2xl border p-4 shadow-sm ${card}`}>
            <p className={`text-xs font-semibold ${muted}`}>{label}</p>
            <p className={`mt-2 text-2xl font-bold tabular-nums ${title}`}>{value}</p>
          </div>
        ))}

        <div className={`rounded-2xl border p-4 shadow-sm sm:col-span-2 xl:col-span-1 ${card}`}>
          <p className={`text-[10px] font-bold uppercase tracking-[0.14em] ${muted}`}>Em atendimento agora</p>
          {activeEntry ? (
            <div className="mt-2 space-y-2">
              <div>
                <p className={`truncate font-bold ${title}`}>{entryName(activeEntry)}</p>
                <p className={`truncate text-xs ${muted}`}>{entryService(activeEntry)}</p>
              </div>
              <div className="flex items-center justify-between text-xs">
                <span className={muted}>{activeLeft} min rest.</span>
                <QueueTimer startedAt={activeEntry.actualStart} />
              </div>
              <div className={`h-1.5 overflow-hidden rounded-full ${lightMode ? 'bg-slate-100' : 'bg-slate-800'}`}>
                <div
                  className="h-full rounded-full transition-all"
                  style={{ width: `${activeProgress}%`, backgroundColor: ACCENT }}
                />
              </div>
              <button
                type="button"
                onClick={onFinishActive}
                className="inline-flex h-9 w-full items-center justify-center rounded-xl text-xs font-bold text-slate-900"
                style={{ backgroundColor: ACCENT }}
              >
                Finalizar & Cobrar
              </button>
            </div>
          ) : (
            <p className={`mt-2 text-sm ${muted}`}>
              {queuePaused ? 'Fila pausada.' : 'Ninguém em andamento.'}
            </p>
          )}
        </div>
      </div>

      {/* Chamar próximo acima da ordem */}
      <div className={`rounded-2xl border p-4 shadow-sm ${card}`}>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className={`text-[10px] font-bold uppercase tracking-[0.14em] ${muted}`}>Ação principal</p>
            <p className={`mt-1 text-sm ${muted}`}>
              {activeEntry
                ? 'Finalize o atual ou cobre e chame o próximo.'
                : waiting.length
                  ? `Próximo: ${entryName(waiting[0])}`
                  : 'Ninguém na espera para chamar.'}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={working || queuePaused || (!activeEntry && !waiting.length)}
              onClick={onCallNext}
              className="inline-flex h-11 min-w-[160px] items-center justify-center gap-1.5 rounded-xl px-4 text-sm font-bold text-slate-900 disabled:opacity-50"
              style={{ backgroundColor: ACCENT }}
            >
              <Play className="size-4" /> Chamar próximo
            </button>
            {activeEntry ? (
              <button
                type="button"
                disabled={working || queuePaused}
                onClick={onCallNext}
                className={`inline-flex h-11 items-center justify-center gap-1.5 rounded-xl border px-3 text-sm font-semibold disabled:opacity-50 ${
                  lightMode ? 'border-slate-200 text-slate-700' : 'border-slate-600 text-slate-200'
                }`}
              >
                <SkipForward className="size-4" /> Cobrar & chamar
              </button>
            ) : null}
            {activeEntry ? (
              <button
                type="button"
                onClick={() => onSkip(activeEntry.id)}
                className={`inline-flex h-11 items-center justify-center rounded-xl border px-3 text-sm font-semibold text-rose-600 ${
                  lightMode ? 'border-rose-200' : 'border-rose-500/40'
                }`}
              >
                Ausente
              </button>
            ) : null}
          </div>
        </div>
        {(openTime || entryCutoffTime || maxWaiting != null) && (
          <p className={`mt-3 border-t pt-3 text-[11px] ${muted} ${lightMode ? 'border-slate-100' : 'border-slate-800'}`}>
            {openTime ? `Abertura ${openTime}` : null}
            {openTime && (entryCutoffTime || maxWaiting != null) ? ' · ' : null}
            {entryCutoffTime ? `Entrada até ${entryCutoffTime}` : null}
            {entryCutoffTime && maxWaiting != null ? ' · ' : null}
            {maxWaiting != null ? `Limite ${maxWaiting} na espera` : null}
          </p>
        )}
      </div>

      <div className={`rounded-2xl border shadow-sm ${card}`}>
        <div className="flex items-center justify-between gap-2 border-b px-4 py-3">
          <div>
            <h3 className={`font-bold ${title}`}>Ordem da fila</h3>
            <p className={`text-xs ${muted}`}>
              {waiting.length} na espera
              {maxWaiting != null ? ` · máx. ${maxWaiting}` : ''}
            </p>
          </div>
          <button
            type="button"
            disabled={working || queueClosed || queuePaused}
            onClick={onAddClient}
            className="inline-flex h-9 items-center gap-1 rounded-xl px-3 text-xs font-bold text-slate-900 disabled:opacity-50"
            style={{ backgroundColor: ACCENT }}
          >
            <Plus className="size-3.5" /> Adicionar cliente
          </button>
        </div>
        {!waiting.length ? (
          <p className={`p-6 text-sm ${muted}`}>Nenhum cliente aguardando.</p>
        ) : (
          <ul className={`divide-y ${lightMode ? 'divide-slate-100' : 'divide-slate-800'}`}>
            {waiting.map((entry, index) => (
              <li key={entry.id} className="flex items-center gap-3 px-4 py-3">
                <div
                  className={`grid size-9 shrink-0 place-items-center rounded-lg text-xs font-bold ${
                    index === 0
                      ? 'text-slate-900'
                      : lightMode
                        ? 'bg-slate-100 text-slate-700'
                        : 'bg-slate-800 text-slate-300'
                  }`}
                  style={index === 0 ? { backgroundColor: ACCENT } : undefined}
                >
                  {index + 1}º
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className={`truncate font-semibold ${title}`}>{entryName(entry)}</p>
                    {index === 0 ? (
                      <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                        Próximo
                      </span>
                    ) : (
                      <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${muted}`}>
                        Aguardando
                      </span>
                    )}
                  </div>
                  <p className={`truncate text-xs ${muted}`}>
                    {entryService(entry)} · ~{entryDuration(entry)} min
                  </p>
                  {whatsappBadge?.(entry.id)}
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    disabled={index === 0 || queueClosed}
                    onClick={() => onReorder(entry.id, index)}
                    className={`rounded-lg border p-1.5 disabled:opacity-30 ${
                      lightMode ? 'border-slate-200' : 'border-slate-600'
                    }`}
                    aria-label="Subir"
                  >
                    <ArrowUp className="size-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={index === waiting.length - 1 || queueClosed}
                    onClick={() => onReorder(entry.id, index + 2)}
                    className={`rounded-lg border p-1.5 disabled:opacity-30 ${
                      lightMode ? 'border-slate-200' : 'border-slate-600'
                    }`}
                    aria-label="Descer"
                  >
                    <ArrowDown className="size-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onSkip(entry.id)}
                    className="rounded-lg px-2 py-1 text-[11px] font-bold text-rose-500"
                  >
                    Ausente
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  )
}
