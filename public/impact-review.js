import { escapeHtml as e } from './editor.js';
import { t, uiHtml } from './i18n.js';
import { impactChange, impactMatches } from './change-impact.js';

function readBlocks(html) {
  const template = document.createElement('template');
  template.innerHTML = html;
  const walker = document.createTreeWalker(template.content, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
  const blocks = [];
  let current;
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (node.nodeType !== Node.TEXT_NODE) {
      if (/^(BR|IMG|HR)$/.test(node.tagName)) current = null;
      continue;
    }
    if (node.parentElement?.closest('script,style')) continue;
    const parent = node.parentElement?.closest('p,div,li,td,th,blockquote,h1,h2,h3,h4,h5,h6,pre') || template.content;
    if (!current || current.parent !== parent) {
      current = { parent, nodes: [], text: '' };
      blocks.push(current);
    }
    current.nodes.push({ node, start: current.text.length });
    current.text += node.data;
  }
  return { template, blocks };
}

export function revisedImpactHtml(html, selected) {
  const { template, blocks } = readBlocks(html);
  // Work backwards to keep offsets in earlier text nodes stable.
  for (const hit of [...selected].sort((a, b) => b.block - a.block || b.offset - a.offset)) {
    const block = blocks[hit.block], end = hit.offset + hit.raw.length;
    if (!block || block.text.slice(hit.offset, end) !== hit.raw) throw Error(t('原句已变化，请重新检查。'));
    const first = block.nodes.findLast(n => n.start <= hit.offset && n.node.length);
    const last = block.nodes.findLast(n => n.start < end && n.node.length);
    const range = document.createRange();
    range.setStart(first.node, hit.offset - first.start);
    range.setEnd(last.node, end - last.start);
    range.deleteContents();
    range.insertNode(document.createTextNode(hit.replacement));
  }
  return template.innerHTML;
}

export async function reviewImpact(source, { state, showModal, flushSave, saveRevision, toast }) {
  await flushSave();
  const boundProject = state.doc?.projectId;
  const currentId = state.doc?.id;
  const needsUnit = [source.before, source.after].some(v => /^\s*\d[\d.,，]*\s*$/.test(v));
  showModal('', uiHtml`<h2>检查修改影响</h2><p>${e(source.name)} · ${e(source.position)}</p>
    <blockquote class="claim-quote">${e(source.before)} → ${e(source.after)}</blockquote>
    <label class="modal-label">检查范围<select id="impact-scope">${boundProject ? uiHtml('<option value="project">当前项目的编辑器文档</option>') : ''}${currentId ? uiHtml('<option value="current">当前编辑器文档</option>') : ''}<option value="all">工作区全部编辑器文档</option></select></label>
    ${needsUnit ? uiHtml('<label class="modal-label">纯数字的金额单位<select id="impact-unit"><option value="">请选择单位</option><option value="元">元</option><option value="万元">万元</option><option value="亿元">亿元</option></select></label>') : ''}
    <p>${e(source.saved ? t('勾选确实受影响的表述，再按文档保存。历史表述默认保留。') : t('这是暂存修改的预览。另存源文件修订副本后，可逐条勾选并更新正文。'))}</p><div id="impact-hits" aria-live="polite"></div>`);
  const scope = document.getElementById('impact-scope'), unit = document.getElementById('impact-unit');
  const panel = document.getElementById('impact-hits');
  let groups;
  function scan() {
    groups = [];
    const change = impactChange(source.before, source.after, unit?.value);
    if (!change) { panel.textContent = t('请提供一处可识别的日期或人民币金额变化。纯数字须指定金额单位。'); return; }
    const docs = state.documents.filter(doc => scope.value === 'all' || (scope.value === 'current' ? doc.id === currentId : doc.projectId === boundProject));
    let count = 0, limited = false;
    for (const doc of docs) {
      const hits = [];
      for (const [block, { text }] of readBlocks(doc.html).blocks.entries()) {
        for (const item of impactMatches(text, change)) {
          if (count === 100) { limited = true; break; }
          hits.push({ ...item, block }); count++;
        }
        if (limited) break;
      }
      if (hits.length) groups.push({ doc, revision: doc.revision, html: doc.html, hits });
      if (limited) break;
    }
    panel.innerHTML = uiHtml`<p>${e(t`范围内 ${docs.length} 篇文档，找到 ${count} 处候选。`)}${limited ? e(t('仅列出前 100 处，可缩小范围。')) : ''}</p>` + groups.map(({ doc, hits }, i) =>
      uiHtml`<section class="issue-row" data-impact-group="${i}"><h3>${e(doc.title)}</h3>${hits.map((hit, j) =>
        uiHtml`<label class="impact-hit"><input type="checkbox" value="${j}" ${source.saved ? '' : 'disabled'}><span><small>${e(t(hit.reason))} · ${e(t`第 ${hit.block + 1} 处文本块`)} ${hit.history ? e(t('· 历史表述，建议保留')) : ''}</small><br>${e(hit.before)}<del>${e(hit.raw)}</del> <ins>${e(hit.replacement)}</ins>${e(hit.after)}</span></label>`).join('')}${source.saved ? uiHtml('<button type="button" class="secondary" data-impact-apply disabled>保存本篇勾选项</button>') : ''}</section>`).join('');
  }
  scope.onchange = scan;
  if (unit) unit.onchange = scan;
  panel.onchange = event => {
    const group = event.target.closest('[data-impact-group]');
    if (group) group.querySelector('button').disabled = !group.querySelector('input:checked');
  };
  panel.onclick = async event => {
    const button = event.target.closest('[data-impact-apply]');
    if (!button) return;
    const group = button.closest('[data-impact-group]');
    const { doc, revision, html, hits } = groups[Number(group.dataset.impactGroup)];
    const selected = [...group.querySelectorAll('input:checked')].map(box => hits[Number(box.value)]);
    const controls = [...panel.querySelectorAll('input,button'), scope, ...(unit ? [unit] : [])];
    const previous = controls.map(control => control.disabled);
    controls.forEach(control => { control.disabled = true; });
    try {
      if (doc.revision !== revision || doc._dirty || doc.html !== html) throw Error(t('原句已变化，请重新检查。'));
      await saveRevision(doc, revisedImpactHtml(html, selected), revision);
      group.replaceChildren(document.createTextNode(t`${doc.title} · 已保存 ${selected.length} 处修改`));
    } catch (error) { toast(error.message, true); }
    finally { controls.forEach((control, i) => { control.disabled = previous[i]; }); }
  };
  scan();
}
