"""Precomputed draw pattern features and lightweight Chinese GanZhi / WuXing calendar."""

from datetime import date
from itertools import combinations

from app.config import GameConfig

HEAVENLY_STEMS = ("甲", "乙", "丙", "丁", "戊", "己", "庚", "辛", "壬", "癸")
EARTHLY_BRANCHES = ("子", "丑", "寅", "卯", "辰", "巳", "午", "未", "申", "酉", "戌", "亥")

STEM_WUXING = ("木", "木", "火", "火", "土", "土", "金", "金", "水", "水")
BRANCH_WUXING = ("水", "土", "木", "木", "土", "火", "火", "土", "金", "金", "土", "水")

# Exact anchor: 1900-01-01 = 甲戌 (60-cycle index 10); verified against 1949-10-01=甲子(0), 2000-01-01=戊午(54)
_GANZHI_ANCHOR_DATE = date(1900, 1, 1)
_GANZHI_ANCHOR_INDEX = 10


def compute_ganzhi_day(d: date) -> tuple[str, str]:
    """Return (ganzhi_day, wuxing_day) for a Gregorian date, e.g. ('戊午', '土火')."""
    idx = (_GANZHI_ANCHOR_INDEX + (d - _GANZHI_ANCHOR_DATE).days) % 60
    stem_i = idx % 10
    branch_i = idx % 12
    ganzhi = f"{HEAVENLY_STEMS[stem_i]}{EARTHLY_BRANCHES[branch_i]}"
    wuxing = f"{STEM_WUXING[stem_i]}{BRANCH_WUXING[branch_i]}"
    return ganzhi, wuxing


def compute_ac_value(sorted_nums: list[int]) -> int:
    """Compute Arithmetic Complexity (AC value) of sorted front balls."""
    k = len(sorted_nums)
    if k < 2:
        return 0
    diffs = {abs(b - a) for a, b in combinations(sorted_nums, 2)}
    return len(diffs) - (k - 1)


def compute_zone_ratio(sorted_nums: list[int], config: GameConfig) -> str:
    counts = []
    for lo, hi in config.zone_bounds:
        counts.append(sum(1 for n in sorted_nums if lo <= n <= hi))
    return ":".join(str(c) for c in counts)


def compute_draw_features(
    front_nums: list[int],
    draw_date: date,
    config: GameConfig,
    prev_front: list[int] | None = None,
) -> dict:
    """Compute all analytical and calendar features for a draw."""
    sf = sorted(front_nums)
    sum_val = sum(sf)
    span_val = sf[-1] - sf[0] if sf else 0
    odd_count = sum(1 for n in sf if n % 2 == 1)
    big_count = sum(1 for n in sf if n >= config.front_big_threshold)
    ac_val = compute_ac_value(sf)
    consecutive_count = sum(1 for i in range(len(sf) - 1) if sf[i + 1] - sf[i] == 1)
    repeat_count = len(set(sf) & set(prev_front)) if prev_front else 0
    zone_ratio = compute_zone_ratio(sf, config)
    ganzhi_day, wuxing_day = compute_ganzhi_day(draw_date)

    return {
        "sum_val": sum_val,
        "span_val": span_val,
        "odd_count": odd_count,
        "big_count": big_count,
        "ac_val": ac_val,
        "consecutive_count": consecutive_count,
        "repeat_count": repeat_count,
        "zone_ratio": zone_ratio,
        "ganzhi_day": ganzhi_day,
        "wuxing_day": wuxing_day,
    }
