"""Озвучка испанских фраз и сценок нейросетью Kokoro-82M (лицензия Apache 2.0).

Голос карточек и твоих реплик в сценках: ef_dora. Собеседник в сценке: голос из поля pv
(em_alex или em_santa). Файлы: audio/es/<ключ>.mp3, в карточку пишется a = 'es/<ключ>',
ключ = sha1('es|' + голос + '|' + текст)[:12]. Готовые файлы не пересоздаются.

Запуск: python3 make_audio_es.py ПАПКА_ПРИЛОЖЕНИЯ ПАПКА_С_МОДЕЛЬЮ [ПОТОКОВ]
"""
import hashlib, json, os, subprocess, sys, tempfile, glob
from multiprocessing import Pool

ME, LANG, SPEED, BITRATE = 'ef_dora', 'es', 1.0, '32k'

def key(voice, text):
    return 'es/' + hashlib.sha1(('es|' + voice + '|' + text.strip()).encode('utf-8')).hexdigest()[:12]

_k = None
def init(model_dir):
    global _k
    os.environ.setdefault('OMP_NUM_THREADS', '2')
    from kokoro_onnx import Kokoro
    _k = Kokoro(os.path.join(model_dir, 'kokoro-v1.0.onnx'), os.path.join(model_dir, 'voices-v1.0.bin'))

def make(job):
    text, voice, out = job
    import soundfile as sf
    try:
        samples, sr = _k.create(text, voice=voice, speed=SPEED, lang=LANG)
        with tempfile.NamedTemporaryFile(suffix='.wav', delete=False) as f:
            wav = f.name
        sf.write(wav, samples, sr)
        tmp = out + '.part.mp3'
        subprocess.run(['ffmpeg', '-loglevel', 'error', '-y', '-i', wav, '-ac', '1', '-b:a', BITRATE, tmp], check=True)
        os.replace(tmp, out); os.remove(wav)
        return None
    except Exception as e:
        return f'{text!r}: {e}'

def main():
    app, model_dir = sys.argv[1], sys.argv[2]
    workers = int(sys.argv[3]) if len(sys.argv) > 3 else 2
    os.makedirs(os.path.join(app, 'audio', 'es'), exist_ok=True)
    jobs = {}
    def want(voice, text):
        a = key(voice, text)
        out = os.path.join(app, 'audio', a + '.mp3')
        if not os.path.exists(out): jobs[a] = (text.strip(), voice, out)
        return a
    for path in sorted(glob.glob(os.path.join(app, 'data', 'es', '*.json'))):
        data = json.load(open(path, encoding='utf-8'))
        for deck in data.get('decks', []):
            for c in deck['cards']: c['a'] = want(ME, c['en'])
        for sc in data.get('scenes', []):
            for ln in sc['lines']: ln['a'] = want(ME if ln['s'] == 'y' else sc['pv'], ln['en'])
        json.dump(data, open(path, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    todo = list(jobs.values())
    print('Нужно озвучить:', len(todo), flush=True)
    errors = []
    with Pool(workers, initializer=init, initargs=(model_dir,)) as pool:
        for i, err in enumerate(pool.imap_unordered(make, todo, chunksize=4), 1):
            if err: errors.append(err)
            if i % 200 == 0: print(i, 'из', len(todo), flush=True)
    print('Готово. Ошибок:', len(errors)); [print(e) for e in errors[:20]]

if __name__ == '__main__':
    main()
