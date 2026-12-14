'use client'

import { useCallback, useEffect, useState } from 'react'
import {
  AlertTriangle,
  CheckCircle2,
  ListFilter,
  RefreshCw,
  Send,
  XCircle,
} from 'lucide-react'
import {
  AdminButton,
  AdminEmpty,
  AdminError,
  AdminLoading,
  sectionClass,
} from '../ui/AdminUi'
import {
  fetchSalonWhatsAppDispatches,
  type WhatsAppDispatchRow,
  type WhatsAppDispatchesResponse,
} from '@/lib/admin/api'

const REASON_HINTS: Record<string, string> = {
  FLAG_DISABLED: 'Automação desligada nas configurações do CRM.',
  NO_SENDER: 'Sem remetente WhatsApp configurado (salão/profissional).',
  NO_PHONE: 'Cliente sem telefone válido no cadastro.',
  INVALID_PHONE: 'Telefone inválido.',
  GATEWAY_ERROR: 'Erro no gateway / Evolution.',
  EVOLUTION_NOT_CONNECTED: 'WhatsApp desconectado na Evolution.',
  SALON_WHATSAPP_INSTANCE_MISSING: 'Instância Evolution do salão não configurada.',
  WHATSAPP_INSTANCE_REQUIRED: 'Instância Evolution obrigatória no disparo.',
  PENDING: 'Ainda em processamento.',
}

function humanReason(reason: string | null): string {
  if (!reason) return '—'
  if (REASON_HINTS[reason]) return REASON_HINTS[reason]
  if (reason.startsWith('HTTP_')) return `Gateway respondeu ${reason.replace('HTTP_', 'HTTP ')}`
  return reason
}

function formatWhen(iso: string): string {
  try {
    return new Date(iso).toLocaleString('pt-BR', {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    })
  } catch {
    return iso
  }
}

/** Exibe o telefone completo do cliente no histórico de disparos. */
function formatDispatchPhone(row: WhatsAppDispatchRow): string {
  const digits = String(row.toPhone || '').replace(/\D/g, '')
  if (digits.length >= 10) {
    const local = digits.length > 11 ? digits.slice(-11) : digits
    const ddd = local.slice(0, 2)
    const rest = local.slice(2)
    if (rest.length === 9) return `(${ddd}) ${rest.slice(0, 5)}-${rest.slice(5)}`
    if (rest.length === 8) return `(${ddd}) ${rest.slice(0, 4)}-${rest.slice(4)}`
    return `(${ddd}) ${rest}`
  }
  if (digits.length > 0) return digits
  return row.toPhoneMasked || '—'
}

