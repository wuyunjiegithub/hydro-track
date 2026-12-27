"""Unified historical lottery draw model with precomputed analytical features."""

from datetime import date, datetime

from sqlalchemy import Date, DateTime, Index, Integer, String, Text, UniqueConstraint, func
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base


class Draw(Base):
    __tablename__ = "draws"
    __table_args__ = (
        UniqueConstraint("lottery_type", "draw_number", name="uq_draws_type_number"),
        Index("ix_draws_type_date", "lottery_type", "draw_date"),
        Index("ix_draws_type_number_desc", "lottery_type", "draw_number"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    lottery_type: Mapped[str] = mapped_column(String(8), nullable=False, index=True)  # "ssq" | "dlt"
    draw_number: Mapped[str] = mapped_column(String(16), nullable=False)
    draw_date: Mapped[date] = mapped_column(Date, nullable=False)

    # Individual ball columns for fast SQL filtering & indexing
    front_1: Mapped[int] = mapped_column(Integer, nullable=False)
    front_2: Mapped[int] = mapped_column(Integer, nullable=False)
    front_3: Mapped[int] = mapped_column(Integer, nullable=False)
    front_4: Mapped[int] = mapped_column(Integer, nullable=False)
    front_5: Mapped[int] = mapped_column(Integer, nullable=False)
    front_6: Mapped[int | None] = mapped_column(Integer, nullable=True)  # SSQ only

    back_1: Mapped[int] = mapped_column(Integer, nullable=False)
    back_2: Mapped[int | None] = mapped_column(Integer, nullable=True)  # DLT only

    # JSON arrays for convenience
    front_numbers_json: Mapped[str] = mapped_column(Text, nullable=False)
    back_numbers_json: Mapped[str] = mapped_column(Text, nullable=False)

    # Financial & prize pool fields (real amounts for accurate ROI backtesting)
    sales_amount: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    prize_pool: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    first_prize_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    first_prize_amount: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    second_prize_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    second_prize_amount: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    third_prize_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    third_prize_amount: Mapped[int] = mapped_column(Integer, default=0, nullable=False)

    # Precomputed pattern & calendar features (accelerates stats, 3D, and WuXing/Bagua)
    sum_val: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    span_val: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    odd_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    big_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    ac_val: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    consecutive_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    repeat_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    zone_ratio: Mapped[str] = mapped_column(String(16), default="", nullable=False)
    ganzhi_day: Mapped[str] = mapped_column(String(8), default="", nullable=False)
    wuxing_day: Mapped[str] = mapped_column(String(8), default="", nullable=False)

    data_source: Mapped[str] = mapped_column(String(32), default="", nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, server_default=func.now(), nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime, server_default=func.now(), onupdate=func.now(), nullable=False
    )
