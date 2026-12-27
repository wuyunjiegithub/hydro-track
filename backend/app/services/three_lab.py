"""Three.js 3D Data Observatory dataset aggregator:
1. 3D Multi-Horizon Cold/Hot Terrain (近10 / 近30 / 近100 / 全部历史)
2. 3D Co-Occurrence Gravity Galaxy (Hot affinity + extreme-cold inverse dual perspectives)
3. 3D Pattern Phase Space Cube (Sum × Span × AC Value + P10~P90 Core Box + Live AI Prediction Beacon)
"""

import math
from collections import Counter
from itertools import combinations
from typing import Any

from sqlalchemy.orm import Session

from app.config import get_game_config
from app.services.backtest_engine import predict_next_draw
from app.services.features import compute_ac_value, compute_zone_ratio
from app.services.stats import _assign_tiers, _load_draws_desc


def _percentile(sorted_vals: list[int], q: float) -> int:
    if not sorted_vals:
        return 0
    idx = int(round((len(sorted_vals) - 1) * q))
    return sorted_vals[max(0, min(len(sorted_vals) - 1, idx))]


def _compute_galaxy_layout(
    n_balls: int,
    pair_counts: dict[tuple[int, int], int],
) -> dict[int, tuple[float, float, float]]:
    """Deterministic Fibonacci-sphere + gentle co-occurrence spring relaxation in 3D space."""
    radius = 7.2
    golden_angle = math.pi * (3.0 - math.sqrt(5.0))
    pos: dict[int, list[float]] = {}

    for idx in range(n_balls):
        num = idx + 1
        y = 1.0 - (idx / max(n_balls - 1, 1)) * 2.0
        r_slice = math.sqrt(max(0.0, 1.0 - y * y))
        theta = golden_angle * idx
        pos[num] = [
            math.cos(theta) * r_slice * radius,
            y * radius * 0.88,
            math.sin(theta) * r_slice * radius,
        ]

    max_c = max(pair_counts.values(), default=1) or 1
    avg_c = (sum(pair_counts.values()) / max(len(pair_counts), 1)) if pair_counts else 1.0

    # Light force relaxation: strongly co-occurring pairs gently pull closer, non-overlapping floor preserved
    for step in range(28):
        damp = 0.045 * (1.0 - step / 34.0)
        disp: dict[int, list[float]] = {n: [0.0, 0.0, 0.0] for n in range(1, n_balls + 1)}

        for a in range(1, n_balls + 1):
            pa = pos[a]
            for b in range(a + 1, n_balls + 1):
                pb = pos[b]
                dx = pb[0] - pa[0]
                dy = pb[1] - pa[1]
                dz = pb[2] - pa[2]
                dist_sq = dx * dx + dy * dy + dz * dz + 0.08
                dist = math.sqrt(dist_sq)
                ux, uy, uz = dx / dist, dy / dist, dz / dist

                # Repulsion prevents any clustering overlap (keep >= 2.2 units apart)
                repulse = 3.8 / dist_sq
                # Attraction proportional to above-average co-occurrence
                c = pair_counts.get((a, b), 0)
                norm_aff = max(0.0, (c - avg_c * 0.9) / max(max_c - avg_c * 0.9, 1.0))
                attract = norm_aff * norm_aff * dist * 0.22

                net = attract - repulse
                fx, fy, fz = ux * net, uy * net, uz * net
                disp[a][0] += fx
                disp[a][1] += fy
                disp[a][2] += fz
                disp[b][0] -= fx
                disp[b][1] -= fy
                disp[b][2] -= fz

        # Soft spherical shell confinement so the constellation stays balanced in frame
        for n in range(1, n_balls + 1):
            p = pos[n]
            d = disp[n]
            p[0] += max(-0.9, min(0.9, d[0] * damp))
            p[1] += max(-0.9, min(0.9, d[1] * damp))
            p[2] += max(-0.9, min(0.9, d[2] * damp))

            mag = math.sqrt(p[0] * p[0] + p[1] * p[1] + p[2] * p[2]) or 1.0
            target_r = max(3.6, min(9.2, mag))
            if mag != target_r:
                scale = (mag * 0.7 + target_r * 0.3) / mag
                p[0] *= scale
                p[1] *= scale
                p[2] *= scale

    return {
        n: (round(pos[n][0], 3), round(pos[n][1], 3), round(pos[n][2], 3))
        for n in range(1, n_balls + 1)
    }


