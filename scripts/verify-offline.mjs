#!/usr/bin/env node
// Phase 5 (SPEC.md): service-worker asset caching test.
//
// Loads the app, waits for the Workbox service worker to take control, checks that
// every precached asset is in Cache Storage, then cuts the network and reloads.
// The app must boot, render the shell and switch games with zero network access.
//
// Usage: node scripts/verify-offline.mjs [url]   (default http://localhost:4173/)
// Needs Playwright with a Chromium build (`npx playwright install chromium` once).
// It is not a package dependency so CI and Cloudflare builds stay lean.

import { createRequire } from 'node:module';

const url = process.argv[2] ?? 'http://localhost:4173/';
let chromium;
try {
  // createRequire also honours NODE_PATH, so a global Playwright install works.
  ({ chromium } = createRequire(import.meta.url)('playwright'));
} catch {
  console.error('Playwright is not installed. Run: npm i -D playwright && npx playwright install chromium');
  process.exit(2);
}

const fail = (msg) => {
  console.error(`FAIL ${msg}`);
  process.exitCode = 1;
};

const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
const page = await context.newPage();
const external = [];
page.on('request', (r) => {
  if (!r.url().startsWith(new URL(url).origin)) external.push(r.url());
});

await page.goto(url, { waitUntil: 'load' });
const controlled = await page.evaluate(async () => {
  await navigator.serviceWorker.ready;
  if (navigator.serviceWorker.controller) return true;
  return new Promise((resolve) => {
    navigator.serviceWorker.addEventListener('controllerchange', () => resolve(true), { once: true });
    setTimeout(() => resolve(false), 10000);
  });
});
if (controlled) console.log('ok   service worker controls the first visit');
else {
  fail('service worker did not claim the first visit (clientsClaim); reloading to continue');
  await page.reload({ waitUntil: 'load' });
}

const cache = await page.evaluate(async () => {
  const names = await caches.keys();
  const precache = names.find((n) => n.includes('precache'));
  if (!precache) return { names, urls: [] };
  const keys = await (await caches.open(precache)).keys();
  return { names, urls: keys.map((k) => new URL(k.url).pathname) };
});
if (cache.urls.length === 0) fail(`no Workbox precache found (caches: ${cache.names.join(', ') || 'none'})`);
else console.log(`ok   ${cache.urls.length} assets precached`);
for (const need of ['/index.html', '/manifest.webmanifest']) {
  if (!cache.urls.includes(need)) fail(`${need} is not precached`);
}
if (!cache.urls.some((u) => /^\/assets\/.+\.js$/.test(u))) fail('no JS bundle precached');
if (!cache.urls.some((u) => /^\/assets\/.+\.css$/.test(u))) fail('no CSS bundle precached');

await context.setOffline(true);
await page.reload({ waitUntil: 'load' });
const balance = page.getByTestId('balance');
try {
  await balance.waitFor({ timeout: 5000 });
  console.log(`ok   offline reload renders the shell (balance ${await balance.textContent()})`);
} catch {
  fail('offline reload did not render the app shell');
}
for (const game of ['Dice', 'Mines', 'Plinko', 'Coin Flip']) {
  await page.getByRole('navigation', { name: 'Games' }).getByRole('button', { name: game }).click();
}
console.log('ok   all four games open offline');

// SPA fallback: a deep link must resolve to the cached shell while offline.
await page.goto(new URL('/some/deep/link', url).href, { waitUntil: 'load' }).catch(() => {});
if ((await page.getByTestId('balance').count()) === 0) fail('offline deep link did not fall back to index.html');
else console.log('ok   offline deep link falls back to the cached shell');

if (external.length) fail(`requests left the origin: ${[...new Set(external)].join(', ')}`);
else console.log('ok   zero requests outside the origin');

await browser.close();
console.log(process.exitCode ? 'Offline check FAILED' : 'Offline check passed');
