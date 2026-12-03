import { escapeHtml as e } from './editor.js';
import { t, uiHtml } from './i18n.js';

const $ = id => document.getElementById(id);
const date = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
};
export const decisionsDue = project => (project?.decisions || []).filter(item => item.reviewOn <= date()).length;
const route = project => `/api/projects/${encodeURIComponent(project.id)}`;
const action = (name, label, id = '') => uiHtml`<button type="button" class="secondary compact" data-followup="${name}" data-decision="${e(id)}">${e(t(label))}</button>`;

export function followupHtml(project) {
  return uiHtml`<section class="project-followup"><h3>项目口径与补件</h3><div class="quality-toolbar">${action('edit', '记录项目口径')}${action('materials', '查看补件单')}${action('marker', '复制补件占位符')}</div>
    ${(project.decisions || []).map(item => uiHtml`<article class="issue-row"><div class="claim-head"><strong>${e(item.metric)} · ${e(item.subject)} · ${e(item.period)}</strong>${item.reviewOn <= date() ? uiHtml('<span class="status-pill" data-tone="warn">口径到期，待复核</span>') : ''}</div>
      <p>${e(item.definition)} · ${e(item.reason)}</p><p>${e(t`批准依据 ${item.basis} · 复核 ${item.owner} · ${item.reviewOn}`)}</p>
      ${item.alternative ? uiHtml`<p>${e(t`备选口径 ${item.alternative}`)}</p>` : ''}
      ${item.tracking ? uiHtml`<p>${e(item.tracking.sheet)}!${e(item.tracking.valueCell)} · ${e(t`达标线 ${item.tracking.threshold}%`)}${item.current ? ` · ${e(t`最近值 ${item.current.value}%`)}` : ''}</p>` : ''}
      <div class="quality-toolbar">${action('edit', '编辑口径', item.id)}${item.tracking ? action('upload', item.current ? '上传新版表格' : '登记基准表格', item.id) : ''}${item.previous ? action('impact', '查看变更影响', item.id) : ''}</div>
    </article>`).join('') || uiHtml('<p class="quality-note">记录分母、批准依据和复核日期后，同项目文档可随时查看。</p>')}
  </section>`;
}

const decisionFields = [
  ['metric', '指标', 80], ['subject', '主体', 100], ['period', '适用期间', 80], ['definition', '口径或分母', 400],
  ['reason', '选用理由', 500], ['basis', '批准依据', 500], ['alternative', '备选口径（可选）', 400], ['owner', '复核人或角色', 100]
];

function field([name, label, limit], value) {
  return uiHtml`<label class="modal-label">${e(t(label))}<input name="${name}" maxlength="${limit}" value="${e(value || '')}" ${label.includes('可选') ? '' : 'required'}></label>`;
}

