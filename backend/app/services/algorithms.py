"""Lightweight strategy library: statistical, mathematical, Yin-Yang WuXing, I-Ching Bagua, and Random Monkey baseline."""

import hashlib
import math
import random
import statistics
from collections import Counter, defaultdict
from datetime import date
from typing import Any

from app.config import GameConfig
from app.services.features import compute_ganzhi_day

# ─────────────────── Chinese Metaphysics Reference Tables ───────────────────

# 河图尾数五行：1,6 水；2,7 火；3,8 木；4,9 金；5,0 土
TAIL_WUXING = ("土", "水", "火", "木", "金", "土", "水", "火", "木", "金")

# 五行相生链：木→火→土→金→水→木
WUXING_ORDER = ("木", "火", "土", "金", "水")
WUXING_GENERATES = {"木": "火", "火": "土", "土": "金", "金": "水", "水": "木"}
WUXING_GENERATED_BY = {"火": "木", "土": "火", "金": "土", "水": "金", "木": "水"}
WUXING_OVERCOMES = {"木": "土", "土": "水", "水": "火", "火": "金", "金": "木"}

# 先天八卦：1乾 2兑 3离 4震 5巽 6坎 7艮 8坤 (bits: bottom->top, 1=阳, 0=阴)
TRIGRAMS: dict[int, dict[str, Any]] = {
    1: {"name": "乾", "nature": "天", "wuxing": "金", "bits": (1, 1, 1), "houtian": 6},
    2: {"name": "兑", "nature": "泽", "wuxing": "金", "bits": (1, 1, 0), "houtian": 7},
    3: {"name": "离", "nature": "火", "wuxing": "火", "bits": (1, 0, 1), "houtian": 9},
    4: {"name": "震", "nature": "雷", "wuxing": "木", "bits": (1, 0, 0), "houtian": 3},
    5: {"name": "巽", "nature": "风", "wuxing": "木", "bits": (0, 1, 1), "houtian": 4},
    6: {"name": "坎", "nature": "水", "wuxing": "水", "bits": (0, 1, 0), "houtian": 1},
    7: {"name": "艮", "nature": "山", "wuxing": "土", "bits": (0, 0, 1), "houtian": 8},
    8: {"name": "坤", "nature": "地", "wuxing": "土", "bits": (0, 0, 0), "houtian": 2},
}
BITS_TO_TRIGRAM = {v["bits"]: k for k, v in TRIGRAMS.items()}

# Authentic 64 Zhouyi Hexagram Names keyed by (upper_trigram_id, lower_trigram_id)
HEXAGRAM_64: dict[tuple[int, int], tuple[str, str]] = {
    (1, 1): ("乾为天", "刚健中正，利守热区大号"),
    (1, 2): ("天泽履", "慎行守序，中后区平稳推进"),
    (1, 3): ("天火同人", "同气相求，宜留意伴生重号"),
    (1, 4): ("天雷无妄", "顺其自然，奇阳数理偏活跃"),
    (1, 5): ("天风姤", "一阴初生，防小号冷门冒头"),
    (1, 6): ("天水讼", "天水违行，前后跨度宜拉宽"),
    (1, 7): ("天山遁", "藏锋守拙，中区温号易隐现"),
    (1, 8): ("天地否", "阴阳分庭，两端极号易出没"),
    (2, 1): ("泽天夬", "刚决柔进，尾数金水相映"),
    (2, 2): ("兑为泽", "双泽悦合，连号同尾显象"),
    (2, 3): ("泽火革", "推陈出新，冷号回补信号强"),
    (2, 4): ("泽雷随", "顺势而随，延续近期热态"),
    (2, 5): ("泽风大过", "中强边弱，重心聚拢中区"),
    (2, 6): ("泽水困", "静待转机，久漏之球蓄势"),
    (2, 7): ("泽山咸", "山泽通气，首尾呼应成对"),
    (2, 8): ("泽地萃", "群星荟萃，同区易现连珠"),
    (3, 1): ("火天大有", "大有丰登，金火相耀中大号旺"),
    (3, 2): ("火泽睽", "异中求同，跳号分散布局"),
    (3, 3): ("离为火", "重明丽正，尾2/7火象炽盛"),
    (3, 4): ("火雷噬嗑", "木火通明，前中区活力充沛"),
    (3, 5): ("火风鼎", "稳重取新，三区均衡鼎立"),
    (3, 6): ("火水未济", "水火交错，奇偶均衡偏跳号"),
    (3, 7): ("火山旅", "行旅不居，少重号多新面孔"),
    (3, 8): ("火地晋", "明出地上，号码顺势上移"),
    (4, 1): ("雷天大壮", "阳气方盛，大数奇数占优"),
    (4, 2): ("雷泽归妹", "震兑交感，小中区互动频繁"),
    (4, 3): ("雷火丰", "雷电皆至，热号集群爆发"),
    (4, 4): ("震为雷", "动而有威，尾3/8木象破冰"),
    (4, 5): ("雷风恒", "恒久守常，温号稳步输出"),
    (4, 6): ("雷水解", "雷雨作解，遗漏冷号得释"),
    (4, 7): ("雷山小过", "小幅偏移，号码偏守中下区"),
    (4, 8): ("雷地豫", "顺动和乐，均衡分布易成局"),
    (5, 1): ("风天小畜", "蓄势待发，温热号小步轮动"),
    (5, 2): ("风泽中孚", "诚信中正，中区号码定盘"),
    (5, 3): ("风火家人", "风火相生，连号邻号多伴行"),
    (5, 4): ("风雷益", "风雷增益，前区多点开花"),
    (5, 5): ("巽为风", "随风伏入，偶数阴象柔和渗透"),
    (5, 6): ("风水涣", "涣散疏通，大跨度散点布局"),
    (5, 7): ("风山渐", "循序渐进，斜连号节奏鲜明"),
    (5, 8): ("风地观", "观象察势，宜重后区冷热轮换"),
    (6, 1): ("水天需", "云上于天，耐心候冷号回补"),
    (6, 2): ("水泽节", "节度有常，和值居中守稳"),
    (6, 3): ("水火既济", "水火相济，阴阳奇偶高度平衡"),
    (6, 4): ("水雷屯", "初生维艰，小号一区蓄能"),
    (6, 5): ("水风井", "井养不穷，常出熟号稳居核心"),
    (6, 6): ("坎为水", "重险习坎，尾1/6水象深藏"),
    (6, 7): ("水山蹇", "涉险缓行，防冷区突然断层"),
    (6, 8): ("水地比", "亲比相辅，强伴生拍档同框"),
    (7, 1): ("山天大畜", "厚积薄发，高遗漏大号待出"),
    (7, 2): ("山泽损", "损上益下，重心略向一区倾斜"),
    (7, 3): ("山火贲", "文明润饰，温热混搭错落有致"),
    (7, 4): ("山雷颐", "颐养中正，首尾稳健中间留白"),
    (7, 5): ("山风蛊", "振弊起新，长冷号码易翻身"),
    (7, 6): ("山水蒙", "启蒙初开，关注久未露面冷球"),
    (7, 7): ("艮为山", "兼山笃实，尾5/0土象稳坐"),
    (7, 8): ("山地剥", "剥极必复，极冷边码暗藏转机"),
    (8, 1): ("地天泰", "天地交泰，三区和顺奇偶调和"),
    (8, 2): ("地泽临", "泽上有地，中前区势头渐起"),
    (8, 3): ("地火明夷", "明入地中，低调温号反客为主"),
    (8, 4): ("地雷复", "一阳来复，极冷回补与重号同现"),
    (8, 5): ("地风升", "柔顺上升，号码重心稳步右移"),
    (8, 6): ("地水师", "统御有方，核心胆码带动全局"),
    (8, 7): ("地山谦", "谦冲自牧，中小和值温和落位"),
    (8, 8): ("坤为地", "厚德载物，偶阴土象包容稳守"),
}

