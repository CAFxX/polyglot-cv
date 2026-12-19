#!/usr/bin/env bash
# LibreOffice in Docker, for the Word documents' "without embedded fonts" matrix (local; CI runs one LibreOffice).
#
#   tools/lo-matrix.sh image <env>              build the image pcv-lo:<env> (once)
#   tools/lo-matrix.sh soffice <env> <args…>    run that LibreOffice's soffice (a drop-in for SOFFICE=…)
#   tools/lo-matrix.sh e2e <env> <outDir> [e2e args…]
#                                               the docx-read and docx-1…4 groups of tests/e2e.mjs with that LibreOffice:
#                                               every extractor (tests/extract.mjs) on every layout × sample, LibreOffice's
#                                               renderings without the embedded fonts included
#   tools/lo-matrix.sh all <outDir>             e2e with LibreOffice 24.2 and 26.2, each with the runner's fonts and (NOFONTS_DESKTOP,
#                                               tests/validators/desktop-fonts.sh) a desktop's: one log per version
#                                               (<outDir>/<env>.log), and a summary
#
# Images (<env>): lo24-min, lo24-desk, lo26-min, lo26-desk
#   lo24 = Ubuntu 24.04 (LibreOffice 24.2), lo26 = Ubuntu 26.04 (LibreOffice 26.2)
#   min  = the fonts of GitHub's ubuntu runner (CI): DejaVu, Liberation, FreeFont, IPA Gothic, WenQuanYi Zen Hei, Loma,
#          Unifont, Noto Color Emoji
#   desk = a typical Linux desktop (as Ubuntu's): DejaVu, Liberation, Noto (fonts-noto-core, fonts-noto-cjk), Nanum,
#          Noto Color Emoji; none of the runner's extra fonts (WenQuanYi Zen Hei, which fontconfig prefers for any
#          Korean or Chinese text when it is installed, IPA Gothic, Unifont)
# The container runs soffice with the host's paths mounted at the same place (the test's files and profile), no network,
# and FONTCONFIG_FILE passed on (as the e2e test sets it for NOFONTS_DESKTOP, tests/validators/desktop-fonts.sh).
# Behind a TLS-intercepting proxy set LO_MATRIX_CA=<CA bundle> (apt then uses https with that CA via $https_proxy).
set -euo pipefail
here=$(cd "$(dirname "$0")/.." && pwd)
MIN="fonts-dejavu-core fonts-liberation fonts-freefont-ttf fonts-ipafont-gothic fonts-wqy-zenhei fonts-tlwg-loma-otf fonts-unifont xfonts-scalable fonts-noto-color-emoji"
DESK="fonts-dejavu fonts-liberation fonts-liberation2 fonts-noto-core fonts-noto-cjk fonts-nanum fonts-noto-color-emoji"
base() { case $1 in lo24-*) echo ubuntu:24.04;; lo26-*) echo ubuntu:26.04;; *) echo "unknown environment $1" >&2; exit 2;; esac; }
fonts() { case $1 in *-min) echo "$MIN";; *-desk) echo "$DESK";; esac; }

image() {
  local env=$1 ctx; ctx=$(mktemp -d); trap 'rm -rf "$ctx"' RETURN
  if [ -n "${LO_MATRIX_CA:-}" ]; then cp "$LO_MATRIX_CA" "$ctx/ca.crt"; else : > "$ctx/ca.crt"; fi
  cat > "$ctx/Dockerfile" <<D
FROM $(base "$env")
ARG https_proxy
COPY ca.crt /tmp/ca.crt
RUN set -e; export DEBIAN_FRONTEND=noninteractive; \
  if [ -s /tmp/ca.crt ]; then printf 'Acquire::https::Proxy "%s";\nAcquire::https::CaInfo "/tmp/ca.crt";\n' "\$https_proxy" > /etc/apt/apt.conf.d/99proxy; \
    sed -i 's|http://\(archive\|security\).ubuntu.com|https://\1.ubuntu.com|g' /etc/apt/sources.list.d/ubuntu.sources; fi; \
  apt-get update -q; apt-get install -y -q --no-install-recommends libreoffice-writer-nogui $(fonts "$env"); \
  rm -rf /var/lib/apt/lists/* /etc/apt/apt.conf.d/99proxy; soffice --version
D
  docker build --network host --build-arg https_proxy="${https_proxy:-${HTTPS_PROXY:-}}" -t "pcv-lo:$env" "$ctx"
}

soffice() {
  local env=$1; shift
  docker image inspect "pcv-lo:$env" >/dev/null 2>&1 || image "$env" >&2
  # (the host's paths at the same place: the arguments name host files; HOME for LibreOffice's own files)
  exec docker run --rm --network none -u "$(id -u):$(id -g)" -e HOME=/tmp ${FONTCONFIG_FILE:+-e FONTCONFIG_FILE="$FONTCONFIG_FILE"} -v /tmp:/tmp -v "$HOME:$HOME" -v "$here:$here" \
    -w "$PWD" "pcv-lo:$env" soffice "$@"
}

e2e() {
  local env=$1 out=$2; shift 2
  docker image inspect "pcv-lo:$env" >/dev/null 2>&1 || image "$env"
  local w rc; w=$(mktemp); printf '#!/bin/sh\nexec %q soffice %q "$@"\n' "$here/tools/lo-matrix.sh" "$env" > "$w"; chmod +x "$w"
  # the desktop's fonts of the image's Ubuntu release, unpacked here (once) and read by the container at the same path
  local series; case $env in lo24-*) series=noble;; *) series=resolute;; esac
  local fc="$out/desktop-fonts-$series/fonts.conf"
  [ -s "$fc" ] || fc=$("$here/tests/validators/desktop-fonts.sh" "$series" "$out/desktop-fonts-$series")
  echo "== $env: $(docker run --rm "pcv-lo:$env" soffice --version); desktop fonts: $fc"
  SOFFICE=$w NOFONTS_DESKTOP=$fc node "$here/tests/e2e.mjs" "$out/$env" --group docx-read,docx-1,docx-2,docx-3,docx-4 "$@" && rc=0 || rc=$?; rm -f "$w"; return $rc
}

case ${1:-} in
  image) image "$2";;
  soffice) shift; soffice "$@";;
  e2e) shift; e2e "$@";;
  all)
    out=$2; mkdir -p "$out"
    # (the -min images with NOFONTS_DESKTOP: each run renders with the runner's fonts and with a desktop's, the four
    # environments in two runs, side by side; without the reference validators, which would build their tools in the
    # same place at once)
    for env in lo24-min lo26-min; do docker image inspect "pcv-lo:$env" >/dev/null 2>&1 || image "$env"; done
    for env in lo24-min lo26-min; do (unset DOCX_CHECK PDFA_CHECK; e2e "$env" "$out" > "$out/$env.log" 2>&1 && echo "$env: passed" || echo "$env: FAILED") & done; wait
    for env in lo24-min lo26-min; do echo "== $env"; grep -E '✗' "$out/$env.log" | head -40; tail -1 "$out/$env.log"; done;;
  *) sed -n '2,20p' "$0"; exit 2;;
esac
