import type { LotteryType, SystemStatus } from '../types'
import { explainStrategyOffline, listStrategyMetadataOffline } from './algorithms'
import { GAME_CONFIGS, getNextDrawInfoOffline } from './config'
import { PRIVATE_OFFLINE_PLUGINS } from './pluginBridge'
import {
  createVirtualTicketOffline,
  deleteArenaCacheOffline,
  deleteVirtualTicketOffline,
  evaluateBudgetOffline,
  evaluateCustomTicketOffline,
  get3dLabDatasetOffline,
  getFortuneReadingOffline,
  getRunDetailOffline,
  getVirtualLedgerOffline,
  listArenaCacheOffline,
  predictNextDrawOffline,
  runArenaLeaderboardOffline,
  settleVirtualTicketsOffline,
} from './engine'
import { syncOfflineLottery } from './scraper'
import {
  checkHistoryPrizeOffline,
  getComboStatsOffline,
  getDrawsPageOffline,
  getPartnerAnalysisOffline,
  getSingleStatsOffline,
  getTrendMatrixOffline,
  toDrawItem,
} from './stats'
import {
  ensureOfflineReady,
  estimateStorageSizeKb,
  getDrawsDesc,
  getOfflineSettings,
  getOfflineSyncLogs,
  patchOfflineSettings,
} from './storage'

let isSyncingNow = false
let syncMsg = ''

function buildSystemStatus(): SystemStatus {
  const games = {} as SystemStatus['games']
  for (const lt of ['ssq', 'dlt'] as LotteryType[]) {
    const cfg = GAME_CONFIGS[lt]
    const { draws, total } = getDrawsDesc(lt)
    const latest = draws[0]
    const earliest = draws[draws.length - 1]
    const lastLog = getOfflineSyncLogs(lt, 1)[0] ?? null
    games[lt] = {
      code: lt,
      name: cfg.name,
      short_name: cfg.short_name,
      front_range: cfg.front_range,
      front_pick: cfg.front_pick,
      back_range: cfg.back_range,
      back_pick: cfg.back_pick,
      supports_append: cfg.supports_append,
      base_price: cfg.base_price,
      append_price: cfg.append_price,
      total_draws: total,
      earliest_draw_number: earliest?.draw_number ?? null,
      earliest_draw_date: earliest?.draw_date ?? null,
      latest_draw: latest ? toDrawItem(latest) : null,
      schedule: getNextDrawInfoOffline(lt),
      last_sync: lastLog
        ? {
            status: lastLog.status,
            source: lastLog.source,
            trigger: lastLog.trigger,
            mode: lastLog.mode,
            inserted: lastLog.inserted,
            updated: lastLog.updated,
            message: lastLog.message,
            duration_ms: lastLog.duration_ms,
            created_at: lastLog.created_at,
          }
        : null,
    }
  }
  return {
    database: {
      path: 'IndexedDB://lottolab_offline_v1 (手机本地离线库)',
      size_kb: estimateStorageSizeKb(),
    },
    lan_ip: 'offline-device',
    sync_runtime: {
      is_syncing: isSyncingNow,
      current_lottery: null,
      current_mode: null,
      message: syncMsg,
      started_at: null,
      last_finished_at: null,
    },
    settings: getOfflineSettings(),
    private_plugins: PRIVATE_OFFLINE_PLUGINS.map((p) => ({
      id: p.meta.id,
      name: p.meta.name,
      tagline: p.meta.tagline,
    })),
    games,
  }
}

