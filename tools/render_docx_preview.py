"""Render up to four page previews from a local PDF."""
import base64
import json
import math
import sys

import pymupdf


with pymupdf.open(sys.argv[1]) as document:
    start = int(sys.argv[2]) - 1
    pages = []
    for index in range(start, min(start + 4, len(document))):
        page = document[index]
        scale = min(1.5, math.sqrt(1_000_000 / (page.rect.width * page.rect.height)))
        pixmap = page.get_pixmap(matrix=pymupdf.Matrix(scale, scale), alpha=False)
        png = base64.b64encode(pixmap.tobytes("png")).decode("ascii")
        notes = []
        if not page.get_text().strip() and not page.get_images() and not page.get_drawings():
            notes.append("疑似空白页")
        for image in page.get_image_info():
            if not page.rect.contains(pymupdf.Rect(image["bbox"])):
                notes.append("图片超出页面")
                break
        lines = [b for b in page.get_text("blocks") if b[6] == 0 and b[1] < page.rect.height * .91]
        if lines and lines[-1][1] > page.rect.height * .80 and len(lines[-1][4].strip()) < 30:
            notes.append("页尾短行，请核对标题与下段")
        if index + 1 < len(document) and hasattr(page, "find_tables"):
            try:
                if any(tab.bbox[3] >= page.rect.height * .84 for tab in page.find_tables().tables):
                    notes.append("表格接近页尾，请检查是否跨页")
            except (ValueError, RuntimeError):
                notes.append("未完成表格位置检查")
        pages.append({"page": index + 1, "png": png, "notes": notes})
    print(json.dumps({"total": len(document), "pages": pages}))
