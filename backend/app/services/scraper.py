"""Multi-source lottery data scraper with incremental sync, validation, and SQLite bulk upsert."""

import json
import logging
import re
import threading
import time
from datetime import date, datetime
from typing import Any

import httpx
from sqlalchemy.orm import Session

from app.config import GAME_CONFIGS, HTTP_TIMEOUT, USER_AGENT, GameConfig, get_game_config
from app.database import SessionLocal
from app.models.draw import Draw
from app.models.sync_log import SyncLog
from app.services.features import compute_draw_features

logger = logging.getLogger("lottolab.scraper")

# Official & verified endpoints
DLT_SPORTTERY_API = (
    "https://webapi.sporttery.cn/gateway/lottery/"
    "getHistoryPageListV1.qry?provinceId=0&pageSize=100&is497=1&gameNo=85"
)
SSQ_CWL_API = (
    "https://www.cwl.gov.cn/cwl_admin/front/cwlkj/search/kjxx/"
    "findDrawNotice?name=ssq&systemType=PC"
)
SSQ_500_URL = "https://datachart.500.com/ssq/history/newinc/history.php?start=03001&end=99999"
DLT_500_URL = "https://datachart.500.com/dlt/history/newinc/history.php?start=07001&end=99999"

_sync_lock = threading.Lock()
_runtime_state: dict[str, Any] = {
    "is_syncing": False,
    "current_lottery": None,
    "current_mode": None,
    "message": "空闲",
    "started_at": None,
    "last_finished_at": None,
}


def get_sync_runtime_state() -> dict[str, Any]:
    return dict(_runtime_state)


def _parse_int(val: Any) -> int:
    if val is None:
        return 0
    s = str(val).replace(",", "").replace("&nbsp;", "").strip()
    if not s or s in ("-", "---"):
        return 0
    try:
        return int(float(s))
    except (ValueError, TypeError):
        return 0


def _http_get_with_retry(
    client: httpx.Client,
    url: str,
    headers: dict[str, str],
    max_retries: int = 3,
) -> httpx.Response:
    last_exc: Exception | None = None
    for attempt in range(max_retries):
        try:
            resp = client.get(url, headers=headers, timeout=HTTP_TIMEOUT)
            if resp.status_code == 429:
                wait = 2 * (attempt + 1)
                logger.warning("429 from %s, retrying in %ss (%d/%d)", url, wait, attempt + 1, max_retries)
                time.sleep(wait)
                continue
            resp.raise_for_status()
            return resp
        except Exception as exc:
            last_exc = exc
            if attempt < max_retries - 1:
                time.sleep(1.5 * (attempt + 1))
    assert last_exc is not None
    raise last_exc


def _validate_draw(item: dict[str, Any], config: GameConfig) -> bool:
    front = item.get("front", [])
    back = item.get("back", [])
    if len(front) != config.front_pick or len(back) != config.back_pick:
        return False
    if len(set(front)) != config.front_pick or len(set(back)) != config.back_pick:
        return False
    if any(n < 1 or n > config.front_range for n in front):
        return False
    if any(n < 1 or n > config.back_range for n in back):
        return False
    if not item.get("draw_number") or not isinstance(item.get("draw_date"), date):
        return False
    return True


# ─────────────────────────── DLT Adapters ───────────────────────────

