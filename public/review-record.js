// Only these fields travel with a document or backup. DOM ranges stay in the editor.
export function reviewRecord(value) {
  if (!value || typeof value.summary !== 'string' || !Array.isArray(value.changes)
    || value.changes.length > 40 || JSON.stringify(value).length > 500000) return null;
  const changes = [];
  for (const row of value.changes) {
    if (!row || typeof row.before !== 'string' || !row.before.trim() || typeof row.after !== 'string'
      || row.after === row.before || /[\r\n]/.test(row.before + row.after) || typeof row.reason !== 'string'
      || !['','kept','applied','recheck'].includes(row.status) || typeof row.chapter !== 'string'
      || !(row.anchor === null || (typeof row.anchor?.prefix === 'string' && row.anchor.prefix.length <= 32
        && typeof row.anchor.suffix === 'string' && row.anchor.suffix.length <= 32))) return null;
    const editId = row.status === 'applied' && typeof row.editId === 'string' && /^[\w-]{1,80}$/.test(row.editId) ? row.editId : '';
    changes.push({before:row.before, after:row.after, reason:row.reason, status:row.status, editId,
      chapter:row.chapter.slice(0,200), anchor:row.anchor && {prefix:row.anchor.prefix,suffix:row.anchor.suffix}});
  }
  return {summary:value.summary,changes};
}

export function reviewArchives(input, previous) {
  const saved = previous?.reviewArchive || [];
  if (!previous) {
    if (input.reviewArchive === undefined) return [];
    const rows = Array.isArray(input.reviewArchive) && input.reviewArchive.length <= 3
      ? input.reviewArchive.map(reviewRecord) : [null];
    if (rows.includes(null)) throw new Error('审阅历史格式无效。');
    return rows;
  }
  if (input.newReview === true && input.review && previous.review) return [previous.review,...saved].slice(0,3);
  return saved;
}

export function reconcileHistory(previous, input) {
  const report = previous?.review;
  if (!report) return;
  const snapshot = previous.history.find(row=>row.id===(input.undoHistoryId || input.restoreHistoryId));
  const editId = snapshot?.reviewEditId;
  return {...report, changes:report.changes.map(row=>{
    if (row.status!=='applied' || (!input.restoreHistoryId && row.editId!==editId)) return row;
    return {...row, status:'recheck', editId:''};
  })};
}
