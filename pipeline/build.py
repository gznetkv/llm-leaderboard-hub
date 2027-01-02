"""主构建管线：抓取（或回退本地最新快照）→ 归一化 → 生成前端静态 JSON。

输出到 web/public/data/ :
- models.json    : 规范模型列表 × 各指标（附 source、raw_name、ci、votes、fetched_at、source_url）
- meta.json      : 各数据源状态（ok / stale / missing）、抓取时间、覆盖统计
- vendors.json   : 厂商元信息（名称、国别、国家）
- boards.json    : 榜单百科（由 content/boards.yaml 生成）
- scenarios.json : 财税与咨询场景推荐（由 content/scenarios.yaml + 模型归一化指标计算）

同时输出 data/unmapped.json（未归档模型清单与建议厂商）。
"""
from __future__ import annotations

import argparse
import json
import math
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import yaml
from dotenv import load_dotenv

from pipeline.registry import Registry, infer_tier
from pipeline.sources import aa, epoch, lmarena, openrouter

ROOT = Path(__file__).resolve().parent.parent
RAW_DIR = ROOT / "data" / "raw"
PUBLIC_DATA = ROOT / "web" / "public" / "data"

# 指标元数据（单一真源：中文名、原榜单英文名、来源简称、极简微注、量纲标尺、通俗详解、单位、原榜单链接）
_AA_SCALE = "0–100 分（多基准 pass@1 首次答对率合成，有真实零点）；通常差 3–5 分以上体感明显"
_ELO_SCALE = "Elo 对数胜率分（无满分、无零点，不可直接相除）：差 ≤20 且区间重叠算打平；差 50 分盲测胜率约 57:43；差 100 分约 64:36；差 200 分约 76:24"
_PCT_SCALE = "0%–100% 准确率/解决率（有真实零点），可同时看百分点差 (pp) 与相对达成率"
_ECI_SCALE = "IRT 跨代线性刻度（无零点，官方锚定 Claude 3.5 Sonnet=130、GPT-5=150，每 20 点约相当于一代前沿跃迁）"