def _parse_sporttery_dlt_item(raw: dict[str, Any]) -> dict[str, Any] | None:
    result_str = (raw.get("lotteryDrawResult") or "").strip()
    parts = result_str.split()
    if len(parts) < 7:
        return None
    front = sorted(int(x) for x in parts[:5])
    back = sorted(int(x) for x in parts[5:7])
    draw_date_str = (raw.get("lotteryDrawTime") or "")[:10]
    try:
        draw_dt = datetime.strptime(draw_date_str, "%Y-%m-%d").date()
    except ValueError:
        return None

    prizes = {
        "first_prize_count": 0,
        "first_prize_amount": 0,
        "second_prize_count": 0,
        "second_prize_amount": 0,
        "third_prize_count": 0,
        "third_prize_amount": 0,
    }
    for pl in raw.get("prizeLevelList") or []:
        lvl = str(pl.get("prizeLevel", ""))
        if "(" in lvl or "追加" in lvl:
            continue
        cnt = _parse_int(pl.get("stakeCount"))
        amt = _parse_int(pl.get("stakeAmountFormat") or pl.get("stakeAmount"))
        if "一等奖" in lvl:
            prizes["first_prize_count"] = cnt
            prizes["first_prize_amount"] = amt
        elif "二等奖" in lvl:
            prizes["second_prize_count"] = cnt
            prizes["second_prize_amount"] = amt
        elif "三等奖" in lvl:
            prizes["third_prize_count"] = cnt
            prizes["third_prize_amount"] = amt

    return {
        "draw_number": str(raw["lotteryDrawNum"]).strip(),
        "draw_date": draw_dt,
        "front": front,
        "back": back,
        "sales_amount": _parse_int(raw.get("totalSaleAmount")),
        "prize_pool": _parse_int(raw.get("poolBalance")),
        **prizes,
        "data_source": "sporttery",
    }


