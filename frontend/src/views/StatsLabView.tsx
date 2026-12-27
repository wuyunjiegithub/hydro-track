import { Suspense, lazy, useEffect, useMemo, useState } from 'react'
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  BarChart3,
  Boxes,
  ChevronLeft,
  ChevronRight,
  Flame,
  Link2,
  Plus,
  RotateCcw,
  Snowflake,
  Sparkles,
  Zap,
} from 'lucide-react'
import { fetchComboStats, fetchPartnerAnalysis, fetchSingleStats } from '../api'
import { LotteryBall } from '../components/LotteryBall'
import { parseBallNumbers } from '../utils/parseNumbers'

const ThreeLabPanel = lazy(() => import('../components/ThreeLabPanel'))
import { usePersistedState } from '../utils/usePersistedState'
import type {
  ComboStatsResponse,
  DistBucket,
  HotColdTier,
  LotteryType,
  PartnerAnalysisResponse,
  SingleNumberStat,
  SingleStatsResponse,
} from '../types'

interface Props {
  mode: LotteryType
  defaultWindow: number
  enable3d: boolean
  refreshToken: number
}

type LabTab = 'single' | 'combos' | 'partners' | 'patterns' | '3d'
type SingleSortKey =
  | 'number'
  | 'count'
  | 'current_miss'
  | 'max_miss'
  | 'avg_miss'
  | 'desire_index'
  | 'current_streak'

const PRESET_WINDOWS = [
  { label: '近10期', value: 10 },
  { label: '近30期', value: 30 },
  { label: '近50期', value: 50 },
  { label: '近100期', value: 100 },
  { label: '近200期', value: 200 },
  { label: '近500期', value: 500 },
  { label: '全部历史', value: 0 },
]

