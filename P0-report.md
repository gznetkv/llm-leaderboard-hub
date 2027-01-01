# P0 数据源验证报告

验证时间：2027-01-01

| 数据源 | 状态 | 获取方式 | 许可 / 署名 | 关键指标 | 数据新鲜度 |
|---|---|---|---|---|---|
| **OpenRouter 公开 API**（内嵌 **Artificial Analysis** 指数） | ✅ 可用（免 key） | `GET https://openrouter.ai/api/v1/models` | 需署名 [Artificial Analysis](https://artificialanalysis.ai/) 与 [OpenRouter](https://openrouter.ai/) | 489 个模型；234 个含 AA 指数（`intelligence_index` 80、`coding_agent_index` 68、`finance_and_accounting_index` 83、`legal_index` 83、`strategy_and_ops_index` 83、`economics_index` 83、`multilingual_index` 65）；价格、上下文、开源权重标签 | 实时 |
| **Artificial Analysis 官方 v2 API** | ⏳ 可选（未配 key） | `GET /api/v2/language/models/free`（header `x-api-key`） | 免费版需署名并链回 artificialanalysis.ai | 适配器已就绪（`pipeline/sources/aa.py`），填 `.env` 中 `AA_API_KEY` 后可直连官方补充 | — |
| **LMArena HF 公开数据集** | ✅ 可用（免 key） | `https://huggingface.co/api/datasets/lmarena-ai/leaderboard-dataset/parquet` | CC-BY，需署名 [LMArena](https://lmarena.ai/) | `text` / `text_style_control`（含 **overall、chinese、coding、math、longer_query、industry_business_and_management_and_financial_operations、industry_legal_and_government**！）、`webdev`、`vision`、`document`、`agent`、`search`、`text_factuality`；含 95% 置信区间与投票数 | 2026-12-28 / 29（`search` 2026-11-19） |
| **Epoch AI Benchmarking Hub** | ✅ 可用（免 key） | `https://epoch.ai/data/benchmark_data.zip`（2.4 MB，96 个文件） | CC BY，需署名 [Epoch AI](https://epoch.ai/benchmarks/use-this-data) | `eci_scores.csv` (292)、`gpqa_diamond.csv` (364)、`swe_bench_verified.csv` (35)、`frontiermath_tiers_1_3_v2.csv` (146)、`hle_external.csv` (56)、`simpleqa_verified.csv` (128)、`terminalbench_external.csv` (140) | 2026-12-29 |

## 关键发现

1. **无需 `AA_API_KEY` 也能拿到高质量 AA 指数**：OpenRouter 公开 `/api/v1/models` 返回了 `benchmarks.artificial_analysis`，甚至包含官方免费版未必全覆盖的行业指数（**财会 `finance_and_accounting_index`、法律 `legal_index`、战略运营 `strategy_and_ops_index`、经济 `economics_index`**），对财税与咨询选型非常有价值。如后续希望直连 AA 官方补全 `coding_index` 或最新模型，只需在 `.env` 填入 `AA_API_KEY`。
2. **LMArena `text_style_control` 细分品类非常丰富**：原生包含 `chinese`、`industry_business_and_management_and_financial_operations`、`industry_legal_and_government`、`longer_query`、`multi_turn` 等维度，可直接支撑国内对比和财税咨询场景。
3. **中国厂商覆盖验证**：在 OpenRouter（含 AA）中已覆盖 DeepSeek、阿里通义 Qwen、月之暗面 Kimi、智谱 GLM、MiniMax、腾讯混元、百度文心、阶跃星辰、小米 MiMo、蚂蚁 Ling/InclusionAI；在 LMArena 中额外覆盖字节豆包等（具体数量见 `meta.json`）。
4. **已知缺口**：部分仅面向国内市场的闭源模型尚未进入国际榜单；P3 阶段可按月半自动补充 SuperCLUE / OpenCompass 司南作为国内并列口径。
5. **代理说明**：当前终端已配置 `HTTP_PROXY`/`HTTPS_PROXY`/`ALL_PROXY=http://127.0.0.1:7897`，三个免 key 源均可稳定拉取。
