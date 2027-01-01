"""从本地 data/raw 快照自动聚类生成初始 registry/models.yaml（仅用于 P1 建表，后续人工维护）。

策略：
- 以 OpenRouter 含 AA 指数或主模型 + LMArena 各核心榜 Top 80 + Epoch ECI/基准 Top 60 为候选
- 用 registry.strip_variant / match_key 把变体（如 High/Max/Thinking/batch/date）聚成规范模型
- 自动识别厂商、开源权重、档位、family（去掉 flash/mini/lite/haiku/nano/pro/max 等便于旗舰-Flash 配对）
"""
from __future__ import annotations

import argparse
import json
import re
from collections import defaultdict
from pathlib import Path
from typing import Any

import yaml

from pipeline.registry import Registry, infer_tier, match_key, strip_variant
from pipeline.sources import epoch, lmarena, openrouter

ROOT = Path(__file__).resolve().parent.parent
RAW_DIR = ROOT / "data" / "raw"

_TIER_TOKEN_RE = re.compile(
    r"(?i)(?:^|[-_\s])(pro|max|plus|ultra|opus|sonnet|haiku|flash|mini|lite|nano|air|turbo|small|fast|micro|heavy|medium|large|standard|base|v\d+)(?=$|[-_\s])"
)


def _derive_id(base: str) -> str:
    s = base.lower()
    s = re.sub(r"\s+", "-", s)
    s = re.sub(r"[^a-z0-9.\-]+", "-", s)
    s = re.sub(r"-{2,}", "-", s).strip("-.")
    # 把 claude-opus-5-6 之类的小版本号归一化成 5.6 以便直观阅读
    s = re.sub(r"^(claude-(?:opus|sonnet|haiku|fable)-)(\d+)-(\d+)$", r"\1\2.\3", s)
    s = re.sub(r"^(gemini-|gpt-|glm-|qwen-|kimi-k?|deepseek-v?|minimax-m?|ernie-|step-|hy)(\d+)-(\d+)(?=-|$)", r"\1\2.\3", s)
    return s


def _derive_family(vendor: str, canon_id: str) -> str:
    s = canon_id.lower()
    # Anthropic: claude-opus-5.6 / claude-sonnet-5.6 / claude-haiku-5.6 -> claude-5.6
    m = re.match(r"^claude-(?:opus|sonnet|haiku|fable)-(\d+(?:\.\d+)?)", s)
    if m:
        return f"claude-{m.group(1)}"
    # Google: gemini-4-neon / gemini-4-carbon / gemini-4-hydrogen -> gemini-4
    m = re.match(r"^(gemini-\d+(?:\.\d+)?)", s)
    if m:
        return m.group(1)
    # OpenAI: gpt-6.3-astra / gpt-6.2-sol / gpt-5.5-mini -> gpt-6 / gpt-5.5
    m = re.match(r"^(gpt-\d+)", s)
    if m:
        return m.group(1)
    # DeepSeek: deepseek-v4.1-flash -> deepseek-v4.1
    m = re.match(r"^(deepseek-v?\d+(?:\.\d+)?)", s)
    if m:
        return m.group(1)
    # Qwen: qwen4-max / qwen4-35b-a3b / qwen3.8-flash -> qwen4 / qwen3.8
    m = re.match(r"^(qwen\d+(?:\.\d+)?)", s)
    if m:
        return m.group(1)
    # Kimi: kimi-k3.2-flash / kimi-k3.1-pro -> kimi-k3
    m = re.match(r"^(kimi-k\d+)", s)
    if m:
        return m.group(1)
    # GLM: glm-5.4 / glm-5.3-flash -> glm-5
    m = re.match(r"^(glm-\d+)", s)
    if m:
        return m.group(1)
    # MiniMax: minimax-m4 -> minimax-m4
    m = re.match(r"^(minimax-m\d+)", s)
    if m:
        return m.group(1)
    # Tencent hy4 / hy4-flash
    m = re.match(r"^(hy\d+(?:\.\d+)?|hunyuan-[a-z0-9.]+)", s)
    if m:
        return m.group(1)
    # Baidu ernie-5.5
    m = re.match(r"^(ernie-\d+(?:\.\d+)?)", s)
    if m:
        return m.group(1)
    # OpenAI gpt-oss-120b / gpt-oss-20b
    if s.startswith("gpt-oss-"):
        return "gpt-oss"
    # Meta llama-4-* / muse-glimmer-*
    if s.startswith("llama-4-"):
        return "llama-4"
    if s.startswith("muse-glimmer-1.5"):
        return "muse-glimmer-1.5"
    if s == "muse-glimmer-30b":
        return "muse-glimmer"
    # Generic: strip flash/mini/lite/air/nano/pro/max
    fam = re.sub(r"-(?:flash|mini|lite|nano|air|turbo|small|fast|pro|max|plus|ultra|preview|instruct)$", "", s)
    return fam or f"{vendor}-series"


