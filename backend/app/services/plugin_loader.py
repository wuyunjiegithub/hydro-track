"""Optional local private strategy plugin loader.

Open-source builds work cleanly with zero private plugins installed.
Local developers can place private strategy packages under `app/private_plugins/`
(gitignored) exposing `register_plugins() -> list[PrivateStrategyPlugin]`.
"""

import importlib
import logging
from dataclasses import dataclass
from typing import Any, Callable

from fastapi import APIRouter

logger = logging.getLogger("lottolab.plugins")


@dataclass
class PrivateStrategyPlugin:
    id: str
    name: str
    tagline: str
    description: str
    router: APIRouter | None
    run_backtest: Callable[..., dict[str, Any]]
    explain: Callable[..., dict[str, Any]]
    build_budget_pool: Callable[..., dict[str, Any]]


_LOADED = False
_PLUGINS: dict[str, PrivateStrategyPlugin] = {}


def _ensure_loaded() -> None:
    global _LOADED
    if _LOADED:
        return
    _LOADED = True
    try:
        mod = importlib.import_module("app.private_plugins")
        register = getattr(mod, "register_plugins", None)
        if callable(register):
            for plugin in register():
                _PLUGINS[plugin.id] = plugin
            if _PLUGINS:
                logger.info("Loaded %d local private plugin(s): %s", len(_PLUGINS), list(_PLUGINS.keys()))
    except ModuleNotFoundError:
        # Normal for open-source deployments without private_plugins/
        pass
    except Exception as exc:
        logger.warning("Failed to load local private_plugins: %s", exc)


def list_private_plugins() -> list[PrivateStrategyPlugin]:
    _ensure_loaded()
    return list(_PLUGINS.values())


def get_private_plugin(plugin_id: str) -> PrivateStrategyPlugin | None:
    _ensure_loaded()
    return _PLUGINS.get(plugin_id)


def get_private_routers() -> list[APIRouter]:
    _ensure_loaded()
    return [p.router for p in _PLUGINS.values() if p.router is not None]
