# 大模型榜单观测台（LLM Leaderboard Hub）

把散落在多个权威第三方平台的大模型评测与定价数据聚到一屏的**纯静态中文看板**，聚焦：每家厂商只看最强代表、国内 vs 国外差距、国内互比、旗舰 vs Flash 性价比前沿、榜单读数百科，以及财税/咨询服务场景选型参考。

> **口径原则**：所有榜单分数原样搬运、并列展示，**绝不拼接跨榜“综合总分”**；只有“财税/咨询场景选型”视图会在单场景内部按所选权重归一化打分，并明确展示数据依据与合规免责声明。

## 6 个核心视图（Hash 路由）

1. **顶尖对决（`#/top`）**：每家厂商只取主排序指标最强的一个代表模型（可切换 AA 综合 / Arena 风格控制 / Arena 文本 / Epoch ECI / AA 财会），标出国别、档位（若为 Flash 当家会显式标注）、开源权重与 Arena 置信区间/统计打平。
2. **国内 vs 国外（`#/compare`）**：逐维度对比国外第一与国内第一，展示差值、统计打平判定与相对比例图（含历史趋势曲线占位）。
3. **国内互比（`#/cn`）**：聚焦已上国际榜的中国厂商模型（支持“每家取最强 / 全部主力型号”及单项条形图 / 多维雷达图切换）。
4. **旗舰 vs Flash（`#/tiers`）**：对数价格轴的“能力 × 混合单价”散点图 + 性价比前沿线（Pareto Frontier），附同家族旗舰/Flash 配对差值与价格倍数表。
5. **榜单百科（`#/boards`）**：集中讲解读数常识（如 Arena 分差 ≤20 且置信区间重叠基本打平、数据污染、思考档位代价）以及各榜单的方法、偏向、盲点与原始链接。
6. **财税场景选型（`#/scenarios`）**：覆盖税法法规检索、合同长文档审阅、税务备忘录撰写、Excel 建模、Agent 流程自动化、票据/扫描件识别、大批量分类打标、客户数据敏感/私有化 8 个场景，各给出国外最佳 / 国内最佳 / 开源可私有化最佳。

## 站内问答助手（BYOK，零后端）

点击页面右上角或右下角 **「问答助手」** 即可滑出对话抽屉。助手基于前端内存中的完整 **382 个模型库**实时检索，并由 JS 预先算好分差、Bradley-Terry 盲测胜率与价格倍数（避免模型编造分数或误算无零点量纲）。

- **安全原则**：API Key 仅保存在当前浏览器 `localStorage`，绝不写入仓库或上传站点。切勿使用网上他人共享的“野 Key”或来历不明的中转站 Key。
- **内置正规预设**：
  - **智谱 GLM 官方（`open.bigmodel.cn`）**：个人注册即可免费调 `glm-4.7-flash` / `glm-4-flash-250414` / `glm-z1-flash`；本机 `npm run dev` / `npm run preview` 已内置同源代理 `/proxy/bigmodel` 直连。
  - **OpenRouter 免费通道（`openrouter.ai`）**：免绑卡即可 0 元调用 `z-ai/glm-5.3:free`（1M 上下文），本机与公网 GitHub Pages 均可浏览器跨域直连。
  - **MiniMax 官方（`api.minimaxi.com` / `api.minimax.io`）**：原生支持浏览器跨域直连（`MiniMax-M4` / `MiniMax-M3.1-Flash` 等）。
  - **自定义兼容接口**：支持任意 OpenAI `/chat/completions` 兼容服务。

## 项目结构

```text
llm-leaderboard-hub/
  pipeline/
    sources/
      openrouter.py   # OpenRouter 公开 API（含内嵌 AA 指数快照、价格、上下文、开源标签）
      lmarena.py      # LMArena HF 公开 parquet 数据集（含风格控制、中文、OCR、Agent 等）
      epoch.py        # Epoch AI benchmark_data.zip（ECI、GPQA、SWE-bench、FrontierMath、HLE、SimpleQA、Terminal-Bench）
      aa.py           # 可选：Artificial Analysis 官方 v2 免费 API（配置 AA_API_KEY 后启用）
    registry.py       # 别名归一化与厂商解析
    seed_registry.py  # 初始/增量生成 registry/models.yaml
    audit.py          # 聚类质量审计（检查误并/漏并与重点场景依据）
    build.py          # 主构建管线 → web/public/data/*.json + data/unmapped.json
  registry/
    vendors.yaml      # 厂商清单、中英文名、国别（CN/Global）
    models.yaml       # 核心模型注册表（人工维护真源）
  content/
    boards.yaml       # 榜单百科与读数常识
    scenarios.yaml    # 财税与咨询场景定义与指标权重
  data/
    raw/              # 按日期留档的原始快照（供回退与后续历史趋势使用）
    unmapped.json     # 尚未归入 models.yaml 的模型清单
  web/                # Vite + 原生 JS + ECharts（base: './'，产物为纯静态 dist/）
```

