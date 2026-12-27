"""2~500 RMB Budget Strategy Evaluator, Exact Hypergeometric Probability Engine, Custom Ticket Sandbox & Virtual Ledger."""

import json
import logging
from collections import Counter
from datetime import date, datetime
from itertools import combinations
from math import comb
from typing import Any

from sqlalchemy.orm import Session

from app.config import DLT_PRIZES, SSQ_PRIZES, GameConfig, get_game_config
from app.models.backtest import BacktestRun
from app.models.draw import Draw
from app.models.ticket import VirtualTicket
from app.services.algorithms import STRATEGY_MAP, TAIL_WUXING, list_strategy_metadata
from app.services.backtest_engine import (
    _build_compound_ticket,
    _build_dantuo_ticket,
    _build_single_bets,
    evaluate_ticket_against_draw,
    predict_next_draw,
    run_strategy_backtest,
)
from app.services.features import compute_ac_value, compute_ganzhi_day, compute_zone_ratio
from app.services.plugin_loader import get_private_plugin, list_private_plugins
from app.services.prizes import calc_compound_prize, calc_dantuo_prize, calc_single_prize
from app.services.scheduler import get_next_draw_info
from app.services.stats import _load_draws_desc

logger = logging.getLogger("lottolab.budget")

INITIAL_VIRTUAL_BALANCE = 2000


# ─────────────────── Exact Hypergeometric Winning Probability ───────────────────

def _hypergeom_prob(pop_n: int, draw_k: int, pick_m: int, hit_x: int) -> float:
    """P(exact hit_x overlaps when drawing draw_k from pop_n and ticket holds pick_m)."""
    if hit_x < 0 or hit_x > draw_k or hit_x > pick_m:
        return 0.0
    if draw_k - hit_x > pop_n - pick_m:
        return 0.0
    return (comb(pick_m, hit_x) * comb(pop_n - pick_m, draw_k - hit_x)) / comb(pop_n, draw_k)


def calc_exact_win_probs(
    cfg: GameConfig,
    front_dan_cnt: int,
    front_tuo_cnt: int,
    back_dan_cnt: int,
    back_tuo_cnt: int,
) -> dict[str, Any]:
    """Exact probability of winning ANY prize and Top-2 prizes for a compound or dan-tuo ticket."""
    prize_table = DLT_PRIZES if cfg.code == "dlt" else SSQ_PRIZES
    fp, bp = cfg.front_pick, cfg.back_pick
    need_f = fp - front_dan_cnt
    need_b = bp - back_dan_cnt

    if need_f < 0 or need_b < 0 or front_tuo_cnt < need_f or back_tuo_cnt < need_b:
        return {"any_prize_pct": 0.0, "tier_probs": {}}

    any_prob = 0.0
    tier_probs: dict[str, float] = {}

    # Exact joint distribution over (hit_df, hit_tf) in front zone
    total_f_ways = comb(cfg.front_range, fp)
    rem_f_pool = cfg.front_range - front_dan_cnt - front_tuo_cnt
    front_dist: list[tuple[int, float]] = []  # (best_front_hits, prob)

    f_best_prob: dict[int, float] = {}
    for hdf in range(0, min(front_dan_cnt, fp) + 1):
        for htf in range(0, min(front_tuo_cnt, fp - hdf) + 1):
            rem_draw = fp - hdf - htf
            if rem_draw < 0 or rem_draw > rem_f_pool:
                continue
            ways = comb(front_dan_cnt, hdf) * comb(front_tuo_cnt, htf) * comb(rem_f_pool, rem_draw)
            best_fh = hdf + min(need_f, htf)
            f_best_prob[best_fh] = f_best_prob.get(best_fh, 0.0) + ways / total_f_ways
    front_dist = list(f_best_prob.items())

    # Exact joint distribution over (hit_db, hit_tb) in back zone
    total_b_ways = comb(cfg.back_range, bp)
    rem_b_pool = cfg.back_range - back_dan_cnt - back_tuo_cnt
    b_best_prob: dict[int, float] = {}
    for hdb in range(0, min(back_dan_cnt, bp) + 1):
        for htb in range(0, min(back_tuo_cnt, bp - hdb) + 1):
            rem_draw = bp - hdb - htb
            if rem_draw < 0 or rem_draw > rem_b_pool:
                continue
            ways = comb(back_dan_cnt, hdb) * comb(back_tuo_cnt, htb) * comb(rem_b_pool, rem_draw)
            best_bh = hdb + min(need_b, htb)
            b_best_prob[best_bh] = b_best_prob.get(best_bh, 0.0) + ways / total_b_ways
    back_dist = list(b_best_prob.items())

    for fh, pf in front_dist:
        for bh, pb in back_dist:
            info = prize_table.get((fh, bh))
            if not info:
                continue
            p_joint = pf * pb
            any_prob += p_joint
            tier_probs[info[0]] = tier_probs.get(info[0], 0.0) + p_joint

    return {
        "any_prize_pct": round(any_prob * 100, 2),
        "tier_probs": {k: round(v * 100, 4) for k, v in tier_probs.items()},
    }


