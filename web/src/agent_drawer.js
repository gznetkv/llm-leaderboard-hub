// 右侧并排停靠式 BYOK 问答助手面板（密钥仅存浏览器 localStorage，零后端）
// 支持：智谱标准/免费、智谱 Coding Plan、MiniMax 国内/国际、OpenRouter 免费 GLM、自定义端点；
// 内置 Base URL 可编辑、Bearer/Anthropic 路径智能清洗、「测试连接」诊断与 HTTP 200 错误/思考块解析。

import { buildSystemPrompt, VIEW_QUICK_PROMPTS } from './agent_context.js';
import { resizeCharts } from './charts.js';
import { esc } from './utils.js';

const CFG_KEY = 'llmhub-agent-cfg';
const IS_LOCAL = ['localhost', '127.0.0.1'].includes(location.hostname);

const PROVIDERS = {
  zhipu: {
    id: 'zhipu',
    label: '智谱标准/免费',
    shortLabel: '智谱标准/免费',
    baseUrl: IS_LOCAL ? '/proxy/bigmodel/api/paas/v4' : 'https://open.bigmodel.cn/api/paas/v4',
    realEndpointNote: IS_LOCAL
      ? '本机已启用同源代理 /proxy/bigmodel → open.bigmodel.cn（普通按量/免费 Key 专用）'
      : '公网纯静态站直连 open.bigmodel.cn 可能遇浏览器跨域拦截；若报错请切到「OpenRouter 免费 GLM」或「MiniMax」',
    keyPlaceholder: '粘贴智谱标准/免费 API Key',
    defaultModel: 'glm-4-flash-250414',
    models: [
      { id: 'glm-4-flash-250414', tag: '长期免费' },
      { id: 'glm-4.7-flash', tag: '官方免费' },
      { id: 'glm-z1-flash', tag: '免费思考' },
      { id: 'glm-4-air', tag: '均衡' },
      { id: 'glm-5.3-flash', tag: '按量' },
      { id: 'glm-5.4', tag: '旗舰' },
    ],
    getKeyUrl: 'https://open.bigmodel.cn/',
  },
  zhipu_coding: {
    id: 'zhipu_coding',
    label: '智谱 Coding Plan',
    shortLabel: '智谱 Coding Plan',
    baseUrl: IS_LOCAL ? '/proxy/bigmodel/api/coding/paas/v4' : 'https://open.bigmodel.cn/api/coding/paas/v4',
    realEndpointNote: IS_LOCAL
      ? '本机走 /proxy/bigmodel → open.bigmodel.cn/api/coding/paas/v4（智谱编程订阅套餐专用端点）'
      : '智谱 Coding Plan 专属端点；公网若遇 CORS 请改用 OpenRouter 或 MiniMax',
    keyPlaceholder: '粘贴智谱 Coding Plan API Key',
    defaultModel: 'GLM-4.7',
    models: [
      { id: 'GLM-4.7', tag: '主力' },
      { id: 'GLM-5.4', tag: '旗舰' },
      { id: 'GLM-5.3-Flash', tag: '高速' },
      { id: 'GLM-5.1', tag: '前代' },
      { id: 'GLM-4.5-Air', tag: '轻量' },
    ],
    getKeyUrl: 'https://open.bigmodel.cn/',
  },
  minimax_cn: {
    id: 'minimax_cn',
    label: 'MiniMax 国内',
    shortLabel: 'MiniMax 国内',
    baseUrl: 'https://api.minimaxi.com/v1',
    realEndpointNote: '支持浏览器原生跨域直连，同时支持按量 Key 与 sk-cp- Coding Plan Key',
    keyPlaceholder: '粘贴 MiniMax 国内站 API Key（含 sk-cp-）',
    defaultModel: 'MiniMax-M4',
    models: [
      { id: 'MiniMax-M4', tag: '旗舰' },
      { id: 'MiniMax-M4-Highspeed', tag: '高速' },
      { id: 'MiniMax-M3.1-Flash', tag: '轻量' },
      { id: 'MiniMax-M3', tag: '前代' },
      { id: 'MiniMax-M2.7', tag: '经典' },
      { id: 'MiniMax-M2.5', tag: '经典' },
    ],
    getKeyUrl: 'https://platform.minimaxi.com/',
  },
  minimax_io: {
    id: 'minimax_io',
    label: 'MiniMax 国际',
    shortLabel: 'MiniMax 国际',
    baseUrl: 'https://api.minimax.io/v1',
    realEndpointNote: '支持浏览器原生跨域直连（国际账号适用，含 sk-cp-）',
    keyPlaceholder: '粘贴 MiniMax 国际站 API Key',
    defaultModel: 'MiniMax-M4',
    models: [
      { id: 'MiniMax-M4', tag: '旗舰' },
      { id: 'MiniMax-M4-Highspeed', tag: '高速' },
      { id: 'MiniMax-M3.1-Flash', tag: '轻量' },
      { id: 'MiniMax-M3', tag: '前代' },
      { id: 'MiniMax-M2.7', tag: '经典' },
      { id: 'MiniMax-M2.5', tag: '经典' },
    ],
    getKeyUrl: 'https://platform.minimax.io/',
  },
  openrouter: {
    id: 'openrouter',
    label: 'OpenRouter 免费 GLM',
    shortLabel: 'OpenRouter 免费 GLM',
    baseUrl: 'https://openrouter.ai/api/v1',
    realEndpointNote: '支持浏览器原生跨域直连，免绑卡可 0 元调 z-ai/glm-5.3:free（1M 上下文）',
    keyPlaceholder: '粘贴 sk-or-v1-... API Key',
    defaultModel: 'z-ai/glm-5.3:free',
    models: [
      { id: 'z-ai/glm-5.3:free', tag: '0元免费·1M' },
      { id: '~z-ai/glm-latest:free', tag: '0元免费' },
      { id: 'minimax/minimax-m4', tag: '按量' },
      { id: 'z-ai/glm-5.4', tag: '按量' },
    ],
    getKeyUrl: 'https://openrouter.ai/settings/keys',
  },
  custom: {
    id: 'custom',
    label: '自定义',
    shortLabel: '自定义',
    baseUrl: '',
    realEndpointNote: '支持任意 OpenAI /chat/completions 兼容端点',
    keyPlaceholder: '粘贴对应服务商 API Key',
    defaultModel: '',
    models: [],
    getKeyUrl: '',
  },
};