METRIC_META: dict[str, dict[str, Any]] = {
    "aa_intelligence": {
        "zh": "综合智能", "en": "Intelligence Index", "src": "AA",
        "desc_zh": "知识工作、编码、科学、通用推理四大支柱综合指数",
        "short_note": "4大支柱综合客观实测 · 0–100",
        "scale_guide": _AA_SCALE,
        "detail_zh": "由知识工作（AA-Briefcase 等）、编码（FrontierCode/Terminal-Bench）、科学推理、通用知识与抗幻觉（HLE-Diamond/Omniscience）四大支柱各占 25% 合成，第三方统一环境实测首次答对率（pass@1）。",
        "label": "综合智能", "unit": "idx", "source": "aa_via_or",
        "url": "https://artificialanalysis.ai/", "higher_better": True,
    },
    "aa_coding_agent": {
        "zh": "编码智能体", "en": "Coding Agent Index", "src": "AA",
        "desc_zh": "代码生成、调试与智能体式软件工程综合指数",
        "short_note": "代码生成与终端Agent · 0–100",
        "scale_guide": _AA_SCALE,
        "detail_zh": "评估复杂代码编写、仓库级缺陷定位调试以及命令行终端自主执行任务（FrontierCode + Terminal-Bench 等）的综合软件工程能力。",
        "label": "编码智能体", "unit": "idx", "source": "aa_via_or",
        "url": "https://artificialanalysis.ai/", "higher_better": True,
    },
    "aa_finance": {
        "zh": "财务会计", "en": "Finance & Accounting Index", "src": "AA",
        "desc_zh": "财务分析、会计准则应用与报表处理能力指数",
        "short_note": "财会准则与报表测算 · 0–100",
        "scale_guide": _AA_SCALE,
        "detail_zh": "针对财务报表勾稽、会计准则应用、估值建模与企业财会实务任务的专项准确率指数，是财税与审计场景选型的核心参考指标。",
        "label": "财务会计", "unit": "idx", "source": "aa_via_or",
        "url": "https://artificialanalysis.ai/", "higher_better": True,
    },
    "aa_legal": {
        "zh": "法律", "en": "Legal Index", "src": "AA",
        "desc_zh": "法条理解、合同审查与法律推理能力指数",
        "short_note": "法条适用与合同审查 · 0–100",
        "scale_guide": _AA_SCALE,
        "detail_zh": "评估法律法规条文理解、合同条款风险识别、案例适用与严谨法律推理能力的专项指数；注意题库偏英美法系语境，中文税法需叠加国内实测。",
        "label": "法律", "unit": "idx", "source": "aa_via_or",
        "url": "https://artificialanalysis.ai/", "higher_better": True,
    },
    "aa_strategy": {
        "zh": "战略运营", "en": "Strategy & Ops Index", "src": "AA",
        "desc_zh": "商业战略分析、运营规划与咨询场景能力指数",
        "short_note": "商业分析与管理咨询 · 0–100",
        "scale_guide": _AA_SCALE,
        "detail_zh": "衡量商业案例拆解、竞争分析、战略规划与运营优化方案撰写等管理咨询类知识工作的完成质量。",
        "label": "战略运营", "unit": "idx", "source": "aa_via_or",
        "url": "https://artificialanalysis.ai/", "higher_better": True,
    },
    "aa_economics": {
        "zh": "经济学", "en": "Economics Index", "src": "AA",
        "desc_zh": "宏观与微观经济分析及量化推理能力指数",
        "short_note": "宏微观经济与量化分析 · 0–100",
        "scale_guide": _AA_SCALE,
        "detail_zh": "评估宏观经济研判、微观博弈推理、统计计量概念与政策影响量化分析能力的专项指数。",
        "label": "经济学", "unit": "idx", "source": "aa_via_or",
        "url": "https://artificialanalysis.ai/", "higher_better": True,
    },
    "aa_engineering": {
        "zh": "工程", "en": "Engineering Index", "src": "AA",
        "desc_zh": "工程问题建模、计算与技术方案分析指数",
        "short_note": "工程建模与技术计算 · 0–100",
        "scale_guide": _AA_SCALE,
        "detail_zh": "测试物理与工程学科中的系统建模、参数计算、规范约束校核及技术方案可行性分析能力。",
        "label": "工程", "unit": "idx", "source": "aa_via_or",
        "url": "https://artificialanalysis.ai/", "higher_better": True,
    },
    "aa_multilingual": {
        "zh": "多语言", "en": "Multilingual Index", "src": "AA",
        "desc_zh": "跨语种理解、翻译与多语言知识问答指数",
        "short_note": "跨语种理解与翻译 · 0–100",
        "scale_guide": _AA_SCALE,
        "detail_zh": "综合多种非英语语种的阅读理解、知识问答与翻译质量，适合判断模型在跨境多语种资料处理中的稳定度。",
        "label": "多语言", "unit": "idx", "source": "aa_via_or",
        "url": "https://artificialanalysis.ai/", "higher_better": True,
    },
    "aa_healthcare": {
        "zh": "医疗健康", "en": "Healthcare & Medical Index", "src": "AA",
        "desc_zh": "医学知识、临床推理与健康问答能力指数",
        "short_note": "医学知识与临床推理 · 0–100",
        "scale_guide": _AA_SCALE,
        "detail_zh": "衡量医学基础概念、临床病例分析、指南遵循与健康咨询问答准确性，仅供参考不可替代临床诊断。",
        "label": "医疗健康", "unit": "idx", "source": "aa_via_or",
        "url": "https://artificialanalysis.ai/", "higher_better": True,
    },
    "aa_cyber": {
        "zh": "网络安全", "en": "Cyber Index", "src": "AA",
        "desc_zh": "安全分析、漏洞识别与攻防知识能力指数",
        "short_note": "安全分析与漏洞识别 · 0–100",
        "scale_guide": _AA_SCALE,
        "detail_zh": "评估信息安全合规、代码漏洞审计、威胁分析与防御方案设计等网络安全专业任务能力。",
        "label": "网络安全", "unit": "idx", "source": "aa_via_or",
        "url": "https://artificialanalysis.ai/", "higher_better": True,
    },
    "aa_openness": {
        "zh": "开放度", "en": "Openness Index", "src": "AA",
        "desc_zh": "模型权重、数据与许可协议的开放程度指标",
        "short_note": "权重与许可透明开放度 · 0–100",
        "scale_guide": "0–100 分（衡量开放程度，非智能高低）：分数越高代表权重、许可、训练信息越开放透明",
        "detail_zh": "综合考察模型是否开源权重、商用许可友好度、技术报告与训练细节披露程度；该项不代表推理能力强弱，主要用于私有化与合规评估。",
        "label": "开放度", "unit": "idx", "source": "aa_via_or",
        "url": "https://artificialanalysis.ai/", "higher_better": True,
    },
    "aa_speed_tps": {
        "zh": "输出速度", "en": "Output Speed (tok/s)", "src": "AA",
        "desc_zh": "每秒生成的平均输出 token 数，衡量响应吞吐速度",
        "short_note": "官方实测生成速度 · 越高越快",
        "scale_guide": "单位 tokens/秒（越高越流畅）；日常交互 50+ tok/s 顺滑，150+ tok/s 接近瞬时输出",
        "detail_zh": "Artificial Analysis 官方跨服务商实测的端到端平均生成速率（performance_v3 口径优先），用于评估长报告撰写与批量任务的耗时。",
        "label": "输出速度", "unit": "tok/s", "source": "aa",
        "url": "https://artificialanalysis.ai/", "higher_better": True,
    },
    "aa_ttft_s": {
        "zh": "首字延迟", "en": "Time to First Token (s)", "src": "AA",
        "desc_zh": "发出请求到收到第一个输出 token 的平均等待秒数",
        "short_note": "首字响应等待时间 · 越低越快",
        "scale_guide": "单位秒（越低越快）；含深度思考（Reasoning）的模型首字等待通常明显更长",
        "detail_zh": "Artificial Analysis 官方实测首字响应延迟（TTFT，秒），直接影响交互式问答与实时应用的体感等待时间。",
        "label": "首字延迟", "unit": "s", "source": "aa",
        "url": "https://artificialanalysis.ai/", "higher_better": False,
    },
    "arena_text": {
        "zh": "文本总榜", "en": "Text · Overall", "src": "LMArena",
        "desc_zh": "匿名两两对比投票的综合文本偏好分（含风格偏好）",
        "short_note": "真人匿名盲投总榜 · 含排版偏好",
        "scale_guide": _ELO_SCALE,
        "detail_zh": "全球真实用户输入任意问题，匿名对比两个模型的回答并投票，用 Bradley-Terry 模型拟合全局分。注意：人类评委天然偏爱写得长、爱加粗列清单的回答。",
        "label": "文本总榜", "unit": "elo", "source": "lmarena",
        "url": "https://lmarena.ai/", "higher_better": True,
    },
    "arena_text_sc": {
        "zh": "文本·风格控制", "en": "Text · Style Control", "src": "LMArena",
        "desc_zh": "剔除篇幅、加粗、列表等排版偏好后的盲测分",
        "short_note": "盲投剥离长文加粗水分 · 更客观",
        "scale_guide": _ELO_SCALE,
        "detail_zh": "在真人盲测投票基础上，用统计回归剥离回答长度、Markdown 标题、加粗和列表数量带来的表面讨好加分，更能反映回答的实质内容质量。",
        "label": "文本·风格控制", "unit": "elo", "source": "lmarena",
        "url": "https://lmarena.ai/", "higher_better": True,
    },
    "arena_chinese": {
        "zh": "中文提问", "en": "Text · Chinese", "src": "LMArena",
        "desc_zh": "中文提问切片下的真人盲测分（风格控制口径）",
        "short_note": "中文提问切片盲测 · 风格控制",
        "scale_guide": _ELO_SCALE,
        "detail_zh": "从 LMArena 真人盲测中筛出所有中文提问对话（启用风格控制去水分），反映真实中文语境下的表达与解题偏好度；并非独立中文题库榜。",
        "label": "中文提问", "unit": "elo", "source": "lmarena",
        "url": "https://lmarena.ai/", "higher_better": True,
    },
    "arena_coding": {
        "zh": "编程", "en": "Text · Coding", "src": "LMArena",
        "desc_zh": "编程与代码问答切片下的真人盲测分（风格控制）",
        "short_note": "文本竞技场编程切片 · 风格控制",
        "scale_guide": _ELO_SCALE,
        "detail_zh": "筛出 LMArena 对话中与代码编写、调试、架构问答相关的盲测对决（风格控制），反映开发者对代码可读性与正确性的体感偏好。",
        "label": "编程", "unit": "elo", "source": "lmarena",
        "url": "https://lmarena.ai/", "higher_better": True,
    },
    "arena_math": {
        "zh": "数学", "en": "Text · Math", "src": "LMArena",
        "desc_zh": "数学题求解切片下的真人盲测分（风格控制）",
        "short_note": "文本竞技场数学切片 · 风格控制",
        "scale_guide": _ELO_SCALE,
        "detail_zh": "筛出数学证明、微积分、概率与计算类提问的真人盲测投票（风格控制），反映模型解题思路清晰度与人类认可的正确性。",
        "label": "数学", "unit": "elo", "source": "lmarena",
        "url": "https://lmarena.ai/", "higher_better": True,
    },
    "arena_long_query": {
        "zh": "长提问", "en": "Text · Longer Query", "src": "LMArena",
        "desc_zh": "较长复杂提示词切片下的真人盲测分（风格控制）",
        "short_note": "长复杂提示词切片 · 风格控制",
        "scale_guide": _ELO_SCALE,
        "detail_zh": "专门统计用户一次性输入较长背景材料或多重约束条件时的盲测胜率（风格控制），适合评估复杂业务指令遵循能力。",
        "label": "长提问", "unit": "elo", "source": "lmarena",
        "url": "https://lmarena.ai/", "higher_better": True,
    },
    "arena_hard_prompts": {
        "zh": "高难提问", "en": "Text · Hard Prompts", "src": "LMArena",
        "desc_zh": "高难度专业提示词切片下的盲测分（风格控制）",
        "short_note": "高难度专业提问切片 · 风格控制",
        "scale_guide": _ELO_SCALE,
        "detail_zh": "通过分类器筛出需要深度推理、领域知识或复杂规划的高难度用户提问（风格控制），比总榜更能拉开旗舰与轻量模型差距。",
        "label": "高难提问", "unit": "elo", "source": "lmarena",
        "url": "https://lmarena.ai/", "higher_better": True,
    },
    "arena_writing": {
        "zh": "创意写作", "en": "Text · Creative Writing", "src": "LMArena",
        "desc_zh": "写作与文案润色切片下的真人盲测分（风格控制）",
        "short_note": "写作润色切片盲测 · 风格控制",
        "scale_guide": _ELO_SCALE,
        "detail_zh": "筛出报告润色、公文起草、故事与文案生成类提问的盲测投票（风格控制），反映文字自然度、逻辑流畅度与语气把控。",
        "label": "创意写作", "unit": "elo", "source": "lmarena",
        "url": "https://lmarena.ai/", "higher_better": True,
    },
    "arena_business_finance": {
        "zh": "商业与财务", "en": "Industry · Business & Finance", "src": "LMArena",
        "desc_zh": "商业管理与金融财会行业提问切片的盲测分",
        "short_note": "商管与财会提问切片 · 风格控制",
        "scale_guide": _ELO_SCALE,
        "detail_zh": "从 LMArena 中按行业分类筛出商业管理、运营与金融财会相关的真实用户提问（风格控制），直接反映商务与财会体感偏好。",
        "label": "商业与财务", "unit": "elo", "source": "lmarena",
        "url": "https://lmarena.ai/", "higher_better": True,
    },
    "arena_legal_gov": {
        "zh": "法律与政务", "en": "Industry · Legal & Government", "src": "LMArena",
        "desc_zh": "法律与政府事务行业提问切片的真人盲测分",
        "short_note": "法律与政务提问切片 · 风格控制",
        "scale_guide": _ELO_SCALE,
        "detail_zh": "按行业分类筛出法律条款咨询、合规与公共政策相关的真实用户提问（风格控制）；需注意样本偏全球英语用户。",
        "label": "法律与政务", "unit": "elo", "source": "lmarena",
        "url": "https://lmarena.ai/", "higher_better": True,
    },
    "arena_factuality": {
        "zh": "事实性", "en": "Text Factuality", "src": "LMArena",
        "desc_zh": "侧重事实准确度评价的文本真人盲测分",
        "short_note": "事实核查导向盲测 · 独立榜单",
        "scale_guide": _ELO_SCALE,
        "detail_zh": "LMArena 针对事实准确度与减少胡说八道维度拟合的专项盲测排名；适合搭配 Epoch 的 SimpleQA Verified 交叉检查抗幻觉水平。",
        "label": "事实性", "unit": "elo", "source": "lmarena",
        "url": "https://lmarena.ai/", "higher_better": True,
    },
    "arena_webdev": {
        "zh": "网页开发", "en": "WebDev", "src": "LMArena",
        "desc_zh": "前端网页与交互代码生成专项盲测分",
        "short_note": "可运行前端网页盲测 · 独立榜",
        "scale_guide": _ELO_SCALE,
        "detail_zh": "独立的 WebDev 竞技场：两个模型直接生成可渲染、可交互的前端网页应用，用户实际点按体验后盲投，反映端到端代码与审美能力。",
        "label": "网页开发", "unit": "elo", "source": "lmarena",
        "url": "https://lmarena.ai/", "higher_better": True,
    },
    "arena_vision": {
        "zh": "视觉总榜", "en": "Vision · Overall", "src": "LMArena",
        "desc_zh": "多模态图文理解与问答专项真人盲测总分",
        "short_note": "看图理解问答盲测 · 独立视觉榜",
        "scale_guide": _ELO_SCALE,
        "detail_zh": "独立的 Vision 竞技场：用户上传图片（照片、截图、图表、文档）并提问，匿名比较两个多模态模型的看图回答并投票。",
        "label": "视觉总榜", "unit": "elo", "source": "lmarena",
        "url": "https://lmarena.ai/", "higher_better": True,
    },
    "arena_vision_ocr": {
        "zh": "文字识别", "en": "Vision · OCR", "src": "LMArena",
        "desc_zh": "图片中文字与票据扫描识别切片的盲测分",
        "short_note": "截图票据识字切片 · 视觉竞技场",
        "scale_guide": _ELO_SCALE,
        "detail_zh": "视觉竞技场中专注于提取图片文字、识别扫描件与表单字段的切片盲测分；是评估票据/合同扫描识别能力的关键参考。",
        "label": "文字识别", "unit": "elo", "source": "lmarena",
        "url": "https://lmarena.ai/", "higher_better": True,
    },
    "arena_vision_diagram": {
        "zh": "图表理解", "en": "Vision · Diagram", "src": "LMArena",
        "desc_zh": "图表、流程图与数据可视化解读切片盲测分",
        "short_note": "流程图与财报图表切片 · 视觉榜",
        "scale_guide": _ELO_SCALE,
        "detail_zh": "视觉竞技场中针对架构图、折线柱状图、财报附图等结构化图形解读的切片盲测分。",
        "label": "图表理解", "unit": "elo", "source": "lmarena",
        "url": "https://lmarena.ai/", "higher_better": True,
    },
    "arena_document": {
        "zh": "长文档", "en": "Document", "src": "LMArena",
        "desc_zh": "长文档阅读理解与信息提取专项盲测分",
        "short_note": "PDF与长文档问答 · 独立文档榜",
        "scale_guide": _ELO_SCALE,
        "detail_zh": "独立的 Document 竞技场：用户上传 PDF 等长文档要求总结、比对或精准提取条款细节，匿名投票评出。",
        "label": "长文档", "unit": "elo", "source": "lmarena",
        "url": "https://lmarena.ai/", "higher_better": True,
    },
    "arena_agent": {
        "zh": "智能体任务", "en": "Agent", "src": "LMArena",
        "desc_zh": "多步工具调用与端到端任务完成成功率",
        "short_note": "多步工具执行成功率 · 0%–100%",
        "scale_guide": _PCT_SCALE,
        "detail_zh": "独立的 Agent 竞技场，考核模型在真实环境中自主规划、调用工具、执行 bash 操作并完成复杂目标的端到端任务成功率（非 Elo 分）。",
        "label": "智能体任务", "unit": "%", "source": "lmarena",
        "url": "https://lmarena.ai/", "higher_better": True,
    },
    "arena_search": {
        "zh": "联网搜索", "en": "Search", "src": "LMArena",
        "desc_zh": "联网检索与信息综合回答专项盲测分",
        "short_note": "联网检索引用综合 · 独立搜索榜",
        "scale_guide": _ELO_SCALE,
        "detail_zh": "独立的 Search 竞技场：评估带实时搜索工具的模型能否查到最新事实、准确引用来源并综合成可靠答案。",
        "label": "联网搜索", "unit": "elo", "source": "lmarena",
        "url": "https://lmarena.ai/", "higher_better": True,
    },
    "epoch_eci": {
        "zh": "能力指数", "en": "ECI (Capabilities Index)", "src": "Epoch",
        "desc_zh": "基于 IRT 把不同年代基准拉齐的长期能力尺度",
        "short_note": "跨代基准拟合 · GPT-5锚定150",
        "scale_guide": _ECI_SCALE,
        "detail_zh": "老题库满分饱和后新旧模型无法直接比，Epoch 用项目反应理论（IRT）把数十个不同难度的基准拉到同一把尺子上，专门用来衡量跨代进步速度与代际时间差。",
        "label": "能力指数", "unit": "eci", "source": "epoch",
        "url": "https://epoch.ai/benchmarks/use-this-data", "higher_better": True,
    },
    "gpqa_diamond": {
        "zh": "博士级科学问答", "en": "GPQA Diamond", "src": "Epoch",
        "desc_zh": "物理、生物、化学博士级高难度客观问答",
        "short_note": "理化生博士选择题 · 0%–100%",
        "scale_guide": _PCT_SCALE,
        "detail_zh": "由物理、生物、化学博士专家编写的最难子集选择题，非本专业人士即便允许上网查资料也难以答对；注意头部模型已接近 90%+ 趋于饱和。",
        "label": "博士级科学问答", "unit": "%", "source": "epoch",
        "url": "https://epoch.ai/benchmarks/use-this-data", "higher_better": True,
    },
    "swe_bench_verified": {
        "zh": "真实代码修复", "en": "SWE-bench Verified", "src": "Epoch",
        "desc_zh": "真实 GitHub 仓库 Issue 补丁修复成功率",
        "short_note": "真实仓库修Bug过单测 · 0%–100%",
        "scale_guide": _PCT_SCALE,
        "detail_zh": "从真实开源 GitHub Python 仓库抽取并经人工核验可解的 Issue，要求模型改写代码并通过全部单元测试；注意 Epoch 此表近期仅收录至 2026 年中部分模型。",
        "label": "真实代码修复", "unit": "%", "source": "epoch",
        "url": "https://epoch.ai/benchmarks/use-this-data", "higher_better": True,
    },
    "frontiermath": {
        "zh": "前沿数学", "en": "FrontierMath T1–3", "src": "Epoch",
        "desc_zh": "研究级高难度数学题目求解准确率（第1–3档）",
        "short_note": "未公开研究级数学题 · 防背题",
        "scale_guide": _PCT_SCALE,
        "detail_zh": "由数学家新近创作、从未在互联网公开的研究级数学题（第 1–3 难度档），能有效防止训练数据泄漏与背题，考察真正的深度数学推理。",
        "label": "前沿数学", "unit": "%", "source": "epoch",
        "url": "https://epoch.ai/benchmarks/use-this-data", "higher_better": True,
    },
    "hle": {
        "zh": "人类终极考试", "en": "Humanity's Last Exam", "src": "Epoch",
        "desc_zh": "跨学科极难封闭题推理与深度知识基准",
        "short_note": "跨学科极难封闭题 · 0%–100%",
        "scale_guide": _PCT_SCALE,
        "detail_zh": "面向全球各学科专家征集的极高难度封闭问答基准，涵盖数学、人文、理工与专业推理，目前最顶尖模型仍远未接近满分。",
        "label": "人类终极考试", "unit": "%", "source": "epoch",
        "url": "https://epoch.ai/benchmarks/use-this-data", "higher_better": True,
    },
    "simpleqa_verified": {
        "zh": "冷门事实问答", "en": "SimpleQA Verified", "src": "Epoch",
        "desc_zh": "核验后的短事实精确问答，衡量抗幻觉能力",
        "short_note": "短事实精确问答 · 测抗幻觉",
        "scale_guide": _PCT_SCALE,
        "detail_zh": "经过人工二次核验的简短冷门客观事实问答，答对得分、乱编明显扣分，专门测试模型“知之为知之、不知为不知”的抗幻觉可靠性。",
        "label": "冷门事实问答", "unit": "%", "source": "epoch",
        "url": "https://epoch.ai/benchmarks/use-this-data", "higher_better": True,
    },
    "terminal_bench": {
        "zh": "终端任务", "en": "Terminal-Bench", "src": "Epoch",
        "desc_zh": "命令行环境中执行多步复杂任务的完成率",
        "short_note": "Linux命令行多步实操 · 0%–100%",
        "scale_guide": _PCT_SCALE,
        "detail_zh": "在真实 Linux 终端沙箱中考核模型自主敲命令完成环境配置、代码编译、故障排查、数据处理等多步自动化任务的成功率。",
        "label": "终端任务", "unit": "%", "source": "epoch",
        "url": "https://epoch.ai/benchmarks/use-this-data", "higher_better": True,
    },
    "price_blended": {
        "zh": "混合单价", "en": "Blended Price (3:1)", "src": "OpenRouter",
        "desc_zh": "3 份输入与 1 份输出加权均价（美元/百万 tokens）",
        "short_note": "3:1 输入输出加权价 · 越低越省",
        "scale_guide": "美元 / 百万 tokens（越低越便宜）；按 3 份输入 + 1 份输出模拟典型文档与问答负载，国内人民币官价请以各厂商官网二次核对",
        "detail_zh": "取 OpenRouter 公开 API 路由的典型输入价与输出价，按 (3×输入价 + 1×输出价)÷4 计算综合单价，用于“旗舰 vs Flash”性价比前沿对比。",
        "label": "混合单价", "unit": "USD/M", "source": "openrouter",
        "url": "https://openrouter.ai/models", "higher_better": False,
    },
    "context_length": {
        "zh": "上下文长度", "en": "Context Length", "src": "OpenRouter",
        "desc_zh": "单次请求支持的最大输入输出 token 容量上限",
        "short_note": "单次最大 token 容量上限",
        "scale_guide": "单位 tokens（100k ≈ 约 5–7 万汉字，1M ≈ 约 50–70 万汉字）；标称上限不等于超长文本检索准确率不掉点",
        "detail_zh": "API 单次调用允许的输入加输出总 token 上限，决定了能否一次性塞进整本财报或长合同；长文档场景建议同时参考 LMArena Document。",
        "label": "上下文长度", "unit": "tokens", "source": "openrouter",
        "url": "https://openrouter.ai/models", "higher_better": True,
    },
}


