// 通用工具：转义、数值格式化、Arena 置信区间/统计打平判定、分数详情弹层

export function esc(val) {
  if (val === null || val === undefined) return '';
  return String(val)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** 宽松模型搜索：忽略大小写、空格、横杠与下划线（如 "GLM5.3flash" 可命中 "GLM 5.3 Flash"） */
export function matchesModelQuery(model, query) {
  const q = String(query || '').trim().toLowerCase();
  if (!q) return true;
  const hay = `${model.display || model.name || ''} ${model.vendor_name || model.vendor || ''} ${model.id || ''}`.toLowerCase();
  if (hay.includes(q)) return true;
  const compactQ = q.replace(/[\s\-_]+/g, '');
  if (!compactQ) return true;
  return hay.replace(/[\s\-_]+/g, '').includes(compactQ);
}

export function fmtDate(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso).slice(0, 10);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${y}-${m}-${day} ${hh}:${mm}`;
}

export function fmtPrice(val) {
  if (val === null || val === undefined || Number.isNaN(val)) return '—';
  if (val === 0) return '$0';
  if (val < 0.1) return `$${val.toFixed(3)}`;
  if (val < 10) return `$${val.toFixed(2)}`;
  return `$${val.toFixed(1)}`;
}

export function fmtCtx(val) {
  if (!val) return '—';
  if (val >= 1_000_000) return `${(val / 1_000_000).toFixed(val % 1_000_000 === 0 ? 0 : 1)}M`;
  if (val >= 1000) return `${Math.round(val / 1000)}k`;
  return String(val);
}

export function fmtMetricVal(entry) {
  if (!entry || entry.value === null || entry.value === undefined) return '—';
  if (entry.unit === '%') return `${Number(entry.value).toFixed(1)}%`;
  if (entry.unit === 'elo') return `${Number(entry.value).toFixed(1)}`;
  if (entry.unit === 'eci') return `${Number(entry.value).toFixed(1)}`;
  if (entry.unit === 'tok/s') return `${Math.round(Number(entry.value))} tok/s`;
  if (entry.unit === 's') return `${Number(entry.value).toFixed(2)}s`;
  return `${Number(entry.value).toFixed(entry.value % 1 === 0 ? 0 : 1)}`;
}

export function calcHalfCI(entry) {
  if (!entry || entry.ci_low == null || entry.ci_high == null) return null;
  return ((entry.ci_high - entry.ci_low) / 2);
}

/**
 * 判断两个 Arena Elo 指标是否“统计上打平”：分差 <= 20 且 95% 置信区间重叠
 */
export function isArenaTie(a, b) {
  if (!a || !b || a.unit !== 'elo' || b.unit !== 'elo') return false;
  if (Math.abs(a.value - b.value) > 20) return false;
  if (a.ci_low == null || a.ci_high == null || b.ci_low == null || b.ci_high == null) return false;
  return a.ci_low <= b.ci_high && b.ci_low <= a.ci_high;
}

export function renderTierBadges(model) {
  const parts = [];
  if (model.region === 'CN') parts.push('<span class="badge badge-cn">国内</span>');
  else parts.push('<span class="badge badge-global">国外</span>');
  if (model.is_flash) parts.push('<span class="badge badge-flash">Flash</span>');
  else parts.push('<span class="badge badge-flagship">旗舰</span>');
  if (model.open_weights) parts.push('<span class="badge badge-open">开源</span>');
  return parts.join(' ');
}

// 指标中英文单源读取 helpers
export function metricZh(metricMeta, key) {
  const m = metricMeta?.[key];
  return m?.zh || m?.label || key;
}

export function metricEn(metricMeta, key) {
  const m = metricMeta?.[key];
  return m?.en || '';
}

export function metricSrc(metricMeta, key) {
  const m = metricMeta?.[key];
  return m?.src || '';
}

export function metricDesc(metricMeta, key) {
  const m = metricMeta?.[key];
  return m?.desc_zh || '';
}

export function metricShortNote(metricMeta, key) {
  const m = metricMeta?.[key];
  return m?.short_note || m?.desc_zh || '';
}

export function metricScaleGuide(metricMeta, key) {
  const m = metricMeta?.[key];
  return m?.scale_guide || '';
}

export function metricDetail(metricMeta, key) {
  const m = metricMeta?.[key];
  return m?.detail_zh || m?.desc_zh || '';
}

export function metricSrcEn(metricMeta, key) {
  const src = metricSrc(metricMeta, key);
  const en = metricEn(metricMeta, key);
  if (src && en) return `${src} · ${en}`;
  return src || en || '';
}

export function formatUnitLabel(u) {
  if (u === 'elo') return 'Elo';
  if (u === 'eci') return 'ECI';
  return u || '—';
}

/**
 * 按统计量纲分治的客观差距计算（禁止对 Elo / ECI 无零点量纲做除法算百分比）。
 * 返回 { diff, headline, subline, shortSub, winPct, attainPct, unit }
 */
export function describeGap(cVal, gVal, unit, isTie = false, eciLag = null) {
  if (cVal == null || gVal == null) {
    return { diff: null, headline: '—', subline: '数据暂缺', shortSub: '—', winPct: null, attainPct: null, unit };
  }
  const diff = Number((cVal - gVal).toFixed(1));
  const absVal = Math.abs(diff).toFixed(1);

  if (unit === 'idx') {
    const attainPct = gVal > 0 ? Number(((cVal / gVal) * 100).toFixed(1)) : null;
    const relPct = gVal > 0 ? Number((((cVal - gVal) / gVal) * 100).toFixed(1)) : null;
    const headline = diff < 0 ? `国内落后 ${absVal} 分` : (diff > 0 ? `国内领先 +${absVal} 分` : '双方持平');
    const subline = attainPct != null
      ? `达国外榜首的 ${attainPct}%（相对幅度 ${relPct >= 0 ? '+' : ''}${relPct}%，满分 100）`
      : '0–100 综合指数';
    const shortSub = attainPct != null ? `达榜首 ${attainPct}%` : '—';
    return { diff, headline, subline, shortSub, winPct: null, attainPct, unit };
  }

  if (unit === '%') {
    const attainPct = gVal > 0 ? Number(((cVal / gVal) * 100).toFixed(1)) : null;
    const headline = diff < 0 ? `国内落后 ${absVal} pp` : (diff > 0 ? `国内领先 +${absVal} pp` : '双方持平');
    const subline = attainPct != null
      ? `差 ${diff >= 0 ? '+' : ''}${diff} 个百分点 · 达国外榜首的 ${attainPct}%`
      : `差 ${diff >= 0 ? '+' : ''}${diff} 个百分点`;
    const shortSub = attainPct != null ? `达榜首 ${attainPct}%` : '—';
    return { diff, headline, subline, shortSub, winPct: null, attainPct, unit };
  }

  if (unit === 'elo') {
    // LMArena Bradley-Terry 官方 400 分制对数胜率公式
    const winPct = Number(((1 / (1 + Math.pow(10, -(cVal - gVal) / 400))) * 100).toFixed(1));
    const oppPct = Number((100 - winPct).toFixed(1));
    if (isTie) {
      return {
        diff,
        headline: `统计上打平（差 ${diff >= 0 ? '+' : ''}${diff} Elo）`,
        subline: `盲测预期胜率约 ${winPct}% : ${oppPct}%（95% 置信区间重叠）`,
        shortSub: `盲测胜率 ${winPct}% : ${oppPct}%`,
        winPct,
        attainPct: null,
        unit,
      };
    }
    const headline = diff < 0 ? `国内落后 ${absVal} Elo` : (diff > 0 ? `国内领先 +${absVal} Elo` : '双方持平');
    const subline = `两两盲测预期胜率 ${winPct}% : ${oppPct}%（50% 为均势）`;
    const shortSub = `盲测胜率 ${winPct}% : ${oppPct}%`;
    return { diff, headline, subline, shortSub, winPct, attainPct: null, unit };
  }

  if (unit === 'eci') {
    const genGap = (Math.abs(diff) / 20).toFixed(1);
    const headline = diff < 0 ? `国内落后 ${absVal} 点` : (diff > 0 ? `国内领先 +${absVal} 点` : '双方持平');
    if (diff < 0 && eciLag?.first_surpassed_date) {
      const ym = String(eciLag.estimated_match_date || eciLag.first_surpassed_date).slice(0, 7);
      const lagTxt = eciLag.months_lag != null ? `约 ${eciLag.months_lag} 个月追赶差` : '';
      return {
        diff,
        headline,
        subline: `约 ${genGap} 个代际跨度 · 相当国外 ${ym} 前后水平${lagTxt ? `（${lagTxt}）` : ''}`,
        shortSub: `约 ${genGap} 代${lagTxt ? ` · ${lagTxt}` : ''}`,
        winPct: null,
        attainPct: null,
        unit,
      };
    }
    return {
      diff,
      headline,
      subline: `约 ${genGap} 个代际跨度（官方锚点 20 点 ≈ 1 代）`,
      shortSub: `约 ${genGap} 代跨度`,
      winPct: null,
      attainPct: null,
      unit,
    };
  }

  const headline = diff < 0 ? `国内落后 ${absVal}` : (diff > 0 ? `国内领先 +${absVal}` : '双方持平');
  return { diff, headline, subline: '', shortSub: '', winPct: null, attainPct: null, unit };
}

export function renderHelpBtn(key, label = '查看指标说明') {
  return `<button type="button" class="th-help" data-help-mkey="${esc(key)}" aria-label="${esc(label)}" title="${esc(label)}">?</button>`;
}

export function renderMetricTh(metricMeta, key, options = {}) {
  const zh = metricZh(metricMeta, key);
  const srcEn = metricSrcEn(metricMeta, key);
  const desc = metricShortNote(metricMeta, key);
  const sortable = Boolean(options.sortable);
  const isSorted = Boolean(options.sorted);
  const classes = [];
  if (options.numCol !== false) classes.push('num-col');
  if (sortable) classes.push('th-sortable');
  if (isSorted) classes.push('th-sorted');
  const clsAttr = classes.length ? ` class="${classes.join(' ')}"` : '';
  const sortAttr = sortable ? ` data-sort-col="${esc(key)}"` : '';
  const title = desc ? ` title="${esc(desc)}"` : '';
  const sortMark = isSorted ? '<span class="sort-mark" aria-hidden="true">▼</span>' : '';
  return `<th${clsAttr}${sortAttr}${title}><div class="th-zh">${esc(zh)}${sortMark}${renderHelpBtn(key)}</div>${srcEn ? `<div class="th-en">${esc(srcEn)}</div>` : ''}</th>`;
}

export function renderMetricInline(metricMeta, key) {
  const zh = metricZh(metricMeta, key);
  const srcEn = metricSrcEn(metricMeta, key);
  return `${esc(zh)}${srcEn ? ` <span class="m-en">${esc(srcEn)}</span>` : ''}`;
}

export function renderMetricCallout(metricMeta, key, prefixLabel = '当前指标解读') {
  const m = metricMeta?.[key];
  if (!m) return '';
  const zh = metricZh(metricMeta, key);
  const srcEn = metricSrcEn(metricMeta, key);
  const detail = metricDetail(metricMeta, key);
  const scale = metricScaleGuide(metricMeta, key);
  return `
    <div class="metric-callout" role="note">
      <div class="metric-callout-head">
        <span class="callout-tag">${esc(prefixLabel)}</span>
        <strong>${esc(zh)}</strong>
        ${srcEn ? `<span class="m-en">${esc(srcEn)}</span>` : ''}
        ${renderHelpBtn(key, '查看完整指标说明')}
      </div>
      <div class="metric-callout-body">
        ${detail ? `<span>${esc(detail)}</span>` : ''}
        ${scale ? `<span class="callout-scale"><b>读数标尺：</b>${esc(scale)}</span>` : ''}
      </div>
    </div>
  `;
}

export function renderScoreCell(model, metricKey, metricMeta, options = {}) {
  const entry = model.metrics?.[metricKey];
  if (!entry) {
    return `<td class="num-col"><span class="score-missing">—</span></td>`;
  }
  const zh = metricZh(metricMeta, metricKey);
  const srcEn = metricSrcEn(metricMeta, metricKey);
  const valStr = fmtMetricVal(entry);
  const halfCI = entry.unit === 'elo' ? calcHalfCI(entry) : null;
  const ciHtml = halfCI != null ? `<span class="score-ci">±${halfCI.toFixed(0)}</span>` : '';
  const tieHtml = options.tie ? `<div style="margin-top:2px"><span class="badge badge-tie">统计上打平</span></div>` : '';
  let barHtml = '';
  if (options.range && options.range[1] > options.range[0]) {
    const pct = Math.max(4, Math.min(100, ((entry.value - options.range[0]) / (options.range[1] - options.range[0])) * 100));
    barHtml = `<span class="mini-bar ${model.region === 'CN' ? 'cn' : ''}"><span style="width:${pct.toFixed(0)}%"></span></span>`;
  }
  const tipParts = [
    `${model.display} | ${zh}${srcEn ? ` (${srcEn})` : ''}`,
    `分数: ${valStr}${halfCI != null ? ` (±${halfCI.toFixed(1)})` : ''}`,
    `来源: ${entry.source_label || entry.source}`,
    `变体: ${entry.raw_name || '—'}`,
  ];
  if (entry.votes) tipParts.push(`投票数: ${entry.votes.toLocaleString()}`);
  const title = esc(tipParts.join(' | '));
  return `<td class="num-col score-cell" data-mid="${esc(model.id)}" data-mkey="${esc(metricKey)}" title="${title}"><span class="score-main">${esc(valStr)}</span>${ciHtml}${barHtml}${tieHtml}</td>`;
}

export function getMetricRange(models, metricKey) {
  const vals = models.map((m) => m.metrics?.[metricKey]?.value).filter((v) => typeof v === 'number');
  if (vals.length < 2) return null;
  return [Math.min(...vals), Math.max(...vals)];
}

export function bindScorePopover(rootEl, state) {
  const pop = document.getElementById('score-popover');
  if (!pop) return;

  const hide = () => pop.classList.add('hidden');

  const showPopoverAt = (anchorEl, html) => {
    pop.innerHTML = html;
    pop.querySelector('.pop-close')?.addEventListener('click', hide);
    pop.classList.remove('hidden');
    const rect = anchorEl.getBoundingClientRect();
    const popW = Math.min(350, window.innerWidth - 24);
    pop.style.width = `${popW}px`;
    const left = Math.min(window.innerWidth - popW - 12, Math.max(12, rect.left));
    const estH = pop.offsetHeight || 260;
    const top = rect.bottom + estH + 12 > window.innerHeight ? Math.max(12, rect.top - estH - 8) : rect.bottom + 6;
    pop.style.left = `${left}px`;
    pop.style.top = `${top}px`;
  };

  rootEl.addEventListener('click', (ev) => {
    // 1. 优先响应 ? 指标释义按钮
    const helpBtn = ev.target.closest('[data-help-mkey]');
    if (helpBtn) {
      ev.stopPropagation();
      const mkey = helpBtn.dataset.helpMkey;
      const meta = state.metricMeta[mkey];
      if (!meta) return;
      showPopoverAt(helpBtn, `
        <div class="pop-title">
          <span>${esc(metricZh(state.metricMeta, mkey))}</span>
          <button class="pop-close" type="button" aria-label="关闭">×</button>
        </div>
        <div class="pop-row"><span class="pop-k">原榜单英文名</span><span class="pop-v">${esc(metricSrcEn(state.metricMeta, mkey) || '—')}</span></div>
        <div class="pop-row"><span class="pop-k">来源 / 单位</span><span class="pop-v">${esc(meta.src || '—')} · ${esc(formatUnitLabel(meta.unit))}</span></div>
        <div class="pop-block">
          <div class="pop-block-label">具体测什么</div>
          <div>${esc(metricDetail(state.metricMeta, mkey) || '—')}</div>
        </div>
        ${metricScaleGuide(state.metricMeta, mkey) ? `
          <div class="pop-block">
            <div class="pop-block-label">怎么读数 / 量纲标尺</div>
            <div>${esc(metricScaleGuide(state.metricMeta, mkey))}</div>
          </div>
        ` : ''}
        <div class="pop-foot">
          <a href="${esc(meta.url || '#')}" target="_blank" rel="noopener noreferrer">前往原榜单页面</a>
        </div>
      `);
      return;
    }

    // 2. 分数单元格详情
    const cell = ev.target.closest('.score-cell');
    if (!cell) return;
    ev.stopPropagation();
    const mid = cell.dataset.mid;
    const mkey = cell.dataset.mkey;
    const model = state.modelById.get(mid);
    const entry = model?.metrics?.[mkey];
    if (!model || !entry) return;
    const halfCI = entry.unit === 'elo' ? calcHalfCI(entry) : null;
    const ciLine = entry.ci_low != null && entry.ci_high != null
      ? `${entry.ci_low.toFixed(1)} – ${entry.ci_high.toFixed(1)}${halfCI != null ? ` (±${halfCI.toFixed(1)})` : ''}`
      : '—';

    showPopoverAt(cell, `
      <div class="pop-title">
        <span>${esc(model.display)}</span>
        <button class="pop-close" type="button" aria-label="关闭">×</button>
      </div>
      <div class="pop-row"><span class="pop-k">指标</span><span class="pop-v">${esc(metricZh(state.metricMeta, mkey))}</span></div>
      <div class="pop-row"><span class="pop-k">原榜单指标名</span><span class="pop-v">${esc(metricSrcEn(state.metricMeta, mkey) || '—')}</span></div>
      <div class="pop-row"><span class="pop-k">得分</span><span class="pop-v"><strong>${esc(fmtMetricVal(entry))}</strong>${entry.rank ? ` (第 ${entry.rank} 名)` : ''}</span></div>
      <div class="pop-row"><span class="pop-k">95% 置信区间</span><span class="pop-v">${esc(ciLine)}</span></div>
      <div class="pop-row"><span class="pop-k">取分变体</span><span class="pop-v">${esc(entry.raw_name || '—')}</span></div>
      ${entry.votes ? `<div class="pop-row"><span class="pop-k">投票 / 样本</span><span class="pop-v">${Number(entry.votes).toLocaleString()}</span></div>` : ''}
      ${entry.agent ? `<div class="pop-row"><span class="pop-k">评测 Agent</span><span class="pop-v">${esc(entry.agent)}</span></div>` : ''}
      <div class="pop-row"><span class="pop-k">数据源</span><span class="pop-v">${esc(entry.source_label || entry.source)}</span></div>
      <div class="pop-row"><span class="pop-k">发布日期</span><span class="pop-v">${esc(entry.publish_date || '—')}</span></div>
      <div class="pop-row"><span class="pop-k">抓取时间</span><span class="pop-v">${esc(fmtDate(entry.fetched_at))}</span></div>
      ${metricDetail(state.metricMeta, mkey) ? `
        <div class="pop-block">
          <div class="pop-block-label">指标说明</div>
          <div>${esc(metricDetail(state.metricMeta, mkey))}</div>
        </div>
      ` : ''}
      ${metricScaleGuide(state.metricMeta, mkey) ? `
        <div class="pop-block">
          <div class="pop-block-label">读数标尺</div>
          <div>${esc(metricScaleGuide(state.metricMeta, mkey))}</div>
        </div>
      ` : ''}
      <div class="pop-foot">
        <a href="${esc(entry.source_url || '#')}" target="_blank" rel="noopener noreferrer">查看原榜单来源</a>
        ${entry.dataset_url ? ` / <a href="${esc(entry.dataset_url)}" target="_blank" rel="noopener noreferrer">公开数据集</a>` : ''}
      </div>
    `);
  });

  if (!window.__popoverBound) {
    window.__popoverBound = true;
    document.addEventListener('click', (ev) => {
      if (!ev.target.closest('#score-popover') && !ev.target.closest('.score-cell') && !ev.target.closest('[data-help-mkey]')) hide();
    });
    document.addEventListener('keydown', (ev) => {
      if (ev.key === 'Escape') hide();
    });
  }
}

export function getVendorBestList(models, primaryMetric = 'aa_intelligence') {
  const byVendor = new Map();
  const scoreTuple = (m) => {
    const p = m.metrics?.[primaryMetric]?.value ?? -1;
    const f1 = m.metrics?.aa_intelligence?.value ?? -1;
    const f2 = m.metrics?.arena_text?.value ?? -1;
    const f3 = m.metrics?.epoch_eci?.value ?? -1;
    return [p, f1, f2, f3];
  };
  const better = (a, b) => {
    const ta = scoreTuple(a);
    const tb = scoreTuple(b);
    for (let i = 0; i < ta.length; i++) {
      if (ta[i] !== tb[i]) return ta[i] > tb[i];
    }
    return false;
  };
  for (const m of models) {
    const cur = byVendor.get(m.vendor);
    if (!cur || better(m, cur)) {
      byVendor.set(m.vendor, m);
    }
  }
  return Array.from(byVendor.values()).sort((a, b) => {
    const ta = scoreTuple(a);
    const tb = scoreTuple(b);
    for (let i = 0; i < ta.length; i++) {
      if (ta[i] !== tb[i]) return tb[i] - ta[i];
    }
    return a.vendor.localeCompare(b.vendor);
  });
}

export function renderAttributionFooter(meta, noteText) {
  const lm = meta?.sources?.lmarena?.fetched_at ? fmtDate(meta.sources.lmarena.fetched_at) : '—';
  const or = meta?.sources?.openrouter?.fetched_at ? fmtDate(meta.sources.openrouter.fetched_at) : '—';
  const ep = meta?.sources?.epoch?.fetched_at ? fmtDate(meta.sources.epoch.fetched_at) : '—';
  return `
    <div class="table-foot">
      <span>${esc(noteText || '点击任意分数单元格可查看来源、取分变体名与置信区间。各榜单口径独立，不拼接跨榜总分。')}</span>
      <span>数据来源：
        <a href="https://artificialanalysis.ai/" target="_blank" rel="noopener noreferrer">Artificial Analysis</a>（经 <a href="https://openrouter.ai/models" target="_blank" rel="noopener noreferrer">OpenRouter</a> ${esc(or)}） /
        <a href="https://lmarena.ai/" target="_blank" rel="noopener noreferrer">LMArena</a> (${esc(lm)}) /
        <a href="https://epoch.ai/benchmarks/use-this-data" target="_blank" rel="noopener noreferrer">Epoch AI</a> (${esc(ep)})
      </span>
    </div>
  `;
}
