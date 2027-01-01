// 前端确定性 RAG：直接基于内存中的实时榜单快照构建系统提示词与预计算对比
// 杜绝大模型自行编造数字、心算除法或误解 Elo/ECI 无零点量纲。

import { describeGap, fmtCtx, fmtPrice, getVendorBestList, isArenaTie, metricSrcEn, metricZh } from './utils.js';

const CORE_KEYS = [
  'aa_intelligence',
  'aa_coding_agent',
  'aa_finance',
  'aa_legal',
  'arena_text_sc',
  'arena_chinese',
  'arena_webdev',
  'arena_vision_ocr',
  'epoch_eci',
  'simpleqa_verified',
];

export const VIEW_QUICK_PROMPTS = {
  '#/top': [
    '按财务会计（AA）和综合智能看，目前中外最强的 3 个模型分别是什么？',
    '为什么 GLM 5.4、Qwen4 Max 在 Arena 文本列显示缺失？同厂已测最高是谁？',
    '目前哪几家厂商的代表模型是 Flash/轻量档？性价比怎么样？',
    '如果我要给管理层选一个综合最强且能看中文的闭源主力，怎么推荐？',
  ],
  '#/compare': [
    '目前国产模型在财会、法律和中文盲测上离国外第一差多远？',
    '为什么不能直接用 LMArena 的两个 Elo 分数相除算差距百分比？',
    'Epoch ECI 说国内落后约 9 个月，这个时间差是怎么算出来的？',
    '在哪些指标上国内模型已经接近或追平国外第一？',
  ],
  '#/cn': [
    '国内模型里，综合智能、财会、中文提问和 OCR 分别谁最强？',
    'Kimi K3.2 Flash、MiniMax M4、GLM 5.4、Qwen4 Max 该怎么按场景选？',
    '哪些国内旗舰是开源权重、可以考虑私有化部署的？',
    '为什么豆包/文心/混元在部分榜单里分数不全或型号偏老？',
  ],
  '#/tiers': [
    'Qwen4 Max 和 Qwen4 35B A3B 差了 40 倍价格，实际能力差多少？',
    '国内混合单价 $0.6/M 以内，性价比最高的模型有哪些？',
    '同家族配对里，哪些 Flash / 轻量模型已经接近甚至反超旧旗舰？',
    '如果每天跑 50 万条票据摘要分类，该选哪款最划算？',
  ],
  '#/boards': [
    'LMArena 文本总榜和风格控制（Style Control）有什么区别？',
    'AA 综合智能指数和 Epoch ECI 各自测什么？该怎么搭配看？',
    'SimpleQA Verified 分数低，在财税问答场景里意味着什么风险？',
    '还有哪些知名榜单本站暂未自动接入？各自侧重什么？',
  ],
  '#/scenarios': [
    '50 万条发票摘要批量分类且客户数据不出境，怎么配模型最省钱？',
    '审阅 100 页并购合同里的税务条款，优先看哪些指标、选哪 3 个模型？',
    '写给 CFO 的税务备忘录，用国内模型和国外模型差距大吗？',
    '做 Excel 税务测算建模或 Python 脚本，哪个开源模型最好？',
  ],
};

function computeParetoFrontier(models, key) {
  const pts = models
    .filter((m) => m.price_blended && m.price_blended > 0 && m.metrics?.[key])
    .map((m) => ({ name: m.display, region: m.region, price: m.price_blended, score: m.metrics[key].value, flash: m.is_flash }))
    .sort((a, b) => (a.price - b.price) || (b.score - a.score));
  const out = [];
  let maxScore = -Infinity;
  for (const p of pts) {
    if (p.score > maxScore) {
      out.push(p);
      maxScore = p.score;
    }
  }
  return out;
}

function fmtModelCompact(m) {
  const vals = CORE_KEYS.map((k) => {
    const v = m.metrics?.[k]?.value;
    return v != null ? `${k.replace('arena_', 'ar_').replace('simpleqa_verified', 'sqa')}=${v}` : null;
  }).filter(Boolean).join(',');
  return `- ${m.display} | ${m.vendor_name} | ${m.region} | ${m.is_flash ? 'Flash/轻量' : '旗舰'}${m.open_weights ? '+开源' : ''} | $${m.price_blended ?? '—'}/M | ctx=${fmtCtx(m.context_length)} | ${vals}`;
}

