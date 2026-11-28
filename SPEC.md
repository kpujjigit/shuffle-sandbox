# **Technical Master Specification: SPEC.md**

## **Zero-Stake Progressive Web Application Platform Inspired by Shuffle Originals**

# **Section 1: Product Overview & Non-Goals**

## **1.1 Product Vision**

The target application is a high-performance, mobile-optimized Progressive Web Application (PWA) delivering arcade-style gaming experiences inspired by Shuffle Originals. The app provides low-friction, instant-load gaming tailored for iOS Safari ("Add to Home Screen") and desktop browsers. It focuses on deterministic mechanics, high-framerate visual execution, responsive touch/keyboard feedback, and mathematical transparency via client-side provable fairness.

## **1.2 Core Constraints & Non-Goals**

To eliminate compliance overhead and preserve immediate offline accessibility, the platform strictly adheres to the following structural non-goals:

* **Zero Real-Money Wagering:** No conversion mechanisms to legal tender or fiat equivalents exist anywhere in the code base.  
* **Zero External Deposits / Withdrawals:** The virtual economy is entirely self-contained. No payment gateways, crypto wallets, or API integrations with financial rails are present.  
* **Zero Prize Redemptions:** Virtual balances cannot be exchanged for physical goods, gift cards, or external services.  
* **Zero External Accounts & Authentication:** The client state operates without user registration, OAuth providers, or centralized backend accounts. All user data resides in browser storage.  
* **Zero Third-Party Trackers & Telemetry:** No analytics scripts, tracking cookies, advertising SDKs, or external logging endpoints are included.

# **Section 2: Core Currencies & Bankroll Loop**

## **2.1 Currency Definition**

The platform operates exclusively on a single virtual token: **Sandbox Coins (SBC)**. SBC carries zero monetary value and serves only as a scorekeeping tool for gaming sessions.

## **2.2 Initial State & Reload Mechanics**

* **Starting Balance:** New sessions initialize with exactly **10,000.00 SBC**.  
* **Automatic Reload Threshold:** If a user's balance drops below **100.00 SBC**, an instant top-up action becomes active on the main UI shell.  
* **One-Tap Reload Action:** Triggering the "+10,000 Reload" button instantly adds **10,000.00 SBC** to the current balance without requiring ads, cooldown timers, or external verification.  
* **Manual Hard Reset:** Accessible via the application settings drawer, allowing users to wipe local storage and reset back to the default state (10,000.00 SBC, cleared session stats, and reset seeds).

## **2.3 Betting Interface Controls**

Every game interface features a standardized control dock with quick-adjust balance modifiers:

* **Min:** Sets bet to minimum allowed increment (**1.00 SBC**).  
* **1/2:** Divides current bet by 2 (floored to 2 decimal places, minimum 1.00 SBC).  
* **2x:** Multiplies current bet by 2 (capped at current total balance).  
* **Max:** Sets bet to current total bankroll (or maximum single-round cap of **100,000.00 SBC**).

## **2.4 Session Metrics Tracking**

The state layer tracks live performance data within the current browser session:

* **Net P\&L:** Cumulative win/loss total in SBC relative to initial session start.  
* **Win/Loss Streak:** Active consecutive streak counter (e.g., \+4 Wins, \-2 Losses).  
* **Profit Graph:** Real-time sparkline visualization tracking bankroll delta across rounds.

# **Section 3: Game Specifications & Mathematical Models**

All games operate on a deterministic **98.00% Return to Player (RTP)** target, corresponding to a strict **2.00% House Edge**.

## **3.1 Coinflip**

### **3.1.1 Classic Mode**

* **Mechanics:** User selects outcome side: **Heads (0)** or **Tails (1)**. Probability of landing chosen side \= \$50.00%\$ (\$P \= 0.5\$).  
* **Payout Multiplier:** Fixed single-flip multiplier:

\$\$\\text{Multiplier} \= 1.96\\times\$\$

* **Continuous Mode (Streak Chaining):**  
  * Allows chaining up to 20 consecutive flips on a single initial stake.  
  * Multiplier scales compoundly per successful step: \$1.96^k\$ for step \$k \\in \[1, 20\]\$.  
  * Player may invoke **Cash Out** at any step prior to step 20\.  
  * A single incorrect pick forfeits the full accumulated stake and round earnings.  
