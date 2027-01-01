import * as echarts from 'echarts';

const activeCharts = new Set();

export function disposeCharts() {
  for (const ch of activeCharts) {
    try { ch.dispose(); } catch {}
  }
  activeCharts.clear();
}

export function getThemeColors() {
  const cs = getComputedStyle(document.documentElement);
  const v = (k) => cs.getPropertyValue(k).trim();
  return {
    ink: v('--ink') || '#18202c',
    muted: v('--muted') || '#5f6b7c',
    border: v('--border') || '#dfe4ec',
    surface: v('--surface') || '#ffffff',
    global: v('--global') || '#1d5b9b',
    cn: v('--cn') || '#0f766e',
    accent: v('--accent') || '#3d4fb8',
    flash: v('--flash') || '#7c3aed',
    open: v('--open') || '#366b2d',
    warn: v('--warn') || '#b45309',
  };
}

export function initChart(el) {
  if (!el) return null;
  const chart = echarts.init(el, null, { renderer: 'canvas' });
  activeCharts.add(chart);
  return chart;
}

export function resizeCharts() {
  for (const ch of activeCharts) {
    try { ch.resize(); } catch {}
  }
}

if (!window.__chartResizeBound) {
  window.__chartResizeBound = true;
  window.addEventListener('resize', resizeCharts);
}
