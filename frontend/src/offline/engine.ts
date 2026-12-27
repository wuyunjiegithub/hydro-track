import type {
  ArenaCacheItem,
  ArenaLeaderboardResponse,
  ArenaLeaderboardRow,
  ArenaPredictResponse,
  ArenaRunDetailResponse,
  ArenaTicketPayload,
  BudgetEvaluateResponse,
  BudgetPlanItem,
  BudgetPlanTicket,
  CustomEvaluateResponse,
  DanTuoSensitivityRow,
  FortuneResponse,
  LotteryType,
  PlayMode,
  RiskLevel,
  ThreeLabDatasetResponse,
  VirtualLedgerResponse,
  VirtualTicketItem,
} from '../types'
import {
  listStrategyMetadataOffline,
  STRATEGY_MAP,
  TAIL_WUXING,
  ZODIAC_SIGNS,
  type ScoredBall,
} from './algorithms'
import { getPrivateOfflinePlugin } from './pluginBridge'
import {
  comb,
  combinations,
  computeAcValue,
  computeGanZhiDay,
  computeZoneRatio,
  GAME_CONFIGS,
  getNextDrawInfoOffline,
  inferNextIssue,
  round2,
  type EnrichedDraw,
  type OfflineGameConfig,
} from './config'
import { calcCompoundPrize, calcDantuoPrize, calcSinglePrize } from './prizes'
import { assignTiers } from './stats'
import {
  deleteOfflineBacktestRun,
  getDrawsAsc,
  getDrawsDesc,
  getNextTicketId,
  getOfflineBacktestRuns,
  getOfflineTickets,
  saveOfflineBacktestRun,
  saveOfflineTickets,
} from './storage'

// ─────────────────── Budget-Aware Ticket Builders & Evaluator ───────────────────

function buildSingleBets(topF: number[], topB: number[], cfg: OfflineGameConfig, maxBets: number, unitPrice: number): ArenaTicketPayload {
  const fPool = topF.slice(0, Math.min(topF.length, cfg.front_pick + 6))
  const bPool = topB.slice(0, Math.min(topB.length, cfg.back_pick + 4))
  const fCombos = combinations(fPool, cfg.front_pick).map((c) => [...c].sort((a, b) => a - b))
  const bCombos = combinations(bPool, cfg.back_pick).map((c) => [...c].sort((a, b) => a - b))
  const tickets: { front: number[]; back: number[] }[] = []
  const seen = new Set<string>()
  let fi = 0, bi = 0
  const limit = Math.max(1, fCombos.length * Math.max(bCombos.length, 1))
  while (tickets.length < maxBets && fi < limit) {
    const fc = fCombos[fi % fCombos.length]
    const bc = bCombos[bi % Math.max(bCombos.length, 1)]
    const key = `${fc.join(',')}|${bc.join(',')}`
    if (!seen.has(key)) {
      seen.add(key)
      tickets.push({ front: fc, back: bc })
    }
    fi++
    if (fi % 2 === 0) bi++
  }
  const bets = Math.max(1, tickets.length)
  return { scheme_type: 'single', bets, cost: bets * unitPrice, tickets }
}

function buildCompoundTicket(
  topF: number[],
  topB: number[],
  cfg: OfflineGameConfig,
  maxBets: number,
  unitPrice: number,
  preferBack: boolean,
  requireFrontExpand = false,
): ArenaTicketPayload | null {
  const fp = cfg.front_pick
  const bp = cfg.back_pick
  let best: ArenaTicketPayload | null = null
  let bestUtil = -1
  const minFs = requireFrontExpand ? fp + 1 : fp
  for (let fs = minFs; fs <= Math.min(topF.length, fp + 6); fs++) {
    const fb = comb(fs, fp)
    if (fb > maxBets) break
    for (let bs = bp; bs <= Math.min(topB.length, cfg.back_range); bs++) {
      const bb = comb(bs, bp)
      const bets = fb * bb
      if (bets > maxBets) break
      if (bets === 1) continue
      if (preferBack && bs === bp) continue
      const fill = bets / maxBets
      const util = preferBack
        ? fill * 2.0 + (bs - bp) * 0.45 + (fs - fp) * 0.15
        : fill * 2.2 + (fs - fp) * 0.55 + Math.min(bs - bp, 3) * 0.35
      if (util > bestUtil) {
        bestUtil = util
        best = {
          scheme_type: preferBack ? 'back_compound' : 'compound',
          bets,
          cost: bets * unitPrice,
          front: topF.slice(0, fs).sort((a, b) => a - b),
          back: topB.slice(0, bs).sort((a, b) => a - b),
        }
      }
    }
  }
  return best
}

function buildDantuoTicket(topF: number[], topB: number[], cfg: OfflineGameConfig, maxBets: number, unitPrice: number): ArenaTicketPayload | null {
  const fp = cfg.front_pick
  const bp = cfg.back_pick
  let best: ArenaTicketPayload | null = null
  let bestUtil = -1
  for (let danCnt = 1; danCnt < Math.min(fp, 5); danCnt++) {
    const needF = fp - danCnt
    for (let tuoCnt = needF + 1; tuoCnt <= Math.min(topF.length - danCnt, needF + 9); tuoCnt++) {
      const fb = comb(tuoCnt, needF)
      if (fb > maxBets) break
      for (let bCnt = bp; bCnt <= Math.min(topB.length, bp + 4); bCnt++) {
        const bb = comb(bCnt, bp)
        const bets = fb * bb
        if (bets > maxBets) break
        if (bets < 2) continue
        const fill = bets / maxBets
        const danBonus = danCnt === 2 || danCnt === 3 ? 0.35 : 0.15
        const util = fill * 2.2 + (danCnt + tuoCnt) * 0.12 + danBonus + (bCnt - bp) * 0.2
        if (util > bestUtil) {
          bestUtil = util
          best = {
            scheme_type: 'dantuo',
            bets,
            cost: bets * unitPrice,
            front_dan: topF.slice(0, danCnt).sort((a, b) => a - b),
            front_tuo: topF.slice(danCnt, danCnt + tuoCnt).sort((a, b) => a - b),
            back_tuo: topB.slice(0, bCnt).sort((a, b) => a - b),
          }
        }
      }
    }
  }
  return best
}

function buildTicketForBudget(
  frontScores: { number: number; score: number }[],
  backScores: { number: number; score: number }[],
  cfg: OfflineGameConfig,
  budget: number,
  playMode: PlayMode,
  isAppend: boolean,
): ArenaTicketPayload {
  const unitPrice = isAppend && cfg.supports_append ? cfg.append_price : cfg.base_price
  const maxBets = Math.max(1, Math.floor(budget / unitPrice))
  const topF = frontScores.map((x) => x.number)
  const topB = backScores.map((x) => x.number)

  if (maxBets === 1 || playMode === 'single') return buildSingleBets(topF, topB, cfg, maxBets, unitPrice)
  if (playMode === 'compound') return buildCompoundTicket(topF, topB, cfg, maxBets, unitPrice, false) || buildSingleBets(topF, topB, cfg, maxBets, unitPrice)
  if (playMode === 'back_compound') return buildCompoundTicket(topF, topB, cfg, maxBets, unitPrice, true) || buildSingleBets(topF, topB, cfg, maxBets, unitPrice)
  if (playMode === 'dantuo') return buildDantuoTicket(topF, topB, cfg, maxBets, unitPrice) || buildSingleBets(topF, topB, cfg, maxBets, unitPrice)

  const leadGap = frontScores.length >= 3 ? frontScores[0].score - frontScores[2].score : 0
  const cands: [number, ArenaTicketPayload][] = []
  const sC = buildSingleBets(topF, topB, cfg, maxBets, unitPrice)
  cands.push([0.75 * (sC.cost / Math.max(budget, unitPrice)), sC])
  const cC = buildCompoundTicket(topF, topB, cfg, maxBets, unitPrice, false)
  if (cC) cands.push([(leadGap < 18 ? 1.05 : 0.85) * (cC.cost / Math.max(budget, unitPrice)), cC])
  const dC = buildDantuoTicket(topF, topB, cfg, maxBets, unitPrice)
  if (dC) cands.push([(leadGap >= 12 ? 1.12 : 0.92) * (dC.cost / Math.max(budget, unitPrice)), dC])
  const bC = buildCompoundTicket(topF, topB, cfg, maxBets, unitPrice, true)
  if (bC && maxBets <= 10) cands.push([0.95 * (bC.cost / Math.max(budget, unitPrice)), bC])
  cands.sort((a, b) => b[0] - a[0])
  return cands[0][1]
}

