# Phase 5 verification

How the production build is checked against SPEC.md Phase 5, and the results of the last run.

## Results (2026-11-28)

Lighthouse 13.6 (Chromium, headless). Mobile run is the default Moto G Power profile with simulated 4G throttling.

| Category | Live before Phase 5 fixes | Phase 5 build |
| :-- | :-- | :-- |
| Performance | 100 | 100 |
| Accessibility | 89 | 100 |
| Best Practices | 100 | 100 |
| SEO (not a SPEC target) | 91 | 100 |
| PWA (Lighthouse 11.7, the last version with this category) | All installability, splash, theme colour, viewport and maskable icon audits pass | Same |

Lighthouse 12 and newer removed the PWA category, so the PWA check runs on Lighthouse 11.7.1. The three items it lists as "manual" (cross-browser, page transitions, a URL per page) do not affect the score.

Accessibility fixes made in Phase 5:

* Muted text lifted from `#64748B` to `#8390A6`, so captions reach 4.5:1 on canvas, surface and control backgrounds.
* New `Secondary Accent Fill` (`#7C3AED`) for violet surfaces that carry white text (selected toggles, the Rotate button, top Plinko buckets). `#8B5CF6` stays the violet for text and glyphs.
* White text on Crimson badges changed to dark text; the Settings reset label uses a lighter rose on the control background.
* The viewport no longer blocks pinch zoom (`maximum-scale`/`user-scalable` removed). `touch-action: manipulation` keeps double-tap zoom off the controls, and inputs render at 16px on touch screens so iOS does not zoom on focus. Canvases keep `touch-action: none`.
* ARIA: the Mines board is a labelled group of buttons instead of an incomplete grid; labelled containers have a role; the ½ and 2× buttons' names include their visible text; the brand is the page's `h1`; the session bar is a labelled region.

Beyond Lighthouse, axe-core 4 (WCAG 2.0/2.1 A and AA plus best practices) reports zero violations across every game, every mode toggle, a played round of each game, a live and a finished Mines board, the Provably Fair drawer and Settings.

## Offline and service worker

`npm run verify:offline -- <url>` (default `http://localhost:4173/`, so run `npm run build && npm run preview` first) checks that:

1. The service worker controls the first visit (Workbox `clientsClaim`, added in Phase 5).
2. `index.html`, the manifest and the JS and CSS bundles are in the precache.
3. With the network cut, a reload renders the shell and all four games open.
4. An unknown deep link falls back to the cached shell offline.
5. No request leaves the origin.

It needs Playwright with Chromium installed (`npm i -D playwright && npx playwright install chromium`). Playwright is deliberately not a package dependency, so Cloudflare builds stay lean.

## Security headers

`public/_headers` carries the SPEC Phase 5 headers (CSP, `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy`) plus `Permissions-Policy`, `frame-ancestors`, `base-uri` and `form-action` hardening. They were verified on the live Worker before Phase 5 and were not changed.

## Re-running Lighthouse

```sh
npx lighthouse https://shuffle-sandbox.kpujji.workers.dev/ --view
npx lighthouse https://shuffle-sandbox.kpujji.workers.dev/ --preset=desktop --view
npx lighthouse@11.7.1 https://shuffle-sandbox.kpujji.workers.dev/ --only-categories=pwa --view
```
