import { disposeCharts, getThemeColors, initChart } from '../charts.js';
import {
  describeGap, esc, isArenaTie, metricShortNote, metricSrcEn, metricZh,
  renderAttributionFooter, renderHelpBtn, renderScoreCell,
} from '../utils.js';

const METRIC_GROUPS = [
  {
    name: 'Artificial Analysis 综合与行业指数（0–100 有零点）',
    keys: ['aa_intelligence', 'aa_coding_agent', 'aa_finance', 'aa_legal', 'aa_strategy', 'aa_economics', 'aa_multilingual'],
  },
  {
    name: 'LMArena 真人盲测（Elo 对数胜率分 / Agent 为成功率）',
    keys: ['arena_text', 'arena_text_sc', 'arena_chinese', 'arena_coding', 'arena_math', 'arena_business_finance', 'arena_legal_gov', 'arena_document', 'arena_vision_ocr', 'arena_agent'],
  },
  {
    name: 'Epoch AI 硬基准与跨代能力指数（ECI 无零点 / 其余为 0–100%）',
    keys: ['epoch_eci', 'gpqa_diamond', 'swe_bench_verified', 'frontiermath', 'hle', 'simpleqa_verified', 'terminal_bench'],
  },
];

function bestBy(models, key, region) {
  let best = null;
  for (const m of models) {
    if (m.region !== region) continue;
    const e = m.metrics?.[key];
    if (!e) continue;
    if (!best || e.value > best.metrics[key].value) best = m;
  }
  return best;
}

function fmtSignedRawDiff(diff, unit) {
  if (diff == null) return '—';
  const sign = diff > 0 ? '+' : '';
  if (unit === 'idx') return `${sign}${diff} 分`;
  if (unit === '%') return `${sign}${diff} pp`;
  if (unit === 'elo') return `${sign}${diff} Elo`;
  if (unit === 'eci') return `${sign}${diff} 点`;
  return `${sign}${diff}`;
}