export function evaluateTicketAgainstDraw(
  ticket: BudgetPlanTicket,
  actual: EnrichedDraw,
  lt: LotteryType,
  isAppend: boolean,
) {
  const p1 = actual.first_prize_amount
  const p2 = actual.second_prize_amount

  const evalSingleList = (list: { front: number[]; back: number[] }[]) => {
    let totalAmount = 0, bestName = '', bestAmount = 0, bestFh = 0, bestBh = 0
    const breakdown: Record<string, { count: number; amount: number }> = {}
    for (const t of list) {
      let fh = 0, bh = 0
      for (const n of t.front) if (actual.front_set.has(n)) fh++
      for (const n of t.back) if (actual.back_set.has(n)) bh++
      if (fh > bestFh || (fh === bestFh && bh > bestBh)) { bestFh = fh; bestBh = bh }
      const pr = calcSinglePrize(fh, bh, lt, isAppend, p1, p2)
      if (pr.name) {
        totalAmount += pr.amount
        if (!breakdown[pr.name]) breakdown[pr.name] = { count: 0, amount: 0 }
        breakdown[pr.name].count++
        breakdown[pr.name].amount += pr.amount
        if (pr.amount > bestAmount) { bestAmount = pr.amount; bestName = pr.name }
      }
    }
    return { total_amount: totalAmount, best_prize_name: bestName, best_front_hits: bestFh, best_back_hits: bestBh, breakdown }
  }

  if (ticket.scheme_type === 'single' && ticket.tickets) return evalSingleList(ticket.tickets)
  if (ticket.scheme_type === 'dantuo' && ticket.front_dan && ticket.front_tuo) {
    const r = calcDantuoPrize(new Set(ticket.front_dan), new Set(ticket.front_tuo), new Set(), new Set(ticket.back_tuo ?? []), actual.front_set, actual.back_set, lt, isAppend, p1, p2)
    return { total_amount: r.total_amount, best_prize_name: r.best_prize_name, best_front_hits: r.best_front_hits, best_back_hits: r.best_back_hits, breakdown: r.breakdown }
  }
  const main = calcCompoundPrize(new Set(ticket.front ?? []), new Set(ticket.back ?? []), actual.front_set, actual.back_set, lt, isAppend, p1, p2)
  let totalAmount = main.total_amount
  let bestName = main.best_prize_name
  let bestFh = main.front_hits
  let bestBh = main.back_hits
  const breakdown = { ...main.breakdown }
  if (ticket.extra_tickets && ticket.extra_tickets.length > 0) {
    const ex = evalSingleList(ticket.extra_tickets)
    totalAmount += ex.total_amount
    if (!bestName && ex.best_prize_name) bestName = ex.best_prize_name
    if (ex.best_front_hits > bestFh) bestFh = ex.best_front_hits
    for (const [k, v] of Object.entries(ex.breakdown)) {
      if (!breakdown[k]) breakdown[k] = { count: 0, amount: 0 }
      breakdown[k].count += v.count
      breakdown[k].amount += v.amount
    }
  }
  return { total_amount: totalAmount, best_prize_name: bestName, best_front_hits: bestFh, best_back_hits: bestBh, breakdown }
}

// ─────────────────── Arena Backtest & Leaderboard ───────────────────

async function runSingleStrategyBacktestOffline(params: {
  lottery_type: LotteryType
  strategy_id: string
  window_size: number
  budget: number
  play_mode: PlayMode
  is_append: boolean
  force_recompute: boolean
}): Promise<ArenaLeaderboardRow> {
  const priv = getPrivateOfflinePlugin(params.strategy_id)
  if (priv) {
    return priv.runBacktest({
      lottery_type: params.lottery_type,
      window_size: params.window_size,
      budget: params.budget,
      is_append: params.is_append,
      force_recompute: params.force_recompute,
    })
  }

  const t0 = performance.now()
  const lt = params.lottery_type
  const cfg = GAME_CONFIGS[lt]
  const strat = STRATEGY_MAP[params.strategy_id]
  const asc = getDrawsAsc(lt)
  const totalAll = asc.length
  const testCount = Math.max(10, Math.min(params.window_size, totalAll - 50))
  const startIdx = totalAll - testCount
  const endIssue = asc[totalAll - 1].draw_number
  const effAppend = Boolean(params.is_append && cfg.supports_append)

  if (!params.force_recompute) {
    const hit = getOfflineBacktestRuns().find(
      (r) =>
        r.lottery_type === lt &&
        r.strategy_id === strat.id &&
        r.window_size === testCount &&
        r.budget === params.budget &&
        r.play_mode === params.play_mode &&
        r.is_append === effAppend &&
        r.end_issue === endIssue,
    )
    if (hit) {
      return {
        id: hit.id,
        rank: 0,
        from_cache: true,
        lottery_type: lt,
        strategy_id: strat.id,
        name: strat.name,
        category: strat.category,
        tagline: strat.tagline,
        window_size: hit.window_size,
        budget: hit.budget,
        play_mode: hit.play_mode,
        is_append: hit.is_append,
        start_issue: hit.start_issue,
        end_issue: hit.end_issue,
        tested_periods: hit.window_size,
        total_cost: hit.total_cost,
        total_prize: hit.total_prize,
        roi: hit.roi,
        win_periods: hit.win_periods,
        win_rate: hit.win_rate,
        avg_front_hits: hit.avg_front_hits,
        avg_back_hits: hit.avg_back_hits,
        max_losing_streak: hit.max_losing_streak,
        prize_breakdown: hit.prize_breakdown,
        equity_curve: hit.equity_curve,
        duration_ms: 1,
        vs_monkey_roi: 0,
        beat_monkey: false,
      }
    }
  }

  let totalCost = 0, totalPrize = 0, winPeriods = 0, sumFh = 0, sumBh = 0, curLose = 0, maxLose = 0
  const prizeBreakdown: Record<string, number> = {}
  const equityCurve: ArenaLeaderboardRow['equity_curve'] = []
  const details: ArenaRunDetailResponse['details'] = []

  for (let idx = startIdx; idx < totalAll; idx++) {
    const actual = asc[idx]
    const training = asc.slice(0, idx)
    const sc = strat.score(training, cfg, { draw_number: actual.draw_number, draw_date: actual.draw_date })
    const ticket = buildTicketForBudget(sc.front, sc.back, cfg, params.budget, params.play_mode, effAppend)
    const ev = evaluateTicketAgainstDraw(ticket, actual, lt, effAppend)

    totalCost += ticket.cost
    totalPrize += ev.total_amount
    sumFh += ev.best_front_hits
    sumBh += ev.best_back_hits
    if (ev.total_amount > 0) {
      winPeriods++
      curLose = 0
      for (const [k, v] of Object.entries(ev.breakdown)) prizeBreakdown[k] = (prizeBreakdown[k] || 0) + v.count
    } else {
      curLose++
      if (curLose > maxLose) maxLose = curLose
    }
    equityCurve.push({ draw_number: actual.draw_number, cum_cost: totalCost, cum_prize: totalPrize, net: totalPrize - totalCost })
    details.push({
      draw_number: actual.draw_number,
      scheme_type: ticket.scheme_type,
      ticket,
      actual_front: actual.front,
      actual_back: actual.back,
      cost: ticket.cost,
      bets: ticket.bets,
      best_front_hits: ev.best_front_hits,
      best_back_hits: ev.best_back_hits,
      prize_name: ev.best_prize_name,
      prize_amount: ev.total_amount,
    })
  }

  const durationMs = Math.round(performance.now() - t0)
  const roi = totalCost > 0 ? round2(((totalPrize - totalCost) / totalCost) * 100) : 0
  const winRate = round2((winPeriods / testCount) * 100)
  const saved = await saveOfflineBacktestRun({
    lottery_type: lt,
    strategy_id: strat.id,
    name: strat.name,
    category: strat.category,
    tagline: strat.tagline,
    window_size: testCount,
    budget: params.budget,
    play_mode: params.play_mode,
    is_append: effAppend,
    start_issue: asc[startIdx].draw_number,
    end_issue: endIssue,
    total_cost: totalCost,
    total_prize: totalPrize,
    roi,
    win_periods: winPeriods,
    win_rate: winRate,
    avg_front_hits: round2(sumFh / testCount),
    avg_back_hits: round2(sumBh / testCount),
    max_losing_streak: maxLose,
    prize_breakdown: prizeBreakdown,
    equity_curve: equityCurve,
    details: [...details].reverse(),
  })

  return {
    id: saved.id,
    rank: 0,
    from_cache: false,
    lottery_type: lt,
    strategy_id: strat.id,
    name: strat.name,
    category: strat.category,
    tagline: strat.tagline,
    window_size: testCount,
    budget: params.budget,
    play_mode: params.play_mode,
    is_append: effAppend,
    start_issue: asc[startIdx].draw_number,
    end_issue: endIssue,
    tested_periods: testCount,
    total_cost: totalCost,
    total_prize: totalPrize,
    roi,
    win_periods: winPeriods,
    win_rate: winRate,
    avg_front_hits: round2(sumFh / testCount),
    avg_back_hits: round2(sumBh / testCount),
    max_losing_streak: maxLose,
    prize_breakdown: prizeBreakdown,
    equity_curve: equityCurve,
    duration_ms: durationMs,
    vs_monkey_roi: 0,
    beat_monkey: false,
  }
}

