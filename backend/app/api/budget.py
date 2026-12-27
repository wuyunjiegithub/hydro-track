"""Budget evaluator (2~500 RMB), Custom Ticket Builder & Virtual Betting Sandbox API routes."""

from typing import Any, Literal

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.database import get_db
from app.models.ticket import VirtualTicket
from app.services.budget_engine import (
    create_virtual_ticket,
    evaluate_budget_plans,
    evaluate_custom_ticket,
    get_virtual_ledger,
    settle_pending_tickets,
)

router = APIRouter(prefix="/budget", tags=["budget"])


class BudgetEvaluateRequest(BaseModel):
    lottery_type: Literal["ssq", "dlt"] = "ssq"
    budget: int = Field(20, ge=2, le=500)
    strategy_ids: list[str] = Field(default_factory=lambda: ["markov", "quant4", "wuxing", "bagua"])
    risk_level: Literal["conservative", "balanced", "aggressive"] = "balanced"
    is_append: bool = False
    with_backtest: bool = True
    backtest_window: int = Field(100, ge=30, le=300)
    include_private: bool = False
    lock_front: list[int] = Field(default_factory=list)
    kill_front: list[int] = Field(default_factory=list)


class CustomEvaluateRequest(BaseModel):
    lottery_type: Literal["ssq", "dlt"] = "ssq"
    play_mode: Literal["compound", "dantuo"] = "compound"
    front_dan: list[int] = Field(default_factory=list)
    front_tuo: list[int] = Field(default_factory=list)
    back_dan: list[int] = Field(default_factory=list)
    back_tuo: list[int] = Field(default_factory=list)
    is_append: bool = False
    budget_limit: int = Field(500, ge=2, le=500)
    run_history_scan: bool = False


class CreateTicketRequest(BaseModel):
    lottery_type: Literal["ssq", "dlt"] = "ssq"
    target_issue: str
    source_tag: str = "budget"
    play_mode: str = "single"
    is_append: bool = False
    ticket: dict[str, Any]
    bets: int = Field(..., ge=1)
    cost: int = Field(..., ge=2)
    note: str = ""


@router.post("/evaluate")
def api_evaluate_budget(req: BudgetEvaluateRequest, db: Session = Depends(get_db)):
    try:
        return evaluate_budget_plans(
            db,
            lottery_type=req.lottery_type,
            budget=req.budget,
            strategy_ids=req.strategy_ids,
            risk_level=req.risk_level,
            is_append=req.is_append,
            with_backtest=req.with_backtest,
            backtest_window=req.backtest_window,
            include_private=req.include_private,
            lock_front=req.lock_front,
            kill_front=req.kill_front,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.post("/custom-evaluate")
def api_custom_evaluate(req: CustomEvaluateRequest, db: Session = Depends(get_db)):
    return evaluate_custom_ticket(
        db,
        lottery_type=req.lottery_type,
        play_mode=req.play_mode,
        front_dan=req.front_dan,
        front_tuo=req.front_tuo,
        back_dan=req.back_dan,
        back_tuo=req.back_tuo,
        is_append=req.is_append,
        budget_limit=req.budget_limit,
        run_history_scan=req.run_history_scan,
    )


@router.get("/tickets")
def api_get_ledger(
    lottery_type: Literal["ssq", "dlt"] | None = Query(None),
    db: Session = Depends(get_db),
):
    return get_virtual_ledger(db, lottery_type=lottery_type)


@router.post("/tickets")
def api_create_ticket(req: CreateTicketRequest, db: Session = Depends(get_db)):
    return create_virtual_ticket(
        db,
        lottery_type=req.lottery_type,
        target_issue=req.target_issue,
        source_tag=req.source_tag,
        play_mode=req.play_mode,
        is_append=req.is_append,
        ticket_payload=req.ticket,
        bets=req.bets,
        cost=req.cost,
        note=req.note,
    )


@router.post("/tickets/settle")
def api_settle_tickets(
    lottery_type: Literal["ssq", "dlt"] | None = Query(None),
    db: Session = Depends(get_db),
):
    settled = settle_pending_tickets(db, lottery_type=lottery_type)
    return {"success": True, "settled_count": settled}


@router.delete("/tickets/{ticket_id}")
def api_delete_ticket(ticket_id: int, db: Session = Depends(get_db)):
    row = db.query(VirtualTicket).filter(VirtualTicket.id == ticket_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="虚拟票据不存在")
    db.delete(row)
    db.commit()
    return {"success": True, "deleted_id": ticket_id}
