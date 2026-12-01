import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { createTestApp } from './fixtures/http.mjs';
import { integrationMissing } from './fixtures/office-runtime.mjs';

const python = process.env.OFFICE_PYTHON || resolve('.venv-office', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python');

test('文件库选中位置后精确保存 DOCX、XLSX、PDF 副本，校验原文快照和保护位置', { skip: integrationMissing }, async t => {
  const directory = await mkdtemp(join(tmpdir(), 'lingjian-selection-'));
  const app = await createTestApp({ dataDir: directory });
  t.after(async () => { await app.close(); await rm(directory, { recursive: true, force: true, maxRetries: 5 }); });
  await promisify(execFile)(python, ['-c', `
import sys
from pathlib import Path
from docx import Document
from openpyxl import Workbook
import pymupdf

root = Path(sys.argv[1])
doc = Document()
table = doc.add_table(rows=2, cols=2)
table.cell(0, 0).text = "重复文字"
table.cell(0, 1).text = "重复文字"
table.cell(1, 1).text = "保留"
doc.save(root / "test.docx")

book = Workbook()
book.active.title = "说明"
budget = book.create_sheet("预算")
budget["B2"] = 100
budget["C2"] = "=B2"
book.save(root / "test.xlsx")

with pymupdf.open() as pdf:
    page = pdf.new_page()
    for y in [42, 68, 95]:
        page.draw_line((30,y), (245,y))
    for x in [30, 140, 245]:
        page.draw_line((x,42), (x,95))
    page.insert_text((48,60), "100", fontname="hebo")
    page.insert_text((162,60), "100", fontname="hebo")
    page.insert_text((48,86), "Keep", fontname="hebo")
    pdf.new_page()
    pdf.save(root / "test.pdf")
`, directory], { windowsHide: true });
  const { token } = await (await fetch(`${app.url}/api/bootstrap`)).json();
  const post = (route, body) => fetch(`${app.url}/api/office/${route}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Workspace-Token': token },
    body: JSON.stringify(body)
  });
  const upload = async (name, bytes) => {
    const response = await post('upload', { name, base64: bytes.toString('base64') });
    assert.equal(response.status, 201);
    return { ...(await response.json()).file, bytes };
  };
  const inspect = async (id, options = {}) => {
    const response = await post('selection', { id, ...options });
    assert.equal(response.status, 200, await response.clone().text());
    return response.json();
  };
  const save = async (view, changes) => {
    const response = await post('selection/save', { viewId: view.viewId, changes });
    assert.equal(response.status, 200, await response.clone().text());
    return (await response.json()).edit.output;
  };

  const word = await upload('表格.docx', await readFile(join(directory, 'test.docx')));
  const view = await inspect(word.id);
  assert.equal(view.targets.filter(item => item.text === '重复文字').length, 2);
  const right = view.targets.find(item => item.row === 1 && item.column === 2);
  const blank = view.targets.find(item => item.row === 2 && item.column === 1);
  assert.equal(blank.operation, 'set_cell_text');
  const changes = [{ id: right.id, text: '仅右侧更新' }, { id: blank.id, text: '补空白' }];
  const [modified, repeated] = await Promise.all([save(view, changes), save(view, changes)]);
  assert.equal(modified, repeated);
  const revised = await inspect(modified);
  assert.equal(revised.targets.find(item => item.row === 1 && item.column === 1).text, '重复文字');
  assert.equal(revised.targets.find(item => item.row === 1 && item.column === 2).text, '仅右侧更新');
  assert.equal(revised.targets.find(item => item.row === 2 && item.column === 1).text, '补空白');
  assert.equal((await post('selection/save', { viewId: view.viewId, changes: [{ id: 999, text: '越界' }] })).status, 400);
  const stale = await inspect(word.id);
  const wordPath = await app.office.safePath(word.id);
  await writeFile(wordPath, Buffer.concat([word.bytes, Buffer.from('changed')]));
  assert.equal((await post('selection/save', { viewId: stale.viewId, changes })).status, 409);
  await writeFile(wordPath, word.bytes);

  const xlsx = await upload('预算.xlsx', await readFile(join(directory, 'test.xlsx')));
  const sheet = await inspect(xlsx.id, { sheet: '预算', range: 'B2:D2' });
  assert.deepEqual(sheet.sheets, ['说明', '预算']);
  const number = sheet.targets.find(item => item.cell === 'B2');
  const formula = sheet.targets.find(item => item.cell === 'C2');
  assert.equal(number.value_type, 'number');
  assert.equal(formula.operation, null);
  assert.equal((await post('selection/save', { viewId: sheet.viewId, changes: [{ id: formula.id, text: '0', valueType: 'number' }] })).status, 400);
  const xlsxCopy = await save(sheet, [{ id: number.id, text: '95', valueType: 'number' }]);
  const savedSheet = await inspect(xlsxCopy, { sheet: '预算', range: 'B2:D2' });
  assert.equal(savedSheet.targets[0].text, '95');
  assert.equal(savedSheet.targets[1].text, '=B2');

  const pdf = await upload('表格.pdf', await readFile(join(directory, 'test.pdf')));
  const page = await inspect(pdf.id);
  const cells = page.targets.filter(item => item.text === '100').sort((a, b) => a.box[0] - b.box[0]);
  assert.equal(cells.length, 2);
  assert.ok(cells[0].box[0] < cells[1].box[0]);
  assert.match(page.png, /^iVBOR/);
  const pdfCopy = await save(page, [{ id: cells[1].id, text: '80' }]);
  const savedPage = await inspect(pdfCopy);
  assert.ok(savedPage.targets.some(item => item.text === '100'));
  assert.ok(savedPage.targets.some(item => item.text === '80' && item.box[0] > cells[0].box[0]));
  assert.ok(savedPage.targets.some(item => item.text === 'Keep'));
  assert.deepEqual((await inspect(pdf.id, { page: 2 })).targets, []);

  const legacy = await upload('旧版.doc', await readFile(resolve('resources/templates/project-brief-document.doc')));
  const executable = process.env.LINGJIAN_SOFFICE_PATH;
  try {
    process.env.LINGJIAN_SOFFICE_PATH = join(directory, 'missing-soffice.exe');
    const response = await post('convert-doc', { id: legacy.id });
    assert.equal(response.status, 503);
    assert.match((await response.json()).error, /LibreOffice/);
  } finally {
    if (executable === undefined) delete process.env.LINGJIAN_SOFFICE_PATH;
    else process.env.LINGJIAN_SOFFICE_PATH = executable;
  }
  for (const file of [word, xlsx, pdf, legacy]) {
    assert.deepEqual(await readFile(await app.office.safePath(file.id)), file.bytes);
  }
});
