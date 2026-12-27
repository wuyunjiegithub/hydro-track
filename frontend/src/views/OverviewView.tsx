import { useEffect, useState } from 'react'
import {
  Activity,
  ArrowRight,
  CalendarClock,
  Clock,
  Database,
  Flame,
  Layers,
  RefreshCw,
  Sparkles,
} from 'lucide-react'
import type { DrawItem, LotteryType, NavTab, SyncLogItem, SystemStatus } from '../types'
import { LotteryBall } from '../components/LotteryBall'

interface Props {
  mode: LotteryType
  status: SystemStatus | null
  recentDraws: DrawItem[]
  syncLogs: SyncLogItem[]
  isSyncing: boolean
  onTriggerSync: (lottery: 'all' | LotteryType, mode: 'incremental' | 'full') => Promise<void>
  onNavigate: (tab: NavTab) => void
}

function formatMoney(yuan: number): string {
  if (!yuan) return '--'
  if (yuan >= 100_000_000) return `${(yuan / 100_000_000).toFixed(2)} 亿`
  if (yuan >= 10_000) return `${(yuan / 10_000).toFixed(1)} 万`
  return `${yuan.toLocaleString()} 元`
}

function useCountdown(targetIso: string | null | undefined): string {
  const [text, setText] = useState('--:--:--')

  useEffect(() => {
    if (!targetIso) {
      setText('--:--:--')
      return
    }
    const update = () => {
      const diff = new Date(targetIso).getTime() - Date.now()
      if (diff <= 0) {
        setText('即将开奖 / 刷新')
        return
      }
      const totalSec = Math.floor(diff / 1000)
      const d = Math.floor(totalSec / 86400)
      const h = Math.floor((totalSec % 86400) / 3600)
      const m = Math.floor((totalSec % 3600) / 60)
      const s = totalSec % 60
      const pad = (n: number) => String(n).padStart(2, '0')
      setText(d > 0 ? `${d}天 ${pad(h)}:${pad(m)}:${pad(s)}` : `${pad(h)}:${pad(m)}:${pad(s)}`)
    }
    update()
    const timer = window.setInterval(update, 1000)
    return () => window.clearInterval(timer)
  }, [targetIso])

  return text
}

