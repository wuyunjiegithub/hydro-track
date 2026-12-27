import { useCallback, useEffect, useState } from 'react'
import {
  BookmarkPlus,
  Compass,
  Eye,
  Flame,
  Moon,
  RefreshCw,
  RotateCcw,
  Shuffle,
  Sparkles,
  Star,
} from 'lucide-react'
import { createVirtualTicket, fetchFortuneReading } from '../api'
import { LotteryBall } from './LotteryBall'
import type { FortuneResponse, LotteryType, TarotCardItem } from '../types'
import { usePersistedState } from '../utils/usePersistedState'

interface Props {
  mode: LotteryType
  refreshToken: number
  onToast: (msg: string) => void
}

type MysticFilter = 'all' | 'east' | 'west'
type FollowKind = 'wuxing' | 'bagua' | 'zodiac' | 'tarot'

const ELEMENT_BADGE: Record<string, string> = {
  火: 'bg-rose-500/20 text-rose-200 ring-1 ring-rose-400/40',
  水: 'bg-cyan-500/20 text-cyan-200 ring-1 ring-cyan-400/40',
  风: 'bg-violet-500/20 text-violet-200 ring-1 ring-violet-400/40',
  土: 'bg-amber-500/20 text-amber-200 ring-1 ring-amber-400/40',
}

const ELEMENT_CARD_GLOW: Record<string, string> = {
  火: 'from-rose-950/85 via-slate-950/95 to-amber-950/75 border-rose-400/45',
  水: 'from-cyan-950/85 via-slate-950/95 to-indigo-950/80 border-cyan-400/45',
  风: 'from-violet-950/85 via-slate-950/95 to-sky-950/80 border-violet-400/45',
  土: 'from-amber-950/80 via-slate-950/95 to-emerald-950/75 border-amber-400/45',
}

