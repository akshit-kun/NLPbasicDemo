#!/usr/bin/env bash
# CADVoice: run "bash start-mac-linux.sh" in this folder to install (first time only) and open the app.
cd "$(dirname "$0")" || exit 1

if ! command -v node >/dev/null 2>&1; then
  echo
  echo "  Node.js is not installed."
  echo "  Install the LTS version from https://nodejs.org, then run this again."
  echo
  exit 1
fi

major=$(node -v | sed 's/^v//; s/\..*//')
if [ "$major" -lt 20 ]; then
  echo
  echo "  Your Node.js is too old (found $(node -v), need 20 or newer)."
  echo "  Install the LTS version from https://nodejs.org and try again."
  echo
  exit 1
fi

if [ ! -d node_modules ]; then
  echo
  echo "  First run: installing packages. This takes a minute or two..."
  echo
  npm install --no-audit --no-fund || { echo "  Installing failed. Check your internet connection and try again."; exit 1; }
fi

echo
echo "  Starting CADVoice... your browser will open by itself."
echo "  Keep this terminal open while you use the app. Press Ctrl+C to stop."
echo
npm run dev -- --open
