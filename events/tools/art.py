"""Makes the pictures: python tools/art.py <wordmark.png> <orbyn icon.png>. The receipt's are 1 bit a dot, 384 dots across."""
import base64, sys
from PIL import Image, ImageDraw
def bits(img):  # "L" picture, dark = printed
    w, h = img.size; w8 = (w + 7) // 8; out = bytearray(w8 * h); px = img.load()
    for y in range(h):
        for x in range(w):
            if px[x, y] < 150: out[y * w8 + x // 8] |= 128 >> (x % 8)
    return w8, h, base64.b64encode(bytes(out)).decode()
word = Image.open(sys.argv[1]).convert("RGBA").getchannel("A")
inner = word.crop((30, 30, word.width - 30, word.height - 30)); word = inner.crop(inner.point(lambda v: 255 if v > 100 else 0).getbbox())
print("wordmark", word.size)
ivory = Image.new("RGBA", word.size, (250, 248, 243, 0)); ivory.putalpha(word); ivory.save("site/logo.png", optimize=True)
w = 304; small = word.resize((w, round(word.height * w / word.width)), Image.LANCZOS)
logo = bits(small.point(lambda v: 255 - v))
ar = bits(Image.open("tools/ar.png").convert("L"))
open("site/art.js", "w", newline="\n").write("// Made by tools/art.py: [bytes across, dots down, the dots]. The Roshinah wordmark, and \"scan the code to follow your order\" in Arabic.\n" + f'export const LOGO = [{logo[0]}, {logo[1]}, "{logo[2]}"];\nexport const SCAN_AR = [{ar[0]}, {ar[1]}, "{ar[2]}"];\n')
icon = Image.open(sys.argv[2]).convert("RGB").resize((192, 192), Image.LANCZOS)
# The Orbyn mark on Roshinah-green with a warm bar under it, so the two apps are told apart at a glance.
d = ImageDraw.Draw(icon); d.rectangle((0, 164, 192, 192), fill=(200, 78, 44)); icon.save("app/res/mipmap/icon.png"); icon.save("site/icon.png")