def _fetch_or_fallback(name: str, mod: Any, date_str: str, offline: bool) -> dict[str, Any]:
    if offline and hasattr(mod, "load_latest_raw"):
        cached = mod.load_latest_raw(RAW_DIR)
        if cached:
            cached["status"] = "ok"
            cached["note"] = "离线模式：使用本地最新快照"
            return cached
    try:
        res = mod.fetch(RAW_DIR, date_str)
        return res
    except Exception as exc:
        if hasattr(mod, "load_latest_raw"):
            cached = mod.load_latest_raw(RAW_DIR)
            if cached:
                cached["status"] = "stale"
                cached["reason"] = f"在线抓取失败（{exc}），已回退至本地快照 {cached.get('raw_file', '')}"
                return cached
        return {
            "source": name,
            "status": "missing",
            "reason": str(exc),
            "records": [],
            "count": 0,
            "fetched_at": None,
            "source_url": getattr(mod, "SOURCE_URL", ""),
        }


def _set_best_metric(bucket: dict[str, Any], key: str, entry: dict[str, Any]) -> None:
    """同一模型有多个推理档位/变体时，在每个指标上取最高分并记录变体名。"""
    existing = bucket.get(key)
    if existing is None or entry["value"] > existing["value"]:
        bucket[key] = entry


