"""Make slides.pdf from slides.html: one flat picture per slide, so any viewer draws it at once.

Written during the hackathon (15 Nov 2026) with AI assistance (Claude).

The first slides.pdf was printed from the page. Its pages were vector drawings with gradients and
transparency, and took about 200 ms each to draw (measured with MuPDF); a viewer froze while scrolling
them. This file takes a picture of each slide with headless Chrome (slides.html?still#n, 1920 by 1080)
and puts the seven pictures in a PDF with PyMuPDF; a page then draws in about 25 ms. The links of the
last slide are kept as clickable areas.

Needs the local server (python -m http.server 8137), Google Chrome, Pillow and PyMuPDF.
Run from the repository root:  python slides/make_pdf.py
"""
import io
import subprocess
import tempfile
from pathlib import Path

import pymupdf
from PIL import Image

CHROME = r"C:\Program Files\Google\Chrome\Application\chrome.exe"
PAGE = "http://localhost:8137/slides.html?still#{n}"
TOOL = "https://kadircanyildirm-crypto.github.io/kizil-boru/"
CODE = "https://github.com/kadircanyildirm-crypto/kizil-boru"
# Clickable areas on slide 7, in slide pixels (1280 by 720): the address, the code link, the QR code.
LINKS = {7: [((276, 196, 1091, 248), TOOL), ((335, 287, 738, 311), CODE), ((64, 166, 242, 344), TOOL)]}

out = Path(__file__).resolve().parent.parent / "slides.pdf"
doc = pymupdf.open()
with tempfile.TemporaryDirectory() as tmp:
    for n in range(1, 8):
        png = Path(tmp) / f"s{n}.png"
        subprocess.run(
            [CHROME, "--headless=new", "--disable-gpu", "--hide-scrollbars", "--no-first-run",
             f"--user-data-dir={Path(tmp) / 'profile'}", "--window-size=1280,720",
             "--force-device-scale-factor=1.5", "--virtual-time-budget=8000",
             f"--screenshot={png}", PAGE.format(n=n)],
            check=True, capture_output=True)
        im = Image.open(png).convert("RGB")
        assert im.size == (1920, 1080), im.size
        buf = io.BytesIO()
        im.save(buf, "JPEG", quality=90, optimize=True)
        page = doc.new_page(width=960, height=540)
        page.insert_image(page.rect, stream=buf.getvalue())
        for (x0, y0, x1, y1), uri in LINKS.get(n, []):
            page.insert_link({"kind": pymupdf.LINK_URI, "from": pymupdf.Rect(x0 * 0.75, y0 * 0.75, x1 * 0.75, y1 * 0.75), "uri": uri})
doc.set_metadata({"title": "Forgiving Ground, in 7 slides", "author": "Team Kızıl Börü",
                  "subject": "NASA Space Apps Challenge 2026, Lunar Landing Site Navigator"})
doc.save(out, garbage=4, deflate=True)
print(f"{out.name}: {len(doc)} pages, {out.stat().st_size // 1024} KB")
