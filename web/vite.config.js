import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import path from 'node:path';

const WEB = fileURLToPath(new URL('.', import.meta.url));
const DOCS = fileURLToPath(new URL('../docs/', import.meta.url));

function docsDataProxy() {
  return {
    name: 'tvbox-docs-data-proxy',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const pathname = new URL(req.url, 'http://localhost').pathname;
        let relative = '';
        if (pathname === '/tvbox/tvbox.json' || pathname === '/tvbox/smoke.json') relative = pathname.slice('/tvbox/'.length);
        else if (/^\/tvbox\/rank\/[\w.-]+\.json$/.test(pathname)) relative = pathname.slice('/tvbox/'.length);
        if (!relative) { next(); return; }
        const file = path.resolve(DOCS, relative);
        if (!file.startsWith(DOCS) || !fs.statSync(file, { throwIfNoEntry: false })?.isFile()) { next(); return; }
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
        fs.createReadStream(file).pipe(res);
      });
    },
  };
}

export default defineConfig({
  root: WEB,
  base: '/tvbox/',
  plugins: [
    react(),
    docsDataProxy(),
    VitePWA({
      registerType: 'autoUpdate',
      filename: 'sw.js',
      manifestFilename: 'manifest.webmanifest',
      manifest: {
        id: '/tvbox/',
        name: 'tvbox — 你的客厅控制台',
        short_name: 'tvbox',
        description: 'TVBox 热榜、站源状态、直播与个人订阅控制台',
        lang: 'zh-CN',
        theme_color: '#050507',
        background_color: '#050507',
        start_url: '/tvbox/',
        scope: '/tvbox/',
        display: 'standalone',
        icons: [
          { src: '/tvbox/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/tvbox/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: '/tvbox/icons/icon-maskable-192.png', sizes: '192x192', type: 'image/png', purpose: 'maskable' },
          { src: '/tvbox/icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        // 导航不走 precache 壳（旧壳会形成崩溃循环），改 NetworkFirst：在线永远最新 HTML，离线回落缓存
        globPatterns: ['index.html', 'assets/react/**/*.{js,css}', 'icons/**/*.{png,svg}'],
        runtimeCaching: [
          {
            urlPattern: ({ request }) => request.mode === 'navigate',
            handler: 'NetworkFirst',
            options: { cacheName: 'shell', networkTimeoutSeconds: 4, cacheableResponse: { statuses: [0, 200] } },
          },
          {
            urlPattern: ({ url, sameOrigin }) => sameOrigin && /\/(?:tvbox\.json|smoke\.json|rank\/[^/]+\.json)$/.test(url.pathname),
            handler: 'NetworkFirst',
            options: {
              cacheName: 'tvbox-data',
              networkTimeoutSeconds: 3,
              expiration: { maxEntries: 100, maxAgeSeconds: 7 * 24 * 60 * 60 },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
        ],
      },
      devOptions: { enabled: false },
    }),
  ],
  build: {
    outDir: '../docs',
    emptyOutDir: false,
    assetsDir: 'assets/react',
  },
  server: {
    port: 5173,
    strictPort: true,
    fs: { allow: [WEB, DOCS] },
  },
});
