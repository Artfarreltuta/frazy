"""Озвучка сценок (data/scenes.json) нейросетью Kokoro-82M, как и карточки.

Твои реплики (s = 'y') читает тот же голос, что и карточки: af_heart, ключ a = sha1(en)[:12]
(если такая фраза уже есть в карточках, файл просто переиспользуется).
Реплики собеседника (s = 'p') читает голос сценки (поле pv, например am_michael или bf_emma),
ключ a = sha1(pv + '|' + en)[:12]. Скорость 1.0, MP3 моно 32 кбит/с, файлы audio/<a>.mp3.

Запуск: python3 make_scene_audio.py ПАПКА_ПРИЛОЖЕНИЯ ПАПКА_С_МОДЕЛЬЮ [ПОТОКОВ]
"""
import hashlib, json, os, subprocess, sys, tempfile
from multiprocessing import Pool

ME, LANG, SPEED, BITRATE = 'af_heart', 'en-us', 1.0, '32k'

def key(text):
    return hashlib.sha1(text.strip().encode('utf-8')).hexdigest()[:12]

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
        lang = 'en-gb' if voice.startswith('b') else LANG
        samples, sr = _k.create(text, voice=voice, speed=SPEED, lang=lang)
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
    path = os.path.join(app, 'data', 'scenes.json')
    data = json.load(open(path, encoding='utf-8'))
    jobs = {}
    for sc in data['scenes']:
        for ln in sc['lines']:
            voice = ME if ln['s'] == 'y' else sc['pv']
            ln['a'] = key(ln['en']) if ln['s'] == 'y' else key(voice + '|' + ln['en'])
            out = os.path.join(audio_dir, ln['a'] + '.mp3')
            if not os.path.exists(out): jobs[ln['a']] = (ln['en'].strip(), voice, out)
    json.dump(data, open(path, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    todo = list(jobs.values())
    print('Нужно озвучить:', len(todo), flush=True)
    with Pool(workers, initializer=init, initargs=(model_dir,)) as pool:
        errors = [e for e in pool.imap_unordered(make, todo) if e]
    print('Ошибок:', len(errors)); [print(e) for e in errors]

if __name__ == '__main__':
    main()
