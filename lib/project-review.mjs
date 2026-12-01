import { UserError } from './providers.mjs';

export function addReviewRule(project, document, annotationId, kind) {
  const note = document?.annotations?.find(item => item.id === annotationId)?.note;
  if (!note || project.id !== document.projectId) throw new UserError('请选择本项目文档中已保存的批注。', 409);
  if (!['general', 'denominator'].includes(kind)) throw new UserError('未知的项目检查方式。');
  const rules = project.reviewRules || [];
  if (rules.some(rule => rule.text === note && rule.kind === kind)) return rules;
  if (rules.length >= 12) throw new UserError('每个项目最多保存 12 条审稿规则。');
  return [...rules, { id: crypto.randomUUID(), text: note, kind }];
}

// Only treat counts as supporting context when the count pair produces the written rate.
// Other nearby figures stay visible for human review.
export function checkDenominators(blocks) {
  const findings = [];
  const completed = /(\d+)\s*(项|件|个|人|家|次)\s*(?:任务|问题|事项)?\s*(?:中|，|,|、)\s*(?:已|已整改|实际)?完成\s*(\d+)\s*\2/g;
  for (const [i, block] of blocks.entries()) {
    const statements = block.rows ? block.rows.map(row => row.join(' ')) : [block.text];
    for (const statement of statements) {
      for (const rate of statement.matchAll(/完成率\s*(?:为|达|达到|是|[：:])?\s*(\d+(?:\.\d+)?)\s*[%％]/g)) {
        const nearby = [statement.slice(Math.max(0, rate.index - 120), rate.index + rate[0].length + 120)];
        if (!block.rows && block.tag === 'p') {
          for (const other of [blocks[i - 1], blocks[i + 1]]) {
            if (other?.tag === 'p' && !other.text.includes('完成率') && other.text.length <= 120) nearby.push(other.text);
          }
        }
        const precision = Math.min(rate[1].split('.')[1]?.length || 0, 6);
        const counts = nearby.flatMap(text => [...text.matchAll(completed)]).filter(m => Number(m[1]) > 0 && Number(m[3]) <= Number(m[1])
          && Number((100 * Number(m[3]) / Number(m[1])).toFixed(precision)) === Number(rate[1]));
        findings.push({ block: i + 1, quote: rate[0], context: nearby.join(' '), counts: counts.length === 1 ? counts[0][0] : '' });
      }
    }
  }
  return findings;
}
