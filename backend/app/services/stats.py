"""High-speed single-number, N-tuple combo, partner co-occurrence, trend & prize-check analytics."""

import json
from collections import Counter, defaultdict
from itertools import combinations
from math import comb
from typing import Any

from sqlalchemy.orm import Session

from app.config import GameConfig, get_game_config
from app.models.draw import Draw
from app.services.prizes import calc_compound_prize


# Lightweight in-memory snapshot cache invalidated automatically when latest_draw_number changes
_draws_cache: dict[tuple[str, str, int], list[dict[str, Any]]] = {}


def _load_draws_desc(
    db: Session,
    lottery_type: str,
    periods: int | None = None,
) -> tuple[list[dict[str, Any]], int]:
    """Load draws in DESC order (index 0 = latest) with automatic latest-issue cache invalidation."""
    total_all = db.query(Draw).filter(Draw.lottery_type == lottery_type).count()
    if total_all == 0:
        return [], 0

    latest_no = (
        db.query(Draw.draw_number)
        .filter(Draw.lottery_type == lottery_type)
        .order_by(Draw.draw_number.desc())
        .limit(1)
        .scalar()
    )
    cache_key = (lottery_type, str(latest_no), total_all)
    cached_all = _draws_cache.get(cache_key)
    if cached_all is None:
        # Evict stale entries for this lottery_type
        for k in [k for k in _draws_cache if k[0] == lottery_type]:
            del _draws_cache[k]

        rows = (
            db.query(Draw)
            .filter(Draw.lottery_type == lottery_type)
            .order_by(Draw.draw_number.desc())
            .all()
        )
        cached_all = [
            {
                "draw_number": r.draw_number,
                "draw_date": r.draw_date.isoformat(),
                "front": tuple(json.loads(r.front_numbers_json)),
                "back": tuple(json.loads(r.back_numbers_json)),
                "front_set": frozenset(json.loads(r.front_numbers_json)),
                "back_set": frozenset(json.loads(r.back_numbers_json)),
                "sum_val": r.sum_val,
                "span_val": r.span_val,
                "odd_count": r.odd_count,
                "big_count": r.big_count,
                "ac_val": r.ac_val,
                "consecutive_count": r.consecutive_count,
                "repeat_count": r.repeat_count,
                "zone_ratio": r.zone_ratio,
                "ganzhi_day": r.ganzhi_day,
                "wuxing_day": r.wuxing_day,
                "first_prize_amount": r.first_prize_amount,
                "second_prize_amount": r.second_prize_amount,
            }
            for r in rows
        ]
        _draws_cache[cache_key] = cached_all

    if periods is None or periods <= 0 or periods >= len(cached_all):
        return cached_all, total_all
    return cached_all[:periods], total_all


def _assign_tiers(
    items: list[dict[str, Any]],
    zone: str,
    cfg: GameConfig,
) -> dict[int, str]:
    """Assign 5-tier front (hot/second_hot/warm/second_cold/cold) or 3-tier back labels."""
    ranked = sorted(items, key=lambda x: (-x["count"], x["current_miss"], x["number"]))
    tier_map: dict[int, str] = {}
    if zone == "front":
        c1 = cfg.front_hot_count
        c2 = c1 + cfg.front_second_hot_count
        c3 = c2 + cfg.front_warm_count
        c4 = c3 + cfg.front_second_cold_count
        for idx, it in enumerate(ranked):
            if idx < c1:
                tier = "hot"
            elif idx < c2:
                tier = "second_hot"
            elif idx < c3:
                tier = "warm"
            elif idx < c4:
                tier = "second_cold"
            else:
                tier = "cold"
            tier_map[it["number"]] = tier
    else:
        c1 = cfg.back_hot_count
        c2 = c1 + cfg.back_warm_count
        for idx, it in enumerate(ranked):
            if idx < c1:
                tier = "hot"
            elif idx < c2:
                tier = "warm"
            else:
                tier = "cold"
            tier_map[it["number"]] = tier
    return tier_map


