#!/usr/bin/env bash
# Usage: chromium-deps.sh [<file> <exit status>]
# Installs the system libraries and fonts Playwright's Chromium needs (what `npx playwright install-deps chromium`
# installs) with apt-install.sh: no apt-get update when the image's package lists have them, the .deb files from CI's
# cache (APT_DEBS, each checked against the lists' SHA256). Reads Playwright's own list from
# `npx playwright install-deps --dry-run chromium`, or from <file> with that command's output and exit status when it
# has already run. When the dry run gives no usable list (e.g. a package the image's lists lack), the lists are updated
# and it runs once more; then it fails.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
dry() { out=$(mktemp); npx playwright install-deps --dry-run chromium >"$out" 2>&1 && rc=0 || rc=$?; }
# (it exits 1 when libraries are missing and lists them; 0 only when none is) → n, pw; 0 when usable
parse() {
  n=$(sed -n 's/^Missing system dependencies (\([0-9][0-9]*\)):$/\1/p' "$out")
  pw=$(sed -n 's/^  \([a-z0-9][a-z0-9.+-]*\)$/\1/p' "$out" | tr '\n' ' ')
  { [ "$rc" = 0 ] && [ -z "$n" ]; } || { [ -n "$n" ] && [ "$(wc -w <<<"$pw")" = "$n" ]; }
}
if [ $# -ge 2 ]; then out=$1 rc=$2; else dry; fi
if ! parse; then
  echo "playwright install-deps --dry-run (exit $rc) gave no list of ${n:-?} packages; updating the package lists:"; cat "$out"
  sudo apt-get update -q -o DPkg::Lock::Timeout=120; dry
  parse || { echo "playwright install-deps --dry-run (exit $rc) still gave no list of ${n:-?} packages:"; cat "$out"; exit 1; }
fi
if [ -z "$n" ]; then echo "Chromium's libraries are all installed:"; cat "$out"; exit 0; fi
echo "Chromium needs: $pw"
# shellcheck disable=SC2086 # (one word per package)
"$here/apt-install.sh" $pw
