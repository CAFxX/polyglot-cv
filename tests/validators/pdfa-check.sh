#!/usr/bin/env bash
# Usage: pdfa-check.sh <file.pdf> [flavours]   flavours: comma-separated veraPDF flavours, default 3a,ua1
#   (PDF/A-3a and PDF/UA-1, what Polyglot CV's PDFs claim). One flavour (3u, 3b, ua1, wt1a …) is validated as asked;
#   several are found from the file's own claims (veraPDF's automatic detection, one run) and each must be among them.
# Validates with veraPDF 1.28.2 (greenfield) and prints failed rules + PASS/FAIL per profile.
set -euo pipefail
VP_HOME=${VERAPDF_HOME:?set VERAPDF_HOME to the veraPDF install (directory containing lib/)}
[ $# -ge 1 ] || { echo "usage: $0 <file.pdf> [3a,ua1|3u|…]" >&2; exit 2; }
PDF=$(readlink -f "$1"); FLAVOURS=${2:-3a,ua1}
[ -f "$PDF" ] || { echo "no such file: $1" >&2; exit 2; }
case "$FLAVOURS" in *,*) F=0 ;; *) F=$FLAVOURS ;; esac
TMP=$(mktemp); trap 'rm -f "$TMP"' EXIT
java -Dapp.home="$VP_HOME" -cp "$VP_HOME/lib/*" org.verapdf.apps.GreenfieldCliWrapper \
  -f "$F" --format json --maxfailuresdisplayed 1 "$PDF" >"$TMP" 2>/dev/null || true
python3 -I - "$TMP" "$PDF" "$FLAVOURS" <<'PY'
import json, re, sys
rep = json.load(open(sys.argv[1]))["report"]
job = rep["jobs"][0]
if job.get("taskException") or not job.get("validationResult"):
    print("ERROR:", json.dumps(job.get("taskException") or job)[:500]); sys.exit(3)
results = job["validationResult"] if isinstance(job["validationResult"], list) else [job["validationResult"]]
def flavour(name):  # "PDF/A-3A validation profile" → 3a, "PDF/UA-1 validation profile" → ua1, "WTPDF 1.0 Accessibility…" → wt1a
    m = re.match(r"PDF/A-(\d)([ABUEF]?)", name or "")
    if m: return (m.group(1) + m.group(2)).lower()
    m = re.match(r"PDF/UA-(\d)", name or "")
    if m: return "ua" + m.group(1)
    m = re.match(r"WTPDF 1\.0 (Reuse|Accessibility)", name or "")
    return ("wt1r" if m.group(1) == "Reuse" else "wt1a") if m else (name or "?")
want = sys.argv[3].split(",")
ok = True
for vr in results:
    d, name = vr["details"], vr.get("profileName", "")
    print(f"{sys.argv[2]}  [{name}]")
    for r in d.get("ruleSummaries", []):
        if r.get("status") != "failed": continue
        ex = (r.get("checks") or [{}])[0]
        print(f"  {r['clause']}-{r['testNumber']:<3} x{r['failedChecks']:<5} {r['description']}")
        if ex.get("errorMessage"): print(f"        e.g. {ex['errorMessage']}  @ {ex.get('context','')}")
    good = bool(vr.get("compliant"))
    ok = ok and good
    print(f"{'PASS' if good else 'FAIL'} {flavour(name)}: {d['passedRules']} rules passed, {d['failedRules']} failed ({d['failedChecks']} failed checks)")
got = [flavour(vr.get("profileName")) for vr in results]
missing = [f for f in want if f not in got]
if missing:
    print("FAIL: not validated against " + ", ".join(missing) + " (the file does not claim it; validated: " + ", ".join(got) + ")"); ok = False
sys.exit(0 if ok else 1)
PY
