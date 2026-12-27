import { useEffect, useState } from 'react'
import { fetchTrendMatrix } from '../api'
import type { LotteryType, TrendMatrixResponse } from '../types'

interface Props {
  mode: LotteryType
  refreshToken: number
}

export function TrendMatrixPanel({ mode, refreshToken }: Props) {
  const [periods, setPeriods] = useState(50)
  const [showMiss, setShowMiss] = useState(true)
  const [highlightConsec, setHighlightConsec] = useState(true)
  const [highlightRepeat, setHighlightRepeat] = useState(true)
  const [data, setData] = useState<TrendMatrixResponse | null>(null)
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    fetchTrendMatrix(mode, periods)
      .then((res) => {
        if (!cancelled) setData(res)
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [mode, periods, refreshToken])

  const frontNums = Array.from({ length: data?.front_range ?? (mode === 'ssq' ? 33 : 35) }, (_, i) => i + 1)
  const backNums = Array.from({ length: data?.back_range ?? (mode === 'ssq' ? 16 : 12) }, (_, i) => i + 1)

  const hitFrontBg =
    mode === 'ssq'
      ? 'bg-gradient-to-br from-rose-400 to-rose-600 text-white shadow-sm shadow-rose-500/40'
      : 'bg-gradient-to-br from-blue-400 to-blue-700 text-white shadow-sm shadow-blue-500/40'

  const hitBackBg =
    mode === 'ssq'
      ? 'bg-gradient-to-br from-sky-400 to-sky-600 text-white shadow-sm shadow-sky-500/40'
      : 'bg-gradient-to-br from-amber-300 to-amber-500 text-slate-950 shadow-sm shadow-amber-500/40'

  return (
    <div className="space-y-4">
      <div className="hud-card flex flex-wrap items-center justify-between gap-3 rounded-2xl p-4 text-xs">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="mr-1 text-slate-400">走势期数：</span>
          {[30, 50, 100, 150].map((p) => (
            <button
              key={p}
              onClick={() => setPeriods(p)}
              className={`rounded-lg px-3 py-1.5 font-medium transition ${
                periods === p
                  ? 'bg-cyan-500/25 text-cyan-100 ring-1 ring-cyan-400/50'
                  : 'border border-slate-800 bg-slate-950/60 text-slate-400 hover:text-slate-200'
              }`}
            >
              近 {p} 期
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-3 text-slate-300">
          <label className="inline-flex cursor-pointer items-center gap-1.5">
            <input
              type="checkbox"
              checked={showMiss}
              onChange={(e) => setShowMiss(e.target.checked)}
              className="accent-cyan-400"
            />
            显示遗漏值
          </label>
          <label className="inline-flex cursor-pointer items-center gap-1.5">
            <input
              type="checkbox"
              checked={highlightConsec}
              onChange={(e) => setHighlightConsec(e.target.checked)}
              className="accent-amber-400"
            />
            <span className="inline-flex items-center gap-1">
              连号金环
              <span className="h-2 w-2 rounded-full bg-amber-400" />
            </span>
          </label>
          <label className="inline-flex cursor-pointer items-center gap-1.5">
            <input
              type="checkbox"
              checked={highlightRepeat}
              onChange={(e) => setHighlightRepeat(e.target.checked)}
              className="accent-emerald-400"
            />
            <span className="inline-flex items-center gap-1">
              重号绿点
              <span className="h-2 w-2 rounded-full bg-emerald-400" />
            </span>
          </label>
        </div>
      </div>

      <div className="hud-card overflow-hidden rounded-2xl">
        <div className="max-h-[72vh] overflow-auto">
          {loading ? (
            <div className="py-16 text-center text-xs text-slate-400">生成走势矩阵中...</div>
          ) : data && data.rows.length > 0 ? (
            <table className="w-max min-w-full border-collapse text-center font-mono text-[11px]">
              <thead className="sticky top-0 z-20 bg-[#081022]">
                <tr className="border-b border-slate-800 bg-[#081022] text-slate-400">
                  <th className="sticky left-0 top-0 z-30 border-r border-slate-800 bg-[#081022] px-3 py-2.5 text-left font-semibold text-slate-200">
                    期号
                  </th>
                  {frontNums.map((n) => (
                    <th
                      key={`hf-${n}`}
                      className="w-7 border-r border-slate-800/40 py-2 font-medium text-slate-300"
                    >
                      {String(n).padStart(2, '0')}
                    </th>
                  ))}
                  <th className="w-2 bg-slate-900/90" />
                  {backNums.map((n) => (
                    <th
                      key={`hb-${n}`}
                      className="w-7 border-r border-slate-800/40 bg-slate-900/40 py-2 font-medium text-cyan-300"
                    >
                      {String(n).padStart(2, '0')}
                    </th>
                  ))}
                  <th className="border-l border-slate-800 px-2.5 py-2 text-slate-400">和值</th>
                  <th className="px-2.5 py-2 text-slate-400">奇偶</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/45">
                {data.rows.map((row) => {
                  const consecSet = new Set(row.consecutive_numbers)
                  const repeatSet = new Set(row.repeat_numbers)
                  return (
                    <tr key={row.draw_number} className="hover:bg-slate-800/35">
                      <td className="sticky left-0 z-20 border-r border-slate-800 bg-[#081022] px-3 py-1.5 text-left font-semibold text-slate-300">
                        {row.draw_number}
                      </td>
                      {row.front_cells.map((val, idx) => {
                        const num = idx + 1
                        const isHit = val === 0
                        const isConsec = highlightConsec && isHit && consecSet.has(num)
                        const isRepeat = highlightRepeat && isHit && repeatSet.has(num)
                        return (
                          <td
                            key={`fc-${num}`}
                            className="border-r border-slate-800/30 p-0.5"
                          >
                            {isHit ? (
                              <span
                                className={`relative mx-auto flex h-5 w-5 items-center justify-center rounded-full text-[10px] font-bold ${hitFrontBg} ${
                                  isConsec ? 'ring-2 ring-amber-400' : ''
                                }`}
                                title={`第${row.draw_number}期 开出 ${String(num).padStart(2, '0')}${
                                  isConsec ? ' (连号)' : ''
                                }${isRepeat ? ' (重号)' : ''}`}
                              >
                                {String(num).padStart(2, '0')}
                                {isRepeat && (
                                  <span className="absolute -right-0.5 -top-0.5 h-1.5 w-1.5 rounded-full bg-emerald-400 ring-1 ring-slate-950" />
                                )}
                              </span>
                            ) : showMiss ? (
                              <span className="text-[10px] text-slate-600">{val}</span>
                            ) : null}
                          </td>
                        )
                      })}
                      <td className="bg-slate-900/80" />
                      {row.back_cells.map((val, idx) => {
                        const num = idx + 1
                        const isHit = val === 0
                        return (
                          <td
                            key={`bc-${num}`}
                            className="border-r border-slate-800/30 bg-slate-900/20 p-0.5"
                          >
                            {isHit ? (
                              <span
                                className={`mx-auto flex h-5 w-5 items-center justify-center rounded-full text-[10px] font-bold ${hitBackBg}`}
                              >
                                {String(num).padStart(2, '0')}
                              </span>
                            ) : showMiss ? (
                              <span className="text-[10px] text-slate-600">{val}</span>
                            ) : null}
                          </td>
                        )
                      })}
                      <td className="border-l border-slate-800 px-2 text-slate-300">{row.sum_val}</td>
                      <td className="px-2 text-slate-400">{row.odd_even}</td>
                    </tr>
                  )
                })}
              </tbody>
              <tfoot className="border-t-2 border-slate-700 bg-slate-950/90 text-[10px]">
                <tr>
                  <td className="sticky left-0 z-10 border-r border-slate-800 bg-[#081022] px-3 py-2 text-left font-semibold text-cyan-300">
                    出现次数
                  </td>
                  {data.summary.front_hits.map((v, i) => (
                    <td key={`shf-${i}`} className="py-1.5 font-semibold text-cyan-200">
                      {v}
                    </td>
                  ))}
                  <td className="bg-slate-900" />
                  {data.summary.back_hits.map((v, i) => (
                    <td key={`shb-${i}`} className="py-1.5 font-semibold text-cyan-200">
                      {v}
                    </td>
                  ))}
                  <td colSpan={2} />
                </tr>
                <tr className="border-t border-slate-800/70">
                  <td className="sticky left-0 z-10 border-r border-slate-800 bg-[#081022] px-3 py-2 text-left font-semibold text-amber-300">
                    当前遗漏
                  </td>
                  {data.summary.front_current_miss.map((v, i) => (
                    <td
                      key={`scf-${i}`}
                      className={`py-1.5 ${v >= 12 ? 'font-bold text-amber-300' : 'text-slate-400'}`}
                    >
                      {v}
                    </td>
                  ))}
                  <td className="bg-slate-900" />
                  {data.summary.back_current_miss.map((v, i) => (
                    <td
                      key={`scb-${i}`}
                      className={`py-1.5 ${v >= 12 ? 'font-bold text-amber-300' : 'text-slate-400'}`}
                    >
                      {v}
                    </td>
                  ))}
                  <td colSpan={2} />
                </tr>
                <tr className="border-t border-slate-800/70">
                  <td className="sticky left-0 z-10 border-r border-slate-800 bg-[#081022] px-3 py-2 text-left font-semibold text-slate-400">
                    最大遗漏
                  </td>
                  {data.summary.front_max_miss.map((v, i) => (
                    <td key={`smf-${i}`} className="py-1.5 text-slate-500">
                      {v}
                    </td>
                  ))}
                  <td className="bg-slate-900" />
                  {data.summary.back_max_miss.map((v, i) => (
                    <td key={`smb-${i}`} className="py-1.5 text-slate-500">
                      {v}
                    </td>
                  ))}
                  <td colSpan={2} />
                </tr>
              </tfoot>
            </table>
          ) : (
            <div className="py-12 text-center text-xs text-slate-500">暂无走势数据</div>
          )}
        </div>
      </div>
    </div>
  )
}