export function buildBaseSnapshot(state) {
  const meta = state.meta || {};
  const lag = meta.eci_frontier_lag;
  const lines = [];

  lines.push(`# 数据快照元信息`);
  lines.push(`- 更新时间: ${meta.generated_at || '未知'}`);
  lines.push(`- 收录规模: ${meta.models_total ?? state.models.length} 个规范模型 / ${meta.vendors_total ?? '?'} 家厂商（国内 ${meta.cn_vendors_total ?? '?'} 家）`);
  if (lag) {
    lines.push(`- Epoch ECI 前沿时间差: 国内最高 ${lag.cn_model} (${lag.cn_eci}) vs 国外最高 ${lag.global_model} (${lag.global_eci}，${lag.ref_date})；线性插值约相当于国外 ${lag.estimated_match_date} 前后水平（前一节点 ${lag.matched_prev_model} ${lag.matched_prev_date}=${lag.matched_prev_eci}，后一节点 ${lag.first_surpassed_model} ${lag.first_surpassed_date}=${lag.first_surpassed_eci}），追赶差约 ${lag.months_lag} 个月。`);
  }

  // 1. 32 家厂商代表模型表
  const topVendors = getVendorBestList(state.models, 'aa_intelligence').slice(0, 32);
  lines.push(`\n# 32家厂商代表模型（按 AA 综合智能优先，字段简写：ar_=LMArena, sqa=SimpleQA Verified）`);
  for (const m of topVendors) lines.push(fmtModelCompact(m));

  // 2. 国内外榜首对比核心维度
  const cmpKeys = ['aa_intelligence', 'aa_coding_agent', 'aa_finance', 'aa_legal', 'arena_text_sc', 'arena_chinese', 'arena_webdev', 'arena_vision_ocr', 'arena_agent', 'epoch_eci', 'simpleqa_verified', 'frontiermath', 'hle'];
  lines.push(`\n# 国内外各维度榜首与预计算客观差距`);
  for (const k of cmpKeys) {
    const gl = state.models.filter((m) => m.region === 'Global' && m.metrics?.[k]).sort((a, b) => b.metrics[k].value - a.metrics[k].value)[0];
    const cn = state.models.filter((m) => m.region === 'CN' && m.metrics?.[k]).sort((a, b) => b.metrics[k].value - a.metrics[k].value)[0];
    if (!gl && !cn) continue;
    const unit = state.metricMeta[k]?.unit || '';
    const tie = gl && cn ? isArenaTie(gl.metrics[k], cn.metrics[k]) : false;
    const gap = describeGap(cn?.metrics?.[k]?.value, gl?.metrics?.[k]?.value, unit, tie, k === 'epoch_eci' ? lag : null);
    lines.push(`- ${metricZh(state.metricMeta, k)} (${metricSrcEn(state.metricMeta, k)}): 国外第一=${gl?.display || '—'}(${gl?.metrics?.[k]?.value ?? '—'}) | 国内第一=${cn?.display || '—'}(${cn?.metrics?.[k]?.value ?? '—'}) | ${gap.headline} | ${gap.shortSub}`);
  }

  // 3. 性价比前沿
  const globalFrontier = computeParetoFrontier(state.models, 'aa_intelligence');
  const cnFrontier = computeParetoFrontier(state.models.filter((m) => m.region === 'CN'), 'aa_intelligence');
  lines.push(`\n# AA 综合智能 性价比帕累托前沿`);
  lines.push(`- 全球前沿: ${globalFrontier.map((p) => `${p.name}($${p.price}/M,${p.score})`).join(' -> ')}`);
  lines.push(`- 国内前沿: ${cnFrontier.map((p) => `${p.name}($${p.price}/M,${p.score})`).join(' -> ')}`);

  // 4. 同家族旗舰 vs Flash/轻量配对
  const famMap = new Map();
  for (const m of state.models) {
    if (!m.price_blended || m.price_blended <= 0) continue;
    if (!m.metrics?.aa_intelligence && !m.metrics?.arena_text && !m.metrics?.arena_text_sc) continue;
    const fk = `${m.vendor}::${m.family}`;
    if (!famMap.has(fk)) famMap.set(fk, []);
    famMap.get(fk).push(m);
  }
  lines.push(`\n# 同家族旗舰 vs Flash/轻量配对（含价格倍数）`);
  for (const ms of famMap.values()) {
    const fls = ms.filter((x) => !x.is_flash).sort((a, b) => (b.metrics?.aa_intelligence?.value ?? -1) - (a.metrics?.aa_intelligence?.value ?? -1));
    const fss = ms.filter((x) => x.is_flash).sort((a, b) => (b.metrics?.aa_intelligence?.value ?? -1) - (a.metrics?.aa_intelligence?.value ?? -1));
    if (!fls.length || !fss.length) continue;
    const fl = fls[0];
    const fs = fss[0];
    const ratio = (fl.price_blended / fs.price_blended).toFixed(1);
    const aaD = (fl.metrics?.aa_intelligence && fs.metrics?.aa_intelligence) ? (fl.metrics.aa_intelligence.value - fs.metrics.aa_intelligence.value).toFixed(1) : '—';
    const scD = (fl.metrics?.arena_text_sc && fs.metrics?.arena_text_sc) ? (fl.metrics.arena_text_sc.value - fs.metrics.arena_text_sc.value).toFixed(1) : '—';
    lines.push(`- [${fl.vendor_name}/${fl.family}] ${fl.display}($${fl.price_blended}/M) vs ${fs.display}($${fs.price_blended}/M) | 价格倍数=${ratio}x | AA差=${aaD} | Arena风格控制差=${scD}`);
  }

  // 5. 8大财税与咨询场景推荐
  lines.push(`\n# 财税与咨询 8 大场景推荐`);
  for (const sc of (state.scenarios?.scenarios || [])) {
    const p = sc.picks || {};
    lines.push(`- ${sc.name}: 国外=${p.global ? `${p.global.display}(${p.global.score})` : '不推荐'} | 国内=${p.cn ? `${p.cn.display}(${p.cn.score})` : '—'} | 开源=${p.open ? `${p.open.display}(${p.open.score})` : '—'} | 提示: ${sc.tip || ''}`);
  }

  // 6. 常见缺测/参测背景
  lines.push(`\n# 已知上游参测差异（避免误判）`);
  lines.push(`- 部分刚发布的新模型未进所有榜单，不是抓取遗漏：GLM 5.4、Qwen4 Max、DeepSeek V4.1 Flash 1214 已进 AA、Epoch 及 LMArena WebDev/OCR/Agent，但尚未进 LMArena Text 文本对话盲测池（同厂在 Arena Text 最新已测分别为 GLM 5.3、Qwen3.8 Max、DeepSeek-V4-Pro）。`);
  lines.push(`- MiniMax M4 已进 AA 与 LMArena 全套文本/中文/视觉/WebDev 盲测，但尚未被 Epoch AI 评测（Epoch 仅到上一代 MiniMax M3）。`);
  lines.push(`- Kimi K3.2 Flash（2026-12-22 发布）刚进 Arena 文本总榜，但中文子切片票数未达发榜门槛；SuperCLUE 与司南 OpenCompass 暂无免鉴权 API，规划后续补充。`);

  return lines.join('\n');
}

