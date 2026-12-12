'use client'

import { FormEvent, ReactNode, useEffect, useMemo, useState } from 'react'
import {
  ChevronLeft,
  ChevronRight,
  Download,
  Filter,
  Gift,
  Pencil,
  Phone,
  Repeat,
  Search,
} from 'lucide-react'
import { AdminButton, AdminEmpty, inputClass, labelClass } from '../ui/AdminUi'
import type { Appointment, SalonCustomer } from '@/lib/admin/types'
import type { ClientGroup } from '@/lib/admin/api'

/** Segue a cor/tema do salão (AdminPageShell → --brand). */
const ACCENT = 'var(--brand, #d5a85c)'
const CLIENTS_PER_PAGE = 7

type ListFilter = 'all' | 'active' | 'inactive' | 'subscription'

type Props = {
  lightMode?: boolean
  customers: SalonCustomer[]
  groups: ClientGroup[]
  professionals: { id: string; user?: { name?: string } | null }[]
  query: string
  onQueryChange: (value: string) => void
  onSearch: (event: FormEvent) => void
  onClearSearch: () => void
  groupFilter: string
  barberFilter: string
  onGroupFilter: (groupId: string) => void
  onBarberFilter: (professionalId: string) => void
  cutMonth: string
  onCutMonth: (month: string) => void
  /** customerId → plan name when ACTIVE / PENDING */
  subscriptionByCustomer: Map<string, { name: string; status: string }>
  appointments: Appointment[]
  editingCustomerId: string | null
  editName: string
  editPhone: string
  savingCustomer: boolean
  onEditName: (value: string) => void
  onEditPhone: (value: string) => void
  onStartEdit: (customer: SalonCustomer) => void
  onCancelEdit: () => void
  onSaveEdit: () => void
  enrollCustomerId: string | null
  onOpenEnroll: (customerId: string) => void
  enrollBox: ReactNode
  onRedeem: (earnId: string) => void
  onNavigateAgenda?: () => void
}

function initials(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('')
}

function formatPhone(phone?: string | null) {
  if (!phone) return '—'
  const d = phone.replace(/\D/g, '')
  if (d.length === 11) return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`
  if (d.length === 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`
  return phone
}

function money(value: number) {
  return value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
}

function aptLabel(apt: Appointment) {
  if (apt.items?.length) return apt.items.map((i) => i.name).filter(Boolean).join(' + ')
  return apt.service?.name || 'Atendimento'
}

function aptPrice(apt: Appointment) {
  if (apt.quotedPrice != null && Number(apt.quotedPrice) > 0) return Number(apt.quotedPrice)
  if (apt.items?.length) return apt.items.reduce((sum, row) => sum + Number(row.unitPrice || 0), 0)
  if (apt.service?.price != null) return Number(apt.service.price)
  if (apt.paymentTotalCents != null) return apt.paymentTotalCents / 100
  return 0
}

function aptCustomerId(apt: Appointment) {
  return apt.customerId || apt.customer?.id || ''
}

