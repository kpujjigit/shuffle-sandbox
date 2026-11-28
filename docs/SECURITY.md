# **Security, Integrity, and Compliance Specification**

This document defines the architectural boundaries, cryptographic standards, input validation policies, and deployment security headers for the client-side gaming simulator (`docs/SECURITY.md`).

# **1\. Scope & Legal/Regulatory Guardrails**

## **1.1 Non-Commercial Scope**

This application is strictly a personal, non-commercial, single-user client-side simulator. It operates entirely within the user's browser runtime using zero-value virtual counters ("Sandbox Coins"). Sandbox Coins hold no monetary value, cannot be earned as legal tender, and exist solely for simulation metrics.

## **1.2 Non-Gambling Architectural Boundaries**

To ensure the application remains strictly outside the legal definitions of real-money gambling, social casinos, or sweepstakes mechanisms, the codebase enforces the following architectural restrictions:

* **Zero Backend Ledger:** No user balances, transaction histories, or game states are stored on remote servers or database systems.  
* **No User Authentication:** The system omits account creation, profile management, OAuth flows, and session persistence beyond local browser storage.  
* **No Peer-to-Peer Transfers:** Users cannot transfer, gift, trade, or broadcast Sandbox Coins or game results to other users.  
* **No Payment Integration:** The client contains zero payment gateway SDKs, credit card processing scripts, cryptocurrency wallet integrations, or microtransaction interfaces.  
* **No Fiat or Crypto Conversion:** There are no mechanisms—direct, indirect, or via third-party APIs—to convert Sandbox Coins into real currency, tokens, goods, or services.  
* **No Prize Redemption:** The software contains no payout flows, reward catalogs, sweepstakes entries, or real-world redemption mechanics.

| Feature Category | Enforced Standard | Implementation Status |
| :---- | :---- | :---- |
| Real-Money Transactions | Strictly Prohibited | No payment code or endpoints present |
| User Registration | Omitted | Single-session local runtime only |
| Backend State Storage | Omitted | Local client storage only (`localStorage`/`IndexedDB`) |
| Asset Transferability | Disabled | Completely isolated local state |

---

# **2\. Cryptographic RNG & Fairness Invariants**

## **2.1 Cryptographic Entropy Source**

All pseudo-random state generation (seed creation, shuffle operations, and game outcome calculation) MUST rely exclusively on the browser's Cryptographically Secure Pseudorandom Number Generator (CSPRNG).

* **API Standard:** `window.crypto.getRandomValues()`  
* **Entropy Minimum:** Every generated server seed MUST contain at least 256 bits (32 bytes) of high-entropy randomness prior to encoding.

## **2.2 Provably Fair Commitment Scheme**

To eliminate outcome manipulation and hindsight bias, the application implements an explicit commitment-reveal protocol:

1. **Pre-Game Commitment:** Before a round begins, an active server seed is generated via CSPRNG. The public commitment hash is derived using `crypto.subtle.digest('SHA-256', ...)` and displayed to the user.  
2. **Client Seed Incorporation:** The user may supply a custom client seed string or accept a client-side CSPRNG default.  
3. **Deterministic Evaluation:** Game outcomes are computed by combining the unhashed server seed, client seed, and round nonce via HMAC-SHA256 or sequential SHA-256 hashing.  
4. **Reveal & Rotation:** The plaintext server seed remains concealed in memory until the user explicitly requests a seed rotation. Once rotated, the unhashed server seed is exposed in the UI for validation against the previously published SHA-256 commitment hash.

## **2.3 Verification Data Payload**

Every completed round MUST generate an immutable log record stored in the local audit history. Each audit record MUST contain the complete parameter set necessary for independent verification:

```
{
  "serverSeedHash": "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
  "clientSeed": "user-custom-seed-8842",
  "nonce": 42,
  "gameId": "mines",
  "params": {
    "minesCount": 3
  },
  "outcome": [2, 11, 19]
}
```

---

