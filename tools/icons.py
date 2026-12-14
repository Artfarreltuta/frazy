import sys
from PIL import Image, ImageDraw, ImageFont
out = sys.argv[1]
def make(size, name, rounded=False):
    img = Image.new('RGB', (size, size), '#c6f000')
    d = ImageDraw.Draw(img)
    f = ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf', int(size * 0.34))
    # speech bubble
    m = size * 0.18
    d.rounded_rectangle([m, m, size - m, size - m * 1.45], radius=size * 0.12, fill='#131510')
    d.polygon([(size * 0.32, size - m * 1.5), (size * 0.30, size - m * 0.85), (size * 0.48, size - m * 1.5)], fill='#131510')
    text = 'En'
    bb = d.textbbox((0, 0), text, font=f)
    w, hgt = bb[2] - bb[0], bb[3] - bb[1]
    cy = (m + size - m * 1.45) / 2
    d.text(((size - w) / 2 - bb[0], cy - hgt / 2 - bb[1]), text, font=f, fill='#c6f000')
    img.save(f'{out}/{name}')
make(192, 'icon-192.png'); make(512, 'icon-512.png'); make(180, 'apple-touch-icon.png')
