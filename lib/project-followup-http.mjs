import { randomUUID } from 'node:crypto';
import { inspectOfficeSelection } from './office-selection.mjs';
import { UserError } from './providers.mjs';
import { parseBlocks } from './html-blocks.mjs';
import { cellAddress, fillMaterialRequest, materialRequests, materialValue, projectDecision, projectReviewItems, reviewImpactReport, scopeRange, trackIndicatorVersion, workbookSnapshot } from './project-followup.mjs';

export async function updateProject(store, id, transform) {
  let result;
  await store.updateProjects(projects => {
    if (!projects.some(project => project.id === id)) throw new UserError('项目不存在，可能已被删除。', 404);
    return projects.map(project => project.id === id ? (result = { ...transform(project), updatedAt: new Date().toISOString() }) : project);
  });
  return result;
}

async function readVersion(office, decision, id, signal) {
  const { sheet, valueCell } = decision.tracking;
  const scope = scopeRange(decision.current?.scopeAddress || decision.tracking.scopeCell);
  const rangeFor = row => `${scope.from}${row}:${scope.to}${row}`;
  const margin = Math.floor((Math.floor(256 / scope.width) - 1) / 2);
  const first = decision.current ? Math.max(1, scope.row - margin) : scope.row;
  const last = decision.current ? Math.min(1_048_576, scope.row + margin) : scope.row;
  const scopes = await inspectOfficeSelection(office, { id, sheet, range: `${scope.from}${first}:${scope.to}${last}` }, { signal, readOnly: true });
  const rows = new Map();
  for (const target of scopes.targets) {
    if (!target.text || target.text.trimStart().startsWith('=')) continue;
    rows.set(target.row, [...(rows.get(target.row) || []), target.text]);
  }
  const comparable = value => value.normalize('NFKC').replace(/\s+/g, '');
  const expected = decision.current && comparable(decision.current.scope);
  const matches = expected ? [...rows].filter(([, parts]) => comparable(parts.join(' ')) === expected).map(([row]) => row) : [scope.row];
  if (matches.length !== 1) throw new UserError(matches.length ? '新版有多行符合原口径。请核对重复行。' : '新版在原位置附近找不到同一口径。请核对主体、期间和分母。', 422);
  const [row] = matches;
  const [, column, originalRow] = cellAddress(decision.current?.address || valueCell);
  const valueRow = Number(originalRow) + row - scope.row;
  if (valueRow < 1 || valueRow > 1_048_576) throw new UserError('新版数值单元格超出工作表范围。', 422);
  const address = `${column}${valueRow}`;
  const values = await inspectOfficeSelection(office, { id, sheet, range: address }, { signal, readOnly: true });
  if (signal?.aborted) throw new UserError('已停止读取表格。', 499);
  if (scopes.fingerprint !== values.fingerprint || scopes.sheet !== sheet || values.sheet !== sheet) throw new UserError('读取期间表格发生变化，请重新上传。', 409);
  return workbookSnapshot(decision, { scope: { text: (rows.get(row) || []).join(' ') }, value: values.targets.find(target => target.cell === address), file: values.file, address, scopeAddress: rangeFor(row) });
}

function receiptDetails(input) {
  if (input.evidence === undefined) return null;
  const entries = [['source', 200], ['location', 200], ['verifier', 100]];
  const fields = entries.map(([key, length]) => {
    const value = input.evidence?.[key];
    if (typeof value !== 'string' || !value.trim() || value.length > length) throw new UserError('请填写有效的原始资料、位置和确认人。');
    return [key, value.trim()];
  });
  return Object.fromEntries(fields);
}