def _compute_eci_frontier_lag(
    final_models: list[dict[str, Any]],
    epoch_records: list[dict[str, Any]],
    reg: Registry,
) -> dict[str, Any] | None:
    """基于 Epoch ECI 国外历史前沿单调递增序列，计算国内最高 ECI 的时间追赶差（月）。"""
    cn_models = [m for m in final_models if m.get("region") == "CN" and (m.get("metrics") or {}).get("epoch_eci")]
    gl_models = [m for m in final_models if m.get("region") == "Global" and (m.get("metrics") or {}).get("epoch_eci")]
    if not cn_models or not gl_models:
        return None
    cn_best = max(cn_models, key=lambda m: m["metrics"]["epoch_eci"]["value"])
    gl_best = max(gl_models, key=lambda m: m["metrics"]["epoch_eci"]["value"])
    cn_val = float(cn_best["metrics"]["epoch_eci"]["value"])
    gl_val = float(gl_best["metrics"]["epoch_eci"]["value"])
    if cn_val >= gl_val:
        return None

    # 筛选有合法 YYYY-MM-DD 日期的非中国厂商 ECI 记录
    candidates: list[tuple[str, float, str]] = []
    for r in epoch_records:
        if r.get("metric") != "epoch_eci":
            continue
        d_str = str(r.get("release_date") or "").strip()[:10]
        if len(d_str) != 10:
            continue
        try:
            datetime.strptime(d_str, "%Y-%m-%d")
        except ValueError:
            continue
        country = str(r.get("country") or "")
        if "china" in country.lower():
            continue
        vid = reg.resolve_vendor(r.get("org", ""), r.get("raw_name", ""))
        if vid and reg.vendors.get(vid, {}).get("region") == "CN":
            continue
        try:
            val = float(r["value"])
        except (TypeError, ValueError):
            continue
        candidates.append((d_str, val, str(r.get("raw_name") or "")))

    if not candidates:
        return None
    candidates.sort(key=lambda x: (x[0], -x[1]))

    # 构造国外历史前沿单调递增里程碑
    frontier: list[tuple[str, float, str]] = []
    cur_max = -1e9
    for d_str, val, name in candidates:
        if val > cur_max:
            cur_max = val
            frontier.append((d_str, val, name))

    if len(frontier) < 2:
        return None

    ref_date = datetime.strptime(frontier[-1][0], "%Y-%m-%d")
    first_idx = next((i for i, (_, val, _) in enumerate(frontier) if val >= cn_val), None)
    if first_idx is None:
        return None

    hi_date_s, hi_val, hi_name = frontier[first_idx]
    hi_date = datetime.strptime(hi_date_s, "%Y-%m-%d")

    if first_idx > 0:
        lo_date_s, lo_val, lo_name = frontier[first_idx - 1]
        lo_date = datetime.strptime(lo_date_s, "%Y-%m-%d")
        span_days = (hi_date - lo_date).days
        if hi_val > lo_val and span_days >= 0:
            frac = (cn_val - lo_val) / (hi_val - lo_val)
            est_days_from_lo = span_days * frac
            est_date = lo_date + (hi_date - lo_date) * frac
            _ = est_days_from_lo
        else:
            est_date = hi_date
    else:
        lo_date_s, lo_val, lo_name = hi_date_s, hi_val, hi_name
        est_date = hi_date

    months_lag = round(max(0.0, (ref_date - est_date).days / 30.44), 1)
    return {
        "cn_model": cn_best["display"],
        "cn_eci": round(cn_val, 2),
        "global_model": gl_best["display"],
        "global_eci": round(gl_val, 2),
        "ref_date": frontier[-1][0],
        "estimated_match_date": est_date.strftime("%Y-%m-%d"),
        "matched_prev_model": lo_name,
        "matched_prev_date": lo_date_s,
        "matched_prev_eci": round(lo_val, 2),
        "first_surpassed_model": hi_name,
        "first_surpassed_date": hi_date_s,
        "first_surpassed_eci": round(hi_val, 2),
        "months_lag": months_lag,
    }


