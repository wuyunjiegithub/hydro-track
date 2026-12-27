import type {
  ArenaLeaderboardRow,
  LotteryType,
  StrategyExplainResponse,
  StrategyMeta,
} from '../types'

export interface PrivateOfflinePlugin {
  meta: StrategyMeta
  handleRequest: (
    pathname: string,
    method: string,
    qs: URLSearchParams,
    body: Record<string, unknown>,
  ) => Promise<unknown> | null
  runBacktest: (params: {
    lottery_type: LotteryType
    window_size: number
    budget: number
    is_append: boolean
    force_recompute: boolean
  }) => Promise<ArenaLeaderboardRow>
  explain: (lt: LotteryType) => StrategyExplainResponse
  buildBudgetPool: (lt: LotteryType) => {
    targetIssue: string
    targetDate: string
    frontPool: { number: number; rank: number; score: number; reasons: string[] }[]
    backPool: { number: number; rank: number; score: number; reasons: string[] }[]
  }
}

const modules = import.meta.glob<{ default: PrivateOfflinePlugin }>(
  '../private_plugins/*.offline.ts',
  { eager: true },
)

export const PRIVATE_OFFLINE_PLUGINS: PrivateOfflinePlugin[] = Object.values(modules)
  .map((m) => m.default)
  .filter(Boolean)

export function getPrivateOfflinePlugin(id: string): PrivateOfflinePlugin | undefined {
  return PRIVATE_OFFLINE_PLUGINS.find((p) => p.meta.id === id)
}
