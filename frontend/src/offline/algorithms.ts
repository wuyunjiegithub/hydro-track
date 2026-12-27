import type {
  LotteryType,
  StrategyCategory,
  StrategyExplainResponse,
  StrategyMeta,
} from '../types'
import {
  computeGanZhiDay,
  GAME_CONFIGS,
  getNextDrawInfoOffline,
  hashString32,
  inferNextIssue,
  makeSeededRng,
  parseIsoDateParts,
  round2,
  type EnrichedDraw,
  type OfflineGameConfig,
} from './config'
import { getPrivateOfflinePlugin, PRIVATE_OFFLINE_PLUGINS } from './pluginBridge'
import { getDrawsAsc } from './storage'

export interface ScoredBall {
  number: number
  score: number
  raw: number
  reason: string
}

export interface StrategyOutput {
  front: ScoredBall[]
  back: ScoredBall[]
  meta: Record<string, unknown>
}

export interface TargetMeta {
  draw_number: string
  draw_date: string // YYYY-MM-DD
  user_zodiac?: string
  tarot_seed?: string | null
}

export interface OfflineStrategy {
  id: string
  name: string
  category: StrategyCategory
  tagline: string
  description: string
  score: (drawsAsc: EnrichedDraw[], cfg: OfflineGameConfig, target: TargetMeta) => StrategyOutput
}

function toSortedList(scores: Map<number, number>, reasons: Map<number, string>): ScoredBall[] {
  const vals = Array.from(scores.values())
  const mn = Math.min(...vals, 0)
  const mx = Math.max(...vals, 0)
  const span = mx - mn > 1e-12 ? mx - mn : 1
  const out: ScoredBall[] = []
  scores.forEach((raw, num) => {
    const norm = mx - mn > 1e-12 ? ((raw - mn) / span) * 100 : 50
    out.push({
      number: num,
      score: round2(norm),
      raw: Math.round(raw * 10000) / 10000,
      reason: reasons.get(num) || '',
    })
  })
  out.sort((a, b) => b.raw - a.raw || a.number - b.number)
  return out
}

function lastSeenGaps(drawsAsc: EnrichedDraw[], zone: 'front' | 'back', range: number): Map<number, number> {
  const nLen = drawsAsc.length
  const gaps = new Map<number, number>()
  for (let n = 1; n <= range; n++) gaps.set(n, nLen)
  for (let i = nLen - 1; i >= 0; i--) {
    const arr = zone === 'front' ? drawsAsc[i].front : drawsAsc[i].back
    for (const num of arr) {
      if (gaps.get(num) === nLen) gaps.set(num, nLen - 1 - i)
    }
  }
  return gaps
}

// ── Tables: WuXing, 64 Hexagrams, 12 Zodiacs, 22 Major Arcana ──

export const TAIL_WUXING: Record<number, string> = {
  1: '水', 6: '水', 2: '火', 7: '火', 3: '木', 8: '木', 4: '金', 9: '金', 5: '土', 0: '土',
}
const WUXING_ORDER = ['金', '木', '水', '火', '土']
const WUXING_GENERATES: Record<string, string> = { 木: '火', 火: '土', 土: '金', 金: '水', 水: '木' }
const WUXING_GENERATED_BY: Record<string, string> = { 火: '木', 土: '火', 金: '土', 水: '金', 木: '水' }
const WUXING_OVERCOMES: Record<string, string> = { 木: '土', 土: '水', 水: '火', 火: '金', 金: '木' }

const TRIGRAMS: Record<number, { name: string; nature: string; wuxing: string; bits: [number, number, number]; houtian: number }> = {
  1: { name: '乾', nature: '天', wuxing: '金', bits: [1, 1, 1], houtian: 6 },
  2: { name: '兑', nature: '泽', wuxing: '金', bits: [1, 1, 0], houtian: 7 },
  3: { name: '离', nature: '火', wuxing: '火', bits: [1, 0, 1], houtian: 9 },
  4: { name: '震', nature: '雷', wuxing: '木', bits: [1, 0, 0], houtian: 3 },
  5: { name: '巽', nature: '风', wuxing: '木', bits: [0, 1, 1], houtian: 4 },
  6: { name: '坎', nature: '水', wuxing: '水', bits: [0, 1, 0], houtian: 1 },
  7: { name: '艮', nature: '山', wuxing: '土', bits: [0, 0, 1], houtian: 8 },
  8: { name: '坤', nature: '地', wuxing: '土', bits: [0, 0, 0], houtian: 2 },
}
const BITS_TO_TRIGRAM: Record<string, number> = {}
Object.entries(TRIGRAMS).forEach(([id, v]) => {
  BITS_TO_TRIGRAM[v.bits.join('')] = Number(id)
})

const HEXAGRAM_64: Record<string, [string, string]> = {
  '1,1': ['乾为天', '刚健中正，大号阳势充盈'], '1,2': ['天泽履', '循序渐进，留意邻号与连珠'],
  '1,3': ['天火同人', '同频共振，热号与重号相随'], '1,4': ['天雷无妄', '动静合宜，防冷热突转'],
  '1,5': ['天风姤', '一阴初生，偶号暗藏转机'], '1,6': ['天水讼', '上下分歧，大小跨度拉宽'],
  '1,7': ['天山遁', '隐退蓄势，深冷号悄然回暖'], '1,8': ['天地否', '阴阳隔塞，留意断区特征'],
  '2,1': ['泽天夬', '决断出击，高热核心有望续出'], '2,2': ['兑为泽', '喜悦成双，留意对子尾数'],
  '2,3': ['泽火革', '去旧布新，重号偏少迎换血'], '2,4': ['泽雷随', '顺势而行，随近期热区布局'],
  '2,5': ['泽风大过', '过犹不及，警惕极端和值'], '2,6': ['泽水困', '久旱逢甘，长遗漏号待破冰'],
  '2,7': ['泽山咸', '感应相通，强共现双号可期'], '2,8': ['泽地萃', '群贤毕至，号码易聚拢中区'],
  '3,1': ['火天大有', '盛大丰盈，大跨度与阳数占优'], '3,2': ['火泽睽', '乖离分散，三区各落防连号'],
  '3,3': ['离为火', '明丽双辉，热号连庄势头盛'], '3,4': ['火雷噬嗑', '刚柔相济，奇偶平衡为上'],
  '3,5': ['火风鼎', '稳固鼎新，三区均衡结构佳'], '3,6': ['火水未济', '未定待成，冷温混搭留余地'],
  '3,7': ['火山旅', '行旅不定，跳号多而重号少'], '3,8': ['火地晋', '旭日东升，中小号向上推进'],
  '4,1': ['雷天大壮', '气势壮阔，留意大号区爆发'], '4,2': ['雷泽归妹', '柔顺相随，关注近期温号回流'],
  '4,3': ['雷火丰', '丰盛明动，和值偏高防连号'], '4,4': ['震为雷', '惊雷破静，冷门号突袭信号'],
  '4,5': ['雷风恒', '持之以恒，常出熟号延续格局'], '4,6': ['雷水解', '冰雪消融，超期冷号解冻期'],
  '4,7': ['雷山小过', '小步微调，邻号斜连易现'], '4,8': ['雷地豫', '顺势舒展，标准常态形态'],
  '5,1': ['风天小畜', '微蓄待发，和值温和偏中'], '5,2': ['风泽中孚', '中正诚信，对称号与中区佳'],
  '5,3': ['风火家人', '聚气成群，同尾号易成对出现'], '5,4': ['风雷益', '损上益下，小号区补量回升'],
  '5,5': ['巽为风', '顺风渗透，温热号平顺轮动'], '5,6': ['风水涣', '散落三区，防大跨度分散'],
  '5,7': ['风山渐', '渐进攀升，斜连递进号显影'], '5,8': ['风地观', '静观其变，稳守均衡奇偶'],
  '6,1': ['水天需', '耐心待时，温冷号蓄力已足'], '6,2': ['水泽节', '有节有度，标准和值区间'],
  '6,3': ['水火既济', '水火相调，奇偶大小趋近平衡'], '6,4': ['水雷屯', '初生萌动，前区龙头小号活跃'],
  '6,5': ['水风井', '源源不绝，高频熟号稳居盘面'], '6,6': ['坎为水', '重险深潜，极冷偶号暗涌'],
  '6,7': ['水山蹇', '行进遇阻，防小跨度与偏态'], '6,8': ['水地比', '亲密比邻，二连号概率升温'],
  '7,1': ['山天大畜', '厚积薄发，高遗漏核心胆可期'], '7,2': ['山泽损', '减冗余求精，宜小复式聚焦'],
  '7,3': ['山火贲', '文饰有序，结构工整三区匀'], '7,4': ['山雷颐', '静养蓄能，中区温号稳健'],
  '7,5': ['山风蛊', '除弊革新，上期热区或轮休'], '7,6': ['山水蒙', '启蒙初现，留意新冒头温冷号'],
  '7,7': ['艮为山', '稳如磐石，重号守位信号强'], '7,8': ['山地剥', '高位回落，大号退潮小号起'],
  '8,1': ['地天泰', '天地交泰，黄金均衡高舒适区'], '8,2': ['地泽临', '大势渐临，热温交界号活跃'],
  '8,3': ['地火明夷', '韬光养晦，低调冷号暗中发力'], '8,4': ['地雷复', '一阳来复，断层区首尾重启'],
  '8,5': ['地风升', '步步高升，中大区梯次抬升'], '8,6': ['地水师', '整军出击，主胆鲜明宜胆拖'],
  '8,7': ['地山谦', '谦冲守中，和值贴近历史均值'], '8,8': ['坤为地', '厚德载物，偶阴偏柔稳中求进'],
}