* **Desktop Hotkeys:**  
  * `Space`: Trigger Flip / Cash Out  
  * `A`: Select Heads  
  * `D`: Select Tails  
  * `W`: Double Bet (2x)  
  * `S`: Halve Bet (1/2)

### **3.1.2 Target Mode**

* **Mechanics:** User selects target side, total flips \$N \\in \[1, 20\]\$, and minimum required hit count \$K \\in \[1, N\]\$.  
* **Probability Model:** Exact cumulative binomial distribution for \$X \\sim \\text{Binomial}(N, 0.5)\$:

\$\$P(X \\ge K) \= \\sum\_{i=K}^{N} \\binom{N}{i} \\cdot 0.5^N\$\$

* **Multiplier Calculation:** Payout is calculated using the 98.00% target return, truncated to 2 decimal places:

\$\$\\text{Multiplier} \= \\left\\lfloor \\frac{0.98}{P(X \\ge K)} \\cdot 100 \\right\\rfloor / 100\$\$

## **3.2 Mines**

* **Grid Configuration:** 5x5 matrix (25 tiles total).  
* **Configurable Parameters:** Mine count \$M \\in \[1, 24\]\$. Gem count \$G \= 25 \- M\$.  
* **Game Loop:** User clicks hidden tiles sequentially. Revealing a Gem increases current round payout multiplier. Revealing a Mine immediately ends the round and forfeits the wager. Cash Out is available at any time after \$\\ge 1\$ successful Gem reveal.  
* **Exact Multiplier Formula:** For \$D\$ safe diamond reveals (\$1 \\le D \\le 25 \- M\$):

\$\$\\text{Multiplier}(D) \= \\text{round}\\left(0.98 \\times \\prod\_{i=0}^{D-1} \\frac{25 \- i}{25 \- M \- i}, , 2\\right)\$\$

### **Mines Step-by-Step Multiplier Matrix Sample (\$M=3\$)**

* Reveal 1: \$0.98 \\times (25 / 22\) \= 1.11\\times\$  
* Reveal 2: \$0.98 \\times (25/22) \\times (24/21) \= 1.27\\times\$  
* Reveal 3: \$0.98 \\times (25/22) \\times (24/21) \\times (23/20) \= 1.46\\times\$

## **3.3 Dice**

* **Outcome Range:** Floating point result from `00.00` to `99.99` (10,000 discrete step outcomes).  
* **Configurable Parameters:** Win Chance \$W%\$ adjustable from `1.00%` to `98.00%` in `0.01%` increments. Direction toggle: **Roll Over** or **Roll Under**.  
* **Target Calculation:**  
  * For **Roll Under**: Target threshold \$T \= W\$. Win condition: \$\\text{Outcome} \< T\$.  
  * For **Roll Over**: Target threshold \$T \= 99.99 \- W\$. Win condition: \$\\text{Outcome} \> T\$.  
* **Multiplier Calculation:** Computed at 4 decimal places of accuracy using floor rounding:

\$\$\\text{Multiplier} \= \\left\\lfloor \\frac{98.00}{W} \\cdot 10000 \\right\\rfloor / 10000\$\$

* **Examples:**  
  * \$W \= 50.00% \\implies \\text{Multiplier} \= 1.9600\\times\$  
  * \$W \= 98.00% \\implies \\text{Multiplier} \= 1.0000\\times\$  
  * \$W \= 1.00% \\implies \\text{Multiplier} \= 98.0000\\times\$

## **3.4 Plinko**

* **Grid Configuration:** Pyramid peg layout with selectable row depth \$R \\in {8, 10, 12, 14, 16}\$ and selectable Risk Levels: **Low**, **Medium**, **High**.  
* **Physics Trajectory:** Ball experiences \$R\$ independent binary deflections (Left \= 0, Right \= 1), resolving to output bucket index \$B \\in \[0, R\]\$ following a binomial distribution \$B(R, 0.5)\$.

### **Complete Symmetric Payout Multiplier Tables (\~98.0% RTP)**

