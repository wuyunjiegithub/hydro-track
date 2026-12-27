export type LotteryType = 'ssq' | 'dlt'

export type NavTab =
  | 'overview'
  | 'archive'
  | 'lab'
  | 'arena'
  | 'budget'
  | `plugin:${string}`

export type HotColdTier = 'hot' | 'second_hot' | 'warm' | 'second_cold' | 'cold'

export interface DrawItem {
  id?: number
  lottery_type?: LotteryType
  draw_number: string
  draw_date: string
  front_numbers: number[]
  back_numbers: number[]
  sales_amount: number
  prize_pool: number
  first_prize_count: number
  first_prize_amount: number
  second_prize_count: number
  second_prize_amount: number
  third_prize_count?: number
  third_prize_amount?: number
  sum_val: number
  span_val: number
  odd_count: number
  odd_even_ratio?: string
  big_count: number
  big_small_ratio?: string
  ac_val: number
  consecutive_count: number
  repeat_count: number
  zone_ratio: string
  ganzhi_day: string
  wuxing_day: string
  data_source?: string
}

export interface ScheduleInfo {
  is_draw_day_today: boolean
  schedule_label: string
  sync_rule_label: string
  next_draw_at: string | null
  next_sync_at: string | null
}

export interface SyncLogItem {
  id: number
  lottery_type: LotteryType
  trigger: string
  mode: string
  source: string
  inserted: number
  updated: number
  total_after: number
  status: string
  message: string
  duration_ms: number
  created_at: string
}

export interface GameStatusInfo {
  code: LotteryType
  name: string
  short_name: string
  front_range: number
  front_pick: number
  back_range: number
  back_pick: number
  supports_append: boolean
  base_price: number
  append_price: number
  total_draws: number
  earliest_draw_number: string | null
  earliest_draw_date: string | null
  latest_draw: DrawItem | null
  schedule: ScheduleInfo
  last_sync: Omit<SyncLogItem, 'id' | 'lottery_type' | 'total_after'> | null
}

export interface AppSettings {
  enable_private_plugins: boolean
  enable_3d_effects: boolean
  default_budget: number
  default_window: number
  auto_sync_on_startup: boolean
  [key: string]: unknown
}

export interface SystemStatus {
  database: {
    path: string
    size_kb: number
  }
  lan_ip: string
  sync_runtime: {
    is_syncing: boolean
    current_lottery: LotteryType | null
    current_mode: string | null
    message: string
    started_at: string | null
    last_finished_at: string | null
  }
  settings: AppSettings
  private_plugins?: { id: string; name: string; tagline: string }[]
  games: Record<LotteryType, GameStatusInfo>
}

export interface DrawsPageResponse {
  lottery_type: LotteryType
  total: number
  page: number
  page_size: number
  total_pages: number
  items: DrawItem[]
}

/* ────────── Statistics Types ────────── */

export interface SingleNumberStat {
  number: number
  count: number
  pct: number
  current_miss: number
  max_miss: number
  avg_miss: number
  desire_index: number
  current_streak: number
  max_streak: number
  last_draw_number: string | null
  last_draw_date: string | null
  tier: HotColdTier
}

export interface DistBucket {
  label: string
  count: number
  pct: number
}

export interface PatternDistributions {
  summary?: {
    avg_sum: number
    sum_core_80: [number, number]
    avg_span: number
  }
  sum_buckets?: DistBucket[]
  span_buckets?: DistBucket[]
  odd_even?: DistBucket[]
  big_small?: DistBucket[]
  zone_ratio?: DistBucket[]
  ac_val?: DistBucket[]
  consecutive?: DistBucket[]
  repeat?: DistBucket[]
  wuxing_stem?: DistBucket[]
}

export interface SingleStatsResponse {
  lottery_type: LotteryType
  total_draws: number
  analyzed_periods: number
  latest_draw_number: string | null
  latest_draw_date: string | null
  expected_front_count: number
  expected_back_count: number
  front: SingleNumberStat[]
  back: SingleNumberStat[]
  highlights: {
    front_hottest: SingleNumberStat[]
    front_coldest: SingleNumberStat[]
    front_overdue: SingleNumberStat[]
    back_hottest: SingleNumberStat[]
    back_overdue: SingleNumberStat[]
  }
  patterns: PatternDistributions
}

