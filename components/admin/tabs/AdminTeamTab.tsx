'use client'

import {
  Check,
  Clock3,
  Eye,
  EyeOff,
  Filter,
  Mail,
  Pencil,
  Phone,
  Plus,
  Search,
  Shield,
  UserRound,
  Users,
  Percent,
} from 'lucide-react'
import { FormEvent, useEffect, useMemo, useState } from 'react'
import {
  AdminButton,
  AdminEmpty,
  AdminError,
  AdminLoading,
  AdminModal,
  inputClass,
  labelClass,
  sectionClass,
} from '../ui/AdminUi'
import { useConfirm } from '../ui/useConfirm'
import type { AdminTabProps, Professional } from '@/lib/admin/types'
import { createProfessional, deleteProfessional, fetchSalonStaff, updateProfessional } from '@/lib/admin/api'
import { getSessionUser } from '@/lib/auth'

const ACCENT = 'var(--brand, #d5a85c)'
const PREP_OPTIONS = [0, 5, 10, 15, 20, 25, 30, 60] as const

type RoleFilter = 'ALL' | 'BARBER' | 'RECEPTIONIST'

function formatPhone(phone?: string | null) {
  if (!phone) return '—'
  const digits = phone.replace(/\D/g, '')
  if (digits.length === 11) return `(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7)}`
  if (digits.length === 10) return `(${digits.slice(0, 2)}) ${digits.slice(2, 6)}-${digits.slice(6)}`
  return phone
}

function isReceptionistMember(member: Professional) {
  return member.user?.role === 'RECEPTIONIST' || member.bookable === false
}

function roleLabel(member: Professional, isOwner: boolean) {
  if (isOwner) return 'Dono / Barbeiro'
  if (isReceptionistMember(member)) return 'Atendimento'
  return 'Barbeiro'
}

function initials(name?: string) {
  if (!name) return '?'
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
  return `${parts[0][0] ?? ''}${parts[parts.length - 1][0] ?? ''}`.toUpperCase()
}

