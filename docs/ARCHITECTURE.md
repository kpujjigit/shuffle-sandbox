# **Technical Architecture Specification**

This document provides the exhaustive technical blueprint for the application runtime, cryptographic primitives, client-side state engines, visual rendering synchronization, and Progressive Web App (PWA) installation parameters.

---

# **1\. System Overview & Tech Stack**

The application is engineered as a zero-backend, fully deterministic, client-side Single Page Application (SPA) and Progressive Web App (PWA). All outcome generations, state mutations, financial calculations, and cryptographic verifications execute natively within the browser engine.

## **Core Stack Components**

* **Build Engine & Framework:** [Vite](https://vitejs.dev/) with [React](https://react.dev/) and [TypeScript](https://www.typescriptlang.org/) configured under strict type-checking parameters (`noImplicitAny`, `strictNullChecks`).  
* **Styling & Design System:** [Tailwind CSS](https://tailwindcss.com/) operating via atomic utility classes, utilizing custom hardware-accelerated transitions and CSS variable bindings for low-latency visual feedback.  
* **State & Persistence Layer:** [Zustand](https://github.com/pmndrs/zustand) utilizing lightweight, non-blocking synchronous local state management. Persistence is bound to `localStorage` (for session state, seed pairs, and preferences) and `IndexedDB` (via custom storage adapters for extended bet history logs).  
* **Testing Framework:** [Vitest](https://vitest.dev/) for unit verification of math distributions, cryptographic equivalence, and byte-stream transformation correctness.  
* **Offline Service Worker:** `vite-plugin-pwa` encapsulating Workbox v7 for explicit asset precaching, background sync capabilities, and offline routing execution.  
* **Hosting Platform:** Static edge delivery via [Cloudflare Pages](https://pages.cloudflare.com/) integrated directly into GitHub CI/CD continuous deployment workflows.

---

# **2\. Directory Structure**

```
src/
├── components/
│   ├── games/
│   │   ├── CoinflipGame.tsx     # Coinflip interface & animation bindings
│   │   ├── DiceGame.tsx         # High-frequency slider & probability engine UI
│   │   ├── MinesGame.tsx        # Grid-based stateful interactive board
│   │   ├── PlinkoCanvas.tsx     # 60fps HTML5 Canvas physics/spline engine
│   │   └── PlinkoGame.tsx       # Plinko parameter controls & layout shell
│   └── layout/
│       ├── AppShell.tsx         # Main structural layout frame & viewport wrapper
│       ├── BankrollHeader.tsx   # Real-time balance display & currency controls
│       ├── GameNav.tsx          # Game selection routing and state toggles
│       └── ProvablyFairDrawer.tsx # Verification modal, seed generator, and hash inspector
├── core/
│   ├── audio.ts                 # Pure procedural sound recipes (SPEC.md Phase 4); played by src/platform/sound.ts
│   ├── math.ts                  # Pure mathematical formulas, combinations, and house edge calculations
│   ├── mines.ts                 # Mines board state: reveal, collect, replay
│   ├── plinko.ts                # Plinko drop resolution, peg geometry and Hermite trajectory
│   ├── rng.ts                   # Web Crypto API SHA-256 / HMAC-SHA256 engine
│   └── verifier.ts              # Standalone third-party verification utility functions
└── store/
    └── useSandboxStore.ts       # Global state container for bankroll, seeds, nonce, and logs
```

## **Module Responsibilities**

### **`src/core/rng.ts`**

Provides raw cryptographic primitive abstraction over the browser's native `window.crypto.subtle` API. Exposes methods for key generation, SHA-256 hashing, HMAC-SHA256 byte-stream generation, and floating-point conversion routines.

### **`src/core/math.ts`**

Contains pure, side-effect-free mathematical logic. Standardizes multiplier formulas, house-edge scalings, binomial coefficient evaluations (\$n \\text{Cr}\$), and game-specific win probability matrix derivations.

### **`src/core/verifier.ts`**

Encapsulates non-mutative, stateless verification algorithms. Given an unhashed Server Seed, Client Seed, Nonce, and game parameters, it re-computes exact deterministic outcomes to confirm round integrity.

### **`src/store/useSandboxStore.ts`**

Manages global state using Zustand. Tracks user bankroll balance, active keypair states (Server Seed Hash, Unhashed Active Server Seed, Active Client Seed), monotonic Nonce counter, user settings (audio/haptics), and a ring buffer log of the last 500 game rounds.

### **`src/core/audio.ts` + `src/platform/sound.ts`**

Synthesizes all application sound effects algorithmically via Web Audio API oscillators and noise buffers. Eliminates network fetch latencies and assets payload overhead. The recipes (pure data) live in `src/core/audio.ts` per SPEC.md Phase 4; `src/platform/sound.ts` plays them through one master gain node that the Settings sound toggle mutes.

### **`src/components/layout/`**

Contains structurally responsive UI elements including top-level balance headers, application wrappers, navigation bars, and the audit interface (ProvablyFairDrawer.md).

### **`src/components/games/`**

Contains view logic, controls, interactive elements, and rendering targets for all games.

---

# **3\. Cryptographic RNG & Byte-to-Outcome Pipeline**

The application relies on a provably fair cryptographic random number generation (RNG) framework. Every game outcome is completely determined prior to rendering by combining a cryptographically secure Server Seed, a user-controllable Client Seed, an incrementing Nonce integer, and a Cursor counter.

```
+------------------------+      +------------------------+

|      Server Seed       |      |      Client Seed       |
|---|---|---|
+-----------+------------+      +-----------+------------+
            |                               |
            |           +-------------------+
            |           |
            v           v
  +-----------------------------------+
  |   Message: `${clientSeed}:${nonce}:${cursor}`
  +-----------------------------------+
            |
            v
  +-----------------------------------+
  |       HMAC-SHA256 Engine          |
  +-----------------------------------+
            |
            v
  +-----------------------------------+
  |   32-Byte Deterministic Stream    |
  +-----------------------------------+
            |
            v
  +-----------------------------------+
  | Game-Specific Byte Consumer (RNG) |
  +-----------------------------------+
```

## **Seed Initialization & Hash Commitment**

1. **Server Seed Generation:** The client generates a 32-byte cryptographically secure random value using `crypto.getRandomValues(new Uint8Array(32))`. This array is converted to a 64-character hexadecimal string.  
2. **Commitment Phase:** Prior to gameplay, the server seed is hidden. Only its SHA-256 hash digest is visible to the user within the UI:  
   \$\$\\text{Server Seed Hash} \= \\text{SHA256}(\\text{Server Seed})\$\$  
3. **Rotation & Disclosure:** When the user rotates their seed, the active unhashed `Server Seed` is revealed, appended to the verification ledger, and a new 32-byte server seed is instantly generated and hashed.

## **HMAC-SHA256 Stream Generation**

For every discrete game evaluation step, a 32-byte digest is generated via the native Web Crypto API:

\$\$\\text{HMAC Key} \= \\text{TextEncoder().encode}(\\text{Server Seed})\$\$  
\$\$\\text{HMAC Message} \= \\text{TextEncoder().encode}(\\text{clientSeed}:\\text{nonce}:\\text{cursor})\$\$

If a game outcome requires more than 32 bytes of randomness, the `cursor` index increments (\$0, 1, 2, \\dots\$) to generate additional 32-byte blocks continuously.

---

## **Exact Byte Consumption & Outcome Maps**

| Game | Bytes per Draw | Extraction Method | Math Formulation / Logic | Outcome Range |
| :---- | :---- | :---- | :---- | :---- |
| **Coinflip** | 1 Byte | UInt8 Evaluation | \$\\text{byte} \< 128 \\implies \\text{Heads} \\ (0)\$, else \$\\text{Tails} \\ (1)\$ | `0` or `1` |
| **Dice** | 4 Bytes | Big-Endian UInt32 | \$\\left(\\frac{\\text{UInt32}}{2^{32}}\\right) \\times 10000 \\rightarrow \\lfloor x \\rfloor / 100\$ | `0.00` to `99.99` |
| **Mines** | \$4 \\times K\$ Bytes | Swap-Step UInt32 Float | Fisher-Yates shuffle on array \$\[0 \\dots 24\]\$; select first \$M\$ indices | Array of \$M\$ mine locations |
| **Plinko** | \$R\$ Bytes | UInt8 Array Evaluation | For each row \$r \\in \[0 \\dots R-1\]\$: \$\\text{byte}\_r \\ge 128 \\implies \\text{Right} \\ (1)\$, else \$\\text{Left} \\ (0)\$ | Bin index \$\\sum \\text{Rights}\$ (\$0 \\dots R\$) |

### **Detailed Game Mechanics**

#### **1\. Coinflip**

* A single byte is read from cursor block 0 at index 0\.  
* **Evaluation:**  
  \$\$\\text{Outcome} \= \\begin{cases} \\text{Heads (0)} & \\text{if } \\text{Byte}\[0\] \< 128 \\ \\text{Tails (1)} & \\text{if } \\text{Byte}\[0\] \\ge 128 \\end{cases}\$\$

#### **2\. Dice**

* Consumes 4 bytes from the HMAC stream starting at offset 0\.  
* **Evaluation:**  
  \$\$\\text{UInt32} \= (\\text{Byte}\[0\] \\ll 24\) \\mid (\\text{Byte}\[1\] \\ll 16\) \\mid (\\text{Byte}\[2\] \\ll 8\) \\mid \\text{Byte}\[3\]\$\$  
  \$\$\\text{FloatVal} \= \\frac{\\text{UInt32}}{4294967296}\$\$  
  \$\$\\text{Dice Roll} \= \\frac{\\lfloor \\text{FloatVal} \\times 10000 \\rfloor}{100}\$\$

#### **3\. Mines (Fisher-Yates Grid Shuffling)**

* The board consists of an array \$A \= \[0, 1, 2, \\dots, 24\]\$.  
* To place \$M\$ mines, the shuffle performs \$M\$ iteration steps (\$i \= 0 \\dots M-1\$).  
* For step \$i\$, 4 bytes are read from the digest to form a floating point number \$f \\in \[0, 1)\$.  
* A target index \$j\$ is calculated as:  
  \$\$j \= i \+ \\lfloor f \\times (25 \- i) \\rfloor\$\$  
* Elements at index \$i\$ and index \$j\$ are swapped in \$A\$.  
* The mine positions are defined by the sub-array \$A\[0 \\dots M-1\]\$.

#### **4\. Plinko**

* For a board configured with \$R\$ rows (where \$R \\in \[8 \\dots 16\]\$), the RNG pipeline consumes \$R\$ continuous bytes.  
* Each row \$r\$ evaluates byte \$r\$:  
  \$\$\\text{Direction}\_r \= \\begin{cases} 0 \\text{ (Left)} & \\text{if } \\text{Byte}\[r\] \< 128 \\ 1 \\text{ (Right)} & \\text{if } \\text{Byte}\[r\] \\ge 128 \\end{cases}\$\$  
* The final landing slot index \$S\$ is calculated by summing all right-ward turns:  
  \$\$S \= \\sum\_{r=0}^{R-1} \\text{Direction}\_r \\quad \\text{where } S \\in \[0, R\]\$\$

---

# **4\. Plinko Canvas Synchronization Architecture**

To eliminate visual discrepancies between physics simulations and cryptographic outcomes, the Plinko system decouples trajectory path calculations from visual frame updates while guaranteeing exact convergence.

```
       [ Bet Placed / Nonce Incremented ]
                       |
                       v
     [ Synchronous HMAC-SHA256 Path Draw ]
     [ Outcome Array: e.g., [0, 1, 1, 0, 1] ]
                       |
                       v
   [ Generate Hermite Spline Trajectory Data ]
   [ Target Peg Coords: P0 -> P1 -> P2 ... ]
                       |
                       v
     [ Push Ball Object to Active Array ]
                       |
                       v
   [ Canvas requestAnimationFrame Loop (60fps) ]
   [ Evaluate Position at Timestamp t           ]
   [ Trigger Sound Synthesizer on Peg Impact   ]
                       |
                       v
     [ Ball Hits Final Bucket: Settlement ]
```

## **Deterministic Path & Trajectory Pre-computation**

1. **Instant Path Resolution:** On bet submission, the engine synchronously processes the HMAC-SHA256 stream for the current nonce to determine the complete path array \$D \= \[\\text{dir}\_0, \\text{dir}*1, \\dots, \\text{dir}*{R-1}\]\$.  
2. **Peg Coordinates Mapping:** The physics canvas maintains an absolute geometric map of all peg positions \$(x\_{r, p}, y\_{r, p})\$ based on dynamic Canvas width and row spacing constraints.  
3. **Spline Trajectory Generation:** Using the structural peg layout and the direction array \$D\$, the system constructs a piecewise cubic Hermite spline defining the ball center position \$(X(t), Y(t))\$ as a function of elapsed time \$t\$.

## **Physics Canvas Render Pipeline**

The render loop runs independently via `requestAnimationFrame` at 60 FPS:t  
interface ActiveBall {  
id: string;  
startTime: number;  
duration: number;  
path: (0 \| 1)\[\];  
trajectory: { x: number; y: number; pegImpactTime?: number }\[\];  
targetBucket: number;  
payoutMultiplier: number;  
}

````

* **Multi-Ball Concurrency:** Active balls are managed in a dynamic list (`activeBalls: ActiveBall[]`). Multiple balls can fall simultaneously without interfering with each other's paths or visual positioning.
* **Peg Collision Events:** At each frame, the animation engine evaluates whether a ball's elapsed time $t$ matches a peg impact timestamp $t_{\text{peg}}$. Upon matching:
  * The canvas triggers a subtle peg deflection animation (visual scale pulse).
  * A procedural audio event is emitted via `soundEngine.playPegTick()` using varying pitch modulations based on the current row depth.
* **Deterministic Settlement:** The visual trajectory guarantees the ball hits the target bucket centered at index $S$ at $t = t_{\text{final}}$, triggering the monetary state update, sound chime, and bankroll pulse concurrently.

---

## 5. iOS Safari PWA Configuration

The web application is fully optimized for iOS Safari PWA execution, providing a native, full-screen, borderless app experience that operates reliably offline.

### Web Application Manifest (`public/manifest.webmanifest`)

```json
{
  "short_name": "SandboxCasino",
  "name": "Provably Fair Sandbox Casino",
  "icons": [
    {
      "src": "/icons/icon-192.png",
      "type": "image/png",
      "sizes": "192x192",
      "purpose": "any maskable"
    },
    {
      "src": "/icons/icon-512.png",
      "type": "image/png",
      "sizes": "512x512",
      "purpose": "any maskable"
    }
  ],
  "start_url": "/",
  "background_color": "#0B0E14",
  "theme_color": "#0B0E14",
  "default_locale": "en",
  "display": "standalone",
  "orientation": "portrait"
}
````

## **Document Shell Meta Tag Integration (`index.html`)**

```
<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no, viewport-fit=cover" />
    
    <!-- iOS PWA Specific Tags -->
    <meta name="apple-mobile-web-app-capable" content="yes" />
    <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />
    <meta name="apple-mobile-web-app-title" content="Sandbox" />
    <link rel="apple-touch-icon" href="/icons/icon-192.png" />
    
    <!-- Manifest Linkage -->
    <link rel="manifest" href="/manifest.webmanifest" />
    
    <title>Provably Fair Architecture Sandbox</title>
  </head>
  <body class="bg-[#0B0E14] text-slate-100 antialiased select-none overscroll-none">
    <div id="root"></div>
    <script type="module" src="/src/main.tsx"></script>
  </body>
</html>
```

## **Viewport and Safe Area Handling**

To ensure compatibility with modern iOS devices (including notch and Dynamic Island offsets), CSS styling applies safe-area insets directly to structural containers:

```
/* Safe area padding implementations */
.app-header {
  padding-top: max(1rem, env(safe-area-inset-top));
  padding-left: max(1rem, env(safe-area-inset-left));
  padding-right: max(1rem, env(safe-area-inset-right));
}

.app-footer-nav {
  padding-bottom: max(1rem, env(safe-area-inset-bottom));
}
```

## **Workbox Offline Caching Strategy**

The PWA service worker is generated using `vite-plugin-pwa` configured for cache-first offline delivery:

```
// vite.config.ts PWA section excerpt
VitePWA({
  registerType: 'autoUpdate',
  manifestFilename: 'manifest.webmanifest',
  workbox: {
    globPatterns: ['**/*.{js,css,html,svg,png,ico,woff2}'],
    runtimeCaching: [
      {
        urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
        handler: 'CacheFirst',
        options: {
          cacheName: 'google-fonts-cache',
          expiration: {
            maxEntries: 10,
            maxAgeSeconds: 60 * 60 * 24 * 365 // 1 year
          },
          cacheableResponse: {
            statuses: [0, 200]
          }
        }
      }
    ]
  }
})
```

This service worker configuration ensures that once assets are cached during initial load, the application functions offline in zero-connectivity environments (such as flights or underground transit), preserving local state updates and cryptographic verifications without interruption.