FIBONACCI_GAPS = (1, 2, 3, 5, 8, 13, 21, 34)


def _normalize_dict(raw: dict[int, float]) -> dict[int, float]:
    if not raw:
        return {}
    vals = list(raw.values())
    lo, hi = min(vals), max(vals)
    if hi - lo < 1e-12:
        return {k: 0.5 for k in raw}
    return {k: (v - lo) / (hi - lo) for k, v in raw.items()}


def _to_sorted_list(
    scores: dict[int, float],
    reasons: dict[int, str] | None = None,
) -> list[dict[str, Any]]:
    norm = _normalize_dict(scores)
    out = [
        {
            "number": n,
            "score": round(norm[n] * 100, 2),
            "raw": round(scores[n], 5),
            "reason": (reasons or {}).get(n, ""),
        }
        for n in scores
    ]
    out.sort(key=lambda x: (-x["raw"], x["number"]))
    return out


def _uniform(config: GameConfig) -> dict[str, Any]:
    return {
        "front": [{"number": n, "score": 50.0, "raw": 0.5, "reason": "均匀基线"} for n in range(1, config.front_range + 1)],
        "back": [{"number": n, "score": 50.0, "raw": 0.5, "reason": "均匀基线"} for n in range(1, config.back_range + 1)],
        "meta": {},
    }


def _last_seen_gaps(draws_asc: list[dict[str, Any]], zone_key: str, max_num: int) -> dict[int, int]:
    total = len(draws_asc)
    gaps = {n: total for n in range(1, max_num + 1)}
    for idx in range(total - 1, -1, -1):
        g = total - 1 - idx
        for n in draws_asc[idx][zone_key]:
            if gaps[n] == total:
                gaps[n] = g
    return gaps


# ─────────────────── Strategy Implementations ───────────────────

class BaseStrategy:
    id: str = ""
    name: str = ""
    category: str = "stat"  # stat | math | mystic | baseline | personal
    tagline: str = ""
    description: str = ""

    def score(
        self,
        draws_asc: list[dict[str, Any]],
        config: GameConfig,
        target_meta: dict[str, Any],
    ) -> dict[str, Any]:
        raise NotImplementedError


class MarkovStrategy(BaseStrategy):
    id = "markov"
    name = "马尔可夫先知"
    category = "stat"
    tagline = "一阶状态转移矩阵 · 基于上期落球推演下期转移概率"
    description = "统计历史上每个号码开出后下一期各号码出现的条件频率（含 Laplace 平滑），结合上期开奖集合求均值转移概率。"

    def score(self, draws_asc, config, target_meta):
        if len(draws_asc) < 5:
            return _uniform(config)
        # Use up to recent 500 draws for crisp regime tracking and fast execution
        slice_d = draws_asc[-500:]
        alpha = 0.5

        def calc_zone(zone_key: str, max_n: int):
            trans = [[0] * (max_n + 1) for _ in range(max_n + 1)]
            cnt = [0] * (max_n + 1)
            for i in range(len(slice_d) - 1):
                cur = slice_d[i][zone_key]
                nxt = slice_d[i + 1][zone_key]
                for c in cur:
                    cnt[c] += 1
                    for nx in nxt:
                        trans[c][nx] += 1
            last_balls = slice_d[-1][zone_key]
            scores, reasons = {}, {}
            for n in range(1, max_n + 1):
                prob = sum((trans[c][n] + alpha) / (cnt[c] + alpha * max_n) for c in last_balls) / max(len(last_balls), 1)
                scores[n] = prob
                reasons[n] = f"转移率 {prob * 100:.1f}%"
            return _to_sorted_list(scores, reasons)

        return {
            "front": calc_zone("front", config.front_range),
            "back": calc_zone("back", config.back_range),
            "meta": {"window_used": len(slice_d)},
        }


class BayesianStrategy(BaseStrategy):
    id = "bayesian"
    name = "贝叶斯推断"
    category = "stat"
    tagline = "Beta-Binomial 共轭先验更新 + 上期伴生修正"
    description = "以全历史频率构建 Beta 先验，用近 30 期观测更新后验均值，再叠加与上期开奖号的共现条件概率。"

    def score(self, draws_asc, config, target_meta):
        if len(draws_asc) < 10:
            return _uniform(config)
        total_n = len(draws_asc)
        recent_n = min(30, total_n)
        recent = draws_asc[-recent_n:]
        prior_strength = 30.0
        co_w = 0.25

        def calc_zone(zone_key: str, max_n: int):
            g_cnt = Counter(n for d in draws_asc for n in d[zone_key])
            r_cnt = Counter(n for d in recent for n in d[zone_key])
            last_set = set(draws_asc[-1][zone_key])
            co_cnt = Counter()
            for d in draws_asc[-400:-1]:
                ds = d[f"{zone_key}_set"]
                if ds & last_set:
                    for n in ds:
                        co_cnt[n] += 1
            co_total = sum(co_cnt.values()) or 1
            scores, reasons = {}, {}
            for n in range(1, max_n + 1):
                p0 = g_cnt[n] / total_n
                a0 = p0 * prior_strength
                b0 = (1.0 - p0) * prior_strength
                post = (a0 + r_cnt[n]) / (a0 + b0 + recent_n)
                co_p = co_cnt[n] / co_total
                scores[n] = (1.0 - co_w) * post + co_w * co_p
                reasons[n] = f"后验 {post * 100:.1f}% · 近30期{r_cnt[n]}次"
            return _to_sorted_list(scores, reasons)

        return {
            "front": calc_zone("front", config.front_range),
            "back": calc_zone("back", config.back_range),
            "meta": {"recent_window": recent_n},
        }


class MaxEntropyStrategy(BaseStrategy):
    id = "maxent"
    name = "最大熵模型"
    category = "stat"
    tagline = "对数线性四维特征融合（频率 / 遗漏衰减 / 共现 / 时间权重）"
    description = "构造频率、遗漏指数衰减、上期伴生与近期时间衰减四维特征函数，通过指数对数线性模型输出综合概率。"

    def score(self, draws_asc, config, target_meta):
        if len(draws_asc) < 10:
            return _uniform(config)
        slice_d = draws_asc[-300:]
        total = len(slice_d)

        def calc_zone(zone_key: str, max_n: int):
            freq = Counter(n for d in slice_d for n in d[zone_key])
            max_f = max(freq.values()) or 1
            gaps = _last_seen_gaps(slice_d, zone_key, max_n)
            last_set = set(slice_d[-1][zone_key])
            co = Counter()
            decay = defaultdict(float)
            for i, d in enumerate(slice_d):
                age = total - 1 - i
                w = math.exp(-0.08 * age)
                ds = d[f"{zone_key}_set"]
                has_overlap = i < total - 1 and bool(ds & last_set)
                for n in ds:
                    decay[n] += w
                    if has_overlap:
                        co[n] += 1
            scores, reasons = {}, {}
            for n in range(1, max_n + 1):
                f1 = freq[n] / max_f
                f2 = math.exp(-gaps[n] / 10.0)
                f3 = co[n] / (total + 1)
                f4 = decay[n] / 12.0
                logit = 1.0 * f1 + 1.6 * f2 + 1.5 * f3 + 0.8 * f4
                scores[n] = math.exp(logit)
                reasons[n] = f"漏{gaps[n]}期 · 熵权 {logit:.2f}"
            return _to_sorted_list(scores, reasons)

        return {
            "front": calc_zone("front", config.front_range),
            "back": calc_zone("back", config.back_range),
            "meta": {"window_used": total},
        }