export async function runArenaLeaderboardOffline(req: {
  lottery_type: LotteryType
  window_size: number
  budget: number
  play_mode: PlayMode
  is_append?: boolean
  include_private?: boolean
  force_recompute?: boolean
}): Promise<ArenaLeaderboardResponse> {
  const t0 = performance.now()
  const metaList = listStrategyMetadataOffline(Boolean(req.include_private))
  const rows: ArenaLeaderboardRow[] = []
  let cacheHits = 0
  for (const m of metaList) {
    const r = await runSingleStrategyBacktestOffline({
      lottery_type: req.lottery_type,
      strategy_id: m.id,
      window_size: req.window_size,
      budget: req.budget,
      play_mode: req.play_mode,
      is_append: Boolean(req.is_append),
      force_recompute: Boolean(req.force_recompute),
    })
    if (r.from_cache) cacheHits++
    rows.push(r)
  }

  const monkey = rows.find((x) => x.strategy_id === 'random_monkey')
  const monkeyRoi = monkey?.roi ?? 0
  rows.forEach((it) => {
    it.vs_monkey_roi = round2(it.roi - monkeyRoi)
    it.beat_monkey = it.strategy_id !== 'random_monkey' && it.roi > monkeyRoi
  })
  rows.sort((a, b) => b.roi - a.roi || b.win_rate - a.win_rate || b.avg_front_hits - a.avg_front_hits)
  rows.forEach((it, i) => (it.rank = i + 1))

  return {
    lottery_type: req.lottery_type,
    window_size: rows[0]?.tested_periods ?? req.window_size,
    budget: req.budget,
    play_mode: req.play_mode,
    is_append: Boolean(req.is_append && GAME_CONFIGS[req.lottery_type].supports_append),
    start_issue: rows[0]?.start_issue ?? null,
    end_issue: rows[0]?.end_issue ?? null,
    total_strategies: rows.length,
    cache_hits: cacheHits,
    total_duration_ms: Math.round(performance.now() - t0),
    monkey_baseline: {
      roi: monkeyRoi,
      win_rate: monkey?.win_rate ?? 0,
      total_prize: monkey?.total_prize ?? 0,
      equity_curve: monkey?.equity_curve ?? [],
    },
    leaderboard: rows,
  }
}

export function getRunDetailOffline(runId: number): ArenaRunDetailResponse {
  const hit = getOfflineBacktestRuns().find((r) => r.id === runId)
  if (!hit) throw new Error('未找到回测记录')
  return hit
}

export function listArenaCacheOffline(lt?: LotteryType, budget?: number): ArenaCacheItem[] {
  return getOfflineBacktestRuns()
    .filter((r) => (!lt || r.lottery_type === lt) && (!budget || r.budget === budget))
    .map((r) => ({
      id: r.id,
      lottery_type: r.lottery_type,
      strategy_id: r.strategy_id,
      strategy_name: r.name,
      category: r.category,
      window_size: r.window_size,
      budget: r.budget,
      play_mode: r.play_mode,
      is_append: r.is_append,
      start_issue: r.start_issue,
      end_issue: r.end_issue,
      total_cost: r.total_cost,
      total_prize: r.total_prize,
      roi: r.roi,
      win_rate: r.win_rate,
      duration_ms: 1,
      created_at: new Date().toISOString().slice(0, 19),
    }))
}

export async function deleteArenaCacheOffline(id: number) {
  await deleteOfflineBacktestRun(id)
  return { success: true }
}

// ─────────────────── Next-Draw Predictor & East+West Fortune ───────────────────

export function predictNextDrawOffline(req: {
  lottery_type: LotteryType
  strategy_ids?: string[]
  weights?: Record<string, number>
  budget?: number
  play_mode?: PlayMode
  is_append?: boolean
  lock_front?: number[]
  kill_front?: number[]
  lock_back?: number[]
  kill_back?: number[]
}): ArenaPredictResponse {
  const lt = req.lottery_type
  const cfg = GAME_CONFIGS[lt]
  const asc = getDrawsAsc(lt)
  const latestIssue = asc[asc.length - 1]?.draw_number ?? '2026001'
  const nextIssue = inferNextIssue(latestIssue)
  const sched = getNextDrawInfoOffline(lt)
  const nextDate = sched.next_draw_at ? sched.next_draw_at.slice(0, 10) : new Date().toISOString().slice(0, 10)

  const chosenIds = (req.strategy_ids || ['markov', 'quant4', 'wuxing', 'bagua']).filter((s) => Boolean(STRATEGY_MAP[s]))
  if (chosenIds.length === 0) chosenIds.push('markov', 'quant4')

  const wMap: Record<string, number> = {}
  let wSum = 0
  for (const sid of chosenIds) {
    const w = Math.max(0.1, Number(req.weights?.[sid] ?? 1))
    wMap[sid] = w
    wSum += w
  }

  const fAgg = new Float64Array(cfg.front_range + 1)
  const bAgg = new Float64Array(cfg.back_range + 1)
  const fReasons: Record<number, string[]> = {}
  const bReasons: Record<number, string[]> = {}
  for (let n = 1; n <= cfg.front_range; n++) fReasons[n] = []
  for (let n = 1; n <= cfg.back_range; n++) bReasons[n] = []

  const mysticInsights: Record<string, unknown> = {}
  const summaries: ArenaPredictResponse['strategy_summaries'] = []

  for (const sid of chosenIds) {
    const strat = STRATEGY_MAP[sid]
    const res = strat.score(asc, cfg, { draw_number: nextIssue, draw_date: nextDate })
    const w = wMap[sid] / wSum
    res.front.forEach((it, idx) => {
      fAgg[it.number] += it.score * w
      if (idx < 8 && it.reason) fReasons[it.number].push(`${strat.name}: ${it.reason}`)
    })
    res.back.forEach((it, idx) => {
      bAgg[it.number] += it.score * w
      if (idx < 4 && it.reason) bReasons[it.number].push(`${strat.name}: ${it.reason}`)
    })
    if (sid === 'wuxing' || sid === 'bagua' || sid === 'zodiac' || sid === 'tarot') {
      mysticInsights[sid] = res.meta
    }
    summaries.push({
      id: sid,
      name: strat.name,
      category: strat.category,
      weight: round2(wMap[sid]),
      top_front: res.front.slice(0, cfg.front_pick).map((x) => x.number),
      top_back: res.back.slice(0, cfg.back_pick).map((x) => x.number),
      meta: res.meta,
    })
  }

  const lf = new Set(req.lock_front ?? [])
  const kf = new Set((req.kill_front ?? []).filter((n) => !lf.has(n)))
  const lb = new Set(req.lock_back ?? [])
  const kb = new Set((req.kill_back ?? []).filter((n) => !lb.has(n)))

  const fRanked = []
  for (let n = 1; n <= cfg.front_range; n++) {
    if (kf.has(n)) continue
    fRanked.push({ number: n, score: round2(fAgg[n]), sort: fAgg[n] + (lf.has(n) ? 200 : 0), locked: lf.has(n), reasons: fReasons[n].slice(0, 3) })
  }
  fRanked.sort((a, b) => b.sort - a.sort || a.number - b.number)

  const bRanked = []
  for (let n = 1; n <= cfg.back_range; n++) {
    if (kb.has(n)) continue
    bRanked.push({ number: n, score: round2(bAgg[n]), sort: bAgg[n] + (lb.has(n) ? 200 : 0), locked: lb.has(n), reasons: bReasons[n].slice(0, 3) })
  }
  bRanked.sort((a, b) => b.sort - a.sort || a.number - b.number)

  const effAppend = Boolean(req.is_append && cfg.supports_append)
  const budget = req.budget ?? 20
  const playMode = req.play_mode ?? 'auto'
  const preview = buildTicketForBudget(fRanked, bRanked, cfg, budget, playMode, effAppend)

  return {
    lottery_type: lt,
    based_on_issue: latestIssue,
    target_issue: nextIssue,
    target_draw_date: nextDate,
    selected_strategies: chosenIds,
    budget,
    play_mode: playMode,
    is_append: effAppend,
    front_scores: fRanked.map(({ number, score, locked, reasons }) => ({ number, score, locked, reasons })),
    back_scores: bRanked.map(({ number, score, locked, reasons }) => ({ number, score, locked, reasons })),
    strategy_summaries: summaries,
    mystic_insights: mysticInsights as ArenaPredictResponse['mystic_insights'],
    ticket_preview: preview,
  }
}