def _compute_scenarios(models_list: list[dict[str, Any]], scenarios_cfg: dict[str, Any]) -> dict[str, Any]:
    """在每个财税/咨询场景内，把所用指标 min-max 归一化后加权推荐：国外最佳 / 国内最佳 / 开源可私有化最佳。"""
    results: list[dict[str, Any]] = []

    for sc in scenarios_cfg.get("scenarios", []):
        mdefs = sc.get("metrics", [])
        min_metrics = sc.get("min_metrics", 2)
        filter_mode = sc.get("filter_mode")
        require_any = sc.get("require_any") or []
        require_price = bool(sc.get("require_price"))

        # 计算每个指标在候选模型上的 min/max
        metric_values: dict[str, list[float]] = {m["key"]: [] for m in mdefs}

        def get_raw(model: dict[str, Any], key: str, transform: str | None) -> float | None:
            if key == "price_blended":
                v = model.get("price_blended")
                if v is None or v <= 0:
                    return None
                return -math.log10(v + 0.01) if transform == "log_asc" else v
            if key == "context_length":
                v = model.get("context_length")
                if not v or v <= 0:
                    return None
                return math.log10(v) if transform == "log" else float(v)
            entry = (model.get("metrics") or {}).get(key)
            if not entry:
                return None
            return float(entry["value"])

        # 第一遍收集范围（仅在符合基本硬筛选的模型内）
        eligible: list[dict[str, Any]] = []
        for model in models_list:
            if filter_mode == "cn_or_open":
                if not (model.get("region") == "CN" or model.get("open_weights")):
                    continue
            if require_any:
                if not any((model.get("metrics") or {}).get(k) for k in require_any):
                    continue
            if require_price and (model.get("price_blended") is None or model.get("price_blended") <= 0):
                continue
            eligible.append(model)

        for model in eligible:
            for md in mdefs:
                rv = get_raw(model, md["key"], md.get("transform"))
                if rv is not None:
                    metric_values[md["key"]].append(rv)

        ranges: dict[str, tuple[float, float]] = {}
        for k, vals in metric_values.items():
            if len(vals) >= 2:
                ranges[k] = (min(vals), max(vals))
            elif len(vals) == 1:
                ranges[k] = (vals[0] - 1, vals[0] + 1)

        # 第二遍打分（按实际有分数的权重重新归一化，至少满足 min_metrics）
        scored: list[dict[str, Any]] = []
        for model in eligible:
            used_w = 0.0
            acc = 0.0
            evidence: list[dict[str, Any]] = []
            for md in mdefs:
                k = md["key"]
                w = float(md["weight"])
                rv = get_raw(model, k, md.get("transform"))
                if rv is None or k not in ranges:
                    continue
                lo, hi = ranges[k]
                norm = (rv - lo) / (hi - lo) if hi > lo else 0.5
                acc += norm * w
                used_w += w
                # 记录原始可读依据
                if k == "price_blended":
                    disp = f"${model['price_blended']:.3g}/M"
                elif k == "context_length":
                    disp = f"{int(model['context_length'] / 1000)}k" if model["context_length"] >= 1000 else str(model["context_length"])
                else:
                    ent = model["metrics"][k]
                    unit = ent.get("unit", "")
                    disp = f"{ent['value']}{'%' if unit == '%' else ''}"
                meta = METRIC_META.get(k, {})
                zh = meta.get("zh") or meta.get("label") or k
                en = meta.get("en") or k
                src = meta.get("src") or ""
                evidence.append({
                    "key": k,
                    "zh": zh,
                    "en": en,
                    "src": src,
                    "short_note": meta.get("short_note") or "",
                    "label": zh,
                    "display": disp,
                    "norm": round(norm * 100, 1),
                })
            if len(evidence) < min_metrics or used_w <= 0:
                continue
            # 轻度覆盖率惩罚（避免仅靠 1-2 个指标偏高就反超全能模型）
            total_w = sum(float(md["weight"]) for md in mdefs)
            coverage = used_w / total_w
            score = (acc / used_w) * 100 * (0.85 + 0.15 * coverage)
            scored.append({
                "id": model["id"],
                "display": model["display"],
                "vendor": model["vendor"],
                "vendor_name": model["vendor_name"],
                "region": model["region"],
                "tier": model["tier"],
                "open_weights": model["open_weights"],
                "price_blended": model.get("price_blended"),
                "context_length": model.get("context_length"),
                "score": round(score, 1),
                "coverage": round(coverage * 100),
                "evidence": evidence,
            })

        scored.sort(key=lambda x: x["score"], reverse=True)

        def pick_best(pred) -> dict[str, Any] | None:
            for s in scored:
                if pred(s):
                    return s
            return None

        picks = {
            "global": None if filter_mode == "cn_or_open" else pick_best(lambda x: x["region"] == "Global"),
            "cn": pick_best(lambda x: x["region"] == "CN"),
            "open": pick_best(lambda x: x["open_weights"]),
        }

        picks_by_region = {
            "all": picks,
            "CN": {
                "flagship": pick_best(lambda x: x["region"] == "CN" and "flash" not in (x.get("tier") or [])),
                "flash": pick_best(lambda x: x["region"] == "CN" and "flash" in (x.get("tier") or [])),
                "open": pick_best(lambda x: x["region"] == "CN" and x["open_weights"]),
            },
            "Global": {
                "flagship": None if filter_mode == "cn_or_open" else pick_best(lambda x: x["region"] == "Global" and "flash" not in (x.get("tier") or [])),
                "flash": None if filter_mode == "cn_or_open" else pick_best(lambda x: x["region"] == "Global" and "flash" in (x.get("tier") or [])),
                "open": pick_best(lambda x: x["region"] == "Global" and x["open_weights"]),
            },
        }

        results.append({
            "id": sc["id"],
            "name": sc["name"],
            "icon": sc.get("icon", "compass"),
            "summary": sc["summary"],
            "tip": sc.get("tip", ""),
            "filter_mode": filter_mode,
            "metrics": [
                {
                    "key": m["key"],
                    "zh": METRIC_META.get(m["key"], {}).get("zh") or m["key"],
                    "en": METRIC_META.get(m["key"], {}).get("en") or m["key"],
                    "src": METRIC_META.get(m["key"], {}).get("src") or "",
                    "short_note": METRIC_META.get(m["key"], {}).get("short_note") or "",
                    "label": METRIC_META.get(m["key"], {}).get("zh") or m["key"],
                    "weight": m["weight"],
                }
                for m in mdefs
            ],
            "picks": picks,
            "picks_by_region": picks_by_region,
            "top_candidates": scored[:24],
        })

    return {
        "disclaimer": scenarios_cfg.get("disclaimer", ""),
        "scenarios": results,
    }


