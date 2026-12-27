"""Algorithm Arena, two-layer SQLite backtest cache, and Next-Draw Ensemble Prediction routes."""

from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.database import get_db
from app.models.backtest import BacktestRun
from app.services.algorithm_explainer import explain_strategy
from app.services.algorithms import list_strategy_metadata
from app.services.backtest_engine import (
    get_fortune_reading,
    get_run_detail,
    list_backtest_cache,
    predict_next_draw,
    run_arena_leaderboard,
)

router = APIRouter(prefix="/arena", tags=["arena"])


class LeaderboardRequest(BaseModel):
    lottery_type: Literal["ssq", "dlt"] = "ssq"
    window_size: int = Field(100, ge=10, le=300)
    budget: int = Field(20, ge=2, le=500)
    play_mode: Literal["auto", "single", "compound", "dantuo", "back_compound"] = "auto"
    is_append: bool = False
    include_private: bool = False
    force_recompute: bool = False


class PredictRequest(BaseModel):
    lottery_type: Literal["ssq", "dlt"] = "ssq"
    strategy_ids: list[str] = Field(default_factory=lambda: ["markov", "quant4", "wuxing", "bagua"])
    weights: dict[str, float] = Field(default_factory=dict)
    budget: int = Field(20, ge=2, le=500)
    play_mode: Literal["auto", "single", "compound", "dantuo", "back_compound"] = "auto"
    is_append: bool = False
    lock_front: list[int] = Field(default_factory=list)
    kill_front: list[int] = Field(default_factory=list)
    lock_back: list[int] = Field(default_factory=list)
    kill_back: list[int] = Field(default_factory=list)


class FortuneRequest(BaseModel):
    lottery_type: Literal["ssq", "dlt"] = "ssq"
    user_zodiac: str = "scorpio"
    tarot_seed: str | None = None


@router.get("/strategies")
def api_list_strategies(include_private: bool = Query(False)):
    return {"strategies": list_strategy_metadata(include_private=include_private)}


@router.get("/explain/{strategy_id}")
def api_explain_strategy(
    strategy_id: str,
    lottery_type: Literal["ssq", "dlt"] = Query("ssq"),
    db: Session = Depends(get_db),
):
    try:
        return explain_strategy(db, strategy_id=strategy_id, lottery_type=lottery_type)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.post("/leaderboard")
def api_arena_leaderboard(req: LeaderboardRequest, db: Session = Depends(get_db)):
    try:
        return run_arena_leaderboard(
            db,
            lottery_type=req.lottery_type,
            window_size=req.window_size,
            budget=req.budget,
            play_mode=req.play_mode,
            is_append=req.is_append,
            include_private=req.include_private,
            force_recompute=req.force_recompute,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.get("/run/{run_id}")
def api_run_detail(run_id: int, db: Session = Depends(get_db)):
    try:
        return get_run_detail(db, run_id)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@router.get("/cache")
def api_list_cache(
    lottery_type: Literal["ssq", "dlt"] | None = Query(None),
    budget: int | None = Query(None, ge=2, le=500),
    limit: int = Query(40, ge=1, le=200),
    db: Session = Depends(get_db),
):
    return list_backtest_cache(db, lottery_type=lottery_type, budget=budget, limit=limit)


@router.delete("/cache/{run_id}")
def api_delete_cache(run_id: int, db: Session = Depends(get_db)):
    run = db.query(BacktestRun).filter(BacktestRun.id == run_id).first()
    if not run:
        raise HTTPException(status_code=404, detail="缓存记录不存在")
    db.delete(run)
    db.commit()
    return {"success": True, "deleted_id": run_id}


@router.post("/predict")
def api_predict_next(req: PredictRequest, db: Session = Depends(get_db)):
    try:
        return predict_next_draw(
            db,
            lottery_type=req.lottery_type,
            strategy_ids=req.strategy_ids,
            weights=req.weights,
            budget=req.budget,
            play_mode=req.play_mode,
            is_append=req.is_append,
            lock_front=req.lock_front,
            kill_front=req.kill_front,
            lock_back=req.lock_back,
            kill_back=req.kill_back,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.post("/fortune")
def api_fortune_reading(req: FortuneRequest, db: Session = Depends(get_db)):
    try:
        return get_fortune_reading(
            db,
            lottery_type=req.lottery_type,
            user_zodiac=req.user_zodiac,
            tarot_seed=req.tarot_seed,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
