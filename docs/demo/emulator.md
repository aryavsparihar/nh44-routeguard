# Demo on an Android emulator (installed PWA)

How to show RouteGuard as an installed app on a phone without deploying it.
Tried on 29 Nov 2026 on an Apple M4 Mac: Android 35 (Google Play image),
Chrome 124.

**Why `localhost`:** the emulator's `localhost:3000` is pointed at the laptop
with `adb reverse`. Browsers treat `localhost` as secure, so the service
worker, installing, offline mode and Clerk sign-in all work over plain http.
A LAN address like `http://192.168.x.x:3000` is not secure: no service worker,
and Clerk sign-in loops.

## One-time setup (macOS)

```bash
brew install --cask android-commandlinetools
```

The tools need Java 17 or newer (`brew install openjdk@17`). Set these in the
shell you use:

```bash
export ANDROID_SDK_ROOT=/opt/homebrew/share/android-commandlinetools
export PATH="$ANDROID_SDK_ROOT/emulator:$ANDROID_SDK_ROOT/platform-tools:$ANDROID_SDK_ROOT/cmdline-tools/latest/bin:$PATH"
```

1. `sdkmanager --licenses` and read and accept Google's SDK licenses yourself.
2. `sdkmanager "platform-tools" "emulator" "system-images;android-35;google_apis_playstore;arm64-v8a"`
   (a few GB). Use a **Google Play** image: it has Chrome.
3. `avdmanager create avd -n RouteGuard_Pixel -k "system-images;android-35;google_apis_playstore;arm64-v8a" -d pixel_7`
4. In `~/.android/avd/RouteGuard_Pixel.avd/config.ini` set
   `hw.keyboard=yes` (type with the laptop keyboard) and
   `hw.gpu.mode=swiftshader_indirect`. With the default GPU mode on our Mac
   the map stayed grey (no streets, no road line) while the rest of the page
   worked; software graphics draws it correctly.
5. First start: open Chrome in the emulator and get past its welcome screen
   ("Use without an account").

## Before the demo

1. Production build on the laptop (the service worker only runs in one):
   ```bash
   npm run build && npm start
   ```
2. Start the phone and connect it to the laptop:
   ```bash
   npm run demo:phone
   ```
   This runs `scripts/demo/phone.sh`: `emulator -avd RouteGuard_Pixel -gpu swiftshader_indirect -no-boot-anim`, then `adb reverse tcp:3000 tcp:3000` once it has booted, and checks the graphics mode and that the app answers. **Always start it this way**, not with a bare `emulator -avd …`: Quick Boot resumes from a saved snapshot, and the snapshot keeps the graphics mode it was saved with, ignoring `config.ini`. A snapshot saved with the Mac's GPU (`host`) brings the blank map back. The `-gpu` flag wins; if an emulator is already running with `host` graphics, the script restarts it.
3. In the emulator's Chrome open `http://localhost:3000`, then menu (⋮) →
   **Add to Home screen** → **Install** → **Add to home screen**. RouteGuard
   gets an icon and opens full screen with no address bar. (The small Chrome
   badge on the icon is normal for `localhost`; on the deployed HTTPS site
   Chrome makes a full app.)
4. Open the app from the icon, scroll the map into view and pan along the
   road once, so the map tiles are saved for the offline part.
5. Sign in once with a demo account (README, code `424242`) if you'll show
   the board or `/me`.

Don't force-stop Chrome in the emulator: the launcher then hides the
RouteGuard icon until you add it again.

## Showing offline

Airplane mode alone does **not** cut the app off, because `adb reverse` goes
over the emulator's own cable to the laptop, not over its network. To show
"no signal":

```bash
adb shell cmd connectivity airplane-mode enable
adb reverse --remove tcp:3000
```

The app shows "You're offline. Showing what this phone saved last", the
last scores, the map, the 48 h strip and the advisor. A report written now
waits in the outbox. To come back online:

```bash
adb shell cmd connectivity airplane-mode disable
adb reverse tcp:3000 tcp:3000
```

## On a real Android phone

The same works on a phone plugged in by USB with USB debugging on:
`adb reverse tcp:3000 tcp:3000`, then open `http://localhost:3000` in Chrome
on the phone.