class Quant4LayerStrategy(BaseStrategy):
    id = "quant4"
    name = "四层量化评分"
    category = "stat"
    tagline = "多窗热力 + 高斯遗漏偏离 + 重号连号 + 冷热区间综合量化"
    description = "融合 20/50/100 期加权热力、高斯遗漏比（围绕平均遗漏峰化）、重号率、连号亲和力及冷区补偿的综合打分模型。"

    def score(self, draws_asc, config, target_meta):
        if len(draws_asc) < 20:
            return _uniform(config)
        slice_d = draws_asc[-200:]
        n_draws = len(slice_d)
        fr, br = config.front_range, config.back_range

        # Front 4-layer features
        hot_raw = {}
        miss_raw = {}
        rep_raw = {}
        consec_raw = {}
        zone_raw = {}

        # Precompute zone hit ratio over last 80 draws
        z_slice = slice_d[-80:]
        z_counts = [0] * len(config.zone_bounds)
        for d in z_slice:
            for num in d["front"]:
                for zi, (lo, hi) in enumerate(config.zone_bounds):
                    if lo <= num <= hi:
                        z_counts[zi] += 1
                        break
        avg_z = sum(z_counts) / max(len(z_counts), 1)

        pos_map: dict[int, list[int]] = {n: [] for n in range(1, fr + 1)}
        for idx, d in enumerate(slice_d):
            for num in d["front"]:
                pos_map[num].append(idx)

        last_20 = slice_d[-20:]
        last_50 = slice_d[-50:]
        last_100 = slice_d[-100:]
        c20 = Counter(num for d in last_20 for num in d["front"])
        c50 = Counter(num for d in last_50 for num in d["front"])
        c100 = Counter(num for d in last_100 for num in d["front"])

        for num in range(1, fr + 1):
            hot_raw[num] = (c20[num] / len(last_20)) * 0.5 + (c50[num] / len(last_50)) * 0.3 + (c100[num] / len(last_100)) * 0.2
            pos = pos_map[num]
            cur_miss = (n_draws - 1 - pos[-1]) if pos else n_draws
            if len(pos) >= 2:
                avg_m = (pos[-1] - pos[0]) / (len(pos) - 1)
            else:
                avg_m = n_draws / max(len(pos), 1)
            ratio = cur_miss / max(avg_m, 0.5)
            miss_raw[num] = math.exp(-((ratio - 1.0) ** 2) / (2 * 0.85 * 0.85))

            # Repeat & neighbor affinity
            rep_hits = sum(1 for i in range(len(pos) - 1) if pos[i + 1] == pos[i] + 1)
            rep_raw[num] = rep_hits / max(len(pos), 1)
            nb_hits = sum(1 for idx in pos if (num - 1 in slice_d[idx]["front_set"]) or (num + 1 in slice_d[idx]["front_set"]))
            consec_raw[num] = nb_hits / max(len(pos), 1)

            zi = 0
            for idx_z, (lo, hi) in enumerate(config.zone_bounds):
                if lo <= num <= hi:
                    zi = idx_z
                    break
            zr = z_counts[zi] / max(avg_z, 1)
            zone_raw[num] = 1.2 if zr < 0.92 else (0.85 if zr > 1.08 else 1.0)

        hn = _normalize_dict(hot_raw)
        mn = _normalize_dict(miss_raw)
        rn = _normalize_dict(rep_raw)
        cn = _normalize_dict(consec_raw)
        zn = _normalize_dict(zone_raw)

        f_scores, f_reasons = {}, {}
        for num in range(1, fr + 1):
            sc = 0.35 * hn[num] + 0.30 * mn[num] + 0.12 * rn[num] + 0.10 * cn[num] + 0.13 * zn[num]
            f_scores[num] = sc
            f_reasons[num] = f"热{hn[num]*100:.0f} · 遗漏峰{mn[num]*100:.0f}"

        # Back simplified multi-window + Gaussian miss
        b_pos = {n: [] for n in range(1, br + 1)}
        for idx, d in enumerate(slice_d):
            for num in d["back"]:
                b_pos[num].append(idx)
        b_c20 = Counter(num for d in last_20 for num in d["back"])
        b_c50 = Counter(num for d in last_50 for num in d["back"])
        b_scores, b_reasons = {}, {}
        for num in range(1, br + 1):
            pos = b_pos[num]
            cur_m = (n_draws - 1 - pos[-1]) if pos else n_draws
            avg_m = (n_draws - len(pos)) / max(len(pos), 1)
            g_m = math.exp(-((cur_m / max(avg_m, 0.5) - 1.0) ** 2) / 1.4)
            h_v = (b_c20[num] / len(last_20)) * 0.6 + (b_c50[num] / len(last_50)) * 0.4
            b_scores[num] = 0.55 * h_v + 0.45 * g_m
            b_reasons[num] = f"近20期{b_c20[num]}次 · 漏{cur_m}期"

        return {
            "front": _to_sorted_list(f_scores, f_reasons),
            "back": _to_sorted_list(b_scores, b_reasons),
            "meta": {"window_used": n_draws},
        }


class HotMomentumStrategy(BaseStrategy):
    id = "hot_momentum"
    name = "热力追踪者"
    category = "stat"
    tagline = "指数衰减动量加权（EMA），顺势捕捉短期强活跃热号"
    description = "对历史开奖赋予指数时间衰减权重，越接近当前期出现权重越高，专注顺势追击连热与高频活跃号。"

    def score(self, draws_asc, config, target_meta):
        if not draws_asc:
            return _uniform(config)
        slice_d = draws_asc[-120:]
        total = len(slice_d)

        def calc_zone(zone_key: str, max_n: int):
            ema = {n: 0.0 for n in range(1, max_n + 1)}
            recent15 = Counter(n for d in slice_d[-15:] for n in d[zone_key])
            for i, d in enumerate(slice_d):
                w = math.exp(-0.06 * (total - 1 - i))
                for n in d[zone_key]:
                    ema[n] += w
            reasons = {n: f"近15期出{recent15[n]}次 · EMA {ema[n]:.2f}" for n in range(1, max_n + 1)}
            return _to_sorted_list(ema, reasons)

        return {
            "front": calc_zone("front", config.front_range),
            "back": calc_zone("back", config.back_range),
            "meta": {"decay": 0.06},
        }


class ColdReversionStrategy(BaseStrategy):
    id = "cold_reversion"
    name = "冷号潜伏者"
    category = "stat"
    tagline = "遗漏均值回归 · 专盯超期欲出冷号回补"
    description = "计算每个号码的欲出指数（当前遗漏 ÷ 历史平均遗漏），结合长期冷热偏离度，潜伏超期未出的反弹冷号。"

    def score(self, draws_asc, config, target_meta):
        if len(draws_asc) < 10:
            return _uniform(config)
        slice_d = draws_asc[-300:]
        total = len(slice_d)

        def calc_zone(zone_key: str, max_n: int):
            gaps = _last_seen_gaps(slice_d, zone_key, max_n)
            cnt = Counter(n for d in slice_d for n in d[zone_key])
            scores, reasons = {}, {}
            for n in range(1, max_n + 1):
                avg_m = (total - cnt[n]) / max(cnt[n], 1)
                desire = gaps[n] / max(avg_m, 0.5)
                scores[n] = desire
                reasons[n] = f"已漏{gaps[n]}期 · 欲出指数 {desire:.2f}"
            return _to_sorted_list(scores, reasons)

        return {
            "front": calc_zone("front", config.front_range),
            "back": calc_zone("back", config.back_range),
            "meta": {"window_used": total},
        }