def build(offline: bool = False) -> None:
    load_dotenv(ROOT / ".env")
    date_str = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    now_iso = datetime.now(timezone.utc).isoformat()
    reg = Registry(ROOT)

    sources_res = {
        "openrouter": _fetch_or_fallback("openrouter", openrouter, date_str, offline),
        "lmarena": _fetch_or_fallback("lmarena", lmarena, date_str, offline),
        "epoch": _fetch_or_fallback("epoch", epoch, date_str, offline),
        "aa": _fetch_or_fallback("aa", aa, date_str, offline),
    }

    # 初始化规范模型容器
    models: dict[str, dict[str, Any]] = {}
    for mid, mdef in reg.model_defs.items():
        vid = mdef.get("vendor", "unknown")
        vinfo = reg.vendors.get(vid, {"name": vid, "region": "Global", "country": ""})
        models[mid] = {
            "id": mid,
            "display": mdef.get("display") or mid,
            "vendor": vid,
            "vendor_name": vinfo.get("name", vid),
            "region": mdef.get("region") or vinfo.get("region", "Global"),
            "country": vinfo.get("country", ""),
            "family": mdef.get("family") or mid,
            "open_weights": bool(mdef.get("open_weights", False)),
            "explicit_tier": mdef.get("tier"),
            "released": mdef.get("released"),
            "context_length": None,
            "input_modalities": [],
            "price_in": None,
            "price_out": None,
            "price_blended": None,
            "price_source_url": None,
            "metrics": {},
            "variants_seen": [],
        }

    unmapped: list[dict[str, Any]] = []
    unmapped_seen: set[tuple[str, str]] = set()
    coverage_stats: dict[str, dict[str, int]] = {}

    def record_unmapped(source: str, raw_name: str, org: str, metric: str = "", rank: int | None = None) -> None:
        key = (source, raw_name)
        if key in unmapped_seen:
            return
        unmapped_seen.add(key)
        unmapped.append({
            "source": source,
            "raw_name": raw_name,
            "org": org,
            "suggested_vendor": reg.resolve_vendor(org, raw_name),
            "sample_metric": metric,
            "sample_rank": rank,
        })

    # === 1. 合并 OpenRouter（含内嵌 AA 指数与价格）===
    or_top_aa = sorted(
        [r for r in sources_res["openrouter"]["records"] if not r["is_tilde"] and not r["is_variant_suffix"] and r["aa_metrics"].get("aa_intelligence") is not None],
        key=lambda r: r["aa_metrics"]["aa_intelligence"],
        reverse=True,
    )
    or_matched_top50 = 0
    for r in sources_res["openrouter"]["records"]:
        mid, _ = reg.resolve_model(r["raw_name"], r["org_prefix"])
        if mid is None:
            if not r["is_tilde"] and not r["is_variant_suffix"]:
                record_unmapped("openrouter", r["raw_name"], r["org_prefix"], "openrouter_catalog")
            continue
        m = models[mid]
        if r["raw_name"] not in m["variants_seen"]:
            m["variants_seen"].append(r["raw_name"])
        # 优先非 ~ 非 :batch 的主路由记录价格和元数据
        is_primary = not r["is_tilde"] and not r["is_variant_suffix"]
        if is_primary or m["price_in"] is None:
            if r["price_in"] is not None:
                m["price_in"] = r["price_in"]
                m["price_out"] = r["price_out"]
                m["price_blended"] = r["price_blended"]
                m["price_source_url"] = r["source_url"]
        if r["context_length"] and (m["context_length"] is None or r["context_length"] > m["context_length"]):
            m["context_length"] = r["context_length"]
        if r["input_modalities"] and not m["input_modalities"]:
            m["input_modalities"] = r["input_modalities"]
        if r["is_open_weight"]:
            m["open_weights"] = True
        if r["released"] and (not m["released"] or r["released"] < m["released"]):
            m["released"] = r["released"]
        # 写入内嵌 AA 指标
        for mk, mv in r["aa_metrics"].items():
            _set_best_metric(m["metrics"], mk, {
                "value": mv,
                "unit": "idx",
                "source": "aa_via_or",
                "source_label": "Artificial Analysis（经 OpenRouter）",
                "source_url": r["aa_source_url"],
                "raw_name": r["raw_name"],
                "fetched_at": r["fetched_at"],
            })

    top50_or = or_top_aa[:50]
    for r in top50_or:
        if reg.resolve_model(r["raw_name"], r["org_prefix"])[0] is not None:
            or_matched_top50 += 1
    coverage_stats["openrouter_aa_top50"] = {"matched": or_matched_top50, "total": len(top50_or)}

    # === 2. 合并直连 AA 官方 API（若有 key，优先官方并按变体取最优）===
    aa_seen_metrics: dict[str, set[str]] = {}
    for r in sources_res["aa"]["records"]:
        mid, _ = reg.resolve_model(r["raw_name"], r.get("org", ""))
        if mid is None:
            if (r.get("metrics") or {}).get("aa_intelligence") is not None:
                record_unmapped("aa", r["raw_name"], r.get("org", ""), "aa_intelligence")
            continue
        m = models[mid]
        if r["raw_name"] not in m["variants_seen"]:
            m["variants_seen"].append(r["raw_name"])
        if r.get("released") and (not m["released"] or r["released"] < m["released"]):
            m["released"] = r["released"]
        if m["price_in"] is None and r.get("price_in") is not None:
            m["price_in"] = r["price_in"]
            m["price_out"] = r["price_out"]
            m["price_blended"] = r["price_blended"]
            m["price_source_url"] = r["source_url"]
        seen_for_m = aa_seen_metrics.setdefault(mid, set())
        for mk, mv in (r.get("metrics") or {}).items():
            if mv is None:
                continue
            meta_m = METRIC_META.get(mk, {})
            higher_better = meta_m.get("higher_better", True)
            unit = meta_m.get("unit", "idx")
            entry = {
                "value": round(float(mv), 2),
                "unit": unit,
                "source": "aa",
                "source_label": "Artificial Analysis 官方 API",
                "source_url": r["source_url"],
                "raw_name": r["raw_name"],
                "fetched_at": r["fetched_at"],
            }
            if mk not in seen_for_m:
                # 首次收到官方 AA 数据时，直接替换 OpenRouter 代理快照
                m["metrics"][mk] = entry
                seen_for_m.add(mk)
            else:
                existing = m["metrics"].get(mk)
                better = (entry["value"] > existing["value"]) if higher_better else (entry["value"] < existing["value"])
                if existing is None or better:
                    m["metrics"][mk] = entry

    # === 3. 合并 LMArena ===
    arena_top50_checked: list[tuple[str, bool]] = []
    for r in sources_res["lmarena"]["records"]:
        mid, _ = reg.resolve_model(r["raw_name"], r.get("org", ""))
        is_t50_text = r["metric"] == "arena_text" and (r.get("rank") or 999) <= 50
        if mid is None:
            if is_t50_text or (r.get("rank") or 999) <= 30:
                record_unmapped("lmarena", r["raw_name"], r.get("org", ""), r["metric"], r.get("rank"))
            if is_t50_text:
                arena_top50_checked.append((r["raw_name"], False))
            continue
        if is_t50_text:
            arena_top50_checked.append((r["raw_name"], True))
        m = models[mid]
        if r["raw_name"] not in m["variants_seen"]:
            m["variants_seen"].append(r["raw_name"])
        if r.get("license", "").lower() not in ("", "proprietary"):
            m["open_weights"] = True
        _set_best_metric(m["metrics"], r["metric"], {
            "value": r["value"],
            "unit": r["unit"],
            "ci_low": r.get("ci_low"),
            "ci_high": r.get("ci_high"),
            "votes": r.get("votes"),
            "rank": r.get("rank"),
            "publish_date": r.get("publish_date"),
            "source": "lmarena",
            "source_label": "LMArena",
            "source_url": r["source_url"],
            "dataset_url": r.get("dataset_url"),
            "raw_name": r["raw_name"],
            "fetched_at": r["fetched_at"],
        })
    coverage_stats["lmarena_text_top50"] = {
        "matched": sum(1 for _, ok in arena_top50_checked if ok),
        "total": len(arena_top50_checked),
    }

    # === 4. 合并 Epoch AI ===
    epoch_top50_checked: list[tuple[str, bool]] = []
    for r in sources_res["epoch"]["records"]:
        mid, _ = reg.resolve_model(r["raw_name"], r.get("org", ""))
        is_t50_eci = r["metric"] == "epoch_eci" and (r.get("rank") or 999) <= 50
        if mid is None:
            if is_t50_eci or (r.get("rank") or 999) <= 25:
                record_unmapped("epoch", r["raw_name"], r.get("org", ""), r["metric"], r.get("rank"))
            if is_t50_eci:
                epoch_top50_checked.append((r["raw_name"], False))
            continue
        if is_t50_eci:
            epoch_top50_checked.append((r["raw_name"], True))
        m = models[mid]
        if r["raw_name"] not in m["variants_seen"]:
            m["variants_seen"].append(r["raw_name"])
        if r.get("accessibility", "").lower().startswith("open"):
            m["open_weights"] = True
        if r.get("release_date") and (not m["released"] or r["release_date"] < m["released"]):
            m["released"] = r["release_date"]
        _set_best_metric(m["metrics"], r["metric"], {
            "value": r["value"],
            "unit": r["unit"],
            "ci_low": r.get("ci_low"),
            "ci_high": r.get("ci_high"),
            "rank": r.get("rank"),
            "publish_date": r.get("release_date"),
            "source": "epoch",
            "source_label": "Epoch AI",
            "source_url": r["source_url"],
            "raw_name": r["raw_name"],
            "agent": r.get("agent") or None,
            "fetched_at": r["fetched_at"],
        })
    coverage_stats["epoch_eci_top50"] = {
        "matched": sum(1 for _, ok in epoch_top50_checked if ok),
        "total": len(epoch_top50_checked),
    }

    # === 5. 收尾计算 tier，仅保留至少有一个指标的模型 ===
    final_models: list[dict[str, Any]] = []
    for m in models.values():
        if not m["metrics"]:
            continue
        tiers = infer_tier(m["id"], m["display"], m.pop("explicit_tier", None), m["open_weights"])
        m["tier"] = tiers
        m["is_flash"] = "flash" in tiers
        final_models.append(m)

    # 按 AA intelligence 优先、其次 Arena text 排序
    final_models.sort(
        key=lambda m: (
            (m["metrics"].get("aa_intelligence") or {}).get("value", -1),
            (m["metrics"].get("arena_text") or {}).get("value", -1),
            (m["metrics"].get("epoch_eci") or {}).get("value", -1),
        ),
        reverse=True,
    )

    vendors_covered = sorted(set(m["vendor"] for m in final_models))
    cn_vendors_covered = sorted(set(m["vendor"] for m in final_models if m["region"] == "CN"))
    eci_frontier_lag = _compute_eci_frontier_lag(final_models, sources_res["epoch"]["records"], reg)

    # 写出前端静态 JSON
    PUBLIC_DATA.mkdir(parents=True, exist_ok=True)
    (ROOT / "data").mkdir(parents=True, exist_ok=True)

    (PUBLIC_DATA / "models.json").write_text(
        json.dumps({"generated_at": now_iso, "metric_meta": METRIC_META, "models": final_models}, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )

    (PUBLIC_DATA / "vendors.json").write_text(
        json.dumps({"vendors": reg.vendors}, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )

    meta = {
        "generated_at": now_iso,
        "models_total": len(final_models),
        "vendors_total": len(vendors_covered),
        "cn_vendors_total": len(cn_vendors_covered),
        "vendors_covered": vendors_covered,
        "cn_vendors_covered": cn_vendors_covered,
        "coverage": coverage_stats,
        "unmapped_count": len(unmapped),
        "eci_frontier_lag": eci_frontier_lag,
        "sources": {
            name: {
                "status": res.get("status"),
                "count": res.get("count", 0),
                "fetched_at": res.get("fetched_at"),
                "source_url": res.get("source_url"),
                "dataset_url": res.get("dataset_url"),
                "reason": res.get("reason"),
                "note": res.get("note"),
                "slice_dates": res.get("slice_dates"),
                "bench_dates": res.get("bench_dates"),
            }
            for name, res in sources_res.items()
        },
    }
    (PUBLIC_DATA / "meta.json").write_text(json.dumps(meta, ensure_ascii=False, indent=2), encoding="utf-8")

    boards_cfg = yaml.safe_load((ROOT / "content" / "boards.yaml").read_text(encoding="utf-8"))
    (PUBLIC_DATA / "boards.json").write_text(json.dumps(boards_cfg, ensure_ascii=False, indent=2), encoding="utf-8")

    scenarios_cfg = yaml.safe_load((ROOT / "content" / "scenarios.yaml").read_text(encoding="utf-8"))
    scenarios_out = _compute_scenarios(final_models, scenarios_cfg)
    (PUBLIC_DATA / "scenarios.json").write_text(json.dumps(scenarios_out, ensure_ascii=False, indent=2), encoding="utf-8")

    (ROOT / "data" / "unmapped.json").write_text(json.dumps(unmapped, ensure_ascii=False, indent=2), encoding="utf-8")

    print(f"[DONE] 模型数={len(final_models)} | 厂商={len(vendors_covered)} (国内={len(cn_vendors_covered)}: {', '.join(cn_vendors_covered)})")
    for k, v in coverage_stats.items():
        pct = (v["matched"] / v["total"] * 100) if v["total"] else 0
        print(f"  覆盖 {k}: {v['matched']}/{v['total']} ({pct:.1f}%)")
    print(f"  未归档条目: {len(unmapped)} -> data/unmapped.json")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--offline", action="store_true", help="仅使用 data/raw 下本地最新快照")
    args = parser.parse_args()
    build(offline=args.offline)
