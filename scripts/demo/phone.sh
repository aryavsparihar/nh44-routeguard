#!/usr/bin/env bash
# Start the demo phone: the Android emulator from docs/demo/emulator.md,
# with software graphics, connected to the app on this laptop.
#
#   npm run demo:phone
#
# Why "-gpu swiftshader_indirect" on the command line: with the Mac's own GPU
# ("host") the MapLibre map draws blank while the rest of the page works.
# The AVD's config.ini says swiftshader, but Quick Boot resumes from a saved
# snapshot that keeps the graphics mode it was saved with, so a snapshot made
# with "host" brings the blank map back. The flag wins over both; when the
# snapshot's mode differs, the emulator cold-boots once and saves a new one.
set -euo pipefail

SDK="${ANDROID_SDK_ROOT:-/opt/homebrew/share/android-commandlinetools}"
export PATH="$SDK/emulator:$SDK/platform-tools:$PATH"
AVD="${AVD:-RouteGuard_Pixel}"
GPU="swiftshader_indirect"
PORT="${PORT:-3000}"
HW="$HOME/.android/avd/$AVD.avd/hardware-qemu.ini"

for tool in emulator adb; do
  command -v "$tool" >/dev/null || { echo "✗ $tool not found. One-time setup: docs/demo/emulator.md"; exit 1; }
done

# No pipe into grep -q here: with pipefail an early grep exit can fail the test.
running() { case "$(adb devices 2>/dev/null)" in *emulator-*) return 0 ;; *) return 1 ;; esac; }
# The emulator records -gpu swiftshader_indirect as "swiftshader".
software_gpu() { case "$(gpu_mode)" in swiftshader*) return 0 ;; *) return 1 ;; esac; }
gpu_mode() { sed -n 's/^hw\.gpu\.mode *= *//p' "$HW" 2>/dev/null | tr -d '[:space:]'; }

if running; then
  if ! software_gpu; then
    echo "An emulator is running with \"$(gpu_mode)\" graphics, so the map would be blank. Restarting it."
    adb emu kill >/dev/null 2>&1 || true
    while running; do sleep 1; done
  else
    echo "✓ Emulator already running with $GPU graphics"
  fi
fi

if ! running; then
  echo "Starting $AVD with $GPU graphics…"
  nohup emulator -avd "$AVD" -gpu "$GPU" -no-boot-anim >/dev/null 2>&1 &
  disown
fi

adb wait-for-device
until [ "$(adb shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" = "1" ]; do sleep 2; done
echo "✓ Booted"

if software_gpu; then echo "✓ Graphics: $GPU (the map will draw)"; else
  echo "✗ Graphics: $(gpu_mode). The map may be blank: run 'adb emu kill' and this script again."; fi

adb reverse "tcp:$PORT" "tcp:$PORT" >/dev/null
echo "✓ The emulator's localhost:$PORT is this laptop's"

if curl -fsS -o /dev/null --max-time 5 "http://localhost:$PORT/api/v1/health"; then
  echo "✓ The app answers on localhost:$PORT"
else
  echo "! Nothing answers on localhost:$PORT yet. Start it: npm run build && npm start"
fi
echo "Open RouteGuard from the home screen icon (or Chrome → http://localhost:$PORT)."
