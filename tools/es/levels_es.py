# Испанские уровни 1–6 из выгрузки Tatoeba «Пары предложений» (испанский → русский).
# Запуск: python3 tools/es/levels_es.py путь/к/файлу.tsv путь/к/приложению
# Формат файла: id <TAB> испанская фраза <TAB> id <TAB> русская фраза (бывает и 3 колонки, как у manythings).
# Сложность: редкость трёх самых редких слов (wordfreq 'es'), длина фразы и грамматика.
import sys, re, json, math, hashlib, collections, random
from wordfreq import top_n_list, tokenize, zipf_frequency

SRC, APP = sys.argv[1], sys.argv[2]
rank = {w: i + 1 for i, w in enumerate(top_n_list('es', 80000))}

def norm(s):
    return re.sub(r'\s+', ' ', s.strip().lower())

have = set()
for d in json.load(open(APP + '/data/es/starter.json'))['decks']:
    for c in d['cards']:
        have.add(norm(c['en']))

pairs = collections.OrderedDict()
for line in open(SRC, encoding='utf-8-sig'):
    p = line.rstrip('\n').split('\t')
    if len(p) >= 4:
        es, ru, attr = p[1].strip(), p[3].strip(), '#%s & #%s' % (p[0].strip(), p[2].strip())
    elif len(p) == 3:
        es, ru, attr = p[0].strip(), p[1].strip(), p[2].replace('CC-BY 2.0 (France) Attribution: ', '').strip()
    else:
        continue
    if es and ru:
        pairs.setdefault(es, []).append((ru, attr))
print('пар в файле:', sum(len(v) for v in pairs.values()), 'разных испанских фраз:', len(pairs))

CAP_OK = {'España', 'Madrid', 'Barcelona', 'México', 'Europa', 'Japón', 'Francia', 'Alemania', 'Rusia', 'Inglaterra',
          'Londres', 'París', 'Navidad', 'Internet', 'Sr', 'Sra', 'TV', 'OK', 'Estados', 'Unidos', 'América', 'China',
          'Italia', 'Portugal', 'Argentina', 'Chile', 'Colombia', 'Perú', 'Cuba', 'Canadá', 'Brasil'}
BAD = re.compile(r"\b(mat\w*|asesin\w*|muert\w*|muer\w*|morir\w*|murió|cadáver\w*|pistol\w*|arma|armas|disparó|dispar\w*|"
                 r"suicid\w*|sexo|sexual\w*|borrach\w*|cerveza\w*|vino|vodka|whisky|odi\w*|estúpid\w*|idiota\w*|maldit\w*|"
                 r"infierno|desnud\w*|sangr\w*|viol\w*|droga\w*|bomba\w*|terroris\w*|guerra\w*|esclav\w*|hitler|nazi\w*|"
                 r"dios|jesús|biblia|iglesia\w*|religi\w*|polític\w*|ahog\w*|venen\w*|ahorc\w*|cárcel|prisión|arrest\w*|"
                 r"rob\w*|ladr\w*|bes\w*|gord\w*|fe[oa]s?|puta\w*|mierda|joder|coño|pene|gay|lesbiana\w*|tonto|tonta)\b", re.I)
BAD_RU = re.compile(r"(убил|убить|убий|умер|смерт|мёртв|мертв|пистолет|ружь|самоубий|секс|пьян|пиво|вино|водк|ненави|"
                    r"дура|идиот|чёрт|черт|ад\b|голы|кров|наркот|бомб|террор|войн|раб\b|рабы|гитлер|бог\b|бога\b|богу\b|"
                    r"церк|религ|полит|тюрьм|арест|укра|вор\b|поцел|толст|урод)", re.I)
NAMES = re.compile(r"\b(Tom|Tomás|Mary|María|John|Juan|Alice|Ken|Mike|Ana|Pedro|Pablo|Jack)\b")
NAMES_RU = re.compile(r"\b(Том\w*|Мэри|Джон\w*|Мария|Марии|Марию|Хуан\w*|Педро|Пабло|Кен\w*|Майк\w*|Анна|Анны|Анне|Анну)\b")
OK_ES = re.compile(r"^[¿¡]?[A-ZÁÉÍÓÚÑ][A-Za-zÁÉÍÓÚÜÑáéíóúüñ ,'¿¡?!.;:-]*[.?!]$")
GR = [r"\b(he|has|ha|hemos|habéis|han|había|habías|habíamos|habían)\s+\w+(ado|ido|to|cho|sto)\b",
      r"\b(hubiera|hubiese|hubieras|hubiéramos|hubieran|haya|hayas|hayamos|hayan)\b",
      r"\b\w+(ría|rías|ríamos|rían)\b",
      r"\b(aunque|sin embargo|a pesar|mientras|siempre que|a menos que|con tal de|en cuanto|ojalá|cuyo|cuya)\b",
      r"\b(fuera|fueras|fuéramos|fueran|tuviera|tuvieras|pudiera|pudieras|quisiera|supiera|estuviera|hiciera|dijera)\b",
      r"\bque\s+\w+(e|es|emos|en|a|as|amos|an)\b"]

def toks_of(es):
    return [t for t in tokenize(es, 'es') if re.match(r"^[a-záéíóúüñ]+$", t)]