export interface ComboItem {
  numbers: number[]
  count: number
  pct: number
  current_miss: number
  last_draw_number: string | null
  last_draw_date: string | null
  cond_prob: number | null
}

export interface ComboStatsResponse {
  lottery_type: LotteryType
  zone: 'front' | 'back' | 'cross'
  size: number
  analyzed_periods: number
  total_draws: number
  theoretical_space: number
  supports_zero_fill: boolean
  total: number
  page: number
  page_size: number
  total_pages: number
  tiers?: {
    front: Record<number, HotColdTier>
    back: Record<number, HotColdTier>
  }
  items: ComboItem[]
}

export interface PartnerItem {
  number: number
  co_count: number
  cond_prob: number
  current_miss: number
  last_draw_number: string | null
  last_draw_date: string | null
}

export interface PartnerAnalysisResponse {
  lottery_type: LotteryType
  analyzed_periods: number
  total_draws: number
  selected_front: number[]
  group_stats: {
    count: number
    pct: number
    current_miss: number
    last_draw_number: string | null
    last_draw_date: string | null
  }
  front_partners: PartnerItem[]
  back_partners: PartnerItem[]
  recent_matched_draws: {
    draw_number: string
    draw_date: string
    front_numbers: number[]
    back_numbers: number[]
  }[]
}

export interface TrendRow {
  draw_number: string
  draw_date: string
  front_numbers: number[]
  back_numbers: number[]
  front_cells: number[]
  back_cells: number[]
  consecutive_numbers: number[]
  repeat_numbers: number[]
  sum_val: number
  span_val: number
  odd_even: string
}

export interface TrendMatrixResponse {
  lottery_type: LotteryType
  total_draws: number
  analyzed_periods: number
  front_range: number
  back_range: number
  rows: TrendRow[]
  summary: {
    front_hits: number[]
    front_max_miss: number[]
    front_current_miss: number[]
    back_hits: number[]
    back_max_miss: number[]
    back_current_miss: number[]
  }
}

export interface PrizeCheckWinItem {
  draw_number: string
  draw_date: string
  actual_front: number[]
  actual_back: number[]
  front_hits: number
  back_hits: number
  best_prize_name: string
  total_amount: number
  breakdown: Record<string, { count: number; amount: number }>
}

export interface PrizeCheckResponse {
  lottery_type: LotteryType
  front_numbers: number[]
  back_numbers: number[]
  bets: number
  cost_per_draw: number
  total_checked: number
  win_draws_count: number
  win_rate: number
  total_prize: number
  total_cost_if_all: number
  roi: number
  tier_counts: Record<string, number>
  best_win: {
    draw_number: string
    draw_date: string
    best_prize_name: string
    best_prize_amount: number
    total_amount: number
    front_hits: number
    back_hits: number
  } | null
  wins: PrizeCheckWinItem[]
}

/* ────────── Algorithm Arena & Prediction Types ────────── */

export type StrategyCategory = 'stat' | 'math' | 'mystic' | 'baseline' | 'personal'
export type PlayMode = 'auto' | 'single' | 'compound' | 'dantuo' | 'back_compound'

export interface StrategyMeta {
  id: string
  name: string
  category: StrategyCategory
  tagline: string
  description: string
}

export interface EquityPoint {
  draw_number: string
  cum_cost: number
  cum_prize: number
  net: number
}

export interface ArenaLeaderboardRow {
  id: number
  rank: number
  from_cache: boolean
  lottery_type: LotteryType
  strategy_id: string
  name: string
  category: StrategyCategory
  tagline: string
  window_size: number
  budget: number
  play_mode: string
  is_append: boolean
  start_issue: string
  end_issue: string
  tested_periods: number
  total_cost: number
  total_prize: number
  roi: number
  win_periods: number
  win_rate: number
  avg_front_hits: number
  avg_back_hits: number
  max_losing_streak: number
  prize_breakdown: Record<string, number>
  equity_curve: EquityPoint[]
  duration_ms: number
  vs_monkey_roi: number
  beat_monkey: boolean
}

