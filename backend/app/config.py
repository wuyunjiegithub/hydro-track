"""Application configuration, game rules, and default settings."""

import os
import shutil
import sys
from dataclasses import dataclass
from pathlib import Path

IS_FROZEN = bool(getattr(sys, "frozen", False))
BASE_DIR = Path(__file__).resolve().parent.parent.parent
BUNDLE_DIR = Path(getattr(sys, "_MEIPASS", BASE_DIR))

# Writable persistent data directory (env var > next to .exe when frozen > workspace /data)
_env_data_dir = os.environ.get("LOTTOLAB_DATA_DIR")
if _env_data_dir:
    DATA_DIR = Path(_env_data_dir).expanduser().resolve()
elif IS_FROZEN:
    DATA_DIR = Path(sys.executable).resolve().parent / "lottolab_data"
else:
    DATA_DIR = BASE_DIR / "data"
DATA_DIR.mkdir(parents=True, exist_ok=True)

DB_PATH = DATA_DIR / "lottolab.db"

# In single-file .exe mode, seed full historical DB on first launch so it works even completely offline
if IS_FROZEN and not DB_PATH.exists():
    _seed_db = BUNDLE_DIR / "seed" / "lottolab.db"
    if _seed_db.exists():
        shutil.copy2(_seed_db, DB_PATH)

DATABASE_URL = f"sqlite:///{DB_PATH.as_posix()}"

# Built frontend static assets directory
_env_fe_dir = os.environ.get("LOTTOLAB_FRONTEND_DIR")
if _env_fe_dir:
    FRONTEND_DIST = Path(_env_fe_dir).expanduser().resolve()
elif IS_FROZEN:
    FRONTEND_DIST = BUNDLE_DIR / "frontend_dist"
else:
    FRONTEND_DIST = BASE_DIR / "frontend" / "dist"

# HTTP request defaults
HTTP_TIMEOUT = 20
USER_AGENT = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
    "AppleWebKit/537.36 (KHTML, like Gecko) "
    "Chrome/124.0.0.0 Safari/537.36"
)


@dataclass(frozen=True)
class GameConfig:
    code: str
    name: str
    short_name: str
    front_range: int
    front_pick: int
    back_range: int
    back_pick: int
    front_big_threshold: int
    zone_bounds: tuple[tuple[int, int], ...]
    # Hot/cold 5-tier front & 3-tier back counts
    front_hot_count: int
    front_second_hot_count: int
    front_warm_count: int
    front_second_cold_count: int
    front_cold_count: int
    back_hot_count: int
    back_warm_count: int
    back_cold_count: int
    # Draw schedule (Python weekday: Mon=0 .. Sun=6)
    draw_weekdays: tuple[int, ...]
    draw_hour: int
    draw_minute: int
    sync_hour: int
    sync_minute: int
    base_price: int
    supports_append: bool
    append_price: int


GAME_CONFIGS: dict[str, GameConfig] = {
    "ssq": GameConfig(
        code="ssq",
        name="双色球",
        short_name="SSQ",
        front_range=33,
        front_pick=6,
        back_range=16,
        back_pick=1,
        front_big_threshold=17,
        zone_bounds=((1, 11), (12, 22), (23, 33)),
        front_hot_count=5,
        front_second_hot_count=9,
        front_warm_count=5,
        front_second_cold_count=9,
        front_cold_count=5,
        back_hot_count=3,
        back_warm_count=10,
        back_cold_count=3,
        draw_weekdays=(1, 3, 6),  # Tue, Thu, Sun
        draw_hour=21,
        draw_minute=15,
        sync_hour=21,
        sync_minute=30,
        base_price=2,
        supports_append=False,
        append_price=2,
    ),
    "dlt": GameConfig(
        code="dlt",
        name="超级大乐透",
        short_name="DLT",
        front_range=35,
        front_pick=5,
        back_range=12,
        back_pick=2,
        front_big_threshold=18,
        zone_bounds=((1, 12), (13, 24), (25, 35)),
        front_hot_count=5,
        front_second_hot_count=10,
        front_warm_count=5,
        front_second_cold_count=10,
        front_cold_count=5,
        back_hot_count=3,
        back_warm_count=6,
        back_cold_count=3,
        draw_weekdays=(0, 2, 5),  # Mon, Wed, Sat
        draw_hour=21,
        draw_minute=25,
        sync_hour=21,
        sync_minute=30,
        base_price=2,
        supports_append=True,
        append_price=3,
    ),
}

# 2026现行奖级表（浮动奖优先取数据库真实历史奖金，此处为兜底参考值）
SSQ_PRIZES: dict[tuple[int, int], tuple[str, int]] = {
    (6, 1): ("一等奖", 5_000_000),
    (6, 0): ("二等奖", 200_000),
    (5, 1): ("三等奖", 3_000),
    (5, 0): ("四等奖", 200),
    (4, 1): ("四等奖", 200),
    (4, 0): ("五等奖", 10),
    (3, 1): ("五等奖", 10),
    (2, 1): ("六等奖", 5),
    (1, 1): ("六等奖", 5),
    (0, 1): ("六等奖", 5),
}

DLT_PRIZES: dict[tuple[int, int], tuple[str, int]] = {
    (5, 2): ("一等奖", 5_000_000),
    (5, 1): ("二等奖", 150_000),
    (5, 0): ("三等奖", 10_000),
    (4, 2): ("三等奖", 10_000),
    (4, 1): ("四等奖", 3_000),
    (4, 0): ("五等奖", 200),
    (3, 2): ("五等奖", 200),
    (3, 1): ("六等奖", 15),
    (2, 2): ("六等奖", 15),
    (3, 0): ("七等奖", 5),
    (2, 1): ("七等奖", 5),
    (1, 2): ("七等奖", 5),
    (0, 2): ("七等奖", 5),
}

# 默认系统设置（首次启动写入 app_settings）
DEFAULT_SETTINGS: dict[str, tuple[str, str]] = {
    "enable_private_plugins": ("false", "是否开启本地私有扩展策略模块（默认隐藏）"),
    "enable_3d_effects": ("true", "是否开启 Three.js 3D 视效与推演动画"),
    "default_budget": ("20", "默认预算金额（2-500元）"),
    "default_window": ("100", "默认统计与回测最近期数窗口"),
    "auto_sync_on_startup": ("true", "启动服务时自动执行增量数据同步"),
}


def get_game_config(lottery_type: str) -> GameConfig:
    if lottery_type not in GAME_CONFIGS:
        raise ValueError(f"Unsupported lottery type: {lottery_type}")
    return GAME_CONFIGS[lottery_type]
