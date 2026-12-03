import { createHash, randomUUID } from 'node:crypto';
import { UserError } from './providers.mjs';
import { decodeEntities, parseBlocks } from './html-blocks.mjs';
import { escapeHtml } from './markdown.mjs';

const fixed = (value, max, label, required = true) => {
  if (typeof value !== 'string' || value.length > max || (required && !value.trim())) throw new UserError(`请填写有效的${label}（最多 ${max} 字）。`);
  return value.trim();
};
const normalize = value => value.normalize('NFKC').replace(/\s+/g, '');
const escapeRegex = value => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const naturalKey = value => createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0, 24);
const cell = value => typeof value === 'string' && /^[A-Z]{1,3}[1-9]\d{0,6}$/.test(value);
export const cellAddress = value => /^([A-Z]{1,3})([1-9]\d{0,6})$/.exec(value);
export function scopeRange(value) {
  const parts = value.split(':');
  const first = cellAddress(parts[0]), last = cellAddress(parts.at(-1));
  const column = letters => [...letters].reduce((sum, letter) => sum * 26 + letter.charCodeAt(0) - 64, 0);
  if (parts.length > 2 || !first || !last || first[2] !== last[2]) return null;
  const width = column(last[1]) - column(first[1]) + 1;
  if (width < 1 || width > 8 || Number(first[2]) > 1_048_576 || column(last[1]) > 16384) return null;
  return { from: first[1], to: last[1], row: Number(first[2]), width };
}

