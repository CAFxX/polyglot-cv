#!/usr/bin/env bash
# Usage: pdfa-check.sh <file.pdf> [flavour]   flavour: 3u (default) | 3b | 3a | 2u | 2b ...
# Validates with veraPDF 1.28.2 (greenfield) and prints failed rules + PASS/FAIL.
set -euo pipefail
VP_HOME=${VERAPDF_HOME:?set VERAPDF_HOME to the veraPDF install (directory containing lib/)}
[ $# -ge 1 ] || { echo "usage: $0 <file.pdf> [3u|3b]" >&2; exit 2; }
PDF=$(readlink -f "$1"); FLAVOUR=${2:-3u}
[ -f "$PDF" ] || { echo "no such file: $1" >&2; exit 2; }
TMP=$(mktemp); trap 'rm -f "$TMP"' EXIT
java -Dapp.home="$VP_HOME" -cp "$VP_HOME/lib/*" org.verapdf.apps.GreenfieldCliWrapper \
  -f "$FLAVOUR" --format json --maxfailuresdisplayed 1 "$PDF" >"$TMP" 2>/dev/null || true
python3 -I - "$TMP" "$PDF" "$FLAVOUR" <<'PY'
import json, sys
rep = json.load(open(sys.argv[1]))["report"]
job = rep["jobs"][0]
if job.get("taskException") or not job.get("validationResult"):
    print("ERROR:", json.dumps(job.get("taskException") or job)[:500]); sys.exit(3)
vr = job["validationResult"][0] if isinstance(job["validationResult"], list) else job["validationResult"]
d = vr["details"]
print(f"{sys.argv[2]}  [{vr.get('profileName', 'PDF/A-'+sys.argv[3])}]")
for r in d.get("ruleSummaries", []):
    if r.get("status") != "failed": continue
    ex = (r.get("checks") or [{}])[0]
    print(f"  {r['clause']}-{r['testNumber']:<3} x{r['failedChecks']:<5} {r['description']}")
    if ex.get("errorMessage"): print(f"        e.g. {ex['errorMessage']}  @ {ex.get('context','')}")
ok = vr.get("compliant")
print(f"{'PASS' if ok else 'FAIL'}: {d['passedRules']} rules passed, {d['failedRules']} failed ({d['failedChecks']} failed checks)")
sys.exit(0 if ok else 1)
PY
