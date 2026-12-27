import { useEffect, useState } from 'react'
import { Award, Dices, RotateCcw, SearchCheck } from 'lucide-react'
import { runPrizeCheck } from '../api'
import type { LotteryType, PrizeCheckResponse } from '../types'
import { LotteryBall } from './LotteryBall'

interface Props {
  mode: LotteryType
}

function nCr(n: number, r: number): number {
  if (r < 0 || r > n) return 0
  let res = 1
  for (let i = 1; i <= Math.min(r, n - r); i++) {
    res = (res * (n - i + 1)) / i
  }
  return Math.round(res)
}

export function PrizeCheckerPanel({ mode }: Props) {
  const frontRange = mode === 'ssq' ? 33 : 35
  const frontPick = mode === 'ssq' ? 6 : 5
  const backRange = mode === 'ssq' ? 16 : 12
  const backPick = mode === 'ssq' ? 1 : 2

  const [selectedFront, setSelectedFront] = useState<number[]>([])
  const [selectedBack, setSelectedBack] = useState<number[]>([])
  const [isAppend, setIsAppend] = useState(false)
  const [loading, setLoading] = useState(false)
  const [result, setResult] = useState<PrizeCheckResponse | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    setSelectedFront([])
    setSelectedBack([])
    setResult(null)
    setError(null)
    if (mode === 'ssq') setIsAppend(false)
  }, [mode])

  const toggleBall = (num: number, zone: 'front' | 'back') => {
    if (zone === 'front') {
      setSelectedFront((prev) =>
        prev.includes(num)
          ? prev.filter((x) => x !== num)
          : prev.length < 16
            ? [...prev, num].sort((a, b) => a - b)
            : prev,
      )
    } else {
      setSelectedBack((prev) =>
        prev.includes(num)
          ? prev.filter((x) => x !== num)
          : [...prev, num].sort((a, b) => a - b),
      )
    }
  }

  const randomPick = () => {
    const fPool = Array.from({ length: frontRange }, (_, i) => i + 1)
    const bPool = Array.from({ length: backRange }, (_, i) => i + 1)
    const shuffle = (arr: number[]) => arr.sort(() => Math.random() - 0.5)
    setSelectedFront(shuffle(fPool).slice(0, frontPick).sort((a, b) => a - b))
    setSelectedBack(shuffle(bPool).slice(0, backPick).sort((a, b) => a - b))
    setResult(null)
  }

  const bets = nCr(selectedFront.length, frontPick) * nCr(selectedBack.length, backPick)
  const unitPrice = mode === 'dlt' && isAppend ? 3 : 2
  const costPerDraw = bets * unitPrice
  const canCheck = selectedFront.length >= frontPick && selectedBack.length >= backPick

  const handleCheck = async () => {
    if (!canCheck) return
    setLoading(true)
    setError(null)
    try {
      const res = await runPrizeCheck(mode, selectedFront, selectedBack, isAppend)
      setResult(res)
    } catch (err) {
      setError(err instanceof Error ? err.message : '扫描失败')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="space-y-5">
      {/* Ball Picker Card */}
      <div className="hud-card rounded-2xl p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-white">
              历史撞号 / 中奖扫描器（支持单式与复式）
            </h3>
            <p className="mt-0.5 text-xs text-slate-400">
              选出心仪号码（至少 {frontPick} 前 + {backPick} 后），一键回溯全部历史开奖检验最高奖项与累计收益
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {mode === 'dlt' && (
              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-amber-500/35 bg-amber-500/10 px-2.5 py-1.5 text-xs text-amber-200">
                <input
                  type="checkbox"
                  checked={isAppend}
                  onChange={(e) => setIsAppend(e.target.checked)}
                  className="accent-amber-400"
                />
                追加 (3元/注)
              </label>
            )}
            <button
              type="button"
              onClick={randomPick}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-slate-200 hover:bg-slate-800"
            >
              <Dices className="h-3.5 w-3.5 text-cyan-400" />
              机选一注
            </button>
            <button
              type="button"
              onClick={() => {
                setSelectedFront([])
                setSelectedBack([])
                setResult(null)
              }}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-slate-300 hover:bg-slate-800"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              清空
            </button>
          </div>
        </div>

        <div className="mt-5 grid grid-cols-1 gap-5 lg:grid-cols-12">
          <div className="lg:col-span-8">
            <div className="mb-2 text-xs text-slate-400">
              {mode === 'ssq' ? '红球区' : '前区'}（已选{' '}
              <span className="font-mono text-white">{selectedFront.length}</span> / 至少 {frontPick}）
            </div>
            <div className="flex flex-wrap gap-2">
              {Array.from({ length: frontRange }, (_, i) => i + 1).map((n) => (
                <LotteryBall
                  key={`pf-${n}`}
                  num={n}
                  zone="front"
                  mode={mode}
                  size="sm"
                  selected={selectedFront.includes(n)}
                  dimmed={selectedFront.length > 0 && !selectedFront.includes(n)}
                  onClick={() => toggleBall(n, 'front')}
                />
              ))}
            </div>
          </div>

          <div className="lg:col-span-4">
            <div className="mb-2 text-xs text-slate-400">
              {mode === 'ssq' ? '蓝球区' : '后区'}（已选{' '}
              <span className="font-mono text-white">{selectedBack.length}</span> / 至少 {backPick}）
            </div>
            <div className="flex flex-wrap gap-2">
              {Array.from({ length: backRange }, (_, i) => i + 1).map((n) => (
                <LotteryBall
                  key={`pb-${n}`}
                  num={n}
                  zone="back"
                  mode={mode}
                  size="sm"
                  selected={selectedBack.includes(n)}
                  dimmed={selectedBack.length > 0 && !selectedBack.includes(n)}
                  onClick={() => toggleBall(n, 'back')}
                />
              ))}
            </div>
          </div>
        </div>

        {/* Action Strip */}
        <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-slate-800 pt-4">
          <div className="text-xs text-slate-300">
            当前组合：
            <strong className="font-mono text-cyan-300">{bets}</strong> 注 · 每期成本{' '}
            <strong className="font-mono text-amber-300">{costPerDraw.toLocaleString()} 元</strong>
          </div>
          <button
            disabled={!canCheck || loading}
            onClick={handleCheck}
            className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 px-5 py-2 text-xs font-semibold text-white shadow-lg shadow-cyan-500/20 transition hover:brightness-110 disabled:opacity-40"
          >
            <SearchCheck className="h-4 w-4" />
            {loading ? '扫描全量历史中...' : '全历史撞号扫描'}
          </button>
        </div>

        {error && <div className="mt-3 text-xs text-rose-400">{error}</div>}
      </div>

      {/* Results */}
      {result && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <div className="hud-card-highlight rounded-2xl p-4">
              <div className="flex items-center gap-1.5 text-xs text-slate-400">
                <Award className="h-4 w-4 text-amber-400" />
                历史最高命中
              </div>
              <div className="mt-1.5 font-mono text-xl font-bold text-amber-300">
                {result.best_win ? result.best_win.best_prize_name : '从未中奖'}
              </div>
              {result.best_win && (
                <div className="mt-1 text-[11px] text-slate-400">
                  第 {result.best_win.draw_number} 期 · {result.best_win.total_amount.toLocaleString()} 元
                </div>
              )}
            </div>

            <div className="hud-card rounded-2xl p-4">
              <div className="text-xs text-slate-400">累计有奖期数 / 命中率</div>
              <div className="mt-1.5 font-mono text-xl font-bold text-white">
                {result.win_draws_count}{' '}
                <span className="text-xs font-normal text-slate-400">
                  / {result.total_checked} 期
                </span>
              </div>
              <div className="mt-1 font-mono text-[11px] text-cyan-300">
                有奖期占比 {result.win_rate}%
              </div>
            </div>

            <div className="hud-card rounded-2xl p-4">
              <div className="text-xs text-slate-400">若期期守号总回报</div>
              <div className="mt-1.5 font-mono text-xl font-bold text-emerald-300">
                {result.total_prize.toLocaleString()} 元
              </div>
              <div className="mt-1 text-[11px] text-slate-400">
                总投入 {result.total_cost_if_all.toLocaleString()} 元
              </div>
            </div>

            <div className="hud-card rounded-2xl p-4">
              <div className="text-xs text-slate-400">守号历史 ROI</div>
              <div
                className={`mt-1.5 font-mono text-xl font-bold ${
                  result.roi >= 0 ? 'text-emerald-300' : 'text-rose-300'
                }`}
              >
                {result.roi >= 0 ? `+${result.roi}%` : `${result.roi}%`}
              </div>
              <div className="mt-1 text-[11px] text-slate-500">按 2026 奖级与历史实奖核算</div>
            </div>
          </div>

          {Object.keys(result.tier_counts).length > 0 && (
            <div className="hud-card flex flex-wrap items-center gap-2 rounded-2xl px-5 py-3.5 text-xs">
              <span className="text-slate-400">各奖级累计命中注数：</span>
              {Object.entries(result.tier_counts).map(([tier, cnt]) => (
                <span
                  key={tier}
                  className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-1 font-mono font-semibold text-amber-200"
                >
                  {tier} × {cnt}
                </span>
              ))}
            </div>
          )}

          {result.wins.length > 0 && (
            <div className="hud-card overflow-hidden rounded-2xl">
              <div className="border-b border-slate-800 px-5 py-3 text-xs text-slate-300">
                历史中奖明细（按期号倒序展示最近 {result.wins.length} 条）
              </div>
              <div className="max-h-[420px] overflow-auto">
                <table className="w-full min-w-[640px] text-left text-xs">
                  <thead className="sticky top-0 z-20 bg-[#081022] text-slate-400">
                    <tr className="border-b border-slate-800">
                      <th className="px-4 py-2.5">期号</th>
                      <th className="px-4 py-2.5">日期</th>
                      <th className="px-4 py-2.5">当期开奖号（高亮为命中）</th>
                      <th className="px-4 py-2.5">命中</th>
                      <th className="px-4 py-2.5">最高奖级</th>
                      <th className="px-4 py-2.5 text-right">当期奖金</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60">
                    {result.wins.map((w) => (
                      <tr key={w.draw_number} className="hover:bg-slate-800/35">
                        <td className="px-4 py-2 font-mono font-semibold text-white">
                          {w.draw_number}
                        </td>
                        <td className="px-4 py-2 font-mono text-slate-400">{w.draw_date}</td>
                        <td className="px-4 py-2">
                          <div className="flex items-center gap-1">
                            {w.actual_front.map((n) => (
                              <LotteryBall
                                key={`wf-${n}`}
                                num={n}
                                zone="front"
                                mode={mode}
                                size="xs"
                                selected={result.front_numbers.includes(n)}
                                dimmed={!result.front_numbers.includes(n)}
                              />
                            ))}
                            <span className="mx-0.5 text-slate-600">+</span>
                            {w.actual_back.map((n) => (
                              <LotteryBall
                                key={`wb-${n}`}
                                num={n}
                                zone="back"
                                mode={mode}
                                size="xs"
                                selected={result.back_numbers.includes(n)}
                                dimmed={!result.back_numbers.includes(n)}
                              />
                            ))}
                          </div>
                        </td>
                        <td className="px-4 py-2 font-mono text-cyan-300">
                          {w.front_hits}+{w.back_hits}
                        </td>
                        <td className="px-4 py-2 font-semibold text-amber-300">
                          {w.best_prize_name}
                        </td>
                        <td className="px-4 py-2 text-right font-mono font-semibold text-emerald-300">
                          {w.total_amount.toLocaleString()} 元
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
