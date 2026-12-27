"""Plain-Chinese explanations, exact mathematical formulas, and live real-data numerical walkthroughs for all strategies."""

import math
import statistics
from collections import Counter
from datetime import date, datetime
from typing import Any

from sqlalchemy.orm import Session

from app.config import get_game_config
from app.services.algorithms import (
    FIBONACCI_GAPS,
    STRATEGY_MAP,
    TAIL_WUXING,
    WUXING_GENERATED_BY,
    WUXING_GENERATES,
    WUXING_OVERCOMES,
)
from app.services.features import compute_ganzhi_day
from app.services.plugin_loader import get_private_plugin
from app.services.scheduler import get_next_draw_info
from app.services.stats import _load_draws_desc


def _infer_next_issue(latest_issue: str) -> str:
    digits = "".join(ch for ch in latest_issue if ch.isdigit())
    return str(int(digits) + 1).zfill(len(digits)) if digits else "NEXT"


def explain_strategy(
    db: Session,
    strategy_id: str,
    lottery_type: str = "ssq",
) -> dict[str, Any]:
    """Return plain-Chinese logic, formulas, steps, pros/cons, and a LIVE numerical walkthrough on current DB data."""
    cfg = get_game_config(lottery_type)
    draws_desc, total_all = _load_draws_desc(db, lottery_type, None)
    if total_all < 20:
        raise ValueError("历史数据不足，无法生成演练案例")
    draws_asc = list(reversed(draws_desc))

    latest = draws_asc[-1]
    next_issue = _infer_next_issue(latest["draw_number"])
    sched = get_next_draw_info(lottery_type)
    next_date = (
        datetime.fromisoformat(sched["next_draw_at"]).date()
        if sched.get("next_draw_at")
        else date.today()
    )
    target_meta = {"draw_number": next_issue, "draw_date": next_date}

    # Optional local private strategy plugin
    private = get_private_plugin(strategy_id)
    if private is not None:
        return private.explain(db, lottery_type=lottery_type)

    if strategy_id not in STRATEGY_MAP:
        raise ValueError(f"未知策略: {strategy_id}")

    strat = STRATEGY_MAP[strategy_id]
    scored = strat.score(draws_asc, cfg, target_meta)
    top1 = scored["front"][0]
    top2 = scored["front"][1]
    n1 = top1["number"]
    last_front = list(latest["front"])

    if strategy_id == "markov":
        slice_d = draws_asc[-500:]
        hits_detail = []
        total_p = 0.0
        for c in last_front:
            c_cnt = sum(1 for i in range(len(slice_d) - 1) if c in slice_d[i]["front_set"])
            cn_cnt = sum(
                1 for i in range(len(slice_d) - 1)
                if c in slice_d[i]["front_set"] and n1 in slice_d[i + 1]["front_set"]
            )
            p = (cn_cnt + 0.5) / (c_cnt + 0.5 * cfg.front_range)
            total_p += p
            hits_detail.append(f"出{c:02d}后下期出{n1:02d}: {cn_cnt}/{c_cnt}次 → P={p:.4f}")
        avg_p = total_p / len(last_front)
        return {
            "strategy_id": strat.id,
            "name": strat.name,
            "category": strat.category,
            "plain_english": "把彩票当成「接力赛」：看看上一期刚开出的这几个球，在过去 500 期历史里，它们每次露面之后，下一期最容易“接棒”跑出来的是哪几个球？把上期所有球的“下一棒概率”求个平均，得分最高的球排前面。",
            "formulas": [
                {"label": "单球转移概率 (Laplace 平滑)", "expr": "P(j | i) = (Count(i → j) + α) / (Count(i) + α · M)，其中 α = 0.5，M 为号码总数"},
                {"label": "下期综合转移得分", "expr": "Score(j) = (1 / |S_{t-1}|) · Σ_{i ∈ S_{t-1}} P(j | i)"},
            ],
            "steps": [
                "取最近 500 期开奖记录，扫描所有相邻两期 (t-1 期 → t 期)。",
                "统计每个旧球 i 出现后、下一期新球 j 紧跟着出现的次数，加上 α=0.5 防止小样本 0 概率。",
                "把最新一期开奖号 S_{t-1} 的所有球代入，对每个候选球 j 求平均转移概率并排序。",
            ],
            "live_example": {
                "title": f"以最新一期第 {latest['draw_number']} 期 {last_front} 推演下期第 1 名推荐球 [{n1:02d}]",
                "sample_ball": n1,
                "lines": [
                    f"上期开奖前区 S_{{t-1}} = {last_front}，考察候选球 j = {n1:02d}（M = {cfg.front_range}, α = 0.5）：",
                    *hits_detail[:4],
                    f"全部 {len(last_front)} 球转移概率求均值：Score({n1:02d}) = {avg_p:.5f}（归一化得分 {top1['score']}，排名第 1；第 2 名为 {top2['number']:02d}）。",
                ],
            },
            "pros": "计算快、逻辑直观，擅长捕捉相邻两期之间可能存在的短期斜连或热区轮动。",
            "limitations": "假设“明天只取决于今天”（一阶无记忆性），若摇奖机严格独立随机，历史转移矩阵会趋近均匀分布。",
        }

    if strategy_id == "bayesian":
        total_n = len(draws_asc)
        recent = draws_asc[-30:]
        g_cnt = sum(1 for d in draws_asc if n1 in d["front_set"])
        r_cnt = sum(1 for d in recent if n1 in d["front_set"])
        p0 = g_cnt / total_n
        a0, b0 = p0 * 30.0, (1.0 - p0) * 30.0
        post = (a0 + r_cnt) / (a0 + b0 + 30)
        return {
            "strategy_id": strat.id,
            "name": strat.name,
            "category": strat.category,
            "plain_english": "结合「老底子」和「近况」做动态纠偏：先看一个球过去二十多年的总出现率作为“基础印象（先验）”，再用最近 30 期的新表现去修正它（后验），最后再加一点“和上期开奖球平时爱不爱一起出”的伴生分，既不盲目追近几期，也不完全忽略近期走势。",
            "formulas": [
                {"label": "Beta 共轭先验", "expr": "α₀ = p_global · K,  β₀ = (1 - p_global) · K  （先验强度 K = 30）"},
                {"label": "近 30 期贝叶斯后验均值", "expr": "P_post(n) = (α₀ + hits_30(n)) / (α₀ + β₀ + 30)"},
                {"label": "共现融合最终得分", "expr": "Score(n) = 0.75 · P_post(n) + 0.25 · P_cooccur(n | S_{t-1})"},
            ],
            "steps": [
                "用全量历史算出号码 n 的长期概率 p_global，折算成相当于 30 期经验的先验参数 (α₀, β₀)。",
                "把近 30 期真实出现次数 hits_30 加进去，得出更稳健的后验概率 P_post。",
                "按 75% 后验概率 + 25% 上期伴生共现率合成最终得分。",
            ],
            "live_example": {
                "title": f"实时演练：当前第 1 名推荐球 [{n1:02d}] 的贝叶斯更新计算",
                "sample_ball": n1,
                "lines": [
                    f"全历史 {total_n} 期中，{n1:02d} 共出现 {g_cnt} 次 → p_global = {g_cnt}/{total_n} = {p0:.4f}",
                    f"折算先验（K=30）：α₀ = {a0:.2f}，β₀ = {b0:.2f}",
                    f"近 30 期观测到 {n1:02d} 出现 {r_cnt} 次 → 后验均值 P_post = ({a0:.2f} + {r_cnt}) / 60 = {post:.4f} ({post*100:.2f}%)",
                    f"再与上期 {last_front} 的伴生率按 75%/25% 加权 → 原始分 {top1['raw']}（归一化 {top1['score']} 分，位列第 1）。",
                ],
            },
            "pros": "比纯看近 30 期抗噪能力强得多，不会因为某球偶然连出 2 期就被过度夸大。",
            "limitations": "偏保守稳健，极端冷号由于近 30 期 hits 偏低，在贝叶斯模型里很难排到最前。",
        }

    if strategy_id == "maxent":
        slice_d = draws_asc[-300:]
        freq_n = sum(1 for d in slice_d if n1 in d["front_set"])
        max_f = max(Counter(x for d in slice_d for x in d["front"]).values())
        gap = next((len(slice_d) - 1 - i for i in range(len(slice_d) - 1, -1, -1) if n1 in slice_d[i]["front_set"]), len(slice_d))
        f1 = freq_n / max_f
        f2 = math.exp(-gap / 10.0)
        return {
            "strategy_id": strat.id,
            "name": strat.name,
            "category": strat.category,
            "plain_english": "像给每个球做一份「四科体检打分」：同时看它的 300 期热度 (f₁)、近期活跃度/不沉睡程度 (f₂)、和上期号码的熟人关系 (f₃)、以及越近出现越加分的时间衰减 (f₄)，最后用指数函数把综合优势放大，拉出梯度排名。",
            "formulas": [
                {"label": "四维特征函数", "expr": "f₁ = freq/max_freq,  f₂ = exp(-gap / 10),  f₃ = cooccur/(N+1),  f₄ = Σ exp(-0.08·age)/12"},
                {"label": "对数线性最大熵模型", "expr": "Score(n) = exp(1.0·f₁ + 1.6·f₂ + 1.5·f₃ + 0.8·f₄)"},
            ],
            "steps": [
                "在近 300 期窗口里，对每个号码计算四项归一化或衰减特征 f₁~f₄。",
                "按预设权重做线性加权得到对数几率 logit。",
                "通过指数函数 exp(logit) 转化为正数概率权重并排序。",
            ],
            "live_example": {
                "title": f"实时演练：第 1 名推荐球 [{n1:02d}] 的最大熵四维特征",
                "sample_ball": n1,
                "lines": [
                    f"f₁（近300期归一化频率）：出现 {freq_n} 次 / 最高 {max_f} 次 = {f1:.3f}",
                    f"f₂（遗漏近度指数）：当前遗漏 {gap} 期 → exp(-{gap}/10) = {f2:.3f}",
                    f"f₃（上期伴生共现）与 f₄（时间衰减）综合代入 exp(Σ λᵢfᵢ) → 原始分 {top1['raw']}（归一化 {top1['score']} 分，排第 1）。",
                ],
            },
            "pros": "兼顾多维信号，通过指数放大能清晰挑出各项指标都不拉胯的“全能型”热温球。",
            "limitations": "f₂ 偏好近期活跃球，对长期大冷号不够敏感。",
        }

    if strategy_id == "quant4":
        slice_d = draws_asc[-200:]
        c20 = sum(1 for d in slice_d[-20:] if n1 in d["front_set"])
        c50 = sum(1 for d in slice_d[-50:] if n1 in d["front_set"])
        c100 = sum(1 for d in slice_d[-100:] if n1 in d["front_set"])
        pos = [i for i, d in enumerate(slice_d) if n1 in d["front_set"]]
        cur_m = len(slice_d) - 1 - pos[-1] if pos else len(slice_d)
        avg_m = (pos[-1] - pos[0]) / (len(pos) - 1) if len(pos) >= 2 else len(slice_d)
        ratio = cur_m / max(avg_m, 0.5)
        gauss = math.exp(-((ratio - 1.0) ** 2) / (2 * 0.85 * 0.85))
        return {
            "strategy_id": strat.id,
            "name": strat.name,
            "category": strat.category,
            "plain_english": "这是参考老版本升级来的「多因子量化选股模型」：不只看冷热，而是把近 20/50/100 期热度（35%）、正好卡在平均遗漏周期附近的高斯节奏分（30%）、冷区补偿（13%）、重号习惯（12%）和连号习惯（10%）五股力量拧成一股绳综合排名。",
            "formulas": [
                {"label": "多窗热力", "expr": "Hot(n) = 0.5·(c20/20) + 0.3·(c50/50) + 0.2·(c100/100)"},
                {"label": "高斯遗漏节奏峰", "expr": "MissPeak(n) = exp( -(cur_miss / avg_miss - 1.0)² / (2 × 0.85²) )"},
                {"label": "综合四层量化分", "expr": "Score = 0.35·Hot' + 0.30·MissPeak' + 0.13·Zone' + 0.12·Repeat' + 0.10·Consec'"},
            ],
            "steps": [
                "分别算出近 20/50/100 期加权热力，捕捉短中长三级热度。",
                "用高斯钟形曲线给“当前遗漏 ≈ 自身平均遗漏”的号码最高节奏分（太刚出或太极冷都适当降权）。",
                "叠加三区冷热补偿、自身历史重号率与邻号连出率，全部 0~1 归一化后按权重求和。",
            ],
            "live_example": {
                "title": f"实时演练：第 1 名推荐球 [{n1:02d}] 的四层量化因子拆解",
                "sample_ball": n1,
                "lines": [
                    f"多窗出现次数：近20期 {c20} 次 / 近50期 {c50} 次 / 近100期 {c100} 次",
                    f"遗漏节奏：当前遗漏 {cur_m} 期，自身平均间隔 {avg_m:.2f} 期 → 遗漏比 = {ratio:.2f} → 高斯峰分 = {gauss:.3f}",
                    f"叠加冷区、重号、连号归一化加权 → 综合原始分 {top1['raw']}（{top1['reason']}，排第 1）。",
                ],
            },
            "pros": "因子最全面均衡，不容易走极端，回测里表现通常较稳健。",
            "limitations": "因子权重为经验设定，不同历史阶段各因子的相对表现会漂移。",
        }

    if strategy_id == "hot_momentum":
        slice_d = draws_asc[-120:]
        r15 = sum(1 for d in slice_d[-15:] if n1 in d["front_set"])
        return {
            "strategy_id": strat.id,
            "name": strat.name,
            "category": strat.category,
            "plain_english": "标准的「顺势追涨派」：认为近期热得发烫的号惯性还在。越靠近最新一期出现的球，给的分数越重；越早之前的开奖影响按指数衰减几乎归零，专门抓当下最活跃的热号。",
            "formulas": [
                {"label": "指数移动平均动量 (EMA)", "expr": "Score(n) = Σ_{k=0}^{119} 1[n ∈ Draw_{t-1-k}] · exp(-0.06 · k)"},
            ],
            "steps": [
                "回看最近 120 期，距今第 k 期（0=最新一期）的权重为 exp(-0.06k)。",
                "约每往回退 11.5 期权重减半，把号码 n 出现过的每一期权重全部累加。",
                "总分最高的就是当下短期动量最强的热号。",
            ],
            "live_example": {
                "title": f"实时演练：当前动量第 1 名热号 [{n1:02d}]",
                "sample_ball": n1,
                "lines": [
                    f"最新期权重 = exp(0) = 1.000；10 期前权重 = exp(-0.6) = 0.549；30 期前权重 = exp(-1.8) = 0.165",
                    f"球 [{n1:02d}] 在近 15 期里狂出 {r15} 次，120 期累加指数动量 EMA = {top1['raw']:.4f}（满分 100，排第 1）。",
                ],
            },
            "pros": "逻辑极简透明，在热号连出阶段命中感强。",
            "limitations": "一旦热号集体熄火进入轮换，会短暂出现连续踏空。",
        }

    if strategy_id == "cold_reversion":
        slice_d = draws_asc[-300:]
        cnt_n = sum(1 for d in slice_d if n1 in d["front_set"])
        gap = next((len(slice_d) - 1 - i for i in range(len(slice_d) - 1, -1, -1) if n1 in slice_d[i]["front_set"]), len(slice_d))
        avg_m = (len(slice_d) - cnt_n) / max(cnt_n, 1)
        desire = gap / max(avg_m, 0.5)
        return {
            "strategy_id": strat.id,
            "name": strat.name,
            "category": strat.category,
            "plain_english": "和热力追踪者完全相反的「蹲坑抄底派」：不看绝对漏了几期，而是看“它平时平均几期出一次，现在憋了多少倍？”——比如一个球平时平均 4 期就露面，现在已经憋了 16 期（欲出指数 = 4.0），就排第一等它回补。",
            "formulas": [
                {"label": "历史平均遗漏", "expr": "avg_miss(n) = (300 - count_300(n)) / max(count_300(n), 1)"},
                {"label": "欲出指数 (遗漏比)", "expr": "Score(n) = current_miss(n) / max(avg_miss(n), 0.5)"},
            ],
            "steps": [
                "在近 300 期统计每个球的出现次数与平均遗漏期数 avg_miss。",
                "用当前连续未出期数除以 avg_miss，得到欲出指数。",
                "欲出指数越高，说明偏离自身常态越远，排位越靠前。",
            ],
            "live_example": {
                "title": f"实时演练：当前最“憋不住”的超期冷号 [{n1:02d}]",
                "sample_ball": n1,
                "lines": [
                    f"近 300 期中 [{n1:02d}] 出现 {cnt_n} 次 → 平均遗漏 avg_miss = (300 - {cnt_n}) / {max(cnt_n,1)} = {avg_m:.2f} 期",
                    f"当前已连续未出 {gap} 期 → 欲出指数 = {gap} / {avg_m:.2f} = {desire:.2f} 倍（排第 1）。",
                ],
            },
            "pros": "非常符合彩民直觉，适合用来从冷号池里挑 1~2 个防爆冷的胆/拖码。",
            "limitations": "冷号可以继续连漏几十期（无记忆性），全买极冷号容易遭遇较长连黑期。",
        }

    if strategy_id == "ramanujan":
        return {
            "strategy_id": strat.id,
            "name": strat.name,
            "category": strat.category,
            "plain_english": "借用印度传奇数学家拉马努金的「数论余数分类」思路：把号码分别除以素数 3、5、7、11 看余数归类，找近期整体偏热的余数家族；同时检查每个号出球间隔是否像节拍器一样有规律（变异系数越低越规律），以及今天是不是正好踩在它的平均节拍点上。",
            "formulas": [
                {"label": "素数模同余热度", "expr": "ModScore(n) = (1/4) · Σ_{m ∈ {3,5,7,11}} ln(1 + obs(n) / E[class(n mod m)])"},
                {"label": "间隔节拍规律度", "expr": "RegScore(n) = exp(-σ_gap / μ_gap)  (变异系数 CV 越小越规律)"},
                {"label": "相位共振 + 合成", "expr": "Score(n) = 0.40·ModScore + 0.30·RegScore + 0.30·exp(-|cur_gap - μ_gap| / μ_gap)"},
            ],
            "steps": [
                "在近 240 期中，把号码按 mod 3 / 5 / 7 / 11 分桶，比较号码自身表现与同余桶均值。",
                "提取号码历史每次出现的间隔序列，计算标准差 ÷ 均值（变异系数 CV）评估节拍稳定性。",
                "检查当前距上次出现的间隔是否接近历史平均节拍 μ_gap，三者加权合分。",
            ],
            "live_example": {
                "title": f"实时演练：拉马努金周期派第 1 名推荐球 [{n1:02d}]",
                "sample_ball": n1,
                "lines": [
                    f"号码 [{n1:02d}] 的素数同余指纹：mod 3 = {n1%3}，mod 5 = {n1%5}，mod 7 = {n1%7}，mod 11 = {n1%11}",
                    f"实测拆解：{top1['reason']}，合成原始分 {top1['raw']}（归一化 {top1['score']} 分，位居榜首）。",
                ],
            },
            "pros": "视角独特，结合了数论余数结构与时间序列节拍周期，与常规冷热法相关性低（适合融合投票）。",
            "limitations": "本质上属于周期假说探索，在强随机摇奖下属于趣味数理流派。",
        }

    if strategy_id == "fibonacci":
        slice_d = draws_asc[-200:]
        gap = next((len(slice_d) - 1 - i for i in range(len(slice_d) - 1, -1, -1) if n1 in slice_d[i]["front_set"]), len(slice_d))
        nearest_fib = min(FIBONACCI_GAPS, key=lambda f: abs(f - gap))
        dist = abs(nearest_fib - gap)
        g1, g2 = cfg.front_range * 0.382, cfg.front_range * 0.618
        return {
            "strategy_id": strat.id,
            "name": strat.name,
            "category": strat.category,
            "plain_english": "民间数理和金融技术分析里很火的「斐波那契共振 + 黄金分割法」：专门找当前遗漏期数刚好踩在斐波那契数（1, 2, 3, 5, 8, 13, 21, 34 期）上的号码，同时给落在整个号码段 0.382 和 0.618 黄金分割点附近的号码加分。",
            "formulas": [
                {"label": "斐波那契遗漏共振", "expr": "FibRes(n) = exp(-0.85 · min_{f ∈ {1,2,3,5,8,13,21,34}} |gap(n) - f|)"},
                {"label": "黄金分割位加权", "expr": "Gold(n) = exp(-3.0 · min(|n - 0.382M|, |n - 0.618M|) / M)"},
                {"label": "综合得分", "expr": "Score(n) = 0.55·FibRes(n) + 0.25·Gold(n) + 0.20·FreqRate(n)"},
            ],
            "steps": [
                "计算每个号码当前的遗漏期数 gap，找到离它最近的斐波那契节点（刚好相等时共振分 = 1.0 满分）。",
                "计算号码位置到 0.382M 和 0.618M 两个黄金分割点的距离并转化为加权分。",
                "按 55% 斐波那契共振 + 25% 黄金位 + 20% 出现率合成最终得分。",
            ],
            "live_example": {
                "title": f"实时演练：黄金斐波那契第 1 名推荐球 [{n1:02d}]",
                "sample_ball": n1,
                "lines": [
                    f"{cfg.name} 前区黄金分割位：0.382×{cfg.front_range} = {g1:.1f}，0.618×{cfg.front_range} = {g2:.1f}",
                    f"球 [{n1:02d}] 当前遗漏 {gap} 期，最近斐波那契节点 F = {nearest_fib}（差值 {dist} → 共振分 exp(-0.85×{dist}) = {math.exp(-0.85*dist):.3f}）",
                    f"合成原始分 {top1['raw']}（{top1['reason']}，位列第 1）。",
                ],
            },
            "pros": "在大乐透回测实测中表现意外亮眼，提供了一种与纯热度互补的周期选号视角。",
            "limitations": "黄金分割位固定偏向中区号码（如 12~14 和 20~22 附近），极端首尾小/大号较难拿到高分。",
        }

    if strategy_id == "wuxing":
        meta = scored["meta"]
        gz, wx_pair = compute_ganzhi_day(next_date)
        stem_wx, branch_wx = wx_pair[0], wx_pair[1]
        return {
            "strategy_id": strat.id,
            "name": strat.name,
            "category": strat.category,
            "plain_english": "把传统「干支历法 + 河图五行 + 阴阳平衡」数字化成严格可回测的规则：先算出开奖当天的天干地支日柱（比如乙亥日属木水），按“木生火、火生土、土生金、金生水、水生木”定出当天旺相五行；再按河图口诀给每个号码尾数定五行（1/6水、2/7火、3/8木、4/9金、5/0土），同时看最近 15 期是奇数（阳）太多还是偶数（阴）太多，做反向阴阳调和！",
            "formulas": [
                {"label": "公历转日柱干支（精确锚点）", "expr": "idx = (10 + (TargetDate - 1900-01-01).days) mod 60 → 天干[idx%10] + 地支[idx%12]"},
                {"label": "河图尾数五行映射", "expr": "尾数 1,6→水 | 2,7→火 | 3,8→木 | 4,9→金 | 5,0→土"},
                {"label": "五行生克 + 阴阳得分", "expr": "Score(n) = W_wuxing(tail(n)) ± Bias_yinyang(近15期奇偶偏态) + 0.25·Rhythm(gap)"},
            ],
            "steps": [
                "精准排盘算出目标开奖日的干支日柱，提取天干主五行与地支五行。",
                "给当日主五行 (+0.35)、相生泄秀 (+0.24)、同支助旺 (+0.22)、相生印绶 (+0.18) 加分，受克五行 (-0.12) 减分。",
                "统计近 15 期奇偶比例：阳亢（奇数>52%）就给偶数加阴分，阴盛（奇数<48%）就给奇数加阳分，再叠温和遗漏节律。",
            ],
            "live_example": {
                "title": f"实时演练：下期开奖日 {next_date.isoformat()} 的五行排盘与第 1 名推荐球 [{n1:02d}]",
                "sample_ball": n1,
                "lines": [
                    f"目标开奖日 {next_date.isoformat()} 精确日柱 = {gz}，五行 = {wx_pair}（天干主{stem_wx}，地支{branch_wx}）",
                    f"相生链推演：{stem_wx}生{WUXING_GENERATES[stem_wx]}、{WUXING_GENERATED_BY[stem_wx]}生{stem_wx}、{stem_wx}克{WUXING_OVERCOMES[stem_wx]} → 当日旺相五行：{', '.join(meta['prosperous_wuxing'])}",
                    f"阴阳调和判定：{meta['yinyang_note']}",
                    f"候选球 [{n1:02d}] 尾数为 {n1%10} 属「{TAIL_WUXING[n1%10]}」（{'阳/奇' if n1%2 else '阴/偶'}）→ {top1['reason']}，排第 1！",
                ],
            },
            "pros": "趣味性拉满、每日排盘完全确定且零未来函数，可以直接拿历史 3,000 期检验“玄学”的真实回测战绩。",
            "limitations": "纯属文化数理娱乐映射，请理性看待，切勿迷信。",
        }

    if strategy_id == "bagua":
        meta = scored["meta"]
        issue_num = int("".join(ch for ch in next_issue if ch.isdigit()) or "1")
        issue_tail = issue_num % 1000
        return {
            "strategy_id": strat.id,
            "name": strat.name,
            "category": strat.category,
            "plain_english": "用邵雍传世的「梅花易数时间起卦法」给每一期开奖起一卦：拿开奖年月日之和除以 8 起上卦，再加上期号尾数除以 8 起下卦、除以 6 定动爻，翻转动爻得出变卦，再查 64 卦得本卦/互卦/变卦！然后把本卦与变卦的先天数（除8余数）、后天数（除9余数）、卦象五行和动爻对应的区间段映射到彩球上打分。",
            "formulas": [
                {"label": "梅花易数起卦公式", "expr": "上卦 = (年+月+日) mod 8;  下卦 = (年+月+日+期号尾数) mod 8;  动爻 = (年+月+日+期号尾数) mod 6"},
                {"label": "先天八卦数表", "expr": "1乾(天/金) 2兑(泽/金) 3离(火) 4震(雷/木) 5巽(风/木) 6坎(水) 7艮(山/土) 8坤(地/土)"},
                {"label": "卦象落球打分", "expr": "Score(n) = 0.25 + 0.42·本卦宫 + 0.26·变卦宫 + 0.22·后天数 + 0.20·卦五行 + 0.18·动爻位"},
            ],
            "steps": [
                "按目标期号与开奖日期确定性起出上卦、下卦与第 1~6 动爻（余 0 取 8 或 6）。",
                "拼出 6 爻本卦，取中间 234/345 爻得互卦，翻转动爻阴阳得变卦，查 64 卦表生成卦象简批。",
                "将号码的 mod 8（先天宫）、mod 9（后天数）、尾数五行与所在六分区段（对应 6 爻）和卦象共振叠加打分。",
            ],
            "live_example": {
                "title": f"实时演练：第 {next_issue} 期 ({next_date.isoformat()}) 梅花易数起卦全过程",
                "sample_ball": n1,
                "lines": [
                    f"上卦 = ({next_date.year}+{next_date.month}+{next_date.day}) mod 8 → {meta['upper_trigram']}",
                    f"下卦 = ({next_date.year}+{next_date.month}+{next_date.day}+{issue_tail}) mod 8 → {meta['lower_trigram']}；动爻 = 第 {meta['moving_line']} 爻",
                    f"成卦：本卦「{meta['main_hexagram']}」· 互卦「{meta['hu_hexagram']}」→ 变卦「{meta['changed_hexagram']}」（{meta['brief']}）",
                    f"落球共振第 1 名：[{n1:02d}]（mod8={(n1%8) or 8}，尾数属{TAIL_WUXING[n1%10]}，{top1['reason']}）。",
                ],
            },
            "pros": "仪式感和文化趣味极强，且完全确定性可复现，能堂堂正正上回测擂台和统计学 PK。",
            "limitations": "传统易数趣味娱乐推演，不能改变摇奖机客观独立随机概率。",
        }

    if strategy_id == "zodiac":
        meta = scored["meta"]
        sun = meta["sun_sign"]
        lunar = meta["lunar"]
        return {
            "strategy_id": strat.id,
            "name": strat.name,
            "category": strat.category,
            "plain_english": "把西方占星里的「太阳星座四象属性（火/土/风/水）+ 幸运尾数」和真实天文「月相盈亏潮汐」结合起来：满月前后月亮照明度接近 100%，给近期活跃热号顺势加权；新月/残月照明度低，转向给超期遗漏的冷号加权；同时按星座的火/水/土/风象偏好给奇偶、中区或模 3 落位加分。",
            "formulas": [
                {"label": "天文月龄与照明度 (朔望月 29.53059 天)", "expr": "age = (Date - 2000-01-06) mod 29.53059;  Illum = (1 - cos(2π · age / 29.53059)) / 2"},
                {"label": "月相冷热潮汐调制", "expr": "LunarScore(n) = Illum · HotNorm(n) + (1 - Illum) · ColdNorm(n)"},
                {"label": "星座四象综合得分", "expr": "Score(n) = 0.25 + 0.36·幸运尾数 + 0.32·LunarScore(n) + 0.14·四象位形(火奇/水偶/土中/风mod3)"},
            ],
            "steps": [
                "根据开奖当日公历日期确定太阳所在黄道星座（如摩羯/水瓶/双鱼等），提取其四象属性与 3 个幸运尾数。",
                "按精确朔望月周期计算当日月龄与月面照明度 Illum ∈ [0, 1]：月圆偏热、月缺偏冷。",
                "将幸运尾数命中 (+0.36)、月相冷热调制 (+0.32) 与四象位形共鸣 (+0.14) 相加得到最终排序。",
            ],
            "live_example": {
                "title": f"实时演练：下期开奖日 {next_date.isoformat()} 的太阳星象与月相排盘",
                "sample_ball": n1,
                "lines": [
                    f"当日太阳星座：{sun['symbol']} {sun['name']}（{sun['element']}象 · 守护星 {sun['ruler']} · 幸运尾数 {meta['lucky_tails']}）",
                    f"天文月相：{lunar['icon']} {lunar['name']}（月龄 {lunar['age']} 天，照明度 {lunar['illumination']}% → {lunar['energy']}）",
                    f"当日星象财运指数：{'★' * meta['wealth_stars']}{'☆' * (5 - meta['wealth_stars'])}，幸运色「{meta['lucky_color']}」",
                    f"头号星象共鸣球：[{n1:02d}]（尾数 {n1%10}，{top1['reason']}，归一化 {top1['score']} 分）。",
                ],
            },
            "pros": "将西方星象、精确天文月相与统计冷热指标有机融合，既有情绪价值又能上擂台与东方五行八卦一较高下。",
            "limitations": "天体月相与摇奖机物理出球无因果关联，仅供趣味研究与娱乐。",
        }

    if strategy_id == "tarot":
        meta = scored["meta"]
        spread = meta["spread"]
        up_cnt = sum(1 for c in spread if not c["is_reversed"])
        card_str = " / ".join(f"{c['roman']}·{c['name']}({c['orientation']})" for c in spread)
        return {
            "strategy_id": strat.id,
            "name": strat.name,
            "category": strat.category,
            "plain_english": "从经典的 22 张韦特大阿卡纳（0 愚者 ~ XXI 世界）里，按每期期号确定性地抽出一组「过去 / 现在 / 未来」三牌阵！每张牌都有专属圣数（0~21）和正位/逆位状态：三张牌的牌号和它们的镜像补数直接锁定核心锚点球，正位牌占优时顺势追温热号，逆位牌占优时反转博深冷回补号。",
            "formulas": [
                {"label": "确定性三牌阵抽取", "expr": "Seed = MD5(彩种 : 期号 : 日期) → 无放回抽取 3 张大阿卡纳 (约 35% 概率逆位)"},
                {"label": "牌号锚点与镜像映射", "expr": "anchor(v) = (v mod M) + 1,   mirror(v) = M - anchor(v) + 1  (v ∈ 0..21)"},
                {"label": "正逆位极性调制得分", "expr": "Score(n) = 0.25 + 0.45·锚点命中 + 0.22·牌数同尾 + 0.28·Polarity(正位偏热 / 逆位偏冷)"},
            ],
            "steps": [
                "用目标期号与日期生成固定随机种子，从 22 张大阿卡纳中抽取「过去 / 现在 / 未来」三张牌并判定正逆位。",
                "将三张牌的编号 v 映射到号码区间 [1..M] 得到直接锚点与镜像补数锚点，并提取三张牌的尾数集合。",
                "计算正逆位综合极性 Bias ∈ [-1, +1]：正位多则加权近期热号，逆位多则加权高遗漏冷号，合成最终选球排名。",
            ],
            "live_example": {
                "title": f"实时演练：第 {next_issue} 期 ({next_date.isoformat()}) 大阿卡纳三牌阵拆解",
                "sample_ball": n1,
                "lines": [
                    f"本期天机定阵：{card_str}",
                    f"牌阵极性：{up_cnt} 正 {3 - up_cnt} 逆 → {meta['overall_energy']}",
                    f"三牌牌意：{spread[0]['name']}({spread[0]['meaning']}) | {spread[1]['name']}({spread[1]['meaning']}) | {spread[2]['name']}({spread[2]['meaning']})",
                    f"牌阵感应第 1 名球：[{n1:02d}]（{top1['reason']}，归一化 {top1['score']} 分）。",
                ],
            },
            "pros": "完整内置 22 张大阿卡纳正逆位牌意，既可在回测擂台确定性复现打分，也能在「星象与塔罗」页亲手洗牌翻牌互动。",
            "limitations": "纯属神秘学趣味娱乐机制，不具备预测真实随机开奖的统计能力。",
        }

    # random_monkey baseline
    return {
        "strategy_id": strat.id,
        "name": strat.name,
        "category": strat.category,
        "plain_english": "就是一只「闭眼瞎抓球的猴子」：完全不看任何历史数据、不看冷热、不看五行八卦，每期纯粹按均匀概率随机乱选。把它放进擂台的唯一目的，是当一面“照妖镜”——如果一个号称高大上的算法跑 100 期连瞎抓的猴子都打不过，就说明它并没有带来超额优势！",
        "formulas": [
            {"label": "均匀随机采样", "expr": "Score(n) ~ Uniform(0, 1)，种子 Seed = MD5(彩种 + 期号) 保证可复现"},
        ],
        "steps": [
            "用当前期号字符串哈希初始化伪随机数发生器（确保每次看同一期结果一致，避免来回抖动）。",
            "给每个号码独立生成 (0, 1) 均匀随机数并排序取前 N 个组票。",
            "和所有算法花一样的预算跑完回测，算出基准 ROI 与有奖率供横向照镜子。",
        ],
        "live_example": {
            "title": f"对照组演练：第 {next_issue} 期纯随机种子",
            "sample_ball": n1,
            "lines": [
                f"随机种子标签：{scored['meta'].get('seed_tag')}（完全不读取历史开奖记录）",
                f"本期均匀随机排头球为 [{n1:02d}]（所有号码理论上长期出现概率完全相等）。",
            ],
        },
        "pros": "最诚实、最科学的量化对照组，帮您保持清醒、识破伪规律。",
        "limitations": "纯靠运气，期望返奖率长期等于彩票官方理论返奖率（约 49%~51%，即 ROI 约 -50%）。",
    }