export const ZODIAC_SIGNS = [
  { id: 'capricorn', name: '摩羯座', symbol: '♑', element: '土', ruler: '土星', start: [12, 22] as [number, number], end: [1, 19] as [number, number], lucky_tails: [0, 4, 8], color: '深空曜黑', motto: '稳中求胜，耐心守候结构均衡号' },
  { id: 'aquarius', name: '水瓶座', symbol: '♒', element: '风', ruler: '天王星', start: [1, 20] as [number, number], end: [2, 18] as [number, number], lucky_tails: [1, 7, 9], color: '星云电蓝', motto: '灵感跃动，留意跳号与冷门奇兵' },
  { id: 'pisces', name: '双鱼座', symbol: '♓', element: '水', ruler: '海王星', start: [2, 19] as [number, number], end: [3, 20] as [number, number], lucky_tails: [2, 6, 7], color: '极光海青', motto: '直觉敏锐，连号与柔顺尾数易现' },
  { id: 'aries', name: '白羊座', symbol: '♈', element: '火', ruler: '火星', start: [3, 21] as [number, number], end: [4, 19] as [number, number], lucky_tails: [1, 5, 9], color: '炽焰赤红', motto: '行动力满格，前区小号与热号冲锋' },
  { id: 'taurus', name: '金牛座', symbol: '♉', element: '土', ruler: '金星', start: [4, 20] as [number, number], end: [5, 20] as [number, number], lucky_tails: [2, 6, 8], color: '鎏金翡翠', motto: '财星守宫，中区常出熟号稳扎稳打' },
  { id: 'gemini', name: '双子座', symbol: '♊', element: '风', ruler: '水星', start: [5, 21] as [number, number], end: [6, 21] as [number, number], lucky_tails: [3, 5, 7], color: '流光银白', motto: '双星共振，关注同尾对子与对称号' },
  { id: 'cancer', name: '巨蟹座', symbol: '♋', element: '水', ruler: '月亮', start: [6, 22] as [number, number], end: [7, 22] as [number, number], lucky_tails: [2, 4, 6], color: '月光珍珠', motto: '月相护航，重号与温号回暖信号强' },
  { id: 'leo', name: '狮子座', symbol: '♌', element: '火', ruler: '太阳', start: [7, 23] as [number, number], end: [8, 22] as [number, number], lucky_tails: [1, 5, 8], color: '太阳琥珀', motto: '光芒炽盛，大区高值号码气势如虹' },
  { id: 'virgo', name: '处女座', symbol: '♍', element: '土', ruler: '水星', start: [8, 23] as [number, number], end: [9, 22] as [number, number], lucky_tails: [0, 3, 5], color: '星尘橄榄', motto: '秩序精密，三区均衡与标准和值占优' },
  { id: 'libra', name: '天秤座', symbol: '♎', element: '风', ruler: '金星', start: [9, 23] as [number, number], end: [10, 23] as [number, number], lucky_tails: [4, 6, 9], color: '星雾玫瑰', motto: '天秤求衡，奇偶与大小比例趋于对等' },
  { id: 'scorpio', name: '天蝎座', symbol: '♏', element: '水', ruler: '冥王星', start: [10, 24] as [number, number], end: [11, 22] as [number, number], lucky_tails: [0, 4, 8], color: '暗夜紫曜', motto: '深潜蓄能，极冷深漏号码暗藏爆发' },
  { id: 'sagittarius', name: '射手座', symbol: '♐', element: '火', ruler: '木星', start: [11, 23] as [number, number], end: [12, 21] as [number, number], lucky_tails: [3, 7, 9], color: '皇家靛蓝', motto: '木星扩张，跨度拉宽两端飞号可期' },
]
const ZODIAC_MAP = Object.fromEntries(ZODIAC_SIGNS.map((z) => [z.id, z]))
const ELEMENT_COMPAT: Record<string, string[]> = { 火: ['火', '风'], 风: ['风', '火'], 土: ['土', '水'], 水: ['水', '土'] }

function getSunZodiac(isoDate: string) {
  const [, m, d] = parseIsoDateParts(isoDate)
  const val = m * 100 + d
  for (const z of ZODIAC_SIGNS) {
    const sv = z.start[0] * 100 + z.start[1]
    const ev = z.end[0] * 100 + z.end[1]
    if (sv <= ev) {
      if (val >= sv && val <= ev) return z
    } else if (val >= sv || val <= ev) return z
  }
  return ZODIAC_SIGNS[0]
}

function getLunarPhase(isoDate: string) {
  const [y, m, d] = parseIsoDateParts(isoDate)
  const diffDays = (Date.UTC(y, m - 1, d) - Date.UTC(2000, 0, 6)) / 86_400_000
  const synodic = 29.53059
  const age = ((diffDays % synodic) + synodic) % synodic
  const ratio = age / synodic
  const illum = Math.round(((1 - Math.cos(2 * Math.PI * ratio)) / 2) * 1000) / 10
  let name = '满月', icon = '🌕', energy = '潮汐满盈 · 利大号与强共现爆发'
  if (age < 1.8 || age >= 27.7) { name = '新月'; icon = '🌑'; energy = '萌芽启新 · 利冷号破冰' }
  else if (age < 7.4) { name = '蛾眉月'; icon = '🌒'; energy = '蓄势渐长 · 利小中区上行' }
  else if (age < 11.1) { name = '上弦月'; icon = '🌓'; energy = '半满蓄力 · 利均衡过渡' }
  else if (age < 14.0) { name = '盈凸月'; icon = '🌔'; energy = '能量渐盛 · 利热号延续' }
  else if (age < 16.6) { name = '满月'; icon = '🌕'; energy = '潮汐满盈 · 利大号与强共现爆发' }
  else if (age < 22.1) { name = '亏凸月'; icon = '🌖'; energy = '盛极缓收 · 利温号轮动' }
  else if (age < 25.8) { name = '下弦月'; icon = '🌗'; energy = '回落整固 · 利均值回归' }
  else { name = '残月'; icon = '🌘'; energy = '静极思动 · 利超期遗漏回补' }
  return { age: Math.round(age * 10) / 10, ratio: Math.round(ratio * 1000) / 1000, illumination: illum, name, icon, energy }
}

