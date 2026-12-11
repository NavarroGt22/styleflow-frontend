'use client'

import type { QueueEntry } from './types'

type Props = {
  entry: QueueEntry
  index: number
  brandColor: string
}

export function QueueEntryCard({ entry, index, brandColor }: Props) {
  const estTime = new Date(entry.estimatedStart).toLocaleTimeString('pt-BR', {
    hour: '2-digit',
    minute: '2-digit',
  })
  const isMe = entry.isCurrentUser
  const isNext = index === 0
  const place = index >= 0 ? index + 1 : null
  const statusCopy = isMe
    ? isNext
      ? 'Você é o próximo — aguarde a chamada'
      : place
        ? `Você é o Nº ${place} na espera`
        : 'Você está na espera'
    : isNext
      ? 'Próximo — aguardando chamada'
      : place
        ? `Nº ${place} na espera`
        : 'Na espera'

  return (
    <div
      className={`flex items-center justify-between rounded-xl border p-4 transition-colors ${
        isMe ? '' : 'border-slate-200 dark:border-white/5'
      }`}
      style={
        isMe
          ? { borderColor: brandColor, boxShadow: `0 0 0 2px ${brandColor}33` }
          : undefined
      }
    >
      <div className="flex items-center gap-3">
        <div
          className={`flex h-8 w-8 items-center justify-center rounded-lg text-xs font-bold ${
            isMe
              ? 'text-[#111] animate-pulse'
              : 'bg-slate-100 text-slate-600 dark:bg-black/40 dark:text-slate-300'
          }`}
          style={isMe ? { backgroundColor: brandColor } : undefined}
        >
          {index + 1}º
        </div>
        <div>
          <h5 className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
            {entry.customerName}
            {isMe && (
              <span
                className="rounded px-2 py-0.5 text-[9px] font-black uppercase tracking-wider text-[#111] animate-pulse"
                style={{ backgroundColor: brandColor }}
              >
                você
              </span>
            )}
          </h5>
          <p className="mt-0.5 text-[11px] font-medium text-slate-500 dark:text-slate-400">
            {entry.serviceName}
          </p>
          <p
            className={`mt-1 text-[10px] font-bold uppercase tracking-wide ${
              isMe ? 'text-slate-700 dark:text-slate-200' : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            {statusCopy}
          </p>
        </div>
      </div>
      <span
        className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-bold ${
          isMe
            ? 'text-[#111] border-transparent'
            : 'border-slate-200 bg-slate-50 text-slate-600 dark:border-white/10 dark:bg-black/30 dark:text-slate-300'
        }`}
        style={isMe ? { backgroundColor: brandColor } : undefined}
      >
        Estimativa: {estTime}
      </span>
    </div>
  )
}
