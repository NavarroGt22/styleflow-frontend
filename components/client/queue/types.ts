export type QueueEntry = {
  id: string
  position: number
  estimatedStart: string
  actualStart?: string
  status: string
  serviceName?: string
  serviceDuration?: number
  customerName: string
  isCurrentUser?: boolean
}

export type QueueSession = {
  sessionId: string
  /** Presente quando a API pública envia o barbeiro da sessão. */
  professionalId?: string
  attendanceMode?: 'INHERIT' | 'SCHEDULE' | 'QUEUE' | string
  professionalName: string
  /** false = entradas do dia encerradas. Ausente trata como aberta. */
  isOpen?: boolean
  /** true = bloqueio temporário (ninguém entra e o próximo não é chamado). */
  paused?: boolean
  pausedAt?: string | null
  services: Array<{
    id: string
    name: string
    price: number
    duration?: number
    isActive?: boolean
  }>
  entries: QueueEntry[]
}

export function queueClosed(queue: { isOpen?: boolean }) {
  return queue.isOpen === false
}

export function queuePaused(queue: { paused?: boolean }) {
  return queue.paused === true
}

/** Copy para o cliente. Pausa e fechamento podem coexistir. */
export function queueClientStatus(queue: { isOpen?: boolean; paused?: boolean }): {
  title: string
  detail: string
} | null {
  const closed = queueClosed(queue)
  const paused = queuePaused(queue)
  if (paused && closed) {
    return {
      title: 'Fila fechada e pausada',
      detail: 'Entradas encerradas e o horário está bloqueado. Ninguém entra até o salão reabrir e retomar.',
    }
  }
  if (paused) {
    return {
      title: 'Fila pausada',
      detail: 'Horário bloqueado. Ninguém entra até o salão retomar.',
    }
  }
  if (closed) {
    return {
      title: 'Fila fechada',
      detail: 'Entradas encerradas. Quem já está na fila continua sendo atendido.',
    }
  }
  return null
}
