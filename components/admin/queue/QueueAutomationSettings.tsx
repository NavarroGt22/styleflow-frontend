'use client'

import { useEffect, useState, type ReactNode } from 'react'
import { AdminButton, inputClass, labelClass } from '../ui/AdminUi'
import { fetchSalon, updateSalon } from '@/lib/admin/api'
import type { SalonSettings } from '@/lib/admin/types'
import { resolveQueuePublicUrl } from '@/lib/admin/platform-urls'

const DEFAULT_QUEUE_POSITION_TEMPLATE =
  'Olá, {cliente}! Sua posição foi atualizada: agora você é o {posicao}º na fila de espera de {barbeiro}. Acompanhe: {linkFila}'

const DEFAULT_QUEUE_NEXT_TEMPLATE =
  'Olá, {cliente}! Você avançou e agora é o próximo na fila de {barbeiro}, no {estabelecimento}. Aguarde sua chamada para a cadeira. Acompanhe: {linkFila}'

const DEFAULT_QUEUE_CALLED_TEMPLATE =
  'Olá, {cliente}! Chegou a sua vez com {barbeiro}, no {estabelecimento}. Apresente-se para o atendimento.'

const QUEUE_TOKENS = [
  ['{cliente}', 'Nome'],
  ['{barbeiro}', 'Barbeiro'],
  ['{profissional}', 'Profissional'],
  ['{estabelecimento}', 'Salão'],
  ['{posicao}', 'Posição'],
  ['{linkFila}', 'Link da fila'],
  ['{link}', 'Link'],
] as const

function readQueueAutomation(data: SalonSettings) {
  return {
    positionOn: data.autoMsgQueuePositionEnabled === true,
    nextOn: data.autoMsgQueueNextEnabled === true,
    calledOn: data.autoMsgQueueCalledEnabled === true,
    positionTemplate: data.whatsappQueuePositionTemplate?.trim() || DEFAULT_QUEUE_POSITION_TEMPLATE,
    nextTemplate: data.whatsappQueueNextTemplate?.trim() || DEFAULT_QUEUE_NEXT_TEMPLATE,
    calledTemplate: data.whatsappQueueCalledTemplate?.trim() || DEFAULT_QUEUE_CALLED_TEMPLATE,
  }
}

function queueTemplateIgnored(sent: string, stored: string | null | undefined, fallback: string) {
  const sentValue = sent.trim() || null
  const storedValue = stored?.trim() || null
  if (storedValue === sentValue) return false
  return !(storedValue === null && sentValue === fallback)
}

function formatPreview(template: string, estabelecimento: string, link = '') {
  const filaLink = link || 'https://app.suabarbearia.com/fila'
  return template
    .replace(/{cliente}|{nome_cliente}/g, 'João')
    .replace(/{barbeiro}|{profissional}/g, 'Joel')
    .replace(/{estabelecimento}/g, estabelecimento)
    .replace(/{posicao}/g, '2')
    .replace(/{linkFila}/g, filaLink)
    .replace(/{link}|{link_agendamento}/g, link || filaLink)
}

function AutoMsgSwitch({
  checked,
  onChange,
  label,
  lightMode,
}: {
  checked: boolean
  onChange: (next: boolean) => void
  label: string
  lightMode: boolean
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className="inline-flex shrink-0 items-center gap-2"
    >
      <span
        className={`text-[10px] font-bold uppercase tracking-wide ${
          checked ? 'text-emerald-400' : lightMode ? 'text-slate-400' : 'text-slate-500'
        }`}
      >
        {checked ? 'Ligada' : 'Desligada'}
      </span>
      <span
        className={`relative inline-flex h-6 w-11 items-center rounded-full p-0.5 transition-colors ${
          checked ? 'bg-emerald-500' : lightMode ? 'bg-slate-300' : 'bg-slate-600'
        }`}
      >
        <span
          className={`size-5 rounded-full bg-white shadow transition-transform duration-200 ${
            checked ? 'translate-x-5' : 'translate-x-0'
          }`}
        />
      </span>
    </button>
  )
}