const TIER_META: Record<HotColdTier, { label: string; cls: string }> = {
  hot: { label: '极热', cls: 'bg-rose-500/20 text-rose-300 border-rose-500/40' },
  second_hot: { label: '次热', cls: 'bg-amber-500/20 text-amber-300 border-amber-500/35' },
  warm: { label: '温号', cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30' },
  second_cold: { label: '次冷', cls: 'bg-sky-500/20 text-sky-300 border-sky-500/35' },
  cold: { label: '极冷', cls: 'bg-indigo-500/25 text-indigo-300 border-indigo-500/40' },
}

function formatMiss(m: number): string {
  return m === 0 ? '本期出' : `${m} 期`
}

function DistCard({ title, subtitle, items }: { title: string; subtitle?: string; items?: DistBucket[] }) {
  if (!items || items.length === 0) return null
  const maxCnt = Math.max(...items.map((x) => x.count), 1)
  return (
    <div className="hud-card rounded-2xl p-5">
      <div className="mb-3.5 flex items-baseline justify-between">
        <h4 className="text-sm font-semibold text-white">{title}</h4>
        {subtitle && <span className="text-[11px] text-slate-400">{subtitle}</span>}
      </div>
      <div className="space-y-2">
        {items.map((item) => (
          <div key={item.label} className="flex items-center gap-3 text-xs">
            <span className="w-16 shrink-0 font-mono text-slate-300">{item.label}</span>
            <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-slate-900">
              <div
                className="h-full rounded-full bg-gradient-to-r from-cyan-500 to-blue-500 transition-all"
                style={{ width: `${Math.max(3, (item.count / maxCnt) * 100)}%` }}
              />
            </div>
            <span className="w-20 shrink-0 text-right font-mono text-[11px] text-slate-300">
              {item.count}次 ({item.pct}%)
            </span>
          </div>
        ))}
      </div>
    </div>
  )
}

export function StatsLabView({ mode, defaultWindow, enable3d, refreshToken }: Props) {
  const [subTab, setSubTab] = usePersistedState<LabTab>('lottolab.lab.subTab', 'single')
  const [periods, setPeriods] = usePersistedState<number>('lottolab.lab.periods', defaultWindow || 100)
  const [customK, setCustomK] = useState<string>('')

  // Single stats state
  const [singleData, setSingleData] = useState<SingleStatsResponse | null>(null)
  const [singleLoading, setSingleLoading] = useState(false)
  const [singleZone, setSingleZone] = useState<'front' | 'back'>('front')
  const [sortKey, setSortKey] = useState<SingleSortKey>('count')
  const [sortDir, setSortDir] = useState<'desc' | 'asc'>('desc')

  // Combo stats state
  const [comboSize, setComboSize] = useState<number>(2)
  const [comboZone, setComboZone] = useState<'front' | 'back' | 'cross'>('front')
  const [comboSortBy, setComboSortBy] = useState<'count' | 'miss'>('count')
  const [comboSortOrder, setComboSortOrder] = useState<'desc' | 'asc'>('desc')
  const [includeZero, setIncludeZero] = useState<boolean>(false)
  const [filterFront, setFilterFront] = useState<number[]>([])
  const [filterBack, setFilterBack] = useState<number[]>([])
  const [comboSearchText, setComboSearchText] = useState<string>('')
  const [comboPage, setComboPage] = useState<number>(1)
  const [comboData, setComboData] = useState<ComboStatsResponse | null>(null)
  const [comboLoading, setComboLoading] = useState(false)

  // Partner explorer state
  const [partnerSeed, setPartnerSeed] = useState<number[]>([])
  const [partnerSort, setPartnerSort] = useState<'hot' | 'cold'>('hot')
  const [partnerData, setPartnerData] = useState<PartnerAnalysisResponse | null>(null)
  const [partnerLoading, setPartnerLoading] = useState(false)

  const frontRange = mode === 'ssq' ? 33 : 35
  const backRange = mode === 'ssq' ? 16 : 12
  const maxComboSize = mode === 'ssq' ? 6 : 5

  // Reset mode-specific filters cleanly when toggling SSQ <-> DLT
  useEffect(() => {
    setFilterFront([])
    setFilterBack([])
    setComboSearchText('')
    setPartnerSeed([])
    setComboPage(1)
    if (mode === 'ssq' && comboZone === 'back') setComboZone('front')
    if (mode === 'dlt' && comboSize > 5) setComboSize(5)
  }, [mode])

  // Load single stats (also feeds tier badges for partner picker & patterns tab)
  useEffect(() => {
    let cancelled = false
    setSingleLoading(true)
    fetchSingleStats(mode, periods)
      .then((res) => {
        if (!cancelled) {
          setSingleData(res)
          // Seed partner explorer with #1 hottest front ball if empty
          setPartnerSeed((curr) =>
            curr.length === 0 && res.highlights.front_hottest[0]
              ? [res.highlights.front_hottest[0].number]
              : curr,
          )
        }
      })
      .finally(() => {
        if (!cancelled) setSingleLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [mode, periods, refreshToken])

  // Load combo stats when combos tab is active
  useEffect(() => {
    if (subTab !== 'combos') return
    let cancelled = false
    setComboLoading(true)
    fetchComboStats({
      lottery_type: mode,
      size: comboSize,
      zone: comboZone,
      periods,
      sort_by: comboSortBy,
      sort_order: comboSortOrder,
      include_zero: includeZero,
      filter_numbers: filterFront.join(','),
      filter_back: comboZone === 'cross' ? filterBack.join(',') : undefined,
      page: comboPage,
      page_size: 25,
    })
      .then((res) => {
        if (!cancelled) setComboData(res)
      })
      .finally(() => {
        if (!cancelled) setComboLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [
    subTab,
    mode,
    periods,
    comboSize,
    comboZone,
    comboSortBy,
    comboSortOrder,
    includeZero,
    filterFront,
    filterBack,
    comboPage,
    refreshToken,
  ])

  // Load partner analysis when partners tab is active
  useEffect(() => {
    if (subTab !== 'partners' || partnerSeed.length === 0) {
      if (partnerSeed.length === 0) setPartnerData(null)
      return
    }
    let cancelled = false
    setPartnerLoading(true)
    fetchPartnerAnalysis(mode, partnerSeed, periods)
      .then((res) => {
        if (!cancelled) setPartnerData(res)
      })
      .finally(() => {
        if (!cancelled) setPartnerLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [subTab, mode, partnerSeed, periods, refreshToken])

  const frontTierMap = useMemo(() => {
    const map: Record<number, HotColdTier> = {}
    singleData?.front.forEach((it) => {
      map[it.number] = it.tier
    })
    return map
  }, [singleData])

  const backTierMap = useMemo(() => {
    const map: Record<number, HotColdTier> = {}
    singleData?.back.forEach((it) => {
      map[it.number] = it.tier
    })
    return map
  }, [singleData])

  const sortedSingleRows = useMemo(() => {
    const list = singleZone === 'front' ? singleData?.front ?? [] : singleData?.back ?? []
    const copy = [...list]
    copy.sort((a, b) => {
      const av = a[sortKey]
      const bv = b[sortKey]
      if (av !== bv) return sortDir === 'desc' ? bv - av : av - bv
      return a.number - b.number
    })
    return copy
  }, [singleData, singleZone, sortKey, sortDir])

  const maxSingleCount = useMemo(
    () => Math.max(...sortedSingleRows.map((r) => r.count), 1),
    [sortedSingleRows],
  )

  const handleSortSingle = (key: SingleSortKey) => {
    if (sortKey === key) {
      setSortDir((d) => (d === 'desc' ? 'asc' : 'desc'))
    } else {
      setSortKey(key)
      setSortDir(key === 'number' ? 'asc' : 'desc')
    }
  }

  const jumpToPartners = (nums: number[]) => {
    setPartnerSeed(nums.slice(0, maxComboSize - 1))
    setSubTab('partners')
  }

  const toggleSeedBall = (n: number) => {
    setPartnerSeed((prev) => {
      if (prev.includes(n)) return prev.filter((x) => x !== n)
      if (prev.length >= maxComboSize - 1) return prev
      return [...prev, n].sort((a, b) => a - b)
    })
  }

  const toggleComboFilter = (n: number, isBack = false) => {
    setComboPage(1)
    if (isBack) {
      setFilterBack((prev) => (prev.includes(n) ? prev.filter((x) => x !== n) : [...prev, n]))
      return
    }
    setFilterFront((prev) => {
      if (prev.includes(n)) return prev.filter((x) => x !== n)
      if (comboZone !== 'cross' && prev.length >= comboSize) return prev
      return [...prev, n].sort((a, b) => a - b)
    })
  }

  const applyCustomWindow = (e: React.FormEvent) => {
    e.preventDefault()
    const v = parseInt(customK, 10)
    if (!Number.isNaN(v) && v >= 5) {
      setPeriods(Math.min(10000, v))
      setComboPage(1)
    }
  }

  const sortedFrontPartners = useMemo(() => {
    const arr = [...(partnerData?.front_partners ?? [])]
    if (partnerSort === 'cold') {
      arr.sort((a, b) => a.co_count - b.co_count || b.current_miss - a.current_miss || a.number - b.number)
    }
    return arr
  }, [partnerData, partnerSort])

  const sortedBackPartners = useMemo(() => {
    const arr = [...(partnerData?.back_partners ?? [])]
    if (partnerSort === 'cold') {
      arr.sort((a, b) => a.co_count - b.co_count || b.current_miss - a.current_miss || a.number - b.number)
    }
    return arr
  }, [partnerData, partnerSort])

  const SortIcon = ({ col }: { col: SingleSortKey }) => {
    if (sortKey !== col) return <ArrowUpDown className="h-3 w-3 opacity-40" />
    return sortDir === 'desc' ? (
      <ArrowDown className="h-3 w-3 text-cyan-300" />
    ) : (
      <ArrowUp className="h-3 w-3 text-cyan-300" />
    )
  }

  return (
    <div className="space-y-5">
      {/* Shared Observatory Window Control Bar */}
      <section className="hud-card rounded-2xl p-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          {/* Sub-tab switch */}
          <div className="flex flex-wrap items-center gap-1.5">
            {[
              { id: 'single' as LabTab, label: '单号冷热遗漏', icon: Flame },
              { id: 'combos' as LabTab, label: '多号组合排行 (2~6号)', icon: Link2 },
              { id: 'partners' as LabTab, label: '交互拍档反查', icon: Sparkles },
              { id: 'patterns' as LabTab, label: '形态分布', icon: BarChart3 },
              { id: '3d' as LabTab, label: '3D 实验室', icon: Boxes },
            ].map((t) => {
              const Icon = t.icon
              const active = subTab === t.id
              return (
                <button
                  key={t.id}
                  onClick={() => setSubTab(t.id)}
                  className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
                    active
                      ? 'bg-cyan-500/20 text-cyan-100 ring-1 ring-cyan-400/50 shadow-sm'
                      : 'bg-slate-900/60 text-slate-400 hover:bg-slate-800/80 hover:text-slate-200'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {t.label}
                </button>
              )
            })}
          </div>

          {/* Period Window Selector */}
          <div className="flex flex-wrap items-center gap-1.5">
            {PRESET_WINDOWS.map((w) => (
              <button
                key={w.value}
                onClick={() => {
                  setPeriods(w.value)
                  setCustomK('')
                  setComboPage(1)
                }}
                className={`rounded-lg px-2.5 py-1.5 text-xs font-medium transition ${
                  periods === w.value
                    ? 'bg-slate-100 text-slate-950 font-semibold'
                    : 'border border-slate-800 bg-slate-950/60 text-slate-400 hover:border-slate-600 hover:text-slate-200'
                }`}
              >
                {w.label}
              </button>
            ))}
            <form onSubmit={applyCustomWindow} className="flex items-center gap-1">
              <input
                type="number"
                min={5}
                max={10000}
                value={customK}
                onChange={(e) => setCustomK(e.target.value)}
                placeholder="自定义期"
                className="w-20 rounded-lg border border-slate-700/80 bg-slate-950 px-2 py-1 text-xs text-white placeholder-slate-500 outline-none focus:border-cyan-400"
              />
              {customK && (
                <button
                  type="submit"
                  className="rounded-lg bg-cyan-500/20 px-2 py-1 text-xs text-cyan-200 ring-1 ring-cyan-500/40"
                >
                  应用
                </button>
              )}
            </form>
          </div>
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/70 pt-2.5 text-[11px] text-slate-400">
          <span>
            当前窗口：
            <strong className="font-mono text-cyan-300">
              {periods === 0
                ? `全部历史 (${singleData?.total_draws.toLocaleString() ?? '--'} 期)`
                : `最近 ${singleData?.analyzed_periods ?? periods} 期`}
            </strong>
            {singleData?.latest_draw_number && (
              <span className="ml-2 text-slate-500">
                截止第 {singleData.latest_draw_number} 期 ({singleData.latest_draw_date})
              </span>
            )}
          </span>
          <span className="flex items-center gap-3">
            <span className="inline-flex items-center gap-1">
              <span className="h-2 w-2 rounded-full bg-rose-400" /> 极热
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-2 w-2 rounded-full bg-amber-400" /> 次热
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-2 w-2 rounded-full bg-emerald-400" /> 温号
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-2 w-2 rounded-full bg-sky-400" /> 次冷
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-2 w-2 rounded-full bg-indigo-400" /> 极冷
            </span>
          </span>
        </div>
      </section>

      {/* ═══════════════ SUB-TAB 1: SINGLE NUMBER STATS ═══════════════ */}
      {subTab === 'single' && (
        <div className="space-y-5">
          {/* Top 3 Signal Cards */}
          {singleData && (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
              <div className="hud-card rounded-2xl p-4">
                <div className="flex items-center justify-between text-xs">
                  <span className="flex items-center gap-1.5 font-semibold text-rose-300">
                    <Flame className="h-4 w-4" />
                    最热先锋 Top 5
                  </span>
                  <span className="text-[11px] text-slate-500">
                    理论均值 {singleData.expected_front_count} 次
                  </span>
                </div>
                <div className="mt-3.5 flex flex-wrap items-center gap-3">
                  {singleData.highlights.front_hottest.map((it) => (
                    <div key={it.number} className="flex flex-col items-center gap-1">
                      <LotteryBall
                        num={it.number}
                        zone="front"
                        mode={mode}
                        size="md"
                        tier={it.tier}
                        onClick={() => jumpToPartners([it.number])}
                        title="点击查看最佳拍档"
                      />
                      <span className="font-mono text-[11px] font-semibold text-rose-200">
                        {it.count}次
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="hud-card rounded-2xl p-4">
                <div className="flex items-center justify-between text-xs">
                  <span className="flex items-center gap-1.5 font-semibold text-indigo-300">
                    <Snowflake className="h-4 w-4" />
                    冰点冷号 Top 5
                  </span>
                  <span className="text-[11px] text-slate-500">出现频次最低</span>
                </div>
                <div className="mt-3.5 flex flex-wrap items-center gap-3">
                  {singleData.highlights.front_coldest.map((it) => (
                    <div key={it.number} className="flex flex-col items-center gap-1">
                      <LotteryBall
                        num={it.number}
                        zone="front"
                        mode={mode}
                        size="md"
                        tier={it.tier}
                        onClick={() => jumpToPartners([it.number])}
                        title="点击查看最佳拍档"
                      />
                      <span className="font-mono text-[11px] font-semibold text-indigo-200">
                        {it.count}次
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="hud-card rounded-2xl p-4">
                <div className="flex items-center justify-between text-xs">
                  <span className="flex items-center gap-1.5 font-semibold text-amber-300">
                    <Zap className="h-4 w-4" />
                    超期遗漏预警 Top 5
                  </span>
                  <span className="text-[11px] text-slate-500">连续未出最多</span>
                </div>
                <div className="mt-3.5 flex flex-wrap items-center gap-3">
                  {singleData.highlights.front_overdue.map((it) => (
                    <div key={it.number} className="flex flex-col items-center gap-1">
                      <LotteryBall
                        num={it.number}
                        zone="front"
                        mode={mode}
                        size="md"
                        tier={it.tier}
                        onClick={() => jumpToPartners([it.number])}
                        title={`遗漏 ${it.current_miss} 期，欲出指数 ${it.desire_index}`}
                      />
                      <span className="font-mono text-[11px] font-semibold text-amber-200">
                        漏{it.current_miss}期
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* Zone Switch & Sortable Single Number Ranking Table */}
          <div className="hud-card overflow-hidden rounded-2xl">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 px-5 py-3.5">
              <div className="flex items-center gap-2">
                <button
                  onClick={() => setSingleZone('front')}
                  className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition ${
                    singleZone === 'front'
                      ? mode === 'ssq'
                        ? 'bg-rose-500/25 text-rose-200 ring-1 ring-rose-500/45'
                        : 'bg-blue-500/25 text-blue-200 ring-1 ring-blue-500/45'
                      : 'bg-slate-900 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {mode === 'ssq' ? '红球前区 (01-33)' : '前区号码 (01-35)'}
                </button>
                <button
                  onClick={() => setSingleZone('back')}
                  className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition ${
                    singleZone === 'back'
                      ? mode === 'ssq'
                        ? 'bg-sky-500/25 text-sky-200 ring-1 ring-sky-500/45'
                        : 'bg-amber-500/25 text-amber-200 ring-1 ring-amber-500/45'
                      : 'bg-slate-900 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {mode === 'ssq' ? '蓝球后区 (01-16)' : '后区号码 (01-12)'}
                </button>
              </div>
              <span className="text-[11px] text-slate-400">
                点击列头自由排序 · 点击任意前区号码一键跳转「拍档反查」
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-800 bg-slate-950/50 text-slate-400">
                    <th className="px-4 py-3 font-medium">排名</th>
                    <th className="px-4 py-3 font-medium">
                      <button onClick={() => handleSortSingle('number')} className="inline-flex items-center gap-1 hover:text-white">
                        号码 <SortIcon col="number" />
                      </button>
                    </th>
                    <th className="px-4 py-3 font-medium">冷热档位</th>
                    <th className="px-4 py-3 font-medium">
                      <button onClick={() => handleSortSingle('count')} className="inline-flex items-center gap-1 hover:text-white">
                        出现次数 / 占比 <SortIcon col="count" />
                      </button>
                    </th>
                    <th className="px-4 py-3 font-medium">
                      <button onClick={() => handleSortSingle('current_miss')} className="inline-flex items-center gap-1 hover:text-white">
                        当前遗漏 <SortIcon col="current_miss" />
                      </button>
                    </th>
                    <th className="px-4 py-3 font-medium">
                      <button onClick={() => handleSortSingle('avg_miss')} className="inline-flex items-center gap-1 hover:text-white">
                        平均 / 最大遗漏 <SortIcon col="avg_miss" />
                      </button>
                    </th>
                    <th className="px-4 py-3 font-medium">
                      <button onClick={() => handleSortSingle('desire_index')} className="inline-flex items-center gap-1 hover:text-white">
                        欲出指数 <SortIcon col="desire_index" />
                      </button>
                    </th>
                    <th className="px-4 py-3 font-medium">
                      <button onClick={() => handleSortSingle('current_streak')} className="inline-flex items-center gap-1 hover:text-white">
                        连出 / 最长 <SortIcon col="current_streak" />
                      </button>
                    </th>
                    <th className="px-4 py-3 font-medium">最近出现</th>
                    {singleZone === 'front' && <th className="px-4 py-3 text-right font-medium">钻取</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60">
                  {singleLoading && (
                    <tr>
                      <td colSpan={10} className="py-12 text-center text-slate-400">
                        统计计算中...
                      </td>
                    </tr>
                  )}
                  {!singleLoading &&
                    sortedSingleRows.map((row: SingleNumberStat, idx: number) => {
                      const tm = TIER_META[row.tier]
                      const highDesire = row.desire_index >= 1.8
                      return (
                        <tr key={row.number} className="transition hover:bg-slate-800/35">
                          <td className="px-4 py-2.5 font-mono text-slate-500">#{idx + 1}</td>
                          <td className="px-4 py-2.5">
                            <LotteryBall
                              num={row.number}
                              zone={singleZone}
                              mode={mode}
                              size="sm"
                              tier={row.tier}
                            />
                          </td>
                          <td className="px-4 py-2.5">
                            <span className={`inline-block rounded-md border px-2 py-0.5 text-[11px] font-medium ${tm.cls}`}>
                              {tm.label}
                            </span>
                          </td>
                          <td className="px-4 py-2.5">
                            <div className="flex items-center gap-2.5">
                              <span className="w-16 font-mono font-semibold text-white">
                                {row.count}次
                              </span>
                              <div className="hidden h-2 w-24 overflow-hidden rounded-full bg-slate-900 sm:block">
                                <div
                                  className="h-full rounded-full bg-gradient-to-r from-cyan-500 to-rose-500"
                                  style={{ width: `${Math.max(4, (row.count / maxSingleCount) * 100)}%` }}
                                />
                              </div>
                              <span className="font-mono text-[11px] text-slate-400">
                                {row.pct}%
                              </span>
                            </div>
                          </td>
                          <td className="px-4 py-2.5">
                            <span
                              className={`font-mono font-semibold ${
                                row.current_miss === 0
                                  ? 'text-emerald-300'
                                  : row.current_miss >= 12
                                    ? 'text-amber-300'
                                    : 'text-slate-200'
                              }`}
                            >
                              {formatMiss(row.current_miss)}
                            </span>
                          </td>
                          <td className="px-4 py-2.5 font-mono text-slate-300">
                            {row.avg_miss} / <span className="text-slate-400">{row.max_miss}</span>
                          </td>
                          <td className="px-4 py-2.5">
                            <span
                              className={`inline-flex items-center rounded-md px-2 py-0.5 font-mono font-semibold ${
                                highDesire
                                  ? 'bg-amber-500/20 text-amber-200 ring-1 ring-amber-400/40'
                                  : 'text-slate-300'
                              }`}
                            >
                              {row.desire_index.toFixed(2)}
                            </span>
                          </td>
                          <td className="px-4 py-2.5 font-mono text-slate-300">
                            {row.current_streak > 0 ? (
                              <span className="text-rose-300">{row.current_streak}连</span>
                            ) : (
                              '0'
                            )}{' '}
                            / {row.max_streak}
                          </td>
                          <td className="px-4 py-2.5 font-mono text-[11px] text-slate-400">
                            {row.last_draw_number ? `${row.last_draw_number} (${row.last_draw_date})` : '窗口未出'}
                          </td>
                          {singleZone === 'front' && (
                            <td className="px-4 py-2.5 text-right">
                              <button
                                onClick={() => jumpToPartners([row.number])}
                                className="rounded-lg border border-cyan-500/30 bg-cyan-500/10 px-2.5 py-1 text-[11px] font-medium text-cyan-200 transition hover:bg-cyan-500/25"
                              >
                                查拍档
                              </button>
                            </td>
                          )}
                        </tr>
                      )
                    })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ═══════════════ SUB-TAB 2: N-TUPLE COMBO STATS (2..6) ═══════════════ */}
      {subTab === 'combos' && (
        <div className="space-y-4">
          <div className="hud-card space-y-4 rounded-2xl p-4 sm:p-5">
            {/* Dimension + Zone + Sort Controls */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              {/* Size selector */}
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="mr-1 text-xs text-slate-400">组合维度：</span>
                {Array.from({ length: maxComboSize - 1 }, (_, i) => i + 2).map((sz) => (
                  <button
                    key={sz}
                    onClick={() => {
                      setComboSize(sz)
                      if (sz > 2) setComboZone('front')
                      if (sz > 3) setIncludeZero(false)
                      setFilterFront((prev) => prev.slice(0, sz))
                      setComboPage(1)
                    }}
                    className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                      comboSize === sz
                        ? 'bg-cyan-500/25 text-cyan-100 ring-1 ring-cyan-400/50'
                        : 'border border-slate-800 bg-slate-950/60 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {sz}号组合
                  </button>
                ))}
              </div>

              {/* Zone selector (when size=2) */}
              {comboSize === 2 && (
                <div className="flex items-center gap-1.5">
                  {[
                    { id: 'front' as const, label: '前区双号' },
                    ...(mode === 'dlt' ? [{ id: 'back' as const, label: '后区双号' }] : []),
                    { id: 'cross' as const, label: mode === 'ssq' ? '红+蓝跨区' : '前+后跨区' },
                  ].map((z) => (
                    <button
                      key={z.id}
                      onClick={() => {
                        setComboZone(z.id)
                        setFilterFront([])
                        setFilterBack([])
                        setComboPage(1)
                      }}
                      className={`rounded-lg px-2.5 py-1.5 text-xs font-medium transition ${
                        comboZone === z.id
                          ? 'bg-amber-500/20 text-amber-200 ring-1 ring-amber-400/40'
                          : 'border border-slate-800 bg-slate-950/60 text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {z.label}
                    </button>
                  ))}
                </div>
              )}

              {/* Sort & zero-fill */}
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex items-center rounded-lg border border-slate-800 bg-slate-950/70 p-0.5 text-xs">
                  <button
                    onClick={() => {
                      setComboSortBy('count')
                      setComboSortOrder('desc')
                      setComboPage(1)
                    }}
                    className={`rounded-md px-2.5 py-1 transition ${
                      comboSortBy === 'count' && comboSortOrder === 'desc'
                        ? 'bg-rose-500/25 text-rose-200 font-semibold'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    热榜↓
                  </button>
                  <button
                    onClick={() => {
                      setComboSortBy('count')
                      setComboSortOrder('asc')
                      if (comboSize <= 3) setIncludeZero(true)
                      setComboPage(1)
                    }}
                    className={`rounded-md px-2.5 py-1 transition ${
                      comboSortBy === 'count' && comboSortOrder === 'asc'
                        ? 'bg-indigo-500/25 text-indigo-200 font-semibold'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    冷榜↑
                  </button>
                  <button
                    onClick={() => {
                      setComboSortBy('miss')
                      setComboSortOrder('desc')
                      setComboPage(1)
                    }}
                    className={`rounded-md px-2.5 py-1 transition ${
                      comboSortBy === 'miss'
                        ? 'bg-amber-500/25 text-amber-200 font-semibold'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    久遗漏↓
                  </button>
                </div>

                {comboSize <= 3 && (
                  <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-800 bg-slate-950/70 px-2.5 py-1.5 text-xs text-slate-300">
                    <input
                      type="checkbox"
                      checked={includeZero}
                      onChange={(e) => {
                        setIncludeZero(e.target.checked)
                        setComboPage(1)
                      }}
                      className="accent-cyan-400"
                    />
                    含0次未出
                  </label>
                )}
              </div>
            </div>

            {/* Interactive Ball Filter Strip */}
            <div className="border-t border-slate-800/70 pt-3">
              <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
                <span>
                  按包含号码筛选（支持点球或输入空格/中英文逗号，已选：
                  {filterFront.length === 0 && filterBack.length === 0 ? (
                    <span className="text-slate-500">不限</span>
                  ) : (
                    <span className="font-mono text-cyan-300">
                      {filterFront.map((n) => String(n).padStart(2, '0')).join(', ')}
                      {filterBack.length > 0 &&
                        ` + 后区 ${filterBack.map((n) => String(n).padStart(2, '0')).join(', ')}`}
                    </span>
                  )}
                  ）
                </span>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={comboSearchText}
                    onChange={(e) => {
                      const val = e.target.value
                      setComboSearchText(val)
                      const maxN = comboZone === 'back' ? backRange : frontRange
                      const parsed = parseBallNumbers(val, maxN)
                      const limit = comboZone === 'cross' ? 10 : comboSize
                      setFilterFront(parsed.slice(0, limit).sort((a, b) => a - b))
                      setComboPage(1)
                    }}
                    placeholder="快速输号，如 7 18 或 7，18"
                    className="w-48 rounded-lg border border-slate-700/80 bg-slate-950/80 px-2.5 py-1 text-xs text-white placeholder-slate-500 outline-none focus:border-cyan-400"
                  />
                  {(filterFront.length > 0 || filterBack.length > 0 || comboSearchText) && (
                    <button
                      onClick={() => {
                        setFilterFront([])
                        setFilterBack([])
                        setComboSearchText('')
                        setComboPage(1)
                      }}
                      className="inline-flex items-center gap-1 text-slate-400 hover:text-white"
                    >
                      <RotateCcw className="h-3 w-3" /> 清空筛选
                    </button>
                  )}
                </div>
              </div>

              {comboZone !== 'back' && (
                <div className="flex flex-wrap gap-1.5">
                  {Array.from({ length: frontRange }, (_, i) => i + 1).map((n) => (
                    <LotteryBall
                      key={`cf-${n}`}
                      num={n}
                      zone="front"
                      mode={mode}
                      size="xs"
                      selected={filterFront.includes(n)}
                      dimmed={filterFront.length > 0 && !filterFront.includes(n)}
                      onClick={() => toggleComboFilter(n, false)}
                    />
                  ))}
                </div>
              )}

              {(comboZone === 'back' || comboZone === 'cross') && (
                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  <span className="mr-1 text-[11px] text-slate-500">后区筛选:</span>
                  {Array.from({ length: backRange }, (_, i) => i + 1).map((n) => {
                    const active =
                      comboZone === 'back' ? filterFront.includes(n) : filterBack.includes(n)
                    const hasAny =
                      comboZone === 'back' ? filterFront.length > 0 : filterBack.length > 0
                    return (
                      <LotteryBall
                        key={`cb-${n}`}
                        num={n}
                        zone="back"
                        mode={mode}
                        size="xs"
                        selected={active}
                        dimmed={hasAny && !active}
                        onClick={() => toggleComboFilter(n, comboZone === 'cross')}
                      />
                    )
                  })}
                </div>
              )}
            </div>
          </div>

          {/* Combo Results Table */}
          <div className="hud-card overflow-hidden rounded-2xl">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 px-5 py-3 text-xs">
              <span className="text-slate-300">
                共命中{' '}
                <strong className="font-mono text-cyan-300">
                  {comboData?.total.toLocaleString() ?? '--'}
                </strong>{' '}
                组
                {comboData && (
                  <span className="ml-2 text-slate-500">
                    （理论全空间 {comboData.theoretical_space.toLocaleString()} 组
                    {!comboData.supports_zero_fill ? ' · 4+号采用稀疏高效统计，仅列历史已出现组合' : ''}）
                  </span>
                )}
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full min-w-[680px] text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-800 bg-slate-950/50 text-slate-400">
                    <th className="px-4 py-3 font-medium">排名</th>
                    <th className="px-4 py-3 font-medium">号码组合</th>
                    <th className="px-4 py-3 font-medium">共同出现次数</th>
                    <th className="px-4 py-3 font-medium">窗口占比</th>
                    {comboSize === 2 && comboZone !== 'back' && (
                      <th className="px-4 py-3 font-medium">伴生率</th>
                    )}
                    <th className="px-4 py-3 font-medium">当前遗漏（未同出）</th>
                    <th className="px-4 py-3 font-medium">最近同出期号</th>
                    {comboZone === 'front' && comboSize < maxComboSize && (
                      <th className="px-4 py-3 text-right font-medium">继续钻取</th>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60">
                  {comboLoading && (
                    <tr>
                      <td colSpan={8} className="py-12 text-center text-slate-400">
                        正在统计组合共现矩阵...
                      </td>
                    </tr>
                  )}
                  {!comboLoading &&
                    comboData?.items.map((item, idx) => {
                      const rank = (comboData.page - 1) * comboData.page_size + idx + 1
                      return (
                        <tr key={item.numbers.join('-')} className="transition hover:bg-slate-800/35">
                          <td className="px-4 py-2.5 font-mono text-slate-500">#{rank}</td>
                          <td className="px-4 py-2.5">
                            <div className="flex items-center gap-1.5">
                              {comboZone === 'cross' ? (
                                <>
                                  <LotteryBall
                                    num={item.numbers[0]}
                                    zone="front"
                                    mode={mode}
                                    size="sm"
                                    tier={comboData.tiers?.front[item.numbers[0]]}
                                  />
                                  <span className="text-slate-600">+</span>
                                  <LotteryBall
                                    num={item.numbers[1]}
                                    zone="back"
                                    mode={mode}
                                    size="sm"
                                    tier={comboData.tiers?.back[item.numbers[1]]}
                                  />
                                </>
                              ) : (
                                item.numbers.map((n, ni) => (
                                  <span key={`${n}-${ni}`} className="inline-flex items-center gap-1">
                                    <LotteryBall
                                      num={n}
                                      zone={comboZone === 'back' ? 'back' : 'front'}
                                      mode={mode}
                                      size="sm"
                                      tier={
                                        comboZone === 'back'
                                          ? comboData.tiers?.back[n]
                                          : comboData.tiers?.front[n]
                                      }
                                    />
                                  </span>
                                ))
                              )}
                            </div>
                          </td>
                          <td className="px-4 py-2.5 font-mono font-semibold text-white">
                            {item.count} 次
                          </td>
                          <td className="px-4 py-2.5 font-mono text-slate-300">{item.pct}%</td>
                          {comboSize === 2 && comboZone !== 'back' && (
                            <td className="px-4 py-2.5 font-mono text-cyan-300">
                              {item.cond_prob !== null ? `${item.cond_prob}%` : '--'}
                            </td>
                          )}
                          <td className="px-4 py-2.5">
                            <span
                              className={`font-mono font-semibold ${
                                item.current_miss === 0 ? 'text-emerald-300' : 'text-amber-200/90'
                              }`}
                            >
                              {formatMiss(item.current_miss)}
                            </span>
                          </td>
                          <td className="px-4 py-2.5 font-mono text-[11px] text-slate-400">
                            {item.last_draw_number
                              ? `${item.last_draw_number} (${item.last_draw_date})`
                              : '窗口内未同出'}
                          </td>
                          {comboZone === 'front' && comboSize < maxComboSize && (
                            <td className="px-4 py-2.5 text-right">
                              <button
                                onClick={() => jumpToPartners(item.numbers)}
                                className="rounded-lg border border-cyan-500/30 bg-cyan-500/10 px-2.5 py-1 text-[11px] font-medium text-cyan-200 transition hover:bg-cyan-500/25"
                              >
                                找第{comboSize + 1}号 →
                              </button>
                            </td>
                          )}
                        </tr>
                      )
                    })}
                  {!comboLoading && (!comboData || comboData.items.length === 0) && (
                    <tr>
                      <td colSpan={8} className="py-12 text-center text-slate-500">
                        当前窗口与筛选条件下无匹配组合（可扩大期数窗口或勾选「含0次未出」）
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            {comboData && comboData.total_pages > 1 && (
              <div className="flex items-center justify-between border-t border-slate-800 px-4 py-3 text-xs">
                <span className="text-slate-400">
                  第 <span className="font-mono text-white">{comboData.page}</span> /{' '}
                  <span className="font-mono text-slate-300">{comboData.total_pages}</span> 页
                </span>
                <div className="flex items-center gap-2">
                  <button
                    disabled={comboPage <= 1}
                    onClick={() => setComboPage((p) => Math.max(1, p - 1))}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-slate-200 hover:bg-slate-800 disabled:opacity-40"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" /> 上一页
                  </button>
                  <button
                    disabled={comboPage >= comboData.total_pages}
                    onClick={() => setComboPage((p) => Math.min(comboData.total_pages, p + 1))}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-slate-200 hover:bg-slate-800 disabled:opacity-40"
                  >
                    下一页 <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ═══════════════ SUB-TAB 3: INTERACTIVE PARTNER EXPLORER ═══════════════ */}
      {subTab === 'partners' && (
        <div className="space-y-5">
          {/* Interactive Seed Picker */}
          <div className="hud-card rounded-2xl p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-white">
                  交互式拍档反查（点选 1 ~ {maxComboSize - 1} 个前区种子号，逐级递推最佳拍档）
                </h3>
                <p className="mt-0.5 text-xs text-slate-400">
                  已选 {partnerSeed.length} 个：选 1 个查 2 号搭档，点「叠加追选」继续查 3 号、4 号……
                </p>
              </div>
              <div className="flex items-center gap-2">
                <div className="flex rounded-lg border border-slate-800 bg-slate-950/70 p-0.5 text-xs">
                  <button
                    onClick={() => setPartnerSort('hot')}
                    className={`rounded-md px-2.5 py-1 transition ${
                      partnerSort === 'hot' ? 'bg-rose-500/25 text-rose-200 font-semibold' : 'text-slate-400'
                    }`}
                  >
                    最强热拍档
                  </button>
                  <button
                    onClick={() => setPartnerSort('cold')}
                    className={`rounded-md px-2.5 py-1 transition ${
                      partnerSort === 'cold' ? 'bg-indigo-500/25 text-indigo-200 font-semibold' : 'text-slate-400'
                    }`}
                  >
                    极冷稀缺拍档
                  </button>
                </div>
                {partnerSeed.length > 0 && (
                  <button
                    onClick={() => setPartnerSeed([])}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-300 hover:bg-slate-800"
                  >
                    <RotateCcw className="h-3.5 w-3.5" /> 清空
                  </button>
                )}
              </div>
            </div>

            <div className="mt-4 flex flex-wrap gap-2">
              {Array.from({ length: frontRange }, (_, i) => i + 1).map((n) => (
                <LotteryBall
                  key={`seed-${n}`}
                  num={n}
                  zone="front"
                  mode={mode}
                  size="sm"
                  tier={frontTierMap[n]}
                  selected={partnerSeed.includes(n)}
                  dimmed={partnerSeed.length > 0 && !partnerSeed.includes(n)}
                  onClick={() => toggleSeedBall(n)}
                />
              ))}
            </div>
          </div>

          {/* Partner Results */}
          {partnerSeed.length === 0 ? (
            <div className="hud-card rounded-2xl py-14 text-center text-xs text-slate-400">
              请在上方球盘点击 1 个或多个号码作为基准种子
            </div>
          ) : (
            <>
              {/* Selected Group Summary Banner */}
              {partnerData && (
                <div className="hud-card-highlight flex flex-wrap items-center justify-between gap-4 rounded-2xl px-5 py-4">
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="text-xs font-medium text-slate-400">当前锁定组合</span>
                    <div className="flex items-center gap-2">
                      {partnerData.selected_front.map((n) => (
                        <LotteryBall key={`sel-${n}`} num={n} zone="front" mode={mode} size="md" />
                      ))}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-5 text-xs">
                    <div>
                      <span className="text-slate-400">共同出现</span>
                      <div className="font-mono text-lg font-bold text-cyan-300">
                        {partnerData.group_stats.count} 次{' '}
                        <span className="text-xs font-normal text-slate-400">
                          ({partnerData.group_stats.pct}%)
                        </span>
                      </div>
                    </div>
                    <div>
                      <span className="text-slate-400">当前遗漏</span>
                      <div className="font-mono text-lg font-bold text-amber-300">
                        {formatMiss(partnerData.group_stats.current_miss)}
                      </div>
                    </div>
                    <div>
                      <span className="text-slate-400">最近同出</span>
                      <div className="font-mono text-sm font-semibold text-slate-200">
                        {partnerData.group_stats.last_draw_number
                          ? `${partnerData.group_stats.last_draw_number} (${partnerData.group_stats.last_draw_date})`
                          : '窗口未同出'}
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* Split: Front Partners (7 cols) + Back Partners & Matched Draws (5 cols) */}
              <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
                <div className="hud-card rounded-2xl p-5 lg:col-span-7">
                  <div className="mb-3 flex items-center justify-between">
                    <h4 className="text-sm font-semibold text-white">
                      前区伴生拍档榜（与已选 {partnerSeed.length} 球同时出现）
                    </h4>
                    <span className="text-[11px] text-slate-400">
                      {partnerLoading ? '计算中...' : `共 ${sortedFrontPartners.length} 枚候选`}
                    </span>
                  </div>
                  <div className="max-h-[460px] overflow-y-auto pr-1">
                    <table className="w-full text-left text-xs">
                      <thead className="sticky top-0 z-20 bg-[#0b1326] text-slate-400">
                        <tr className="border-b border-slate-800">
                          <th className="py-2 font-medium">#</th>
                          <th className="py-2 font-medium">拍档球</th>
                          <th className="py-2 font-medium">同出次数</th>
                          <th className="py-2 font-medium">条件伴生率</th>
                          <th className="py-2 font-medium">同出遗漏</th>
                          <th className="py-2 text-right font-medium">操作</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800/60">
                        {sortedFrontPartners.map((p, idx) => (
                          <tr key={p.number} className="hover:bg-slate-800/35">
                            <td className="py-2 font-mono text-slate-500">{idx + 1}</td>
                            <td className="py-2">
                              <LotteryBall
                                num={p.number}
                                zone="front"
                                mode={mode}
                                size="sm"
                                tier={frontTierMap[p.number]}
                              />
                            </td>
                            <td className="py-2 font-mono font-semibold text-white">
                              {p.co_count} 次
                            </td>
                            <td className="py-2 font-mono text-cyan-300">{p.cond_prob}%</td>
                            <td className="py-2 font-mono text-slate-300">
                              {formatMiss(p.current_miss)}
                            </td>
                            <td className="py-2 text-right">
                              {partnerSeed.length < maxComboSize - 1 ? (
                                <button
                                  onClick={() => toggleSeedBall(p.number)}
                                  className="inline-flex items-center gap-1 rounded-lg border border-cyan-500/35 bg-cyan-500/15 px-2.5 py-1 text-[11px] font-medium text-cyan-200 transition hover:bg-cyan-500/25"
                                >
                                  <Plus className="h-3 w-3" /> 叠加追选
                                </button>
                              ) : (
                                <span className="text-[11px] text-slate-500">已达上限</span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                <div className="space-y-5 lg:col-span-5">
                  <div className="hud-card rounded-2xl p-5">
                    <h4 className="mb-3 text-sm font-semibold text-white">
                      跨区{mode === 'ssq' ? '蓝球' : '后区'}拍档榜
                    </h4>
                    <div className="grid grid-cols-2 gap-2">
                      {sortedBackPartners.slice(0, 8).map((bp) => (
                        <div
                          key={bp.number}
                          className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-950/55 px-3 py-2 text-xs"
                        >
                          <div className="flex items-center gap-2">
                            <LotteryBall
                              num={bp.number}
                              zone="back"
                              mode={mode}
                              size="sm"
                              tier={backTierMap[bp.number]}
                            />
                            <div>
                              <div className="font-mono font-semibold text-white">
                                {bp.co_count}次
                              </div>
                              <div className="text-[10px] text-cyan-300">{bp.cond_prob}%</div>
                            </div>
                          </div>
                          <span className="font-mono text-[10px] text-slate-500">
                            漏{bp.current_miss}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="hud-card rounded-2xl p-5">
                    <h4 className="mb-3 text-sm font-semibold text-white">
                      最近同出历史期次（最多 10 期）
                    </h4>
                    <div className="space-y-2">
                      {(partnerData?.recent_matched_draws ?? []).map((d) => (
                        <div
                          key={d.draw_number}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-800/80 bg-slate-950/50 px-3 py-2 text-xs"
                        >
                          <span className="font-mono text-slate-300">{d.draw_number}</span>
                          <div className="flex items-center gap-1">
                            {d.front_numbers.map((n) => (
                              <LotteryBall
                                key={`md-${n}`}
                                num={n}
                                zone="front"
                                mode={mode}
                                size="xs"
                                selected={partnerSeed.includes(n)}
                              />
                            ))}
                            <span className="text-slate-600">+</span>
                            {d.back_numbers.map((n) => (
                              <LotteryBall key={`mdb-${n}`} num={n} zone="back" mode={mode} size="xs" />
                            ))}
                          </div>
                        </div>
                      ))}
                      {(partnerData?.recent_matched_draws.length ?? 0) === 0 && (
                        <div className="py-4 text-center text-xs text-slate-500">
                          选定窗口内未共同出现过（可切换到「全部历史」扩大范围）
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {/* ═══════════════ SUB-TAB 4: MACRO PATTERN DISTRIBUTIONS ═══════════════ */}
      {subTab === 'patterns' && singleData?.patterns && (
        <div className="space-y-4">
          {singleData.patterns.summary && (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div className="hud-card rounded-2xl p-4">
                <div className="text-xs text-slate-400">平均和值</div>
                <div className="mt-1 font-mono text-2xl font-bold text-white">
                  {singleData.patterns.summary.avg_sum}
                </div>
              </div>
              <div className="hud-card rounded-2xl p-4">
                <div className="text-xs text-slate-400">80% 核心和值区间（P10 ~ P90）</div>
                <div className="mt-1 font-mono text-2xl font-bold text-cyan-300">
                  {singleData.patterns.summary.sum_core_80[0]} ~{' '}
                  {singleData.patterns.summary.sum_core_80[1]}
                </div>
              </div>
              <div className="hud-card rounded-2xl p-4">
                <div className="text-xs text-slate-400">平均跨度</div>
                <div className="mt-1 font-mono text-2xl font-bold text-amber-300">
                  {singleData.patterns.summary.avg_span}
                </div>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <DistCard title="和值区间分布" subtitle="15 步长分箱" items={singleData.patterns.sum_buckets} />
            <DistCard title="跨度区间分布" subtitle="首尾号差值" items={singleData.patterns.span_buckets} />
            <DistCard title="奇偶比分布" items={singleData.patterns.odd_even} />
            <DistCard title="大小比分布" items={singleData.patterns.big_small} />
            <DistCard title="三区比分布 (Top 10)" items={singleData.patterns.zone_ratio} />
            <DistCard title="AC 值分布" subtitle="号码离散复杂度" items={singleData.patterns.ac_val} />
            <DistCard title="连号组数分布" items={singleData.patterns.consecutive} />
            <DistCard title="与上期重号枚数分布" items={singleData.patterns.repeat} />
            <DistCard title="开奖日柱天干五行分布" subtitle="金木水火土" items={singleData.patterns.wuxing_stem} />
          </div>
        </div>
      )}

      {/* ═══════════════ SUB-TAB 5: THREE.JS 3D OBSERVATORY LAB ═══════════════ */}
      {subTab === '3d' && (
        <Suspense
          fallback={
            <div className="hud-card flex h-[480px] items-center justify-center rounded-2xl text-sm text-cyan-200">
              正在按需加载 Three.js 深空三维引擎...
            </div>
          }
        >
          <ThreeLabPanel
            mode={mode}
            periods={periods}
            enable3d={enable3d}
            refreshToken={refreshToken}
          />
        </Suspense>
      )}
    </div>
  )
}
