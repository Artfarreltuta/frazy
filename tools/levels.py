import json, math, re, sys
from wordfreq import top_n_list, tokenize
APP = sys.argv[1]
rank = {w:i+1 for i,w in enumerate(top_n_list('en', 50000))}
path = APP + '/data/tatoeba.json'
d = json.load(open(path))
cards = [c for k in d['decks'] for c in k['cards']]
GR = [r"\b(have|has|had|'ve|'d)\s+(not\s+|never\s+|already\s+|just\s+)?\w+(ed|en|wn|ne|ght|un|ung|ook|ade|ome|ft|id|ept|ost|ound|old)\b",
      r"\b(would|could|should|might|must|ought)\b", r"\b(if|unless|whether|although|though|since|until)\b",
      r"\bbeen\b", r",\s*\w+n't\s+\w+\?$|,\s*(isn't|aren't|won't|don't|doesn't|didn't|can't|haven't|hasn't|wasn't|weren't)\s+\w+\?$",
      r"\b(was|were|is|are|be|been|being|get|got)\s+\w+ed\b", r"\b(used to|going to)\b"]
def score(en):
    toks = tokenize(en, 'en')
    r = max([rank.get(t, 60000) for t in toks] or [1])
    g = sum(1 for p in GR if re.search(p, en, re.I))
    return math.log10(r) + 0.3 * len(en.split()) + 0.6 * g
for c in cards:
    c['_s'] = score(c['en'])
cards.sort(key=lambda c: (c['_s'], c['id']))
n = len(cards)
LV = [('lv1', 'Уровень 1 · примерно A1', 'Самые простые фразы: частые слова, настоящее время.'),
      ('lv2', 'Уровень 2 · примерно A2', 'Чуть длиннее и сложнее: прошедшее и будущее время, вопросы.'),
      ('lv3', 'Уровень 3 · примерно A2–B1', 'Самые сложные фразы этой базы: «would», «have done», вопросы с хвостиком.')]
note = ' Уровни примерные: подобраны по длине фразы, частоте слов и грамматике. Внутри колоды фразы идут от простых к сложным. Источник: tatoeba.org и manythings.org/anki, лицензия CC BY 2.0 FR.'
decks = []
for i, (id_, name, desc) in enumerate(LV):
    part = cards[i * n // 3:(i + 1) * n // 3]
    for c in part: del c['_s']
    decks.append({'id': id_, 'name': name, 'desc': desc + note, 'source': 'tatoeba', 'level': i + 1, 'cards': part})
d['decks'] = decks
json.dump(d, open(path, 'w'), ensure_ascii=False, indent=1)
for k in decks: print(k['id'], len(k['cards']), [c['en'] for c in k['cards'][::200]])
