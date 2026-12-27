import type { AppSettings, LotteryType } from '../types'

export interface OfflineGameConfig {
  code: LotteryType
  name: string
  short_name: string
  front_range: number
  front_pick: number
  back_range: number
  back_pick: number
  front_big_threshold: number
  zone_bounds: [number, number][]
  front_hot_count: number
  front_second_hot_count: number
  front_warm_count: number
  front_second_cold_count: number
  front_cold_count: number
  back_hot_count: number
  back_warm_count: number
  back_cold_count: number
  draw_weekdays: number[] // Python weekday: Mon=0 .. Sun=6
  draw_hour: number
  draw_minute: number
  sync_hour: number
  sync_minute: number
  base_price: number
  supports_append: boolean
  append_price: number
}

export const GAME_CONFIGS: Record<LotteryType, OfflineGameConfig> = {
  ssq: {
    code: 'ssq',
    name: '双色球',
    short_name: 'SSQ',
    front_range: 33,
    front_pick: 6,
    back_range: 16,
    back_pick: 1,
    front_big_threshold: 17,
    zone_bounds: [
      [1, 11],
      [12, 22],
      [23, 33],
    ],
    front_hot_count: 5,
    front_second_hot_count: 9,
    front_warm_count: 5,
    front_second_cold_count: 9,
    front_cold_count: 5,
    back_hot_count: 3,
    back_warm_count: 10,
    back_cold_count: 3,
    draw_weekdays: [1, 3, 6],
    draw_hour: 21,
    draw_minute: 15,
    sync_hour: 21,
    sync_minute: 30,
    base_price: 2,
    supports_append: false,
    append_price: 2,
  },
  dlt: {
    code: 'dlt',
    name: '超级大乐透',
    short_name: 'DLT',
    front_range: 35,
    front_pick: 5,
    back_range: 12,
    back_pick: 2,
    front_big_threshold: 18,
    zone_bounds: [
      [1, 12],
      [13, 24],
      [25, 35],
    ],
    front_hot_count: 5,
    front_second_hot_count: 10,
    front_warm_count: 5,
    front_second_cold_count: 10,
    front_cold_count: 5,
    back_hot_count: 3,
    back_warm_count: 6,
    back_cold_count: 3,
    draw_weekdays: [0, 2, 5],
    draw_hour: 21,
    draw_minute: 25,
    sync_hour: 21,
    sync_minute: 30,
    base_price: 2,
    supports_append: true,
    append_price: 3,
  },
}

export const SSQ_PRIZES: Record<string, [string, number]> = {
  '6,1': ['一等奖', 5_000_000],
  '6,0': ['二等奖', 200_000],
  '5,1': ['三等奖', 3_000],
  '5,0': ['四等奖', 200],
  '4,1': ['四等奖', 200],
  '4,0': ['五等奖', 10],
  '3,1': ['五等奖', 10],
  '2,1': ['六等奖', 5],
  '1,1': ['六等奖', 5],
  '0,1': ['六等奖', 5],
}

export const DLT_PRIZES: Record<string, [string, number]> = {
  '5,2': ['一等奖', 5_000_000],
  '5,1': ['二等奖', 150_000],
  '5,0': ['三等奖', 10_000],
  '4,2': ['三等奖', 10_000],
  '4,1': ['四等奖', 3_000],
  '4,0': ['五等奖', 200],
  '3,2': ['五等奖', 200],
  '3,1': ['六等奖', 15],
  '2,2': ['六等奖', 15],
  '3,0': ['七等奖', 5],
  '2,1': ['七等奖', 5],
  '1,2': ['七等奖', 5],
  '0,2': ['七等奖', 5],
}

export const DEFAULT_OFFLINE_SETTINGS: AppSettings = {
  enable_private_plugins: false,
  enable_3d_effects: true,
  default_budget: 20,
  default_window: 100,
  auto_sync_on_startup: true,
}

export type RawSeedTuple = [
  string, // draw_number
  string, // draw_date YYYY-MM-DD
  number[], // front
  number[], // back
  number, // sales
  number, // pool
  number, // p1_cnt
  number, // p1_amt
  number, // p2_cnt
  number, // p2_amt
]

