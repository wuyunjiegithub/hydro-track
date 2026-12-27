"""21:30 draw-day scheduler with stepped retries and next-draw countdown calculator."""

import logging
from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo

from apscheduler.schedulers.background import BackgroundScheduler

from app.config import GAME_CONFIGS, get_game_config
from app.database import SessionLocal
from app.models.draw import Draw
from app.services.scraper import sync_lottery

logger = logging.getLogger("lottolab.scheduler")

CN_TZ = ZoneInfo("Asia/Shanghai")

# Stepped retry offsets (minutes after 21:30): 21:33, 21:38, 21:45, 22:00, 22:30
RETRY_SCHEDULE_MINUTES = (3, 8, 15, 30, 60)

scheduler = BackgroundScheduler(timezone=CN_TZ)


def _has_today_draw(lottery_type: str, target_date: date) -> bool:
    db = SessionLocal()
    try:
        latest = (
            db.query(Draw)
            .filter(Draw.lottery_type == lottery_type)
            .order_by(Draw.draw_date.desc())
            .first()
        )
        return latest is not None and latest.draw_date >= target_date
    finally:
        db.close()


def _run_scheduled_sync(lottery_type: str, retry_step: int = 0) -> None:
    now_cn = datetime.now(CN_TZ)
    today = now_cn.date()
    trigger = "scheduled" if retry_step == 0 else "retry"
    logger.info("Running %s sync for %s (step=%d)", trigger, lottery_type, retry_step)
    sync_lottery(lottery_type, mode="incremental", trigger=trigger)

    if _has_today_draw(lottery_type, today):
        logger.info("%s draw for %s is up to date.", lottery_type, today)
        return

    if retry_step < len(RETRY_SCHEDULE_MINUTES):
        cfg = get_game_config(lottery_type)
        base_dt = datetime(today.year, today.month, today.day, cfg.sync_hour, cfg.sync_minute, tzinfo=CN_TZ)
        next_dt = base_dt + timedelta(minutes=RETRY_SCHEDULE_MINUTES[retry_step])
        if next_dt <= datetime.now(CN_TZ):
            next_dt = datetime.now(CN_TZ) + timedelta(minutes=3)
        job_id = f"retry_{lottery_type}_{today.isoformat()}_{retry_step + 1}"
        scheduler.add_job(
            _run_scheduled_sync,
            trigger="date",
            run_date=next_dt,
            args=[lottery_type, retry_step + 1],
            id=job_id,
            replace_existing=True,
        )
        logger.info("Scheduled stepped retry %s at %s", job_id, next_dt.isoformat(timespec="seconds"))


def start_scheduler() -> None:
    if scheduler.running:
        return

    # DLT: Mon, Wed, Sat at 21:30
    scheduler.add_job(
        _run_scheduled_sync,
        trigger="cron",
        day_of_week="mon,wed,sat",
        hour=21,
        minute=30,
        args=["dlt", 0],
        id="sync_dlt_2130",
        replace_existing=True,
    )

    # SSQ: Tue, Thu, Sun at 21:30
    scheduler.add_job(
        _run_scheduled_sync,
        trigger="cron",
        day_of_week="tue,thu,sun",
        hour=21,
        minute=30,
        args=["ssq", 0],
        id="sync_ssq_2130",
        replace_existing=True,
    )

    scheduler.start()
    logger.info("Scheduler started: SSQ (Tue/Thu/Sun) & DLT (Mon/Wed/Sat) at 21:30")


def stop_scheduler() -> None:
    if scheduler.running:
        scheduler.shutdown(wait=False)


def get_next_draw_info(lottery_type: str, now: datetime | None = None) -> dict:
    """Compute the next official draw time and next 21:30 auto-sync time (Beijing time)."""
    cfg = GAME_CONFIGS[lottery_type]
    now = now or datetime.now(CN_TZ).replace(tzinfo=None)

    next_draw_dt: datetime | None = None
    next_sync_dt: datetime | None = None

    for day_offset in range(0, 8):
        cand_date = (now + timedelta(days=day_offset)).date()
        if cand_date.weekday() not in cfg.draw_weekdays:
            continue
        draw_dt = datetime(cand_date.year, cand_date.month, cand_date.day, cfg.draw_hour, cfg.draw_minute)
        sync_dt = datetime(cand_date.year, cand_date.month, cand_date.day, cfg.sync_hour, cfg.sync_minute)
        if next_draw_dt is None and draw_dt > now:
            next_draw_dt = draw_dt
        if next_sync_dt is None and sync_dt > now:
            next_sync_dt = sync_dt
        if next_draw_dt and next_sync_dt:
            break

    weekday_names = ("周一", "周二", "周三", "周四", "周五", "周六", "周日")
    schedule_label = " / ".join(weekday_names[d] for d in cfg.draw_weekdays)

    return {
        "is_draw_day_today": now.weekday() in cfg.draw_weekdays,
        "schedule_label": f"每{schedule_label} {cfg.draw_hour:02d}:{cfg.draw_minute:02d} 开奖",
        "sync_rule_label": f"开奖日 {cfg.sync_hour:02d}:{cfg.sync_minute:02d} 自动刷新",
        "next_draw_at": next_draw_dt.isoformat(timespec="seconds") if next_draw_dt else None,
        "next_sync_at": next_sync_dt.isoformat(timespec="seconds") if next_sync_dt else None,
    }
