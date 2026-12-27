"""2026 official prize calculation engine for SSQ (6 tiers) and DLT (7 tiers)."""

from math import comb
from typing import Any

from app.config import DLT_PRIZES, SSQ_PRIZES, get_game_config


def calc_single_prize(
    front_hits: int,
    back_hits: int,
    lottery_type: str,
    is_append: bool = False,
    actual_first_prize: int = 0,
    actual_second_prize: int = 0,
) -> dict[str, Any]:
    """Calculate prize name and amount for a single bet given (front_hits, back_hits)."""
    table = DLT_PRIZES if lottery_type == "dlt" else SSQ_PRIZES
    info = table.get((front_hits, back_hits))
    if not info:
        return {"name": "", "amount": 0, "base_amount": 0, "append_amount": 0}

    name, base = info
    if name == "一等奖" and actual_first_prize > 0:
        base = actual_first_prize
    elif name == "二等奖" and actual_second_prize > 0:
        base = actual_second_prize

    append_amount = 0
    if is_append and lottery_type == "dlt":
        if name in ("一等奖", "二等奖"):
            append_amount = int(base * 0.8)

    return {
        "name": name,
        "base_amount": base,
        "append_amount": append_amount,
        "amount": base + append_amount,
    }


def calc_compound_prize(
    selected_front: set[int],
    selected_back: set[int],
    actual_front: set[int],
    actual_back: set[int],
    lottery_type: str,
    is_append: bool = False,
    actual_first_prize: int = 0,
    actual_second_prize: int = 0,
) -> dict[str, Any]:
    """Exact combinatorial prize breakdown for a single or compound ticket."""
    cfg = get_game_config(lottery_type)
    fp, bp = cfg.front_pick, cfg.back_pick

    sf = len(selected_front)
    sb = len(selected_back)
    if sf < fp or sb < bp:
        return {
            "total_amount": 0,
            "best_prize_name": "",
            "best_prize_amount": 0,
            "front_hits": len(selected_front & actual_front),
            "back_hits": len(selected_back & actual_back),
            "breakdown": {},
        }

    hit_f = len(selected_front & actual_front)
    miss_f = sf - hit_f
    hit_b = len(selected_back & actual_back)
    miss_b = sb - hit_b

    total_amount = 0
    best_name = ""
    best_amount = 0
    breakdown: dict[str, dict[str, int]] = {}

    for kf in range(max(0, fp - miss_f), min(fp, hit_f) + 1):
        ways_f = comb(hit_f, kf) * comb(miss_f, fp - kf)
        if ways_f == 0:
            continue
        for kb in range(max(0, bp - miss_b), min(bp, hit_b) + 1):
            ways_b = comb(hit_b, kb) * comb(miss_b, bp - kb)
            if ways_b == 0:
                continue
            prize = calc_single_prize(
                kf,
                kb,
                lottery_type,
                is_append=is_append,
                actual_first_prize=actual_first_prize,
                actual_second_prize=actual_second_prize,
            )
            if not prize["name"]:
                continue
            ways = ways_f * ways_b
            amt = ways * prize["amount"]
            total_amount += amt
            entry = breakdown.setdefault(prize["name"], {"count": 0, "amount": 0})
            entry["count"] += ways
            entry["amount"] += amt
            if prize["amount"] > best_amount:
                best_amount = prize["amount"]
                best_name = prize["name"]

    return {
        "total_amount": total_amount,
        "best_prize_name": best_name,
        "best_prize_amount": best_amount,
        "front_hits": hit_f,
        "back_hits": hit_b,
        "breakdown": breakdown,
    }


def calc_dantuo_prize(
    front_dan: set[int],
    front_tuo: set[int],
    back_dan: set[int],
    back_tuo: set[int],
    actual_front: set[int],
    actual_back: set[int],
    lottery_type: str,
    is_append: bool = False,
    actual_first_prize: int = 0,
    actual_second_prize: int = 0,
) -> dict[str, Any]:
    """Exact combinatorial prize breakdown for any dan-tuo (or compound when dan is empty) ticket."""
    cfg = get_game_config(lottery_type)
    fp, bp = cfg.front_pick, cfg.back_pick

    need_f = fp - len(front_dan)
    need_b = bp - len(back_dan)
    if (
        need_f < 0
        or need_b < 0
        or len(front_tuo) < need_f
        or len(back_tuo) < need_b
        or (front_dan & front_tuo)
        or (back_dan & back_tuo)
    ):
        return {
            "total_amount": 0,
            "best_prize_name": "",
            "best_prize_amount": 0,
            "best_front_hits": 0,
            "best_back_hits": 0,
            "dan_front_hits": len(front_dan & actual_front),
            "tuo_front_hits": len(front_tuo & actual_front),
            "back_hits": len((back_dan | back_tuo) & actual_back),
            "breakdown": {},
        }

    hit_df = len(front_dan & actual_front)
    hit_tf = len(front_tuo & actual_front)
    miss_tf = len(front_tuo) - hit_tf

    hit_db = len(back_dan & actual_back)
    hit_tb = len(back_tuo & actual_back)
    miss_tb = len(back_tuo) - hit_tb

    best_front_hits = hit_df + min(need_f, hit_tf)
    best_back_hits = hit_db + min(need_b, hit_tb)

    total_amount = 0
    best_name = ""
    best_amount = 0
    breakdown: dict[str, dict[str, int]] = {}

    for kf_tuo in range(max(0, need_f - miss_tf), min(need_f, hit_tf) + 1):
        ways_f = comb(hit_tf, kf_tuo) * comb(miss_tf, need_f - kf_tuo)
        if ways_f == 0:
            continue
        for kb_tuo in range(max(0, need_b - miss_tb), min(need_b, hit_tb) + 1):
            ways_b = comb(hit_tb, kb_tuo) * comb(miss_tb, need_b - kb_tuo)
            if ways_b == 0:
                continue
            prize = calc_single_prize(
                hit_df + kf_tuo,
                hit_db + kb_tuo,
                lottery_type,
                is_append=is_append,
                actual_first_prize=actual_first_prize,
                actual_second_prize=actual_second_prize,
            )
            if not prize["name"]:
                continue
            ways = ways_f * ways_b
            amt = ways * prize["amount"]
            total_amount += amt
            entry = breakdown.setdefault(prize["name"], {"count": 0, "amount": 0})
            entry["count"] += ways
            entry["amount"] += amt
            if prize["amount"] > best_amount:
                best_amount = prize["amount"]
                best_name = prize["name"]

    return {
        "total_amount": total_amount,
        "best_prize_name": best_name,
        "best_prize_amount": best_amount,
        "best_front_hits": best_front_hits,
        "best_back_hits": best_back_hits,
        "dan_front_hits": hit_df,
        "tuo_front_hits": hit_tf,
        "back_hits": len((back_dan | back_tuo) & actual_back),
        "breakdown": breakdown,
    }