def _pretty_display(raw_candidates: list[str], fallback_id: str) -> str:
    # 优先选带大写、无括号/冒号/日期的优雅名称
    cleaned = []
    for c in raw_candidates:
        if "/" in c:
            continue
        b = re.sub(r"\s*\([^)]*\)", "", c).strip()
        b = re.sub(r"[-_](?:max|xhigh|high|medium|low|unknown|thinking)$", "", b, flags=re.I).strip()
        if any(ch.isupper() for ch in b) and len(b) <= 42 and "gguf" not in b.lower():
            cleaned.append(b)
    if cleaned:
        # 优先选包含 "-max" / "max" / "pro" 更完整的名字，其次最常见且最短
        def rank_disp(x: str):
            has_tier = 0 if any(t in x.lower() for t in ("max", "pro", "flash", "mini", "lite", "nano", "ultra", "plus")) else 1
            return (has_tier, -cleaned.count(x), len(x))
        cleaned.sort(key=rank_disp)
        return cleaned[0]
    return fallback_id


def main(force: bool = False) -> None:
    reg = Registry(ROOT)
    or_data = openrouter.load_latest_raw(RAW_DIR) or {"records": []}
    ar_data = lmarena.load_latest_raw(RAW_DIR) or {"records": []}
    ep_data = epoch.load_latest_raw(RAW_DIR) or {"records": []}

    clusters: dict[str, dict[str, Any]] = {}

    def ensure_cluster(mk: str, raw_name: str, vendor: str | None, display_hint: str = "", open_w: bool = False) -> dict[str, Any]:
        c = clusters.get(mk)
        if c is None:
            base = strip_variant(raw_name)
            cid = _derive_id(base)
            c = {
                "id": cid,
                "mk": mk,
                "vendor": vendor or "unknown",
                "display_candidates": [],
                "aliases": set(),
                "open_weights": open_w,
                "priority": 0,
            }
            clusters[mk] = c
        if vendor and c["vendor"] == "unknown":
            c["vendor"] = vendor
        if open_w:
            c["open_weights"] = True
        if display_hint:
            c["display_candidates"].append(display_hint)
        c["aliases"].add(raw_name)
        return c

    # 1. OpenRouter（优先有 AA 指数或主流厂商）
    for r in or_data["records"]:
        if r["is_tilde"]:
            continue
        vid = reg.resolve_vendor(r["org_prefix"], r["raw_name"])
        has_aa = bool(r["aa_metrics"])
        if not has_aa and not vid:
            continue
        mk = match_key(r["raw_name"])
        if len(mk) < 3:
            continue
        short_disp = r["display_name"].split(":", 1)[-1].strip() if ":" in r["display_name"] else r["display_name"]
        c = ensure_cluster(mk, r["raw_name"], vid, short_disp, r["is_open_weight"])
        if has_aa:
            c["priority"] += 10
        elif vid:
            c["priority"] += 1

    # 2. LMArena（纳入所有前 100 名 + 全部国内厂商 + document/agent/vision/search 全部）
    for r in ar_data["records"]:
        vid = reg.resolve_vendor(r.get("org", ""), r["raw_name"])
        v_region = reg.vendors.get(vid, {}).get("region") if vid else None
        important = (
            (r.get("rank") or 999) <= 80
            or v_region == "CN"
            or r["metric"] in ("arena_document", "arena_agent", "arena_search", "arena_webdev")
        )
        if not important:
            continue
        mk = match_key(r["raw_name"])
        if len(mk) < 3:
            continue
        open_w = r.get("license", "").lower() not in ("", "proprietary", "unknown", "")
        c = ensure_cluster(mk, r["raw_name"], vid, r["raw_name"], open_w)
        c["priority"] += 5 if (r.get("rank") or 999) <= 50 else 2

    # 3. Epoch AI（纳入 ECI 前 80、各单项前 50 及全部国内厂商）
    for r in ep_data["records"]:
        vid = reg.resolve_vendor(r.get("org", ""), r["raw_name"])
        v_region = reg.vendors.get(vid, {}).get("region") if vid else None
        important = (r.get("rank") or 999) <= 60 or v_region == "CN"
        if not important:
            continue
        # 跳过纯 GGUF 量化条目名里的多余后缀（strip_variant 已处理大部分）
        raw_clean = re.sub(r"-GGUF.*$", "", r["raw_name"], flags=re.I)
        mk = match_key(raw_clean)
        if len(mk) < 3:
            continue
        open_w = r.get("accessibility", "").lower().startswith("open")
        c = ensure_cluster(mk, r["raw_name"], vid, raw_clean, open_w)
        c["priority"] += 4 if (r.get("rank") or 999) <= 40 else 1

    # 去重 canonical id（若有极少数不同 mk 冲突，追加后缀）
    used_ids: set[str] = set()
    models_out: list[dict[str, Any]] = []
    # 只保留至少被重点提及（priority >= 2）或属已知厂商的模型
    kept = [c for c in clusters.values() if c["priority"] >= 2 and c["vendor"] != "unknown"]
    kept.sort(key=lambda x: (-x["priority"], x["vendor"], x["id"]))

    for c in kept:
        cid = c["id"]
        if cid in used_ids:
            # 合并 aliases
            for existing in models_out:
                if existing["id"] == cid:
                    existing["aliases"] = sorted(set(existing["aliases"]) | c["aliases"])
                    if c["open_weights"]:
                        existing["open_weights"] = True
                    break
            continue
        used_ids.add(cid)
        disp = _pretty_display(c["display_candidates"], cid)
        fam = _derive_family(c["vendor"], cid)
        tiers = infer_tier(cid, disp, None, c["open_weights"])
        # 过滤掉纯 :batch/:tee 别名以保持整洁（build 时去变体也能匹配）
        clean_aliases = sorted(a for a in c["aliases"] if ":batch" not in a and ":tee" not in a)
        if not clean_aliases:
            clean_aliases = sorted(c["aliases"])[:3]
        models_out.append({
            "id": cid,
            "display": disp,
            "vendor": c["vendor"],
            "family": fam,
            "tier": tiers,
            "open_weights": c["open_weights"],
            "aliases": clean_aliases,
        })

    models_out.sort(key=lambda x: (x["vendor"], x["family"], x["id"]))
    out_path = ROOT / "registry" / "models.yaml"
    header = (
        "# 核心模型注册表（默认由 pipeline/seed_registry.py 增量追加；加 --force 才会整表重建）\n"
        "# 字段说明：id 规范名 | display 展示名 | vendor 厂商（见 vendors.yaml）| family 旗舰/Flash 配对家族\n"
        "#          tier: [flagship|flash, open?] | open_weights 是否开源权重 | aliases 各榜单原始名列表\n\n"
    )

    if out_path.exists() and not force:
        existing_data = yaml.safe_load(out_path.read_text(encoding="utf-8")) or {}
        existing_list = existing_data.get("models", []) or []
        by_id = {m["id"]: m for m in existing_list}
        known_aliases = {a.lower() for m in existing_list for a in (m.get("aliases") or [])}
        known_mks = {match_key(m["id"]) for m in existing_list}
        for m in existing_list:
            for a in m.get("aliases") or []:
                known_mks.add(match_key(str(a)))
        added_models = 0
        added_aliases = 0
        for nm in models_out:
            if nm["id"] in by_id:
                cur = by_id[nm["id"]]
                cur_aliases = list(cur.get("aliases") or [])
                cur_lower = {a.lower() for a in cur_aliases}
                for a in nm["aliases"]:
                    if a.lower() not in cur_lower:
                        cur_aliases.append(a)
                        cur_lower.add(a.lower())
                        added_aliases += 1
                cur["aliases"] = sorted(cur_aliases)
            else:
                # 仅在 match_key 未被人工归入其他 id 时追加
                n_mk = match_key(nm["id"])
                if n_mk not in known_mks and not any(a.lower() in known_aliases for a in nm["aliases"]):
                    existing_list.append(nm)
                    known_mks.add(n_mk)
                    added_models += 1
        existing_list.sort(key=lambda x: (x["vendor"], x["family"], x["id"]))
        out_path.write_text(header + yaml.safe_dump({"models": existing_list}, allow_unicode=True, sort_keys=False), encoding="utf-8")
        print(f"增量更新 {out_path}：保留原条目 {len(by_id)}，新增模型 {added_models}，新增别名 {added_aliases}（总计 {len(existing_list)}）")
        return

    out_path.write_text(header + yaml.safe_dump({"models": models_out}, allow_unicode=True, sort_keys=False), encoding="utf-8")
    print(f"已重建 {out_path}，共 {len(models_out)} 个规范模型")
    by_vendor: dict[str, int] = defaultdict(int)
    for m in models_out:
        by_vendor[m["vendor"]] += 1
    print("各厂商模型数:", dict(sorted(by_vendor.items(), key=lambda x: -x[1])[:25]))


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--force", action="store_true", help="整表重建 registry/models.yaml（会覆盖人工修改）")
    args = parser.parse_args()
    main(force=args.force)