class RamanujanStrategy(BaseStrategy):
    id = "ramanujan"
    name = "拉马努金周期派"
    category = "math"
    tagline = "素数模同余热度（Mod 3/5/7/11）+ 间隔规律周期检测"
    description = "灵感源自数论大师拉马努金的模同余思想：联合评估号码在模 3/5/7/11 剩余类热度、出现间隔变异系数与相位共振。"

    MODULI = (3, 5, 7, 11)

    def score(self, draws_asc, config, target_meta):
        if len(draws_asc) < 20:
            return _uniform(config)
        slice_d = draws_asc[-240:]
        total = len(slice_d)

        def calc_zone(zone_key: str, max_n: int):
            pos_map: dict[int, list[int]] = {n: [] for n in range(1, max_n + 1)}
            for i, d in enumerate(slice_d):
                for n in d[zone_key]:
                    pos_map[n].append(i)

            # Precompute class counts per modulus
            mod_class_avg = {}
            for m in self.MODULI:
                cls_sum = [0] * m
                cls_sz = [0] * m
                for x in range(1, max_n + 1):
                    r = x % m
                    cls_sz[r] += 1
                    cls_sum[r] += len(pos_map[x])
                mod_class_avg[m] = [cls_sum[r] / max(cls_sz[r], 1) for r in range(m)]

            scores, reasons = {}, {}
            for n in range(1, max_n + 1):
                pos = pos_map[n]
                obs = len(pos)
                mod_sc = 0.0
                for m in self.MODULI:
                    exp_v = mod_class_avg[m][n % m]
                    ratio = obs / exp_v if exp_v > 0 else 1.0
                    mod_sc += math.log1p(ratio) / len(self.MODULI)

                if len(pos) >= 4:
                    gaps = [pos[i + 1] - pos[i] for i in range(len(pos) - 1)]
                    mean_g = sum(gaps) / len(gaps)
                    sd_g = statistics.pstdev(gaps)
                    cv = sd_g / max(mean_g, 0.1)
                    reg_sc = math.exp(-cv)
                    # Phase resonance: how close current gap is to mean_g
                    cur_g = total - pos[-1]
                    phase_sc = math.exp(-abs(cur_g - mean_g) / max(mean_g, 1.0))
                else:
                    reg_sc = 0.4
                    phase_sc = 0.4

                sc = 0.40 * mod_sc + 0.30 * reg_sc + 0.30 * phase_sc
                scores[n] = sc
                reasons[n] = f"同余{mod_sc:.2f} · 周期律{reg_sc:.2f}"
            return _to_sorted_list(scores, reasons)

        return {
            "front": calc_zone("front", config.front_range),
            "back": calc_zone("back", config.back_range),
            "meta": {"moduli": list(self.MODULI)},
        }


class FibonacciGoldenStrategy(BaseStrategy):
    id = "fibonacci"
    name = "黄金斐波那契派"
    category = "math"
    tagline = "斐波那契遗漏共振（1,2,3,5,8,13,21）+ 0.618 黄金分割位"
    description = "追踪当前遗漏期数恰好踩中斐波那契数列节点的共振号码，并结合区段 0.382 / 0.618 黄金分割均衡加权。"

    def score(self, draws_asc, config, target_meta):
        if len(draws_asc) < 10:
            return _uniform(config)
        slice_d = draws_asc[-200:]
        total = len(slice_d)

        def calc_zone(zone_key: str, max_n: int):
            gaps = _last_seen_gaps(slice_d, zone_key, max_n)
            cnt = Counter(n for d in slice_d for n in d[zone_key])
            g1 = max_n * 0.382
            g2 = max_n * 0.618
            scores, reasons = {}, {}
            for n in range(1, max_n + 1):
                g = gaps[n]
                nearest_fib = min(FIBONACCI_GAPS, key=lambda f: abs(f - g))
                dist_fib = abs(nearest_fib - g)
                fib_res = math.exp(-dist_fib * 0.85)
                gold_dist = min(abs(n - g1), abs(n - g2)) / max_n
                gold_sc = math.exp(-gold_dist * 3.0)
                freq_sc = cnt[n] / max(total, 1)
                scores[n] = 0.55 * fib_res + 0.25 * gold_sc + 0.20 * freq_sc
                if dist_fib == 0:
                    reasons[n] = f"精准踩中斐波那契漏{g}期"
                else:
                    reasons[n] = f"漏{g}期(近F={nearest_fib}) · 黄金位"
            return _to_sorted_list(scores, reasons)

        return {
            "front": calc_zone("front", config.front_range),
            "back": calc_zone("back", config.back_range),
            "meta": {"fib_nodes": list(FIBONACCI_GAPS)},
        }


class WuXingStrategy(BaseStrategy):
    id = "wuxing"
    name = "阴阳五行生克法"
    category = "mystic"
    tagline = "开奖日柱干支排盘 · 河图尾数五行相生 + 奇阳偶阴动态调和"
    description = "依据目标开奖日的干支日柱推算当日旺相五行，将号码按河图尾数归入金木水火土（1/6水、2/7火、3/8木、4/9金、5/0土），结合近期奇偶阴阳偏态回归加权。"

    def score(self, draws_asc, config, target_meta):
        target_date: date = target_meta.get("draw_date") or date.today()
        ganzhi, wuxing_pair = compute_ganzhi_day(target_date)
        stem_wx = wuxing_pair[0]
        branch_wx = wuxing_pair[1]
        # Prosperous elements: day stem, day branch, element generated by stem (泄秀), element generating stem (印绶)
        gen_wx = WUXING_GENERATES[stem_wx]
        parent_wx = WUXING_GENERATED_BY[stem_wx]
        overcome_wx = WUXING_OVERCOMES[stem_wx]

        wx_weight = {}
        for wx in WUXING_ORDER:
            w = 0.50
            if wx == stem_wx:
                w += 0.35
            if wx == branch_wx:
                w += 0.22
            if wx == gen_wx:
                w += 0.24
            if wx == parent_wx:
                w += 0.18
            if wx == overcome_wx:
                w -= 0.12
            wx_weight[wx] = w

        # Recent Yin-Yang (Odd/Even) balance regression over last 15 draws
        recent = draws_asc[-15:] if draws_asc else []
        if recent:
            avg_odd_ratio = sum(d["odd_count"] / config.front_pick for d in recent) / len(recent)
        else:
            avg_odd_ratio = 0.5
        # If recent draws were odd-heavy (>0.52), favor Yin (even) for balance; else favor Yang (odd)
        yang_bias = 0.15 if avg_odd_ratio < 0.48 else (-0.15 if avg_odd_ratio > 0.52 else 0.04)
        yy_label = (
            "近15期阴盛，宜补阳（奇数略优）"
            if yang_bias > 0.08
            else ("近15期阳亢，宜调阴（偶数略优）" if yang_bias < -0.08 else "近15期阴阳中和")
        )

        # Blend with subtle omission/frequency context so scores differentiate within same WuXing tail
        slice_d = draws_asc[-60:] if draws_asc else []
        f_gaps = _last_seen_gaps(slice_d, "front", config.front_range) if slice_d else {}
        b_gaps = _last_seen_gaps(slice_d, "back", config.back_range) if slice_d else {}

        def calc_zone(max_n: int, gaps_map: dict[int, int]):
            scores, reasons = {}, {}
            for n in range(1, max_n + 1):
                wx = TAIL_WUXING[n % 10]
                is_yang = n % 2 == 1
                yy_adj = yang_bias if is_yang else -yang_bias
                # Moderate omission rhythm boost (peaks near 5-10 gaps)
                g = gaps_map.get(n, 5)
                rhythm = math.exp(-((g - 6.0) ** 2) / 50.0) * 0.25
                scores[n] = wx_weight[wx] + yy_adj + rhythm
                tag = "相生旺" if wx in (stem_wx, gen_wx, parent_wx) else ("同支助" if wx == branch_wx else "平/克")
                reasons[n] = f"尾{n%10}属{wx}({tag}) · {'阳' if is_yang else '阴'}"
            return _to_sorted_list(scores, reasons)

        return {
            "front": calc_zone(config.front_range, f_gaps),
            "back": calc_zone(config.back_range, b_gaps),
            "meta": {
                "target_date": target_date.isoformat(),
                "ganzhi_day": ganzhi,
                "wuxing_day": wuxing_pair,
                "prosperous_wuxing": list(dict.fromkeys([stem_wx, gen_wx, parent_wx, branch_wx])),
                "yinyang_note": yy_label,
            },
        }


