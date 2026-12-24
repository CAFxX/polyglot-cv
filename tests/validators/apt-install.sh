#!/usr/bin/env bash
# Usage: apt-install.sh <package>...   |   APT_DEBS=<dir> apt-install.sh --prune
# sudo apt-get install of the packages, without recommends: from the image's package lists when they have them, else
# after apt-get update. With APT_DEBS set, the .deb files are kept in (and taken from) that directory, which CI caches
# between runs. apt itself only compares a cached file's name and size with the lists, so before every install each
# cached .deb is checked here: its SHA256 must be the one the package lists give for that package, version and
# architecture, else it is deleted (and fetched from the mirror again if needed). --prune deletes the cached .debs of
# anything not installed now at that version (before CI saves the cache, so it does not grow).
set -euo pipefail
if [ "${1:-}" = --prune ]; then
  inst=$(dpkg-query -W -f '${Package} ${Version} ${Architecture}\n') n=0
  for f in "${APT_DEBS:?}"/*.deb; do
    [ -e "$f" ] || continue
    m=$(dpkg-deb -f "$f" Package Version Architecture 2>/dev/null | awk -F': ' '{v[$1]=$2} END{print v["Package"], v["Version"], v["Architecture"]}')
    grep -qxF "$m" <<<"$inst" || { rm -f "$f"; n=$((n + 1)); }
  done
  echo "apt cache: $(find "$APT_DEBS" -maxdepth 1 -name '*.deb' | wc -l) .deb files of installed packages kept, $n pruned"; exit 0
fi
opts=(-y --no-install-recommends -o DPkg::Lock::Timeout=120)
verify_debs() { # deletes every cached .deb whose SHA256 is not the lists' for its package, version and architecture
  local f m t args=() bad=0
  t=$(mktemp -d)
  for f in "$APT_DEBS"/*.deb; do # (package version architecture sha256 path), from the file itself
    [ -e "$f" ] || continue
    if m=$(dpkg-deb -f "$f" Package Version Architecture 2>/dev/null | awk -F': ' '{v[$1]=$2} END{if (v["Package"] && v["Version"] && v["Architecture"]) print v["Package"], v["Version"], v["Architecture"]}') && [ -n "$m" ]; then
      echo "$m $(sha256sum "$f" | cut -d' ' -f1) $f" >>"$t/files"; set -- $m; args+=("$1=$2")
    else rm -f "$f"; bad=$((bad + 1)); fi
  done
  if [ -s "$t/files" ]; then
    # what the lists give for those versions: package version architecture sha256, one line each
    apt-cache show "${args[@]}" 2>/dev/null | awk -F': ' '/^Package: /{p=$2} /^Version: /{v=$2} /^Architecture: /{a=$2} /^SHA256: /{print p, v, a, $2}' | sort -u >"$t/lists" || true # (a version the lists do not know: no line)
    while read -r pkg ver arch sum f; do
      grep -qxF "$pkg $ver $arch $sum" "$t/lists" || { rm -f "$f"; bad=$((bad + 1)); }
    done <"$t/files"
  fi
  rm -rf "$t"
  echo "apt cache: $(find "$APT_DEBS" -maxdepth 1 -name '*.deb' | wc -l) .deb files with the package lists' SHA256; $bad deleted"
}
if [ -n "${APT_DEBS:-}" ]; then
  # (downloads as root: apt's _apt user may not enter the directory, e.g. under the runner's home)
  mkdir -p "$APT_DEBS/partial"
  opts+=(-o "Dir::Cache::Archives=$APT_DEBS" -o APT::Keep-Downloaded-Packages=true -o APT::Sandbox::User=root)
  verify_debs
fi
sudo apt-get install "${opts[@]}" "$@" || {
  sudo apt-get update -q
  if [ -n "${APT_DEBS:-}" ]; then verify_debs; fi # (the new lists may name other versions)
  sudo apt-get install "${opts[@]}" "$@"
}
