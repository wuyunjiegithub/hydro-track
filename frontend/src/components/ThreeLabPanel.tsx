import { useEffect, useMemo, useState } from 'react'
import {
  Box,
  Compass,
  Crosshair,
  Eye,
  Flame,
  Grid2x2,
  Layers,
  Network,
  Orbit,
  RefreshCw,
  RotateCcw,
  Snowflake,
  Sparkles,
  Target,
} from 'lucide-react'
import { fetchPartnerAnalysis, fetchThreeLabDataset } from '../api'
import { LotteryBall } from './LotteryBall'
import {
  ObservatoryCanvas3D,
  type CameraPreset,
  type CustomPhaseBeacon,
  type ThreeSceneMode,
} from './three/ObservatoryCanvas3D'
import type {
  LotteryType,
  PartnerAnalysisResponse,
  ThreeLabDatasetResponse,
  ThreePhasePoint,
} from '../types'
import { parseBallNumbers } from '../utils/parseNumbers'
import { usePersistedState } from '../utils/usePersistedState'

interface Props {
  mode: LotteryType
  periods: number
  enable3d: boolean
  refreshToken: number
}

function calcAcValue(nums: number[]): number {
  const sorted = [...nums].sort((a, b) => a - b)
  const diffs = new Set<number>()
  for (let i = 0; i < sorted.length; i++) {
    for (let j = i + 1; j < sorted.length; j++) {
      diffs.add(sorted[j] - sorted[i])
    }
  }
  return Math.max(0, diffs.size - (sorted.length - 1))
}

function heatBadgeCls(ratio: number): string {
  if (ratio >= 1.45) return 'bg-rose-500/25 text-rose-200 border-rose-400/40'
  if (ratio >= 1.15) return 'bg-amber-500/20 text-amber-200 border-amber-400/35'
  if (ratio <= 0.65) return 'bg-indigo-500/25 text-indigo-200 border-indigo-400/40'
  if (ratio <= 0.85) return 'bg-sky-500/20 text-sky-200 border-sky-400/35'
  return 'bg-emerald-500/15 text-emerald-200 border-emerald-400/30'
}

