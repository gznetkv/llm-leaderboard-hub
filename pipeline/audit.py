"""聚类质量审计脚本：检查注册表是否存在误并（不同模型混入同一 id）或漏并（跨源拆分）。

运行: python -m pipeline.audit
"""
from __future__ import annotations

import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def _show(label: str, m: dict) -> None:
    metrics = m.get("metrics") or {}
    aa = (metrics.get("aa_intelligence") or {}).get("value")
    ar = (metrics.get("arena_text") or {}).get("value")
    cn = (metrics.get("arena_chinese") or {}).get("value")
    ec = (metrics.get("epoch_eci") or {}).get("value")
    ocr = (metrics.get("arena_vision_ocr") or {}).get("value")
    ocr_raw = (metrics.get("arena_vision_ocr") or {}).get("raw_name")
    print(
        f"  [{label}] {m['id']} | display={m['display']} | vendor={m['vendor']} ({m['region']}) "
        f"| tier={m['tier']} | fam={m['family']} | AA={aa} AR={ar} CN={cn} ECI={ec}"
    )
    if ocr is not None:
        print(f"      OCR={ocr} (raw: {ocr_raw})")
    print(f"      variants_seen ({len(m['variants_seen'])}): {m['variants_seen']}")


def main() -> None:
    models = json.loads((ROOT / "web" / "public" / "data" / "models.json").read_text(encoding="utf-8"))["models"]

    print("=== 1. AA 综合智能排名前 30 ===")
    aa_top = sorted(
        [m for m in models if (m.get("metrics") or {}).get("aa_intelligence")],
        key=lambda m: m["metrics"]["aa_intelligence"]["value"],
        reverse=True,
    )[:30]
    for i, m in enumerate(aa_top, 1):
        _show(f"#{i}", m)

    print("\n=== 2. 国内厂商代表模型 ===")
    cn_best: dict[str, dict] = {}
    for m in models:
        if m.get("region") != "CN":
            continue
        v = m["vendor"]
        cur = cn_best.get(v)
        def key_fn(x):
            mt = x.get("metrics") or {}
            return ((mt.get("aa_intelligence") or {}).get("value", -1), (mt.get("arena_text") or {}).get("value", -1))
        if cur is None or key_fn(m) > key_fn(cur):
            cn_best[v] = m
    for v in sorted(cn_best):
        _show(v, cn_best[v])

    print("\n=== 3. 重点核查模型（Qwen4-Max / GLM-5.4 / DeepSeek-V4.1-Flash*）===")
    for m in models:
        low = m["id"].lower()
        if any(k in low for k in ("qwen4-max", "qwen3.8-max", "glm-5.4", "glm-5.3", "deepseek-v4.1-flash")):
            _show("CHECK", m)

    print("\n=== 4. 场景“票据/扫描件识别”核查 ===")
    sc_data = json.loads((ROOT / "web" / "public" / "data" / "scenarios.json").read_text(encoding="utf-8"))
    for sc in sc_data["scenarios"]:
        if sc["id"] == "invoice_ocr":
            print("  picks:", {k: (v["display"] if v else None, v["score"] if v else None) for k, v in sc["picks"].items()})
            for c in sc["top_candidates"][:6]:
                print("   cand:", c["display"], c["region"], c["score"], [(e["key"], e["display"]) for e in c["evidence"]])

    print("\n=== 5. 疑似跨型号误并告警（同 id 含不同主版本号数字或显式 flash/pro 混装）===")
    warns = 0
    for m in models:
        vs = [v.lower() for v in m["variants_seen"]]
        has_flash = any("flash" in v for v in vs)
        has_pro = any(("pro" in v and "preview" not in v and "proprietary" not in v) for v in vs)
        has_max_name = any("-max" in v and "(max)" not in v for v in vs)
        # 跳过纯 effort 标记
        if has_flash and (has_pro or has_max_name):
            print(f"  [WARN flash+pro/max] {m['id']}: {m['variants_seen']}")
            warns += 1
        # 检查是否同时有 vision-exp 与非 vision
        has_vis = any("vision" in v for v in vs)
        has_non_vis = any("vision" not in v for v in vs)
        if has_vis and has_non_vis:
            print(f"  [WARN vision+non-vision] {m['id']}: {m['variants_seen']}")
            warns += 1
    print(f"  总告警数: {warns}")


if __name__ == "__main__":
    main()
