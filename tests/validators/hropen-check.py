"""Validate an HR Open Standards 4.3 Candidate JSON file against the official JSON schemas with python-jsonschema.

Usage: python3 -I tests/validators/hropen-check.py <hropen-4.3-json dir (Common/, Recruiting/)> <file.json>
Exit 0 = valid, 1 = invalid (errors on stdout).

The official 4.3 files reference "../../common/json/..." while the folder is "Common/" (and "recruiting" vs
"Recruiting"); references are resolved case-insensitively, without changing the files.
"""
import json
import pathlib
import sys

from jsonschema import Draft4Validator
from referencing import Registry, Resource
from referencing.jsonschema import DRAFT4


def find(root: pathlib.Path, rel: str) -> pathlib.Path:
    cur = root
    for part in pathlib.PurePosixPath(rel).parts:
        hits = [p for p in cur.iterdir() if p.name.lower() == part.lower()]
        if not hits:
            raise FileNotFoundError(rel)
        cur = hits[0]
    return cur


def main() -> int:
    root = pathlib.Path(sys.argv[1]).resolve()
    instance = json.loads(pathlib.Path(sys.argv[2]).read_text(encoding="utf-8"))

    def retrieve(uri: str) -> Resource:
        rel = uri.removeprefix(root.as_uri() + "/")
        path = find(root, rel)
        return Resource.from_contents(json.loads(path.read_text(encoding="utf-8")), default_specification=DRAFT4)

    main_path = find(root, "Recruiting/json/CandidateType.json")
    # URIs are built from the root so that "../../common" from Recruiting/json lands inside it.
    main_uri = root.as_uri() + "/Recruiting/json/CandidateType.json"
    schema = json.loads(main_path.read_text(encoding="utf-8"))
    registry = Registry(retrieve=retrieve).with_resource(main_uri, Resource.from_contents(schema, default_specification=DRAFT4))
    validator = Draft4Validator({"$ref": main_uri}, registry=registry, format_checker=Draft4Validator.FORMAT_CHECKER)
    errors = sorted(validator.iter_errors(instance), key=lambda e: list(e.absolute_path))
    for e in errors[:50]:
        print("/" + "/".join(map(str, e.absolute_path)), e.message[:300])
    print(f"{len(errors)} error(s)")
    return 1 if errors else 0


if __name__ == "__main__":
    sys.exit(main())