export interface ArenaLeaderboardResponse {
  lottery_type: LotteryType
  window_size: number
  budget: number
  play_mode: PlayMode
  is_append: boolean
  start_issue: string | null
  end_issue: string | null
  total_strategies: number
  cache_hits: number
  total_duration_ms: number
  monkey_baseline: {
    roi: number
    win_rate: number
    total_prize: number
    equity_curve: EquityPoint[]
  }
  leaderboard: ArenaLeaderboardRow[]
}

export interface ArenaTicketPayload {
  scheme_type: string
  bets: number
  cost: number
  tickets?: { front: number[]; back: number[] }[]
  front?: number[]
  back?: number[]
  front_dan?: number[]
  front_tuo?: number[]
  back_tuo?: number[]
}

export interface ArenaRunDetailResponse {
  id: number
  lottery_type: LotteryType
  strategy_id: string
  name: string
  category: StrategyCategory
  tagline: string
  window_size: number
  budget: number
  play_mode: string
  is_append: boolean
  start_issue: string
  end_issue: string
  total_cost: number
  total_prize: number
  roi: number
  win_periods: number
  win_rate: number
  avg_front_hits: number
  avg_back_hits: number
  max_losing_streak: number
  prize_breakdown: Record<string, number>
  equity_curve: EquityPoint[]
  details: {
    draw_number: string
    scheme_type: string
    ticket: ArenaTicketPayload
    actual_front: number[]
    actual_back: number[]
    cost: number
    bets: number
    best_front_hits: number
    best_back_hits: number
    prize_name: string
    prize_amount: number
  }[]
}

export interface ArenaCacheItem {
  id: number
  lottery_type: LotteryType
  strategy_id: string
  strategy_name: string
  category: StrategyCategory
  window_size: number
  budget: number
  play_mode: string
  is_append: boolean
  start_issue: string
  end_issue: string
  total_cost: number
  total_prize: number
  roi: number
  win_rate: number
  duration_ms: number
  created_at: string | null
}

export interface ArenaPredictResponse {
  lottery_type: LotteryType
  based_on_issue: string
  target_issue: string
  target_draw_date: string
  selected_strategies: string[]
  budget: number
  play_mode: PlayMode
  is_append: boolean
  front_scores: {
    number: number
    score: number
    locked: boolean
    reasons: string[]
  }[]
  back_scores: {
    number: number
    score: number
    locked: boolean
    reasons: string[]
  }[]
  strategy_summaries: {
    id: string
    name: string
    category: StrategyCategory
    weight: number
    top_front: number[]
    top_back: number[]
    meta: Record<string, unknown>
  }[]
  mystic_insights: {
    wuxing?: {
      target_date: string
      ganzhi_day: string
      wuxing_day: string
      prosperous_wuxing: string[]
      yinyang_note: string
    }
    bagua?: {
      target_date: string
      target_issue: string
      upper_trigram: string
      lower_trigram: string
      main_hexagram: string
      hu_hexagram: string
      changed_hexagram: string
      moving_line: number
      brief: string
    }
    zodiac?: {
      target_date: string
      sun_sign: ZodiacSignFull
      active_sign: ZodiacSignFull
      element_harmony: boolean
      lunar: LunarPhaseInfo
      wealth_stars: number
      lucky_color: string
      lucky_tails: number[]
      motto: string
    }
    tarot?: {
      target_date: string
      target_issue: string
      spread: TarotCardItem[]
      overall_energy: string
    }
  }
  ticket_preview: ArenaTicketPayload
}

export interface StrategyExplainResponse {
  strategy_id: string
  name: string
  category: StrategyCategory
  plain_english: string
  formulas: { label: string; expr: string }[]
  steps: string[]
  live_example: {
    title: string
    sample_ball: number
    lines: string[]
  }
  pros: string
  limitations: string
}

/* ────────── Budget Evaluator, Custom Ticket Builder & Virtual Ledger Types ────────── */

export type RiskLevel = 'conservative' | 'balanced' | 'aggressive'

export interface DanTuoSensitivityRow {
  scenario: string
  dan_hits: string
  best_ceiling: string
  best_amount: number
  typical_floor: string
  typical_amount: number
}

export interface BudgetPlanTicket extends ArenaTicketPayload {
  extra_tickets?: { front: number[]; back: number[] }[]
}

