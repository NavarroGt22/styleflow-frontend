'use client'

import { FormEvent, useEffect, useMemo, useState } from 'react'
import {
  AlertTriangle,
  Package,
  PackagePlus,
  PackageX,
  Plus,
  Search,
  Trash2,
  Wallet,
} from 'lucide-react'
import {
  AdminButton,
  AdminEmpty,
  AdminError,
  AdminLoading,
  AdminModal,
  inputClass,
  labelClass,
} from '../ui/AdminUi'
import { useConfirm } from '../ui/useConfirm'
import type { AdminTabProps, Product } from '@/lib/admin/types'
import {
  createProduct,
  fetchProducts,
  restockProduct,
  sellProduct,
  softDeleteProduct,
  updateProduct,
} from '@/lib/admin/api'
import { getSessionUser } from '@/lib/auth'

const ACCENT = 'var(--brand, #d5a85c)'
const STOCK_OK = '#10b981'
const STOCK_LOW = '#f59e0b'
const STOCK_OUT = '#f43f5e'

type StockSubTab = 'produtos' | 'financeiro'
type StockStatus = 'ok' | 'low' | 'out'
type ListFilter = 'ALL' | StockStatus

function money(value: number) {
  return value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
}

function isArchived(product: Product) {
  return product.isActive === false || Boolean(product.deletedAt)
}

function stockStatus(product: Product): StockStatus {
  if (product.stockQuantity <= 0) return 'out'
  if (product.stockQuantity <= product.minStockAlert) return 'low'
  return 'ok'
}

function statusMeta(status: StockStatus) {
  if (status === 'out') {
    return { label: 'Sem estoque', color: STOCK_OUT, bg: 'bg-rose-50 text-rose-700 border-rose-200' }
  }
  if (status === 'low') {
    return {
      label: 'Estoque baixo',
      color: STOCK_LOW,
      bg: 'bg-amber-50 text-amber-800 border-amber-200',
    }
  }
  return { label: 'Em estoque', color: STOCK_OK, bg: 'bg-emerald-50 text-emerald-700 border-emerald-200' }
}

function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (!parts.length) return '?'
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
  return `${parts[0][0] ?? ''}${parts[parts.length - 1][0] ?? ''}`.toUpperCase()
}

