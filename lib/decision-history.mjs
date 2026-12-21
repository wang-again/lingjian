import {randomUUID} from 'node:crypto';
import {UserError} from './providers.mjs';

// Keep the after image as a bounded splice against an existing history snapshot.
// It never supplies markup to the editor. The preview uses its plain text only.
const MAX_SPLICE = 80000;
function change(snapshot, doc) {
  const a = snapshot.html, b = doc.html;
  let from = 0, end = 0;
  while (from < a.length && a[from] === b[from]) from++;
  while (end < Math.min(a.length,b.length) - from && a[a.length-1-end] === b[b.length-1-end]) end++;
  if (Math.max(a.length,b.length) - from - end > MAX_SPLICE) return {large:true};
  return {from, remove:a.length-from-end, insert:b.slice(from,b.length-end), title:doc.title};
}

export function restoreDecision(item) {
  if (!item.decision) return {};
  const {large,from,remove,insert,title} = item.decision;
  if (large === true) return {decision:{large:true}};
  if (![from,remove].every(n=>Number.isSafeInteger(n) && n>=0) || from+remove > item.html.length
    || remove > MAX_SPLICE || typeof insert !== 'string' || insert.length > MAX_SPLICE
    || item.html.length-remove+insert.length > 1_000_000 || typeof title !== 'string' || title.length>200) {
    throw new UserError('修改记录无效。');
  }
  return {decision:{from,remove,insert,title}};
}

// Reserve a slot for an open recording even when AI snapshots fill the list.
export function trimHistory(history) {
  const active = history.find(item => item.recording);
  const kept = history.slice(0,20);
  if (active && !kept.includes(active)) kept[19] = active;
  return kept;
}

export function recordDecision(doc, previous, input) {
  const head = doc.history[0];
  const action = input.decisionAction;
  if (!action) {
    if (input.aiCheckpoint) {
      if (input.aiCheckpoint.status !== 'streaming' && doc.aiEdit?.id === input.aiCheckpoint.id && head?.id === doc.aiEdit.historyId) {
        head.decision = change(head,doc);
        if (['write','rewrite','continue','review'].includes(input.aiCheckpoint.mode)) head.mode = input.aiCheckpoint.mode;
      }
    } else if (input.snapshot && head && head.id !== previous?.history?.[0]?.id) {
      head.decision = change(head,doc);
    }
    return doc;
  }
  if (!previous || input.snapshot || input.aiCheckpoint || previous.html !== doc.html || previous.title !== doc.title) {
    throw new UserError('请先保存正文，再操作修改记录。',409);
  }
  const open = doc.history.find(h=>h.recording);
  if (action.type === 'start') {
    if (open) throw new UserError('已有正在记录的修改。',409);
    if (typeof action.name !== 'string' || !action.name.trim() || action.name.length>60) throw new UserError('请填写修改名称，最多 60 字。');
    doc.history.unshift({id:randomUUID(),label:action.name.trim(),at:new Date().toISOString(),title:doc.title,html:doc.html,recording:true});
    doc.history = doc.history.slice(0,20);
  } else {
    if (!open || open.id !== action.id || !['finish','cancel'].includes(action.type)) throw new UserError('修改记录已失效。',409);
    doc.history = doc.history.filter(h=>h !== open);
    if (action.type === 'finish') {
      if (open.html===doc.html && open.title===doc.title) throw new UserError('没有检测到变化，可取消记录。');
      delete open.recording;
      open.decision = change(open,doc);
      doc.history.unshift(open);
    }
  }
  return doc;
}