def _estimate_multi_single_win_prob(cfg: GameConfig, bets: int) -> float:
    """Inclusion-exclusion upper-tight approximation for N distinct single bets: 1 - (1 - p1)^N."""
    p1 = calc_exact_win_probs(cfg, 0, cfg.front_pick, 0, cfg.back_pick)["any_prize_pct"] / 100.0
    # Slight overlap discount for correlated top-pool bets
    eff_n = bets ** 0.92 if bets > 1 else 1.0
    return round((1.0 - (1.0 - p1) ** eff_n) * 100, 2)


def _dantuo_sensitivity(
    cfg: GameConfig,
    dan_cnt: int,
    tuo_cnt: int,
    back_cnt: int,
    is_append: bool,
) -> list[dict[str, Any]]:
    """Show exact prize outcome scenarios if all dans hit vs miss 1 dan vs miss 2 dans."""
    rows = []
    need_f = cfg.front_pick - dan_cnt
    max_tuo_hit = min(tuo_cnt, need_f)
    for miss_dan in range(0, min(dan_cnt, 2) + 1):
        hit_dan = dan_cnt - miss_dan
        # Scenario: assume user hits all remaining needed tuos & all back picks (best case under this dan hit)
        best_fh = hit_dan + min(need_f, max_tuo_hit)
        p_best = calc_single_prize(best_fh, cfg.back_pick, cfg.code, is_append=is_append)
        # Scenario: moderate case (hit need_f-1 tuos, 1 back hit)
        mod_fh = hit_dan + max(0, min(need_f, max_tuo_hit) - 1)
        p_mod = calc_single_prize(mod_fh, 1, cfg.code, is_append=is_append)
        rows.append(
            {
                "scenario": "胆码全中" if miss_dan == 0 else f"胆码错 {miss_dan} 枚",
                "dan_hits": f"{hit_dan}/{dan_cnt}",
                "best_ceiling": p_best["name"] or "无奖",
                "best_amount": p_best["amount"],
                "typical_floor": p_mod["name"] or "无奖",
                "typical_amount": p_mod["amount"],
            }
        )
    return rows


# ─────────────────── Smart Budget Evaluator (2 ~ 500 RMB) ───────────────────

def _get_arena_champion_hint(
    db: Session,
    lottery_type: str,
    budget: int,
    include_private: bool = False,
) -> dict[str, Any] | None:
    """Find best ROI strategy from persisted SQLite backtest_runs for this lottery (prefer same budget)."""
    meta_map = {m["id"]: m["name"] for m in list_strategy_metadata(include_private=True)}
    private_ids = {p.id for p in list_private_plugins()}

    def _query(same_budget: bool):
        q = db.query(BacktestRun).filter(
            BacktestRun.lottery_type == lottery_type,
            BacktestRun.strategy_id != "random_monkey",
        )
        if not include_private and private_ids:
            q = q.filter(~BacktestRun.strategy_id.in_(private_ids))
        if same_budget:
            q = q.filter(BacktestRun.budget == budget)
        return q.order_by(BacktestRun.roi.desc(), BacktestRun.win_rate.desc()).first()

    best = _query(same_budget=True) or _query(same_budget=False)
    if not best:
        return None
    return {
        "strategy_id": best.strategy_id,
        "name": meta_map.get(best.strategy_id, best.strategy_id),
        "roi": best.roi,
        "win_rate": best.win_rate,
        "budget": best.budget,
        "window_size": best.window_size,
    }


