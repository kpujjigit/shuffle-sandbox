# iOS App (Capacitor)

Shuffle Sandbox ships as a PWA first. The `ios/` folder wraps the **same offline `dist/` bundle** in a Capacitor shell for two things the PWA cannot do on iPhone:

1. **Real haptics.** iOS Safari has no `navigator.vibrate()`, so the PWA is silent there. Inside the app, `src/platform/haptics.ts` drives the Taptic Engine through `@capacitor/haptics`.
2. **A real app icon and launch screen**, generated from `resources/`.

Everything else is unchanged. There is no `server.url` in `capacitor.config.ts`, so the WebView only ever loads the bundled files (docs/SECURITY.md §4.1). The service worker is skipped inside the app because WKWebView does not expose it on the `capacitor://` scheme, and it is not needed there.

## How haptics are chosen

| Where it runs | Back end | Notes |
| :-- | :-- | :-- |
| iOS app (Capacitor) | `@capacitor/haptics` | Loaded lazily, only when `window.Capacitor.isNativePlatform()` is true. |
| Android browser / PWA | `navigator.vibrate()` | Patterns from docs/DESIGN_SYSTEM.md. |
| iOS Safari, desktop | No-op | Callers never need to check. |

| Event | Web pattern | iOS haptic |
| :-- | :-- | :-- |
| Button tap | `8` | Impact, light |
| Reveal (streak step, Mines gem) | `[10, 20]` | Impact, medium |
| Bust | `[40, 30, 40]` | Notification, error |
| Collect / win (incl. a Plinko bucket above 1×) | `[15, 15, 30]` | Notification, success |

The Settings drawer has a Haptics toggle (stored in `settings.haptics`).

## Checklist on your Mac

You need a Mac with the current **Xcode** from the Mac App Store, and Node 22 (`.nvmrc` / `engines`).

1. **Get the branch and install.**
   ```sh
   git pull && npm ci
   ```
2. **Build the web bundle and copy it into the iOS project.** Run this after every web change.
   ```sh
   npm run ios:sync        # = npm run build && npx cap sync ios
   ```
3. **Open Xcode.**
   ```sh
   npm run ios:open        # = npx cap open ios
   ```
   The first open resolves Swift packages (Capacitor itself, from GitHub). Wait for it to finish in the Xcode status bar.
4. **Signing.** Select the **App** target, then **Signing & Capabilities**:
   - Tick **Automatically manage signing** and pick your **Team**.
   - **Free option:** add your Apple ID in Xcode › Settings › Accounts and pick your "Personal Team". Apps signed this way expire after **7 days** (rebuild to refresh), and you can't use TestFlight.
   - **Paid option:** Apple Developer Program, $99/yr. One-year signing plus TestFlight.
   - If Xcode says the bundle ID is taken, change `com.kpujjigit.shufflesandbox` to something unique in **both** Xcode and `capacitor.config.ts` (`appId`).
5. **Run on your iPhone.** Plug it in (or pair over Wi‑Fi), choose it as the run destination, press **Run** (⌘R).
   - First time only: on the phone, enable **Settings › Privacy & Security › Developer Mode** and restart.
   - Free signing only: trust the developer under **Settings › General › VPN & Device Management**.
6. **Check haptics.** Flip a coin or roll dice. Wins tap "success", losses buzz "error". Toggle it off in Settings to confirm the switch.
7. **Optional: TestFlight** (paid account only).
   - Create the app in App Store Connect with the same bundle ID.
   - In Xcode: set the destination to **Any iOS Device (arm64)**, then **Product › Archive › Distribute App › TestFlight & App Store**.
   - `ITSAppUsesNonExemptEncryption` is already `false` (the app only hashes with the OS's Web Crypto), so no export-compliance prompt.
   - Add yourself as an internal tester and install via the TestFlight app.

## App Store reality check

Apple reviews simulated casino-style apps strictly (App Review Guidelines 4.3 and 5.3, plus age rating questions on simulated gambling) even with zero-value coins. This project targets **personal install and TestFlight internal testing**, which do not go through full App Review. Public release is out of scope.

## Icon and splash

The current art is a **placeholder** (coin mark on the canvas colour). To replace it:

1. Drop new files into `resources/`: `icon-only.png` (1024×1024, no transparency, no rounded corners), `splash.png` and `splash-dark.png` (2732×2732, artwork centred within the middle ~1200px).
2. Run `npm run ios:assets`, then `npm run ios:sync`.

`resources/icon.svg` and `resources/splash.svg` are the editable sources of the placeholders.

## Things to know

- **Separate data.** The app and the PWA in Safari have separate storage, so balances and logs do not carry over between them.
- **Storage.** The app keeps `localStorage` like the PWA. iOS can clear WebView data only if the app is deleted or the device is critically low on space.
- **Generated files.** `ios/App/App/public/` and `capacitor.config.json` are rebuilt by `cap sync` and are git-ignored.
