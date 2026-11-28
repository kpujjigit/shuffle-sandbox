# **UI/UX Design System Specification**

`docs/DESIGN_SYSTEM.md` • Mobile-First Gaming Studio Interface

---

# **1\. Aesthetic Direction & Palette Tokens**

The UI is built around a high-contrast dark-mode gaming studio aesthetic tailored specifically for modern OLED displays (e.g., iPhone Super Retina XDR) and low-eye-strain evening sessions. True black deep obsidian surfaces minimize pixel power consumption on OLED panels while providing high visual depth for vibrant primary and secondary state accents.

## **Design Principles**

* **OLED Depth Hierarchy:** Pure background contrast layered with subtly lightened structural surfaces to define containment without visual noise.  
* **Functional Color Assignment:** Color serves strict state-communication roles—Emerald for positive economy/wins, Violet for high stakes, Crimson for critical risk/busts, and Amber for currency.  
* **Subdued Chromatic Noise:** Neutral surfaces stay cool-toned to prevent interference with visual cues during rapid gameplay.

## **Palette Tokens**

| Token Name | Hex Code | Visual Role & Usage Scope |
| :---- | :---- | :---- |
| `Canvas Background` | `#0B0E14` | Deep Obsidian. Main viewport background shell. |
| `Elevated Surface` | `#131822` | Slate Surface. Container cards, modal body backgrounds, dynamic panels. |
| `Interactive Control` | `#1C2331` | Elevated Charcoal. Unfocused inputs, idle toggle backgrounds, inactive buttons. |
| `Subtle Border` | `#262F40` | Low-contrast strokes, dividers, panel outlines, structural borders. |
| `Primary Accent` | `#10B981` | Emerald Pulse. Primary CTAs, active play actions, win states, Cash Out buttons. |
| `Secondary Accent` | `#8B5CF6` | Electric Violet. Multiplier indicators, active win streak badges, high-risk toggles. |
| `Secondary Accent Fill` | `#7C3AED` | Deeper violet for filled surfaces that carry white text (selected toggles, violet CTAs, top Plinko buckets), so they clear WCAG AA 4.5:1. |
| `Warning / Mine` | `#F43F5E` | Crimson Alert. Mine traps, bust indicators, destructive inputs, error toasts. |
| `Gold Coin Accent` | `#F59E0B` | Amber Coin. Sandbox balance counters, reward highlights, currency iconography. |
| `Primary Text` | `#F8FAFC` | High-contrast headers, active input values, focal labels. |
| `Secondary Text` | `#94A3B8` | Descriptive labels, secondary tab states, inactive control text. |
| `Muted Text` | `#8390A6` | Footer micro-copy, disabled states, structural sub-captions, hash previews. |

---

# **2\. Typography & Tabular Numerals**

The typography system relies on a structural dual-font architecture: a humanistic sans-serif for interface navigation and a fixed-width monospace font for all financial, numeric, and cryptographic displays.

## **Font Families**

* **Primary UI Font:** `Inter`, `-apple-system`, `BlinkMacSystemFont`, `system-ui`, sans-serif.  
* **Monospace / Numeric Font:** `JetBrains Mono`, `ui-monospace`, `Menlo`, `Monaco`, monospace.

## **Numeric Display Rules**

To prevent layout jitter and horizontal shift during high-frequency balance adjustments, live multiplier count-ups, or hash generation, all numeric displays **must** enforce tabular numeral spacing via CSS rules:

```
.numeric-display {
  font-family: 'JetBrains Mono', monospace;
  font-variant-numeric: tabular-nums lining-nums;
  letter-spacing: -0.02em;
}
```

## **Type Scale**

| Role | Font Family | Size | Weight | Line Height | CSS Implementation |
| :---- | :---- | :---- | :---- | :---- | :---- |
| **Display / Multiplier** | `JetBrains Mono` | 28px | 800 Bold | 1.0 | `text-3xl font-extrabold tabular-nums` |
| **Header / Top Bar** | `Inter` | 16px | 700 Bold | 1.2 | `text-base font-bold` |
| **Section Title** | `Inter` | 14px | 600 SemiBold | 1.25 | `text-sm font-semibold` |
| **Body / Input Text** | `Inter` | 12px | 400 Regular | 1.4 | `text-xs font-normal` |
| **Numeric Value** | `JetBrains Mono` | 12px | 500 Medium | 1.2 | `text-xs font-medium tabular-nums` |
| **Micro Label / Hash** | `JetBrains Mono` | 10px | 400 Regular | 1.2 | `text-[10px] font-normal tabular-nums` |

---

# **3\. Mobile-First Ergonomics & Thumb-Zone Layout**

The interface uses a strict single-viewport constraints model to prevent full-page layout scrolling during active touch input. All interactive elements are arranged within reach of one-handed thumb interaction.