export function getFortuneReadingOffline(
  lt: LotteryType,
  userZodiac = 'scorpio',
  tarotSeed: string | null = null,
): FortuneResponse {
  const cfg = GAME_CONFIGS[lt]
  const asc = getDrawsAsc(lt)
  const latestIssue = asc[asc.length - 1]?.draw_number ?? '2026001'
  const nextIssue = inferNextIssue(latestIssue)
  const sched = getNextDrawInfoOffline(lt)
  const nextDate = sched.next_draw_at ? sched.next_draw_at.slice(0, 10) : new Date().toISOString().slice(0, 10)

  const pack = (res: { front: ScoredBall[]; back: ScoredBall[]; meta: Record<string, unknown> }) => {
    const lf = res.front.slice(0, cfg.front_pick).map((x) => x.number).sort((a, b) => a - b)
    const lb = res.back.slice(0, cfg.back_pick).map((x) => x.number).sort((a, b) => a - b)
    return {
      meta: res.meta,
      lucky_front: lf,
      lucky_back: lb,
      top_front: res.front.slice(0, 8).map((x) => ({ number: x.number, score: x.score, reason: x.reason })),
      top_back: res.back.slice(0, 4).map((x) => ({ number: x.number, score: x.score, reason: x.reason })),
      ticket: { scheme_type: 'single', bets: 1, cost: cfg.base_price, tickets: [{ front: lf, back: lb }] } as BudgetPlanTicket,
    }
  }

  const wx = pack(STRATEGY_MAP.wuxing.score(asc, cfg, { draw_number: nextIssue, draw_date: nextDate }))
  const bg = pack(STRATEGY_MAP.bagua.score(asc, cfg, { draw_number: nextIssue, draw_date: nextDate }))
  const zd = pack(STRATEGY_MAP.zodiac.score(asc, cfg, { draw_number: nextIssue, draw_date: nextDate, user_zodiac: userZodiac }))
  const tr = pack(STRATEGY_MAP.tarot.score(asc, cfg, { draw_number: nextIssue, draw_date: nextDate, tarot_seed: tarotSeed }))

  return {
    lottery_type: lt,
    based_on_issue: latestIssue,
    target_issue: nextIssue,
    target_draw_date: nextDate,
    all_signs: ZODIAC_SIGNS.map((z) => ({
      id: z.id,
      name: z.name,
      symbol: z.symbol,
      element: z.element,
      ruler: z.ruler,
      date_range: `${z.start[0]}.${String(z.start[1]).padStart(2, '0')}-${z.end[0]}.${String(z.end[1]).padStart(2, '0')}`,
      color: z.color,
    })),
    wuxing: wx as unknown as FortuneResponse['wuxing'],
    bagua: bg as unknown as FortuneResponse['bagua'],
    zodiac: zd as unknown as FortuneResponse['zodiac'],
    tarot: {
      ...(tr as unknown as FortuneResponse['tarot']),
      is_custom_shuffle: Boolean(tarotSeed),
      tarot_seed: tarotSeed || 'fixed',
    },
  }
}

// ─────────────────── 2~500 RMB Budget Evaluator, Custom Sandbox & Virtual Ledger ───────────────────

function calcExactWinProbs(cfg: OfflineGameConfig, fd: number, ft: number, bd: number, bt: number) {
  const table = cfg.code === 'dlt' ? GAME_CONFIGS.dlt : GAME_CONFIGS.ssq
  void table
  const fp = cfg.front_pick
  const bp = cfg.back_pick
  const needF = fp - fd
  const needB = bp - bd
  if (needF < 0 || needB < 0 || ft < needF || bt < needB) return { any_prize_pct: 0, tier_probs: {} as Record<string, number> }

  const totalF = comb(cfg.front_range, fp)
  const remF = cfg.front_range - fd - ft
  const fDist = new Map<number, number>()
  for (let hdf = 0; hdf <= Math.min(fd, fp); hdf++) {
    for (let htf = 0; htf <= Math.min(ft, fp - hdf); htf++) {
      const remD = fp - hdf - htf
      if (remD < 0 || remD > remF) continue
      const ways = comb(fd, hdf) * comb(ft, htf) * comb(remF, remD)
      const best = hdf + Math.min(needF, htf)
      fDist.set(best, (fDist.get(best) || 0) + ways / totalF)
    }
  }
  const totalB = comb(cfg.back_range, bp)
  const remB = cfg.back_range - bd - bt
  const bDist = new Map<number, number>()
  for (let hdb = 0; hdb <= Math.min(bd, bp); hdb++) {
    for (let htb = 0; htb <= Math.min(bt, bp - hdb); htb++) {
      const remD = bp - hdb - htb
      if (remD < 0 || remD > remB) continue
      const ways = comb(bd, hdb) * comb(bt, htb) * comb(remB, remD)
      const best = hdb + Math.min(needB, htb)
      bDist.set(best, (bDist.get(best) || 0) + ways / totalB)
    }
  }

  let anyP = 0
  const tierProbs: Record<string, number> = {}
  fDist.forEach((pf, fh) => {
    bDist.forEach((pb, bh) => {
      const pr = calcSinglePrize(fh, bh, cfg.code)
      if (!pr.name) return
      const pj = pf * pb
      anyP += pj
      tierProbs[pr.name] = (tierProbs[pr.name] || 0) + pj
    })
  })
  const pctMap: Record<string, number> = {}
  for (const [k, v] of Object.entries(tierProbs)) pctMap[k] = Math.round(v * 1000000) / 10000
  return { any_prize_pct: round2(anyP * 100), tier_probs: pctMap }
}

function dantuoSensitivity(cfg: OfflineGameConfig, fd: number, ft: number, bt: number, isAppend: boolean): DanTuoSensitivityRow[] {
  const needF = cfg.front_pick - fd
  const rows: DanTuoSensitivityRow[] = []
  const scenarios: [string, number][] = [
    ['胆码全中', fd],
    ['胆码错 1 枚', Math.max(0, fd - 1)],
    ['胆码错 2 枚', Math.max(0, fd - 2)],
  ]
  for (const [label, hitD] of scenarios) {
    if (hitD === fd && rows.length > 0) continue
    const bestFh = hitD + Math.min(needF, ft)
    const bestP = calcSinglePrize(bestFh, cfg.back_pick, cfg.code, isAppend)
    const typFh = hitD + Math.min(needF, Math.max(1, Math.floor(ft / 3)))
    const typBh = bt >= cfg.back_pick ? Math.min(cfg.back_pick, 1) : 0
    const typP = calcSinglePrize(typFh, typBh, cfg.code, isAppend)
    rows.push({
      scenario: label,
      dan_hits: `${hitD}/${fd}`,
      best_ceiling: bestP.name || '未中奖',
      best_amount: bestP.amount,
      typical_floor: typP.name || '未中奖',
      typical_amount: typP.amount,
    })
  }
  return rows
}

