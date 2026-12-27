"""Two-layer SQLite-cached walk-forward backtest engine, Arena leaderboard, and Ensemble predictor."""

import json
import time
from collections import Counter
from datetime import date, datetime
from itertools import combinations
from math import comb
from typing import Any

from sqlalchemy.orm import Session

from app.config import GameConfig, get_game_config
from app.models.backtest import BacktestDetail, BacktestRun, StrategyScore
from app.services.algorithms import (
    PUBLIC_STRATEGIES,
    STRATEGY_MAP,
    ZODIAC_SIGNS,
    list_strategy_metadata,
)
from app.services.plugin_loader import get_private_plugin
from app.services.prizes import calc_compound_prize, calc_dantuo_prize, calc_single_prize
from app.services.scheduler import get_next_draw_info
from app.services.stats import _load_draws_desc

SCORE_PARAMS_HASH = "v1"


# ─────────────────── Budget-Aware Ticket Construction (2 ~ 500 RMB) ───────────────────

def _build_single_bets(
    top_front: list[int],
    top_back: list[int],
    cfg: GameConfig,
    max_bets: int,
    unit_price: int,
) -> dict[str, Any]:
    fp, bp = cfg.front_pick, cfg.back_pick
    # Build diverse deduplicated front combinations from top candidates
    f_pool = top_front[: min(len(top_front), fp + 6)]
    b_pool = top_back[: min(len(top_back), bp + 4)]

    front_combos = [sorted(c) for c in combinations(f_pool, fp)]
    back_combos = [sorted(c) for c in combinations(b_pool, bp)]

    tickets: list[dict[str, list[int]]] = []
    seen: set[tuple[tuple[int, ...], tuple[int, ...]]] = set()

    # Interleave front and back diversity cleanly
    fi = 0
    bi = 0
    while len(tickets) < max_bets and fi < len(front_combos) * max(len(back_combos), 1):
        fc = front_combos[fi % len(front_combos)]
        bc = back_combos[bi % len(back_combos)]
        key = (tuple(fc), tuple(bc))
        if key not in seen:
            seen.add(key)
            tickets.append({"front": fc, "back": bc})
        fi += 1
        if fi % 2 == 0:
            bi += 1

    bets = max(1, len(tickets))
    return {
        "scheme_type": "single",
        "bets": bets,
        "cost": bets * unit_price,
        "tickets": tickets,
    }


def _build_compound_ticket(
    front_scores: list[dict[str, Any]],
    back_scores: list[dict[str, Any]],
    cfg: GameConfig,
    max_bets: int,
    unit_price: int,
    prefer_back: bool = False,
) -> dict[str, Any] | None:
    fp, bp = cfg.front_pick, cfg.back_pick
    top_f = [x["number"] for x in front_scores]
    top_b = [x["number"] for x in back_scores]

    best = None
    best_util = -1.0

    max_fs = min(len(top_f), fp + 6)
    max_bs = min(len(top_b), cfg.back_range)

    for fs in range(fp, max_fs + 1):
        fb = comb(fs, fp)
        if fb > max_bets:
            break
        for bs in range(bp, max_bs + 1):
            bb = comb(bs, bp)
            bets = fb * bb
            if bets > max_bets:
                break
            if bets == 1:
                continue  # pure single, not compound
            fill = bets / max_bets
            if prefer_back:
                if bs == bp:
                    continue
                util = fill * 2.0 + (bs - bp) * 0.45 + (fs - fp) * 0.15
            else:
                util = fill * 2.2 + (fs - fp) * 0.55 + min(bs - bp, 3) * 0.35
            if util > best_util:
                best_util = util
                best = {
                    "scheme_type": "back_compound" if prefer_back else "compound",
                    "bets": bets,
                    "cost": bets * unit_price,
                    "front": sorted(top_f[:fs]),
                    "back": sorted(top_b[:bs]),
                }
    return best