export interface EnrichedDraw {
  lottery_type: LotteryType
  draw_number: string
  draw_date: string
  front: number[]
  back: number[]
  front_set: Set<number>
  back_set: Set<number>
  sales_amount: number
  prize_pool: number
  first_prize_count: number
  first_prize_amount: number
  second_prize_count: number
  second_prize_amount: number
  sum_val: number
  span_val: number
  odd_count: number
  big_count: number
  ac_val: number
  consecutive_count: number
  repeat_count: number
  zone_ratio: string
  ganzhi_day: string
  wuxing_day: string
}

const HEAVENLY_STEMS = ['甲', '乙', '丙', '丁', '戊', '己', '庚', '辛', '壬', '癸']
const EARTHLY_BRANCHES = ['子', '丑', '寅', '卯', '辰', '巳', '午', '未', '申', '酉', '戌', '亥']
const STEM_WUXING = ['木', '木', '火', '火', '土', '土', '金', '金', '水', '水']
const BRANCH_WUXING = ['水', '土', '木', '木', '土', '火', '火', '土', '金', '金', '土', '水']
const ANCHOR_UTC_MS = Date.UTC(1900, 0, 1)

export function parseIsoDateParts(iso: string): [number, number, number] {
  const [y, m, d] = iso.split('-').map((x) => parseInt(x, 10) || 1)
  return [y, m, d]
}

export function daysSinceAnchor(iso: string): number {
  const [y, m, d] = parseIsoDateParts(iso)
  return Math.round((Date.UTC(y, m - 1, d) - ANCHOR_UTC_MS) / 86_400_000)
}

export function computeGanZhiDay(isoDate: string): [string, string] {
  const diff = daysSinceAnchor(isoDate)
  const idx = (((10 + diff) % 60) + 60) % 60
  const s = idx % 10
  const b = idx % 12
  return [HEAVENLY_STEMS[s] + EARTHLY_BRANCHES[b], STEM_WUXING[s] + BRANCH_WUXING[b]]
}

export function computeAcValue(nums: number[]): number {
  const s = [...nums].sort((a, b) => a - b)
  const diffs = new Set<number>()
  for (let i = 0; i < s.length; i++) {
    for (let j = i + 1; j < s.length; j++) {
      diffs.add(s[j] - s[i])
    }
  }
  return Math.max(0, diffs.size - (s.length - 1))
}

export function computeZoneRatio(nums: number[], cfg: OfflineGameConfig): string {
  const counts = cfg.zone_bounds.map(([lo, hi]) => {
    let c = 0
    for (const n of nums) if (n >= lo && n <= hi) c++
    return c
  })
  return counts.join(':')
}

export function enrichDrawList(lt: LotteryType, rawAsc: RawSeedTuple[]): EnrichedDraw[] {
  const cfg = GAME_CONFIGS[lt]
  const sorted = [...rawAsc].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
  const out: EnrichedDraw[] = []
  let prevFront = new Set<number>()

  for (const r of sorted) {
    const front = [...r[2]].sort((a, b) => a - b)
    const back = [...r[3]].sort((a, b) => a - b)
    const frontSet = new Set(front)
    const backSet = new Set(back)
    const sumVal = front.reduce((acc, v) => acc + v, 0)
    const spanVal = front.length > 0 ? front[front.length - 1] - front[0] : 0
    let oddCnt = 0
    let bigCnt = 0
    for (const n of front) {
      if (n % 2 === 1) oddCnt++
      if (n >= cfg.front_big_threshold) bigCnt++
    }
    let consec = 0
    for (let i = 0; i < front.length - 1; i++) {
      if (front[i + 1] - front[i] === 1) consec++
    }
    let repeat = 0
    for (const n of front) if (prevFront.has(n)) repeat++
    const [gz, wx] = computeGanZhiDay(r[1])

    out.push({
      lottery_type: lt,
      draw_number: r[0],
      draw_date: r[1],
      front,
      back,
      front_set: frontSet,
      back_set: backSet,
      sales_amount: r[4] || 0,
      prize_pool: r[5] || 0,
      first_prize_count: r[6] || 0,
      first_prize_amount: r[7] || 0,
      second_prize_count: r[8] || 0,
      second_prize_amount: r[9] || 0,
      sum_val: sumVal,
      span_val: spanVal,
      odd_count: oddCnt,
      big_count: bigCnt,
      ac_val: computeAcValue(front),
      consecutive_count: consec,
      repeat_count: repeat,
      zone_ratio: computeZoneRatio(front, cfg),
      ganzhi_day: gz,
      wuxing_day: wx,
    })
    prevFront = frontSet
  }
  return out
}

