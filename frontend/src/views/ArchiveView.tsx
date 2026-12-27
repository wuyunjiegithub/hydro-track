import { useEffect, useState } from 'react'
import { ChevronLeft, ChevronRight, Grid3X3, ListFilter, RotateCcw, Search, SearchCheck } from 'lucide-react'
import { fetchDraws } from '../api'
import { LotteryBall } from '../components/LotteryBall'
import { PrizeCheckerPanel } from '../components/PrizeCheckerPanel'
import { TrendMatrixPanel } from '../components/TrendMatrixPanel'
import type { DrawsPageResponse, LotteryType } from '../types'
import { usePersistedState } from '../utils/usePersistedState'

interface Props {
  mode: LotteryType
  refreshToken: number
}

type ArchiveTab = 'list' | 'trend' | 'checker'

function formatMoney(yuan: number): string {
  if (!yuan) return '--'
  if (yuan >= 100_000_000) return `${(yuan / 100_000_000).toFixed(2)}亿`
  if (yuan >= 10_000) return `${(yuan / 10_000).toFixed(0)}万`
  return `${yuan}`
}

export function ArchiveView({ mode, refreshToken }: Props) {
  const [subTab, setSubTab] = usePersistedState<ArchiveTab>('lottolab.archive.subTab', 'list')
  const [data, setData] = useState<DrawsPageResponse | null>(null)
  const [loading, setLoading] = useState(false)
  const [page, setPage] = useState(1)
  const [drawNumber, setDrawNumber] = useState('')
  const [includeFront, setIncludeFront] = useState('')
  const [includeBack, setIncludeBack] = useState('')
  const [dateFrom, setDateFrom] = useState('')
  const [dateTo, setDateTo] = useState('')

  const [applied, setApplied] = useState({
    drawNumber: '',
    includeFront: '',
    includeBack: '',
    dateFrom: '',
    dateTo: '',
  })

  useEffect(() => {
    setPage(1)
  }, [mode])

  useEffect(() => {
    if (subTab !== 'list') return
    let cancelled = false
    setLoading(true)
    fetchDraws({
      lottery_type: mode,
      page,
      page_size: 20,
      draw_number: applied.drawNumber,
      include_front: applied.includeFront,
      include_back: applied.includeBack,
      date_from: applied.dateFrom,
      date_to: applied.dateTo,
    })
      .then((res) => {
        if (!cancelled) setData(res)
      })
      .catch(() => {
        if (!cancelled) setData(null)
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [subTab, mode, page, applied, refreshToken])

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault()
    setPage(1)
    setApplied({ drawNumber, includeFront, includeBack, dateFrom, dateTo })
  }

  const handleReset = () => {
    setDrawNumber('')
    setIncludeFront('')
    setIncludeBack('')
    setDateFrom('')
    setDateTo('')
    setPage(1)
    setApplied({ drawNumber: '', includeFront: '', includeBack: '', dateFrom: '', dateTo: '' })
  }

  return (
    <div className="space-y-5">
      {/* Sub-tab switch */}
      <div className="hud-card flex flex-wrap items-center justify-between gap-3 rounded-2xl px-4 py-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {[
            { id: 'list' as ArchiveTab, label: '历史开奖检索', icon: ListFilter },
            { id: 'trend' as ArchiveTab, label: '互动彩球走势图', icon: Grid3X3 },
            { id: 'checker' as ArchiveTab, label: '历史撞号检测器', icon: SearchCheck },
          ].map((t) => {
            const Icon = t.icon
            const active = subTab === t.id
            return (
              <button
                key={t.id}
                onClick={() => setSubTab(t.id)}
                className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
                  active
                    ? 'bg-cyan-500/20 text-cyan-100 ring-1 ring-cyan-400/50'
                    : 'bg-slate-900/60 text-slate-400 hover:bg-slate-800/80 hover:text-slate-200'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {t.label}
              </button>
            )
          })}
        </div>
        <span className="text-xs text-slate-400">
          当前模式：<strong className="text-white">{mode === 'ssq' ? '双色球 SSQ' : '超级大乐透 DLT'}</strong>
        </span>
      </div>

      {subTab === 'trend' && <TrendMatrixPanel mode={mode} refreshToken={refreshToken} />}
      {subTab === 'checker' && <PrizeCheckerPanel mode={mode} />}

      {subTab === 'list' && (
        <>
          {/* Filter Bar */}
          <form onSubmit={handleSearch} className="hud-card rounded-2xl p-4 sm:p-5">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-semibold text-white">
                  {mode === 'ssq' ? '双色球' : '超级大乐透'}历史开奖档案馆
                </h2>
                <p className="text-xs text-slate-400">
                  本地 SQLite 毫秒检索 · 当前命中{' '}
                  <span className="font-mono font-semibold text-cyan-300">
                    {data?.total.toLocaleString() ?? '--'}
                  </span>{' '}
                  期
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleReset}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/70 px-3 py-1.5 text-xs text-slate-300 transition hover:bg-slate-700"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  重置
                </button>
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-500/20 px-4 py-1.5 text-xs font-semibold text-cyan-200 ring-1 ring-cyan-500/40 transition hover:bg-cyan-500/30"
                >
                  <Search className="h-3.5 w-3.5" />
                  检索
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
              <input
                type="text"
                value={drawNumber}
                onChange={(e) => setDrawNumber(e.target.value)}
                placeholder="期号模糊查，如 20261"
                className="rounded-xl border border-slate-700/80 bg-slate-950/75 px-3 py-2 text-xs text-white placeholder-slate-500 outline-none focus:border-cyan-500"
              />
              <input
                type="text"
                value={includeFront}
                onChange={(e) => setIncludeFront(e.target.value)}
                placeholder={mode === 'ssq' ? '必含红球（空格/逗号），如 7 18' : '必含前区（空格/逗号），如 5，22'}
                className="rounded-xl border border-slate-700/80 bg-slate-950/75 px-3 py-2 text-xs text-white placeholder-slate-500 outline-none focus:border-cyan-500"
              />
              <input
                type="text"
                value={includeBack}
                onChange={(e) => setIncludeBack(e.target.value)}
                placeholder={mode === 'ssq' ? '必含蓝球，如 13' : '必含后区（空格/逗号），如 3 11'}
                className="rounded-xl border border-slate-700/80 bg-slate-950/75 px-3 py-2 text-xs text-white placeholder-slate-500 outline-none focus:border-cyan-500"
              />
              <input
                type="date"
                value={dateFrom}
                onChange={(e) => setDateFrom(e.target.value)}
                className="rounded-xl border border-slate-700/80 bg-slate-950/75 px-3 py-2 text-xs text-slate-200 outline-none focus:border-cyan-500"
              />
              <input
                type="date"
                value={dateTo}
                onChange={(e) => setDateTo(e.target.value)}
                className="rounded-xl border border-slate-700/80 bg-slate-950/75 px-3 py-2 text-xs text-slate-200 outline-none focus:border-cyan-500"
              />
            </div>
          </form>

          {/* Desktop Table & Mobile Cards */}
          <div className="hud-card overflow-hidden rounded-2xl">
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-800 bg-slate-950/50 text-slate-400">
                    <th className="px-4 py-3 font-medium">期号</th>
                    <th className="px-4 py-3 font-medium">日期</th>
                    <th className="px-4 py-3 font-medium">开奖彩球</th>
                    <th className="px-4 py-3 font-medium">和值</th>
                    <th className="px-4 py-3 font-medium">跨度</th>
                    <th className="px-4 py-3 font-medium">奇偶 / 大小</th>
                    <th className="px-4 py-3 font-medium">三区比 / AC</th>
                    <th className="px-4 py-3 font-medium">连 / 重</th>
                    <th className="px-4 py-3 font-medium">日柱五行</th>
                    <th className="px-4 py-3 text-right font-medium">奖池</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60">
                  {loading && (
                    <tr>
                      <td colSpan={10} className="py-12 text-center text-slate-400">
                        检索本地数据库中...
                      </td>
                    </tr>
                  )}
                  {!loading &&
                    data?.items.map((row) => (
                      <tr key={row.draw_number} className="transition hover:bg-slate-800/35">
                        <td className="px-4 py-2.5 font-mono font-semibold text-white">
                          {row.draw_number}
                        </td>
                        <td className="px-4 py-2.5 font-mono text-slate-400">{row.draw_date}</td>
                        <td className="px-4 py-2.5">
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
                        <td className="px-4 py-2.5 font-mono text-slate-200">{row.sum_val}</td>
                        <td className="px-4 py-2.5 font-mono text-slate-200">{row.span_val}</td>
                        <td className="px-4 py-2.5 font-mono text-slate-300">
                          {row.odd_even_ratio} / {row.big_small_ratio}
                        </td>
                        <td className="px-4 py-2.5 font-mono text-slate-300">
                          {row.zone_ratio} · AC{row.ac_val}
                        </td>
                        <td className="px-4 py-2.5 font-mono text-slate-300">
                          {row.consecutive_count} / {row.repeat_count}
                        </td>
                        <td className="px-4 py-2.5">
                          <span className="rounded bg-slate-800/80 px-2 py-0.5 text-[11px] text-amber-200/90">
                            {row.ganzhi_day} {row.wuxing_day}
                          </span>
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono text-amber-300">
                          {formatMoney(row.prize_pool)}
                        </td>
                      </tr>
                    ))}
                  {!loading && (!data || data.items.length === 0) && (
                    <tr>
                      <td colSpan={10} className="py-12 text-center text-slate-500">
                        暂无符合条件的历史开奖记录
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            <div className="divide-y divide-slate-800/70 md:hidden">
              {loading ? (
                <div className="py-10 text-center text-xs text-slate-400">检索本地数据库中...</div>
              ) : data && data.items.length > 0 ? (
                data.items.map((row) => (
                  <div key={row.draw_number} className="space-y-2.5 p-4">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-mono font-semibold text-white">第 {row.draw_number} 期</span>
                      <span className="font-mono text-slate-400">{row.draw_date}</span>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {row.front_numbers.map((n) => (
                        <LotteryBall key={`mf-${n}`} num={n} zone="front" mode={mode} size="sm" />
                      ))}
                      <span className="mx-0.5 text-slate-600">+</span>
                      {row.back_numbers.map((n) => (
                        <LotteryBall key={`mb-${n}`} num={n} zone="back" mode={mode} size="sm" />
                      ))}
                    </div>
                    <div className="flex flex-wrap gap-2 text-[11px] text-slate-400">
                      <span>和值 {row.sum_val}</span>
                      <span>·</span>
                      <span>跨度 {row.span_val}</span>
                      <span>·</span>
                      <span>奇偶 {row.odd_even_ratio}</span>
                      <span>·</span>
                      <span className="text-amber-200/90">
                        {row.ganzhi_day} {row.wuxing_day}
                      </span>
                    </div>
                  </div>
                ))
              ) : (
                <div className="py-10 text-center text-xs text-slate-500">暂无符合条件的记录</div>
              )}
            </div>

            {data && data.total_pages > 1 && (
              <div className="flex items-center justify-between border-t border-slate-800 px-4 py-3 text-xs">
                <span className="text-slate-400">
                  第 <span className="font-mono text-white">{data.page}</span> /{' '}
                  <span className="font-mono text-slate-300">{data.total_pages}</span> 页
                </span>
                <div className="flex items-center gap-2">
                  <button
                    disabled={page <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-slate-200 transition hover:bg-slate-800 disabled:opacity-40"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" />
                    上一页
                  </button>
                  <button
                    disabled={page >= data.total_pages}
                    onClick={() => setPage((p) => Math.min(data.total_pages, p + 1))}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-slate-200 transition hover:bg-slate-800 disabled:opacity-40"
                  >
                    下一页
                    <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  )
}