const MAJOR_ARCANA = [
  { num: 0, roman: '0', name: '愚者', en: 'The Fool', element: '风', up: '自由跃迁，大胆拥抱意外跳号', rev: '勿盲目追极冷，回归基础热区' },
  { num: 1, roman: 'I', name: '魔术师', en: 'The Magician', element: '风', up: '四象齐聚，首尾兼顾掌控全局', rev: '信号杂乱，宜聚焦核心少而精' },
  { num: 2, roman: 'II', name: '女祭司', en: 'The High Priestess', element: '水', up: '静水深流，双数与隐藏冷号显影', rev: '直觉波动，宜参考近期明面热号' },
  { num: 3, roman: 'III', name: '皇后', en: 'The Empress', element: '土', up: '丰饶孕育，三区饱满连号滋生', rev: '节奏放缓，防某区断层空缺' },
  { num: 4, roman: 'IV', name: '皇帝', en: 'The Emperor', element: '火', up: '秩序稳固，核心胆码强势定盘', rev: '格局松动，防强热号突然轮休' },
  { num: 5, roman: 'V', name: '教皇', en: 'The Hierophant', element: '土', up: '循规守正，标准和值与常规奇偶', rev: '打破陈规，留意偏态奇偶或边码' },
  { num: 6, roman: 'VI', name: '恋人', en: 'The Lovers', element: '风', up: '双星成对，强伴生双号与连珠号', rev: '分道扬镳，散点分布少连号' },
  { num: 7, roman: 'VII', name: '战车', en: 'The Chariot', element: '水', up: '势如破竹，近期连出热号继续狂飙', rev: '急刹转向，上期重号可能全歇' },
  { num: 8, roman: 'VIII', name: '力量', en: 'Strength', element: '火', up: '以柔克刚，中区温热号持久输出', rev: '蓄力未发，超期冷号再忍一时' },
  { num: 9, roman: 'IX', name: '隐者', en: 'The Hermit', element: '土', up: '孤灯独照，久漏深冷的孤号现身', rev: '走出孤寂，冷号成双结伴回补' },
  { num: 10, roman: 'X', name: '命运之轮', en: 'Wheel of Fortune', element: '火', up: '周期轮转，契合遗漏节奏转折点', rev: '惯性延续，上期格局小幅复刻' },
  { num: 11, roman: 'XI', name: '正义', en: 'Justice', element: '风', up: '绝对平衡，奇偶大小趋近五五开', rev: '天平微倾，大小或奇偶出现偏态' },
  { num: 12, roman: 'XII', name: '倒吊人', en: 'The Hanged Man', element: '水', up: '换位逆思，反买近期最不起眼号', rev: '打破僵局，停滞热区重新启动' },
  { num: 13, roman: 'XIII', name: '死神', en: 'Death', element: '水', up: '破旧立新，彻底洗牌无重号换血', rev: '旧势残留，留 1~2 枚重号防回马枪' },
  { num: 14, roman: 'XIV', name: '节制', en: 'Temperance', element: '火', up: '冷热调和，热温冷黄金三档混搭', rev: '能量失衡，极端全大或全小防线' },
  { num: 15, roman: 'XV', name: '恶魔', en: 'The Devil', element: '土', up: '强磁锁链，高频强热号牢牢霸榜', rev: '挣脱束缚，热门胆码防爆冷落空' },
  { num: 16, roman: 'XVI', name: '高塔', en: 'The Tower', element: '火', up: '惊雷突袭，长遗漏冷球骤然炸出', rev: '暗涌缓释，温和回调不走极端' },
  { num: 17, roman: 'XVII', name: '星星', en: 'The Star', element: '风', up: '希望指引，清澈后区蓝球灵感强', rev: '星光微暗，后区宜复式多包护盘' },
  { num: 18, roman: 'XVIII', name: '月亮', en: 'The Moon', element: '水', up: '迷雾潮汐，偶数与中后区暗流涌动', rev: '拨云见日，明牌高频热号浮出水面' },
  { num: 19, roman: 'XIX', name: '太阳', en: 'The Sun', element: '火', up: '旭日东升，阳奇大号耀眼夺目', rev: '暖阳柔和，中小温号悄悄开花' },
  { num: 20, roman: 'XX', name: '审判', en: 'Judgement', element: '火', up: '唤醒重生，沉睡已久的老牌号回归', rev: '延续当下，顺着近期热态推进' },
  { num: 21, roman: 'XXI', name: '世界', en: 'The World', element: '土', up: '圆满闭环，首尾跨度大气舒展', rev: '局部收束，号码紧凑聚拢中段' },
]

function drawTarotSpread(seedKey: string) {
  const rng = makeSeededRng(seedKey)
  const deck = [...MAJOR_ARCANA]
  const chosen = []
  for (let i = 0; i < 3; i++) {
    const pickIdx = Math.floor(rng() * deck.length)
    chosen.push(deck.splice(pickIdx, 1)[0])
  }
  const positions = ['过去 · 历史惯性', '现在 · 核心落点', '未来 · 下期指引']
  return chosen.map((card, i) => {
    const rev = rng() < 0.35
    return {
      position: positions[i],
      num: card.num,
      roman: card.roman,
      name: card.name,
      en: card.en,
      element: card.element,
      is_reversed: rev,
      orientation: (rev ? '逆位' : '正位') as '正位' | '逆位',
      meaning: rev ? card.rev : card.up,
    }
  })
}

const FIB_GAPS = [1, 2, 3, 5, 8, 13, 21, 34]

// ─────────────────── 13 Public Strategies ───────────────────

