import {
  esc, fmtCtx, fmtMetricVal, fmtPrice, getMetricRange, getVendorBestList,
  isArenaTie, matchesModelQuery, metricDetail, metricScaleGuide, metricSrcEn, metricZh,
  renderAttributionFooter, renderHelpBtn, renderMetricTh, renderScoreCell, renderTierBadges,
} from '../utils.js';

const DUEL_METRICS = [
  { key: 'aa_intelligence', label: '综合智能' },
  { key: 'arena_chinese', label: '中文盲测' },
  { key: 'aa_finance', label: '财务会计' },
  { key: 'aa_coding_agent', label: '编码智能体' },
  { key: 'simpleqa_verified', label: '抗幻觉事实' },
  { key: 'aa_speed_tps', label: '输出速度' },
];

const COLUMN_PRESETS = [
  {
    id: 'core',
    label: '核心总览',
    keys: ['aa_intelligence', 'aa_finance', 'arena_text_sc', 'arena_chinese', 'epoch_eci', 'simpleqa_verified'],
  },
  {
    id: 'biz',
    label: '财税·法商',
    keys: ['aa_finance', 'aa_legal', 'aa_strategy', 'aa_economics', 'arena_business_finance', 'arena_legal_gov', 'arena_document'],
  },
  {
    id: 'code',
    label: '编程·Agent',
    keys: ['aa_coding_agent', 'aa_engineering', 'arena_webdev', 'arena_coding', 'arena_agent', 'terminal_bench'],
  },
  {
    id: 'reason',
    label: '硬核推理',
    keys: ['aa_intelligence', 'epoch_eci', 'gpqa_diamond', 'frontiermath', 'hle', 'simpleqa_verified'],
  },
  {
    id: 'mm',
    label: '多模态·搜索',
    keys: ['arena_vision', 'arena_vision_ocr', 'arena_vision_diagram', 'arena_document', 'arena_search', 'aa_multilingual'],
  },
  {
    id: 'speed',
    label: '速度·延迟',
    keys: ['aa_intelligence', 'aa_speed_tps', 'aa_ttft_s', 'aa_openness', 'aa_healthcare', 'aa_cyber'],
  },
];

let duelKey = 'aa_intelligence';
let presetId = 'core';
let sortKey = 'aa_intelligence';
let regionFilter = 'all';
let searchText = '';

function topNByMetric(models, region, key, n = 5) {
  const bestPerVendor = getVendorBestList(models.filter((m) => m.region === region), key);
  return bestPerVendor.filter((m) => m.metrics?.[key]).slice(0, n);
}

