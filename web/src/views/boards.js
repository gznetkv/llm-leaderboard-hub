import { esc, formatUnitLabel } from '../utils.js';

const SRC_ORDER = ['AA', 'LMArena', 'Epoch', 'OpenRouter'];
const SRC_TITLES = {
  AA: 'Artificial Analysis（AA）综合与行业指数',
  LMArena: 'LMArena 真人盲测（竞技场与切片）',
  Epoch: 'Epoch AI 硬基准与跨代指数',
  OpenRouter: 'OpenRouter 目录、定价与容量',
};

const EXTERNAL_BOARDS = [
  { name: 'SuperCLUE / 司南 OpenCompass', focus: '中文语境与国内闭源模型（豆包/文心/混元/讯飞等）全覆盖', status: '规划 P3 半自动月更（无免鉴权公开 API）' },
  { name: 'LiveBench / LiveCodeBench', focus: '每月滚动出新题的抗污染综合与编程推理榜', status: '未自动接入（网页改版脆弱，可按需补）' },
  { name: 'BFCL (Berkeley Function Calling)', focus: '专门测大模型工具调用与函数参数拼装准确度', status: '未接入（Agent 开发可参考原站）' },
  { name: 'OSWorld / WebArena', focus: '真实电脑桌面 GUI 与浏览器多步操作成功率', status: '未接入（前沿研究类评测）' },
  { name: 'ARC-AGI-2', focus: '极少样本抽象图形与流体智力推理基准', status: '未接入（非典型日常办公任务）' },
];