## 快速开始

### 1. 安装依赖

```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt

cd web && npm install && cd ..
```

（可选）如需直连 Artificial Analysis 官方 v2 免费 API，复制 `.env.example` 为 `.env` 并填入 `AA_API_KEY`。**不填也能运行**：当前已通过 OpenRouter 公开 API 获取 AA 指数快照。

### 2. 抓取并构建数据

```bash
# 在线抓取三大免 key 数据源并生成 web/public/data/*.json
.venv/bin/python -m pipeline.build

# 离线模式（仅用 data/raw/ 下最新快照重新聚合）
.venv/bin/python -m pipeline.build --offline
```

如果某个数据源在线抓取失败，管线会自动回退到 `data/raw/` 中最近一次成功快照，并在页面顶部以 `stale` 状态醒目提示。

### 3. 本地开发与打包预览

```bash
cd web
npm run dev      # 开发模式
npm run build    # 构建纯静态 dist/（base: './'，可直接拷贝到 GitHub Pages 或 NAS）
npm run preview  # 本地预览 dist/
```

## 维护模型注册表与聚类质量

- `registry/models.yaml` 是整个系统的核心真源：控制规范 ID、展示名、厂商、档位（`flagship` / `flash` / `open`）、配对家族（`family`）以及各源别名（`aliases`）。
- 每次 `build` 完成后，可查看 `data/unmapped.json`（未匹配上的长尾/新模型）以及建议厂商，手动补进 `registry/models.yaml`。
- 也可运行 `seed_registry.py` 辅助同步：
  ```bash
  # 默认：安全增量模式——保留已有条目的人工修改，只追加新模型和新别名
  .venv/bin/python -m pipeline.seed_registry

  # 谨慎使用：整表重建（会覆盖人工修改）
  .venv/bin/python -m pipeline.seed_registry --force
  ```
- 修改注册表或正则后，务必跑一次聚类审计确认无误并：
  ```bash
  .venv/bin/python -m pipeline.audit
  ```

## 数据许可与致谢

本项目代码遵循 MIT 思路自建，构建产物不含任何机构品牌元素。所有评测分数版权归原机构所有，展示时均已署名并链回原始页面：

- [Artificial Analysis](https://artificialanalysis.ai/)（综合与行业指数；当前经由 OpenRouter 公开 API 获取快照，配置 `AA_API_KEY` 后可直连官方 v2 免费接口；使用时须保留署名链接）
- [LMArena](https://lmarena.ai/) / [Hugging Face 数据集 `lmarena-ai/leaderboard-dataset`](https://huggingface.co/datasets/lmarena-ai/leaderboard-dataset)（CC-BY 许可）
- [Epoch AI Capabilities & Benchmarking Hub](https://epoch.ai/benchmarks/use-this-data)（CC BY 许可）
- [OpenRouter](https://openrouter.ai/models)（公开模型目录、定价与上下文元数据）

架构与可靠性思路参考了以下开源项目（未直接复制其代码）：
- `motao123/ai-model-rankings`（纯静态多榜聚合、降级提示、不拼跨榜总分原则）
- `andresolbach/llm-leaderboard-aggregator`（跨源名称归一化与防误报思路）

## 后续路线（P2 / P3）

- **P2 自动化与双端发布**：推送至 GitHub 仓库 → 配置 GitHub Actions 每 6–12 小时跑 `pipeline.build` 并提交数据 → GitHub Pages 自动发布，同时将 `web/dist/` 同步一份到 NAS 备用访问；接入历史快照绘制“中美差距趋势曲线”；可选加一段 AI 本期变化解读（Gemini API）。
- **P3 国内榜单与推送**：按月半自动补充 SuperCLUE / OpenCompass 司南作为国内并列口径，可选每周邮件摘要。
