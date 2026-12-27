"""Single-file Windows standalone desktop entrypoint for 彩数观测站 (LottoLab)."""

import multiprocessing
import os
import socket
import sys
import threading
import time
import urllib.request
import webbrowser
from pathlib import Path

# Make sure `app.*` resolves both when running from source and when frozen by PyInstaller
if not getattr(sys, "frozen", False):
    _backend_dir = str(Path(__file__).resolve().parent / "backend")
    if _backend_dir not in sys.path:
        sys.path.insert(0, _backend_dir)


def _find_free_port(start_port: int = 8000, max_tries: int = 30) -> int:
    for port in range(start_port, start_port + max_tries):
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
            s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
            try:
                s.bind(("0.0.0.0", port))
                return port
            except OSError:
                continue
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("0.0.0.0", 0))
        return int(s.getsockname()[1])


def _wait_for_health(port: int, timeout_s: float = 20.0) -> bool:
    url = f"http://127.0.0.1:{port}/api/health"
    deadline = time.time() + timeout_s
    while time.time() < deadline:
        try:
            with urllib.request.urlopen(url, timeout=1.5) as resp:
                if resp.status == 200:
                    return True
        except Exception:
            time.sleep(0.25)
    return False


def main() -> None:
    multiprocessing.freeze_support()
    try:
        if hasattr(sys.stdout, "reconfigure"):
            sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass

    import uvicorn
    from app.api.system import _get_lan_ip
    from app.config import DB_PATH, FRONTEND_DIST
    from app.main import app

    port = int(os.environ.get("LOTTOLAB_PORT") or _find_free_port(8000))
    no_browser = os.environ.get("LOTTOLAB_NO_BROWSER", "").lower() in ("1", "true", "yes")
    lan_ip = _get_lan_ip()

    print("=" * 62)
    print("  彩数观测站 (LottoLab) · 单机零环境版")
    print("=" * 62)
    print(f"  数据位置: {DB_PATH}")
    print(f"  前端目录: {FRONTEND_DIST}")
    print(f"  正在启动内置服务 (端口 {port})...")

    config = uvicorn.Config(
        app=app,
        host="0.0.0.0",
        port=port,
        log_level="warning",
        access_log=False,
    )
    server = uvicorn.Server(config)
    server_thread = threading.Thread(target=server.run, daemon=True, name="lottolab-server")
    server_thread.start()

    if _wait_for_health(port):
        local_url = f"http://127.0.0.1:{port}"
        lan_url = f"http://{lan_ip}:{port}"
        print(f"  [OK] 服务已就绪！")
        print(f"  本机访问: {local_url}")
        print(f"  手机同Wi-Fi访问: {lan_url}")
        print("-" * 62)
        print("  提示: 保持本窗口运行，直接关闭窗口或按 Ctrl+C 即可退出。")
        print("=" * 62)
        if not no_browser:
            webbrowser.open(local_url)
    else:
        print("  [ERROR] 服务启动超时，请检查防火墙或端口占用。")
        sys.exit(1)

    try:
        while server_thread.is_alive():
            server_thread.join(timeout=0.5)
    except KeyboardInterrupt:
        print("\n正在安全关闭观测站服务...")
        server.should_exit = True
        server_thread.join(timeout=5)


if __name__ == "__main__":
    main()
