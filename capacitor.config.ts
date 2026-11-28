import type { CapacitorConfig } from '@capacitor/cli';

/**
 * Capacitor iOS shell (docs/IOS.md). The app ships the same offline `dist/` bundle
 * as the PWA. There is deliberately no `server.url`: the WebView never loads a remote
 * origin, which keeps the zero-network policy of docs/SECURITY.md §4.1.
 */
const config: CapacitorConfig = {
  appId: 'com.kpujjigit.shufflesandbox',
  appName: 'Shuffle Sandbox',
  webDir: 'dist',
  ios: {
    // The web layer already pads with env(safe-area-inset-*), so the WebView must not inset again.
    contentInset: 'never',
    backgroundColor: '#0B0E14',
    // Keep rubber-band scrolling off at the native level too (CLAUDE.md §3, overscroll).
    scrollEnabled: false,
    allowsLinkPreview: false,
  },
  plugins: {
    SplashScreen: {
      launchShowDuration: 600,
      launchAutoHide: true,
      launchFadeOutDuration: 200,
      backgroundColor: '#0B0E14',
      showSpinner: false,
    },
  },
};

export default config;
