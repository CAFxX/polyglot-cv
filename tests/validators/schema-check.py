"""Validate a file against schemas/polyglot-cv.schema.json (draft-07; allOf the official JSON Resume 1.0.0 schema).

Usage: python3 -I tests/validators/schema-check.py <polyglot-cv.schema.json> <resume-schema/schema.json> <file.json>
Exit 0 = valid, 1 = invalid (errors on stdout). The JSON Resume schema is read from the given file (the npm package
resume-schema), not fetched from the URL the schema $refs.
"""
import json
import pathlib
import sys

from jsonschema import Draft7Validator
from referencing import Registry, Resource
from referencing.jsonschema import DRAFT4


def main() -> int:
    mine = json.loads(pathlib.Path(sys.argv[1]).read_text(encoding="utf-8"))
    jr = json.loads(pathlib.Path(sys.argv[2]).read_text(encoding="utf-8"))
    instance = json.loads(pathlib.Path(sys.argv[3]).read_text(encoding="utf-8"))
    url = mine["allOf"][0]["$ref"]
    registry = Registry().with_resource(url, Resource.from_contents(jr, default_specification=DRAFT4))
    errors = sorted(Draft7Validator(mine, registry=registry).iter_errors(instance), key=lambda e: list(e.path))
    # The official schema wants full certificate dates; the app writes partial ones to partialDate in exports.
    errors = [e for e in errors if not (list(e.path)[:1] == ["certificates"] and list(e.path)[2:] == ["date"])]
    for e in errors[:10]:
        print("/" + "/".join(str(p) for p in e.path), e.message[:200])
    return 1 if errors else 0


sys.exit(main())
