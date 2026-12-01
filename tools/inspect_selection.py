"""Read bounded, directly editable positions from a file snapshot."""
import base64
from contextlib import redirect_stdout
import hashlib
import json
import math
import sys
from itertools import groupby
from pathlib import Path

sys.path.insert(0, sys.argv[1])
from tools.document_editing import docx_parts, numbered_styles, pdf_lines, table_locations


def target(entry, operation):
    text = entry["text"]
    return {
        "location": entry["location"], "position": entry["position"],
        "text": text[:6000], "operation": operation if len(text) <= 6000 else None,
        **{key: entry[key] for key in ("row", "column", "cell", "value_type") if key in entry},
    }


def word(data, page, _):
    archive, parts, _ = docx_parts(data)
    with archive:
        entries, _, _ = table_locations(parts, numbered_styles(archive))
    windows = []
    cells = (item for item in entries if item["section"] == "表格单元格")
    for key, group in groupby(cells, lambda item: item["location"].split("/r", 1)[0]):
        rows = [list(row) for _, row in groupby(group, lambda item: item["row"])]
        width = max(map(len, rows), default=0)
        for first in range(0, len(rows), 8):
            for column in range(0, width, 16):
                window = [cell for row in rows[first:first + 8] for cell in row[column:column + 16]]
                if window:
                    windows.append((key.split("#", 1)[0], window))
    if not windows:
        return {"total": 0, "targets": []}
    if page > len(windows):
        raise ValueError("所选表格范围不存在。")
    part, window = windows[page - 1]
    return {"total": len(windows), "table": window[0]["table"], "part": part,
            "targets": [target(item, "set_cell_text" if item["table_operations"] else None) for item in window]}


def workbook(data, _, options):
    from tools.package_editing import S, bounds, ordered_parts, package, workbook_state

    with package(data) as archive:
        _, parts = ordered_parts(archive, "xl/workbook.xml", S + "sheet")
        sheets = [item.get("name") for item, _, _ in parts if item.get("state", "visible") == "visible"]
        if not sheets:
            raise ValueError("未找到可见的工作表。")
        sheet = options.get("sheet") or sheets[0]
        if sheet not in sheets:
            raise ValueError("所选工作表不存在或不可见。")
        cell_range = options.get("range") or "A1:H16"
        r1, c1, r2, c2 = bounds(cell_range)
        if (r2 - r1 + 1) * (c2 - c1 + 1) > 256 or c2 - c1 >= 24:
            raise ValueError("每次最多查看 256 个单元格、24 列，请缩小范围。")
        _, _, entries, _, _ = workbook_state(archive, sheet, cell_range)
    targets = []
    for item in entries:
        entry = target(item, "set_spreadsheet_cell" if item["cell_operations"] else None)
        row, column, _, _ = bounds(item["cell"])
        targets.append({**entry, "row": row, "column": column})
    return {"sheets": sheets, "sheet": sheet, "range": cell_range, "targets": targets}


def pdf(data, number, _):
    import pymupdf as fitz

    with fitz.open(stream=data, filetype="pdf") as document:
        if document.needs_pass:
            raise ValueError("请先提供可读取的 PDF 副本。")
        if number > len(document):
            raise ValueError("页码超出 PDF 范围。")
        page = document[number - 1]
        scale = min(1.5, math.sqrt(1_200_000 / (page.rect.width * page.rect.height)))
        image = page.get_pixmap(matrix=fitz.Matrix(scale, scale), alpha=False)
        targets = []
        # Table detection is a display aid. The edit target always uses the same native line IDs as the editor.
        try:
            with redirect_stdout(sys.stderr):
                cells = [fitz.Rect(rect) for table in page.find_tables().tables for rect in table.cells if rect]
        except (RuntimeError, ValueError):
            cells = []
        for key, line in pdf_lines([page]).items():
            line_box = fitz.Rect(line["bbox"])
            candidates = [rect for rect in cells if rect.intersects(line_box)]

            def cell_index(char):
                x0, y0, x1, y1 = char["bbox"]
                center = fitz.Point((x0 + x1) / 2, (y0 + y1) / 2)
                return next((index for index, rect in enumerate(candidates) if rect.contains(center)), -1)

            for _, chars in groupby(line["chars"], cell_index):
                chars = list(chars)
                text = "".join(char["c"] for char in chars).strip()
                if not text or len(text) > 6000:
                    continue
                box = fitz.Rect(chars[0]["bbox"])
                for char in chars[1:]:
                    box |= fitz.Rect(char["bbox"])
                box = (box * page.rotation_matrix) & page.rect
                if box.is_empty:
                    continue
                targets.append({
                    "position": f"第 {number} 页", "text": text, "original": line["text"],
                    "location": key.replace("page:1/", f"page:{number}/", 1),
                    "operation": "replace_text" if line["text"].count(text) == 1
                    and abs(line["dir"][0] - 1) <= 0.001 and abs(line["dir"][1]) <= 0.001 else None,
                    "box": [box.x0 / page.rect.width, box.y0 / page.rect.height, box.width / page.rect.width, box.height / page.rect.height],
                })
                if len(targets) >= 600:
                    break
            if len(targets) >= 600:
                break
        return {"total": len(document), "png": base64.b64encode(image.tobytes("png")).decode("ascii"),
                "targets": targets, "limited": len(targets) >= 600}


if __name__ == "__main__":
    options = json.loads(sys.argv[3])
    source = Path(sys.argv[2])
    try:
        data = source.read_bytes()
        inspect = {".docx": word, ".xlsx": workbook, ".pdf": pdf}[source.suffix.lower()]
        view = inspect(data, options["page"], options)
        print(json.dumps({**view, "sha256": hashlib.sha256(data).hexdigest()}, ensure_ascii=False))
    except (KeyError, OSError, ValueError, RuntimeError) as error:
        detail = str(error) if isinstance(error, ValueError) else "无法读取文件中的可编辑位置。"
        print(json.dumps({"error": detail}, ensure_ascii=False))