All five row counts are listed in full (bucket index 0 to R). RTP is \$\\sum_i \\binom{R}{i} 0.5^R \\cdot \\text{Multiplier}_i\$. These values are the source of truth for `src/core/math.ts`, and unit tests pin them.

| Row Count | Risk Level | Multiplier Distribution (Symmetric: Index 0 to R) | RTP |
| :---- | :---- | :---- | :---- |
| **8 Rows** | **Low** | `[5.6x, 2.1x, 1.1x, 1.0x, 0.5x, 1.0x, 1.1x, 2.1x, 5.6x]` | 98.98% |
|  | **Medium** | `[13.0x, 3.0x, 1.3x, 0.7x, 0.4x, 0.7x, 1.3x, 3.0x, 13.0x]` | 98.91% |
|  | **High** | `[29.0x, 4.0x, 1.5x, 0.3x, 0.2x, 0.3x, 1.5x, 4.0x, 29.0x]` | 99.06% |
| **10 Rows** | **Low** | `[7.56x, 2.63x, 1.49x, 1.14x, 0.95x, 0.51x, 0.95x, 1.14x, 1.49x, 2.63x, 7.56x]` | 97.94% |
|  | **Medium** | `[20.39x, 5.92x, 2.31x, 1.17x, 0.64x, 0.34x, 0.64x, 1.17x, 2.31x, 5.92x, 20.39x]` | 97.89% |
|  | **High** | `[68.71x, 10.48x, 3.14x, 0.9x, 0.26x, 0.2x, 0.26x, 0.9x, 3.14x, 10.48x, 68.71x]` | 98.17% |
| **12 Rows** | **Low** | `[10.0x, 3.0x, 1.6x, 1.4x, 1.1x, 1.0x, 0.5x, 1.0x, 1.1x, 1.4x, 1.6x, 3.0x, 10.0x]` | 98.98% |
|  | **Medium** | `[33.0x, 11.0x, 4.0x, 2.0x, 1.1x, 0.6x, 0.3x, 0.6x, 1.1x, 2.0x, 4.0x, 11.0x, 33.0x]` | 98.99% |
|  | **High** | `[170.0x, 24.0x, 8.1x, 2.0x, 0.7x, 0.2x, 0.2x, 0.2x, 0.7x, 2.0x, 8.1x, 24.0x, 170.0x]` | 99.12% |
| **14 Rows** | **Low** | `[12.77x, 5.14x, 1.91x, 1.51x, 1.25x, 1.1x, 0.97x, 0.5x, 0.97x, 1.1x, 1.25x, 1.51x, 1.91x, 5.14x, 12.77x]` | 98.05% |
|  | **Medium** | `[59.57x, 20.53x, 6.54x, 3.25x, 1.75x, 1.01x, 0.54x, 0.3x, 0.54x, 1.01x, 1.75x, 3.25x, 6.54x, 20.53x, 59.57x]` | 98.09% |
|  | **High** | `[415.85x, 57.76x, 14.69x, 4.85x, 1.87x, 0.44x, 0.2x, 0.2x, 0.2x, 0.44x, 1.87x, 4.85x, 14.69x, 57.76x, 415.85x]` | 97.94% |
| **16 Rows** | **Low** | `[16.0x, 9.0x, 2.0x, 1.6x, 1.4x, 1.1x, 1.1x, 1.0x, 0.5x, 1.0x, 1.1x, 1.1x, 1.4x, 1.6x, 2.0x, 9.0x, 16.0x]` | 98.01% |
|  | **Medium** | `[110.0x, 41.0x, 10.0x, 5.0x, 3.0x, 1.5x, 1.0x, 0.5x, 0.3x, 0.5x, 1.0x, 1.5x, 3.0x, 5.0x, 10.0x, 41.0x, 110.0x]` | 98.99% |
|  | **High** | `[1000.0x, 130.0x, 26.0x, 9.0x, 4.0x, 2.0x, 0.2x, 0.2x, 0.2x, 0.2x, 0.2x, 2.0x, 4.0x, 9.0x, 26.0x, 130.0x, 1000.0x]` | 98.98% |