```
+-------------------------------------------------------+
|  TOP BAR (56px + Safe Area Top)                       |
|  [Logo]                [ Balance: 1,250.00 [+] ] [Shield] |
+-------------------------------------------------------+
|  GAME SWITCHER STRIP (44px)                           |
|  ( Coin Flip )  ( Mines )  ( Dice )  ( Plinko )       |
+-------------------------------------------------------+
|                                                       |
|  CENTER STAGE (flex-1)                                |
|  Dynamic Gameplay Canvas                              |
|  - 3D Coin Flip Render Stage                          |
|  - 5x5 Grid / Mine Map                                |
|  - 0-100 Interactive Slider                           |
|  - Plinko Board & Multiplier Buckets                  |
|                                                       |
+-------------------------------------------------------+
|  BOTTOM CONTROL DOCK (Safe Area Bottom)               |
|  +-------------------------------------------------+  |
|  | Bet Amount: [ 10.00 ]  [1/2]  [2x]  [MAX]      |  |
|  +-------------------------------------------------+  |
|  | Mode / Risk Selector (e.g., Mines: 3, Risk: High) |  |
|  +-------------------------------------------------+  |
|  | PRIMARY ACTION CTA (52px Height)                |  |
|  | [ FLIP COIN / BET / CASH OUT ]                  |  |
|  +-------------------------------------------------+  |
+-------------------------------------------------------+
```

## **Layout Specifications**

* **Viewport Bounds:** Enforce `height: 100dvh; width: 100vw; overflow: hidden;` on the application root.  
* **Top Bar Structure:** Height fixed at `56px + env(safe-area-inset-top)`. Holds app branding, the sandbox balance chip with a built-in one-tap refill icon button, and the Provably Fair modal launcher icon.  
* **Game Switcher Strip:** Height fixed at `44px`. Features a horizontal overflow scroll container (with scrollbars hidden) housing pill-shaped selector tabs.  
* **Center Stage Flex Container:** Expands dynamically via `flex: 1` to fill remaining vertical space between top navigation and bottom controls. Game boards center within this area.  
* **Bottom Control Dock:** Fixed at viewport bottom with baseline padding matching `env(safe-area-inset-bottom)`. Encloses input adjusters, risk configurations, and the main action CTA button.

---

# **4\. Component States & Micro-Interactions**

## **Touch Targets & Hit Areas**

* All touch-interactive components (buttons, tile selectors, quick bet multipliers, tab items) must observe a **minimum dimension of 44x44px** to guarantee reliable tap recognition.  
* Small icons (16px or 20px visual glyphs) must be padded internally to maintain the standard 44x44px hit boundary.

## **Micro-Interaction Specifications**

### **1\. Coinflip 3D Flip Sequence**

* **Engine:** Framer Motion / CSS 3D Transforms.  
* **Transform Properties:** `rotateY` degrees transition from `0deg` to `1440deg` (4 full rotations) \+ target side offset (`0deg` for Heads, `180deg` for Tails).  
* **Timing & Easing:** Duration `450ms`, easing curve `cubic-bezier(0.15, 0.85, 0.35, 1.2)`.  
* **Visual FX:** Dynamic radial drop-shadow blur scales during peak rotation to simulate depth.

### **2\. Mines Tile Reveal**

* **State Unrevealed:** Background `#1C2331`, border `#262F40`. Scale `1.0`.  
* **State Reveal (Gem):** Scale transition from `0.85` to `1.05` to `1.0` using a spring stiffness configuration (`stiffness: 400`, `damping: 25`). Background transitions to `#131822` with a subtle inner glow of `#10B98133`.  
* **State Reveal (Mine):** Instant background switch to `#F43F5E1A`, border to `#F43F5E`, paired with a horizontal shake animation (5px oscillation over 200ms).

### **3\. Dice Range Slider Marker**

* **Interaction:** Drag or tap along track updating target threshold.  
* **Visual FX:** Marker spring-glides smoothly to touch position (`duration: 150ms`). Winning outcome region highlights in `#10B98122`, while loss region fills with `#F43F5E1A`.

### **4\. Plinko Bucket Collision**

* **Trigger:** Physics collision event between ball rigid body and bottom multiplier bucket.  
* **Visual FX:** Bucket background flashes to `#8B5CF640` with a vertical translation downward of `3px`, rebounding to original alignment over `120ms`.

## **Procedural Audio & Haptics**

```
+-------------------+--------------------------------+----------------------------+
| Game Event        | Audio Synthesis Signature      | Device Vibration Pattern   |
+-------------------+--------------------------------+----------------------------+
| Button Tap        | 800Hz sine ping, 15ms duration | navigator.vibrate(8)       |
| Tile Flip (Gem)   | 1200Hz -> 1600Hz ascending     | navigator.vibrate([10,20]) |
| Bust / Mine Trap  | 150Hz sawtooth drop, 180ms     | navigator.vibrate([40, 30, 40]) |
| Multiplier Cashout| 440Hz -> 880Hz arpeggio chord  | navigator.vibrate([15, 15, 30]) |
+-------------------+--------------------------------+----------------------------+
```

* **Audio Layer:** Built using Web Audio API synthesis (no external MP3 downloads required). Mute toggle controls audio context gain node (`0` volume when muted).  
* **Haptic Feedback:** Vibrations execute via `navigator.vibrate()` calls, automatically skipped on unsupported browser environments.

