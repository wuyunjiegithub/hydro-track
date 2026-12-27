import type { LotteryType } from '../types'
import type { RawSeedTuple } from './config'
import { appendSyncLog, getDrawsDesc, upsertDraws } from './storage'

// Native CapacitorHttp bypasses browser CORS on Android; falls back gracefully to fetch in web tests
async function nativeGetJson(url: string, headers: Record<string, string> = {}): Promise<unknown> {
  const cap = (globalThis as unknown as { Capacitor?: { Plugins?: { CapacitorHttp?: { get: (opts: unknown) => Promise<{ status: number; data: unknown }> } } } }).Capacitor
  if (cap?.Plugins?.CapacitorHttp) {
    const res = await cap.Plugins.CapacitorHttp.get({
      url,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/124.0 Mobile Safari/537.36',
        ...headers,
      },
      connectTimeout: 15000,
      readTimeout: 15000,
    })
    if (res.status >= 200 && res.status < 300) {
      return typeof res.data === 'string' ? JSON.parse(res.data) : res.data
    }
    throw new Error(`HTTP ${res.status}`)
  }
  const resp = await fetch(url, { headers })
  if (!resp.ok) throw new Error(`HTTP ${resp.status}`)
  return resp.json()
}

function parseAmt(v: unknown): number {
  if (typeof v === 'number') return Math.round(v)
  const clean = String(v ?? '').replace(/,/g, '').trim()
  const n = parseFloat(clean)
  return Number.isFinite(n) ? Math.round(n) : 0
}

async function fetchDltOfficial(pageSize = 60): Promise<RawSeedTuple[]> {
  const url = `https://webapi.sporttery.cn/gateway/lottery/getHistoryPageListV1.qry?gameNo=85&provinceId=0&pageSize=${pageSize}&isVerify=1&pageNo=1`
  const json = (await nativeGetJson(url, { Referer: 'https://static.sporttery.cn/' })) as {
    value?: { list?: Array<Record<string, unknown>> }
  }
  const list = json?.value?.list ?? []
  const out: RawSeedTuple[] = []
  for (const item of list) {
    const issue = String(item.lotteryDrawNum ?? '').trim()
    const drawDate = String(item.lotteryDrawTime ?? '').slice(0, 10)
    const nums = String(item.lotteryDrawResult ?? '')
      .trim()
      .split(/\s+/)
      .map((x) => parseInt(x, 10))
      .filter((x) => !Number.isNaN(x))
    if (!issue || drawDate.length < 10 || nums.length < 7) continue
    const prizes = (item.prizeLevelList as Array<Record<string, unknown>>) || []
    const p1 = prizes.find((p) => String(p.prizeLevel).includes('一等') && !String(p.prizeLevel).includes('追加'))
    const p2 = prizes.find((p) => String(p.prizeLevel).includes('二等') && !String(p.prizeLevel).includes('追加'))
    out.push([
      issue,
      drawDate,
      nums.slice(0, 5).sort((a, b) => a - b),
      nums.slice(5, 7).sort((a, b) => a - b),
      parseAmt(item.totalSaleAmount),
      parseAmt(item.poolBalanceAfterdraw),
      parseAmt(p1?.stakeCount),
      parseAmt(p1?.stakeAmount),
      parseAmt(p2?.stakeCount),
      parseAmt(p2?.stakeAmount),
    ])
  }
  return out
}

async function fetchSsqOfficial(pageSize = 60): Promise<RawSeedTuple[]> {
  const url = `https://www.cwl.gov.cn/cwl_admin/front/cwlkj/search/kjxx/findDrawNotice?name=ssq&issueCount=${pageSize}&issueStart=&issueEnd=&dayStart=&dayEnd=&pageNo=1&pageSize=${pageSize}&week=&systemType=PC`
  const json = (await nativeGetJson(url, { Referer: 'https://www.cwl.gov.cn/ygkj/wqkjgg/ssq/' })) as {
    result?: Array<Record<string, unknown>>
  }
  const list = json?.result ?? []
  const out: RawSeedTuple[] = []
  for (const item of list) {
    const issue = String(item.code ?? '').trim()
    const drawDate = String(item.date ?? '').slice(0, 10)
    const red = String(item.red ?? '')
      .split(',')
      .map((x) => parseInt(x, 10))
      .filter((x) => !Number.isNaN(x))
    const blue = parseInt(String(item.blue ?? ''), 10)
    if (!issue || drawDate.length < 10 || red.length !== 6 || Number.isNaN(blue)) continue
    const prizes = (item.prizegrades as Array<Record<string, unknown>>) || []
    const p1 = prizes.find((p) => Number(p.type) === 1)
    const p2 = prizes.find((p) => Number(p.type) === 2)
    out.push([
      issue,
      drawDate,
      red.sort((a, b) => a - b),
      [blue],
      parseAmt(item.sales),
      parseAmt(item.poolmoney),
      parseAmt(p1?.typenum),
      parseAmt(p1?.typemoney),
      parseAmt(p2?.typenum),
      parseAmt(p2?.typemoney),
    ])
  }
  return out
}

export async function syncOfflineLottery(
  lt: LotteryType,
  mode: 'incremental' | 'full' = 'incremental',
  trigger = 'manual',
  onAfterUpsert?: () => Promise<void>,
) {
  const t0 = performance.now()
  const count = mode === 'full' ? 120 : 30
  try {
    const rows = lt === 'dlt' ? await fetchDltOfficial(count) : await fetchSsqOfficial(count)
    const res = await upsertDraws(lt, rows)
    if (onAfterUpsert && res.inserted > 0) await onAfterUpsert()
    const dur = Math.round(performance.now() - t0)
    const msg =
      res.inserted > 0
        ? `手机直连官源成功：新增 ${res.inserted} 期（共 ${res.total} 期）`
        : `已是最新（共 ${res.total} 期）`
    await appendSyncLog({
      lottery_type: lt,
      trigger,
      mode,
      source: lt === 'dlt' ? 'sporttery.cn' : 'cwl.gov.cn',
      inserted: res.inserted,
      updated: res.updated,
      total_after: res.total,
      status: 'success',
      message: msg,
      duration_ms: dur,
    })
    return { success: true, message: msg, inserted: res.inserted, updated: res.updated, total_after: res.total }
  } catch (err) {
    const dur = Math.round(performance.now() - t0)
    const { total } = getDrawsDesc(lt)
    const msg = `离线状态或官源暂不可达（已使用本地 ${total} 期数据）：${err instanceof Error ? err.message : '网络异常'}`
    await appendSyncLog({
      lottery_type: lt,
      trigger,
      mode,
      source: lt === 'dlt' ? 'sporttery.cn' : 'cwl.gov.cn',
      inserted: 0,
      updated: 0,
      total_after: total,
      status: 'failed',
      message: msg,
      duration_ms: dur,
    })
    return { success: false, message: msg, inserted: 0, updated: 0, total_after: total }
  }
}
