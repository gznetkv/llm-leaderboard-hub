import { disposeCharts, getThemeColors, initChart } from '../charts.js';
import {
  esc, fmtPrice, isArenaTie, matchesModelQuery, metricSrcEn, metricZh,
  renderAttributionFooter, renderHelpBtn, renderMetricCallout, renderScoreCell,
} from '../utils.js';

const Y_KEYS = ['aa_intelligence', 'aa_finance', 'arena_text_sc', 'arena_chinese'];

let yKey = 'aa_intelligence';
let regionFilter = 'all'; // 'all' | 'Global' | 'CN'
let showAllLabels = false;
let searchText = '';

const REGION_SCOPE_LABEL = {
  all: '全球性价比前沿',
  Global: '国外模型性价比前沿',
  CN: '国内模型性价比前沿',
};

function computeParetoFrontier(points) {
  const sorted = [...points].sort((a, b) => (a.price - b.price) || (b.score - a.score));
  const frontier = [];
  let maxScore = -Infinity;
  for (const p of sorted) {
    if (p.score > maxScore) {
      frontier.push(p);
      maxScore = p.score;
    }
  }
  return frontier;
}

export function renderTiersView(root, state) {
  const render = () => {
    disposeCharts();

    const pool = regionFilter === 'all'
      ? state.models
      : state.models.filter((m) => m.region === regionFilter);

    const points = pool
      .filter((m) => m.price_blended && m.price_blended > 0 && m.metrics?.[yKey])
      .map((m) => ({
        id: m.id,
        name: m.display,
        vendor: m.vendor_name,
        vendorId: m.vendor,
        family: m.family,
        region: m.region,
        isFlash: m.is_flash,
        open: m.open_weights,
        price: m.price_blended,
        score: m.metrics[yKey].value,
        raw: m.metrics[yKey].raw_name,
      }));
    const frontier = computeParetoFrontier(points);
    const frontierIds = new Set(frontier.map((p) => p.id));

    const famMap = new Map();
    for (const m of pool) {
      if (!m.price_blended || m.price_blended <= 0) continue;
      if (!m.metrics?.aa_intelligence && !m.metrics?.arena_text && !m.metrics?.arena_text_sc) continue;
      const k = `${m.vendor}::${m.family}`;
      if (!famMap.has(k)) famMap.set(k, []);
      famMap.get(k).push(m);
    }

    const pairs = [];
    for (const ms of famMap.values()) {
      const flagships = ms.filter((x) => !x.is_flash);
      const flashes = ms.filter((x) => x.is_flash);
      if (!flagships.length || !flashes.length) continue;
      const scoreFn = (x) => (x.metrics?.aa_intelligence?.value ?? -1) * 10000 + (x.metrics?.arena_text_sc?.value ?? x.metrics?.arena_text?.value ?? 0);
      flagships.sort((a, b) => scoreFn(b) - scoreFn(a));
      flashes.sort((a, b) => scoreFn(b) - scoreFn(a));
      const fl = flagships[0];
      const fs = flashes[0];
      const priceRatio = fl.price_blended / fs.price_blended;
      const aaDiff = (fl.metrics?.aa_intelligence && fs.metrics?.aa_intelligence)
        ? Number((fl.metrics.aa_intelligence.value - fs.metrics.aa_intelligence.value).toFixed(1)) : null;
      const arDiff = (fl.metrics?.arena_text_sc && fs.metrics?.arena_text_sc)
        ? Number((fl.metrics.arena_text_sc.value - fs.metrics.arena_text_sc.value).toFixed(1)) : null;
      const arTie = isArenaTie(fl.metrics?.arena_text_sc, fs.metrics?.arena_text_sc);
      pairs.push({ fl, fs, priceRatio, aaDiff, arDiff, arTie });
    }
    pairs.sort((a, b) =>
      ((b.fl.metrics?.aa_intelligence?.value ?? 0) - (a.fl.metrics?.aa_intelligence?.value ?? 0)) ||
      (b.priceRatio - a.priceRatio)
    );

    const q = searchText.trim();
    const isMatch = (m) => (q ? matchesModelQuery(m, q) : false);

    const filteredPairs = q
      ? pairs.filter(({ fl, fs }) => isMatch(fl) || isMatch(fs))
      : pairs;

    const pairRows = filteredPairs.map(({ fl, fs, priceRatio, aaDiff, arDiff, arTie }) => {
      let verdict = '—';
      if (aaDiff != null && aaDiff <= 5 && priceRatio >= 3) verdict = '<span class="badge badge-flash">Flash 极香</span>';
      else if (arTie && priceRatio >= 2) verdict = '<span class="badge badge-flash">体感接近</span>';
      else if (aaDiff != null && aaDiff < 0) verdict = '<span class="badge badge-cn">新 Flash 反超</span>';
      else if (aaDiff != null && aaDiff >= 12) verdict = '<span class="badge badge-flagship">旗舰差距大</span>';
      else verdict = '<span class="badge badge-tie">按需选用</span>';

      return `
        <tr>
          <td>
            <div style="font-weight:600">${esc(fl.vendor_name)}</div>
            <div style="font-size:11.5px;color:var(--muted)">家族：${esc(fl.family)} · ${fl.region === 'CN' ? '国内' : '国外'}</div>
          </td>
          <td>
            <div style="font-weight:600">${esc(fl.display)}</div>
            <div style="font-size:11.5px;color:var(--muted)">${esc(fmtPrice(fl.price_blended))}/M</div>
          </td>
          ${renderScoreCell(fl, 'aa_intelligence', state.metricMeta)}
          <td>
            <div style="font-weight:600">${esc(fs.display)}</div>
            <div style="font-size:11.5px;color:var(--muted)">${esc(fmtPrice(fs.price_blended))}/M</div>
          </td>
          ${renderScoreCell(fs, 'aa_intelligence', state.metricMeta)}
          <td class="num-col num">${aaDiff != null ? `${aaDiff > 0 ? '+' : ''}${aaDiff} 分` : '—'}</td>
          <td class="num-col num">${arDiff != null ? `${arDiff > 0 ? '+' : ''}${arDiff} Elo${arTie ? ' <span class="badge badge-tie">平</span>' : ''}` : '—'}</td>
          <td class="num-col num" style="font-weight:700">${priceRatio.toFixed(1)}×</td>
          <td>${verdict}</td>
        </tr>
      `;
    }).join('');

    const aaZh = metricZh(state.metricMeta, 'aa_intelligence');
    const aaEn = metricSrcEn(state.metricMeta, 'aa_intelligence');
    const scZh = metricZh(state.metricMeta, 'arena_text_sc');
    const scEn = metricSrcEn(state.metricMeta, 'arena_text_sc');
    const yAxisLabel = `${metricZh(state.metricMeta, yKey)}（${metricSrcEn(state.metricMeta, yKey)}）`;

    root.innerHTML = `
      <div class="view-head">
        <div>
          <h1>旗舰 vs Flash</h1>
          <p class="view-desc">横向用对数价格轴看“花多少钱买到多少能力”，虚线折线标出性价比前沿（Pareto Frontier：同等价格下没有更强、同等能力下没有更便宜）。</p>
        </div>
        <div class="controls">
          <div class="seg-group">
            ${Y_KEYS.map((k) => `
              <button type="button" class="seg-btn seg-btn-bi ${yKey === k ? 'active' : ''}" data-y="${k}">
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
          <input class="search-input" type="search" placeholder="定位模型 (如 Qwen4 35B)" value="${esc(searchText)}" data-role="tier-search" />
          <label class="check-label">
            <input type="checkbox" data-role="all-labels" ${showAllLabels ? 'checked' : ''} />
            <span>显示全部名称</span>
          </label>
        </div>
      </div>

      ${renderMetricCallout(state.metricMeta, yKey, '当前纵轴指标解读')}

      <div class="panel">
        <div class="panel-head">
          <h2>能力 × ${esc(metricZh(state.metricMeta, 'price_blended'))}（对数轴） · ${esc(REGION_SCOPE_LABEL[regionFilter])}</h2>
          <span class="panel-sub">${regionFilter === 'all' ? '蓝色 = 国外，青绿 = 国内；' : (regionFilter === 'CN' ? '当前仅含国内模型（青绿）；' : '当前仅含国外模型（蓝色）；')}圆点 = 旗舰，菱形 = Flash / 轻量（含 ≤40B 或激活 ≤10B 开源小模型）；紫线 = ${esc(REGION_SCOPE_LABEL[regionFilter])}（${frontier.length} 个帕累托最优点 / 共 ${points.length} 个模型）</span>
        </div>
        <div class="chart-box tall" id="tiers-chart"></div>
        ${renderAttributionFooter(state.meta, '混合单价 Blended Price (3:1) = (3 × 输入价 + 1 × 输出价) ÷ 4，单位美元/百万 tokens（OpenRouter 公开报价）。点 ≤28 个时自动展示全部名称。')}
      </div>

      <div class="panel">
        <div class="panel-head">
          <h2>同家族旗舰 / Flash 配对表（共 ${filteredPairs.length} 对${q && filteredPairs.length !== pairs.length ? ` / 总 ${pairs.length} 对` : ''}）</h2>
          <span class="panel-sub">差值均为“旗舰 − Flash”，负值表示较新的 Flash / 轻量型号反超旧旗舰</span>
        </div>
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th><div class="th-zh">厂商 / 家族</div></th>
                <th><div class="th-zh">旗舰代表</div></th>
                <th class="num-col"><div class="th-zh">旗舰 ${esc(aaZh)}${renderHelpBtn('aa_intelligence')}</div><div class="th-en">${esc(aaEn)}</div></th>
                <th><div class="th-zh">Flash 代表</div></th>
                <th class="num-col"><div class="th-zh">Flash ${esc(aaZh)}${renderHelpBtn('aa_intelligence')}</div><div class="th-en">${esc(aaEn)}</div></th>
                <th class="num-col"><div class="th-zh">${esc(aaZh)}差值${renderHelpBtn('aa_intelligence')}</div><div class="th-en">${esc(aaEn)}</div></th>
                <th class="num-col"><div class="th-zh">${esc(scZh)}差值${renderHelpBtn('arena_text_sc')}</div><div class="th-en">${esc(scEn)}</div></th>
                <th class="num-col"><div class="th-zh">价格倍数${renderHelpBtn('price_blended')}</div><div class="th-en">${esc(metricSrcEn(state.metricMeta, 'price_blended'))}</div></th>
                <th><div class="th-zh">建议</div></th>
              </tr>
            </thead>
            <tbody>${pairRows || '<tr><td colspan="9" style="padding:18px;color:var(--muted)">暂无匹配的同家族配对模型（若仅搜索单个型号，请在上方散点图中查看高亮定位）。</td></tr>'}</tbody>
          </table>
        </div>
        ${renderAttributionFooter(state.meta)}
      </div>
    `;

    root.querySelectorAll('[data-y]').forEach((b) => b.addEventListener('click', () => { yKey = b.dataset.y; render(); }));
    root.querySelectorAll('[data-reg]').forEach((b) => b.addEventListener('click', () => { regionFilter = b.dataset.reg; render(); }));
    const lblChk = root.querySelector('[data-role="all-labels"]');
    lblChk?.addEventListener('change', (e) => { showAllLabels = e.target.checked; render(); });
    const sInp = root.querySelector('[data-role="tier-search"]');
    sInp?.addEventListener('input', (e) => {
      searchText = e.target.value;
      const pos = e.target.selectionStart;
      render();
      const next = root.querySelector('[data-role="tier-search"]');
      if (next) { next.focus(); next.setSelectionRange(pos, pos); }
    });

    const chartEl = document.getElementById('tiers-chart');
    if (!points.length) {
      if (chartEl) {
        chartEl.innerHTML = '<div style="padding:60px 20px;text-align:center;color:var(--muted)">当前筛选条件下暂无同时具备价格与该指标分数的模型。</div>';
      }
      return;
    }

    const colors = getThemeColors();
    const chart = initChart(chartEl);
    if (!chart) return;

    const autoShowAll = showAllLabels || points.length <= 28;

    const splitSeries = (name, pred, color, symbol) => ({
      name,
      type: 'scatter',
      symbol,
      symbolSize: (val, params) => {
        const meta = params?.data?.meta;
        if (q && meta?.isMatched) return 15;
        return meta?.isFrontier ? 12 : 9;
      },
      z: q ? 8 : 5,
      itemStyle: {
        color,
      },
      label: {
        show: true,
        position: 'top',
        distance: 6,
        formatter: (p) => {
          const meta = p.data.meta;
          if (q) return meta.isMatched ? meta.name : '';
          if (autoShowAll || meta.isFrontier) return meta.name;
          return '';
        },
      },
      labelLayout: {
        hideOverlap: true,
        moveOverlap: 'shiftY',
      },
      data: points.filter(pred).map((p) => {
        const isFrontier = frontierIds.has(p.id);
        const isMatched = isMatch(p);
        return {
          value: [p.price, p.score],
          meta: { ...p, isFrontier, isMatched },
          z: isMatched ? 12 : (isFrontier ? 6 : 4),
          itemStyle: {
            color,
            opacity: q ? (isMatched ? 1 : 0.22) : (isFrontier ? 0.96 : 0.78),
            borderColor: isMatched ? colors.warn : colors.surface,
            borderWidth: isMatched ? 2.5 : 1.5,
          },
          label: {
            show: true,
            position: isMatched ? 'right' : 'top',
            distance: 6,
            fontSize: isMatched ? 11.5 : (isFrontier ? 10.5 : 10),
            fontWeight: (isMatched || isFrontier) ? 600 : 400,
            color: isMatched ? colors.warn : (isFrontier ? colors.ink : colors.muted),
            backgroundColor: 'transparent',
          },
        };
      }),
    });

    const seriesList = [
      {
        name: REGION_SCOPE_LABEL[regionFilter],
        type: 'line',
        symbol: 'none',
        smooth: false,
        z: 1,
        lineStyle: { color: colors.accent, width: 2, type: 'dashed' },
        data: frontier.map((p) => [p.price, p.score]),
      },
    ];
    if (regionFilter !== 'CN') {
      seriesList.push(splitSeries('国外 · 旗舰', (p) => p.region === 'Global' && !p.isFlash, colors.global, 'circle'));
      seriesList.push(splitSeries('国外 · Flash', (p) => p.region === 'Global' && p.isFlash, colors.global, 'diamond'));
    }
    if (regionFilter !== 'Global') {
      seriesList.push(splitSeries('国内 · 旗舰', (p) => p.region === 'CN' && !p.isFlash, colors.cn, 'circle'));
      seriesList.push(splitSeries('国内 · Flash', (p) => p.region === 'CN' && p.isFlash, colors.cn, 'diamond'));
    }

    chart.setOption({
      backgroundColor: 'transparent',
      legend: { top: 0, right: 16, textStyle: { color: colors.ink, fontSize: 12 } },
      tooltip: {
        trigger: 'item',
        backgroundColor: colors.surface,
        borderColor: colors.border,
        textStyle: { color: colors.ink, fontSize: 12 },
        formatter: (p) => {
          const m = p.data?.meta;
          if (!m) return '';
          return `<strong>${esc(m.name)}</strong> (${esc(m.vendor)})<br/>` +
            `地区：${m.region === 'CN' ? '国内' : '国外'} · 档位：${m.isFlash ? 'Flash' : '旗舰'}${m.open ? ' · 开源' : ''}<br/>` +
            `${esc(yAxisLabel)}：<b>${m.score}</b><br/>` +
            `混合单价：<b>${esc(fmtPrice(m.price))}/M</b>` +
            `${m.isFrontier ? '<br/><span style="color:' + colors.accent + '">★ 位于性价比前沿线</span>' : ''}`;
        },
      },
      grid: { left: 60, right: 32, top: 42, bottom: 48 },
      xAxis: {
        type: 'log',
        name: `${metricZh(state.metricMeta, 'price_blended')}（${metricSrcEn(state.metricMeta, 'price_blended')}，USD/1M，对数轴）`,
        nameLocation: 'middle',
        nameGap: 28,
        nameTextStyle: { color: colors.muted, fontSize: 11.5 },
        min: 0.02,
        axisLabel: { color: colors.muted, formatter: (v) => `$${v}` },
        splitLine: { lineStyle: { color: colors.border, type: 'dashed' } },
      },
      yAxis: {
        type: 'value',
        name: yAxisLabel,
        nameTextStyle: { color: colors.muted, fontSize: 11.5, align: 'left' },
        scale: true,
        axisLabel: { color: colors.muted },
        splitLine: { lineStyle: { color: colors.border, type: 'dashed' } },
      },
      series: seriesList,
    });
  };

  render();
}