function AutoTemplateField({
  label,
  hint,
  value,
  onChange,
  defaultValue,
  previewName,
  previewLink,
  lightMode,
  enabled,
  onEnabledChange,
}: {
  label: string
  hint: ReactNode
  value: string
  onChange: (next: string) => void
  defaultValue: string
  previewName: string
  previewLink?: string
  lightMode: boolean
  enabled: boolean
  onEnabledChange: (next: boolean) => void
}) {
  return (
    <div>
      <div className="mb-1 flex items-center justify-between gap-3">
        <label className={labelClass(lightMode)}>{label}</label>
        <AutoMsgSwitch checked={enabled} onChange={onEnabledChange} label={label} lightMode={lightMode} />
      </div>
      <p className={`mb-2 text-xs leading-relaxed ${lightMode ? 'text-slate-500' : 'text-slate-400'}`}>{hint}</p>
      <textarea
        value={value}
        onChange={(e) => onChange(e.target.value)}
        rows={4}
        maxLength={1000}
        className={`${inputClass(lightMode)} h-auto py-3`}
        placeholder={defaultValue}
      />
      <div className="mt-2 flex flex-wrap gap-1.5">
        {QUEUE_TOKENS.map(([token, tokenLabel]) => (
          <button
            key={token}
            type="button"
            onClick={() => onChange(value.includes(token) ? value : `${value.trim()} ${token}`.trim())}
            className={`rounded-lg border px-2 py-0.5 text-[10px] font-semibold ${
              lightMode
                ? 'border-slate-200 text-slate-600 hover:bg-slate-50'
                : 'border-slate-600 text-slate-300 hover:bg-slate-800'
            }`}
          >
            {tokenLabel} {token}
          </button>
        ))}
        <button
          type="button"
          onClick={() => onChange(defaultValue)}
          className={`rounded-lg border px-2 py-0.5 text-[10px] font-semibold ${
            lightMode
              ? 'border-slate-200 text-slate-600 hover:bg-slate-50'
              : 'border-slate-600 text-slate-300 hover:bg-slate-800'
          }`}
        >
          Restaurar padrão
        </button>
      </div>
      <p className={`mt-2 text-[11px] leading-relaxed ${lightMode ? 'text-slate-500' : 'text-slate-400'}`}>
        Prévia: {formatPreview(value || defaultValue, previewName, previewLink)}
      </p>
    </div>
  )
}

type Props = {
  salonId?: string
  salonSlug?: string
  lightMode?: boolean
}