function buildHeroCards(state) {
  const all = state.models || [];
  const glList = topNByMetric(all, 'Global', 'aa_intelligence', 2);
  const cnList = topNByMetric(all, 'CN', 'aa_intelligence', 2);
  const cnCnBest = topNByMetric(all, 'CN', 'arena_chinese', 1)[0];
  const glTop = glList[0];
  const glRunner = glList[1];
  const cnTop = cnList[0];

  const glScore = glTop?.metrics?.aa_intelligence?.value;
  const cnScore = cnTop?.metrics?.aa_intelligence?.value;
  const attainPct = (glScore && cnScore) ? Math.round((cnScore / glScore) * 100) : null;
  const lagMonths = state.meta?.eci_frontier_lag?.months_lag;

  // 性价比之王（Flash）：筛选带混合价与 AA 综合分、价格 <= $0.5/M 的轻量模型，按 AA 综合分最高取
  const flashBest = all
    .filter((m) => m.is_flash && m.price_blended > 0 && m.price_blended <= 0.5 && m.metrics?.aa_intelligence)
    .sort((a, b) => (b.metrics.aa_intelligence.value - a.metrics.aa_intelligence.value) || (a.price_blended - b.price_blended))[0];
  const priceMult = (glTop?.price_blended && flashBest?.price_blended)
    ? Math.round(glTop.price_blended / flashBest.price_blended)
    : null;

  return `
    <section class="hero-kpi-grid" aria-label="今日战局焦点">
      <div class="hero-card hero-global">
        <div class="hero-kicker">全球综合第 1 · AA 指数</div>
        <div class="hero-main-row">
          <div class="hero-model">${esc(glTop?.display || '—')}</div>
          <div class="hero-big-num num">${glScore ?? '—'}</div>
        </div>
        <div class="hero-sub">
          ${esc(glTop?.vendor_name || '')}
          ${glTop?.metrics?.epoch_eci ? ` · ECI ${glTop.metrics.epoch_eci.value.toFixed(1)}` : ''}
          ${glRunner ? ` · 领先第 2 名 ${esc(glRunner.display)} ${(glScore - glRunner.metrics.aa_intelligence.value).toFixed(0)} 分` : ''}
        </div>
      </div>

      <div class="hero-card hero-cn">
        <div class="hero-kicker">国内综合领跑 · AA 指数</div>
        <div class="hero-main-row">
          <div class="hero-model">${esc(cnTop?.display || '—')}</div>
          <div class="hero-big-num num">${cnScore ?? '—'}</div>
        </div>
        <div class="hero-sub">
          ${esc(cnTop?.vendor_name || '')}
          ${cnCnBest ? ` · 中文盲测第 1：${esc(cnCnBest.display)} (${cnCnBest.metrics.arena_chinese.value.toFixed(0)})` : ''}
        </div>
      </div>

      <a class="hero-card hero-gap" href="#/compare">
        <div class="hero-kicker">国内外前沿代差 · 客观口径</div>
        <div class="hero-main-row">
          <div class="hero-model">综合达成率</div>
          <div class="hero-big-num num">${attainPct != null ? `${attainPct}%` : '—'}</div>
        </div>
        <div class="hero-sub">
          AA 客观分 ${cnScore ?? '—'} vs ${glScore ?? '—'}
          ${lagMonths != null ? ` · 追赶约 <b>${lagMonths} 个月</b>` : ''}
        </div>
      </a>

      <a class="hero-card hero-flash" href="#/tiers">
        <div class="hero-kicker">高性价比 Flash 代表</div>
        <div class="hero-main-row">
          <div class="hero-model">${esc(flashBest?.display || '—')}</div>
          <div class="hero-big-num num">${flashBest?.metrics?.aa_intelligence?.value ?? '—'}</div>
        </div>
        <div class="hero-sub">
          混合价 <b>${esc(fmtPrice(flashBest?.price_blended))}/M</b>
          ${priceMult ? ` · 比全球第 1 便宜约 <b>${priceMult}×</b>` : ''}
        </div>
      </a>
    </section>
  `;
}

function renderDuelColumn(title, cls, items, key, minVal, maxVal, metricMeta) {
  const span = Math.max(1e-6, maxVal - minVal);
  const rowsHtml = items.length
    ? items.map((m, idx) => {
      const ent = m.metrics[key];
      const pct = Math.max(14, Math.min(100, ((ent.value - minVal) / span) * 100));
      return `
        <div class="duel-row">
          <span class="duel-rank r-${idx + 1} num">${idx + 1}</span>
          <div class="duel-info">
            <div class="duel-name-line">
              <span class="duel-name">${esc(m.display)}</span>
              <span class="duel-vendor">${esc(m.vendor_name)}</span>
              ${m.is_flash ? '<span class="badge badge-flash">Flash</span>' : ''}
              ${m.open_weights ? '<span class="badge badge-open">开源</span>' : ''}
            </div>
            <div class="duel-bar-track">
              <span class="duel-bar-fill ${cls}" style="width:${pct.toFixed(1)}%"></span>
            </div>
          </div>
          <div class="duel-right score-cell" data-mid="${esc(m.id)}" data-mkey="${esc(key)}" title="点击查看得分来源与变体">
            <div class="duel-score num">${esc(fmtMetricVal(ent))}</div>
            <div class="duel-price num">${m.price_blended ? `${esc(fmtPrice(m.price_blended))}/M` : '—'}</div>
          </div>
        </div>
      `;
    }).join('')
    : '<div style="padding:18px;color:var(--muted);font-size:13px">当前维度暂无已收录模型。</div>';

  return `
    <div class="duel-panel ${cls}">
      <div class="duel-panel-head">
        <h3>${esc(title)}</h3>
        <span class="duel-panel-meta">${esc(metricZh(metricMeta, key))} · ${esc(metricSrcEn(metricMeta, key))}</span>
      </div>
      <div class="duel-list">${rowsHtml}</div>
    </div>
  `;
}

