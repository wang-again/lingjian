import { execFile } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { readFile, stat } from 'node:fs/promises';
import { extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { applyDocumentReview, createReviewPlan } from './document-review.mjs';
import { UserError } from './providers.mjs';

const execute = promisify(execFile);
const script = fileURLToPath(new URL('../tools/inspect_selection.py', import.meta.url));
const viewStores = new WeakMap();
const lifetime = 15 * 60_000;

function storedViews(office) {
  if (!viewStores.has(office)) viewStores.set(office, new Map());
  const store = viewStores.get(office);
  for (const [id, view] of store) if (Date.now() - view.createdAt >= lifetime && !view.saving) store.delete(id);
  return store;
}

export async function inspectOfficeSelection(office, { id, page = 1, sheet, range }, { signal, readOnly = false } = {}) {
  const format = typeof id === 'string' ? extname(id).toLowerCase() : '';
  if (!['.docx', '.pdf', '.xlsx'].includes(format)) throw new UserError('请选择 DOCX、文字型 PDF 或 XLSX。旧版 DOC 需先转换。');
  if (!Number.isSafeInteger(page) || page < 1 || (sheet !== undefined && (typeof sheet !== 'string' || sheet.length > 31)) ||
      (range !== undefined && (typeof range !== 'string' || !/^[A-Z]{1,3}[1-9][0-9]{0,6}(?::[A-Z]{1,3}[1-9][0-9]{0,6})?$/.test(range)))) {
    throw new UserError('页码、工作表或单元格范围不正确。');
  }
  await office.prepare();
  const source = await office.safePath(id);
  const info = await stat(source).catch(error => {
    if (error.code === 'ENOENT') throw new UserError('文件不存在。', 404);
    throw error;
  });
  if (!info.isFile() || info.size > 20_000_000) throw new UserError('仅支持 20 MB 以内的文件。');
  if (!(await office.isConfigured())) throw new UserError('文件选取需要安装完整的 Office 工具。', 503);
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/KEY|SECRET|TOKEN|PASSWORD|CREDENTIAL|INVITE/i.test(key)));
  let view;
  try {
    const { stdout } = await execute(office.python, ['-B', '-X', 'utf8', script, office.toolDirectory, source, JSON.stringify({ page, sheet, range })],
      { signal, env, timeout: 30_000, windowsHide: true, maxBuffer: 10_000_000 });
    view = JSON.parse(stdout);
  } catch {
    if (signal?.aborted) throw new UserError('文件读取已停止。', 499);
    throw new UserError('无法读取可编辑位置，请检查文件及 Office 依赖。', 422);
  }
  if (view.error) throw new UserError(view.error, 422);
  if (readOnly) return { ...view, fingerprint: view.sha256, file: { id: office.relativePath(source), name: office.labels[office.relativePath(source)] || office.relativePath(source) } };
  const fileId = office.relativePath(source), viewId = randomUUID(), store = storedViews(office);
  if (store.size >= 12) {
    const old = [...store].find(([, value]) => !value.saving);
    if (!old) throw new UserError('正在保存其他修改，请稍后重试。', 429);
    store.delete(old[0]);
  }
  store.set(viewId, { file: { id: fileId, name: office.labels[fileId] || fileId }, sha256: view.sha256, targets: view.targets, createdAt: Date.now() });
  const { targets, sha256, ...display } = view;
  return { ...display, format, page, viewId,
    targets: targets.map(({ location, original, ...item }, index) => ({ ...item, id: index })) };
}

export async function saveOfficeSelection(office, { viewId, changes }, { signal } = {}) {
  const view = storedViews(office).get(viewId);
  if (!view) throw new UserError('选取视图已过期，请重新打开文件。', 409);
  if (!Array.isArray(changes) || !changes.length || changes.length > 30) throw new UserError('请提交 1–30 处选中修改。');
  const used = new Set(), locations = new Map();
  const operations = changes.map(change => {
    const item = Number.isInteger(change?.id) && view.targets[change.id];
    if (!item?.operation || used.has(change.id) || typeof change.text !== 'string' || change.text.length > 6000) {
      throw new UserError('修改须使用当前视图中的可编辑位置。');
    }
    used.add(change.id);
    const operation = {
      type: item.operation, location: item.location, find: item.text, replace: change.text,
      reason: '修改选取位置',
      ...(item.operation === 'set_spreadsheet_cell' ? { value_type: change.valueType } : {})
    };
    locations.set(item.location, {
      ...item, text: item.original ?? item.text,
      ...(item.operation === 'set_cell_text' ? { table_operations: [item.operation] } : {}),
      ...(item.operation === 'set_spreadsheet_cell' ? { cell_operations: [item.operation] } : {})
    });
    return operation;
  });
  const signature = JSON.stringify(operations);
  if (view.task) {
    if (view.signature !== signature) throw new UserError('此选取视图已提交，请重新打开文件。', 409);
    return view.task;
  }
  view.signature = signature;
  view.saving = true;
  view.task = (async () => {
    const original = await readFile(await office.safePath(view.file.id));
    if (createHash('sha256').update(original).digest('hex') !== view.sha256) {
      throw new UserError('原文已变化，请重新打开文件。', 409);
    }
    const plan = await createReviewPlan(office, { file: view.file, source_sha256: view.sha256, summary: '修改选取位置', operations }, locations, { signal });
    return applyDocumentReview(office, { reviewId: plan.id, operationIds: plan.operations.map(item => item.id) });
  })().catch(error => { view.task = null; throw error; }).finally(() => { view.saving = false; });
  return view.task;
}