export async function projectFollowup({ store, office, project, rest, input, method, signal, validateDocument }) {
  if (!/^\/(material-requests|decisions)(?:\/|$)/.test(rest)) return null;
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new UserError('项目请求格式不正确。');
  const documents = () => store.state.documents.filter(doc => doc.projectId === project.id);
  if (rest === '/material-requests' && method === 'GET') return { ...materialRequests(documents()), receipts: project.materialReceipts || [] };
  if (rest === '/material-requests' && method === 'POST') {
    const value = materialValue(input.value);
    if (typeof input.key !== 'string' || !/^[0-9a-f]{24}$/.test(input.key) || !Array.isArray(input.targets) || !input.targets.length || input.targets.length > 100) throw new UserError('请先预览并选择要填写的文档。');
    const targets = new Map(input.targets.map(target => [target?.documentId, target]));
    if (targets.size !== input.targets.length || [...targets.values()].some(target => !target || typeof target.documentId !== 'string' || !Number.isSafeInteger(target.revision) || !Number.isSafeInteger(target.count) || target.count < 1 || target.count > 100)) throw new UserError('补件位置无效，请重新预览。');
    const updated = [];
    const details = receiptDetails(input);
    await store.updateDocuments(all => {
      if (!store.state.projects?.some(item => item.id === project.id)) throw new UserError('项目已删除，请重新打开项目。', 409);
      const result = all.map(doc => {
        const target = targets.get(doc.id);
        if (!target) return doc;
        if (doc.projectId !== project.id || doc.revision !== target.revision) throw new UserError('补件涉及的文档已变化，请重新预览。', 409);
        const fill = fillMaterialRequest(doc.html, input.key, value);
        if (fill.count !== target.count) throw new UserError('补件位置已变化或超出预览范围，请重新预览。', 409);
        const next = validateDocument({ ...doc, html: fill.html, snapshot: '填写项目补件' }, doc);
        updated.push(next);
        return next;
      });
      if (updated.length !== targets.size) throw new UserError('补件涉及的文档已变化，请重新预览。', 409);
      return result;
    }, details ? projects => projects.map(item => item.id !== project.id ? item : {
      ...item, materialReceipts: [{ id: randomUUID(), key: input.key, value, ...details, at: new Date().toISOString(),
        documents: documents().filter(doc => targets.has(doc.id)).map(doc => ({ id: doc.id, title: doc.title })) }, ...(item.materialReceipts || [])].slice(0, 100)
    }) : undefined);
    return { documents: updated };
  }

  const route = /^\/decisions(?:\/([a-zA-Z0-9-]{1,80})(\/versions|\/impact|\/review)?)?$/.exec(rest);
  if (!route) return null;
  const [, id, suffix] = route;
  const find = item => {
    const decision = item.decisions?.find(entry => entry.id === id);
    if (!decision) throw new UserError('这条项目口径已不存在。', 404);
    return decision;
  };
  if (suffix === '/impact' && method === 'GET') return reviewImpactReport(find(project), documents());
  if (suffix === '/review' && method === 'PATCH') {
    if (!['updated', 'historical'].includes(input.status) || typeof input.reason !== 'string' || input.reason.length > 500 || (input.status === 'historical' && !input.reason.trim())) throw new UserError('保留历史表述时请填写原因。');
    let reviewed;
    const updated = await updateProject(store, project.id, current => {
      const item = find(current);
      const candidates = projectReviewItems(item, documents());
      const match = candidates.find(candidate => candidate.id === input.reviewId);
      if (!match || match.status !== 'pending' || item.current?.at !== input.at || match.revision !== input.revision) throw new UserError('资料或正文已更新，请重新查看影响报告后再确认。', 409);
      if (input.status === 'updated') {
        const document = documents().find(doc => doc.id === match.documentId);
        const comparable = value => value.normalize('NFKC').replace(/\s+/g, '');
        if (parseBlocks(document.html, { includePlainDivs: true }).some(block => comparable(block.text).includes(comparable(match.quote)))) {
          throw new UserError('原表述仍在正文中，请先修改，或注明保留历史表述的原因。', 409);
        }
      }
      const reviews = (item.reviews || candidates).map(candidate => candidate.id === match.id ? { ...candidate, status: input.status, reason: input.reason.trim(), reviewedAt: new Date().toISOString() } : candidate);
      reviewed = { ...item, reviews };
      return { ...current, decisions: current.decisions.map(candidate => candidate.id === id ? reviewed : candidate) };
    });
    return { project: updated, impact: reviewImpactReport(reviewed, documents()) };
  }
  if (suffix === '/versions' && method === 'POST') {
    const decision = find(project);
    if (!decision.tracking) throw new UserError('请先开启此口径的表格跟踪。');
    if (typeof input.fileId !== 'string' || !/\.xlsx$/i.test(input.fileId)) throw new UserError('请选择 XLSX 文件。');
    const snapshot = await readVersion(office, decision, input.fileId, signal);
    let next;
    const updated = await updateProject(store, project.id, current => {
      const item = find(current);
      if (item !== decision) throw new UserError('口径或表格版本已更新，请重新打开后再试。', 409);
      next = trackIndicatorVersion(item, snapshot, documents());
      return { ...current, decisions: current.decisions.map(entry => entry.id === id ? next : entry) };
    });
    return { project: updated, impact: reviewImpactReport(next, documents()) };
  }
  if (suffix || !((!id && method === 'POST') || (id && ['PATCH', 'DELETE'].includes(method)))) return null;
  const updated = await updateProject(store, project.id, current => {
    const decisions = current.decisions || [];
    const previous = id ? find(current) : null;
    if (method === 'DELETE') return { ...current, decisions: decisions.filter(item => item.id !== id) };
    if (!id && decisions.length >= 24) throw new UserError('每个项目最多记录 24 条口径。');
    const decision = projectDecision(input, previous);
    return { ...current, decisions: id ? decisions.map(item => item.id === id ? decision : item) : [...decisions, decision] };
  });
  return { project: updated };
}
