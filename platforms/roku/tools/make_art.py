"""Generates the Roku channel's images (background, frames, 9-patches, channel art).

Run from anywhere:  python3 platforms/roku/tools/make_art.py   (needs Pillow + numpy)
Everything is drawn to match web/style.css so the Roku and web displays look alike.
"""
import os
import numpy as np
from PIL import Image, ImageDraw, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
IMG = os.path.join(ROOT, 'images')
FONTS = os.path.join(ROOT, 'fonts')
os.makedirs(IMG, exist_ok=True)

NAVY = (7, 18, 38)
GOLD = (216, 180, 110)
GOLD_HI = (240, 213, 156)
GOLD_DIM = (156, 127, 76)
INK = (244, 237, 224)
SS = 4  # supersampling for smooth edges


def font(name, size):
    return ImageFont.truetype(os.path.join(FONTS, name), size)


def save(img, name):
    img.save(os.path.join(IMG, name), optimize=True)


# ---------- background: same two radial glows as the web stage ----------
def background(w=1920, h=1080):
    sw, sh = w // 4, h // 4
    y, x = np.mgrid[0:sh, 0:sw].astype(np.float32)
    x = x * 4 + 2
    y = y * 4 + 2
    base = np.zeros((sh, sw, 3), np.float32) + NAVY

    def glow(cx, cy, rx, ry, color, alpha):
        d = np.sqrt(((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2)
        a = np.clip(1 - d / 0.7, 0, 1) * alpha
        return a[..., None], np.array(color, np.float32)

    for args in [(0.18 * w, 0.10 * h, 1100, 800, (40, 80, 150), 0.45),
                 (0.95 * w, 1.00 * h, 900, 600, GOLD, 0.07)]:
        a, c = glow(*args)
        base = base * (1 - a) + c * a
    img = Image.fromarray(np.clip(base, 0, 255).astype(np.uint8), 'RGB')
    return img.resize((w, h), Image.BICUBIC)


BG = background()
save(BG, 'bg.png')


# ---------- portrait arch ----------
PX, PY, PW, PH = 56, 52, 540, 690
PAD = 14


def arch_mask(w, h, grow, ox, oy):
    """Mask of the arch (semicircle top, 10px bottom radius) grown by `grow` px, at SS scale."""
    m = Image.new('L', (w * SS, h * SS), 0)
    d = ImageDraw.Draw(m)
    x0, y0 = (ox - grow) * SS, (oy - grow) * SS
    x1, y1 = (ox + PW + grow) * SS, (oy + PH + grow) * SS
    r = (PW / 2 + grow) * SS
    d.ellipse([x0, y0, x1, y0 + 2 * r], fill=255)
    d.rounded_rectangle([x0, y0 + r, x1, y1], radius=(10 + grow) * SS, fill=255,
                        corners=(False, False, True, True))
    return m.resize((w, h), Image.LANCZOS)


def portrait_overlay():
    w, h = PW + 2 * PAD, PH + 2 * PAD
    crop = BG.crop((PX - PAD, PY - PAD, PX - PAD + w, PY - PAD + h)).convert('RGBA')
    inner = np.array(arch_mask(w, h, 0, PAD, PAD), np.float32) / 255
    g1 = np.array(arch_mask(w, h, 1, PAD, PAD), np.float32) / 255
    g10 = np.array(arch_mask(w, h, 10, PAD, PAD), np.float32) / 255
    g11 = np.array(arch_mask(w, h, 11, PAD, PAD), np.float32) / 255
    px = np.array(crop, np.float32)
    rgb = px[..., :3]

    def over(rgb, mask, color, alpha):
        a = (mask * alpha)[..., None]
        return rgb * (1 - a) + np.array(color, np.float32) * a

    rgb = over(rgb, g11 - g10, GOLD, 0.30)     # outer hairline
    rgb = over(rgb, g10 - g1, NAVY, 1.0)       # navy gap
    rgb = over(rgb, g1 - inner, GOLD, 0.55)    # inner hairline
    alpha = np.clip(1 - inner, 0, 1) * 255
    out = np.dstack([np.clip(rgb, 0, 255), alpha]).astype(np.uint8)
    save(Image.fromarray(out, 'RGBA'), 'portrait_frame.png')


def star(draw, cx, cy, r, color):
    """Four-point star like ✦."""
    k = r * 0.28
    pts = [(cx, cy - r), (cx + k, cy - k), (cx + r, cy), (cx + k, cy + k),
           (cx, cy + r), (cx - k, cy + k), (cx - r, cy), (cx - k, cy - k)]
    draw.polygon(pts, fill=color)


def portrait_empty():
    img = Image.new('RGBA', (PW, PH))
    top, bot = np.array((26, 47, 85), np.float32), np.array((11, 24, 48), np.float32)
    t = np.linspace(0, 1, PH, dtype=np.float32)[:, None, None]
    grad = top * (1 - t) + bot * t
    grad = np.broadcast_to(grad, (PH, PW, 3))
    img = Image.fromarray(grad.astype(np.uint8), 'RGB').convert('RGBA')
    big = Image.new('RGBA', (PW * SS, PH * SS), (0, 0, 0, 0))
    d = ImageDraw.Draw(big)
    star(d, PW * SS / 2, 300 * SS, 32 * SS, GOLD + (153,))
    big = big.resize((PW, PH), Image.LANCZOS)
    img.alpha_composite(big)
    d = ImageDraw.Draw(img)
    f1 = font('Figtree-Regular.ttf', 22)
    for i, line in enumerate(['Add the portrait at', 'images/rebbe.jpg']):
        fw = d.textlength(line, font=f1)
        d.text(((PW - fw) / 2, 365 + i * 36), line, font=f1, fill=GOLD if i else GOLD_DIM)
    save(img.convert('RGB'), 'portrait_empty.png')


portrait_overlay()
portrait_empty()


# ---------- fixed-size cards ----------
def rounded(w, h, r, fill, border, gradient=None):
    img = Image.new('RGBA', (w * SS, h * SS), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    if border:
        d.rounded_rectangle([0, 0, w * SS - 1, h * SS - 1], radius=r * SS, fill=border)
        d.rounded_rectangle([SS, SS, w * SS - 1 - SS, h * SS - 1 - SS], radius=(r - 1) * SS, fill=(0, 0, 0, 0))
    mask = Image.new('L', (w * SS, h * SS), 0)
    ImageDraw.Draw(mask).rounded_rectangle([SS, SS, w * SS - 1 - SS, h * SS - 1 - SS], radius=(r - 1) * SS, fill=255)
    if gradient is not None:
        layer = gradient.resize((w * SS, h * SS))
    else:
        layer = Image.new('RGBA', (w * SS, h * SS), fill)
    img.paste(layer, (0, 0), Image.fromarray(
        (np.array(mask, np.float32) * np.array(layer.split()[3], np.float32) / 255).astype(np.uint8)))
    return img.resize((w, h), Image.LANCZOS)


def shabbat_card():
    w, h = 1200, 196
    xs = np.linspace(0, 1, w, dtype=np.float32)
    # 110deg ≈ left→right: gold .13 → .03 at 55% → white .02
    a = np.where(xs < 0.55, 0.13 + (0.03 - 0.13) * xs / 0.55, 0.03 + (0.02 - 0.03) * (xs - 0.55) / 0.45)
    col = np.where(xs[:, None] < 0.55, np.array(GOLD, np.float32), np.array((255, 255, 255), np.float32))
    rgba = np.dstack([np.broadcast_to(col[None], (h, w, 3)), np.broadcast_to(a[None] * 255, (h, w))])
    grad = Image.fromarray(rgba.astype(np.uint8), 'RGBA')
    save(rounded(w, h, 22, None, GOLD + (102,), gradient=grad), 'card_shabbat.png')


shabbat_card()


def nine_patch(name, r, fill, border):
    """Rounded rect as a Roku 9-patch: 1px marker border, stretch the centre row/column."""
    core = 2 * r + 3
    img = rounded(core, core, r, fill, border)
    out = Image.new('RGBA', (core + 2, core + 2), (0, 0, 0, 0))
    out.paste(img, (1, 1))
    px = out.load()
    mid = 1 + core // 2
    px[mid, 0] = (0, 0, 0, 255)
    px[0, mid] = (0, 0, 0, 255)
    save(out, name + '.9.png')


nine_patch('panel', 22, (255, 255, 255, 9), GOLD + (56,))
nine_patch('zman', 16, (255, 255, 255, 9), None)
nine_patch('zman_next', 16, GOLD + (41,), GOLD + (153,))
nine_patch('pill', 22, GOLD + (38,), GOLD + (115,))
nine_patch('chip', 17, (0, 0, 0, 0), GOLD + (102,))
nine_patch('chip_hot', 17, GOLD + (255,), GOLD + (255,))
nine_patch('dot', 5, (93, 108, 136, 255), None)
nine_patch('dot_on', 5, GOLD + (255,), None)

# tiny star for the footer
s = Image.new('RGBA', (24 * SS, 24 * SS), (0, 0, 0, 0))
star(ImageDraw.Draw(s), 12 * SS, 12 * SS, 10 * SS, GOLD + (255,))
save(s.resize((24, 24), Image.LANCZOS), 'star.png')


# ---------- channel art ----------
def art(w, h, name, title_size):
    img = background(w, h).convert('RGBA')
    big = Image.new('RGBA', (w * SS, h * SS), (0, 0, 0, 0))
    star(ImageDraw.Draw(big), w * SS / 2, h * SS * 0.36, h * SS * 0.11, GOLD + (255,))
    img.alpha_composite(big.resize((w, h), Image.LANCZOS))
    d = ImageDraw.Draw(img)
    f = font('CormorantGaramond-SemiBold.ttf', title_size)
    text = 'Community Display'
    tw = d.textlength(text, font=f)
    d.text(((w - tw) / 2, h * 0.55), text, font=f, fill=GOLD_HI)
    save(img.convert('RGB'), name)


art(540, 405, 'focus_fhd.png', 64)
art(290, 218, 'focus_hd.png', 34)
art(1920, 1080, 'splash_fhd.png', 150)
art(1280, 720, 'splash_hd.png', 100)
print('images written to', IMG)