export async function evaluateBudgetOffline(req: {
  lottery_type: LotteryType
  budget: number
  strategy_ids?: string[]
  risk_level?: RiskLevel
  is_append?: boolean
  with_backtest?: boolean
  backtest_window?: number
  include_private?: boolean
  lock_front?: number[]
  kill_front?: number[]
}): Promise<BudgetEvaluateResponse> {
  const lt = req.lottery_type
  const cfg = GAME_CONFIGS[lt]
  const budget = Math.max(2, Math.min(500, req.budget))
  const riskLevel = req.risk_level || 'balanced'
  const effAppend = Boolean(req.is_append && cfg.supports_append)
  const unitPrice = effAppend ? cfg.append_price : cfg.base_price
  const maxBets = Math.max(1, Math.floor(budget / unitPrice))

  const reqIds = req.strategy_ids && req.strategy_ids.length > 0 ? req.strategy_ids : ['markov', 'quant4', 'wuxing', 'bagua']
  const priv = reqIds.length === 1 ? getPrivateOfflinePlugin(reqIds[0]) : undefined

  let targetIssue = ''
  let targetDate = ''
  let frontPool: { number: number; rank: number; score: number; reasons: string[] }[] = []
  let backPool: { number: number; rank: number; score: number; reasons: string[] }[] = []
  let mysticInsights: ArenaPredictResponse['mystic_insights'] = {}
  let selectedNames: string[] = []
  let btSid = 'quant4'

  if (priv) {
    const built = priv.buildBudgetPool(lt)
    targetIssue = built.targetIssue
    targetDate = built.targetDate
    frontPool = built.frontPool
    backPool = built.backPool
    selectedNames = [priv.meta.name]
    btSid = priv.meta.id
  } else {
    const pred = predictNextDrawOffline({
      lottery_type: lt,
      strategy_ids: reqIds,
      budget,
      play_mode: 'auto',
      is_append: effAppend,
      lock_front: req.lock_front,
      kill_front: req.kill_front,
    })
    targetIssue = pred.target_issue
    targetDate = pred.target_draw_date
    frontPool = pred.front_scores.map((x, i) => ({ number: x.number, rank: i + 1, score: x.score, reasons: x.reasons }))
    backPool = pred.back_scores.map((x, i) => ({ number: x.number, rank: i + 1, score: x.score, reasons: x.reasons }))
    mysticInsights = pred.mystic_insights
    selectedNames = pred.selected_strategies.map((id) => STRATEGY_MAP[id]?.name || id)
    btSid = pred.selected_strategies[0] || 'quant4'
  }

  const topF = frontPool.map((x) => x.number)
  const topB = backPool.map((x) => x.number)

  // Champion hint from cached local backtests
  const cachedRuns = getOfflineBacktestRuns().filter((r) => r.lottery_type === lt && r.strategy_id !== 'random_monkey')
  cachedRuns.sort((a, b) => b.roi - a.roi)
  const champ = cachedRuns[0]
    ? {
        strategy_id: cachedRuns[0].strategy_id,
        name: cachedRuns[0].name,
        roi: cachedRuns[0].roi,
        win_rate: cachedRuns[0].win_rate,
        budget: cachedRuns[0].budget,
        window_size: cachedRuns[0].window_size,
      }
    : null

  const getBt = async (pm: PlayMode) => {
    if (!req.with_backtest) return null
    const row = await runSingleStrategyBacktestOffline({
      lottery_type: lt,
      strategy_id: btSid,
      window_size: req.backtest_window ?? 100,
      budget,
      play_mode: pm,
      is_append: effAppend,
      force_recompute: false,
    })
    return {
      strategy_id: row.strategy_id,
      strategy_name: row.name,
      window_size: row.tested_periods,
      roi: row.roi,
      win_rate: row.win_rate,
      total_cost: row.total_cost,
      total_prize: row.total_prize,
      from_cache: row.from_cache,
    }
  }

  const plans: BudgetPlanItem[] = []
  const p1Base = calcExactWinProbs(cfg, 0, cfg.front_pick, 0, cfg.back_pick).any_prize_pct / 100

  if (budget < 4) {
    const sBase = buildSingleBets(topF, topB, cfg, 1, cfg.base_price)
    const btSingle = await getBt('single')
    plans.push({
      id: 'single_base',
      title: '精选单式 1 注（基本投注）',
      style: '单注精击',
      play_mode: 'single',
      is_append: false,
      assembly_rule: `直接截取前区高分榜 #1~#${cfg.front_pick} + 后区 #1~#${cfg.back_pick} 组成 1 注`,
      reason: `预算 ${budget} 元仅够 1 注，直接锁定评分榜最顶尖组合。`,
      ticket: sBase,
      cost: sBase.cost,
      bets: 1,
      utilization_pct: round2((sBase.cost / budget) * 100),
      front_coverage: cfg.front_pick,
      back_coverage: cfg.back_pick,
      any_prize_pct: round2(p1Base * 100),
      jackpot_leverage: '标准 (1.0x)',
      sensitivity: [],
      backtest: btSingle,
      recommended: !(cfg.supports_append && budget >= 3),
    })
    if (cfg.supports_append && budget >= 3) {
      const sApp = buildSingleBets(topF, topB, cfg, 1, cfg.append_price)
      plans.push({
        id: 'single_append',
        title: '精选追加单式 1 注（+80% 大奖杠杆）',
        style: '大奖杠杆',
        play_mode: 'single',
        is_append: true,
        assembly_rule: `截取前区 #1~#${cfg.front_pick} + 后区 #1~#${cfg.back_pick} 开启 3 元追加`,
        reason: '预算正好 3 元！大乐透追加仅多花 1 元，一/二等奖奖金立增 80%。',
        ticket: sApp,
        cost: 3,
        bets: 1,
        utilization_pct: 100,
        front_coverage: cfg.front_pick,
        back_coverage: cfg.back_pick,
        any_prize_pct: round2(p1Base * 100),
        jackpot_leverage: '高杠杆 (1.8x)',
        sensitivity: [],
        backtest: btSingle,
        recommended: true,
      })
    }
  } else {
    // Plan A: Multi-Single
    const sT = buildSingleBets(topF, topB, cfg, maxBets, unitPrice)
    const fCovS = new Set((sT.tickets ?? []).flatMap((t) => t.front)).size
    const bCovS = new Set((sT.tickets ?? []).flatMap((t) => t.back)).size
    const effN = sT.bets > 1 ? sT.bets ** 0.92 : 1
    plans.push({
      id: 'multi_single',
      title: `分散撒网 · ${sT.bets} 注精选单式`,
      style: '分散覆盖',
      play_mode: 'single',
      is_append: effAppend,
      assembly_rule: `从前区 #1~#${Math.min(topF.length, cfg.front_pick + 6)} 与后区高分池交错去重拆出 ${sT.bets} 注`,
      reason: `将 ¥${budget} 拆为 ${sT.bets} 注精选单式，覆盖 ${fCovS} 前 + ${bCovS} 后，无单胆失误风险。`,
      ticket: sT,
      cost: sT.cost,
      bets: sT.bets,
      utilization_pct: round2((sT.cost / budget) * 100),
      front_coverage: fCovS,
      back_coverage: bCovS,
      any_prize_pct: round2((1 - (1 - p1Base) ** effN) * 100),
      jackpot_leverage: effAppend ? '追加 1.8x' : '标准 1.0x',
      sensitivity: [],
      backtest: await getBt('single'),
      recommended: false,
    })

    // Plan B: Dan-Tuo Sniper
    const dtT = buildDantuoTicket(topF, topB, cfg, maxBets, unitPrice)
    if (dtT && dtT.front_dan && dtT.front_tuo && dtT.back_tuo) {
      const pDt = calcExactWinProbs(cfg, dtT.front_dan.length, dtT.front_tuo.length, 0, dtT.back_tuo.length)
      plans.push({
        id: 'dantuo_sniper',
        title: `核心狙击 · ${dtT.front_dan.length}胆${dtT.front_tuo.length}拖 + ${dtT.back_tuo.length}后区`,
        style: '胆拖撬动',
        play_mode: 'dantuo',
        is_append: effAppend,
        assembly_rule: `锁前区 #1~#${dtT.front_dan.length} 为胆，顺延 #${dtT.front_dan.length + 1}~#${dtT.front_dan.length + dtT.front_tuo.length} 为拖，后区取 #1~#${dtT.back_tuo.length}`,
        reason: `用 ¥${dtT.cost} 撬动 ${dtT.front_dan.length + dtT.front_tuo.length} 枚前区大包围，胆码命中时爆发力最强。`,
        ticket: dtT,
        cost: dtT.cost,
        bets: dtT.bets,
        utilization_pct: round2((dtT.cost / budget) * 100),
        front_coverage: dtT.front_dan.length + dtT.front_tuo.length,
        back_coverage: dtT.back_tuo.length,
        any_prize_pct: pDt.any_prize_pct,
        jackpot_leverage: '高杠杆 · 胆拖连中多奖',
        sensitivity: dantuoSensitivity(cfg, dtT.front_dan.length, dtT.front_tuo.length, dtT.back_tuo.length, effAppend),
        backtest: await getBt('dantuo'),
        recommended: false,
      })
    }

    // Plan C: Back/Blue Compound Recovery
    const bcT = buildCompoundTicket(topF, topB, cfg, maxBets, unitPrice, true)
    if (bcT && bcT.front && bcT.back) {
      const pBc = calcExactWinProbs(cfg, 0, bcT.front.length, 0, bcT.back.length)
      plans.push({
        id: 'back_recovery',
        title: `稳健回血 · ${bcT.front.length}+${bcT.back.length} 后区复式`,
        style: '高回血体验',
        play_mode: 'back_compound',
        is_append: effAppend,
        assembly_rule: `前区锁定 #1~#${bcT.front.length}，后区广包 #1~#${bcT.back.length} 提升小奖回血率`,
        reason: `后区覆盖多达 ${bcT.back.length} 球，单期任意奖理论概率高达 ${pBc.any_prize_pct}%。`,
        ticket: bcT,
        cost: bcT.cost,
        bets: bcT.bets,
        utilization_pct: round2((bcT.cost / budget) * 100),
        front_coverage: bcT.front.length,
        back_coverage: bcT.back.length,
        any_prize_pct: pBc.any_prize_pct,
        jackpot_leverage: effAppend ? '稳健 + 追加 1.8x' : '稳健高回血',
        sensitivity: [],
        backtest: await getBt('back_compound'),
        recommended: false,
      })
    }

    // Plan D: Front-Expanded Compound / Hybrid
    const fcT = buildCompoundTicket(topF, topB, cfg, maxBets, unitPrice, false, true)
    if (fcT && fcT.front && fcT.back) {
      const remBets = maxBets - fcT.bets
      let finalTicket: BudgetPlanTicket = fcT
      let extraCount = 0
      if (remBets > 0) {
        const extra = buildSingleBets(topF.slice(1), topB, cfg, Math.min(remBets, 6), unitPrice).tickets ?? []
        extraCount = extra.length
        if (extraCount > 0) {
          finalTicket = {
            ...fcT,
            scheme_type: 'hybrid',
            bets: fcT.bets + extraCount,
            cost: (fcT.bets + extraCount) * unitPrice,
            extra_tickets: extra,
          }
        }
      }
      const pFc = calcExactWinProbs(cfg, 0, fcT.front.length, 0, fcT.back.length)
      plans.push({
        id: 'front_compound',
        title: extraCount > 0 ? `前区复式拼单 · ${fcT.front.length}+${fcT.back.length} 复式 + ${extraCount} 注补单` : `前区大包围 · ${fcT.front.length}+${fcT.back.length} 复式`,
        style: '前区包围',
        play_mode: 'compound',
        is_append: effAppend,
        assembly_rule: `前区扩包 #1~#${fcT.front.length}、后区 #1~#${fcT.back.length}${extraCount > 0 ? `，余款自动补 ${extraCount} 注精选单式凑满预算` : ''}`,
        reason: `无胆码前提下扩展前区至 ${fcT.front.length} 球，中奖可联动收获多注叠加奖金。`,
        ticket: finalTicket,
        cost: finalTicket.cost,
        bets: finalTicket.bets,
        utilization_pct: round2((finalTicket.cost / budget) * 100),
        front_coverage: fcT.front.length,
        back_coverage: fcT.back.length,
        any_prize_pct: pFc.any_prize_pct,
        jackpot_leverage: '复式多注叠加',
        sensitivity: [],
        backtest: await getBt('compound'),
        recommended: false,
      })
    }

    // Mark recommended plan based on risk preference
    const prefId =
      riskLevel === 'conservative'
        ? 'back_recovery'
        : riskLevel === 'aggressive'
          ? 'dantuo_sniper'
          : budget >= 50
            ? 'front_compound'
            : 'dantuo_sniper'
    const rec = plans.find((p) => p.id === prefId) || plans[0]
    if (rec) rec.recommended = true
  }

  return {
    lottery_type: lt,
    target_issue: targetIssue,
    target_draw_date: targetDate,
    budget,
    risk_level: riskLevel,
    is_append: effAppend,
    selected_strategies: priv ? [priv.meta.id] : reqIds,
    selected_strategy_names: selectedNames,
    champion_hint: champ,
    number_pool: {
      front: frontPool.slice(0, 16),
      back: backPool.slice(0, 8),
      mystic_insights: mysticInsights,
    },
    plans,
  }
}

