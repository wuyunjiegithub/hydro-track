"""Build a zero-dependency single-file Windows executable: release/LottoLab.exe."""

import shutil
import sqlite3
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
FRONTEND_DIST = ROOT / "frontend" / "dist"
LIVE_DB = ROOT / "data" / "lottolab.db"
BUILD_SEED_DIR = ROOT / "build" / "seed"
SEED_DB = BUILD_SEED_DIR / "lottolab.db"
RELEASE_DIR = ROOT / "release"


def _prepare_clean_seed_db() -> None:
    """Create a compact vacuumed seed DB with all historical draws & default settings (no personal cache/tickets)."""
    BUILD_SEED_DIR.mkdir(parents=True, exist_ok=True)
    if SEED_DB.exists():
        SEED_DB.unlink()

    if not LIVE_DB.exists():
        raise FileNotFoundError(f"未找到本地数据库 {LIVE_DB}，请先同步一次数据再打包")

    # Use SQLite backup API to cleanly snapshot WAL-mode DB
    src = sqlite3.connect(str(LIVE_DB))
    dst = sqlite3.connect(str(SEED_DB))
    try:
        src.backup(dst)
    finally:
        src.close()

    try:
        cur = dst.cursor()
        # Strip personal runtime caches & virtual ledger so the distributed .exe starts fresh
        for tbl in ("backtest_details", "backtest_runs", "strategy_scores", "virtual_tickets", "sync_logs"):
            cur.execute(f"DELETE FROM {tbl}")
        # Keep only canonical public settings and reset private plugin toggle to default false
        allowed_keys = (
            "enable_private_plugins",
            "enable_3d_effects",
            "default_budget",
            "default_window",
            "auto_sync_on_startup",
        )
        placeholders = ",".join("?" for _ in allowed_keys)
        cur.execute(f"DELETE FROM app_settings WHERE key NOT IN ({placeholders})", allowed_keys)
        cur.execute("UPDATE app_settings SET value = 'false' WHERE key = 'enable_private_plugins'")
        dst.commit()
        cur.execute("VACUUM")
        dst.commit()
        ssq_cnt = cur.execute("SELECT COUNT(*) FROM draws WHERE lottery_type='ssq'").fetchone()[0]
        dlt_cnt = cur.execute("SELECT COUNT(*) FROM draws WHERE lottery_type='dlt'").fetchone()[0]
        print(f"[Seed DB] Packed {ssq_cnt} SSQ + {dlt_cnt} DLT draws -> {SEED_DB.stat().st_size / 1024:.1f} KB")
    finally:
        dst.close()


def _discover_private_plugin_imports() -> list[str]:
    """Emit --hidden-import flags for all Python modules under backend/app/private_plugins/ when present."""
    priv_dir = ROOT / "backend" / "app" / "private_plugins"
    if not priv_dir.exists():
        return []
    seen: set[str] = set()
    flags: list[str] = []
    for py_file in sorted(priv_dir.rglob("*.py")):
        rel = py_file.relative_to(ROOT / "backend").with_suffix("")
        parts = list(rel.parts)
        if parts[-1] == "__init__":
            parts = parts[:-1]
        if not parts:
            continue
        mod = ".".join(parts)
        if mod not in seen:
            seen.add(mod)
            flags.extend(["--hidden-import", mod])
    return flags


def main() -> None:
    import os

    print("[Build] Building standard (non-offline) frontend production bundle...")
    fe_env = os.environ.copy()
    fe_env.pop("VITE_OFFLINE_APK", None)
    subprocess.run(["npm", "run", "build"], cwd=str(ROOT / "frontend"), env=fe_env, shell=True, check=True)

    _prepare_clean_seed_db()

    pyinstaller_exe = ROOT / "backend" / ".venv" / "Scripts" / "pyinstaller.exe"
    if not pyinstaller_exe.exists():
        raise FileNotFoundError("PyInstaller 未安装在 backend/.venv，请先运行 pip install pyinstaller")

    private_imports = _discover_private_plugin_imports()
    if private_imports:
        print(f"[Plugins] Including {len(private_imports) // 2} local private plugin module(s) in EXE...")

    cmd = [
        str(pyinstaller_exe),
        "--noconfirm",
        "--clean",
        "--onefile",
        "--name",
        "LottoLab",
        "--paths",
        str(ROOT / "backend"),
        "--add-data",
        f"{FRONTEND_DIST};frontend_dist",
        "--add-data",
        f"{SEED_DB};seed",
        "--collect-data",
        "tzdata",
        "--collect-submodules",
        "uvicorn",
        "--collect-submodules",
        "apscheduler",
        "--collect-submodules",
        "sqlalchemy.dialects.sqlite",
        "--hidden-import",
        "app.models.draw",
        "--hidden-import",
        "app.models.settings",
        "--hidden-import",
        "app.models.sync_log",
        "--hidden-import",
        "app.models.backtest",
        "--hidden-import",
        "app.models.ticket",
        *private_imports,
        "--distpath",
        str(RELEASE_DIR),
        "--workpath",
        str(ROOT / "build" / "pyinstaller_work"),
        "--specpath",
        str(ROOT / "build"),
        str(ROOT / "desktop_entry.py"),
    ]

    print("[PyInstaller] Building single-file release/LottoLab.exe ...")
    pyi_env = os.environ.copy()
    pyi_env["PYTHONPATH"] = str(ROOT / "backend")
    subprocess.run(cmd, cwd=str(ROOT), env=pyi_env, check=True)

    out_exe = RELEASE_DIR / "LottoLab.exe"
    if not out_exe.exists():
        raise RuntimeError("打包结束但未找到 release/LottoLab.exe")

    size_mb = out_exe.stat().st_size / (1024 * 1024)
    print(f"[SUCCESS] Single-file executable ready: {out_exe} ({size_mb:.2f} MB)")


if __name__ == "__main__":
    main()
