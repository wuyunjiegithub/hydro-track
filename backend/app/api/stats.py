"""Statistics, combination co-occurrence, partner explorer, trend & prize-check API routes."""

import re
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.database import get_db
from app.services.stats import (
    check_history_prize,
    get_combo_stats,
    get_partner_analysis,
    get_single_stats,
    get_trend_matrix,
)
from app.services.three_lab import get_3d_lab_dataset

router = APIRouter(prefix="/stats", tags=["stats"])


class PartnerRequest(BaseModel):
    lottery_type: Literal["ssq", "dlt"] = "ssq"
    selected_front: list[int] = Field(default_factory=list)
    periods: int | None = 100


class PrizeCheckRequest(BaseModel):
    lottery_type: Literal["ssq", "dlt"] = "ssq"
    front_numbers: list[int]
    back_numbers: list[int]
    is_append: bool = False


@router.get("/single")
def api_single_stats(
    lottery_type: Literal["ssq", "dlt"] = Query("ssq"),
    periods: int | None = Query(100, ge=0, le=10000, description="0 or omit means all history"),
    db: Session = Depends(get_db),
):
    return get_single_stats(db, lottery_type=lottery_type, periods=periods or None)


@router.get("/combos")
def api_combo_stats(
    lottery_type: Literal["ssq", "dlt"] = Query("ssq"),
    size: int = Query(2, ge=2, le=6),
    zone: Literal["front", "back", "cross"] = Query("front"),
    periods: int | None = Query(100, ge=0, le=10000),
    sort_by: Literal["count", "miss"] = Query("count"),
    sort_order: Literal["desc", "asc"] = Query("desc"),
    include_zero: bool = Query(False),
    filter_numbers: str | None = Query(None, description="Comma-separated numbers, e.g. 7,18"),
    filter_back: str | None = Query(None, description="Optional comma-separated back numbers for cross zone"),
    page: int = Query(1, ge=1),
    page_size: int = Query(30, ge=5, le=100),
    db: Session = Depends(get_db),
):
    filters = (
        [int(x) for x in re.findall(r"\d+", filter_numbers)]
        if filter_numbers
        else None
    )
    back_filters = (
        [int(x) for x in re.findall(r"\d+", filter_back)]
        if filter_back
        else None
    )
    return get_combo_stats(
        db,
        lottery_type=lottery_type,
        size=size,
        zone=zone,
        periods=periods or None,
        sort_by=sort_by,
        sort_order=sort_order,
        include_zero=include_zero,
        filter_numbers=filters,
        filter_back=back_filters,
        page=page,
        page_size=page_size,
    )


@router.post("/partners")
def api_partner_analysis(
    req: PartnerRequest,
    db: Session = Depends(get_db),
):
    return get_partner_analysis(
        db,
        lottery_type=req.lottery_type,
        selected_front=req.selected_front,
        periods=req.periods or None,
    )


@router.get("/trend")
def api_trend_matrix(
    lottery_type: Literal["ssq", "dlt"] = Query("ssq"),
    periods: int = Query(50, ge=10, le=200),
    db: Session = Depends(get_db),
):
    return get_trend_matrix(db, lottery_type=lottery_type, periods=periods)


@router.post("/prize-check")
def api_prize_check(
    req: PrizeCheckRequest,
    db: Session = Depends(get_db),
):
    try:
        return check_history_prize(
            db,
            lottery_type=req.lottery_type,
            front_numbers=req.front_numbers,
            back_numbers=req.back_numbers,
            is_append=req.is_append,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.get("/3d-dataset")
def api_3d_dataset(
    lottery_type: Literal["ssq", "dlt"] = Query("ssq"),
    periods: int | None = Query(100, ge=0, le=10000),
    db: Session = Depends(get_db),
):
    try:
        return get_3d_lab_dataset(db, lottery_type=lottery_type, periods=periods or None)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