export interface BudgetPlanItem {
  id: string
  title: string
  style: string
  play_mode: string
  is_append: boolean
  assembly_rule: string
  reason: string
  ticket: BudgetPlanTicket
  cost: number
  bets: number
  utilization_pct: number
  front_coverage: number
  back_coverage: number
  any_prize_pct: number
  jackpot_leverage: string
  sensitivity: DanTuoSensitivityRow[]
  backtest: {
    strategy_id: string
    strategy_name?: string
    window_size: number
    roi: number
    win_rate: number
    total_cost: number
    total_prize: number
    from_cache: boolean
  } | null
  recommended: boolean
}

export interface ScoredPoolBall {
  number: number
  rank: number
  score: number
  reasons: string[]
}

export interface BudgetEvaluateResponse {
  lottery_type: LotteryType
  target_issue: string
  target_draw_date: string
  budget: number
  risk_level: RiskLevel
  is_append: boolean
  selected_strategies: string[]
  selected_strategy_names: string[]
  champion_hint: {
    strategy_id: string
    name: string
    roi: number
    win_rate: number
    budget: number
    window_size: number
  } | null
  number_pool: {
    front: ScoredPoolBall[]
    back: ScoredPoolBall[]
    mystic_insights: ArenaPredictResponse['mystic_insights']
  }
  plans: BudgetPlanItem[]
}

export interface CustomEvaluateResponse {
  valid: boolean
  errors: string[]
  bets: number
  cost: number
  unit_price: number
  budget_limit: number
  over_budget: boolean
  probs: {
    any_prize_pct: number
    tier_probs: Record<string, number>
  }
  health: {
    sum_val?: number | null
    span_val?: number
    odd_even?: string
    zone_ratio?: string
    ac_val?: number | null
    next_ganzhi?: string
    wuxing_counts?: Record<string, number>
  }
  sensitivity: DanTuoSensitivityRow[]
  history_scan: {
    total_checked: number
    win_draws_count: number
    win_rate: number
    total_prize: number
    tier_counts: Record<string, number>
    best_win: {
      draw_number: string
      draw_date: string
      best_prize_name: string
      best_prize_amount: number
      total_amount: number
    } | null
    recent_wins: {
      draw_number: string
      draw_date: string
      best_prize_name: string
      total_amount: number
    }[]
  } | null
}

export interface VirtualTicketItem {
  id: number
  lottery_type: LotteryType
  target_issue: string
  source_tag: string
  play_mode: string
  is_append: boolean
  ticket: BudgetPlanTicket
  bets: number
  cost: number
  status: 'pending' | 'settled'
  prize_name: string
  prize_amount: number
  note: string
  created_at: string | null
  settled_at: string | null
}

export interface VirtualLedgerResponse {
  wallet: {
    initial_balance: number
    total_staked: number
    total_won: number
    current_balance: number
    net_profit: number
    total_tickets: number
    pending_count: number
    settled_count: number
    win_count: number
    win_rate: number
  }
  achievements: { id: string; label: string; desc: string }[]
  tickets: VirtualTicketItem[]
}

/* ────────── Zodiac Astrology & Major Arcana Tarot Fortune Types ────────── */

export interface ZodiacSignBrief {
  id: string
  name: string
  symbol: string
  element: string
  ruler: string
  date_range: string
  color: string
}

export interface ZodiacSignFull {
  id: string
  name: string
  symbol: string
  element: string
  ruler: string
  start: [number, number]
  end: [number, number]
  lucky_tails: number[]
  color: string
  motto: string
}

export interface LunarPhaseInfo {
  age: number
  ratio: number
  illumination: number
  name: string
  icon: string
  energy: string
}

export interface TarotCardItem {
  position: string
  num: number
  roman: string
  name: string
  en: string
  element: string
  is_reversed: boolean
  orientation: '正位' | '逆位'
  meaning: string
}

export interface FortuneScoredBall {
  number: number
  score: number
  reason: string
}

