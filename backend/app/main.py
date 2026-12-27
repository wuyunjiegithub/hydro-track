"""LottoLab FastAPI application entrypoint."""

import logging
import os
import threading
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles

from app.api.arena import router as arena_router
from app.api.budget import router as budget_router
from app.api.draws import router as draws_router
from app.api.stats import router as stats_router
from app.api.system import router as system_router
from app.config import FRONTEND_DIST
from app.database import SessionLocal, init_db
from app.models.settings import AppSetting
from app.services.plugin_loader import get_private_routers
from app.services.scheduler import start_scheduler, stop_scheduler
from app.services.scraper import sync_all

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
)
logger = logging.getLogger("lottolab")


def _startup_sync_worker() -> None:
    db = SessionLocal()
    try:
        setting = db.query(AppSetting).filter(AppSetting.key == "auto_sync_on_startup").first()
        enabled = setting is None or setting.value == "true"
    finally:
        db.close()

    if enabled:
        logger.info("Triggering startup incremental sync for SSQ & DLT...")
        sync_all(mode="incremental", trigger="startup")


@asynccontextmanager
async def lifespan(_app: FastAPI):
    init_db()
    start_scheduler()
    threading.Thread(target=_startup_sync_worker, daemon=True, name="startup-sync").start()
    yield
    stop_scheduler()


# Public deployments should disable interactive API docs (Swagger / ReDoc / OpenAPI schema).
_DOCS_DISABLED = os.environ.get("LOTTOLAB_DISABLE_DOCS", "").strip().lower() in ("1", "true", "yes")

app = FastAPI(
    title="彩数观测站 (LottoLab) API",
    version="0.1.0",
    description="双色球 & 大乐透本地数据分析、回测落库与 3D 观测站后端服务",
    lifespan=lifespan,
    docs_url=None if _DOCS_DISABLED else "/docs",
    redoc_url=None if _DOCS_DISABLED else "/redoc",
    openapi_url=None if _DOCS_DISABLED else "/openapi.json",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/api/health", tags=["system"])
def health_check():
    return {"status": "ok", "service": "lottolab"}


app.include_router(system_router, prefix="/api")
app.include_router(draws_router, prefix="/api")
app.include_router(stats_router, prefix="/api")
app.include_router(arena_router, prefix="/api")
app.include_router(budget_router, prefix="/api")
for _private_router in get_private_routers():
    app.include_router(_private_router, prefix="/api")

# Serve built frontend automatically when available (single-port server & .exe mode)
if FRONTEND_DIST.exists():
    app.mount("/", StaticFiles(directory=str(FRONTEND_DIST), html=True), name="frontend")
