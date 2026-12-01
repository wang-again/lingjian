import { escapeHtml as e } from './editor.js';
import { impactChange } from './change-impact.js';
import { t, uiHtml } from './i18n.js';

const $ = id => document.getElementById(id);
const fileURL = id => `/api/office/file?id=${encodeURIComponent(id)}`;

export async function openOfficeSelection(file, { api, showModal, toast, onFiles, checkImpact }) {
  const panel = $('office-tool-result');
  const root = document.createElement('section');
  root.className = 'office-selection';
  panel.hidden = false;
  panel.replaceChildren(root);
  const draft = new Map();
  let view, selected, saving = false, loading = false;

  function refreshSelection() {
    root.querySelectorAll('[data-selection-target]').forEach(button => {
      const id = Number(button.dataset.selectionTarget);
      button.setAttribute('aria-pressed', String(selected?.id === id));
      button.classList.toggle('has-draft', draft.has(id));
      const visibleText = button.querySelector('[data-selection-text]');
      if (visibleText) visibleText.textContent = (draft.get(id)?.text ?? view.targets[id].text) || t('（空白）');
    });
    root.querySelector('[data-edit-selected]').disabled = saving || loading || !selected?.operation;
    root.querySelector('[data-preview-impact]').disabled = saving || loading || !selected?.operation;
    root.querySelector('[data-save-selection]').disabled = saving || loading || !draft.size;
    root.querySelector('[data-clear-selection]').hidden = !draft.size;
    root.querySelector('[data-selection-status]').textContent = saving ? t('正在核对原文并另存…') :
      draft.size ? t`已待保存 ${draft.size} 处修改` : (selected?.position || '');
  }

  const changeFor = (item, after, saved = false) => ({
    name: file.name, position: item.position, before: item.text, after, saved
  });
  const inspect = change => checkImpact(change).catch(error => toast(error.message, true));

  function editSelected(previewImpact = false) {
    const item = selected;
    if (saving || loading || !item?.operation) return;
    const previous = draft.get(item.id), spreadsheet = view.format === '.xlsx';
    const type = previous?.valueType || (item.value_type === 'blank' ? 'string' : item.value_type);
    showModal(t('修改选取位置'), uiHtml`<h2>${e(item.position)}</h2><p class="modal-description">修改将在另存修订副本时应用。</p><label class="office-parameters-label">新内容<textarea id="office-selection-value" rows="5" maxlength="6000">${e(previous?.text ?? item.text)}</textarea></label>${spreadsheet ? uiHtml`<label class="modal-label">值类型<select id="office-selection-type"><option value="string">文本</option><option value="number">数字</option><option value="boolean">布尔</option></select></label>` : ''}<p id="office-selection-edit-error" class="inline-error" role="alert" hidden></p><div class="modal-choice"><button type="button" class="secondary" id="office-selection-cancel">取消</button><button type="button" class="primary" id="office-selection-stage">暂存修改</button></div>`);
    const input = $('office-selection-value');
    if (spreadsheet) $('office-selection-type').value = type === 'blank' ? 'string' : type;
    $('office-selection-cancel').onclick = () => $('modal').close();
    $('office-selection-stage').onclick = () => {
      const text = input.value;
      const valueType = spreadsheet ? (text === '' ? 'blank' : $('office-selection-type').value) : undefined;
      if (view.format === '.pdf' && /[\r\n]/.test(text)) {
        const error = $('office-selection-edit-error');
        error.textContent = t('PDF 原位置只支持单行文字。'); error.hidden = false; return;
      }
      if (view.format === '.docx' && /[\r\n\t]/.test(text)) {
        const error = $('office-selection-edit-error');
        error.textContent = t('Word 单元格支持单段普通文字。'); error.hidden = false; return;
      }
      if (text === item.text && (!spreadsheet || valueType === item.value_type)) draft.delete(item.id);
      else {
        if (!draft.has(item.id) && draft.size >= 30) { toast(t('请先另存当前的 30 处修改。'), true); return; }
        draft.set(item.id, { id: item.id, text, valueType });
      }
      $('modal').close();
      refreshSelection();
      if (previewImpact && draft.has(item.id)) inspect(changeFor(item, text));
    };
    input.focus();
    input.select();
  }

  function grid() {
    const rows = new Map();
    for (const item of view.targets) {
      if (!rows.has(item.row)) rows.set(item.row, []);
      rows.get(item.row).push(item);
    }
    return `<div class="office-selection-grid"><table><tbody>${[...rows].map(([row, items]) => `<tr><th scope="row">${row}</th>${items.map(item => `<td><button type="button" data-selection-target="${item.id}" title="${e(item.position)}" aria-pressed="false">${item.cell ? `<small>${e(item.cell)}</small>` : ''}<span data-selection-text>${e(item.text) || e(t('（空白）'))}</span></button></td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
  }

  function render() {
    const pdf = view.format === '.pdf', spreadsheet = view.format === '.xlsx';
    const paging = spreadsheet
      ? uiHtml`<form class="office-selection-controls" data-selection-range><label>工作表<select name="sheet">${view.sheets.map(sheet => `<option${sheet === view.sheet ? ' selected' : ''}>${e(sheet)}</option>`).join('')}</select></label><label>单元格范围<input name="range" value="${e(view.range)}" maxlength="21" required></label><button type="submit" class="secondary">查看范围</button></form>`
      : view.total ? uiHtml`<div class="office-selection-controls"><button type="button" class="secondary" data-selection-page="${view.page - 1}" ${view.page === 1 ? 'disabled' : ''}>上一组</button><span>${pdf ? t`第 ${view.page} 页，共 ${view.total} 页` : t`表格 ${view.table} · 第 ${view.page} / ${view.total} 组`}</span><button type="button" class="secondary" data-selection-page="${view.page + 1}" ${view.page >= view.total ? 'disabled' : ''}>下一组</button></div>` : '';
    const preview = pdf
      ? uiHtml`<div class="office-selection-pdf"><img src="data:image/png;base64,${e(view.png)}" alt="PDF 选择预览">${view.targets.map(item => `<button type="button" data-selection-target="${item.id}" aria-pressed="false" title="${e(item.text)}" aria-label="${e(item.text)}"></button>`).join('')}</div>`
      : view.targets.length ? grid() : uiHtml`<p>未找到表格单元格。</p>`;
    const hint = pdf
      ? t('点击或右键选择原页面的文字位置。PDF 保留原表格结构。')
      : t('点击选中单元格，右键可修改或复制原文。复杂或受保护的单元格只读。');
    root.innerHTML = uiHtml`<div class="office-result-title"><strong>选取修改 · ${e(file.name)}</strong><button type="button" class="text-button" data-close-selection>收起</button></div><p>${e(hint)}</p>${pdf && !view.targets.length ? uiHtml`<p>此页没有可选文字，扫描内容无法直接改字。</p>` : ''}${view.limited ? uiHtml`<p>此页仅展示部分可选文字位置。</p>` : ''}${paging}${preview}<div class="office-selection-controls"><button type="button" class="secondary" data-edit-selected>编辑所选</button><button type="button" class="secondary" data-preview-impact>检查修改影响</button><button type="button" class="primary" data-save-selection>另存修订副本</button><button type="button" class="text-button" data-clear-selection hidden>清除暂存</button></div><p data-selection-status role="status" aria-live="polite"></p><div class="editor-context-menu" popover data-selection-menu aria-label="选取位置操作"><button type="button" data-menu-edit>修改此处</button><button type="button" data-menu-impact>检查修改影响</button><button type="button" data-menu-copy>复制原文</button></div>`;
    if (pdf) root.querySelectorAll('[data-selection-target]').forEach(button => {
      const [left, top, width, height] = view.targets[Number(button.dataset.selectionTarget)].box;
      Object.assign(button.style, { left: `${left * 100}%`, top: `${top * 100}%`, width: `${width * 100}%`, height: `${height * 100}%` });
    });
    const menu = root.querySelector('[data-selection-menu]');
    const select = button => { selected = view.targets[Number(button.dataset.selectionTarget)]; refreshSelection(); };
    const guardNavigation = () => {
      if (saving || loading) return false;
      if (!draft.size) return true;
      toast(t('请先另存或清除当前暂存的修改。')); return false;
    };
    root.onclick = event => {
      const position = event.target.closest('[data-selection-target]');
      const page = event.target.closest('[data-selection-page]');
      if (position) select(position);
      if (page && guardNavigation()) load({ page: Number(page.dataset.selectionPage) });
      if (event.target.closest('[data-close-selection]') && guardNavigation()) panel.hidden = true;
      if (event.target.closest('[data-clear-selection]') && !saving) { draft.clear(); refreshSelection(); }
      if (event.target.closest('[data-edit-selected]')) editSelected();
      if (event.target.closest('[data-save-selection]')) save();
      if (event.target.closest('[data-menu-edit]')) { menu.hidePopover(); editSelected(); }
      if (event.target.closest('[data-preview-impact],[data-menu-impact]') && selected?.operation) {
        menu.hidePopover();
        const staged = draft.get(selected.id);
        if (staged) inspect(changeFor(selected, staged.text));
        else editSelected(true);
      }
      if (event.target.closest('[data-menu-copy]')) {
        menu.hidePopover();
        navigator.clipboard.writeText(selected.text).then(() => toast(t('已复制原文'))).catch(error => toast(error.message, true));
      }
    };
    root.oncontextmenu = event => {
      const position = event.target.closest('[data-selection-target]');
      if (!position || saving || loading) return;
      event.preventDefault();
      select(position);
      menu.querySelector('[data-menu-edit]').disabled = !selected.operation;
      menu.querySelector('[data-menu-impact]').disabled = !selected.operation;
      menu.querySelector('[data-menu-copy]').disabled = !selected.text;
      menu.hidePopover();
      menu.showPopover();
      const point = position.getBoundingClientRect();
      menu.style.left = `${Math.max(0, Math.min(event.clientX || point.left, window.innerWidth - menu.offsetWidth))}px`;
      menu.style.top = `${Math.max(0, Math.min(event.clientY || point.bottom, window.innerHeight - menu.offsetHeight))}px`;
      (menu.querySelector('button:not(:disabled)') || menu.querySelector('button')).focus({ preventScroll: true });
    };
    const range = root.querySelector('[data-selection-range]');
    if (range) range.onsubmit = event => {
      event.preventDefault();
      if (!guardNavigation()) return;
      const values = new FormData(range);
      load({ sheet: values.get('sheet'), range: values.get('range').toUpperCase().trim() });
    };
    refreshSelection();
  }

  async function load(options = {}) {
    if (saving || loading) return;
    loading = true;
    try {
      const next = await api('/api/office/selection', { method: 'POST', body: { id: file.id, ...options } });
      if (!root.isConnected) return;
      view = next;
      selected = null;
      loading = false;
      render();
    } catch (error) {
      if (!view && root.isConnected) root.textContent = error.message;
      toast(error.message, true);
    } finally { loading = false; }
  }

  async function save() {
    if (saving || loading || !draft.size) return;
    saving = true;
    refreshSelection();
    try {
      const result = await api('/api/office/selection/save', { method: 'POST', body: { viewId: view.viewId, changes: [...draft.values()] } });
      const changes = [...draft.values()].map(entry => changeFor(view.targets[entry.id], entry.text, true));
      draft.clear();
      onFiles(result.files);
      if (root.isConnected) {
        root.onclick = null;
        root.oncontextmenu = null;
        root.innerHTML = uiHtml`<h3>已另存修订副本</h3><p>已核验 ${result.edit.changed_count} 处修改。</p><p>${e(result.checkError || '')}${e(result.check?.summary || '')}</p><div class="office-file-actions"><a href="${fileURL(result.edit.output)}" download>下载修订版</a></div>`;
      }
      if (root.isConnected) {
        for (const change of changes) {
          if (!impactChange(change.before, change.after) && !impactChange(change.before, change.after, '亿元')) continue;
          const button = document.createElement('button');
          button.className = 'secondary';
          button.textContent = t`检查修改影响 · ${change.position}`;
          button.onclick = () => inspect(change);
          root.append(button);
        }
      }
      toast(t('修订副本已保存'));
    } catch (error) {
      toast(error.message, true);
    } finally {
      saving = false;
      if (root.isConnected && root.querySelector('[data-save-selection]')) refreshSelection();
    }
  }

  root.textContent = t('正在读取可选位置…');
  await load();
  if (root.isConnected) panel.scrollIntoView({ block: 'nearest' });
}
