import {randomUUID} from 'node:crypto';
import {UserError} from './providers.mjs';

import {trimHistory} from './decision-history.mjs';

export function trackAiEdit(previous, next, edit) {
  if (!edit) return {...next, aiEdit: previous?.aiEdit || null};
  if (!previous || typeof edit.id !== 'string' || !/^[a-zA-Z0-9-]{1,80}$/.test(edit.id || '') || !['streaming','complete','interrupted'].includes(edit.status)) throw new UserError('AI 修改记录无效。');
  const current = previous.aiEdit;
  if (current?.id === edit.id) {
    if (current.status !== 'streaming' || current.appliedRevision !== previous.revision) throw new UserError('正文已在本轮 AI 修改之外更新，请保留当前内容并重新生成。', 409);
    return {...next, aiEdit: {...current, status: edit.status, appliedRevision: next.revision}};
  }
  if (next.html === previous.html && next.title === previous.title) return {...next, aiEdit: current || null};
  const snapshot = {id: randomUUID(), title: previous.title, html: previous.html, at: new Date().toISOString(), label: 'AI 修改前'};
  const reviewAnchors = next.review?.changes.some(row => row.editId === edit.id)
    ? previous.review?.changes.map(row => row.anchor) : null;
  if (reviewAnchors) snapshot.reviewEditId = edit.id;
  return {...next, history: trimHistory([snapshot, ...next.history]), aiEdit: {id: edit.id, historyId: snapshot.id, status: edit.status, appliedRevision: next.revision, ...(reviewAnchors ? {reviewAnchors} : {})}};
}

export function aiUndoInput(previous, input) {
  const edit = previous.aiEdit;
  if (!edit || input.undoAiEdit !== edit.id) throw new UserError('这轮 AI 修改已变化或已撤回，请刷新后重试。', 409);
  const snapshot = previous.history.find(item => item.id === edit.historyId);
  if (!snapshot) throw new UserError('原文快照已不在历史版本中，无法撤回本轮修改。', 409);
  if (edit.appliedRevision !== previous.revision && input.allowLaterEdits !== true) throw new UserError('AI 修改后还有其他编辑，请确认后再恢复原文。', 409);
  const review = previous.review?.changes.some(row => row.editId === edit.id) ? {
    ...previous.review, changes:previous.review.changes.map((row,index) => ({
      ...row, ...(edit.reviewAnchors ? {anchor:edit.reviewAnchors[index] ?? null} : {}),
      ...(row.editId === edit.id ? {status:'',editId:''} : {})
    }))
  } : previous.review;
  return {...previous, ...(review ? {review} : {}), html: snapshot.html, title: snapshot.title, snapshot: '撤回 AI 修改前'};
}
