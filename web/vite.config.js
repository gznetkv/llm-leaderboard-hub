import { defineConfig } from 'vite';

const LOCAL_PROXY = {
  // 智谱官方接口暂未对浏览器返回 ACAO 头，本地 dev/preview 走同源代理直连
  '/proxy/bigmodel': {
    target: 'https://open.bigmodel.cn',
    changeOrigin: true,
    rewrite: (p) => p.replace(/^\/proxy\/bigmodel/, ''),
  },
  '/proxy/zai': {
    target: 'https://api.z.ai',
    changeOrigin: true,
    rewrite: (p) => p.replace(/^\/proxy\/zai/, ''),
  },
};

export default defineConfig({
  // 必须使用相对路径，保证 dist/ 放到 GitHub Pages 子路径或 NAS 任意目录都能直接打开
  base: './',
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    chunkSizeWarningLimit: 1200,
  },
  server: {
    port: 5178,
    proxy: LOCAL_PROXY,
  },
  preview: {
    port: 4178,
    proxy: LOCAL_PROXY,
  },
});
