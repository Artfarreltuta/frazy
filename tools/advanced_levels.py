# Уровни 4–6 (примерно B2, C1, C2) из базы Tatoeba (manythings.org/anki, rus.txt).
# Запуск: python3 tools/advanced_levels.py путь/к/rus.txt путь/к/приложению
# Сложность: самое редкое слово фразы по частотному списку wordfreq, длина и грамматика.
import sys, re, json, math, hashlib, collections, random
from wordfreq import top_n_list, tokenize, zipf_frequency

SRC, APP = sys.argv[1], sys.argv[2]
rank = {w: i + 1 for i, w in enumerate(top_n_list('en', 80000))}

have = set()
for f in ('starter.json', 'tatoeba.json'):
    for d in json.load(open(APP + '/data/' + f))['decks']:
        for c in d['cards']:
            have.add(c['en'].strip().lower())

pairs = collections.OrderedDict()
for line in open(SRC, encoding='utf-8'):
    p = line.rstrip('\n').split('\t')
    if len(p) < 3: continue
    pairs.setdefault(p[0].strip(), []).append((p[1].strip(), p[2].strip()))

CAP_OK = {'I', "I'm", "I've", "I'll", "I'd", 'OK', 'TV', 'English', 'Monday', 'Tuesday', 'Wednesday', 'Thursday',
          'Friday', 'Saturday', 'Sunday', 'January', 'February', 'March', 'April', 'May', 'June', 'July', 'August',
          'September', 'October', 'November', 'December', 'Internet', 'Christmas', 'Europe', 'European', 'American',
          'America', 'British', 'French', 'German', 'Japanese', 'Chinese', 'Russian', 'Russia', 'London', 'Paris'}
BAD = re.compile(r"\b(kill\w*|murder\w*|die|died|dies|dead|death|gun|guns|shoot\w*|suicide|sex\w*|drunk|beer|wine|"
                 r"whisk(e)?y|vodka|hate|stupid|idiot|damn|hell|naked|nude|bloody|blood|rape\w*|drug\w*|corpse|bomb\w*|"
                 r"terroris\w*|war|wars|slave\w*|hitler|nazi\w*|god|jesus|bible|church|religio\w*|politic\w*|"
                 r"drown\w*|poison\w*|hang\w*|prison\w*|jail|arrest\w*|steal\w*|stole\w*|thief|sexy|kiss\w*|boobs|breast\w*|fat|ugly|bitch|bastard|crap|shit|fuck\w*|penis|gay|lesbian)\b", re.I)
NAMES = re.compile(r"\b(Tom|Mary|John|Alice)\b")
GR = [r"\b(have|has|had|'ve|'d)\s+(not\s+|never\s+|already\s+|just\s+)?\w+(ed|en|wn|ne|ght|un|ung|ook|ade|ome|ft|id|ept|ost|ound|old)\b",
      r"\b(would|could|should|might|must|ought)\s+have\b", r"\b(unless|whether|although|though|whereas|provided|hardly|nor|lest)\b",
      r"\bhad\s+\w+(ed|en)\b", r"\b(were|was|is|are|been|being)\s+\w+ed\s+by\b", r"\bwish\s+(I|you|we|he|she|they)\b"]

def info(en):
    toks = [t for t in tokenize(en, 'en') if re.match(r"^[a-z']+$", t)]
    if not toks: return None
    rs = sorted((rank.get(t, 10 ** 6), t) for t in toks)
    return toks, rs

