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
    ink: v('--ink') || '#e8eef8',
    muted: v('--muted') || '#8c9bb5',
    border: v('--border-strong') || '#263449',
    surface: v('--surface-solid') || '#111827',
    global: v('--global') || '#38bdf8',
    cn: v('--cn') || '#2dd4bf',
    accent: v('--accent') || '#818cf8',
    flash: v('--flash') || '#c084fc',
    open: v('--open') || '#4ade80',
    warn: v('--warn') || '#fbbf24',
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