def _build_dantuo_ticket(
    front_scores: list[dict[str, Any]],
    back_scores: list[dict[str, Any]],
    cfg: GameConfig,
    max_bets: int,
    unit_price: int,
) -> dict[str, Any] | None:
    fp, bp = cfg.front_pick, cfg.back_pick
    top_f = [x["number"] for x in front_scores]
    top_b = [x["number"] for x in back_scores]

    best = None
    best_util = -1.0

    # Try 1..3 front dans (or up to fp-1)
    for dan_cnt in range(1, min(fp, 5)):
        need_f = fp - dan_cnt
        for tuo_cnt in range(need_f + 1, min(len(top_f) - dan_cnt, need_f + 9) + 1):
            fb = comb(tuo_cnt, need_f)
            if fb > max_bets:
                break
            for back_cnt in range(bp, min(len(top_b), bp + 4) + 1):
                bb = comb(back_cnt, bp)
                bets = fb * bb
                if bets > max_bets:
                    break
                if bets < 2:
                    continue
                fill = bets / max_bets
                # Reward covering more front balls efficiently with moderate dan count (2-3 dans ideal)
                dan_bonus = 0.35 if dan_cnt in (2, 3) else 0.15
                util = fill * 2.2 + (dan_cnt + tuo_cnt) * 0.12 + dan_bonus + (back_cnt - bp) * 0.2
                if util > best_util:
                    best_util = util
                    best = {
                        "scheme_type": "dantuo",
                        "bets": bets,
                        "cost": bets * unit_price,
                        "front_dan": sorted(top_f[:dan_cnt]),
                        "front_tuo": sorted(top_f[dan_cnt : dan_cnt + tuo_cnt]),
                        "back_tuo": sorted(top_b[:back_cnt]),
                    }
    return best


