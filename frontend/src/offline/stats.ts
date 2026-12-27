import type {
  ComboStatsResponse,
  DrawItem,
  DrawsPageResponse,
  HotColdTier,
  LotteryType,
  PartnerAnalysisResponse,
  PrizeCheckResponse,
  SingleNumberStat,
  SingleStatsResponse,
  TrendMatrixResponse,
} from '../types'
import { comb, combinations, GAME_CONFIGS, round2, type EnrichedDraw } from './config'
import { calcCompoundPrize } from './prizes'
import { getDrawsDesc } from './storage'

export function toDrawItem(d: EnrichedDraw): DrawItem {
  const cfg = GAME_CONFIGS[d.lottery_type]
  return {
    lottery_type: d.lottery_type,
    draw_number: d.draw_number,
    draw_date: d.draw_date,
    front_numbers: d.front,
    back_numbers: d.back,
    sales_amount: d.sales_amount,
    prize_pool: d.prize_pool,
    first_prize_count: d.first_prize_count,
    first_prize_amount: d.first_prize_amount,
    second_prize_count: d.second_prize_count,
    second_prize_amount: d.second_prize_amount,
    sum_val: d.sum_val,
    span_val: d.span_val,
    odd_count: d.odd_count,
    odd_even_ratio: `${d.odd_count}:${cfg.front_pick - d.odd_count}`,
    big_count: d.big_count,
    big_small_ratio: `${d.big_count}:${cfg.front_pick - d.big_count}`,
    ac_val: d.ac_val,
    consecutive_count: d.consecutive_count,
    repeat_count: d.repeat_count,
    zone_ratio: d.zone_ratio,
    ganzhi_day: d.ganzhi_day,
    wuxing_day: d.wuxing_day,
    data_source: 'offline_seed',
  }
}

export function assignTiers(
  items: { number: number; count: number; current_miss: number }[],
  zone: 'front' | 'back',
  lt: LotteryType,
): Record<number, HotColdTier> {
  const cfg = GAME_CONFIGS[lt]
  const ranked = [...items].sort(
    (a, b) => b.count - a.count || a.current_miss - b.current_miss || a.number - b.number,
  )
  const map: Record<number, HotColdTier> = {}
  if (zone === 'front') {
    const c1 = cfg.front_hot_count
    const c2 = c1 + cfg.front_second_hot_count
    const c3 = c2 + cfg.front_warm_count
    const c4 = c3 + cfg.front_second_cold_count
    ranked.forEach((it, idx) => {
      map[it.number] =
        idx < c1 ? 'hot' : idx < c2 ? 'second_hot' : idx < c3 ? 'warm' : idx < c4 ? 'second_cold' : 'cold'
    })
  } else {
    const c1 = cfg.back_hot_count
    const c2 = c1 + cfg.back_warm_count
    ranked.forEach((it, idx) => {
      map[it.number] = idx < c1 ? 'hot' : idx < c2 ? 'warm' : 'cold'
    })
  }
  return map
}

export function getDrawsPageOffline(params: URLSearchParams): DrawsPageResponse {
  const lt = (params.get('lottery_type') as LotteryType) || 'ssq'
  const page = Math.max(1, parseInt(params.get('page') || '1', 10))
  const pageSize = Math.max(5, Math.min(100, parseInt(params.get('page_size') || '20', 10)))
  const drawNumber = (params.get('draw_number') || '').trim()
  const dateFrom = (params.get('date_from') || '').trim()
  const dateTo = (params.get('date_to') || '').trim()
  const incFront = (params.get('include_front') || '')
    .match(/\d+/g)
    ?.map((x) => parseInt(x, 10)) ?? []
  const incBack = (params.get('include_back') || '')
    .match(/\d+/g)
    ?.map((x) => parseInt(x, 10)) ?? []
  const sumMin = params.get('sum_min') ? parseInt(params.get('sum_min')!, 10) : null
  const sumMax = params.get('sum_max') ? parseInt(params.get('sum_max')!, 10) : null

  const { draws } = getDrawsDesc(lt)
  const filtered = draws.filter((d) => {
    if (drawNumber && !d.draw_number.includes(drawNumber)) return false
    if (dateFrom && d.draw_date < dateFrom) return false
    if (dateTo && d.draw_date > dateTo) return false
    if (sumMin !== null && !Number.isNaN(sumMin) && d.sum_val < sumMin) return false
    if (sumMax !== null && !Number.isNaN(sumMax) && d.sum_val > sumMax) return false
    for (const n of incFront) if (!d.front_set.has(n)) return false
    for (const n of incBack) if (!d.back_set.has(n)) return false
    return true
  })

  const total = filtered.length
  const totalPages = Math.max(1, Math.ceil(total / pageSize))
  const start = (page - 1) * pageSize
  return {
    lottery_type: lt,
    total,
    page,
    page_size: pageSize,
    total_pages: totalPages,
    items: filtered.slice(start, start + pageSize).map(toDrawItem),
  }
}