def _fetch_dlt_sporttery(existing_numbers: set[str], full: bool) -> list[dict[str, Any]]:
    headers = {"User-Agent": USER_AGENT, "Referer": "https://www.sporttery.cn/"}
    collected: list[dict[str, Any]] = []
    with httpx.Client(follow_redirects=True) as client:
        page = 1
        total_pages = 1
        while page <= total_pages:
            resp = _http_get_with_retry(client, f"{DLT_SPORTTERY_API}&pageNo={page}", headers)
            value = resp.json().get("value") or {}
            raw_list = value.get("list") or []
            if page == 1:
                total = int(value.get("total") or 0)
                total_pages = max(1, (total + 99) // 100)
                logger.info("DLT sporttery total=%d, pages=%d, full=%s", total, total_pages, full)

            page_hit_existing = False
            for raw in raw_list:
                parsed = _parse_sporttery_dlt_item(raw)
                if not parsed:
                    continue
                if parsed["draw_number"] in existing_numbers:
                    page_hit_existing = True
                collected.append(parsed)

            if not full and page_hit_existing:
                break
            page += 1
            if page <= total_pages:
                time.sleep(0.12)
    return collected


def _fetch_dlt_500() -> list[dict[str, Any]]:
    """Fallback DLT full history from datachart.500.com."""
    headers = {"User-Agent": USER_AGENT}
    with httpx.Client(follow_redirects=True) as client:
        resp = _http_get_with_retry(client, DLT_500_URL, headers)
    html = resp.content.decode("gbk", errors="ignore")
    rows = re.findall(r'<tr class="t_tr1">(.*?)</tr>', html, re.S)
    results: list[dict[str, Any]] = []
    for row in rows:
        tds = [re.sub(r"<[^>]+>", "", x).strip() for x in re.findall(r"<td[^>]*>(.*?)</td>", row, re.S)]
        # Expected 500.com DLT layout: [issue, f1..f5, b1..b2, pool, 1st_cnt, 1st_amt, 2nd_cnt, 2nd_amt, sales, date]
        if len(tds) < 15:
            continue
        # Handle optional leading index cell if present
        offset = 1 if len(tds) >= 16 and len(tds[0]) <= 2 and len(tds[1]) == 5 else 0
        try:
            draw_no = tds[offset]
            front = sorted(int(tds[offset + i]) for i in range(1, 6))
            back = sorted(int(tds[offset + i]) for i in range(6, 8))
            draw_dt = datetime.strptime(tds[-1][:10], "%Y-%m-%d").date()
        except Exception:
            continue
        results.append(
            {
                "draw_number": draw_no,
                "draw_date": draw_dt,
                "front": front,
                "back": back,
                "prize_pool": _parse_int(tds[offset + 8]),
                "first_prize_count": _parse_int(tds[offset + 9]),
                "first_prize_amount": _parse_int(tds[offset + 10]),
                "second_prize_count": _parse_int(tds[offset + 11]),
                "second_prize_amount": _parse_int(tds[offset + 12]),
                "third_prize_count": 0,
                "third_prize_amount": 0,
                "sales_amount": _parse_int(tds[offset + 13]),
                "data_source": "500.com",
            }
        )
    return results


# ─────────────────────────── SSQ Adapters ───────────────────────────

def _parse_cwl_ssq_item(raw: dict[str, Any]) -> dict[str, Any] | None:
    red_str = (raw.get("red") or "").strip()
    blue_str = (raw.get("blue") or "").strip()
    if not red_str or not blue_str:
        return None
    try:
        front = sorted(int(x) for x in red_str.split(","))
        back = [int(blue_str)]
        draw_dt = datetime.strptime((raw.get("date") or "")[:10], "%Y-%m-%d").date()
    except ValueError:
        return None

    prizes = {
        "first_prize_count": 0,
        "first_prize_amount": 0,
        "second_prize_count": 0,
        "second_prize_amount": 0,
        "third_prize_count": 0,
        "third_prize_amount": 0,
    }
    for pg in raw.get("prizegrades") or []:
        t = _parse_int(pg.get("type"))
        cnt = _parse_int(pg.get("typenum"))
        amt = _parse_int(pg.get("typemoney"))
        if t == 1:
            prizes["first_prize_count"] = cnt
            prizes["first_prize_amount"] = amt
        elif t == 2:
            prizes["second_prize_count"] = cnt
            prizes["second_prize_amount"] = amt
        elif t == 3:
            prizes["third_prize_count"] = cnt
            prizes["third_prize_amount"] = amt

    code = str(raw["code"]).strip()
    if len(code) == 5:
        code = f"20{code}"

    return {
        "draw_number": code,
        "draw_date": draw_dt,
        "front": front,
        "back": back,
        "sales_amount": _parse_int(raw.get("sales")),
        "prize_pool": _parse_int(raw.get("poolmoney")),
        **prizes,
        "data_source": "cwl.gov.cn",
    }


def _fetch_ssq_cwl_recent(page_size: int = 30) -> list[dict[str, Any]]:
    headers = {
        "User-Agent": USER_AGENT,
        "Referer": "https://www.cwl.gov.cn/ygkj/wqkjgg/ssq/",
        "Accept": "application/json, text/javascript, */*; q=0.01",
    }
    with httpx.Client(follow_redirects=True) as client:
        resp = _http_get_with_retry(
            client, f"{SSQ_CWL_API}&pageNo=1&pageSize={page_size}", headers
        )
        data = resp.json()
    results = []
    for raw in data.get("result") or []:
        parsed = _parse_cwl_ssq_item(raw)
        if parsed:
            results.append(parsed)
    return results


def _fetch_ssq_500_full() -> list[dict[str, Any]]:
    """Fast single-request full SSQ history (2003-present, 3,500+ draws) from datachart.500.com."""
    headers = {"User-Agent": USER_AGENT}
    with httpx.Client(follow_redirects=True) as client:
        resp = _http_get_with_retry(client, SSQ_500_URL, headers)
    html = resp.content.decode("gbk", errors="ignore")
    rows = re.findall(r'<tr class="t_tr1">(.*?)</tr>', html, re.S)
    results: list[dict[str, Any]] = []
    for row in rows:
        tds = [re.sub(r"<[^>]+>", "", x).strip() for x in re.findall(r"<td[^>]*>(.*?)</td>", row, re.S)]
        # Verified layout: ['2', '26148', r1..r6, blue, happy_sunday, pool, 1st_cnt, 1st_amt, 2nd_cnt, 2nd_amt, sales, date]
        if len(tds) < 17:
            continue
        try:
            raw_code = tds[1].strip()
            draw_no = f"20{raw_code}" if len(raw_code) == 5 else raw_code
            front = sorted(int(tds[i]) for i in range(2, 8))
            back = [int(tds[8])]
            draw_dt = datetime.strptime(tds[16][:10], "%Y-%m-%d").date()
        except Exception:
            continue
        results.append(
            {
                "draw_number": draw_no,
                "draw_date": draw_dt,
                "front": front,
                "back": back,
                "prize_pool": _parse_int(tds[10]),
                "first_prize_count": _parse_int(tds[11]),
                "first_prize_amount": _parse_int(tds[12]),
                "second_prize_count": _parse_int(tds[13]),
                "second_prize_amount": _parse_int(tds[14]),
                "third_prize_count": 0,
                "third_prize_amount": 3000,
                "sales_amount": _parse_int(tds[15]),
                "data_source": "500.com",
            }
        )
    return results


# ─────────────────────────── Upsert & Orchestration ───────────────────────────

def _upsert_draws(
    db: Session,
    lottery_type: str,
    raw_items: list[dict[str, Any]],
) -> tuple[int, int, int]:
    """Validate, compute derived features + repeat_count, and bulk upsert into SQLite."""
    config = get_game_config(lottery_type)

    # Deduplicate incoming items by draw_number (later item wins, e.g., cwl overrides 500.com)
    incoming_map: dict[str, dict[str, Any]] = {}
    for item in raw_items:
        if _validate_draw(item, config):
            incoming_map[item["draw_number"]] = item

    if not incoming_map:
        total_now = db.query(Draw).filter(Draw.lottery_type == lottery_type).count()
        return 0, 0, total_now

    existing_rows = (
        db.query(Draw)
        .filter(Draw.lottery_type == lottery_type)
        .order_by(Draw.draw_number.asc())
        .all()
    )
    existing_map: dict[str, Draw] = {r.draw_number: r for r in existing_rows}

    inserted = 0
    updated = 0
    affected_numbers: set[str] = set()

    for draw_no, item in sorted(incoming_map.items()):
        front = sorted(item["front"])
        back = sorted(item["back"])
        feats = compute_draw_features(front, item["draw_date"], config, prev_front=None)

        existing = existing_map.get(draw_no)
        if existing is None:
            row = Draw(
                lottery_type=lottery_type,
                draw_number=draw_no,
                draw_date=item["draw_date"],
                front_1=front[0],
                front_2=front[1],
                front_3=front[2],
                front_4=front[3],
                front_5=front[4],
                front_6=front[5] if len(front) > 5 else None,
                back_1=back[0],
                back_2=back[1] if len(back) > 1 else None,
                front_numbers_json=json.dumps(front),
                back_numbers_json=json.dumps(back),
                sales_amount=item.get("sales_amount", 0),
                prize_pool=item.get("prize_pool", 0),
                first_prize_count=item.get("first_prize_count", 0),
                first_prize_amount=item.get("first_prize_amount", 0),
                second_prize_count=item.get("second_prize_count", 0),
                second_prize_amount=item.get("second_prize_amount", 0),
                third_prize_count=item.get("third_prize_count", 0),
                third_prize_amount=item.get("third_prize_amount", 0),
                data_source=item.get("data_source", ""),
                **feats,
            )
            db.add(row)
            existing_map[draw_no] = row
            inserted += 1
            affected_numbers.add(draw_no)
        else:
            # Update only if financial/prize/number info changed or improved
            changed = False
            fields = {
                "draw_date": item["draw_date"],
                "front_1": front[0],
                "front_2": front[1],
                "front_3": front[2],
                "front_4": front[3],
                "front_5": front[4],
                "front_6": front[5] if len(front) > 5 else None,
                "back_1": back[0],
                "back_2": back[1] if len(back) > 1 else None,
                "front_numbers_json": json.dumps(front),
                "back_numbers_json": json.dumps(back),
                "sales_amount": item.get("sales_amount", 0) or existing.sales_amount,
                "prize_pool": item.get("prize_pool", 0) or existing.prize_pool,
                "first_prize_count": item.get("first_prize_count", 0) or existing.first_prize_count,
                "first_prize_amount": item.get("first_prize_amount", 0) or existing.first_prize_amount,
                "second_prize_count": item.get("second_prize_count", 0) or existing.second_prize_count,
                "second_prize_amount": item.get("second_prize_amount", 0) or existing.second_prize_amount,
                "third_prize_count": item.get("third_prize_count", 0) or existing.third_prize_count,
                "third_prize_amount": item.get("third_prize_amount", 0) or existing.third_prize_amount,
                **{k: v for k, v in feats.items() if k != "repeat_count"},
            }
            for k, v in fields.items():
                if getattr(existing, k) != v:
                    setattr(existing, k, v)
                    changed = True
            if changed:
                existing.data_source = item.get("data_source", existing.data_source)
                updated += 1
                affected_numbers.add(draw_no)

    # Recompute repeat_count accurately in ascending draw_number order when inserts/changes occurred
    if affected_numbers:
        ordered = [existing_map[k] for k in sorted(existing_map.keys())]
        prev_front_set: set[int] | None = None
        for row in ordered:
            curr_front = set(json.loads(row.front_numbers_json))
            new_repeat = len(curr_front & prev_front_set) if prev_front_set is not None else 0
            if row.repeat_count != new_repeat:
                row.repeat_count = new_repeat
            prev_front_set = curr_front

    db.commit()
    return inserted, updated, len(existing_map)


def sync_lottery(
    lottery_type: str,
    mode: str = "incremental",
    trigger: str = "manual",
) -> dict[str, Any]:
    """Synchronize a single lottery ('ssq' or 'dlt') into local SQLite and record SyncLog."""
    if lottery_type not in GAME_CONFIGS:
        raise ValueError(f"Unsupported lottery_type: {lottery_type}")

    with _sync_lock:
        t0 = time.perf_counter()
        _runtime_state.update(
            {
                "is_syncing": True,
                "current_lottery": lottery_type,
                "current_mode": mode,
                "message": f"正在同步{'双色球' if lottery_type == 'ssq' else '大乐透'}...",
                "started_at": datetime.now().isoformat(timespec="seconds"),
            }
        )
        db = SessionLocal()
        try:
            existing_numbers = {
                row[0]
                for row in db.query(Draw.draw_number)
                .filter(Draw.lottery_type == lottery_type)
                .all()
            }
            effective_full = mode == "full" or len(existing_numbers) == 0
            source_used = ""
            items: list[dict[str, Any]] = []

            if lottery_type == "dlt":
                try:
                    items = _fetch_dlt_sporttery(existing_numbers, full=effective_full)
                    source_used = "sporttery"
                except Exception as primary_err:
                    logger.warning("DLT sporttery failed (%s), falling back to 500.com", primary_err)
                    items = _fetch_dlt_500()
                    source_used = "500.com(fallback)"
            else:
                if effective_full:
                    try:
                        items = _fetch_ssq_500_full()
                        source_used = "500.com"
                        # Enrich latest 30 draws with official cwl.gov.cn data
                        try:
                            recent_cwl = _fetch_ssq_cwl_recent(30)
                            items.extend(recent_cwl)
                            source_used = "500.com+cwl.gov.cn"
                        except Exception as cwl_err:
                            logger.warning("SSQ cwl enrichment skipped: %s", cwl_err)
                    except Exception as full_err:
                        logger.warning("SSQ 500.com failed (%s), trying cwl.gov.cn", full_err)
                        items = _fetch_ssq_cwl_recent(100)
                        source_used = "cwl.gov.cn(fallback)"
                else:
                    try:
                        recent = _fetch_ssq_cwl_recent(30)
                        # Check whether recent overlaps with local DB; if gap > 30 draws, do full backfill
                        overlaps = any(x["draw_number"] in existing_numbers for x in recent)
                        if overlaps or not recent:
                            items = recent
                            source_used = "cwl.gov.cn"
                        else:
                            items = _fetch_ssq_500_full()
                            items.extend(recent)
                            source_used = "500.com+cwl.gov.cn"
                    except Exception as inc_err:
                        logger.warning("SSQ cwl incremental failed (%s), falling back to 500.com", inc_err)
                        items = _fetch_ssq_500_full()
                        source_used = "500.com(fallback)"

            inserted, updated, total_after = _upsert_draws(db, lottery_type, items)
            if inserted > 0:
                try:
                    from app.services.budget_engine import settle_pending_tickets

                    settle_pending_tickets(db, lottery_type=lottery_type)
                except Exception as settle_err:
                    logger.warning("Auto-settle virtual tickets skipped: %s", settle_err)
            duration_ms = int((time.perf_counter() - t0) * 1000)

            latest_row = (
                db.query(Draw)
                .filter(Draw.lottery_type == lottery_type)
                .order_by(Draw.draw_number.desc())
                .first()
            )
            msg = (
                f"同步完成：新增 {inserted} 期，更新 {updated} 期，当前共 {total_after} 期"
                if inserted or updated
                else f"已是最新（共 {total_after} 期）"
            )
            log = SyncLog(
                lottery_type=lottery_type,
                trigger=trigger,
                mode="full" if effective_full else "incremental",
                source=source_used,
                inserted=inserted,
                updated=updated,
                total_after=total_after,
                status="success",
                message=msg,
                duration_ms=duration_ms,
            )
            db.add(log)
            db.commit()

            return {
                "success": True,
                "lottery_type": lottery_type,
                "mode": "full" if effective_full else "incremental",
                "source": source_used,
                "inserted": inserted,
                "updated": updated,
                "total_after": total_after,
                "latest_draw_number": latest_row.draw_number if latest_row else None,
                "latest_draw_date": latest_row.draw_date.isoformat() if latest_row else None,
                "duration_ms": duration_ms,
                "message": msg,
            }
        except Exception as exc:
            duration_ms = int((time.perf_counter() - t0) * 1000)
            total_now = db.query(Draw).filter(Draw.lottery_type == lottery_type).count()
            err_msg = f"同步失败: {exc}"
            logger.exception("Sync failed for %s", lottery_type)
            db.add(
                SyncLog(
                    lottery_type=lottery_type,
                    trigger=trigger,
                    mode=mode,
                    source="",
                    inserted=0,
                    updated=0,
                    total_after=total_now,
                    status="failed",
                    message=err_msg,
                    duration_ms=duration_ms,
                )
            )
            db.commit()
            return {
                "success": False,
                "lottery_type": lottery_type,
                "mode": mode,
                "source": "",
                "inserted": 0,
                "updated": 0,
                "total_after": total_now,
                "latest_draw_number": None,
                "latest_draw_date": None,
                "duration_ms": duration_ms,
                "message": err_msg,
            }
        finally:
            db.close()
            _runtime_state.update(
                {
                    "is_syncing": False,
                    "current_lottery": None,
                    "current_mode": None,
                    "message": "空闲",
                    "last_finished_at": datetime.now().isoformat(timespec="seconds"),
                }
            )


def sync_all(mode: str = "incremental", trigger: str = "manual") -> dict[str, Any]:
    """Synchronize both SSQ and DLT sequentially."""
    results = {}
    for code in ("ssq", "dlt"):
        results[code] = sync_lottery(code, mode=mode, trigger=trigger)
    return {
        "success": all(r["success"] for r in results.values()),
        "results": results,
    }
