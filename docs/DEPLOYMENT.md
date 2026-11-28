# Deployment: Cloudflare

Production runs as a **Cloudflare Worker with static assets** at
<https://shuffle-sandbox.kpujji.workers.dev>, built by Workers Builds from `main`.
`wrangler.jsonc` tells Cloudflare to serve `./dist` (with `dist/_headers`) and to
fall back to `index.html` for unknown paths. A Pages project works too; the
original Pages steps are kept below.

## Workers Builds settings (current setup)

In the Worker: **Settings → Build**

| Setting | Value |
| --- | --- |
| Git repository | `kpujjigit/shuffle-sandbox` |
| Production branch | `main` |
| Build command | `npm run build` |
| Deploy command | `npx wrangler deploy` |
| Non-production branch deploy command | `npx wrangler versions upload` (gives each PR branch a preview URL) |
| Root directory | `/` |

Check locally with `npm run build && npx wrangler deploy --dry-run`.

## Alternative: Cloudflare Pages setup

1. Sign in at <https://dash.cloudflare.com> (a free account is enough).
2. Open **Workers & Pages** → **Create** → **Pages** tab → **Connect to Git**.
3. Authorise the **Cloudflare Pages** GitHub app for `kpujjigit/shuffle-sandbox` (only this repo is needed).
4. Select the repo, then **Begin setup** with these values:

   | Setting | Value |
   | --- | --- |
   | Project name | `shuffle-sandbox` (gives `shuffle-sandbox.pages.dev`) |
   | Production branch | `main` |
   | Framework preset | `None` (or `Vite`; the fields below are what matter) |
   | Build command | `npm run build` |
   | Build output directory | `dist` |
   | Root directory | *(leave blank)* |
   | Environment variables | *(none)* |

5. **Save and Deploy**. The first build takes about a minute.
6. Under **Settings → Builds & deployments → Preview deployments**, leave it on **All non-production branches** so each PR gets a preview URL.

No environment variables or secrets are needed: the app has no backend and makes no network calls.

## What the repo provides

| File | Purpose |
| --- | --- |
| `wrangler.jsonc` | Worker name, asset directory and SPA fallback for Workers Builds. |
| `.nvmrc` | Pins Node 22 for the Cloudflare build image (Vite 8 needs `^20.19 \|\| >=22.12`). |
| `package.json` `engines` | Same Node floor, for local installs. |
| `public/_headers` | Copied to `dist/_headers`; Cloudflare applies the CSP and security headers (SPEC Phase 5, docs/SECURITY.md §4.2) and the cache rules below. |
| `src/__tests__/headers.test.ts` | Fails the test gate if `_headers` loses a required security or cache rule. |

### Caching

* `/sw.js`, `/registerSW.js`, `/index.html`, `/manifest.webmanifest`: `no-cache`, so a new deploy is picked up on the next visit.
* `/assets/*`: hashed filenames, cached for a year as `immutable`.

### SPA routing

No `_redirects` or `404.html` is needed. When a project has no top-level `404.html`, Cloudflare Pages serves `index.html` for unknown paths, and the service worker's `navigateFallback` covers offline navigation.

## Testing on iPhone

1. Open the `*.pages.dev` URL in Safari.
2. Share → **Add to Home Screen** to install the PWA.
3. Launch once online so the service worker precaches the bundle, then it works in Airplane Mode. Run `npm run verify:offline -- <url>` to check this automatically (see [VERIFICATION.md](VERIFICATION.md)).

Preview URLs (`<hash>.shuffle-sandbox.pages.dev`) are separate origins, so each has its own localStorage balance and its own installed copy.