export function getSingleStatsOffline(lt: LotteryType, periods: number): SingleStatsResponse {
  const cfg = GAME_CONFIGS[lt]
  const { draws, total } = getDrawsDesc(lt, periods)
  const analyzed = draws.length

  const buildZone = (zone: 'front' | 'back', range: number): SingleNumberStat[] => {
    const items: SingleNumberStat[] = []
    for (let n = 1; n <= range; n++) {
      let count = 0
      let firstIdx = -1
      let maxMiss = 0
      let curGap = 0
      let maxStreak = 0
      let runStreak = 0
      let curStreak = 0
      let curStreakActive = true

      // draws is DESC (index 0 = latest)
      for (let i = 0; i < analyzed; i++) {
        const hit = zone === 'front' ? draws[i].front_set.has(n) : draws[i].back_set.has(n)
        if (hit) {
          count++
          if (firstIdx === -1) firstIdx = i
          if (curGap > maxMiss) maxMiss = curGap
          curGap = 0
          runStreak++
          if (runStreak > maxStreak) maxStreak = runStreak
          if (curStreakActive) curStreak++
        } else {
          curGap++
          runStreak = 0
          curStreakActive = false
        }
      }
      if (curGap > maxMiss) maxMiss = curGap
      const curMiss = firstIdx === -1 ? analyzed : firstIdx
      const avgMiss = count > 0 ? round2((analyzed - count) / count) : analyzed
      const desire = round2(curMiss / Math.max(avgMiss, 0.5))

      items.push({
        number: n,
        count,
        pct: analyzed > 0 ? round2((count / analyzed) * 100) : 0,
        current_miss: curMiss,
        max_miss: maxMiss,
        avg_miss: avgMiss,
        desire_index: desire,
        current_streak: curStreak,
        max_streak: maxStreak,
        last_draw_number: firstIdx !== -1 ? draws[firstIdx].draw_number : null,
        last_draw_date: firstIdx !== -1 ? draws[firstIdx].draw_date : null,
        tier: 'warm',
      })
    }
    const tiers = assignTiers(items, zone, lt)
    items.forEach((it) => {
      it.tier = tiers[it.number] ?? 'warm'
    })
    return items
  }

  const front = buildZone('front', cfg.front_range)
  const back = buildZone('back', cfg.back_range)

  // Pattern distributions
  const bucketCounts = (map: Map<string, number>, sortKeys?: (a: [string, number], b: [string, number]) => number) => {
    const arr = Array.from(map.entries())
    if (sortKeys) arr.sort(sortKeys)
    return arr.map(([label, count]) => ({
      label,
      count,
      pct: analyzed > 0 ? round2((count / analyzed) * 100) : 0,
    }))
  }

  const sumMap = new Map<string, number>()
  const spanMap = new Map<string, number>()
  const oeMap = new Map<string, number>()
  const bsMap = new Map<string, number>()
  const zoneMap = new Map<string, number>()
  const acMap = new Map<string, number>()
  const conMap = new Map<string, number>()
  const repMap = new Map<string, number>()
  const wxMap = new Map<string, number>()
  const sums: number[] = []
  let spanSum = 0

  for (const d of draws) {
    sums.push(d.sum_val)
    spanSum += d.span_val
    const sb = Math.floor(d.sum_val / 15) * 15
    const sLbl = `${sb}~${sb + 14}`
    sumMap.set(sLbl, (sumMap.get(sLbl) || 0) + 1)

    const spb = Math.floor(d.span_val / 5) * 5
    const spLbl = `${spb}~${spb + 4}`
    spanMap.set(spLbl, (spanMap.get(spLbl) || 0) + 1)

    const oe = `${d.odd_count}:${cfg.front_pick - d.odd_count}`
    oeMap.set(oe, (oeMap.get(oe) || 0) + 1)
    const bs = `${d.big_count}:${cfg.front_pick - d.big_count}`
    bsMap.set(bs, (bsMap.get(bs) || 0) + 1)
    zoneMap.set(d.zone_ratio, (zoneMap.get(d.zone_ratio) || 0) + 1)
    const acLbl = `AC ${d.ac_val}`
    acMap.set(acLbl, (acMap.get(acLbl) || 0) + 1)
    const cLbl = `${d.consecutive_count}组`
    conMap.set(cLbl, (conMap.get(cLbl) || 0) + 1)
    const rLbl = `${d.repeat_count}枚`
    repMap.set(rLbl, (repMap.get(rLbl) || 0) + 1)
    const stemWx = d.wuxing_day.charAt(0) || '土'
    wxMap.set(stemWx, (wxMap.get(stemWx) || 0) + 1)
  }

  sums.sort((a, b) => a - b)
  const p10 = sums.length > 0 ? sums[Math.floor((sums.length - 1) * 0.1)] : 0
  const p90 = sums.length > 0 ? sums[Math.floor((sums.length - 1) * 0.9)] : 0

  const byHot = [...front].sort((a, b) => b.count - a.count || a.current_miss - b.current_miss)
  const byCold = [...front].sort((a, b) => a.count - b.count || b.current_miss - a.current_miss)
  const byOver = [...front].sort((a, b) => b.current_miss - a.current_miss || b.desire_index - a.desire_index)
  const bHot = [...back].sort((a, b) => b.count - a.count || a.current_miss - b.current_miss)
  const bOver = [...back].sort((a, b) => b.current_miss - a.current_miss)

  return {
    lottery_type: lt,
    total_draws: total,
    analyzed_periods: analyzed,
    latest_draw_number: draws[0]?.draw_number ?? null,
    latest_draw_date: draws[0]?.draw_date ?? null,
    expected_front_count: round2((analyzed * cfg.front_pick) / cfg.front_range),
    expected_back_count: round2((analyzed * cfg.back_pick) / cfg.back_range),
    front,
    back,
    highlights: {
      front_hottest: byHot.slice(0, 6),
      front_coldest: byCold.slice(0, 6),
      front_overdue: byOver.slice(0, 6),
      back_hottest: bHot.slice(0, 4),
      back_overdue: bOver.slice(0, 4),
    },
    patterns: {
      summary: {
        avg_sum: analyzed > 0 ? round2(sums.reduce((a, b) => a + b, 0) / analyzed) : 0,
        sum_core_80: [p10, p90],
        avg_span: analyzed > 0 ? round2(spanSum / analyzed) : 0,
      },
      sum_buckets: bucketCounts(sumMap, (a, b) => parseInt(a[0], 10) - parseInt(b[0], 10)),
      span_buckets: bucketCounts(spanMap, (a, b) => parseInt(a[0], 10) - parseInt(b[0], 10)),
      odd_even: bucketCounts(oeMap, (a, b) => b[1] - a[1]),
      big_small: bucketCounts(bsMap, (a, b) => b[1] - a[1]),
      zone_ratio: bucketCounts(zoneMap, (a, b) => b[1] - a[1]).slice(0, 10),
      ac_val: bucketCounts(acMap, (a, b) => parseInt(a[0].slice(3), 10) - parseInt(b[0].slice(3), 10)),
      consecutive: bucketCounts(conMap, (a, b) => parseInt(a[0], 10) - parseInt(b[0], 10)),
      repeat: bucketCounts(repMap, (a, b) => parseInt(a[0], 10) - parseInt(b[0], 10)),
      wuxing_stem: bucketCounts(wxMap, (a, b) => b[1] - a[1]),
    },
  }
}

