"""LMArena 官方 Hugging Face 公开数据集抓取器（CC-BY 许可，需署名）。

数据源: https://huggingface.co/datasets/lmarena-ai/leaderboard-dataset
API:    https://huggingface.co/api/datasets/lmarena-ai/leaderboard-dataset/parquet
"""
from __future__ import annotations

import json
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import pandas as pd
import requests

PARQUET_API = "https://huggingface.co/api/datasets/lmarena-ai/leaderboard-dataset/parquet"
SOURCE_URL = "https://lmarena.ai/"
DATASET_URL = "https://huggingface.co/datasets/lmarena-ai/leaderboard-dataset"

# (HF subset, category 过滤值, 内部指标键)
TARGET_SLICES: list[tuple[str, str, str]] = [
    ("text", "overall", "arena_text"),
    ("text_style_control", "overall", "arena_text_sc"),
    ("text_style_control", "chinese", "arena_chinese"),
    ("text_style_control", "coding", "arena_coding"),
    ("text_style_control", "math", "arena_math"),
    ("text_style_control", "longer_query", "arena_long_query"),
    ("text_style_control", "hard_prompts", "arena_hard_prompts"),
    ("text_style_control", "creative_writing", "arena_writing"),
    ("text_style_control", "industry_business_and_management_and_financial_operations", "arena_business_finance"),
    ("text_style_control", "industry_legal_and_government", "arena_legal_gov"),
    ("text_factuality", "overall", "arena_factuality"),
    ("webdev", "overall", "arena_webdev"),
    ("vision", "overall", "arena_vision"),
    ("vision", "ocr", "arena_vision_ocr"),
    ("vision", "diagram", "arena_vision_diagram"),
    ("document", "overall", "arena_document"),
    ("agent", "overall", "arena_agent"),
    ("search", "overall", "arena_search"),
]


def _pick_latest_date(df: pd.DataFrame) -> pd.DataFrame:
    if "leaderboard_publish_date" not in df.columns or df.empty:
        return df
    dates = df["leaderboard_publish_date"].dropna().astype(str)
    if dates.empty:
        return df
    latest = dates.max()
    return df[df["leaderboard_publish_date"].astype(str) == latest]


def _clean_float(val: Any) -> float | None:
    if val is None or pd.isna(val):
        return None
    try:
        return round(float(val), 4)
    except (TypeError, ValueError):
        return None


def _clean_int(val: Any) -> int | None:
    if val is None or pd.isna(val):
        return None
    try:
        return int(round(float(val)))
    except (TypeError, ValueError):
        return None


def fetch(raw_dir: Path, date_str: str, timeout: int = 30) -> dict[str, Any]:
    meta_resp = requests.get(PARQUET_API, timeout=timeout)
    meta_resp.raise_for_status()
    pq_map = meta_resp.json()
    fetched_at = datetime.now(timezone.utc).isoformat()

    needed_subsets = sorted(set(s for s, _, _ in TARGET_SLICES))
    frames: dict[str, pd.DataFrame] = {}
    for subset in needed_subsets:
        entry = pq_map.get(subset) or {}
        urls = entry.get("latest") or []
        if not urls:
            continue
        df = pd.read_parquet(urls[0])
        frames[subset] = df

    records: list[dict[str, Any]] = []
    slice_dates: dict[str, str] = {}
    for subset, category, metric_key in TARGET_SLICES:
        df = frames.get(subset)
        if df is None or df.empty:
            continue
        sub = df
        if "category" in sub.columns:
            sub = sub[sub["category"].astype(str) == category]
        sub = _pick_latest_date(sub)
        if sub.empty:
            continue
        pub_date = str(sub["leaderboard_publish_date"].dropna().max()) if "leaderboard_publish_date" in sub.columns else ""
        slice_dates[metric_key] = pub_date

        # 兼容 rating（大多数榜）与 score（agent 榜）
        val_col = "rating" if "rating" in sub.columns else ("score" if "score" in sub.columns else None)
        lo_col = "rating_lower" if "rating_lower" in sub.columns else "score_ci_lower"
        hi_col = "rating_upper" if "rating_upper" in sub.columns else "score_ci_upper"
        vote_col = "vote_count" if "vote_count" in sub.columns else "observation_count"
        if not val_col:
            continue

        # 按分数降序排列并保留原 rank（若缺失则按顺序补）
        sub = sub.sort_values(val_col, ascending=False)
        for i, (_, row) in enumerate(sub.iterrows(), start=1):
            rating = _clean_float(row.get(val_col))
            if rating is None:
                continue
            # agent 为 0-1 比例（转为百分比更直观），其他 Elo 榜保持原值
            is_rate = subset == "agent" and -0.1 <= rating <= 1.5
            lo_raw = _clean_float(row.get(lo_col)) if lo_col in sub.columns else None
            hi_raw = _clean_float(row.get(hi_col)) if hi_col in sub.columns else None
            records.append({
                "metric": metric_key,
                "subset": subset,
                "category": category,
                "raw_name": str(row.get("model_name") or "").strip(),
                "org": str(row.get("organization") or "").strip().lower(),
                "license": str(row.get("license") or "").strip(),
                "value": round(rating * 100, 2) if is_rate else round(rating, 1),
                "unit": "%" if is_rate else "elo",
                "ci_low": round(lo_raw * 100, 2) if is_rate and lo_raw is not None else (round(lo_raw, 1) if lo_raw is not None else None),
                "ci_high": round(hi_raw * 100, 2) if is_rate and hi_raw is not None else (round(hi_raw, 1) if hi_raw is not None else None),
                "votes": _clean_int(row.get(vote_col)) if vote_col in sub.columns else None,
                "rank": _clean_int(row.get("rank")) or i,
                "publish_date": pub_date,
                "source_url": SOURCE_URL,
                "dataset_url": DATASET_URL,
                "fetched_at": fetched_at,
            })

    raw_path = raw_dir / "lmarena" / f"{date_str}.json"
    raw_path.parent.mkdir(parents=True, exist_ok=True)
    raw_path.write_text(
        json.dumps({"fetched_at": fetched_at, "slice_dates": slice_dates, "records": records}, ensure_ascii=False),
        encoding="utf-8",
    )

    return {
        "source": "lmarena",
        "status": "ok",
        "records": records,
        "count": len(records),
        "slice_dates": slice_dates,
        "source_url": SOURCE_URL,
        "dataset_url": DATASET_URL,
        "fetched_at": fetched_at,
    }


def load_latest_raw(raw_dir: Path) -> dict[str, Any] | None:
    folder = raw_dir / "lmarena"
    if not folder.exists():
        return None
    files = sorted(folder.glob("*.json"))
    if not files:
        return None
    payload = json.loads(files[-1].read_text(encoding="utf-8"))
    return {
        "source": "lmarena",
        "status": "stale",
        "records": payload.get("records", []),
        "count": len(payload.get("records", [])),
        "slice_dates": payload.get("slice_dates", {}),
        "source_url": SOURCE_URL,
        "dataset_url": DATASET_URL,
        "fetched_at": payload.get("fetched_at") or files[-1].stem,
        "raw_file": files[-1].name,
    }