**Revision note (16 Rows / Low):** the original table `[16.0x, 9.0x, 2.0x, 1.4x, 1.2x, 1.1x, 1.0x, 0.5x, 0.5x, 0.5x, …]` returned only 76.65%. It was recalibrated to 98.01%, keeping the 16.0x outer edges and the 0.5x centre floor.

### **10-Row and 14-Row Interpolation Method**

The 10- and 14-row tables above come from binomial probability scaling of the neighbouring explicit ("anchor") tables:

\$\$\\text{Multiplier}(R, \\text{Risk}, i) \= \\text{round}\\left( \\frac{0.98 \\times S(\\text{Risk}, i)}{\\binom{R}{i} \\cdot 0.5^R}, 2 \\right)\$\$

The shape vector \$S\$ is built from the anchor tables at \$R-2\$ and \$R+2\$ (8 and 12 for \$R=10\$, 12 and 16 for \$R=14\$):

1. For each bucket \$i\$, take the normalized position \$x = i / R\$.
2. In each anchor table \$A\$ (length \$n+1\$), linearly interpolate \$\\ln A\$ at position \$x \\cdot n\$.
3. The weight \$w_i\$ is the geometric mean of the two interpolated anchor multipliers: \$w_i = \\exp\\big((\\ln A_{R-2}(x) + \\ln A_{R+2}(x)) / 2\\big)\$.
4. \$S(\\text{Risk}, i) = \\dfrac{P_i \\, w_i}{\\sum_j P_j \\, w_j}\$, where \$P_i = \\binom{R}{i} 0.5^R\$. This makes the RTP exactly 98% before rounding to 2 decimals.

Implementation: `derivePlinkoTable()` in `src/core/math.ts`. The shipped tables are frozen literals (`PLINKO_DERIVED_TABLES`), and a unit test asserts that they equal this derivation.

# **Section 4: Provably Fair Architecture**

```
         +-------------------------------------------------------+
         |                 Client State Storage                  |
         |  - Server Seed (Unrevealed / Secret)                  |
         |  - Client Seed (User Editable)                        |
         |  - Nonce (Integer Counter, Increment per Bet)         |
         +-------------------------------------------------------+
                                    |
                                    v
+-------------------------------------------------------------------------+
|                              RNG Engine                                 |
|                                                                         |
|  1. Generate SHA-256 Hash of Secret Server Seed (Displayed in UI Header)|
|  2. Combine: Message = ClientSeed + ":" + Nonce                         |
|  3. Compute: HMAC-SHA256(Key = ServerSeed, Message = Message)           |
|  4. Extract: Bytes from HMAC Output Digest                              |
|  5. Convert: Map Bytes to Normalized Range [0.00, 1.00)                 |
+-------------------------------------------------------------------------+
                                    |
                                    v
+-------------------------------------------------------------------------+
|                              Game Logic                                 |
|                                                                         |
|  - Coinflip: Result < 0.5 ? Heads : Tails                               |
|  - Dice: Math.floor(Result * 10000) / 100                               |
|  - Mines: Fisher-Yates Shuffle on 25 Tiles                              |
|  - Plinko: Bit-mask evaluation of HMAC byte stream for R directions     |
+-------------------------------------------------------------------------+
```

## **4.1 Drawer UI Components**

Every game header includes an interactive verification modal containing:

1. **Active Server Seed Hash:** Hex string of `SHA-256(Active Server Seed)`.  
2. **Active Client Seed:** Editable input string (defaults to random string).  
3. **Current Nonce:** Integer counter incremented by 1 per game round.  
4. **Rotate Server Seed Button:** Commits active seed to history, reveals unhashed secret key, and generates a new cryptographically secure random server seed.  
5. **Interactive Re-calculator:** Verification tool allowing users to enter any historical combination of `Server Seed`, `Client Seed`, and `Nonce` to verify exact round outcomes.

## **4.2 HMAC-SHA256 Result Generation Engine**