export function getComboStatsOffline(params: URLSearchParams): ComboStatsResponse {
  const lt = (params.get('lottery_type') as LotteryType) || 'ssq'
  const cfg = GAME_CONFIGS[lt]
  const size = Math.max(2, Math.min(6, parseInt(params.get('size') || '2', 10)))
  const zone = ((params.get('zone') || 'front') as 'front' | 'back' | 'cross')
  const periods = parseInt(params.get('periods') || '100', 10)
  const sortBy = (params.get('sort_by') || 'count') as 'count' | 'miss'
  const sortOrder = (params.get('sort_order') || 'desc') as 'desc' | 'asc'
  const includeZero = params.get('include_zero') === 'true'
  const page = Math.max(1, parseInt(params.get('page') || '1', 10))
  const pageSize = Math.max(5, Math.min(100, parseInt(params.get('page_size') || '25', 10)))

  const filterNums = (params.get('filter_numbers') || '')
    .match(/\d+/g)
    ?.map((x) => parseInt(x, 10)) ?? []
  const filterBack = (params.get('filter_back') || '')
    .match(/\d+/g)
    ?.map((x) => parseInt(x, 10)) ?? []

  const { draws, total } = getDrawsDesc(lt, periods)
  const analyzed = draws.length

  // Tiers
  const single = getSingleStatsOffline(lt, periods)
  const frontTiers: Record<number, HotColdTier> = {}
  const backTiers: Record<number, HotColdTier> = {}
  single.front.forEach((x) => (frontTiers[x.number] = x.tier))
  single.back.forEach((x) => (backTiers[x.number] = x.tier))

  const cntMap = new Map<string, { numbers: number[]; count: number; firstIdx: number }>()
  const supportsZeroFill = (zone === 'front' && size <= 3) || (zone === 'back' && size === 2) || zone === 'cross'

  if (zone === 'cross') {
    for (let i = 0; i < analyzed; i++) {
      const d = draws[i]
      for (const f of d.front) {
        for (const b of d.back) {
          const key = `${f}-${b}`
          const cur = cntMap.get(key)
          if (!cur) cntMap.set(key, { numbers: [f, b], count: 1, firstIdx: i })
          else cur.count++
        }
      }
    }
    if (includeZero) {
      for (let f = 1; f <= cfg.front_range; f++) {
        for (let b = 1; b <= cfg.back_range; b++) {
          const key = `${f}-${b}`
          if (!cntMap.has(key)) cntMap.set(key, { numbers: [f, b], count: 0, firstIdx: analyzed })
        }
      }
    }
  } else {
    const effSize = zone === 'back' ? Math.min(size, cfg.back_pick) : Math.min(size, cfg.front_pick)
    for (let i = 0; i < analyzed; i++) {
      const arr = zone === 'front' ? draws[i].front : draws[i].back
      if (arr.length < effSize) continue
      for (const c of combinations(arr, effSize)) {
        const key = c.join(',')
        const cur = cntMap.get(key)
        if (!cur) cntMap.set(key, { numbers: c, count: 1, firstIdx: i })
        else cur.count++
      }
    }
    if (includeZero && supportsZeroFill) {
      const maxN = zone === 'front' ? cfg.front_range : cfg.back_range
      const pool = Array.from({ length: maxN }, (_, i) => i + 1)
      for (const c of combinations(pool, effSize)) {
        const key = c.join(',')
        if (!cntMap.has(key)) cntMap.set(key, { numbers: c, count: 0, firstIdx: analyzed })
      }
    }
  }

  let items = Array.from(cntMap.values())
  if (zone === 'cross') {
    if (filterNums.length > 0) items = items.filter((it) => filterNums.includes(it.numbers[0]))
    if (filterBack.length > 0) items = items.filter((it) => filterBack.includes(it.numbers[1]))
  } else if (filterNums.length > 0) {
    items = items.filter((it) => filterNums.every((fn) => it.numbers.includes(fn)))
  }

  items.sort((a, b) => {
    const dir = sortOrder === 'desc' ? -1 : 1
    if (sortBy === 'count') {
      if (a.count !== b.count) return (a.count - b.count) * dir
      return (b.firstIdx - a.firstIdx) * dir
    } else {
      if (a.firstIdx !== b.firstIdx) return (a.firstIdx - b.firstIdx) * dir
      return (b.count - a.count) * dir
    }
  })

  const totalItems = items.length
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize))
  const start = (page - 1) * pageSize
  const theoSpace =
    zone === 'cross'
      ? cfg.front_range * cfg.back_range
      : comb(zone === 'front' ? cfg.front_range : cfg.back_range, size)

  return {
    lottery_type: lt,
    zone,
    size,
    analyzed_periods: analyzed,
    total_draws: total,
    theoretical_space: theoSpace,
    supports_zero_fill: supportsZeroFill,
    total: totalItems,
    page,
    page_size: pageSize,
    total_pages: totalPages,
    tiers: { front: frontTiers, back: backTiers },
    items: items.slice(start, start + pageSize).map((it) => ({
      numbers: it.numbers,
      count: it.count,
      pct: analyzed > 0 ? round2((it.count / analyzed) * 100) : 0,
      current_miss: it.firstIdx,
      last_draw_number: it.firstIdx < analyzed ? draws[it.firstIdx].draw_number : null,
      last_draw_date: it.firstIdx < analyzed ? draws[it.firstIdx].draw_date : null,
      cond_prob: null,
    })),
  }
}