function enableWorkbookPicker(app, form) {
  const file = $('followup-workbook'), output = $('followup-cells'), button = $('followup-view-cells');
  let uploaded;
  file.onchange = () => { uploaded = null; output.replaceChildren(); };
  async function load(sheet) {
    if (!file.files[0]) throw new Error(t('请先选择 XLSX 文件。'));
    uploaded ||= await app.uploadFile(file.files[0]);
    const view = await app.api('/api/office/selection', { method: 'POST', body: { id: uploaded.id, sheet, range: $('followup-window').value.trim().toUpperCase() || 'A1:H16' } });
    const rows = new Map();
    view.targets.forEach(cell => { if (!rows.has(cell.row)) rows.set(cell.row, []); rows.get(cell.row).push(cell); });
    form.elements.sheet.value = view.sheet;
    output.innerHTML = uiHtml`<label class="modal-label">工作表<select id="followup-workbook-sheet">${view.sheets.map(name => `<option ${name === view.sheet ? 'selected' : ''}>${e(name)}</option>`).join('')}</select></label>
      <label class="modal-label">点选用途<select id="followup-pick-cell"><option value="start">口径起点</option><option value="end">口径终点</option><option value="value">数值单元格</option></select></label>
      <div class="followup-workbook"><table>${[...rows.values()].map(cells => `<tr>${cells.map(cell => `<td><button type="button" data-workbook-cell="${e(cell.cell)}"><small>${e(cell.cell)}</small><span>${e(cell.text || '—')}</span></button></td>`).join('')}</tr>`).join('')}</table></div>`;
    $('followup-workbook-sheet').onchange = event => load(event.target.value).catch(error => app.toast(error.message, true));
    output.querySelector('.followup-workbook').onclick = event => {
      const cell = event.target.closest('[data-workbook-cell]')?.dataset.workbookCell;
      if (!cell) return;
      const purpose = $('followup-pick-cell');
      if (purpose.value === 'value') form.elements.valueCell.value = cell;
      else if (purpose.value === 'start') { form.elements.scopeCell.value = cell; purpose.value = 'end'; }
      else {
        const start = form.elements.scopeCell.value.split(':')[0];
        form.elements.scopeCell.value = start && start !== cell ? `${start}:${cell}` : cell;
        purpose.value = 'value';
      }
    };
  }
  button.onclick = async () => {
    button.disabled = true;
    try { await load(form.elements.sheet.value.trim() || undefined); }
    catch (error) { app.toast(error.message, true); }
    finally { button.disabled = false; }
  };
  return () => uploaded;
}

function editDecision(app, project, item, changed) {
  const tracking = item?.tracking;
  const input = ([name, label, limit]) => field([name, label, limit], tracking?.[name]);
  app.showModal('', uiHtml`<h2>项目口径</h2><form id="followup-decision-form"><div class="brief-form">${decisionFields.map(entry => field(entry, item?.[entry[0]])).join('')}
    <label class="modal-label">复核日期<input type="date" name="reviewOn" required value="${e(item?.reviewOn || '')}"></label></div>
    <label class="office-check"><input id="followup-track" type="checkbox" ${tracking ? 'checked' : ''}>跟踪 Excel 指标变更</label>
    <fieldset class="followup-fields" id="followup-tracking" ${tracking ? '' : 'hidden disabled'}><div class="brief-form">
      ${[['sheet','工作表名称',31],['scopeCell','口径区域',24],['valueCell','数值单元格',10],['passedText','达标时正文用语',100],['failedText','未达标时正文用语',100]].map(input).join('')}
      <label class="modal-label">达标线（%）<input type="number" name="threshold" min="0" max="100" step="any" required value="${tracking?.threshold ?? ''}"></label></div>
      <details><summary>从 Excel 点选单元格</summary><label class="modal-label">选择 XLSX 文件<input id="followup-workbook" type="file" accept=".xlsx"></label><label class="modal-label">预览区域<input id="followup-window" value="A1:H16" maxlength="24"></label>
      <button type="button" class="secondary compact" id="followup-view-cells">读取表格</button><div id="followup-cells"></div><label class="office-check"><input type="checkbox" id="followup-register-preview">保存口径后登记预览的表格</label></details>
      <p class="quality-note">在同一行选取包含主体、期间、指标及分母的口径区域，最多八格。数值可用 Excel 百分比或带 % 的文本。</p>
    </fieldset><div class="modal-choice"><button type="submit" class="primary">保存口径</button></div></form>`);
  $('followup-track').onchange = event => { $('followup-tracking').hidden = $('followup-tracking').disabled = !event.target.checked; };
  const previewFile = enableWorkbookPicker(app, $('followup-decision-form'));
  $('followup-decision-form').onsubmit = async event => {
    event.preventDefault();
    const form = event.currentTarget, button = form.querySelector('[type=submit]');
    const values = Object.fromEntries(new FormData(form));
    const body = Object.fromEntries(decisionFields.map(([name]) => [name, values[name]]));
    body.reviewOn = values.reviewOn;
    if (values.sheet) body.tracking = Object.fromEntries(['sheet', 'scopeCell', 'valueCell', 'threshold', 'passedText', 'failedText'].map(name => [name, name === 'threshold' ? Number(values[name]) : values[name]]));
    const register = body.tracking && $('followup-register-preview').checked && previewFile();
    button.disabled = true;
    try {
      const result = await app.api(`${route(project)}/decisions${item ? `/${encodeURIComponent(item.id)}` : ''}`, { method: item ? 'PATCH' : 'POST', body });
      changed(result.project);
      if (form.isConnected) $('modal').close();
      if (register) {
        const id = item?.id || result.project.decisions.at(-1).id;
        const version = await app.api(`${route(project)}/decisions/${id}/versions`, { method: 'POST', body: { fileId: register.id } });
        changed(version.project);
        showImpact(app, project, version.impact, changed);
      }
    } catch (error) { app.toast(error.message, true); }
    finally { button.disabled = false; }
  };
}

