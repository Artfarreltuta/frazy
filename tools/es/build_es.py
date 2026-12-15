"""Собирает испанские темы и сценки из текстовых исходников в data/es/*.json.

Запуск: python3 tools/es/build_es.py ПАПКА_ПРИЛОЖЕНИЯ
Карточки: id = es-<тема>-<sha1(текст)[:8]>, у колоды lang = 'es'.
Ключ озвучки (a) ставит make_audio_es.py.
"""
import hashlib, json, os, sys

app = sys.argv[1]
here = os.path.dirname(os.path.abspath(__file__))
out_dir = os.path.join(app, 'data', 'es'); os.makedirs(out_dir, exist_ok=True)
h8 = lambda s: hashlib.sha1(s.encode('utf-8')).hexdigest()[:8]

def rows(name):
    for line in open(os.path.join(here, name), encoding='utf-8'):
        line = line.rstrip('\n')
        if not line.strip() or line.startswith('# '):
            continue
        yield line

decks, cur = [], None
for line in rows('starter_src.txt'):
    if line.startswith('## '):
        did, name, desc = [x.strip() for x in line[3:].split('|')]
        cur = {'id': 'es-' + did, 'lang': 'es', 'name': name, 'desc': desc, 'source': 'starter', 'cards': []}
        decks.append(cur); continue
    es, ru, note = [x.strip() for x in line.split('|')]
    cid = 'es-' + cur['id'][3:] + '-' + h8(es)
    if any(c['id'] == cid for c in cur['cards']): raise SystemExit('повтор: ' + es)
    cur['cards'].append({'id': cid, 'en': es, 'ru': ru, 'note': note})
old = {}
p = os.path.join(out_dir, 'starter.json')
if os.path.exists(p):
    for d in json.load(open(p, encoding='utf-8'))['decks']:
        for c in d['cards']: old[c['id']] = c.get('a')
for d in decks:
    for c in d['cards']:
        if old.get(c['id']): c['a'] = old[c['id']]
json.dump({'version': 1, 'decks': decks}, open(p, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
print('темы:', len(decks), 'фраз:', sum(len(d['cards']) for d in decks))

scenes, cur = [], None
for line in rows('scenes_src.txt'):
    if line.startswith('## '):
        sid, emoji, title, pv = [x.strip() for x in line[3:].split('|')]
        cur = {'id': 'es-' + sid, 'lang': 'es', 'emoji': emoji, 'title': title, 'pv': pv, 'lines': []}
        scenes.append(cur); continue
    s, es, ru = [x.strip() for x in line.split('|')]
    assert s in ('p', 'y'), line
    cur['lines'].append({'s': s, 'en': es, 'ru': ru})
json.dump({'version': 1, 'scenes': scenes}, open(os.path.join(out_dir, 'scenes.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
print('сценок:', len(scenes), 'реплик:', sum(len(s['lines']) for s in scenes))
