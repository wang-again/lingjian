import { escapeHtml as e } from './editor.js';
import { t, uiHtml } from './i18n.js';
import { findAnnotationOffset } from './annotation-anchor.js';
export { findAnnotationOffset } from './annotation-anchor.js';

function selectedAnchor(editor) {
  const selection = window.getSelection();
  if (!selection?.rangeCount || selection.isCollapsed) return null;
  const range = selection.getRangeAt(0);
  if (!editor.contains(range.startContainer) || !editor.contains(range.endContainer)) return null;
  const quote = range.toString();
  if (!quote.trim()) return null;
  if (quote.length > 800) throw new Error(t('一次最多为 800 字添加批注。'));
  const before = document.createRange();
  before.selectNodeContents(editor);
  before.setEnd(range.startContainer, range.startOffset);
  const offset = before.toString().length;
  const source = editor.textContent;
  return { quote, prefix: source.slice(Math.max(0, offset - 32), offset), suffix: source.slice(offset + quote.length, offset + quote.length + 32) };
}

export function rangeAt(editor, offset, length) {
  const nodes = document.createTreeWalker(editor, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  let startSet = false;
  let cursor = 0;
  for (let node = nodes.nextNode(); node; node = nodes.nextNode()) {
    const end = cursor + node.length;
    if (!startSet && offset < end) {
      range.setStart(node, offset - cursor);
      startSet = true;
    }
    if (startSet && offset + length <= end) {
      range.setEnd(node, offset + length - cursor);
      return range;
    }
    cursor = end;
  }
  return null;
}

export function initAnnotations({ state, api, flushSave, toast, showModal, revealEditor, narrow }) {
  const $ = id => document.getElementById(id);
  const editor = $('editor');
  const panel = $('annotation-panel');
  const list = $('annotation-list');
  let saving = false;

  function render() {
    const items = state.doc?.annotations || [];
    $('project-review-rules').hidden = !state.doc?.projectId;
    $('copy-review-replies').hidden = !items.some(item => item.reply);
    list.innerHTML = items.length
      ? items.map(item => uiHtml`<article class="claim-row"><div class="claim-head"><span class="status-pill">${e(item.reply?.needsReview ? t('答复待复核') : item.resolved ? t('已解决') : t('待处理'))}</span></div>
        <blockquote class="claim-quote">${e(item.anchor.quote)}</blockquote>
        <p class="annotation-note">${e(item.note)}</p>
        ${item.reply ? uiHtml`<div class="claim-source"><span>答复对应的改稿</span></div><blockquote class="claim-quote">${e(item.reply.anchor.quote)}</blockquote><p>${e(item.reply.explanation)}</p>${item.reply.basis ? uiHtml`<p>${e(item.reply.basis)}</p>` : ''}` : ''}
        <div class="annotation-actions">
          <button class="text-button" data-annotation="locate" data-id="${e(item.id)}">定位正文</button>
          <button class="text-button" data-annotation="reply" data-id="${e(item.id)}">记录审稿答复</button>
          ${state.doc?.projectId ? uiHtml`<button class="text-button" data-annotation="rule" data-id="${e(item.id)}">保存为项目检查项</button>` : ''}
          <button class="text-button" data-annotation="reanchor" data-id="${e(item.id)}">改用当前选区</button>
          ${item.reply?.needsReview ? '' : uiHtml`<button class="secondary compact" data-annotation="status" data-id="${e(item.id)}">${e(item.resolved ? t('重新打开') : t('标记已解决'))}</button>`}
        </div>
      </article>`).join('')
      : uiHtml('<p class="quality-empty">选中正文里的文字，然后点击「添加批注」。</p>');
  }

  function replyDialog(current, item) {
    const anchor = selectedAnchor(editor);
    if (!anchor) throw new Error(t('请先选中修改后的正文，再记录审稿答复。'));
    showModal('', uiHtml`<h2>记录审稿答复</h2><p>${e(item.note)}</p><blockquote class="claim-quote">${e(anchor.quote)}</blockquote>
      <label class="modal-label">处理说明<textarea id="reply-explanation" rows="3" maxlength="1000">${e(item.reply?.explanation || '')}</textarea></label>
      <label class="modal-label">引用依据（可选）<input id="reply-basis" maxlength="500" value="${e(item.reply?.basis || '')}" placeholder="文件及页码、单元格或批复编号"></label>
      <div class="modal-choice"><button class="primary" id="reply-save">保存答复</button></div>`);
    $('reply-explanation').focus();
    $('reply-save').onclick = async event => {
      const button = event.currentTarget;
      button.disabled = true;
      try {
        if (await save(current, `/${item.id}`, 'PATCH', { reply: { anchor, explanation: $('reply-explanation').value, basis: $('reply-basis').value } })) $('modal').close();
      } catch (error) { toast(error.message, true); }
      finally { button.disabled = false; }
    };
  }

  function close() {
    panel.hidden = true;
    $('annotations-button').setAttribute('aria-expanded', 'false');
  }

  function open() {
    if (!state.doc) return;
    revealEditor();
    panel.hidden = false;
    $('annotations-button').setAttribute('aria-expanded', 'true');
    render();
  }

  async function save(current, route, method, body) {
    if (saving || state.busy) return false;
    saving = true;
    try {
      await flushSave();
      if (state.doc !== current) throw new Error(t('文档已切换，请重新选取原文。'));
      const result = await api(`/api/documents/${current.id}/annotations${route}`, {
        method, body: { ...body, revision: current.revision }
      });
      current.annotations = result.annotations;
      current.delivery = null;
      if (state.doc === current) render();
      return true;
    } finally {
      saving = false;
    }
  }

  function add() {
    if (!state.doc || state.busy) return;
    const current = state.doc;
    const anchor = selectedAnchor(editor);
    if (!anchor) throw new Error(t('请先选中要批注的正文。'));
    const id = crypto.randomUUID();
    showModal('', uiHtml`<h2>添加批注</h2><blockquote class="claim-quote">${e(anchor.quote)}</blockquote>
      <label class="modal-label">批注内容<textarea id="annotation-note" rows="4" maxlength="1000" required></textarea></label>
      <div class="modal-choice"><button id="annotation-save" class="primary">保存批注</button></div>`);
    $('annotation-note').focus();
    $('annotation-save').onclick = async event => {
      const button = event.currentTarget;
      const note = $('annotation-note').value.trim();
      if (!note) { toast(t('请填写批注内容。'), true); $('annotation-note').focus(); return; }
      button.disabled = true;
      try {
        if (await save(current, '', 'POST', { id, anchor, note })) {
          $('modal').close();
          if (state.doc === current) open();
        }
      } catch (error) { toast(error.message, true); }
      finally { button.disabled = false; }
    };
  }

  function ruleDialog(current, item) {
    const projectId = current.projectId;
    showModal('', uiHtml`<h2>保存为项目检查项</h2><blockquote class="claim-quote">${e(item.note)}</blockquote>
      <p>同项目文档进行全文审阅时都会使用这条意见。</p>
      <label class="office-check"><input type="checkbox" id="rule-denominator">交付体检时也核对完成率分母</label>
      <div class="modal-choice"><button class="primary" id="rule-save">保存检查项</button></div>`);
    $('rule-denominator').checked = /完成率/.test(item.note) && /分母|基数|总数/.test(item.note);
    $('rule-save').onclick = async event => {
      const button = event.currentTarget;
      button.disabled = true;
      try {
        await api(`/api/projects/${encodeURIComponent(projectId)}/review-rules`, { method: 'POST',
          body: { documentId: current.id, annotationId: item.id, kind: $('rule-denominator').checked ? 'denominator' : 'general' } });
        $('modal').close(); toast(t('项目检查项已保存'));
      } catch (error) { toast(error.message, true); }
      finally { button.disabled = false; }
    };
  }

  $('project-review-rules').onclick = async () => {
    const current = state.doc, projectId = current?.projectId;
    if (!projectId) return;
    const path = `/api/projects/${encodeURIComponent(projectId)}/review-rules`;
    function show(rules) {
      showModal('', uiHtml`<h2>项目审稿规则</h2>${rules.map(rule => uiHtml`<article class="issue-row"><p>${e(rule.text)}</p><small>${e(rule.kind === 'denominator' ? t('全文审阅及完成率体检') : t('全文审阅'))}</small> <button class="text-button" data-remove-rule="${e(rule.id)}">移除</button></article>`).join('') || uiHtml('<p>在文档批注上选择「保存为项目检查项」。</p>')}`);
      $('modal-body').querySelectorAll('[data-remove-rule]').forEach(button => {
        button.onclick = async () => {
          button.disabled = true;
          try {
            const result = await api(path + '/' + encodeURIComponent(button.dataset.removeRule), { method: 'DELETE' });
            if (button.isConnected && $('modal').open) show(result.rules);
          } catch (error) { toast(error.message, true); button.disabled = false; }
        };
      });
    }
    try {
      const result = await api(path);
      if (state.doc === current && current.projectId === projectId) show(result.rules);
    } catch (error) { toast(error.message, true); }
  };
  list.addEventListener('contextmenu', event => {
    const button = event.target.closest('.claim-row')?.querySelector('[data-annotation="rule"]');
    if (button) { event.preventDefault(); button.click(); }
  });

  $('annotations-button').onclick = () => { if (panel.hidden) open(); else close(); };
  $('annotations-button').onmousedown = event => event.preventDefault();
  $('annotation-close').onclick = () => { close(); $('annotations-button').focus(); };
  $('add-annotation').onmousedown = event => event.preventDefault();
  $('add-annotation').onclick = () => { try { add(); } catch (error) { toast(error.message, true); } };
  $('copy-review-replies').onclick = async () => {
    try {
      const replies = (state.doc?.annotations || []).filter(item => item.reply).map(({ note, reply, resolved }, index) =>
        [`${index + 1}. ${note}`, `${t('修改前')}：${reply.originalQuote}`, `${t('修改后')}：${reply.anchor.quote}`,
          `${t('处理说明')}：${reply.explanation}`, reply.basis ? `${t('引用依据')}：${reply.basis}` : '',
          t(reply.needsReview ? '答复待复核' : resolved ? '已解决' : '待处理')].filter(Boolean).join('\n'));
      await navigator.clipboard.writeText(replies.join('\n\n'));
      toast(t('审稿答复已复制'));
    } catch (error) { toast(error.message, true); }
  };
  list.addEventListener('mousedown', event => {
    if (event.target.closest('[data-annotation="reanchor"], [data-annotation="reply"]')) event.preventDefault();
  });
  list.addEventListener('click', async event => {
    const button = event.target.closest('[data-annotation]');
    const current = state.doc;
    const item = current?.annotations?.find(entry => entry.id === button?.dataset.id);
    if (!item) return;
    const action = button.dataset.annotation;
    try {
      if (action === 'rule') { ruleDialog(current, item); return; }
      if (action === 'reply') { replyDialog(current, item); return; }
      if (action === 'locate') {
        const anchor = item.reply && !item.reply.needsReview ? item.reply.anchor : item.anchor;
        const offset = findAnnotationOffset(editor.textContent, anchor);
        const range = offset < 0 ? null : rangeAt(editor, offset, anchor.quote.length);
        if (!range) throw new Error(t('原文已变化或有多处匹配。请选中正确文字后点击「改用当前选区」。'));
        if (narrow()) close();
        editor.focus({ preventScroll: true });
        const selection = window.getSelection();
        selection.removeAllRanges();
        selection.addRange(range);
        const parent = range.startContainer.parentElement;
        parent?.scrollIntoView({ block: 'center' });
        return;
      }
      const anchor = action === 'reanchor' ? selectedAnchor(editor) : null;
      if (action === 'reanchor' && !anchor) throw new Error(t('请先选中新的批注位置。'));
      button.disabled = true;
      await save(current, `/${item.id}`, 'PATCH', anchor ? { anchor } : { resolved: !item.resolved });
    } catch (error) { toast(error.message, true); }
    finally { button.disabled = false; }
  });

  return { close, refresh: () => { if (!panel.hidden) render(); } };
}