export default function AdminTeamTab({ salonId, lightMode = false, ownerUserId }: AdminTabProps) {
  const { confirm, confirmDialog } = useConfirm(lightMode)
  const sessionUser = getSessionUser()
  const resolvedOwnerId = ownerUserId ?? sessionUser?.id

  const [team, setTeam] = useState<Professional[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [modal, setModal] = useState<'create' | 'edit' | null>(null)
  const [editing, setEditing] = useState<Professional | null>(null)
  const [saving, setSaving] = useState(false)
  const [showPassword, setShowPassword] = useState(false)
  const [roleFilter, setRoleFilter] = useState<RoleFilter>('ALL')
  const [query, setQuery] = useState('')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [form, setForm] = useState({
    name: '',
    email: '',
    phone: '',
    staffKind: 'BARBER' as 'BARBER' | 'RECEPTIONIST',
    commissionRate: '30',
    workStart: '09:00',
    workEnd: '18:00',
    prepMinutes: '0',
    password: '',
  })

  async function load() {
    if (!salonId) {
      setLoading(false)
      setError('Salão não identificado. Faça login novamente.')
      return
    }
    setLoading(true)
    setError('')
    try {
      setTeam(await fetchSalonStaff(salonId))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao carregar equipe.')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    load()
  }, [salonId])

  const barbers = useMemo(() => team.filter((m) => !isReceptionistMember(m)), [team])
  const reception = useMemo(() => team.filter((m) => isReceptionistMember(m)), [team])

  const avgCommission = useMemo(() => {
    const rates = barbers
      .filter((m) => {
        const isOwner = m.userId === resolvedOwnerId || m.user?.id === resolvedOwnerId
        return !isOwner && (m.commissionRate ?? 0) > 0
      })
      .map((m) => m.commissionRate ?? 0)
    if (!rates.length) return 0
    return Math.round(rates.reduce((a, b) => a + b, 0) / rates.length)
  }, [barbers, resolvedOwnerId])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return team.filter((m) => {
      const receptionist = isReceptionistMember(m)
      if (roleFilter === 'BARBER' && receptionist) return false
      if (roleFilter === 'RECEPTIONIST' && !receptionist) return false
      if (!q) return true
      const hay = `${m.user?.name || ''} ${m.user?.email || ''} ${m.user?.phone || ''}`.toLowerCase()
      return hay.includes(q)
    })
  }, [team, roleFilter, query])

  useEffect(() => {
    if (!selectedId && filtered[0]) setSelectedId(filtered[0].id)
    else if (selectedId && !filtered.some((m) => m.id === selectedId)) {
      setSelectedId(filtered[0]?.id ?? null)
    }
  }, [filtered, selectedId])

  const selected = filtered.find((m) => m.id === selectedId) ?? null

  function openCreate() {
    setEditing(null)
    setShowPassword(false)
    setForm({
      name: '',
      email: '',
      phone: '',
      staffKind: 'BARBER',
      commissionRate: '30',
      workStart: '09:00',
      workEnd: '18:00',
      prepMinutes: '0',
      password: '',
    })
    setModal('create')
  }

  function openEdit(member: Professional) {
    setEditing(member)
    setShowPassword(false)
    const receptionist = isReceptionistMember(member)
    setForm({
      name: member.user?.name || '',
      email: member.user?.email || '',
      phone: member.user?.phone || '',
      staffKind: receptionist ? 'RECEPTIONIST' : 'BARBER',
      commissionRate: String(member.commissionRate ?? 0),
      workStart: member.workStart || '09:00',
      workEnd: member.workEnd || '18:00',
      prepMinutes: String(member.prepMinutes ?? 0),
      password: '',
    })
    setModal('edit')
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    if (!salonId) return
    setSaving(true)
    setError('')
    try {
      if (modal === 'create') {
        if (!form.password || form.password.length < 8) {
          setError('Informe uma senha com pelo menos 8 caracteres.')
          return
        }
        await createProfessional({
          salonId,
          name: form.name,
          email: form.email,
          phone: form.phone,
          staffKind: form.staffKind,
          commissionRate: form.staffKind === 'RECEPTIONIST' ? 0 : Number(form.commissionRate),
          workStart: form.workStart,
          workEnd: form.workEnd,
          prepMinutes: Number(form.prepMinutes) || 0,
          password: form.password,
        })
      } else if (editing) {
        await updateProfessional(editing.id, {
          name: form.name,
          phone: form.phone,
          commissionRate: form.staffKind === 'RECEPTIONIST' ? 0 : Number(form.commissionRate),
          workStart: form.staffKind === 'BARBER' ? form.workStart : undefined,
          workEnd: form.staffKind === 'BARBER' ? form.workEnd : undefined,
          prepMinutes: form.staffKind === 'RECEPTIONIST' ? 0 : Number(form.prepMinutes) || 0,
          password: form.password || undefined,
        })
      }
      setModal(null)
      await load()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao salvar profissional.')
    } finally {
      setSaving(false)
    }
  }

  async function handleDeactivate(member: Professional) {
    const isOwner = member.userId === resolvedOwnerId || member.user?.id === resolvedOwnerId
    if (isOwner) {
      setError('Não é possível desativar o dono do salão.')
      return
    }
    const ok = await confirm({
      message: (
        <>
          Desativar <strong>{member.user?.name || 'este profissional'}</strong>? Ele deixa de aparecer para os
          clientes e perde o acesso ao painel.
        </>
      ),
      confirmLabel: 'Sim, desativar',
    })
    if (!ok) return
    try {
      await deleteProfessional(member.id)
      if (selectedId === member.id) setSelectedId(null)
      await load()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao desativar.')
    }
  }

  const kpiCards = [
    {
      label: 'Profissionais ativos',
      value: String(team.length),
      icon: Users,
      hint: `${barbers.length} barbeiros · ${reception.length} atendimento`,
    },
    {
      label: 'Barbeiros',
      value: String(barbers.length),
      icon: UserRound,
      hint: 'Aparecem no agendamento',
    },
    {
      label: 'Atendimento',
      value: String(reception.length),
      icon: Shield,
      hint: 'Agenda e fila do salão',
    },
    {
      label: 'Comissão média',
      value: `${avgCommission}%`,
      icon: Percent,
      hint: 'Só barbeiros com comissão',
    },
  ]

  const roleChips: { id: RoleFilter; label: string; count: number }[] = [
    { id: 'ALL', label: 'Todos', count: team.length },
    { id: 'BARBER', label: 'Barbeiros', count: barbers.length },
    { id: 'RECEPTIONIST', label: 'Recepção', count: reception.length },
  ]

  const shell = lightMode
    ? 'border-slate-200 bg-white text-slate-900'
    : 'border-slate-600 bg-[#0f1a2a] text-white'
  const muted = lightMode ? 'text-slate-500' : 'text-slate-400'
  const softBg = lightMode ? 'bg-slate-50' : 'bg-[#142035]'
  const rowHover = lightMode ? 'hover:bg-slate-50' : 'hover:bg-white/5'
  const selectedRow = lightMode
    ? 'bg-[color-mix(in_srgb,var(--brand,#d5a85c)_14%,white)]'
    : 'bg-[color-mix(in_srgb,var(--brand,#d5a85c)_18%,transparent)]'

  return (
    <section className={sectionClass(lightMode)}>
      <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h3 className={`text-base font-bold ${lightMode ? 'text-slate-900' : 'text-white'}`}>Equipe</h3>
          <p className={`text-sm ${muted}`}>
            Gerencie barbeiros, atendimento e permissões da sua barbearia.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <AdminButton onClick={openCreate} className="h-10">
            <Plus className="size-4" /> Novo profissional
          </AdminButton>
        </div>
      </div>

      {error ? (
        <div className="mb-4">
          <AdminError message={error} />
        </div>
      ) : null}

      {loading ? (
        <AdminLoading lightMode={lightMode} />
      ) : (
        <>
          <div className="mb-4 grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-4">
            {kpiCards.map((kpi) => {
              const Icon = kpi.icon
              return (
                <div key={kpi.label} className={`rounded-2xl border p-3 sm:p-4 ${shell}`}>
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <p className={`text-[11px] font-semibold uppercase tracking-wide ${muted}`}>{kpi.label}</p>
                    <span
                      className="inline-flex size-8 items-center justify-center rounded-xl"
                      style={{ backgroundColor: `color-mix(in srgb, ${ACCENT} 18%, transparent)`, color: ACCENT }}
                    >
                      <Icon className="size-4" />
                    </span>
                  </div>
                  <p className="text-2xl font-bold tracking-tight">{kpi.value}</p>
                  <p className={`mt-1 text-xs ${muted}`}>{kpi.hint}</p>
                </div>
              )
            })}
          </div>

          <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(280px,360px)]">
            <div className={`overflow-hidden rounded-2xl border ${shell}`}>
              <div
                className="scrollbar-none flex gap-2 overflow-x-auto border-b px-3 py-3 [-webkit-overflow-scrolling:touch] sm:px-4"
                style={{ WebkitOverflowScrolling: 'touch' }}
              >
                {roleChips.map((chip) => {
                  const active = roleFilter === chip.id
                  return (
                    <button
                      key={chip.id}
                      type="button"
                      onClick={() => setRoleFilter(chip.id)}
                      className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-bold transition ${
                        active
                          ? 'text-white'
                          : lightMode
                            ? 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                            : 'bg-white/5 text-slate-300 hover:bg-white/10'
                      }`}
                      style={active ? { backgroundColor: ACCENT } : undefined}
                    >
                      {chip.label} ({chip.count})
                    </button>
                  )
                })}
              </div>

              <div className="grid grid-cols-1 gap-3 border-b px-3 py-3 sm:grid-cols-[1fr_auto] sm:px-4">
                <label className={`relative flex items-center gap-2 rounded-xl border px-3 ${lightMode ? 'border-slate-200 bg-white' : 'border-slate-600 bg-[#0b1422]'}`}>
                  <Search className={`size-4 shrink-0 ${muted}`} />
                  <input
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Buscar por nome, e-mail ou telefone"
                    className={`h-10 w-full bg-transparent text-sm outline-none ${lightMode ? 'text-slate-900 placeholder:text-slate-400' : 'text-white placeholder:text-slate-500'}`}
                  />
                </label>
                <button
                  type="button"
                  className={`inline-flex h-10 items-center justify-center gap-2 rounded-xl border px-3 text-xs font-bold ${lightMode ? 'border-slate-200 text-slate-700' : 'border-slate-600 text-slate-300'}`}
                >
                  <Filter className="size-3.5" /> Filtros
                </button>
              </div>

              {!filtered.length ? (
                <div className="p-6">
                  <AdminEmpty lightMode={lightMode} text="Nenhum profissional encontrado." />
                </div>
              ) : (
                <>
                  <div className={`hidden border-b px-4 py-2 text-[11px] font-semibold uppercase tracking-wide md:grid md:grid-cols-[minmax(0,1.4fr)_0.9fr_1fr_0.7fr_0.7fr] md:gap-3 ${softBg} ${muted}`}>
                    <span>Profissional</span>
                    <span>Cargo</span>
                    <span>Escala / Turno</span>
                    <span>Status</span>
                    <span>Comissão</span>
                  </div>
                  <ul className={`divide-y ${lightMode ? 'divide-slate-100' : 'divide-slate-700'}`}>
                    {filtered.map((member) => {
                      const isOwner = member.userId === resolvedOwnerId || member.user?.id === resolvedOwnerId
                      const receptionist = isReceptionistMember(member)
                      const active = member.id === selectedId
                      const commission =
                        isOwner || receptionist || member.commissionRate === 0
                          ? '0%'
                          : `${member.commissionRate}%`
                      return (
                        <li key={member.id}>
                          <button
                            type="button"
                            onClick={() => setSelectedId(member.id)}
                            className={`grid w-full grid-cols-1 gap-2 px-3 py-3 text-left transition md:grid-cols-[minmax(0,1.4fr)_0.9fr_1fr_0.7fr_0.7fr] md:items-center md:gap-3 md:px-4 ${rowHover} ${active ? selectedRow : ''}`}
                          >
                            <div className="flex min-w-0 items-center gap-3">
                              <span
                                className="inline-flex size-10 shrink-0 items-center justify-center rounded-full text-xs font-bold text-white"
                                style={{ backgroundColor: ACCENT }}
                              >
                                {initials(member.user?.name)}
                              </span>
                              <div className="min-w-0">
                                <p className="truncate font-bold">{member.user?.name || 'Profissional'}</p>
                                <p className={`truncate text-xs ${muted}`}>{member.user?.email || '—'}</p>
                              </div>
                            </div>
                            <div>
                              <span
                                className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                                  receptionist
                                    ? 'bg-sky-100 text-sky-800'
                                    : 'bg-emerald-100 text-emerald-800'
                                }`}
                              >
                                {roleLabel(member, isOwner)}
                              </span>
                            </div>
                            <p className={`flex items-center gap-1.5 text-sm ${muted}`}>
                              <Clock3 className="size-3.5 shrink-0" />
                              {receptionist ? 'Salão inteiro' : `${member.workStart} – ${member.workEnd}`}
                            </p>
                            <span className="inline-flex w-fit items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700">
                              <Check className="size-3.5" /> Ativo
                            </span>
                            <p className="text-sm font-semibold" style={{ color: ACCENT }}>
                              {commission}
                            </p>
                          </button>
                        </li>
                      )
                    })}
                  </ul>
                </>
              )}
            </div>

            <aside className={`sticky top-4 overflow-hidden rounded-2xl border ${shell}`}>
              {!selected ? (
                <div className="p-6">
                  <AdminEmpty lightMode={lightMode} text="Selecione um profissional." />
                </div>
              ) : (
                (() => {
                  const isOwner =
                    selected.userId === resolvedOwnerId || selected.user?.id === resolvedOwnerId
                  const receptionist = isReceptionistMember(selected)
                  const commission =
                    isOwner || receptionist || selected.commissionRate === 0
                      ? '0% (lucro da casa)'
                      : `${selected.commissionRate}%`
                  return (
                    <div className="flex h-full flex-col">
                      <div className={`border-b px-4 py-4 ${softBg}`}>
                        <div className="flex items-start gap-3">
                          <span
                            className="inline-flex size-14 shrink-0 items-center justify-center rounded-2xl text-sm font-bold text-white"
                            style={{ backgroundColor: ACCENT }}
                          >
                            {initials(selected.user?.name)}
                          </span>
                          <div className="min-w-0 flex-1">
                            <h4 className="truncate text-lg font-bold">{selected.user?.name || 'Profissional'}</h4>
                            <p className={`text-sm ${muted}`}>{roleLabel(selected, isOwner)}</p>
                            <div className="mt-2 flex flex-wrap gap-2">
                              {selected.user?.phone ? (
                                <a
                                  href={`https://wa.me/55${selected.user.phone.replace(/\D/g, '')}`}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-bold"
                                  style={{ borderColor: ACCENT, color: ACCENT }}
                                >
                                  WhatsApp
                                </a>
                              ) : null}
                              {selected.user?.phone ? (
                                <a
                                  href={`tel:${selected.user.phone}`}
                                  className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-bold ${lightMode ? 'border-slate-200 text-slate-700' : 'border-slate-600 text-slate-300'}`}
                                >
                                  <Phone className="size-3" /> Ligar
                                </a>
                              ) : null}
                            </div>
                          </div>
                        </div>
                      </div>

                      <div className="space-y-4 px-4 py-4">
                        <div className="space-y-2 text-sm">
                          <p className={`flex items-center gap-2 ${muted}`}>
                            <Phone className="size-3.5 shrink-0" />
                            {formatPhone(selected.user?.phone)}
                          </p>
                          <p className={`flex items-center gap-2 ${muted}`}>
                            <Mail className="size-3.5 shrink-0" />
                            <span className="truncate">{selected.user?.email || '—'}</span>
                          </p>
                          <p className={`flex items-center gap-2 ${muted}`}>
                            <Clock3 className="size-3.5 shrink-0" />
                            {receptionist
                              ? 'Turno: agenda e fila do salão'
                              : `Turno: ${selected.workStart} – ${selected.workEnd}`}
                          </p>
                          <p className={`flex items-center gap-2 ${muted}`}>
                            <Percent className="size-3.5 shrink-0" />
                            Comissão: {commission}
                          </p>
                        </div>

                        <div className="grid grid-cols-2 gap-2">
                          <div className={`rounded-xl border p-3 ${lightMode ? 'border-slate-200' : 'border-slate-600'}`}>
                            <p className={`text-[10px] font-semibold uppercase ${muted}`}>Status</p>
                            <p className="mt-1 text-sm font-bold text-emerald-600">Ativo</p>
                          </div>
                          <div className={`rounded-xl border p-3 ${lightMode ? 'border-slate-200' : 'border-slate-600'}`}>
                            <p className={`text-[10px] font-semibold uppercase ${muted}`}>Preparação</p>
                            <p className="mt-1 text-sm font-bold">
                              {receptionist
                                ? '—'
                                : !selected.prepMinutes
                                  ? 'Sem preparação'
                                  : `${selected.prepMinutes} min`}
                            </p>
                          </div>
                        </div>
                      </div>

                      <div className={`mt-auto grid gap-2 border-t p-4 ${lightMode ? 'border-slate-200' : 'border-slate-600'}`}>
                        <AdminButton onClick={() => openEdit(selected)} className="h-10 w-full justify-center">
                          <Pencil className="size-3.5" /> Editar profissional
                        </AdminButton>
                        <AdminButton
                          variant="danger"
                          onClick={() => handleDeactivate(selected)}
                          className="h-10 w-full justify-center"
                          disabled={isOwner}
                        >
                          Desativar
                        </AdminButton>
                      </div>
                    </div>
                  )
                })()
              )}
            </aside>
          </div>
        </>
      )}

      {modal ? (
        <AdminModal
          title={modal === 'create' ? 'Novo profissional' : 'Editar profissional'}
          onClose={() => setModal(null)}
          lightMode={lightMode}
        >
          <form onSubmit={handleSubmit} className="space-y-3">
            <div>
              <label className={labelClass(lightMode)}>Nome</label>
              <input
                required
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                className={inputClass(lightMode)}
              />
            </div>
            <div>
              <label className={labelClass(lightMode)}>Função</label>
              {modal === 'create' ? (
                <select
                  value={form.staffKind}
                  onChange={(e) => {
                    const staffKind = e.target.value as 'BARBER' | 'RECEPTIONIST'
                    setForm({
                      ...form,
                      staffKind,
                      commissionRate: staffKind === 'RECEPTIONIST' ? '0' : form.commissionRate || '30',
                      prepMinutes: staffKind === 'RECEPTIONIST' ? '0' : form.prepMinutes,
                    })
                  }}
                  className={inputClass(lightMode)}
                >
                  <option value="BARBER">Barbeiro</option>
                  <option value="RECEPTIONIST">Atendimento (só agenda e fila)</option>
                </select>
              ) : (
                <input
                  readOnly
                  value={form.staffKind === 'RECEPTIONIST' ? 'Atendimento (só agenda e fila)' : 'Barbeiro'}
                  className={`${inputClass(lightMode)} opacity-80`}
                />
              )}
              <p className={`mt-1 text-xs ${muted}`}>
                {form.staffKind === 'RECEPTIONIST'
                  ? 'Acessa agenda e fila do salão inteiro, registra pagamento e conclui horários. Não aparece no booking do cliente e não tem comissão nem serviços bookable.'
                  : 'Aparece no agendamento do cliente, recebe comissão e oferece serviços.'}
              </p>
            </div>
            {modal === 'create' ? (
              <div>
                <label className={labelClass(lightMode)}>E-mail</label>
                <input
                  required
                  type="email"
                  value={form.email}
                  onChange={(e) => setForm({ ...form, email: e.target.value })}
                  className={inputClass(lightMode)}
                />
              </div>
            ) : null}
            <div>
              <label className={labelClass(lightMode)}>Telefone</label>
              <input
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
                className={inputClass(lightMode)}
              />
            </div>
            {form.staffKind === 'BARBER' ? (
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className={labelClass(lightMode)}>Comissão %</label>
                  <input
                    required
                    type="number"
                    min="0"
                    max="100"
                    value={form.commissionRate}
                    onChange={(e) => setForm({ ...form, commissionRate: e.target.value })}
                    className={inputClass(lightMode)}
                  />
                </div>
                <div>
                  <label className={labelClass(lightMode)}>Início</label>
                  <input
                    type="time"
                    value={form.workStart}
                    onChange={(e) => setForm({ ...form, workStart: e.target.value })}
                    className={inputClass(lightMode)}
                  />
                </div>
                <div>
                  <label className={labelClass(lightMode)}>Fim</label>
                  <input
                    type="time"
                    value={form.workEnd}
                    onChange={(e) => setForm({ ...form, workEnd: e.target.value })}
                    className={inputClass(lightMode)}
                  />
                </div>
              </div>
            ) : (
              <div
                className={`rounded-xl border px-3 py-2.5 text-xs ${
                  lightMode
                    ? 'border-sky-200 bg-sky-50 text-sky-900'
                    : 'border-sky-500/30 bg-sky-500/10 text-sky-100'
                }`}
              >
                Sem comissão e sem serviços bookable. O cliente não agenda com este perfil.
              </div>
            )}
            {form.staffKind === 'BARBER' ? (
              <div>
                <label className={labelClass(lightMode)}>Tempo de preparação após o atendimento</label>
                <select
                  value={
                    PREP_OPTIONS.includes(Number(form.prepMinutes) as (typeof PREP_OPTIONS)[number])
                      ? form.prepMinutes
                      : '0'
                  }
                  onChange={(e) => setForm({ ...form, prepMinutes: e.target.value })}
                  className={inputClass(lightMode)}
                >
                  {PREP_OPTIONS.map((minutes) => (
                    <option key={minutes} value={minutes}>
                      {minutes === 0 ? 'Sem preparação' : `${minutes} minutos`}
                    </option>
                  ))}
                </select>
                <p className={`mt-1 text-xs ${muted}`}>
                  Minutos extras depois do serviço deste barbeiro. Sem preparação não acrescenta bloqueio.
                </p>
              </div>
            ) : null}
            <div>
              <label className={labelClass(lightMode)}>
                {modal === 'create' ? 'Senha do funcionário' : 'Nova senha (opcional)'}
              </label>
              <div className="relative">
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={form.password}
                  onChange={(e) => setForm({ ...form, password: e.target.value })}
                  autoComplete="new-password"
                  className={`${inputClass(lightMode)} pr-11`}
                  placeholder={modal === 'create' ? 'Mínimo 8 caracteres' : 'Deixe em branco para manter'}
                />
                <button
                  type="button"
                  aria-label={showPassword ? 'Ocultar senha' : 'Mostrar senha'}
                  onClick={() => setShowPassword((v) => !v)}
                  className={`absolute right-3 top-1/2 -translate-y-1/2 transition-colors ${
                    lightMode ? 'text-slate-500 hover:text-slate-800' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                </button>
              </div>
            </div>
            <div className="flex justify-end gap-3 pt-2">
              <button type="button" onClick={() => setModal(null)} className="text-sm font-semibold text-slate-500">
                Cancelar
              </button>
              <AdminButton type="submit" disabled={saving}>
                {saving ? 'Salvando...' : 'Salvar'}
              </AdminButton>
            </div>
          </form>
        </AdminModal>
      ) : null}
      {confirmDialog}
    </section>
  )
}
