import {
  esc, fmtCtx, fmtPrice, metricShortNote, metricSrcEn, metricZh,
  renderAttributionFooter, renderHelpBtn, renderTierBadges,
} from '../utils.js';

const LOCAL_MAP_STORAGE_KEY = 'llmhub-local-project-map';
const IS_LOCAL = ['localhost', '127.0.0.1'].includes(location.hostname);

let activeId = null;
let regionScope = 'all'; // 'all' | 'CN' | 'Global'
let localMapData = null;
let localMapChecked = false;

function loadStoredLocalMap() {
  try {
    const raw = localStorage.getItem(LOCAL_MAP_STORAGE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

async function ensureLocalMapLoaded(onLoaded) {
  if (localMapChecked) return;
  localMapChecked = true;
  const stored = loadStoredLocalMap();
  if (stored?.mappings) {
    localMapData = stored;
    onLoaded();
    return;
  }
  // 仅在本机预览环境自动静默尝试读取未入库的本地专属映射文件，公网零请求、零 404
  if (IS_LOCAL) {
    try {
      const resp = await fetch('./data/tai_mapping.local.json', { cache: 'no-store' });
      if (resp.ok) {
        const json = await resp.json();
        if (json?.mappings) {
          localMapData = json;
          onLoaded();
        }
      }
    } catch {}
  }
}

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

function renderLocalMappingCard(scId) {
  const entry = localMapData?.mappings?.[scId];
  if (!entry?.projects?.length) return '';
  return `
    <div class="tai-map-card">
      <div class="tai-map-head">
        <strong>适配内部项目参考</strong>
        <span class="tai-local-pill">${esc(localMapData.label || '仅本地可见 · 未入公网')}</span>
      </div>
      <div class="tai-map-list">
        ${entry.projects.map((p) => `
          <div class="tai-map-item">
            <div class="tai-map-title">
              <span class="tai-proj-name">${esc(p.name)}</span>
              ${p.role ? `<span class="badge badge-flagship">${esc(p.role)}</span>` : ''}
            </div>
            <div class="tai-proj-fit">${esc(p.fit)}</div>
          </div>
        `).join('')}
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

    const byReg = sc.picks_by_region || {};
    let pickCardsHtml = '';
    if (regionScope === 'all') {
      pickCardsHtml = `
        ${renderPickCard(
          '国外最佳', '',
          sc.picks?.global,
          sc.filter_mode === 'cn_or_open' ? '本场景限定国内模型或开源权重模型，不推荐境外闭源 API。' : '当前数据不足以评出。',
          state.metricMeta
        )}
        ${renderPickCard('国内最佳', 'cn', sc.picks?.cn, '当前国际榜单对国内模型此场景覆盖不足。', state.metricMeta)}
        ${renderPickCard('开源可私有化最佳', 'open', sc.picks?.open, '当前开源权重模型此场景数据不足。', state.metricMeta)}
      `;
    } else if (regionScope === 'CN') {
      const cnPicks = byReg.CN || {};
      pickCardsHtml = `
        ${renderPickCard('国内旗舰最佳', 'cn', cnPicks.flagship || sc.picks?.cn, '当前国内旗舰模型此场景覆盖不足。', state.metricMeta)}
        ${renderPickCard('国内 Flash 性价比最佳', 'flash', cnPicks.flash, '当前国内 Flash 模型此场景覆盖不足。', state.metricMeta)}
        ${renderPickCard('国内开源可私有化最佳', 'open', cnPicks.open, '当前国内开源模型此场景覆盖不足。', state.metricMeta)}
      `;
    } else {
      const glPicks = byReg.Global || {};
      pickCardsHtml = `
        ${renderPickCard(
          '国外旗舰最佳', '',
          glPicks.flagship,
          sc.filter_mode === 'cn_or_open' ? '本场景限定国内或开源模型，不推荐境外闭源 API。' : '当前国外旗舰模型此场景覆盖不足。',
          state.metricMeta
        )}
        ${renderPickCard(
          '国外 Flash 性价比最佳', 'flash',
          glPicks.flash,
          sc.filter_mode === 'cn_or_open' ? '本场景限定国内或开源模型。' : '当前国外 Flash 模型此场景覆盖不足。',
          state.metricMeta
        )}
        ${renderPickCard('国外开源最佳', 'open', glPicks.open, '当前国外开源模型此场景覆盖不足。', state.metricMeta)}
      `;
    }

    const allCandidates = sc.top_candidates || [];
    const visibleCandidates = regionScope === 'all'
      ? allCandidates.slice(0, 10)
      : allCandidates.filter((c) => c.region === regionScope).slice(0, 10);

    const candRows = visibleCandidates.map((c, i) => `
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

    const scopeLabel = regionScope === 'all' ? '全量' : (regionScope === 'CN' ? '国内' : '国外');

    root.innerHTML = `
      <div class="view-head" style="margin-bottom:12px;padding-bottom:10px">
        <div>
          <h1>财税与咨询场景选型</h1>
          <p class="view-desc">覆盖 ${list.length} 类财税与咨询高频 AI 场景，支持按全量 / 国内 / 国外筛选最优模型；右侧可直接向问答助手追问。</p>
        </div>
        <div class="controls">
          <div class="seg-group" aria-label="选型地区范围">
            <button type="button" class="seg-btn ${regionScope === 'all' ? 'active' : ''}" data-scope="all">全量</button>
            <button type="button" class="seg-btn ${regionScope === 'CN' ? 'active' : ''}" data-scope="CN">国内</button>
            <button type="button" class="seg-btn ${regionScope === 'Global' ? 'active' : ''}" data-scope="Global">国外</button>
          </div>
        </div>
      </div>

      <div class="sc-tabs">
        ${list.map((s) => `<button type="button" class="sc-btn ${s.id === sc.id ? 'active' : ''}" data-sc="${esc(s.id)}">${esc(s.name)}</button>`).join('')}
      </div>

      <div style="margin-bottom:12px">
        <h2 style="margin:0 0 3px;font-size:17px">${esc(sc.name)}</h2>
        <p style="margin:0;color:var(--muted);font-size:13px">${esc(sc.summary)}</p>
      </div>

      <div class="picks-grid">${pickCardsHtml}</div>

      ${renderLocalMappingCard(sc.id)}

      ${sc.tip ? `<div class="sc-tip"><strong>落地建议：</strong>${esc(sc.tip)}</div>` : ''}

      <details class="collapse-note">
        <summary>查看本场景 ${sc.metrics.length} 项评分权重、合规提示与本地项目映射 ▾</summary>
        <div class="collapse-note-body">
          <div class="sc-metric-list" style="margin-top:4px">${metricCardsHtml}</div>
          <div class="disclaimer-bar" role="alert" style="margin:8px 0">
            <strong>合规提示：</strong>${esc(state.scenarios?.disclaimer || '')}
          </div>
          <div class="local-map-tools">
            <span style="color:var(--muted);font-size:11.8px">
              ${localMapData ? '已加载本地专属项目映射（仅存你本机浏览器，不上传服务器）' : '如需在公网版叠加显示内部项目映射，可导入本机 JSON（仅存你浏览器 localStorage，绝不上传）：'}
            </span>
            <div style="display:flex;gap:6px">
              <label class="theme-btn" style="cursor:pointer">
                导入本地映射 JSON
                <input id="local-map-file" type="file" accept=".json,application/json" style="display:none" />
              </label>
              ${localMapData ? '<button type="button" class="theme-btn" id="local-map-clear">清除本地映射</button>' : ''}
            </div>
          </div>
        </div>
      </details>

      <div class="panel">
        <div class="panel-head">
          <h2>本场景${scopeLabel}候选模型排行 Top ${visibleCandidates.length}</h2>
          <span class="panel-sub">场景归一化得分仅用于当前任务内排序，并非跨榜通用总分</span>
        </div>
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>#</th>
                <th><div class="th-zh">模型 / 厂商</div></th>
                <th class="num-col"><div class="th-zh">场景得分</div></th>
                <th class="num-col"><div class="th-zh">指标覆盖</div></th>
                <th><div class="th-zh">核心分项依据</div></th>
                <th class="num-col"><div class="th-zh">混合单价</div></th>
              </tr>
            </thead>
            <tbody>${candRows || '<tr><td colspan="6" style="padding:18px;color:var(--muted)">当前地区筛选下暂无满足指标覆盖要求的候选模型。</td></tr>'}</tbody>
          </table>
        </div>
        ${renderAttributionFooter(state.meta, '推荐仅作技术参考，涉及敏感业务请先通过所在机构合规与信息安全审查。')}
      </div>
    `;

    root.querySelectorAll('[data-sc]').forEach((b) => {
      b.addEventListener('click', () => { activeId = b.dataset.sc; render(); });
    });
    root.querySelectorAll('[data-scope]').forEach((b) => {
      b.addEventListener('click', () => { regionScope = b.dataset.scope; render(); });
    });
    root.querySelector('#local-map-file')?.addEventListener('change', async (e) => {
      const f = e.target.files?.[0];
      if (!f) return;
      try {
        const parsed = JSON.parse(await f.text());
        if (parsed?.mappings) {
          localMapData = parsed;
          localStorage.setItem(LOCAL_MAP_STORAGE_KEY, JSON.stringify(parsed));
          render();
        }
      } catch {}
    });
    root.querySelector('#local-map-clear')?.addEventListener('click', () => {
      localMapData = null;
      localStorage.removeItem(LOCAL_MAP_STORAGE_KEY);
      render();
    });
  };

  render();
  ensureLocalMapLoaded(render);
}