def _compute_single_zone(
    draws_desc: list[dict[str, Any]],
    zone_key: str,
    max_num: int,
    cfg: GameConfig,
) -> list[dict[str, Any]]:
    total = len(draws_desc)
    positions: dict[int, list[int]] = {n: [] for n in range(1, max_num + 1)}
    for idx, d in enumerate(draws_desc):
        for n in d[zone_key]:
            positions[n].append(idx)

    items: list[dict[str, Any]] = []
    for n in range(1, max_num + 1):
        pos = positions[n]  # ascending indices from latest (0) to oldest (total-1)
        count = len(pos)
        pct = round(count / total * 100, 2) if total else 0.0

        if count == 0:
            current_miss = total
            max_miss = total
            avg_miss = float(total)
            last_draw_no = None
            last_draw_date = None
            current_streak = 0
            max_streak = 0
        else:
            current_miss = pos[0]
            last_draw_no = draws_desc[pos[0]]["draw_number"]
            last_draw_date = draws_desc[pos[0]]["draw_date"]

            # Gaps between consecutive appearances (including leading gap & trailing gap)
            gaps = [pos[0]]
            for i in range(len(pos) - 1):
                gaps.append(pos[i + 1] - pos[i] - 1)
            gaps.append(total - 1 - pos[-1])
            max_miss = max(gaps)
            avg_miss = round((total - count) / max(count, 1), 2)

            # Streaks (consecutive draws where ball appeared)
            current_streak = 0
            if pos[0] == 0:
                current_streak = 1
                for i in range(1, len(pos)):
                    if pos[i] == pos[i - 1] + 1:
                        current_streak += 1
                    else:
                        break

            max_streak = 1
            run = 1
            for i in range(1, len(pos)):
                if pos[i] == pos[i - 1] + 1:
                    run += 1
                    if run > max_streak:
                        max_streak = run
                else:
                    run = 1

        desire_index = round(current_miss / max(avg_miss, 0.5), 2) if total else 0.0

        items.append(
            {
                "number": n,
                "count": count,
                "pct": pct,
                "current_miss": current_miss,
                "max_miss": max_miss,
                "avg_miss": avg_miss,
                "desire_index": desire_index,
                "current_streak": current_streak,
                "max_streak": max_streak,
                "last_draw_number": last_draw_no,
                "last_draw_date": last_draw_date,
            }
        )

    tiers = _assign_tiers(items, zone_key, cfg)
    for it in items:
        it["tier"] = tiers[it["number"]]
    return items


