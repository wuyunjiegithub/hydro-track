# 彩数观测站 · LottoLab

[![Release v1.0.0](https://img.shields.io/badge/release-v1.0.0-06b6d4?style=flat-square)](https://github.com/wuyunjiegithub/hydro-track/releases/tag/v1.0.0)
[![Python 3.13](https://img.shields.io/badge/Python-3.13%20%7C%20FastAPI-3b82f6?style=flat-square)](backend/requirements.txt)
[![React 19](https://img.shields.io/badge/React%2019-TypeScript%20%7C%20Three.js-f43f5e?style=flat-square)](frontend/package.json)
[![Platforms](https://img.shields.io/badge/Deploy-Docker%20%7C%20Win%20EXE%20%7C%20Android%20APK-10b981?style=flat-square)](https://github.com/wuyunjiegithub/hydro-track/releases/tag/v1.0.0)
[![License: MIT](https://img.shields.io/badge/License-MIT-eab308?style=flat-square)](LICENSE)

> **深空科幻观测站风格的「双色球 / 超级大乐透」全栈数据分析、13 算法零未来函数回测擂台、2~500 元智能配票与 Three.js 3D 可视化实验室。**
> 一套代码同时支持 **云服务器 Docker 部署**、**Windows 零环境单文件 `.exe`** 与 **Android 纯离线单机 `.apk`**，PC 端双栏驾驶舱优先且完整适配移动端浏览器。

## 项目简介

**彩数观测站（LottoLab）** 是一款面向个人数据研究与趣味探索的开源项目：将双色球与超级大乐透自 2003 / 2007 年至今 **6,500+ 期**完整历史开奖数据同步至本地数据库，摆脱传统枯燥的表格管理后台，以深空科幻观测站的方式呈现多维统计、三维可视化与策略回测。

你可以在这里：
- 一键切换**双色球 / 大乐透**，开奖日每晚 `21:30` 自动增量同步，也支持手动一键刷新；
- 在**算法擂台**中让 13 套策略（数理统计 + 东西方玄学）与纯机选的**「随机猴子」对照组**同台滚动回测 PK，附大白话原理、数学公式与真实期号算例；
- 输入 **2~500 元**预算智能对比单式、复式与胆拖结构，体验**东西方玄学趣味排盘**（含 3D 翻牌塔罗三牌阵），并通过**模拟账本**零成本跟进每期开奖结算；
- 在 **Three.js 3D 数据实验室** 中拖拽观察多周期冷热柱阵、共现伴生星云与和值/跨度/AC 值三维相位空间（支持一键降级 2D 轻量视图）。

> 📦 **开箱即用下载**：不想配环境？直接前往 **[Releases v1.0.0](https://github.com/wuyunjiegithub/hydro-track/releases/tag/v1.0.0)** 下载 Windows 单文件 `.exe`（约 22 MB，双击即开）或 Android 纯离线 `.apk`（约 5.2 MB，断网可用）。

![总览驾驶舱](docs/images/01_overview.png)

---

## 核心特性一览

| 模块 | 核心亮点 |
| :--- | :--- |
| **双彩种无缝切换** | 顶部胶囊一键切换 **双色球（33选6 + 16选1）** 与 **超级大乐透（35选5 + 12选2，支持 3 元追加）**，自动切换主题光影与全部选单持久化记忆（`localStorage`）。 |
| **多源自动数据同步** | 启动自动增量补齐 + **开奖日每晚 21:30 定时抓取**（北京时间，含 `21:33 → 21:38 → 21:45 → 22:00 → 22:30` 阶梯重试）+ 手动一键刷新；内置 2003/2007 至今 **6,500+ 期**完整历史数据。 |
| **历史档案与深度统计** | 多分隔符组合搜号、互动五档冷热彩球走势图、全历史复式撞号奖金核查、单号冷热/遗漏/欲出指数、**2~6 号多球组合排行**（含前/后/跨区及零出现补全）、交互拍档反查与 9 项宏观形态分布。 |
| **Three.js 3D 实验室** | 实用优先的三维分析：**3D 时空冷热柱阵**（四维纵深 + `1.0x` 理论平面）、**3D 共现伴生星云**（高热 / 极冷逆向双视角 + 3 号铁三角点亮）、**3D 形态相位立方体**（`P10~P90` 核心盒 + 自选号 CT 体检），支持一键降级 2D 平面图。 |
| **13 算法回测擂台** | 涵盖经典统计、热门数理、东西方玄学、**随机猴子对照组**，并预留本地私有策略插件扩展口（默认 `.gitignore` 隔离）；严格零未来函数 + 真实历史浮动奖金核算 + **SQLite 两层缓存落库**（切换预算秒开），PC 端左右独立双滚动驾驶舱，自带大白话原理与实时公式演练。 |
| **2~500 元配票与玄学舱** | 根据 2~500 元预算横向对比 4 套购彩结构（多注单式 / 核心胆拖 + 敏感度 / 后区稳健复式 / 前区复式拼单），附精确超几何回血概率、自由配票沙盒、**东西方玄学趣味排盘**（五行日柱 / 64 卦梅花易数 / 12 星座月相 / 3D 翻牌塔罗三牌阵）与虚拟投注账本（开奖自动算奖）。 |

---

## 界面实景预览

### 1. Three.js 3D 时空冷热柱阵 & 3D 共现伴生星云
![3D 时空冷热柱阵](docs/images/04_3d_terrain.png)
![3D 共现伴生星云](docs/images/05_3d_galaxy.png)

### 2. 全算法零未来函数回测擂台（左右独立双滚动驾驶舱）
![算法擂台](docs/images/06_arena.png)

### 3. 2~500 元智能预算配票方案对比
![2~500 元智能预算配票](docs/images/07_budget_plans.png)

### 4. 东西方玄学趣味排盘（五行日柱 · 64 卦 · 星座月相 · 3D 翻牌塔罗）
![西方星座与 3D 塔罗牌阵](docs/images/09_fortune_west.png)

---

## 系统架构与三端形态

```mermaid
flowchart LR
    subgraph Sources["官源数据采集"]
        S1["体彩官方 webapi.sporttery.cn (DLT)"]
        S2["福彩 cwl.gov.cn / 500.com (SSQ)"]
    end

    subgraph Modes["三端运行形态"]
        M1["云服务器版 (Docker 单容器 :8000)"]
        M2["Windows 零环境单机版 (单文件 LottoLab.exe)"]
        M3["Android 纯离线单机版 (LottoLab-offline.apk)"]
    end

    subgraph Core["核心数据与计算引擎"]
        C1["FastAPI + SQLite WAL (Server / Exe)"]
        C2["纯 TypeScript 离线引擎 + IndexedDB (APK)"]
    end

    Sources --> C1
    Sources -->|"CapacitorHttp 直连"| C2
    C1 --> M1
    C1 --> M2
    C2 --> M3
```

### 技术栈
- **后端**：Python 3.13 · FastAPI · SQLAlchemy 2.x · SQLite (WAL) · APScheduler (`Asia/Shanghai`) · NumPy · httpx（轻量无重型 ML 框架）
- **前端**：React 19 · TypeScript · Vite 6 · TailwindCSS v4 · Three.js (`OrbitControls`) · Lucide Icons
- **打包封装**：Docker 多阶段镜像 · PyInstaller (`--onefile`) · Capacitor 9 Android（内嵌纯 TypeScript 离线引擎）

---

## 快速启动与部署

### 方式一：本地开发一键启动（Windows）
在项目根目录直接双击或命令行运行：
```powershell
start.bat
```
- 前端地址：`http://localhost:5173`（支持同 Wi-Fi 手机访问）
- 后端 API：`http://localhost:8000/docs`

### 方式二：云服务器 Docker 一键部署（推荐）
将项目传至 Linux 服务器后执行（若 8000 端口已被占用，可通过 `LOTTOLAB_PORT` 指定新端口）：
```bash
# 默认 8000 端口
docker compose up -d --build

# 自定义端口（例如 8088）
LOTTOLAB_PORT=8088 docker compose up -d --build
```
- SQLite 数据自动挂载至宿主机 `./data/lottolab.db`；容器内置 `TZ=Asia/Shanghai`，开奖日每晚 21:30 自动同步。
- 更多裸机部署与 Nginx 反代说明见 [deploy/README_DEPLOY.md](deploy/README_DEPLOY.md)。

### 方式三：Windows 零环境单文件 `.exe`
- 直接从 [Releases v1.0.0](https://github.com/wuyunjiegithub/hydro-track/releases/tag/v1.0.0) 下载 `LottoLab-v1.0.0-win-x64.exe`（或本机打包后的 `release/LottoLab.exe`，约 22 MB）拷贝到任意没有 Python / Node.js 的 Windows 电脑，**双击即可启动并自动打开浏览器**。
- 首次启动会在 `.exe` 同级自动释放内置的 6,500+ 期历史库至 `lottolab_data/lottolab.db`，断网也能立即浏览与分析。
- 重新打包命令：
  ```powershell
  backend\.venv\Scripts\python.exe build_exe.py
  ```

### 方式四：Android 纯离线单机 `.apk`
- 直接从 [Releases v1.0.0](https://github.com/wuyunjiegithub/hydro-track/releases/tag/v1.0.0) 下载 `LottoLab-v1.0.0-android-offline.apk`（或本机打包后的 `release/LottoLab-offline.apk`，约 5.2 MB）发送到安卓手机（Android 8.0+）点击安装，或数据线执行：
  ```powershell
  adb install -r release\LottoLab-offline.apk
  ```
- **纯离线零服务器运行**：内置全部 6,500+ 期种子数据与 13 算法离线计算引擎，数据存于手机本地 IndexedDB；联网状态下点击「手动刷新」可直连官源增量更新。
- 重新打包命令：
  ```powershell
  backend\.venv\Scripts\python.exe scripts\build_apk.py
  ```

---

## 目录结构

```text
hydro-track/
├── backend/                  # Python FastAPI 后端（同步/统计/13算法/回测缓存/配票/3D聚合/私有插件加载器）
│   ├── app/
│   │   ├── api/              # REST 路由 (system, draws, stats, arena, budget)
│   │   ├── models/           # SQLAlchemy ORM 表定义
│   │   └── services/         # 核心计算服务、plugin_loader 与 21:30 定时调度器
│   └── requirements.txt
├── frontend/                 # React 19 + TypeScript + Three.js 前端
│   ├── src/
│   │   ├── views/            # 五大主视口 (Overview, Archive, StatsLab, Arena, Budget)
│   │   ├── components/       # 3D 视口、走势图、撞号核查、玄学排盘、设置抽屉
│   │   ├── plugins/          # 可选本地私有 UI 插件动态注册器
│   │   └── offline/          # Android APK 专属纯 TypeScript 完整离线引擎
│   ├── android/              # Capacitor 9 原生 Android 工程
│   └── public/seed/          # 紧凑历史种子库 (draws_seed.json)
├── docs/                     # 使用手册与高清界面截图
│   ├── USER_MANUAL.md        # 详细图文使用手册
│   └── images/               # 实景截图目录
├── deploy/                   # 服务器部署文档
├── Dockerfile                # 多阶段生产容器镜像
├── docker-compose.yml        # 一键 Docker Compose 编排
├── desktop_entry.py          # Windows 单文件 .exe 启动入口
├── build_exe.py              # 一键打包 release/LottoLab.exe
├── scripts/                  # 离线种子导出、APK 图标生成与一键编包脚本
└── start.bat / start.py      # Windows 本地开发一键启动脚本
```

---

## 详细使用手册

请移步查看完整图文教程 👉 **[《彩数观测站 · 图文使用手册》](docs/USER_MANUAL.md)**，涵盖每个模块的操作步骤、13 套内置算法原理与本地私有策略插件扩展方法。

---

## 开源协议与免责声明

- **开源协议（MIT）**：本仓库源代码基于 [MIT License](LICENSE) 开源，软件按“现状（AS IS）”提供，不附带任何明示或暗示的担保。
- **随机性与非投注建议声明**：双色球与超级大乐透开奖均为严格独立的物理随机过程。本项目提供的历史统计、Three.js 3D 观测、13 套算法零未来函数回测及东西方玄学趣味排盘**仅供个人数据研究、编程学习与娱乐参考，无法预测未来开奖结果，亦不构成任何购彩建议、投资建议或中奖/收益承诺**。软件内置的「模拟账本」仅用于本地记录与数学演练，不涉及任何真实购彩、代购或资金交易；因参考或使用本项目产生的任何决策与财产损失均由使用者自行承担。请严格遵守所在地区法律法规（未满 18 周岁禁止购彩），量力而行、理性购彩。
- **数据来源与准确性声明**：历史及增量开奖数据采集自公开渠道（如 `webapi.sporttery.cn`、`cwl.gov.cn`、`500.com` 等），原始数据版权归对应发布机构所有。本项目不保证第三方接口的持续可用性、实时性或绝对准确性，实际开奖号码、奖池及中奖金额请一律以官方公告为准；请勿滥用数据同步脚本进行高频请求或商业抓取。
- **非官方与合规使用声明**：本项目为个人开源研究作品，与体育彩票、福利彩票及任何官方彩票机构无任何隶属、合作或背书关系。严禁将本项目用于搭建非法私彩、赌博平台、收费“预测/荐号”欺诈服务或其他违反法律法规的用途；因违规使用或二次分发引发的一切法律责任由使用者自行承担。
