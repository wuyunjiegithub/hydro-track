import { useCallback, useEffect, useState } from 'react'
import {
  AlertTriangle,
  Award,
  BookmarkPlus,
  CheckCircle2,
  ChevronDown,
  Coins,
  Compass,
  Crown,
  Dices,
  Flame,
  Info,
  Lock,
  NotebookPen,
  RefreshCw,
  RotateCcw,
  SearchCheck,
  ShieldAlert,
  Sliders,
  Sparkles,
  Trash2,
  Trophy,
  Wallet,
} from 'lucide-react'
import {
  createVirtualTicket,
  deleteVirtualTicket,
  evaluateBudget,
  evaluateCustomTicket,
  fetchArenaStrategies,
  fetchVirtualLedger,
  predictNextDraw,
  settleVirtualTickets,
} from '../api'
import { FortunePanel } from '../components/FortunePanel'
import { LotteryBall } from '../components/LotteryBall'
import type {
  BudgetEvaluateResponse,
  BudgetPlanItem,
  BudgetPlanTicket,
  CustomEvaluateResponse,
  LotteryType,
  RiskLevel,
  ScoredPoolBall,
  StrategyMeta,
  VirtualLedgerResponse,
} from '../types'
import { usePersistedState } from '../utils/usePersistedState'

interface Props {
  mode: LotteryType
  defaultBudget: number
  enablePrivatePlugins: boolean
  refreshToken: number
  handoffStrategy?: { id: string; ts: number } | null
  onToast: (msg: string) => void
}

type BudgetTab = 'evaluator' | 'custom' | 'fortune' | 'ledger'

const STRATEGY_PRESETS = [
  { id: 'fusion', label: '全能融合 (统计+五行+八卦)', ids: ['markov', 'quant4', 'wuxing', 'bagua'] },
  { id: 'stat', label: '纯统计量化 (马尔可夫+贝叶斯+量化)', ids: ['markov', 'bayesian', 'quant4'] },
  { id: 'math', label: '热门数理 (拉马努金+斐波那契)', ids: ['ramanujan', 'fibonacci'] },
  { id: 'mystic', label: '东方玄学 (阴阳五行+周易八卦)', ids: ['wuxing', 'bagua'] },
  { id: 'all_mystic', label: '东西方玄学 (五行+八卦+星座+塔罗)', ids: ['wuxing', 'bagua', 'zodiac', 'tarot'] },
]

function formatBallTooltip(
  num: number,
  poolMap?: Map<number, ScoredPoolBall>,
): string | undefined {
  const info = poolMap?.get(num)
  if (!info) return undefined
  const reasonText = info.reasons.length > 0 ? ` · ${info.reasons.join(' | ')}` : ''
  return `${String(num).padStart(2, '0')}号 · 评分榜 #${info.rank} (${info.score}分)${reasonText}`
}

