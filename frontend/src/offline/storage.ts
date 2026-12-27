import type {
  AppSettings,
  ArenaRunDetailResponse,
  LotteryType,
  SyncLogItem,
  VirtualTicketItem,
} from '../types'
import {
  DEFAULT_OFFLINE_SETTINGS,
  enrichDrawList,
  type EnrichedDraw,
  type RawSeedTuple,
} from './config'

const IDB_NAME = 'lottolab_offline_v1'
const IDB_STORE = 'kv'

interface PersistedState {
  rawDraws: Record<LotteryType, RawSeedTuple[]>
  settings: AppSettings
  tickets: VirtualTicketItem[]
  nextTicketId: number
  syncLogs: SyncLogItem[]
  nextLogId: number
  backtestRuns: ArenaRunDetailResponse[]
  nextRunId: number
}

let state: PersistedState | null = null
let initPromise: Promise<void> | null = null
let enrichedCache: Record<LotteryType, { asc: EnrichedDraw[]; desc: EnrichedDraw[] }> | null = null

function openIdb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null)
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(IDB_NAME, 1)
      req.onupgradeneeded = () => {
        const db = req.result
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE)
        }
      }
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => resolve(null)
    } catch {
      resolve(null)
    }
  })
}

async function idbGet<T>(key: string): Promise<T | null> {
  const db = await openIdb()
  if (!db) return null
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readonly')
      const req = tx.objectStore(IDB_STORE).get(key)
      req.onsuccess = () => resolve((req.result as T) ?? null)
      req.onerror = () => resolve(null)
    } catch {
      resolve(null)
    }
  })
}

async function idbSet<T>(key: string, val: T): Promise<void> {
  const db = await openIdb()
  if (!db) return
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readwrite')
      tx.objectStore(IDB_STORE).put(val, key)
      tx.oncomplete = () => resolve()
      tx.onerror = () => resolve()
    } catch {
      resolve()
    }
  })
}

function rebuildEnriched(raw: Record<LotteryType, RawSeedTuple[]>) {
  const ssqAsc = enrichDrawList('ssq', raw.ssq)
  const dltAsc = enrichDrawList('dlt', raw.dlt)
  enrichedCache = {
    ssq: { asc: ssqAsc, desc: [...ssqAsc].reverse() },
    dlt: { asc: dltAsc, desc: [...dltAsc].reverse() },
  }
}

async function loadSeedJson(): Promise<Record<LotteryType, RawSeedTuple[]>> {
  try {
    const res = await fetch('./seed/draws_seed.json')
    if (res.ok) {
      return (await res.json()) as Record<LotteryType, RawSeedTuple[]>
    }
  } catch {
    // Fallback if running in Node tests where relative fetch isn't available
  }
  return { ssq: [], dlt: [] }
}

/** Allow automated Node tests to inject seed directly */
export function injectSeedForTests(seed: Record<LotteryType, RawSeedTuple[]>) {
  state = {
    rawDraws: { ssq: [...seed.ssq], dlt: [...seed.dlt] },
    settings: { ...DEFAULT_OFFLINE_SETTINGS },
    tickets: [],
    nextTicketId: 1,
    syncLogs: [],
    nextLogId: 1,
    backtestRuns: [],
    nextRunId: 1,
  }
  rebuildEnriched(state.rawDraws)
  initPromise = Promise.resolve()
}

export async function ensureOfflineReady(): Promise<void> {
  if (state && enrichedCache) return
  if (initPromise) return initPromise

  initPromise = (async () => {
    const [savedDraws, savedSettings, savedTickets, savedLogs, savedRuns] = await Promise.all([
      idbGet<Record<LotteryType, RawSeedTuple[]>>('rawDraws'),
      idbGet<AppSettings>('settings'),
      idbGet<{ items: VirtualTicketItem[]; nextId: number }>('tickets'),
      idbGet<{ items: SyncLogItem[]; nextId: number }>('syncLogs'),
      idbGet<{ items: ArenaRunDetailResponse[]; nextId: number }>('backtestRuns'),
    ])

    let rawDraws = savedDraws
    if (!rawDraws || (rawDraws.ssq.length === 0 && rawDraws.dlt.length === 0)) {
      rawDraws = await loadSeedJson()
      await idbSet('rawDraws', rawDraws)
    }

    state = {
      rawDraws,
      settings: { ...DEFAULT_OFFLINE_SETTINGS, ...(savedSettings || {}) },
      tickets: savedTickets?.items ?? [],
      nextTicketId: savedTickets?.nextId ?? 1,
      syncLogs: savedLogs?.items ?? [],
      nextLogId: savedLogs?.nextId ?? 1,
      backtestRuns: savedRuns?.items ?? [],
      nextRunId: savedRuns?.nextId ?? 1,
    }
    rebuildEnriched(state.rawDraws)
  })()

  return initPromise
}