# **3\. Client-Side Storage & Input Sanitization**

## **3.1 State Hydration & Recovery**

All persistent client state loaded from `localStorage` or `IndexedDB` MUST undergo strict runtime type assertion and range verification during application boot:

* **Invalid Value Rejection:** Any state evaluating to `NaN`, `null`, `undefined`, `Infinity`, `-Infinity`, or non-numeric types where numbers are expected MUST be rejected immediately.  
* **Bounds Enforcement:** Balances and settings are validated against standard boundaries (e.g., balance \$\\ge 0\$).  
* **Automatic Graceful Recovery:** If storage corruption or invalid schema structures are detected, the system MUST purge the corrupted keys and re-initialize state to the default configuration without crashing the application runtime.

## **3.2 Bet Input & Parameter Bounds Checking**

All user-configurable parameters MUST be clamped and validated prior to triggering RNG execution:

| Parameter Type | Target Field | Valid Boundary Limits | Enforcement Behavior |
| :---- | :---- | :---- | :---- |
| Bet Amount | `wager` | \$\\text{Min: } 1 \\text{ coin} \\le \\text{Wager} \\le \\text{Current Balance}\$ | Clamped to balance limit; reject if \$\> \\text{balance}\$ |
| Game Param | `minesCount` | Integer: \$1 \\le N \\le 24\$ | Hard-coded UI clamp & validation throw |
| Game Param | `diceWinChance` | Float: \$1.00 \\le X \\le 98.00\$ | Truncated to 2 decimals; clamped to range |
| Game Param | `plinkoRows` | Integer: \$8 \\le R \\le 16\$ | Restored to range boundary if out-of-bounds |

## **3.3 Client Seed Sanitization**

Custom client seeds submitted via the user interface MUST be sanitized prior to state entry, display, or cryptographic digest:

* **Allowed Character Set:** ASCII alphanumeric characters, hyphens (`-`), and underscores (`_`) only. Regular expression pattern: `^[a-zA-Z0-9_-]+$`.  
* **Length Constraints:** Maximum length of 64 characters. Input exceeding this limit MUST be truncated immediately.  
* **Fallback Handling:** If a user submits an empty or invalid seed, the system defaults to a CSPRNG-generated string.

---

# **4\. Network Isolation & Cloudflare Pages Security Headers**

## **4.1 Zero-Trust Runtime Network Boundary**

The application operates as a standalone static bundle with complete network isolation:

* **Zero External APIs:** No remote runtime fetch/XHR calls to external service domains.  
* **Zero Third-Party Scripts:** No remote script tags, analytics packages, tracking beacons, or dynamic tag managers.  
* **Local Asset Bundling:** All fonts, icons, and static assets MUST be served strictly from the local origin bundle.

## **4.2 Cloudflare Pages Header Configuration**

To enforce origin isolation and browser-level defensive controls, a `public/_headers` configuration file MUST be deployed alongside the production static build.

```
/*
  Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'none'
  X-Content-Type-Options: nosniff
  X-Frame-Options: DENY
  Referrer-Policy: no-referrer
  Permissions-Policy: geolocation=(), camera=(), microphone=(), payment=()
```

## **4.3 Security Header Rationale**

* **Content-Security-Policy (CSP):** Restricts script execution to same-origin assets (`'self'`), blocks external network connections (`connect-src 'self'`), disables embedding in external frames (`frame-ancestors 'none'`), and prevents form submission redirects (`form-action 'none'`).  
* **X-Content-Type-Options:** Enforces `nosniff` to prevent browsers from MIME-sniffing response bodies away from the declared `Content-Type`.  
* **X-Frame-Options:** Set to `DENY` to prevent clickjacking attacks by forbidding framing across all domains.  
* **Referrer-Policy:** Set to `no-referrer` to prevent cross-origin leaks of private URL context.  
* **Permissions-Policy:** Completely disables access to hardware and payment APIs (`geolocation`, `camera`, `microphone`, `payment`).