export default function AdminWhatsAppDispatchesPanel({
  salonId,
  lightMode = false,
  compact = false,
}: {
  salonId?: string
  lightMode?: boolean
  /** Bloco resumido no topo do Marketing */
  compact?: boolean
}) {
  const [data, setData] = useState<WhatsAppDispatchesResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [onlyFailures, setOnlyFailures] = useState(false)

  const load = useCallback(
    async (opts?: { silent?: boolean }) => {
      if (!salonId) {
        setLoading(false)
        setError('Salão não identificado.')
        return
      }
      if (!opts?.silent) setLoading(true)
      setError('')
      try {
        const payload = await fetchSalonWhatsAppDispatches(salonId, {
          limit: compact ? 12 : 50,
          onlyFailures,
        })
        setData(payload)
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Erro ao carregar disparos.')
      } finally {
        if (!opts?.silent) setLoading(false)
      }
    },
    [salonId, onlyFailures, compact],
  )

  useEffect(() => {
    load()
  }, [load])

  const rows = data?.dispatches ?? []
  const summary = data?.summary

  return (
    <div className="space-y-4">
      {!compact ? (
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex items-start gap-3">
            <div
              className="grid size-10 place-items-center rounded-xl text-white"
              style={{ background: 'var(--brand, #008744)' }}
            >
              <Send className="size-5" />
            </div>
            <div>
              <h3 className={`text-base font-bold sm:text-lg ${lightMode ? 'text-slate-900' : 'text-white'}`}>
                Disparos automáticos
              </h3>
                              <p className={`mt-1 text-xs sm:text-sm ${lightMode ? 'text-slate-500' : 'text-slate-400'}`}>
                Veja aqui se a mensagem saiu ou por que falhou.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setOnlyFailures((v) => !v)}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                onlyFailures
                  ? 'border-rose-300 bg-rose-50 text-rose-700'
                  : lightMode
                    ? 'border-slate-200 text-slate-600 hover:bg-slate-50'
                    : 'border-slate-600 text-slate-300 hover:bg-slate-800'
              }`}
            >
              <ListFilter className="size-3.5" />
              {onlyFailures ? 'Só falhas' : 'Todos'}
            </button>
            <AdminButton type="button" variant="ghost" onClick={() => load()} disabled={loading}>
              <RefreshCw className={`size-3.5 ${loading ? 'animate-spin' : ''}`} />
              Atualizar
            </AdminButton>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h4 className={`text-sm font-bold ${lightMode ? 'text-slate-900' : 'text-white'}`}>
              Últimos disparos
            </h4>
            <p className={`text-xs ${lightMode ? 'text-slate-500' : 'text-slate-400'}`}>
              Amostra de campanhas e automações — motivo da falha incluso.
            </p>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setOnlyFailures((v) => !v)}
              className={`rounded-lg border px-2.5 py-1 text-[11px] font-semibold ${
                onlyFailures
                  ? 'border-rose-300 bg-rose-50 text-rose-700'
                  : lightMode
                    ? 'border-slate-200 text-slate-600'
                    : 'border-slate-600 text-slate-300'
              }`}
            >
              {onlyFailures ? 'Só falhas' : 'Todos'}
            </button>
            <button
              type="button"
              onClick={() => load({ silent: true })}
              className={`rounded-lg border px-2.5 py-1 text-[11px] font-semibold ${
                lightMode ? 'border-slate-200 text-slate-600' : 'border-slate-600 text-slate-300'
              }`}
            >
              <RefreshCw className="inline size-3" /> Atualizar
            </button>
          </div>
        </div>
      )}

      {error ? <AdminError message={error} /> : null}

      {summary && !loading ? (
        <div className={`grid gap-2 ${compact ? 'grid-cols-3' : 'grid-cols-3 sm:max-w-md'}`}>
          <Kpi
            lightMode={lightMode}
            label="Listados"
            value={String(summary.total)}
          />
          <Kpi
            lightMode={lightMode}
            label="Enviados"
            value={String(summary.ok)}
            tone="ok"
          />
          <Kpi
            lightMode={lightMode}
            label="Falhas"
            value={String(summary.failed)}
            tone="fail"
          />
        </div>
      ) : null}

      {loading ? (
        <AdminLoading lightMode={lightMode} text="Carregando disparos..." />
      ) : rows.length === 0 ? (
        <AdminEmpty
          lightMode={lightMode}
          text={
            onlyFailures
              ? 'Nenhuma falha recente. Bom sinal!'
              : 'Ainda não há disparos registrados neste salão.'
          }
        />
      ) : (
        <div className={sectionClass(lightMode)}>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-left text-sm">
              <thead>
                <tr
                  className={`border-b text-[11px] uppercase tracking-wide ${
                    lightMode ? 'border-slate-200 text-slate-500' : 'border-slate-700 text-slate-400'
                  }`}
                >
                  <th className="px-2 py-2 font-semibold">Quando</th>
                  <th className="px-2 py-2 font-semibold">Evento</th>
                  <th className="px-2 py-2 font-semibold">Destino</th>
                  <th className="px-2 py-2 font-semibold">Status</th>
                  <th className="px-2 py-2 font-semibold">Motivo</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <DispatchRow key={row.id} row={row} lightMode={lightMode} />
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  )
}

function Kpi({
  lightMode,
  label,
  value,
  tone,
}: {
  lightMode: boolean
  label: string
  value: string
  tone?: 'ok' | 'fail'
}) {
  return (
    <div
      className={`rounded-xl border px-3 py-2.5 ${
        lightMode ? 'border-slate-200 bg-white' : 'border-slate-700 bg-slate-900/40'
      }`}
    >
      <p className={`text-[10px] font-semibold uppercase tracking-wide ${lightMode ? 'text-slate-500' : 'text-slate-400'}`}>
        {label}
      </p>
      <p
        className={`mt-0.5 text-lg font-bold tabular-nums ${
          tone === 'ok'
            ? 'text-emerald-600'
            : tone === 'fail'
              ? 'text-rose-600'
              : lightMode
                ? 'text-slate-900'
                : 'text-white'
        }`}
      >
        {value}
      </p>
    </div>
  )
}

function DispatchRow({ row, lightMode }: { row: WhatsAppDispatchRow; lightMode: boolean }) {
  return (
    <tr
      className={`border-b last:border-0 ${
        lightMode ? 'border-slate-100' : 'border-slate-800'
      } ${!row.ok ? (lightMode ? 'bg-rose-50/40' : 'bg-rose-950/20') : ''}`}
    >
      <td className={`whitespace-nowrap px-2 py-2.5 text-xs ${lightMode ? 'text-slate-500' : 'text-slate-400'}`}>
        {formatWhen(row.createdAt)}
      </td>
      <td className="px-2 py-2.5">
        <p className={`font-medium ${lightMode ? 'text-slate-800' : 'text-slate-100'}`}>{row.eventLabel}</p>
        <p className={`text-[10px] ${lightMode ? 'text-slate-400' : 'text-slate-500'}`}>
          {row.source === 'QUEUE' ? 'Fila' : 'Geral'}
          {row.waitingPosition != null ? ` · pos. ${row.waitingPosition}` : ''}
          {row.senderSource ? ` · ${row.senderSource}` : ''}
        </p>
      </td>
      <td className={`whitespace-nowrap px-2 py-2.5 font-mono text-xs tabular-nums ${lightMode ? 'text-slate-600' : 'text-slate-300'}`}>
        {formatDispatchPhone(row)}
      </td>
      <td className="px-2 py-2.5">
        {row.ok ? (
          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
            <CheckCircle2 className="size-3" /> Enviado
          </span>
        ) : (
          <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2 py-0.5 text-[11px] font-semibold text-rose-700">
            <XCircle className="size-3" /> Falhou
          </span>
        )}
      </td>
      <td className="px-2 py-2.5">
        {!row.ok ? (
          <span className={`inline-flex max-w-[280px] items-start gap-1 text-xs ${lightMode ? 'text-rose-700' : 'text-rose-300'}`}>
            <AlertTriangle className="mt-0.5 size-3 shrink-0" />
            <span>{humanReason(row.reason)}</span>
          </span>
        ) : (
          <span className={`text-xs ${lightMode ? 'text-slate-400' : 'text-slate-500'}`}>—</span>
        )}
      </td>
    </tr>
  )
}