function showImpact(app, project, impact, changed) {
  const { decision, affected, resolved, scanned } = impact;
  const version = (label, snapshot) => snapshot ? uiHtml`<blockquote class="claim-quote"><a href="/api/office/file?id=${encodeURIComponent(snapshot.file.id)}">${e(t(label))} · ${e(snapshot.file.name)}</a><div>${e(decision.tracking.sheet)}!${e(snapshot.address || decision.tracking.valueCell)} · ${e(snapshot.raw)} · ${snapshot.value}%</div><small>${e(snapshot.scopeAddress || decision.tracking.scopeCell)} · ${e(snapshot.scope)}</small></blockquote>` : '';
  app.showModal('', uiHtml`<h2>资料变更影响</h2><p>${e(decision.subject)} · ${e(decision.period)} · ${e(decision.metric)}</p>
    ${version('原版本', decision.previous)}${version('当前版本', decision.current)}
    <p>${e(t`达标线 ${decision.tracking.threshold}%`)} · ${e(decision.basis)} · ${e(t`请 ${decision.owner} 复核`)}</p>
    <p class="quality-note">${e(decision.previous ? t`${scanned} 篇项目文档 · ${affected.length} 处待复核` : t('基准表格已登记。上传新版表格后可查看影响。'))}</p>
    ${affected.map((hit, index) => uiHtml`<article class="issue-row"><strong>${e(hit.title)}</strong><p>${e([hit.number && t('原数字待核对'), hit.conclusion && t('跨过达标线，结论待重审'), t`原稿依据 ${hit.basisValue}%`].filter(Boolean).join(' · '))}</p><blockquote class="claim-quote">${e(hit.quote)}</blockquote><button type="button" class="text-button" data-impact-passage="${index}">定位正文</button>
      <details><summary>记录复核处理</summary><form data-impact-review="${index}"><label class="modal-label">处理结果<select name="status"><option value="updated">已修改</option><option value="historical">保留历史表述</option></select></label><label class="modal-label">处理说明<input name="reason" maxlength="500" placeholder="保留历史表述时必填"></label><button class="secondary compact" type="submit">保存处理结果</button></form></details></article>`).join('')}
    ${resolved.length ? uiHtml`<details><summary>已处理 ${resolved.length} 处</summary>${resolved.map(item => uiHtml`<article class="issue-row"><strong>${e(item.title)} · ${e(t(item.status === 'historical' ? '保留历史表述' : '已修改'))}</strong><p>${e(item.quote)}</p>${item.reason ? `<p>${e(item.reason)}</p>` : ''}</article>`).join('')}</details>` : ''}`);
  $('modal-body').querySelectorAll('[data-impact-passage]').forEach(button => {
    button.onclick = async () => {
      $('modal').close();
      try { await app.openPassage(affected[Number(button.dataset.impactPassage)]); }
      catch (error) { app.toast(error.message, true); }
    };
  });
  $('modal-body').querySelectorAll('[data-impact-review]').forEach(form => {
    form.onsubmit = async event => {
      event.preventDefault();
      const button = form.querySelector('button'), item = affected[Number(form.dataset.impactReview)];
      button.disabled = true;
      try {
        await app.flushSave();
        const result = await app.api(`${route(project)}/decisions/${decision.id}/review`, { method: 'PATCH', body: { reviewId: item.id, at: decision.current.at, revision: item.revision, ...Object.fromEntries(new FormData(form)) } });
        changed(result.project);
        if (form.isConnected) showImpact(app, project, result.impact, changed);
      } catch (error) { app.toast(error.message, true); }
      finally { button.disabled = false; }
    };
  });
}

