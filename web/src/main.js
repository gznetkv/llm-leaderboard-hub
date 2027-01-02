import './styles.css';
import { disposeCharts } from './charts.js';
import { bindScorePopover, esc, fmtDate } from './utils.js';
import { mountAgentDrawer, toggleAgentDrawer } from './agent_drawer.js';
import { renderTopView } from './views/top.js';
import { renderCompareView } from './views/compare.js';
import { renderCnView } from './views/cn.js';
import { renderTiersView } from './views/tiers.js';
import { renderBoardsView } from './views/boards.js';
import { renderScenariosView } from './views/scenarios.js';

const ROUTES = [
  { hash: '#/top', label: '总览与榜单', render: renderTopView },
  { hash: '#/compare', label: '国内外差距', render: renderCompareView },
  { hash: '#/cn', label: '国内互比', render: renderCnView },
  { hash: '#/tiers', label: '旗舰 vs Flash', render: renderTiersView },
  { hash: '#/scenarios', label: '财税选型', render: renderScenariosView },
  { hash: '#/boards', label: '榜单百科', render: renderBoardsView },
];

const SRC_LABELS = {
  openrouter: { name: 'OpenRouter + AA 指数快照', url: 'https://openrouter.ai/models' },
  lmarena: { name: 'LMArena 数据集', url: 'https://lmarena.ai/' },
  epoch: { name: 'Epoch AI', url: 'https://epoch.ai/benchmarks/use-this-data' },
  aa: { name: 'AA 官方 v2 API', url: 'https://artificialanalysis.ai/' },
};

function applyTheme(theme) {
  document.documentElement.setAttribute('data-theme', theme);
  localStorage.setItem('llmhub-theme-v2', theme);
  const btn = document.getElementById('theme-toggle');
  if (btn) btn.textContent = theme === 'dark' ? '浅色' : '深色';
}

function initTheme() {
  const saved = localStorage.getItem('llmhub-theme-v2');
  applyTheme(saved || 'dark');
}

