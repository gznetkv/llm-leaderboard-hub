import { disposeCharts, getThemeColors, initChart } from '../charts.js';
import {
  esc, fmtCtx, fmtPrice, getMetricRange, getVendorBestList,
  isArenaTie, matchesModelQuery, metricSrcEn, metricZh, renderAttributionFooter,
  renderMetricCallout, renderMetricTh, renderScoreCell, renderTierBadges,
} from '../utils.js';

const CN_COL_KEYS = [
  'aa_intelligence',
  'aa_finance',
  'aa_legal',
  'arena_chinese',
  'arena_text_sc',
  'arena_coding',
  'arena_vision_ocr',
  'epoch_eci',
];

const CHART_METRIC_KEYS = [
  'aa_intelligence',
  'aa_finance',
  'arena_chinese',
  'arena_text_sc',
  'arena_vision_ocr',
  'epoch_eci',
];

const RADAR_AXES = [
  'aa_intelligence',
  'aa_finance',
  'aa_legal',
  'arena_chinese',
  'arena_text_sc',
  'arena_vision_ocr',
];

let showMode = 'vendor_best'; // 'vendor_best' | 'all'
let chartMode = 'bar'; // 'bar' | 'radar'
let barMetric = 'aa_intelligence';
let cnSearch = '';