class BaguaMeihuaStrategy(BaseStrategy):
    id = "bagua"
    name = "周易八卦·梅花易数"
    category = "mystic"
    tagline = "按期号与开奖日起本卦/互卦/变卦，卦数动爻落位选球"
    description = "依据梅花易数时间数理起卦法，由开奖年月日与期号尾数起出上卦、下卦、动爻及变卦，映射先天/后天八卦宫位与五行落球，附六十四卦简批。"

    def score(self, draws_asc, config, target_meta):
        target_date: date = target_meta.get("draw_date") or date.today()
        issue_str = str(target_meta.get("draw_number") or "0")
        issue_num = int("".join(ch for ch in issue_str if ch.isdigit()) or "1")
        issue_tail = issue_num % 1000

        upper_id = ((target_date.year + target_date.month + target_date.day) % 8) or 8
        lower_id = ((target_date.year + target_date.month + target_date.day + issue_tail) % 8) or 8
        moving_line = ((target_date.year + target_date.month + target_date.day + issue_tail) % 6) or 6

        # Assemble 6 lines (bottom=0 .. top=5)
        low_bits = list(TRIGRAMS[lower_id]["bits"])
        up_bits = list(TRIGRAMS[upper_id]["bits"])
        lines = low_bits + up_bits

        # Mutual hexagram (互卦: lines 1,2,3 as lower, 2,3,4 as upper)
        hu_lower = BITS_TO_TRIGRAM[(lines[1], lines[2], lines[3])]
        hu_upper = BITS_TO_TRIGRAM[(lines[2], lines[3], lines[4])]

        # Changed hexagram (变卦: flip moving_line-1)
        changed = list(lines)
        changed[moving_line - 1] = 1 - changed[moving_line - 1]
        ch_lower = BITS_TO_TRIGRAM[(changed[0], changed[1], changed[2])]
        ch_upper = BITS_TO_TRIGRAM[(changed[3], changed[4], changed[5])]

        main_hex, main_brief = HEXAGRAM_64[(upper_id, lower_id)]
        hu_hex, _ = HEXAGRAM_64[(hu_upper, hu_lower)]
        ch_hex, _ = HEXAGRAM_64[(ch_upper, ch_lower)]

        # Bagua key numbers (先天数 & 后天数) and Bagua WuXing resonance
        key_mod8 = {upper_id, lower_id, ch_upper, ch_lower}
        key_houtian = {
            TRIGRAMS[upper_id]["houtian"],
            TRIGRAMS[lower_id]["houtian"],
            TRIGRAMS[ch_upper]["houtian"],
            TRIGRAMS[ch_lower]["houtian"],
        }
        key_wuxing = {
            TRIGRAMS[upper_id]["wuxing"],
            TRIGRAMS[lower_id]["wuxing"],
            TRIGRAMS[ch_upper]["wuxing"],
            TRIGRAMS[ch_lower]["wuxing"],
        }
        # Moving line maps to 6 positional bands across the number range
        slice_d = draws_asc[-50:] if draws_asc else []
        f_gaps = _last_seen_gaps(slice_d, "front", config.front_range) if slice_d else {}
        b_gaps = _last_seen_gaps(slice_d, "back", config.back_range) if slice_d else {}

        def calc_zone(max_n: int, gaps_map: dict[int, int]):
            scores, reasons = {}, {}
            band_size = max_n / 6.0
            for n in range(1, max_n + 1):
                m8 = (n % 8) or 8
                m9 = (n % 9) or 9
                wx = TAIL_WUXING[n % 10]
                band = min(6, int((n - 1) / band_size) + 1)

                sc = 0.25
                tags = []
                if m8 in (upper_id, lower_id):
                    sc += 0.42
                    tags.append(f"本卦{TRIGRAMS[m8]['name']}宫")
                elif m8 in (ch_upper, ch_lower):
                    sc += 0.26
                    tags.append(f"变卦{TRIGRAMS[m8]['name']}宫")
                if m9 in key_houtian:
                    sc += 0.22
                    tags.append("后天数应")
                if wx in key_wuxing:
                    sc += 0.20
                    tags.append(f"卦属{wx}")
                if band == moving_line:
                    sc += 0.18
                    tags.append(f"第{moving_line}动爻位")
                # Mild deterministic hash tie-breaker + omission rhythm so top picks vary smoothly
                g = gaps_map.get(n, 4)
                sc += math.exp(-((g - 5.0) ** 2) / 60.0) * 0.14
                sc += ((n * 17 + issue_tail * 7 + upper_id * 3) % 11) * 0.004

                scores[n] = sc
                reasons[n] = " · ".join(tags[:2]) if tags else f"八卦余{m8}"
            return _to_sorted_list(scores, reasons)

        return {
            "front": calc_zone(config.front_range, f_gaps),
            "back": calc_zone(config.back_range, b_gaps),
            "meta": {
                "target_date": target_date.isoformat(),
                "target_issue": issue_str,
                "upper_trigram": f"{TRIGRAMS[upper_id]['name']}{TRIGRAMS[upper_id]['nature']}({TRIGRAMS[upper_id]['wuxing']})",
                "lower_trigram": f"{TRIGRAMS[lower_id]['name']}{TRIGRAMS[lower_id]['nature']}({TRIGRAMS[lower_id]['wuxing']})",
                "main_hexagram": main_hex,
                "hu_hexagram": hu_hex,
                "changed_hexagram": ch_hex,
                "moving_line": moving_line,
                "brief": main_brief,
            },
        }


