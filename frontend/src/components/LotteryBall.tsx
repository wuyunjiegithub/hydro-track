import type { HotColdTier, LotteryType } from '../types'

interface Props {
  num: number
  zone: 'front' | 'back'
  mode: LotteryType
  size?: 'xs' | 'sm' | 'md' | 'lg'
  tier?: HotColdTier
  selected?: boolean
  dimmed?: boolean
  badge?: string
  onClick?: () => void
  title?: string
}

const SIZE_CLASS: Record<'xs' | 'sm' | 'md' | 'lg', string> = {
  xs: 'w-6 h-6 text-[11px]',
  sm: 'w-7 h-7 text-xs',
  md: 'w-9 h-9 text-sm',
  lg: 'w-12 h-12 sm:w-14 sm:h-14 text-lg sm:text-xl',
}

const TIER_RING: Record<HotColdTier, string> = {
  hot: 'ring-2 ring-rose-400/90',
  second_hot: 'ring-2 ring-amber-400/75',
  warm: 'ring-1 ring-emerald-400/45',
  second_cold: 'ring-2 ring-sky-400/70',
  cold: 'ring-2 ring-indigo-400/85',
}

export function LotteryBall({
  num,
  zone,
  mode,
  size = 'md',
  tier,
  selected = false,
  dimmed = false,
  badge,
  onClick,
  title,
}: Props) {
  const colorClass =
    mode === 'ssq'
      ? zone === 'front'
        ? 'ball-ssq-front'
        : 'ball-ssq-back'
      : zone === 'front'
        ? 'ball-dlt-front'
        : 'ball-dlt-back'

  const ringClass = selected
    ? 'ring-2 ring-white ring-offset-2 ring-offset-[#080f1f] scale-110'
    : tier
      ? TIER_RING[tier]
      : ''

  const interactiveClass = onClick
    ? 'cursor-pointer transition-transform hover:scale-110 active:scale-95'
    : ''

  const dimmedClass = dimmed ? 'opacity-30 grayscale-[45%]' : ''

  const Tag = onClick ? 'button' : 'span'

  return (
    <Tag
      type={onClick ? 'button' : undefined}
      onClick={onClick}
      title={title}
      className={`ball-sphere ${colorClass} ${SIZE_CLASS[size]} ${ringClass} ${interactiveClass} ${dimmedClass}`}
    >
      {String(num).padStart(2, '0')}
      {badge && (
        <span className="absolute -right-1.5 -top-1.5 rounded-full bg-amber-400 px-1 text-[9px] font-extrabold leading-tight text-slate-950 shadow">
          {badge}
        </span>
      )}
    </Tag>
  )
}