export function getPartnerAnalysisOffline(
  lt: LotteryType,
  selectedFront: number[],
  periods: number,
): PartnerAnalysisResponse {
  const cfg = GAME_CONFIGS[lt]
  const cleanSeed = Array.from(
    new Set(selectedFront.filter((n) => n >= 1 && n <= cfg.front_range)),
  ).sort((a, b) => a - b)
  const seedSet = new Set(cleanSeed)
  const { draws, total } = getDrawsDesc(lt, periods)
  const analyzed = draws.length

  const matchedIdx: number[] = []
  for (let i = 0; i < analyzed; i++) {
    if (cleanSeed.every((n) => draws[i].front_set.has(n))) {
      matchedIdx.push(i)
    }
  }
  const groupCount = matchedIdx.length
  const groupMiss = groupCount > 0 ? matchedIdx[0] : analyzed

  const fCnt = new Map<number, number>()
  const fFirst = new Map<number, number>()
  const bCnt = new Map<number, number>()
  const bFirst = new Map<number, number>()

  for (const idx of matchedIdx) {
    const d = draws[idx]
    for (const n of d.front) {
      if (seedSet.has(n)) continue
      fCnt.set(n, (fCnt.get(n) || 0) + 1)
      if (!fFirst.has(n)) fFirst.set(n, idx)
    }
    for (const bn of d.back) {
      bCnt.set(bn, (bCnt.get(bn) || 0) + 1)
      if (!bFirst.has(bn)) bFirst.set(bn, idx)
    }
  }

  const frontPartners = []
  for (let n = 1; n <= cfg.front_range; n++) {
    if (seedSet.has(n)) continue
    const cnt = fCnt.get(n) || 0
    const idx = fFirst.get(n)
    frontPartners.push({
      number: n,
      co_count: cnt,
      cond_prob: groupCount > 0 ? round2((cnt / groupCount) * 100) : 0,
      current_miss: idx !== undefined ? idx : analyzed,
      last_draw_number: idx !== undefined ? draws[idx].draw_number : null,
      last_draw_date: idx !== undefined ? draws[idx].draw_date : null,
    })
  }
  frontPartners.sort((a, b) => b.co_count - a.co_count || a.current_miss - b.current_miss || a.number - b.number)

  const backPartners = []
  for (let bn = 1; bn <= cfg.back_range; bn++) {
    const cnt = bCnt.get(bn) || 0
    const idx = bFirst.get(bn)
    backPartners.push({
      number: bn,
      co_count: cnt,
      cond_prob: groupCount > 0 ? round2((cnt / groupCount) * 100) : 0,
      current_miss: idx !== undefined ? idx : analyzed,
      last_draw_number: idx !== undefined ? draws[idx].draw_number : null,
      last_draw_date: idx !== undefined ? draws[idx].draw_date : null,
    })
  }
  backPartners.sort((a, b) => b.co_count - a.co_count || a.current_miss - b.current_miss || a.number - b.number)

  return {
    lottery_type: lt,
    analyzed_periods: analyzed,
    total_draws: total,
    selected_front: cleanSeed,
    group_stats: {
      count: groupCount,
      pct: analyzed > 0 ? round2((groupCount / analyzed) * 100) : 0,
      current_miss: groupMiss,
      last_draw_number: groupCount > 0 ? draws[matchedIdx[0]].draw_number : null,
      last_draw_date: groupCount > 0 ? draws[matchedIdx[0]].draw_date : null,
    },
    front_partners: frontPartners,
    back_partners: backPartners,
    recent_matched_draws: matchedIdx.slice(0, 10).map((idx) => ({
      draw_number: draws[idx].draw_number,
      draw_date: draws[idx].draw_date,
      front_numbers: draws[idx].front,
      back_numbers: draws[idx].back,
    })),
  }
}

