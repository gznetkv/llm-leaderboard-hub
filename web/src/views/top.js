import {
  esc, fmtCtx, fmtPrice, getMetricRange, getVendorBestList,
  isArenaTie, matchesModelQuery, metricSrcEn, metricZh, renderAttributionFooter,
  renderMetricCallout, renderMetricTh, renderScoreCell, renderTierBadges,
} from '../utils.js';

const SORT_KEYS = [
  'aa_intelligence',
  'arena_text_sc',
  'arena_text',
  'epoch_eci',
  'aa_finance',
];

const COLUMN_PRESETS = [
  {
    id: 'core',
    label: '核心总览',
    keys: ['aa_intelligence', 'aa_coding_agent', 'aa_finance', 'arena_text_sc', 'arena_chinese', 'arena_webdev', 'epoch_eci', 'simpleqa_verified'],
  },
  {
    id: 'biz',
    label: '财税·法商·文书',
    keys: ['aa_finance', 'aa_legal', 'aa_strategy', 'aa_economics', 'arena_business_finance', 'arena_legal_gov', 'arena_document', 'arena_writing'],
  },
  {
    id: 'code',
    label: '编程·智能体·终端',
    keys: ['aa_coding_agent', 'aa_engineering', 'arena_webdev', 'arena_coding', 'arena_agent', 'terminal_bench', 'swe_bench_verified'],
  },
  {
    id: 'reason',
    label: '硬核推理·抗幻觉',
    keys: ['aa_intelligence', 'epoch_eci', 'gpqa_diamond', 'frontiermath', 'hle', 'simpleqa_verified', 'arena_factuality'],
  },
  {
    id: 'mm',
    label: '多模态·搜索·长问',
    keys: ['arena_vision', 'arena_vision_ocr', 'arena_vision_diagram', 'arena_document', 'arena_search', 'arena_long_query', 'aa_multilingual'],
  },
  {
    id: 'speed',
    label: '速度·延迟·专项',
    keys: ['aa_intelligence', 'aa_speed_tps', 'aa_ttft_s', 'aa_openness', 'aa_healthcare', 'aa_cyber'],
  },
];

let presetId = 'core';
let sortKey = 'aa_intelligence';
let regionFilter = 'all';
let searchText = '';

export function renderTopView(root, state) {
  const render = () => {
    const preset = COLUMN_PRESETS.find((p) => p.id === presetId) || COLUMN_PRESETS[0];
    const colKeys = preset.keys;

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
      const isFlashBest = m.is_flash;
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
              ${isFlashBest ? '<span class="badge badge-flash" title="该厂商当前代表模型为轻量 Flash 档位">Flash 当家</span>' : ''}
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

    root.innerHTML = `
      <div class="view-head">
        <div>
          <h1>顶尖对决</h1>
          <p class="view-desc">已接入 <strong>36 项细分能力榜单指标</strong>（共 ${rows.length} 家厂商），切换下方维度组可查看全部指标，点击任意表头即可按该列重排；点 <strong>?</strong> 查看指标详解。各榜并列展示，不拼跨榜总分。</p>
        </div>
        <div class="controls">
          <div class="seg-group" aria-label="高频主排序">
            ${SORT_KEYS.map((k) => `
              <button type="button" class="seg-btn seg-btn-bi ${sortKey === k ? 'active' : ''}" data-sort="${k}">
                <span>${esc(metricZh(state.metricMeta, k))}</span>
                <span class="m-en">${esc(metricSrcEn(state.metricMeta, k))}</span>
              </button>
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

      <div class="group-bar">
        <span class="group-bar-label">查看榜单维度组：</span>
        <div class="seg-group" aria-label="榜单维度组">
          ${COLUMN_PRESETS.map((p) => `
            <button type="button" class="seg-btn ${presetId === p.id ? 'active' : ''}" data-preset="${p.id}">${esc(p.label)} (${p.keys.length})</button>
          `).join('')}
        </div>
        <a href="#/boards" style="font-size:12px;margin-left:auto">查看全部 38 项指标全景与对照表</a>
      </div>

      ${renderMetricCallout(state.metricMeta, sortKey, '当前主排序指标解读')}

      <div class="panel">
        <div class="panel-head">
          <h2>各厂商代表模型横评表 · ${esc(preset.label)}</h2>
          <span class="panel-sub">点击表头文字可按该列排序；点 <strong>?</strong> 看该指标详解；点击任意分数看取分变体名与置信区间</span>
        </div>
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
    `;

    root.querySelectorAll('[data-sort]').forEach((btn) => {
      btn.addEventListener('click', () => { sortKey = btn.dataset.sort; render(); });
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
