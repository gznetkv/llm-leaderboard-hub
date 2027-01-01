"""模型注册表与别名归一化器。

核心职责：
1. 读取 registry/vendors.yaml 与 registry/models.yaml
2. 为任意来源（OpenRouter / LMArena / Epoch / AA）的原始模型名匹配规范模型 ID
3. 推断厂商、国别（CN / Global）、档位（flagship / flash / open）、家族 family
4. 记录未匹配模型至 data/unmapped.json，方便维护者增量补齐
"""
from __future__ import annotations

import re
from pathlib import Path
from typing import Any

import yaml

# 档位自动推断关键词（yaml 显式指定优先）
FLASH_KEYWORDS = (
    "flash", "mini", "lite", "haiku", "nano", "air", "turbo", "small", "fast",
    "micro", "spark", "tiny", "slim", "eco", "speed", "schnell",
    "ministral", "instant", "lightning", "scout",
)

# 明确的旗舰级词元：含这些词时即使带小参数标识也不误降为 flash
_FLAGSHIP_GUARD_RE = re.compile(r"(?<![a-z0-9])(?:max|pro|ultra|opus|large|heavy)(?![a-z0-9])")
_PARAM_TOTAL_RE = re.compile(r"(?<![a-z0-9.])(\d+(?:\.\d+)?)b(?![a-z0-9])")
_PARAM_ACTIVE_RE = re.compile(r"(?<![a-z0-9])a(\d+(?:\.\d+)?)b(?![a-z0-9])")

# 剥离推理档位/后缀的正则（仅剥离括号/下划线/冒号处的推理档位，绝不误删模型名里的 -max / -pro 等产品档位！）
_STRIP_SUFFIX_RE = re.compile(
    r"""(?ix)
    (?:\s*\([^)]*(?:max|xhigh|high|medium|low|minimal|thinking|search|non-thinking|reasoning|effort|preview|beta|exp|experimental|free|latest|extended|batch|tee|online|exacto)[^)]*\))
    |(?::(?:batch|tee|free|beta|extended|online|exacto|thinking))
    |(?:_(?:max|xhigh|high|medium|low|minimal|thinking|non-thinking|reasoning|unknown|none|search|gguf|fp8|fp4|bf16|int4|int8))
    |(?:[-_](?:thinking|non-thinking|preview|beta|exp|experimental|instruct|latest|gguf|fp8|fp4|bf16))
    |(?:[-_]together|[-_]modal)
    """
)

# 剥离 20261214 / 2026-12-14 / 1214 之类发布日期戳：把完整 2026MMDD 统一缩为 MMDD 便于跨源对齐，仅对纯日期后缀生效
_FULL_DATE_RE = re.compile(r"[-_]20(\d{2})[-_]?(\d{2})[-_]?(\d{2})(?=$|[\s_(])")


def strip_variant(raw_name: str) -> str:
    """去掉 OpenRouter 前缀/冒号后缀、LMArena 括号档位、Epoch 下划线后缀；保留 -max/-pro 等产品层级和 MMDD 版本号。"""
    s = raw_name.strip()
    if "/" in s and not s.startswith("http"):
        s = s.split("/", 1)[1]
    # 去掉括号内纯日期 (0902) / (1203) / (High, 20260813) -> 转成尾缀以便对齐
    m_d = re.search(r"\((?:[^)]*,\s*)?(?:20\d{2})?(\d{4})\)", s)
    paren_mmdd = m_d.group(1) if m_d else None
    prev = None
    while prev != s:
        prev = s
        s = _STRIP_SUFFIX_RE.sub("", s).strip(" -_")
    # 如果原本有 (High, 20260813) 之类日期戳而主名没有，补回 -0813 以便对齐 OpenRouter 的 -0813
    if paren_mmdd and paren_mmdd not in s:
        s = f"{s}-{paren_mmdd}"
    # 把 -20261214 归一化为 -1214 以便匹配 deepseek-v4.1-flash-1214
    s = _FULL_DATE_RE.sub(r"-\2\3", s)
    s = re.sub(r"\s+", "-", s)
    s = re.sub(r"-{2,}", "-", s).strip("-_")
    return s


def match_key(name: str) -> str:
    """生成高宽容度匹配键：忽略大小写、点/连字符/下划线/空格。"""
    base = strip_variant(name).lower()
    return re.sub(r"[^a-z0-9]+", "", base)