cands = []
for en, trs in pairs.items():
    if en.lower() in have: continue
    words = en.split()
    if not (5 <= len(words) <= 16): continue
    if not re.match(r"^[A-Z][A-Za-z ,'?!.;:-]*[.?!]$", en): continue
    if '  ' in en or ' -' in en: continue
    if any(w[0].isupper() and w.strip(",.?!;:") not in CAP_OK for w in words[1:]): continue
    if BAD.search(en) or NAMES.search(en): continue
    x = info(en)
    if not x: continue
    toks, rs = x
    r1, w1 = rs[-1]
    r2 = rs[-2][0] if len(rs) > 1 else 1
    r3 = rs[-3][0] if len(rs) > 2 else 1
    if r1 >= 10 ** 6: continue                     # слова нет в словаре: опечатка или имя
    if zipf_frequency(w1, 'en') < 1.8: continue    # совсем экзотика
    if r1 < 2000: continue                         # это уровни 1–3
    rus = []
    for ru, a in sorted(trs, key=lambda t: len(t[0])):
        if ru not in rus and not re.search(r"[A-Za-z]", ru) and not re.search(r"\b(Том|Мэри|Тома|Тому|Томом)\b", ru):
            rus.append(ru)
        if len(rus) == 2: break
    if not rus: continue
    g = sum(1 for p in GR if re.search(p, en, re.I))
    conv = bool(re.search(r"\b(you|your|I|I'm|me|my|we|let's)\b", en, re.I)) or en.endswith('?')
    attr = trs[0][1].replace('CC-BY 2.0 (France) Attribution: ', '')
    cands.append({'en': en, 'ru': ' / '.join(rus), 'src': 'tatoeba.org ' + attr, 'r1': r1, 'w1': w1, 'r2': min(r2, 80000), 'r3': min(r3, 80000),
                  'n': len(words), 'g': g, 'conv': conv})

# Сложность фразы: редкость трёх самых редких слов, длина и грамматика.
def hard(c):
    return math.log10(c['r1']) + 0.7 * math.log10(max(c['r2'], 10)) + 0.4 * math.log10(max(c['r3'], 10)) + 0.09 * c['n'] + 0.35 * c['g']
for c in cands: c['h'] = hard(c)
cands.sort(key=lambda c: c['h'])
N = len(cands)
def band(a, b): return cands[int(a * N):int(b * N)]
BANDS = [(4, 'lv4', band(0.30, 0.55), 'Уровень 4 · примерно B2', 'Слова пореже, длинные фразы, сложные времена.'),
         (5, 'lv5', [c for c in band(0.68, 0.88) if c['n'] >= 7], 'Уровень 5 · примерно C1', 'Редкие слова и устойчивые выражения, сложная грамматика.'),
         (6, 'lv6', [c for c in band(0.90, 1.0) if c['n'] >= 8 and c['r2'] >= 2500], 'Уровень 6 · примерно C1–C2', 'Самые сложные фразы этой базы: редкие слова, идиомы, книжные обороты.')]
note = (' Уровни примерные: подобраны по редкости слов, длине фразы и грамматике. Внутри колоды фразы идут от простых к сложным.'
        ' Источник: tatoeba.org и manythings.org/anki, лицензия CC BY 2.0 FR.')
rnd = random.Random(11)
decks = []
for lvl, did, pool, name, desc in BANDS:
    pool = list(pool)
    # предпочтение живым фразам средней длины, с грамматикой уровня
    def pref(c):
        return (0 if c['conv'] else 1) + (0 if 6 <= c['n'] <= 13 else 1) - 0.5 * min(c['g'], 2) + rnd.random() * 0.8
    pool.sort(key=pref)
    used_w = collections.Counter(); seen = set(); pick = []
    for c in pool:
        if used_w[c['w1']] >= 2: continue          # одно редкое слово не больше двух раз
        k = ' '.join(re.findall(r"[a-z']+", c['en'].lower())[:3])
        if k in seen and len(pick) % 3: continue
        seen.add(k); used_w[c['w1']] += 1; pick.append(c)
        if len(pick) >= 1000: break
    pick.sort(key=lambda c: (c['h'], c['en']))
    cards = [{'id': did + '-' + hashlib.sha1(c['en'].lower().encode()).hexdigest()[:8], 'en': c['en'], 'ru': c['ru'],
              'note': '', 'src': c['src'], 'level': lvl} for c in pick]
    decks.append({'id': did, 'name': name, 'desc': desc + note, 'source': 'tatoeba', 'level': lvl, 'cards': cards})
    print(did, len(pool), len(cards))
    for c in cards[::125]: print('   ', c['en'], '|', c['ru'])
json.dump({'version': 1, 'decks': decks}, open(APP + '/data/advanced.json', 'w'), ensure_ascii=False, separators=(',', ':'))
