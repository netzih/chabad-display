#!/usr/bin/env python3
"""Generate placeholder app art (navy + gold star) for Android, webOS and Tizen.
Replace the outputs with real artwork whenever you like; sizes are what each store expects."""
import os
from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
NAVY, NAVY_HI, GOLD, IVORY = (7, 18, 38), (22, 48, 92), (216, 180, 110), (244, 237, 224)
SERIF = '/System/Library/Fonts/Supplemental/Georgia.ttf'


def star(d, cx, cy, r):
    k = r * 0.22
    pts = [(cx, cy - r), (cx + k, cy - k), (cx + r, cy), (cx + k, cy + k),
           (cx, cy + r), (cx - k, cy + k), (cx - r, cy), (cx - k, cy - k)]
    d.polygon(pts, fill=GOLD)


def canvas(w, h):
    im = Image.new('RGB', (w, h), NAVY)
    d = ImageDraw.Draw(im)
    # soft vertical gradient
    for y in range(h):
        t = 1 - y / max(1, h - 1)
        c = tuple(int(NAVY[i] + (NAVY_HI[i] - NAVY[i]) * t * 0.8) for i in range(3))
        d.line([(0, y), (w, y)], fill=c)
    return im, d


TILE = (18, 38, 74)   # #12264A — flat icon background; LG requires it to equal the App Tile Color (no gradients)


def icon(size, path):
    # Flat background (LG rejects gradients on icons) and no inner frame, which blurs at launcher sizes.
    im = Image.new('RGB', (size, size), TILE)
    d = ImageDraw.Draw(im)
    star(d, size / 2, size / 2, size * 0.38)
    save(im, path)


def banner(w, h, path, title='Community Display'):
    """Star + title, centered as one group; the title shrinks until the group fits in 84% of the width."""
    im, d = canvas(w, h)
    r = h * 0.2                      # star radius
    gap = h * 0.12                   # space between star and title
    fs = int(h * 0.2)
    while True:
        font = ImageFont.truetype(SERIF, fs)
        group = 2 * r + gap + font.getlength(title)
        if group <= w * 0.84 or fs <= 8:
            break
        fs -= 2
    x0 = (w - group) / 2
    star(d, x0 + r, h / 2, r)
    d.text((x0 + 2 * r + gap, h / 2), title, font=font, fill=IVORY, anchor='lm')
    save(im, path)


def save(im, path):
    full = os.path.join(ROOT, path)
    os.makedirs(os.path.dirname(full), exist_ok=True)
    im.save(full)
    print(path, im.size)


if __name__ == '__main__':
    a = 'platforms/android/app/src/main/res/'
    banner(320, 180, a + 'drawable-xhdpi/banner.png')
    icon(96, a + 'mipmap-xhdpi/ic_launcher.png')
    icon(144, a + 'mipmap-xxhdpi/ic_launcher.png')
    # LG webOS
    icon(80, 'platforms/webos/icon.png')
    icon(130, 'platforms/webos/largeIcon.png')
    banner(1920, 1080, 'platforms/webos/splash.png')
    icon(400, 'platforms/webos/store/icon-400.png')   # uploaded separately in LG Seller Lounge, not packaged
    # Samsung Tizen
    icon(512, 'platforms/tizen/icon.png')
    # Browser tab / Cast
    icon(192, 'web/img/icon-192.png')