function renderChrome(state, currentHash) {
  const sources = state.meta?.sources || {};
  const srcEntries = Object.entries(SRC_LABELS);
  const okCount = srcEntries.filter(([k]) => (sources[k]?.status || 'missing') === 'ok').length;
  const staleItems = Object.entries(sources).filter(([, s]) => s.status === 'stale');
  const pills = srcEntries.map(([k, info]) => {
    const s = sources[k] || { status: 'missing' };
    const st = s.status || 'missing';
    const stText = st === 'ok' ? '正常' : (st === 'stale' ? '回退旧快照' : '未启用');
    return `<a class="health-row ${esc(st)}" href="${esc(info.url)}" target="_blank" rel="noopener noreferrer">
      <span><span class="src-dot" style="display:inline-block;margin-right:6px"></span>${esc(info.name)}</span>
      <span class="health-st">${stText}${s.count ? ` · ${s.count}` : ''}</span>
    </a>`;
  }).join('');

  const topbar = document.getElementById('topbar');
  topbar.innerHTML = `
    <div class="topbar-inner">
      <a href="#/top" class="brand">
        <span class="brand-mark" aria-hidden="true"><i></i><i></i><i></i></span>
        <span>大模型榜单观测台</span>
      </a>
      <nav class="nav-tabs" aria-label="主视图">
        ${ROUTES.map((r) => `<a class="nav-tab ${r.hash === currentHash ? 'active' : ''}" href="${r.hash}">${esc(r.label)}</a>`).join('')}
      </nav>
      <div class="topbar-meta">
        <div class="health-wrap">
          <button id="health-toggle" class="health-btn ${staleItems.length ? 'warn' : 'ok'}" type="button" aria-expanded="false" title="查看数据源同步状态">
            <span class="src-dot"></span>
            <span>${okCount}/${srcEntries.length} 源在线</span>
          </button>
          <div id="health-popover" class="health-popover hidden">
            <div class="health-pop-head">
              <strong>实时数据源同步</strong>
              <span>更新：${esc(fmtDate(state.meta?.generated_at))}</span>
            </div>
            <div class="health-pop-list">${pills}</div>
            <div class="health-pop-foot">已收录 ${state.meta?.models_total ?? 0} 模型 · ${state.meta?.vendors_total ?? 0} 厂商（国内 ${state.meta?.cn_vendors_total ?? 0} 家）</div>
          </div>
        </div>
        <button id="agent-open-btn" class="agent-nav-btn" type="button">问答助手</button>
        <button id="theme-toggle" class="theme-btn" type="button">浅色</button>
      </div>
    </div>
  `;
  const btn = document.getElementById('theme-toggle');
  const cur = document.documentElement.getAttribute('data-theme') || 'dark';
  btn.textContent = cur === 'dark' ? '浅色' : '深色';
  document.getElementById('agent-open-btn')?.addEventListener('click', () => toggleAgentDrawer());
  btn.addEventListener('click', () => {
    const next = (document.documentElement.getAttribute('data-theme') === 'dark') ? 'light' : 'dark';
    applyTheme(next);
    navigate(state);
  });

  const healthBtn = document.getElementById('health-toggle');
  const healthPop = document.getElementById('health-popover');
  healthBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    const hidden = healthPop?.classList.toggle('hidden');
    healthBtn.setAttribute('aria-expanded', String(!hidden));
  });
  if (!window.__healthDocCloseBound) {
    window.__healthDocCloseBound = true;
    document.addEventListener('click', (e) => {
      const pop = document.getElementById('health-popover');
      const hb = document.getElementById('health-toggle');
      if (pop && !pop.classList.contains('hidden') && !pop.contains(e.target) && !hb?.contains(e.target)) {
        pop.classList.add('hidden');
        hb?.setAttribute('aria-expanded', 'false');
      }
    });
  }

  // 仅在异常回退时才显示告警条，平时零噪音
  const banner = document.getElementById('status-banner');
  banner.innerHTML = staleItems.length
    ? `<div class="stale-alert">部分数据源在线抓取失败，已保留上次本地快照：${staleItems.map(([k, s]) => `${SRC_LABELS[k]?.name || k}（${esc(s.reason || 'stale')}）`).join('；')}</div>`
    : '';

  const footer = document.getElementById('footer');
  footer.innerHTML = `
    <div>
      <strong>声明与口径：</strong>本站仅聚合公开第三方评测结果与定价，不做加权篡改、不计算跨榜总分；所有数据归各自发布机构所有。
      财税与咨询场景推荐仅供参考，不构成任何机构政策或采购依据。
    </div>
    <div class="footer-links">
      <span>署名与来源：</span>
      <a href="https://artificialanalysis.ai/" target="_blank" rel="noopener noreferrer">Artificial Analysis</a>
      <a href="https://lmarena.ai/" target="_blank" rel="noopener noreferrer">LMArena (CC-BY)</a>
      <a href="https://huggingface.co/datasets/lmarena-ai/leaderboard-dataset" target="_blank" rel="noopener noreferrer">LMArena HF 数据集</a>
      <a href="https://epoch.ai/benchmarks/use-this-data" target="_blank" rel="noopener noreferrer">Epoch AI (CC BY)</a>
      <a href="https://openrouter.ai/models" target="_blank" rel="noopener noreferrer">OpenRouter</a>
    </div>
  `;
}

function navigate(state) {
  const hash = location.hash || '#/top';
  const route = ROUTES.find((r) => r.hash === hash) || ROUTES[0];
  renderChrome(state, route.hash);
  disposeCharts();
  const root = document.getElementById('view-root');
  route.render(root, state);
  mountAgentDrawer(state, route.hash);
}

async function bootstrap() {
  initTheme();
  const root = document.getElementById('view-root');
  root.innerHTML = '<div style="padding:40px 0;color:var(--muted)">正在加载榜单数据...</div>';
  try {
    // 一律使用相对路径 ./data/ 以兼容 GitHub Pages 子路径与 NAS 任意目录
    const [modelsData, meta, boards, scenarios] = await Promise.all([
      fetch('./data/models.json').then((r) => r.json()),
      fetch('./data/meta.json').then((r) => r.json()),
      fetch('./data/boards.json').then((r) => r.json()),
      fetch('./data/scenarios.json').then((r) => r.json()),
    ]);
    const state = {
      models: modelsData.models || [],
      metricMeta: modelsData.metric_meta || {},
      modelById: new Map((modelsData.models || []).map((m) => [m.id, m])),
      meta,
      boards,
      scenarios,
    };
    bindScorePopover(root, state);
    window.addEventListener('hashchange', () => navigate(state));
    if (!location.hash) location.hash = '#/top';
    navigate(state);
  } catch (err) {
    root.innerHTML = `<div class="stale-alert" style="margin:24px 0">加载数据失败：${esc(err?.message || err)}。请确认已运行 <code>python -m pipeline.build</code> 并通过 HTTP 服务访问（而非直接双击 file:// 打开）。</div>`;
  }
}

bootstrap();
