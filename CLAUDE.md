# **CLAUDE.md — System Execution Instructions**

`This document defines the strict engineering guidelines, architectural constraints, and verification workflows for Claude Code operating on the Shuffle Sandbox codebase.`

# **1\. Project Identity & Context**

`Shuffle Sandbox is a personal, offline-first virtual-currency Progressive Web App (PWA) designed to simulate provably fair mini-games without network dependencies or real-money mechanics.`

* **`Framework:`** `React 19 + Vite`  
* **`Language:`** `TypeScript (Strict Mode)`  
* **`Styling:`** `Tailwind CSS`  
* **`PWA Layer:`** `vite-plugin-pwa (Zero-network offline-first strategy via service workers)`  
* **`Deployment Target:`** `Cloudflare Pages (Static SPA)`

# **2\. Source-of-Truth Hierarchy**

`When implementing features, resolving ambiguities, or modifying existing modules, adhere strictly to the following authority cascade:`

| Document | Authority Domain & Scope |
| :---- | :---- |
| `SPEC.md` | `Core product requirements, game rules, multiplier tables, and exact payout formulas.` |
| `docs/ARCHITECTURE.md` | `Directory structure, state management patterns, Web Crypto RNG pipeline, and HTML5 Canvas rendering engine architecture.` |
| `docs/DESIGN_SYSTEM.md` | `Dark-mode color tokens, typography scales, touch targets, mobile thumb-zone layouts, and haptic/motion standards.` |
| `docs/SECURITY.md` | `Cryptographic invariants, zero-network isolation policies, CSP headers, and client-side balance protection rules.` |

*`Note: If an explicit conflict arises between code implementation and SPEC.md, SPEC.md takes precedence.`*

# **3\. Hard Engineering Rules & Invariants**

## **Cryptographic RNG Invariants**

* **`Zero Non-Deterministic Math:`** `Never use Math.random() anywhere in gameplay, seed generation, shuffling algorithms, or visual outcome distributions.`  
* **`Web Crypto Pipeline:`** `All game outcomes MUST derive exclusively from the Web Crypto API (crypto.getRandomValues for seed generation and crypto.subtle HMAC-SHA256 for outcome determination).`  
* **`Provably Fair Integrity:`** `Visual animations (e.g., Plinko pin bounces, wheel spins) must strictly map to pre-determined cryptographic bytes generated before visual playback begins.`

## **Domain Layer & Code Structure**

* **`Pure Core Modules:`** `Keep all payout calculations, probability math, and byte-to-outcome parsing inside pure, side-effect-free TypeScript functions located in src/core/.`  
* **`Testing Requirement:`** `Every function in src/core/ must maintain 100% unit test coverage via Vitest. No pull request or phase completion is valid without accompanying core unit tests.`

## **Telemetry & Copy Isolation**

* **`Zero External Dependencies:`** `Zero backend runtime dependencies, zero third-party analytics, and zero telemetry SDKs.`  
* **`Strict Terminology Guardrails:`** `Real-money or gambling terminology (e.g., "Deposit", "Withdraw", "USD", "Cash", "Real Money", "Bet", "Wager") is forbidden in UI copy. Use "Sandbox Coins" or "Coins" exclusively.`

## **Mobile & Touch Ergonomics**

* **`Safe Area Respect:`** `Always account for iOS Safari viewport boundaries via env(safe-area-inset-top) and env(safe-area-inset-bottom).`  
* **`Overscroll Prevention:`** `Prevent rubber-band scrolling on interactive canvases and game controls (touch-action: none / overscroll-behavior: contain).`  
* **`Thumb-Zone Placement:`** `Primary interactive elements (bet amount selectors, cashout buttons, roll triggers) must reside in the lower third of the mobile screen.`

# **4\. Verification & Git Workflow**

## **Quality Gateways**

`Before completing any execution phase, creating a commit, or finalizing an instruction set, you MUST run and pass the following command pipeline with zero errors:`

```
npm run typecheck && npm run test && npm run build
```

1. `npm run typecheck — Verifies strict TypeScript compliance.`  
2. `npm run test — Executes Vitest suite across core engine and outcome logic.`  
3. `npm run build — Validates Vite production bundling and asset resolution.`

## **Branching & Commits**

* `Work on descriptive feature branches adhering to standard naming conventions:`  
  * `feat/core-rng-math`  
  * `feat/coinflip-dice`  
  * `feat/mines-plinko`  
  * `fix/canvas-scaling`  
* `Provide clear, concise summaries of changed files and structural updates upon completing tasks.`