export default function AdminClientsListPanel({
  lightMode = false,
  customers,
  groups,
  professionals,
  query,
  onQueryChange,
  onSearch,
  onClearSearch,
  groupFilter,
  barberFilter,
  onGroupFilter,
  onBarberFilter,
  cutMonth,
  onCutMonth,
  subscriptionByCustomer,
  appointments,
  editingCustomerId,
  editName,
  editPhone,
  savingCustomer,
  onEditName,
  onEditPhone,
  onStartEdit,
  onCancelEdit,
  onSaveEdit,
  enrollCustomerId,
  onOpenEnroll,
  enrollBox,
  onRedeem,
  onNavigateAgenda,
}: Props) {
  const [listFilter, setListFilter] = useState<ListFilter>('all')
  const [filtersOpen, setFiltersOpen] = useState(false)
  const [page, setPage] = useState(1)
  const [selectedId, setSelectedId] = useState<string | null>(null)

  const title = lightMode ? 'text-slate-900' : 'text-white'
  const muted = lightMode ? 'text-slate-500' : 'text-slate-400'
  const card = lightMode ? 'border-slate-200 bg-white' : 'border-slate-700 bg-slate-900/60'
  const shell = lightMode ? 'bg-[#f3f4f6]' : 'bg-transparent'

  const filtered = useMemo(() => {
    return customers.filter((c) => {
      if (listFilter === 'active') return c.isActive !== false
      if (listFilter === 'inactive') return c.isActive === false
      if (listFilter === 'subscription') return subscriptionByCustomer.has(c.id)
      return true
    })
  }, [customers, listFilter, subscriptionByCustomer])

  const totalPages = Math.max(1, Math.ceil(filtered.length / CLIENTS_PER_PAGE))
  const pageSafe = Math.min(page, totalPages)
  const paged = useMemo(() => {
    const start = (pageSafe - 1) * CLIENTS_PER_PAGE
    return filtered.slice(start, start + CLIENTS_PER_PAGE)
  }, [filtered, pageSafe])

  useEffect(() => {
    setPage(1)
  }, [listFilter, query, groupFilter, barberFilter, cutMonth, customers.length])

  useEffect(() => {
    if (!selectedId && paged[0]) setSelectedId(paged[0].id)
    else if (selectedId && !filtered.some((c) => c.id === selectedId)) {
      setSelectedId(paged[0]?.id ?? null)
    }
  }, [paged, filtered, selectedId])

  const selected = filtered.find((c) => c.id === selectedId) ?? null
  const selectedSub = selected ? subscriptionByCustomer.get(selected.id) : undefined

  const history = useMemo(() => {
    if (!selected) return []
    return appointments
      .filter((apt) => {
        if (['CANCELED_BY_SALON', 'CANCELED_BY_CLIENT', 'NO_SHOW', 'BLOCKED'].includes(apt.status)) {
          return false
        }
        const id = aptCustomerId(apt)
        if (id) return id === selected.id
        return apt.customer?.user?.name?.trim() === selected.name.trim()
      })
      .sort((a, b) => new Date(b.startTime).getTime() - new Date(a.startTime).getTime())
      .slice(0, 5)
  }, [appointments, selected])

  const activeCount = customers.filter((c) => c.isActive !== false).length
  const inactiveCount = customers.length - activeCount
  const subCount = customers.filter((c) => subscriptionByCustomer.has(c.id)).length

  const chips: { id: ListFilter; label: string; count: number }[] = [
    { id: 'all', label: 'Todos', count: customers.length },
    { id: 'active', label: 'Ativos', count: activeCount },
    { id: 'inactive', label: 'Inativos', count: inactiveCount },
    { id: 'subscription', label: 'Com assinatura', count: subCount },
  ]

  const monthLabel = new Date().toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' })

  function exportCsv() {
    const rows = [
      ['Nome', 'Telefone', 'Barbeiro', 'Cortes', 'Prêmios', 'Status', 'Assinatura'],
      ...filtered.map((c) => [
        c.name,
        formatPhone(c.phone),
        c.barbers?.[0]?.name || '',
        String(c.completedCuts),
        String(c.availableRewards.length),
        c.isActive === false ? 'Inativo' : 'Ativo',
        subscriptionByCustomer.get(c.id)?.name || '',
      ]),
    ]
    const csv = rows.map((row) => row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(';')).join('\n')
    const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `clientes-${new Date().toISOString().slice(0, 10)}.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  const from = filtered.length === 0 ? 0 : (pageSafe - 1) * CLIENTS_PER_PAGE + 1
  const to = Math.min(pageSafe * CLIENTS_PER_PAGE, filtered.length)

  return (
    <div className={`space-y-5 ${shell}`}>
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h3 className={`text-2xl font-bold tracking-tight sm:text-3xl ${title}`}>Clientes</h3>
          <p className={`mt-1 text-sm ${muted}`}>
            Gerencie cadastros, histórico de atendimentos e fidelidade.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={exportCsv}
            className={`inline-flex h-10 items-center gap-1.5 rounded-xl border px-3 text-sm font-semibold ${
              lightMode
                ? 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                : 'border-slate-600 bg-slate-800 text-slate-200'
            }`}
          >
            <Download className="size-4" /> Exportar lista
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-4">
        {[
          ['Total de clientes', String(customers.length), 'Cadastrados'],
          ['Clientes ativos', String(activeCount), 'Cadastro ativo'],
          ['Assinaturas ativas', String(subCount), 'Planos em dia'],
          ['Prêmios disponíveis', String(customers.reduce((n, c) => n + c.availableRewards.length, 0)), monthLabel],
        ].map(([label, value, hint]) => (
          <div key={label} className={`rounded-2xl border p-3 shadow-sm sm:p-4 ${card}`}>
            <p className={`text-[10px] font-semibold sm:text-xs ${muted}`}>{label}</p>
            <p className={`mt-1 text-2xl font-bold tabular-nums sm:mt-2 sm:text-3xl ${title}`}>{value}</p>
            <p className={`mt-0.5 text-[10px] sm:mt-1 sm:text-[11px] ${muted}`}>{hint}</p>
          </div>
        ))}
      </div>

      {/* Lista + detalhe lado a lado só com largura de sobra (evita busca esmagada). */}
      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(280px,360px)]">
        <div className={`min-w-0 overflow-hidden rounded-2xl border shadow-sm ${card}`}>
          <div className="-mx-0 flex gap-1.5 overflow-x-auto overscroll-x-contain border-b px-3 py-3 touch-pan-x sm:flex-wrap sm:overflow-visible sm:px-4">
            {chips.map((chip) => {
              const active = listFilter === chip.id
              return (
                <button
                  key={chip.id}
                  type="button"
                  onClick={() => setListFilter(chip.id)}
                  className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-semibold transition ${
                    active
                      ? 'text-slate-900'
                      : lightMode
                        ? 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                        : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                  }`}
                  style={active ? { backgroundColor: ACCENT } : undefined}
                >
                  {chip.label} · {chip.count}
                </button>
              )
            })}
          </div>

          <form onSubmit={onSearch} className="space-y-2 border-b px-3 py-3 sm:px-4">
            <div className="relative w-full min-w-0">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
              <input
                value={query}
                onChange={(e) => onQueryChange(e.target.value)}
                placeholder="Buscar por nome ou telefone"
                className={`${inputClass(lightMode)} w-full min-w-0 pl-9`}
              />
            </div>
            <div className="grid grid-cols-2 gap-2 sm:flex sm:justify-stretch lg:justify-end">
              <button
                type="button"
                onClick={() => setFiltersOpen((v) => !v)}
                className={`inline-flex h-11 w-full items-center justify-center gap-1.5 rounded-xl border px-3 text-sm font-semibold sm:w-auto ${
                  lightMode ? 'border-slate-300 text-slate-700' : 'border-slate-600 text-slate-200'
                }`}
              >
                <Filter className="size-4 shrink-0" />
                <span>Filtros</span>
              </button>
              <AdminButton type="submit" className="h-11 w-full sm:w-auto">
                Buscar
              </AdminButton>
            </div>
          </form>

          {filtersOpen ? (
            <div className="grid grid-cols-1 gap-3 border-b px-3 py-3 sm:grid-cols-2 sm:px-4 lg:grid-cols-3">
              <div className="min-w-0">
                <label className={labelClass(lightMode)}>Grupo</label>
                <select
                  value={groupFilter}
                  onChange={(e) => onGroupFilter(e.target.value)}
                  className={inputClass(lightMode)}
                >
                  <option value="">Todos os grupos</option>
                  {groups.map((group) => (
                    <option key={group.id} value={group.id}>
                      {group.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="min-w-0">
                <label className={labelClass(lightMode)}>Cortou com</label>
                <select
                  value={barberFilter}
                  onChange={(e) => onBarberFilter(e.target.value)}
                  className={inputClass(lightMode)}
                >
                  <option value="">Qualquer barbeiro</option>
                  {professionals.map((pro) => (
                    <option key={pro.id} value={pro.id}>
                      {pro.user?.name || 'Profissional'}
                    </option>
                  ))}
                </select>
              </div>
              <div className="min-w-0 sm:col-span-2 lg:col-span-1">
                <label className={labelClass(lightMode)}>Mês dos cortes</label>
                <input
                  type="month"
                  value={cutMonth}
                  onChange={(e) => onCutMonth(e.target.value)}
                  className={inputClass(lightMode)}
                />
              </div>
              <div className="sm:col-span-2 lg:col-span-3">
                <AdminButton type="button" variant="ghost" onClick={onClearSearch} className="w-full sm:w-auto">
                  Limpar busca e filtros
                </AdminButton>
              </div>
            </div>
          ) : null}

          {!filtered.length ? (
            <div className="p-6">
              <AdminEmpty lightMode={lightMode} text="Nenhum cliente encontrado." />
            </div>
          ) : (
            <>
              <div className="hidden overflow-x-auto md:block">
                <table className="w-full min-w-[720px] text-sm">
                  <thead>
                    <tr className={`border-b text-left text-[11px] font-bold uppercase tracking-wide ${muted}`}>
                      <th className="px-4 py-3">Cliente</th>
                      <th className="px-4 py-3">Telefone</th>
                      <th className="px-4 py-3">Barbeiro</th>
                      <th className="px-4 py-3">Cortes</th>
                      <th className="px-4 py-3">Prêmios</th>
                      <th className="px-4 py-3">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {paged.map((customer) => {
                      const selectedRow = customer.id === selectedId
                      return (
                        <tr
                          key={customer.id}
                          onClick={() => setSelectedId(customer.id)}
                          className={`cursor-pointer border-b last:border-0 ${
                            selectedRow
                              ? lightMode
                                ? 'bg-[#eef8c9]'
                                : 'bg-[color-mix(in_srgb,var(--brand,#d5a85c)_18%,transparent)]'
                              : lightMode
                                ? 'border-slate-100 hover:bg-slate-50'
                                : 'border-slate-800 hover:bg-slate-800/40'
                          }`}
                        >
                          <td className="px-4 py-3">
                            <div className="flex items-center gap-3">
                              <div
                                className="grid size-9 place-items-center rounded-full text-xs font-bold text-slate-900"
                                style={{ backgroundColor: ACCENT }}
                              >
                                {initials(customer.name)}
                              </div>
                              <span className={`font-semibold ${title}`}>{customer.name}</span>
                            </div>
                          </td>
                          <td className={`px-4 py-3 ${muted}`}>{formatPhone(customer.phone)}</td>
                          <td className={`px-4 py-3 ${muted}`}>{customer.barbers?.[0]?.name || '—'}</td>
                          <td className={`px-4 py-3 font-semibold tabular-nums ${title}`}>
                            {customer.completedCuts}
                          </td>
                          <td className="px-4 py-3 text-xs">
                            {customer.availableRewards.length ? (
                              <span className="font-semibold text-emerald-600">
                                {customer.availableRewards.length} disponível
                                {customer.availableRewards.length > 1 ? 'is' : ''}
                              </span>
                            ) : (
                              <span className={muted}>—</span>
                            )}
                          </td>
                          <td className="px-4 py-3">
                            <span
                              className={`inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                                customer.isActive === false
                                  ? lightMode
                                    ? 'bg-slate-100 text-slate-600'
                                    : 'bg-slate-700 text-slate-300'
                                  : 'bg-emerald-100 text-emerald-800'
                              }`}
                            >
                              {customer.isActive === false ? 'Inativo' : 'Ativo'}
                            </span>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>

              <ul className={`divide-y md:hidden ${lightMode ? 'divide-slate-100' : 'divide-slate-800'}`}>
                {paged.map((customer) => {
                  const selectedRow = customer.id === selectedId
                  return (
                    <li key={customer.id}>
                      <button
                        type="button"
                        onClick={() => setSelectedId(customer.id)}
                        className={`flex w-full items-start gap-3 px-3 py-3 text-left ${
                          selectedRow ? (lightMode ? 'bg-[#eef8c9]' : 'bg-slate-800/80') : ''
                        }`}
                      >
                        <div
                          className="grid size-10 place-items-center rounded-full text-xs font-bold text-slate-900"
                          style={{ backgroundColor: ACCENT }}
                        >
                          {initials(customer.name)}
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className={`truncate font-semibold ${title}`}>{customer.name}</p>
                          <p className={`mt-0.5 text-xs ${muted}`}>{formatPhone(customer.phone)}</p>
                          <p className={`mt-1 text-[11px] ${muted}`}>
                            {customer.barbers?.[0]?.name || '—'} · {customer.completedCuts} cortes
                          </p>
                        </div>
                        <span
                          className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                            customer.isActive === false
                              ? 'bg-slate-100 text-slate-600'
                              : 'bg-emerald-100 text-emerald-800'
                          }`}
                        >
                          {customer.isActive === false ? 'Inativo' : 'Ativo'}
                        </span>
                      </button>
                    </li>
                  )
                })}
              </ul>

              <div
                className={`flex flex-wrap items-center justify-between gap-3 border-t px-3 py-3 sm:px-4 ${
                  lightMode ? 'border-slate-200' : 'border-slate-700'
                }`}
              >
                <p className={`text-xs ${muted}`}>
                  Mostrando {from}–{to} de {filtered.length} clientes
                </p>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    disabled={pageSafe <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    className={`grid size-8 place-items-center rounded-lg border disabled:opacity-40 ${
                      lightMode ? 'border-slate-200' : 'border-slate-600'
                    }`}
                    aria-label="Página anterior"
                  >
                    <ChevronLeft className="size-4" />
                  </button>
                  {Array.from({ length: Math.min(totalPages, 4) }, (_, i) => {
                    const n = i + 1
                    return (
                      <button
                        key={n}
                        type="button"
                        onClick={() => setPage(n)}
                        className={`grid size-8 place-items-center rounded-lg text-xs font-bold ${
                          pageSafe === n ? 'text-slate-900' : muted
                        }`}
                        style={pageSafe === n ? { backgroundColor: ACCENT } : undefined}
                      >
                        {n}
                      </button>
                    )
                  })}
                  <button
                    type="button"
                    disabled={pageSafe >= totalPages}
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                    className={`grid size-8 place-items-center rounded-lg border disabled:opacity-40 ${
                      lightMode ? 'border-slate-200' : 'border-slate-600'
                    }`}
                    aria-label="Próxima página"
                  >
                    <ChevronRight className="size-4" />
                  </button>
                </div>
              </div>
            </>
          )}
        </div>

        <aside
          className={`rounded-2xl border p-4 shadow-sm sm:p-5 min-[560px]:sticky min-[560px]:top-4 min-[560px]:max-h-[calc(100vh-2rem)] min-[560px]:overflow-y-auto ${card}`}
        >
          {!selected ? (
            <AdminEmpty lightMode={lightMode} text="Selecione um cliente na lista." />
          ) : editingCustomerId === selected.id ? (
            <div className="space-y-3">
              <p className={`text-[10px] font-bold uppercase tracking-[0.14em] ${muted}`}>Editar cliente</p>
              <div>
                <label className={labelClass(lightMode)}>Nome</label>
                <input value={editName} onChange={(e) => onEditName(e.target.value)} className={inputClass(lightMode)} />
              </div>
              <div>
                <label className={labelClass(lightMode)}>Telefone</label>
                <input
                  value={editPhone}
                  onChange={(e) => onEditPhone(e.target.value)}
                  className={inputClass(lightMode)}
                  placeholder="(11) 99999-9999"
                />
              </div>
              <div className="flex gap-2">
                <AdminButton type="button" disabled={savingCustomer} onClick={onSaveEdit}>
                  {savingCustomer ? 'Salvando...' : 'Salvar'}
                </AdminButton>
                <AdminButton type="button" variant="ghost" onClick={onCancelEdit}>
                  Cancelar
                </AdminButton>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className={`text-[10px] font-bold uppercase tracking-[0.14em] ${muted}`}>
                    Dados do cliente
                  </p>
                  <div className="mt-3 flex items-center gap-3">
                    <div
                      className="grid size-12 place-items-center rounded-full text-sm font-bold text-slate-900"
                      style={{ backgroundColor: ACCENT }}
                    >
                      {initials(selected.name)}
                    </div>
                    <div className="min-w-0">
                      <p className={`truncate text-lg font-bold ${title}`}>{selected.name}</p>
                      <p className={`text-sm ${muted}`}>
                        <Phone className="mr-1 inline size-3.5" />
                        {formatPhone(selected.phone)}
                      </p>
                    </div>
                  </div>
                </div>
                <div className="flex shrink-0 flex-col items-end gap-2">
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                      selected.isActive === false
                        ? 'bg-slate-100 text-slate-600'
                        : 'bg-emerald-100 text-emerald-800'
                    }`}
                  >
                    {selected.isActive === false ? 'Inativo' : 'Ativo'}
                  </span>
                  <button
                    type="button"
                    onClick={() => onStartEdit(selected)}
                    className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-semibold ${
                      lightMode ? 'border-slate-200 text-slate-700' : 'border-slate-600 text-slate-200'
                    }`}
                  >
                    <Pencil className="size-3.5" /> Editar
                  </button>
                </div>
              </div>

              <div
                className={`rounded-xl border p-3 ${
                  lightMode ? 'border-violet-200 bg-violet-50' : 'border-violet-500/30 bg-violet-950/20'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className={`text-xs font-bold ${lightMode ? 'text-violet-900' : 'text-violet-200'}`}>
                      Assinatura mensal
                    </p>
                    <p className={`mt-1 text-sm ${lightMode ? 'text-violet-800' : 'text-violet-100'}`}>
                      {selectedSub
                        ? `${selectedSub.name} · ${
                            selectedSub.status === 'ACTIVE' ? 'Em dia' : 'Aguardando pagamento'
                          }`
                        : 'Sem plano ativo'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onOpenEnroll(selected.id)}
                    className={`shrink-0 rounded-lg border px-2.5 py-1 text-xs font-bold ${
                      lightMode
                        ? 'border-violet-300 bg-white text-violet-800'
                        : 'border-violet-400/40 text-violet-100'
                    }`}
                  >
                    <Repeat className="mr-1 inline size-3" />
                    Gerenciar
                  </button>
                </div>
                {enrollCustomerId === selected.id ? <div className="mt-3">{enrollBox}</div> : null}
              </div>

              <div>
                <p className={`mb-2 text-sm font-bold ${title}`}>Histórico recente</p>
                {!history.length ? (
                  <p className={`text-xs ${muted}`}>Nenhum atendimento recente carregado.</p>
                ) : (
                  <ul className="space-y-2">
                    {history.map((apt) => (
                      <li
                        key={apt.id}
                        className={`flex items-start justify-between gap-2 rounded-xl border px-3 py-2 ${
                          lightMode ? 'border-slate-200' : 'border-slate-700'
                        }`}
                      >
                        <div className="min-w-0">
                          <p className={`text-[11px] ${muted}`}>
                            {new Date(apt.startTime).toLocaleDateString('pt-BR', {
                              day: '2-digit',
                              month: 'short',
                              year: 'numeric',
                            })}
                          </p>
                          <p className={`truncate text-sm font-semibold ${title}`}>
                            {aptLabel(apt)}
                            {apt.professional?.user?.name ? ` · ${apt.professional.user.name}` : ''}
                          </p>
                        </div>
                        <span className={`shrink-0 text-sm font-bold tabular-nums ${title}`}>
                          {money(aptPrice(apt))}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div>
                <p className={`mb-2 text-sm font-bold ${title}`}>Fidelidade</p>
                {selected.availableRewards.length ? (
                  <div className="flex flex-wrap gap-1.5">
                    {selected.availableRewards.map((earn) => (
                      <button
                        key={earn.earnId}
                        type="button"
                        onClick={() => onRedeem(earn.earnId)}
                        className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-1 text-xs font-bold text-emerald-800"
                      >
                        <Gift className="size-3" />
                        {earn.title}
                      </button>
                    ))}
                  </div>
                ) : (
                  <p className={`text-xs ${muted}`}>Nenhum prêmio disponível.</p>
                )}
              </div>

              {onNavigateAgenda ? (
                <button
                  type="button"
                  onClick={onNavigateAgenda}
                  className="inline-flex h-11 w-full items-center justify-center gap-1.5 rounded-xl text-sm font-bold text-slate-900"
                  style={{ backgroundColor: ACCENT }}
                >
                  + Agendar atendimento
                </button>
              ) : null}
            </div>
          )}
        </aside>
      </div>
    </div>
  )
}
