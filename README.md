# Shuffle Sandbox

Offline-first, provably fair arcade PWA played with zero-value Sandbox Coins.

* Product spec: [SPEC.md](SPEC.md)
* Architecture, design and security: [docs/](docs/)
* Deployment (Cloudflare Worker with static assets): [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md)
* Live: https://shuffle-sandbox.kpujji.workers.dev
* Lighthouse, accessibility and offline checks: [docs/VERIFICATION.md](docs/VERIFICATION.md)
* iOS app shell: [docs/IOS.md](docs/IOS.md)

```sh
npm ci
npm run dev
npm run typecheck && npm run test && npm run build
```

Requires Node 22.12 or newer (see `.nvmrc`).