function normStr(s) {
  return String(s || '').toLowerCase().replace(/[^a-z0-9\u4e00-\u9fa5]+/g, '');
}

export function buildQuerySpecificContext(query, historyText, state) {
  const hay = `${query || ''} ${historyText || ''}`.toLowerCase();
  const hayNorm = normStr(hay);
  if (!hayNorm) return '';

  // 在全部 382 个模型中按匹配权重打分，选最相关的最多 8 个
  const scored = [];
  for (const m of state.models) {
    let score = 0;
    const dispNorm = normStr(m.display);
    const idNorm = normStr(m.id);
    if (dispNorm.length >= 4 && hayNorm.includes(dispNorm)) score += 20 + dispNorm.length;
    else if (idNorm.length >= 4 && hayNorm.includes(idNorm)) score += 18 + idNorm.length;

    // 针对常见简称如 "35b" + "qwen4"、"m4"、"glm5.4"
    const tokens = m.id.toLowerCase().split(/[-_.]/).filter((t) => t.length >= 2);
    const hitCount = tokens.filter((t) => hay.includes(t)).length;
    if (hitCount >= 2 && hitCount === tokens.length) score += 14 + hitCount;
    else if (hitCount >= 2) score += hitCount * 3;

    // 仅提及厂商名时适度加权（仅取该厂主力）
    const vShort = m.vendor.toLowerCase();
    if (score === 0 && (hay.includes(vShort) || (m.region === 'CN' && hay.includes(m.vendor_name.slice(0, 2))))) {
      if (m.metrics?.aa_intelligence || m.metrics?.arena_text_sc) score += 2 + (m.metrics?.aa_intelligence?.value || 0) / 100;
    }

    if (score >= 3) scored.push({ m, score });
  }

  scored.sort((a, b) => b.score - a.score);
  const picked = scored.slice(0, 8).map((x) => x.m);
  if (!picked.length) return '';

  const lines = [`\n# 与本轮提问直接相关的模型完整档案（来自全部 382 个模型实时库）`];
  for (const m of picked) {
    lines.push(`## ${m.display} (${m.id}) | ${m.vendor_name} | ${m.region} | ${m.is_flash ? 'Flash/轻量' : '旗舰'}${m.open_weights ? '+开源' : ''} | 输入$${m.price_in ?? '—'}/M 输出$${m.price_out ?? '—'}/M 混合$${m.price_blended ?? '—'}/M | 上下文${fmtCtx(m.context_length)} | 发布${m.released || '—'}`);
    const mEntries = Object.entries(m.metrics || {}).map(([k, v]) => {
      const ci = (v.ci_low != null && v.ci_high != null) ? `[${v.ci_low}–${v.ci_high}]` : '';
      return `  - ${metricZh(state.metricMeta, k)} (${metricSrcEn(state.metricMeta, k)}): ${v.value}${v.unit === '%' ? '%' : ''}${ci} | 变体=${v.raw_name || '—'}`;
    });
    lines.push(...mEntries);
  }

  // 如果用户问题明确提到 >=2 个模型，直接预计算前 2 个最高匹配模型的两两差距与价格倍数
  const exactHits = scored.filter((x) => x.score >= 10).map((x) => x.m);
  if (exactHits.length >= 2) {
    const a = exactHits[0];
    const b = exactHits[1];
    lines.push(`\n# 预计算两两对比（禁止自行重算）：${a.display} vs ${b.display}`);
    if (a.price_blended > 0 && b.price_blended > 0) {
      const hi = a.price_blended >= b.price_blended ? a : b;
      const lo = hi === a ? b : a;
      lines.push(`- 价格倍数: ${hi.display} ($${hi.price_blended}/M) 是 ${lo.display} ($${lo.price_blended}/M) 的 ${(hi.price_blended / lo.price_blended).toFixed(1)} 倍。`);
    }
    const commonKeys = Object.keys(a.metrics || {}).filter((k) => b.metrics?.[k]);
    for (const k of commonKeys) {
      const unit = state.metricMeta[k]?.unit || '';
      const av = a.metrics[k].value;
      const bv = b.metrics[k].value;
      const diff = Number((av - bv).toFixed(1));
      if (unit === 'elo') {
        const winPct = Number(((1 / (1 + Math.pow(10, -(av - bv) / 400))) * 100).toFixed(1));
        const tie = isArenaTie(a.metrics[k], b.metrics[k]) ? '（统计上打平：区间重叠）' : '';
        lines.push(`- ${metricZh(state.metricMeta, k)} (${metricSrcEn(state.metricMeta, k)}): ${a.display}=${av} vs ${b.display}=${bv} | 差=${diff > 0 ? '+' : ''}${diff} Elo | ${a.display} 对 ${b.display} 盲测预期胜率=${winPct}%:${(100 - winPct).toFixed(1)}%${tie}`);
      } else if (unit === 'eci') {
        lines.push(`- ${metricZh(state.metricMeta, k)} (${metricSrcEn(state.metricMeta, k)}): ${a.display}=${av} vs ${b.display}=${bv} | 差=${diff > 0 ? '+' : ''}${diff} 点（约 ${(Math.abs(diff) / 20).toFixed(1)} 代跨度）`);
      } else {
        const ratio = bv > 0 ? `${((av / bv) * 100).toFixed(1)}%` : '—';
        lines.push(`- ${metricZh(state.metricMeta, k)} (${metricSrcEn(state.metricMeta, k)}): ${a.display}=${av}${unit === '%' ? '%' : ''} vs ${b.display}=${bv}${unit === '%' ? '%' : ''} | 差=${diff > 0 ? '+' : ''}${diff}${unit === '%' ? 'pp' : '分'} | ${a.display} 相当于 ${b.display} 的 ${ratio}`);
      }
    }
  }

  return lines.join('\n');
}