export default function ThreeLabPanel({ mode, periods, enable3d, refreshToken }: Props) {
  const [sceneMode, setSceneMode] = usePersistedState<ThreeSceneMode>(
    'lottolab.3d.scene',
    'terrain',
  )
  const [viewMode, setViewMode] = useState<'3d' | '2d'>(enable3d ? '3d' : '2d')
  const [cameraPreset, setCameraPreset] = useState<{ preset: CameraPreset; seq: number }>({
    preset: 'default',
    seq: 0,
  })
  const [autoRotate, setAutoRotate] = useState<boolean>(false)

  const [data, setData] = useState<ThreeLabDatasetResponse | null>(null)
  const [loading, setLoading] = useState<boolean>(false)

  // Scene 1: Terrain state
  const [terrainZone, setTerrainZone] = useState<'front' | 'back'>('front')
  const [terrainMetric, setTerrainMetric] = useState<'heat' | 'miss'>('heat')
  const [selectedTerrainNum, setSelectedTerrainNum] = useState<number | null>(null)

  // Scene 2: Galaxy state
  const [galaxyEdgeMode, setGalaxyEdgeMode] = useState<'hot' | 'cold'>('hot')
  const [galaxyEdgeLimit, setGalaxyEdgeLimit] = useState<number>(65)
  const [selectedGalaxyNums, setSelectedGalaxyNums] = useState<number[]>([])
  const [tripletData, setTripletData] = useState<PartnerAnalysisResponse | null>(null)
  const [tripletLoading, setTripletLoading] = useState<boolean>(false)

  // Scene 3: Phase Cube state
  const [phaseColorBy, setPhaseColorBy] = useState<'recency' | 'odd_even'>('recency')
  const [showCoreBox, setShowCoreBox] = useState<boolean>(true)
  const [selectedPhasePoint, setSelectedPhasePoint] = useState<ThreePhasePoint | null>(null)
  const [customNumsInput, setCustomNumsInput] = useState<string>('')

  // Sync with global Settings 3D toggle
  useEffect(() => {
    setViewMode(enable3d ? '3d' : '2d')
  }, [enable3d])

  // Reset mode-specific selections cleanly when switching SSQ <-> DLT
  useEffect(() => {
    setSelectedTerrainNum(null)
    setSelectedGalaxyNums([])
    setTripletData(null)
    setSelectedPhasePoint(null)
    setCustomNumsInput('')
  }, [mode])

  // Load 3D dataset
  useEffect(() => {
    let cancelled = false
    setLoading(true)
    fetchThreeLabDataset(mode, periods)
      .then((res) => {
        if (!cancelled) {
          setData(res)
          setSelectedPhasePoint((curr) => curr ?? res.phase_cube.latest_beacon)
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [mode, periods, refreshToken])

  // When 2 balls are selected in Galaxy, fetch real 3-ball "铁三角" third-ball partners!
  useEffect(() => {
    if (sceneMode !== 'galaxy' || selectedGalaxyNums.length !== 2) {
      setTripletData(null)
      return
    }
    let cancelled = false
    setTripletLoading(true)
    fetchPartnerAnalysis(mode, selectedGalaxyNums, periods)
      .then((res) => {
        if (!cancelled) setTripletData(res)
      })
      .finally(() => {
        if (!cancelled) setTripletLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [sceneMode, selectedGalaxyNums, mode, periods])

  const handleToggleGalaxyNum = (num: number) => {
    setSelectedGalaxyNums((prev) => {
      if (prev.includes(num)) return prev.filter((x) => x !== num)
      if (prev.length >= 2) return [prev[1], num]
      return [...prev, num]
    })
  }

  const galaxyTripletPartners = useMemo(() => {
    if (!tripletData) return []
    const list = [...tripletData.front_partners]
    if (galaxyEdgeMode === 'hot') {
      list.sort((a, b) => b.co_count - a.co_count || a.current_miss - b.current_miss)
    } else {
      list.sort((a, b) => a.co_count - b.co_count || b.current_miss - a.current_miss)
    }
    return list.slice(0, 6)
  }, [tripletData, galaxyEdgeMode])

  const galaxyTripletThirdNums = useMemo(
    () => galaxyTripletPartners.slice(0, 3).map((p) => p.number),
    [galaxyTripletPartners],
  )

  // Compute custom user ticket beacon for Phase Cube
  const customBeacon = useMemo<CustomPhaseBeacon | null>(() => {
    if (!data || !customNumsInput.trim()) return null
    const parsed = parseBallNumbers(customNumsInput, data.front_range)
    if (parsed.length !== data.front_pick) return null
    const sum_val = parsed.reduce((acc, v) => acc + v, 0)
    const span_val = parsed[parsed.length - 1] - parsed[0]
    const ac_val = calcAcValue(parsed)
    const { sum, span, ac } = data.phase_cube.axes
    const in_core =
      sum_val >= sum.p10 &&
      sum_val <= sum.p90 &&
      span_val >= span.p10 &&
      span_val <= span.p90 &&
      ac_val >= ac.p10 &&
      ac_val <= ac.p90
    return { front: parsed, sum_val, span_val, ac_val, in_core }
  }, [data, customNumsInput])

  const activeTerrainZone = data
    ? terrainZone === 'front'
      ? data.terrain.front
      : data.terrain.back
    : null

  // Terrain quick highlights (hottest recent, breakout, deepest overdue)
  const terrainQuickLists = useMemo(() => {
    if (!activeTerrainZone) return { hottest: [], overdue: [] }
    const profiles = Object.values(activeTerrainZone.profiles)
    const hottest = [...profiles].sort((a, b) => b.heat_10 - a.heat_10 || b.heat_30 - a.heat_30).slice(0, 6)
    const overdue = [...profiles].sort((a, b) => b.current_miss - a.current_miss).slice(0, 6)
    return { hottest, overdue }
  }, [activeTerrainZone])

  const selectedGalaxyNode = useMemo(() => {
    if (!data || selectedGalaxyNums.length === 0) return null
    const lastSel = selectedGalaxyNums[selectedGalaxyNums.length - 1]
    return data.galaxy.nodes.find((n) => n.number === lastSel) ?? null
  }, [data, selectedGalaxyNums])

  const triggerPreset = (preset: CameraPreset) => {
    setCameraPreset((prev) => ({ preset, seq: prev.seq + 1 }))
  }

  return (
    <div className="space-y-4">
      {/* ═══════════════ TOP SCENE & VIEW MODE CONTROL STRIP ═══════════════ */}
      <div className="hud-card flex flex-wrap items-center justify-between gap-3 rounded-2xl p-3.5 sm:px-5">
        <div className="flex flex-wrap items-center gap-1.5">
          {[
            { id: 'terrain' as ThreeSceneMode, label: '3D 时空冷热柱阵', icon: Layers },
            { id: 'galaxy' as ThreeSceneMode, label: '3D 共现伴生星云', icon: Network },
            { id: 'phase_cube' as ThreeSceneMode, label: '3D 形态相位立方体', icon: Box },
          ].map((s) => {
            const Icon = s.icon
            const active = sceneMode === s.id
            return (
              <button
                key={s.id}
                onClick={() => setSceneMode(s.id)}
                className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
                  active
                    ? 'bg-cyan-500/20 text-cyan-100 ring-1 ring-cyan-400/50 shadow-[0_0_16px_-6px_rgba(34,211,238,0.65)]'
                    : 'bg-slate-900/65 text-slate-400 hover:bg-slate-800/80 hover:text-slate-200'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {s.label}
              </button>
            )
          })}
        </div>

        {/* Right: Scene-Specific Quick Toggles + 3D/2D Mode Switch */}
        <div className="flex flex-wrap items-center gap-2 text-xs">
          {sceneMode === 'terrain' && (
            <>
              <div className="flex rounded-lg border border-slate-800 bg-slate-950/75 p-0.5">
                <button
                  onClick={() => {
                    setTerrainZone('front')
                    setSelectedTerrainNum(null)
                  }}
                  className={`rounded-md px-2.5 py-1 transition ${
                    terrainZone === 'front'
                      ? 'bg-slate-800 font-semibold text-white'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {mode === 'ssq' ? '红球 (1-33)' : '前区 (1-35)'}
                </button>
                <button
                  onClick={() => {
                    setTerrainZone('back')
                    setSelectedTerrainNum(null)
                  }}
                  className={`rounded-md px-2.5 py-1 transition ${
                    terrainZone === 'back'
                      ? 'bg-slate-800 font-semibold text-white'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {mode === 'ssq' ? '蓝球 (1-16)' : '后区 (1-12)'}
                </button>
              </div>
              <div className="flex rounded-lg border border-slate-800 bg-slate-950/75 p-0.5">
                <button
                  onClick={() => setTerrainMetric('heat')}
                  className={`rounded-md px-2.5 py-1 transition ${
                    terrainMetric === 'heat'
                      ? 'bg-rose-500/25 font-semibold text-rose-200'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  热度倍率
                </button>
                <button
                  onClick={() => setTerrainMetric('miss')}
                  className={`rounded-md px-2.5 py-1 transition ${
                    terrainMetric === 'miss'
                      ? 'bg-indigo-500/25 font-semibold text-indigo-200'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  遗漏欲出深度
                </button>
              </div>
            </>
          )}

          {sceneMode === 'galaxy' && (
            <>
              <div className="flex rounded-lg border border-slate-800 bg-slate-950/75 p-0.5">
                <button
                  onClick={() => setGalaxyEdgeMode('hot')}
                  className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 transition ${
                    galaxyEdgeMode === 'hot'
                      ? 'bg-rose-500/25 font-semibold text-rose-200'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <Flame className="h-3 w-3" /> 高热连线
                </button>
                <button
                  onClick={() => setGalaxyEdgeMode('cold')}
                  className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 transition ${
                    galaxyEdgeMode === 'cold'
                      ? 'bg-indigo-500/30 font-semibold text-indigo-200'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <Snowflake className="h-3 w-3" /> 极冷逆向视角
                </button>
              </div>
              <label className="hidden items-center gap-1.5 rounded-lg border border-slate-800 bg-slate-950/75 px-2.5 py-1 text-[11px] text-slate-300 sm:inline-flex">
                <span>连线 {galaxyEdgeLimit} 条</span>
                <input
                  type="range"
                  min={15}
                  max={110}
                  step={5}
                  value={galaxyEdgeLimit}
                  onChange={(e) => setGalaxyEdgeLimit(Number(e.target.value))}
                  className="w-16 accent-cyan-400"
                />
              </label>
            </>
          )}

          {sceneMode === 'phase_cube' && (
            <>
              <div className="flex rounded-lg border border-slate-800 bg-slate-950/75 p-0.5">
                <button
                  onClick={() => setPhaseColorBy('recency')}
                  className={`rounded-md px-2.5 py-1 transition ${
                    phaseColorBy === 'recency'
                      ? 'bg-cyan-500/25 font-semibold text-cyan-200'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  按时间着色
                </button>
                <button
                  onClick={() => setPhaseColorBy('odd_even')}
                  className={`rounded-md px-2.5 py-1 transition ${
                    phaseColorBy === 'odd_even'
                      ? 'bg-emerald-500/25 font-semibold text-emerald-200'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  按奇偶着色
                </button>
              </div>
              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-800 bg-slate-950/75 px-2.5 py-1 text-[11px] text-slate-300">
                <input
                  type="checkbox"
                  checked={showCoreBox}
                  onChange={(e) => setShowCoreBox(e.target.checked)}
                  className="accent-cyan-400"
                />
                核心常态盒
              </label>
            </>
          )}

          {/* 3D / 2D Lightweight Fallback Switch */}
          <div className="flex rounded-lg border border-slate-700/80 bg-slate-950 p-0.5">
            <button
              onClick={() => setViewMode('3d')}
              className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-semibold transition ${
                viewMode === '3d'
                  ? 'bg-cyan-500/25 text-cyan-100'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Orbit className="h-3 w-3" /> 3D
            </button>
            <button
              onClick={() => setViewMode('2d')}
              className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-semibold transition ${
                viewMode === '2d'
                  ? 'bg-amber-500/25 text-amber-100'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Grid2x2 className="h-3 w-3" /> 2D
            </button>
          </div>
        </div>
      </div>

      {/* Loading banner */}
      {loading && !data && (
        <div className="hud-card flex h-[480px] items-center justify-center rounded-2xl text-sm text-cyan-200">
          <RefreshCw className="mr-2 h-4 w-4 animate-spin" /> 正在构建深空三维空间坐标矩阵...
        </div>
      )}

      {/* ═══════════════ MAIN 12-COL SPLIT: 8-COL VIEWPORT | 4-COL INSPECTOR ═══════════════ */}
      {data && (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
          {/* LEFT 8 COLS: 3D WEBGL OR 2D FALLBACK VIEWPORT */}
          <div className="hud-card relative overflow-hidden rounded-2xl p-2 xl:col-span-8">
            {viewMode === '3d' ? (
              <div className="relative h-[430px] w-full sm:h-[560px]">
                <ObservatoryCanvas3D
                  data={data}
                  mode={mode}
                  sceneMode={sceneMode}
                  cameraPreset={cameraPreset}
                  autoRotate={autoRotate}
                  terrainZone={terrainZone}
                  terrainMetric={terrainMetric}
                  selectedTerrainNum={selectedTerrainNum}
                  onSelectTerrainNum={(n) =>
                    setSelectedTerrainNum((curr) => (curr === n ? null : n))
                  }
                  galaxyEdgeMode={galaxyEdgeMode}
                  galaxyEdgeLimit={galaxyEdgeLimit}
                  selectedGalaxyNums={selectedGalaxyNums}
                  galaxyTripletThirds={galaxyTripletThirdNums}
                  onToggleGalaxyNum={handleToggleGalaxyNum}
                  phaseColorBy={phaseColorBy}
                  showCoreBox={showCoreBox}
                  customBeacon={customBeacon}
                  selectedPhasePoint={selectedPhasePoint}
                  onSelectPhasePoint={setSelectedPhasePoint}
                />

                {/* Top-Left Compact Legend Overlay */}
                <div className="pointer-events-none absolute left-3 top-3 z-20 flex flex-wrap items-center gap-2 rounded-xl border border-slate-700/60 bg-slate-950/78 px-3 py-1.5 text-[11px] backdrop-blur-md">
                  {sceneMode === 'terrain' && (
                    <>
                      <span className="font-semibold text-white">
                        {terrainMetric === 'heat' ? '高度 = 相对理论热度倍率' : '高度 = 欲出指数 (当前遗漏/均值)'}
                      </span>
                      <span className="text-slate-400">|</span>
                      <span className="text-indigo-300">■ 冷</span>
                      <span className="text-emerald-300">■ 温</span>
                      <span className="text-rose-300">■ 热</span>
                    </>
                  )}
                  {sceneMode === 'galaxy' && (
                    <>
                      <span className="font-semibold text-white">
                        {galaxyEdgeMode === 'hot' ? '🔥 高热共现引力网' : '❄️ 极冷组合逆向网'}
                      </span>
                      <span className="text-slate-400">|</span>
                      <span className="text-amber-200">点 1 球看拍档 · 点 2 球亮 3D 铁三角</span>
                    </>
                  )}
                  {sceneMode === 'phase_cube' && (
                    <>
                      <span className="text-rose-300">● 最新期+近5期轨迹</span>
                      <span className="text-emerald-300">◆ 融合推演</span>
                      {customBeacon && <span className="text-amber-300">◆ 自选验号</span>}
                    </>
                  )}
                </div>

                {/* Bottom-Left Camera Controls Bar */}
                <div className="absolute bottom-3 left-3 z-20 flex flex-wrap items-center gap-1 rounded-xl border border-slate-700/65 bg-slate-950/82 p-1 text-[11px] backdrop-blur-md">
                  {(
                    [
                      { id: 'default', label: '斜视' },
                      { id: 'top', label: '俯视' },
                      { id: 'front', label: '正面' },
                      { id: 'side', label: '侧面' },
                    ] as { id: CameraPreset; label: string }[]
                  ).map((p) => (
                    <button
                      key={p.id}
                      onClick={() => triggerPreset(p.id)}
                      className="rounded-lg px-2 py-1 text-slate-300 transition hover:bg-slate-800 hover:text-white"
                    >
                      {p.label}
                    </button>
                  ))}
                  <span className="mx-0.5 h-3.5 w-px bg-slate-700" />
                  <button
                    onClick={() => setAutoRotate((v) => !v)}
                    className={`rounded-lg px-2 py-1 transition ${
                      autoRotate
                        ? 'bg-cyan-500/25 font-semibold text-cyan-200'
                        : 'text-slate-400 hover:bg-slate-800 hover:text-white'
                    }`}
                  >
                    {autoRotate ? '巡航中' : '缓慢巡航'}
                  </button>
                  <button
                    onClick={() => {
                      setAutoRotate(false)
                      triggerPreset('default')
                    }}
                    title="重置相机"
                    className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                  </button>
                </div>

                {/* Bottom-Right Subtle Controls Hint */}
                <div className="pointer-events-none absolute bottom-3 right-3 z-20 hidden rounded-lg bg-slate-950/70 px-2.5 py-1 text-[10px] text-slate-400 sm:block">
                  左键拖拽旋转 · 滚轮缩放 · 右键平移 · 点击选中柱/球
                </div>
              </div>
            ) : (
              /* ═══════════════ 2D LIGHTWEIGHT FALLBACK VIEW ═══════════════ */
              <div className="flex h-[460px] flex-col overflow-hidden rounded-xl sm:h-[560px]">
                {/* Pinned 2D Banner Header (never scrolls away) */}
                <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-slate-800/90 bg-[#070f20] px-3.5 py-2.5 text-xs">
                  <span className="font-semibold text-amber-200">
                    2D 轻量平面视图（零 WebGL 性能开销，点击同样联动右侧诊断舱）
                  </span>
                  <button
                    onClick={() => setViewMode('3d')}
                    className="inline-flex items-center gap-1 rounded-lg border border-cyan-500/40 bg-cyan-500/15 px-2.5 py-1 text-[11px] text-cyan-200 hover:bg-cyan-500/25"
                  >
                    <Orbit className="h-3 w-3" /> 切回 3D 视口
                  </button>
                </div>

                {/* Independent Scroll Body below pinned header */}
                <div className="min-h-0 flex-1 overflow-auto lg:overscroll-contain">
                  {sceneMode === 'terrain' && activeTerrainZone && (
                    <table className="w-full border-separate border-spacing-0 text-left text-xs">
                      <thead className="sticky top-0 z-20 text-[11px] text-slate-400">
                        <tr>
                          <th className="sticky top-0 z-20 border-b border-slate-800 bg-[#081022] px-3 py-2.5">
                            球号
                          </th>
                          {activeTerrainZone.slices.map((s) => (
                            <th
                              key={s.key}
                              className="sticky top-0 z-20 border-b border-slate-800 bg-[#081022] px-2.5 py-2.5 text-center"
                            >
                              {s.label}
                            </th>
                          ))}
                          <th className="sticky top-0 z-20 border-b border-slate-800 bg-[#081022] px-2.5 py-2.5 text-center">
                            当前遗漏
                          </th>
                          <th className="sticky top-0 z-20 border-b border-slate-800 bg-[#081022] px-3 py-2.5">
                            趋势诊断
                          </th>
                        </tr>
                      </thead>
                    <tbody className="divide-y divide-slate-800/50">
                      {Array.from({ length: activeTerrainZone.range }, (_, i) => i + 1).map((n) => {
                        const prof = activeTerrainZone.profiles[n]
                        const isSel = selectedTerrainNum === n
                        return (
                          <tr
                            key={n}
                            onClick={() => setSelectedTerrainNum((c) => (c === n ? null : n))}
                            className={`cursor-pointer transition ${
                              isSel ? 'bg-amber-500/15' : 'hover:bg-slate-800/40'
                            }`}
                          >
                            <td className="px-2.5 py-1.5">
                              <LotteryBall num={n} zone={terrainZone} mode={mode} size="xs" />
                            </td>
                            {activeTerrainZone.slices.map((sl) => {
                              const b = sl.bars[n - 1]
                              return (
                                <td key={sl.key} className="px-2 py-1.5 text-center font-mono">
                                  <span
                                    className={`inline-block rounded border px-1.5 py-0.5 text-[11px] ${heatBadgeCls(b.heat_ratio)}`}
                                  >
                                    {terrainMetric === 'heat'
                                      ? `${b.heat_ratio}x`
                                      : `${b.desire_index}x`}
                                  </span>
                                </td>
                              )
                            })}
                            <td className="px-2.5 py-1.5 text-center font-mono text-slate-300">
                              {prof.current_miss === 0 ? '本期出' : `${prof.current_miss}期`}
                            </td>
                            <td className="px-2.5 py-1.5 text-[11px] text-slate-300">
                              {prof.trend_tag}
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                )}

                {sceneMode === 'galaxy' && (
                  <div className="grid grid-cols-1 gap-2 p-3 sm:grid-cols-2">
                    {(galaxyEdgeMode === 'hot' ? data.galaxy.hot_edges : data.galaxy.cold_edges)
                      .slice(0, 30)
                      .map((e, i) => (
                        <button
                          key={`${e.a}-${e.b}`}
                          onClick={() => setSelectedGalaxyNums([e.a, e.b])}
                          className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-950/70 px-3 py-2 text-xs transition hover:border-cyan-500/50"
                        >
                          <div className="flex items-center gap-1.5">
                            <span className="w-5 font-mono text-[10px] text-slate-500">#{i + 1}</span>
                            <LotteryBall num={e.a} zone="front" mode={mode} size="xs" />
                            <LotteryBall num={e.b} zone="front" mode={mode} size="xs" />
                          </div>
                          <div className="font-mono text-[11px] text-slate-300">
                            同出 <strong className="text-white">{e.count}</strong> 次 · 遗漏{' '}
                            <strong className="text-amber-300">{e.miss}</strong> 期
                          </div>
                        </button>
                      ))}
                  </div>
                )}

                {sceneMode === 'phase_cube' && (
                  <div className="space-y-2 p-3">
                    <div className="text-[11px] text-slate-400">
                      2D 和值 (X) × 跨度 (Y) 散点投影（青色框为 P10~P90 核心常态区）
                    </div>
                    <svg viewBox="0 0 640 360" className="w-full rounded-xl border border-slate-800 bg-slate-950/85">
                      {(() => {
                        const { sum, span } = data.phase_cube.axes
                        const mx = (v: number) => 48 + ((v - sum.min) / Math.max(sum.max - sum.min, 1)) * 556
                        const my = (v: number) => 316 - ((v - span.min) / Math.max(span.max - span.min, 1)) * 282
                        const cx1 = mx(sum.p10)
                        const cx2 = mx(sum.p90)
                        const cy1 = my(span.p90)
                        const cy2 = my(span.p10)
                        const pb = data.phase_cube.prediction_beacon
                        const lb = data.phase_cube.latest_beacon
                        return (
                          <>
                            <rect
                              x={cx1}
                              y={cy1}
                              width={Math.max(4, cx2 - cx1)}
                              height={Math.max(4, cy2 - cy1)}
                              fill="rgba(6,182,212,0.12)"
                              stroke="#22d3ee"
                              strokeDasharray="5 4"
                            />
                            {data.phase_cube.points.map((pt) => (
                              <circle
                                key={pt.draw_number}
                                cx={mx(pt.sum_val)}
                                cy={my(pt.span_val)}
                                r={3.2}
                                fill={pt.in_core ? 'rgba(56,189,248,0.55)' : 'rgba(148,163,184,0.35)'}
                                className="cursor-pointer"
                                onClick={() => setSelectedPhasePoint(pt)}
                              />
                            ))}
                            {lb && (
                              <circle
                                cx={mx(lb.sum_val)}
                                cy={my(lb.span_val)}
                                r={6.5}
                                fill="#f43f5e"
                                stroke="#fff"
                                strokeWidth={1.5}
                              />
                            )}
                            <rect
                              x={mx(pb.sum_val) - 5}
                              y={my(pb.span_val) - 5}
                              width={10}
                              height={10}
                              transform={`rotate(45 ${mx(pb.sum_val)} ${my(pb.span_val)})`}
                              fill="#10b981"
                              stroke="#fff"
                              strokeWidth={1.5}
                            />
                            {customBeacon && (
                              <rect
                                x={mx(customBeacon.sum_val) - 5.5}
                                y={my(customBeacon.span_val) - 5.5}
                                width={11}
                                height={11}
                                transform={`rotate(45 ${mx(customBeacon.sum_val)} ${my(customBeacon.span_val)})`}
                                fill="#fbbf24"
                                stroke="#fff"
                                strokeWidth={1.5}
                              />
                            )}
                            <text x={320} y={348} fill="#94a3b8" fontSize="11" textAnchor="middle">
                              和值 ({sum.min} ~ {sum.max})
                            </text>
                            <text x={18} y={180} fill="#94a3b8" fontSize="11" textAnchor="middle" transform="rotate(-90 18 180)">
                              跨度 ({span.min} ~ {span.max})
                            </text>
                          </>
                        )
                      })()}
                    </svg>
                  </div>
                )}
                </div>
              </div>
            )}
          </div>

          {/* RIGHT 4 COLS: TACTICAL TELEMETRY & INTERACTIVE INSPECTOR */}
          <div className="hud-card flex flex-col justify-between space-y-4 rounded-2xl p-4 sm:p-5 xl:col-span-4">
            {/* ── INSPECTOR 1: TERRAIN ── */}
            {sceneMode === 'terrain' && activeTerrainZone && (
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Compass className="h-4 w-4 text-cyan-300" />
                    <h3 className="text-sm font-bold text-white">时空冷热纵向剖面仪</h3>
                  </div>
                  {selectedTerrainNum && (
                    <button
                      onClick={() => setSelectedTerrainNum(null)}
                      className="text-[11px] text-slate-400 hover:text-white"
                    >
                      取消聚焦
                    </button>
                  )}
                </div>

                {selectedTerrainNum ? (
                  <div className="space-y-3 rounded-2xl border border-amber-400/35 bg-amber-500/5 p-3.5">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2.5">
                        <LotteryBall
                          num={selectedTerrainNum}
                          zone={terrainZone}
                          mode={mode}
                          size="md"
                        />
                        <div>
                          <div className="text-sm font-bold text-white">
                            {terrainZone === 'front' ? '前区' : '后区'}{' '}
                            {String(selectedTerrainNum).padStart(2, '0')} 号
                          </div>
                          <div className="text-[11px] text-amber-300">
                            {activeTerrainZone.profiles[selectedTerrainNum]?.trend_tag}
                          </div>
                        </div>
                      </div>
                      <div className="text-right font-mono text-xs">
                        <div className="text-slate-400">当前遗漏</div>
                        <div className="font-bold text-cyan-300">
                          {activeTerrainZone.profiles[selectedTerrainNum]?.current_miss === 0
                            ? '本期出'
                            : `${activeTerrainZone.profiles[selectedTerrainNum]?.current_miss} 期`}
                        </div>
                      </div>
                    </div>

                    {/* 4-Horizon Longitudinal Bar Comparison */}
                    <div className="space-y-2 border-t border-slate-800/80 pt-2.5">
                      {activeTerrainZone.slices.map((sl) => {
                        const b = sl.bars[selectedTerrainNum - 1]
                        const pctW = Math.min(100, Math.max(8, (b.heat_ratio / 2.2) * 100))
                        return (
                          <div key={sl.key} className="space-y-0.5 text-xs">
                            <div className="flex items-center justify-between text-[11px]">
                              <span className="text-slate-300">{sl.label}</span>
                              <span className="font-mono text-slate-200">
                                {b.count}次 ({b.rate_pct}%) ·{' '}
                                <strong className="text-amber-200">{b.heat_ratio}x</strong>
                              </span>
                            </div>
                            <div className="relative h-2 overflow-hidden rounded-full bg-slate-900">
                              {/* 1.0x marker */}
                              <div
                                className="absolute inset-y-0 w-px bg-cyan-400/70"
                                style={{ left: `${(1 / 2.2) * 100}%` }}
                              />
                              <div
                                className={`h-full rounded-full ${
                                  b.heat_ratio >= 1.25
                                    ? 'bg-gradient-to-r from-amber-500 to-rose-500'
                                    : b.heat_ratio <= 0.8
                                      ? 'bg-gradient-to-r from-indigo-500 to-sky-400'
                                      : 'bg-emerald-500'
                                }`}
                                style={{ width: `${pctW}%` }}
                              />
                            </div>
                          </div>
                        )
                      })}
                    </div>
                  </div>
                ) : (
                  <div className="rounded-xl border border-dashed border-slate-700 bg-slate-950/60 p-3.5 text-xs leading-relaxed text-slate-400">
                    点击左侧 3D 矩阵中的任意一根柱体（或点下方快捷球号），立即高亮该球从「全部历史 → 近100 → 近30 → 近10期」的四维纵深脊线。
                    <br />
                    <span className="text-cyan-300">青色透明平面 = 1.0x 理论出现率基准面</span>，穿透平面越高代表越炽热！
                  </div>
                )}

                {/* Quick Jump Lists */}
                <div className="space-y-3">
                  <div>
                    <div className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-rose-300">
                      <Flame className="h-3.5 w-3.5" /> 近10期冲刺热峰 Top 6
                    </div>
                    <div className="grid grid-cols-3 gap-1.5">
                      {terrainQuickLists.hottest.map((p) => (
                        <button
                          key={`th-${p.number}`}
                          onClick={() => setSelectedTerrainNum(p.number)}
                          className={`flex items-center justify-between rounded-lg border px-2 py-1.5 text-xs transition ${
                            selectedTerrainNum === p.number
                              ? 'border-amber-400 bg-amber-500/20'
                              : 'border-slate-800 bg-slate-950/70 hover:border-slate-600'
                          }`}
                        >
                          <LotteryBall num={p.number} zone={terrainZone} mode={mode} size="xs" />
                          <span className="font-mono text-[11px] font-semibold text-rose-300">
                            {p.heat_10}x
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <div className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-indigo-300">
                      <Snowflake className="h-3.5 w-3.5" /> 当前遗漏最深断崖 Top 6
                    </div>
                    <div className="grid grid-cols-3 gap-1.5">
                      {terrainQuickLists.overdue.map((p) => (
                        <button
                          key={`tc-${p.number}`}
                          onClick={() => setSelectedTerrainNum(p.number)}
                          className={`flex items-center justify-between rounded-lg border px-2 py-1.5 text-xs transition ${
                            selectedTerrainNum === p.number
                              ? 'border-amber-400 bg-amber-500/20'
                              : 'border-slate-800 bg-slate-950/70 hover:border-slate-600'
                          }`}
                        >
                          <LotteryBall num={p.number} zone={terrainZone} mode={mode} size="xs" />
                          <span className="font-mono text-[11px] font-semibold text-indigo-200">
                            {p.current_miss}期
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* ── INSPECTOR 2: CO-OCCURRENCE GALAXY ── */}
            {sceneMode === 'galaxy' && (
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Network className="h-4 w-4 text-cyan-300" />
                    <h3 className="text-sm font-bold text-white">伴生引力 & 铁三角探测仪</h3>
                  </div>
                  {selectedGalaxyNums.length > 0 && (
                    <button
                      onClick={() => setSelectedGalaxyNums([])}
                      className="text-[11px] text-slate-400 hover:text-white"
                    >
                      清空选中
                    </button>
                  )}
                </div>

                {/* Selected 1 or 2 Balls Bar */}
                <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3">
                  <div className="flex items-center justify-between text-[11px] text-slate-400">
                    <span>当前锁定星体（最多选 2 球自动亮 3-元铁三角）</span>
                    <span className="font-mono text-cyan-300">{selectedGalaxyNums.length}/2</span>
                  </div>
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    {selectedGalaxyNums.length === 0 ? (
                      <span className="text-xs text-slate-500">
                        在 3D 星云中点击任意号码球开始探测…
                      </span>
                    ) : (
                      selectedGalaxyNums.map((n) => (
                        <button
                          key={`sg-${n}`}
                          onClick={() => handleToggleGalaxyNum(n)}
                          title="点击移除"
                          className="inline-flex items-center gap-1 rounded-full border border-amber-400/50 bg-amber-500/15 py-0.5 pl-1 pr-2 text-xs text-amber-100"
                        >
                          <LotteryBall num={n} zone="front" mode={mode} size="xs" />
                          <span>×</span>
                        </button>
                      ))
                    )}
                  </div>
                </div>

                {/* Case A: 2 Balls Selected -> Show LIVE 3-Ball Iron Triangle! */}
                {selectedGalaxyNums.length === 2 && (
                  <div className="space-y-2.5 rounded-2xl border border-emerald-400/35 bg-emerald-500/5 p-3.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="flex items-center gap-1.5 font-bold text-emerald-200">
                        <Sparkles className="h-3.5 w-3.5" />
                        3D 铁三角第 3 球 ({galaxyEdgeMode === 'hot' ? '最热共现' : '极冷逆向'})
                      </span>
                      {tripletData && (
                        <span className="font-mono text-[10px] text-slate-400">
                          双球同出 {tripletData.group_stats.count} 次
                        </span>
                      )}
                    </div>

                    {tripletLoading ? (
                      <div className="py-4 text-center text-xs text-slate-400">
                        正在扫描 3-元铁三角共现...
                      </div>
                    ) : (
                      <div className="space-y-1.5">
                        {galaxyTripletPartners.map((p, idx) => (
                          <div
                            key={`tri-${p.number}`}
                            className="flex items-center justify-between rounded-lg border border-slate-800/80 bg-slate-950/75 px-2.5 py-1.5 text-xs"
                          >
                            <div className="flex items-center gap-2">
                              <span
                                className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-bold ${
                                  idx < 3
                                    ? 'bg-emerald-500/25 text-emerald-200'
                                    : 'bg-slate-800 text-slate-400'
                                }`}
                              >
                                {idx < 3 ? '3D已亮' : `#${idx + 1}`}
                              </span>
                              <LotteryBall num={p.number} zone="front" mode={mode} size="xs" />
                            </div>
                            <span className="font-mono text-[11px] text-slate-300">
                              三球同出 <strong className="text-white">{p.co_count}</strong> 次 · 遗漏{' '}
                              <strong className="text-amber-300">{p.current_miss}</strong> 期
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* Case B: 1 Ball Selected -> Show Hot & Cold Partner Clickable List */}
                {selectedGalaxyNums.length === 1 && selectedGalaxyNode && (
                  <div className="space-y-2.5 rounded-2xl border border-cyan-400/30 bg-slate-950/75 p-3.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-bold text-white">
                        {String(selectedGalaxyNode.number).padStart(2, '0')} 号的
                        {galaxyEdgeMode === 'hot' ? '最热好友 Top 5' : '极冷拍档 Top 5'}
                      </span>
                      <span className="text-[10px] text-cyan-300">点拍档直组铁三角</span>
                    </div>
                    <div className="space-y-1.5">
                      {(galaxyEdgeMode === 'hot'
                        ? selectedGalaxyNode.top_hot_partners
                        : selectedGalaxyNode.top_cold_partners
                      ).map((p) => (
                        <button
                          key={`gp-${p.number}`}
                          onClick={() => handleToggleGalaxyNum(p.number)}
                          className="flex w-full items-center justify-between rounded-lg border border-slate-800 bg-slate-900/70 px-2.5 py-1.5 text-xs transition hover:border-amber-400/50"
                        >
                          <div className="flex items-center gap-2">
                            <LotteryBall num={p.number} zone="front" mode={mode} size="xs" />
                            <span className="text-slate-300">点击组成双球</span>
                          </div>
                          <span className="font-mono text-[11px] text-slate-300">
                            同出 <strong className="text-white">{p.count}</strong> 次 · 漏{' '}
                            <strong className="text-amber-300">{p.miss}</strong> 期
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* Case C: Nothing Selected -> Top Pair Leaderboard */}
                {selectedGalaxyNums.length === 0 && (
                  <div className="space-y-2">
                    <div className="text-xs font-semibold text-slate-300">
                      {galaxyEdgeMode === 'hot'
                        ? `窗口 Top 6 高热双号（共 ${data.galaxy.analyzed_periods} 期）`
                        : `逆向视角 Top 6 极冷双号（共 ${data.galaxy.analyzed_periods} 期）`}
                    </div>
                    <div className="space-y-1.5">
                      {(galaxyEdgeMode === 'hot'
                        ? data.galaxy.hot_edges
                        : data.galaxy.cold_edges
                      )
                        .slice(0, 6)
                        .map((e, idx) => (
                          <button
                            key={`ge-${e.a}-${e.b}`}
                            onClick={() => setSelectedGalaxyNums([e.a, e.b])}
                            className="flex w-full items-center justify-between rounded-xl border border-slate-800 bg-slate-950/70 px-3 py-2 text-xs transition hover:border-cyan-400/50"
                          >
                            <div className="flex items-center gap-1.5">
                              <span className="w-5 font-mono text-[10px] text-slate-500">
                                #{idx + 1}
                              </span>
                              <LotteryBall num={e.a} zone="front" mode={mode} size="xs" />
                              <LotteryBall num={e.b} zone="front" mode={mode} size="xs" />
                            </div>
                            <span className="font-mono text-[11px] text-slate-300">
                              同出 <strong className="text-white">{e.count}</strong> 次 · 漏{' '}
                              <strong className="text-amber-300">{e.miss}</strong> 期
                            </span>
                          </button>
                        ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* ── INSPECTOR 3: PATTERN PHASE CUBE ── */}
            {sceneMode === 'phase_cube' && (
              <div className="space-y-3.5">
                <div className="flex items-center gap-2">
                  <Target className="h-4 w-4 text-cyan-300" />
                  <h3 className="text-sm font-bold text-white">形态相位健康诊断舱</h3>
                </div>

                {/* 80% Core Zone Telemetry */}
                <div className="rounded-xl border border-cyan-500/30 bg-cyan-500/5 p-3 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-cyan-200">三维常态核心盒 (P10~P90)</span>
                    <span className="rounded-full bg-cyan-500/20 px-2 py-0.5 font-mono text-[10px] font-bold text-cyan-100">
                      联合覆盖 {data.phase_cube.core_coverage_pct}%
                    </span>
                  </div>
                  <div className="mt-2 grid grid-cols-3 gap-2 text-center font-mono text-[11px]">
                    <div className="rounded-lg bg-slate-950/75 p-1.5">
                      <div className="text-[10px] text-slate-400">和值 (X)</div>
                      <div className="font-bold text-sky-200">
                        {data.phase_cube.axes.sum.p10}~{data.phase_cube.axes.sum.p90}
                      </div>
                    </div>
                    <div className="rounded-lg bg-slate-950/75 p-1.5">
                      <div className="text-[10px] text-slate-400">跨度 (Y)</div>
                      <div className="font-bold text-amber-200">
                        {data.phase_cube.axes.span.p10}~{data.phase_cube.axes.span.p90}
                      </div>
                    </div>
                    <div className="rounded-lg bg-slate-950/75 p-1.5">
                      <div className="text-[10px] text-slate-400">AC 值 (Z)</div>
                      <div className="font-bold text-violet-200">
                        {data.phase_cube.axes.ac.p10}~{data.phase_cube.axes.ac.p90}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Live Fusion Prediction Beacon Card */}
                <div className="rounded-xl border border-emerald-500/35 bg-emerald-500/5 p-3 text-xs space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-emerald-200">
                      ◆ 下期融合推演信标 ({data.phase_cube.prediction_beacon.target_issue})
                    </span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                        data.phase_cube.prediction_beacon.in_core
                          ? 'bg-emerald-500/25 text-emerald-200'
                          : 'bg-amber-500/25 text-amber-200'
                      }`}
                    >
                      {data.phase_cube.prediction_beacon.in_core ? '核心区内' : '边缘偏态'}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1">
                    {data.phase_cube.prediction_beacon.front.map((n) => (
                      <LotteryBall key={`pf-${n}`} num={n} zone="front" mode={mode} size="xs" />
                    ))}
                    <span className="text-slate-600">+</span>
                    {data.phase_cube.prediction_beacon.back.map((n) => (
                      <LotteryBall key={`pb-${n}`} num={n} zone="back" mode={mode} size="xs" />
                    ))}
                  </div>
                  <div className="font-mono text-[11px] text-slate-300">
                    和值 {data.phase_cube.prediction_beacon.sum_val} · 跨度{' '}
                    {data.phase_cube.prediction_beacon.span_val} · AC{' '}
                    {data.phase_cube.prediction_beacon.ac_val} · 奇偶{' '}
                    {data.phase_cube.prediction_beacon.odd_even}
                  </div>
                </div>

                {/* Interactive Custom Ticket 3D Projection Input */}
                <div className="rounded-xl border border-amber-500/35 bg-slate-950/75 p-3 text-xs space-y-2">
                  <div className="flex items-center gap-1.5 font-semibold text-amber-200">
                    <Crosshair className="h-3.5 w-3.5" />
                    投射我的自选号到 3D 立方体
                  </div>
                  <input
                    type="text"
                    value={customNumsInput}
                    onChange={(e) => setCustomNumsInput(e.target.value)}
                    placeholder={`输入 ${data.front_pick} 个前区号，如 ${
                      mode === 'ssq' ? '03 09 14 21 26 31' : '04 11 18 25 33'
                    }`}
                    className="w-full rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 font-mono text-xs text-white placeholder-slate-500 outline-none focus:border-amber-400"
                  />
                  {customBeacon ? (
                    <div className="flex items-center justify-between rounded-lg bg-amber-500/10 px-2.5 py-1.5 text-[11px]">
                      <span className="font-mono text-amber-100">
                        和{customBeacon.sum_val} / 跨{customBeacon.span_val} / AC{customBeacon.ac_val}
                      </span>
                      <span
                        className={`font-bold ${
                          customBeacon.in_core ? 'text-emerald-300' : 'text-rose-300'
                        }`}
                      >
                        {customBeacon.in_core ? '✅ 命中核心盒' : '⚠️ 偏离常态区'}
                      </span>
                    </div>
                  ) : (
                    customNumsInput.trim() && (
                      <div className="text-[10px] text-slate-400">
                        请输入恰好 {data.front_pick} 个不重复的 1~{data.front_range} 号码（支持空格/中英文逗号）
                      </div>
                    )
                  )}
                </div>

                {/* Clicked Historical Draw Detail */}
                {selectedPhasePoint && (
                  <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3 text-xs space-y-1.5">
                    <div className="flex items-center justify-between text-[11px] text-slate-400">
                      <span className="flex items-center gap-1">
                        <Eye className="h-3 w-3 text-rose-400" />
                        选中历史期次：第 <strong className="text-white">{selectedPhasePoint.draw_number}</strong> 期
                      </span>
                      <span>{selectedPhasePoint.draw_date}</span>
                    </div>
                    <div className="flex flex-wrap items-center gap-1">
                      {selectedPhasePoint.front.map((n) => (
                        <LotteryBall key={`sp-f-${n}`} num={n} zone="front" mode={mode} size="xs" />
                      ))}
                      <span className="text-slate-600">+</span>
                      {selectedPhasePoint.back.map((n) => (
                        <LotteryBall key={`sp-b-${n}`} num={n} zone="back" mode={mode} size="xs" />
                      ))}
                    </div>
                    <div className="font-mono text-[11px] text-slate-300">
                      和值 {selectedPhasePoint.sum_val} · 跨度 {selectedPhasePoint.span_val} · AC{' '}
                      {selectedPhasePoint.ac_val} · 三区 {selectedPhasePoint.zone_ratio}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Practical Footnote */}
            <div className="rounded-xl border border-slate-800/80 bg-slate-950/65 px-3 py-2 text-[10px] leading-relaxed text-slate-400">
              提示：手机端支持单指拖拽旋转、双指捏合缩放；如在老旧设备上追求极致省电，可在右上角一键切换 2D 平面视图或在「设置」中关闭 3D 动效。
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
