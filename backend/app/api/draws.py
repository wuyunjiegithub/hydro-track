"""Historical draws query endpoints."""

import json
import re
from datetime import date
from typing import Any

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.config import get_game_config
from app.database import get_db
from app.models.draw import Draw

router = APIRouter(prefix="/draws", tags=["draws"])


def _serialize_draw(row: Draw, front_pick: int) -> dict[str, Any]:
    return {
        "id": row.id,
        "lottery_type": row.lottery_type,
        "draw_number": row.draw_number,
        "draw_date": row.draw_date.isoformat(),
        "front_numbers": json.loads(row.front_numbers_json),
        "back_numbers": json.loads(row.back_numbers_json),
        "sales_amount": row.sales_amount,
        "prize_pool": row.prize_pool,
        "first_prize_count": row.first_prize_count,
        "first_prize_amount": row.first_prize_amount,
        "second_prize_count": row.second_prize_count,
        "second_prize_amount": row.second_prize_amount,
        "third_prize_count": row.third_prize_count,
        "third_prize_amount": row.third_prize_amount,
        "sum_val": row.sum_val,
        "span_val": row.span_val,
        "odd_count": row.odd_count,
        "odd_even_ratio": f"{row.odd_count}:{front_pick - row.odd_count}",
        "big_count": row.big_count,
        "big_small_ratio": f"{row.big_count}:{front_pick - row.big_count}",
        "ac_val": row.ac_val,
        "consecutive_count": row.consecutive_count,
        "repeat_count": row.repeat_count,
        "zone_ratio": row.zone_ratio,
        "ganzhi_day": row.ganzhi_day,
        "wuxing_day": row.wuxing_day,
        "data_source": row.data_source,
    }


@router.get("/latest")
def get_latest_draws(
    lottery_type: str = Query("ssq", pattern="^(ssq|dlt)$"),
    limit: int = Query(10, ge=1, le=50),
    db: Session = Depends(get_db),
):
    cfg = get_game_config(lottery_type)
    rows = (
        db.query(Draw)
        .filter(Draw.lottery_type == lottery_type)
        .order_by(Draw.draw_number.desc())
        .limit(limit)
        .all()
    )
    return {
        "lottery_type": lottery_type,
        "total": db.query(Draw).filter(Draw.lottery_type == lottery_type).count(),
        "items": [_serialize_draw(r, cfg.front_pick) for r in rows],
    }


@router.get("")
def list_draws(
    lottery_type: str = Query("ssq", pattern="^(ssq|dlt)$"),
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    draw_number: str | None = Query(None),
    date_from: date | None = Query(None),
    date_to: date | None = Query(None),
    include_front: str | None = Query(None, description="Comma-separated front numbers to include, e.g. 7,18"),
    include_back: str | None = Query(None, description="Comma-separated back numbers to include, e.g. 9"),
    sum_min: int | None = Query(None),
    sum_max: int | None = Query(None),
    odd_count: int | None = Query(None),
    db: Session = Depends(get_db),
):
    cfg = get_game_config(lottery_type)
    q = db.query(Draw).filter(Draw.lottery_type == lottery_type)

    if draw_number:
        q = q.filter(Draw.draw_number.contains(draw_number.strip()))
    if date_from:
        q = q.filter(Draw.draw_date >= date_from)
    if date_to:
        q = q.filter(Draw.draw_date <= date_to)
    if sum_min is not None:
        q = q.filter(Draw.sum_val >= sum_min)
    if sum_max is not None:
        q = q.filter(Draw.sum_val <= sum_max)
    if odd_count is not None:
        q = q.filter(Draw.odd_count == odd_count)

    q = q.order_by(Draw.draw_number.desc())

    # Support spaces, English/Chinese commas, dunhao, etc. (e.g. "7 18", "7，18", "7, 18")
    req_front = (
        {int(x) for x in re.findall(r"\d+", include_front)}
        if include_front
        else set()
    )
    req_back = (
        {int(x) for x in re.findall(r"\d+", include_back)}
        if include_back
        else set()
    )

    if req_front or req_back:
        all_rows = q.all()
        matched = []
        for r in all_rows:
            if req_front and not req_front.issubset(set(json.loads(r.front_numbers_json))):
                continue
            if req_back and not req_back.issubset(set(json.loads(r.back_numbers_json))):
                continue
            matched.append(r)
        total = len(matched)
        start = (page - 1) * page_size
        page_rows = matched[start : start + page_size]
    else:
        total = q.count()
        page_rows = q.offset((page - 1) * page_size).limit(page_size).all()

    return {
        "lottery_type": lottery_type,
        "total": total,
        "page": page,
        "page_size": page_size,
        "total_pages": max(1, (total + page_size - 1) // page_size),
        "items": [_serialize_draw(r, cfg.front_pick) for r in page_rows],
    }
