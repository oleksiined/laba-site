"""Збирає public/assistant-widget.js з public/assistant-widget.src.js і картинок робота (base64 WebP).
Запуск: python tools/build-widget.py"""
import base64, io, pathlib
from PIL import Image

root = pathlib.Path(__file__).resolve().parent

def b64(name: str, height: int) -> str:
    im = Image.open(root / 'assets' / name).convert('RGBA')
    w = round(im.width * height / im.height)
    im = im.resize((w, height), Image.LANCZOS)
    buf = io.BytesIO()
    im.save(buf, 'WEBP', quality=88, method=6)
    return 'data:image/webp;base64,' + base64.b64encode(buf.getvalue()).decode()

src = (root / 'assistant-widget.src.js').read_text(encoding='utf8')
src = (src.replace('{{WAVE}}', b64('laba-robot-wave.webp', 330))
          .replace('{{HEAD}}', b64('laba-robot-head.webp', 120))
          .replace('{{BOOK}}', b64('laba-robot-book.webp', 190)))
(root.parent / 'assistant-widget.js').write_text(src, encoding='utf8')
print('ok', len(src) // 1024, 'KB')