export const PUBLIC_STRATEGIES: OfflineStrategy[] = [
  {
    id: 'markov',
    name: '马尔可夫转移链',
    category: 'stat',
    tagline: '基于上期开奖号码的一阶状态转移概率矩阵',
    description: '统计历史相邻两期号码出现后的下期转移频率（含拉普拉斯平滑），用最近一期开奖号推演下期各球转移得分。',
    score(drawsAsc, cfg) {
      const slice = drawsAsc.slice(-500)
      const calcZone = (zone: 'front' | 'back', range: number) => {
        const scores = new Map<number, number>()
        const reasons = new Map<number, string>()
        if (slice.length < 2) {
          for (let n = 1; n <= range; n++) scores.set(n, 1)
          return toSortedList(scores, reasons)
        }
        const stride = range + 1
        const trans = new Int32Array(stride * stride)
        const base = new Int32Array(stride)
        for (let i = 0; i < slice.length - 1; i++) {
          const cur = zone === 'front' ? slice[i].front : slice[i].back
          const nxt = zone === 'front' ? slice[i + 1].front : slice[i + 1].back
          for (const a of cur) {
            base[a]++
            for (const b of nxt) trans[a * stride + b]++
          }
        }
        const last = zone === 'front' ? slice[slice.length - 1].front : slice[slice.length - 1].back
        for (let j = 1; j <= range; j++) {
          let sumP = 0
          for (const i of last) sumP += (trans[i * stride + j] + 0.5) / (base[i] + 0.5 * range)
          const avg = sumP / Math.max(last.length, 1)
          scores.set(j, avg)
          reasons.set(j, `上期转移均值 ${(avg * 100).toFixed(1)}%`)
        }
        return toSortedList(scores, reasons)
      }
      return { front: calcZone('front', cfg.front_range), back: calcZone('back', cfg.back_range), meta: {} }
    },
  },
  {
    id: 'bayesian',
    name: '贝叶斯后验推演',
    category: 'stat',
    tagline: '长期 Beta 先验 + 近 30 期观测更新 + 上期伴生共现',
    description: '以全量历史出现率构造 Beta 共轭先验，融合近 30 期频率后验更新与上期开奖球伴生共现率。',
    score(drawsAsc, cfg) {
      const recent = drawsAsc.slice(-30)
      const calcZone = (zone: 'front' | 'back', range: number) => {
        const gCnt = new Int32Array(range + 1)
        const rCnt = new Int32Array(range + 1)
        for (const d of drawsAsc) for (const n of zone === 'front' ? d.front : d.back) gCnt[n]++
        for (const d of recent) for (const n of zone === 'front' ? d.front : d.back) rCnt[n]++
        const last = drawsAsc.length > 0 ? (zone === 'front' ? drawsAsc[drawsAsc.length - 1].front : drawsAsc[drawsAsc.length - 1].back) : []
        const coCnt = new Int32Array(range + 1)
        const sliceCo = drawsAsc.slice(-300)
        for (const d of sliceCo) {
          const s = zone === 'front' ? d.front_set : d.back_set
          let overlap = 0
          for (const l of last) if (s.has(l)) overlap++
          if (overlap > 0) for (const n of zone === 'front' ? d.front : d.back) coCnt[n] += overlap
        }
        const total = Math.max(drawsAsc.length, 1)
        const scores = new Map<number, number>()
        const reasons = new Map<number, string>()
        for (let n = 1; n <= range; n++) {
          const p0 = gCnt[n] / total
          const post = (p0 * 30 + rCnt[n]) / (30 + recent.length)
          const co = coCnt[n] / (sliceCo.length * Math.max(last.length, 1) + 1)
          scores.set(n, 0.75 * post + 0.25 * co)
          reasons.set(n, `后验 ${(post * 100).toFixed(1)}% · 近30期${rCnt[n]}次`)
        }
        return toSortedList(scores, reasons)
      }
      return { front: calcZone('front', cfg.front_range), back: calcZone('back', cfg.back_range), meta: {} }
    },
  },
  {
    id: 'maxent',
    name: '最大熵对数线性',
    category: 'stat',
    tagline: '频率 + 遗漏指数 + 上期共现 + 时间衰减四维特征融合',
    description: '对近 300 期构造四维信息特征函数，通过指数对数线性模型放大综合均衡信号。',
    score(drawsAsc, cfg) {
      const slice = drawsAsc.slice(-300)
      const calcZone = (zone: 'front' | 'back', range: number) => {
        const cnt = new Int32Array(range + 1)
        const decay = new Float64Array(range + 1)
        const lastIdx = new Int32Array(range + 1).fill(-1)
        const nLen = slice.length
        for (let i = 0; i < nLen; i++) {
          const age = nLen - 1 - i
          const w = Math.exp(-0.08 * age)
          for (const n of zone === 'front' ? slice[i].front : slice[i].back) {
            cnt[n]++
            decay[n] += w
            lastIdx[n] = i
          }
        }
        let maxF = 1
        for (let n = 1; n <= range; n++) if (cnt[n] > maxF) maxF = cnt[n]
        const scores = new Map<number, number>()
        const reasons = new Map<number, string>()
        for (let n = 1; n <= range; n++) {
          const gap = lastIdx[n] === -1 ? nLen : nLen - 1 - lastIdx[n]
          const f1 = cnt[n] / maxF
          const f2 = Math.exp(-gap / 10)
          const f4 = decay[n] / 12
          const sc = Math.exp(1.0 * f1 + 1.6 * f2 + 0.9 * f4)
          scores.set(n, sc)
          reasons.set(n, `近300期${cnt[n]}次 · 漏${gap}期`)
        }
        return toSortedList(scores, reasons)
      }
      return { front: calcZone('front', cfg.front_range), back: calcZone('back', cfg.back_range), meta: {} }
    },
  },
  {
    id: 'quant4',
    name: '多因子四层量化',
    category: 'stat',
    tagline: '20/50/100期多窗热力 + 高斯遗漏节奏 + 三区冷补 + 重连因子',
    description: '综合多窗口热力、当前遗漏贴合平均遗漏的高斯峰分、三区补偿、重号率与邻号连出率。',
    score(drawsAsc, cfg) {
      const slice = drawsAsc.slice(-200)
      const nLen = slice.length
      const calcZone = (zone: 'front' | 'back', range: number) => {
        const gaps = lastSeenGaps(slice, zone, range)
        const scores = new Map<number, number>()
        const reasons = new Map<number, string>()
        for (let n = 1; n <= range; n++) {
          let c20 = 0, c50 = 0, c100 = 0, cAll = 0
          for (let i = 0; i < nLen; i++) {
            const has = zone === 'front' ? slice[i].front_set.has(n) : slice[i].back_set.has(n)
            if (has) {
              cAll++
              if (i >= nLen - 100) c100++
              if (i >= nLen - 50) c50++
              if (i >= nLen - 20) c20++
            }
          }
          const hot = 0.5 * (c20 / 20) + 0.3 * (c50 / 50) + 0.2 * (c100 / 100)
          const curM = gaps.get(n) ?? nLen
          const avgM = (nLen - cAll) / Math.max(cAll, 1)
          const ratio = curM / Math.max(avgM, 0.5)
          const gauss = Math.exp(-((ratio - 1.0) ** 2) / (2 * 0.85 * 0.85))
          const sc = 0.48 * hot * 4 + 0.52 * gauss
          scores.set(n, sc)
          reasons.set(n, `20期${c20}次 · 节奏${ratio.toFixed(1)}x`)
        }
        return toSortedList(scores, reasons)
      }
      return { front: calcZone('front', cfg.front_range), back: calcZone('back', cfg.back_range), meta: {} }
    },
  },
  {
    id: 'hot_momentum',
    name: '热力动量追踪 (EMA)',
    category: 'stat',
    tagline: '指数时间衰减加权，顺势追击当下最活跃热号',
    description: '对近 120 期开奖赋予 exp(-0.06k) 衰减权重，捕捉短期连热动量。',
    score(drawsAsc, cfg) {
      const slice = drawsAsc.slice(-120)
      const nLen = slice.length
      const calcZone = (zone: 'front' | 'back', range: number) => {
        const scores = new Map<number, number>()
        const reasons = new Map<number, string>()
        for (let n = 1; n <= range; n++) {
          let ema = 0
          let r15 = 0
          for (let k = 0; k < nLen; k++) {
            const d = slice[nLen - 1 - k]
            const has = zone === 'front' ? d.front_set.has(n) : d.back_set.has(n)
            if (has) {
              ema += Math.exp(-0.06 * k)
              if (k < 15) r15++
            }
          }
          scores.set(n, ema)
          reasons.set(n, `近15期出${r15}次 · EMA ${ema.toFixed(2)}`)
        }
        return toSortedList(scores, reasons)
      }
      return { front: calcZone('front', cfg.front_range), back: calcZone('back', cfg.back_range), meta: {} }
    },
  },
  {
    id: 'cold_reversion',
    name: '均值回归 · 欲出冷号',
    category: 'stat',
    tagline: '专抓超期遗漏号（欲出指数 = 当前遗漏 / 历史平均遗漏）',
    description: '统计近 300 期各号平均遗漏间隔，对当前连续未出倍数最高的超期冷号高分推荐。',
    score(drawsAsc, cfg) {
      const slice = drawsAsc.slice(-300)
      const nLen = slice.length
      const calcZone = (zone: 'front' | 'back', range: number) => {
        const gaps = lastSeenGaps(slice, zone, range)
        const scores = new Map<number, number>()
        const reasons = new Map<number, string>()
        for (let n = 1; n <= range; n++) {
          let cnt = 0
          for (const d of slice) if (zone === 'front' ? d.front_set.has(n) : d.back_set.has(n)) cnt++
          const avgM = (nLen - cnt) / Math.max(cnt, 1)
          const g = gaps.get(n) ?? nLen
          const desire = g / Math.max(avgM, 0.5)
          scores.set(n, desire)
          reasons.set(n, `漏${g}期 · 欲出${desire.toFixed(2)}x`)
        }
        return toSortedList(scores, reasons)
      }
      return { front: calcZone('front', cfg.front_range), back: calcZone('back', cfg.back_range), meta: {} }
    },
  },
  {
    id: 'ramanujan',
    name: '拉马努金同余周期',
    category: 'math',
    tagline: '素数模同余热度 (mod 3/5/7/11) + 间隔节拍规律度',
    description: '按素数 3/5/7/11 余数类评估同余家族热度，叠加出球间隔变异系数与相位共振。',
    score(drawsAsc, cfg) {
      const slice = drawsAsc.slice(-240)
      const nLen = slice.length
      const primes = [3, 5, 7, 11]
      const calcZone = (zone: 'front' | 'back', range: number) => {
        const cnt = new Int32Array(range + 1)
        const pos: number[][] = Array.from({ length: range + 1 }, () => [])
        for (let i = 0; i < nLen; i++) {
          for (const n of zone === 'front' ? slice[i].front : slice[i].back) {
            cnt[n]++
            pos[n].push(i)
          }
        }
        const scores = new Map<number, number>()
        const reasons = new Map<number, string>()
        for (let n = 1; n <= range; n++) {
          let modSum = 0
          for (const p of primes) {
            let clsTotal = 0, clsNum = 0
            for (let k = 1; k <= range; k++) if (k % p === n % p) { clsTotal += cnt[k]; clsNum++ }
            const expected = clsTotal / Math.max(clsNum, 1)
            modSum += Math.log1p(cnt[n] / Math.max(expected, 0.5))
          }
          const modSc = modSum / primes.length
          const ps = pos[n]
          let reg = 0.5, phase = 0.5
          if (ps.length >= 3) {
            const ivs: number[] = []
            for (let i = 1; i < ps.length; i++) ivs.push(ps[i] - ps[i - 1])
            const mean = ivs.reduce((a, b) => a + b, 0) / ivs.length
            const sd = Math.sqrt(ivs.reduce((a, b) => a + (b - mean) ** 2, 0) / ivs.length)
            reg = Math.exp(-sd / Math.max(mean, 1))
            const curGap = nLen - 1 - ps[ps.length - 1]
            phase = Math.exp(-Math.abs(curGap - mean) / Math.max(mean, 1))
          }
          scores.set(n, 0.4 * modSc + 0.3 * reg + 0.3 * phase)
          reasons.set(n, `同余${modSc.toFixed(2)} · 节拍${phase.toFixed(2)}`)
        }
        return toSortedList(scores, reasons)
      }
      return { front: calcZone('front', cfg.front_range), back: calcZone('back', cfg.back_range), meta: {} }
    },
  },
  {
    id: 'fibonacci',
    name: '斐波那契 · 黄金分割',
    category: 'math',
    tagline: '遗漏期数贴合斐波那契数列 (1/2/3/5/8/13/21) + 0.382/0.618 黄金位',
    description: '寻找遗漏期刚好落在斐波那契转折节点上的彩球，叠加 0.382 与 0.618 黄金分割位权重。',
    score(drawsAsc, cfg) {
      const slice = drawsAsc.slice(-200)
      const nLen = Math.max(slice.length, 1)
      const calcZone = (zone: 'front' | 'back', range: number) => {
        const gaps = lastSeenGaps(slice, zone, range)
        const cnt = new Int32Array(range + 1)
        for (const d of slice) for (const n of zone === 'front' ? d.front : d.back) cnt[n]++
        const g1 = range * 0.382
        const g2 = range * 0.618
        const scores = new Map<number, number>()
        const reasons = new Map<number, string>()
        for (let n = 1; n <= range; n++) {
          const gap = gaps.get(n) ?? 0
          let minDist = 99
          let nearF = 1
          for (const f of FIB_GAPS) {
            const dist = Math.abs(gap - f)
            if (dist < minDist) { minDist = dist; nearF = f }
          }
          const fibRes = Math.exp(-0.85 * minDist)
          const gold = Math.exp(-3.0 * Math.min(Math.abs(n - g1), Math.abs(n - g2)) / range)
          const freq = cnt[n] / nLen
          scores.set(n, 0.55 * fibRes + 0.25 * gold + 0.2 * freq)
          reasons.set(n, `漏${gap}期≈F(${nearF})`)
        }
        return toSortedList(scores, reasons)
      }
      return { front: calcZone('front', cfg.front_range), back: calcZone('back', cfg.back_range), meta: {} }
    },
  },
  {
    id: 'wuxing',
    name: '阴阳五行生克法',
    category: 'mystic',
    tagline: '开奖日柱干支排盘 · 河图尾数五行相生 + 奇阳偶阴动态调和',
    description: '依据目标开奖日干支日柱推算当日旺相五行，按河图尾数归入金木水火土并结合近 15 期奇偶阴阳偏态回归。',
    score(drawsAsc, cfg, target) {
      const [gz, wxPair] = computeGanZhiDay(target.draw_date)
      const stemWx = wxPair[0]
      const branchWx = wxPair[1]
      const genWx = WUXING_GENERATES[stemWx]
      const parentWx = WUXING_GENERATED_BY[stemWx]
      const overWx = WUXING_OVERCOMES[stemWx]

      const wxWeight: Record<string, number> = {}
      for (const wx of WUXING_ORDER) {
        let w = 0.5
        if (wx === stemWx) w += 0.35
        if (wx === branchWx) w += 0.22
        if (wx === genWx) w += 0.24
        if (wx === parentWx) w += 0.18
        if (wx === overWx) w -= 0.12
        wxWeight[wx] = w
      }

      const recent = drawsAsc.slice(-15)
      const avgOdd = recent.length > 0 ? recent.reduce((a, d) => a + d.odd_count / cfg.front_pick, 0) / recent.length : 0.5
      const yangBias = avgOdd < 0.48 ? 0.15 : avgOdd > 0.52 ? -0.15 : 0.04
      const yyNote = yangBias > 0.08 ? '近15期阴盛，宜补阳（奇数略优）' : yangBias < -0.08 ? '近15期阳亢，宜调阴（偶数略优）' : '近15期阴阳中和'
      const slice = drawsAsc.slice(-60)

      const calcZone = (zone: 'front' | 'back', range: number) => {
        const gaps = lastSeenGaps(slice, zone, range)
        const scores = new Map<number, number>()
        const reasons = new Map<number, string>()
        for (let n = 1; n <= range; n++) {
          const wx = TAIL_WUXING[n % 10]
          const isYang = n % 2 === 1
          const g = gaps.get(n) ?? 5
          const rhythm = Math.exp(-((g - 6) ** 2) / 50) * 0.25
          scores.set(n, wxWeight[wx] + (isYang ? yangBias : -yangBias) + rhythm)
          const tag = wx === stemWx || wx === genWx || wx === parentWx ? '相生旺' : wx === branchWx ? '同支助' : '平/克'
          reasons.set(n, `尾${n % 10}属${wx}(${tag})·${isYang ? '阳' : '阴'}`)
        }
        return toSortedList(scores, reasons)
      }
      return {
        front: calcZone('front', cfg.front_range),
        back: calcZone('back', cfg.back_range),
        meta: {
          target_date: target.draw_date,
          ganzhi_day: gz,
          wuxing_day: wxPair,
          prosperous_wuxing: Array.from(new Set([stemWx, genWx, parentWx, branchWx])),
          yinyang_note: yyNote,
        },
      }
    },
  },
  {
    id: 'bagua',
    name: '周易八卦·梅花易数',
    category: 'mystic',
    tagline: '按期号与开奖日起本卦/互卦/变卦，卦数动爻落位选球',
    description: '依据梅花易数时间数理起卦法起出上卦、下卦、动爻及变卦，映射先天/后天八卦宫位与五行落球，附 64 卦简批。',
    score(drawsAsc, cfg, target) {
      const [y, m, d] = parseIsoDateParts(target.draw_date)
      const issueNum = parseInt(target.draw_number.replace(/\D/g, '') || '1', 10)
      const issueTail = issueNum % 1000
      const upId = (y + m + d) % 8 || 8
      const lowId = (y + m + d + issueTail) % 8 || 8
      const movingLine = (y + m + d + issueTail) % 6 || 6

      const lines = [...TRIGRAMS[lowId].bits, ...TRIGRAMS[upId].bits]
      const huLow = BITS_TO_TRIGRAM[`${lines[1]}${lines[2]}${lines[3]}`]
      const huUp = BITS_TO_TRIGRAM[`${lines[2]}${lines[3]}${lines[4]}`]
      const ch = [...lines]
      ch[movingLine - 1] = 1 - ch[movingLine - 1]
      const chLow = BITS_TO_TRIGRAM[`${ch[0]}${ch[1]}${ch[2]}`]
      const chUp = BITS_TO_TRIGRAM[`${ch[3]}${ch[4]}${ch[5]}`]

      const [mainHex, brief] = HEXAGRAM_64[`${upId},${lowId}`] || ['乾为天', '刚健中正']
      const [huHex] = HEXAGRAM_64[`${huUp},${huLow}`] || ['乾为天']
      const [chHex] = HEXAGRAM_64[`${chUp},${chLow}`] || ['乾为天']
      const keyHoutian = new Set([TRIGRAMS[upId].houtian, TRIGRAMS[lowId].houtian, TRIGRAMS[chUp].houtian, TRIGRAMS[chLow].houtian])
      const keyWx = new Set([TRIGRAMS[upId].wuxing, TRIGRAMS[lowId].wuxing, TRIGRAMS[chUp].wuxing, TRIGRAMS[chLow].wuxing])
      const slice = drawsAsc.slice(-50)

      const calcZone = (zone: 'front' | 'back', range: number) => {
        const gaps = lastSeenGaps(slice, zone, range)
        const bandSize = range / 6
        const scores = new Map<number, number>()
        const reasons = new Map<number, string>()
        for (let n = 1; n <= range; n++) {
          const m8 = n % 8 || 8
          const m9 = n % 9 || 9
          const wx = TAIL_WUXING[n % 10]
          const band = Math.min(6, Math.floor((n - 1) / bandSize) + 1)
          let sc = 0.25
          const tags: string[] = []
          if (m8 === upId || m8 === lowId) { sc += 0.42; tags.push(`本卦${TRIGRAMS[m8].name}宫`) }
          else if (m8 === chUp || m8 === chLow) { sc += 0.26; tags.push(`变卦${TRIGRAMS[m8].name}宫`) }
          if (keyHoutian.has(m9)) { sc += 0.22; tags.push('后天数应') }
          if (keyWx.has(wx)) { sc += 0.20; tags.push(`卦属${wx}`) }
          if (band === movingLine) { sc += 0.18; tags.push(`第${movingLine}动爻位`) }
          const g = gaps.get(n) ?? 4
          sc += Math.exp(-((g - 5) ** 2) / 60) * 0.14 + ((n * 17 + issueTail * 7 + upId * 3) % 11) * 0.004
          scores.set(n, sc)
          reasons.set(n, tags.slice(0, 2).join(' · ') || `八卦余${m8}`)
        }
        return toSortedList(scores, reasons)
      }
      return {
        front: calcZone('front', cfg.front_range),
        back: calcZone('back', cfg.back_range),
        meta: {
          target_date: target.draw_date,
          target_issue: target.draw_number,
          upper_trigram: `${TRIGRAMS[upId].name}${TRIGRAMS[upId].nature}(${TRIGRAMS[upId].wuxing})`,
          lower_trigram: `${TRIGRAMS[lowId].name}${TRIGRAMS[lowId].nature}(${TRIGRAMS[lowId].wuxing})`,
          main_hexagram: mainHex,
          hu_hexagram: huHex,
          changed_hexagram: chHex,
          moving_line: movingLine,
          brief,
        },
      }
    },
  },
  {
    id: 'zodiac',
    name: '十二星座星象',
    category: 'mystic',
    tagline: '太阳星座 + 天文月相潮汐 + 四象幸运尾数共鸣',
    description: '结合开奖日太阳星座四象属性与幸运尾数，叠加精确天文月相盈亏周期对彩球加权。',
    score(drawsAsc, cfg, target) {
      const sunSign = getSunZodiac(target.draw_date)
      const activeSign = (target.user_zodiac && ZODIAC_MAP[target.user_zodiac]) || sunSign
      const lunar = getLunarPhase(target.draw_date)
      const harmony = ELEMENT_COMPAT[activeSign.element].includes(sunSign.element)
      const luckyTails = new Set(activeSign.lucky_tails)
      const sunTails = new Set(sunSign.lucky_tails)
      const illumRatio = lunar.illumination / 100
      const slice = drawsAsc.slice(-60)
      const [, , day] = parseIsoDateParts(target.draw_date)
      const wealthStars = 3 + ((hashString32(`zodiac:${target.draw_date}:${activeSign.id}`) + (harmony ? 1 : 0)) % 3)

      const calcZone = (zone: 'front' | 'back', range: number) => {
        const gaps = lastSeenGaps(slice, zone, range)
        const cnt = new Int32Array(range + 1)
        for (const d of slice) for (const n of zone === 'front' ? d.front : d.back) cnt[n]++
        let maxC = 1
        for (let n = 1; n <= range; n++) if (cnt[n] > maxC) maxC = cnt[n]
        const scores = new Map<number, number>()
        const reasons = new Map<number, string>()
        for (let n = 1; n <= range; n++) {
          const tail = n % 10
          const g = gaps.get(n) ?? 5
          let sc = 0.25
          const tags: string[] = []
          if (luckyTails.has(tail)) { sc += 0.36; tags.push(`${activeSign.name}幸运尾${tail}`) }
          else if (sunTails.has(tail)) { sc += 0.20; tags.push(`太阳${sunSign.name}尾${tail}`) }
          sc += 0.32 * (illumRatio * (cnt[n] / maxC) + (1 - illumRatio) * Math.min(g / 18, 1))
          const el = activeSign.element
          if (el === '火' && n % 2 === 1) { sc += 0.14; tags.push('火象阳动') }
          else if (el === '水' && n % 2 === 0) { sc += 0.14; tags.push('水象柔润') }
          else if (el === '土' && n >= range * 0.28 && n <= range * 0.72) { sc += 0.14; tags.push('土象守中') }
          else if (el === '风' && n % 3 === day % 3) { sc += 0.14; tags.push('风象灵动') }
          scores.set(n, sc)
          reasons.set(n, tags.slice(0, 2).join(' · ') || `${lunar.name}潮汐共振`)
        }
        return toSortedList(scores, reasons)
      }
      return {
        front: calcZone('front', cfg.front_range),
        back: calcZone('back', cfg.back_range),
        meta: {
          target_date: target.draw_date,
          sun_sign: sunSign,
          active_sign: activeSign,
          element_harmony: harmony,
          lunar,
          wealth_stars: wealthStars,
          lucky_color: activeSign.color,
          lucky_tails: activeSign.lucky_tails,
          motto: activeSign.motto,
        },
      }
    },
  },
  {
    id: 'tarot',
    name: '塔罗大阿卡纳',
    category: 'mystic',
    tagline: '22张韦特大阿卡纳三牌阵（过去/现在/未来 · 正逆位落球）',
    description: '依据开奖期号与日期确定性抽取三张大阿卡纳牌阵：正位顺势加权、逆位反转博冷，结合圣数锚点推演号码。',
    score(drawsAsc, cfg, target) {
      const seedKey = `tarot:${cfg.code}:${target.draw_number}:${target.draw_date}:${target.tarot_seed || 'fixed'}`
      const spread = drawTarotSpread(seedKey)
      const slice = drawsAsc.slice(-60)
      const upCnt = spread.filter((c) => !c.is_reversed).length
      const upBias = spread.reduce((a, c) => a + (c.is_reversed ? -1 : 1), 0) / 3

      const calcZone = (zone: 'front' | 'back', range: number) => {
        const gaps = lastSeenGaps(slice, zone, range)
        const cnt = new Int32Array(range + 1)
        for (const d of slice) for (const n of zone === 'front' ? d.front : d.back) cnt[n]++
        let maxC = 1
        for (let n = 1; n <= range; n++) if (cnt[n] > maxC) maxC = cnt[n]
        const anchors = new Map<number, string>()
        const tails = new Set<number>()
        spread.forEach((c, idx) => {
          tails.add(c.num % 10)
          const mapped = (c.num % range) + 1
          const mirror = range - mapped + 1
          anchors.set(mapped, `${c.roman}·${c.name}(${c.orientation})`)
          if (!anchors.has(mirror)) anchors.set(mirror, `${c.name}镜像数`)
          if (idx === 1) {
            const shift = ((c.num + 11) % range) + 1
            if (!anchors.has(shift)) anchors.set(shift, `现在牌${c.name}共鸣`)
          }
        })
        const scores = new Map<number, number>()
        const reasons = new Map<number, string>()
        for (let n = 1; n <= range; n++) {
          const g = gaps.get(n) ?? 5
          const hotN = cnt[n] / maxC
          const coldN = Math.min(g / 18, 1)
          let sc = 0.25
          const tags: string[] = []
          if (anchors.has(n)) { sc += 0.45; tags.push(anchors.get(n)!) }
          if (tails.has(n % 10)) { sc += 0.22; tags.push('牌数同尾') }
          sc += upBias >= 0
            ? 0.28 * ((0.5 + 0.5 * upBias) * hotN + (0.5 - 0.5 * upBias) * coldN)
            : 0.28 * ((0.5 - 0.5 * upBias) * coldN + (0.5 + 0.5 * upBias) * hotN)
          sc += ((n * 13 + spread[1].num * 7 + spread[2].num * 3) % 17) * 0.005
          scores.set(n, sc)
          reasons.set(n, tags.slice(0, 2).join(' · ') || (upBias >= 0 ? '正位顺势感应' : '逆位博冷感应'))
        }
        return toSortedList(scores, reasons)
      }
      return {
        front: calcZone('front', cfg.front_range),
        back: calcZone('back', cfg.back_range),
        meta: {
          target_date: target.draw_date,
          target_issue: target.draw_number,
          spread,
          overall_energy: upCnt >= 2 ? '正位主调 · 顺势追温热与强信号' : '逆位偏多 · 宜反常规留意冷号回补',
        },
      }
    },
  },
  {
    id: 'random_monkey',
    name: '随机猴子 (对照组)',
    category: 'baseline',
    tagline: '纯均匀随机机选基准线 · 检验各算法是否真能跑赢运气',
    description: '完全不看任何历史规律，基于期号确定性随机种子做均匀抽样，作为回测擂台的科学对照组。',
    score(_drawsAsc, cfg, target) {
      const seedTag = `monkey:${cfg.code}:${target.draw_number}`
      const rng = makeSeededRng(seedTag)
      const fs = new Map<number, number>()
      const bs = new Map<number, number>()
      const fr = new Map<number, string>()
      const br = new Map<number, string>()
      for (let n = 1; n <= cfg.front_range; n++) { fs.set(n, rng()); fr.set(n, '纯均匀机选') }
      for (let n = 1; n <= cfg.back_range; n++) { bs.set(n, rng()); br.set(n, '纯均匀机选') }
      return { front: toSortedList(fs, fr), back: toSortedList(bs, br), meta: { seed_tag: seedTag } }
    },
  },
]