def infer_tier(model_id: str, display_name: str = "", explicit_tier: list[str] | str | None = None, open_weights: bool = False) -> list[str]:
    if explicit_tier:
        tiers = [explicit_tier] if isinstance(explicit_tier, str) else list(explicit_tier)
    else:
        hay = f"{model_id} {display_name}".lower()
        is_flash = any(re.search(rf"(?<![a-z0-9]){kw}(?![a-z0-9])", hay) for kw in FLASH_KEYWORDS)
        if not is_flash and not _FLAGSHIP_GUARD_RE.search(hay):
            totals = [float(x) for x in _PARAM_TOTAL_RE.findall(hay)]
            actives = [float(x) for x in _PARAM_ACTIVE_RE.findall(hay)]
            if (totals and min(totals) <= 40) or (actives and min(actives) <= 10):
                is_flash = True
        tiers = ["flash"] if is_flash else ["flagship"]
    if open_weights and "open" not in tiers:
        tiers.append("open")
    return tiers


class Registry:
    def __init__(self, root: Path):
        vendors_data = yaml.safe_load((root / "registry" / "vendors.yaml").read_text(encoding="utf-8")) or {}
        self.vendors: dict[str, dict[str, Any]] = vendors_data.get("vendors", {})

        models_path = root / "registry" / "models.yaml"
        models_data = yaml.safe_load(models_path.read_text(encoding="utf-8")) if models_path.exists() else {}
        self.model_defs: dict[str, dict[str, Any]] = {}
        self.alias_map: dict[str, str] = {}
        self.stripped_map: dict[str, str] = {}

        for m in (models_data or {}).get("models", []):
            mid = m["id"]
            self.model_defs[mid] = m
            self.alias_map[match_key(mid)] = mid
            if m.get("display"):
                self.alias_map[match_key(m["display"])] = mid
            for alias in m.get("aliases", []) or []:
                # 同时注册精确（仅去大小写/首尾空格）与去变体 key
                self.alias_map[re.sub(r"[^a-z0-9]+", "", str(alias).lower())] = mid
                self.stripped_map[match_key(str(alias))] = mid

        # 构建厂商反查表
        self.or_vendor_map: dict[str, str] = {}
        self.org_vendor_map: dict[str, str] = {}
        for vid, v in self.vendors.items():
            self.org_vendor_map[re.sub(r"[^a-z0-9]+", "", vid.lower())] = vid
            for p in v.get("openrouter_prefixes", []) or []:
                self.or_vendor_map[p.lower().lstrip("~")] = vid
            for o in (v.get("arena_orgs", []) or []) + (v.get("epoch_orgs", []) or []):
                self.org_vendor_map[re.sub(r"[^a-z0-9]+", "", str(o).lower())] = vid

    def resolve_vendor(self, org_hint: str = "", raw_name: str = "") -> str | None:
        if "/" in raw_name:
            prefix = raw_name.split("/", 1)[0].lower().lstrip("~")
            if prefix in self.or_vendor_map:
                return self.or_vendor_map[prefix]
        if org_hint:
            k = re.sub(r"[^a-z0-9]+", "", org_hint.lower())
            if k in self.org_vendor_map:
                return self.org_vendor_map[k]
            # 模糊前缀兜底（如 "Z.ai (Zhipu AI)"、"Mistral AI,Nvidia"）
            first = org_hint.split(",")[0].split("(")[0].strip()
            fk = re.sub(r"[^a-z0-9]+", "", first.lower())
            if fk in self.org_vendor_map:
                return self.org_vendor_map[fk]
            for key, vid in self.org_vendor_map.items():
                if key and len(key) >= 4 and (key in k):
                    return vid
        return None

    def resolve_model(self, raw_name: str, org_hint: str = "") -> tuple[str | None, str]:
        """返回 (canonical_id, match_method)。匹配不到时返回 (None, 'unmapped')。"""
        # 1. 精确归一化（保留档位后缀以区分显式 alias）
        raw_no_prefix = raw_name.split("/", 1)[1] if "/" in raw_name else raw_name
        exact_k = re.sub(r"[^a-z0-9]+", "", raw_no_prefix.lower())
        if exact_k in self.alias_map:
            return self.alias_map[exact_k], "alias_exact"
        # 2. 去变体后的 match_key
        mk = match_key(raw_name)
        if mk in self.alias_map:
            return self.alias_map[mk], "alias_variant"
        if mk in self.stripped_map:
            return self.stripped_map[mk], "alias_stripped"
        # 3. 检查是否和完整带前缀 raw_name 一致
        full_k = re.sub(r"[^a-z0-9]+", "", raw_name.lower())
        if full_k in self.alias_map:
            return self.alias_map[full_k], "alias_full"
        return None, "unmapped"