cands = []
for es, trs in pairs.items():
    if norm(es) in have: continue
    words = es.split()
    if not (2 <= len(words) <= 16): continue
    if not OK_ES.match(es): continue
    if '  ' in es or ' -' in es or '"' in es: continue
    bad_cap = False
    for i, w in enumerate(words[1:], 1):
        ww = w.strip(",.?!;:¿¡")
        if ww and ww[0].isupper() and ww not in CAP_OK and not re.search(r"[.?!]$", words[i - 1]): bad_cap = True; break
    if bad_cap: continue
    if BAD.search(es) or NAMES.search(es): continue
    toks = toks_of(es)
    if not toks: continue
    rs = sorted((rank.get(t, 10 ** 6), t) for t in toks)
    r1, w1 = rs[-1]
    if r1 >= 10 ** 6: continue                     # слова нет в словаре: опечатка или имя
    if zipf_frequency(w1, 'es') < 1.8: continue
    r2 = rs[-2][0] if len(rs) > 1 else 1
    r3 = rs[-3][0] if len(rs) > 2 else 1
    rus, attrs = [], []
    for ru, a in sorted(trs, key=lambda t: len(t[0])):
        if ru in rus or re.search(r"[A-Za-z]", ru) or NAMES_RU.search(ru) or BAD_RU.search(ru): continue
        rus.append(ru); attrs.append(a)
        if len(rus) == 2: break
    if not rus: continue
    g = sum(1 for p in GR if re.search(p, es, re.I))
    conv = bool(re.search(r"\b(tú|te|ti|tu|usted|yo|me|mi|nosotros|vamos)\b", es, re.I)) or es.endswith('?')
    cands.append({'es': es, 'ru': ' / '.join(rus), 'src': 'tatoeba.org ' + attrs[0], 'r1': min(r1, 80000), 'w1': w1,
                  'r2': min(r2, 80000), 'r3': min(r3, 80000), 'n': len(words), 'g': g, 'conv': conv})
print('подходящих фраз:', len(cands))

def hard(c):
    return (math.log10(max(c['r1'], 10)) + 0.7 * math.log10(max(c['r2'], 10)) + 0.4 * math.log10(max(c['r3'], 10))
            + 0.09 * c['n'] + 0.35 * c['g'])
for c in cands: c['h'] = hard(c)
cands.sort(key=lambda c: (c['h'], c['es']))
N = len(cands)
def band(a, b): return cands[int(a * N):int(b * N)]
# Полосы с промежутками между ними, чтобы соседние уровни заметно отличались.
BANDS = [(1, band(0.00, 0.14), 'примерно A1', 'Самые простые фразы: частые слова, настоящее время.'),
         (2, band(0.17, 0.32), 'примерно A2', 'Чуть длиннее: прошедшее и будущее время, вопросы.'),
         (3, band(0.35, 0.50), 'примерно A2–B1', 'Фразы длиннее, больше времён и связок.'),
         (4, band(0.54, 0.70), 'примерно B2', 'Слова пореже, длинные фразы, сложные времена.'),
         (5, [c for c in band(0.74, 0.88) if c['n'] >= 6], 'примерно C1', 'Редкие слова и устойчивые выражения, сослагательное наклонение.'),
         (6, [c for c in band(0.90, 1.0) if c['n'] >= 7], 'примерно C1–C2', 'Самые сложные фразы этой базы: редкие слова и книжные обороты.')]
note = (' Уровни примерные: подобраны по редкости слов, длине фразы и грамматике. Внутри колоды фразы идут от простых к сложным.'
        ' Источник: tatoeba.org, лицензия CC BY 2.0 FR.')
rnd = random.Random(11)
decks = []
for lvl, pool, approx, desc in BANDS:
    pool = list(pool)
    def pref(c):
        return (0 if c['conv'] else 1) + (0 if 3 <= c['n'] <= 12 else 1) + rnd.random() * 0.8
    pool.sort(key=pref)
    used_w = collections.Counter(); seen = set(); pick = []
    for c in pool:
        if used_w[c['w1']] >= (6 if lvl <= 2 else 2): continue
        k = ' '.join(re.findall(r"[a-záéíóúüñ]+", c['es'].lower())[:3])
        if k in seen and len(pick) % 3: continue
        seen.add(k); used_w[c['w1']] += 1; pick.append(c)
        if len(pick) >= 1000: break
    pick.sort(key=lambda c: (c['h'], c['es']))
    did = 'es-lv%d' % lvl
    cards = [{'id': did + '-' + hashlib.sha1(c['es'].lower().encode()).hexdigest()[:8], 'en': c['es'], 'ru': c['ru'],
              'note': '', 'src': c['src'], 'level': lvl} for c in pick]
    decks.append({'id': did, 'name': 'Уровень %d · %s' % (lvl, approx), 'desc': desc + note, 'lang': 'es',
                  'source': 'tatoeba', 'level': lvl, 'cards': cards})
    print(did, 'в полосе', len(pool), 'взято', len(cards))
    for c in cards[::200]: print('   ', c['en'], '|', c['ru'])

# сохранить уже озвученные ключи, если файл был
try:
    old = {c['id']: c.get('a') for d in json.load(open(APP + '/data/es/levels.json'))['decks'] for c in d['cards']}
    for d in decks:
        for c in d['cards']:
            if old.get(c['id']): c['a'] = old[c['id']]
except FileNotFoundError:
    pass
json.dump({'version': 1, 'decks': decks}, open(APP + '/data/es/levels.json', 'w'), ensure_ascii=False, separators=(',', ':'))