export function renderCnView(root, state) {
  const render = () => {
    disposeCharts();
    const allCn = state.models.filter((m) => m.region === 'CN');
    const vendorBestCn = getVendorBestList(allCn, 'aa_intelligence');
    const hasQuery = Boolean(cnSearch.trim());
    const baseAllCn = allCn
      .filter((m) => Object.keys(m.metrics || {}).length > 0)
      .sort((a, b) =>
        ((b.metrics?.aa_intelligence?.value ?? -1) - (a.metrics?.aa_intelligence?.value ?? -1)) ||
        ((b.metrics?.arena_chinese?.value ?? -1) - (a.metrics?.arena_chinese?.value ?? -1)) ||
        ((b.metrics?.arena_webdev?.value ?? -1) - (a.metrics?.arena_webdev?.value ?? -1)) ||
        ((b.metrics?.aa_speed_tps?.value ?? -1) - (a.metrics?.aa_speed_tps?.value ?? -1))
      );
    const rows = hasQuery
      ? baseAllCn.filter((m) => matchesModelQuery(m, cnSearch))
      : (showMode === 'vendor_best' ? vendorBestCn : baseAllCn.slice(0, 60));

    const ranges = {};
    for (const k of CN_COL_KEYS) ranges[k] = getMetricRange(rows, k);

    const tbody = rows.map((m, i) => {
      const prev = i > 0 ? rows[i - 1] : null;
      const tie = prev && isArenaTie(m.metrics?.arena_chinese, prev.metrics?.arena_chinese);
      return `
        <tr>
          <td class="num" style="color:var(--muted);width:36px">${i + 1}</td>
          <td class="model-cell">
            <div class="model-name">
              <span>${esc(m.display)}</span>
              ${showMode === 'vendor_best' && m.is_flash ? '<span class="badge badge-flash">Flash 当家</span>' : ''}
            </div>
            <div class="model-sub">
              <span>${esc(m.vendor_name)}</span>
              ${renderTierBadges(m)}
            </div>
          </td>
          ${CN_COL_KEYS.map((k) => renderScoreCell(m, k, state.metricMeta, {
            range: ranges[k],
            tie: k === 'arena_chinese' && tie,
          })).join('')}
          <td class="num-col num">${esc(fmtPrice(m.price_blended))}</td>
          <td class="num-col num">${esc(fmtCtx(m.context_length))}</td>
        </tr>
      `;
    }).join('');

    root.innerHTML = `
      <div class="view-head">
        <div>
          <h1>国内互比</h1>
          <p class="view-desc">聚焦中国厂商模型在国际公开榜单中的已收录表现（共 ${vendorBestCn.length} 家国内厂商）。点 <strong>?</strong> 可查看各指标详解；仅面向国内市场、未上国际榜的闭源旗舰暂缺席，后续 P3 将按月补充 SuperCLUE / 司南并列口径。</p>
        </div>
        <div class="controls">
          <div class="seg-group">
            <button type="button" class="seg-btn ${showMode === 'vendor_best' ? 'active' : ''}" data-show="vendor_best">每家取最强 (${vendorBestCn.length})</button>
            <button type="button" class="seg-btn ${showMode === 'all' ? 'active' : ''}" data-show="all">全部主力型号</button>
          </div>
          <div class="seg-group">
            <button type="button" class="seg-btn ${chartMode === 'bar' ? 'active' : ''}" data-cm="bar">单项条形图</button>
            <button type="button" class="seg-btn ${chartMode === 'radar' ? 'active' : ''}" data-cm="radar">多维雷达图</button>
          </div>
          <input id="cn-search" class="search-input" type="search" placeholder="搜全部国内型号 (如 GLM5.3 / M3.1)" value="${esc(cnSearch)}" />
        </div>
      </div>

      ${chartMode === 'bar' ? renderMetricCallout(state.metricMeta, barMetric, '当前条形图指标解读') : ''}

      <div class="panel">
        <div class="panel-head">
          <h2>${chartMode === 'bar' ? '国内厂商代表模型单项排名' : '头部国内厂商多维能力轮廓（归一化到国内池 0–100）'}</h2>
          ${chartMode === 'bar' ? `
            <div class="seg-group" style="flex-wrap:wrap">
              ${CHART_METRIC_KEYS.map((k) => `
                <button type="button" class="seg-btn seg-btn-bi ${barMetric === k ? 'active' : ''}" data-bm="${k}">
                  <span>${esc(metricZh(state.metricMeta, k))}</span>
                  <span class="m-en">${esc(metricSrcEn(state.metricMeta, k))}</span>
                </button>
              `).join('')}
            </div>
          ` : `<span class="panel-sub">选取多指标覆盖最全的前 5 家国内厂商，各轴独立归一化（缺测项落于原点）</span>`}
        </div>
        <div class="chart-box" id="cn-chart" style="height:${chartMode === 'radar' ? '400px' : '340px'}"></div>
      </div>

      <div class="panel">
        <div class="panel-head">
          <h2>国内模型横评明细</h2>
          <span class="panel-sub">点表头 <strong>?</strong> 查看指标说明；点击分数单元格查看来源、取分变体名与置信区间</span>
        </div>
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>#</th>
                <th><div class="th-zh">模型 / 厂商</div></th>
                ${CN_COL_KEYS.map((k) => renderMetricTh(state.metricMeta, k)).join('')}
                ${renderMetricTh(state.metricMeta, 'price_blended')}
                ${renderMetricTh(state.metricMeta, 'context_length')}
              </tr>
            </thead>
            <tbody>${tbody}</tbody>
          </table>
        </div>
        ${renderAttributionFooter(state.meta, '部分国内模型在国际榜单覆盖不全显示“—”，不代表该模型无对应能力。')}
      </div>
    `;

    root.querySelectorAll('[data-show]').forEach((b) => b.addEventListener('click', () => { showMode = b.dataset.show; render(); }));
    root.querySelectorAll('[data-cm]').forEach((b) => b.addEventListener('click', () => { chartMode = b.dataset.cm; render(); }));
    root.querySelectorAll('[data-bm]').forEach((b) => b.addEventListener('click', () => { barMetric = b.dataset.bm; render(); }));
    const searchEl = root.querySelector('#cn-search');
    searchEl?.addEventListener('input', (e) => {
      cnSearch = e.target.value;
      const pos = e.target.selectionStart;
      render();
      const again = root.querySelector('#cn-search');
      if (again) { again.focus(); again.setSelectionRange(pos, pos); }
    });

    const colors = getThemeColors();
    const chart = initChart(document.getElementById('cn-chart'));
    if (!chart) return;

    if (chartMode === 'bar') {
      const data = vendorBestCn
        .filter((m) => m.metrics?.[barMetric])
        .map((m) => ({
          name: `${m.display}`,
          vendor: m.vendor_name,
          value: m.metrics[barMetric].value,
          raw: m.metrics[barMetric].raw_name,
          isFlash: m.is_flash,
        }))
        .sort((a, b) => a.value - b.value);

      chart.setOption({
        backgroundColor: 'transparent',
        tooltip: {
          trigger: 'axis',
          axisPointer: { type: 'shadow' },
          backgroundColor: colors.surface,
          borderColor: colors.border,
          textStyle: { color: colors.ink, fontSize: 12 },
          formatter: (p) => {
            const d = data[p[0].dataIndex];
            return `<strong>${esc(d.name)}</strong> (${esc(d.vendor)})<br/>${esc(metricZh(state.metricMeta, barMetric))} · <span style="color:${colors.muted}">${esc(metricSrcEn(state.metricMeta, barMetric))}</span><br/>分数：<b>${d.value}</b><br/>变体：${esc(d.raw)}`;
          },
        },
        grid: { left: 170, right: 48, top: 18, bottom: 28 },
        xAxis: {
          type: 'value',
          min: (v) => barMetric.startsWith('arena_') ? Math.floor((v.min - 30) / 10) * 10 : Math.max(0, Math.floor((v.min - 10) / 5) * 5),
          axisLabel: { color: colors.muted },
          splitLine: { lineStyle: { color: colors.border, type: 'dashed' } },
        },
        yAxis: {
          type: 'category',
          data: data.map((d) => d.name),
          axisLabel: { color: colors.ink, fontSize: 12 },
          axisLine: { lineStyle: { color: colors.border } },
        },
        series: [{
          type: 'bar',
          barMaxWidth: 20,
          data: data.map((d) => ({
            value: d.value,
            itemStyle: { color: d.isFlash ? colors.flash : colors.cn, borderRadius: [0, 3, 3, 0] },
          })),
          label: { show: true, position: 'right', color: colors.muted, fontSize: 11 },
        }],
      });
    } else {
      const axMinMax = RADAR_AXES.map((k) => {
        const vs = allCn.map((m) => m.metrics?.[k]?.value).filter((v) => typeof v === 'number');
        const lo = vs.length ? Math.min(...vs) : 0;
        const hi = vs.length ? Math.max(...vs) : 100;
        return { lo, hi: hi > lo ? hi : lo + 1 };
      });
      const top5 = [...vendorBestCn]
        .map((m) => ({
          m,
          cov: RADAR_AXES.filter((k) => m.metrics?.[k]).length,
          aa: m.metrics?.aa_intelligence?.value ?? 0,
        }))
        .filter((x) => x.cov >= 3)
        .sort((a, b) => (b.cov - a.cov) || (b.aa - a.aa))
        .slice(0, 5)
        .map((x) => x.m);
      const palette = [colors.cn, colors.global, colors.accent, colors.flash, colors.warn];
      chart.setOption({
        backgroundColor: 'transparent',
        color: palette,
        legend: { bottom: 0, textStyle: { color: colors.ink, fontSize: 12 } },
        tooltip: {
          backgroundColor: colors.surface,
          borderColor: colors.border,
          textStyle: { color: colors.ink, fontSize: 12 },
        },
        radar: {
          radius: '58%',
          indicator: RADAR_AXES.map((k) => ({
            name: `${metricZh(state.metricMeta, k)}\n${metricSrcEn(state.metricMeta, k)}`,
            max: 100,
          })),
          axisName: {
            lineHeight: 14,
            formatter: (val) => {
              const [zh, en] = String(val).split('\n');
              return `{zh|${zh}}\n{en|${en || ''}}`;
            },
            rich: {
              zh: { color: colors.ink, fontSize: 11.5, fontWeight: 600, align: 'center' },
              en: { color: colors.muted, fontSize: 10, fontWeight: 400, align: 'center', padding: [1, 0, 0, 0] },
            },
          },
          splitArea: { areaStyle: { color: ['transparent'] } },
          splitLine: { lineStyle: { color: colors.border } },
          axisLine: { lineStyle: { color: colors.border } },
        },
        animationDuration: 300,
        series: [{
          type: 'radar',
          data: top5.map((m) => ({
            name: m.display,
            value: RADAR_AXES.map((k, idx) => {
              const v = m.metrics?.[k]?.value;
              if (typeof v !== 'number') return 0;
              const { lo, hi } = axMinMax[idx];
              return Number((20 + ((v - lo) / (hi - lo)) * 80).toFixed(1));
            }),
            lineStyle: { width: 2 },
            areaStyle: { opacity: 0.08 },
          })),
        }],
      });
    }
  };

  render();
}