export function OverviewView({
  mode,
  status,
  recentDraws,
  syncLogs,
  isSyncing,
  onTriggerSync,
  onNavigate,
}: Props) {
  const game = status?.games[mode]
  const latest = game?.latest_draw
  const countdown = useCountdown(game?.schedule.next_draw_at)
  const syncCountdown = useCountdown(game?.schedule.next_sync_at)

  const isSsq = mode === 'ssq'

  return (
    <div className="space-y-6">
      {/* Hero Launchpad: PC 12-col split */}
      <section className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Latest Draw Stage */}
        <div className="hud-card-highlight relative overflow-hidden rounded-2xl p-6 lg:col-span-8">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <span
                className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold ${
                  isSsq
                    ? 'bg-rose-500/20 text-rose-300 ring-1 ring-rose-500/35'
                    : 'bg-blue-500/20 text-blue-300 ring-1 ring-blue-500/35'
                }`}
              >
                <Sparkles className="h-3.5 w-3.5" />
                {isSsq ? '双色球 · 最新开奖信标' : '超级大乐透 · 最新开奖信标'}
              </span>
              {latest && (
                <span className="font-mono text-sm font-semibold text-slate-200">
                  第 <span className="text-white">{latest.draw_number}</span> 期
                </span>
              )}
              {latest && (
                <span className="text-xs text-slate-400">
                  {latest.draw_date}
                </span>
              )}
            </div>

            {latest && (
              <div className="flex items-center gap-2 text-xs">
                <span className="rounded-md border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 font-medium text-amber-200">
                  日柱 {latest.ganzhi_day} · 五行 {latest.wuxing_day}
                </span>
              </div>
            )}
          </div>

          {latest ? (
            <>
              {/* Big Glossy Ball Showcase */}
              <div className="my-7 flex flex-wrap items-center gap-3 sm:gap-4">
                <div className="flex flex-wrap items-center gap-2.5 sm:gap-3">
                  {latest.front_numbers.map((n) => (
                    <LotteryBall key={`f-${n}`} num={n} zone="front" mode={mode} size="lg" />
                  ))}
                </div>
                <div className="mx-1 hidden h-10 w-px bg-slate-700/70 sm:block" />
                <div className="flex items-center gap-2.5 sm:gap-3">
                  {latest.back_numbers.map((n) => (
                    <LotteryBall key={`b-${n}`} num={n} zone="back" mode={mode} size="lg" />
                  ))}
                </div>
              </div>

              {/* Financial & Prize Pool Strip */}
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div className="rounded-xl border border-slate-800/80 bg-slate-950/55 px-3.5 py-2.5">
                  <div className="text-[11px] text-slate-400">滚存奖池</div>
                  <div className="mt-0.5 font-mono text-sm font-semibold text-amber-300">
                    {formatMoney(latest.prize_pool)}
                  </div>
                </div>
                <div className="rounded-xl border border-slate-800/80 bg-slate-950/55 px-3.5 py-2.5">
                  <div className="text-[11px] text-slate-400">本期销售额</div>
                  <div className="mt-0.5 font-mono text-sm font-semibold text-slate-100">
                    {formatMoney(latest.sales_amount)}
                  </div>
                </div>
                <div className="rounded-xl border border-slate-800/80 bg-slate-950/55 px-3.5 py-2.5">
                  <div className="text-[11px] text-slate-400">一等奖</div>
                  <div className="mt-0.5 font-mono text-sm font-semibold text-rose-300">
                    {latest.first_prize_count}注 · {formatMoney(latest.first_prize_amount)}
                  </div>
                </div>
                <div className="rounded-xl border border-slate-800/80 bg-slate-950/55 px-3.5 py-2.5">
                  <div className="text-[11px] text-slate-400">二等奖</div>
                  <div className="mt-0.5 font-mono text-sm font-semibold text-cyan-300">
                    {latest.second_prize_count}注 · {formatMoney(latest.second_prize_amount)}
                  </div>
                </div>
              </div>

              {/* Precomputed Pattern Telemetry */}
              <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-slate-800/80 pt-4 text-xs">
                <span className="text-slate-500">预计算特征：</span>
                {[
                  { label: '和值', value: latest.sum_val },
                  { label: '跨度', value: latest.span_val },
                  {
                    label: '奇偶',
                    value: `${latest.odd_count}:${(game?.front_pick ?? 6) - latest.odd_count}`,
                  },
                  {
                    label: '大小',
                    value: `${latest.big_count}:${(game?.front_pick ?? 6) - latest.big_count}`,
                  },
                  { label: '三区比', value: latest.zone_ratio },
                  { label: 'AC值', value: latest.ac_val },
                  { label: '连号', value: `${latest.consecutive_count}组` },
                  { label: '重号', value: `${latest.repeat_count}枚` },
                ].map((metric) => (
                  <span
                    key={metric.label}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-800 bg-slate-900/80 px-2.5 py-1 text-slate-300"
                  >
                    <span className="text-slate-500">{metric.label}</span>
                    <span className="font-mono font-semibold text-slate-100">{metric.value}</span>
                  </span>
                ))}
              </div>
            </>
          ) : (
            <div className="flex flex-col items-center justify-center py-12 text-center">
              <Database className="h-10 w-10 text-slate-600" />
              <p className="mt-3 text-sm text-slate-300">
                {isSyncing ? '正在拉取历史开奖数据入库，请稍候...' : '本地数据库尚无开奖记录'}
              </p>
              <button
                disabled={isSyncing}
                onClick={() => onTriggerSync(mode, 'incremental')}
                className="mt-4 inline-flex items-center gap-2 rounded-xl bg-cyan-500/20 px-4 py-2 text-xs font-medium text-cyan-200 ring-1 ring-cyan-500/40 transition hover:bg-cyan-500/30 disabled:opacity-50"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
                立即拉取数据
              </button>
            </div>
          )}
        </div>

        {/* Countdown & Scheduler Telemetry */}
        <div className="hud-card flex flex-col justify-between rounded-2xl p-6 lg:col-span-4">
          <div>
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-400">
                <CalendarClock className="h-4 w-4 text-cyan-400" />
                开奖与定时轨道
              </span>
              {game?.schedule.is_draw_day_today && (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-medium text-emerald-300 ring-1 ring-emerald-500/30">
                  <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-400" />
                  今日开奖日
                </span>
              )}
            </div>

            <div className="mt-5 rounded-xl border border-slate-800 bg-slate-950/65 p-4">
              <div className="text-xs text-slate-400">距下期官方开奖</div>
              <div className="mt-1 font-mono text-2xl font-bold tracking-tight text-white">
                {countdown}
              </div>
              <div className="mt-1.5 text-[11px] text-slate-400">
                {game?.schedule.schedule_label || '--'}
              </div>
            </div>

            <div className="mt-3 rounded-xl border border-slate-800/80 bg-slate-950/45 p-3.5">
              <div className="flex items-center justify-between text-xs">
                <span className="flex items-center gap-1.5 text-slate-400">
                  <Clock className="h-3.5 w-3.5 text-amber-400" />
                  下一次 21:30 自动同步
                </span>
                <span className="font-mono text-xs text-cyan-300">{syncCountdown}</span>
              </div>
              <p className="mt-1.5 text-[11px] leading-relaxed text-slate-500">
                启动自动增量补齐 · 开奖日 21:30 准点拉取，若官源未更新将按 21:33 → 21:38 → 21:45 → 22:00 → 22:30 阶梯重试。
              </p>
            </div>
          </div>

          <div className="mt-4 flex gap-2.5">
            <button
              disabled={isSyncing}
              onClick={() => onTriggerSync(mode, 'incremental')}
              className="flex flex-1 items-center justify-center gap-2 rounded-xl border border-cyan-500/35 bg-cyan-500/15 px-3.5 py-2.5 text-xs font-semibold text-cyan-100 transition hover:bg-cyan-500/25 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
              {isSyncing ? '同步中...' : `刷新${game?.name ?? ''}`}
            </button>
            <button
              onClick={() => onNavigate('archive')}
              className="flex items-center justify-center gap-1 rounded-xl border border-slate-700/80 bg-slate-800/60 px-3.5 py-2.5 text-xs font-medium text-slate-200 transition hover:bg-slate-700"
            >
              历史档案
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </section>

      {/* Dual Database Telemetry Cards */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="hud-card rounded-2xl p-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>双色球本地库</span>
            <Flame className="h-4 w-4 text-rose-400" />
          </div>
          <div className="mt-2 font-mono text-2xl font-bold text-white">
            {status?.games.ssq.total_draws.toLocaleString() ?? '--'}
            <span className="ml-1 text-xs font-normal text-slate-400">期</span>
          </div>
          <div className="mt-1 text-[11px] text-slate-500">
            {status?.games.ssq.earliest_draw_date
              ? `${status.games.ssq.earliest_draw_date} ~ ${status.games.ssq.latest_draw?.draw_date}`
              : '等待首次同步'}
          </div>
        </div>

        <div className="hud-card rounded-2xl p-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>大乐透本地库</span>
            <Layers className="h-4 w-4 text-blue-400" />
          </div>
          <div className="mt-2 font-mono text-2xl font-bold text-white">
            {status?.games.dlt.total_draws.toLocaleString() ?? '--'}
            <span className="ml-1 text-xs font-normal text-slate-400">期</span>
          </div>
          <div className="mt-1 text-[11px] text-slate-500">
            {status?.games.dlt.earliest_draw_date
              ? `${status.games.dlt.earliest_draw_date} ~ ${status.games.dlt.latest_draw?.draw_date}`
              : '等待首次同步'}
          </div>
        </div>

        <div className="hud-card rounded-2xl p-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>本地 SQLite 引擎</span>
            <Database className="h-4 w-4 text-cyan-400" />
          </div>
          <div className="mt-2 font-mono text-2xl font-bold text-white">
            {status ? `${(status.database.size_kb / 1024).toFixed(2)}` : '--'}
            <span className="ml-1 text-xs font-normal text-slate-400">MB</span>
          </div>
          <div className="mt-1 text-[11px] text-slate-500">
            WAL 模式 · 含回测两层缓存表
          </div>
        </div>

        <div className="hud-card rounded-2xl p-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>最近一次同步</span>
            <Activity className="h-4 w-4 text-emerald-400" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span
              className={`text-lg font-bold ${
                game?.last_sync?.status === 'failed' ? 'text-rose-400' : 'text-emerald-300'
              }`}
            >
              {game?.last_sync
                ? game.last_sync.status === 'success'
                  ? '正常在线'
                  : '同步异常'
                : '待同步'}
            </span>
            {game?.last_sync && (
              <span className="font-mono text-xs text-slate-400">
                {game.last_sync.duration_ms}ms
              </span>
            )}
          </div>
          <div className="mt-1 truncate text-[11px] text-slate-500">
            {game?.last_sync
              ? `${game.last_sync.source} · ${game.last_sync.created_at.replace('T', ' ')}`
              : '尚无同步记录'}
          </div>
        </div>
      </section>

      {/* Bottom Split: Recent 10 Draws (8 cols) + Sync Telemetry Feed (4 cols) */}
      <section className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <div className="hud-card rounded-2xl p-5 lg:col-span-8">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h3 className="text-sm font-semibold text-white">
                近期开奖快览（最近 10 期）
              </h3>
              <p className="text-xs text-slate-400">已落库并完成形态与日柱五行特征预计算</p>
            </div>
            <button
              onClick={() => onNavigate('archive')}
              className="inline-flex items-center gap-1 text-xs font-medium text-cyan-300 transition hover:text-cyan-200"
            >
              查看全部历史
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-left text-xs">
              <thead>
                <tr className="border-b border-slate-800 text-slate-400">
                  <th className="pb-2.5 font-medium">期号</th>
                  <th className="pb-2.5 font-medium">开奖日期</th>
                  <th className="pb-2.5 font-medium">开奖号码</th>
                  <th className="pb-2.5 font-medium">和值 / 跨度</th>
                  <th className="pb-2.5 font-medium">奇偶 / AC</th>
                  <th className="pb-2.5 font-medium">日柱五行</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {recentDraws.map((row) => (
                  <tr key={row.draw_number} className="transition hover:bg-slate-800/35">
                    <td className="py-2.5 font-mono font-semibold text-slate-200">
                      {row.draw_number}
                    </td>
                    <td className="py-2.5 font-mono text-slate-400">{row.draw_date}</td>
                    <td className="py-2.5">
                      <div className="flex items-center gap-1.5">
                        {row.front_numbers.map((n) => (
                          <LotteryBall key={`f-${n}`} num={n} zone="front" mode={mode} size="sm" />
                        ))}
                        <span className="mx-0.5 text-slate-600">+</span>
                        {row.back_numbers.map((n) => (
                          <LotteryBall key={`b-${n}`} num={n} zone="back" mode={mode} size="sm" />
                        ))}
                      </div>
                    </td>
                    <td className="py-2.5 font-mono text-slate-300">
                      {row.sum_val} / {row.span_val}
                    </td>
                    <td className="py-2.5 font-mono text-slate-300">
                      {row.odd_even_ratio} / AC{row.ac_val}
                    </td>
                    <td className="py-2.5">
                      <span className="rounded bg-slate-800/80 px-2 py-0.5 text-[11px] text-amber-200/90">
                        {row.ganzhi_day} · {row.wuxing_day}
                      </span>
                    </td>
                  </tr>
                ))}
                {recentDraws.length === 0 && (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-slate-500">
                      暂无数据，请点击右上角「刷新」拉取历史开奖
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Sync logs panel */}
        <div className="hud-card rounded-2xl p-5 lg:col-span-4">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h3 className="text-sm font-semibold text-white">数据同步遥测</h3>
              <p className="text-xs text-slate-400">启动增量 / 21:30 定时 / 手动刷新</p>
            </div>
          </div>

          <div className="space-y-2.5">
            {syncLogs.slice(0, 8).map((log) => (
              <div
                key={log.id}
                className="rounded-xl border border-slate-800/80 bg-slate-950/55 px-3.5 py-2.5 text-xs"
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5">
                    <span
                      className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${
                        log.lottery_type === 'ssq'
                          ? 'bg-rose-500/20 text-rose-300'
                          : 'bg-blue-500/20 text-blue-300'
                      }`}
                    >
                      {log.lottery_type === 'ssq' ? '双色球' : '大乐透'}
                    </span>
                    <span className="text-[11px] text-slate-400">
                      {log.trigger === 'startup'
                        ? '启动增量'
                        : log.trigger === 'scheduled'
                          ? '21:30定时'
                          : log.trigger === 'retry'
                            ? '阶梯重试'
                            : '手动刷新'}
                    </span>
                  </div>
                  <span className="font-mono text-[11px] text-slate-500">{log.duration_ms}ms</span>
                </div>
                <p className="mt-1 text-[11px] text-slate-300">{log.message}</p>
                <div className="mt-1 flex items-center justify-between text-[10px] text-slate-500">
                  <span>源: {log.source || '--'}</span>
                  <span className="font-mono">{log.created_at.replace('T', ' ')}</span>
                </div>
              </div>
            ))}
            {syncLogs.length === 0 && (
              <div className="py-10 text-center text-xs text-slate-500">暂无同步日志</div>
            )}
          </div>
        </div>
      </section>
    </div>
  )
}
