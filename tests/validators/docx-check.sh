#!/bin/sh
# DOCX validator for tests/e2e.mjs (DOCX_CHECK): docx-check.sh file.docx … → exit 0 when every file is valid ISO/IEC 29500
# Transitional according to the Open XML SDK (DocumentFormat.OpenXml's OpenXmlValidator, see docx-check/Program.cs).
# Builds the checker on first use (needs the .NET 8 SDK or later and nuget.org) in $DOCX_CHECK_HOME (default
# .docx-check/ in the repository root, ignored by git); the source is copied there, so the build leaves nothing behind.
set -e
here=$(cd "$(dirname "$0")" && pwd)
out=${DOCX_CHECK_HOME:-$here/../../.docx-check}
if [ ! -f "$out/bin/docx-check.dll" ] || [ "$here/docx-check/Program.cs" -nt "$out/bin/docx-check.dll" ]; then
  mkdir -p "$out/src"
  cp "$here/docx-check/Program.cs" "$here/docx-check/docx-check.csproj" "$out/src/"
  dotnet build "$out/src/docx-check.csproj" -c Release -o "$out/bin" --nologo -v q >&2
fi
exec dotnet "$out/bin/docx-check.dll" "$@"
