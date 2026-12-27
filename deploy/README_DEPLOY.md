# 彩数观测站 (LottoLab) 三端部署与发布指南

本项目一套代码同时支持 **服务器部署 / Windows 零环境单文件 `.exe` / Android 纯离线单机 `.apk`** 三种形态。

---

## 1. 服务器部署（Linux / 云服务器）

### 方式 A：Docker Compose 一键部署（推荐）
将项目上传到服务器后，在项目根目录执行：
```bash
docker compose up -d --build
```
- 访问地址：`http://<服务器IP>:8000`（单进程单端口，FastAPI 同时托管前端页面与 `/api` 接口）。
- 数据持久化：SQLite 数据库自动保存在宿主机的 `./data/lottolab.db`（可将本地已有 `data/lottolab.db` 直接拷贝过去免全量拉取）。
- 时区保障：容器已固定 `TZ=Asia/Shanghai` 且后端定时任务强制北京时间，**开奖日每晚 21:30 自动增量更新**。
- 修改端口：`LOTTOLAB_PORT=9080 docker compose up -d`。

### 方式 B：Linux 裸机直接运行（无 Docker）
```bash
# 1. 构建前端静态文件
cd frontend && npm ci && npm run build && cd ..

# 2. 安装 Python 依赖并启动（单端口 8000）
cd backend
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
LOTTOLAB_DATA_DIR=/opt/lottolab/data uvicorn app.main:app --host 0.0.0.0 --port 8000
```
如需套 Nginx + HTTPS，直接 `proxy_pass http://127.0.0.1:8000;` 即可。

---

## 2. Windows 零环境单机版（单文件 `LottoLab.exe`）

- 成品位置：`release/LottoLab.exe`
- **使用方式**：拷贝到任意一台没有 Python、没有 Node.js 的 Windows 电脑，**直接双击 `LottoLab.exe`**，会自动寻找空闲端口并打开默认浏览器！
- **数据落盘**：首次启动会在 `.exe` 同级目录自动释放内置的全量历史数据库至 `lottolab_data/lottolab.db`（断网也能秒看全部历史期数，联网自动增量更新并保留您的设置与虚拟账本）。
- **重新打包命令**（开发机）：
  ```powershell
  backend\.venv\Scripts\python.exe build_exe.py
  ```

---

## 3. Android 纯离线单机版（`LottoLab-offline.apk`）

- 成品位置：`release/LottoLab-offline.apk`
- **架构特点**：不依赖任何服务器！内置完整历史种子库（6,500+ 期）与纯 TypeScript 离线算法引擎（13 套公开算法 + 本地私有插件扩展 + 2~500 元配票 + 虚拟账本 + 东西方玄学 + Three.js 3D 实验室），数据持久化在手机本地 IndexedDB。
- **手机端联网更新**：点击顶部「手动刷新」时，通过 Capacitor 原生 HTTP 插件直连官源（体彩/福彩/500网）增量同步最新开奖，无需中转服务器。
- **重新打包命令**（开发机）：
  ```powershell
  python scripts\build_apk.py
  ```
