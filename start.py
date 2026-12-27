"""LottoLab one-click launcher (starts Backend FastAPI + Frontend Vite cleanly)."""

import os
import signal
import socket
import subprocess
import sys
import time
import urllib.request
import webbrowser
from pathlib import Path

ROOT = Path(__file__).resolve().parent
BACKEND_DIR = ROOT / "backend"
FRONTEND_DIR = ROOT / "frontend"
VENV_PYTHON = BACKEND_DIR / ".venv" / "Scripts" / "python.exe"
VENV_PIP = BACKEND_DIR / ".venv" / "Scripts" / "pip.exe"
VENV_UVICORN = BACKEND_DIR / ".venv" / "Scripts" / "uvicorn.exe"


def get_lan_ip() -> str:
    try:
        for info in socket.getaddrinfo(socket.gethostname(), None, socket.AF_INET):
            ip = info[4][0]
            if ip.startswith(("127.", "169.254.", "198.18.")):
                continue
            if ip.startswith(("192.168.", "10.")):
                return ip
    except Exception:
        pass
    return "127.0.0.1"


def ensure_dependencies() -> None:
    if not VENV_PYTHON.exists():
        print("[LottoLab] 正在创建后端虚拟环境并安装依赖...")
        subprocess.check_call([sys.executable, "-m", "venv", str(BACKEND_DIR / ".venv")])
        subprocess.check_call([str(VENV_PIP), "install", "-r", str(BACKEND_DIR / "requirements.txt")])

    if not (FRONTEND_DIR / "node_modules").exists():
        print("[LottoLab] 正在安装前端依赖...")
        npm_cmd = "npm.cmd" if os.name == "nt" else "npm"
        subprocess.check_call([npm_cmd, "install"], cwd=str(FRONTEND_DIR))


def wait_http(url: str, timeout_sec: float = 20.0) -> bool:
    deadline = time.time() + timeout_sec
    while time.time() < deadline:
        try:
            with urllib.request.urlopen(url, timeout=1.5) as resp:
                if resp.status < 500:
                    return True
        except Exception:
            time.sleep(0.4)
    return False


def main() -> int:
    if "--check" in sys.argv:
        print("[LottoLab] Launcher self-check OK")
        print(f"  Root:     {ROOT}")
        print(f"  Venv:     {VENV_PYTHON.exists()}")
        print(f"  Frontend: {(FRONTEND_DIR / 'node_modules').exists()}")
        print(f"  LAN IP:   {get_lan_ip()}")
        return 0

    ensure_dependencies()

    npm_cmd = "npm.cmd" if os.name == "nt" else "npm"
    print("=" * 56)
    print("  彩数观测站 · LottoLab 正在启动")
    print("=" * 56)

    backend_proc = subprocess.Popen(
        [str(VENV_UVICORN), "app.main:app", "--host", "0.0.0.0", "--port", "8000"],
        cwd=str(BACKEND_DIR),
    )

    frontend_proc = subprocess.Popen(
        [npm_cmd, "run", "dev"],
        cwd=str(FRONTEND_DIR),
    )

    procs = [backend_proc, frontend_proc]

    def cleanup():
        print("\n[LottoLab] 正在停止前后端服务...")
        for p in procs:
            if p.poll() is None:
                try:
                    if os.name == "nt":
                        subprocess.run(
                            ["taskkill", "/F", "/T", "/PID", str(p.pid)],
                            stdout=subprocess.DEVNULL,
                            stderr=subprocess.DEVNULL,
                        )
                    else:
                        p.terminate()
                except Exception:
                    pass

    try:
        wait_http("http://127.0.0.1:8000/api/health", timeout_sec=15)
        ready_fe = wait_http("http://127.0.0.1:5173", timeout_sec=15)

        lan_ip = get_lan_ip()
        print("\n" + "=" * 56)
        print("  LottoLab 已就绪！")
        print("  电脑访问：  http://localhost:5173")
        print(f"  手机访问：  http://{lan_ip}:5173  (同一 Wi-Fi)")
        print("  接口文档：  http://localhost:8000/docs")
        print("  按 Ctrl+C 可一键同时关闭前后端服务")
        print("=" * 56 + "\n")

        if ready_fe and "--no-browser" not in sys.argv:
            webbrowser.open("http://localhost:5173")

        while True:
            if backend_proc.poll() is not None:
                print(f"[LottoLab] 后端进程已退出 (code={backend_proc.returncode})")
                break
            if frontend_proc.poll() is not None:
                print(f"[LottoLab] 前端进程已退出 (code={frontend_proc.returncode})")
                break
            time.sleep(0.8)
    except KeyboardInterrupt:
        pass
    finally:
        cleanup()

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
