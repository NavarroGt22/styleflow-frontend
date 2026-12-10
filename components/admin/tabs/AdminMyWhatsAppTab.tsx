'use client'

import { useEffect, useRef, useState } from 'react'
import { Check, Copy, QrCode, RefreshCw, Smartphone, Wifi, WifiOff } from 'lucide-react'
import { authFetch } from '@/lib/api'
import {
  connectMyEvolutionWhatsApp,
  disconnectMyEvolutionWhatsApp,
  fetchMyEvolutionWhatsAppStatus,
  testMyWhatsApp,
  type EvolutionWhatsAppStatus,
} from '@/lib/admin/api'
import type { AdminTabProps } from '@/lib/admin/types'
import { AdminButton, AdminLoading } from '../ui/AdminUi'

type WhatsAppMine = {
  source: 'HERDAR_SALAO' | 'PROPRIO'
  whatsappNumber: string | null
  evolutionInstance: string | null
  templates: Record<string, string | null>
  flags: Record<string, boolean | null>
  salon: {
    whatsappEvolutionInstance: string | null
    whatsappGatewayUrl: string | null
  }
  effective: { source: string; instance: string } | null
  resolveError: string | null
  evolutionConfigured?: boolean
  connected: boolean
}

function digitsPhone(value: string | null | undefined) {
  const digits = (value || '').replace(/\D/g, '')
  if (digits.length < 10) return ''
  return digits.startsWith('55') ? digits : `55${digits}`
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
        {status.instanceName ? (
          <span className={`text-[10px] ${lightMode ? 'text-slate-500' : 'text-slate-400'}`}>
            {status.instanceName}
          </span>
        ) : null}
      </span>
    )
  }
  if (status.state === 'connecting') {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-500/40 bg-amber-500/10 px-2.5 py-1 text-xs font-medium text-amber-400">
        <QrCode className="size-3.5" /> Aguardando pareamento
      </span>
    )
  }
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium ${
        lightMode
          ? 'border-slate-200 bg-slate-50 text-slate-600'
          : 'border-slate-600 bg-slate-800/60 text-slate-300'
      }`}
    >
      <WifiOff className="size-3.5" /> Instance desconectada
    </span>
  )
}

export default function AdminMyWhatsAppTab({
  lightMode = false,
  embedded = false,
}: AdminTabProps & { embedded?: boolean }) {
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const loadRequestId = useRef(0)
  const [evoBusy, setEvoBusy] = useState(false)
  const [testing, setTesting] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  const [data, setData] = useState<WhatsAppMine | null>(null)
  const [source, setSource] = useState<'HERDAR_SALAO' | 'PROPRIO'>('HERDAR_SALAO')
  const [whatsappNumber, setWhatsappNumber] = useState('')
  const [evolutionInstance, setEvolutionInstance] = useState('')
  const [bookingTemplate, setBookingTemplate] = useState('')
  const [queuePositionTemplate, setQueuePositionTemplate] = useState('')
  const [queueNextTemplate, setQueueNextTemplate] = useState('')
  const [queueCalledTemplate, setQueueCalledTemplate] = useState('')
  const [queuePositionFlag, setQueuePositionFlag] = useState<'inherit' | 'on' | 'off'>('inherit')
  const [queueNextFlag, setQueueNextFlag] = useState<'inherit' | 'on' | 'off'>('inherit')
  const [queueCalledFlag, setQueueCalledFlag] = useState<'inherit' | 'on' | 'off'>('inherit')
  const [testPhone, setTestPhone] = useState('')
  const [evoStatus, setEvoStatus] = useState<EvolutionWhatsAppStatus | null>(null)
  const [evoQr, setEvoQr] = useState<string | null>(null)
  const [evoPairingCode, setEvoPairingCode] = useState<string | null>(null)
  const [pairingCopied, setPairingCopied] = useState(false)

  function onlyDigits(value: string) {
    return value.replace(/\D/g, '')
  }

  function flagFromApi(value: boolean | null | undefined): 'inherit' | 'on' | 'off' {
    if (value === true) return 'on'
    if (value === false) return 'off'
    return 'inherit'
  }

  function flagToApi(value: 'inherit' | 'on' | 'off'): boolean | null {
    if (value === 'on') return true
    if (value === 'off') return false
    return null
  }

  function queueOverridePayload() {
    return {
      whatsappQueuePositionTemplate: queuePositionTemplate.trim() || null,
      whatsappQueueNextTemplate: queueNextTemplate.trim() || null,
      whatsappQueueCalledTemplate: queueCalledTemplate.trim() || null,
      autoMsgQueuePositionEnabled: flagToApi(queuePositionFlag),
      autoMsgQueueNextEnabled: flagToApi(queueNextFlag),
      autoMsgQueueCalledEnabled: flagToApi(queueCalledFlag),
    }
  }

  async function loadEvolutionStatus(silent = false) {
    if (!evolutionInstance.trim() && source !== 'PROPRIO') return
    try {
      const status = await fetchMyEvolutionWhatsAppStatus()
      setEvoStatus(status)
      // Pareou no celular: some PIN/QR da tela (antes ficava “preso” mesmo com Conectado).
      if (status.connected) {
        setEvoPairingCode(null)
        setEvoQr(null)
        setPairingCopied(false)
      }
    } catch (err) {
      if (!silent) {
        const msg = err instanceof Error ? err.message : 'Falha ao consultar Evolution.'
        setError(
          msg === 'Failed to fetch'
            ? 'Falha de rede ao consultar a Evolution. Confira se a API está no ar e tente Atualizar status.'
            : msg,
        )
      }
      setEvoStatus({
        configured: data?.evolutionConfigured === true,
        connected: false,
        state: 'unknown',
        instanceName: evolutionInstance.trim() || null,
        label: 'Status indisponível',
      })
    }
  }

  async function load() {
    const requestId = ++loadRequestId.current
    setLoading(true)
    setError('')
    try {
      const res = await authFetch('/professionals/me/whatsapp')
      const json = (await res.json().catch(() => ({}))) as WhatsAppMine & { error?: string }
      if (requestId !== loadRequestId.current) return
      if (!res.ok) {
        const apiMsg = json.error || (json as { message?: string }).message
        if (res.status === 401) {
          throw new Error('Sessão expirada. Faça login de novo.')
        }
        if (res.status === 404) {
          throw new Error(
            apiMsg && apiMsg !== 'Not Found'
              ? apiMsg
              : 'Rota WhatsApp não encontrada na API (404). Em produção, atualize a Contabo (api.meucorteja.com) e faça login de novo.',
          )
        }
        throw new Error(apiMsg || `Falha ao carregar WhatsApp (${res.status}).`)
      }
      setData(json)
      setSource(json.source)
      setWhatsappNumber(json.whatsappNumber || '')
      setEvolutionInstance(json.evolutionInstance || '')
      setBookingTemplate(json.templates?.whatsappBookingTemplate || '')
      setQueuePositionTemplate(json.templates?.whatsappQueuePositionTemplate || '')
      setQueueNextTemplate(json.templates?.whatsappQueueNextTemplate || '')
      setQueueCalledTemplate(json.templates?.whatsappQueueCalledTemplate || '')
      setQueuePositionFlag(flagFromApi(json.flags?.autoMsgQueuePositionEnabled))
      setQueueNextFlag(flagFromApi(json.flags?.autoMsgQueueNextEnabled))
      setQueueCalledFlag(flagFromApi(json.flags?.autoMsgQueueCalledEnabled))
      setEvoStatus({
        configured: json.evolutionConfigured !== false,
        connected: false,
        state: 'unknown',
        instanceName: json.evolutionInstance,
        label: json.evolutionConfigured === false ? 'Evolution não configurada no servidor' : '…',
      })
      if (json.evolutionConfigured === false) {
        setEvoStatus({
          configured: false,
          connected: false,
          state: 'unknown',
          instanceName: null,
          label: 'Evolution não configurada no servidor',
        })
      } else if (json.source === 'PROPRIO' && json.evolutionInstance?.trim()) {
        try {
          const status = await fetchMyEvolutionWhatsAppStatus()
          if (requestId !== loadRequestId.current) return
          setEvoStatus(status)
          if (status.connected) {
            setEvoPairingCode(null)
            setEvoQr(null)
            setPairingCopied(false)
          }
        } catch {
          /* badge fica em unknown */
        }
      }
    } catch (err) {
      if (requestId !== loadRequestId.current) return
      setError(err instanceof Error ? err.message : 'Erro ao carregar.')
    } finally {
      if (requestId === loadRequestId.current) setLoading(false)
    }
  }

  useEffect(() => {
    void load()
  }, [])

  useEffect(() => {
    if (source !== 'PROPRIO' || (!evoQr && !evoPairingCode) || evoStatus?.connected) return
    const timer = window.setInterval(() => {
      void loadEvolutionStatus(true)
    }, 8000)
    return () => window.clearInterval(timer)
  }, [source, evoQr, evoPairingCode, evoStatus?.connected, evolutionInstance])

  // Se já está Conectado, nunca manter PIN/QR na tela (mesmo com estado antigo).
  useEffect(() => {
    if (!evoStatus?.connected) return
    if (!evoPairingCode && !evoQr) return
    setEvoPairingCode(null)
    setEvoQr(null)
    setPairingCopied(false)
  }, [evoStatus?.connected, evoPairingCode, evoQr])

  async function save() {
    setSaving(true)
    setError('')
    setSuccess('')
    try {
      const res = await authFetch('/professionals/me/whatsapp', {
        method: 'PUT',
        body: JSON.stringify({
          source,
          whatsappNumber: whatsappNumber.trim() || null,
          evolutionInstance: evolutionInstance.trim() || null,
          whatsappBookingTemplate: bookingTemplate.trim() || null,
          ...queueOverridePayload(),
        }),
      })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(json.error || 'Falha ao salvar.')
      setSuccess('Preferências salvas.')
      await load()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao salvar.')
    } finally {
      setSaving(false)
    }
  }

  async function handleConnect() {
    setEvoBusy(true)
    setError('')
    setSuccess('')
    setPairingCopied(false)
    try {
      if (!whatsappNumber.trim()) {
        throw new Error('Informe o celular do WhatsApp (com DDD) para gerar o código de pareamento.')
      }
      if (!evolutionInstance.trim()) {
        throw new Error('Informe a instance Evolution (ex.: mcj_seu_nome).')
      }
      const result = await connectMyEvolutionWhatsApp({
        phone: whatsappNumber.trim(),
        evolutionInstance: evolutionInstance.trim(),
      })
      setEvoStatus(result)
      if (result.connected) {
        setEvoPairingCode(null)
        setEvoQr(null)
        setPairingCopied(false)
        setSuccess('WhatsApp conectado na Evolution.')
      } else {
        setEvoPairingCode(result.pairingCode || null)
        setEvoQr(result.qrBase64 || null)
        if (result.pairingCode) {
          setSuccess(`PIN gerado: ${result.pairingCode}. Digite no WhatsApp do celular.`)
        } else {
          setSuccess(result.label || 'Pareamento iniciado.')
        }
      }
      await load()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao gerar pareamento.')
    } finally {
      setEvoBusy(false)
    }
  }

  async function handleDisconnect() {
    setEvoBusy(true)
    setError('')
    setSuccess('')
    try {
      const result = await disconnectMyEvolutionWhatsApp()
      setEvoStatus(result)
      setEvoPairingCode(null)
      setEvoQr(null)
      setSuccess('WhatsApp desconectado na Evolution.')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao desconectar.')
    } finally {
      setEvoBusy(false)
    }
  }

  if (loading) return <AdminLoading lightMode={lightMode} text="Carregando WhatsApp..." />

  const inputClass = lightMode
    ? 'w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900'
    : 'w-full rounded-xl border border-slate-600 bg-[#0f1a2a] px-3 py-2 text-sm text-white'
  const gatewayUrl = data?.salon.whatsappGatewayUrl?.trim() || ''

  if (!data) {
    return (
      <div className="space-y-4">
        <p className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-sm text-rose-300">
          {error || 'Não foi possível carregar o WhatsApp.'}
        </p>
        <AdminButton type="button" onClick={() => void load()}>
          Tentar de novo
        </AdminButton>
      </div>
    )
  }

  return (
    <div className="space-y-4">
      {embedded ? (
        <p className={`text-sm ${lightMode ? 'text-slate-600' : 'text-slate-400'}`}>
          Remetente das mensagens dos seus clientes. O webhook n8n é o do salão; a instance define de
          qual WhatsApp sai a mensagem.
        </p>
      ) : (
        <div>
          <h2 className={`text-lg font-bold ${lightMode ? 'text-slate-900' : 'text-white'}`}>
            WhatsApp
          </h2>
          <p className={`mt-1 text-sm ${lightMode ? 'text-slate-600' : 'text-slate-400'}`}>
            Remetente das mensagens dos seus clientes. O webhook n8n é o do salão; a instance define de
            qual WhatsApp sai a mensagem.
          </p>
        </div>
      )}

      {error ? (
        <p className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-sm text-rose-300">
          {error}
        </p>
      ) : null}
      {success ? (
        <p className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-sm text-emerald-300">
          {success}
        </p>
      ) : null}

      <div
        className={`rounded-2xl border p-4 ${lightMode ? 'border-slate-200 bg-white' : 'border-slate-700 bg-[#1d2a3e]'}`}
      >
        <p className="mb-1 text-xs font-bold uppercase tracking-wide text-slate-400">
          Webhook n8n do salão
        </p>
        <p className={`break-all text-sm ${lightMode ? 'text-slate-700' : 'text-slate-200'}`}>
          {gatewayUrl || '(não configurado — preencha na aba Webhook do CRM)'}
        </p>
        <p className={`mt-1 text-xs ${lightMode ? 'text-slate-500' : 'text-slate-400'}`}>
          Mesmo webhook para todos. Só a instance do remetente muda.
        </p>
      </div>

      <div
        className={`rounded-2xl border p-4 ${lightMode ? 'border-slate-200 bg-white' : 'border-slate-700 bg-[#1d2a3e]'}`}
      >
        <p className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-400">Origem</p>
        <div className="flex flex-col gap-2 sm:flex-row">
          <button
            type="button"
            onClick={() => setSource('HERDAR_SALAO')}
            className={`rounded-xl border-2 px-3 py-2 text-left text-sm ${
              source === 'HERDAR_SALAO'
                ? 'border-indigo-500'
                : lightMode
                  ? 'border-slate-200'
                  : 'border-slate-600'
            }`}
          >
            Usar padrão do salão
          </button>
          <button
            type="button"
            onClick={() => setSource('PROPRIO')}
            className={`rounded-xl border-2 px-3 py-2 text-left text-sm ${
              source === 'PROPRIO'
                ? 'border-indigo-500'
                : lightMode
                  ? 'border-slate-200'
                  : 'border-slate-600'
            }`}
          >
            Usar meu número / instance
          </button>
        </div>
      </div>

      {source === 'PROPRIO' ? (
        <div
          className={`space-y-3 rounded-2xl border p-4 ${lightMode ? 'border-slate-200 bg-white' : 'border-slate-700 bg-[#1d2a3e]'}`}
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p
                className={`text-sm font-bold uppercase tracking-wide ${lightMode ? 'text-slate-700' : 'text-slate-300'}`}
              >
                Sessão Evolution (instance)
              </p>
              <p className={`mt-1 text-xs ${lightMode ? 'text-slate-500' : 'text-slate-400'}`}>
                O badge verde/vermelho é só da instance — não do número digitado abaixo.
              </p>
            </div>
            <EvolutionStatusBadge status={evoStatus} lightMode={lightMode} />
          </div>

          {evoStatus?.connected ? (
            <p
              className={`rounded-xl border px-3 py-2 text-xs ${
                lightMode
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                  : 'border-emerald-900/40 bg-emerald-950/20 text-emerald-100'
              }`}
            >
              {evoStatus.connectedPhone
                ? `Sessão ativa no WhatsApp ${evoStatus.connectedPhone}.`
                : 'Sessão ativa na Evolution (número da sessão não informado pela API).'}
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
              <code>EVOLUTION_API_KEY</code>). Com a VPS no ar, o botão passa a gerar o código aqui.
            </p>
          ) : null}

          <div className="space-y-1">
            <label className="block text-xs font-bold uppercase text-slate-400">
              Número cadastrado (para gerar PIN)
              <input
                className={`mt-1 ${inputClass}`}
                value={whatsappNumber}
                onChange={(e) => setWhatsappNumber(e.target.value)}
                placeholder="71999999999"
                disabled={evoBusy}
              />
            </label>
            <p className={`text-xs ${lightMode ? 'text-slate-500' : 'text-slate-400'}`}>
              Campo do formulário. Não prova sozinho que o WhatsApp está pareado.
            </p>
            {evoStatus?.connected &&
            evoStatus.connectedPhone &&
            digitsPhone(whatsappNumber) &&
            digitsPhone(whatsappNumber) !== digitsPhone(evoStatus.connectedPhone) ? (
              <p
                className={`rounded-lg border px-2.5 py-2 text-xs ${
                  lightMode
                    ? 'border-amber-200 bg-amber-50 text-amber-900'
                    : 'border-amber-900/40 bg-amber-950/30 text-amber-100'
                }`}
              >
                O número cadastrado ({digitsPhone(whatsappNumber)}) é diferente da sessão ativa (
                {digitsPhone(evoStatus.connectedPhone)}). Atualize o campo ou reconecte com o número
                certo.
              </p>
            ) : null}
          </div>
          <label className="block text-xs font-bold uppercase text-slate-400">
            Instance Evolution
            <input
              className={`mt-1 ${inputClass}`}
              value={evolutionInstance}
              onChange={(e) => setEvolutionInstance(e.target.value)}
              placeholder="mcj_seu_nome"
              disabled={evoBusy}
            />
          </label>

          <div className="flex flex-wrap gap-2">
            <AdminButton
              type="button"
              disabled={evoBusy || evoStatus?.configured === false}
              onClick={() => void handleConnect()}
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
              <AdminButton
                type="button"
                variant="ghost"
                disabled={evoBusy}
                onClick={() => void handleDisconnect()}
              >
                Desconectar
              </AdminButton>
            ) : null}
            <AdminButton
              type="button"
              variant="ghost"
              disabled={evoBusy || !evolutionInstance.trim()}
              onClick={() => void loadEvolutionStatus(false)}
            >
              Atualizar status
            </AdminButton>
          </div>

          {evoPairingCode && !evoStatus?.connected ? (
            <div
              className={`rounded-xl border p-4 ${
                lightMode ? 'border-emerald-200 bg-emerald-50' : 'border-emerald-900/40 bg-emerald-950/30'
              }`}
            >
              <p className={`text-xs font-semibold ${lightMode ? 'text-emerald-900' : 'text-emerald-200'}`}>
                PIN de 8 caracteres (formato ABCD-EFGH)
              </p>
              <p
                className={`mt-2 font-mono text-2xl font-bold tracking-widest ${
                  lightMode ? 'text-emerald-950' : 'text-emerald-100'
                }`}
              >
                {evoPairingCode}
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <AdminButton
                  type="button"
                  variant="ghost"
                  onClick={async () => {
                    await navigator.clipboard.writeText(evoPairingCode.replace(/-/g, ''))
                    setPairingCopied(true)
                    window.setTimeout(() => setPairingCopied(false), 2000)
                  }}
                >
                  {pairingCopied ? <Check className="size-4" /> : <Copy className="size-4" />}
                  {pairingCopied ? 'Código copiado!' : 'Copiar código'}
                </AdminButton>
                <AdminButton
                  type="button"
                  variant="ghost"
                  onClick={() => {
                    setEvoPairingCode(null)
                    setEvoQr(null)
                    setPairingCopied(false)
                    void loadEvolutionStatus(true)
                  }}
                >
                  Já pareei — ocultar
                </AdminButton>
              </div>
            </div>
          ) : null}

          {evoQr && !evoStatus?.connected ? (
            <div className="flex justify-center">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={evoQr}
                alt="QR Code WhatsApp Evolution"
                className="size-56 rounded-lg bg-white p-2 shadow-sm"
              />
            </div>
          ) : null}

          <label className="block text-xs font-bold uppercase text-slate-400">
            Mensagem de confirmação (opcional — vazio herda o texto do salão)
            <textarea
              className={`mt-1 min-h-[90px] ${inputClass}`}
              value={bookingTemplate}
              onChange={(e) => setBookingTemplate(e.target.value)}
              placeholder="Olá {cliente}! Seu agendamento com {barbeiro}..."
            />
          </label>
          <p className={`text-xs ${lightMode ? 'text-slate-500' : 'text-slate-400'}`}>
            Variáveis: {'{cliente}'} {'{barbeiro}'} {'{servico}'} {'{data}'} {'{horario}'}{' '}
            {'{estabelecimento}'}
          </p>
        </div>
      ) : (
        <div className="space-y-2">
          <p className={`text-sm ${lightMode ? 'text-slate-600' : 'text-slate-400'}`}>
            Remetente efetivo: instance do salão{' '}
            <code>{data.salon.whatsappEvolutionInstance || '(não configurada)'}</code>
          </p>
          {!data.salon.whatsappEvolutionInstance ? (
            <p className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
              Falta preencher a <strong>Instance Evolution do salão</strong> em CRM → Webhook. Sem isso o
              envio em “usar padrão do salão” falha.
            </p>
          ) : null}
        </div>
      )}

      {data?.effective ? (
        <p className={`text-xs ${lightMode ? 'text-slate-500' : 'text-slate-400'}`}>
          Efetivo agora: {data.effective.source} → <code>{data.effective.instance}</code>
        </p>
      ) : data?.resolveError ? (
        <p className="text-xs text-amber-400">Resolver remetente: {data.resolveError}</p>
      ) : null}

      <div
        className={`space-y-3 rounded-2xl border p-4 ${lightMode ? 'border-slate-200 bg-white' : 'border-slate-700 bg-[#1d2a3e]'}`}
      >
        <div>
          <p className="mb-1 text-xs font-bold uppercase tracking-wide text-slate-400">
            Avisos automáticos da fila
          </p>
          <p className={`text-xs ${lightMode ? 'text-slate-500' : 'text-slate-400'}`}>
            Override opcional do CRM do salão. Vazio / “Herdar” usa a config do estabelecimento. Se o
            avanço tornar o cliente o próximo, vale só a mensagem de próximo.
          </p>
          {source === 'PROPRIO' && !evoStatus?.connected ? (
            <p
              className={`mt-2 rounded-xl border px-3 py-2 text-xs ${
                lightMode
                  ? 'border-amber-200 bg-amber-50 text-amber-900'
                  : 'border-amber-900/40 bg-amber-950/20 text-amber-100'
              }`}
            >
              Instance própria sem conexão: automação da fila não está operacional neste remetente.
            </p>
          ) : null}
        </div>
        {(
          [
            [
              'Próximo na fila',
              queueNextFlag,
              setQueueNextFlag,
              queueNextTemplate,
              setQueueNextTemplate,
              'Olá, {cliente}! Você avançou e agora é o próximo…',
            ],
            [
              'Posição na fila',
              queuePositionFlag,
              setQueuePositionFlag,
              queuePositionTemplate,
              setQueuePositionTemplate,
              'Olá, {cliente}! Sua posição foi atualizada: agora você é o {posicao}º…',
            ],
            [
              'Cliente chamado',
              queueCalledFlag,
              setQueueCalledFlag,
              queueCalledTemplate,
              setQueueCalledTemplate,
              'Olá, {cliente}! Chegou a sua vez… Apresente-se para o atendimento.',
            ],
          ] as const
        ).map(([label, flag, setFlag, template, setTemplate, placeholder]) => (
          <div key={label} className="space-y-1.5 border-t border-slate-600/40 pt-3 first:border-t-0 first:pt-0">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className={`text-sm font-semibold ${lightMode ? 'text-slate-800' : 'text-slate-100'}`}>
                {label}
              </span>
              <select
                value={flag}
                onChange={(e) => setFlag(e.target.value as 'inherit' | 'on' | 'off')}
                className={inputClass}
                aria-label={`Override ${label}`}
              >
                <option value="inherit">Herdar salão</option>
                <option value="on">Ligada</option>
                <option value="off">Desligada</option>
              </select>
            </div>
            <textarea
              className={`min-h-[72px] ${inputClass}`}
              value={template}
              onChange={(e) => setTemplate(e.target.value)}
              placeholder={placeholder}
            />
          </div>
        ))}
        <p className={`text-xs ${lightMode ? 'text-slate-500' : 'text-slate-400'}`}>
          Variáveis: {'{cliente}'} {'{barbeiro}'} {'{estabelecimento}'} {'{posicao}'} {'{linkFila}'}
        </p>
      </div>

      <div
        className={`rounded-2xl border p-4 ${lightMode ? 'border-slate-200 bg-white' : 'border-slate-700 bg-[#1d2a3e]'}`}
      >
        <p className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-400">
          Testar disparo
        </p>
        <p className={`mb-3 text-xs ${lightMode ? 'text-slate-500' : 'text-slate-400'}`}>
          Envia pelo webhook do salão usando a instance efetiva (sua ou a do salão). Salve as
          preferências antes se acabou de mudar a origem/instance.
        </p>
        <div className="flex flex-col gap-2 sm:flex-row">
          <input
            type="tel"
            value={testPhone}
            onChange={(e) => setTestPhone(e.target.value)}
            placeholder="(11) 99999-9999"
            className={inputClass}
          />
          <AdminButton
            type="button"
            disabled={testing || saving}
            onClick={async () => {
              const digits = onlyDigits(testPhone)
              if (digits.length < 10) {
                setError('Informe um celular com DDD para testar.')
                return
              }
              if (!gatewayUrl) {
                setError('Configure a URL do webhook n8n do salão (CRM → Webhook) antes de testar.')
                return
              }
              setTesting(true)
              setError('')
              setSuccess('')
              try {
                const saveRes = await authFetch('/professionals/me/whatsapp', {
                  method: 'PUT',
                  body: JSON.stringify({
                    source,
                    whatsappNumber: whatsappNumber.trim() || null,
                    evolutionInstance: evolutionInstance.trim() || null,
                    whatsappBookingTemplate: bookingTemplate.trim() || null,
                    ...queueOverridePayload(),
                  }),
                })
                const saveJson = await saveRes.json().catch(() => ({}))
                if (!saveRes.ok) throw new Error(saveJson.error || 'Falha ao salvar antes do teste.')
                const result = await testMyWhatsApp(digits)
                setSuccess(
                  `Teste enviado${result.instance ? ` via ${result.instance}` : ''}. Verifique o WhatsApp.`,
                )
                // Não recarrega a aba inteira após o teste — o load() + Evolution status
                // podia hanguear e sobrescrever o sucesso com "Failed to fetch".
              } catch (err) {
                const msg = err instanceof Error ? err.message : 'Falha no teste.'
                setError(
                  msg === 'Failed to fetch'
                    ? 'Falha de rede ao falar com a API (api.meucorteja.com). Confira internet, desative bloqueador e limpe o Service Worker do site (Application → Unregister), depois tente de novo.'
                    : msg,
                )
              } finally {
                setTesting(false)
              }
            }}
          >
            {testing ? 'Enviando…' : 'Testar'}
          </AdminButton>
        </div>
      </div>

      <AdminButton type="button" disabled={saving || testing} onClick={() => void save()}>
        {saving ? 'Salvando…' : 'Salvar'}
      </AdminButton>
    </div>
  )
}
