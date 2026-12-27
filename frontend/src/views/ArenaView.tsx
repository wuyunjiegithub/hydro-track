import { useCallback, useEffect, useRef, useState } from 'react'
import {
  ArrowRight,
  ArrowUp,
  BarChart2,
  BookOpen,
  Database,
  ListChecks,
  Play,
  RefreshCw,
  Trash2,
  Trophy,
} from 'lucide-react'
import {
  deleteArenaCache,
  fetchArenaCache,
  fetchArenaRunDetail,
  fetchStrategyExplain,
  runArenaLeaderboard,
} from '../api'
import { LotteryBall } from '../components/LotteryBall'
import type {
  ArenaCacheItem,
  ArenaLeaderboardResponse,
  ArenaLeaderboardRow,
  ArenaRunDetailResponse,
  ArenaTicketPayload,
  EquityPoint,
  LotteryType,
  PlayMode,
  StrategyCategory,
  StrategyExplainResponse,
} from '../types'
import { usePersistedState } from '../utils/usePersistedState'

interface Props {
  mode: LotteryType
  defaultBudget: number
  enablePrivatePlugins: boolean
  refreshToken: number
  onUseStrategyInBudget: (strategyId: string, strategyName: string) => void
}

type ArenaTab = 'leaderboard' | 'cache'
type DetailTab = 'report' | 'audit' | 'explain'

const CATEGORY_META: Record<StrategyCategory, { label: string; cls: string }> = {
  stat: { label: '经典统计', cls: 'bg-cyan-500/15 text-cyan-300 border-cyan-500/35' },
  math: { label: '热门数理', cls: 'bg-blue-500/15 text-blue-300 border-blue-500/35' },
  mystic: { label: '东西方玄学', cls: 'bg-amber-500/15 text-amber-200 border-amber-500/35' },
  baseline: { label: '随机对照', cls: 'bg-slate-600/25 text-slate-300 border-slate-500/40' },
  personal: { label: '个人专属', cls: 'bg-violet-500/20 text-violet-200 border-violet-400/45' },
}

const PLAY_MODE_OPTIONS: { id: PlayMode; label: string }[] = [
  { id: 'auto', label: '智能适配' },
  { id: 'single', label: '多注单式' },
  { id: 'compound', label: '复式包围' },
  { id: 'dantuo', label: '核心胆拖' },
  { id: 'back_compound', label: '后区稳健复式' },
]

const PLAY_MODE_LABELS: Record<string, string> = {
  auto: '智能适配',
  single: '多注单式',
  compound: '复式',
  dantuo: '胆拖',
  dantuo_4d: '4胆拖',
  dantuo_5d: '5胆拖',
  back_compound: '后区复式',
}

function CompareEquitySvg({
  primary,
  primaryLabel,
  monkey,
}: {
  primary: EquityPoint[]
  primaryLabel: string
  monkey: EquityPoint[]
}) {
  if (primary.length < 2) return null
  const W = 680
  const H = 205
  const padL = 52
  const padR = 14
  const padT = 22
  const padB = 26

  const allVals = [
    ...primary.map((p) => Math.max(p.cum_cost, p.cum_prize)),
    ...monkey.map((m) => m.cum_prize),
  ]
  const maxY = Math.max(...allVals, 100)
  const plotW = W - padL - padR
  const plotH = H - padT - padB

  const toX = (i: number, len: number) => padL + (i / Math.max(len - 1, 1)) * plotW
  const toY = (v: number) => padT + plotH - (v / maxY) * plotH

  const pathOf = (pts: EquityPoint[], key: 'cum_cost' | 'cum_prize') =>
    pts
      .map((p, i) => `${i === 0 ? 'M' : 'L'}${toX(i, pts.length).toFixed(1)},${toY(p[key]).toFixed(1)}`)
      .join(' ')

  const costPath = pathOf(primary, 'cum_cost')
  const prizePath = pathOf(primary, 'cum_prize')
  const monkeyPath = monkey.length >= 2 ? pathOf(monkey, 'cum_prize') : ''
  const areaPath = `${prizePath} L${toX(primary.length - 1, primary.length).toFixed(1)},${(padT + plotH).toFixed(1)} L${padL},${(padT + plotH).toFixed(1)} Z`

  return (
    <div className="w-full overflow-x-auto">
      <svg viewBox={`0 0 ${W} ${H}`} className="h-52 w-full min-w-[420px]">
        <defs>
          <linearGradient id="arenaPrizeArea" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#22d3ee" stopOpacity="0.34" />
            <stop offset="100%" stopColor="#22d3ee" stopOpacity="0.02" />
          </linearGradient>
        </defs>
        {[0, 0.25, 0.5, 0.75, 1].map((r) => {
          const y = padT + plotH * (1 - r)
          return (
            <g key={r}>
              <line
                x1={padL}
                y1={y}
                x2={W - padR}
                y2={y}
                stroke="rgba(148,163,184,0.12)"
                strokeDasharray="3 3"
              />
              <text
                x={padL - 6}
                y={y + 3}
                textAnchor="end"
                fill="#64748b"
                fontSize="9"
                fontFamily="monospace"
              >
                {Math.round(maxY * r)}
              </text>
            </g>
          )
        })}
        <path d={areaPath} fill="url(#arenaPrizeArea)" />
        <path d={costPath} fill="none" stroke="#475569" strokeWidth="1.5" strokeDasharray="4 4" />
        {monkeyPath && (
          <path
            d={monkeyPath}
            fill="none"
            stroke="#f59e0b"
            strokeWidth="1.8"
            strokeDasharray="5 3"
            opacity="0.88"
          />
        )}
        <path d={prizePath} fill="none" stroke="#22d3ee" strokeWidth="2.4" />
        <text x={padL} y={H - 6} fill="#64748b" fontSize="9" fontFamily="monospace">
          {primary[0].draw_number}
        </text>
        <text x={W - padR} y={H - 6} textAnchor="end" fill="#64748b" fontSize="9" fontFamily="monospace">
          {primary[primary.length - 1].draw_number}
        </text>
        <g transform={`translate(${padL + 6}, 10)`} fontSize="10">
          <line x1="0" y1="4" x2="14" y2="4" stroke="#22d3ee" strokeWidth="2.4" />
          <text x="18" y="8" fill="#a5f3fc">
            {primaryLabel}回报
          </text>
          {monkeyPath && (
            <>
              <line x1="152" y1="4" x2="166" y2="4" stroke="#f59e0b" strokeWidth="2" strokeDasharray="4 2" />
              <text x="170" y="8" fill="#fde68a">
                随机猴子回报
              </text>
            </>
          )}
          <line x1="262" y1="4" x2="276" y2="4" stroke="#64748b" strokeWidth="1.5" strokeDasharray="3 3" />
          <text x="280" y="8" fill="#94a3b8">
            累计投入
          </text>
        </g>
      </svg>
    </div>
  )
}