export function buildSystemPrompt(state, currentHash, userQuery, historyText) {
  const base = buildBaseSnapshot(state);
  const queryCtx = buildQuerySpecificContext(userQuery, historyText, state);
  return [
    '你是「大模型榜单观测台」的内置选型专家助手。用户当前正在浏览视图：' + (currentHash || '#/top') + '。',
    '',
    '必须严格遵守的规则：',
    '1. 一切分数、价格、排名、时间差必须严格引用下方实时数据快照与预计算对比；未收录项如实说“该榜单暂未收录该型号”，必要时可补充同厂已测型号，严禁编造或用训练记忆覆盖快照。',
    '2. 提到具体指标时尽量带上中文名和来源英文名（例如：财务会计 AA · Finance & Accounting Index）。',
    '3. 量纲纪律：绝对禁止把两个 Elo 分数或两个 ECI 分数直接相除算百分比！LMArena Elo 差距必须用 Bradley-Terry 盲测预期胜率（50% 均势，参考预计算结果）；Epoch ECI 差距用“20 点 ≈ 1 代前沿跃迁”和追赶月数解释。',
    '4. 涉及财税/法律/客户敏感数据时，主动提示合规边界（数据不出境 / 开源私有化 / RAG 叠加现行法规 / 专业复核），不要冒充机构政策。',
    '5. 回答用精炼中文，结论先行，善用短列表或紧凑表格；如果用户问某场景怎么选，给出具体推荐与对应数据依据、单价对比。',
    '',
    base,
    queryCtx,
  ].join('\n');
}
