#!/usr/bin/env bash
# Usage: desktop-fonts.sh <ubuntu series, e.g. resolute> <dir>
# A typical Linux desktop's fonts, for LibreOffice's rendering of the Word documents without their embedded fonts
# (tests/e2e.mjs, docx-read: NOFONTS_DESKTOP=<dir>/fonts.conf): fetches that series' fonts-noto-cjk, fonts-noto-core,
# fonts-nanum, fonts-dejavu-core and fonts-liberation from archive.ubuntu.com (the newest in <series>-updates, else
# <series>), unpacks them into <dir> (nothing is installed: the system's own fonts, as CI's runner has them, stay the
# other environment) and writes <dir>/fonts.conf, a fontconfig configuration with those fonts only (and the system's
# fontconfig rules, the fonts' own rules added). Prints the configuration's path and exits 0 when fontconfig finds a
# Korean font through it; otherwise says why, exit 1.
set -euo pipefail
SERIES=${1:?series}; DIR=$(mkdir -p "${2:?dir}" && cd "$2" && pwd)
MIRROR=${UBUNTU_MIRROR:-http://archive.ubuntu.com/ubuntu}
PKGS=" fonts-noto-cjk fonts-noto-core fonts-nanum fonts-dejavu-core fonts-liberation "
cd "$DIR"
files=""
for pocket in "$SERIES-updates" "$SERIES"; do
  for comp in main universe; do
    curl -fsSL "$MIRROR/dists/$pocket/$comp/binary-amd64/Packages.gz" | gunzip > Packages 2>/dev/null || continue
    for f in $(awk -v want="$PKGS" '/^Package: /{p=$2} /^Filename: /{ if (index(want, " " p " ")) print p "=" $2 }' Packages); do
      p=${f%%=*}; case " $files " in *" $p="*) ;; *) files="$files $f";; esac
    done
  done
done
for p in $PKGS; do case " $files " in *" $p="*) ;; *) echo "no $p found for $SERIES" >&2; exit 1;; esac; done
rm -rf root cache && mkdir root cache
for f in $files; do curl -fsSL -o pkg.deb "$MIRROR/${f#*=}" && dpkg-deb -x pkg.deb root && echo "unpacked $(basename "${f#*=}")" >&2; done
rm -f pkg.deb Packages
# the rules: the system's (/etc/fonts/conf.d) and the fonts' own, in one directory, in fontconfig's order (by name)
rm -rf conf.d && mkdir conf.d
for c in /etc/fonts/conf.d/*.conf "$DIR"/root/usr/share/fontconfig/conf.avail/*.conf; do [ -e "$c" ] && ln -sf "$(readlink -f "$c")" "conf.d/$(basename "$c")"; done
cat > fonts.conf <<C
<?xml version="1.0"?><!DOCTYPE fontconfig SYSTEM "urn:fontconfig:fonts.dtd">
<fontconfig><dir>$DIR/root/usr/share/fonts</dir><cachedir>$DIR/cache</cachedir><include ignore_missing="yes">$DIR/conf.d</include></fontconfig>
C
ko=$(FONTCONFIG_FILE="$DIR/fonts.conf" fc-match 'sans-serif:lang=ko' family 2>/dev/null || true)
n=$(FONTCONFIG_FILE="$DIR/fonts.conf" fc-list : family 2>/dev/null | wc -l)
case "$ko" in Noto*|Nanum*) echo "$n font families; Korean sans-serif: $ko" >&2; echo "$DIR/fonts.conf";;
  *) echo "fontconfig finds no Korean desktop font through $DIR/fonts.conf (got: $ko)" >&2; exit 1;; esac