export default function AdminStockTab({ salonId, lightMode = false }: AdminTabProps) {
  const { confirm, confirmDialog } = useConfirm(lightMode)
  const sessionRole = getSessionUser()?.role
  const canManage = sessionRole === 'OWNER' || sessionRole === 'SUPER_ADMIN'

  const [subTab, setSubTab] = useState<StockSubTab>('produtos')
  const [items, setItems] = useState<Product[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [showForm, setShowForm] = useState(false)
  const [query, setQuery] = useState('')
  const [listFilter, setListFilter] = useState<ListFilter>('ALL')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [name, setName] = useState('')
  const [price, setPrice] = useState('25')
  const [cost, setCost] = useState('0')
  const [stock, setStock] = useState('10')
  const [isReward, setIsReward] = useState(false)
  const [saving, setSaving] = useState(false)
  const [restockQty, setRestockQty] = useState('1')
  const [busyId, setBusyId] = useState<string | null>(null)

  const activeItems = useMemo(() => items.filter((item) => !isArchived(item)), [items])
  const archivedItems = useMemo(() => items.filter(isArchived), [items])

  const kpis = useMemo(() => {
    let stockValue = 0
    let low = 0
    let out = 0
    for (const item of activeItems) {
      stockValue += item.stockQuantity * (item.costPrice ?? 0)
      const status = stockStatus(item)
      if (status === 'low') low += 1
      if (status === 'out') out += 1
    }
    return {
      total: activeItems.length,
      stockValue,
      low,
      out,
      ok: activeItems.length - low - out,
    }
  }, [activeItems])

  const totals = useMemo(() => {
    return items.reduce(
      (acc, item) => ({
        sold: acc.sold + (item.soldQuantity ?? 0),
        revenue: acc.revenue + (item.revenue ?? 0),
        profit: acc.profit + (item.profit ?? 0),
      }),
      { sold: 0, revenue: 0, profit: 0 },
    )
  }, [items])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return activeItems.filter((p) => {
      if (listFilter !== 'ALL' && stockStatus(p) !== listFilter) return false
      if (!q) return true
      return p.name.toLowerCase().includes(q)
    })
  }, [activeItems, listFilter, query])

  useEffect(() => {
    if (!selectedId && filtered[0]) setSelectedId(filtered[0].id)
    else if (selectedId && !filtered.some((p) => p.id === selectedId)) {
      setSelectedId(filtered[0]?.id ?? null)
    }
  }, [filtered, selectedId])

  const selected = filtered.find((p) => p.id === selectedId) ?? null

  const donutSlices = useMemo(() => {
    const slices = [
      { name: 'Em estoque', count: Math.max(0, kpis.ok), color: STOCK_OK },
      { name: 'Estoque baixo', count: kpis.low, color: STOCK_LOW },
      { name: 'Sem estoque', count: kpis.out, color: STOCK_OUT },
    ].filter((s) => s.count > 0)
    const total = slices.reduce((sum, s) => sum + s.count, 0) || 1
    return slices.map((s) => ({ ...s, pct: (s.count / total) * 100 }))
  }, [kpis])

  const donutGradient = useMemo(() => {
    if (!donutSlices.length) return lightMode ? '#e2e8f0' : '#334155'
    let cursor = 0
    const parts = donutSlices.map((slice) => {
      const start = cursor
      cursor += slice.pct
      return `${slice.color} ${start}% ${cursor}%`
    })
    return `conic-gradient(${parts.join(', ')})`
  }, [donutSlices, lightMode])

  async function load() {
    if (!salonId) {
      setLoading(false)
      setError('Salão não identificado. Faça login novamente.')
      return
    }
    setLoading(true)
    setError('')
    try {
      setItems(await fetchProducts(salonId))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao carregar estoque.')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    load()
  }, [salonId])

  async function handleCreate(event: FormEvent) {
    event.preventDefault()
    if (!salonId) return
    setSaving(true)
    setError('')
    try {
      await createProduct({
        salonId,
        name,
        price: Number(price),
        costPrice: Number(cost) || 0,
        stockQuantity: Number(stock),
        isReward,
      })
      setName('')
      setIsReward(false)
      setShowForm(false)
      await load()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao criar produto.')
    } finally {
      setSaving(false)
    }
  }

  async function handleSell(product: Product) {
    if (!salonId || product.stockQuantity < 1 || isArchived(product)) return
    setBusyId(product.id)
    try {
      await sellProduct({ salonId, productId: product.id, quantity: 1 })
      await load()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao vender.')
    } finally {
      setBusyId(null)
    }
  }

  async function toggleReward(product: Product) {
    setBusyId(product.id)
    try {
      await updateProduct(product.id, { isReward: !product.isReward })
      await load()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao atualizar prêmio.')
    } finally {
      setBusyId(null)
    }
  }

  async function handleSoftDelete(product: Product) {
    const ok = await confirm({
      message: (
        <>
          Remover <strong>{product.name}</strong> do estoque? O histórico de vendas e o lucro ficam no Financeiro.
        </>
      ),
      confirmLabel: 'Sim, remover',
    })
    if (!ok) return
    setBusyId(product.id)
    try {
      await softDeleteProduct(product.id)
      if (selectedId === product.id) setSelectedId(null)
      await load()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao remover produto.')
    } finally {
      setBusyId(null)
    }
  }

  async function handleRestock(product: Product) {
    const qty = Math.floor(Number(restockQty || '1'))
    if (!Number.isFinite(qty) || qty < 1) {
      setError('Informe uma quantidade para reestoque.')
      return
    }
    setBusyId(product.id)
    try {
      await restockProduct(product.id, qty)
      setRestockQty('1')
      await load()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao reestocar.')
    } finally {
      setBusyId(null)
    }
  }

  const title = lightMode ? 'text-slate-900' : 'text-white'
  const muted = lightMode ? 'text-slate-500' : 'text-slate-400'
  const card = lightMode ? 'border-slate-200 bg-white' : 'border-slate-700 bg-slate-900/60'
  const selectedRow = lightMode
    ? 'bg-[color-mix(in_srgb,var(--brand,#d5a85c)_14%,white)]'
    : 'bg-[color-mix(in_srgb,var(--brand,#d5a85c)_18%,transparent)]'
  const rowHover = lightMode ? 'hover:bg-slate-50' : 'hover:bg-slate-800/40'

  const tabs: { id: StockSubTab; label: string; icon: typeof Package }[] = [
    { id: 'produtos', label: 'Produtos', icon: Package },
    { id: 'financeiro', label: 'Financeiro', icon: Wallet },
  ]

  const chips: { id: ListFilter; label: string; count: number }[] = [
    { id: 'ALL', label: 'Todos', count: activeItems.length },
    { id: 'ok', label: 'Em estoque', count: kpis.ok },
    { id: 'low', label: 'Baixo', count: kpis.low },
    { id: 'out', label: 'Sem estoque', count: kpis.out },
  ]

  const kpiCards = [
    {
      label: 'Total de produtos',
      value: String(kpis.total),
      hint: 'Itens ativos no estoque',
      icon: Package,
    },
    {
      label: 'Valor em estoque',
      value: money(kpis.stockValue),
      hint: 'Com base no custo unitário',
      icon: Wallet,
    },
    {
      label: 'Estoque baixo',
      value: String(kpis.low),
      hint: 'Abaixo do alerta mínimo',
      icon: AlertTriangle,
      tone: 'warn' as const,
    },
    {
      label: 'Sem estoque',
      value: String(kpis.out),
      hint: 'Zerados e fora de venda',
      icon: PackageX,
      tone: 'danger' as const,
    },
  ]

  return (
    <section className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h3 className={`text-2xl font-bold tracking-tight sm:text-3xl ${title}`}>Estoque</h3>
          <p className={`mt-1 text-sm ${muted}`}>
            Controle produtos, alertas e o valor parado na prateleira.
          </p>
        </div>
        {canManage ? (
          <AdminButton onClick={() => setShowForm(true)} className="h-10 shrink-0">
            <Plus className="size-4" /> Novo produto
          </AdminButton>
        ) : (
          <p className={`text-xs ${muted}`}>Você pode vender. Cadastrar e reestocar é só com o dono.</p>
        )}
      </div>

      {error ? <AdminError message={error} /> : null}

      {loading ? (
        <AdminLoading lightMode={lightMode} />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-4">
            {kpiCards.map((kpi) => {
              const Icon = kpi.icon
              const iconColor =
                kpi.tone === 'danger' ? STOCK_OUT : kpi.tone === 'warn' ? STOCK_LOW : ACCENT
              return (
                <div key={kpi.label} className={`rounded-2xl border p-3 sm:p-4 ${card}`}>
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <p className={`text-[11px] font-semibold uppercase tracking-wide ${muted}`}>{kpi.label}</p>
                    <span
                      className="inline-flex size-8 items-center justify-center rounded-xl"
                      style={{
                        backgroundColor: `color-mix(in srgb, ${iconColor} 18%, transparent)`,
                        color: iconColor,
                      }}
                    >
                      <Icon className="size-4" />
                    </span>
                  </div>
                  <p className={`text-2xl font-bold tracking-tight tabular-nums ${title}`}>{kpi.value}</p>
                  <p className={`mt-1 text-xs ${muted}`}>{kpi.hint}</p>
                </div>
              )
            })}
          </div>

          <div
            className="flex gap-2 overflow-x-auto overscroll-x-contain pb-1 scrollbar-none [-webkit-overflow-scrolling:touch]"
            style={{ WebkitOverflowScrolling: 'touch' }}
          >
            {tabs.map((tab) => {
              const Icon = tab.icon
              const active = subTab === tab.id
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setSubTab(tab.id)}
                  className={`inline-flex shrink-0 items-center gap-1.5 rounded-xl border px-3.5 py-2 text-sm font-semibold transition ${
                    active
                      ? 'border-transparent text-slate-900'
                      : lightMode
                        ? 'border-slate-200 bg-white text-slate-600'
                        : 'border-slate-600 text-slate-300'
                  }`}
                  style={active ? { backgroundColor: ACCENT } : undefined}
                >
                  <Icon className="size-3.5" />
                  {tab.label}
                </button>
              )
            })}
          </div>

          {subTab === 'produtos' ? (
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

                <div className="border-b px-3 py-3 sm:px-4">
                  <div className="relative w-full min-w-0">
                    <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
                    <input
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                      placeholder="Buscar produto"
                      className={`${inputClass(lightMode)} w-full min-w-0 pl-9`}
                    />
                  </div>
                </div>

                {!filtered.length ? (
                  <div className="p-6">
                    <AdminEmpty lightMode={lightMode} text="Nenhum produto encontrado." />
                  </div>
                ) : (
                  <>
                    <div className="hidden overflow-x-auto md:block">
                      <table className="w-full min-w-[720px] text-sm">
                        <thead>
                          <tr className={`border-b text-left text-[11px] font-bold uppercase tracking-wide ${muted}`}>
                            <th className="px-4 py-3">Produto</th>
                            <th className="px-4 py-3">Estoque</th>
                            <th className="px-4 py-3">Custo</th>
                            <th className="px-4 py-3">Venda</th>
                            <th className="px-4 py-3">Valor</th>
                            <th className="px-4 py-3">Status</th>
                          </tr>
                        </thead>
                        <tbody>
                          {filtered.map((product) => {
                            const status = stockStatus(product)
                            const meta = statusMeta(status)
                            const unitCost = product.costPrice ?? 0
                            const lineValue = product.stockQuantity * unitCost
                            const active = product.id === selectedId
                            return (
                              <tr
                                key={product.id}
                                onClick={() => setSelectedId(product.id)}
                                className={`cursor-pointer border-b last:border-0 ${
                                  active ? selectedRow : lightMode ? 'border-slate-100' : 'border-slate-800'
                                } ${rowHover}`}
                              >
                                <td className="px-4 py-3">
                                  <div className="flex items-center gap-3">
                                    <div
                                      className="grid size-9 place-items-center rounded-full text-xs font-bold text-slate-900"
                                      style={{ backgroundColor: ACCENT }}
                                    >
                                      {initials(product.name)}
                                    </div>
                                    <div className="min-w-0">
                                      <p className={`truncate font-semibold ${title}`}>
                                        {product.name}
                                        {product.isReward ? (
                                          <span className="ml-2 rounded-full border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 text-[9px] font-semibold text-amber-600">
                                            Prêmio
                                          </span>
                                        ) : null}
                                      </p>
                                      <p className={`text-[11px] ${muted}`}>
                                        {product.soldQuantity ?? 0} vendidos
                                      </p>
                                    </div>
                                  </div>
                                </td>
                                <td className={`px-4 py-3 font-semibold tabular-nums ${title}`}>
                                  {product.stockQuantity}
                                </td>
                                <td className={`px-4 py-3 tabular-nums ${muted}`}>{money(unitCost)}</td>
                                <td className={`px-4 py-3 font-semibold tabular-nums ${title}`}>
                                  {money(product.price)}
                                </td>
                                <td className={`px-4 py-3 tabular-nums ${muted}`}>{money(lineValue)}</td>
                                <td className="px-4 py-3">
                                  <span
                                    className={`inline-flex rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${meta.bg}`}
                                  >
                                    {meta.label}
                                  </span>
                                </td>
                              </tr>
                            )
                          })}
                        </tbody>
                      </table>
                    </div>

                    <ul className={`divide-y md:hidden ${lightMode ? 'divide-slate-100' : 'divide-slate-800'}`}>
                      {filtered.map((product) => {
                        const status = stockStatus(product)
                        const meta = statusMeta(status)
                        const active = product.id === selectedId
                        return (
                          <li key={product.id}>
                            <button
                              type="button"
                              onClick={() => setSelectedId(product.id)}
                              className={`flex w-full items-start gap-3 px-3 py-3 text-left ${
                                active ? selectedRow : ''
                              }`}
                            >
                              <div
                                className="grid size-10 place-items-center rounded-full text-xs font-bold text-slate-900"
                                style={{ backgroundColor: ACCENT }}
                              >
                                {initials(product.name)}
                              </div>
                              <div className="min-w-0 flex-1">
                                <p className={`truncate font-semibold ${title}`}>{product.name}</p>
                                <p className={`mt-0.5 text-xs ${muted}`}>
                                  {product.stockQuantity} un. · {money(product.price)}
                                </p>
                              </div>
                              <span
                                className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-bold ${meta.bg}`}
                              >
                                {meta.label}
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
                        Mostrando {filtered.length} de {activeItems.length} produtos
                      </p>
                    </div>
                  </>
                )}

                {archivedItems.length ? (
                  <div className={`border-t px-3 py-4 sm:px-4 ${lightMode ? 'border-slate-100' : 'border-slate-800'}`}>
                    <p className={`mb-2 text-xs font-bold uppercase tracking-wide ${muted}`}>Fora do estoque</p>
                    <div className="space-y-2">
                      {archivedItems.map((product) => (
                        <div
                          key={product.id}
                          className={`flex items-center justify-between gap-2 rounded-xl border border-dashed px-3 py-2 ${
                            lightMode ? 'border-slate-200' : 'border-slate-600'
                          }`}
                        >
                          <div className="min-w-0">
                            <p className={`truncate text-sm font-bold ${title}`}>{product.name}</p>
                            <p className={`text-xs ${muted}`}>
                              {product.soldQuantity ?? 0} vendidos · lucro {money(product.profit ?? 0)}
                            </p>
                          </div>
                          {canManage ? (
                            <AdminButton
                              variant="soft"
                              className="h-9 shrink-0 px-3 text-xs"
                              disabled={busyId === product.id}
                              onClick={() => {
                                setSelectedId(null)
                                setRestockQty('1')
                                handleRestock(product)
                              }}
                            >
                              <PackagePlus className="size-3.5" />
                              Reestoque
                            </AdminButton>
                          ) : null}
                        </div>
                      ))}
                    </div>
                  </div>
                ) : null}
              </div>

              <aside
                className={`rounded-2xl border p-4 shadow-sm sm:p-5 min-[560px]:sticky min-[560px]:top-4 min-[560px]:max-h-[calc(100vh-2rem)] min-[560px]:overflow-y-auto ${card}`}
              >
                {!selected ? (
                  <div className="space-y-5">
                    <AdminEmpty lightMode={lightMode} text="Selecione um produto na lista." />
                    <div>
                      <h4 className={`text-sm font-bold ${title}`}>Resumo do estoque</h4>
                      <div className="mt-4 flex flex-col items-center gap-4">
                        <div
                          className="relative grid size-36 place-items-center rounded-full"
                          style={{ background: donutGradient }}
                        >
                          <div
                            className={`grid size-20 place-items-center rounded-full text-center ${
                              lightMode ? 'bg-white' : 'bg-slate-900'
                            }`}
                          >
                            <p className={`text-xl font-bold tabular-nums ${title}`}>{kpis.total}</p>
                            <p className={`text-[10px] ${muted}`}>produtos</p>
                          </div>
                        </div>
                        <ul className="w-full space-y-2">
                          {donutSlices.map((slice) => (
                            <li key={slice.name} className="flex items-center justify-between text-sm">
                              <span className="flex items-center gap-2">
                                <span
                                  className="size-2.5 rounded-full"
                                  style={{ backgroundColor: slice.color }}
                                />
                                <span className={title}>{slice.name}</span>
                              </span>
                              <span className={`tabular-nums ${muted}`}>
                                {slice.count} · {Math.round(slice.pct)}%
                              </span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    </div>
                  </div>
                ) : (
                  (() => {
                    const status = stockStatus(selected)
                    const meta = statusMeta(status)
                    const unitCost = selected.costPrice ?? 0
                    return (
                      <div className="space-y-4">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <p className={`text-[10px] font-bold uppercase tracking-[0.14em] ${muted}`}>
                              Dados do produto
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
                                  {selected.soldQuantity ?? 0} vendidos · lucro {money(selected.profit ?? 0)}
                                </p>
                              </div>
                            </div>
                          </div>
                          <span
                            className={`shrink-0 rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${meta.bg}`}
                          >
                            {meta.label}
                          </span>
                        </div>

                        <div className="grid grid-cols-2 gap-2">
                          {[
                            ['Estoque', String(selected.stockQuantity)],
                            ['Preço', money(selected.price)],
                            ['Custo', money(unitCost)],
                            ['Valor parado', money(selected.stockQuantity * unitCost)],
                          ].map(([label, value]) => (
                            <div
                              key={label}
                              className={`rounded-xl border p-3 ${
                                lightMode ? 'border-slate-200 bg-slate-50' : 'border-slate-700 bg-slate-800/50'
                              }`}
                            >
                              <p className={`text-[10px] font-semibold uppercase ${muted}`}>{label}</p>
                              <p className={`mt-1 text-sm font-bold tabular-nums ${title}`}>{value}</p>
                            </div>
                          ))}
                        </div>

                        {canManage ? (
                          <div
                            className={`rounded-xl border p-3 ${
                              lightMode ? 'border-slate-200' : 'border-slate-700'
                            }`}
                          >
                            <p className={`mb-2 text-xs font-bold ${title}`}>Reestoque</p>
                            <div className="flex items-center gap-2">
                              <input
                                type="number"
                                min={1}
                                value={restockQty}
                                onChange={(e) => setRestockQty(e.target.value)}
                                className={`${inputClass(lightMode)} h-10 w-20 px-2 text-center`}
                                aria-label={`Quantidade para reestoque de ${selected.name}`}
                              />
                              <AdminButton
                                variant="soft"
                                className="h-10 flex-1 justify-center text-xs"
                                disabled={busyId === selected.id}
                                onClick={() => handleRestock(selected)}
                              >
                                <PackagePlus className="size-3.5" />
                                Reestoque
                              </AdminButton>
                            </div>
                          </div>
                        ) : null}

                        <div className="grid gap-2">
                          <AdminButton
                            className="h-10 w-full justify-center"
                            onClick={() => handleSell(selected)}
                            disabled={selected.stockQuantity < 1 || busyId === selected.id}
                          >
                            Vender 1
                          </AdminButton>
                          {canManage ? (
                            <AdminButton
                              variant="ghost"
                              className="h-10 w-full justify-center"
                              onClick={() => toggleReward(selected)}
                              disabled={busyId === selected.id}
                            >
                              {selected.isReward ? 'Remover prêmio' : 'Marcar prêmio'}
                            </AdminButton>
                          ) : null}
                          {canManage ? (
                            <AdminButton
                              variant="danger"
                              className="h-10 w-full justify-center"
                              onClick={() => handleSoftDelete(selected)}
                              disabled={busyId === selected.id}
                            >
                              <Trash2 className="size-3.5" />
                              Remover
                            </AdminButton>
                          ) : null}
                        </div>
                      </div>
                    )
                  })()
                )}
              </aside>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-3">
                {[
                  ['Itens vendidos', String(totals.sold)],
                  ['Faturamento', money(totals.revenue)],
                  ['Lucro do estoque', money(totals.profit)],
                ].map(([label, value]) => (
                  <div key={label} className={`rounded-2xl border p-4 ${card}`}>
                    <p className={`text-xs font-semibold ${muted}`}>{label}</p>
                    <p className={`mt-2 text-2xl font-bold tabular-nums ${title}`}>{value}</p>
                  </div>
                ))}
              </div>
              <div className={`overflow-hidden rounded-2xl border ${card}`}>
                {items.length ? (
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[640px] text-left text-sm">
                      <thead>
                        <tr
                          className={`border-b text-[11px] font-bold uppercase tracking-wide ${muted} ${
                            lightMode ? 'bg-slate-50' : 'bg-slate-800/50'
                          }`}
                        >
                          <th className="px-4 py-3">Produto</th>
                          <th className="px-4 py-3">Vendidos</th>
                          <th className="px-4 py-3">Faturamento</th>
                          <th className="px-4 py-3">Custo</th>
                          <th className="px-4 py-3">Lucro</th>
                          <th className="px-4 py-3">Status</th>
                        </tr>
                      </thead>
                      <tbody>
                        {items.map((product) => (
                          <tr
                            key={product.id}
                            className={`border-b last:border-0 ${lightMode ? 'border-slate-100' : 'border-slate-800'}`}
                          >
                            <td className={`px-4 py-3 font-semibold ${title}`}>{product.name}</td>
                            <td className={`px-4 py-3 tabular-nums ${muted}`}>{product.soldQuantity ?? 0}</td>
                            <td className={`px-4 py-3 tabular-nums ${title}`}>{money(product.revenue ?? 0)}</td>
                            <td className={`px-4 py-3 tabular-nums ${muted}`}>{money(product.costTotal ?? 0)}</td>
                            <td className="px-4 py-3 font-semibold tabular-nums text-emerald-500">
                              {money(product.profit ?? 0)}
                            </td>
                            <td className="px-4 py-3">
                              <span className={isArchived(product) ? muted : 'text-emerald-500'}>
                                {isArchived(product) ? 'Arquivado' : 'Ativo'}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <div className="p-6">
                    <AdminEmpty lightMode={lightMode} text="Nenhuma venda de estoque ainda." />
                  </div>
                )}
              </div>
            </div>
          )}
        </>
      )}

      {showForm ? (
        <AdminModal title="Novo produto" onClose={() => setShowForm(false)} lightMode={lightMode}>
          <form onSubmit={handleCreate} className="space-y-3">
            <div>
              <label className={labelClass(lightMode)}>Nome</label>
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
                className={inputClass(lightMode)}
              />
            </div>
            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className={labelClass(lightMode)}>Preço venda</label>
                <input
                  value={price}
                  onChange={(e) => setPrice(e.target.value)}
                  type="number"
                  min="0"
                  step="0.01"
                  required
                  className={inputClass(lightMode)}
                />
              </div>
              <div>
                <label className={labelClass(lightMode)}>Custo</label>
                <input
                  value={cost}
                  onChange={(e) => setCost(e.target.value)}
                  type="number"
                  min="0"
                  step="0.01"
                  className={inputClass(lightMode)}
                />
              </div>
              <div>
                <label className={labelClass(lightMode)}>Estoque</label>
                <input
                  value={stock}
                  onChange={(e) => setStock(e.target.value)}
                  type="number"
                  min="0"
                  required
                  className={inputClass(lightMode)}
                />
              </div>
            </div>
            <label
              className={`flex cursor-pointer items-center gap-2 text-xs ${lightMode ? 'text-slate-700' : 'text-slate-300'}`}
            >
              <input
                type="checkbox"
                checked={isReward}
                onChange={(e) => setIsReward(e.target.checked)}
                className="size-4 rounded border-indigo-300 text-indigo-600"
              />
              Disponível como prêmio de fidelidade
            </label>
            <div className="flex justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setShowForm(false)}
                className="text-sm font-semibold text-slate-500"
              >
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