export function renderBoardsView(root, state) {
  const tips = state.boards?.reading_tips || [];
  const boards = state.boards?.boards || [];
  const metricEntries = Object.entries(state.metricMeta || {});
  const capCount = metricEntries.filter(([, m]) => m.src !== 'OpenRouter').length;

  const glossaryRows = SRC_ORDER.map((src) => {
    const items = metricEntries.filter(([, m]) => m.src === src);
    if (!items.length) return '';
    return `
      <tr class="glossary-group-row">
        <td colspan="6" style="background:var(--surface-subtle);font-weight:700;font-size:12.5px;color:var(--ink-secondary)">
          ${esc(SRC_TITLES[src] || src)}（${items.length} 项）
        </td>
      </tr>
      ${items.map(([, m]) => `
        <tr>
          <td style="font-weight:600;color:var(--ink);white-space:nowrap">${esc(m.zh || m.label)}</td>
          <td style="color:var(--ink-secondary);white-space:nowrap">${esc(m.en || '—')}</td>
          <td><span class="badge ${m.src === 'AA' ? 'badge-global' : (m.src === 'LMArena' ? 'badge-cn' : 'badge-flagship')}">${esc(m.src)}</span></td>
          <td style="font-size:12px;color:var(--ink-secondary);min-width:210px">
            <strong style="color:var(--ink)">${esc(formatUnitLabel(m.unit))}</strong> · ${esc(m.scale_guide || '—')}
          </td>
          <td style="font-size:12.2px;color:var(--ink-secondary);min-width:250px">${esc(m.detail_zh || m.desc_zh || '—')}</td>
          <td style="white-space:nowrap"><a href="${esc(m.url || '#')}" target="_blank" rel="noopener noreferrer">原榜单</a></td>
        </tr>
      `).join('')}
    `;
  }).join('');

  root.innerHTML = `
    <div class="view-head">
      <div>
        <h1>榜单百科与读数常识</h1>
        <p class="view-desc">先看“全球大模型评测全景”和读数常识，再按需查下面 <strong>${metricEntries.length} 项指标（含 ${capCount} 项能力榜单 + 2 项价格/容量）</strong>的详细说明与量纲标尺。</p>
      </div>
    </div>

    <div class="panorama-panel">
      <h2>全球大模型评测全景：一共只有 5 个榜单吗？</h2>
      <p style="margin:0;color:var(--ink-secondary);font-size:13px">
        不是的。全球大模型评测远不止 5 个——之前首页默认只露出最核心的 8 列和 5 个快捷排序按钮，容易让人误以为只有 5 个。
        实际上本站已从 4 个数据源自动抓取了 <strong>${capCount} 项细分能力榜单 + 2 项成本/容量指标</strong>（回到「<a href="#/top">顶尖对决</a>」即可切换 5 大维度列组看全）。
      </p>
      <div class="panorama-grid">
        <div class="panorama-box">
          <strong>流派一：真人盲测投票派（LMArena · 本站 18 项）</strong>
          测“真实用户匿名用起来更喜欢谁”。包括文本总榜、风格控制、中文/编程/数学/商业财会/法律政务切片，以及独立的网页开发、视觉/OCR、长文档、Agent、联网搜索榜。
        </div>
        <div class="panorama-box">
          <strong>流派二：独立综合与行业实测派（AA · 本站 11 项）</strong>
          Artificial Analysis 在统一环境中独立复测 pass@1 首次答对率，覆盖综合智能、编码智能体，以及财会、法律、战略运营、经济、工程、多语言、医疗、安全等专业行业指数。
        </div>
        <div class="panorama-box">
          <strong>流派三：学术极限硬基准派（Epoch AI · 本站 7 项）</strong>
          汇总并维护博士级科学问答、未公开研究级数学、真实 GitHub 修 Bug、抗幻觉冷门事实问答、Linux 终端任务，并用 ECI（IRT）拟合出可跨代比较的长期能力尺子。
        </div>
      </div>
      <div class="table-wrap" style="margin-top:10px;border:1px solid var(--border);border-radius:var(--radius-sm)">
        <table class="data-table">
          <thead>
            <tr>
              <th><div class="th-zh">业界常见但本站暂未自动接入的榜单</div></th>
              <th><div class="th-zh">它侧重测什么</div></th>
              <th><div class="th-zh">本站当前状态</div></th>
            </tr>
          </thead>
          <tbody>
            ${EXTERNAL_BOARDS.map((x) => `
              <tr>
                <td style="font-weight:600;white-space:nowrap">${esc(x.name)}</td>
                <td style="color:var(--ink-secondary)">${esc(x.focus)}</td>
                <td style="color:var(--muted);font-size:12px">${esc(x.status)}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    </div>

    <div class="tips-grid">
      ${tips.map((t) => `
        <div class="tip-card">
          <h3>${esc(t.title)}</h3>
          <p>${esc(t.body)}</p>
        </div>
      `).join('')}
    </div>

    <div class="panel">
      <div class="panel-head">
        <h2>指标中英文对照与详细释义表（共 ${metricEntries.length} 项）</h2>
        <span class="panel-sub">全站所有表头、? 弹层、解读条、图表与场景依据均统一取自此真源</span>
      </div>
      <div class="table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th><div class="th-zh">中文名</div></th>
              <th><div class="th-zh">原榜单英文名</div></th>
              <th><div class="th-zh">来源</div></th>
              <th><div class="th-zh">量纲与读数标尺</div></th>
              <th><div class="th-zh">具体测什么</div></th>
              <th><div class="th-zh">原榜单</div></th>
            </tr>
          </thead>
          <tbody>${glossaryRows}</tbody>
        </table>
      </div>
    </div>

    <div class="boards-grid">
      ${boards.map((b) => `
        <article class="board-card">
          <div class="board-card-head">
            <div>
              <h3>${esc(b.name)}</h3>
              <div class="board-meta">${esc(b.maintainer)} · 方法：${esc(b.method_type)} · 更新：${esc(b.update_freq)}</div>
            </div>
            <div style="white-space:nowrap;font-size:12px">
              <a href="${esc(b.url)}" target="_blank" rel="noopener noreferrer">原榜单</a>
              ${b.dataset_url ? ` / <a href="${esc(b.dataset_url)}" target="_blank" rel="noopener noreferrer">数据集</a>` : ''}
            </div>
          </div>

          <div class="board-sec">
            <h4>测什么</h4>
            <ul>${(b.measures || []).map((x) => `<li>${esc(x)}</li>`).join('')}</ul>
          </div>

          <div class="board-sec">
            <h4>偏向与盲点</h4>
            <ul>${(b.bias_and_blindspots || []).map((x) => `<li>${esc(x)}</li>`).join('')}</ul>
          </div>

          <div class="board-sec">
            <h4>怎么读数</h4>
            <ul>${(b.how_to_read || []).map((x) => `<li>${esc(x)}</li>`).join('')}</ul>
          </div>

          <div class="board-access">${esc(b.access_note || '')}</div>
        </article>
      `).join('')}
    </div>
  `;
}
