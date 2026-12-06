#!/bin/bash
# Setup script of the Claude Code cloud environment dedicated to this repository ("stepcapture").
# The environment keeps its own copy of this file: a change here is proposed to the environment as well.
# Runs as root when the environment is built, from the directory that holds the checkout.
# Every step may fail without failing the script: a non-zero exit keeps sessions from starting.
set -uo pipefail

# bsdtar, which src/export/zip.test.ts lists an export with, as Windows' tar does.
# A new machine holds no package lists: without the update, apt-get finds no such package.
if ! command -v bsdtar >/dev/null; then
  apt-get update -qq || echo "setup: apt-get update failed"
  apt-get install -y --no-install-recommends libarchive-tools || echo "setup: bsdtar is missing"
fi

if [ -d stepcapture ]; then
  cd stepcapture || exit 0
  bun install --frozen-lockfile || echo "setup: bun install failed"
  # The image holds one Chromium build and forbids Playwright downloads; the Playwright version the
  # repository pins looks for the build of its own revision. Link that revision to the build there is.
  browsers="${PLAYWRIGHT_BROWSERS_PATH:-/opt/pw-browsers}"
  revision="$(jq -r '.browsers[] | select(.name == "chromium") | .revision' node_modules/playwright-core/browsers.json)"
  for name in chromium chromium_headless_shell; do
    have="$(find "$browsers" -maxdepth 1 -type d -name "$name-[0-9]*" | sort -V | tail -n 1)"
    if [ -n "$revision" ] && [ -n "$have" ] && [ ! -e "$browsers/$name-$revision" ]; then
      ln -s "$have" "$browsers/$name-$revision" && echo "setup: $name-$revision -> $have"
    fi
  done
fi
exit 0