function uploadVersion(app, project, item, changed) {
  app.showModal('', uiHtml`<h2>${e(t(item.current ? '上传新版表格' : '登记基准表格'))}</h2><p>${e(item.subject)} · ${e(item.period)} · ${e(item.metric)}</p>
    <p>${e(item.tracking.sheet)} · ${e(item.tracking.scopeCell)} / ${e(item.tracking.valueCell)}</p><form id="followup-upload"><label class="modal-label">选择 XLSX 文件<input type="file" accept=".xlsx" required></label>
    <div class="modal-choice"><button class="primary" type="submit">读取并核对</button></div></form>`);
  $('followup-upload').onsubmit = async event => {
    event.preventDefault();
    const form = event.currentTarget, button = form.querySelector('button');
    const file = form.querySelector('input').files[0];
    if (!file) return;
    button.disabled = true;
    try {
      await app.flushSave();
      const uploaded = await app.uploadFile(file);
      const result = await app.api(`${route(project)}/decisions/${item.id}/versions`, { method: 'POST', body: { fileId: uploaded.id } });
      changed(result.project);
      if (form.isConnected && $('modal').open) showImpact(app, project, result.impact, changed);
    } catch (error) { app.toast(error.message, true); }
    finally { button.disabled = false; }
  };
}

const markerFields = [['metric', '指标', 100], ['subject', '主体', 100], ['period', '统计期间', 100], ['denominator', '分母或适用范围', 100], ['source', '需提供的原始资料', 100]];
function copyMarker(app, project) {
  app.showModal('', uiHtml`<h2>复制补件占位符</h2><p>将同一占位符粘贴到所有缺少这项资料的正文位置。</p><form id="followup-marker"><div class="brief-form">${markerFields.map(entry => field(entry, project.decisions?.length === 1 ? project.decisions[0][entry[0]] : '')).join('')}</div><div class="modal-choice"><button class="primary" type="submit">复制占位符</button></div></form>`);
  $('followup-marker').onsubmit = async event => {
    event.preventDefault();
    try {
      const fields = [...new FormData(event.currentTarget).values()].map(value => value.trim());
      if (fields.some(value => !value || /[【】|｜]/.test(value))) throw new Error(t('请填写完整的补件字段，字段中不能包含方括号或竖线。'));
      await navigator.clipboard.writeText(`【待补：${fields.join('｜')}】`);
      $('modal').close();
      app.toast(t('补件占位符已复制'));
    } catch (error) { app.toast(error.message, true); }
  };
}

async function showMaterials(app, project) {
  await app.flushSave();
  const path = `${route(project)}/material-requests`;
  const { requests, truncated, receipts } = await app.api(path);
  app.showModal('', uiHtml`<h2>项目补件单</h2>${truncated ? uiHtml('<p class="quality-note">本次列出前 100 处补件占位。</p>') : ''}
    ${requests.map((item, index) => uiHtml`<article class="issue-row"><p>${e(item.question)}</p><p>${e(item.targets.map(target => target.title).filter((title, pos, list) => list.indexOf(title) === pos).join('、'))} · ${item.targets.length} 处</p><div class="quality-toolbar"><button class="text-button" data-copy-question="${index}">复制补件问题</button><button class="secondary compact" data-fill-request="${index}">预览填写</button></div></article>`).join('') || uiHtml('<p>当前项目文档中没有结构化补件占位。可先复制占位符，粘贴到需要填写的位置。</p>')}
    ${receipts?.length ? uiHtml`<details><summary>已填写与出处</summary>${receipts.map(receipt => uiHtml`<article class="issue-row"><strong>${e(receipt.value)}</strong><p>${e(receipt.source)} · ${e(receipt.location)} · ${e(receipt.verifier)}</p><p>${e(receipt.documents.map(item => item.title).join('、'))}</p></article>`).join('')}</details>` : ''}`);
  for (const button of $('modal-body').querySelectorAll('[data-copy-question], [data-fill-request]')) {
    button.onclick = async () => {
      const item = requests[Number(button.dataset.copyQuestion ?? button.dataset.fillRequest)];
      try {
        if (button.hasAttribute('data-copy-question')) {
          await navigator.clipboard.writeText(item.question);
          app.toast(t('补件问题已复制'));
        } else fillMaterial(app, path, item);
      } catch (error) { app.toast(error.message, true); }
    };
  }
}