```
import { hmac } from '@noble/hashes/hmac';
import { sha256 } from '@noble/hashes/sha256';
import { bytesToHex } from '@noble/hashes/utils';

export function generateBytes(
  serverSeed: string,
  clientSeed: string,
  nonce: number,
  count: number = 32
): Uint8Array {
  const message = `${clientSeed}:${nonce}`;
  const hmacOutput = hmac(sha256, serverSeed, message);
  return hmacOutput.slice(0, count);
}

export function generateFloats(
  serverSeed: string,
  clientSeed: string,
  nonce: number,
  count: number
): number[] {
  const bytes = generateBytes(serverSeed, clientSeed, nonce, count * 4);
  const floats: number[] = [];
  for (let i = 0; i < count; i++) {
    const offset = i * 4;
    const value =
      (bytes[offset] << 24) |
      (bytes[offset + 1] << 16) |
      (bytes[offset + 2] << 8) |
      bytes[offset + 3];
    floats.push((value >>> 0) / 4294967296);
  }
  return floats;
}
```

# **Section 5: Phased Implementation Plan**

## **Phase 1: Core Architecture & PWA Foundation**

* Scaffold React 18 application using Vite and TypeScript.  
* Configure `vite-plugin-pwa` with web app manifest, offline asset caching strategy, and custom install prompt integration.  
* Implement UI styling baseline using Tailwind CSS configured with custom color scales and typographic hierarchies.  
* Build browser state engine utilizing IndexedDB (via `idb`) with `localStorage` fallback for persistent storage of bankroll, settings, and seed parameters.

## **Phase 2: Mathematical Engine & Deterministic RNG**

* Write zero-dependency math library (`src/core/math.ts`) implementing combinations, permutations, exact binomial distribution evaluations, and precision multiplier calculators.  
* Implement deterministic RNG module (`src/core/rng.ts`) using `@noble/hashes`.  
* Build tests in Vitest validating exact mathematical outputs, house edge enforcement, and RNG reproducibility across 100,000 simulated iterations.

```
// Test Verification Suite Excerpt
import { describe, it, expect } from 'vitest';
import { calculateDiceMultiplier, calculateMinesMultiplier } from '../src/core/math';

describe('Math Engine RTP Verification', () => {
  it('enforces 98% RTP on Dice multipliers', () => {
    expect(calculateDiceMultiplier(50.0)).toBe(1.96);
    expect(calculateDiceMultiplier(98.0)).toBe(1.0);
    expect(calculateDiceMultiplier(1.0)).toBe(98.0);
  });

  it('calculates exact Mines multipliers', () => {
    // 3 Mines, 1st reveal: 0.98 * (25/22) = 1.1136... -> 1.11
    expect(calculateMinesMultiplier(3, 1)).toBe(1.11);
  });
});
```

## **Phase 3: Shell Layout & Fast-Loop Games**

* Construct main UI framework: persistent top navigation bar (bankroll display, reload trigger), tabbed game switcher, unified bottom bet control dock, and Provably Fair drawer component.  
* Build **Coinflip** module: supports single-click classic mode, streak-based continuous mode, and target hit selector with keyboard shortcut handlers (`Space`, `A`, `S`, `W`, `D`).  
* Build **Dice** module: includes interactive slider, target mode toggle, live win chance feedback, and one-tap roll execution.

## **Phase 4: Complex Canvas Rendering, Audio & Haptics**

* Build **Mines** tile grid: features smooth flip animations, dynamic multiplier tooltips, and clear reveal sequences.  
* Build **Plinko** engine: features HTML5 Canvas renderer operating at 60fps, utilizing an internal physics pipeline locked to deterministic path structures calculated by the RNG engine.  
* Build Web Audio API synthetic sound generator (`src/core/audio.ts`): provides procedural audio feedback for button clicks, coin flips, peg bounces, safe tile reveals, and win/loss indicators.  
* Integrate navigator haptics (`navigator.vibrate`) for tactile responses on mobile Safari/Chrome.

## **Phase 5: Production Deployment & Verification**

* Configure Cloudflare Pages pipeline including `_headers` file for header security enforcement:

t  
/\*  
X-Frame-Options: DENY  
X-Content-Type-Options: nosniff  
Referrer-Policy: strict-origin-when-cross-origin  
Content-Security-Policy: default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; connect-src 'self';

```

* Verify PWA offline capability via Service Worker asset caching tests.
* Execute automated Google Lighthouse audit targeted at reaching scores of 100 on Performance, Accessibility, Best Practices, and PWA metrics.
```

