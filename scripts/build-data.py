#!/usr/bin/env python3
"""Regenerate data/vocab.json from the source vocabulary TSV files.

Usage: python3 scripts/build-data.py /path/to/folder-with-tsvs
TSV columns: word <TAB> Bangla meaning <TAB> English example <TAB> Bangla example
"""
import json, pathlib, sys

src = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else pathlib.Path(".")
dst = pathlib.Path(__file__).resolve().parent.parent / "data" / "vocab.json"
names = ["vocab_A-F.tsv", "vocab_G-L.tsv", "vocab_M-R.tsv",
         "vocab_S-Z.tsv", "vocab_extra1.tsv", "vocab_extra2.tsv"]
words, seen = [], set()
for name in names:
    for line in (src / name).read_text(encoding="utf-8").splitlines():
        parts = [p.strip() for p in line.split("\t")]
        if len(parts) < 4 or not parts[0] or not parts[1]:
            continue
        if parts[0].lower() in seen:
            continue
        seen.add(parts[0].lower())
        words.append(parts[:4])
words.sort(key=lambda x: x[0].lower())
dst.write_text(json.dumps(words, ensure_ascii=False, separators=(",", ":")),
               encoding="utf-8")
print(f"Wrote {len(words)} words to {dst}")