export function evaluateCustomTicketOffline(req: {
  lottery_type: LotteryType
  play_mode: 'compound' | 'dantuo'
  front_dan: number[]
  front_tuo: number[]
  back_dan: number[]
  back_tuo: number[]
  is_append?: boolean
  budget_limit?: number
  run_history_scan?: boolean
}): CustomEvaluateResponse {
  const lt = req.lottery_type
  const cfg = GAME_CONFIGS[lt]
  const unitPrice = req.is_append && cfg.supports_append ? cfg.append_price : cfg.base_price
  const budgetLimit = req.budget_limit ?? 500
  const errors: string[] = []

  const fd = req.play_mode === 'dantuo' ? Array.from(new Set(req.front_dan)) : []
  const ft = Array.from(new Set(req.front_tuo.filter((n) => !fd.includes(n))))
  const bd = req.play_mode === 'dantuo' && cfg.back_pick >= 2 ? Array.from(new Set(req.back_dan)) : []
  const bt = Array.from(new Set(req.back_tuo.filter((n) => !bd.includes(n))))

  const needF = cfg.front_pick - fd.length
  const needB = cfg.back_pick - bd.length
  if (req.play_mode === 'dantuo' && fd.length === 0) errors.push('胆拖模式至少选择 1 个前区胆码')
  if (needF < 0 || ft.length < needF) errors.push(`前区号码不足（还差 ${Math.max(0, needF - ft.length)} 个）`)
  if (needB < 0 || bt.length < needB) errors.push(`后区号码不足（还差 ${Math.max(0, needB - bt.length)} 个）`)

  const valid = errors.length === 0
  const bets = valid ? comb(ft.length, needF) * comb(bt.length, needB) : 0
  const cost = bets * unitPrice
  const probs = valid ? calcExactWinProbs(cfg, fd.length, ft.length, bd.length, bt.length) : { any_prize_pct: 0, tier_probs: {} }

  const allFront = [...fd, ...ft].sort((a, b) => a - b)
  const oddCnt = allFront.filter((n) => n % 2 === 1).length
  const wxCnt: Record<string, number> = {}
  allFront.forEach((n) => {
    const w = TAIL_WUXING[n % 10]
    wxCnt[w] = (wxCnt[w] || 0) + 1
  })
  const sched = getNextDrawInfoOffline(lt)
  const [gz] = computeGanZhiDay((sched.next_draw_at || new Date().toISOString()).slice(0, 10))

  let historyScan: CustomEvaluateResponse['history_scan'] = null
  if (valid && req.run_history_scan) {
    const { draws, total } = getDrawsDesc(lt)
    let winDraws = 0, totalPrize = 0
    const tierCounts: Record<string, number> = {}
    const recentWins: NonNullable<CustomEvaluateResponse['history_scan']>['recent_wins'] = []
    let bestWin: NonNullable<CustomEvaluateResponse['history_scan']>['best_win'] = null
    for (const d of draws) {
      const r =
        req.play_mode === 'dantuo'
          ? calcDantuoPrize(new Set(fd), new Set(ft), new Set(bd), new Set(bt), d.front_set, d.back_set, lt, Boolean(req.is_append), d.first_prize_amount, d.second_prize_amount)
          : calcCompoundPrize(new Set(ft), new Set(bt), d.front_set, d.back_set, lt, Boolean(req.is_append), d.first_prize_amount, d.second_prize_amount)
      if (r.total_amount <= 0) continue
      winDraws++
      totalPrize += r.total_amount
      for (const [k, v] of Object.entries(r.breakdown)) tierCounts[k] = (tierCounts[k] || 0) + v.count
      if (recentWins.length < 12) {
        recentWins.push({ draw_number: d.draw_number, draw_date: d.draw_date, best_prize_name: r.best_prize_name, total_amount: r.total_amount })
      }
      if (!bestWin || r.best_prize_amount > bestWin.best_prize_amount) {
        bestWin = { draw_number: d.draw_number, draw_date: d.draw_date, best_prize_name: r.best_prize_name, best_prize_amount: r.best_prize_amount, total_amount: r.total_amount }
      }
    }
    historyScan = {
      total_checked: total,
      win_draws_count: winDraws,
      win_rate: total > 0 ? round2((winDraws / total) * 100) : 0,
      total_prize: totalPrize,
      tier_counts: tierCounts,
      best_win: bestWin,
      recent_wins: recentWins,
    }
  }

  return {
    valid,
    errors,
    bets,
    cost,
    unit_price: unitPrice,
    budget_limit: budgetLimit,
    over_budget: cost > budgetLimit,
    probs,
    health: {
      sum_val: allFront.length === cfg.front_pick ? allFront.reduce((a, b) => a + b, 0) : null,
      span_val: allFront.length >= 2 ? allFront[allFront.length - 1] - allFront[0] : 0,
      odd_even: `${oddCnt}:${allFront.length - oddCnt}`,
      zone_ratio: computeZoneRatio(allFront, cfg),
      ac_val: allFront.length === cfg.front_pick ? computeAcValue(allFront) : null,
      next_ganzhi: gz,
      wuxing_counts: wxCnt,
    },
    sensitivity: valid && req.play_mode === 'dantuo' ? dantuoSensitivity(cfg, fd.length, ft.length, bt.length, Boolean(req.is_append)) : [],
    history_scan: historyScan,
  }
}

