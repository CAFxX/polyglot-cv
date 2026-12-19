#!/usr/bin/env bash
# Usage: desktop-fonts.sh <ubuntu series, e.g. resolute> <dir>
# A typical Linux desktop's fonts, for LibreOffice's rendering of the Word documents without their embedded fonts
# (tests/e2e.mjs, docx-read: NOFONTS_DESKTOP=<dir>/fonts.conf): fetches that series' fonts-noto-cjk, fonts-noto-core,
# fonts-nanum, fonts-dejavu-core and fonts-liberation from archive.ubuntu.com (the newest in <series>-updates, else
# <series>), unpacks them into <dir> (nothing is installed: the system's own fonts, as CI's runner has them, stay the
# other environment) and writes <dir>/fonts.conf, a fontconfig configuration with those fonts only (and the system's
# fontconfig rules, the fonts' own rules added). Prints the configuration's path and exits 0 when fontconfig finds a
# Korean font through it; otherwise says why, exit 1. Each package is checked against the index's SHA-256 and kept in
# DESKTOP_FONTS_CACHE (default <dir>/debs), which a later run reuses.
set -euo pipefail
SERIES=${1:?series}; DIR=$(mkdir -p "${2:?dir}" && cd "$2" && pwd)
MIRROR=${UBUNTU_MIRROR:-http://archive.ubuntu.com/ubuntu}
PKGS=" fonts-noto-cjk fonts-noto-core fonts-nanum fonts-dejavu-core fonts-liberation "
cd "$DIR"
CACHE=${DESKTOP_FONTS_CACHE:-$DIR/debs}; mkdir -p "$CACHE"
get() { curl -fsSL --retry 4 --retry-all-errors --retry-delay 2 "$@"; }
files=""  # package=path=sha256
for pocket in "$SERIES-updates" "$SERIES"; do
  for comp in main universe; do
    get "$MIRROR/dists/$pocket/$comp/binary-amd64/Packages.gz" | gunzip > Packages 2>/dev/null || continue
    for f in $(awk -v want="$PKGS" '/^Package: /{p=$2} /^Filename: /{f=$2} /^SHA256: /{ if (index(want, " " p " ")) print p "=" f "=" $2 }' Packages); do
      p=${f%%=*}; case " $files " in *" $p="*) ;; *) files="$files $f";; esac
    done
  done
done
rm -f Packages
for p in $PKGS; do case " $files " in *" $p="*) ;; *) echo "no $p found for $SERIES" >&2; exit 1;; esac; done
rm -rf root cache && mkdir root cache
for f in $files; do
  rest=${f#*=}; path=${rest%=*}; sum=${rest##*=}; deb="$CACHE/$(basename "$path")"
  # (from the cache when its checksum is the index's; else downloaded and checked against the index)
  if ! { [ -s "$deb" ] && echo "$sum  $deb" | sha256sum -c --status; }; then
    get -o "$deb" "$MIRROR/$path"
    echo "$sum  $deb" | sha256sum -c --status || { echo "checksum mismatch: $(basename "$path")" >&2; rm -f "$deb"; exit 1; }
  fi
  dpkg-deb -x "$deb" root && echo "unpacked $(basename "$path")" >&2
done
# the rules: the system's (/etc/fonts/conf.d) and the fonts' own, in one directory, in fontconfig's order (by name)
rm -rf conf.d && mkdir conf.d
for c in /etc/fonts/conf.d/*.conf; do [ -e "$c" ] && ln -sf "$(readlink -f "$c")" "conf.d/$(basename "$c")"; done
# (only the rules a real install enables: those the packages link into /etc/fonts/conf.d)
for c in "$DIR"/root/etc/fonts/conf.d/*.conf; do
  [ -e "$c" ] || [ -L "$c" ] || continue; n=$(basename "$c")
  if [ -f "$DIR/root/usr/share/fontconfig/conf.avail/$n" ]; then ln -sf "$DIR/root/usr/share/fontconfig/conf.avail/$n" "conf.d/$n"
  elif [ -f "$c" ] && grep -q '<fontconfig' "$c"; then ln -sf "$(readlink -f "$c")" "conf.d/$n"; fi
done
cat > fonts.conf <<C
<?xml version="1.0"?><!DOCTYPE fontconfig SYSTEM "urn:fontconfig:fonts.dtd">
<fontconfig><dir>$DIR/root/usr/share/fonts</dir><cachedir>$DIR/cache</cachedir><include ignore_missing="yes">$DIR/conf.d</include></fontconfig>
C
ko=$(FONTCONFIG_FILE="$DIR/fonts.conf" fc-match 'sans-serif:lang=ko' family 2>/dev/null || true)
n=$(FONTCONFIG_FILE="$DIR/fonts.conf" fc-list : family 2>/dev/null | wc -l)
case "$ko" in Noto*|Nanum*) echo "$n font families; Korean sans-serif: $ko" >&2; echo "$DIR/fonts.conf";;
  *) echo "fontconfig finds no Korean desktop font through $DIR/fonts.conf (got: $ko)" >&2; exit 1;; esac