function TicketDisplay({
  ticket,
  mode,
  actualFront,
  actualBack,
}: {
  ticket: ArenaTicketPayload
  mode: LotteryType
  actualFront?: number[]
  actualBack?: number[]
}) {
  const af = actualFront ? new Set(actualFront) : null
  const ab = actualBack ? new Set(actualBack) : null

  if (ticket.scheme_type === 'single' && ticket.tickets) {
    const shown = ticket.tickets.slice(0, 3)
    return (
      <div className="space-y-1">
        {shown.map((t, idx) => (
          <div key={idx} className="flex flex-wrap items-center gap-1">
            <span className="text-[10px] text-slate-500">注{idx + 1}</span>
            {t.front.map((n) => (
              <LotteryBall
                key={`sf-${idx}-${n}`}
                num={n}
                zone="front"
                mode={mode}
                size="xs"
                selected={af ? af.has(n) : false}
                dimmed={af ? !af.has(n) : false}
              />
            ))}
            <span className="text-slate-600">+</span>
            {t.back.map((n) => (
              <LotteryBall
                key={`sb-${idx}-${n}`}
                num={n}
                zone="back"
                mode={mode}
                size="xs"
                selected={ab ? ab.has(n) : false}
                dimmed={ab ? !ab.has(n) : false}
              />
            ))}
          </div>
        ))}
        {ticket.tickets.length > 3 && (
          <span className="text-[10px] text-slate-500">等共 {ticket.tickets.length} 注单式</span>
        )}
      </div>
    )
  }

  if (ticket.front_dan && ticket.front_tuo && ticket.back_tuo) {
    return (
      <div className="flex flex-wrap items-center gap-1">
        <span className="text-[10px] text-violet-300">胆</span>
        {ticket.front_dan.map((n) => (
          <LotteryBall
            key={`fd-${n}`}
            num={n}
            zone="front"
            mode={mode}
            size="xs"
            selected={af ? af.has(n) : false}
            dimmed={af ? !af.has(n) : false}
          />
        ))}
        <span className="ml-1 text-[10px] text-cyan-300">拖</span>
        {ticket.front_tuo.map((n) => (
          <LotteryBall
            key={`ft-${n}`}
            num={n}
            zone="front"
            mode={mode}
            size="xs"
            selected={af ? af.has(n) : false}
            dimmed={af ? !af.has(n) : false}
          />
        ))}
        <span className="text-slate-600">+</span>
        {ticket.back_tuo.map((n) => (
          <LotteryBall
            key={`bt-${n}`}
            num={n}
            zone="back"
            mode={mode}
            size="xs"
            selected={ab ? ab.has(n) : false}
            dimmed={ab ? !ab.has(n) : false}
          />
        ))}
      </div>
    )
  }

  return (
    <div className="flex flex-wrap items-center gap-1">
      <span className="text-[10px] text-cyan-300">复</span>
      {(ticket.front ?? []).map((n) => (
        <LotteryBall
          key={`cf-${n}`}
          num={n}
          zone="front"
          mode={mode}
          size="xs"
          selected={af ? af.has(n) : false}
          dimmed={af ? !af.has(n) : false}
        />
      ))}
      <span className="text-slate-600">+</span>
      {(ticket.back ?? []).map((n) => (
        <LotteryBall
          key={`cb-${n}`}
          num={n}
          zone="back"
          mode={mode}
          size="xs"
          selected={ab ? ab.has(n) : false}
          dimmed={ab ? !ab.has(n) : false}
        />
      ))}
    </div>
  )
}