export async function settleVirtualTicketsOffline(lt?: LotteryType): Promise<{ success: boolean; settled_count: number }> {
  const all = getOfflineTickets()
  let settled = 0
  const drawLookup: Record<LotteryType, Map<string, EnrichedDraw>> = {
    ssq: new Map(getDrawsAsc('ssq').map((d) => [d.draw_number, d])),
    dlt: new Map(getDrawsAsc('dlt').map((d) => [d.draw_number, d])),
  }

  const updated = all.map((t) => {
    if (t.status !== 'pending') return t
    if (lt && t.lottery_type !== lt) return t
    const actual = drawLookup[t.lottery_type].get(t.target_issue)
    if (!actual) return t
    const ev = evaluateTicketAgainstDraw(t.ticket, actual, t.lottery_type, t.is_append)
    settled++
    return {
      ...t,
      status: 'settled' as const,
      prize_name: ev.best_prize_name,
      prize_amount: ev.total_amount,
      settled_at: new Date().toISOString().slice(0, 19),
    }
  })

  if (settled > 0) await saveOfflineTickets(updated)
  return { success: true, settled_count: settled }
}

export function getVirtualLedgerOffline(lt?: LotteryType): VirtualLedgerResponse {
  const tickets = getOfflineTickets(lt)
  const initialBalance = 2000
  const totalStaked = tickets.reduce((a, t) => a + t.cost, 0)
  const totalWon = tickets.reduce((a, t) => a + t.prize_amount, 0)
  const pendingCount = tickets.filter((t) => t.status === 'pending').length
  const settledCount = tickets.filter((t) => t.status === 'settled').length
  const winCount = tickets.filter((t) => t.status === 'settled' && t.prize_amount > 0).length

  const achievements: VirtualLedgerResponse['achievements'] = []
  if (tickets.length >= 1) achievements.push({ id: 'first_bet', label: '初入观测站', desc: '完成首笔离线模拟投注' })
  if (winCount >= 1) achievements.push({ id: 'first_win', label: '星光初现', desc: '模拟账本成功中奖' })
  if (totalWon > totalStaked && settledCount > 0) achievements.push({ id: 'net_pos', label: '跑赢概率', desc: '虚拟账本累计净盈利' })
  if (tickets.some((t) => t.source_tag.startsWith('fortune_'))) achievements.push({ id: 'mystic_fan', label: '东西方玄学家', desc: '跟单过玄学趣味排盘幸运注' })

  return {
    wallet: {
      initial_balance: initialBalance,
      total_staked: totalStaked,
      total_won: totalWon,
      current_balance: initialBalance - totalStaked + totalWon,
      net_profit: totalWon - totalStaked,
      total_tickets: tickets.length,
      pending_count: pendingCount,
      settled_count: settledCount,
      win_count: winCount,
      win_rate: settledCount > 0 ? round2((winCount / settledCount) * 100) : 0,
    },
    achievements,
    tickets,
  }
}

export async function createVirtualTicketOffline(req: {
  lottery_type: LotteryType
  target_issue: string
  source_tag: string
  play_mode: string
  is_append: boolean
  ticket: BudgetPlanTicket
  bets: number
  cost: number
  note?: string
}): Promise<VirtualTicketItem> {
  const item: VirtualTicketItem = {
    id: getNextTicketId(),
    lottery_type: req.lottery_type,
    target_issue: req.target_issue,
    source_tag: req.source_tag || 'budget',
    play_mode: req.play_mode || 'single',
    is_append: Boolean(req.is_append),
    ticket: req.ticket,
    bets: req.bets,
    cost: req.cost,
    status: 'pending',
    prize_name: '',
    prize_amount: 0,
    note: req.note || '',
    created_at: new Date().toISOString().slice(0, 19),
    settled_at: null,
  }
  const existing = getOfflineTickets()
  await saveOfflineTickets([item, ...existing])
  await settleVirtualTicketsOffline(req.lottery_type)
  return getOfflineTickets().find((x) => x.id === item.id) || item
}

export async function deleteVirtualTicketOffline(id: number) {
  const next = getOfflineTickets().filter((t) => t.id !== id)
  await saveOfflineTickets(next)
  return { success: true }
}

// ─────────────────── Three.js 3D Observatory Dataset ───────────────────

function percentile(sorted: number[], q: number): number {
  if (sorted.length === 0) return 0
  return sorted[Math.max(0, Math.min(sorted.length - 1, Math.round((sorted.length - 1) * q)))]
}

