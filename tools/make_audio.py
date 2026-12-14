"""Озвучка фраз приложения «Фразы» нейросетью Kokoro-82M (лицензия Apache 2.0).

Голос: af_heart (американский английский), скорость 1.0, MP3 моно 32 кбит/с.
Для каждой карточки в data/*.json считается ключ a = sha1(en.strip())[:12],
файл кладётся в audio/<a>.mp3, а ключ записывается в карточку. Уже готовые
файлы не пересоздаются, поэтому новые фразы озвучиваются тем же голосом.

Запуск (нужны ffmpeg и пакеты kokoro-onnx, soundfile):
  python3 make_audio.py ПАПКА_ПРИЛОЖЕНИЯ ПАПКА_С_МОДЕЛЬЮ [ПОТОКОВ]
В папке модели: kokoro-v1.0.onnx и voices-v1.0.bin из релиза
model-files-v1.0 проекта thewh1teagle/kokoro-onnx на GitHub.
"""
import hashlib, json, os, subprocess, sys, tempfile, glob
from multiprocessing import Pool

VOICE, LANG, SPEED, BITRATE = 'af_heart', 'en-us', 1.0, '32k'

def key(en):
    return hashlib.sha1(en.strip().encode('utf-8')).hexdigest()[:12]

_k = None
def init(model_dir):
    global _k
    os.environ.setdefault('OMP_NUM_THREADS', '2')
    from kokoro_onnx import Kokoro
    _k = Kokoro(os.path.join(model_dir, 'kokoro-v1.0.onnx'), os.path.join(model_dir, 'voices-v1.0.bin'))

def make(job):
    text, out = job
    import soundfile as sf
    try:
        samples, sr = _k.create(text, voice=VOICE, speed=SPEED, lang=LANG)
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
    audio_dir = os.path.join(app, 'audio'); os.makedirs(audio_dir, exist_ok=True)
    files = sorted(glob.glob(os.path.join(app, 'data', '*.json')))
    jobs = {}
    for path in files:
        data = json.load(open(path, encoding='utf-8'))
        for deck in data.get('decks', []):  # scenes.json озвучивает make_scene_audio.py
            for c in deck['cards']:
                c['a'] = key(c['en'])
                out = os.path.join(audio_dir, c['a'] + '.mp3')
                if not os.path.exists(out): jobs[c['a']] = (c['en'].strip(), out)
        json.dump(data, open(path, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    todo = list(jobs.values())
    print('Нужно озвучить:', len(todo), flush=True)
    errors = []
    with Pool(workers, initializer=init, initargs=(model_dir,)) as pool:
        for i, err in enumerate(pool.imap_unordered(make, todo, chunksize=4), 1):
            if err: errors.append(err)
            if i % 100 == 0: print(i, 'из', len(todo), flush=True)
    print('Готово. Ошибок:', len(errors)); [print(e) for e in errors[:20]]

if __name__ == '__main__':
    main()