export function comb(n: number, k: number): number {
  if (k < 0 || k > n) return 0
  if (k === 0 || k === n) return 1
  const kk = Math.min(k, n - k)
  let res = 1
  for (let i = 1; i <= kk; i++) {
    res = (res * (n - kk + i)) / i
  }
  return Math.round(res)
}

export function combinations<T>(arr: T[], k: number): T[][] {
  const out: T[][] = []
  const buf: T[] = []
  function dfs(start: number) {
    if (buf.length === k) {
      out.push([...buf])
      return
    }
    for (let i = start; i <= arr.length - (k - buf.length); i++) {
      buf.push(arr[i])
      dfs(i + 1)
      buf.pop()
    }
  }
  if (k >= 0 && k <= arr.length) dfs(0)
  return out
}

export function hashString32(str: string): number {
  let h = 2166136261 >>> 0
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i)
    h = Math.imul(h, 16777619) >>> 0
  }
  return h >>> 0
}

/** Deterministic Mulberry32 PRNG seeded by string */
export function makeSeededRng(seedStr: string): () => number {
  let a = hashString32(seedStr) || 1
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export function getNextDrawInfoOffline(lt: LotteryType) {
  const cfg = GAME_CONFIGS[lt]
  const now = new Date()
  const weekdayNames = ['周一', '周二', '周三', '周四', '周五', '周六', '周日']
  const toPyDay = (d: Date) => (d.getDay() + 6) % 7 // JS Sun=0 -> Py Sun=6

  let nextDraw: Date | null = null
  let nextSync: Date | null = null

  for (let offset = 0; offset < 8; offset++) {
    const cand = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset)
    if (!cfg.draw_weekdays.includes(toPyDay(cand))) continue
    const dDt = new Date(cand.getFullYear(), cand.getMonth(), cand.getDate(), cfg.draw_hour, cfg.draw_minute, 0)
    const sDt = new Date(cand.getFullYear(), cand.getMonth(), cand.getDate(), cfg.sync_hour, cfg.sync_minute, 0)
    if (!nextDraw && dDt > now) nextDraw = dDt
    if (!nextSync && sDt > now) nextSync = sDt
    if (nextDraw && nextSync) break
  }

  const fmtIso = (d: Date | null) => {
    if (!d) return null
    const pad = (x: number) => String(x).padStart(2, '0')
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:00`
  }

  return {
    is_draw_day_today: cfg.draw_weekdays.includes(toPyDay(now)),
    schedule_label: `每${cfg.draw_weekdays.map((w) => weekdayNames[w]).join(' / ')} ${String(cfg.draw_hour).padStart(2, '0')}:${String(cfg.draw_minute).padStart(2, '0')} 开奖`,
    sync_rule_label: `开奖日 ${String(cfg.sync_hour).padStart(2, '0')}:${String(cfg.sync_minute).padStart(2, '0')} 离线可手动刷新`,
    next_draw_at: fmtIso(nextDraw),
    next_sync_at: fmtIso(nextSync),
  }
}

export function inferNextIssue(latestIssue: string): string {
  const digits = latestIssue.replace(/\D/g, '')
  if (!digits) return 'NEXT'
  return String(parseInt(digits, 10) + 1).padStart(digits.length, '0')
}

export function round2(v: number): number {
  return Math.round(v * 100) / 100
}