const PROVIDER_ORDER = ['zhipu', 'zhipu_coding', 'minimax_cn', 'minimax_io', 'openrouter', 'custom'];

function loadConfig() {
  try {
    const raw = localStorage.getItem(CFG_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        provider: PROVIDERS[parsed.provider] ? parsed.provider : 'zhipu',
        profiles: parsed.profiles || {},
      };
    }
  } catch {}
  return { provider: 'zhipu', profiles: {} };
}

function saveConfig(cfgObj) {
  try {
    localStorage.setItem(CFG_KEY, JSON.stringify(cfgObj));
  } catch {}
}

function getProfile(cfgObj, pid) {
  const preset = PROVIDERS[pid] || PROVIDERS.zhipu;
  const saved = cfgObj.profiles[pid] || {};
  return {
    baseUrl: saved.baseUrl ? saved.baseUrl : preset.baseUrl,
    apiKey: saved.apiKey || '',
    model: saved.model ? saved.model : (preset.defaultModel || ''),
  };
}

function setProfile(cfgObj, pid, patch) {
  cfgObj.profiles[pid] = { ...(cfgObj.profiles[pid] || {}), ...patch };
  saveConfig(cfgObj);
}

/**
 * 智能清洗 API Key 与 Base URL：
 * - 去除误粘的 Bearer 前缀、首尾空格与引号；
 * - 去除 URL 末尾斜杠与重复的 /chat/completions；
 * - 自动把常见的 Anthropic 兼容路径转换成 OpenAI 兼容路径；
 * - 本机 dev/preview 下把 open.bigmodel.cn / api.z.ai 自动切到同源代理避开 CORS。
 */