export function projectDecision(input, previous) {
  const decision = {
    id: previous?.id || randomUUID(), metric: fixed(input.metric, 80, '指标'), subject: fixed(input.subject, 100, '主体'),
    period: fixed(input.period, 80, '适用期间'), definition: fixed(input.definition, 400, '口径或分母'),
    reason: fixed(input.reason, 500, '选用理由'), basis: fixed(input.basis, 500, '批准依据'),
    alternative: fixed(input.alternative ?? '', 400, '备选口径', false), owner: fixed(input.owner, 100, '复核人或角色'),
    reviewOn: fixed(input.reviewOn, 10, '复核日期')
  };
  const date = new Date(`${decision.reviewOn}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(decision.reviewOn) || !Number.isFinite(+date) || date.toISOString().slice(0, 10) !== decision.reviewOn) throw new UserError('请填写有效的复核日期。');
  if (input.tracking) {
    const value = input.tracking;
    const sheet = fixed(value.sheet, 31, '工作表名称');
    const scopeCell = fixed(value.scopeCell, 24, '口径区域').toUpperCase();
    const valueCell = fixed(value.valueCell, 10, '数值单元格').toUpperCase();
    const scope = scopeRange(scopeCell);
    if (!scope || !cell(valueCell) || scopeCell === valueCell) throw new UserError('请选择口径区域（同一行、最多八格）和数值单元格。');
    if (typeof value.threshold !== 'number' || !Number.isFinite(value.threshold) || value.threshold < 0 || value.threshold > 100) throw new UserError('达标线应为 0–100 的百分数。');
    const passedText = fixed(value.passedText, 100, '达标表述'), failedText = fixed(value.failedText, 100, '未达标表述');
    if (normalize(passedText) === normalize(failedText)) throw new UserError('达标和未达标表述应当不同。');
    decision.tracking = { sheet, scopeCell, valueCell, threshold: value.threshold, passedText, failedText };
    const baselineFields = ['metric', 'subject', 'period', 'definition', 'basis'];
    if (previous?.tracking && baselineFields.every(key => decision[key] === previous[key]) &&
      Object.keys(decision.tracking).every(key => decision.tracking[key] === previous.tracking[key])) {
      decision.current = previous.current;
      decision.previous = previous.previous;
      decision.reviews = previous.reviews;
    }
  }
  return decision;
}

export function workbookSnapshot(decision, { scope, value, file, address, scopeAddress }) {
  const contextual = scope?.text && !scope.text.trimStart().startsWith('=') && normalize(scope.text);
  if (!contextual || ![decision.subject, decision.period, decision.metric, decision.definition].every(term => contextual.includes(normalize(term)))) throw new UserError('口径单元格应包含已登记的主体、期间、指标和口径或分母，请核对表格。', 422);
  const raw = value?.text?.trim();
  let numeric;
  if (value?.value_type === 'number' && /^\d+(?:\.\d+)?(?:e-?\d+)?$/i.test(raw)) numeric = Number(raw) * 100;
  else if (/^\d+(?:\.\d+)?\s*[%％]$/.test(raw)) numeric = Number(raw.replace(/[%％]/, '').trim());
  if (!Number.isFinite(numeric) || numeric < 0 || numeric > 100) throw new UserError('数值单元格需为 Excel 百分比小数或带 % 的文本，公式和空单元格需先核对。', 422);
  return { file, scope: scope.text, raw, value: Number(numeric.toFixed(10)), at: new Date().toISOString(), address, scopeAddress };
}

export function indicatorImpact(decision, documents) {
  const { previous, current, tracking } = decision;
  if (!tracking || !previous || !current) return { decision, affected: [], scanned: 0, truncated: false };
  const affected = [];
  const oldPassed = previous.value >= tracking.threshold, newPassed = current.value >= tracking.threshold;
  const oldPhrase = normalize(oldPassed ? tracking.passedText : tracking.failedText);
  const newPhrase = normalize(newPassed ? tracking.passedText : tracking.failedText);
  const subject = normalize(decision.subject), period = normalize(decision.period);
  const metricValue = new RegExp(`${escapeRegex(normalize(decision.metric))}(?:为|是|达到|达|约为|:|=)?(\\d+(?:\\.\\d+)?)%`, 'g');
  const time = /\d{4}(?:年(?:第?[一二三四1-4]季度|\d{1,2}月|Q[1-4])?|[-/]\d{1,2}|Q[1-4])/gi;
  const otherPeriod = text => [...text.matchAll(time)].some(match => !period.includes(match[0]));
  const scoped = text => text.includes(subject) && text.includes(period) && !otherPeriod(text);
  for (const doc of documents) {
    const headings = [];
    const titleScope = scoped(normalize(doc.title));
    for (const block of parseBlocks(doc.html, { includePlainDivs: true })) {
      if (block.level) {
        const heading = normalize(block.text);
        headings.length = block.level - 1;
        headings.push(otherPeriod(heading) ? 'different' : scoped(heading) ? 'same' : null);
        continue;
      }
      if (block.tag === 'pre') continue;
      const headingScope = headings.findLast(Boolean);
      for (const passage of block.rows ? block.rows.map(row => row.join(' ')) : [block.text]) {
        const sample = normalize(passage);
        // An explicit period in the passage overrides the title and parent headings.
        if (otherPeriod(sample)) continue;
        if (!scoped(sample) && !(headingScope ? headingScope === 'same' : titleScope)) continue;
        if (/原计划|原数据|调整前|历史记录|此前|原为/.test(passage)) continue;
        const number = [...sample.matchAll(metricValue)].some(match => Number(match[1]) === previous.value);
        const oldText = newPhrase.includes(oldPhrase) ? sample.replaceAll(newPhrase, '') : sample;
        const newText = oldPhrase.includes(newPhrase) ? sample.replaceAll(oldPhrase, '') : sample;
        const conclusion = oldPassed !== newPassed && oldText.includes(oldPhrase) && !newText.includes(newPhrase);
        if (!number && !conclusion) continue;
        if (affected.length >= 80) return { decision, affected, scanned: documents.length, truncated: true };
        affected.push({ documentId: doc.id, title: doc.title, paragraph: block.blockIndex, quote: passage.slice(0, 500), number, conclusion });
      }
    }
  }
  return { decision, affected, scanned: documents.length, truncated: false };
}

function detectedReviews(decision, documents) {
  return indicatorImpact(decision, documents).affected.map(hit => ({ ...hit, id: naturalKey([hit.documentId, normalize(hit.quote)]), basisValue: decision.previous.value, status: 'pending' }));
}

export function trackIndicatorVersion(decision, snapshot, documents) {
  const same = decision.current?.value === snapshot.value;
  const previous = same ? decision.previous : decision.current;
  const latest = { ...decision, current: snapshot, previous };
  const reviews = new Map((decision.reviews || detectedReviews(decision, documents)).map(item => [item.id, item]));
  for (const hit of detectedReviews(latest, documents)) {
    const old = reviews.get(hit.id);
    if (old?.status === 'historical' || (same && old)) continue;
    reviews.set(hit.id, old?.status === 'pending' ? { ...old, number: old.number || hit.number, conclusion: old.conclusion || hit.conclusion } : hit);
  }
  const pending = [...reviews.values()].filter(item => item.status === 'pending');
  if (pending.length > 400) throw new UserError('此指标已有较多未完成复核，请处理部分待办后再更新。', 409);
  return { ...latest, reviews: [...pending, ...[...reviews.values()].filter(item => item.status !== 'pending').slice(-400)] };
}

export function projectReviewItems(decision, documents) {
  const byId = new Map(documents.map(doc => [doc.id, doc]));
  const reviews = decision.reviews || detectedReviews(decision, documents);
  return reviews.filter(review => byId.has(review.documentId)).map(review => ({ ...review, title: byId.get(review.documentId).title, revision: byId.get(review.documentId).revision }));
}

export function reviewImpactReport(decision, documents) {
  const reviews = projectReviewItems(decision, documents);
  return { decision, affected: reviews.filter(review => review.status === 'pending'), resolved: reviews.filter(review => review.status !== 'pending'), scanned: documents.length, truncated: false };
}

export function projectDeliveryReviews(project, document) {
  return (project?.decisions || []).flatMap(decision => projectReviewItems(decision, [document]).filter(item => item.status === 'pending')
    .map(item => ({ ...item, metric: decision.metric, latest: decision.current?.value, owner: decision.owner })));
}

const needsPattern = /【待补[：:]([^【】\r\n]{1,500})】/g;

function placeholderParts(html) {
  if (!html.includes('待补')) return [{ piece: html, markers: [] }];
  const pieces = html.split(/(<!--[^]*?-->|<[^>]*>)/g);
  let skip = 0;
  return pieces.map((piece, index) => {
    if (index % 2) {
      if (/^<(pre|code|script|style)\b/i.test(piece)) skip++;
      if (/^<\/(pre|code|script|style)\b/i.test(piece)) skip = Math.max(0, skip - 1);
      return { piece, markers: [] };
    }
    if (skip) return { piece, markers: [] };
    const markers = [...piece.matchAll(needsPattern)].flatMap(match => {
      const fields = decodeEntities(match[1]).split(/[|｜]/).map(field => field.trim());
      if (fields.length !== 5 || fields.some(field => !field || field.length > 100)) return [];
      return [{ key: naturalKey(fields.map(normalize)), fields, offset: match.index, length: match[0].length }];
    });
    return { piece, markers };
  });
}

export function materialRequests(documents) {
  const requests = new Map();
  let count = 0;
  for (const doc of documents) {
    for (const { piece, markers } of placeholderParts(doc.html)) {
      for (const target of markers) {
        if (count >= 100) return { requests: [...requests.values()], truncated: true };
        let item = requests.get(target.key);
        if (!item) {
          const [metric, subject, period, denominator, source] = target.fields;
          item = { key: target.key, fields: target.fields, question: `请提供${subject}在${period}的${metric}。分母或适用范围为${denominator}，请附${source}及对应位置。`, targets: [] };
          requests.set(target.key, item);
        }
        item.targets.push({ documentId: doc.id, title: doc.title, revision: doc.revision, before: decodeEntities(piece.slice(Math.max(0, target.offset - 100), target.offset)), marker: decodeEntities(piece.slice(target.offset, target.offset + target.length)), after: decodeEntities(piece.slice(target.offset + target.length, target.offset + target.length + 100)) });
        count++;
      }
    }
  }
  return { requests: [...requests.values()], truncated: false };
}

export function fillMaterialRequest(html, key, value) {
  let count = 0;
  const safe = escapeHtml(value);
  const result = placeholderParts(html).map(({ piece, markers }) => {
    for (const { key: candidate, offset, length } of markers.reverse()) {
      if (candidate !== key) continue;
      piece = piece.slice(0, offset) + safe + piece.slice(offset + length);
      count++;
    }
    return piece;
  }).join('');
  return { html: result, count };
}

export function materialValue(value) {
  if (typeof value !== 'string' || /[\r\n]|【待补[：:]/.test(value)) throw new UserError('补件答复应为一行文字。');
  return fixed(value, 500, '补件答复');
}