class RandomMonkeyStrategy(BaseStrategy):
    id = "random_monkey"
    name = "随机猴子 (对照组)"
    category = "baseline"
    tagline = "纯均匀随机机选基准线 · 检验各算法是否真能跑赢运气"
    description = "完全不看任何历史规律，基于期号确定性随机种子做均匀抽样，作为回测擂台的科学对照组。"

    def score(self, draws_asc, config, target_meta):
        seed_text = f"monkey:{config.code}:{target_meta.get('draw_number', 'next')}"
        seed_int = int(hashlib.md5(seed_text.encode()).hexdigest()[:12], 16)
        rng = random.Random(seed_int)

        f_scores = {n: rng.random() for n in range(1, config.front_range + 1)}
        b_scores = {n: rng.random() for n in range(1, config.back_range + 1)}
        f_reasons = {n: "纯均匀机选" for n in f_scores}
        b_reasons = {n: "纯均匀机选" for n in b_scores}

        return {
            "front": _to_sorted_list(f_scores, f_reasons),
            "back": _to_sorted_list(b_scores, b_reasons),
            "meta": {"seed_tag": seed_text},
        }


# ─────────────────── Western Astrology & 22 Major Arcana Tarot Tables ───────────────────

ZODIAC_SIGNS: tuple[dict[str, Any], ...] = (
    {"id": "capricorn", "name": "摩羯座", "symbol": "♑", "element": "土", "ruler": "土星", "start": (12, 22), "end": (1, 19), "lucky_tails": (0, 4, 8), "color": "深空曜黑", "motto": "稳中求胜，耐心守候结构均衡号"},
    {"id": "aquarius", "name": "水瓶座", "symbol": "♒", "element": "风", "ruler": "天王星", "start": (1, 20), "end": (2, 18), "lucky_tails": (1, 7, 9), "color": "星云电蓝", "motto": "灵感跃动，留意跳号与冷门奇兵"},
    {"id": "pisces", "name": "双鱼座", "symbol": "♓", "element": "水", "ruler": "海王星", "start": (2, 19), "end": (3, 20), "lucky_tails": (2, 6, 7), "color": "极光海青", "motto": "直觉敏锐，连号与柔顺尾数易现"},
    {"id": "aries", "name": "白羊座", "symbol": "♈", "element": "火", "ruler": "火星", "start": (3, 21), "end": (4, 19), "lucky_tails": (1, 5, 9), "color": "炽焰赤红", "motto": "行动力满格，前区小号与热号冲锋"},
    {"id": "taurus", "name": "金牛座", "symbol": "♉", "element": "土", "ruler": "金星", "start": (4, 20), "end": (5, 20), "lucky_tails": (2, 6, 8), "color": "鎏金翡翠", "motto": "财星守宫，中区常出熟号稳扎稳打"},
    {"id": "gemini", "name": "双子座", "symbol": "♊", "element": "风", "ruler": "水星", "start": (5, 21), "end": (6, 21), "lucky_tails": (3, 5, 7), "color": "流光银白", "motto": "双星共振，关注同尾对子与对称号"},
    {"id": "cancer", "name": "巨蟹座", "symbol": "♋", "element": "水", "ruler": "月亮", "start": (6, 22), "end": (7, 22), "lucky_tails": (2, 4, 6), "color": "月光珍珠", "motto": "月相护航，重号与温号回暖信号强"},
    {"id": "leo", "name": "狮子座", "symbol": "♌", "element": "火", "ruler": "太阳", "start": (7, 23), "end": (8, 22), "lucky_tails": (1, 5, 8), "color": "太阳琥珀", "motto": "光芒炽盛，大区高值号码气势如虹"},
    {"id": "virgo", "name": "处女座", "symbol": "♍", "element": "土", "ruler": "水星", "start": (8, 23), "end": (9, 22), "lucky_tails": (0, 3, 5), "color": "星尘橄榄", "motto": "秩序精密，三区均衡与标准和值占优"},
    {"id": "libra", "name": "天秤座", "symbol": "♎", "element": "风", "ruler": "金星", "start": (9, 23), "end": (10, 23), "lucky_tails": (4, 6, 9), "color": "星雾玫瑰", "motto": "天秤求衡，奇偶与大小比例趋于对等"},
    {"id": "scorpio", "name": "天蝎座", "symbol": "♏", "element": "水", "ruler": "冥王星", "start": (10, 24), "end": (11, 22), "lucky_tails": (0, 4, 8), "color": "暗夜紫曜", "motto": "深潜蓄能，极冷深漏号码暗藏爆发"},
    {"id": "sagittarius", "name": "射手座", "symbol": "♐", "element": "火", "ruler": "木星", "start": (11, 23), "end": (12, 21), "lucky_tails": (3, 7, 9), "color": "皇家靛蓝", "motto": "木星扩张，跨度拉宽两端飞号可期"},
)
ZODIAC_MAP: dict[str, dict[str, Any]] = {z["id"]: z for z in ZODIAC_SIGNS}

ELEMENT_COMPAT = {
    "火": ("火", "风"),
    "风": ("风", "火"),
    "土": ("土", "水"),
    "水": ("水", "土"),
}

# Exact astronomical reference new moon: 2000-01-06, synodic period = 29.53059 days
_NEW_MOON_ANCHOR = date(2000, 1, 6)
_SYNODIC_MONTH = 29.53059


def get_sun_zodiac(d: date) -> dict[str, Any]:
    md = (d.month, d.day)
    for z in ZODIAC_SIGNS:
        s, e = z["start"], z["end"]
        if s <= e:
            if s <= md <= e:
                return z
        else:  # Capricorn crosses New Year
            if md >= s or md <= e:
                return z
    return ZODIAC_SIGNS[0]


def get_lunar_phase(d: date) -> dict[str, Any]:
    age = ((d - _NEW_MOON_ANCHOR).days % _SYNODIC_MONTH + _SYNODIC_MONTH) % _SYNODIC_MONTH
    ratio = age / _SYNODIC_MONTH
    illum = round((1.0 - math.cos(2 * math.pi * ratio)) / 2.0 * 100, 1)
    if age < 1.8 or age >= 27.7:
        name, icon, energy = "新月", "🌑", "萌芽启新 · 利冷号破冰"
    elif age < 7.4:
        name, icon, energy = "蛾眉月", "🌒", "蓄势渐长 · 利小中区上行"
    elif age < 11.1:
        name, icon, energy = "上弦月", "🌓", "半满蓄力 · 利均衡过渡"
    elif age < 14.0:
        name, icon, energy = "盈凸月", "🌔", "能量渐盛 · 利热号延续"
    elif age < 16.6:
        name, icon, energy = "满月", "🌕", "潮汐满盈 · 利大号与强共现爆发"
    elif age < 22.1:
        name, icon, energy = "亏凸月", "🌖", "盛极缓收 · 利温号轮动"
    elif age < 25.8:
        name, icon, energy = "下弦月", "🌗", "回落整固 · 利均值回归"
    else:
        name, icon, energy = "残月", "🌘", "静极思动 · 利超期遗漏回补"
    return {"age": round(age, 1), "ratio": round(ratio, 3), "illumination": illum, "name": name, "icon": icon, "energy": energy}