function TarotFlipCard({
  card,
  index,
  flipped,
  onFlip,
}: {
  card: TarotCardItem
  index: number
  flipped: boolean
  onFlip: () => void
}) {
  const glowCls = ELEMENT_CARD_GLOW[card.element] ?? ELEMENT_CARD_GLOW['风']
  const elBadge = ELEMENT_BADGE[card.element] ?? ELEMENT_BADGE['风']

  return (
    <button
      type="button"
      onClick={onFlip}
      className="tarot-scene group h-[290px] w-full cursor-pointer text-left focus:outline-none sm:h-[308px]"
      title={flipped ? '点击翻回牌背' : '点击揭示牌面'}
    >
      <div className={`tarot-card-inner ${flipped ? 'tarot-card-flipped' : ''}`}>
        {/* ── CARD BACK (Unflipped) ── */}
        <div className="tarot-face tarot-back-pattern flex flex-col items-center justify-between border border-amber-400/40 p-4 shadow-[0_14px_34px_-12px_rgba(0,0,0,0.85)] transition group-hover:border-amber-300/80 group-hover:shadow-[0_0_28px_-8px_rgba(251,191,36,0.45)]">
          <div className="flex w-full items-center justify-between text-[10px] font-semibold tracking-wider text-amber-200/80">
            <span>ARCANA · 0{index + 1}</span>
            <span className="rounded-full border border-amber-400/30 bg-amber-500/10 px-2 py-0.5">
              {card.position.split(' · ')[0]}
            </span>
          </div>

          <div className="relative flex h-28 w-28 items-center justify-center">
            <div className="absolute inset-0 rounded-full border border-amber-300/25 transition-transform duration-700 group-hover:rotate-45" />
            <div className="absolute inset-2.5 rotate-45 rounded-lg border border-amber-400/35 transition-transform duration-700 group-hover:rotate-90" />
            <div className="absolute inset-5 rounded-full border border-violet-300/30" />
            <Sparkles className="h-7 w-7 text-amber-300 drop-shadow-[0_0_10px_rgba(251,191,36,0.75)]" />
          </div>

          <div className="w-full space-y-1 text-center">
            <div className="text-xs font-semibold text-amber-100">{card.position}</div>
            <div className="inline-flex items-center gap-1 rounded-full bg-amber-400/15 px-2.5 py-0.5 text-[10px] text-amber-200">
              <Eye className="h-3 w-3" />
              点击翻开揭示
            </div>
          </div>
        </div>

        {/* ── CARD FRONT (Flipped) ── */}
        <div
          className={`tarot-face tarot-face-front flex flex-col justify-between border bg-gradient-to-b p-3.5 shadow-[0_16px_38px_-12px_rgba(0,0,0,0.9)] ${glowCls}`}
        >
          <div className="flex items-center justify-between gap-1">
            <span className="text-[10px] font-medium text-slate-300">
              {card.position.split(' · ')[0]}
            </span>
            <span
              className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                card.is_reversed
                  ? 'bg-fuchsia-500/25 text-fuchsia-200 ring-1 ring-fuchsia-400/45'
                  : 'bg-emerald-500/25 text-emerald-200 ring-1 ring-emerald-400/45'
              }`}
            >
              {card.orientation}
            </span>
          </div>

          <div className="my-1 flex flex-col items-center text-center">
            <div
              className={`relative flex h-20 w-20 flex-col items-center justify-center rounded-full border border-amber-300/40 bg-slate-950/75 shadow-[inset_0_0_18px_rgba(251,191,36,0.18)] transition-transform ${
                card.is_reversed ? 'rotate-180' : ''
              }`}
              title={card.is_reversed ? '逆位星盘倒悬' : '正位星盘'}
            >
              <span className="font-serif text-xl font-bold tracking-widest text-amber-200">
                {card.roman}
              </span>
              <span className="font-mono text-[9px] text-amber-400/80">
                #{String(card.num).padStart(2, '0')}
              </span>
            </div>

            <div className="mt-2.5 text-base font-bold tracking-wide text-white">{card.name}</div>
            <div className="text-[10px] tracking-wider text-slate-400">{card.en}</div>
            <span className={`mt-1.5 rounded-full px-2 py-0.5 text-[10px] font-medium ${elBadge}`}>
              {card.element}元素 · 圣数 {card.num}
            </span>
          </div>

          <div className="rounded-xl border border-slate-700/60 bg-slate-950/75 p-2.5 text-[11px] leading-relaxed text-slate-200">
            {card.meaning}
          </div>
        </div>
      </div>
    </button>
  )
}

export function FortunePanel({ mode, refreshToken, onToast }: Props) {
  const [filter, setFilter] = usePersistedState<MysticFilter>('lottolab.fortune.filter', 'all')
  const [userZodiac, setUserZodiac] = usePersistedState<string>(
    'lottolab.fortune.zodiac',
    'scorpio',
  )
  const [tarotSeed, setTarotSeed] = useState<string | null>(null)
  const [data, setData] = useState<FortuneResponse | null>(null)
  const [loading, setLoading] = useState<boolean>(false)
  const [flipped, setFlipped] = useState<[boolean, boolean, boolean]>([false, false, false])
  const [savingKind, setSavingKind] = useState<FollowKind | null>(null)

  const loadFortune = useCallback(
    async (zodiacId: string, seed: string | null) => {
      setLoading(true)
      try {
        const res = await fetchFortuneReading({
          lottery_type: mode,
          user_zodiac: zodiacId,
          tarot_seed: seed,
        })
        setData(res)
      } finally {
        setLoading(false)
      }
    },
    [mode],
  )

  useEffect(() => {
    loadFortune(userZodiac, tarotSeed)
  }, [loadFortune, userZodiac, tarotSeed, refreshToken])

  useEffect(() => {
    if (!data) return
    if (tarotSeed === null) {
      const t1 = setTimeout(() => setFlipped([true, false, false]), 180)
      const t2 = setTimeout(() => setFlipped([true, true, false]), 360)
      const t3 = setTimeout(() => setFlipped([true, true, true]), 540)
      return () => {
        clearTimeout(t1)
        clearTimeout(t2)
        clearTimeout(t3)
      }
    }
  }, [data?.target_issue, data?.lottery_type, tarotSeed])

  const handleToggleCard = (idx: number) => {
    setFlipped((prev) => {
      const next = [...prev] as [boolean, boolean, boolean]
      next[idx] = !next[idx]
      return next
    })
  }

  const handleFlipAll = () => {
    setFlipped([true, false, false])
    setTimeout(() => setFlipped([true, true, false]), 160)
    setTimeout(() => setFlipped([true, true, true]), 320)
  }

  const handleReshuffle = () => {
    setFlipped([false, false, false])
    const newSeed = `shuffle-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
    setTimeout(() => {
      setTarotSeed(newSeed)
    }, 240)
    onToast('塔罗牌阵已重新洗牌！点击任意牌面或「一键翻牌」揭示新运势')
  }

  const handleRestoreFixed = () => {
    setFlipped([false, false, false])
    setTimeout(() => {
      setTarotSeed(null)
    }, 220)
    onToast('已恢复本期确定性「天机定阵」（与算法擂台回测完全一致）')
  }

  const handleFollowFortune = async (kind: FollowKind) => {
    if (!data) return
    setSavingKind(kind)
    try {
      const section = data[kind]
      const labelMap: Record<FollowKind, string> = {
        wuxing: '阴阳五行',
        bagua: '梅花易数八卦',
        zodiac: '星座星象',
        tarot: '塔罗三牌阵',
      }
      const noteMap: Record<FollowKind, string> = {
        wuxing: `阴阳五行日柱幸运注 · ${data.wuxing.meta.ganzhi_day}(${data.wuxing.meta.wuxing_day})`,
        bagua: `周易八卦幸运注 · 本卦「${data.bagua.meta.main_hexagram}」→变「${data.bagua.meta.changed_hexagram}」`,
        zodiac: `星座星象幸运注 · ${data.zodiac.meta.active_sign.symbol}${data.zodiac.meta.active_sign.name} (${data.zodiac.meta.lunar.name})`,
        tarot: `塔罗三牌阵幸运注 · ${data.tarot.meta.spread.map((c) => `${c.name}(${c.orientation})`).join('/')}`,
      }
      await createVirtualTicket({
        lottery_type: mode,
        target_issue: data.target_issue,
        source_tag: `fortune_${kind}`,
        play_mode: 'single',
        is_append: false,
        ticket: section.ticket,
        bets: section.ticket.bets,
        cost: section.ticket.cost,
        note: noteMap[kind],
      })
      onToast(`已将「${labelMap[kind]}」幸运单注存入虚拟账本 → 第 ${data.target_issue} 期！`)
    } finally {
      setSavingKind(null)
    }
  }

  const allFlipped = flipped.every(Boolean)
  const anyFlipped = flipped.some(Boolean)
  const showEast = filter === 'all' || filter === 'east'
  const showWest = filter === 'all' || filter === 'west'

  return (
    <div className="space-y-4">
      {/* Header Banner + East/West Quick Filter */}
      <div className="hud-card flex flex-wrap items-center justify-between gap-3 rounded-2xl px-4 py-3 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <Sparkles className="h-4 w-4 text-amber-300" />
          <span className="font-semibold text-white">东西方玄学趣味排盘舱</span>
          {data && (
            <span className="rounded-full border border-cyan-500/30 bg-cyan-500/10 px-2.5 py-0.5 font-mono text-[11px] text-cyan-200">
              第 {data.target_issue} 期 · {data.target_draw_date}
            </span>
          )}
          {loading && (
            <span className="inline-flex items-center gap-1 text-cyan-300">
              <RefreshCw className="h-3 w-3 animate-spin" /> 排盘中...
            </span>
          )}
        </div>

        <div className="flex rounded-lg border border-slate-800 bg-slate-950/75 p-0.5">
          {[
            { id: 'all' as MysticFilter, label: '东西方全部 (4套)' },
            { id: 'east' as MysticFilter, label: '东方 · 五行八卦' },
            { id: 'west' as MysticFilter, label: '西方 · 星座塔罗' },
          ].map((f) => (
            <button
              key={f.id}
              onClick={() => setFilter(f.id)}
              className={`rounded-md px-2.5 py-1 transition ${
                filter === f.id
                  ? 'bg-amber-500/25 font-semibold text-amber-100'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {/* ════════════════ SECTION 1: EASTERN METAPHYSICS (WUXING + BAGUA) ════════════════ */}
      {data && showEast && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {/* East Card 1: Yin-Yang WuXing */}
          <div className="hud-card flex flex-col justify-between space-y-4 rounded-2xl border-amber-500/30 p-4 sm:p-5">
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5 text-sm font-bold text-amber-200">
                  <Flame className="h-4 w-4 text-amber-400" />
                  下期阴阳五行日柱排盘
                </span>
                <span className="font-mono text-[11px] text-slate-400">
                  {data.wuxing.meta.target_date}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 px-4 py-2 text-center">
                  <div className="text-[10px] text-amber-300/80">干支日柱</div>
                  <div className="text-lg font-bold text-amber-100">
                    {data.wuxing.meta.ganzhi_day}
                  </div>
                </div>
                <div className="rounded-xl border border-slate-800 bg-slate-950/70 px-4 py-2 text-center">
                  <div className="text-[10px] text-slate-400">日柱五行</div>
                  <div className="text-lg font-bold text-white">
                    {data.wuxing.meta.wuxing_day}
                  </div>
                </div>
                <div className="min-w-0 flex-1 space-y-1 text-xs leading-relaxed text-slate-300">
                  <div>
                    当日旺相五行：
                    <strong className="text-amber-200">
                      {data.wuxing.meta.prosperous_wuxing.join(' · ')}
                    </strong>
                  </div>
                  <div className="text-[11px] text-slate-400">{data.wuxing.meta.yinyang_note}</div>
                </div>
              </div>
            </div>

            <div className="rounded-2xl border border-amber-500/25 bg-slate-950/75 p-3.5 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-amber-200">
                  河图五行生克幸运单注 (¥2)
                </span>
                <button
                  onClick={() => handleFollowFortune('wuxing')}
                  disabled={savingKind !== null}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-400/40 bg-emerald-500/20 px-3 py-1 text-xs font-semibold text-emerald-100 transition hover:bg-emerald-500/30 disabled:opacity-50"
                >
                  <BookmarkPlus className="h-3.5 w-3.5" />
                  {savingKind === 'wuxing' ? '存入中...' : '模拟跟单 ¥2'}
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {data.wuxing.lucky_front.map((n) => {
                  const info = data.wuxing.top_front.find((x) => x.number === n)
                  return (
                    <LotteryBall
                      key={`wxf-${n}`}
                      num={n}
                      zone="front"
                      mode={mode}
                      size="sm"
                      title={info ? `${info.reason} (${info.score}分)` : undefined}
                    />
                  )
                })}
                <span className="mx-1 text-sm font-bold text-slate-500">+</span>
                {data.wuxing.lucky_back.map((n) => {
                  const info = data.wuxing.top_back.find((x) => x.number === n)
                  return (
                    <LotteryBall
                      key={`wxb-${n}`}
                      num={n}
                      zone="back"
                      mode={mode}
                      size="sm"
                      title={info ? `${info.reason} (${info.score}分)` : undefined}
                    />
                  )
                })}
              </div>
              <div className="flex flex-wrap gap-1.5 text-[10px] text-slate-400">
                {data.wuxing.top_front.slice(0, 4).map((b) => (
                  <span
                    key={`wxr-${b.number}`}
                    className="rounded border border-slate-800 bg-slate-900/70 px-1.5 py-0.5"
                  >
                    <strong className="font-mono text-slate-200">
                      {String(b.number).padStart(2, '0')}
                    </strong>{' '}
                    {b.reason}
                  </span>
                ))}
              </div>
            </div>
          </div>

          {/* East Card 2: Zhouyi Bagua / Meihua Yishu */}
          <div className="hud-card flex flex-col justify-between space-y-4 rounded-2xl border-violet-500/30 p-4 sm:p-5">
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5 text-sm font-bold text-violet-200">
                  <Compass className="h-4 w-4 text-violet-400" />
                  周易八卦 · 梅花易数 64 卦起卦
                </span>
                <span className="font-mono text-[11px] text-slate-400">
                  第 {data.bagua.meta.target_issue} 期 · 第 {data.bagua.meta.moving_line} 爻动
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <div className="rounded-xl border border-violet-500/35 bg-violet-500/15 px-4 py-2 text-center">
                  <div className="text-[10px] text-violet-300">本卦</div>
                  <div className="text-lg font-bold text-white">
                    {data.bagua.meta.main_hexagram}
                  </div>
                </div>
                <div className="min-w-0 flex-1 space-y-1.5 text-xs">
                  <div className="text-slate-300">
                    上 <strong className="text-cyan-200">{data.bagua.meta.upper_trigram}</strong> / 下{' '}
                    <strong className="text-cyan-200">{data.bagua.meta.lower_trigram}</strong>
                    <span className="ml-2 text-[11px] text-slate-400">
                      互「{data.bagua.meta.hu_hexagram}」→ 变「{data.bagua.meta.changed_hexagram}」
                    </span>
                  </div>
                  <div className="rounded-lg bg-slate-950/65 px-2.5 py-1.5 text-[11px] text-amber-200">
                    卦象简批：{data.bagua.meta.brief}
                  </div>
                </div>
              </div>
            </div>

            <div className="rounded-2xl border border-violet-500/25 bg-slate-950/75 p-3.5 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-violet-200">
                  卦宫动爻落位幸运单注 (¥2)
                </span>
                <button
                  onClick={() => handleFollowFortune('bagua')}
                  disabled={savingKind !== null}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-400/40 bg-emerald-500/20 px-3 py-1 text-xs font-semibold text-emerald-100 transition hover:bg-emerald-500/30 disabled:opacity-50"
                >
                  <BookmarkPlus className="h-3.5 w-3.5" />
                  {savingKind === 'bagua' ? '存入中...' : '模拟跟单 ¥2'}
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {data.bagua.lucky_front.map((n) => {
                  const info = data.bagua.top_front.find((x) => x.number === n)
                  return (
                    <LotteryBall
                      key={`bgf-${n}`}
                      num={n}
                      zone="front"
                      mode={mode}
                      size="sm"
                      title={info ? `${info.reason} (${info.score}分)` : undefined}
                    />
                  )
                })}
                <span className="mx-1 text-sm font-bold text-slate-500">+</span>
                {data.bagua.lucky_back.map((n) => {
                  const info = data.bagua.top_back.find((x) => x.number === n)
                  return (
                    <LotteryBall
                      key={`bgb-${n}`}
                      num={n}
                      zone="back"
                      mode={mode}
                      size="sm"
                      title={info ? `${info.reason} (${info.score}分)` : undefined}
                    />
                  )
                })}
              </div>
              <div className="flex flex-wrap gap-1.5 text-[10px] text-slate-400">
                {data.bagua.top_front.slice(0, 4).map((b) => (
                  <span
                    key={`bgr-${b.number}`}
                    className="rounded border border-slate-800 bg-slate-900/70 px-1.5 py-0.5"
                  >
                    <strong className="font-mono text-slate-200">
                      {String(b.number).padStart(2, '0')}
                    </strong>{' '}
                    {b.reason}
                  </span>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ════════════════ SECTION 2: WESTERN METAPHYSICS (ZODIAC + 3D TAROT) ════════════════ */}
      {data && showWest && (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
          {/* LEFT 5 COLS: PERSONAL ZODIAC HOROSCOPE */}
          <div className="hud-card flex flex-col justify-between space-y-4 rounded-2xl p-4 sm:p-5 xl:col-span-5">
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Moon className="h-4 w-4 text-cyan-300" />
                  <h3 className="text-sm font-bold text-white">我的星座星象排盘</h3>
                </div>
                <span className="text-[11px] text-slate-400">选择专属星座（刷新记住）</span>
              </div>

              <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-4">
                {data.all_signs.map((s) => {
                  const active = s.id === userZodiac
                  return (
                    <button
                      key={s.id}
                      onClick={() => setUserZodiac(s.id)}
                      className={`flex flex-col items-center rounded-xl border px-2 py-2 text-center transition ${
                        active
                          ? 'border-cyan-400/70 bg-cyan-500/20 text-white shadow-[0_0_16px_-6px_rgba(34,211,238,0.65)]'
                          : 'border-slate-800/80 bg-slate-950/60 text-slate-300 hover:border-slate-600 hover:bg-slate-900/80'
                      }`}
                    >
                      <div className="flex items-center gap-1">
                        <span className="text-sm leading-none">{s.symbol}</span>
                        <span className="text-xs font-semibold">{s.name}</span>
                      </div>
                      <span className="mt-0.5 text-[10px] text-slate-400">
                        {s.element}象 · {s.date_range}
                      </span>
                    </button>
                  )
                })}
              </div>

              <div className="space-y-3 rounded-2xl border border-indigo-500/30 bg-gradient-to-br from-indigo-950/60 via-slate-950/80 to-cyan-950/40 p-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-cyan-400/40 bg-cyan-500/15 text-2xl">
                      {data.zodiac.meta.active_sign.symbol}
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-base font-bold text-white">
                          {data.zodiac.meta.active_sign.name}
                        </span>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                            ELEMENT_BADGE[data.zodiac.meta.active_sign.element] ?? ''
                          }`}
                        >
                          {data.zodiac.meta.active_sign.element}象 · 守护星{' '}
                          {data.zodiac.meta.active_sign.ruler}
                        </span>
                      </div>
                      <div className="mt-0.5 text-[11px] text-slate-400">
                        开奖日太阳落座：{data.zodiac.meta.sun_sign.symbol}{' '}
                        {data.zodiac.meta.sun_sign.name}
                        {' · '}
                        <span
                          className={
                            data.zodiac.meta.element_harmony
                              ? 'font-semibold text-emerald-300'
                              : 'text-amber-300'
                          }
                        >
                          {data.zodiac.meta.element_harmony ? '✨ 四象同频共振' : '🌗 跨象平衡互补'}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="text-right">
                    <div className="text-[10px] text-slate-400">本期趣味财运</div>
                    <div className="mt-0.5 flex items-center justify-end gap-0.5">
                      {Array.from({ length: 5 }, (_, i) => (
                        <Star
                          key={i}
                          className={`h-3.5 w-3.5 ${
                            i < data.zodiac.meta.wealth_stars
                              ? 'fill-amber-400 text-amber-400'
                              : 'text-slate-700'
                          }`}
                        />
                      ))}
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-800/80 bg-slate-950/75 px-3 py-2 text-xs">
                  <div className="flex items-center gap-2">
                    <span className="text-lg leading-none">{data.zodiac.meta.lunar.icon}</span>
                    <div>
                      <span className="font-semibold text-amber-200">
                        {data.zodiac.meta.lunar.name}
                      </span>
                      <span className="ml-2 font-mono text-[11px] text-slate-400">
                        月龄 {data.zodiac.meta.lunar.age} 天 · 照明度{' '}
                        {data.zodiac.meta.lunar.illumination}%
                      </span>
                    </div>
                  </div>
                  <span className="text-[11px] text-cyan-200">
                    {data.zodiac.meta.lunar.energy}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2 text-[11px]">
                  <span className="rounded-lg border border-slate-700/70 bg-slate-900/70 px-2.5 py-1 text-slate-300">
                    幸运色：<strong className="text-white">{data.zodiac.meta.lucky_color}</strong>
                  </span>
                  <span className="rounded-lg border border-slate-700/70 bg-slate-900/70 px-2.5 py-1 text-slate-300">
                    幸运尾数：
                    <strong className="font-mono text-amber-300">
                      {data.zodiac.meta.lucky_tails.join(' / ')}
                    </strong>
                  </span>
                </div>
                <p className="text-xs italic text-slate-300">“{data.zodiac.meta.motto}”</p>
              </div>
            </div>

            <div className="space-y-3 rounded-2xl border border-cyan-500/25 bg-slate-950/80 p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-cyan-200">
                  <Compass className="h-3.5 w-3.5" />
                  {data.zodiac.meta.active_sign.name} 本期星象幸运单注 (¥2)
                </div>
                <button
                  onClick={() => handleFollowFortune('zodiac')}
                  disabled={savingKind !== null}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-400/40 bg-emerald-500/20 px-3 py-1.5 text-xs font-semibold text-emerald-100 transition hover:bg-emerald-500/30 disabled:opacity-50"
                >
                  <BookmarkPlus className="h-3.5 w-3.5" />
                  {savingKind === 'zodiac' ? '存入中...' : '模拟跟单 ¥2'}
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {data.zodiac.lucky_front.map((n) => {
                  const info = data.zodiac.top_front.find((x) => x.number === n)
                  return (
                    <LotteryBall
                      key={`zf-${n}`}
                      num={n}
                      zone="front"
                      mode={mode}
                      size="md"
                      title={info ? `${info.reason} (${info.score}分)` : undefined}
                    />
                  )
                })}
                <span className="mx-1 text-sm font-bold text-slate-500">+</span>
                {data.zodiac.lucky_back.map((n) => {
                  const info = data.zodiac.top_back.find((x) => x.number === n)
                  return (
                    <LotteryBall
                      key={`zb-${n}`}
                      num={n}
                      zone="back"
                      mode={mode}
                      size="md"
                      title={info ? `${info.reason} (${info.score}分)` : undefined}
                    />
                  )
                })}
              </div>

              <div className="flex flex-wrap gap-1.5 pt-0.5 text-[10px] text-slate-400">
                {data.zodiac.top_front.slice(0, 4).map((b) => (
                  <span
                    key={`zr-${b.number}`}
                    className="rounded border border-slate-800 bg-slate-900/70 px-1.5 py-0.5"
                  >
                    <strong className="font-mono text-slate-200">
                      {String(b.number).padStart(2, '0')}
                    </strong>{' '}
                    {b.reason}
                  </span>
                ))}
              </div>
            </div>
          </div>

          {/* RIGHT 7 COLS: 3D-FLIP MAJOR ARCANA TAROT SPREAD */}
          <div className="hud-card flex flex-col justify-between space-y-4 rounded-2xl p-4 sm:p-5 xl:col-span-7">
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2">
                    <Sparkles className="h-4 w-4 text-amber-300" />
                    <h3 className="text-sm font-bold text-white">韦特大阿卡纳 · 深空三牌阵</h3>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                        data.tarot.is_custom_shuffle
                          ? 'bg-fuchsia-500/20 text-fuchsia-200 ring-1 ring-fuchsia-400/40'
                          : 'bg-amber-500/20 text-amber-200 ring-1 ring-amber-400/40'
                      }`}
                    >
                      {data.tarot.is_custom_shuffle ? '自由洗牌局' : '本期天机定阵'}
                    </span>
                  </div>
                  <p className="mt-0.5 text-[11px] text-slate-400">
                    22 张大阿卡纳无放回抽三张（过去 / 现在 / 未来），点击任意卡牌体验 3D 翻牌揭示正逆位与圣数落球
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 text-xs">
                  {!allFlipped && (
                    <button
                      onClick={handleFlipAll}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-amber-400/50 bg-amber-500/20 px-3 py-1.5 font-semibold text-amber-100 transition hover:bg-amber-500/30"
                    >
                      <Eye className="h-3.5 w-3.5" />
                      一键翻牌
                    </button>
                  )}
                  <button
                    onClick={handleReshuffle}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-violet-400/45 bg-violet-500/20 px-3 py-1.5 font-semibold text-violet-100 transition hover:bg-violet-500/30"
                  >
                    <Shuffle className="h-3.5 w-3.5" />
                    重新洗牌抽一局
                  </button>
                  {data.tarot.is_custom_shuffle && (
                    <button
                      onClick={handleRestoreFixed}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-900/80 px-2.5 py-1.5 text-slate-300 transition hover:border-slate-500 hover:text-white"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      恢复天机定阵
                    </button>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-3">
                {data.tarot.meta.spread.map((card, idx) => (
                  <TarotFlipCard
                    key={`${data.tarot.tarot_seed}-${card.num}-${idx}`}
                    card={card}
                    index={idx}
                    flipped={flipped[idx]}
                    onFlip={() => handleToggleCard(idx)}
                  />
                ))}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-400/25 bg-amber-500/5 px-3.5 py-2.5 text-xs">
                <div className="flex items-center gap-2">
                  <span className="rounded bg-amber-500/20 px-2 py-0.5 text-[11px] font-bold text-amber-200">
                    牌阵总评
                  </span>
                  <span className="text-slate-200">
                    {anyFlipped
                      ? data.tarot.meta.overall_energy
                      : '牌面尚未揭示，请点击上方任意塔罗牌或「一键翻牌」查看牌阵感应…'}
                  </span>
                </div>
                {anyFlipped && (
                  <span className="font-mono text-[11px] text-amber-200/80">
                    圣数锚点：{data.tarot.meta.spread.map((c) => c.roman).join(' · ')}
                  </span>
                )}
              </div>
            </div>

            <div className="space-y-3 rounded-2xl border border-violet-500/30 bg-slate-950/80 p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-violet-200">
                  <Sparkles className="h-3.5 w-3.5 text-amber-300" />
                  塔罗牌阵感应幸运单注 (¥2)
                </div>
                <button
                  onClick={() => handleFollowFortune('tarot')}
                  disabled={savingKind !== null}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-400/40 bg-emerald-500/20 px-3 py-1.5 text-xs font-semibold text-emerald-100 transition hover:bg-emerald-500/30 disabled:opacity-50"
                >
                  <BookmarkPlus className="h-3.5 w-3.5" />
                  {savingKind === 'tarot' ? '存入中...' : '模拟跟单 ¥2'}
                </button>
              </div>

              {anyFlipped ? (
                <>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {data.tarot.lucky_front.map((n) => {
                      const info = data.tarot.top_front.find((x) => x.number === n)
                      return (
                        <LotteryBall
                          key={`tf-${n}`}
                          num={n}
                          zone="front"
                          mode={mode}
                          size="md"
                          title={info ? `${info.reason} (${info.score}分)` : undefined}
                        />
                      )
                    })}
                    <span className="mx-1 text-sm font-bold text-slate-500">+</span>
                    {data.tarot.lucky_back.map((n) => {
                      const info = data.tarot.top_back.find((x) => x.number === n)
                      return (
                        <LotteryBall
                          key={`tb-${n}`}
                          num={n}
                          zone="back"
                          mode={mode}
                          size="md"
                          title={info ? `${info.reason} (${info.score}分)` : undefined}
                        />
                      )
                    })}
                  </div>
                  <div className="flex flex-wrap gap-1.5 pt-0.5 text-[10px] text-slate-400">
                    {data.tarot.top_front.slice(0, 4).map((b) => (
                      <span
                        key={`tr-${b.number}`}
                        className="rounded border border-slate-800 bg-slate-900/70 px-1.5 py-0.5"
                      >
                        <strong className="font-mono text-slate-200">
                          {String(b.number).padStart(2, '0')}
                        </strong>{' '}
                        {b.reason}
                      </span>
                    ))}
                  </div>
                </>
              ) : (
                <div className="flex items-center justify-between rounded-xl border border-dashed border-violet-500/30 bg-violet-950/20 px-4 py-3 text-xs text-violet-200/80">
                  <span>翻开至少一张塔罗牌后，立即显现本期大阿卡纳感应幸运号码！</span>
                  <button
                    onClick={handleFlipAll}
                    className="rounded-lg bg-amber-500/20 px-2.5 py-1 font-semibold text-amber-200 hover:bg-amber-500/30"
                  >
                    立即揭示
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Rational Entertainment Footer */}
      <div className="rounded-xl border border-slate-800/80 bg-slate-950/60 px-4 py-2.5 text-[11px] text-slate-400">
        ✨ 提示：五行、八卦、星座月相与塔罗三牌阵均已接入算法擂台回测，属于趣味文化娱乐玩法。彩票开奖为严格独立随机事件，请理性娱乐、量力而行。
      </div>
    </div>
  )
}
