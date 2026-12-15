#!/usr/bin/env python3
"""Verify every question-facing English gloss in both shipped catalogues."""
import json
import re
from pathlib import Path

HTML = Path(__file__).resolve().parents[1] / "Roshan.html"

def data(script_id):
    match = re.search(r'<script\b[^>]*id="' + re.escape(script_id)
                      + r'"[^>]*>([\s\S]*?)</script>', html)
    return json.loads(match.group(1))

def arabic_letters(text):
    return any(ch.isalpha() and ARABIC.fullmatch(ch) for ch in text)

ARABIC = re.compile(r"[\u0600-\u06ff\u0750-\u077f\u0870-\u089f\u08a0-\u08ff"
                    r"\ufb50-\ufdff\ufe70-\ufeff]")
html = HTML.read_text(encoding="utf-8")
wlc = data("pilot-data")
chimishe = data("chimishe-data")
duplicates = data("duplicate-map-data")["catalogues"]
review = data("study-gloss-review")
raw = {
    "wlc": {row["id"]: row for day in wlc["days"] for row in day["occurrences"]},
    "chimishe": {row["id"]: row for row in chimishe["terms"]},
}
for item in wlc.get("supplement_verb_records", []):
    key = item["runtime_id"]
    ref = item.get("source_record_ref")
    if ref:
        raw["wlc"][key] = (raw["chimishe"][ref["id"]]
                           | duplicates["chimishe"]["rows"].get(key, {})
                           | item["audio_view"])
    else:
        raw["wlc"][key] = item["record"]

seen = set()
errors = []
def check(scope, key, original):
    ref = f"{scope}:{key}"
    final = original
    if ref in review:
        seen.add(ref)
        before, after = review[ref]
        if before != original or not after.strip():
            errors.append(f"{ref}: stale or empty review")
        else:
            final = after
    if arabic_letters(final):
        errors.append(f"{ref}: Arabic-script text in an English study gloss")

for scope, rows in raw.items():
    aliases = duplicates[scope]["aliases"]
    ids = {aliases.get(key, key) for key in rows}
    for key in sorted(ids):
        row = rows[key] | duplicates[scope]["rows"].get(key, {})
        check(scope, key, row["definition"])
    print(f"{scope}: checked {len(ids):,} canonical glosses")
members = wlc.get("supplement_verb_membership", [])
for item in members:
    check("member", item["runtime_id"], item["reviewed_definition"])
print(f"Checked {len(members):,} membership-specific glosses")
for key in sorted(set(review) - seen):
    errors.append(f"{key}: review has no matching visible row")
if errors:
    raise SystemExit("\n".join(errors))