def build_ticket_for_budget(
    front_scores: list[dict[str, Any]],
    back_scores: list[dict[str, Any]],
    cfg: GameConfig,
    budget: int,
    play_mode: str = "auto",
    is_append: bool = False,
) -> dict[str, Any]:
    """Construct an exact executable ticket fitting within `budget` (2~500 RMB)."""
    unit_price = cfg.append_price if (is_append and cfg.supports_append) else cfg.base_price
    max_bets = max(1, budget // unit_price)
    top_f = [x["number"] for x in front_scores]
    top_b = [x["number"] for x in back_scores]

    if max_bets == 1 or play_mode == "single":
        return _build_single_bets(top_f, top_b, cfg, max_bets, unit_price)

    if play_mode == "compound":
        cand = _build_compound_ticket(front_scores, back_scores, cfg, max_bets, unit_price, prefer_back=False)
        return cand or _build_single_bets(top_f, top_b, cfg, max_bets, unit_price)

    if play_mode == "back_compound":
        cand = _build_compound_ticket(front_scores, back_scores, cfg, max_bets, unit_price, prefer_back=True)
        return cand or _build_single_bets(top_f, top_b, cfg, max_bets, unit_price)

    if play_mode == "dantuo":
        cand = _build_dantuo_ticket(front_scores, back_scores, cfg, max_bets, unit_price)
        return cand or _build_single_bets(top_f, top_b, cfg, max_bets, unit_price)

    # play_mode == "auto": pick best fit based on budget & top-score confidence gap
    lead_gap = (front_scores[0]["score"] - front_scores[2]["score"]) if len(front_scores) >= 3 else 0.0
    cands: list[tuple[float, dict[str, Any]]] = []

    s_cand = _build_single_bets(top_f, top_b, cfg, max_bets, unit_price)
    cands.append((0.75 * (s_cand["cost"] / max(budget, unit_price)), s_cand))

    c_cand = _build_compound_ticket(front_scores, back_scores, cfg, max_bets, unit_price, prefer_back=False)
    if c_cand:
        bonus = 1.05 if lead_gap < 18 else 0.85
        cands.append((bonus * (c_cand["cost"] / max(budget, unit_price)), c_cand))

    d_cand = _build_dantuo_ticket(front_scores, back_scores, cfg, max_bets, unit_price)
    if d_cand:
        bonus = 1.12 if lead_gap >= 12 else 0.92
        cands.append((bonus * (d_cand["cost"] / max(budget, unit_price)), d_cand))

    bc_cand = _build_compound_ticket(front_scores, back_scores, cfg, max_bets, unit_price, prefer_back=True)
    if bc_cand and max_bets <= 10:
        cands.append((0.95 * (bc_cand["cost"] / max(budget, unit_price)), bc_cand))

    cands.sort(key=lambda x: x[0], reverse=True)
    return cands[0][1]


def evaluate_ticket_against_draw(
    ticket: dict[str, Any],
    actual_draw: dict[str, Any],
    lottery_type: str,
    is_append: bool = False,
) -> dict[str, Any]:
    """Evaluate exact prize & hit count for any ticket structure."""
    af = actual_draw["front_set"]
    ab = actual_draw["back_set"]
    p1 = actual_draw["first_prize_amount"]
    p2 = actual_draw["second_prize_amount"]

    stype = ticket["scheme_type"]
    if stype == "single":
        total_amount = 0
        best_name = ""
        best_amount = 0
        best_fh = 0
        best_bh = 0
        breakdown: dict[str, dict[str, int]] = {}
        for t in ticket["tickets"]:
            fh = len(set(t["front"]) & af)
            bh = len(set(t["back"]) & ab)
            if (fh, bh) > (best_fh, best_bh):
                best_fh, best_bh = fh, bh
            pr = calc_single_prize(fh, bh, lottery_type, is_append=is_append, actual_first_prize=p1, actual_second_prize=p2)
            if pr["name"]:
                total_amount += pr["amount"]
                e = breakdown.setdefault(pr["name"], {"count": 0, "amount": 0})
                e["count"] += 1
                e["amount"] += pr["amount"]
                if pr["amount"] > best_amount:
                    best_amount = pr["amount"]
                    best_name = pr["name"]
        return {
            "total_amount": total_amount,
            "best_prize_name": best_name,
            "best_front_hits": best_fh,
            "best_back_hits": best_bh,
            "breakdown": breakdown,
        }

    if stype in ("compound", "back_compound"):
        res = calc_compound_prize(
            set(ticket["front"]),
            set(ticket["back"]),
            af,
            ab,
            lottery_type,
            is_append=is_append,
            actual_first_prize=p1,
            actual_second_prize=p2,
        )
        return {
            "total_amount": res["total_amount"],
            "best_prize_name": res["best_prize_name"],
            "best_front_hits": res["front_hits"],
            "best_back_hits": res["back_hits"],
            "breakdown": res["breakdown"],
        }

    # dantuo
    res = calc_dantuo_prize(
        set(ticket["front_dan"]),
        set(ticket["front_tuo"]),
        set(),
        set(ticket["back_tuo"]),
        af,
        ab,
        lottery_type,
        is_append=is_append,
        actual_first_prize=p1,
        actual_second_prize=p2,
    )
    return {
        "total_amount": res["total_amount"],
        "best_prize_name": res["best_prize_name"],
        "best_front_hits": res["best_front_hits"],
        "best_back_hits": res["best_back_hits"],
        "breakdown": res["breakdown"],
    }


# ─────────────────── Layer-1 Cache: strategy_scores ───────────────────

def _ensure_strategy_scores(
    db: Session,
    lottery_type: str,
    strategy_id: str,
    draws_asc: list[dict[str, Any]],
    start_idx: int,
    force_recompute: bool = False,
) -> dict[str, dict[str, Any]]:
    """Load cached Layer-1 scores from SQLite; compute and persist only missing periods (zero leakage)."""
    cfg = get_game_config(lottery_type)
    strategy = STRATEGY_MAP[strategy_id]
    target_issues = [draws_asc[i]["draw_number"] for i in range(start_idx, len(draws_asc))]

    cached_map: dict[str, dict[str, Any]] = {}
    if not force_recompute:
        rows = (
            db.query(StrategyScore)
            .filter(
                StrategyScore.lottery_type == lottery_type,
                StrategyScore.strategy_id == strategy_id,
                StrategyScore.params_hash == SCORE_PARAMS_HASH,
                StrategyScore.draw_number.in_(target_issues),
            )
            .all()
        )
        for r in rows:
            cached_map[r.draw_number] = {
                "front": json.loads(r.front_scores_json),
                "back": json.loads(r.back_scores_json),
                "meta": json.loads(r.meta_json) if r.meta_json else {},
            }
    else:
        db.query(StrategyScore).filter(
            StrategyScore.lottery_type == lottery_type,
            StrategyScore.strategy_id == strategy_id,
            StrategyScore.params_hash == SCORE_PARAMS_HASH,
            StrategyScore.draw_number.in_(target_issues),
        ).delete(synchronize_session=False)
        db.commit()

    new_rows: list[StrategyScore] = []
    for idx in range(start_idx, len(draws_asc)):
        target_draw = draws_asc[idx]
        issue = target_draw["draw_number"]
        if issue in cached_map:
            continue

        # Strictly past draws [0 .. idx-1] -> zero future leakage!
        training = draws_asc[:idx]
        target_meta = {
            "draw_number": issue,
            "draw_date": date.fromisoformat(target_draw["draw_date"]),
        }
        scored = strategy.score(training, cfg, target_meta)
        # Trim reason string in Layer-1 cache to keep SQLite lean while preserving exact rankings
        f_compact = [{"number": x["number"], "score": x["score"]} for x in scored["front"]]
        b_compact = [{"number": x["number"], "score": x["score"]} for x in scored["back"]]
        meta = scored.get("meta") or {}

        cached_map[issue] = {"front": f_compact, "back": b_compact, "meta": meta}
        new_rows.append(
            StrategyScore(
                lottery_type=lottery_type,
                strategy_id=strategy_id,
                params_hash=SCORE_PARAMS_HASH,
                draw_number=issue,
                front_scores_json=json.dumps(f_compact),
                back_scores_json=json.dumps(b_compact),
                meta_json=json.dumps(meta, ensure_ascii=False),
            )
        )

    if new_rows:
        db.add_all(new_rows)
        db.commit()

    return cached_map


# ─────────────────── Layer-2 Cache: backtest_runs & details ───────────────────

def run_strategy_backtest(
    db: Session,
    lottery_type: str,
    strategy_id: str,
    window_size: int = 100,
    budget: int = 20,
    play_mode: str = "auto",
    is_append: bool = False,
    force_recompute: bool = False,
) -> dict[str, Any]:
    """Run or load cached Layer-2 BacktestRun for any strategy + budget + play_mode."""
    private = get_private_plugin(strategy_id)
    if private is not None:
        return private.run_backtest(
            db,
            lottery_type=lottery_type,
            window_size=window_size,
            budget=budget,
            is_append=is_append,
            force_recompute=force_recompute,
        )

    if strategy_id not in STRATEGY_MAP:
        raise ValueError(f"未知策略: {strategy_id}")

    t0 = time.perf_counter()
    cfg = get_game_config(lottery_type)
    draws_desc, total_all = _load_draws_desc(db, lottery_type, None)
    if total_all < 60:
        raise ValueError("历史数据不足 60 期，无法执行回测")

    draws_asc = list(reversed(draws_desc))
    test_count = max(10, min(window_size, total_all - 50))
    start_idx = total_all - test_count
    start_issue = draws_asc[start_idx]["draw_number"]
    end_issue = draws_asc[-1]["draw_number"]
    eff_append = bool(is_append and cfg.supports_append)

    # Check Layer-2 cache
    existing = (
        db.query(BacktestRun)
        .filter(
            BacktestRun.lottery_type == lottery_type,
            BacktestRun.strategy_id == strategy_id,
            BacktestRun.params_hash == SCORE_PARAMS_HASH,
            BacktestRun.window_size == test_count,
            BacktestRun.budget == budget,
            BacktestRun.play_mode == play_mode,
            BacktestRun.is_append == eff_append,
            BacktestRun.end_issue == end_issue,
        )
        .first()
    )

    if existing and not force_recompute:
        return _serialize_run_summary(existing, from_cache=True)

    if existing and force_recompute:
        db.delete(existing)
        db.commit()

    # Reuse / populate Layer-1 budget-independent scores
    score_map = _ensure_strategy_scores(
        db,
        lottery_type=lottery_type,
        strategy_id=strategy_id,
        draws_asc=draws_asc,
        start_idx=start_idx,
        force_recompute=force_recompute,
    )

    total_cost = 0
    total_prize = 0
    win_periods = 0
    sum_fh = 0
    sum_bh = 0
    cur_lose = 0
    max_lose = 0
    prize_breakdown: Counter[str] = Counter()
    equity_curve: list[dict[str, Any]] = []
    detail_rows: list[BacktestDetail] = []

    for idx in range(start_idx, total_all):
        actual = draws_asc[idx]
        issue = actual["draw_number"]
        sc = score_map[issue]

        ticket = build_ticket_for_budget(
            sc["front"],
            sc["back"],
            cfg,
            budget=budget,
            play_mode=play_mode,
            is_append=eff_append,
        )
        ev = evaluate_ticket_against_draw(ticket, actual, lottery_type, is_append=eff_append)

        cost = ticket["cost"]
        prize_amt = ev["total_amount"]
        total_cost += cost
        total_prize += prize_amt
        sum_fh += ev["best_front_hits"]
        sum_bh += ev["best_back_hits"]

        if prize_amt > 0:
            win_periods += 1
            cur_lose = 0
            for pname, pinfo in ev["breakdown"].items():
                prize_breakdown[pname] += pinfo["count"]
        else:
            cur_lose += 1
            if cur_lose > max_lose:
                max_lose = cur_lose

        equity_curve.append(
            {
                "draw_number": issue,
                "cum_cost": total_cost,
                "cum_prize": total_prize,
                "net": total_prize - total_cost,
            }
        )
        detail_rows.append(
            BacktestDetail(
                draw_number=issue,
                scheme_type=ticket["scheme_type"],
                ticket_json=json.dumps(ticket),
                actual_front_json=json.dumps(list(actual["front"])),
                actual_back_json=json.dumps(list(actual["back"])),
                cost=cost,
                bets=ticket["bets"],
                best_front_hits=ev["best_front_hits"],
                best_back_hits=ev["best_back_hits"],
                prize_name=ev["best_prize_name"],
                prize_amount=prize_amt,
            )
        )

    duration_ms = int((time.perf_counter() - t0) * 1000)
    roi = round((total_prize - total_cost) / total_cost * 100, 2) if total_cost > 0 else 0.0
    win_rate = round(win_periods / test_count * 100, 2) if test_count > 0 else 0.0

    run = BacktestRun(
        lottery_type=lottery_type,
        strategy_id=strategy_id,
        params_hash=SCORE_PARAMS_HASH,
        window_size=test_count,
        budget=budget,
        play_mode=play_mode,
        is_append=eff_append,
        start_issue=start_issue,
        end_issue=end_issue,
        tested_periods=test_count,
        total_cost=total_cost,
        total_prize=total_prize,
        roi=roi,
        win_periods=win_periods,
        win_rate=win_rate,
        avg_front_hits=round(sum_fh / test_count, 2),
        avg_back_hits=round(sum_bh / test_count, 2),
        max_losing_streak=max_lose,
        prize_breakdown_json=json.dumps(dict(prize_breakdown), ensure_ascii=False),
        equity_curve_json=json.dumps(equity_curve),
        duration_ms=duration_ms,
    )
    db.add(run)
    db.flush()
    for dr in detail_rows:
        dr.run_id = run.id
    db.add_all(detail_rows)
    db.commit()
    db.refresh(run)

    return _serialize_run_summary(run, from_cache=False)


def _serialize_run_summary(run: BacktestRun, from_cache: bool) -> dict[str, Any]:
    return {
        "id": run.id,
        "from_cache": from_cache,
        "lottery_type": run.lottery_type,
        "strategy_id": run.strategy_id,
        "window_size": run.window_size,
        "budget": run.budget,
        "play_mode": run.play_mode,
        "is_append": run.is_append,
        "start_issue": run.start_issue,
        "end_issue": run.end_issue,
        "tested_periods": run.tested_periods,
        "total_cost": run.total_cost,
        "total_prize": run.total_prize,
        "roi": run.roi,
        "win_periods": run.win_periods,
        "win_rate": run.win_rate,
        "avg_front_hits": run.avg_front_hits,
        "avg_back_hits": run.avg_back_hits,
        "max_losing_streak": run.max_losing_streak,
        "prize_breakdown": json.loads(run.prize_breakdown_json),
        "equity_curve": json.loads(run.equity_curve_json),
        "duration_ms": run.duration_ms,
        "created_at": run.created_at.isoformat(timespec="seconds") if run.created_at else None,
    }


def run_arena_leaderboard(
    db: Session,
    lottery_type: str = "ssq",
    window_size: int = 100,
    budget: int = 20,
    play_mode: str = "auto",
    is_append: bool = False,
    include_private: bool = False,
    force_recompute: bool = False,
) -> dict[str, Any]:
    """Run all enabled strategies in the Arena under identical budget & window and return ranked leaderboard."""
    t0 = time.perf_counter()
    meta_list = list_strategy_metadata(include_private=include_private)
    meta_map = {m["id"]: m for m in meta_list}

    results: list[dict[str, Any]] = []
    cache_hits = 0

    for meta in meta_list:
        sid = meta["id"]
        r = run_strategy_backtest(
            db,
            lottery_type=lottery_type,
            strategy_id=sid,
            window_size=window_size,
            budget=budget,
            play_mode=play_mode,
            is_append=is_append,
            force_recompute=force_recompute,
        )
        if r.get("from_cache"):
            cache_hits += 1
        results.append(
            {
                **r,
                "name": meta["name"],
                "category": meta["category"],
                "tagline": meta["tagline"],
            }
        )

    monkey = next((x for x in results if x["strategy_id"] == "random_monkey"), None)
    monkey_roi = monkey["roi"] if monkey else 0.0

    for item in results:
        item["vs_monkey_roi"] = round(item["roi"] - monkey_roi, 2)
        item["beat_monkey"] = item["strategy_id"] != "random_monkey" and item["roi"] > monkey_roi

    results.sort(key=lambda x: (-x["roi"], -x["win_rate"], -x["avg_front_hits"]))
    for rank_i, item in enumerate(results, start=1):
        item["rank"] = rank_i

    total_ms = int((time.perf_counter() - t0) * 1000)
    return {
        "lottery_type": lottery_type,
        "window_size": results[0]["tested_periods"] if results else window_size,
        "budget": budget,
        "play_mode": play_mode,
        "is_append": bool(is_append and get_game_config(lottery_type).supports_append),
        "start_issue": results[0]["start_issue"] if results else None,
        "end_issue": results[0]["end_issue"] if results else None,
        "total_strategies": len(results),
        "cache_hits": cache_hits,
        "total_duration_ms": total_ms,
        "monkey_baseline": {
            "roi": monkey_roi,
            "win_rate": monkey["win_rate"] if monkey else 0.0,
            "total_prize": monkey["total_prize"] if monkey else 0,
            "equity_curve": monkey["equity_curve"] if monkey else [],
        },
        "leaderboard": results,
    }


def get_run_detail(db: Session, run_id: int) -> dict[str, Any]:
    run = db.query(BacktestRun).filter(BacktestRun.id == run_id).first()
    if not run:
        raise ValueError("未找到对应回测记录")
    details = (
        db.query(BacktestDetail)
        .filter(BacktestDetail.run_id == run.id)
        .order_by(BacktestDetail.draw_number.desc())
        .limit(120)
        .all()
    )
    meta_map = {m["id"]: m for m in list_strategy_metadata(include_private=True)}
    meta = meta_map.get(run.strategy_id, {"name": run.strategy_id, "category": "stat", "tagline": ""})
    return {
        **_serialize_run_summary(run, from_cache=True),
        "name": meta["name"],
        "category": meta["category"],
        "tagline": meta["tagline"],
        "details": [
            {
                "draw_number": d.draw_number,
                "scheme_type": d.scheme_type,
                "ticket": json.loads(d.ticket_json),
                "actual_front": json.loads(d.actual_front_json),
                "actual_back": json.loads(d.actual_back_json),
                "cost": d.cost,
                "bets": d.bets,
                "best_front_hits": d.best_front_hits,
                "best_back_hits": d.best_back_hits,
                "prize_name": d.prize_name,
                "prize_amount": d.prize_amount,
            }
            for d in details
        ],
    }


def list_backtest_cache(
    db: Session,
    lottery_type: str | None = None,
    budget: int | None = None,
    limit: int = 40,
) -> list[dict[str, Any]]:
    q = db.query(BacktestRun)
    if lottery_type:
        q = q.filter(BacktestRun.lottery_type == lottery_type)
    if budget:
        q = q.filter(BacktestRun.budget == budget)
    rows = q.order_by(BacktestRun.created_at.desc()).limit(limit).all()
    meta_map = {m["id"]: m for m in list_strategy_metadata(include_private=True)}
    return [
        {
            "id": r.id,
            "lottery_type": r.lottery_type,
            "strategy_id": r.strategy_id,
            "strategy_name": meta_map.get(r.strategy_id, {}).get("name", r.strategy_id),
            "category": meta_map.get(r.strategy_id, {}).get("category", "stat"),
            "window_size": r.window_size,
            "budget": r.budget,
            "play_mode": r.play_mode,
            "is_append": r.is_append,
            "start_issue": r.start_issue,
            "end_issue": r.end_issue,
            "total_cost": r.total_cost,
            "total_prize": r.total_prize,
            "roi": r.roi,
            "win_rate": r.win_rate,
            "duration_ms": r.duration_ms,
            "created_at": r.created_at.isoformat(timespec="seconds") if r.created_at else None,
        }
        for r in rows
    ]


# ─────────────────── Next-Draw Ensemble Prediction Workbench ───────────────────

def _infer_next_issue(latest_issue: str) -> str:
    digits = "".join(ch for ch in latest_issue if ch.isdigit())
    if not digits:
        return "NEXT"
    return str(int(digits) + 1).zfill(len(digits))


def predict_next_draw(
    db: Session,
    lottery_type: str = "ssq",
    strategy_ids: list[str] | None = None,
    weights: dict[str, float] | None = None,
    budget: int = 20,
    play_mode: str = "auto",
    is_append: bool = False,
    lock_front: list[int] | None = None,
    kill_front: list[int] | None = None,
    lock_back: list[int] | None = None,
    kill_back: list[int] | None = None,
) -> dict[str, Any]:
    """Run single or weighted Ensemble next-draw prediction with Lock/Kill constraints & WuXing/Bagua insights."""
    cfg = get_game_config(lottery_type)
    draws_desc, total_all = _load_draws_desc(db, lottery_type, None)
    if total_all == 0:
        raise ValueError("本地数据库暂无历史数据")
    draws_asc = list(reversed(draws_desc))

    latest_issue = draws_asc[-1]["draw_number"]
    next_issue = _infer_next_issue(latest_issue)
    sched = get_next_draw_info(lottery_type)
    next_draw_date = (
        datetime.fromisoformat(sched["next_draw_at"]).date()
        if sched.get("next_draw_at")
        else date.today()
    )
    target_meta = {"draw_number": next_issue, "draw_date": next_draw_date}

    chosen_ids = [s for s in (strategy_ids or ["markov", "quant4", "wuxing", "bagua"]) if s in STRATEGY_MAP]
    if not chosen_ids:
        chosen_ids = ["markov", "quant4"]

    w_map = {sid: max(0.1, float((weights or {}).get(sid, 1.0))) for sid in chosen_ids}
    w_sum = sum(w_map.values())

    f_agg = {n: 0.0 for n in range(1, cfg.front_range + 1)}
    b_agg = {n: 0.0 for n in range(1, cfg.back_range + 1)}
    f_reasons: dict[int, list[str]] = {n: [] for n in range(1, cfg.front_range + 1)}
    b_reasons: dict[int, list[str]] = {n: [] for n in range(1, cfg.back_range + 1)}
    mystic_insights: dict[str, Any] = {}
    strategy_summaries: list[dict[str, Any]] = []

    for sid in chosen_ids:
        strat = STRATEGY_MAP[sid]
        res = strat.score(draws_asc, cfg, target_meta)
        w = w_map[sid] / w_sum

        for item in res["front"]:
            f_agg[item["number"]] += item["score"] * w
        for item in res["back"]:
            b_agg[item["number"]] += item["score"] * w

        # Tag top-8 front & top-4 back reasons per strategy
        for item in res["front"][:8]:
            if item.get("reason"):
                f_reasons[item["number"]].append(f"{strat.name}: {item['reason']}")
        for item in res["back"][:4]:
            if item.get("reason"):
                b_reasons[item["number"]].append(f"{strat.name}: {item['reason']}")

        if sid in ("wuxing", "bagua", "zodiac", "tarot"):
            mystic_insights[sid] = res.get("meta") or {}

        strategy_summaries.append(
            {
                "id": sid,
                "name": strat.name,
                "category": strat.category,
                "weight": round(w_map[sid], 2),
                "top_front": [x["number"] for x in res["front"][: cfg.front_pick]],
                "top_back": [x["number"] for x in res["back"][: cfg.back_pick]],
                "meta": res.get("meta") or {},
            }
        )

    # Apply Lock Dan & Kill Ball user constraints
    lf = set(lock_front or [])
    kf = set(kill_front or []) - lf
    lb = set(lock_back or [])
    kb = set(kill_back or []) - lb

    front_ranked = []
    for n in range(1, cfg.front_range + 1):
        if n in kf:
            continue
        sc = f_agg[n] + (200.0 if n in lf else 0.0)
        front_ranked.append(
            {
                "number": n,
                "score": round(f_agg[n], 2),
                "sort_score": sc,
                "locked": n in lf,
                "reasons": f_reasons[n][:3],
            }
        )
    front_ranked.sort(key=lambda x: (-x["sort_score"], x["number"]))

    back_ranked = []
    for n in range(1, cfg.back_range + 1):
        if n in kb:
            continue
        sc = b_agg[n] + (200.0 if n in lb else 0.0)
        back_ranked.append(
            {
                "number": n,
                "score": round(b_agg[n], 2),
                "sort_score": sc,
                "locked": n in lb,
                "reasons": b_reasons[n][:3],
            }
        )
    back_ranked.sort(key=lambda x: (-x["sort_score"], x["number"]))

    # Construct budget-fitted preview ticket
    eff_append = bool(is_append and cfg.supports_append)
    ticket_preview = build_ticket_for_budget(
        front_ranked,
        back_ranked,
        cfg,
        budget=budget,
        play_mode=play_mode,
        is_append=eff_append,
    )

    return {
        "lottery_type": lottery_type,
        "based_on_issue": latest_issue,
        "target_issue": next_issue,
        "target_draw_date": next_draw_date.isoformat(),
        "selected_strategies": chosen_ids,
        "budget": budget,
        "play_mode": play_mode,
        "is_append": eff_append,
        "front_scores": [
            {k: v for k, v in x.items() if k != "sort_score"} for x in front_ranked
        ],
        "back_scores": [
            {k: v for k, v in x.items() if k != "sort_score"} for x in back_ranked
        ],
        "strategy_summaries": strategy_summaries,
        "mystic_insights": mystic_insights,
        "ticket_preview": ticket_preview,
    }


def get_fortune_reading(
    db: Session,
    lottery_type: str = "ssq",
    user_zodiac: str = "scorpio",
    tarot_seed: str | None = None,
) -> dict[str, Any]:
    """Interactive personal Zodiac horoscope + 3-card Major Arcana Tarot reading with lucky tickets."""
    cfg = get_game_config(lottery_type)
    draws_desc, total_all = _load_draws_desc(db, lottery_type, None)
    if total_all == 0:
        raise ValueError("本地数据库暂无历史数据")
    draws_asc = list(reversed(draws_desc))

    latest_issue = draws_asc[-1]["draw_number"]
    next_issue = _infer_next_issue(latest_issue)
    sched = get_next_draw_info(lottery_type)
    next_draw_date = (
        datetime.fromisoformat(sched["next_draw_at"]).date()
        if sched.get("next_draw_at")
        else date.today()
    )

    wx_res = STRATEGY_MAP["wuxing"].score(
        draws_asc,
        cfg,
        {"draw_number": next_issue, "draw_date": next_draw_date},
    )
    bg_res = STRATEGY_MAP["bagua"].score(
        draws_asc,
        cfg,
        {"draw_number": next_issue, "draw_date": next_draw_date},
    )
    z_res = STRATEGY_MAP["zodiac"].score(
        draws_asc,
        cfg,
        {"draw_number": next_issue, "draw_date": next_draw_date, "user_zodiac": user_zodiac},
    )
    t_res = STRATEGY_MAP["tarot"].score(
        draws_asc,
        cfg,
        {"draw_number": next_issue, "draw_date": next_draw_date, "tarot_seed": tarot_seed},
    )

    def _pack_section(res: dict[str, Any]) -> dict[str, Any]:
        lf = sorted(x["number"] for x in res["front"][: cfg.front_pick])
        lb = sorted(x["number"] for x in res["back"][: cfg.back_pick])
        return {
            "meta": res.get("meta") or {},
            "lucky_front": lf,
            "lucky_back": lb,
            "top_front": [
                {"number": x["number"], "score": x["score"], "reason": x.get("reason", "")}
                for x in res["front"][:8]
            ],
            "top_back": [
                {"number": x["number"], "score": x["score"], "reason": x.get("reason", "")}
                for x in res["back"][:4]
            ],
            "ticket": {
                "scheme_type": "single",
                "bets": 1,
                "cost": cfg.base_price,
                "tickets": [{"front": lf, "back": lb}],
            },
        }

    all_signs = [
        {
            "id": z["id"],
            "name": z["name"],
            "symbol": z["symbol"],
            "element": z["element"],
            "ruler": z["ruler"],
            "date_range": f"{z['start'][0]}.{z['start'][1]:02d}-{z['end'][0]}.{z['end'][1]:02d}",
            "color": z["color"],
        }
        for z in ZODIAC_SIGNS
    ]

    tarot_section = _pack_section(t_res)
    tarot_section["is_custom_shuffle"] = bool(tarot_seed)
    tarot_section["tarot_seed"] = tarot_seed or "fixed"

    return {
        "lottery_type": lottery_type,
        "based_on_issue": latest_issue,
        "target_issue": next_issue,
        "target_draw_date": next_draw_date.isoformat(),
        "all_signs": all_signs,
        "wuxing": _pack_section(wx_res),
        "bagua": _pack_section(bg_res),
        "zodiac": _pack_section(z_res),
        "tarot": tarot_section,
    }