def get_3d_lab_dataset(
    db: Session,
    lottery_type: str = "ssq",
    periods: int | None = 100,
) -> dict[str, Any]:
    """Assemble unified 3D visualization data for all 3 Three.js Observatory scenes."""
    cfg = get_game_config(lottery_type)
    all_desc, total_all = _load_draws_desc(db, lottery_type, None)
    if total_all == 0:
        raise ValueError("本地数据库暂无历史数据")

    eff_periods = total_all if (periods is None or periods <= 0 or periods >= total_all) else periods
    window_desc = all_desc[:eff_periods]

    # ── Global current omission (from full history) ──
    front_cur_miss: dict[int, int] = {}
    back_cur_miss: dict[int, int] = {}
    for idx, d in enumerate(all_desc):
        if len(front_cur_miss) < cfg.front_range:
            for n in d["front"]:
                if n not in front_cur_miss:
                    front_cur_miss[n] = idx
        if len(back_cur_miss) < cfg.back_range:
            for n in d["back"]:
                if n not in back_cur_miss:
                    back_cur_miss[n] = idx
        if len(front_cur_miss) == cfg.front_range and len(back_cur_miss) == cfg.back_range:
            break
    for n in range(1, cfg.front_range + 1):
        front_cur_miss.setdefault(n, total_all)
    for n in range(1, cfg.back_range + 1):
        back_cur_miss.setdefault(n, total_all)

    # ══════════════════ 1. 3D MULTI-HORIZON COLD/HOT TERRAIN ══════════════════
    slice_specs = [
        ("10", "近10期", min(10, total_all)),
        ("30", "近30期", min(30, total_all)),
        ("100", "近100期", min(100, total_all)),
        ("all", f"全部({total_all}期)", total_all),
    ]

    def _build_terrain_zone(zone: str, max_n: int, pick_k: int, cur_miss_map: dict[int, int]):
        theo_rate = pick_k / max_n
        slices_out = []
        per_num_rates: dict[int, list[float]] = {n: [] for n in range(1, max_n + 1)}

        for s_key, s_label, s_len in slice_specs:
            sub = all_desc[:s_len]
            cnt = Counter(n for d in sub for n in d[zone])
            bars = []
            for n in range(1, max_n + 1):
                c = cnt.get(n, 0)
                rate = c / s_len if s_len > 0 else 0.0
                heat_ratio = rate / theo_rate if theo_rate > 0 else 1.0
                avg_m = (s_len - c) / max(c, 1)
                cm = cur_miss_map[n]
                desire = cm / max(avg_m, 0.5)
                per_num_rates[n].append(heat_ratio)
                bars.append(
                    {
                        "number": n,
                        "count": c,
                        "rate_pct": round(rate * 100, 1),
                        "heat_ratio": round(heat_ratio, 2),
                        "current_miss": cm,
                        "desire_index": round(desire, 2),
                    }
                )
            slices_out.append({"key": s_key, "label": s_label, "periods": s_len, "bars": bars})

        # Diagnostic trend tag per number across horizons
        profiles = {}
        for n in range(1, max_n + 1):
            r10, r30, r100, rall = per_num_rates[n]
            cm = cur_miss_map[n]
            if r10 >= 1.45 and r30 >= 1.2:
                tag = "持续炽热脊线"
            elif r10 >= 1.45 and r100 <= 0.95:
                tag = "近期骤然回暖"
            elif cm >= round(max_n / pick_k * 2.2):
                tag = "超期深冷断崖"
            elif r30 <= 0.65:
                tag = "阶段偏冷蓄势"
            else:
                tag = "温态均衡波动"
            profiles[n] = {
                "number": n,
                "current_miss": cm,
                "trend_tag": tag,
                "heat_10": round(r10, 2),
                "heat_30": round(r30, 2),
                "heat_100": round(r100, 2),
                "heat_all": round(rall, 2),
            }

        return {
            "range": max_n,
            "theoretical_rate_pct": round(theo_rate * 100, 1),
            "slices": slices_out,
            "profiles": profiles,
        }

    terrain = {
        "front": _build_terrain_zone("front", cfg.front_range, cfg.front_pick, front_cur_miss),
        "back": _build_terrain_zone("back", cfg.back_range, cfg.back_pick, back_cur_miss),
    }

    # ══════════════════ 2. 3D CO-OCCURRENCE GRAVITY GALAXY ══════════════════
    win_front_cnt = Counter(n for d in window_desc for n in d["front"])
    pair_cnt: dict[tuple[int, int], int] = {}
    pair_last_idx: dict[tuple[int, int], int] = {}
    for a in range(1, cfg.front_range + 1):
        for b in range(a + 1, cfg.front_range + 1):
            pair_cnt[(a, b)] = 0

    for idx, d in enumerate(window_desc):
        f_sorted = sorted(d["front"])
        for a, b in combinations(f_sorted, 2):
            pair_cnt[(a, b)] += 1
            if (a, b) not in pair_last_idx:
                pair_last_idx[(a, b)] = idx

    # Assign 5-tier hot/cold badges for nodes
    node_stats_tmp = [
        {"number": n, "count": win_front_cnt.get(n, 0), "current_miss": front_cur_miss[n]}
        for n in range(1, cfg.front_range + 1)
    ]
    tier_map = _assign_tiers(node_stats_tmp, "front", cfg)
    coords = _compute_galaxy_layout(cfg.front_range, pair_cnt)

    # Top hot & cold partners per node
    adj_all: dict[int, list[dict[str, Any]]] = {n: [] for n in range(1, cfg.front_range + 1)}
    all_edge_records: list[dict[str, Any]] = []
    for (a, b), c in pair_cnt.items():
        miss = pair_last_idx.get((a, b), eff_periods)
        pct = round(c / eff_periods * 100, 2) if eff_periods else 0.0
        rec = {"a": a, "b": b, "count": c, "pct": pct, "miss": miss}
        all_edge_records.append(rec)
        adj_all[a].append({"number": b, "count": c, "miss": miss, "pct": pct})
        adj_all[b].append({"number": a, "count": c, "miss": miss, "pct": pct})

    hot_sorted = sorted(all_edge_records, key=lambda e: (-e["count"], e["miss"], e["a"], e["b"]))
    cold_sorted = sorted(all_edge_records, key=lambda e: (e["count"], -e["miss"], e["a"], e["b"]))

    max_pair_c = hot_sorted[0]["count"] if hot_sorted else 1
    min_pair_c = cold_sorted[0]["count"] if cold_sorted else 0
    max_cold_miss = max((e["miss"] for e in cold_sorted[:110]), default=1) or 1

    hot_edges = [
        {
            **e,
            "strength": round(e["count"] / max(max_pair_c, 1), 3),
        }
        for e in hot_sorted[:120]
        if e["count"] > 0
    ]
    cold_edges = [
        {
            **e,
            "strength": round(
                (1.0 - (e["count"] - min_pair_c) / max(max_pair_c - min_pair_c, 1)) * 0.55
                + (e["miss"] / max_cold_miss) * 0.45,
                3,
            ),
        }
        for e in cold_sorted[:110]
    ]

    galaxy_nodes = []
    for n in range(1, cfg.front_range + 1):
        c = win_front_cnt.get(n, 0)
        cm = front_cur_miss[n]
        avg_m = (eff_periods - c) / max(c, 1)
        x, y, z = coords[n]
        partners = adj_all[n]
        top_hot = sorted(partners, key=lambda p: (-p["count"], p["miss"]))[:5]
        top_cold = sorted(partners, key=lambda p: (p["count"], -p["miss"]))[:5]
        galaxy_nodes.append(
            {
                "number": n,
                "x": x,
                "y": y,
                "z": z,
                "count": c,
                "pct": round(c / eff_periods * 100, 1) if eff_periods else 0.0,
                "current_miss": cm,
                "desire_index": round(cm / max(avg_m, 0.5), 2),
                "tier": tier_map.get(n, "warm"),
                "top_hot_partners": top_hot,
                "top_cold_partners": top_cold,
            }
        )

    galaxy = {
        "analyzed_periods": eff_periods,
        "max_pair_count": max_pair_c,
        "min_pair_count": min_pair_c,
        "nodes": galaxy_nodes,
        "hot_edges": hot_edges,
        "cold_edges": cold_edges,
    }

    # ══════════════════ 3. 3D PATTERN PHASE SPACE CUBE ══════════════════
    cube_window = window_desc[: min(eff_periods, 360)]
    cube_asc = list(reversed(cube_window))  # oldest -> newest so trail ends on latest draw

    sums_s = sorted(d["sum_val"] for d in cube_asc)
    spans_s = sorted(d["span_val"] for d in cube_asc)
    acs_s = sorted(d["ac_val"] for d in cube_asc)

    sum_p10, sum_p90 = _percentile(sums_s, 0.10), _percentile(sums_s, 0.90)
    span_p10, span_p90 = _percentile(spans_s, 0.10), _percentile(spans_s, 0.90)
    ac_p10, ac_p90 = _percentile(acs_s, 0.10), _percentile(acs_s, 0.90)

    def _in_core(sv: int, sp: int, ac: int) -> bool:
        return (sum_p10 <= sv <= sum_p90) and (span_p10 <= sp <= span_p90) and (ac_p10 <= ac <= ac_p90)

    cube_points = []
    in_core_cnt = 0
    for d in cube_asc:
        inc = _in_core(d["sum_val"], d["span_val"], d["ac_val"])
        if inc:
            in_core_cnt += 1
        cube_points.append(
            {
                "draw_number": d["draw_number"],
                "draw_date": d["draw_date"],
                "front": list(d["front"]),
                "back": list(d["back"]),
                "sum_val": d["sum_val"],
                "span_val": d["span_val"],
                "ac_val": d["ac_val"],
                "odd_count": d["odd_count"],
                "odd_even": f"{d['odd_count']}:{cfg.front_pick - d['odd_count']}",
                "zone_ratio": d["zone_ratio"],
                "in_core": inc,
            }
        )

    # Live next-draw fusion beacon projected directly into 3D phase space
    pred = predict_next_draw(
        db,
        lottery_type=lottery_type,
        strategy_ids=["markov", "quant4", "wuxing", "bagua"],
        budget=2,
        play_mode="single",
    )
    pred_front = sorted(x["number"] for x in pred["front_scores"][: cfg.front_pick])
    pred_back = sorted(x["number"] for x in pred["back_scores"][: cfg.back_pick])
    p_sum = sum(pred_front)
    p_span = pred_front[-1] - pred_front[0]
    p_ac = compute_ac_value(pred_front)
    p_odd = sum(1 for n in pred_front if n % 2 == 1)
    prediction_beacon = {
        "target_issue": pred["target_issue"],
        "target_draw_date": pred["target_draw_date"],
        "front": pred_front,
        "back": pred_back,
        "sum_val": p_sum,
        "span_val": p_span,
        "ac_val": p_ac,
        "odd_count": p_odd,
        "odd_even": f"{p_odd}:{cfg.front_pick - p_odd}",
        "zone_ratio": compute_zone_ratio(pred_front, cfg),
        "in_core": _in_core(p_sum, p_span, p_ac),
    }

    phase_cube = {
        "analyzed_periods": len(cube_points),
        "axes": {
            "sum": {
                "min": min(sums_s[0], p_sum) if sums_s else 20,
                "max": max(sums_s[-1], p_sum) if sums_s else 180,
                "avg": round(sum(sums_s) / len(sums_s), 1) if sums_s else 0.0,
                "p10": sum_p10,
                "p90": sum_p90,
            },
            "span": {
                "min": min(spans_s[0], p_span) if spans_s else 5,
                "max": max(spans_s[-1], p_span) if spans_s else 34,
                "avg": round(sum(spans_s) / len(spans_s), 1) if spans_s else 0.0,
                "p10": span_p10,
                "p90": span_p90,
            },
            "ac": {
                "min": min(acs_s[0], p_ac) if acs_s else 0,
                "max": max(acs_s[-1], p_ac) if acs_s else 10,
                "avg": round(sum(acs_s) / len(acs_s), 1) if acs_s else 0.0,
                "p10": ac_p10,
                "p90": ac_p90,
            },
        },
        "core_coverage_pct": round(in_core_cnt / len(cube_points) * 100, 1) if cube_points else 0.0,
        "latest_beacon": cube_points[-1] if cube_points else None,
        "prediction_beacon": prediction_beacon,
        "points": cube_points,
    }

    return {
        "lottery_type": lottery_type,
        "total_draws": total_all,
        "analyzed_periods": eff_periods,
        "latest_draw_number": all_desc[0]["draw_number"],
        "latest_draw_date": all_desc[0]["draw_date"],
        "front_range": cfg.front_range,
        "front_pick": cfg.front_pick,
        "back_range": cfg.back_range,
        "back_pick": cfg.back_pick,
        "terrain": terrain,
        "galaxy": galaxy,
        "phase_cube": phase_cube,
    }