export function getDrawsDesc(lt: LotteryType, periods?: number): { draws: EnrichedDraw[]; total: number } {
  const all = enrichedCache?.[lt].desc ?? []
  if (!periods || periods <= 0 || periods >= all.length) {
    return { draws: all, total: all.length }
  }
  return { draws: all.slice(0, periods), total: all.length }
}

export function getDrawsAsc(lt: LotteryType): EnrichedDraw[] {
  return enrichedCache?.[lt].asc ?? []
}

export async function upsertDraws(lt: LotteryType, incoming: RawSeedTuple[]): Promise<{ inserted: number; updated: number; total: number }> {
  await ensureOfflineReady()
  const s = state!
  const map = new Map<string, RawSeedTuple>()
  for (const r of s.rawDraws[lt]) map.set(r[0], r)

  let inserted = 0
  let updated = 0
  for (const r of incoming) {
    const prev = map.get(r[0])
    if (!prev) {
      map.set(r[0], r)
      inserted++
    } else if (
      prev[7] !== r[7] ||
      prev[9] !== r[9] ||
      prev[4] !== r[4] ||
      prev[5] !== r[5]
    ) {
      map.set(r[0], r)
      updated++
    }
  }

  if (inserted > 0 || updated > 0) {
    s.rawDraws[lt] = Array.from(map.values()).sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
    rebuildEnriched(s.rawDraws)
    await idbSet('rawDraws', s.rawDraws)
  }
  return { inserted, updated, total: s.rawDraws[lt].length }
}

export function getOfflineSettings(): AppSettings {
  return state ? { ...state.settings } : { ...DEFAULT_OFFLINE_SETTINGS }
}

export async function patchOfflineSettings(patch: Partial<AppSettings>): Promise<AppSettings> {
  await ensureOfflineReady()
  state!.settings = { ...state!.settings, ...patch }
  await idbSet('settings', state!.settings)
  return { ...state!.settings }
}

export function getOfflineTickets(lt?: LotteryType): VirtualTicketItem[] {
  const list = state?.tickets ?? []
  const filtered = lt ? list.filter((t) => t.lottery_type === lt) : list
  return [...filtered].sort((a, b) => b.id - a.id)
}

export async function saveOfflineTickets(items: VirtualTicketItem[], nextId?: number) {
  await ensureOfflineReady()
  state!.tickets = items
  if (nextId !== undefined) state!.nextTicketId = nextId
  await idbSet('tickets', { items: state!.tickets, nextId: state!.nextTicketId })
}

export function getNextTicketId(): number {
  const id = state!.nextTicketId
  state!.nextTicketId += 1
  return id
}

export function getOfflineSyncLogs(lt?: LotteryType, limit = 30): SyncLogItem[] {
  const list = state?.syncLogs ?? []
  const filtered = lt ? list.filter((l) => l.lottery_type === lt) : list
  return filtered.slice(0, limit)
}

export async function appendSyncLog(entry: Omit<SyncLogItem, 'id' | 'created_at'>): Promise<SyncLogItem> {
  await ensureOfflineReady()
  const item: SyncLogItem = {
    ...entry,
    id: state!.nextLogId++,
    created_at: new Date().toISOString().slice(0, 19),
  }
  state!.syncLogs = [item, ...state!.syncLogs].slice(0, 80)
  await idbSet('syncLogs', { items: state!.syncLogs, nextId: state!.nextLogId })
  return item
}

export function getOfflineBacktestRuns(): ArenaRunDetailResponse[] {
  return state?.backtestRuns ?? []
}

export async function saveOfflineBacktestRun(run: Omit<ArenaRunDetailResponse, 'id'> & { id?: number }): Promise<ArenaRunDetailResponse> {
  await ensureOfflineReady()
  const s = state!
  // Evict duplicate fingerprint
  s.backtestRuns = s.backtestRuns.filter(
    (r) =>
      !(
        r.lottery_type === run.lottery_type &&
        r.strategy_id === run.strategy_id &&
        r.window_size === run.window_size &&
        r.budget === run.budget &&
        r.play_mode === run.play_mode &&
        r.is_append === run.is_append &&
        r.end_issue === run.end_issue
      ),
  )
  const full: ArenaRunDetailResponse = {
    ...run,
    id: run.id ?? s.nextRunId++,
  }
  s.backtestRuns = [full, ...s.backtestRuns].slice(0, 80)
  await idbSet('backtestRuns', { items: s.backtestRuns, nextId: s.nextRunId })
  return full
}

export async function deleteOfflineBacktestRun(id: number): Promise<void> {
  await ensureOfflineReady()
  state!.backtestRuns = state!.backtestRuns.filter((r) => r.id !== id)
  await idbSet('backtestRuns', { items: state!.backtestRuns, nextId: state!.nextRunId })
}

export function estimateStorageSizeKb(): number {
  if (!state) return 0
  const approx =
    (state.rawDraws.ssq.length + state.rawDraws.dlt.length) * 0.085 +
    state.backtestRuns.length * 12 +
    state.tickets.length * 0.5
  return Math.round(approx * 10) / 10
}