# Complete 22 Major Arcana (0 The Fool .. XXI The World)
MAJOR_ARCANA: tuple[dict[str, Any], ...] = (
    {"num": 0, "roman": "0", "name": "愚者", "en": "The Fool", "element": "风", "up": "自由跃迁，大胆拥抱意外跳号", "rev": "勿盲目追极冷，回归基础热区"},
    {"num": 1, "roman": "I", "name": "魔术师", "en": "The Magician", "element": "风", "up": "四象齐聚，首尾兼顾掌控全局", "rev": "信号杂乱，宜聚焦核心少而精"},
    {"num": 2, "roman": "II", "name": "女祭司", "en": "The High Priestess", "element": "水", "up": "静水深流，双数与隐藏冷号显影", "rev": "直觉波动，宜参考近期明面热号"},
    {"num": 3, "roman": "III", "name": "皇后", "en": "The Empress", "element": "土", "up": "丰饶孕育，三区饱满连号滋生", "rev": "节奏放缓，防某区断层空缺"},
    {"num": 4, "roman": "IV", "name": "皇帝", "en": "The Emperor", "element": "火", "up": "秩序稳固，核心胆码强势定盘", "rev": "格局松动，防强热号突然轮休"},
    {"num": 5, "roman": "V", "name": "教皇", "en": "The Hierophant", "element": "土", "up": "循规守正，标准和值与常规奇偶", "rev": "打破陈规，留意偏态奇偶或边码"},
    {"num": 6, "roman": "VI", "name": "恋人", "en": "The Lovers", "element": "风", "up": "双星成对，强伴生双号与连珠号", "rev": "分道扬镳，散点分布少连号"},
    {"num": 7, "roman": "VII", "name": "战车", "en": "The Chariot", "element": "水", "up": "势如破竹，近期连出热号继续狂飙", "rev": "急刹转向，上期重号可能全歇"},
    {"num": 8, "roman": "VIII", "name": "力量", "en": "Strength", "element": "火", "up": "以柔克刚，中区温热号持久输出", "rev": "蓄力未发，超期冷号再忍一时"},
    {"num": 9, "roman": "IX", "name": "隐者", "en": "The Hermit", "element": "土", "up": "孤灯独照，久漏深冷的孤号现身", "rev": "走出孤寂，冷号成双结伴回补"},
    {"num": 10, "roman": "X", "name": "命运之轮", "en": "Wheel of Fortune", "element": "火", "up": "周期轮转，契合遗漏节奏转折点", "rev": "惯性延续，上期格局小幅复刻"},
    {"num": 11, "roman": "XI", "name": "正义", "en": "Justice", "element": "风", "up": "绝对平衡，奇偶大小趋近五五开", "rev": "天平微倾，大小或奇偶出现偏态"},
    {"num": 12, "roman": "XII", "name": "倒吊人", "en": "The Hanged Man", "element": "水", "up": "换位逆思，反买近期最不起眼号", "rev": "打破僵局，停滞热区重新启动"},
    {"num": 13, "roman": "XIII", "name": "死神", "en": "Death", "element": "水", "up": "破旧立新，彻底洗牌无重号换血", "rev": "旧势残留，留 1~2 枚重号防回马枪"},
    {"num": 14, "roman": "XIV", "name": "节制", "en": "Temperance", "element": "火", "up": "冷热调和，热温冷黄金三档混搭", "rev": "能量失衡，极端全大或全小防线"},
    {"num": 15, "roman": "XV", "name": "恶魔", "en": "The Devil", "element": "土", "up": "强磁锁链，高频强热号牢牢霸榜", "rev": "挣脱束缚，热门胆码防爆冷落空"},
    {"num": 16, "roman": "XVI", "name": "高塔", "en": "The Tower", "element": "火", "up": "惊雷突袭，长遗漏冷球骤然炸出", "rev": "暗涌缓释，温和回调不走极端"},
    {"num": 17, "roman": "XVII", "name": "星星", "en": "The Star", "element": "风", "up": "希望指引，清澈后区蓝球灵感强", "rev": "星光微暗，后区宜复式多包护盘"},
    {"num": 18, "roman": "XVIII", "name": "月亮", "en": "The Moon", "element": "水", "up": "迷雾潮汐，偶数与中后区暗流涌动", "rev": "拨云见日，明牌高频热号浮出水面"},
    {"num": 19, "roman": "XIX", "name": "太阳", "en": "The Sun", "element": "火", "up": "旭日东升，阳奇大号耀眼夺目", "rev": "暖阳柔和，中小温号悄悄开花"},
    {"num": 20, "roman": "XX", "name": "审判", "en": "Judgement", "element": "火", "up": "唤醒重生，沉睡已久的老牌号回归", "rev": "延续当下，顺着近期热态推进"},
    {"num": 21, "roman": "XXI", "name": "世界", "en": "The World", "element": "土", "up": "圆满闭环，首尾跨度大气舒展", "rev": "局部收束，号码紧凑聚拢中段"},
)


def draw_tarot_spread(seed_key: str) -> list[dict[str, Any]]:
    """Deterministically draw 3 distinct Major Arcana cards (Past / Present / Future) with Upright/Reversed."""
    seed_int = int(hashlib.md5(seed_key.encode()).hexdigest()[:12], 16)
    rng = random.Random(seed_int)
    chosen = rng.sample(MAJOR_ARCANA, 3)
    positions = ("过去 · 历史惯性", "现在 · 核心落点", "未来 · 下期指引")
    spread = []
    for pos, card in zip(positions, chosen):
        reversed_flag = rng.random() < 0.35
        spread.append(
            {
                "position": pos,
                "num": card["num"],
                "roman": card["roman"],
                "name": card["name"],
                "en": card["en"],
                "element": card["element"],
                "is_reversed": reversed_flag,
                "orientation": "逆位" if reversed_flag else "正位",
                "meaning": card["rev"] if reversed_flag else card["up"],
            }
        )
    return spread


class ZodiacAstroStrategy(BaseStrategy):
    id = "zodiac"
    name = "十二星座星象"
    category = "mystic"
    tagline = "太阳星座 + 天文月相潮汐 + 四象幸运尾数共鸣"
    description = "结合开奖当日太阳所在星座的四象属性（火土风水）与幸运尾数，叠加精确天文月相盈亏周期（满月利热、新月/残月利冷回补）对彩球加权。"

    def score(self, draws_asc, config, target_meta):
        target_date: date = target_meta.get("draw_date") or date.today()
        sun_sign = get_sun_zodiac(target_date)
        user_sign_id = target_meta.get("user_zodiac")
        active_sign = ZODIAC_MAP.get(user_sign_id, sun_sign) if user_sign_id else sun_sign
        lunar = get_lunar_phase(target_date)

        # Element compatibility between user's personal sign and day's sun sign
        compat_set = ELEMENT_COMPAT[active_sign["element"]]
        harmony = sun_sign["element"] in compat_set
        lucky_tails = set(active_sign["lucky_tails"])
        sun_tails = set(sun_sign["lucky_tails"])

        # Lunar wave: Full moon (illumination ~100%) leans toward recent warm/hot; New moon (~0%) leans toward overdue cold
        illum_ratio = lunar["illumination"] / 100.0  # 0.0 .. 1.0
        slice_d = draws_asc[-60:] if draws_asc else []
        f_gaps = _last_seen_gaps(slice_d, "front", config.front_range) if slice_d else {}
        b_gaps = _last_seen_gaps(slice_d, "back", config.back_range) if slice_d else {}
        f_cnt = Counter(n for d in slice_d for n in d["front"])
        b_cnt = Counter(n for d in slice_d for n in d["back"])

        # Star wealth rating (3 to 5 stars deterministically from date + sign)
        h_val = int(hashlib.md5(f"zodiac:{target_date.isoformat()}:{active_sign['id']}".encode()).hexdigest()[:6], 16)
        wealth_stars = 3 + ((h_val + (1 if harmony else 0)) % 3)

        def calc_zone(max_n: int, gaps_map: dict[int, int], cnt_map: Counter):
            scores, reasons = {}, {}
            max_c = max(cnt_map.values(), default=1) or 1
            for n in range(1, max_n + 1):
                tail = n % 10
                g = gaps_map.get(n, 5)
                hot_norm = cnt_map.get(n, 0) / max_c
                cold_norm = min(g / 18.0, 1.0)

                sc = 0.25
                tags = []
                if tail in lucky_tails:
                    sc += 0.36
                    tags.append(f"{active_sign['name']}幸运尾{tail}")
                elif tail in sun_tails:
                    sc += 0.20
                    tags.append(f"太阳{sun_sign['name']}尾{tail}")

                # Lunar phase modulation (full moon boosts hot, new moon boosts cold)
                lunar_sc = illum_ratio * hot_norm + (1.0 - illum_ratio) * cold_norm
                sc += 0.32 * lunar_sc

                # Element positional resonance (Fire->odd/edges, Earth->mid, Air->mod3, Water->even)
                el = active_sign["element"]
                if el == "火" and n % 2 == 1:
                    sc += 0.14
                    tags.append("火象阳动")
                elif el == "水" and n % 2 == 0:
                    sc += 0.14
                    tags.append("水象柔润")
                elif el == "土" and (max_n * 0.28 <= n <= max_n * 0.72):
                    sc += 0.14
                    tags.append("土象守中")
                elif el == "风" and n % 3 == (target_date.day % 3):
                    sc += 0.14
                    tags.append("风象灵动")

                scores[n] = sc
                reasons[n] = " · ".join(tags[:2]) if tags else f"{lunar['name']}潮汐共振"
            return _to_sorted_list(scores, reasons)

        return {
            "front": calc_zone(config.front_range, f_gaps, f_cnt),
            "back": calc_zone(config.back_range, b_gaps, b_cnt),
            "meta": {
                "target_date": target_date.isoformat(),
                "sun_sign": sun_sign,
                "active_sign": active_sign,
                "element_harmony": harmony,
                "lunar": lunar,
                "wealth_stars": wealth_stars,
                "lucky_color": active_sign["color"],
                "lucky_tails": list(active_sign["lucky_tails"]),
                "motto": active_sign["motto"],
            },
        }