export function renderTopView(root, state) {
  const render = () => {
    const preset = COLUMN_PRESETS.find((p) => p.id === presetId) || COLUMN_PRESETS[0];
    const colKeys = preset.keys;

    // 擂台数据：左右共用同一比例尺，差距一目了然
    const glTop5 = topNByMetric(state.models, 'Global', duelKey, 5);
    const cnTop5 = topNByMetric(state.models, 'CN', duelKey, 5);
    const duelVals = [...glTop5, ...cnTop5].map((m) => m.metrics[duelKey].value);
    const unit = state.metricMeta?.[duelKey]?.unit || '';
    const duelMax = duelVals.length ? Math.max(...duelVals) : 100;
    const duelMin = (unit === 'elo' || unit === 'eci')
      ? Math.max(0, (duelVals.length ? Math.min(...duelVals) : 0) - 40)
      : 0;

    // 完整明细表
    let rows = getVendorBestList(state.models, sortKey);
    if (regionFilter === 'CN') rows = rows.filter((m) => m.region === 'CN');
    if (regionFilter === 'Global') rows = rows.filter((m) => m.region === 'Global');
    if (searchText.trim()) {
      rows = rows.filter((m) => matchesModelQuery(m, searchText));
    }

    const ranges = {};
    for (const k of colKeys) ranges[k] = getMetricRange(rows, k);

    const tbody = rows.map((m, i) => {
      const prev = i > 0 ? rows[i - 1] : null;
      const checkTie = sortKey.startsWith('arena_') && prev && isArenaTie(m.metrics?.[sortKey], prev.metrics?.[sortKey]);
      const cells = colKeys.map((k) => renderScoreCell(m, k, state.metricMeta, {
        range: ranges[k],
        tie: k === sortKey && checkTie,
      })).join('');

      return `
        <tr>
          <td class="num" style="color:var(--muted);width:36px">${i + 1}</td>
          <td class="model-cell">
            <div class="model-name">
              <span>${esc(m.display)}</span>
              ${m.is_flash ? '<span class="badge badge-flash">Flash 当家</span>' : ''}
            </div>
            <div class="model-sub">
              <span>${esc(m.vendor_name)}</span>
              ${renderTierBadges(m)}
            </div>
          </td>
          ${cells}
          <td class="num-col num">${esc(fmtPrice(m.price_blended))}</td>
          <td class="num-col num">${esc(fmtCtx(m.context_length))}</td>
        </tr>
      `;
    }).join('');

    const sortZh = metricZh(state.metricMeta, sortKey);
    const sortSrcEn = metricSrcEn(state.metricMeta, sortKey);
    const sortDetail = metricDetail(state.metricMeta, sortKey);
    const sortScale = metricScaleGuide(state.metricMeta, sortKey);

    root.innerHTML = `
      ${buildHeroCards(state)}

      <section class="duel-section" aria-label="全球与国内第一梯队直球对决">
        <div class="section-bar">
          <div class="section-bar-title">
            <h2>全球 vs 国内 · 第一梯队 Top 5</h2>
            <span class="section-sub">每家厂商取该维度最强代表，左右共用同一进度标尺</span>
          </div>
          <div class="seg-group" aria-label="擂台对比维度">
            ${DUEL_METRICS.map((d) => `
              <button type="button" class="seg-btn ${duelKey === d.key ? 'active' : ''}" data-duel="${d.key}">${esc(d.label)}</button>
            `).join('')}
          </div>
        </div>
        <div class="duel-grid">
          ${renderDuelColumn('全球第一梯队 Top 5', 'global', glTop5, duelKey, duelMin, duelMax, state.metricMeta)}
          ${renderDuelColumn('国内第一梯队 Top 5', 'cn', cnTop5, duelKey, duelMin, duelMax, state.metricMeta)}
        </div>
      </section>

      <section aria-label="完整厂商横评明细">
        <div class="section-bar" style="margin-top:6px">
          <div class="section-bar-title">
            <h2>全部厂商代表明细 (${rows.length})</h2>
            <span class="section-sub">点击任意表头按该列排序 · 点 ? 看口径 · 点分数查变体</span>
          </div>
          <div class="controls">
            <div class="seg-group" aria-label="榜单维度组">
              ${COLUMN_PRESETS.map((p) => `
                <button type="button" class="seg-btn ${presetId === p.id ? 'active' : ''}" data-preset="${p.id}">${esc(p.label)}</button>
              `).join('')}
            </div>
            <div class="seg-group" aria-label="地区筛选">
              <button type="button" class="seg-btn ${regionFilter === 'all' ? 'active' : ''}" data-reg="all">全部</button>
              <button type="button" class="seg-btn ${regionFilter === 'Global' ? 'active' : ''}" data-reg="Global">国外</button>
              <button type="button" class="seg-btn ${regionFilter === 'CN' ? 'active' : ''}" data-reg="CN">国内</button>
            </div>
            <input class="search-input" type="search" placeholder="筛选厂商或模型" value="${esc(searchText)}" data-role="search" />
          </div>
        </div>

        <details class="collapse-note">
          <summary>当前按「${esc(sortZh)}（${esc(sortSrcEn)}）」排序 · 展开查看指标口径与读数标尺 ▾</summary>
          <div class="collapse-note-body">
            <div>${esc(sortDetail)}</div>
            ${sortScale ? `<div style="margin-top:4px;color:var(--muted)"><b>读数标尺：</b>${esc(sortScale)}</div>` : ''}
          </div>
        </details>

        <div class="panel">
          <div class="table-wrap">
            <table class="data-table">
              <thead>
                <tr>
                  <th>#</th>
                  <th><div class="th-zh">代表模型 / 厂商</div></th>
                  ${colKeys.map((k) => renderMetricTh(state.metricMeta, k, { sortable: true, sorted: sortKey === k })).join('')}
                  ${renderMetricTh(state.metricMeta, 'price_blended')}
                  ${renderMetricTh(state.metricMeta, 'context_length')}
                </tr>
              </thead>
              <tbody>${tbody || '<tr><td colspan="12" style="padding:20px;color:var(--muted)">没有匹配的厂商或模型。</td></tr>'}</tbody>
            </table>
          </div>
          ${renderAttributionFooter(state.meta)}
        </div>
      </section>
    `;

    root.querySelectorAll('[data-duel]').forEach((btn) => {
      btn.addEventListener('click', () => { duelKey = btn.dataset.duel; render(); });
    });
    root.querySelectorAll('[data-preset]').forEach((btn) => {
      btn.addEventListener('click', () => { presetId = btn.dataset.preset; render(); });
    });
    root.querySelectorAll('[data-sort-col]').forEach((th) => {
      th.addEventListener('click', (ev) => {
        if (ev.target.closest('[data-help-mkey]')) return;
        sortKey = th.dataset.sortCol;
        render();
      });
    });
    root.querySelectorAll('[data-reg]').forEach((btn) => {
      btn.addEventListener('click', () => { regionFilter = btn.dataset.reg; render(); });
    });
    const inp = root.querySelector('[data-role="search"]');
    inp?.addEventListener('input', (e) => {
      searchText = e.target.value;
      const pos = e.target.selectionStart;
      render();
      const next = root.querySelector('[data-role="search"]');
      if (next) { next.focus(); next.setSelectionRange(pos, pos); }
    });
  };

  render();
}