export function getTrendMatrixOffline(lt: LotteryType, periods = 50): TrendMatrixResponse {
  const cfg = GAME_CONFIGS[lt]
  const eff = Math.max(10, Math.min(200, periods))
  const { draws, total } = getDrawsDesc(lt, eff)
  const asc = [...draws].reverse()

  const fMiss = new Array(cfg.front_range + 1).fill(0)
  const bMiss = new Array(cfg.back_range + 1).fill(0)
  const fHits = new Array(cfg.front_range + 1).fill(0)
  const bHits = new Array(cfg.back_range + 1).fill(0)
  const fMax = new Array(cfg.front_range + 1).fill(0)
  const bMax = new Array(cfg.back_range + 1).fill(0)

  let prevFront = new Set<number>()
  const rows = asc.map((d) => {
    const consec = new Set<number>()
    for (let i = 0; i < d.front.length - 1; i++) {
      if (d.front[i + 1] - d.front[i] === 1) {
        consec.add(d.front[i])
        consec.add(d.front[i + 1])
      }
    }
    const repeat = d.front.filter((n) => prevFront.has(n))
    const fCells: number[] = []
    for (let n = 1; n <= cfg.front_range; n++) {
      if (d.front_set.has(n)) {
        fMiss[n] = 0
        fHits[n]++
        fCells.push(0)
      } else {
        fMiss[n]++
        if (fMiss[n] > fMax[n]) fMax[n] = fMiss[n]
        fCells.push(fMiss[n])
      }
    }
    const bCells: number[] = []
    for (let n = 1; n <= cfg.back_range; n++) {
      if (d.back_set.has(n)) {
        bMiss[n] = 0
        bHits[n]++
        bCells.push(0)
      } else {
        bMiss[n]++
        if (bMiss[n] > bMax[n]) bMax[n] = bMiss[n]
        bCells.push(bMiss[n])
      }
    }
    prevFront = d.front_set
    return {
      draw_number: d.draw_number,
      draw_date: d.draw_date,
      front_numbers: d.front,
      back_numbers: d.back,
      front_cells: fCells,
      back_cells: bCells,
      consecutive_numbers: Array.from(consec).sort((a, b) => a - b),
      repeat_numbers: repeat,
      sum_val: d.sum_val,
      span_val: d.span_val,
      odd_even: `${d.odd_count}:${cfg.front_pick - d.odd_count}`,
    }
  })

  return {
    lottery_type: lt,
    total_draws: total,
    analyzed_periods: rows.length,
    front_range: cfg.front_range,
    back_range: cfg.back_range,
    rows,
    summary: {
      front_hits: fHits.slice(1),
      front_max_miss: fMax.slice(1),
      front_current_miss: fMiss.slice(1),
      back_hits: bHits.slice(1),
      back_max_miss: bMax.slice(1),
      back_current_miss: bMiss.slice(1),
    },
  }
}