function fillMaterial(app, path, item) {
  const groups = new Map();
  for (const target of item.targets) {
    if (!groups.has(target.documentId)) groups.set(target.documentId, []);
    groups.get(target.documentId).push(target);
  }
  const entries = [...groups.values()], ordered = entries.flat();
  app.showModal('', uiHtml`<h2>预览补件填写</h2><p>${e(item.question)}</p><label class="modal-label">收到的答复<input id="followup-value" maxlength="500"></label><label class="modal-label">原始资料<input id="followup-source" maxlength="200" value="${e(item.fields[4])}"></label><label class="modal-label">出处位置<input id="followup-location" maxlength="200" placeholder="验收表 B2 或文件第 4 页"></label><label class="modal-label">确认人<input id="followup-verifier" maxlength="100"></label><div id="followup-preview"></div>
    <div class="modal-choice"><button class="primary" id="followup-apply" disabled>填写勾选文档</button></div>`);
  const panel = $('followup-preview'), value = $('followup-value'), save = $('followup-apply');
  const source = $('followup-source'), location = $('followup-location'), verifier = $('followup-verifier');
  let saving = false;
  panel.innerHTML = entries.map((targets, index) => uiHtml`<article class="issue-row"><label class="office-check"><input type="checkbox" value="${index}" checked>${e(targets[0].title)}</label>${targets.map(target => uiHtml`<blockquote class="claim-quote">${e(target.before)}<strong data-material-preview>${e(target.marker)}</strong>${e(target.after)}</blockquote>`).join('')}</article>`).join('');
  const checked = () => [...panel.querySelectorAll('input:checked')];
  const render = () => {
    panel.querySelectorAll('[data-material-preview]').forEach((node, index) => { node.textContent = value.value.trim() || ordered[index].marker; });
    save.disabled = saving || ![value, source, location, verifier].every(input => input.value.trim()) || !checked().length;
  };
  value.oninput = render; panel.onchange = render;
  for (const input of [source, location, verifier]) input.oninput = render;
  save.onclick = async () => {
    const answer = value.value;
    const evidence = { source: source.value, location: location.value, verifier: verifier.value };
    const targets = checked().map(box => entries[Number(box.value)]).map(group => ({ documentId: group[0].documentId, revision: group[0].revision, count: group.length }));
    saving = true;
    render();
    try {
      await app.flushSave();
      const result = await app.api(path, { method: 'POST', body: { key: item.key, value: answer, targets, evidence } });
      app.updateDocuments(result.documents);
      $('modal').close();
      app.toast(t('补件内容已写入勾选文档'));
    } catch (error) { app.toast(error.message, true); }
    finally { saving = false; render(); }
  };
}

export async function openFollowup(app, project, button, changed) {
  const item = (project.decisions || []).find(entry => entry.id === button.dataset.decision);
  if (button.dataset.followup === 'edit') editDecision(app, project, item, changed);
  else if (button.dataset.followup === 'upload' && item) uploadVersion(app, project, item, changed);
  else if (button.dataset.followup === 'impact' && item) {
    await app.flushSave();
    showImpact(app, project, await app.api(`${route(project)}/decisions/${item.id}/impact`), changed);
  } else if (button.dataset.followup === 'materials') await showMaterials(app, project);
  else if (button.dataset.followup === 'marker') copyMarker(app, project);
}
