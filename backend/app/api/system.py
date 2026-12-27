"""System status, manual/incremental sync, sync logs, and settings endpoints."""

import socket
from typing import Any, Literal

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.config import DB_PATH, GAME_CONFIGS
from app.database import get_db
from app.models.draw import Draw
from app.models.settings import AppSetting
from app.models.sync_log import SyncLog
from app.services.plugin_loader import list_private_plugins
from app.services.scheduler import get_next_draw_info
from app.services.scraper import get_sync_runtime_state, sync_all, sync_lottery

router = APIRouter(prefix="/system", tags=["system"])


class SyncRequest(BaseModel):
    lottery_type: Literal["all", "ssq", "dlt"] = "all"
    mode: Literal["incremental", "full"] = "incremental"


class SettingsUpdateRequest(BaseModel):
    settings: dict[str, Any]


def _get_lan_ip() -> str:
    """Prefer real private LAN IPv4 (192.168/10/172.16-31) over proxy TUN interfaces like 198.18.x.x."""
    candidates: list[str] = []
    try:
        for info in socket.getaddrinfo(socket.gethostname(), None, socket.AF_INET):
            ip = info[4][0]
            if ip.startswith("127.") or ip.startswith("169.254.") or ip.startswith("198.18."):
                continue
            candidates.append(ip)
    except Exception:
        pass

    for prefix in ("192.168.", "10."):
        for ip in candidates:
            if ip.startswith(prefix):
                return ip
    for ip in candidates:
        parts = ip.split(".")
        if len(parts) == 4 and parts[0] == "172" and 16 <= int(parts[1]) <= 31:
            return ip
    if candidates:
        return candidates[0]

    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.connect(("8.8.8.8", 80))
        ip = s.getsockname()[0]
        s.close()
        return ip
    except Exception:
        return "127.0.0.1"


def _serialize_settings(db: Session) -> dict[str, Any]:
    rows = db.query(AppSetting).all()
    out: dict[str, Any] = {}
    for r in rows:
        if r.value in ("true", "false"):
            out[r.key] = r.value == "true"
        elif r.value.isdigit():
            out[r.key] = int(r.value)
        else:
            out[r.key] = r.value
    return out


def _draw_brief(row: Draw | None) -> dict[str, Any] | None:
    if not row:
        return None
    import json

    return {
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
        "sum_val": row.sum_val,
        "span_val": row.span_val,
        "odd_count": row.odd_count,
        "big_count": row.big_count,
        "ac_val": row.ac_val,
        "consecutive_count": row.consecutive_count,
        "repeat_count": row.repeat_count,
        "zone_ratio": row.zone_ratio,
        "ganzhi_day": row.ganzhi_day,
        "wuxing_day": row.wuxing_day,
    }


@router.get("/status")
def get_system_status(db: Session = Depends(get_db)):
    games: dict[str, Any] = {}
    for code, cfg in GAME_CONFIGS.items():
        total = db.query(Draw).filter(Draw.lottery_type == code).count()
        latest = (
            db.query(Draw)
            .filter(Draw.lottery_type == code)
            .order_by(Draw.draw_number.desc())
            .first()
        )
        earliest = (
            db.query(Draw)
            .filter(Draw.lottery_type == code)
            .order_by(Draw.draw_number.asc())
            .first()
        )
        last_log = (
            db.query(SyncLog)
            .filter(SyncLog.lottery_type == code)
            .order_by(SyncLog.id.desc())
            .first()
        )
        games[code] = {
            "code": code,
            "name": cfg.name,
            "short_name": cfg.short_name,
            "front_range": cfg.front_range,
            "front_pick": cfg.front_pick,
            "back_range": cfg.back_range,
            "back_pick": cfg.back_pick,
            "supports_append": cfg.supports_append,
            "base_price": cfg.base_price,
            "append_price": cfg.append_price,
            "total_draws": total,
            "earliest_draw_number": earliest.draw_number if earliest else None,
            "earliest_draw_date": earliest.draw_date.isoformat() if earliest else None,
            "latest_draw": _draw_brief(latest),
            "schedule": get_next_draw_info(code),
            "last_sync": {
                "status": last_log.status,
                "source": last_log.source,
                "trigger": last_log.trigger,
                "mode": last_log.mode,
                "inserted": last_log.inserted,
                "updated": last_log.updated,
                "message": last_log.message,
                "duration_ms": last_log.duration_ms,
                "created_at": last_log.created_at.isoformat(timespec="seconds"),
            }
            if last_log
            else None,
        }

    lan_ip = _get_lan_ip()
    db_size_kb = round(DB_PATH.stat().st_size / 1024, 1) if DB_PATH.exists() else 0.0

    return {
        "database": {
            "path": str(DB_PATH),
            "size_kb": db_size_kb,
        },
        "lan_ip": lan_ip,
        "sync_runtime": get_sync_runtime_state(),
        "settings": _serialize_settings(db),
        "private_plugins": [
            {"id": p.id, "name": p.name, "tagline": p.tagline}
            for p in list_private_plugins()
        ],
        "games": games,
    }


@router.post("/sync")
def trigger_sync(req: SyncRequest):
    if req.lottery_type == "all":
        return sync_all(mode=req.mode, trigger="manual")
    res = sync_lottery(req.lottery_type, mode=req.mode, trigger="manual")
    return {"success": res["success"], "results": {req.lottery_type: res}}


@router.get("/sync-logs")
def list_sync_logs(
    lottery_type: str | None = Query(None, pattern="^(ssq|dlt)$"),
    limit: int = Query(30, ge=1, le=100),
    db: Session = Depends(get_db),
):
    q = db.query(SyncLog)
    if lottery_type:
        q = q.filter(SyncLog.lottery_type == lottery_type)
    rows = q.order_by(SyncLog.id.desc()).limit(limit).all()
    return [
        {
            "id": r.id,
            "lottery_type": r.lottery_type,
            "trigger": r.trigger,
            "mode": r.mode,
            "source": r.source,
            "inserted": r.inserted,
            "updated": r.updated,
            "total_after": r.total_after,
            "status": r.status,
            "message": r.message,
            "duration_ms": r.duration_ms,
            "created_at": r.created_at.isoformat(timespec="seconds"),
        }
        for r in rows
    ]


@router.get("/settings")
def get_settings(db: Session = Depends(get_db)):
    rows = db.query(AppSetting).all()
    return {
        "values": _serialize_settings(db),
        "items": [
            {
                "key": r.key,
                "value": r.value,
                "description": r.description,
                "updated_at": r.updated_at.isoformat(timespec="seconds") if r.updated_at else None,
            }
            for r in rows
        ],
    }


@router.patch("/settings")
def update_settings(req: SettingsUpdateRequest, db: Session = Depends(get_db)):
    for key, val in req.settings.items():
        if isinstance(val, bool):
            str_val = "true" if val else "false"
        else:
            str_val = str(val)
        existing = db.query(AppSetting).filter(AppSetting.key == key).first()
        if existing:
            existing.value = str_val
        else:
            db.add(AppSetting(key=key, value=str_val, description=""))
    db.commit()
    return {"success": True, "values": _serialize_settings(db)}
