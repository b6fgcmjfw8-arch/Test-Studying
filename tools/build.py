#!/usr/bin/env python3
"""Validate a test's parts/*.json files and build questions.json.

Usage:
    python3 tools/build.py <test-id>            # validate + write questions.json
    python3 tools/build.py <test-id> --check    # validate only
    python3 tools/build.py <test-id> --file parts/x.json --check   # validate one part file
"""
import json
import re
import sys
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DIFFS = {"easy", "medium", "hard"}
TYPES = {"mc", "tf"}
SOURCES = {"new", "practice-test", "review-mc"}
SECTIONS = {
    "science7-plants": {
        "Plant Structures", "Plant Processes", "Reproduction & Life Cycle",
        "Adaptations & Growing Conditions", "Plants in the Environment", "Uses of Plants",
        "Managing Living Resources", "Soil", "Soil Practices", "Yield & Technology",
        "Selective Breeding", "Pests & Pest Control", "Sustainability",
    }
}
ALLOWED_TAGS = {"p", "ul", "ol", "li", "b", "i", "em", "strong", "table", "thead", "tbody",
                "tr", "th", "td", "sup", "sub", "br", "u"}


def norm(s):
    return re.sub(r"[^a-z0-9]+", " ", s.lower()).strip()


def check_question(q, test_dir, sections, where):
    errs = []
    def e(msg):
        errs.append(f"{where} [{q.get('id', '?')}]: {msg}")
    for k in ("id", "section", "difficulty", "type", "source", "question", "choices", "answer", "explanation"):
        if k not in q:
            e(f"missing '{k}'")
    if errs:
        return errs
    if sections and q["section"] not in sections:
        e(f"unknown section '{q['section']}'")
    if q["difficulty"] not in DIFFS:
        e(f"bad difficulty '{q['difficulty']}'")
    if q["type"] not in TYPES:
        e(f"bad type '{q['type']}'")
    if q["source"] not in SOURCES:
        e(f"bad source '{q['source']}'")
    ch = q["choices"]
    if not isinstance(ch, list) or not all(isinstance(c, str) and c.strip() for c in ch):
        e("choices must be non-empty strings")
    elif q["type"] == "tf":
        if ch != ["True", "False"]:
            e('tf choices must be exactly ["True","False"]')
        if q.get("shuffle", True):
            e("tf questions need \"shuffle\": false")
    elif not 3 <= len(ch) <= 5:
        e("mc needs 3-5 choices")
    elif len({norm(c) for c in ch}) != len(ch):
        e("duplicate choices")
    if not isinstance(q["answer"], int) or not (0 <= q["answer"] < len(ch)):
        e("answer index out of range")
    if isinstance(ch, list) and q.get("shuffle", True):
        for c in ch:
            if re.search(r"\b(all|none|both) of the (above|these)\b|^both [a-d] and|^[a-d] and [a-d]$", c, re.I):
                e(f"choice '{c}' depends on order — set \"shuffle\": false")
    if not q["explanation"].strip():
        e("empty explanation")
    for fld in ("passage", "question", "explanation"):
        for tag in re.findall(r"</?\s*([a-zA-Z0-9]+)", q.get(fld, "") or ""):
            if tag.lower() not in ALLOWED_TAGS:
                e(f"tag <{tag}> not allowed in {fld}")
    if "image" in q:
        if not (test_dir / q["image"]).is_file():
            e(f"image not found: {q['image']}")
        if not q.get("imageAlt"):
            e("image needs imageAlt")
    return errs


def main():
    args = sys.argv[1:]
    if not args:
        print(__doc__)
        sys.exit(2)
    test_id = args[0]
    check_only = "--check" in args
    test_dir = ROOT / "tests" / test_id
    sections = SECTIONS.get(test_id)
    if "--file" in args:
        files = [test_dir / args[args.index("--file") + 1]]
    else:
        files = sorted((test_dir / "parts").glob("*.json"))
    if not files:
        print("no part files found")
        sys.exit(1)

    all_q, errs = [], []
    for f in files:
        try:
            data = json.loads(f.read_text(encoding="utf-8"))
        except Exception as ex:  # noqa: BLE001
            errs.append(f"{f.name}: invalid JSON: {ex}")
            continue
        if not isinstance(data, list):
            errs.append(f"{f.name}: top level must be an array")
            continue
        for q in data:
            errs += check_question(q, test_dir, sections, f.name)
            all_q.append(q)

    ids = Counter(q.get("id") for q in all_q)
    errs += [f"duplicate id '{i}' ({n}x)" for i, n in ids.items() if n > 1]
    stems = Counter(norm(q.get("question", "")) + "|" + norm(q.get("passage", "") or "") for q in all_q)
    warns = [f"identical question text appears {n}x: {s[:70]}" for s, n in stems.items() if n > 1]

    for w in warns:
        print("WARN ", w)
    for x in errs:
        print("ERROR", x)

    by = Counter(q.get("difficulty") for q in all_q)
    secs = Counter(q.get("section") for q in all_q)
    print(f"\n{len(all_q)} questions  easy={by['easy']} medium={by['medium']} hard={by['hard']}")
    for s, n in sorted(secs.items(), key=lambda x: -x[1]):
        print(f"  {n:4d}  {s}")
    if errs:
        print(f"\n{len(errs)} error(s) — not built")
        sys.exit(1)
    if not check_only:
        out = test_dir / "questions.json"
        out.write_text(json.dumps(all_q, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
        print(f"\nwrote {out.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