export interface FortuneResponse {
  lottery_type: LotteryType
  based_on_issue: string
  target_issue: string
  target_draw_date: string
  all_signs: ZodiacSignBrief[]
  wuxing: {
    meta: {
      target_date: string
      ganzhi_day: string
      wuxing_day: string
      prosperous_wuxing: string[]
      yinyang_note: string
    }
    lucky_front: number[]
    lucky_back: number[]
    top_front: FortuneScoredBall[]
    top_back: FortuneScoredBall[]
    ticket: BudgetPlanTicket
  }
  bagua: {
    meta: {
      target_date: string
      target_issue: string
      upper_trigram: string
      lower_trigram: string
      main_hexagram: string
      hu_hexagram: string
      changed_hexagram: string
      moving_line: number
      brief: string
    }
    lucky_front: number[]
    lucky_back: number[]
    top_front: FortuneScoredBall[]
    top_back: FortuneScoredBall[]
    ticket: BudgetPlanTicket
  }
  zodiac: {
    meta: {
      target_date: string
      sun_sign: ZodiacSignFull
      active_sign: ZodiacSignFull
      element_harmony: boolean
      lunar: LunarPhaseInfo
      wealth_stars: number
      lucky_color: string
      lucky_tails: number[]
      motto: string
    }
    lucky_front: number[]
    lucky_back: number[]
    top_front: FortuneScoredBall[]
    top_back: FortuneScoredBall[]
    ticket: BudgetPlanTicket
  }
  tarot: {
    meta: {
      target_date: string
      target_issue: string
      spread: TarotCardItem[]
      overall_energy: string
    }
    is_custom_shuffle: boolean
    tarot_seed: string
    lucky_front: number[]
    lucky_back: number[]
    top_front: FortuneScoredBall[]
    top_back: FortuneScoredBall[]
    ticket: BudgetPlanTicket
  }
}

/* ────────── Three.js 3D Observatory Lab Types ────────── */

export interface ThreeTerrainBar {
  number: number
  count: number
  rate_pct: number
  heat_ratio: number
  current_miss: number
  desire_index: number
}

export interface ThreeTerrainSlice {
  key: string
  label: string
  periods: number
  bars: ThreeTerrainBar[]
}

export interface ThreeTerrainProfile {
  number: number
  current_miss: number
  trend_tag: string
  heat_10: number
  heat_30: number
  heat_100: number
  heat_all: number
}

export interface ThreeTerrainZone {
  range: number
  theoretical_rate_pct: number
  slices: ThreeTerrainSlice[]
  profiles: Record<number, ThreeTerrainProfile>
}

export interface ThreeGalaxyPartner {
  number: number
  count: number
  miss: number
  pct: number
}

export interface ThreeGalaxyNode {
  number: number
  x: number
  y: number
  z: number
  count: number
  pct: number
  current_miss: number
  desire_index: number
  tier: HotColdTier
  top_hot_partners: ThreeGalaxyPartner[]
  top_cold_partners: ThreeGalaxyPartner[]
}

export interface ThreeGalaxyEdge {
  a: number
  b: number
  count: number
  pct: number
  miss: number
  strength: number
}

export interface ThreePhaseAxis {
  min: number
  max: number
  avg: number
  p10: number
  p90: number
}

export interface ThreePhasePoint {
  draw_number: string
  draw_date: string
  front: number[]
  back: number[]
  sum_val: number
  span_val: number
  ac_val: number
  odd_count: number
  odd_even: string
  zone_ratio: string
  in_core: boolean
}

export interface ThreePredictionBeacon {
  target_issue: string
  target_draw_date: string
  front: number[]
  back: number[]
  sum_val: number
  span_val: number
  ac_val: number
  odd_count: number
  odd_even: string
  zone_ratio: string
  in_core: boolean
}

export interface ThreeLabDatasetResponse {
  lottery_type: LotteryType
  total_draws: number
  analyzed_periods: number
  latest_draw_number: string
  latest_draw_date: string
  front_range: number
  front_pick: number
  back_range: number
  back_pick: number
  terrain: {
    front: ThreeTerrainZone
    back: ThreeTerrainZone
  }
  galaxy: {
    analyzed_periods: number
    max_pair_count: number
    min_pair_count: number
    nodes: ThreeGalaxyNode[]
    hot_edges: ThreeGalaxyEdge[]
    cold_edges: ThreeGalaxyEdge[]
  }
  phase_cube: {
    analyzed_periods: number
    axes: {
      sum: ThreePhaseAxis
      span: ThreePhaseAxis
      ac: ThreePhaseAxis
    }
    core_coverage_pct: number
    latest_beacon: ThreePhasePoint | null
    prediction_beacon: ThreePredictionBeacon
    points: ThreePhasePoint[]
  }
}
