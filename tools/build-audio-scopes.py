"""Build offline scopes from the published catalogue and verified audio index."""
from pathlib import Path
from collections import defaultdict
import json,re,sys
root=Path(sys.argv[1])
html=(root/'Roshan.html').read_text()
def load(id):
    return json.loads(re.search(fr'<script id="{id}"[^>]*>(.*?)</script>',html,re.S)[1])
index=json.loads((root/'pwa-media-index.json').read_text())
paths={r[0]:i for i,r in enumerate(index['files'])}
wlc,chi,dup,src=map(load,('pilot-data','chimishe-data','duplicate-map-data','source-audio-data'))
def fields(row):
    return [row.get('audio_file'),*(v.get('audio_file') for v in row.get('audio_variants',[]) or [])]
def collect(row,cat):
    extras=dup['catalogues'][cat]
    canonical=extras['aliases'].get(row['id'],row['id'])
    return {paths[p] for p in fields(row)+fields(extras['rows'].get(canonical,{})) if p in paths}
w=defaultdict(set)
for d in wlc['days']:
    group=f"Week {d['week']}" if d['week']>0 and d['day']>0 else 'Course supplements'
    w[group].update(*(collect(row,'wlc') for row in d['occurrences']))
chirows={r['id']:r for r in chi['terms']}
for d in wlc['supplement_verb_records']:
    ref=d.get('source_record_ref')
    row=chirows[ref['id']] if ref else d['record']
    w['Course supplements'].update(collect(row,'chimishe' if ref else 'wlc'))
    w['Course supplements'].update(paths[p] for p in fields(d.get('audio_view') or {}) if p in paths)
c=defaultdict(set)
for d in sorted(chi['groups'],key=lambda g:g['order']):
    label=d['parent']
    c[label].update(*(collect(chirows[id],'chimishe') for id in d['term_ids']))
def group(id,label,values,children=()):
    return dict(id=id,label=label,items=sorted(values),children=list(children))
def make(groups,id,label,sort):
    children=[group(id+'-'+str(i+1),key,groups[key]) for i,key in enumerate(sort) if groups[key]]
    return group(id,label,set().union(*groups.values()),children)
wroot=make(w,'wlc','19-week course',sorted(w,key=lambda x:(not x.startswith('Week '),int(x[5:]) if x.startswith('Week ') else 0)))
sections=defaultdict(dict)
for label,items in c.items():
    if not items:continue
    match=re.match(r'(Unit \d+|Semester \d+) / (.+)', label)
    section,child=match.groups() if match else ('Other ChiMiShe collections',label)
    assert child not in sections[section]
    sections[section][child]=items
c['Additional source recordings'].update(paths[r['audio_file']] for r in src if r['audio_file'] in paths)
sections['Other ChiMiShe collections']['Additional source recordings']=c['Additional source recordings']
croot=group('chimishe','ChiMiShe',set().union(*c.values()),[make(v,'chi-'+str(i+1),k,v.keys()) for i,(k,v) in enumerate(sections.items())])
assert set(wroot['items']) and set(croot['items']) and len(paths)==14371
out={'pack':index['pack'],'version':1,'curricula':[wroot,croot]}
(root/'pwa-audio-scopes.json').write_text(json.dumps(out,separators=(',',':'),ensure_ascii=False)+'\n')
print('Full',len(paths),'WLC',len(wroot['items']),'ChiMiShe',len(croot['items']),'overlap',len(set(wroot['items']) & set(croot['items'])),'full-only',len(set(paths.values())-set(wroot['items'])-set(croot['items'])))
print([(g['label'],len(g['items'])) for g in wroot['children']]);print([(g['label'],len(g['items'])) for g in croot['children']])