function PlanBallsPreview({
  ticket,
  mode,
  frontPoolMap,
  backPoolMap,
}: {
  ticket: BudgetPlanTicket
  mode: LotteryType
  frontPoolMap?: Map<number, ScoredPoolBall>
  backPoolMap?: Map<number, ScoredPoolBall>
}) {
  if (ticket.scheme_type === 'single' && ticket.tickets) {
    return (
      <div className="space-y-1.5">
        {ticket.tickets.slice(0, 4).map((t, i) => (
          <div key={i} className="flex flex-wrap items-center gap-1">
            <span className="w-6 font-mono text-[10px] text-slate-500">#{i + 1}</span>
            {t.front.map((n) => (
              <LotteryBall
                key={`sf-${i}-${n}`}
                num={n}
                zone="front"
                mode={mode}
                size="xs"
                title={formatBallTooltip(n, frontPoolMap)}
              />
            ))}
            <span className="mx-0.5 text-slate-600">+</span>
            {t.back.map((n) => (
              <LotteryBall
                key={`sb-${i}-${n}`}
                num={n}
                zone="back"
                mode={mode}
                size="xs"
                title={formatBallTooltip(n, backPoolMap)}
              />
            ))}
          </div>
        ))}
        {ticket.tickets.length > 4 && (
          <div className="text-[11px] text-slate-400">
            ……共 {ticket.tickets.length} 注精选去重单式
          </div>
        )}
      </div>
    )
  }

  if (ticket.scheme_type === 'dantuo' && ticket.front_dan && ticket.front_tuo) {
    return (
      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="rounded bg-violet-500/20 px-1.5 py-0.5 text-[10px] font-bold text-violet-200">
            胆码
          </span>
          {ticket.front_dan.map((n) => (
            <LotteryBall
              key={`dt-d-${n}`}
              num={n}
              zone="front"
              mode={mode}
              size="sm"
              badge="胆"
              title={formatBallTooltip(n, frontPoolMap)}
            />
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="rounded bg-cyan-500/20 px-1.5 py-0.5 text-[10px] font-bold text-cyan-200">
            拖码
          </span>
          {ticket.front_tuo.map((n) => (
            <LotteryBall
              key={`dt-t-${n}`}
              num={n}
              zone="front"
              mode={mode}
              size="xs"
              title={formatBallTooltip(n, frontPoolMap)}
            />
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-bold text-amber-200">
            后区
          </span>
          {(ticket.back_tuo ?? []).map((n) => (
            <LotteryBall
              key={`dt-b-${n}`}
              num={n}
              zone="back"
              mode={mode}
              size="xs"
              title={formatBallTooltip(n, backPoolMap)}
            />
          ))}
        </div>
      </div>
    )
  }

  if (ticket.scheme_type === 'hybrid') {
    return (
      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-1">
          <span className="rounded bg-cyan-500/20 px-1.5 py-0.5 text-[10px] font-bold text-cyan-200">
            主复式
          </span>
          {(ticket.front ?? []).map((n) => (
            <LotteryBall
              key={`hf-${n}`}
              num={n}
              zone="front"
              mode={mode}
              size="xs"
              title={formatBallTooltip(n, frontPoolMap)}
            />
          ))}
          <span className="mx-0.5 text-slate-600">+</span>
          {(ticket.back ?? []).map((n) => (
            <LotteryBall
              key={`hb-${n}`}
              num={n}
              zone="back"
              mode={mode}
              size="xs"
              title={formatBallTooltip(n, backPoolMap)}
            />
          ))}
        </div>
        {(ticket.extra_tickets ?? []).length > 0 && (
          <div className="space-y-1 border-t border-slate-800/80 pt-1.5">
            <div className="text-[10px] text-amber-300">
              + 精准补单 ({ticket.extra_tickets!.length} 注凑满预算)：
            </div>
            {ticket.extra_tickets!.slice(0, 2).map((t, idx) => (
              <div key={idx} className="flex flex-wrap items-center gap-1">
                {t.front.map((n) => (
                  <LotteryBall
                    key={`hef-${idx}-${n}`}
                    num={n}
                    zone="front"
                    mode={mode}
                    size="xs"
                    title={formatBallTooltip(n, frontPoolMap)}
                  />
                ))}
                <span className="text-slate-600">+</span>
                {t.back.map((n) => (
                  <LotteryBall
                    key={`heb-${idx}-${n}`}
                    num={n}
                    zone="back"
                    mode={mode}
                    size="xs"
                    title={formatBallTooltip(n, backPoolMap)}
                  />
                ))}
              </div>
            ))}
            {ticket.extra_tickets!.length > 2 && (
              <div className="text-[10px] text-slate-500">
                等共 {ticket.extra_tickets!.length} 注补单
              </div>
            )}
          </div>
        )}
      </div>
    )
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="rounded bg-cyan-500/20 px-1.5 py-0.5 text-[10px] font-bold text-cyan-200">
          前区
        </span>
        {(ticket.front ?? []).map((n) => (
          <LotteryBall
            key={`cf-${n}`}
            num={n}
            zone="front"
            mode={mode}
            size="xs"
            title={formatBallTooltip(n, frontPoolMap)}
          />
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-bold text-amber-200">
          后区
        </span>
        {(ticket.back ?? []).map((n) => (
          <LotteryBall
            key={`cb-${n}`}
            num={n}
            zone="back"
            mode={mode}
            size="xs"
            title={formatBallTooltip(n, backPoolMap)}
          />
        ))}
      </div>
    </div>
  )
}

export function BudgetView({
  mode,
  defaultBudget,
  enablePrivatePlugins,
  refreshToken,
  handoffStrategy,
  onToast,
}: Props) {
  const [subTab, setSubTab] = usePersistedState<BudgetTab>('lottolab.budget.subTab', 'evaluator')
  const [allStrategies, setAllStrategies] = useState<StrategyMeta[]>([])

  // Smart Budget Evaluator state (persisted across refresh!)
  const [budget, setBudget] = usePersistedState<number>(
    'lottolab.budget.amount',
    Math.max(2, Math.min(500, defaultBudget || 20)),
  )
  const [riskLevel, setRiskLevel] = usePersistedState<RiskLevel>(
    'lottolab.budget.riskLevel',
    'balanced',
  )
  const [isAppend, setIsAppend] = useState<boolean>(false)
  const [selectedStrategyIds, setSelectedStrategyIds] = usePersistedState<string[]>(
    'lottolab.budget.strategyIds',
    ['markov', 'quant4', 'wuxing', 'bagua'],
  )
  const [multiSelectMode, setMultiSelectMode] = usePersistedState<boolean>(
    'lottolab.budget.multiSelect',
    true,
  )
  const [pickAction, setPickAction] = useState<'lock' | 'kill'>('lock')
  const [lockFront, setLockFront] = useState<number[]>([])
  const [killFront, setKillFront] = useState<number[]>([])
  const [evalData, setEvalData] = useState<BudgetEvaluateResponse | null>(null)
  const [evalLoading, setEvalLoading] = useState<boolean>(false)

  // Custom Ticket Builder Sandbox state
  const [customPlayMode, setCustomPlayMode] = useState<'compound' | 'dantuo'>('compound')
  const [customPickRole, setCustomPickRole] = useState<'tuo' | 'dan'>('tuo')
  const [customFrontDan, setCustomFrontDan] = useState<number[]>([])
  const [customFrontTuo, setCustomFrontTuo] = useState<number[]>([])
  const [customBackDan, setCustomBackDan] = useState<number[]>([])
  const [customBackTuo, setCustomBackTuo] = useState<number[]>([])
  const [customAppend, setCustomAppend] = useState<boolean>(false)
  const [customBudgetLimit, setCustomBudgetLimit] = useState<number>(
    Math.max(2, Math.min(500, defaultBudget || 20)),
  )
  const [customEval, setCustomEval] = useState<CustomEvaluateResponse | null>(null)
  const [customScanning, setCustomScanning] = useState<boolean>(false)
  const [customNote, setCustomNote] = useState<string>('')

  // Virtual Ledger state
  const [ledger, setLedger] = useState<VirtualLedgerResponse | null>(null)
  const [ledgerLoading, setLedgerLoading] = useState<boolean>(false)
  const [savingPlanId, setSavingPlanId] = useState<string | null>(null)

  const frontRange = mode === 'ssq' ? 33 : 35
  const frontPick = mode === 'ssq' ? 6 : 5
  const backRange = mode === 'ssq' ? 16 : 12
  const backPick = mode === 'ssq' ? 1 : 2

  useEffect(() => {
    if (mode === 'ssq') {
      setIsAppend(false)
      setCustomAppend(false)
    }
    setLockFront([])
    setKillFront([])
    setCustomFrontDan([])
    setCustomFrontTuo([])
    setCustomBackDan([])
    setCustomBackTuo([])
    setCustomEval(null)
  }, [mode])

  // Receive strategy handoff when user clicks "用此算法去推演配票" in ArenaView
  useEffect(() => {
    if (!handoffStrategy) return
    setSubTab('evaluator')
    setMultiSelectMode(false)
    setSelectedStrategyIds([handoffStrategy.id])
  }, [handoffStrategy, setSubTab, setMultiSelectMode, setSelectedStrategyIds])

  useEffect(() => {
    fetchArenaStrategies(enablePrivatePlugins)
      .then((res) => setAllStrategies(res.strategies))
      .catch(() => setAllStrategies([]))
  }, [enablePrivatePlugins])

  useEffect(() => {
    if (!enablePrivatePlugins && allStrategies.length > 0) {
      const publicIds = new Set(allStrategies.map((s) => s.id))
      if (selectedStrategyIds.some((id) => !publicIds.has(id))) {
        setSelectedStrategyIds(['markov', 'quant4', 'wuxing', 'bagua'])
      }
    }
  }, [enablePrivatePlugins, allStrategies, selectedStrategyIds, setSelectedStrategyIds])

  // Load Smart Budget Evaluation
  const runBudgetEval = useCallback(async () => {
    setEvalLoading(true)
    try {
      const res = await evaluateBudget({
        lottery_type: mode,
        budget,
        strategy_ids: selectedStrategyIds,
        risk_level: riskLevel,
        is_append: isAppend,
        with_backtest: true,
        backtest_window: 100,
        include_private: enablePrivatePlugins,
        lock_front: lockFront,
        kill_front: killFront,
      })
      setEvalData(res)
    } finally {
      setEvalLoading(false)
    }
  }, [mode, budget, selectedStrategyIds, riskLevel, isAppend, enablePrivatePlugins, lockFront, killFront])

  useEffect(() => {
    if (subTab === 'evaluator') {
      runBudgetEval()
    }
  }, [subTab, runBudgetEval, refreshToken])

  // Real-time Custom Ticket Builder Evaluation (fast without history scan)
  useEffect(() => {
    if (subTab !== 'custom') return
    if (
      customFrontDan.length === 0 &&
      customFrontTuo.length === 0 &&
      customBackDan.length === 0 &&
      customBackTuo.length === 0
    ) {
      setCustomEval(null)
      return
    }
    let cancelled = false
    evaluateCustomTicket({
      lottery_type: mode,
      play_mode: customPlayMode,
      front_dan: customFrontDan,
      front_tuo: customFrontTuo,
      back_dan: customBackDan,
      back_tuo: customBackTuo,
      is_append: customAppend,
      budget_limit: customBudgetLimit,
      run_history_scan: false,
    }).then((res) => {
      if (!cancelled) setCustomEval(res)
    })
    return () => {
      cancelled = true
    }
  }, [
    subTab,
    mode,
    customPlayMode,
    customFrontDan,
    customFrontTuo,
    customBackDan,
    customBackTuo,
    customAppend,
    customBudgetLimit,
  ])

  const loadLedger = useCallback(() => {
    setLedgerLoading(true)
    fetchVirtualLedger()
      .then(setLedger)
      .finally(() => setLedgerLoading(false))
  }, [])

  useEffect(() => {
    if (subTab === 'ledger') {
      loadLedger()
    }
  }, [subTab, loadLedger, refreshToken])

  // Save a Smart Budget Plan to Virtual Ledger
  const handleFollowPlan = async (plan: BudgetPlanItem) => {
    if (!evalData) return
    setSavingPlanId(plan.id)
    try {
      await createVirtualTicket({
        lottery_type: mode,
        target_issue: evalData.target_issue,
        source_tag: 'budget_eval',
        play_mode: plan.play_mode,
        is_append: plan.is_append,
        ticket: plan.ticket,
        bets: plan.bets,
        cost: plan.cost,
        note: `${plan.title}（预算¥${evalData.budget}）`,
      })
      onToast(`已模拟跟单「${plan.title}」→ 第 ${evalData.target_issue} 期，等待 21:30 开奖自动派奖！`)
    } finally {
      setSavingPlanId(null)
    }
  }

  // Custom Ball Matrix click handler
  const handleCustomBallClick = (num: number, zone: 'front' | 'back') => {
    if (zone === 'front') {
      if (customPlayMode === 'dantuo' && customPickRole === 'dan') {
        setCustomFrontTuo((prev) => prev.filter((x) => x !== num))
        setCustomFrontDan((prev) =>
          prev.includes(num)
            ? prev.filter((x) => x !== num)
            : prev.length < frontPick - 1
              ? [...prev, num].sort((a, b) => a - b)
              : prev,
        )
      } else {
        setCustomFrontDan((prev) => prev.filter((x) => x !== num))
        setCustomFrontTuo((prev) =>
          prev.includes(num)
            ? prev.filter((x) => x !== num)
            : prev.length < 18
              ? [...prev, num].sort((a, b) => a - b)
              : prev,
        )
      }
    } else {
      if (customPlayMode === 'dantuo' && customPickRole === 'dan' && backPick >= 2) {
        setCustomBackTuo((prev) => prev.filter((x) => x !== num))
        setCustomBackDan((prev) =>
          prev.includes(num) ? prev.filter((x) => x !== num) : [num],
        )
      } else {
        setCustomBackDan((prev) => prev.filter((x) => x !== num))
        setCustomBackTuo((prev) =>
          prev.includes(num)
            ? prev.filter((x) => x !== num)
            : [...prev, num].sort((a, b) => a - b),
        )
      }
    }
  }

  const handleCustomRandom = () => {
    const fp = Array.from({ length: frontRange }, (_, i) => i + 1).sort(() => Math.random() - 0.5)
    const bp = Array.from({ length: backRange }, (_, i) => i + 1).sort(() => Math.random() - 0.5)
    if (customPlayMode === 'dantuo') {
      setCustomFrontDan(fp.slice(0, 2).sort((a, b) => a - b))
      setCustomFrontTuo(fp.slice(2, 2 + frontPick).sort((a, b) => a - b))
      setCustomBackDan([])
      setCustomBackTuo(bp.slice(0, backPick).sort((a, b) => a - b))
    } else {
      setCustomFrontDan([])
      setCustomFrontTuo(fp.slice(0, frontPick).sort((a, b) => a - b))
      setCustomBackDan([])
      setCustomBackTuo(bp.slice(0, backPick).sort((a, b) => a - b))
    }
  }

  const privateStrategyIds = new Set(
    allStrategies.filter((s) => s.category === 'personal').map((s) => s.id),
  )

  const handleCustomFillAI = async () => {
    const activeIds = selectedStrategyIds.some((id) => privateStrategyIds.has(id))
      ? ['markov', 'quant4', 'wuxing', 'bagua']
      : selectedStrategyIds
    const pred = await predictNextDraw({
      lottery_type: mode,
      strategy_ids: activeIds,
      budget: customBudgetLimit,
      play_mode: customPlayMode === 'dantuo' ? 'dantuo' : 'compound',
      is_append: customAppend,
    })
    const topF = pred.front_scores.map((x) => x.number)
    const topB = pred.back_scores.map((x) => x.number)
    if (customPlayMode === 'dantuo') {
      setCustomFrontDan(topF.slice(0, 2).sort((a, b) => a - b))
      setCustomFrontTuo(topF.slice(2, 2 + frontPick).sort((a, b) => a - b))
      setCustomBackDan([])
      setCustomBackTuo(topB.slice(0, backPick).sort((a, b) => a - b))
    } else {
      setCustomFrontDan([])
      setCustomFrontTuo(topF.slice(0, frontPick + 1).sort((a, b) => a - b))
      setCustomBackDan([])
      setCustomBackTuo(topB.slice(0, backPick).sort((a, b) => a - b))
    }
    onToast(`已套用当前选号内核的高分号码，可继续手动微调！`)
  }

  const handlePickStrategyChip = (sid: string) => {
    if (privateStrategyIds.has(sid)) {
      setMultiSelectMode(false)
      setSelectedStrategyIds([sid])
      return
    }
    if (!multiSelectMode) {
      setSelectedStrategyIds([sid])
    } else {
      setSelectedStrategyIds((prev) => {
        const clean = prev.filter((x) => !privateStrategyIds.has(x))
        if (clean.includes(sid)) {
          return clean.length > 1 ? clean.filter((x) => x !== sid) : clean
        }
        return [...clean, sid]
      })
    }
  }

  const handleEvalBallConstraint = (n: number) => {
    if (pickAction === 'lock') {
      setKillFront((prev) => prev.filter((x) => x !== n))
      setLockFront((prev) =>
        prev.includes(n)
          ? prev.filter((x) => x !== n)
          : prev.length < 4
            ? [...prev, n].sort((a, b) => a - b)
            : prev,
      )
    } else {
      setLockFront((prev) => prev.filter((x) => x !== n))
      setKillFront((prev) =>
        prev.includes(n) ? prev.filter((x) => x !== n) : [...prev, n].sort((a, b) => a - b),
      )
    }
  }

  const frontPoolMap = new Map<number, ScoredPoolBall>(
    (evalData?.number_pool.front ?? []).map((b) => [b.number, b]),
  )
  const backPoolMap = new Map<number, ScoredPoolBall>(
    (evalData?.number_pool.back ?? []).map((b) => [b.number, b]),
  )

  const handleCustomHistoryScan = async () => {
    if (!customEval?.valid) return
    setCustomScanning(true)
    try {
      const res = await evaluateCustomTicket({
        lottery_type: mode,
        play_mode: customPlayMode,
        front_dan: customFrontDan,
        front_tuo: customFrontTuo,
        back_dan: customBackDan,
        back_tuo: customBackTuo,
        is_append: customAppend,
        budget_limit: customBudgetLimit,
        run_history_scan: true,
      })
      setCustomEval(res)
    } finally {
      setCustomScanning(false)
    }
  }

  const handleSaveCustomToLedger = async () => {
    if (!customEval?.valid) return
    const targetIssue = evalData?.target_issue || 'NEXT'
    const ticket: BudgetPlanTicket =
      customPlayMode === 'dantuo'
        ? {
            scheme_type: 'dantuo',
            bets: customEval.bets,
            cost: customEval.cost,
            front_dan: customFrontDan,
            front_tuo: customFrontTuo,
            back_tuo: [...customBackDan, ...customBackTuo],
          }
        : {
            scheme_type: customEval.bets === 1 ? 'single' : 'compound',
            bets: customEval.bets,
            cost: customEval.cost,
            ...(customEval.bets === 1
              ? { tickets: [{ front: customFrontTuo, back: customBackTuo }] }
              : { front: customFrontTuo, back: customBackTuo }),
          }

    await createVirtualTicket({
      lottery_type: mode,
      target_issue: targetIssue,
      source_tag: 'custom_sandbox',
      play_mode: customPlayMode,
      is_append: customAppend,
      ticket,
      bets: customEval.bets,
      cost: customEval.cost,
      note: customNote.trim() || `自由配票 (${customEval.bets}注 ¥${customEval.cost})`,
    })
    setCustomNote('')
    onToast(`自由配票已存入虚拟账本（${customEval.bets}注 ¥${customEval.cost}），开奖后自动算奖！`)
  }

  const handleManualSettle = async () => {
    const res = await settleVirtualTickets()
    loadLedger()
    onToast(
      res.settled_count > 0
        ? `已自动结算 ${res.settled_count} 笔待开奖模拟单！`
        : '当前所有已开奖期次均已结算完毕',
    )
  }

  return (
    <div className="space-y-4">
      {/* Top Sub-Navigation */}
      <section className="hud-card rounded-2xl p-3.5 sm:px-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {[
              { id: 'evaluator' as BudgetTab, label: '2~500元 智能预算评估', icon: Coins },
              { id: 'custom' as BudgetTab, label: '自由配票沙盒', icon: Sliders },
              { id: 'fortune' as BudgetTab, label: '玄学趣味排盘', icon: Sparkles },
              { id: 'ledger' as BudgetTab, label: '虚拟投注账本', icon: NotebookPen },
            ].map((t) => {
              const Icon = t.icon
              const active = subTab === t.id
              return (
                <button
                  key={t.id}
                  onClick={() => setSubTab(t.id)}
                  className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
                    active
                      ? 'bg-emerald-500/20 text-emerald-100 ring-1 ring-emerald-400/50'
                      : 'bg-slate-900/60 text-slate-400 hover:bg-slate-800/80 hover:text-slate-200'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {t.label}
                </button>
              )
            })}
          </div>

          {evalData && (
            <span className="font-mono text-xs text-slate-400">
              目标下期：<strong className="text-cyan-300">第 {evalData.target_issue} 期</strong> (
              {evalData.target_draw_date})
            </span>
          )}
        </div>
      </section>

      {/* ═══════════════════ SUB-TAB 1: SMART BUDGET EVALUATOR (2~500 RMB) ═══════════════════ */}
      {subTab === 'evaluator' && (
        <div className="space-y-4">
          {/* Control Strip */}
          <div className="hud-card space-y-3 rounded-2xl p-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              {/* Budget input + presets */}
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="font-semibold text-white">投入预算（2~500元）：</span>
                <div className="flex items-center rounded-xl border border-amber-500/40 bg-slate-950 px-2.5 py-1">
                  <span className="mr-1 font-mono text-amber-400">¥</span>
                  <input
                    type="number"
                    min={2}
                    max={500}
                    step={1}
                    value={budget}
                    onChange={(e) => setBudget(Math.min(500, Math.max(2, Number(e.target.value) || 2)))}
                    className="w-16 bg-transparent font-mono text-sm font-bold text-amber-200 outline-none"
                  />
                </div>
                {[2, 3, 6, 10, 20, 50, 100, 200, 500]
                  .filter((v) => v !== 3 || mode === 'dlt')
                  .map((v) => (
                    <button
                      key={v}
                      onClick={() => setBudget(v)}
                      className={`rounded-lg px-2.5 py-1 font-mono text-xs transition ${
                        budget === v
                          ? 'bg-amber-500/25 text-amber-200 ring-1 ring-amber-400/50 font-semibold'
                          : 'border border-slate-800 bg-slate-950/60 text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      ¥{v}
                    </button>
                  ))}
              </div>

              {/* Risk level & strategy source */}
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <div className="flex rounded-lg border border-slate-800 bg-slate-950/70 p-0.5">
                  {[
                    { id: 'conservative' as RiskLevel, label: '保守回血' },
                    { id: 'balanced' as RiskLevel, label: '均衡推荐' },
                    { id: 'aggressive' as RiskLevel, label: '激进博大奖' },
                  ].map((r) => (
                    <button
                      key={r.id}
                      onClick={() => setRiskLevel(r.id)}
                      className={`rounded-md px-2.5 py-1 transition ${
                        riskLevel === r.id
                          ? 'bg-emerald-500/25 text-emerald-200 font-semibold'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {r.label}
                    </button>
                  ))}
                </div>

                {mode === 'dlt' && (
                  <label className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5 text-amber-200">
                    <input
                      type="checkbox"
                      checked={isAppend}
                      onChange={(e) => setIsAppend(e.target.checked)}
                      className="accent-amber-400"
                    />
                    追加 (3元/注)
                  </label>
                )}
              </div>
            </div>

            {/* Algorithm Kernel Picker (Single / Multi-Fusion / Arena Champion / Private Plugin) */}
            <div className="space-y-2.5 border-t border-slate-800/80 pt-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="font-semibold text-cyan-200">出号算法内核：</span>
                  {STRATEGY_PRESETS.map((p) => {
                    const isSame =
                      selectedStrategyIds.length === p.ids.length &&
                      p.ids.every((id) => selectedStrategyIds.includes(id))
                    return (
                      <button
                        key={p.id}
                        onClick={() => {
                          setMultiSelectMode(true)
                          setSelectedStrategyIds(p.ids)
                        }}
                        className={`rounded-lg px-2.5 py-1 text-[11px] transition ${
                          isSame
                            ? 'bg-cyan-500/25 text-cyan-100 ring-1 ring-cyan-400/50 font-semibold'
                            : 'border border-slate-800 bg-slate-950/60 text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        {p.label.split(' ')[0]}
                      </button>
                    )
                  })}
                  {evalData?.champion_hint && (
                    <button
                      onClick={() => {
                        setMultiSelectMode(false)
                        setSelectedStrategyIds([evalData.champion_hint!.strategy_id])
                        onToast(`已切换为本地擂台冠军「${evalData.champion_hint!.name}」出号！`)
                      }}
                      className="inline-flex items-center gap-1 rounded-lg border border-amber-400/45 bg-amber-500/15 px-2.5 py-1 text-[11px] font-semibold text-amber-200 transition hover:bg-amber-500/25"
                    >
                      <Trophy className="h-3 w-3 text-amber-300" />
                      一键用擂台冠军：{evalData.champion_hint.name} ({evalData.champion_hint.roi}%)
                    </button>
                  )}
                </div>

                <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] text-slate-400">
                  <input
                    type="checkbox"
                    checked={multiSelectMode}
                    onChange={(e) => setMultiSelectMode(e.target.checked)}
                    className="accent-cyan-400"
                  />
                  多算法融合投票模式（取消则点谁单用谁）
                </label>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {allStrategies.map((s) => {
                  const active = selectedStrategyIds.includes(s.id)
                  const isPersonal = s.category === 'personal'
                  return (
                    <button
                      key={s.id}
                      onClick={() => handlePickStrategyChip(s.id)}
                      title={s.tagline}
                      className={`rounded-lg border px-2.5 py-1 text-[11px] transition ${
                        active
                          ? isPersonal
                            ? 'border-violet-400 bg-violet-500/25 font-semibold text-violet-100'
                            : 'border-cyan-400/60 bg-cyan-500/20 font-semibold text-cyan-100'
                          : isPersonal
                            ? 'border-violet-500/30 bg-violet-950/20 text-violet-300/80 hover:border-violet-400/60'
                            : 'border-slate-800 bg-slate-950/55 text-slate-400 hover:border-slate-600 hover:text-slate-200'
                      }`}
                    >
                      {s.name}
                    </button>
                  )
                })}
              </div>
            </div>
          </div>

          {/* On-Demand Compact Mystic Telemetry Strip (ONLY rendered if user selected a mystic algorithm!) */}
          {evalData?.number_pool.mystic_insights &&
            (selectedStrategyIds.includes('wuxing') ||
              selectedStrategyIds.includes('bagua') ||
              selectedStrategyIds.includes('zodiac') ||
              selectedStrategyIds.includes('tarot')) && (
              <div className="hud-card flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border-amber-500/25 px-4 py-2.5 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1 font-semibold text-amber-200">
                    <Sparkles className="h-3.5 w-3.5 text-amber-300" />
                    当前内核玄学排盘：
                  </span>
                  {selectedStrategyIds.includes('wuxing') &&
                    evalData.number_pool.mystic_insights.wuxing && (
                      <span className="inline-flex items-center gap-1 rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-1 text-[11px] text-amber-100">
                        <Flame className="h-3 w-3 text-amber-400" />
                        五行日柱 <strong>{evalData.number_pool.mystic_insights.wuxing.ganzhi_day}</strong>
                        （{evalData.number_pool.mystic_insights.wuxing.wuxing_day} · 旺
                        {evalData.number_pool.mystic_insights.wuxing.prosperous_wuxing.slice(0, 2).join('')}）
                      </span>
                    )}
                  {selectedStrategyIds.includes('bagua') &&
                    evalData.number_pool.mystic_insights.bagua && (
                      <span className="inline-flex items-center gap-1 rounded-lg border border-violet-500/30 bg-violet-500/10 px-2.5 py-1 text-[11px] text-violet-100">
                        <Compass className="h-3 w-3 text-violet-400" />
                        梅花易数 本卦<strong>「{evalData.number_pool.mystic_insights.bagua.main_hexagram}」</strong>→变
                        「{evalData.number_pool.mystic_insights.bagua.changed_hexagram}」
                      </span>
                    )}
                  {selectedStrategyIds.includes('zodiac') &&
                    evalData.number_pool.mystic_insights.zodiac && (
                      <span className="inline-flex items-center gap-1 rounded-lg border border-cyan-500/30 bg-cyan-500/10 px-2.5 py-1 text-[11px] text-cyan-100">
                        {evalData.number_pool.mystic_insights.zodiac.sun_sign.symbol}
                        {evalData.number_pool.mystic_insights.zodiac.sun_sign.name} ·{' '}
                        {evalData.number_pool.mystic_insights.zodiac.lunar.icon}
                        {evalData.number_pool.mystic_insights.zodiac.lunar.name}
                      </span>
                    )}
                  {selectedStrategyIds.includes('tarot') &&
                    evalData.number_pool.mystic_insights.tarot && (
                      <span className="inline-flex items-center gap-1 rounded-lg border border-fuchsia-500/30 bg-fuchsia-500/10 px-2.5 py-1 text-[11px] text-fuchsia-100">
                        塔罗{' '}
                        {evalData.number_pool.mystic_insights.tarot.spread
                          .map((c) => `${c.name}(${c.orientation[0]})`)
                          .join('·')}
                      </span>
                    )}
                </div>
                <button
                  onClick={() => setSubTab('fortune')}
                  className="shrink-0 rounded-lg border border-amber-400/35 bg-amber-500/10 px-2.5 py-1 text-[11px] font-semibold text-amber-200 transition hover:bg-amber-500/20"
                >
                  查看完整排盘与翻牌 →
                </button>
              </div>
            )}

          {/* Collapsible Manual Lock Dan / Kill Ball Override */}
          <details className="hud-card group rounded-2xl p-4">
            <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <Lock className="h-3.5 w-3.5 text-emerald-400" />
                <span className="font-semibold text-white">人工干预：点球锁胆 / 点球杀号（可选）</span>
                {lockFront.length > 0 && (
                  <span className="rounded bg-emerald-500/20 px-2 py-0.5 font-mono text-[11px] text-emerald-200">
                    已锁 {lockFront.map((n) => String(n).padStart(2, '0')).join(', ')}
                  </span>
                )}
                {killFront.length > 0 && (
                  <span className="rounded bg-rose-500/20 px-2 py-0.5 font-mono text-[11px] text-rose-200">
                    已杀 {killFront.map((n) => String(n).padStart(2, '0')).join(', ')}
                  </span>
                )}
              </div>
              <ChevronDown className="h-4 w-4 text-slate-400 transition group-open:rotate-180" />
            </summary>

            <div className="mt-3 space-y-2.5 border-t border-slate-800/80 pt-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => setPickAction('lock')}
                    className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 transition ${
                      pickAction === 'lock'
                        ? 'bg-emerald-500/25 font-semibold text-emerald-200 ring-1 ring-emerald-400/50'
                        : 'bg-slate-900 text-slate-400'
                    }`}
                  >
                    <Lock className="h-3 w-3" /> 点球锁胆 ({lockFront.length}/4)
                  </button>
                  <button
                    onClick={() => setPickAction('kill')}
                    className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 transition ${
                      pickAction === 'kill'
                        ? 'bg-rose-500/25 font-semibold text-rose-200 ring-1 ring-rose-400/50'
                        : 'bg-slate-900 text-slate-400'
                    }`}
                  >
                    <ShieldAlert className="h-3 w-3" /> 点球杀号 ({killFront.length})
                  </button>
                </div>
                {(lockFront.length > 0 || killFront.length > 0) && (
                  <button
                    onClick={() => {
                      setLockFront([])
                      setKillFront([])
                    }}
                    className="inline-flex items-center gap-1 text-slate-400 hover:text-white"
                  >
                    <RotateCcw className="h-3 w-3" /> 清空干预
                  </button>
                )}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {Array.from({ length: frontRange }, (_, i) => i + 1).map((n) => {
                  const isLock = lockFront.includes(n)
                  const isKill = killFront.includes(n)
                  return (
                    <LotteryBall
                      key={`eval-con-${n}`}
                      num={n}
                      zone="front"
                      mode={mode}
                      size="xs"
                      selected={isLock}
                      dimmed={isKill}
                      badge={isLock ? '锁' : isKill ? '杀' : undefined}
                      onClick={() => handleEvalBallConstraint(n)}
                    />
                  )
                })}
              </div>
            </div>
          </details>

          {/* Transparent Ball-Scoring & Reasoning Panel ("Why these numbers?") */}
          {evalData && evalData.number_pool.front.length > 0 && (
            <details open className="hud-card group rounded-2xl p-4">
              <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <Info className="h-4 w-4 text-cyan-400" />
                  <span className="font-bold text-white">
                    为什么出这些号？—— 当前内核「{evalData.selected_strategy_names.join(' + ')}」高分入围池
                  </span>
                  <span className="text-[11px] text-slate-400">
                    （下方 4 套方案全部严格按此排位 #1 → #12 组装，悬停任意球看打分理由）
                  </span>
                </div>
                <ChevronDown className="h-4 w-4 text-slate-400 transition group-open:rotate-180" />
              </summary>

              <div className="mt-3.5 grid grid-cols-1 gap-3 border-t border-slate-800/80 pt-3 lg:grid-cols-12">
                <div className="lg:col-span-8">
                  <div className="mb-2 text-[11px] text-slate-400">
                    前区综合排位 Top 12（按得分从高到低，#1 最高分）
                  </div>
                  <div className="grid grid-cols-3 gap-2 sm:grid-cols-4 md:grid-cols-6">
                    {evalData.number_pool.front.slice(0, 12).map((b) => (
                      <div
                        key={`pool-f-${b.number}`}
                        title={b.reasons.join(' ｜ ')}
                        className="flex items-center gap-2 rounded-xl border border-slate-800 bg-slate-950/65 px-2.5 py-1.5"
                      >
                        <LotteryBall num={b.number} zone="front" mode={mode} size="xs" />
                        <div className="min-w-0 leading-tight">
                          <div className="font-mono text-[11px] font-bold text-white">
                            #{b.rank}{' '}
                            <span className="font-normal text-cyan-300">{b.score.toFixed(0)}分</span>
                          </div>
                          <div className="truncate text-[9px] text-slate-400">
                            {b.reasons[0]?.split(': ').pop() || '高分入围'}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="lg:col-span-4">
                  <div className="mb-2 text-[11px] text-slate-400">
                    后区综合排位 Top 6
                  </div>
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-2">
                    {evalData.number_pool.back.slice(0, 6).map((b) => (
                      <div
                        key={`pool-b-${b.number}`}
                        title={b.reasons.join(' ｜ ')}
                        className="flex items-center gap-2 rounded-xl border border-slate-800 bg-slate-950/65 px-2.5 py-1.5"
                      >
                        <LotteryBall num={b.number} zone="back" mode={mode} size="xs" />
                        <div className="min-w-0 leading-tight">
                          <div className="font-mono text-[11px] font-bold text-white">
                            #{b.rank}{' '}
                            <span className="font-normal text-amber-300">{b.score.toFixed(0)}分</span>
                          </div>
                          <div className="truncate text-[9px] text-slate-400">
                            {b.reasons[0]?.split(': ').pop() || '高分入围'}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </details>
          )}

          {/* PC 2x2 Side-by-Side Plans Comparison Grid */}
          {evalLoading && !evalData ? (
            <div className="hud-card rounded-2xl py-16 text-center text-xs text-slate-400">
              正在测算最优购彩方案、超几何概率与历史回测表现...
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              {(evalData?.plans ?? []).map((plan) => (
                <div
                  key={plan.id}
                  className={`flex flex-col justify-between rounded-2xl p-5 transition ${
                    plan.recommended
                      ? 'hud-card-highlight border-emerald-400/50 shadow-[0_0_28px_-10px_rgba(16,185,129,0.45)]'
                      : 'hud-card'
                  }`}
                >
                  <div className="space-y-4">
                    {/* Plan Header */}
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-sm font-bold text-white">{plan.title}</h3>
                          <span className="rounded-md border border-slate-700 bg-slate-900 px-2 py-0.5 text-[10px] font-medium text-cyan-200">
                            {plan.style}
                          </span>
                          {plan.recommended && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/20 px-2.5 py-0.5 text-[10px] font-bold text-emerald-300 ring-1 ring-emerald-400/50">
                              <Crown className="h-3 w-3" /> 当前偏好推荐
                            </span>
                          )}
                        </div>
                        <p className="mt-1 text-xs leading-relaxed text-slate-400">{plan.reason}</p>
                      </div>
                      <div className="shrink-0 text-right font-mono">
                        <div className="text-lg font-bold text-amber-300">¥{plan.cost}</div>
                        <div className="text-[10px] text-slate-400">
                          {plan.bets}注 · 占比{plan.utilization_pct}%
                        </div>
                      </div>
                    </div>

                    {/* 4 Quantified Metrics Strip */}
                    <div className="grid grid-cols-4 gap-2 text-center">
                      <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-2">
                        <div className="text-[10px] text-slate-400">任意奖回血率</div>
                        <div className="mt-0.5 font-mono text-sm font-bold text-emerald-300">
                          {plan.any_prize_pct}%
                        </div>
                      </div>
                      <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-2">
                        <div className="text-[10px] text-slate-400">覆盖球数</div>
                        <div className="mt-0.5 font-mono text-sm font-bold text-cyan-200">
                          {plan.front_coverage}前+{plan.back_coverage}后
                        </div>
                      </div>
                      <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-2">
                        <div className="text-[10px] text-slate-400">近100期有奖</div>
                        <div className="mt-0.5 font-mono text-sm font-bold text-white">
                          {plan.backtest ? `${plan.backtest.win_rate}%` : '--'}
                        </div>
                      </div>
                      <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-2">
                        <div className="text-[10px] text-slate-400">历史回测ROI</div>
                        <div
                          className={`mt-0.5 font-mono text-sm font-bold ${
                            (plan.backtest?.roi ?? -1) >= 0 ? 'text-emerald-300' : 'text-rose-300'
                          }`}
                        >
                          {plan.backtest ? `${plan.backtest.roi}%` : '--'}
                        </div>
                      </div>
                    </div>

                    {/* Assembly Rule & Ticket Preview */}
                    <div className="space-y-2 rounded-xl border border-slate-800/80 bg-slate-950/55 p-3.5">
                      {plan.assembly_rule && (
                        <div className="rounded-lg bg-cyan-500/10 px-2.5 py-1 text-[11px] text-cyan-200">
                          组装规则：{plan.assembly_rule}
                        </div>
                      )}
                      <PlanBallsPreview
                        ticket={plan.ticket}
                        mode={mode}
                        frontPoolMap={frontPoolMap}
                        backPoolMap={backPoolMap}
                      />
                    </div>

                    {/* Dan-Tuo Sensitivity Table (when applicable) */}
                    {plan.sensitivity.length > 0 && (
                      <div className="rounded-xl border border-violet-500/25 bg-violet-950/15 p-3 text-[11px]">
                        <div className="mb-1.5 font-semibold text-violet-200">
                          胆码命中敏感度测算（风险评估）
                        </div>
                        <div className="space-y-1 font-mono">
                          {plan.sensitivity.map((s) => (
                            <div key={s.scenario} className="flex items-center justify-between text-slate-300">
                              <span>
                                {s.scenario} ({s.dan_hits})
                              </span>
                              <span>
                                最高冲 <strong className="text-amber-300">{s.best_ceiling}</strong> · 保底参考{' '}
                                <span className="text-cyan-300">{s.typical_floor}</span>
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Card Footer CTA */}
                  <div className="mt-4 flex items-center justify-between border-t border-slate-800/80 pt-3 text-xs">
                    <span className="text-[11px] text-slate-500">{plan.jackpot_leverage}</span>
                    <button
                      disabled={savingPlanId === plan.id}
                      onClick={() => handleFollowPlan(plan)}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-400/40 bg-emerald-500/15 px-3.5 py-1.5 font-semibold text-emerald-200 transition hover:bg-emerald-500/25 disabled:opacity-50"
                    >
                      <BookmarkPlus className="h-3.5 w-3.5" />
                      {savingPlanId === plan.id ? '记录中...' : '一键模拟跟单'}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ═══════════════════ SUB-TAB 2: CUSTOM TICKET BUILDER SANDBOX (PC LEFT-RIGHT) ═══════════════════ */}
      {subTab === 'custom' && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 lg:items-start">
          {/* LEFT (7 cols): Interactive Ball Matrix */}
          <div className="hud-card space-y-5 rounded-2xl p-5 lg:col-span-7">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <div className="flex rounded-xl border border-slate-800 bg-slate-950/80 p-1 text-xs">
                  <button
                    onClick={() => {
                      setCustomPlayMode('compound')
                      setCustomFrontDan([])
                      setCustomBackDan([])
                    }}
                    className={`rounded-lg px-3 py-1 font-semibold transition ${
                      customPlayMode === 'compound'
                        ? 'bg-cyan-500/25 text-cyan-100 ring-1 ring-cyan-400/45'
                        : 'text-slate-400'
                    }`}
                  >
                    单式 / 复式
                  </button>
                  <button
                    onClick={() => setCustomPlayMode('dantuo')}
                    className={`rounded-lg px-3 py-1 font-semibold transition ${
                      customPlayMode === 'dantuo'
                        ? 'bg-violet-500/25 text-violet-100 ring-1 ring-violet-400/45'
                        : 'text-slate-400'
                    }`}
                  >
                    胆拖自由配
                  </button>
                </div>

                {customPlayMode === 'dantuo' && (
                  <div className="flex rounded-xl border border-slate-800 bg-slate-950/80 p-1 text-xs">
                    <button
                      onClick={() => setCustomPickRole('dan')}
                      className={`rounded-lg px-2.5 py-1 font-semibold transition ${
                        customPickRole === 'dan'
                          ? 'bg-amber-500/25 text-amber-200 ring-1 ring-amber-400/45'
                          : 'text-slate-400'
                      }`}
                    >
                      点选胆码
                    </button>
                    <button
                      onClick={() => setCustomPickRole('tuo')}
                      className={`rounded-lg px-2.5 py-1 font-semibold transition ${
                        customPickRole === 'tuo'
                          ? 'bg-cyan-500/25 text-cyan-200 ring-1 ring-cyan-400/45'
                          : 'text-slate-400'
                      }`}
                    >
                      点选拖码
                    </button>
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-1.5 text-xs">
                <button
                  onClick={handleCustomFillAI}
                  className="inline-flex items-center gap-1 rounded-lg border border-cyan-500/35 bg-cyan-500/15 px-2.5 py-1.5 text-cyan-200 hover:bg-cyan-500/25"
                >
                  <Sparkles className="h-3.5 w-3.5" /> 套用高分号
                </button>
                <button
                  onClick={handleCustomRandom}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-slate-200 hover:bg-slate-800"
                >
                  <Dices className="h-3.5 w-3.5 text-amber-300" /> 机选
                </button>
                <button
                  onClick={() => {
                    setCustomFrontDan([])
                    setCustomFrontTuo([])
                    setCustomBackDan([])
                    setCustomBackTuo([])
                  }}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-slate-400 hover:text-white"
                >
                  <RotateCcw className="h-3.5 w-3.5" /> 清空
                </button>
              </div>
            </div>

            {/* Front Zone Matrix */}
            <div>
              <div className="mb-2.5 flex items-center justify-between text-xs">
                <span className="font-semibold text-slate-200">
                  {mode === 'ssq' ? '红球区 (01-33)' : '前区 (01-35)'}
                </span>
                <span className="font-mono text-[11px] text-slate-400">
                  {customPlayMode === 'dantuo'
                    ? `胆 ${customFrontDan.length} 枚 / 拖 ${customFrontTuo.length} 枚`
                    : `已选 ${customFrontTuo.length} 枚（至少 ${frontPick} 枚）`}
                </span>
              </div>
              <div className="flex flex-wrap gap-2">
                {Array.from({ length: frontRange }, (_, i) => i + 1).map((n) => {
                  const isDan = customFrontDan.includes(n)
                  const isTuo = customFrontTuo.includes(n)
                  const anySelected = customFrontDan.length + customFrontTuo.length > 0
                  return (
                    <LotteryBall
                      key={`cf-pick-${n}`}
                      num={n}
                      zone="front"
                      mode={mode}
                      size="md"
                      selected={isDan || isTuo}
                      dimmed={anySelected && !isDan && !isTuo}
                      badge={isDan ? '胆' : undefined}
                      onClick={() => handleCustomBallClick(n, 'front')}
                    />
                  )
                })}
              </div>
            </div>

            {/* Back Zone Matrix */}
            <div className="border-t border-slate-800 pt-4">
              <div className="mb-2.5 flex items-center justify-between text-xs">
                <span className="font-semibold text-slate-200">
                  {mode === 'ssq' ? '蓝球区 (01-16)' : '后区 (01-12)'}
                </span>
                <span className="font-mono text-[11px] text-slate-400">
                  {customPlayMode === 'dantuo' && backPick >= 2
                    ? `后胆 ${customBackDan.length} 枚 / 后拖 ${customBackTuo.length} 枚`
                    : `已选 ${customBackTuo.length} 枚（至少 ${backPick} 枚）`}
                </span>
              </div>
              <div className="flex flex-wrap gap-2">
                {Array.from({ length: backRange }, (_, i) => i + 1).map((n) => {
                  const isDan = customBackDan.includes(n)
                  const isTuo = customBackTuo.includes(n)
                  const anySelected = customBackDan.length + customBackTuo.length > 0
                  return (
                    <LotteryBall
                      key={`cb-pick-${n}`}
                      num={n}
                      zone="back"
                      mode={mode}
                      size="md"
                      selected={isDan || isTuo}
                      dimmed={anySelected && !isDan && !isTuo}
                      badge={isDan ? '胆' : undefined}
                      onClick={() => handleCustomBallClick(n, 'back')}
                    />
                  )
                })}
              </div>
            </div>

            {/* Budget Limit Guard & Append Switch */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-800 pt-4 text-xs">
              <label className="flex items-center gap-2 text-slate-300">
                预算警戒线（2~500元）：
                <input
                  type="number"
                  min={2}
                  max={500}
                  step={2}
                  value={customBudgetLimit}
                  onChange={(e) =>
                    setCustomBudgetLimit(Math.min(500, Math.max(2, Number(e.target.value) || 20)))
                  }
                  className="w-20 rounded-lg border border-slate-700 bg-slate-950 px-2 py-1 font-mono font-bold text-amber-300 outline-none focus:border-cyan-400"
                />
              </label>
              {mode === 'dlt' && (
                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5 text-amber-200">
                  <input
                    type="checkbox"
                    checked={customAppend}
                    onChange={(e) => setCustomAppend(e.target.checked)}
                    className="accent-amber-400"
                  />
                  追加投注 (3元/注)
                </label>
              )}
            </div>
          </div>

          {/* RIGHT (5 cols): Live Zero-Scroll Analysis HUD */}
          <div className="hud-card-highlight space-y-4 rounded-2xl p-5 lg:col-span-5">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-white">自由配票实时评估舱</h3>
              {customEval?.valid && (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-300">
                  <CheckCircle2 className="h-3 w-3" /> 合法票面
                </span>
              )}
            </div>

            {!customEval ? (
              <div className="py-12 text-center text-xs text-slate-400">
                在左侧球盘点选号码（或点击「套用高分号」/「机选」），右侧实时计算注数、金额、精确中奖概率与形态健康度
              </div>
            ) : (
              <>
                {/* Bets & Cost Meter */}
                <div className="grid grid-cols-3 gap-2.5 text-center">
                  <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3">
                    <div className="text-[10px] text-slate-400">总注数</div>
                    <div className="mt-0.5 font-mono text-xl font-bold text-white">
                      {customEval.bets}
                    </div>
                  </div>
                  <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3">
                    <div className="text-[10px] text-slate-400">应付金额</div>
                    <div
                      className={`mt-0.5 font-mono text-xl font-bold ${
                        customEval.over_budget ? 'text-rose-400' : 'text-amber-300'
                      }`}
                    >
                      ¥{customEval.cost}
                    </div>
                  </div>
                  <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3">
                    <div className="text-[10px] text-slate-400">任意奖概率</div>
                    <div className="mt-0.5 font-mono text-xl font-bold text-emerald-300">
                      {customEval.probs.any_prize_pct}%
                    </div>
                  </div>
                </div>

                {/* Validation errors or over-budget warning */}
                {customEval.errors.length > 0 && (
                  <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 p-3 text-xs text-amber-200">
                    {customEval.errors.map((err, i) => (
                      <div key={i}>• {err}</div>
                    ))}
                  </div>
                )}

                {customEval.valid && customEval.over_budget && (
                  <div className="flex items-start gap-2 rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-200">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
                    <span>
                      当前方案 ¥{customEval.cost} 已超出您设定的 ¥{customBudgetLimit} 预算警戒线，建议减少 1~2 枚拖码/复式球或改用胆拖压低注数。
                    </span>
                  </div>
                )}

                {/* Pattern Health & WuXing */}
                {customEval.health.odd_even && (
                  <div className="space-y-2 rounded-xl border border-slate-800 bg-slate-950/55 p-3.5 text-xs">
                    <div className="font-semibold text-slate-200">形态健康度与下期五行</div>
                    <div className="flex flex-wrap gap-2 font-mono text-[11px]">
                      {customEval.health.sum_val !== null && customEval.health.sum_val !== undefined && (
                        <span className="rounded bg-slate-900 px-2 py-0.5 text-slate-300">
                          和值 {customEval.health.sum_val}
                        </span>
                      )}
                      <span className="rounded bg-slate-900 px-2 py-0.5 text-slate-300">
                        跨度 {customEval.health.span_val}
                      </span>
                      <span className="rounded bg-slate-900 px-2 py-0.5 text-slate-300">
                        奇偶 {customEval.health.odd_even}
                      </span>
                      <span className="rounded bg-slate-900 px-2 py-0.5 text-slate-300">
                        三区 {customEval.health.zone_ratio}
                      </span>
                      {customEval.health.ac_val !== null && customEval.health.ac_val !== undefined && (
                        <span className="rounded bg-slate-900 px-2 py-0.5 text-slate-300">
                          AC {customEval.health.ac_val}
                        </span>
                      )}
                      {customEval.health.next_ganzhi && (
                        <span className="rounded bg-amber-500/15 px-2 py-0.5 text-amber-200">
                          下期 {customEval.health.next_ganzhi}
                        </span>
                      )}
                    </div>
                  </div>
                )}

                {/* Dan-Tuo Sensitivity */}
                {customEval.sensitivity.length > 0 && (
                  <div className="rounded-xl border border-violet-500/25 bg-violet-950/20 p-3 text-[11px]">
                    <div className="mb-1.5 font-semibold text-violet-200">胆码命中敏感度</div>
                    {customEval.sensitivity.map((s) => (
                      <div key={s.scenario} className="flex justify-between font-mono text-slate-300">
                        <span>{s.scenario}</span>
                        <span>
                          最高 <strong className="text-amber-300">{s.best_ceiling}</strong>
                        </span>
                      </div>
                    ))}
                  </div>
                )}

                {/* History Scan Inline Report */}
                {customEval.history_scan && (
                  <div className="rounded-xl border border-cyan-500/30 bg-cyan-950/20 p-3.5 text-xs">
                    <div className="flex items-center justify-between font-semibold text-cyan-200">
                      <span>全历史 {customEval.history_scan.total_checked} 期撞号结果</span>
                      <span className="font-mono text-emerald-300">
                        有奖 {customEval.history_scan.win_draws_count} 期 ({customEval.history_scan.win_rate}%)
                      </span>
                    </div>
                    <div className="mt-1.5 font-mono text-[11px] text-slate-300">
                      最高命中：
                      <strong className="text-amber-300">
                        {customEval.history_scan.best_win
                          ? `${customEval.history_scan.best_win.best_prize_name} (¥${customEval.history_scan.best_win.total_amount.toLocaleString()} @第${customEval.history_scan.best_win.draw_number}期)`
                          : '历史未中奖'}
                      </strong>
                    </div>
                    {Object.keys(customEval.history_scan.tier_counts).length > 0 && (
                      <div className="mt-2 flex flex-wrap gap-1">
                        {Object.entries(customEval.history_scan.tier_counts).map(([k, v]) => (
                          <span key={k} className="rounded bg-amber-500/15 px-1.5 py-0.5 font-mono text-[10px] text-amber-200">
                            {k}×{v}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* Note + Action Buttons */}
                {customEval.valid && (
                  <div className="space-y-2.5 border-t border-slate-800 pt-3">
                    <input
                      type="text"
                      value={customNote}
                      onChange={(e) => setCustomNote(e.target.value)}
                      placeholder="可选备注，如：本周心水守号"
                      className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white placeholder-slate-500 outline-none focus:border-cyan-400"
                    />
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        disabled={customScanning}
                        onClick={handleCustomHistoryScan}
                        className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-cyan-500/40 bg-cyan-500/15 px-3 py-2 text-xs font-semibold text-cyan-200 hover:bg-cyan-500/25 disabled:opacity-50"
                      >
                        <SearchCheck className="h-3.5 w-3.5" />
                        {customScanning ? '扫描中...' : '全历史撞号扫描'}
                      </button>
                      <button
                        onClick={handleSaveCustomToLedger}
                        className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-emerald-500 to-cyan-600 px-3 py-2 text-xs font-semibold text-white shadow-md hover:brightness-110"
                      >
                        <BookmarkPlus className="h-3.5 w-3.5" />
                        存入虚拟投注本
                      </button>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      )}

      {/* ═══════════════════ SUB-TAB 3: ZODIAC & TAROT FORTUNE ═══════════════════ */}
      {subTab === 'fortune' && (
        <FortunePanel mode={mode} refreshToken={refreshToken} onToast={onToast} />
      )}

      {/* ═══════════════════ SUB-TAB 4: VIRTUAL BETTING LEDGER & WALLET ═══════════════════ */}
      {subTab === 'ledger' && (
        <div className="space-y-4">
          {ledger && (
            <>
              {/* Wallet Telemetry */}
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
                <div className="hud-card-highlight rounded-2xl p-4">
                  <div className="flex items-center gap-1.5 text-xs text-slate-400">
                    <Wallet className="h-4 w-4 text-emerald-400" />
                    虚拟账户余额
                  </div>
                  <div className="mt-1 font-mono text-2xl font-bold text-white">
                    ¥{ledger.wallet.current_balance.toLocaleString()}
                  </div>
                  <div className="mt-0.5 text-[10px] text-slate-500">
                    初始虚拟本金 ¥{ledger.wallet.initial_balance.toLocaleString()}
                  </div>
                </div>

                <div className="hud-card rounded-2xl p-4">
                  <div className="text-xs text-slate-400">累计模拟投入</div>
                  <div className="mt-1 font-mono text-xl font-bold text-slate-100">
                    ¥{ledger.wallet.total_staked.toLocaleString()}
                  </div>
                  <div className="mt-0.5 text-[10px] text-slate-500">
                    共 {ledger.wallet.total_tickets} 单（待开 {ledger.wallet.pending_count}）
                  </div>
                </div>

                <div className="hud-card rounded-2xl p-4">
                  <div className="text-xs text-slate-400">累计虚拟派奖</div>
                  <div className="mt-1 font-mono text-xl font-bold text-emerald-300">
                    ¥{ledger.wallet.total_won.toLocaleString()}
                  </div>
                  <div className="mt-0.5 text-[10px] text-slate-500">
                    中奖 {ledger.wallet.win_count} 单
                  </div>
                </div>

                <div className="hud-card rounded-2xl p-4">
                  <div className="text-xs text-slate-400">净盈亏</div>
                  <div
                    className={`mt-1 font-mono text-xl font-bold ${
                      ledger.wallet.net_profit >= 0 ? 'text-emerald-300' : 'text-rose-300'
                    }`}
                  >
                    {ledger.wallet.net_profit >= 0
                      ? `+¥${ledger.wallet.net_profit.toLocaleString()}`
                      : `-¥${Math.abs(ledger.wallet.net_profit).toLocaleString()}`}
                  </div>
                  <div className="mt-0.5 text-[10px] text-slate-500">
                    已结算胜率 {ledger.wallet.win_rate}%
                  </div>
                </div>

                <div className="hud-card flex flex-col justify-between rounded-2xl p-4">
                  <div className="text-xs text-slate-400">开奖自动派奖</div>
                  <button
                    onClick={handleManualSettle}
                    className="mt-2 inline-flex items-center justify-center gap-1.5 rounded-xl border border-cyan-500/40 bg-cyan-500/15 px-3 py-2 text-xs font-semibold text-cyan-200 hover:bg-cyan-500/25"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    核对开奖结算
                  </button>
                </div>
              </div>

              {/* Achievements Bar */}
              {ledger.achievements.length > 0 && (
                <div className="hud-card flex flex-wrap items-center gap-2 rounded-2xl px-4 py-3 text-xs">
                  <span className="flex items-center gap-1 font-semibold text-amber-200">
                    <Award className="h-4 w-4 text-amber-400" />
                    已解锁观测站成就：
                  </span>
                  {ledger.achievements.map((a) => (
                    <span
                      key={a.id}
                      title={a.desc}
                      className="rounded-full border border-amber-400/35 bg-amber-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-amber-200"
                    >
                      🏅 {a.label}
                    </span>
                  ))}
                </div>
              )}

              {/* Virtual Tickets Ledger Table */}
              <div className="hud-card overflow-hidden rounded-2xl">
                <div className="flex items-center justify-between border-b border-slate-800 px-5 py-3 text-xs">
                  <span className="font-semibold text-white">模拟跟单与自由配票记录</span>
                  <span className="text-slate-400">21:30 刷新新开奖后自动结算派奖</span>
                </div>
                <div className="max-h-[480px] overflow-auto">
                  <table className="w-full min-w-[780px] text-left text-xs">
                    <thead className="sticky top-0 z-20 bg-[#081022] text-slate-400">
                      <tr className="border-b border-slate-800">
                        <th className="px-4 py-2.5">彩种 / 期号</th>
                        <th className="px-4 py-2.5">方案票面</th>
                        <th className="px-4 py-2.5">备注</th>
                        <th className="px-4 py-2.5">注数 / 投入</th>
                        <th className="px-4 py-2.5">状态 / 派奖</th>
                        <th className="px-4 py-2.5 text-right">操作</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/60">
                      {ledgerLoading && (
                        <tr>
                          <td colSpan={6} className="py-10 text-center text-slate-400">
                            加载虚拟账本中...
                          </td>
                        </tr>
                      )}
                      {!ledgerLoading &&
                        ledger.tickets.map((t) => (
                          <tr key={t.id} className="hover:bg-slate-800/35">
                            <td className="px-4 py-2.5">
                              <span
                                className={`mr-1.5 rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${
                                  t.lottery_type === 'ssq'
                                    ? 'bg-rose-500/20 text-rose-300'
                                    : 'bg-blue-500/20 text-blue-300'
                                }`}
                              >
                                {t.lottery_type === 'ssq' ? '双色球' : '大乐透'}
                              </span>
                              <span className="font-mono font-semibold text-white">
                                {t.target_issue}
                              </span>
                            </td>
                            <td className="px-4 py-2.5">
                              <PlanBallsPreview ticket={t.ticket} mode={t.lottery_type} />
                            </td>
                            <td className="px-4 py-2.5 text-slate-300">{t.note || '--'}</td>
                            <td className="px-4 py-2.5 font-mono text-amber-200">
                              {t.bets}注 · ¥{t.cost}
                            </td>
                            <td className="px-4 py-2.5 font-mono">
                              {t.status === 'pending' ? (
                                <span className="rounded-full bg-cyan-500/15 px-2.5 py-0.5 text-[11px] text-cyan-300">
                                  待开奖
                                </span>
                              ) : t.prize_amount > 0 ? (
                                <span className="font-bold text-emerald-300">
                                  🎉 {t.prize_name} +¥{t.prize_amount.toLocaleString()}
                                </span>
                              ) : (
                                <span className="text-slate-500">已开奖 · 未中</span>
                              )}
                            </td>
                            <td className="px-4 py-2.5 text-right">
                              <button
                                onClick={async () => {
                                  await deleteVirtualTicket(t.id)
                                  loadLedger()
                                }}
                                title="删除记录"
                                className="rounded-lg border border-slate-700 bg-slate-900 p-1.5 text-slate-400 hover:border-rose-500/40 hover:text-rose-300"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </td>
                          </tr>
                        ))}
                      {!ledgerLoading && ledger.tickets.length === 0 && (
                        <tr>
                          <td colSpan={6} className="py-12 text-center text-slate-500">
                            虚拟账本还是空的！去「智能预算评估」或「自由配票沙盒」模拟跟一单吧
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  )
}