export function get3dLabDatasetOffline(lt: LotteryType, periods = 100): ThreeLabDatasetResponse {
  const cfg = GAME_CONFIGS[lt]
  const { draws: allDesc, total: totalAll } = getDrawsDesc(lt)
  const effPeriods = !periods || periods <= 0 || periods >= totalAll ? totalAll : periods
  const winDesc = allDesc.slice(0, effPeriods)

  const fCurMiss: Record<number, number> = {}
  const bCurMiss: Record<number, number> = {}
  for (let i = 0; i < allDesc.length; i++) {
    for (const n of allDesc[i].front) if (fCurMiss[n] === undefined) fCurMiss[n] = i
    for (const n of allDesc[i].back) if (bCurMiss[n] === undefined) bCurMiss[n] = i
  }
  for (let n = 1; n <= cfg.front_range; n++) if (fCurMiss[n] === undefined) fCurMiss[n] = totalAll
  for (let n = 1; n <= cfg.back_range; n++) if (bCurMiss[n] === undefined) bCurMiss[n] = totalAll

  const sliceSpecs: [string, string, number][] = [
    ['10', '近10期', Math.min(10, totalAll)],
    ['30', '近30期', Math.min(30, totalAll)],
    ['100', '近100期', Math.min(100, totalAll)],
    ['all', `全部(${totalAll}期)`, totalAll],
  ]

  const buildTerrain = (zone: 'front' | 'back', range: number, pick: number, curMiss: Record<number, number>) => {
    const theo = pick / range
    const perRates: Record<number, number[]> = {}
    for (let n = 1; n <= range; n++) perRates[n] = []
    const slices = sliceSpecs.map(([key, label, len]) => {
      const sub = allDesc.slice(0, len)
      const cnt = new Int32Array(range + 1)
      for (const d of sub) for (const n of zone === 'front' ? d.front : d.back) cnt[n]++
      const bars = []
      for (let n = 1; n <= range; n++) {
        const c = cnt[n]
        const rate = len > 0 ? c / len : 0
        const hr = rate / theo
        const avgM = (len - c) / Math.max(c, 1)
        const cm = curMiss[n]
        perRates[n].push(hr)
        bars.push({
          number: n,
          count: c,
          rate_pct: Math.round(rate * 1000) / 10,
          heat_ratio: round2(hr),
          current_miss: cm,
          desire_index: round2(cm / Math.max(avgM, 0.5)),
        })
      }
      return { key, label, periods: len, bars }
    })

    const profiles: Record<number, ThreeLabDatasetResponse['terrain']['front']['profiles'][number]> = {}
    for (let n = 1; n <= range; n++) {
      const [r10, r30, r100, rall] = perRates[n]
      const cm = curMiss[n]
      const tag =
        r10 >= 1.45 && r30 >= 1.2
          ? '持续炽热脊线'
          : r10 >= 1.45 && r100 <= 0.95
            ? '近期骤然回暖'
            : cm >= Math.round((range / pick) * 2.2)
              ? '超期深冷断崖'
              : r30 <= 0.65
                ? '阶段偏冷蓄势'
                : '温态均衡波动'
      profiles[n] = { number: n, current_miss: cm, trend_tag: tag, heat_10: round2(r10), heat_30: round2(r30), heat_100: round2(r100), heat_all: round2(rall) }
    }
    return { range, theoretical_rate_pct: Math.round(theo * 1000) / 10, slices, profiles }
  }

  // Galaxy
  const winCnt = new Int32Array(cfg.front_range + 1)
  const stride = cfg.front_range + 1
  const pairCnt = new Int32Array(stride * stride)
  const pairMiss = new Int32Array(stride * stride).fill(effPeriods)
  for (let i = 0; i < winDesc.length; i++) {
    const f = winDesc[i].front
    for (let a = 0; a < f.length; a++) {
      winCnt[f[a]]++
      for (let b = a + 1; b < f.length; b++) {
        const k = f[a] * stride + f[b]
        pairCnt[k]++
        if (pairMiss[k] === effPeriods) pairMiss[k] = i
      }
    }
  }

  // Deterministic Fibonacci-sphere layout
  const golden = Math.PI * (3 - Math.sqrt(5))
  const pos: [number, number, number][] = Array.from({ length: cfg.front_range + 1 }, () => [0, 0, 0])
  for (let i = 0; i < cfg.front_range; i++) {
    const n = i + 1
    const y = 1 - (i / Math.max(cfg.front_range - 1, 1)) * 2
    const rs = Math.sqrt(Math.max(0, 1 - y * y))
    const th = golden * i
    pos[n] = [Math.cos(th) * rs * 7.2, y * 6.3, Math.sin(th) * rs * 7.2]
  }

  const adj: Record<number, { number: number; count: number; miss: number; pct: number }[]> = {}
  for (let n = 1; n <= cfg.front_range; n++) adj[n] = []
  const edges: { a: number; b: number; count: number; pct: number; miss: number }[] = []
  for (let a = 1; a <= cfg.front_range; a++) {
    for (let b = a + 1; b <= cfg.front_range; b++) {
      const k = a * stride + b
      const c = pairCnt[k]
      const m = pairMiss[k]
      const pct = effPeriods > 0 ? round2((c / effPeriods) * 100) : 0
      edges.push({ a, b, count: c, pct, miss: m })
      adj[a].push({ number: b, count: c, miss: m, pct })
      adj[b].push({ number: a, count: c, miss: m, pct })
    }
  }
  const hotSorted = [...edges].sort((x, y) => y.count - x.count || x.miss - y.miss)
  const coldSorted = [...edges].sort((x, y) => x.count - y.count || y.miss - x.miss)
  const maxPC = hotSorted[0]?.count || 1
  const minPC = coldSorted[0]?.count || 0
  const maxColdMiss = Math.max(1, ...coldSorted.slice(0, 110).map((e) => e.miss))

  const tiers = assignTiers(
    Array.from({ length: cfg.front_range }, (_, i) => ({ number: i + 1, count: winCnt[i + 1], current_miss: fCurMiss[i + 1] })),
    'front',
    lt,
  )

  const galaxyNodes = Array.from({ length: cfg.front_range }, (_, i) => {
    const n = i + 1
    const c = winCnt[n]
    const cm = fCurMiss[n]
    const avgM = (effPeriods - c) / Math.max(c, 1)
    return {
      number: n,
      x: Math.round(pos[n][0] * 1000) / 1000,
      y: Math.round(pos[n][1] * 1000) / 1000,
      z: Math.round(pos[n][2] * 1000) / 1000,
      count: c,
      pct: effPeriods > 0 ? Math.round((c / effPeriods) * 1000) / 10 : 0,
      current_miss: cm,
      desire_index: round2(cm / Math.max(avgM, 0.5)),
      tier: tiers[n] || 'warm',
      top_hot_partners: [...adj[n]].sort((a, b) => b.count - a.count || a.miss - b.miss).slice(0, 5),
      top_cold_partners: [...adj[n]].sort((a, b) => a.count - b.count || b.miss - a.miss).slice(0, 5),
    }
  })

  // Phase Cube
  const cubeAsc = [...winDesc.slice(0, Math.min(effPeriods, 360))].reverse()
  const sums = cubeAsc.map((d) => d.sum_val).sort((a, b) => a - b)
  const spans = cubeAsc.map((d) => d.span_val).sort((a, b) => a - b)
  const acs = cubeAsc.map((d) => d.ac_val).sort((a, b) => a - b)
  const sumP10 = percentile(sums, 0.1), sumP90 = percentile(sums, 0.9)
  const spanP10 = percentile(spans, 0.1), spanP90 = percentile(spans, 0.9)
  const acP10 = percentile(acs, 0.1), acP90 = percentile(acs, 0.9)
  const inCore = (s: number, sp: number, ac: number) => s >= sumP10 && s <= sumP90 && sp >= spanP10 && sp <= spanP90 && ac >= acP10 && ac <= acP90

  let inCoreCnt = 0
  const points = cubeAsc.map((d) => {
    const ic = inCore(d.sum_val, d.span_val, d.ac_val)
    if (ic) inCoreCnt++
    return {
      draw_number: d.draw_number,
      draw_date: d.draw_date,
      front: d.front,
      back: d.back,
      sum_val: d.sum_val,
      span_val: d.span_val,
      ac_val: d.ac_val,
      odd_count: d.odd_count,
      odd_even: `${d.odd_count}:${cfg.front_pick - d.odd_count}`,
      zone_ratio: d.zone_ratio,
      in_core: ic,
    }
  })

  const pred = predictNextDrawOffline({ lottery_type: lt, strategy_ids: ['markov', 'quant4', 'wuxing', 'bagua'], budget: 2, play_mode: 'single' })
  const pF = pred.front_scores.slice(0, cfg.front_pick).map((x) => x.number).sort((a, b) => a - b)
  const pB = pred.back_scores.slice(0, cfg.back_pick).map((x) => x.number).sort((a, b) => a - b)
  const pSum = pF.reduce((a, b) => a + b, 0)
  const pSpan = pF[pF.length - 1] - pF[0]
  const pAc = computeAcValue(pF)
  const pOdd = pF.filter((n) => n % 2 === 1).length

  return {
    lottery_type: lt,
    total_draws: totalAll,
    analyzed_periods: effPeriods,
    latest_draw_number: allDesc[0]?.draw_number ?? '',
    latest_draw_date: allDesc[0]?.draw_date ?? '',
    front_range: cfg.front_range,
    front_pick: cfg.front_pick,
    back_range: cfg.back_range,
    back_pick: cfg.back_pick,
    terrain: {
      front: buildTerrain('front', cfg.front_range, cfg.front_pick, fCurMiss),
      back: buildTerrain('back', cfg.back_range, cfg.back_pick, bCurMiss),
    },
    galaxy: {
      analyzed_periods: effPeriods,
      max_pair_count: maxPC,
      min_pair_count: minPC,
      nodes: galaxyNodes,
      hot_edges: hotSorted.slice(0, 120).filter((e) => e.count > 0).map((e) => ({ ...e, strength: Math.round((e.count / maxPC) * 1000) / 1000 })),
      cold_edges: coldSorted.slice(0, 110).map((e) => ({
        ...e,
        strength: Math.round(((1 - (e.count - minPC) / Math.max(maxPC - minPC, 1)) * 0.55 + (e.miss / maxColdMiss) * 0.45) * 1000) / 1000,
      })),
    },
    phase_cube: {
      analyzed_periods: points.length,
      axes: {
        sum: { min: Math.min(sums[0] ?? 20, pSum), max: Math.max(sums[sums.length - 1] ?? 180, pSum), avg: round2(sums.reduce((a, b) => a + b, 0) / Math.max(sums.length, 1)), p10: sumP10, p90: sumP90 },
        span: { min: Math.min(spans[0] ?? 5, pSpan), max: Math.max(spans[spans.length - 1] ?? 34, pSpan), avg: round2(spans.reduce((a, b) => a + b, 0) / Math.max(spans.length, 1)), p10: spanP10, p90: spanP90 },
        ac: { min: Math.min(acs[0] ?? 0, pAc), max: Math.max(acs[acs.length - 1] ?? 10, pAc), avg: round2(acs.reduce((a, b) => a + b, 0) / Math.max(acs.length, 1)), p10: acP10, p90: acP90 },
      },
      core_coverage_pct: points.length > 0 ? Math.round((inCoreCnt / points.length) * 1000) / 10 : 0,
      latest_beacon: points[points.length - 1] ?? null,
      prediction_beacon: {
        target_issue: pred.target_issue,
        target_draw_date: pred.target_draw_date,
        front: pF,
        back: pB,
        sum_val: pSum,
        span_val: pSpan,
        ac_val: pAc,
        odd_count: pOdd,
        odd_even: `${pOdd}:${cfg.front_pick - pOdd}`,
        zone_ratio: computeZoneRatio(pF, cfg),
        in_core: inCore(pSum, pSpan, pAc),
      },
      points,
    },
  }
}