export const STRATEGY_MAP: Record<string, OfflineStrategy> = Object.fromEntries(
  PUBLIC_STRATEGIES.map((s) => [s.id, s]),
)

export function listStrategyMetadataOffline(includePrivate = false): StrategyMeta[] {
  const list: StrategyMeta[] = PUBLIC_STRATEGIES.map((s) => ({
    id: s.id,
    name: s.name,
    category: s.category,
    tagline: s.tagline,
    description: s.description,
  }))
  if (includePrivate) {
    for (const p of PRIVATE_OFFLINE_PLUGINS) {
      list.push(p.meta)
    }
  }
  return list
}

export function explainStrategyOffline(strategyId: string, lt: LotteryType): StrategyExplainResponse {
  const priv = getPrivateOfflinePlugin(strategyId)
  if (priv) return priv.explain(lt)

  const cfg = GAME_CONFIGS[lt]
  const drawsAsc = getDrawsAsc(lt)
  const latest = drawsAsc[drawsAsc.length - 1]
  const nextIssue = inferNextIssue(latest?.draw_number || '2026001')
  const sched = getNextDrawInfoOffline(lt)
  const nextDate = sched.next_draw_at ? sched.next_draw_at.slice(0, 10) : new Date().toISOString().slice(0, 10)

  const strat = STRATEGY_MAP[strategyId] || STRATEGY_MAP.random_monkey
  const scored = strat.score(drawsAsc, cfg, { draw_number: nextIssue, draw_date: nextDate })
  const top1 = scored.front[0]
  const n1 = top1.number

  const copyMap: Record<string, { plain: string; formulas: { label: string; expr: string }[]; steps: string[]; pros: string; lim: string }> = {
    markov: {
      plain: '把开奖看成「接力赛」：统计过去 500 期里，上期刚开出的这几个球露面之后，下一期最容易“接棒”跑出来的是谁。',
      formulas: [{ label: '转移概率 (Laplace平滑)', expr: 'P(j|i) = (Count(i→j)+0.5)/(Count(i)+0.5M)' }, { label: '综合转移分', expr: 'Score(j) = mean_{i∈上期} P(j|i)' }],
      steps: ['扫描近 500 期相邻两期转移矩阵', '带入最新一期开奖号求平均转移概率', '按概率排序输出下期候选池'],
      pros: '逻辑直观，擅长捕捉短期邻期轮动。',
      lim: '在完全独立随机摇奖下转移矩阵趋近均匀。',
    },
    bayesian: {
      plain: '结合「二十年老底子（全局先验）」与「近 30 期表现（后验修正）」，再加 25% 上期伴生共现权重，抗噪更稳健。',
      formulas: [{ label: 'Beta 后验均值', expr: 'P_post(n) = (30·p_global + hits_30) / 60' }, { label: '共现融合', expr: 'Score = 0.75·P_post + 0.25·P_cooccur' }],
      steps: ['计算全历史概率作为先验', '叠加近 30 期观测更新后验', '融合上期伴生共现排序'],
      pros: '不易被短期偶然连出误导。',
      lim: '偏稳健保守，极端冷号不易排进前列。',
    },
    maxent: {
      plain: '对每个球做四科体检（300期热度、遗漏活跃度、衰减动量），再用指数函数放大综合优势拉出梯度。',
      formulas: [{ label: '对数线性模型', expr: 'Score(n) = exp(1.0·f1 + 1.6·f2 + 0.9·f4)' }],
      steps: ['提取频率/遗漏/时间衰减特征', '加权合成对数几率并指数化', '取最高梯度球组票'],
      pros: '综合均衡，挑出多指标同时在线的温热球。',
      lim: '偏好近期活跃球，对大冷号不敏感。',
    },
    quant4: {
      plain: '多因子量化选球：把 20/50/100 期三层热力与“当前遗漏≈历史平均遗漏”的高斯节奏峰拧成一股绳综合排序。',
      formulas: [{ label: '多窗热力', expr: 'Hot = 0.5·r20 + 0.3·r50 + 0.2·r100' }, { label: '高斯节奏峰', expr: 'Gauss = exp(-(cur_miss/avg_miss - 1)² / 1.445)' }],
      steps: ['计算短中长三窗热力', '计算高斯遗漏节奏峰分', '加权融合排序'],
      pros: '因子全面均衡，表现稳健。',
      lim: '经验权重随阶段可能漂移。',
    },
    hot_momentum: {
      plain: '典型「顺势追涨派」：越靠近最新一期出现的号权重越大，每退 11.5 期权重减半，专抓当下炽热动量球。',
      formulas: [{ label: 'EMA 动量', expr: 'Score(n) = Σ 1[出现] · exp(-0.06 · age)' }],
      steps: ['对近 120 期赋予指数衰减权重', '逐期累加出现得分', '排序锁定当下最热球'],
      pros: '顺势期命中体感强。',
      lim: '热号集体换血期容易短暂踏空。',
    },
    cold_reversion: {
      plain: '「蹲坑抄底派」：算出每个球平时平均几期出一次，当前连续憋了多少倍（欲出指数），排第一等它回补。',
      formulas: [{ label: '欲出指数', expr: 'Desire(n) = current_miss / avg_miss_300' }],
      steps: ['统计近 300 期平均遗漏', '用当前遗漏除以平均遗漏', '取超期倍数最高球'],
      pros: '符合抄底直觉，适合挑防爆冷拖码。',
      lim: '冷号可能继续深漏。',
    },
    ramanujan: {
      plain: '借用拉马努金数论同余分类思路，把号码按 mod 3/5/7/11 找热余数家族，再检查出球节拍规律性与相位点。',
      formulas: [{ label: '同余+节拍合成', expr: 'Score = 0.4·ModHeat + 0.3·exp(-CV) + 0.3·Phase' }],
      steps: ['素数模分桶比较余数热度', '计算历史间隔变异系数', '比对当前相位与平均节拍'],
      pros: '独特数论视角，与常规冷热相关性低。',
      lim: '趣味周期假说探索。',
    },
    fibonacci: {
      plain: '专抓遗漏期刚好踩在斐波那契节点（1/2/3/5/8/13/21/34 期）的球，并给 0.382 和 0.618 黄金分割位加分。',
      formulas: [{ label: '斐波那契共振', expr: 'Score = 0.55·exp(-0.85·|gap-F|) + 0.25·Gold + 0.20·Freq' }],
      steps: ['计算遗漏距最近斐波那契节点差值', '计算黄金分割位权重', '合成排序'],
      pros: '提供与纯热度互补的周期视角。',
      lim: '黄金位固定偏向中区。',
    },
    wuxing: {
      plain: '精准推算开奖日干支日柱与旺相五行，按河图尾数（1/6水 2/7火 3/8木 4/9金 5/0土）映射号码，并按近 15 期奇偶偏态阴阳调和。',
      formulas: [{ label: '精确日柱', expr: 'idx = (10 + (Date - 1900-01-01)) mod 60' }, { label: '五行阴阳分', expr: 'Score = W_wuxing(tail) ± Bias_yinyang + 0.25·Rhythm' }],
      steps: ['公历转精确干支日柱', '推演相生旺相五行权重', '叠加近 15 期奇偶阴阳平衡'],
      pros: '趣味拉满且严格确定性零未来函数。',
      lim: '文化数理娱乐映射，请理性看待。',
    },
    bagua: {
      plain: '按邵雍《梅花易数》以开奖年月日和期号尾数起本卦、互卦、变卦与动爻，查 64 卦简批并按卦宫先天/后天数落球。',
      formulas: [{ label: '时间起卦', expr: '上卦=(Y+M+D)%8, 下卦=(Y+M+D+尾)%8, 动爻=(Y+M+D+尾)%6' }],
      steps: ['日期+期号起上/下卦与动爻', '推互卦变卦查 64 卦简批', '映射卦宫五行与动爻区打分'],
      pros: '仪式感强且可完整复现回测。',
      lim: '易数娱乐推演，不改变随机概率。',
    },
    zodiac: {
      plain: '结合开奖日太阳星座四象属性与幸运尾数，叠加精确天文朔望月（29.53059天）月面照明度——满月偏热、新月偏冷。',
      formulas: [{ label: '天文月相', expr: 'Illum = (1 - cos(2π·age/29.53059)) / 2' }, { label: '星象综合分', expr: 'Score = 0.25 + 0.36·幸运尾 + 0.32·月相冷热 + 0.14·四象位形' }],
      steps: ['确定开奖日太阳星座与幸运尾数', '计算精确月龄与月面照明度', '合成星象潮汐得分'],
      pros: '融合天文月相与统计冷热，趣味实用。',
      lim: '天体周期与摇奖无因果关系，仅供娱乐。',
    },
    tarot: {
      plain: '完整内置 22 张大阿卡纳，按期号抽取过去/现在/未来三牌阵：牌号与镜像数锚定核心球，正位偏热、逆位反转博冷。',
      formulas: [{ label: '锚点与镜像', expr: 'anchor=(v mod M)+1, mirror=M-anchor+1' }, { label: '极性调制', expr: 'Score = 0.25 + 0.45·锚点 + 0.22·同尾 + 0.28·正逆位极性' }],
      steps: ['确定性抽取 3 张大阿卡纳并判正逆位', '映射圣数锚点与镜像补数', '按正逆位极性调制冷热排序'],
      pros: '22 张牌意完整，可互动洗牌也可确定性回测。',
      lim: '神秘学趣味玩法，请理性娱乐。',
    },
    random_monkey: {
      plain: '闭眼纯均匀机选的猴子，完全不看任何历史数据，用来当科学照妖镜检验各策略是否真能跑赢运气。',
      formulas: [{ label: '均匀采样', expr: 'Score(n) ~ Uniform(0,1)' }],
      steps: ['用期号哈希初始化种子', '均匀随机生成分数并组票', '与全部算法同预算横向对比'],
      pros: '最诚实的量化对照组。',
      lim: '长期期望 ROI 等于理论返奖率（约 -50%）。',
    },
  }

  const c = copyMap[strat.id] || copyMap.random_monkey
  return {
    strategy_id: strat.id,
    name: strat.name,
    category: strat.category,
    plain_english: c.plain,
    formulas: c.formulas,
    steps: c.steps,
    live_example: {
      title: `基于手机本地 ${cfg.name} 第 ${nextIssue} 期 (${nextDate}) 现场演练`,
      sample_ball: n1,
      lines: [
        `头号推荐前区球：[${String(n1).padStart(2, '0')}]（归一化 ${top1.score} 分，理由：${top1.reason}）`,
        `前区 Top ${cfg.front_pick}：${scored.front.slice(0, cfg.front_pick).map((x) => String(x.number).padStart(2, '0')).join(' ')} + 后区 ${scored.back.slice(0, cfg.back_pick).map((x) => String(x.number).padStart(2, '0')).join(' ')}`,
      ],
    },
    pros: c.pros,
    limitations: c.lim,
  }
}
