"""Validate every picker scope against the immutable published recording inventory."""
import json
from pathlib import Path

root = Path(__file__).resolve().parents[1]
index = json.loads((root / 'pwa-media-index.json').read_text())
scopes = json.loads((root / 'pwa-audio-scopes.json').read_text())
assert scopes['version'] == 1 and scopes['pack'] == index['pack']
files = index['files']
ids = set()
assert len(files) == len({r[0] for r in files}) == 14371
assert sum(r[1] for r in files) == index['bytes'] == 848840582

def check(node, parent):
    assert node['id'] not in ids and node['label']
    ids.add(node['id'])
    items = set(node['items'])
    assert items and len(items) == len(node['items']) and items <= parent
    if node['children']:
        union = set().union(*(check(child, items) for child in node['children']))
        assert items == union
    return items

wlc, chi = scopes['curricula']
assert [wlc['id'], chi['id']] == ['wlc', 'chimishe']
universe = set(range(len(files)))
w, c = (check(node, universe) for node in (wlc, chi))
assert w & c
print(f'{len(ids)} scopes, {len(w & c)} shared recordings, {len(universe - (w | c))} all-only recordings.')
