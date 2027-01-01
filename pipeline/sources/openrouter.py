"""OpenRouter 公开 API 抓取器（免 key）。

拉取 https://openrouter.ai/api/v1/models ，保存原始快照，并提取：
- 定价（输入/输出 USD/百万 tokens，以及 3:1 混合价）
- 上下文长度、模态、是否开源权重、发布时间戳、知识截止
- 内嵌的 Artificial Analysis 指数快照（若存在；须署名 https://artificialanalysis.ai/）
"""
from __future__ import annotations

import json
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import requests

ENDPOINT = "https://openrouter.ai/api/v1/models"
SOURCE_URL = "https://openrouter.ai/models"
AA_SOURCE_URL = "https://artificialanalysis.ai/"

# OpenRouter benchmarks.artificial_analysis 字段 → 内部指标键
AA_FIELD_MAP = {
    "intelligence_index": "aa_intelligence",
    "coding_agent_index": "aa_coding_agent",
    "finance_and_accounting_index": "aa_finance",
    "legal_index": "aa_legal",
    "strategy_and_ops_index": "aa_strategy",
    "economics_index": "aa_economics",
    "engineering_index": "aa_engineering",
    "multilingual_index": "aa_multilingual",
    "healthcare_and_medical_index": "aa_healthcare",
    "cyber_index": "aa_cyber",
    "openness_index": "aa_openness",
}


def _to_float(val: Any) -> float | None:
    if val is None or val == "":
        return None
    try:
        num = float(val)
        return num if num >= 0 else None
    except (TypeError, ValueError):
        return None


def fetch(raw_dir: Path, date_str: str, timeout: int = 30) -> dict[str, Any]:
    resp = requests.get(ENDPOINT, timeout=timeout)
    resp.raise_for_status()
    payload = resp.json()
    fetched_at = datetime.now(timezone.utc).isoformat()

    raw_path = raw_dir / "openrouter" / f"{date_str}.json"
    raw_path.parent.mkdir(parents=True, exist_ok=True)
    raw_path.write_text(
        json.dumps({"fetched_at": fetched_at, "endpoint": ENDPOINT, "data": payload.get("data", [])}, ensure_ascii=False),
        encoding="utf-8",
    )

    records = parse_raw(payload.get("data", []), fetched_at)
    return {
        "source": "openrouter",
        "status": "ok",
        "records": records,
        "count": len(records),
        "source_url": SOURCE_URL,
        "fetched_at": fetched_at,
    }


def load_latest_raw(raw_dir: Path) -> dict[str, Any] | None:
    folder = raw_dir / "openrouter"
    if not folder.exists():
        return None
    files = sorted(folder.glob("*.json"))
    if not files:
        return None
    payload = json.loads(files[-1].read_text(encoding="utf-8"))
    fetched_at = payload.get("fetched_at") or files[-1].stem
    records = parse_raw(payload.get("data", []), fetched_at)
    return {
        "source": "openrouter",
        "status": "stale",
        "records": records,
        "count": len(records),
        "source_url": SOURCE_URL,
        "fetched_at": fetched_at,
        "raw_file": files[-1].name,
    }


def parse_raw(models: list[dict[str, Any]], fetched_at: str) -> list[dict[str, Any]]:
    records: list[dict[str, Any]] = []
    for m in models:
        model_id = m.get("id") or ""
        # 跳过 OpenRouter 元路由模型与虚拟别名
        if model_id.startswith("openrouter/"):
            continue
        prefix = model_id.split("/")[0] if "/" in model_id else ""
        # 跳过 ~ 前缀的隐式路由副本（避免与主条目重复计数，或标为变体）
        is_tilde = prefix.startswith("~")
        clean_prefix = prefix.lstrip("~")

        pricing = m.get("pricing") or {}
        p_in = _to_float(pricing.get("prompt"))
        p_out = _to_float(pricing.get("completion"))
        # 转换为 USD / 1M tokens
        price_in_1m = round(p_in * 1_000_000, 4) if p_in is not None else None
        price_out_1m = round(p_out * 1_000_000, 4) if p_out is not None else None
        # 跳过免费测试路由 0 价标记为特殊情况：保留 0 但计算 blended 时小心
        price_blended_1m = None
        if price_in_1m is not None and price_out_1m is not None and (price_in_1m > 0 or price_out_1m > 0):
            price_blended_1m = round((price_in_1m * 3 + price_out_1m) / 4, 4)

        arch = m.get("architecture") or {}
        in_mods = arch.get("input_modalities") or []
        created_ts = m.get("created")
        released = None
        if isinstance(created_ts, (int, float)) and created_ts > 0:
            released = datetime.fromtimestamp(created_ts, tz=timezone.utc).strftime("%Y-%m-%d")

        aa_raw = (m.get("benchmarks") or {}).get("artificial_analysis") or {}
        aa_metrics: dict[str, float] = {}
        for src_k, dst_k in AA_FIELD_MAP.items():
            v = aa_raw.get(src_k)
            if v is not None:
                try:
                    aa_metrics[dst_k] = round(float(v), 2)
                except (TypeError, ValueError):
                    pass

        records.append({
            "raw_name": model_id,
            "display_name": m.get("name") or model_id,
            "canonical_slug": m.get("canonical_slug") or "",
            "org_prefix": clean_prefix,
            "is_tilde": is_tilde,
            "is_variant_suffix": ":" in model_id,
            "is_open_weight": bool(m.get("is_open_weight")),
            "context_length": m.get("context_length"),
            "input_modalities": in_mods,
            "knowledge_cutoff": m.get("knowledge_cutoff"),
            "released": released,
            "price_in": price_in_1m,
            "price_out": price_out_1m,
            "price_blended": price_blended_1m,
            "aa_metrics": aa_metrics,
            "source_url": f"https://openrouter.ai/{model_id}",
            "aa_source_url": AA_SOURCE_URL,
            "fetched_at": fetched_at,
        })
    return records