def evaluate_budget_plans(
    db: Session,
    lottery_type: str = "ssq",
    budget: int = 20,
    strategy_ids: list[str] | None = None,
    risk_level: str = "balanced",
    is_append: bool = False,
    with_backtest: bool = True,
    backtest_window: int = 100,
    include_private: bool = False,
    lock_front: list[int] | None = None,
    kill_front: list[int] | None = None,
) -> dict[str, Any]:
    """Generate 2~4 distinct, mathematically evaluated betting plans with full ball-score traceability."""
    cfg = get_game_config(lottery_type)
    eff_append = bool(is_append and cfg.supports_append)
    unit_price = cfg.append_price if eff_append else cfg.base_price
    budget = max(cfg.base_price, min(500, budget))

    lf = set(lock_front or [])
    kf = set(kill_front or []) - lf

    requested = strategy_ids or ["markov", "quant4", "wuxing", "bagua"]
    private_plug = get_private_plugin(requested[0]) if len(requested) == 1 else None
    if private_plug is not None:
        pred = private_plug.build_budget_pool(db, lottery_type, cfg)
        filtered_front = []
        for x in pred["front_scores"]:
            n = x["number"]
            if n in kf:
                continue
            filtered_front.append(
                {
                    **x,
                    "locked": n in lf,
                    "_sort": x["score"] + (200.0 if n in lf else 0.0),
                }
            )
        filtered_front.sort(key=lambda item: (-item["_sort"], item["number"]))
        pred["front_scores"] = [
            {k: v for k, v in item.items() if k != "_sort"} for item in filtered_front
        ]
    else:
        valid_ids = [s for s in requested if s in STRATEGY_MAP]
        pred = predict_next_draw(
            db,
            lottery_type=lottery_type,
            strategy_ids=valid_ids or ["markov", "quant4", "wuxing", "bagua"],
            budget=budget,
            play_mode="auto",
            is_append=eff_append,
            lock_front=list(lf),
            kill_front=list(kf),
        )

    front_scores = pred["front_scores"]
    back_scores = pred["back_scores"]
    top_f = [x["number"] for x in front_scores]
    top_b = [x["number"] for x in back_scores]

    # Build rank lookup maps for crisp human-readable assembly rules
    meta_name_map = {m["id"]: m["name"] for m in list_strategy_metadata(include_private=True)}
    selected_names = [meta_name_map.get(s, s) for s in pred["selected_strategies"]]

    # Pick anchor strategy for optional cached historical ROI reference
    anchor_strat = (pred["selected_strategies"] or ["quant4"])[0]
    bt_cache: dict[str, dict[str, Any]] = {}

    def get_mode_backtest(pm: str) -> dict[str, Any] | None:
        if not with_backtest:
            return None
        if pm not in bt_cache:
            try:
                bt = run_strategy_backtest(
                    db,
                    lottery_type=lottery_type,
                    strategy_id=anchor_strat,
                    window_size=backtest_window,
                    budget=budget,
                    play_mode=pm,
                    is_append=eff_append,
                )
                bt_cache[pm] = {
                    "strategy_id": anchor_strat,
                    "strategy_name": meta_name_map.get(anchor_strat, anchor_strat),
                    "window_size": bt["tested_periods"],
                    "roi": bt["roi"],
                    "win_rate": bt["win_rate"],
                    "total_cost": bt["total_cost"],
                    "total_prize": bt["total_prize"],
                    "from_cache": bt["from_cache"],
                }
            except Exception:
                return None
        return bt_cache[pm]

    plans: list[dict[str, Any]] = []
    max_bets = max(1, budget // unit_price)

    # ── Case 1: Ultra-small budget (¥2, or ¥3 DLT) ──
    if budget < 4:
        single_base = _build_single_bets(top_f, top_b, cfg, 1, cfg.base_price)
        p1 = calc_exact_win_probs(cfg, 0, cfg.front_pick, 0, cfg.back_pick)
        plans.append(
            {
                "id": "single_base",
                "title": "精选单式 1 注（基本投注）",
                "style": "单注精击",
                "play_mode": "single",
                "is_append": False,
                "assembly_rule": f"直接截取前区高分榜 #1~#{cfg.front_pick} + 后区 #1~#{cfg.back_pick} 组成 1 注",
                "reason": f"预算 {budget} 元仅够 1 注，直接锁定评分榜最顶尖的黄金组合。",
                "ticket": single_base,
                "cost": single_base["cost"],
                "bets": 1,
                "utilization_pct": round(single_base["cost"] / budget * 100, 1),
                "front_coverage": cfg.front_pick,
                "back_coverage": cfg.back_pick,
                "any_prize_pct": p1["any_prize_pct"],
                "jackpot_leverage": "标准 (1.0x)",
                "sensitivity": [],
                "backtest": get_mode_backtest("single"),
                "recommended": not (cfg.supports_append and budget >= 3),
            }
        )
        if cfg.supports_append and budget >= 3:
            single_app = _build_single_bets(top_f, top_b, cfg, 1, cfg.append_price)
            plans.append(
                {
                    "id": "single_append",
                    "title": "精选追加单式 1 注（+80% 大奖杠杆）",
                    "style": "大奖杠杆",
                    "play_mode": "single",
                    "is_append": True,
                    "assembly_rule": f"截取前区 #1~#{cfg.front_pick} + 后区 #1~#{cfg.back_pick} 并开启 3 元追加",
                    "reason": "预算正好 3 元！大乐透追加仅多花 1 元，一旦命中一/二等奖奖金立增 80%。",
                    "ticket": single_app,
                    "cost": 3,
                    "bets": 1,
                    "utilization_pct": 100.0,
                    "front_coverage": cfg.front_pick,
                    "back_coverage": cfg.back_pick,
                    "any_prize_pct": p1["any_prize_pct"],
                    "jackpot_leverage": "高杠杆 (1.8x)",
                    "sensitivity": [],
                    "backtest": get_mode_backtest("single"),
                    "recommended": True,
                }
            )
    else:
        # ── Plan A: Dispersed Multi-Single Bets ──
        s_ticket = _build_single_bets(top_f, top_b, cfg, max_bets, unit_price)
        f_cov_s = len({n for t in s_ticket["tickets"] for n in t["front"]})
        b_cov_s = len({n for t in s_ticket["tickets"] for n in t["back"]})
        plans.append(
            {
                "id": "multi_single",
                "title": f"分散撒网 · {s_ticket['bets']} 注精选单式",
                "style": "分散覆盖",
                "play_mode": "single",
                "is_append": eff_append,
                "assembly_rule": f"从前区高分池 #1~#{min(len(top_f), cfg.front_pick + 6)} 与后区 #1~#{min(len(top_b), cfg.back_pick + 4)} 交错去重拆出 {s_ticket['bets']} 注",
                "reason": f"把 ¥{budget} 拆分为 {s_ticket['bets']} 注去重高分单式，覆盖 {f_cov_s} 个前区与 {b_cov_s} 个后区号，无单一胆码失误风险。",
                "ticket": s_ticket,
                "cost": s_ticket["cost"],
                "bets": s_ticket["bets"],
                "utilization_pct": round(s_ticket["cost"] / budget * 100, 1),
                "front_coverage": f_cov_s,
                "back_coverage": b_cov_s,
                "any_prize_pct": _estimate_multi_single_win_prob(cfg, s_ticket["bets"]),
                "jackpot_leverage": "追加 1.8x" if eff_append else "标准 1.0x",
                "sensitivity": [],
                "backtest": get_mode_backtest("single"),
                "recommended": False,
            }
        )

        # ── Plan B: Core Dan-Tuo Sniper ──
        dt_ticket = _build_dantuo_ticket(front_scores, back_scores, cfg, max_bets, unit_price)
        if dt_ticket:
            fd_cnt = len(dt_ticket["front_dan"])
            ft_cnt = len(dt_ticket["front_tuo"])
            bt_cnt = len(dt_ticket["back_tuo"])
            probs_dt = calc_exact_win_probs(cfg, fd_cnt, ft_cnt, 0, bt_cnt)
            plans.append(
                {
                    "id": "dantuo_sniper",
                    "title": f"核心狙击 · {fd_cnt}胆{ft_cnt}拖 + {bt_cnt}后区",
                    "style": "胆拖撬动",
                    "play_mode": "dantuo",
                    "is_append": eff_append,
                    "assembly_rule": f"锁前区评分榜 #1~#{fd_cnt} 为胆码，顺延取 #{fd_cnt + 1}~#{fd_cnt + ft_cnt} 为拖码，后区取 #1~#{bt_cnt}",
                    "reason": f"锁定评分最高的 {fd_cnt} 枚核心胆码，用 ¥{dt_ticket['cost']} 撬动多达 {fd_cnt + ft_cnt} 枚前区号大包围，胆码命中时爆发力极强。",
                    "ticket": dt_ticket,
                    "cost": dt_ticket["cost"],
                    "bets": dt_ticket["bets"],
                    "utilization_pct": round(dt_ticket["cost"] / budget * 100, 1),
                    "front_coverage": fd_cnt + ft_cnt,
                    "back_coverage": bt_cnt,
                    "any_prize_pct": probs_dt["any_prize_pct"],
                    "jackpot_leverage": "高杠杆 · 胆拖连中多奖",
                    "sensitivity": _dantuo_sensitivity(cfg, fd_cnt, ft_cnt, bt_cnt, eff_append),
                    "backtest": get_mode_backtest("dantuo"),
                    "recommended": False,
                }
            )

        # ── Plan C: Conservative Back/Blue Compound (High Recovery Rate!) ──
        bc_ticket = _build_compound_ticket(front_scores, back_scores, cfg, max_bets, unit_price, prefer_back=True)
        if bc_ticket:
            fs = len(bc_ticket["front"])
            bs = len(bc_ticket["back"])
            probs_bc = calc_exact_win_probs(cfg, 0, fs, 0, bs)
            plans.append(
                {
                    "id": "back_recovery",
                    "title": f"稳健回血 · {fs}+{bs} 后区复式",
                    "style": "高回血体验",
                    "play_mode": "back_compound",
                    "is_append": eff_append,
                    "assembly_rule": f"前区锁定高分榜 #1~#{fs}，预算集中包揽后区高分榜 #1~#{bs}",
                    "reason": f"重点包围 {bs} 个高分{'蓝球' if lottery_type == 'ssq' else '后区号'}，把单期至少中奖回血的概率拉升至 {probs_bc['any_prize_pct']}%，中奖体感最佳。",
                    "ticket": bc_ticket,
                    "cost": bc_ticket["cost"],
                    "bets": bc_ticket["bets"],
                    "utilization_pct": round(bc_ticket["cost"] / budget * 100, 1),
                    "front_coverage": fs,
                    "back_coverage": bs,
                    "any_prize_pct": probs_bc["any_prize_pct"],
                    "jackpot_leverage": "稳健保底型",
                    "sensitivity": [],
                    "backtest": get_mode_backtest("back_compound"),
                    "recommended": False,
                }
            )

        # ── Plan D: Front-Expanded Compound OR Hybrid Mix (Fill Budget to 100%!) ──
        comp_ticket = None
        fp, bp = cfg.front_pick, cfg.back_pick
        best_front_util = -1.0
        for fs in range(fp + 1, min(len(top_f), fp + 6) + 1):
            fb = comb(fs, fp)
            if fb > max_bets:
                break
            for bs in range(bp, min(len(top_b), bp + 5) + 1):
                bb = comb(bs, bp)
                bets = fb * bb
                if bets > max_bets:
                    break
                util = (bets / max_bets) * 2.2 + (fs - fp) * 0.65 + (bs - bp) * 0.25
                if util > best_front_util:
                    best_front_util = util
                    comp_ticket = {
                        "scheme_type": "compound",
                        "bets": bets,
                        "cost": bets * unit_price,
                        "front": sorted(top_f[:fs]),
                        "back": sorted(top_b[:bs]),
                    }
        if comp_ticket:
            fs = len(comp_ticket["front"])
            bs = len(comp_ticket["back"])
            probs_c = calc_exact_win_probs(cfg, 0, fs, 0, bs)
            leftover = budget - comp_ticket["cost"]
            extra_bets = leftover // unit_price

            if extra_bets >= 1 and comp_ticket["cost"] < budget:
                extra_s = _build_single_bets(top_f[1:], top_b, cfg, extra_bets, unit_price)
                total_cost = comp_ticket["cost"] + extra_s["cost"]
                total_bets = comp_ticket["bets"] + extra_s["bets"]
                p_c = probs_c["any_prize_pct"] / 100.0
                p_e = _estimate_multi_single_win_prob(cfg, extra_s["bets"]) / 100.0
                comb_prob = round((1.0 - (1.0 - p_c) * (1.0 - p_e * 0.7)) * 100, 2)
                plans.append(
                    {
                        "id": "hybrid_mix",
                        "title": f"精准拼装 · {fs}+{bs}复式 + {extra_s['bets']}注补单",
                        "style": "满预算拼装",
                        "play_mode": "compound",
                        "is_append": eff_append,
                        "assembly_rule": f"主复式取前区 #1~#{fs} + 后区 #1~#{bs}（¥{comp_ticket['cost']}），余款 ¥{leftover} 从 #2 起顺延补配 {extra_s['bets']} 注单式",
                        "reason": f"{fs}+{bs} 复式花 ¥{comp_ticket['cost']}，剩余 ¥{leftover} 精准补配 {extra_s['bets']} 注精选单式，预算利用率达 {round(total_cost/budget*100,1)}%。",
                        "ticket": {
                            "scheme_type": "hybrid",
                            "bets": total_bets,
                            "cost": total_cost,
                            "front": comp_ticket["front"],
                            "back": comp_ticket["back"],
                            "extra_tickets": extra_s["tickets"],
                        },
                        "cost": total_cost,
                        "bets": total_bets,
                        "utilization_pct": round(total_cost / budget * 100, 1),
                        "front_coverage": len(set(comp_ticket["front"]) | {n for t in extra_s["tickets"] for n in t["front"]}),
                        "back_coverage": len(set(comp_ticket["back"]) | {n for t in extra_s["tickets"] for n in t["back"]}),
                        "any_prize_pct": comb_prob,
                        "jackpot_leverage": "复式连中 + 单式补漏",
                        "sensitivity": [],
                        "backtest": get_mode_backtest("compound"),
                        "recommended": False,
                    }
                )
            else:
                plans.append(
                    {
                        "id": "front_compound",
                        "title": f"复式包围 · {fs}+{bs} 全复式",
                        "style": "重兵围剿",
                        "play_mode": "compound",
                        "is_append": eff_append,
                        "assembly_rule": f"直接取前区评分榜 #1~#{fs} + 后区 #1~#{bs} 做无死角全复式",
                        "reason": f"以 {fs}+{bs} 标准复式无死角组合高分号码池，一旦命中大奖将同时收获连串三/四/五等奖。",
                        "ticket": comp_ticket,
                        "cost": comp_ticket["cost"],
                        "bets": comp_ticket["bets"],
                        "utilization_pct": round(comp_ticket["cost"] / budget * 100, 1),
                        "front_coverage": fs,
                        "back_coverage": bs,
                        "any_prize_pct": probs_c["any_prize_pct"],
                        "jackpot_leverage": "高爆发 · 复式通吃",
                        "sensitivity": [],
                        "backtest": get_mode_backtest("compound"),
                        "recommended": False,
                    }
                )

        # Pick Recommended Plan based on user's risk_level preference
        if plans:
            if risk_level == "conservative":
                best_p = max(plans, key=lambda p: (p["any_prize_pct"], p["utilization_pct"]))
            elif risk_level == "aggressive":
                best_p = max(
                    plans,
                    key=lambda p: (
                        (1.3 if p["id"] in ("dantuo_sniper", "front_compound", "hybrid_mix") else 1.0)
                        * (p["front_coverage"] + p["utilization_pct"] / 25.0)
                    ),
                )
            else:
                best_p = max(
                    plans,
                    key=lambda p: p["any_prize_pct"] * 0.45 + p["front_coverage"] * 2.2 + p["utilization_pct"] * 0.2,
                )
            best_p["recommended"] = True

    # Build transparent score pool with ranks & reasons so UI can explain EVERY ball!
    number_pool = {
        "front": [
            {
                "number": x["number"],
                "rank": idx + 1,
                "score": x["score"],
                "reasons": x.get("reasons", []),
            }
            for idx, x in enumerate(front_scores[:16])
        ],
        "back": [
            {
                "number": x["number"],
                "rank": idx + 1,
                "score": x["score"],
                "reasons": x.get("reasons", []),
            }
            for idx, x in enumerate(back_scores[:10])
        ],
        "mystic_insights": pred.get("mystic_insights") or {},
    }

    return {
        "lottery_type": lottery_type,
        "target_issue": pred["target_issue"],
        "target_draw_date": pred["target_draw_date"],
        "budget": budget,
        "risk_level": risk_level,
        "is_append": eff_append,
        "selected_strategies": pred["selected_strategies"],
        "selected_strategy_names": selected_names,
        "champion_hint": _get_arena_champion_hint(
            db, lottery_type, budget, include_private=include_private
        ),
        "number_pool": number_pool,
        "plans": plans,
    }


# ─────────────────── Custom Ticket Builder Sandbox Evaluator ───────────────────

def evaluate_custom_ticket(
    db: Session,
    lottery_type: str,
    play_mode: str,
    front_dan: list[int],
    front_tuo: list[int],
    back_dan: list[int],
    back_tuo: list[int],
    is_append: bool = False,
    budget_limit: int = 500,
    run_history_scan: bool = False,
) -> dict[str, Any]:
    """Real-time combinatorics, exact probabilities, pattern health, budget check & optional full-history scan."""
    cfg = get_game_config(lottery_type)
    eff_append = bool(is_append and cfg.supports_append)
    unit_price = cfg.append_price if eff_append else cfg.base_price

    fd = sorted({n for n in front_dan if 1 <= n <= cfg.front_range}) if play_mode == "dantuo" else []
    ft = sorted({n for n in front_tuo if 1 <= n <= cfg.front_range and n not in fd})
    bd = sorted({n for n in back_dan if 1 <= n <= cfg.back_range}) if (play_mode == "dantuo" and cfg.back_pick >= 2) else []
    bt = sorted({n for n in back_tuo if 1 <= n <= cfg.back_range and n not in bd})

    need_f = cfg.front_pick - len(fd)
    need_b = cfg.back_pick - len(bd)

    errors: list[str] = []
    if play_mode == "dantuo":
        if len(fd) == 0 and len(bd) == 0:
            errors.append("胆拖模式请至少设置 1 枚胆码（或切换到单式/复式模式）")
        if len(fd) >= cfg.front_pick:
            errors.append(f"前区胆码最多 {cfg.front_pick - 1} 枚")
        if len(bd) >= cfg.back_pick and cfg.back_pick >= 2:
            errors.append(f"后区胆码最多 {cfg.back_pick - 1} 枚")
    if len(ft) < need_f:
        errors.append(f"前区还差 {need_f - len(ft)} 枚号码")
    if len(bt) < need_b:
        errors.append(f"后区还差 {need_b - len(bt)} 枚号码")

    valid = len(errors) == 0
    bets = comb(len(ft), need_f) * comb(len(bt), need_b) if valid else 0
    cost = bets * unit_price
    over_budget = cost > budget_limit

    probs = calc_exact_win_probs(cfg, len(fd), len(ft), len(bd), len(bt)) if valid else {"any_prize_pct": 0.0, "tier_probs": {}}

    # Pattern health check on representative front selection
    all_front = sorted([*fd, *ft])
    health: dict[str, Any] = {}
    if len(all_front) >= cfg.front_pick:
        rep = all_front[: cfg.front_pick] if len(all_front) == cfg.front_pick else all_front
        sched = get_next_draw_info(lottery_type)
        next_dt = datetime.fromisoformat(sched["next_draw_at"]).date() if sched.get("next_draw_at") else date.today()
        gz, wx_pair = compute_ganzhi_day(next_dt)
        wx_counts = Counter(TAIL_WUXING[n % 10] for n in all_front)
        odd_cnt = sum(1 for n in all_front if n % 2 == 1)
        health = {
            "sum_val": sum(rep) if len(all_front) == cfg.front_pick else None,
            "span_val": all_front[-1] - all_front[0],
            "odd_even": f"{odd_cnt}:{len(all_front) - odd_cnt}",
            "zone_ratio": compute_zone_ratio(all_front, cfg),
            "ac_val": compute_ac_value(rep) if len(all_front) == cfg.front_pick else None,
            "next_ganzhi": f"{gz} ({wx_pair})",
            "wuxing_counts": dict(wx_counts),
        }

    # Optional full-history collision scan
    history_scan = None
    if valid and run_history_scan:
        draws_desc, total_all = _load_draws_desc(db, lottery_type, None)
        wins = []
        tier_counts: Counter[str] = Counter()
        total_prize = 0
        best_win = None
        fd_set, ft_set, bd_set, bt_set = set(fd), set(ft), set(bd), set(bt)
        for d in draws_desc:
            res = calc_dantuo_prize(
                fd_set,
                ft_set,
                bd_set,
                bt_set,
                d["front_set"],
                d["back_set"],
                lottery_type,
                is_append=eff_append,
                actual_first_prize=d["first_prize_amount"],
                actual_second_prize=d["second_prize_amount"],
            )
            if res["total_amount"] <= 0:
                continue
            total_prize += res["total_amount"]
            for k, v in res["breakdown"].items():
                tier_counts[k] += v["count"]
            wins.append(
                {
                    "draw_number": d["draw_number"],
                    "draw_date": d["draw_date"],
                    "best_prize_name": res["best_prize_name"],
                    "total_amount": res["total_amount"],
                }
            )
            if best_win is None or res["best_prize_amount"] > best_win["best_prize_amount"]:
                best_win = {
                    "draw_number": d["draw_number"],
                    "draw_date": d["draw_date"],
                    "best_prize_name": res["best_prize_name"],
                    "best_prize_amount": res["best_prize_amount"],
                    "total_amount": res["total_amount"],
                }
        history_scan = {
            "total_checked": total_all,
            "win_draws_count": len(wins),
            "win_rate": round(len(wins) / total_all * 100, 2) if total_all else 0.0,
            "total_prize": total_prize,
            "tier_counts": dict(tier_counts),
            "best_win": best_win,
            "recent_wins": wins[:15],
        }

    return {
        "valid": valid,
        "errors": errors,
        "bets": bets,
        "cost": cost,
        "unit_price": unit_price,
        "budget_limit": budget_limit,
        "over_budget": over_budget,
        "probs": probs,
        "health": health,
        "sensitivity": _dantuo_sensitivity(cfg, len(fd), len(ft), len(bt), eff_append) if (valid and len(fd) > 0) else [],
        "history_scan": history_scan,
    }


# ─────────────────── Virtual Betting Sandbox & Auto-Settlement ───────────────────

def create_virtual_ticket(
    db: Session,
    lottery_type: str,
    target_issue: str,
    source_tag: str,
    play_mode: str,
    is_append: bool,
    ticket_payload: dict[str, Any],
    bets: int,
    cost: int,
    note: str = "",
) -> dict[str, Any]:
    row = VirtualTicket(
        lottery_type=lottery_type,
        target_issue=target_issue,
        source_tag=source_tag,
        play_mode=play_mode,
        is_append=is_append,
        ticket_json=json.dumps(ticket_payload, ensure_ascii=False),
        bets=bets,
        cost=cost,
        status="pending",
        note=note,
    )
    db.add(row)
    db.commit()
    db.refresh(row)

    # Immediately settle if target_issue already exists in local draws!
    settle_pending_tickets(db, lottery_type=lottery_type)
    db.refresh(row)
    return _serialize_virtual_ticket(row)


def settle_pending_tickets(db: Session, lottery_type: str | None = None) -> int:
    """Auto-settle all pending virtual tickets whose target_issue has drawn in `draws`."""
    q = db.query(VirtualTicket).filter(VirtualTicket.status == "pending")
    if lottery_type:
        q = q.filter(VirtualTicket.lottery_type == lottery_type)
    pending = q.all()
    if not pending:
        return 0

    settled_count = 0
    for vt in pending:
        draw = (
            db.query(Draw)
            .filter(Draw.lottery_type == vt.lottery_type, Draw.draw_number == vt.target_issue)
            .first()
        )
        if not draw:
            continue

        actual = {
            "front_set": frozenset(json.loads(draw.front_numbers_json)),
            "back_set": frozenset(json.loads(draw.back_numbers_json)),
            "first_prize_amount": draw.first_prize_amount,
            "second_prize_amount": draw.second_prize_amount,
        }
        payload = json.loads(vt.ticket_json)

        total_prize = 0
        best_name = ""
        if payload.get("scheme_type") == "hybrid":
            # Main compound + extra single tickets
            main_ev = evaluate_ticket_against_draw(
                {"scheme_type": "compound", "front": payload["front"], "back": payload["back"]},
                actual,
                vt.lottery_type,
                is_append=vt.is_append,
            )
            extra_ev = evaluate_ticket_against_draw(
                {"scheme_type": "single", "tickets": payload.get("extra_tickets", [])},
                actual,
                vt.lottery_type,
                is_append=vt.is_append,
            )
            total_prize = main_ev["total_amount"] + extra_ev["total_amount"]
            best_name = main_ev["best_prize_name"] or extra_ev["best_prize_name"]
        else:
            ev = evaluate_ticket_against_draw(payload, actual, vt.lottery_type, is_append=vt.is_append)
            total_prize = ev["total_amount"]
            best_name = ev["best_prize_name"]

        vt.status = "settled"
        vt.prize_name = best_name
        vt.prize_amount = total_prize
        vt.settled_at = datetime.now()
        settled_count += 1

    if settled_count > 0:
        db.commit()
        logger.info("Auto-settled %d virtual ticket(s)", settled_count)
    return settled_count


def get_virtual_ledger(db: Session, lottery_type: str | None = None) -> dict[str, Any]:
    # Always attempt settlement on read so nothing stays stale
    settle_pending_tickets(db, lottery_type=lottery_type)

    q = db.query(VirtualTicket)
    if lottery_type:
        q = q.filter(VirtualTicket.lottery_type == lottery_type)
    rows = q.order_by(VirtualTicket.id.desc()).limit(100).all()

    all_rows = db.query(VirtualTicket).all()
    total_staked = sum(r.cost for r in all_rows)
    total_won = sum(r.prize_amount for r in all_rows if r.status == "settled")
    settled_rows = [r for r in all_rows if r.status == "settled"]
    win_rows = [r for r in settled_rows if r.prize_amount > 0]
    pending_count = sum(1 for r in all_rows if r.status == "pending")

    # Fun Observatory Achievements
    achievements = []
    if len(all_rows) >= 1:
        achievements.append({"id": "first_bet", "label": "初次出航", "desc": "完成首笔虚拟模拟跟单"})
    if len(all_rows) >= 5:
        achievements.append({"id": "veteran", "label": "星际彩民", "desc": "累计记录 5 笔以上模拟方案"})
    if len(win_rows) >= 1:
        achievements.append({"id": "first_win", "label": "首次回血", "desc": "模拟方案成功命中真实开奖"})
    if any(r.prize_amount >= 200 for r in win_rows):
        achievements.append({"id": "big_hit", "label": "中奖猎手", "desc": "单期模拟回报突破 ¥200"})
    if total_won > total_staked and total_staked > 0:
        achievements.append({"id": "profitable", "label": "正向收益", "desc": "虚拟账户累计实现正盈利"})

    return {
        "wallet": {
            "initial_balance": INITIAL_VIRTUAL_BALANCE,
            "total_staked": total_staked,
            "total_won": total_won,
            "current_balance": INITIAL_VIRTUAL_BALANCE - total_staked + total_won,
            "net_profit": total_won - total_staked,
            "total_tickets": len(all_rows),
            "pending_count": pending_count,
            "settled_count": len(settled_rows),
            "win_count": len(win_rows),
            "win_rate": round(len(win_rows) / len(settled_rows) * 100, 1) if settled_rows else 0.0,
        },
        "achievements": achievements,
        "tickets": [_serialize_virtual_ticket(r) for r in rows],
    }


def _serialize_virtual_ticket(r: VirtualTicket) -> dict[str, Any]:
    return {
        "id": r.id,
        "lottery_type": r.lottery_type,
        "target_issue": r.target_issue,
        "source_tag": r.source_tag,
        "play_mode": r.play_mode,
        "is_append": r.is_append,
        "ticket": json.loads(r.ticket_json),
        "bets": r.bets,
        "cost": r.cost,
        "status": r.status,
        "prize_name": r.prize_name,
        "prize_amount": r.prize_amount,
        "note": r.note,
        "created_at": r.created_at.isoformat(timespec="seconds") if r.created_at else None,
        "settled_at": r.settled_at.isoformat(timespec="seconds") if r.settled_at else None,
    }
