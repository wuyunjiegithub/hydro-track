import type {
  AppSettings,
  ArenaCacheItem,
  ArenaLeaderboardResponse,
  ArenaPredictResponse,
  ArenaRunDetailResponse,
  BudgetEvaluateResponse,
  BudgetPlanTicket,
  ComboStatsResponse,
  CustomEvaluateResponse,
  DrawItem,
  DrawsPageResponse,
  FortuneResponse,
  LotteryType,
  PartnerAnalysisResponse,
  PlayMode,
  PrizeCheckResponse,
  RiskLevel,
  SingleStatsResponse,
  StrategyExplainResponse,
  StrategyMeta,
  SyncLogItem,
  SystemStatus,
  ThreeLabDatasetResponse,
  TrendMatrixResponse,
  VirtualLedgerResponse,
  VirtualTicketItem,
} from './types'

const API_BASE = import.meta.env.VITE_API_BASE || '/api'

export function isOfflineStandalone(): boolean {
  if (import.meta.env.VITE_OFFLINE_APK === 'true') return true
  const cap = (globalThis as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor
  return Boolean(cap?.isNativePlatform?.())
}

export async function apiRequest<T>(path: string, options?: RequestInit): Promise<T> {
  if (isOfflineStandalone()) {
    const { offlineRequest } = await import('./offline/router')
    return offlineRequest<T>(path, options)
  }
  const res = await fetch(`${API_BASE}${path}`, {
    headers: { 'Content-Type': 'application/json', ...(options?.headers || {}) },
    ...options,
  })
  if (!res.ok) {
    const text = await res.text()
    throw new Error(text || `HTTP ${res.status}`)
  }
  return res.json() as Promise<T>
}

const request = apiRequest

export function fetchSystemStatus(): Promise<SystemStatus> {
  return request<SystemStatus>('/system/status')
}

export function triggerSync(
  lottery_type: 'all' | LotteryType = 'all',
  mode: 'incremental' | 'full' = 'incremental',
): Promise<{
  success: boolean
  results: Record<string, { message: string; inserted: number; updated: number; total_after: number }>
}> {
  return request('/system/sync', {
    method: 'POST',
    body: JSON.stringify({ lottery_type, mode }),
  })
}

export function fetchSyncLogs(lottery_type?: LotteryType, limit = 20): Promise<SyncLogItem[]> {
  const params = new URLSearchParams({ limit: String(limit) })
  if (lottery_type) params.set('lottery_type', lottery_type)
  return request<SyncLogItem[]>(`/system/sync-logs?${params.toString()}`)
}

export function updateSettings(
  settings: Partial<AppSettings>,
): Promise<{ success: boolean; values: AppSettings }> {
  return request('/system/settings', {
    method: 'PATCH',
    body: JSON.stringify({ settings }),
  })
}

export function fetchLatestDraws(
  lottery_type: LotteryType,
  limit = 10,
): Promise<{ lottery_type: LotteryType; total: number; items: DrawItem[] }> {
  return request(`/draws/latest?lottery_type=${lottery_type}&limit=${limit}`)
}

export interface DrawQueryParams {
  lottery_type: LotteryType
  page?: number
  page_size?: number
  draw_number?: string
  date_from?: string
  date_to?: string
  include_front?: string
  include_back?: string
  sum_min?: string
  sum_max?: string
}

export function fetchDraws(params: DrawQueryParams): Promise<DrawsPageResponse> {
  const qs = new URLSearchParams()
  Object.entries(params).forEach(([k, v]) => {
    if (v !== undefined && v !== null && String(v).trim() !== '') {
      qs.set(k, String(v).trim())
    }
  })
  return request<DrawsPageResponse>(`/draws?${qs.toString()}`)
}

/* ────────── Statistics APIs ────────── */

export function fetchSingleStats(
  lottery_type: LotteryType,
  periods: number,
): Promise<SingleStatsResponse> {
  return request<SingleStatsResponse>(
    `/stats/single?lottery_type=${lottery_type}&periods=${periods}`,
  )
}

export interface ComboQueryParams {
  lottery_type: LotteryType
  size: number
  zone: 'front' | 'back' | 'cross'
  periods: number
  sort_by?: 'count' | 'miss'
  sort_order?: 'desc' | 'asc'
  include_zero?: boolean
  filter_numbers?: string
  filter_back?: string
  page?: number
  page_size?: number
}

export function fetchComboStats(params: ComboQueryParams): Promise<ComboStatsResponse> {
  const qs = new URLSearchParams({
    lottery_type: params.lottery_type,
    size: String(params.size),
    zone: params.zone,
    periods: String(params.periods),
    sort_by: params.sort_by ?? 'count',
    sort_order: params.sort_order ?? 'desc',
    include_zero: String(Boolean(params.include_zero)),
    page: String(params.page ?? 1),
    page_size: String(params.page_size ?? 30),
  })
  if (params.filter_numbers) qs.set('filter_numbers', params.filter_numbers)
  if (params.filter_back) qs.set('filter_back', params.filter_back)
  return request<ComboStatsResponse>(`/stats/combos?${qs.toString()}`)
}

export function fetchPartnerAnalysis(
  lottery_type: LotteryType,
  selected_front: number[],
  periods: number,
): Promise<PartnerAnalysisResponse> {
  return request<PartnerAnalysisResponse>('/stats/partners', {
    method: 'POST',
    body: JSON.stringify({ lottery_type, selected_front, periods }),
  })
}

export function fetchTrendMatrix(
  lottery_type: LotteryType,
  periods = 50,
): Promise<TrendMatrixResponse> {
  return request<TrendMatrixResponse>(
    `/stats/trend?lottery_type=${lottery_type}&periods=${periods}`,
  )
}

export function runPrizeCheck(
  lottery_type: LotteryType,
  front_numbers: number[],
  back_numbers: number[],
  is_append = false,
): Promise<PrizeCheckResponse> {
  return request<PrizeCheckResponse>('/stats/prize-check', {
    method: 'POST',
    body: JSON.stringify({ lottery_type, front_numbers, back_numbers, is_append }),
  })
}

export function fetchThreeLabDataset(
  lottery_type: LotteryType,
  periods: number,
): Promise<ThreeLabDatasetResponse> {
  return request<ThreeLabDatasetResponse>(
    `/stats/3d-dataset?lottery_type=${lottery_type}&periods=${periods}`,
  )
}

/* ────────── Algorithm Arena & Prediction APIs ────────── */

export function fetchArenaStrategies(
  include_private = false,
): Promise<{ strategies: StrategyMeta[] }> {
  return request(`/arena/strategies?include_private=${include_private}`)
}

export function fetchStrategyExplain(
  strategy_id: string,
  lottery_type: LotteryType,
): Promise<StrategyExplainResponse> {
  return request<StrategyExplainResponse>(
    `/arena/explain/${strategy_id}?lottery_type=${lottery_type}`,
  )
}

export function runArenaLeaderboard(params: {
  lottery_type: LotteryType
  window_size: number
  budget: number
  play_mode: PlayMode
  is_append?: boolean
  include_private?: boolean
  force_recompute?: boolean
}): Promise<ArenaLeaderboardResponse> {
  return request<ArenaLeaderboardResponse>('/arena/leaderboard', {
    method: 'POST',
    body: JSON.stringify(params),
  })
}

export function fetchArenaRunDetail(runId: number): Promise<ArenaRunDetailResponse> {
  return request<ArenaRunDetailResponse>(`/arena/run/${runId}`)
}

export function fetchArenaCache(
  lottery_type?: LotteryType,
  budget?: number,
): Promise<ArenaCacheItem[]> {
  const qs = new URLSearchParams()
  if (lottery_type) qs.set('lottery_type', lottery_type)
  if (budget) qs.set('budget', String(budget))
  return request<ArenaCacheItem[]>(`/arena/cache?${qs.toString()}`)
}

export function deleteArenaCache(runId: number): Promise<{ success: boolean }> {
  return request(`/arena/cache/${runId}`, { method: 'DELETE' })
}

export function predictNextDraw(params: {
  lottery_type: LotteryType
  strategy_ids: string[]
  weights?: Record<string, number>
  budget: number
  play_mode: PlayMode
  is_append?: boolean
  lock_front?: number[]
  kill_front?: number[]
  lock_back?: number[]
  kill_back?: number[]
}): Promise<ArenaPredictResponse> {
  return request<ArenaPredictResponse>('/arena/predict', {
    method: 'POST',
    body: JSON.stringify(params),
  })
}

export function fetchFortuneReading(params: {
  lottery_type: LotteryType
  user_zodiac?: string
  tarot_seed?: string | null
}): Promise<FortuneResponse> {
  return request<FortuneResponse>('/arena/fortune', {
    method: 'POST',
    body: JSON.stringify(params),
  })
}

/* ────────── Budget Evaluator, Custom Builder & Virtual Ledger APIs ────────── */

export function evaluateBudget(params: {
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
  return request<BudgetEvaluateResponse>('/budget/evaluate', {
    method: 'POST',
    body: JSON.stringify(params),
  })
}

export function evaluateCustomTicket(params: {
  lottery_type: LotteryType
  play_mode: 'compound' | 'dantuo'
  front_dan: number[]
  front_tuo: number[]
  back_dan: number[]
  back_tuo: number[]
  is_append?: boolean
  budget_limit?: number
  run_history_scan?: boolean
}): Promise<CustomEvaluateResponse> {
  return request<CustomEvaluateResponse>('/budget/custom-evaluate', {
    method: 'POST',
    body: JSON.stringify(params),
  })
}

export function fetchVirtualLedger(lottery_type?: LotteryType): Promise<VirtualLedgerResponse> {
  const qs = lottery_type ? `?lottery_type=${lottery_type}` : ''
  return request<VirtualLedgerResponse>(`/budget/tickets${qs}`)
}

export function createVirtualTicket(params: {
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
  return request<VirtualTicketItem>('/budget/tickets', {
    method: 'POST',
    body: JSON.stringify(params),
  })
}

export function settleVirtualTickets(
  lottery_type?: LotteryType,
): Promise<{ success: boolean; settled_count: number }> {
  const qs = lottery_type ? `?lottery_type=${lottery_type}` : ''
  return request(`/budget/tickets/settle${qs}`, { method: 'POST' })
}

export function deleteVirtualTicket(id: number): Promise<{ success: boolean }> {
  return request(`/budget/tickets/${id}`, { method: 'DELETE' })
}
