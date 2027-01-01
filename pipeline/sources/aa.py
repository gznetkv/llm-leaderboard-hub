"""Artificial Analysis 官方 v2 免费 API 适配器（可选）。

当环境变量 AA_API_KEY 存在时，调用:
  GET https://artificialanalysis.ai/api/v2/language/models/free
Header: x-api-key: <AA_API_KEY>

必须署名并链回 https://artificialanalysis.ai/ 。
未设置 AA_API_KEY 时跳过，由 OpenRouter 公开 API 中内嵌的 AA 指数快照提供。
"""
from __future__ import annotations

import json
import os
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import requests

BASE_URL = "https://artificialanalysis.ai/api/v2"
SOURCE_URL = "https://artificialanalysis.ai/"

EVAL_MAP = {
    "artificial_analysis_intelligence_index": "aa_intelligence",
    "artificial_analysis_coding_index": "aa_coding_agent",
    "artificial_analysis_finance_and_accounting_index": "aa_finance",
    "artificial_analysis_legal_index": "aa_legal",
    "artificial_analysis_strategy_and_ops_index": "aa_strategy",
    "artificial_analysis_economics_index": "aa_economics",
    "artificial_analysis_engineering_index": "aa_engineering",
    "artificial_analysis_healthcare_and_medical_index": "aa_healthcare",
}


def _to_float(val: Any) -> float | None:
    if val is None or val == "":
        return None
    try:
        v = float(val)
        return v if v >= 0 else None
    except (TypeError, ValueError):
        return None


def _parse_items(all_items: list[dict[str, Any]], fetched_at: str) -> list[dict[str, Any]]:
    records: list[dict[str, Any]] = []
    for item in all_items:
        if not isinstance(item, dict):
            continue
        name = item.get("name") or item.get("slug") or ""
        creator = item.get("model_creator") or {}
        org = creator.get("name") if isinstance(creator, dict) else str(creator or "")
        evals = item.get("evaluations") or item.get("indexes") or {}
        pricing = item.get("pricing") or {}
        perf3 = item.get("performance_v3") or {}
        perf = item.get("performance") or {}

        metrics: dict[str, float] = {}
        for raw_k, dst_k in EVAL_MAP.items():
            v = _to_float(evals.get(raw_k))
            if v is not None:
                metrics[dst_k] = round(v, 2)

        tps = _to_float(perf3.get("mean_output_tokens_per_second"))
        if tps is None:
            tps = _to_float(perf.get("median_output_tokens_per_second"))
        if tps is not None and tps > 0:
            metrics["aa_speed_tps"] = round(tps, 1)

        ttft = _to_float(perf3.get("mean_time_to_first_token_seconds"))
        if ttft is None:
            ttft = _to_float(perf.get("median_time_to_first_token_seconds"))
        if ttft is not None and ttft > 0:
            metrics["aa_ttft_s"] = round(ttft, 2)

        pin = _to_float(pricing.get("price_1m_input_tokens"))
        pout = _to_float(pricing.get("price_1m_output_tokens"))
        pblended = round((3 * pin + pout) / 4, 4) if (pin is not None and pout is not None) else None

        records.append({
            "raw_name": name,
            "slug": item.get("slug"),
            "org": org,
            "released": (item.get("release_date") or "")[:10] or None,
            "metrics": metrics,
            "price_in": pin,
            "price_out": pout,
            "price_blended": pblended,
            "source_url": SOURCE_URL,
            "fetched_at": fetched_at,
        })
    return records


def load_latest_raw(raw_dir: Path) -> dict[str, Any] | None:
    aa_dir = raw_dir / "aa"
    if not aa_dir.exists():
        return None
    files = sorted(aa_dir.glob("*.json"))
    if not files:
        return None
    latest = files[-1]
    payload = json.loads(latest.read_text(encoding="utf-8"))
    fetched_at = payload.get("fetched_at") or datetime.fromtimestamp(latest.stat().st_mtime, tz=timezone.utc).isoformat()
    all_items = payload.get("data") or []
    records = _parse_items(all_items, fetched_at)
    return {
        "source": "aa",
        "status": "ok",
        "records": records,
        "count": len(records),
        "source_url": SOURCE_URL,
        "fetched_at": fetched_at,
        "raw_file": str(latest),
    }


def fetch(raw_dir: Path, date_str: str, timeout: int = 30) -> dict[str, Any]:
    api_key = os.getenv("AA_API_KEY", "").strip()
    if not api_key:
        return {
            "source": "aa",
            "status": "missing",
            "reason": "未配置 AA_API_KEY，当前使用 OpenRouter 公开 API 中内嵌的 AA 指数快照",
            "records": [],
            "count": 0,
            "source_url": SOURCE_URL,
            "fetched_at": None,
        }

    headers = {"x-api-key": api_key, "Accept": "application/json"}
    all_items: list[dict[str, Any]] = []
    ii_version = None
    page = 1
    while page <= 20:
        resp = requests.get(
            f"{BASE_URL}/language/models/free",
            headers=headers,
            params={"page": page},
            timeout=timeout,
        )
        resp.raise_for_status()
        payload = resp.json()
        if ii_version is None and isinstance(payload, dict):
            ii_version = payload.get("intelligence_index_version")
        items = payload.get("data") or payload.get("models") or (payload if isinstance(payload, list) else [])
        if not items:
            break
        all_items.extend(items)
        pagination = payload.get("pagination") or payload.get("meta") or {}
        if isinstance(pagination, dict):
            has_more = pagination.get("has_more")
            if has_more is False:
                break
            total_pages = pagination.get("total_pages")
            if isinstance(total_pages, int) and page >= total_pages:
                break
            if has_more is None and not pagination.get("has_next") and not pagination.get("next_page") and len(items) < 50:
                break
        elif len(items) < 20:
            break
        page += 1

    fetched_at = datetime.now(timezone.utc).isoformat()
    raw_path = raw_dir / "aa" / f"{date_str}.json"
    raw_path.parent.mkdir(parents=True, exist_ok=True)
    raw_path.write_text(
        json.dumps(
            {
                "fetched_at": fetched_at,
                "source_url": SOURCE_URL,
                "intelligence_index_version": ii_version,
                "data": all_items,
            },
            ensure_ascii=False,
            indent=2,
        ),
        encoding="utf-8",
    )

    records = _parse_items(all_items, fetched_at)
    return {
        "source": "aa",
        "status": "ok",
        "records": records,
        "count": len(records),
        "note": f"Intelligence Index v{ii_version}" if ii_version else None,
        "source_url": SOURCE_URL,
        "fetched_at": fetched_at,
    }
