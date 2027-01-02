import {
  esc, fmtCtx, fmtPrice, metricShortNote, metricSrcEn, metricZh,
  renderAttributionFooter, renderHelpBtn, renderTierBadges,
} from '../utils.js';

let activeId = null;

function formatEvidenceChip(e, metricMeta) {
  const zh = e.zh || metricZh(metricMeta, e.key);
  const srcEn = (e.src && e.en) ? `${e.src} · ${e.en}` : metricSrcEn(metricMeta, e.key);
  return `<span class="evidence-chip">${esc(zh)}${srcEn ? ` <span class="m-en">${esc(srcEn)}</span>` : ''}：<b>${esc(e.display)}</b></span>`;
}

function renderPickCard(roleLabel, cls, pick, emptyText, metricMeta) {
  if (!pick) {
    return `
      <div class="pick-card ${cls}">
        <div class="pick-role">${esc(roleLabel)}</div>
        <div style="color:var(--muted);font-size:13px;padding:12px 0">${esc(emptyText)}</div>
      </div>
    `;
  }
  return `
    <div class="pick-card ${cls}">
      <div class="pick-role">${esc(roleLabel)}</div>
      <div class="pick-title">${esc(pick.display)}</div>
      <div class="pick-sub">
        <span>${esc(pick.vendor_name)}</span>
        <span class="badge ${pick.region === 'CN' ? 'badge-cn' : 'badge-global'}">${pick.region === 'CN' ? '国内' : '国外'}</span>
        ${pick.open_weights ? '<span class="badge badge-open">开源</span>' : ''}
        ${pick.tier?.includes('flash') ? '<span class="badge badge-flash">Flash</span>' : ''}
      </div>
      <div class="pick-score">
        场景归一化得分：<strong>${pick.score}</strong> / 100
        · 指标覆盖 ${pick.coverage}%
        · 混合价 ${esc(fmtPrice(pick.price_blended))}/M
        · 上下文 ${esc(fmtCtx(pick.context_length))}
      </div>
      <div class="evidence-list">
        ${(pick.evidence || []).map((e) => formatEvidenceChip(e, metricMeta)).join('')}
      </div>
    </div>
  `;
}

export function renderScenariosView(root, state) {
  const list = state.scenarios?.scenarios || [];
  if (!activeId && list.length) activeId = list[0].id;

  const render = () => {
    const sc = list.find((s) => s.id === activeId) || list[0];
    if (!sc) {
      root.innerHTML = '<div class="placeholder-note">暂无场景配置。</div>';
      return;
    }

    const metricCardsHtml = sc.metrics.map((m) => {
      const zh = m.zh || metricZh(state.metricMeta, m.key);
      const srcEn = (m.src && m.en) ? `${m.src} · ${m.en}` : metricSrcEn(state.metricMeta, m.key);
      const note = m.short_note || metricShortNote(state.metricMeta, m.key);
      return `
        <div class="sc-metric-item">
          <div class="sc-metric-item-top">
            <span>${esc(zh)}${renderHelpBtn(m.key)}</span>
            <span class="sc-weight">权重 ${m.weight}%</span>
          </div>
          <div class="th-en" style="max-width:none;margin-top:0">${esc(srcEn)}</div>
          <div class="row-short-note">${esc(note)}</div>
        </div>
      `;
    }).join('');

    const candRows = (sc.top_candidates || []).map((c, i) => `
      <tr>
        <td class="num" style="color:var(--muted);width:36px">${i + 1}</td>
        <td class="model-cell">
          <div class="model-name">${esc(c.display)}</div>
          <div class="model-sub">
            <span>${esc(c.vendor_name)}</span>
            ${renderTierBadges({ region: c.region, is_flash: c.tier?.includes('flash'), open_weights: c.open_weights })}
          </div>
        </td>
        <td class="num-col num" style="font-weight:700">${c.score}</td>
        <td class="num-col num">${c.coverage}%</td>
        <td>
          <div class="evidence-list">
            ${(c.evidence || []).map((e) => formatEvidenceChip(e, state.metricMeta)).join('')}
          </div>
        </td>
        <td class="num-col num">${esc(fmtPrice(c.price_blended))}</td>
      </tr>
    `).join('');

    root.innerHTML = `
      <div class="view-head" style="margin-bottom:12px;padding-bottom:10px">
        <div>
          <h1>财税与咨询场景选型</h1>
          <p class="view-desc">选择业务场景直接查看国外最佳、国内最佳与开源可私有化最佳；右侧可直接向问答助手追问。</p>
        </div>
      </div>

      <div class="sc-tabs">
        ${list.map((s) => `<button type="button" class="sc-btn ${s.id === sc.id ? 'active' : ''}" data-sc="${esc(s.id)}">${esc(s.name)}</button>`).join('')}
      </div>

      <div style="margin-bottom:12px">
        <h2 style="margin:0 0 3px;font-size:17px">${esc(sc.name)}</h2>
        <p style="margin:0;color:var(--muted);font-size:13px">${esc(sc.summary)}</p>
      </div>

      <div class="picks-grid">
        ${renderPickCard(
          '国外最佳', '',
          sc.picks?.global,
          sc.filter_mode === 'cn_or_open' ? '本场景限定国内模型或开源权重模型，不推荐境外闭源 API。' : '当前数据不足以评出。',
          state.metricMeta
        )}
        ${renderPickCard('国内最佳', 'cn', sc.picks?.cn, '当前国际榜单对国内模型此场景覆盖不足。', state.metricMeta)}
        ${renderPickCard('开源可私有化最佳', 'open', sc.picks?.open, '当前开源权重模型此场景数据不足。', state.metricMeta)}
      </div>

      ${sc.tip ? `<div class="sc-tip"><strong>落地建议：</strong>${esc(sc.tip)}</div>` : ''}

      <details class="collapse-note">
        <summary>查看本场景 ${sc.metrics.length} 项评分权重与合规提示 ▾</summary>
        <div class="collapse-note-body">
          <div class="sc-metric-list" style="margin-top:4px">${metricCardsHtml}</div>
          <div class="disclaimer-bar" role="alert" style="margin:8px 0 0">
            <strong>合规提示：</strong>${esc(state.scenarios?.disclaimer || '')}
          </div>
        </div>
      </details>

      <div class="panel">
        <div class="panel-head">
          <h2>本场景前 8 候选模型及数据依据</h2>
          <span class="panel-sub">得分已含轻度覆盖率系数（避免仅靠单项虚高反超全能模型）</span>
        </div>
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>#</th>
                <th><div class="th-zh">模型 / 厂商</div></th>
                <th class="num-col"><div class="th-zh">场景分</div></th>
                <th class="num-col"><div class="th-zh">覆盖率</div></th>
                <th><div class="th-zh">数据依据</div><div class="th-en">中文 · 来源 · 原榜单英文名</div></th>
                <th class="num-col"><div class="th-zh">${esc(metricZh(state.metricMeta, 'price_blended'))}${renderHelpBtn('price_blended')}</div><div class="th-en">${esc(metricSrcEn(state.metricMeta, 'price_blended'))}</div></th>
              </tr>
            </thead>
            <tbody>${candRows}</tbody>
          </table>
        </div>
        ${renderAttributionFooter(state.meta, '场景分仅由上述权重实时计算，配置位于 content/scenarios.yaml，可按团队实测偏好调整。')}
      </div>
    `;

    root.querySelectorAll('[data-sc]').forEach((b) => b.addEventListener('click', () => { activeId = b.dataset.sc; render(); }));
  };

  render();
}