export function ArenaView({
  mode,
  defaultBudget,
  enablePrivatePlugins,
  refreshToken,
  onUseStrategyInBudget,
}: Props) {
  const [subTab, setSubTab] = usePersistedState<ArenaTab>('lottolab.arena.subTab', 'leaderboard')
  const [detailTab, setDetailTab] = usePersistedState<DetailTab>('lottolab.arena.detailTab', 'report')

  // Persisted Leaderboard controls
  const [windowSize, setWindowSize] = usePersistedState<number>('lottolab.arena.windowSize', 100)
  const [budget, setBudget] = usePersistedState<number>(
    'lottolab.arena.budget',
    Math.max(2, Math.min(500, defaultBudget || 20)),
  )
  const [playMode, setPlayMode] = usePersistedState<PlayMode>('lottolab.arena.playMode', 'auto')
  const [isAppend, setIsAppend] = useState<boolean>(false)
  const [includePrivate, setIncludePrivate] = useState<boolean>(enablePrivatePlugins)
  const [lbData, setLbData] = useState<ArenaLeaderboardResponse | null>(null)
  const [lbLoading, setLbLoading] = useState<boolean>(false)

  // Active strategy in Right-Hand Cockpit
  const [selectedRow, setSelectedRow] = useState<ArenaLeaderboardRow | null>(null)
  const [runDetail, setRunDetail] = useState<ArenaRunDetailResponse | null>(null)
  const [detailLoading, setDetailLoading] = useState<boolean>(false)
  const [explainData, setExplainData] = useState<StrategyExplainResponse | null>(null)
  const [explainLoading, setExplainLoading] = useState<boolean>(false)
  const [mobileAuditExpanded, setMobileAuditExpanded] = useState<boolean>(false)
  const leaderboardRef = useRef<HTMLDivElement>(null)
  const detailPanelRef = useRef<HTMLDivElement>(null)

  const handleSelectStrategy = (row: ArenaLeaderboardRow) => {
    setSelectedRow(row)
    setMobileAuditExpanded(false)
    if (typeof window !== 'undefined' && window.innerWidth < 1024) {
      window.requestAnimationFrame(() => {
        detailPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
      })
    }
  }

  // Cache manager state
  const [cacheList, setCacheList] = useState<ArenaCacheItem[]>([])
  const [cacheLoading, setCacheLoading] = useState<boolean>(false)

  useEffect(() => {
    setIncludePrivate(enablePrivatePlugins)
  }, [enablePrivatePlugins])

  useEffect(() => {
    if (mode === 'ssq') setIsAppend(false)
    setSelectedRow(null)
    setRunDetail(null)
    setExplainData(null)
  }, [mode])

  const loadLeaderboard = useCallback(
    async (force = false) => {
      setLbLoading(true)
      try {
        const res = await runArenaLeaderboard({
          lottery_type: mode,
          window_size: windowSize,
          budget,
          play_mode: playMode,
          is_append: isAppend,
          include_private: enablePrivatePlugins && includePrivate,
          force_recompute: force,
        })
        setLbData(res)
        if (res.leaderboard.length > 0) {
          setSelectedRow((prev) => {
            if (prev) {
              const same = res.leaderboard.find((x) => x.strategy_id === prev.strategy_id)
              if (same) return same
            }
            return res.leaderboard[0]
          })
        }
      } finally {
        setLbLoading(false)
      }
    },
    [mode, windowSize, budget, playMode, isAppend, enablePrivatePlugins, includePrivate],
  )

  useEffect(() => {
    if (subTab === 'leaderboard') {
      loadLeaderboard(false)
    }
  }, [subTab, mode, refreshToken])

  useEffect(() => {
    if (!selectedRow) {
      setRunDetail(null)
      return
    }
    let cancelled = false
    setDetailLoading(true)
    fetchArenaRunDetail(selectedRow.id)
      .then((res) => {
        if (!cancelled) setRunDetail(res)
      })
      .finally(() => {
        if (!cancelled) setDetailLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [selectedRow?.id])

  useEffect(() => {
    if (!selectedRow) {
      setExplainData(null)
      return
    }
    let cancelled = false
    setExplainLoading(true)
    fetchStrategyExplain(selectedRow.strategy_id, mode)
      .then((res) => {
        if (!cancelled) setExplainData(res)
      })
      .finally(() => {
        if (!cancelled) setExplainLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [selectedRow?.strategy_id, mode, refreshToken])

  const loadCache = useCallback(() => {
    setCacheLoading(true)
    fetchArenaCache(mode)
      .then(setCacheList)
      .finally(() => setCacheLoading(false))
  }, [mode])

  useEffect(() => {
    if (subTab === 'cache') {
      loadCache()
    }
  }, [subTab, loadCache, refreshToken])

  const handleDeleteCache = async (id: number) => {
    await deleteArenaCache(id)
    setCacheList((prev) => prev.filter((x) => x.id !== id))
    if (selectedRow?.id === id) setSelectedRow(null)
  }

  return (
    <div className="flex flex-col gap-3.5 lg:min-h-0 lg:flex-1 lg:overflow-hidden">
      {/* Top Bar: Sub-Tabs + Global Backtest Budget */}
      <section className="hud-card shrink-0 rounded-2xl p-3 sm:px-5">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-1.5">
            {[
              { id: 'leaderboard' as ArenaTab, label: '全算法回测擂台', icon: Trophy },
              { id: 'cache' as ArenaTab, label: '已落库回测档案', icon: Database },
            ].map((t) => {
              const Icon = t.icon
              const active = subTab === t.id
              return (
                <button
                  key={t.id}
                  onClick={() => setSubTab(t.id)}
                  className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
                    active
                      ? 'bg-cyan-500/20 text-cyan-100 ring-1 ring-cyan-400/50'
                      : 'bg-slate-900/60 text-slate-400 hover:bg-slate-800/80 hover:text-slate-200'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {t.label}
                </button>
              )
            })}
            <span className="ml-2 hidden text-[11px] text-slate-500 xl:inline">
              专注历史回测 PK 与公式验证 · 挑中算法可一键带入「推演与配票」
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <span className="text-slate-400">回测单期预算:</span>
            <input
              type="number"
              min={2}
              max={500}
              step={2}
              value={budget}
              onChange={(e) => setBudget(Math.min(500, Math.max(2, Number(e.target.value) || 2)))}
              className="w-18 rounded-lg border border-slate-700 bg-slate-950 px-2 py-1 font-mono font-bold text-amber-300 outline-none focus:border-cyan-400"
            />
            {[2, 10, 20, 50, 100, 200, 500].map((v) => (
              <button
                key={v}
                onClick={() => setBudget(v)}
                className={`rounded-lg px-2 py-1 font-mono text-[11px] transition ${
                  budget === v
                    ? 'bg-amber-500/25 text-amber-200 ring-1 ring-amber-400/45 font-semibold'
                    : 'border border-slate-800 bg-slate-950/60 text-slate-400 hover:text-slate-200'
                }`}
              >
                ¥{v}
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* ═══════════════════ SUB-TAB 1: PC LEFT-RIGHT MASTER-DETAIL COCKPIT ═══════════════════ */}
      {subTab === 'leaderboard' && (
        <div className="flex flex-col gap-3.5 lg:min-h-0 lg:flex-1 lg:overflow-hidden">
          <div className="hud-card flex shrink-0 flex-wrap items-center justify-between gap-3 rounded-2xl px-4 py-2.5 text-xs">
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="flex items-center gap-1">
                <span className="text-slate-400">期数:</span>
                {[30, 50, 100, 200, 300].map((w) => (
                  <button
                    key={w}
                    onClick={() => setWindowSize(w)}
                    className={`rounded-lg px-2 py-1 font-medium transition ${
                      windowSize === w
                        ? 'bg-cyan-500/25 text-cyan-100 ring-1 ring-cyan-400/50'
                        : 'border border-slate-800 bg-slate-950/60 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {w}期
                  </button>
                ))}
              </div>

              <select
                value={playMode}
                onChange={(e) => setPlayMode(e.target.value as PlayMode)}
                className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1 text-xs text-white outline-none focus:border-cyan-400"
              >
                {PLAY_MODE_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    玩法：{opt.label}
                  </option>
                ))}
              </select>

              {mode === 'dlt' && (
                <label className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-amber-500/30 bg-amber-500/10 px-2 py-1 text-amber-200">
                  <input
                    type="checkbox"
                    checked={isAppend}
                    onChange={(e) => setIsAppend(e.target.checked)}
                    className="accent-amber-400"
                  />
                  追加
                </label>
              )}

              {enablePrivatePlugins && (
                <label className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-violet-500/35 bg-violet-500/10 px-2 py-1 text-violet-200">
                  <input
                    type="checkbox"
                    checked={includePrivate}
                    onChange={(e) => setIncludePrivate(e.target.checked)}
                    className="accent-violet-400"
                  />
                  含私有策略
                </label>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {lbData && (
                <span className="hidden items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 font-mono text-[11px] text-emerald-300 xl:inline-flex">
                  <Database className="h-3 w-3" />
                  缓存 {lbData.cache_hits}/{lbData.total_strategies} · {lbData.total_duration_ms}ms
                </span>
              )}
              <button
                disabled={lbLoading}
                onClick={() => loadLeaderboard(false)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 px-4 py-1.5 text-xs font-semibold text-white shadow-lg shadow-cyan-500/20 transition hover:brightness-110 disabled:opacity-50"
              >
                <Play className="h-3.5 w-3.5" />
                {lbLoading ? '计算中...' : '开擂回测'}
              </button>
              <button
                disabled={lbLoading}
                onClick={() => loadLeaderboard(true)}
                title="忽略缓存强制重算"
                className="inline-flex items-center gap-1 rounded-xl border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-300 hover:bg-slate-800 disabled:opacity-50"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${lbLoading ? 'animate-spin' : ''}`} />
                重算
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 lg:min-h-0 lg:flex-1 lg:grid-cols-12 lg:grid-rows-1 lg:overflow-hidden">
            {/* LEFT (5 cols): Independent Scroll Ranked Selector (desktop) / Natural Flow (mobile) */}
            <div
              ref={leaderboardRef}
              className="hud-card flex scroll-mt-20 flex-col rounded-2xl lg:col-span-5 lg:h-full lg:min-h-0 lg:overflow-hidden"
            >
              <div className="flex shrink-0 items-center justify-between border-b border-slate-800 bg-slate-950/60 px-4 py-2.5 text-xs">
                <span className="font-semibold text-white">
                  算法天梯榜（共 {lbData?.total_strategies ?? '--'} 策略）
                </span>
                {lbData && (
                  <span className="font-mono text-[11px] text-amber-300">
                    猴子基准 {lbData.monkey_baseline.roi}%
                  </span>
                )}
              </div>

              {lbLoading && !lbData ? (
                <div className="flex flex-1 items-center justify-center py-16 text-center text-xs text-slate-400">
                  正在运行全算法滚动回测并落库...
                </div>
              ) : (
                <div className="divide-y divide-slate-800/60 lg:min-h-0 lg:flex-1 lg:overflow-y-auto lg:overscroll-contain">
                  {lbData?.leaderboard.map((row) => {
                    const cat = CATEGORY_META[row.category] ?? CATEGORY_META.stat
                    const isMonkey = row.strategy_id === 'random_monkey'
                    const active = selectedRow?.strategy_id === row.strategy_id
                    return (
                      <button
                        key={row.strategy_id}
                        type="button"
                        onClick={() => handleSelectStrategy(row)}
                        className={`flex w-full items-center justify-between gap-2 px-3.5 py-2.5 text-left transition ${
                          active
                            ? 'border-l-2 border-l-cyan-400 bg-cyan-500/15'
                            : isMonkey
                              ? 'border-l-2 border-l-amber-400/60 bg-amber-500/5 hover:bg-amber-500/10'
                              : 'border-l-2 border-l-transparent hover:bg-slate-800/45'
                        }`}
                      >
                        <div className="flex min-w-0 items-center gap-2.5">
                          <span className="w-7 shrink-0 text-center font-mono text-xs font-bold">
                            {row.rank === 1 ? (
                              '🥇'
                            ) : row.rank === 2 ? (
                              '🥈'
                            ) : row.rank === 3 ? (
                              '🥉'
                            ) : (
                              <span className="text-slate-500">#{row.rank}</span>
                            )}
                          </span>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="truncate text-xs font-semibold text-white">
                                {row.name}
                              </span>
                              <span
                                className={`shrink-0 rounded border px-1.5 py-0.2 text-[9px] font-medium ${cat.cls}`}
                              >
                                {cat.label}
                              </span>
                            </div>
                            <div className="mt-0.5 flex items-center gap-2 font-mono text-[10px] text-slate-400">
                              <span>
                                回报 <strong className="text-emerald-300">¥{row.total_prize.toLocaleString()}</strong>
                              </span>
                              <span>·</span>
                              <span>有奖 {row.win_rate}%</span>
                              {row.from_cache && <span className="text-emerald-400/80">· 缓存</span>}
                            </div>
                          </div>
                        </div>

                        <div className="shrink-0 text-right font-mono">
                          <div
                            className={`text-sm font-bold ${
                              row.roi >= 0 ? 'text-emerald-300' : 'text-rose-300'
                            }`}
                          >
                            {row.roi >= 0 ? `+${row.roi}%` : `${row.roi}%`}
                          </div>
                          <div className="text-[10px]">
                            {isMonkey ? (
                              <span className="text-amber-300">基准线</span>
                            ) : row.beat_monkey ? (
                              <span className="text-emerald-400">+{row.vs_monkey_roi}% vs猴</span>
                            ) : (
                              <span className="text-slate-500">{row.vs_monkey_roi}% vs猴</span>
                            )}
                          </div>
                        </div>
                      </button>
                    )
                  })}
                </div>
              )}
            </div>

            {/* RIGHT (7 cols): Independent Scroll Detail Cockpit (desktop) / Natural Flow (mobile) */}
            <div
              ref={detailPanelRef}
              className="hud-card-highlight flex scroll-mt-20 flex-col rounded-2xl lg:col-span-7 lg:h-full lg:min-h-0 lg:overflow-hidden"
            >
              {selectedRow ? (
                <>
                  <div className="shrink-0 border-b border-slate-800/90 bg-slate-950/50 px-4 py-3.5 sm:px-5">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-base font-bold text-white">{selectedRow.name}</h3>
                          <span
                            className={`rounded border px-2 py-0.5 text-[10px] font-semibold ${
                              (CATEGORY_META[selectedRow.category] ?? CATEGORY_META.stat).cls
                            }`}
                          >
                            {(CATEGORY_META[selectedRow.category] ?? CATEGORY_META.stat).label}
                          </span>
                          <span className="font-mono text-xs text-slate-400">
                            第 {selectedRow.start_issue} ~ {selectedRow.end_issue} 期
                          </span>
                        </div>
                        <p className="mt-1 text-xs text-slate-400">{selectedRow.tagline}</p>
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            leaderboardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
                          }
                          className="inline-flex items-center gap-1 rounded-xl border border-slate-700 bg-slate-900/90 px-2.5 py-1.5 text-xs text-slate-300 transition hover:border-cyan-500/40 hover:text-white lg:hidden"
                        >
                          <ArrowUp className="h-3.5 w-3.5" />
                          切换算法
                        </button>
                        <button
                          onClick={() => onUseStrategyInBudget(selectedRow.strategy_id, selectedRow.name)}
                          className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-gradient-to-r from-emerald-500 to-cyan-600 px-3.5 py-1.5 text-xs font-semibold text-white shadow-md transition hover:brightness-110"
                        >
                          用此算法去推演配票
                          <ArrowRight className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    <div className="mt-3 flex w-fit max-w-full overflow-x-auto rounded-xl border border-slate-800 bg-slate-950/80 p-1 text-xs">
                      {[
                        { id: 'report' as DetailTab, label: '战报与曲线', icon: BarChart2 },
                        { id: 'audit' as DetailTab, label: '逐期复盘', icon: ListChecks },
                        { id: 'explain' as DetailTab, label: '原理与公式演练', icon: BookOpen },
                      ].map((dt) => {
                        const Icon = dt.icon
                        const active = detailTab === dt.id
                        return (
                          <button
                            key={dt.id}
                            onClick={() => setDetailTab(dt.id)}
                            className={`inline-flex shrink-0 items-center gap-1 rounded-lg px-3 py-1.5 font-semibold transition ${
                              active
                                ? 'bg-cyan-500/25 text-cyan-100 ring-1 ring-cyan-400/45'
                                : 'text-slate-400 hover:text-slate-200'
                            }`}
                          >
                            <Icon className="h-3.5 w-3.5" />
                            {dt.label}
                          </button>
                        )
                      })}
                    </div>
                  </div>

                  <div className="flex flex-col lg:min-h-0 lg:flex-1 lg:overflow-hidden">
                    {detailTab === 'report' && (
                      <div className="space-y-4 p-4 sm:p-5 lg:min-h-0 lg:flex-1 lg:overflow-y-auto lg:overscroll-contain">
                        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                          <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3">
                            <div className="text-[11px] text-slate-400">历史 ROI</div>
                            <div
                              className={`mt-1 font-mono text-lg font-bold ${
                                selectedRow.roi >= 0 ? 'text-emerald-300' : 'text-rose-300'
                              }`}
                            >
                              {selectedRow.roi >= 0 ? `+${selectedRow.roi}%` : `${selectedRow.roi}%`}
                            </div>
                            <div className="mt-0.5 font-mono text-[10px] text-slate-400">
                              {selectedRow.strategy_id === 'random_monkey'
                                ? '对照基准'
                                : `vs猴子 ${selectedRow.vs_monkey_roi >= 0 ? '+' : ''}${selectedRow.vs_monkey_roi}%`}
                            </div>
                          </div>

                          <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3">
                            <div className="text-[11px] text-slate-400">回报 / 投入</div>
                            <div className="mt-1 font-mono text-lg font-bold text-emerald-300">
                              ¥{selectedRow.total_prize.toLocaleString()}
                            </div>
                            <div className="mt-0.5 font-mono text-[10px] text-slate-400">
                              总投 ¥{selectedRow.total_cost.toLocaleString()}
                            </div>
                          </div>

                          <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3">
                            <div className="text-[11px] text-slate-400">有奖率 / 期数</div>
                            <div className="mt-1 font-mono text-lg font-bold text-cyan-300">
                              {selectedRow.win_rate}%
                            </div>
                            <div className="mt-0.5 font-mono text-[10px] text-slate-400">
                              {selectedRow.win_periods} / {selectedRow.tested_periods} 期有奖
                            </div>
                          </div>

                          <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3">
                            <div className="text-[11px] text-slate-400">均命中 / 连黑</div>
                            <div className="mt-1 font-mono text-lg font-bold text-amber-200">
                              {selectedRow.avg_front_hits}+{selectedRow.avg_back_hits}
                            </div>
                            <div className="mt-0.5 font-mono text-[10px] text-slate-400">
                              最大连黑 {selectedRow.max_losing_streak} 期
                            </div>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-slate-800/80 bg-slate-950/50 px-3.5 py-2.5 text-xs">
                          <span className="text-slate-400">各奖级累计命中：</span>
                          {Object.keys(selectedRow.prize_breakdown).length > 0 ? (
                            Object.entries(selectedRow.prize_breakdown).map(([name, cnt]) => (
                              <span
                                key={name}
                                className="rounded-md border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 font-mono text-[11px] font-semibold text-amber-200"
                              >
                                {name} × {cnt}注
                              </span>
                            ))
                          ) : (
                            <span className="text-slate-500">当前区间无中奖记录</span>
                          )}
                        </div>

                        <div className="rounded-xl border border-slate-800 bg-slate-950/50 p-4">
                          <div className="mb-2 flex items-center justify-between text-xs">
                            <span className="font-semibold text-slate-200">
                              累计回报曲线（vs 随机猴子对照线）
                            </span>
                            <span className="text-[11px] text-slate-500">
                              单期预算 ¥{selectedRow.budget} · {PLAY_MODE_LABELS[selectedRow.play_mode] || selectedRow.play_mode}
                            </span>
                          </div>
                          <CompareEquitySvg
                            primary={selectedRow.equity_curve}
                            primaryLabel={selectedRow.name}
                            monkey={lbData?.monkey_baseline.equity_curve ?? []}
                          />
                        </div>

                        {explainData && (
                          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-cyan-500/25 bg-cyan-950/20 px-4 py-3 text-xs">
                            <p className="min-w-0 flex-1 line-clamp-2 text-slate-300">
                              <strong className="text-cyan-200">大白话速览：</strong>
                              {explainData.plain_english}
                            </p>
                            <button
                              onClick={() => setDetailTab('explain')}
                              className="shrink-0 rounded-lg border border-cyan-400/40 bg-cyan-500/15 px-3 py-1.5 font-semibold text-cyan-100 hover:bg-cyan-500/25"
                            >
                              看公式与演练 →
                            </button>
                          </div>
                        )}
                      </div>
                    )}

                    {detailTab === 'audit' && (
                      <div className="flex flex-col px-4 pb-4 pt-3.5 sm:px-5 lg:min-h-0 lg:flex-1">
                        <div className="mb-2.5 flex shrink-0 items-center justify-between text-xs text-slate-400">
                          <span>
                            展示最近 {runDetail?.details.length ?? 0} 期逐期推荐与开奖对照（高亮球为命中）
                          </span>
                          {detailLoading && <span className="text-cyan-300">加载中...</span>}
                        </div>
                        <div className="overflow-x-auto rounded-xl border border-slate-800 lg:min-h-0 lg:flex-1 lg:overflow-auto lg:overscroll-contain">
                          <table className="w-full min-w-[640px] text-left text-xs">
                            <thead className="sticky top-0 z-20 bg-[#081022] text-slate-400">
                              <tr className="border-b border-slate-800">
                                <th className="px-3 py-2.5">期号</th>
                                <th className="px-3 py-2.5">生成票面</th>
                                <th className="px-3 py-2.5">开奖号</th>
                                <th className="px-3 py-2.5">花销</th>
                                <th className="px-3 py-2.5">命中</th>
                                <th className="px-3 py-2.5 text-right">奖金</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-800/60">
                              {(runDetail?.details ?? []).map((d, idx) => (
                                <tr
                                  key={d.draw_number}
                                  className={`${
                                    d.prize_amount > 0 ? 'bg-emerald-500/5' : 'hover:bg-slate-800/30'
                                  } ${!mobileAuditExpanded && idx >= 25 ? 'hidden lg:table-row' : ''}`}
                                >
                                  <td className="px-3 py-2 font-mono font-semibold text-white">
                                    {d.draw_number}
                                  </td>
                                  <td className="px-3 py-2">
                                    <TicketDisplay
                                      ticket={d.ticket}
                                      mode={mode}
                                      actualFront={d.actual_front}
                                      actualBack={d.actual_back}
                                    />
                                  </td>
                                  <td className="px-3 py-2 font-mono text-[11px] text-slate-400">
                                    {d.actual_front.map((n) => String(n).padStart(2, '0')).join(' ')} +{' '}
                                    {d.actual_back.map((n) => String(n).padStart(2, '0')).join(' ')}
                                  </td>
                                  <td className="px-3 py-2 font-mono text-slate-300">¥{d.cost}</td>
                                  <td className="px-3 py-2 font-mono text-cyan-300">
                                    {d.best_front_hits}+{d.best_back_hits}
                                  </td>
                                  <td className="px-3 py-2 text-right font-mono font-semibold">
                                    {d.prize_amount > 0 ? (
                                      <span className="text-emerald-300">
                                        {d.prize_name} ¥{d.prize_amount.toLocaleString()}
                                      </span>
                                    ) : (
                                      <span className="text-slate-600">-</span>
                                    )}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                        {(runDetail?.details.length ?? 0) > 25 && (
                          <button
                            type="button"
                            onClick={() => setMobileAuditExpanded((v) => !v)}
                            className="mt-2.5 w-full rounded-xl border border-slate-700/80 bg-slate-900/80 py-2 text-xs font-medium text-cyan-200 transition hover:border-cyan-500/40 lg:hidden"
                          >
                            {mobileAuditExpanded
                              ? '收起至最近 25 期'
                              : `展开全部 ${runDetail?.details.length} 期逐期复盘`}
                          </button>
                        )}
                      </div>
                    )}

                    {detailTab === 'explain' && (
                      <div className="space-y-4 p-4 sm:p-5 lg:min-h-0 lg:flex-1 lg:overflow-y-auto lg:overscroll-contain">
                        {explainLoading || !explainData ? (
                          <div className="py-12 text-center text-xs text-slate-400">
                            正在拿本地真实开奖数据生成公式演练...
                          </div>
                        ) : (
                          <>
                            <div className="rounded-xl border border-cyan-500/30 bg-cyan-950/20 p-4">
                              <div className="text-xs font-bold text-cyan-200">大白话讲透逻辑</div>
                              <p className="mt-1.5 text-xs leading-relaxed text-slate-200">
                                {explainData.plain_english}
                              </p>
                            </div>

                            <div className="space-y-2">
                              <div className="text-xs font-bold text-slate-300">核心数学公式</div>
                              {explainData.formulas.map((f) => (
                                <div
                                  key={f.label}
                                  className="rounded-xl border border-slate-800 bg-slate-950/80 px-3.5 py-2.5"
                                >
                                  <div className="text-[11px] font-medium text-amber-300">{f.label}</div>
                                  <code className="mt-1 block break-all font-mono text-xs text-cyan-100">
                                    {f.expr}
                                  </code>
                                </div>
                              ))}
                            </div>

                            <div className="space-y-1.5">
                              <div className="text-xs font-bold text-slate-300">计算步骤拆解</div>
                              <ol className="space-y-1.5 text-xs text-slate-300">
                                {explainData.steps.map((st, idx) => (
                                  <li
                                    key={idx}
                                    className="flex items-start gap-2 rounded-lg border border-slate-800/70 bg-slate-950/45 px-3 py-2"
                                  >
                                    <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-cyan-500/20 font-mono text-[10px] font-bold text-cyan-200">
                                      {idx + 1}
                                    </span>
                                    <span>{st}</span>
                                  </li>
                                ))}
                              </ol>
                            </div>

                            <div className="rounded-xl border border-violet-500/35 bg-violet-950/20 p-4">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="text-xs font-bold text-violet-200">
                                  ⚡ 真实库数据现场演练：{explainData.live_example.title}
                                </span>
                                <LotteryBall
                                  num={explainData.live_example.sample_ball}
                                  zone="front"
                                  mode={mode}
                                  size="sm"
                                />
                              </div>
                              <div className="mt-2.5 space-y-1.5 font-mono text-[11px] leading-relaxed text-slate-200">
                                {explainData.live_example.lines
                                  .filter(Boolean)
                                  .map((line, i) => (
                                    <div key={i} className="rounded-lg bg-slate-950/60 px-3 py-1.5">
                                      {line}
                                    </div>
                                  ))}
                              </div>
                            </div>

                            <div className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-2">
                              <div className="rounded-xl border border-emerald-500/25 bg-emerald-950/15 p-3">
                                <div className="font-semibold text-emerald-300">特点与优势</div>
                                <p className="mt-1 leading-relaxed text-slate-300">{explainData.pros}</p>
                              </div>
                              <div className="rounded-xl border border-rose-500/25 bg-rose-950/15 p-3">
                                <div className="font-semibold text-rose-300">局限与理性提醒</div>
                                <p className="mt-1 leading-relaxed text-slate-300">
                                  {explainData.limitations}
                                </p>
                              </div>
                            </div>
                          </>
                        )}
                      </div>
                    )}
                  </div>
                </>
              ) : (
                <div className="py-24 text-center text-xs text-slate-400">
                  点击左侧任意算法，即可在此零滚动查看回测战报、资金曲线、逐期复盘与公式演练
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ═══════════════════ SUB-TAB 2: SQLITE PERSISTED CACHE ARCHIVE ═══════════════════ */}
      {subTab === 'cache' && (
        <div className="hud-card flex flex-col rounded-2xl lg:min-h-0 lg:flex-1 lg:overflow-hidden">
          <div className="flex shrink-0 items-center justify-between border-b border-slate-800 px-5 py-3.5 text-xs">
            <div>
              <h3 className="text-sm font-semibold text-white">本地 SQLite 已落库回测档案</h3>
              <p className="mt-0.5 text-[11px] text-slate-400">
                所有不同预算与玩法的回测结果自动持久落库，点击即可毫秒级切回复盘
              </p>
            </div>
            <span className="font-mono text-cyan-300">共 {cacheList.length} 条</span>
          </div>

          <div className="overflow-x-auto lg:min-h-0 lg:flex-1 lg:overflow-auto lg:overscroll-contain">
            <table className="w-full min-w-[760px] text-left text-xs">
              <thead className="sticky top-0 z-20 bg-[#081022] text-slate-400">
                <tr className="border-b border-slate-800">
                  <th className="px-4 py-2.5">策略</th>
                  <th className="px-4 py-2.5">窗口 / 截止期</th>
                  <th className="px-4 py-2.5">预算 / 玩法</th>
                  <th className="px-4 py-2.5">投入 / 回报</th>
                  <th className="px-4 py-2.5">ROI / 有奖率</th>
                  <th className="px-4 py-2.5">落库时间</th>
                  <th className="px-4 py-2.5 text-right">操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {cacheLoading && (
                  <tr>
                    <td colSpan={7} className="py-10 text-center text-slate-400">
                      读取本地缓存记录...
                    </td>
                  </tr>
                )}
                {!cacheLoading &&
                  cacheList.map((c) => (
                    <tr key={c.id} className="hover:bg-slate-800/35">
                      <td className="px-4 py-2.5 font-semibold text-white">{c.strategy_name}</td>
                      <td className="px-4 py-2.5 font-mono text-slate-300">
                        近{c.window_size}期 (至 {c.end_issue})
                      </td>
                      <td className="px-4 py-2.5 font-mono text-amber-200">
                        ¥{c.budget} · {PLAY_MODE_LABELS[c.play_mode] || c.play_mode}
                        {c.is_append ? ' (追加)' : ''}
                      </td>
                      <td className="px-4 py-2.5 font-mono text-slate-300">
                        ¥{c.total_cost.toLocaleString()} /{' '}
                        <span className="text-emerald-300">¥{c.total_prize.toLocaleString()}</span>
                      </td>
                      <td className="px-4 py-2.5 font-mono">
                        <span className={c.roi >= 0 ? 'font-bold text-emerald-300' : 'text-rose-300'}>
                          {c.roi}%
                        </span>{' '}
                        <span className="text-slate-500">({c.win_rate}%)</span>
                      </td>
                      <td className="px-4 py-2.5 font-mono text-[11px] text-slate-500">
                        {c.created_at?.replace('T', ' ') ?? '--'}
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            onClick={() => {
                              setBudget(c.budget)
                              setWindowSize(c.window_size)
                              setDetailTab('report')
                              setSubTab('leaderboard')
                            }}
                            className="rounded-lg border border-cyan-500/35 bg-cyan-500/10 px-2.5 py-1 text-[11px] text-cyan-200 hover:bg-cyan-500/25"
                          >
                            复盘
                          </button>
                          <button
                            onClick={() => handleDeleteCache(c.id)}
                            title="删除该条缓存"
                            className="rounded-lg border border-slate-700 bg-slate-900 p-1 text-slate-400 hover:border-rose-500/40 hover:text-rose-300"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                {!cacheLoading && cacheList.length === 0 && (
                  <tr>
                    <td colSpan={7} className="py-10 text-center text-slate-500">
                      尚无落库缓存记录，请先在「全算法回测擂台」运行一次回测
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  )
}