function normalizeEndpointAndKey(rawBaseUrl, rawKey) {
  let key = String(rawKey || '').trim().replace(/^["']|["']$/g, '');
  key = key.replace(/^bearer\s+/i, '').trim();

  let url = String(rawBaseUrl || '').trim().replace(/^["']|["']$/g, '').replace(/\/+$/, '');
  url = url.replace(/\/chat\/completions$/i, '').replace(/\/+$/, '');

  const notices = [];
  if (/open\.bigmodel\.cn\/api\/anthropic/i.test(url)) {
    url = url.replace(/\/api\/anthropic.*$/i, '/api/coding/paas/v4');
    notices.push('已自动将智谱 Anthropic 路径转为 OpenAI 兼容路径 /api/coding/paas/v4');
  } else if (/api\.minimaxi\.com\/anthropic/i.test(url)) {
    url = 'https://api.minimaxi.com/v1';
    notices.push('已自动将 MiniMax Anthropic 路径转为 OpenAI 兼容路径 /v1');
  } else if (/api\.minimax\.io\/anthropic/i.test(url)) {
    url = 'https://api.minimax.io/v1';
    notices.push('已自动将 MiniMax Anthropic 路径转为 OpenAI 兼容路径 /v1');
  }

  let fetchBase = url;
  if (IS_LOCAL) {
    if (/^https?:\/\/open\.bigmodel\.cn\b/i.test(fetchBase)) {
      fetchBase = fetchBase.replace(/^https?:\/\/open\.bigmodel\.cn\b/i, '/proxy/bigmodel');
      notices.push('本机已自动走同源代理 /proxy/bigmodel 避开 CORS');
    } else if (/^https?:\/\/api\.z\.ai\b/i.test(fetchBase)) {
      fetchBase = fetchBase.replace(/^https?:\/\/api\.z\.ai\b/i, '/proxy/zai');
      notices.push('本机已自动走同源代理 /proxy/zai 避开 CORS');
    }
  }

  return {
    key,
    displayBaseUrl: url,
    endpoint: fetchBase ? `${fetchBase.replace(/\/+$/, '')}/chat/completions` : '',
    notices,
  };
}

function extractApiError(json) {
  if (!json || typeof json !== 'object') return '';
  if (json.error) {
    if (typeof json.error === 'string') return json.error;
    const code = json.error.code || json.error.type || '';
    const msg = json.error.message || JSON.stringify(json.error);
    return code ? `[${code}] ${msg}` : msg;
  }
  if (json.base_resp && json.base_resp.status_code && Number(json.base_resp.status_code) !== 0) {
    return `[${json.base_resp.status_code}] ${json.base_resp.status_msg || '服务商业务错误'}`;
  }
  return '';
}

function buildTroubleshootingTip(status, errMsg, providerId) {
  const low = String(errMsg || '').toLowerCase();
  if (status === 401 || status === 403 || low.includes('1004') || low.includes('unauthorized') || low.includes('invalid')) {
    if (providerId === 'zhipu') return '排查：若你买的是智谱 Coding Plan 订阅套餐，请切到「智谱 Coding Plan」标签（端点为 /api/coding/paas/v4）。';
    if (providerId === 'zhipu_coding') return '排查：若你拿的是智谱免费/按量 Key，请切到「智谱标准/免费」标签（端点为 /api/paas/v4）。';
    if (providerId === 'minimax_cn') return '排查：国际站 Key 请切到「MiniMax 国际」；也请检查是否复制完整无多余空格。';
    if (providerId === 'minimax_io') return '排查：国内站 Key 请切到「MiniMax 国内」。';
    return '排查：请核对 API Key 是否完整、是否已过期或选错了服务商区域。';
  }
  if (low.includes('model') || low.includes('1211') || low.includes('2013') || low.includes('not found') || low.includes('unsupported')) {
    return '排查：当前账号/套餐可能未开通该模型 ID，请尝试点击上方其他模型芯片（如 glm-4-flash-250414 / GLM-4.7 / MiniMax-M3 / MiniMax-M2.7）后重测。';
  }
  if (status === 429 || low.includes('1113') || low.includes('1302') || low.includes('balance') || low.includes('quota')) {
    return '排查：免费通道限流或账户余额/套餐额度不足，请稍后重试或切换免费模型芯片。';
  }
  return '';
}

function splitThinkTags(rawText) {
  const s = String(rawText || '');
  const thinks = [];
  const clean = s.replace(/<think>([\s\S]*?)<\/think>/gi, (_, inner) => {
    if (inner.trim()) thinks.push(inner.trim());
    return '';
  });
  // 流式未闭合 <think>
  const openIdx = clean.search(/<think>/i);
  if (openIdx >= 0) {
    const partialThink = clean.slice(openIdx + 7).trim();
    if (partialThink) thinks.push(partialThink);
    return { text: clean.slice(0, openIdx).trim(), think: thinks.join('\n') };
  }
  return { text: clean.trim(), think: thinks.join('\n') };
}

// 轻量安全 Markdown 渲染：先彻底 HTML 转义，再处理粗体、代码、标题、列表
function renderSafeMarkdown(md) {
  const safe = esc(md || '');
  const lines = safe.split('\n');
  const out = [];
  let inList = false;
  let inCode = false;
  let codeBuf = [];

  const inlineFmt = (s) => s
    .replace(/`([^`]+)`/g, '<code class="chat-code">$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');

  for (const rawLine of lines) {
    if (rawLine.trim().startsWith('```')) {
      if (inCode) {
        out.push(`<pre class="chat-pre"><code>${codeBuf.join('\n')}</code></pre>`);
        codeBuf = [];
        inCode = false;
      } else {
        if (inList) { out.push('</ul>'); inList = false; }
        inCode = true;
      }
      continue;
    }
    if (inCode) {
      codeBuf.push(rawLine);
      continue;
    }
    const line = rawLine.trim();
    if (!line) {
      if (inList) { out.push('</ul>'); inList = false; }
      continue;
    }
    if (/^#{1,4}\s+/.test(line)) {
      if (inList) { out.push('</ul>'); inList = false; }
      out.push(`<div class="chat-h">${inlineFmt(line.replace(/^#{1,4}\s+/, ''))}</div>`);
      continue;
    }
    if (/^[-*•]\s+/.test(line) || /^\d+\.\s+/.test(line)) {
      if (!inList) { out.push('<ul class="chat-ul">'); inList = true; }
      out.push(`<li>${inlineFmt(line.replace(/^(?:[-*•]|\d+\.)\s+/, ''))}</li>`);
      continue;
    }
    if (inList) { out.push('</ul>'); inList = false; }
    out.push(`<p class="chat-p">${inlineFmt(line)}</p>`);
  }
  if (inCode) out.push(`<pre class="chat-pre"><code>${codeBuf.join('\n')}</code></pre>`);
  if (inList) out.push('</ul>');
  return out.join('');
}

let drawerInitialized = false;
let isOpen = false;
let userToggled = false;
let settingsOpen = false;
let quickExpanded = true;
let justSavedTimer = null;
let justSavedVisible = false;
let settingsWarnText = '';
let testResult = null; // { ok: boolean, testing?: boolean, text: string, tip?: string, endpoint?: string }
let isStreaming = false;
let abortCtrl = null;
let messages = [];
let cfg = loadConfig();
let currentState = null;

function syncDockLayout({ shouldFocus = false, refreshContent = false } = {}) {
  const shell = document.getElementById('workspace-shell');
  const drawer = document.getElementById('agent-drawer');
  const openBtn = document.getElementById('agent-open-btn');
  if (shell) shell.classList.toggle('with-dock', isOpen);
  document.body.classList.toggle('dock-open', isOpen);
  if (drawer) drawer.classList.toggle('hidden', !isOpen);
  if (openBtn) {
    openBtn.textContent = isOpen ? '收起问答' : '问答助手';
    openBtn.classList.toggle('active', isOpen);
    openBtn.setAttribute('aria-expanded', String(isOpen));
  }
  if (isOpen) {
    if (refreshContent) {
      if (!getProfile(cfg, cfg.provider).apiKey && messages.length === 0) {
        settingsOpen = true;
      }
      syncViewMode();
    } else {
      refreshQuickPrompts();
    }
    if (shouldFocus) {
      if (settingsOpen) {
        drawer?.querySelector('#agent-apikey')?.focus();
      } else {
        drawer?.querySelector('#agent-input')?.focus();
      }
    }
  }
  requestAnimationFrame(() => resizeCharts());
  setTimeout(() => resizeCharts(), 80);
}

export function mountAgentDrawer(state, routeHash = '') {
  currentState = state;
  const hash = routeHash || location.hash || '#/top';
  const wasOpen = isOpen;

  if (!drawerInitialized) {
    const drawer = document.getElementById('agent-drawer');
    if (!drawer) return;
    drawerInitialized = true;
    settingsOpen = !getProfile(cfg, cfg.provider).apiKey;
    renderDrawer();
  }

  if (!userToggled && hash === '#/scenarios') {
    isOpen = true;
  }

  syncDockLayout({ shouldFocus: false, refreshContent: !wasOpen && isOpen });
}

export function toggleAgentDrawer(forceOpen) {
  userToggled = true;
  isOpen = typeof forceOpen === 'boolean' ? forceOpen : !isOpen;
  syncDockLayout({ shouldFocus: isOpen, refreshContent: isOpen });
}

function flashSaved() {
  justSavedVisible = true;
  if (justSavedTimer) clearTimeout(justSavedTimer);
  updateConnBar();
  justSavedTimer = setTimeout(() => {
    justSavedVisible = false;
    updateConnBar();
  }, 3500);
}

function updateConnBar() {
  const bar = document.getElementById('agent-conn-bar');
  if (!bar) return;
  const preset = PROVIDERS[cfg.provider];
  const prof = getProfile(cfg, cfg.provider);
  const ok = Boolean(prof.apiKey);

  let statusHtml;
  if (justSavedVisible && ok) {
    statusHtml = `<span class="conn-saved">✓ 已保存 · ${esc(preset.shortLabel)} · ${esc(prof.model || '未填模型')}</span>`;
  } else if (ok) {
    statusHtml = `<span class="src-dot" style="background:#16a34a;display:inline-block"></span><span>已就绪：${esc(preset.shortLabel)} · ${esc(prof.model || '未填模型')}</span>`;
  } else {
    statusHtml = `<span class="src-dot" style="background:var(--warn);display:inline-block"></span><span>未配置 API Key（${esc(preset.shortLabel)}）</span>`;
  }

  bar.innerHTML = `
    <div class="agent-conn-text">${statusHtml}</div>
    <button type="button" class="conn-toggle-btn" id="agent-conn-toggle">
      ${settingsOpen ? '返回对话' : (ok ? '修改设置' : '去配置')}
    </button>
  `;
  bar.querySelector('#agent-conn-toggle')?.addEventListener('click', () => {
    settingsWarnText = '';
    settingsOpen = !settingsOpen;
    syncViewMode();
    if (settingsOpen) {
      document.getElementById('agent-apikey')?.focus();
    } else {
      document.getElementById('agent-input')?.focus();
    }
  });
}

function syncViewMode() {
  const settingsPanel = document.getElementById('agent-settings-panel');
  const chatPanel = document.getElementById('agent-chat-panel');
  const clearBtn = document.getElementById('agent-btn-clear');

  if (settingsPanel) settingsPanel.classList.toggle('hidden', !settingsOpen);
  if (chatPanel) chatPanel.classList.toggle('hidden', settingsOpen);
  if (clearBtn) clearBtn.classList.toggle('hidden', settingsOpen);

  if (settingsOpen) {
    renderSettingsPanel();
  } else {
    refreshQuickPrompts();
    renderMessages();
  }
  updateConnBar();
}

export function refreshQuickPrompts() {
  const wrap = document.getElementById('agent-quick-wrap');
  if (!wrap) return;
  const hash = location.hash || '#/top';
  const prompts = VIEW_QUICK_PROMPTS[hash] || VIEW_QUICK_PROMPTS['#/top'];

  wrap.innerHTML = `
    <button type="button" class="agent-quick-toggle" id="agent-quick-toggle">
      <span>快捷提问（随当前页面切换）</span>
      <span>${quickExpanded ? '收起 ▴' : '展开 ▾'}</span>
    </button>
    <div class="agent-quick ${quickExpanded ? '' : 'hidden'}">
      ${prompts.map((p) => `<button type="button" class="agent-qchip" data-q="${esc(p)}">${esc(p)}</button>`).join('')}
    </div>
  `;

  wrap.querySelector('#agent-quick-toggle')?.addEventListener('click', () => {
    quickExpanded = !quickExpanded;
    refreshQuickPrompts();
  });

  wrap.querySelectorAll('[data-q]').forEach((b) => {
    b.addEventListener('click', () => {
      const inp = document.getElementById('agent-input');
      if (inp) inp.value = b.dataset.q;
      handleSend(b.dataset.q);
    });
  });
}

function collectCurrentSettingsPatch() {
  const keyInp = document.getElementById('agent-apikey');
  const modelInp = document.getElementById('agent-model');
  const baseInp = document.getElementById('agent-baseurl');
  const prof = getProfile(cfg, cfg.provider);
  const rawKey = keyInp ? keyInp.value : prof.apiKey;
  const rawBase = baseInp ? baseInp.value : prof.baseUrl;
  const model = modelInp ? modelInp.value.trim() : prof.model;
  const norm = normalizeEndpointAndKey(rawBase, rawKey);
  setProfile(cfg, cfg.provider, {
    apiKey: norm.key,
    baseUrl: norm.displayBaseUrl,
    model,
  });
  if (keyInp && keyInp.value !== norm.key) keyInp.value = norm.key;
  if (baseInp && baseInp.value !== norm.displayBaseUrl) baseInp.value = norm.displayBaseUrl;
  return { ...norm, model };
}

function saveSettingsAndEnterChat() {
  const norm = collectCurrentSettingsPatch();
  if (!norm.key) {
    settingsWarnText = '请先粘贴 API Key（也可点击「先看对话界面」暂不配置）。';
    renderSettingsPanel();
    document.getElementById('agent-apikey')?.focus();
    return;
  }
  if (!norm.endpoint || !norm.model) {
    settingsWarnText = '请补全 Base URL 与模型 ID 后再保存。';
    renderSettingsPanel();
    return;
  }
  settingsWarnText = '';
  settingsOpen = false;
  syncViewMode();
  flashSaved();
  document.getElementById('agent-input')?.focus();
}

async function runConnectionTest() {
  const norm = collectCurrentSettingsPatch();
  if (!norm.key) {
    testResult = { ok: false, text: '请先粘贴 API Key 再测试连接。' };
    renderSettingsPanel();
    document.getElementById('agent-apikey')?.focus();
    return;
  }
  if (!norm.endpoint || !norm.model) {
    testResult = { ok: false, text: '请补全 Base URL 与模型 ID。' };
    renderSettingsPanel();
    return;
  }

  testResult = { ok: false, testing: true, text: `正在测试 ${norm.endpoint}（模型：${norm.model}）...` };
  renderSettingsPanel();

  const headers = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${norm.key}`,
  };
  if (cfg.provider === 'openrouter') {
    headers['HTTP-Referer'] = location.origin || 'https://localhost';
    headers['X-Title'] = 'LLM Leaderboard Hub';
  }

  const t0 = performance.now();
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 15000);

  try {
    const resp = await fetch(norm.endpoint, {
      method: 'POST',
      headers,
      signal: ctrl.signal,
      body: JSON.stringify({
        model: norm.model,
        messages: [{ role: 'user', content: '请仅回复OK两个字母' }],
        max_tokens: 48,
        stream: false,
      }),
    });
    const ms = Math.round(performance.now() - t0);
    const rawText = await resp.text();
    let json = null;
    try { json = JSON.parse(rawText); } catch {}
    const apiErr = extractApiError(json);

    if (!resp.ok || apiErr) {
      const detail = apiErr || rawText.slice(0, 260) || `HTTP ${resp.status}`;
      testResult = {
        ok: false,
        text: `HTTP ${resp.status} · ${detail}`,
        endpoint: norm.endpoint,
        tip: buildTroubleshootingTip(resp.status, detail, cfg.provider),
      };
    } else {
      const msg = json?.choices?.[0]?.message;
      const content = splitThinkTags(msg?.content || '').text || msg?.reasoning_content?.slice(0, 40) || '(收到空回复，但接口已通)';
      const noticeTxt = norm.notices.length ? ` · ${norm.notices.join('；')}` : '';
      testResult = {
        ok: true,
        text: `✓ 连接成功（${ms} ms）· 返回："${content.slice(0, 40)}"${noticeTxt}`,
        endpoint: norm.endpoint,
      };
      updateConnBar();
    }
  } catch (err) {
    const isAbort = err?.name === 'AbortError';
    const isCorsLike = err instanceof TypeError && /fetch|network/i.test(err.message || '');
    let msg = isAbort ? '请求超时（超过 15 秒未响应）' : (err?.message || String(err));
    let tip = '';
    if (isCorsLike) {
      tip = cfg.provider.startsWith('zhipu')
        ? '排查：浏览器跨域拦截（CORS）或网络不可达。请确保在本机 preview/dev 打开，或切换至「OpenRouter 免费 GLM」/「MiniMax 国内」。'
        : '排查：网络不可达、代理拦截或该域名未开放浏览器 CORS 跨域访问。';
    }
    testResult = { ok: false, text: `连接失败：${msg}`, endpoint: norm.endpoint, tip };
  } finally {
    clearTimeout(timer);
    renderSettingsPanel();
  }
}

function renderSettingsPanel() {
  const panel = document.getElementById('agent-settings-panel');
  if (!panel) return;
  const preset = PROVIDERS[cfg.provider];
  const prof = getProfile(cfg, cfg.provider);

  const testHtml = testResult
    ? `<div class="agent-test-result ${testResult.testing ? 'testing' : (testResult.ok ? 'ok' : 'err')}">
        <div><strong>${esc(testResult.text)}</strong></div>
        ${testResult.endpoint ? `<div class="test-meta">请求地址：${esc(testResult.endpoint)}</div>` : ''}
        ${testResult.tip ? `<div class="test-tip">${esc(testResult.tip)}</div>` : ''}
      </div>`
    : '';

  panel.innerHTML = `
    <div class="agent-settings-body">
      <div class="agent-settings-intro">
        注意：智谱的 <strong>标准/免费 Key</strong> 与 <strong>Coding Plan 套餐</strong> 端点不同，请选对上方标签。填完建议先点底部 <strong>「测试连接」</strong>。
      </div>

      <div class="agent-provider-tabs">
        ${PROVIDER_ORDER.map((pid) => `
          <button type="button" class="agent-ptab ${cfg.provider === pid ? 'active' : ''}" data-pid="${pid}">${esc(PROVIDERS[pid].shortLabel)}</button>
        `).join('')}
      </div>

      <div class="agent-field-note">${esc(preset.realEndpointNote)}</div>

      <label class="agent-label">
        <span>API Key（仅存本机 localStorage；自动去掉误粘的 Bearer 前缀）</span>
        <input id="agent-apikey" type="password" class="agent-input-sm" autocomplete="off" placeholder="${esc(preset.keyPlaceholder)}" value="${esc(prof.apiKey)}" />
      </label>

      <label class="agent-label">
        <span style="display:flex;justify-content:space-between;align-items:center">
          <span>Base URL（不含 /chat/completions）</span>
          ${cfg.provider !== 'custom' ? `<button type="button" class="link-mini-btn" id="agent-reset-base">恢复默认</button>` : ''}
        </span>
        <input id="agent-baseurl" type="text" class="agent-input-sm" placeholder="https://api.example.com/v1" value="${esc(prof.baseUrl)}" />
      </label>

      <label class="agent-label">
        <span>模型 ID（点击下方快捷芯片或手动输入）</span>
        <input id="agent-model" type="text" class="agent-input-sm" placeholder="如 glm-4-flash-250414 / GLM-4.7 / MiniMax-M4" value="${esc(prof.model)}" />
      </label>

      ${preset.models.length ? `
        <div class="agent-model-chips">
          ${preset.models.map((m) => `
            <button type="button" class="agent-mchip ${prof.model === m.id ? 'active' : ''}" data-mid="${esc(m.id)}">
              ${esc(m.id)} <span class="mchip-tag">${esc(m.tag)}</span>
            </button>
          `).join('')}
        </div>
      ` : ''}

      <div class="agent-key-link-row">
        ${preset.getKeyUrl ? `<a href="${esc(preset.getKeyUrl)}" target="_blank" rel="noopener noreferrer">前往 ${esc(preset.shortLabel)} 获取官方 Key</a>` : '<span></span>'}
      </div>

      <details class="agent-free-guide">
        <summary>常见连不上排查 & 免费 Key 获取指南</summary>
        <ul>
          <li><strong>智谱两套端点不互通</strong>：普通/免费 Key 用 <code>/api/paas/v4</code>；编程套餐 Coding Plan 用 <code>/api/coding/paas/v4</code>。</li>
          <li><strong>MiniMax</strong>：支持按量 Key 与 <code>sk-cp-</code> 订阅 Key，若提示模型不可用请换点 <code>MiniMax-M3</code> 或 <code>M2.7</code> 重试。</li>
          <li><strong>从 Claude Code 复制了 /anthropic 地址？</strong>直接粘进 Base URL 即可，点测试/保存会自动转换成 OpenAI 兼容路径。</li>
          <li><strong>正规 0 元免费渠道</strong>：智谱 <code>glm-4-flash-250414</code> / <code>glm-4.7-flash</code>、OpenRouter 免绑卡 <code>z-ai/glm-5.3:free</code>。</li>
        </ul>
      </details>
    </div>

    <div class="agent-settings-footer">
      ${testHtml}
      <div id="agent-settings-warn" class="agent-settings-warn ${settingsWarnText ? '' : 'hidden'}">${esc(settingsWarnText)}</div>
      <div class="agent-settings-btns">
        <div style="display:flex;gap:5px;flex-wrap:wrap">
          <button type="button" class="theme-btn" id="agent-clear-key">清除</button>
          <button type="button" class="theme-btn" id="agent-preview-chat">返回</button>
          <button type="button" class="theme-btn" id="agent-test-btn" ${testResult?.testing ? 'disabled' : ''}>${testResult?.testing ? '测试中...' : '测试连接'}</button>
        </div>
        <button type="button" class="agent-send-btn" id="agent-save-cfg">保存并开始对话</button>
      </div>
    </div>
  `;

  panel.querySelectorAll('[data-pid]').forEach((b) => {
    b.addEventListener('click', () => {
      cfg.provider = b.dataset.pid;
      settingsWarnText = '';
      testResult = null;
      saveConfig(cfg);
      renderSettingsPanel();
      updateConnBar();
    });
  });

  const onEnterSave = (e) => {
    if (e.key === 'Enter' && !e.isComposing) {
      e.preventDefault();
      saveSettingsAndEnterChat();
    }
  };

  const keyInp = panel.querySelector('#agent-apikey');
  keyInp?.addEventListener('input', (e) => {
    const cleaned = e.target.value.trim().replace(/^bearer\s+/i, '');
    setProfile(cfg, cfg.provider, { apiKey: cleaned });
    if (settingsWarnText && cleaned) {
      settingsWarnText = '';
      panel.querySelector('#agent-settings-warn')?.classList.add('hidden');
    }
    updateConnBar();
  });
  keyInp?.addEventListener('keydown', onEnterSave);

  const baseInp = panel.querySelector('#agent-baseurl');
  baseInp?.addEventListener('input', (e) => {
    setProfile(cfg, cfg.provider, { baseUrl: e.target.value.trim().replace(/\/+$/, '') });
  });
  baseInp?.addEventListener('keydown', onEnterSave);

  panel.querySelector('#agent-reset-base')?.addEventListener('click', () => {
    setProfile(cfg, cfg.provider, { baseUrl: preset.baseUrl });
    testResult = null;
    renderSettingsPanel();
  });

  const modelInp = panel.querySelector('#agent-model');
  modelInp?.addEventListener('input', (e) => {
    setProfile(cfg, cfg.provider, { model: e.target.value.trim() });
    updateConnBar();
  });
  modelInp?.addEventListener('keydown', onEnterSave);

  panel.querySelectorAll('[data-mid]').forEach((b) => {
    b.addEventListener('click', () => {
      setProfile(cfg, cfg.provider, { model: b.dataset.mid });
      testResult = null;
      renderSettingsPanel();
      updateConnBar();
    });
  });

  panel.querySelector('#agent-clear-key')?.addEventListener('click', () => {
    setProfile(cfg, cfg.provider, { apiKey: '' });
    settingsWarnText = '';
    testResult = null;
    renderSettingsPanel();
    updateConnBar();
  });

  panel.querySelector('#agent-preview-chat')?.addEventListener('click', () => {
    settingsWarnText = '';
    settingsOpen = false;
    syncViewMode();
    document.getElementById('agent-input')?.focus();
  });

  panel.querySelector('#agent-test-btn')?.addEventListener('click', runConnectionTest);
  panel.querySelector('#agent-save-cfg')?.addEventListener('click', saveSettingsAndEnterChat);
}

function renderMessages() {
  const box = document.getElementById('agent-messages');
  if (!box) return;
  if (!messages.length) {
    box.innerHTML = `
      <div class="agent-welcome">
        <strong>基于本站实时 382 个模型库作答</strong>
        <p>提问时会自动检索相关模型全部指标、并由前端 JS 预先算好分差、Bradley-Terry 盲测胜率与价格倍数，避免普通 Agent 编造数据或心算除法。</p>
      </div>
    `;
    return;
  }

  box.innerHTML = messages.map((m, idx) => {
    if (m.role === 'user') {
      return `<div class="chat-msg chat-user">${esc(m.content)}</div>`;
    }
    const parsed = splitThinkTags(m.content || '');
    const thinkAll = [m.reasoning, parsed.think].filter(Boolean).join('\n').trim();
    const thinkHtml = thinkAll
      ? `<details class="chat-think"><summary>思考过程</summary><div class="chat-think-body">${esc(thinkAll)}</div></details>`
      : '';
    const bodyText = m.error ? m.content : parsed.text;
    const corsBtn = m.showCorsHint
      ? `<div style="margin-top:8px;display:flex;gap:6px;flex-wrap:wrap">
          <button type="button" class="theme-btn" data-switch="openrouter">切到 OpenRouter 免费 GLM</button>
          <button type="button" class="theme-btn" data-switch="minimax_cn">切到 MiniMax 国内直连</button>
        </div>`
      : '';
    return `
      <div class="chat-msg chat-assistant ${m.error ? 'chat-error' : ''}">
        ${thinkHtml}
        <div class="chat-body">${bodyText ? renderSafeMarkdown(bodyText) : (isStreaming && idx === messages.length - 1 ? '<span style="color:var(--muted)">正在思考并检索榜单快照…</span>' : '')}</div>
        ${corsBtn}
      </div>
    `;
  }).join('');

  box.querySelectorAll('[data-switch]').forEach((b) => {
    b.addEventListener('click', () => {
      cfg.provider = b.dataset.switch;
      saveConfig(cfg);
      settingsOpen = true;
      syncViewMode();
    });
  });

  box.scrollTop = box.scrollHeight;
}

function renderDrawer() {
  const drawer = document.getElementById('agent-drawer');
  if (!drawer) return;
  drawer.innerHTML = `
    <div class="agent-head">
      <div class="agent-title">榜单选型问答助手</div>
      <div class="agent-head-actions">
        <button type="button" class="theme-btn hidden" id="agent-btn-clear">清空对话</button>
        <button type="button" class="theme-btn" id="agent-btn-close" aria-label="收起问答面板">收起</button>
      </div>
    </div>
    <div id="agent-conn-bar" class="agent-conn-bar"></div>
    <div id="agent-settings-panel" class="agent-settings-panel hidden"></div>
    <div id="agent-chat-panel" class="agent-chat-panel hidden">
      <div id="agent-quick-wrap" class="agent-quick-wrap"></div>
      <div id="agent-messages" class="agent-messages"></div>
      <div class="agent-composer">
        <textarea id="agent-input" rows="2" placeholder="问我：某两款模型差多少？财税场景怎么选？(Enter 发送，Shift+Enter 换行)"></textarea>
        <div class="agent-composer-foot">
          <span class="agent-foot-hint">BYOK · 数据口径同页面快照</span>
          <div style="display:flex;gap:6px">
            <button type="button" class="theme-btn hidden" id="agent-btn-stop">停止</button>
            <button type="button" class="agent-send-btn" id="agent-btn-send">发送</button>
          </div>
        </div>
      </div>
    </div>
  `;

  drawer.querySelector('#agent-btn-close')?.addEventListener('click', () => toggleAgentDrawer(false));
  drawer.querySelector('#agent-btn-clear')?.addEventListener('click', () => {
    if (isStreaming && abortCtrl) abortCtrl.abort();
    messages = [];
    quickExpanded = true;
    refreshQuickPrompts();
    renderMessages();
  });
  drawer.querySelector('#agent-btn-stop')?.addEventListener('click', () => {
    if (abortCtrl) abortCtrl.abort();
  });
  drawer.querySelector('#agent-btn-send')?.addEventListener('click', () => {
    const inp = document.getElementById('agent-input');
    handleSend(inp?.value || '');
  });
  drawer.querySelector('#agent-input')?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      handleSend(e.target.value || '');
    }
  });

  syncViewMode();
}

function setStreamingUI(streaming) {
  isStreaming = streaming;
  document.getElementById('agent-btn-stop')?.classList.toggle('hidden', !streaming);
  const sendBtn = document.getElementById('agent-btn-send');
  if (sendBtn) sendBtn.disabled = streaming;
}

async function handleSend(rawText) {
  const text = String(rawText || '').trim();
  if (!text || isStreaming) return;

  const prof = getProfile(cfg, cfg.provider);
  const norm = normalizeEndpointAndKey(prof.baseUrl, prof.apiKey);
  if (!norm.key) {
    settingsWarnText = '尚未填写 API Key，请先粘贴并点「测试连接」或「保存并开始对话」。';
    settingsOpen = true;
    syncViewMode();
    document.getElementById('agent-apikey')?.focus();
    return;
  }
  if (!norm.endpoint || !prof.model) {
    settingsOpen = true;
    syncViewMode();
    return;
  }

  const inp = document.getElementById('agent-input');
  if (inp) inp.value = '';
  quickExpanded = false;
  refreshQuickPrompts();

  const historyText = messages.slice(-6).map((m) => m.content).join(' ');
  const sysPrompt = buildSystemPrompt(currentState, location.hash || '#/top', text, historyText);

  messages.push({ role: 'user', content: text });
  const assistantMsg = { role: 'assistant', content: '', reasoning: '' };
  messages.push(assistantMsg);
  renderMessages();

  const headers = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${norm.key}`,
  };
  if (cfg.provider === 'openrouter') {
    headers['HTTP-Referer'] = location.origin || 'https://localhost';
    headers['X-Title'] = 'LLM Leaderboard Hub';
  }

  const chatHistory = messages
    .slice(0, -1)
    .filter((m) => !m.error && m.content)
    .slice(-8)
    .map((m) => ({ role: m.role, content: m.content }));

  abortCtrl = new AbortController();
  setStreamingUI(true);

  try {
    const resp = await fetch(norm.endpoint, {
      method: 'POST',
      headers,
      signal: abortCtrl.signal,
      body: JSON.stringify({
        model: prof.model,
        messages: [{ role: 'system', content: sysPrompt }, ...chatHistory],
        temperature: 0.2,
        max_tokens: 2500,
        stream: true,
      }),
    });

    const contentType = (resp.headers.get('content-type') || '').toLowerCase();

    if (!resp.ok) {
      const errText = await resp.text().catch(() => '');
      let errJson = null;
      try { errJson = JSON.parse(errText); } catch {}
      const parsedErr = extractApiError(errJson) || errText.slice(0, 260);
      const tip = buildTroubleshootingTip(resp.status, parsedErr, cfg.provider);
      throw new Error(`HTTP ${resp.status}：${parsedErr}${tip ? `\n\n${tip}` : ''}`);
    }

    // 非 SSE 响应（例如部分服务商以 HTTP 200 JSON 返回业务错误或整包结果）
    if (!contentType.includes('text/event-stream') || !resp.body?.getReader) {
      const rawText = await resp.text();
      let json = null;
      try { json = JSON.parse(rawText); } catch {}
      const apiErr = extractApiError(json);
      if (apiErr) {
        const tip = buildTroubleshootingTip(resp.status, apiErr, cfg.provider);
        throw new Error(`服务商返回错误：${apiErr}${tip ? `\n\n${tip}` : ''}`);
      }
      if (json?.choices?.[0]?.message) {
        assistantMsg.content = json.choices[0].message.content || '';
        assistantMsg.reasoning = json.choices[0].message.reasoning_content || '';
      } else {
        throw new Error(`返回格式异常：${rawText.slice(0, 240)}`);
      }
      renderMessages();
      return;
    }

    const reader = resp.body.getReader();
    const decoder = new TextDecoder();
    let buf = '';
    let nonSseRaw = '';
    let gotDataLine = false;

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      const chunk = decoder.decode(value, { stream: true });
      buf += chunk;
      if (!gotDataLine && nonSseRaw.length < 1000) nonSseRaw += chunk;

      const parts = buf.split('\n');
      buf = parts.pop() || '';
      for (const rawLine of parts) {
        const line = rawLine.trim();
        if (!line.startsWith('data:')) continue;
        gotDataLine = true;
        const payload = line.slice(5).trim();
        if (!payload || payload === '[DONE]') continue;
        try {
          const obj = JSON.parse(payload);
          const streamErr = extractApiError(obj);
          if (streamErr) {
            const tip = buildTroubleshootingTip(resp.status, streamErr, cfg.provider);
            throw new Error(`服务商返回错误：${streamErr}${tip ? `\n\n${tip}` : ''}`);
          }
          const delta = obj?.choices?.[0]?.delta;
          if (!delta) continue;
          if (delta.reasoning_content) assistantMsg.reasoning += delta.reasoning_content;
          if (delta.content) assistantMsg.content += delta.content;
          renderMessages();
        } catch (parseErr) {
          if (parseErr?.message?.startsWith('服务商返回错误')) throw parseErr;
        }
      }
    }

    if (!gotDataLine && nonSseRaw.trim()) {
      let fallbackJson = null;
      try { fallbackJson = JSON.parse(nonSseRaw); } catch {}
      const apiErr = extractApiError(fallbackJson);
      if (apiErr) {
        const tip = buildTroubleshootingTip(resp.status, apiErr, cfg.provider);
        throw new Error(`服务商返回错误：${apiErr}${tip ? `\n\n${tip}` : ''}`);
      }
      if (fallbackJson?.choices?.[0]?.message?.content) {
        assistantMsg.content = fallbackJson.choices[0].message.content;
      } else {
        throw new Error(`未收到流式内容，接口原始返回：${nonSseRaw.slice(0, 240)}`);
      }
      renderMessages();
    } else if (!assistantMsg.content && assistantMsg.reasoning) {
      assistantMsg.content = '（模型仅返回了思考内容而未输出正文，可能是免费通道或 max_tokens 限制，请重试或换用非思考模型如 `glm-4-flash-250414` / `MiniMax-M4`。）';
      renderMessages();
    }
  } catch (err) {
    if (err?.name === 'AbortError') {
      assistantMsg.content += assistantMsg.content ? '\n\n*（已手动停止生成）*' : '已手动停止生成。';
    } else {
      assistantMsg.error = true;
      const isCorsLike = err instanceof TypeError && /fetch|network/i.test(err.message || '');
      if (isCorsLike && cfg.provider.startsWith('zhipu')) {
        assistantMsg.content = `请求失败（${norm.endpoint}）：浏览器直连智谱官方接口被跨域策略拦截（CORS）或网络不可达。你可以：\n- 点击下方一键切换到「OpenRouter 免费 GLM（\`z-ai/glm-5.3:free\`）」或「MiniMax 国内直连」；\n- 或确认正在通过本机 \`npm run preview\` 访问。`;
        assistantMsg.showCorsHint = true;
      } else {
        assistantMsg.content = `请求失败：${err?.message || err}`;
      }
    }
    renderMessages();
  } finally {
    setStreamingUI(false);
    abortCtrl = null;
  }
}