class TarotArcanaStrategy(BaseStrategy):
    id = "tarot"
    name = "塔罗大阿卡纳"
    category = "mystic"
    tagline = "22张韦特大阿卡纳三牌阵（过去/现在/未来 · 正逆位落球）"
    description = "依据开奖期号与日期确定性抽取三张大阿卡纳牌阵：正位顺势加权、逆位反转博冷，结合三张牌面圣数（0~21）与对称补数推演号码。"

    def score(self, draws_asc, config, target_meta):
        target_date: date = target_meta.get("draw_date") or date.today()
        issue_str = str(target_meta.get("draw_number") or "next")
        custom_seed = target_meta.get("tarot_seed")
        seed_key = f"tarot:{config.code}:{issue_str}:{target_date.isoformat()}:{custom_seed or 'fixed'}"
        spread = draw_tarot_spread(seed_key)

        past_c, present_c, future_c = spread
        slice_d = draws_asc[-60:] if draws_asc else []
        f_gaps = _last_seen_gaps(slice_d, "front", config.front_range) if slice_d else {}
        b_gaps = _last_seen_gaps(slice_d, "back", config.back_range) if slice_d else {}
        f_cnt = Counter(n for d in slice_d for n in d["front"])
        b_cnt = Counter(n for d in slice_d for n in d["back"])

        def calc_zone(max_n: int, gaps_map: dict[int, int], cnt_map: Counter):
            scores, reasons = {}, {}
            max_c = max(cnt_map.values(), default=1) or 1
            # Map the 3 arcana numbers & their mirror complements into [1 .. max_n]
            card_anchors: dict[int, str] = {}
            for idx, c in enumerate(spread):
                v = c["num"]
                mapped = (v % max_n) + 1
                mirror = max_n - mapped + 1
                card_anchors[mapped] = f"{c['roman']}·{c['name']}({c['orientation']})"
                card_anchors.setdefault(mirror, f"{c['name']}镜像数")
                # Also resonant tail from card number
                if idx == 1:  # Present card strongest direct anchor
                    shift = ((v + 11) % max_n) + 1
                    card_anchors.setdefault(shift, f"现在牌{c['name']}共鸣")

            # Orientation polarity: Upright favors warm/momentum; Reversed favors cold/reversion
            up_bias = sum(-1 if c["is_reversed"] else 1 for c in spread) / 3.0  # [-1, +1]

            for n in range(1, max_n + 1):
                g = gaps_map.get(n, 5)
                hot_norm = cnt_map.get(n, 0) / max_c
                cold_norm = min(g / 18.0, 1.0)
                sc = 0.25
                tags = []

                if n in card_anchors:
                    sc += 0.45
                    tags.append(card_anchors[n])
                if (n % 10) in {c["num"] % 10 for c in spread}:
                    sc += 0.22
                    tags.append("牌数同尾")

                # Polarity modulation from upright vs reversed cards
                if up_bias >= 0:
                    sc += 0.28 * ((0.5 + 0.5 * up_bias) * hot_norm + (0.5 - 0.5 * up_bias) * cold_norm)
                else:
                    sc += 0.28 * ((0.5 - 0.5 * up_bias) * cold_norm + (0.5 + 0.5 * up_bias) * hot_norm)

                # Deterministic subtle spread dispersion
                sc += ((n * 13 + present_c["num"] * 7 + future_c["num"] * 3) % 17) * 0.005
                scores[n] = sc
                reasons[n] = " · ".join(tags[:2]) if tags else (
                    f"{'正位顺势' if up_bias >= 0 else '逆位博冷'}感应"
                )
            return _to_sorted_list(scores, reasons)

        return {
            "front": calc_zone(config.front_range, f_gaps, f_cnt),
            "back": calc_zone(config.back_range, b_gaps, b_cnt),
            "meta": {
                "target_date": target_date.isoformat(),
                "target_issue": issue_str,
                "spread": spread,
                "overall_energy": (
                    "正位主调 · 顺势追温热与强信号"
                    if sum(1 for c in spread if not c["is_reversed"]) >= 2
                    else "逆位偏多 · 宜反常规留意冷号回补"
                ),
            },
        }


# ─────────────────── Registry ───────────────────

PUBLIC_STRATEGIES: list[BaseStrategy] = [
    MarkovStrategy(),
    BayesianStrategy(),
    MaxEntropyStrategy(),
    Quant4LayerStrategy(),
    HotMomentumStrategy(),
    ColdReversionStrategy(),
    RamanujanStrategy(),
    FibonacciGoldenStrategy(),
    WuXingStrategy(),
    BaguaMeihuaStrategy(),
    ZodiacAstroStrategy(),
    TarotArcanaStrategy(),
    RandomMonkeyStrategy(),
]

STRATEGY_MAP: dict[str, BaseStrategy] = {s.id: s for s in PUBLIC_STRATEGIES}


def list_strategy_metadata(include_private: bool = False) -> list[dict[str, Any]]:
    items = [
        {
            "id": s.id,
            "name": s.name,
            "category": s.category,
            "tagline": s.tagline,
            "description": s.description,
        }
        for s in PUBLIC_STRATEGIES
    ]
    if include_private:
        from app.services.plugin_loader import list_private_plugins

        for p in list_private_plugins():
            items.append(
                {
                    "id": p.id,
                    "name": p.name,
                    "category": "personal",
                    "tagline": p.tagline,
                    "description": p.description,
                }
            )
    return items
