"""Virtual betting sandbox and custom ticket builder ledger model."""

from datetime import datetime

from sqlalchemy import Boolean, DateTime, Index, Integer, String, Text, func
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base


class VirtualTicket(Base):
    __tablename__ = "virtual_tickets"
    __table_args__ = (Index("ix_virtual_tickets_lookup", "lottery_type", "status", "target_issue"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    lottery_type: Mapped[str] = mapped_column(String(8), nullable=False)
    target_issue: Mapped[str] = mapped_column(String(16), nullable=False)
    source_tag: Mapped[str] = mapped_column(String(32), default="custom", nullable=False)  # custom | strategy | private
    play_mode: Mapped[str] = mapped_column(String(24), nullable=False)  # single | compound | dantuo
    is_append: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    ticket_json: Mapped[str] = mapped_column(Text, nullable=False)
    bets: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    cost: Mapped[int] = mapped_column(Integer, default=2, nullable=False)

    status: Mapped[str] = mapped_column(String(16), default="pending", nullable=False)  # pending | settled
    prize_name: Mapped[str] = mapped_column(String(32), default="", nullable=False)
    prize_amount: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    note: Mapped[str] = mapped_column(String(255), default="", nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, server_default=func.now(), nullable=False)
    settled_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
