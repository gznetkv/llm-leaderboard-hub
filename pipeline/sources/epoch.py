"""Epoch AI Capabilities & Benchmarking Hub 抓取器（CC BY 许可，需署名）。

数据源: https://epoch.ai/data/benchmark_data.zip
说明页: https://epoch.ai/benchmarks/use-this-data
"""
from __future__ import annotations

import io
import json
import zipfile
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import pandas as pd
import requests

ZIP_URL = "https://epoch.ai/data/benchmark_data.zip"
SOURCE_URL = "https://epoch.ai/benchmarks/use-this-data"

# (zip 内路径, 指标键, 模型列, 分数列, 组织列, 日期列, 是否转百分比, 国家列)
BENCHMARKS = [
    ("epoch_capabilities_index/eci_scores.csv", "epoch_eci", "Display name", "eci", "Organization", "date", False, "Country (of organization)"),
    ("gpqa_diamond.csv", "gpqa_diamond", "Model version", "mean_score", "Organization", "Release date", True, "Country"),
    ("swe_bench_verified.csv", "swe_bench_verified", "Model version", "mean_score", "Organization", "Release date", True, "Country"),
    ("frontiermath_tiers_1_3_v2.csv", "frontiermath", "Model version", "mean_score", "Organization", "Release date", True, "Country"),
    ("hle_external.csv", "hle", "Model version", "Accuracy", "Organization", "Release date", True, "Country"),
    ("simpleqa_verified.csv", "simpleqa_verified", "Model version", "mean_score", "Organization", "Release date", True, "Country"),
    ("terminalbench_external.csv", "terminal_bench", "Model version", "Accuracy mean", "Organization", "Release date", True, "Country"),
]


def _clean_float(val: Any) -> float | None:
    if val is None or pd.isna(val):
        return None
    try:
        return float(val)
    except (TypeError, ValueError):
        return None


def fetch(raw_dir: Path, date_str: str, timeout: int = 60) -> dict[str, Any]:
    resp = requests.get(ZIP_URL, timeout=timeout)
    resp.raise_for_status()
    fetched_at = datetime.now(timezone.utc).isoformat()

    records: list[dict[str, Any]] = []
    bench_dates: dict[str, str] = {}
    with zipfile.ZipFile(io.BytesIO(resp.content)) as z:
        names = set(z.namelist())
        for path, metric_key, name_col, score_col, org_col, date_col, to_pct, country_col in BENCHMARKS:
            if path not in names:
                continue
            df = pd.read_csv(z.open(path))
            if name_col not in df.columns or score_col not in df.columns:
                continue
            latest_date = ""
            if date_col in df.columns:
                d_ser = df[date_col].dropna().astype(str)
                if not d_ser.empty:
                    latest_date = d_ser.max()
            bench_dates[metric_key] = latest_date

            # 按分数降序
            df = df.dropna(subset=[score_col]).copy()
            df["_score"] = pd.to_numeric(df[score_col], errors="coerce")
            df = df.dropna(subset=["_score"]).sort_values("_score", ascending=False)

            for i, (_, row) in enumerate(df.iterrows(), start=1):
                raw_name = str(row.get(name_col) or "").strip()
                if not raw_name or raw_name.lower() == "nan":
                    continue
                val = float(row["_score"])
                if to_pct:
                    val = round(val * 100, 2) if val <= 1.5 else round(val, 2)
                else:
                    val = round(val, 2)

                se = None
                for se_col in ("stderr", "Accuracy Standard Error", "Accuracy SE"):
                    if se_col in df.columns and pd.notna(row.get(se_col)):
                        sv = _clean_float(row.get(se_col))
                        if sv is not None:
                            se = round(sv * 100, 2) if to_pct and sv <= 1.0 else round(sv, 2)
                        break

                ci_low = _clean_float(row.get("eci_ci_low")) if "eci_ci_low" in df.columns else None
                ci_high = _clean_float(row.get("eci_ci_high")) if "eci_ci_high" in df.columns else None
                if se is not None and ci_low is None:
                    ci_low = round(val - 1.96 * se, 2)
                    ci_high = round(val + 1.96 * se, 2)

                org = str(row.get(org_col) or "").strip() if org_col in df.columns else ""
                if org.lower() == "nan":
                    org = ""
                country = str(row.get(country_col) or "").strip() if country_col in df.columns else ""
                if country.lower() == "nan":
                    country = ""
                rel_date = str(row.get(date_col) or "").strip() if date_col in df.columns else ""
                if rel_date.lower() == "nan":
                    rel_date = ""
                access = str(row.get("Accessibility group") or "").strip() if "Accessibility group" in df.columns else ""
                if access.lower() == "nan":
                    access = ""

                records.append({
                    "metric": metric_key,
                    "raw_name": raw_name,
                    "org": org,
                    "country": country,
                    "release_date": rel_date,
                    "accessibility": access,
                    "value": val,
                    "unit": "eci" if metric_key == "epoch_eci" else "%",
                    "ci_low": round(ci_low, 2) if ci_low is not None else None,
                    "ci_high": round(ci_high, 2) if ci_high is not None else None,
                    "rank": i,
                    "agent": str(row.get("Agent") or "").strip() if "Agent" in df.columns and pd.notna(row.get("Agent")) else "",
                    "source_url": SOURCE_URL,
                    "fetched_at": fetched_at,
                })

    raw_path = raw_dir / "epoch" / f"{date_str}.json"
    raw_path.parent.mkdir(parents=True, exist_ok=True)
    raw_path.write_text(
        json.dumps({"fetched_at": fetched_at, "bench_dates": bench_dates, "records": records}, ensure_ascii=False),
        encoding="utf-8",
    )

    return {
        "source": "epoch",
        "status": "ok",
        "records": records,
        "count": len(records),
        "bench_dates": bench_dates,
        "source_url": SOURCE_URL,
        "fetched_at": fetched_at,
    }


def load_latest_raw(raw_dir: Path) -> dict[str, Any] | None:
    folder = raw_dir / "epoch"
    if not folder.exists():
        return None
    files = sorted(folder.glob("*.json"))
    if not files:
        return None
    payload = json.loads(files[-1].read_text(encoding="utf-8"))
    return {
        "source": "epoch",
        "status": "stale",
        "records": payload.get("records", []),
        "count": len(payload.get("records", [])),
        "bench_dates": payload.get("bench_dates", {}),
        "source_url": SOURCE_URL,
        "fetched_at": payload.get("fetched_at") or files[-1].stem,
        "raw_file": files[-1].name,
    }
