"""One-click builder for standalone offline Android APK: release/LottoLab-offline.apk."""

import os
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
FRONTEND = ROOT / "frontend"
ANDROID_DIR = FRONTEND / "android"
RELEASE_DIR = ROOT / "release"
DEFAULT_SDK = Path("D:/DevSoft/android-sdk")
DEFAULT_JDK = Path("D:/DevSoft/jdk")


def main() -> None:
    env = os.environ.copy()
    if not env.get("ANDROID_HOME") and DEFAULT_SDK.exists():
        env["ANDROID_HOME"] = str(DEFAULT_SDK)
        env["ANDROID_SDK_ROOT"] = str(DEFAULT_SDK)
    if not env.get("JAVA_HOME") and DEFAULT_JDK.exists():
        env["JAVA_HOME"] = str(DEFAULT_JDK)
        env["PATH"] = f"{DEFAULT_JDK / 'bin'};{env.get('PATH', '')}"

    # 1. Refresh embedded 6,500+ draw seed JSON from local SQLite
    py = ROOT / "backend" / ".venv" / "Scripts" / "python.exe"
    py_cmd = str(py) if py.exists() else sys.executable
    print("[1/4] Exporting compact draws seed JSON...")
    subprocess.run([py_cmd, str(ROOT / "scripts" / "export_seed.py")], cwd=str(ROOT), check=True)

    # 2. Build frontend with VITE_OFFLINE_APK=true
    print("[2/4] Building offline React + Three.js production bundle...")
    build_env = env.copy()
    build_env["VITE_OFFLINE_APK"] = "true"
    subprocess.run(["npm", "run", "build"], cwd=str(FRONTEND), env=build_env, shell=True, check=True)

    # 3. Ensure Android platform exists, apply custom icons, sync web assets
    if not ANDROID_DIR.exists():
        print("[3/4] Initializing Capacitor Android platform...")
        subprocess.run(["npx", "cap", "add", "android"], cwd=str(FRONTEND), env=env, shell=True, check=True)

    subprocess.run([py_cmd, str(ROOT / "scripts" / "generate_apk_icons.py")], cwd=str(ROOT), check=True)
    print("[3/4] Syncing offline bundle into Android project...")
    subprocess.run(["npx", "cap", "sync", "android"], cwd=str(FRONTEND), env=env, shell=True, check=True)

    # 4. Compile installable debug APK via Gradle (with China Maven mirror init script)
    gradlew = ANDROID_DIR / "gradlew.bat"
    init_gradle = ANDROID_DIR / "mirror.init.gradle"
    gradle_cmd = [str(gradlew), "assembleDebug", "--no-daemon"]
    if init_gradle.exists():
        gradle_cmd.extend(["-I", str(init_gradle)])
    print("[4/4] Compiling Android APK via Gradle...")
    subprocess.run(gradle_cmd, cwd=str(ANDROID_DIR), env=env, check=True)

    apk_src = ANDROID_DIR / "app" / "build" / "outputs" / "apk" / "debug" / "app-debug.apk"
    if not apk_src.exists():
        raise FileNotFoundError(f"APK output missing: {apk_src}")

    RELEASE_DIR.mkdir(parents=True, exist_ok=True)
    apk_dst = RELEASE_DIR / "LottoLab-offline.apk"
    shutil.copy2(apk_src, apk_dst)
    size_mb = apk_dst.stat().st_size / (1024 * 1024)
    print(f"[SUCCESS] Standalone offline Android APK ready: {apk_dst} ({size_mb:.2f} MB)")


if __name__ == "__main__":
    main()
