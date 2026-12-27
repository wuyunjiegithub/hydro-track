"""Two-layer persistent backtest caching models (budget-independent scores + budget-specific runs)."""

from datetime import datetime

from sqlalchemy import Boolean, DateTime, Float, ForeignKey, Index, Integer, String, Text, UniqueConstraint, func
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base


class StrategyScore(Base):
    """Layer 1 cache: per-strategy historical number scores independent of budget."""

    __tablename__ = "strategy_scores"
    __table_args__ = (
        UniqueConstraint(
            "lottery_type",
            "strategy_id",
            "params_hash",
            "draw_number",
            name="uq_strategy_scores_key",
        ),
        Index("ix_strategy_scores_lookup", "lottery_type", "strategy_id", "params_hash"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    lottery_type: Mapped[str] = mapped_column(String(8), nullable=False)
    strategy_id: Mapped[str] = mapped_column(String(32), nullable=False)
    params_hash: Mapped[str] = mapped_column(String(32), default="default", nullable=False)
    draw_number: Mapped[str] = mapped_column(String(16), nullable=False)
    front_scores_json: Mapped[str] = mapped_column(Text, nullable=False)
    back_scores_json: Mapped[str] = mapped_column(Text, nullable=False)
    meta_json: Mapped[str] = mapped_column(Text, default="{}", nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, server_default=func.now(), nullable=False)


class BacktestRun(Base):
    """Layer 2 cache: persisted backtest summary keyed by budget, play mode, and window."""

    __tablename__ = "backtest_runs"
    __table_args__ = (
        UniqueConstraint(
            "lottery_type",
            "strategy_id",
            "params_hash",
            "window_size",
            "budget",
            "play_mode",
            "is_append",
            "end_issue",
            name="uq_backtest_runs_fingerprint",
        ),
        Index("ix_backtest_runs_query", "lottery_type", "budget", "window_size"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    lottery_type: Mapped[str] = mapped_column(String(8), nullable=False)
    strategy_id: Mapped[str] = mapped_column(String(32), nullable=False)
    params_hash: Mapped[str] = mapped_column(String(32), default="default", nullable=False)
    window_size: Mapped[int] = mapped_column(Integer, nullable=False)
    budget: Mapped[int] = mapped_column(Integer, nullable=False)  # 2 ~ 500
    play_mode: Mapped[str] = mapped_column(String(24), nullable=False)  # auto | single | compound | dantuo | back_compound
    is_append: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    start_issue: Mapped[str] = mapped_column(String(16), nullable=False)
    end_issue: Mapped[str] = mapped_column(String(16), nullable=False)
    tested_periods: Mapped[int] = mapped_column(Integer, default=0, nullable=False)

    total_cost: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    total_prize: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    roi: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    win_periods: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    win_rate: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    avg_front_hits: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    avg_back_hits: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    max_losing_streak: Mapped[int] = mapped_column(Integer, default=0, nullable=False)

    prize_breakdown_json: Mapped[str] = mapped_column(Text, default="{}", nullable=False)
    equity_curve_json: Mapped[str] = mapped_column(Text, default="[]", nullable=False)
    duration_ms: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, server_default=func.now(), nullable=False)


class BacktestDetail(Base):
    """Per-period backtest audit row for drill-down inspection."""

    __tablename__ = "backtest_details"
    __table_args__ = (Index("ix_backtest_details_run", "run_id", "draw_number"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    run_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("backtest_runs.id", ondelete="CASCADE"), nullable=False
    )
    draw_number: Mapped[str] = mapped_column(String(16), nullable=False)
    scheme_type: Mapped[str] = mapped_column(String(24), nullable=False)
    ticket_json: Mapped[str] = mapped_column(Text, nullable=False)
    actual_front_json: Mapped[str] = mapped_column(Text, nullable=False)
    actual_back_json: Mapped[str] = mapped_column(Text, nullable=False)
    cost: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    bets: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    best_front_hits: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    best_back_hits: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    prize_name: Mapped[str] = mapped_column(String(32), default="", nullable=False)
    prize_amount: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