export default function QueueAutomationSettings({ salonId, salonSlug, lightMode = false }: Props) {
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  const [salon, setSalon] = useState<SalonSettings | null>(null)

  const [autoQueuePositionEnabled, setAutoQueuePositionEnabled] = useState(false)
  const [autoQueueNextEnabled, setAutoQueueNextEnabled] = useState(false)
  const [autoQueueCalledEnabled, setAutoQueueCalledEnabled] = useState(false)
  const [queuePositionTemplate, setQueuePositionTemplate] = useState(DEFAULT_QUEUE_POSITION_TEMPLATE)
  const [queueNextTemplate, setQueueNextTemplate] = useState(DEFAULT_QUEUE_NEXT_TEMPLATE)
  const [queueCalledTemplate, setQueueCalledTemplate] = useState(DEFAULT_QUEUE_CALLED_TEMPLATE)

  const queuePlanLimited = ['FREE', 'BASIC'].includes((salon?.tenant?.level || '').toUpperCase())
  const slug = salonSlug || salon?.slug || ''
  const publicUrl = slug
    ? resolveQueuePublicUrl(slug, {
        clientDomain: salon?.tenant?.clientDomain,
        customDomain: salon?.tenant?.customDomain,
      })
    : ''

  useEffect(() => {
    let cancelled = false
    async function load() {
      if (!salonId) {
        setLoading(false)
        setError('Salão não identificado.')
        return
      }
      setLoading(true)
      setError('')
      try {
        const data = await fetchSalon(salonId)
        if (cancelled) return
        setSalon(data)
        const queueAutomation = readQueueAutomation(data)
        setAutoQueuePositionEnabled(queueAutomation.positionOn)
        setAutoQueueNextEnabled(queueAutomation.nextOn)
        setAutoQueueCalledEnabled(queueAutomation.calledOn)
        setQueuePositionTemplate(queueAutomation.positionTemplate)
        setQueueNextTemplate(queueAutomation.nextTemplate)
        setQueueCalledTemplate(queueAutomation.calledTemplate)
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Erro ao carregar automação da fila.')
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    void load()
    return () => {
      cancelled = true
    }
  }, [salonId])

  async function handleSave() {
    if (!salonId) return
    setSaving(true)
    setError('')
    setSuccess('')
    try {
      const updated = await updateSalon(salonId, {
        autoMsgQueuePositionEnabled: autoQueuePositionEnabled,
        autoMsgQueueNextEnabled: autoQueueNextEnabled,
        autoMsgQueueCalledEnabled: autoQueueCalledEnabled,
        whatsappQueuePositionTemplate: queuePositionTemplate.trim() || null,
        whatsappQueueNextTemplate: queueNextTemplate.trim() || null,
        whatsappQueueCalledTemplate: queueCalledTemplate.trim() || null,
      })
      setSalon(updated)
      const queueSaved = readQueueAutomation(updated)
      setAutoQueuePositionEnabled(queueSaved.positionOn)
      setAutoQueueNextEnabled(queueSaved.nextOn)
      setAutoQueueCalledEnabled(queueSaved.calledOn)
      setQueuePositionTemplate(queueSaved.positionTemplate)
      setQueueNextTemplate(queueSaved.nextTemplate)
      setQueueCalledTemplate(queueSaved.calledTemplate)

      const ignored =
        autoQueuePositionEnabled !== queueSaved.positionOn ||
        autoQueueNextEnabled !== queueSaved.nextOn ||
        autoQueueCalledEnabled !== queueSaved.calledOn ||
        queueTemplateIgnored(
          queuePositionTemplate,
          updated.whatsappQueuePositionTemplate,
          DEFAULT_QUEUE_POSITION_TEMPLATE,
        ) ||
        queueTemplateIgnored(queueNextTemplate, updated.whatsappQueueNextTemplate, DEFAULT_QUEUE_NEXT_TEMPLATE) ||
        queueTemplateIgnored(queueCalledTemplate, updated.whatsappQueueCalledTemplate, DEFAULT_QUEUE_CALLED_TEMPLATE)

      setSuccess(
        ignored
          ? 'Salvo. Nos planos Free/Basic a automação da fila pode não persistir — use Pro/Enterprise.'
          : 'Automação da fila salva.',
      )
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível salvar a automação.')
    } finally {
      setSaving(false)
    }
  }

  if (loading) {
    return (
      <div
        className={`rounded-2xl border p-4 text-sm ${
          lightMode ? 'border-gray-100 bg-white text-slate-500' : 'border-slate-700 bg-slate-800 text-slate-400'
        }`}
      >
        Carregando automação WhatsApp da fila…
      </div>
    )
  }

  return (
    <div
      className={`rounded-2xl border p-5 shadow-sm ${
        lightMode ? 'border-gray-100 bg-white' : 'border-slate-700 bg-slate-800'
      }`}
    >
      <h2 className={`text-lg font-bold ${lightMode ? 'text-gray-900' : 'text-white'}`}>
        Automação WhatsApp da fila
      </h2>
      <p className={`mt-1 text-sm ${lightMode ? 'text-slate-500' : 'text-slate-400'}`}>
        Disparadas quando a fila muda (chamar, pular, sair, reordenar). Se o avanço tornar o cliente o{' '}
        <strong>próximo</strong>, vale só a mensagem de próximo.
      </p>

      {queuePlanLimited ? (
        <p
          className={`mt-3 rounded-xl border px-3 py-2 text-xs ${
            lightMode
              ? 'border-slate-200 bg-slate-50 text-slate-600'
              : 'border-slate-600 bg-[#0f1a2a] text-slate-300'
          }`}
        >
          Plano {salon?.tenant?.level}: os interruptores ficam visíveis, mas a persistência da automação da fila
          vale nos planos Pro e Enterprise.
        </p>
      ) : null}

      {error ? (
        <p className="mt-3 rounded-xl border border-rose-500/30 bg-rose-950/20 px-3 py-2 text-xs text-rose-200">
          {error}
        </p>
      ) : null}
      {success ? (
        <p className="mt-3 rounded-xl border border-emerald-500/30 bg-emerald-950/20 px-3 py-2 text-xs text-emerald-200">
          {success}
        </p>
      ) : null}

      <div className="mt-4 space-y-4">
        <AutoTemplateField
          lightMode={lightMode}
          label="Fila: você é o próximo"
          hint={
            <>
              Quando o cliente vira o 1º da espera. Peça para <strong>aguardar a chamada</strong>.
            </>
          }
          value={queueNextTemplate}
          onChange={setQueueNextTemplate}
          defaultValue={DEFAULT_QUEUE_NEXT_TEMPLATE}
          previewName={salon?.name || 'Barbearia'}
          previewLink={publicUrl || undefined}
          enabled={autoQueueNextEnabled}
          onEnabledChange={setAutoQueueNextEnabled}
        />
        <AutoTemplateField
          lightMode={lightMode}
          label="Fila: posição atualizada"
          hint={
            <>
              Quando a posição muda e o cliente <strong>não</strong> é o próximo. Use {'{posicao}'}.
            </>
          }
          value={queuePositionTemplate}
          onChange={setQueuePositionTemplate}
          defaultValue={DEFAULT_QUEUE_POSITION_TEMPLATE}
          previewName={salon?.name || 'Barbearia'}
          previewLink={publicUrl || undefined}
          enabled={autoQueuePositionEnabled}
          onEnabledChange={setAutoQueuePositionEnabled}
        />
        <AutoTemplateField
          lightMode={lightMode}
          label="Fila: cliente chamado"
          hint={
            <>
              Quando o barbeiro chama o cliente. Peça para se apresentar à cadeira.
            </>
          }
          value={queueCalledTemplate}
          onChange={setQueueCalledTemplate}
          defaultValue={DEFAULT_QUEUE_CALLED_TEMPLATE}
          previewName={salon?.name || 'Barbearia'}
          previewLink={publicUrl || undefined}
          enabled={autoQueueCalledEnabled}
          onEnabledChange={setAutoQueueCalledEnabled}
        />
      </div>

      <div className="mt-5">
        <AdminButton onClick={() => void handleSave()} disabled={saving || !salonId}>
          {saving ? 'Salvando…' : 'Salvar automação da fila'}
        </AdminButton>
      </div>
    </div>
  )
}
