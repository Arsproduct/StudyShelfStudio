import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';

const basePath = process.env.VITE_BASE_PATH || '/';

function formatJstBuildTime(date: Date): string {
  const jst = new Date(date.getTime() + 9 * 60 * 60 * 1000);
  const y = jst.getUTCFullYear();
  const m = String(jst.getUTCMonth() + 1).padStart(2, '0');
  const d = String(jst.getUTCDate()).padStart(2, '0');
  const hh = String(jst.getUTCHours()).padStart(2, '0');
  const mm = String(jst.getUTCMinutes()).padStart(2, '0');
  return `${y}-${m}-${d} ${hh}:${mm}`;
}

const appVersion = '3.3.0';
const buildTimeJst = formatJstBuildTime(new Date());
const appVersionLabel = `v3.3 (${buildTimeJst})`;

export default defineConfig({
  base: basePath,
  define: {
    __APP_VERSION__: JSON.stringify(appVersion),
    __APP_BUILD_TIME__: JSON.stringify(buildTimeJst),
    __APP_VERSION_LABEL__: JSON.stringify(appVersionLabel),
  },
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      injectRegister: 'auto',
      includeAssets: ['icon.svg'],
      manifest: {
        name: 'StudyShelf Studio',
        short_name: 'StudyShelf',
        description: 'FSRS v5対応・ローカルファースト自己学習プラットフォーム',
        theme_color: '#1D4ED8',
        background_color: '#F5F7FB',
        display: 'standalone',
        orientation: 'portrait',
        start_url: basePath,
        scope: basePath,
        icons: [
          {
            src: 'icon.svg',
            sizes: 'any',
            type: 'image/svg+xml',
            purpose: 'any maskable',
          },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,ico,png,svg,woff,woff2,ttf}'],
        maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
        navigateFallback: 'index.html',
        cleanupOutdatedCaches: true,
        clientsClaim: true,
        skipWaiting: true,
      },
    }),
  ],
  build: {
    target: 'es2022',
    sourcemap: false,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules')) {
            if (id.includes('katex')) return 'katex';
            if (id.includes('lucide-react')) return 'icons';
            if (
              id.includes('dexie') ||
              id.includes('zustand') ||
              id.includes('zod')
            ) {
              return 'data';
            }
            if (id.includes('react') || id.includes('motion')) {
              return 'vendor';
            }
            return undefined;
          }
          if (
            id.includes('/src/storage/') ||
            id.includes('\\src\\storage\\') ||
            id.includes('/src/workflow/') ||
            id.includes('\\src\\workflow\\')
          ) {
            return 'app-core';
          }
          return undefined;
        },
      },
    },
  },
});
