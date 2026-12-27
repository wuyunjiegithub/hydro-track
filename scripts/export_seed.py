"""Export compact historical draws seed JSON for the standalone offline Android APK."""

import json
import sqlite3
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
LIVE_DB = ROOT / "data" / "lottolab.db"
OUT_PATH = ROOT / "frontend" / "public" / "seed" / "draws_seed.json"


def main() -> None:
    if not LIVE_DB.exists():
        raise FileNotFoundError(f"Database not found: {LIVE_DB}")

    OUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(LIVE_DB))
    try:
        cur = conn.cursor()
        payload = {}
        for lt in ("ssq", "dlt"):
            rows = cur.execute(
                """
                SELECT draw_number, draw_date, front_numbers_json, back_numbers_json,
                       sales_amount, prize_pool,
                       first_prize_count, first_prize_amount,
                       second_prize_count, second_prize_amount
                FROM draws
                WHERE lottery_type = ?
                ORDER BY draw_number ASC
                """,
                (lt,),
            ).fetchall()
            # Compact tuple format: [issue, date, front[], back[], sales, pool, p1c, p1a, p2c, p2a]
            payload[lt] = [
                [
                    r[0],
                    r[1],
                    json.loads(r[2]),
                    json.loads(r[3]),
                    int(r[4] or 0),
                    int(r[5] or 0),
                    int(r[6] or 0),
                    int(r[7] or 0),
                    int(r[8] or 0),
                    int(r[9] or 0),
                ]
                for r in rows
            ]
        text = json.dumps(payload, separators=(",", ":"), ensure_ascii=False)
        OUT_PATH.write_text(text, encoding="utf-8")
        print(
            f"[Export Seed] SSQ={len(payload['ssq'])}, DLT={len(payload['dlt'])} -> "
            f"{OUT_PATH} ({OUT_PATH.stat().st_size / 1024:.1f} KB)"
        )
    finally:
        conn.close()


if __name__ == "__main__":
    main()