export async function offlineRequest<T>(path: string, options?: RequestInit): Promise<T> {
  await ensureOfflineReady()
  const method = (options?.method || 'GET').toUpperCase()
  const url = new URL(`http://offline${path}`)
  const pathname = url.pathname
  const qs = url.searchParams
  const body = options?.body ? JSON.parse(String(options.body)) : {}

  // ── SYSTEM ──
  if (pathname === '/system/status' && method === 'GET') {
    return buildSystemStatus() as unknown as T
  }
  if (pathname === '/system/settings' && method === 'PATCH') {
    const values = await patchOfflineSettings(body.settings || {})
    return { success: true, values } as unknown as T
  }
  if (pathname === '/system/sync-logs' && method === 'GET') {
    const lt = (qs.get('lottery_type') as LotteryType | null) || undefined
    const limit = parseInt(qs.get('limit') || '20', 10)
    return getOfflineSyncLogs(lt, limit) as unknown as T
  }
  if (pathname === '/system/sync' && method === 'POST') {
    isSyncingNow = true
    syncMsg = '正在通过手机直连官源增量刷新...'
    try {
      const target = body.lottery_type || 'all'
      const mode = body.mode || 'incremental'
      const targets: LotteryType[] = target === 'all' ? ['ssq', 'dlt'] : [target]
      const results: Record<string, unknown> = {}
      let allOk = true
      for (const lt of targets) {
        const r = await syncOfflineLottery(lt, mode, 'manual', async () => {
          await settleVirtualTicketsOffline(lt)
        })
        results[lt] = r
        if (!r.success) allOk = false
      }
      return { success: allOk, results } as unknown as T
    } finally {
      isSyncingNow = false
      syncMsg = ''
    }
  }

  // ── DRAWS ──
  if (pathname === '/draws/latest' && method === 'GET') {
    const lt = (qs.get('lottery_type') as LotteryType) || 'ssq'
    const limit = parseInt(qs.get('limit') || '10', 10)
    const { draws, total } = getDrawsDesc(lt, limit)
    return { lottery_type: lt, total, items: draws.map(toDrawItem) } as unknown as T
  }
  if (pathname === '/draws' && method === 'GET') {
    return getDrawsPageOffline(qs) as unknown as T
  }

  // ── STATS & 3D ──
  if (pathname === '/stats/single' && method === 'GET') {
    const lt = (qs.get('lottery_type') as LotteryType) || 'ssq'
    const periods = parseInt(qs.get('periods') || '100', 10)
    return getSingleStatsOffline(lt, periods) as unknown as T
  }
  if (pathname === '/stats/combos' && method === 'GET') {
    return getComboStatsOffline(qs) as unknown as T
  }
  if (pathname === '/stats/partners' && method === 'POST') {
    return getPartnerAnalysisOffline(body.lottery_type, body.selected_front || [], body.periods ?? 100) as unknown as T
  }
  if (pathname === '/stats/trend' && method === 'GET') {
    const lt = (qs.get('lottery_type') as LotteryType) || 'ssq'
    const periods = parseInt(qs.get('periods') || '50', 10)
    return getTrendMatrixOffline(lt, periods) as unknown as T
  }
  if (pathname === '/stats/prize-check' && method === 'POST') {
    return checkHistoryPrizeOffline(body.lottery_type, body.front_numbers || [], body.back_numbers || [], Boolean(body.is_append)) as unknown as T
  }
  if (pathname === '/stats/3d-dataset' && method === 'GET') {
    const lt = (qs.get('lottery_type') as LotteryType) || 'ssq'
    const periods = parseInt(qs.get('periods') || '100', 10)
    return get3dLabDatasetOffline(lt, periods) as unknown as T
  }

  // ── PRIVATE LOCAL PLUGINS (gitignored, auto-discovered when present) ──
  for (const p of PRIVATE_OFFLINE_PLUGINS) {
    const handled = p.handleRequest(pathname, method, qs, body)
    if (handled !== null) return (await handled) as T
  }

  // ── ARENA & FORTUNE ──
  if (pathname === '/arena/strategies' && method === 'GET') {
    const inc = qs.get('include_private') === 'true'
    return { strategies: listStrategyMetadataOffline(inc) } as unknown as T
  }
  if (pathname.startsWith('/arena/explain/') && method === 'GET') {
    const sid = pathname.replace('/arena/explain/', '')
    const lt = (qs.get('lottery_type') as LotteryType) || 'ssq'
    return explainStrategyOffline(sid, lt) as unknown as T
  }
  if (pathname === '/arena/leaderboard' && method === 'POST') {
    return (await runArenaLeaderboardOffline(body)) as unknown as T
  }
  if (pathname.startsWith('/arena/run/') && method === 'GET') {
    const id = parseInt(pathname.replace('/arena/run/', ''), 10)
    return getRunDetailOffline(id) as unknown as T
  }
  if (pathname === '/arena/cache' && method === 'GET') {
    const lt = (qs.get('lottery_type') as LotteryType | null) || undefined
    const budget = qs.get('budget') ? parseInt(qs.get('budget')!, 10) : undefined
    return listArenaCacheOffline(lt, budget) as unknown as T
  }
  if (pathname.startsWith('/arena/cache/') && method === 'DELETE') {
    const id = parseInt(pathname.replace('/arena/cache/', ''), 10)
    return (await deleteArenaCacheOffline(id)) as unknown as T
  }
  if (pathname === '/arena/predict' && method === 'POST') {
    return predictNextDrawOffline(body) as unknown as T
  }
  if (pathname === '/arena/fortune' && method === 'POST') {
    return getFortuneReadingOffline(body.lottery_type || 'ssq', body.user_zodiac || 'scorpio', body.tarot_seed ?? null) as unknown as T
  }

  // ── BUDGET & VIRTUAL LEDGER ──
  if (pathname === '/budget/evaluate' && method === 'POST') {
    return (await evaluateBudgetOffline(body)) as unknown as T
  }
  if (pathname === '/budget/custom-evaluate' && method === 'POST') {
    return evaluateCustomTicketOffline(body) as unknown as T
  }
  if (pathname === '/budget/tickets' && method === 'GET') {
    const lt = (qs.get('lottery_type') as LotteryType | null) || undefined
    return getVirtualLedgerOffline(lt) as unknown as T
  }
  if (pathname === '/budget/tickets' && method === 'POST') {
    return (await createVirtualTicketOffline(body)) as unknown as T
  }
  if (pathname === '/budget/tickets/settle' && method === 'POST') {
    const lt = (qs.get('lottery_type') as LotteryType | null) || undefined
    return (await settleVirtualTicketsOffline(lt)) as unknown as T
  }
  if (pathname.startsWith('/budget/tickets/') && method === 'DELETE') {
    const id = parseInt(pathname.replace('/budget/tickets/', ''), 10)
    return (await deleteVirtualTicketOffline(id)) as unknown as T
  }

  throw new Error(`Offline route not implemented: ${method} ${pathname}`)
}
