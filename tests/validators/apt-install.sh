#!/usr/bin/env bash
# Usage: apt-install.sh <package>...
# sudo apt-get install of the packages, without recommends: from the image's package lists when they have them, else
# after apt-get update. With APT_DEBS set, the .deb files are kept in (and taken from) that directory, which CI caches
# between runs per runner image: apt checks each file against the package lists and fetches any that does not match, so
# a slow or failing Ubuntu mirror only matters for packages the cache does not have.
set -euo pipefail
opts=(-y --no-install-recommends)
if [ -n "${APT_DEBS:-}" ]; then
  mkdir -p "$APT_DEBS/partial"; sudo chown _apt "$APT_DEBS/partial" 2>/dev/null || true # (apt downloads as _apt)
  opts+=(-o "Dir::Cache::Archives=$APT_DEBS" -o APT::Keep-Downloaded-Packages=true)
fi
sudo apt-get install "${opts[@]}" "$@" || { sudo apt-get update -q && sudo apt-get install "${opts[@]}" "$@"; }
