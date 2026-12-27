import type { LotteryType } from '../types'
import { comb, DLT_PRIZES, GAME_CONFIGS, SSQ_PRIZES } from './config'

export function calcSinglePrize(
  frontHits: number,
  backHits: number,
  lotteryType: LotteryType,
  isAppend = false,
  actualFirstPrize = 0,
  actualSecondPrize = 0,
): { name: string; amount: number } {
  const table = lotteryType === 'dlt' ? DLT_PRIZES : SSQ_PRIZES
  const info = table[`${frontHits},${backHits}`]
  if (!info) return { name: '', amount: 0 }
  const [name, fallbackAmt] = info
  let amount = fallbackAmt
  if (name === '一等奖' && actualFirstPrize > 0) amount = actualFirstPrize
  else if (name === '二等奖' && actualSecondPrize > 0) amount = actualSecondPrize

  if (lotteryType === 'dlt' && isAppend && (name === '一等奖' || name === '二等奖')) {
    amount = Math.floor(amount * 1.8)
  }
  return { name, amount }
}

export function calcCompoundPrize(
  ticketFront: Set<number>,
  ticketBack: Set<number>,
  actualFront: Set<number>,
  actualBack: Set<number>,
  lotteryType: LotteryType,
  isAppend = false,
  actualFirstPrize = 0,
  actualSecondPrize = 0,
) {
  const cfg = GAME_CONFIGS[lotteryType]
  const nF = ticketFront.size
  const nB = ticketBack.size
  let kF = 0
  for (const n of ticketFront) if (actualFront.has(n)) kF++
  let kB = 0
  for (const n of ticketBack) if (actualBack.has(n)) kB++

  const breakdown: Record<string, { count: number; amount: number }> = {}
  let totalAmount = 0
  let bestName = ''
  let bestAmount = 0

  for (let fh = 0; fh <= Math.min(kF, cfg.front_pick); fh++) {
    const fWays = comb(kF, fh) * comb(nF - kF, cfg.front_pick - fh)
    if (fWays === 0) continue
    for (let bh = 0; bh <= Math.min(kB, cfg.back_pick); bh++) {
      const bWays = comb(kB, bh) * comb(nB - kB, cfg.back_pick - bh)
      if (bWays === 0) continue
      const pr = calcSinglePrize(fh, bh, lotteryType, isAppend, actualFirstPrize, actualSecondPrize)
      if (!pr.name) continue
      const cnt = fWays * bWays
      const amt = cnt * pr.amount
      totalAmount += amt
      if (!breakdown[pr.name]) breakdown[pr.name] = { count: 0, amount: 0 }
      breakdown[pr.name].count += cnt
      breakdown[pr.name].amount += amt
      if (pr.amount > bestAmount) {
        bestAmount = pr.amount
        bestName = pr.name
      }
    }
  }

  return {
    front_hits: kF,
    back_hits: kB,
    total_amount: totalAmount,
    best_prize_name: bestName,
    best_prize_amount: bestAmount,
    breakdown,
  }
}

export function calcDantuoPrize(
  frontDan: Set<number>,
  frontTuo: Set<number>,
  backDan: Set<number>,
  backTuo: Set<number>,
  actualFront: Set<number>,
  actualBack: Set<number>,
  lotteryType: LotteryType,
  isAppend = false,
  actualFirstPrize = 0,
  actualSecondPrize = 0,
) {
  const cfg = GAME_CONFIGS[lotteryType]
  const needF = cfg.front_pick - frontDan.size
  const needB = cfg.back_pick - backDan.size
  if (needF < 0 || needB < 0 || frontTuo.size < needF || backTuo.size < needB) {
    return {
      dan_front_hits: 0,
      tuo_front_hits: 0,
      best_front_hits: 0,
      best_back_hits: 0,
      total_amount: 0,
      best_prize_name: '',
      best_prize_amount: 0,
      breakdown: {} as Record<string, { count: number; amount: number }>,
    }
  }

  let dfHits = 0
  for (const n of frontDan) if (actualFront.has(n)) dfHits++
  let tfHits = 0
  for (const n of frontTuo) if (actualFront.has(n)) tfHits++
  let dbHits = 0
  for (const n of backDan) if (actualBack.has(n)) dbHits++
  let tbHits = 0
  for (const n of backTuo) if (actualBack.has(n)) tbHits++

  const breakdown: Record<string, { count: number; amount: number }> = {}
  let totalAmount = 0
  let bestName = ''
  let bestAmount = 0

  for (let tfH = 0; tfH <= Math.min(tfHits, needF); tfH++) {
    const fWays = comb(tfHits, tfH) * comb(frontTuo.size - tfHits, needF - tfH)
    if (fWays === 0) continue
    const fh = dfHits + tfH
    for (let tbH = 0; tbH <= Math.min(tbHits, needB); tbH++) {
      const bWays = comb(tbHits, tbH) * comb(backTuo.size - tbHits, needB - tbH)
      if (bWays === 0) continue
      const bh = dbHits + tbH
      const pr = calcSinglePrize(fh, bh, lotteryType, isAppend, actualFirstPrize, actualSecondPrize)
      if (!pr.name) continue
      const cnt = fWays * bWays
      const amt = cnt * pr.amount
      totalAmount += amt
      if (!breakdown[pr.name]) breakdown[pr.name] = { count: 0, amount: 0 }
      breakdown[pr.name].count += cnt
      breakdown[pr.name].amount += amt
      if (pr.amount > bestAmount) {
        bestAmount = pr.amount
        bestName = pr.name
      }
    }
  }

  return {
    dan_front_hits: dfHits,
    tuo_front_hits: tfHits,
    best_front_hits: dfHits + Math.min(tfHits, needF),
    best_back_hits: dbHits + Math.min(tbHits, needB),
    total_amount: totalAmount,
    best_prize_name: bestName,
    best_prize_amount: bestAmount,
    breakdown,
  }
}