export function checkHistoryPrizeOffline(
  lt: LotteryType,
  frontNumbers: number[],
  backNumbers: number[],
  isAppend = false,
): PrizeCheckResponse {
  const cfg = GAME_CONFIGS[lt]
  const fSet = new Set(frontNumbers.filter((n) => n >= 1 && n <= cfg.front_range))
  const bSet = new Set(backNumbers.filter((n) => n >= 1 && n <= cfg.back_range))
  if (fSet.size < cfg.front_pick || bSet.size < cfg.back_pick) {
    throw new Error(`至少选择 ${cfg.front_pick} 个前区号与 ${cfg.back_pick} 个后区号`)
  }
  const bets = comb(fSet.size, cfg.front_pick) * comb(bSet.size, cfg.back_pick)
  const unitPrice = isAppend && cfg.supports_append ? cfg.append_price : cfg.base_price
  const costPerDraw = bets * unitPrice

  const { draws, total } = getDrawsDesc(lt)
  const wins: PrizeCheckResponse['wins'] = []
  const tierCounts: Record<string, number> = {}
  let totalPrize = 0
  let bestWin: PrizeCheckResponse['best_win'] = null

  for (const d of draws) {
    const res = calcCompoundPrize(
      fSet,
      bSet,
      d.front_set,
      d.back_set,
      lt,
      isAppend,
      d.first_prize_amount,
      d.second_prize_amount,
    )
    if (res.total_amount <= 0) continue
    totalPrize += res.total_amount
    for (const [name, detail] of Object.entries(res.breakdown)) {
      tierCounts[name] = (tierCounts[name] || 0) + detail.count
    }
    wins.push({
      draw_number: d.draw_number,
      draw_date: d.draw_date,
      actual_front: d.front,
      actual_back: d.back,
      front_hits: res.front_hits,
      back_hits: res.back_hits,
      best_prize_name: res.best_prize_name,
      total_amount: res.total_amount,
      breakdown: res.breakdown,
    })
    if (
      !bestWin ||
      res.best_prize_amount > bestWin.best_prize_amount ||
      (res.best_prize_amount === bestWin.best_prize_amount && res.total_amount > bestWin.total_amount)
    ) {
      bestWin = {
        draw_number: d.draw_number,
        draw_date: d.draw_date,
        best_prize_name: res.best_prize_name,
        best_prize_amount: res.best_prize_amount,
        total_amount: res.total_amount,
        front_hits: res.front_hits,
        back_hits: res.back_hits,
      }
    }
  }

  const totalCostIfAll = costPerDraw * total
  return {
    lottery_type: lt,
    front_numbers: Array.from(fSet).sort((a, b) => a - b),
    back_numbers: Array.from(bSet).sort((a, b) => a - b),
    bets,
    cost_per_draw: costPerDraw,
    total_checked: total,
    win_draws_count: wins.length,
    win_rate: total > 0 ? round2((wins.length / total) * 100) : 0,
    total_prize: totalPrize,
    total_cost_if_all: totalCostIfAll,
    roi: totalCostIfAll > 0 ? round2(((totalPrize - totalCostIfAll) / totalCostIfAll) * 100) : 0,
    tier_counts: tierCounts,
    best_win: bestWin,
    wins: wins.slice(0, 120),
  }
}