export function renderCompareView(root, state) {
  disposeCharts();
  const eciLag = state.meta?.eci_frontier_lag || null;
  const rows = [];

  for (const g of METRIC_GROUPS) {
    for (const k of g.keys) {
      const gl = bestBy(state.models, k, 'Global');
      const cn = bestBy(state.models, k, 'CN');
      if (!gl && !cn) continue;
      const gVal = gl?.metrics?.[k]?.value ?? null;
      const cVal = cn?.metrics?.[k]?.value ?? null;
      const unit = state.metricMeta[k]?.unit || '';
      const tie = gl && cn ? isArenaTie(gl.metrics[k], cn.metrics[k]) : false;
      const gapInfo = describeGap(cVal, gVal, unit, tie, k === 'epoch_eci' ? eciLag : null);
      rows.push({
        group: g.name,
        key: k,
        zh: metricZh(state.metricMeta, k),
        srcEn: metricSrcEn(state.metricMeta, k),
        shortNote: metricShortNote(state.metricMeta, k),
        unit,
        gl, cn, gVal, cVal, tie, gapInfo,
      });
    }
  }

  const keyHighlights = ['aa_intelligence', 'aa_finance', 'arena_chinese', 'arena_text_sc', 'epoch_eci']
    .map((k) => rows.find((r) => r.key === k)).filter(Boolean);

  const tilesHtml = keyHighlights.map((r) => {
    const cls = r.gapInfo.diff != null && r.gapInfo.diff >= 0 ? 'gap-cn' : '';
    return `
      <div class="stat-tile">
        <div class="stat-label">${esc(r.zh)} <span class="m-en">${esc(r.srcEn)}</span> ${renderHelpBtn(r.key)}</div>
        <div class="stat-value ${cls}" style="font-size:19px">${esc(r.gapInfo.headline)}</div>
        <div class="stat-subline">${esc(r.gapInfo.subline)}</div>
        <div class="stat-note">
          国外：${esc(r.gl?.display || '—')} (${r.gVal ?? '—'})<br/>
          国内：${esc(r.cn?.display || '—')} (${r.cVal ?? '—'})
          ${r.tie ? ' <span class="badge badge-tie">统计上打平</span>' : ''}
        </div>
      </div>
    `;
  }).join('');

  const tableSections = METRIC_GROUPS.map((g) => {
    const gRows = rows.filter((r) => r.group === g.name);
    if (!gRows.length) return '';
    return `
      <div class="panel">
        <div class="panel-head">
          <h2>${esc(g.name)}</h2>
          <span class="panel-sub">原始差值 = 国内第一 − 国外第一；“客观换算”列严格按各自统计量纲计算</span>
        </div>
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th><div class="th-zh">维度 / 测什么</div><div class="th-en">来源 · 原榜单英文名</div></th>
                <th><div class="th-zh">国外第一</div></th>
                <th class="num-col"><div class="th-zh">国外得分</div></th>
                <th><div class="th-zh">国内第一</div></th>
                <th class="num-col"><div class="th-zh">国内得分</div></th>
                <th class="num-col"><div class="th-zh">原始差值</div></th>
                <th><div class="th-zh">客观换算</div><div class="th-en">达成率 / 盲测胜率 / 代际</div></th>
                <th><div class="th-zh">结论</div></th>
              </tr>
            </thead>
            <tbody>
              ${gRows.map((r) => {
                const diff = r.gapInfo.diff;
                const gapCls = diff == null ? '' : (diff >= 0 ? 'gap-cn' : 'gap-pos');
                let verdict = '—';
                if (r.tie) verdict = '<span class="badge badge-tie">统计上打平</span>';
                else if (diff != null) verdict = diff >= 0 ? '<span class="badge badge-cn">国内领先</span>' : '<span class="badge badge-global">国外领先</span>';
                return `
                  <tr>
                    <td style="min-width:210px">
                      <div style="font-weight:600;color:var(--ink)">${esc(r.zh)}${renderHelpBtn(r.key)}</div>
                      <div class="th-en" style="max-width:none;margin-top:1px">${esc(r.srcEn)}</div>
                      <div class="row-short-note">${esc(r.shortNote)}</div>
                    </td>
                    <td>${r.gl ? `${esc(r.gl.display)} <span style="color:var(--muted);font-size:11.5px">${esc(r.gl.vendor_name)}</span>` : '—'}</td>
                    ${r.gl ? renderScoreCell(r.gl, r.key, state.metricMeta) : '<td class="num-col"><span class="score-missing">—</span></td>'}
                    <td>${r.cn ? `${esc(r.cn.display)} <span style="color:var(--muted);font-size:11.5px">${esc(r.cn.vendor_name)}</span>` : '—'}</td>
                    ${r.cn ? renderScoreCell(r.cn, r.key, state.metricMeta) : '<td class="num-col"><span class="score-missing">—</span></td>'}
                    <td class="num-col num ${gapCls}" style="white-space:nowrap">${esc(fmtSignedRawDiff(diff, r.unit))}</td>
                    <td style="font-size:12px;color:var(--ink-secondary);white-space:nowrap">${esc(r.gapInfo.shortSub)}</td>
                    <td>${verdict}</td>
                  </tr>
                `;
              }).join('')}
            </tbody>
          </table>
        </div>
        ${renderAttributionFooter(state.meta)}
      </div>
    `;
  }).join('');

  // 图 1 数据：仅 0–100 指数与 % 准确率（有真实零点）
  const absRows = rows
    .filter((r) => (r.unit === 'idx' || r.unit === '%') && r.gVal != null && r.cVal != null)
    .reverse();
  const absHeight = Math.max(380, absRows.length * 40 + 78);

  // 图 2 数据：仅 LMArena Elo（Bradley-Terry 预期胜率）
  const eloRows = rows
    .filter((r) => r.unit === 'elo' && r.gVal != null && r.cVal != null && r.gapInfo.winPct != null)
    .reverse();
  const eloHeight = Math.max(320, eloRows.length * 40 + 78);

  root.innerHTML = `
    <div class="view-head">
      <div>
        <h1>国内外真实差距</h1>
        <p class="view-desc">按统计量纲分治衡量国内榜首 vs 国外榜首的真实差距，拒绝无零点分数直接相除的错觉。</p>
      </div>
    </div>

    <div class="compare-grid">${tilesHtml}</div>

    <details class="collapse-note">
      <summary>为什么分三把尺子衡量差距？（百分制 / Elo 胜率 / ECI 追赶月数说明）▾</summary>
      <div class="collapse-note-body">
        <div class="scale-guide-grid" style="margin:4px 0 0">
          <div class="scale-card">
            <strong>① 百分制指数 / 准确率（0–100 / %）</strong>
            <p style="margin:0">有真实零点。既看<strong>绝对分差 / 百分点 (pp)</strong>，也看<strong>达国外榜首的百分比</strong>。</p>
          </div>
          <div class="scale-card">
            <strong>② 真人盲测分（LMArena Elo）</strong>
            <p style="margin:0">无零点。用官方 400 分制对数公式换算为<strong>匿名盲测预期胜率</strong>（50%:50% 为均势）。</p>
          </div>
          <div class="scale-card">
            <strong>③ 跨代能力指数（Epoch ECI）</strong>
            <p style="margin:0">无零点（20 点 ≈ 1 代）。客观读法是看<strong>代际跨度</strong>与<strong>国外前沿追赶月数</strong>。</p>
          </div>
        </div>
      </div>
    </details>

    <div class="dual-chart-grid">
      <div class="panel" style="margin-bottom:0">
        <div class="panel-head">
          <h2>图 1：客观准确率与行业指数 · 国内外榜首真实水位（0–100 原始刻度）</h2>
          <span class="panel-sub">仅纳入有真实零点的 AA 指数与 Epoch % 指标（含 LMArena Agent 成功率）</span>
        </div>
        <div class="chart-box" id="cmp-abs-chart" style="height:${absHeight}px"></div>
      </div>

      <div class="panel" style="margin-bottom:0">
        <div class="panel-head">
          <h2>图 2：LMArena 真人盲测 · 国内榜首对阵国外榜首的预期胜率</h2>
          <span class="panel-sub">基于官方 Bradley-Terry 400 分制公式；50% 竖线为五五开均势，淡带（47.1%–52.9%）约 ±20 Elo 接近打平区</span>
        </div>
        <div class="chart-box" id="cmp-elo-chart" style="height:${eloHeight}px"></div>
      </div>
    </div>

    ${tableSections}

    <div class="placeholder-note">
      <strong>历史差距趋势曲线（P2 待启用）：</strong>当前为首期快照。本地 <code>data/raw/&lt;source&gt;/&lt;date&gt;.json</code> 已按日期留档；接入定时抓取并积累多日快照后，此处将自动绘制“中美头部差距随时间收敛/拉开曲线”。
    </div>
  `;

  const colors = getThemeColors();
  const makeAxisLabel = () => ({
    color: colors.ink,
    lineHeight: 14,
    formatter: (val) => {
      const [zh, en] = String(val).split('\n');
      return `{zh|${zh}}\n{en|${en || ''}}`;
    },
    rich: {
      zh: { color: colors.ink, fontSize: 12, fontWeight: 600, align: 'right' },
      en: { color: colors.muted, fontSize: 10, fontWeight: 400, align: 'right', padding: [1, 0, 0, 0] },
    },
  });

  // 渲染图 1：0–100 真实水位双条对比图
  const absChart = initChart(document.getElementById('cmp-abs-chart'));
  absChart?.setOption({
    backgroundColor: 'transparent',
    legend: { top: 0, right: 16, textStyle: { color: colors.ink, fontSize: 12 } },
    tooltip: {
      trigger: 'axis',
      axisPointer: { type: 'shadow' },
      backgroundColor: colors.surface,
      borderColor: colors.border,
      textStyle: { color: colors.ink, fontSize: 12 },
      formatter: (params) => {
        const d = absRows[params[0].dataIndex];
        return `<strong>${esc(d.zh)}</strong><br/><span style="color:${colors.muted};font-size:11px">${esc(d.srcEn)}</span><br/>` +
          `国外第一：${esc(d.gl.display)} (<b>${d.gVal}${d.unit === '%' ? '%' : ''}</b>)<br/>` +
          `国内第一：${esc(d.cn.display)} (<b>${d.cVal}${d.unit === '%' ? '%' : ''}</b>)<br/>` +
          `${esc(d.gapInfo.headline)} · ${esc(d.gapInfo.shortSub)}`;
      },
    },
    grid: { left: 215, right: 130, top: 34, bottom: 32 },
    xAxis: {
      type: 'value',
      min: 0,
      max: 100,
      axisLabel: { color: colors.muted },
      splitLine: { lineStyle: { color: colors.border, type: 'dashed' } },
    },
    yAxis: {
      type: 'category',
      data: absRows.map((d) => `${d.zh}\n${d.srcEn}`),
      axisLabel: makeAxisLabel(),
      axisLine: { lineStyle: { color: colors.border } },
    },
    series: [
      {
        name: '国外第一',
        type: 'bar',
        barMaxWidth: 11,
        barGap: '15%',
        itemStyle: { color: colors.global, borderRadius: [0, 3, 3, 0] },
        data: absRows.map((d) => d.gVal),
      },
      {
        name: '国内第一',
        type: 'bar',
        barMaxWidth: 11,
        itemStyle: { color: colors.cn, borderRadius: [0, 3, 3, 0] },
        data: absRows.map((d) => d.cVal),
        label: {
          show: true,
          position: 'right',
          distance: 8,
          fontSize: 10.5,
          color: colors.muted,
          formatter: (p) => {
            const d = absRows[p.dataIndex];
            const raw = fmtSignedRawDiff(d.gapInfo.diff, d.unit);
            return `${raw} (${d.gapInfo.attainPct}%)`;
          },
        },
      },
    ],
  });

  // 渲染图 2：LMArena 盲测预期胜率（50% 为均势）
  const eloChart = initChart(document.getElementById('cmp-elo-chart'));
  eloChart?.setOption({
    backgroundColor: 'transparent',
    tooltip: {
      trigger: 'axis',
      axisPointer: { type: 'shadow' },
      backgroundColor: colors.surface,
      borderColor: colors.border,
      textStyle: { color: colors.ink, fontSize: 12 },
      formatter: (params) => {
        const d = eloRows[params[0].dataIndex];
        return `<strong>${esc(d.zh)}</strong><br/><span style="color:${colors.muted};font-size:11px">${esc(d.srcEn)}</span><br/>` +
          `国内第一：${esc(d.cn.display)} (<b>${d.cVal} Elo</b>)<br/>` +
          `国外第一：${esc(d.gl.display)} (<b>${d.gVal} Elo</b>)<br/>` +
          `${esc(d.gapInfo.headline)}<br/>${esc(d.gapInfo.subline)}`;
      },
    },
    grid: { left: 215, right: 145, top: 28, bottom: 36 },
    xAxis: {
      type: 'value',
      min: 20,
      max: 80,
      axisLabel: { color: colors.muted, formatter: '{value}%' },
      splitLine: { lineStyle: { color: colors.border, type: 'dashed' } },
    },
    yAxis: {
      type: 'category',
      data: eloRows.map((d) => `${d.zh}\n${d.srcEn}`),
      axisLabel: makeAxisLabel(),
      axisLine: { lineStyle: { color: colors.border } },
    },
    series: [{
      type: 'bar',
      barMaxWidth: 16,
      data: eloRows.map((d) => ({
        value: d.gapInfo.winPct,
        itemStyle: {
          color: d.gapInfo.winPct >= 50 ? colors.cn : colors.global,
          borderRadius: [0, 3, 3, 0],
        },
      })),
      markArea: {
        silent: true,
        itemStyle: { color: colors.accent, opacity: 0.08 },
        data: [[{ xAxis: 47.1 }, { xAxis: 52.9 }]],
      },
      markLine: {
        symbol: 'none',
        label: { formatter: '50% 均势', color: colors.ink, fontSize: 11, position: 'end' },
        lineStyle: { color: colors.accent, type: 'solid', width: 1.5 },
        data: [{ xAxis: 50 }],
      },
      label: {
        show: true,
        position: 'right',
        distance: 8,
        fontSize: 10.5,
        color: colors.ink,
        formatter: (p) => {
          const d = eloRows[p.dataIndex];
          const sign = d.gapInfo.diff > 0 ? '+' : '';
          return `${d.gapInfo.winPct}% (${sign}${d.gapInfo.diff})`;
        },
      },
    }],
  });
}
