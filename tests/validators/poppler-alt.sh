#!/usr/bin/env bash
# Usage: poppler-alt.sh <ubuntu series, e.g. noble> <dir>
# Fetches that series' poppler-utils and libpoppler from archive.ubuntu.com (the newest in <series>-updates, else
# <series>), unpacks them into <dir> and writes <dir>/pdftotext, a wrapper that runs that build against this system's
# other libraries. Prints the wrapper's path and exits 0 when it runs (`pdftotext -v`); otherwise says why, exit 1.
# The e2e test reads PDFs with it as well when PDFTOTEXT_ALT points to it (another pdftotext major version than the
# system's: poppler 24 and 26 decide differently where a space goes).
set -euo pipefail
SERIES=${1:?series}; DIR=$(mkdir -p "${2:?dir}" && cd "$2" && pwd)
MIRROR=${UBUNTU_MIRROR:-http://archive.ubuntu.com/ubuntu}
cd "$DIR"
for pocket in "$SERIES-updates" "$SERIES"; do
  curl -fsSL "$MIRROR/dists/$pocket/main/binary-amd64/Packages.gz" | gunzip > Packages || continue
  files=$(awk '/^Package: /{p=$2} /^Filename: /{ if (p=="poppler-utils" || p ~ /^libpoppler[0-9]+(t64)?$/) print $2 }' Packages)
  [ -n "$files" ] && break
done
[ -n "${files:-}" ] || { echo "no poppler packages found for $SERIES" >&2; exit 1; }
rm -rf root && mkdir root
for f in $files; do curl -fsSL -o pkg.deb "$MIRROR/$f" && dpkg-deb -x pkg.deb root && echo "unpacked $(basename "$f")" >&2; done
LIB=$(dirname "$(find "$DIR/root" -name 'libpoppler.so.*' | head -1)")
cat > pdftotext <<SH
#!/bin/sh
LD_LIBRARY_PATH="$LIB\${LD_LIBRARY_PATH:+:\$LD_LIBRARY_PATH}" exec "$DIR/root/usr/bin/pdftotext" "\$@"
SH
chmod +x pdftotext
if ./pdftotext -v >/dev/null 2>&1; then ./pdftotext -v 2>&1 | head -1 >&2; echo "$DIR/pdftotext"
else echo "the $SERIES pdftotext does not run here:" >&2; ./pdftotext -v 2>&1 | head -3 >&2 || true; exit 1; fi