def _compute_pattern_distributions(
    draws_desc: list[dict[str, Any]],
    cfg: GameConfig,
) -> dict[str, Any]:
    total = len(draws_desc)
    if total == 0:
        return {}

    fp = cfg.front_pick
    odd_even = Counter(f"{d['odd_count']}:{fp - d['odd_count']}" for d in draws_desc)
    big_small = Counter(f"{d['big_count']}:{fp - d['big_count']}" for d in draws_desc)
    zone_ratio = Counter(d["zone_ratio"] for d in draws_desc)
    ac_dist = Counter(d["ac_val"] for d in draws_desc)
    consec_dist = Counter(d["consecutive_count"] for d in draws_desc)
    repeat_dist = Counter(d["repeat_count"] for d in draws_desc)
    wuxing_stem = Counter(d["wuxing_day"][:1] for d in draws_desc if d["wuxing_day"])

    # Bucket sum_val into clean 15-wide ranges
    sum_buckets: Counter[str] = Counter()
    for d in draws_desc:
        s = d["sum_val"]
        lo = (s // 15) * 15
        hi = lo + 14
        sum_buckets[f"{lo}-{hi}"] += 1

    # Bucket span_val into 5-wide ranges
    span_buckets: Counter[str] = Counter()
    for d in draws_desc:
        sp = d["span_val"]
        lo = (sp // 5) * 5
        hi = lo + 4
        span_buckets[f"{lo}-{hi}"] += 1

    def _to_list(counter: Counter, sort_by_key: bool = False, top_n: int | None = None):
        entries = list(counter.items())
        if sort_by_key:
            entries.sort(key=lambda kv: int(str(kv[0]).split("-")[0]) if str(kv[0]).split("-")[0].isdigit() else str(kv[0]))
        else:
            entries.sort(key=lambda kv: (-kv[1], str(kv[0])))
        if top_n:
            entries = entries[:top_n]
        return [
            {"label": str(k), "count": v, "pct": round(v / total * 100, 1)}
            for k, v in entries
        ]

    sums = sorted(d["sum_val"] for d in draws_desc)
    p10 = sums[int(total * 0.1)]
    p90 = sums[min(total - 1, int(total * 0.9))]
    avg_sum = round(sum(sums) / total, 1)
    avg_span = round(sum(d["span_val"] for d in draws_desc) / total, 1)

    return {
        "summary": {
            "avg_sum": avg_sum,
            "sum_core_80": [p10, p90],
            "avg_span": avg_span,
        },
        "sum_buckets": _to_list(sum_buckets, sort_by_key=True),
        "span_buckets": _to_list(span_buckets, sort_by_key=True),
        "odd_even": _to_list(odd_even),
        "big_small": _to_list(big_small),
        "zone_ratio": _to_list(zone_ratio, top_n=10),
        "ac_val": _to_list(ac_dist, sort_by_key=True),
        "consecutive": _to_list(consec_dist, sort_by_key=True),
        "repeat": _to_list(repeat_dist, sort_by_key=True),
        "wuxing_stem": _to_list(wuxing_stem),
    }


def get_single_stats(
    db: Session,
    lottery_type: str,
    periods: int | None = 100,
) -> dict[str, Any]:
    cfg = get_game_config(lottery_type)
    draws, total_all = _load_draws_desc(db, lottery_type, periods)
    analyzed = len(draws)

    front_items = _compute_single_zone(draws, "front", cfg.front_range, cfg)
    back_items = _compute_single_zone(draws, "back", cfg.back_range, cfg)

    expected_front = round(analyzed * cfg.front_pick / cfg.front_range, 2) if analyzed else 0
    expected_back = round(analyzed * cfg.back_pick / cfg.back_range, 2) if analyzed else 0

    highlights = {
        "front_hottest": sorted(front_items, key=lambda x: (-x["count"], x["current_miss"]))[:5],
        "front_coldest": sorted(front_items, key=lambda x: (x["count"], -x["current_miss"]))[:5],
        "front_overdue": sorted(front_items, key=lambda x: (-x["current_miss"], -x["desire_index"]))[:5],
        "back_hottest": sorted(back_items, key=lambda x: (-x["count"], x["current_miss"]))[:3],
        "back_overdue": sorted(back_items, key=lambda x: (-x["current_miss"], -x["desire_index"]))[:3],
    }

    return {
        "lottery_type": lottery_type,
        "total_draws": total_all,
        "analyzed_periods": analyzed,
        "latest_draw_number": draws[0]["draw_number"] if draws else None,
        "latest_draw_date": draws[0]["draw_date"] if draws else None,
        "expected_front_count": expected_front,
        "expected_back_count": expected_back,
        "front": front_items,
        "back": back_items,
        "highlights": highlights,
        "patterns": _compute_pattern_distributions(draws, cfg),
    }


def get_combo_stats(
    db: Session,
    lottery_type: str,
    size: int = 2,
    zone: str = "front",
    periods: int | None = 100,
    sort_by: str = "count",
    sort_order: str = "desc",
    include_zero: bool = False,
    filter_numbers: list[int] | None = None,
    filter_back: list[int] | None = None,
    page: int = 1,
    page_size: int = 30,
) -> dict[str, Any]:
    """Compute N-tuple combination frequencies & omissions (size 2..6, zone front|back|cross)."""
    cfg = get_game_config(lottery_type)
    draws, total_all = _load_draws_desc(db, lottery_type, periods)
    analyzed = len(draws)
    filter_set = set(filter_numbers or [])
    filter_back_set = set(filter_back or [])

    if zone == "cross":
        size = 2
    elif zone == "back":
        if cfg.back_pick < 2:
            return {
                "lottery_type": lottery_type,
                "zone": zone,
                "size": size,
                "analyzed_periods": analyzed,
                "total_draws": total_all,
                "theoretical_space": 0,
                "total": 0,
                "page": 1,
                "page_size": page_size,
                "total_pages": 1,
                "items": [],
            }
        size = 2
    else:
        size = max(2, min(size, cfg.front_pick))

    # Count occurrences & track first-seen index (which equals current missing periods!)
    counts: dict[tuple[int, ...], int] = defaultdict(int)
    first_idx: dict[tuple[int, ...], int] = {}
    front_single_cnt: Counter[int] = Counter()

    if zone == "cross":
        for idx, d in enumerate(draws):
            for fn in d["front"]:
                front_single_cnt[fn] += 1
                for bn in d["back"]:
                    key = (fn, bn)
                    counts[key] += 1
                    if key not in first_idx:
                        first_idx[key] = idx
        theoretical_space = cfg.front_range * cfg.back_range
        if include_zero:
            for fn in range(1, cfg.front_range + 1):
                for bn in range(1, cfg.back_range + 1):
                    counts.setdefault((fn, bn), 0)
    elif zone == "back":
        for idx, d in enumerate(draws):
            for combo in combinations(d["back"], 2):
                counts[combo] += 1
                if combo not in first_idx:
                    first_idx[combo] = idx
        theoretical_space = comb(cfg.back_range, 2)
        if include_zero:
            for combo in combinations(range(1, cfg.back_range + 1), 2):
                counts.setdefault(combo, 0)
    else:
        for idx, d in enumerate(draws):
            if size == 2:
                for fn in d["front"]:
                    front_single_cnt[fn] += 1
            for combo in combinations(d["front"], size):
                counts[combo] += 1
                if combo not in first_idx:
                    first_idx[combo] = idx
        theoretical_space = comb(cfg.front_range, size)
        # Zero-fill supported safely for size=2 (<=595) and size=3 (<=6545)
        if include_zero and size <= 3:
            for combo in combinations(range(1, cfg.front_range + 1), size):
                counts.setdefault(combo, 0)

    # Build filtered items
    records: list[dict[str, Any]] = []
    for combo, cnt in counts.items():
        if zone == "cross":
            if filter_set and combo[0] not in filter_set:
                continue
            if filter_back_set and combo[1] not in filter_back_set:
                continue
        else:
            if filter_set and not filter_set.issubset(set(combo)):
                continue

        idx = first_idx.get(combo)
        current_miss = idx if idx is not None else analyzed
        last_draw_no = draws[idx]["draw_number"] if idx is not None else None
        last_draw_date = draws[idx]["draw_date"] if idx is not None else None

        cond_prob = None
        if zone == "cross":
            base_cnt = front_single_cnt.get(combo[0], 0)
            cond_prob = round(cnt / base_cnt * 100, 1) if base_cnt > 0 else 0.0
        elif zone == "front" and size == 2:
            denom = min(front_single_cnt.get(combo[0], 0), front_single_cnt.get(combo[1], 0))
            cond_prob = round(cnt / denom * 100, 1) if denom > 0 else 0.0

        records.append(
            {
                "numbers": list(combo),
                "count": cnt,
                "pct": round(cnt / analyzed * 100, 2) if analyzed else 0.0,
                "current_miss": current_miss,
                "last_draw_number": last_draw_no,
                "last_draw_date": last_draw_date,
                "cond_prob": cond_prob,
            }
        )

    reverse = sort_order == "desc"
    if sort_by == "miss":
        records.sort(key=lambda r: (r["current_miss"], -r["count"]), reverse=reverse)
    else:
        if reverse:
            records.sort(key=lambda r: (-r["count"], r["current_miss"], r["numbers"]))
        else:
            records.sort(key=lambda r: (r["count"], -r["current_miss"], r["numbers"]))

    total = len(records)
    total_pages = max(1, (total + page_size - 1) // page_size)
    page = max(1, min(page, total_pages))
    start = (page - 1) * page_size

    # Also attach front/back single tiers so UI can tint combo balls cleanly
    front_items = _compute_single_zone(draws, "front", cfg.front_range, cfg) if analyzed else []
    back_items = _compute_single_zone(draws, "back", cfg.back_range, cfg) if analyzed else []
    tier_map = {
        "front": {it["number"]: it["tier"] for it in front_items},
        "back": {it["number"]: it["tier"] for it in back_items},
    }

    return {
        "lottery_type": lottery_type,
        "zone": zone,
        "size": size,
        "analyzed_periods": analyzed,
        "total_draws": total_all,
        "theoretical_space": theoretical_space,
        "supports_zero_fill": zone != "front" or size <= 3,
        "total": total,
        "page": page,
        "page_size": page_size,
        "total_pages": total_pages,
        "tiers": tier_map,
        "items": records[start : start + page_size],
    }


def get_partner_analysis(
    db: Session,
    lottery_type: str,
    selected_front: list[int],
    periods: int | None = 100,
) -> dict[str, Any]:
    """Given 1..4 seed front balls, analyze their group history and rank remaining front & back partners."""
    cfg = get_game_config(lottery_type)
    draws, total_all = _load_draws_desc(db, lottery_type, periods)
    analyzed = len(draws)

    clean_seed = sorted({n for n in selected_front if 1 <= n <= cfg.front_range})[: cfg.front_pick - 1]
    seed_set = frozenset(clean_seed)

    # Find all draws in window where the ENTIRE seed_set appeared together
    matched_indices: list[int] = []
    if seed_set:
        for idx, d in enumerate(draws):
            if seed_set.issubset(d["front_set"]):
                matched_indices.append(idx)

    group_count = len(matched_indices)
    group_miss = matched_indices[0] if matched_indices else analyzed
    group_last_no = draws[matched_indices[0]]["draw_number"] if matched_indices else None
    group_last_date = draws[matched_indices[0]]["draw_date"] if matched_indices else None

    # Front partner co-occurrence with the ENTIRE seed_set
    front_partners: list[dict[str, Any]] = []
    back_partners: list[dict[str, Any]] = []

    if seed_set:
        f_cnt: dict[int, int] = defaultdict(int)
        f_first: dict[int, int] = {}
        b_cnt: dict[int, int] = defaultdict(int)
        b_first: dict[int, int] = {}

        for idx in matched_indices:
            d = draws[idx]
            for fn in d["front"]:
                if fn not in seed_set:
                    f_cnt[fn] += 1
                    if fn not in f_first:
                        f_first[fn] = idx
            for bn in d["back"]:
                b_cnt[bn] += 1
                if bn not in b_first:
                    b_first[bn] = idx

        for n in range(1, cfg.front_range + 1):
            if n in seed_set:
                continue
            cnt = f_cnt.get(n, 0)
            idx = f_first.get(n)
            front_partners.append(
                {
                    "number": n,
                    "co_count": cnt,
                    "cond_prob": round(cnt / group_count * 100, 1) if group_count > 0 else 0.0,
                    "current_miss": idx if idx is not None else analyzed,
                    "last_draw_number": draws[idx]["draw_number"] if idx is not None else None,
                    "last_draw_date": draws[idx]["draw_date"] if idx is not None else None,
                }
            )

        for bn in range(1, cfg.back_range + 1):
            cnt = b_cnt.get(bn, 0)
            idx = b_first.get(bn)
            back_partners.append(
                {
                    "number": bn,
                    "co_count": cnt,
                    "cond_prob": round(cnt / group_count * 100, 1) if group_count > 0 else 0.0,
                    "current_miss": idx if idx is not None else analyzed,
                    "last_draw_number": draws[idx]["draw_number"] if idx is not None else None,
                    "last_draw_date": draws[idx]["draw_date"] if idx is not None else None,
                }
            )

        front_partners.sort(key=lambda x: (-x["co_count"], x["current_miss"], x["number"]))
        back_partners.sort(key=lambda x: (-x["co_count"], x["current_miss"], x["number"]))

    # Recent draws containing the seed group (up to 10 for quick inspection)
    recent_matched_draws = [
        {
            "draw_number": draws[idx]["draw_number"],
            "draw_date": draws[idx]["draw_date"],
            "front_numbers": list(draws[idx]["front"]),
            "back_numbers": list(draws[idx]["back"]),
        }
        for idx in matched_indices[:10]
    ]

    return {
        "lottery_type": lottery_type,
        "analyzed_periods": analyzed,
        "total_draws": total_all,
        "selected_front": clean_seed,
        "group_stats": {
            "count": group_count,
            "pct": round(group_count / analyzed * 100, 2) if analyzed else 0.0,
            "current_miss": group_miss,
            "last_draw_number": group_last_no,
            "last_draw_date": group_last_date,
        },
        "front_partners": front_partners,
        "back_partners": back_partners,
        "recent_matched_draws": recent_matched_draws,
    }


def get_trend_matrix(
    db: Session,
    lottery_type: str,
    periods: int = 50,
) -> dict[str, Any]:
    """Build interactive lottery trend matrix (oldest -> newest) with per-cell omission counts."""
    cfg = get_game_config(lottery_type)
    periods = max(10, min(periods, 200))
    draws_desc, total_all = _load_draws_desc(db, lottery_type, periods)
    draws_asc = list(reversed(draws_desc))

    # Running omission counters for each ball across the selected window
    front_miss = {n: 0 for n in range(1, cfg.front_range + 1)}
    back_miss = {n: 0 for n in range(1, cfg.back_range + 1)}
    front_hits_total = {n: 0 for n in range(1, cfg.front_range + 1)}
    back_hits_total = {n: 0 for n in range(1, cfg.back_range + 1)}
    front_max_miss = {n: 0 for n in range(1, cfg.front_range + 1)}
    back_max_miss = {n: 0 for n in range(1, cfg.back_range + 1)}

    rows: list[dict[str, Any]] = []
    prev_front: frozenset[int] = frozenset()

    for d in draws_asc:
        f_set = d["front_set"]
        b_set = d["back_set"]

        # Identify consecutive balls in this draw
        consec_nums: set[int] = set()
        f_sorted = d["front"]
        for i in range(len(f_sorted) - 1):
            if f_sorted[i + 1] - f_sorted[i] == 1:
                consec_nums.add(f_sorted[i])
                consec_nums.add(f_sorted[i + 1])

        repeat_nums = f_set & prev_front

        f_cells: list[int] = []  # 0 = hit, >0 = omission value at this draw
        for n in range(1, cfg.front_range + 1):
            if n in f_set:
                front_miss[n] = 0
                front_hits_total[n] += 1
                f_cells.append(0)
            else:
                front_miss[n] += 1
                if front_miss[n] > front_max_miss[n]:
                    front_max_miss[n] = front_miss[n]
                f_cells.append(front_miss[n])

        b_cells: list[int] = []
        for n in range(1, cfg.back_range + 1):
            if n in b_set:
                back_miss[n] = 0
                back_hits_total[n] += 1
                b_cells.append(0)
            else:
                back_miss[n] += 1
                if back_miss[n] > back_max_miss[n]:
                    back_max_miss[n] = back_miss[n]
                b_cells.append(back_miss[n])

        rows.append(
            {
                "draw_number": d["draw_number"],
                "draw_date": d["draw_date"],
                "front_numbers": list(f_sorted),
                "back_numbers": list(d["back"]),
                "front_cells": f_cells,
                "back_cells": b_cells,
                "consecutive_numbers": sorted(consec_nums),
                "repeat_numbers": sorted(repeat_nums),
                "sum_val": d["sum_val"],
                "span_val": d["span_val"],
                "odd_even": f"{d['odd_count']}:{cfg.front_pick - d['odd_count']}",
            }
        )
        prev_front = f_set

    return {
        "lottery_type": lottery_type,
        "total_draws": total_all,
        "analyzed_periods": len(rows),
        "front_range": cfg.front_range,
        "back_range": cfg.back_range,
        "rows": rows,
        "summary": {
            "front_hits": [front_hits_total[n] for n in range(1, cfg.front_range + 1)],
            "front_max_miss": [front_max_miss[n] for n in range(1, cfg.front_range + 1)],
            "front_current_miss": [front_miss[n] for n in range(1, cfg.front_range + 1)],
            "back_hits": [back_hits_total[n] for n in range(1, cfg.back_range + 1)],
            "back_max_miss": [back_max_miss[n] for n in range(1, cfg.back_range + 1)],
            "back_current_miss": [back_miss[n] for n in range(1, cfg.back_range + 1)],
        },
    }


def check_history_prize(
    db: Session,
    lottery_type: str,
    front_numbers: list[int],
    back_numbers: list[int],
    is_append: bool = False,
) -> dict[str, Any]:
    """Scan ALL historical draws for collisions & exact prize history of a single/compound selection."""
    cfg = get_game_config(lottery_type)
    f_set = {n for n in front_numbers if 1 <= n <= cfg.front_range}
    b_set = {n for n in back_numbers if 1 <= n <= cfg.back_range}
    if len(f_set) < cfg.front_pick or len(b_set) < cfg.back_pick:
        raise ValueError(f"至少选择 {cfg.front_pick} 个前区号与 {cfg.back_pick} 个后区号")

    bets = comb(len(f_set), cfg.front_pick) * comb(len(b_set), cfg.back_pick)
    unit_price = cfg.append_price if (is_append and cfg.supports_append) else cfg.base_price
    cost_per_draw = bets * unit_price

    draws_desc, total_all = _load_draws_desc(db, lottery_type, None)

    wins: list[dict[str, Any]] = []
    tier_counts: Counter[str] = Counter()
    total_prize = 0
    best_win: dict[str, Any] | None = None

    for d in draws_desc:
        res = calc_compound_prize(
            f_set,
            b_set,
            d["front_set"],
            d["back_set"],
            lottery_type,
            is_append=is_append,
            actual_first_prize=d["first_prize_amount"],
            actual_second_prize=d["second_prize_amount"],
        )
        if res["total_amount"] <= 0:
            continue

        total_prize += res["total_amount"]
        for name, detail in res["breakdown"].items():
            tier_counts[name] += detail["count"]

        item = {
            "draw_number": d["draw_number"],
            "draw_date": d["draw_date"],
            "actual_front": list(d["front"]),
            "actual_back": list(d["back"]),
            "front_hits": res["front_hits"],
            "back_hits": res["back_hits"],
            "best_prize_name": res["best_prize_name"],
            "total_amount": res["total_amount"],
            "breakdown": res["breakdown"],
        }
        wins.append(item)

        if best_win is None or res["best_prize_amount"] > best_win["best_prize_amount"] or (
            res["best_prize_amount"] == best_win["best_prize_amount"]
            and res["total_amount"] > best_win["total_amount"]
        ):
            best_win = {
                "draw_number": d["draw_number"],
                "draw_date": d["draw_date"],
                "best_prize_name": res["best_prize_name"],
                "best_prize_amount": res["best_prize_amount"],
                "total_amount": res["total_amount"],
                "front_hits": res["front_hits"],
                "back_hits": res["back_hits"],
            }

    total_cost_if_all = cost_per_draw * total_all
    return {
        "lottery_type": lottery_type,
        "front_numbers": sorted(f_set),
        "back_numbers": sorted(b_set),
        "bets": bets,
        "cost_per_draw": cost_per_draw,
        "total_checked": total_all,
        "win_draws_count": len(wins),
        "win_rate": round(len(wins) / total_all * 100, 2) if total_all else 0.0,
        "total_prize": total_prize,
        "total_cost_if_all": total_cost_if_all,
        "roi": round((total_prize - total_cost_if_all) / total_cost_if_all * 100, 2)
        if total_cost_if_all > 0
        else 0.0,
        "tier_counts": dict(tier_counts),
        "best_win": best_win,
        "wins": wins[:120],  # cap response size cleanly while preserving full aggregate stats
    }
