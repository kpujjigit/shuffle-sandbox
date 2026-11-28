/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      // Register via an external script file so the CSP needs no inline scripts.
      injectRegister: 'script',
      // The manifest lives in public/manifest.webmanifest (docs/ARCHITECTURE.md §5)
      // and is linked from index.html, so the plugin must not generate its own.
      manifest: false,
      includeAssets: ['icons/*.png', 'manifest.webmanifest'],
      workbox: {
        // Zero-network policy (docs/SECURITY.md §4.1): precache the local bundle only,
        // no runtime caching of third-party origins.
        globPatterns: ['**/*.{js,css,html,svg,png,ico,woff2,webmanifest}'],
        navigateFallback: 'index.html',
        cleanupOutdatedCaches: true,
        // Take control of the first visit too, so the app is offline-ready without a second load.
        clientsClaim: true,
      },
    }),
  ],
  test: {
    environment: 'node',
    include: ['src/**/__tests__/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      include: ['src/core/**/*.ts', 'src/store/**/*.ts', 'src/platform/haptics.ts', 'src/platform/sound.ts'],
      exclude: ['src/**/__tests__/**'],
      thresholds: { lines: 100, functions: 100, branches: 100, statements: 100 },
    },
  },
});
