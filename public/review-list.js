import {escapeHtml as escape} from './editor.js';
import {rangeAt} from './annotations.js';
import {diffWords} from './selection-review.js';
import {t,uiHtml} from './i18n.js';

export function parseReview(text) {
  try {
    const report = JSON.parse(text.trim().replace(/^\x60\x60\x60(?:json)?\s*|\s*\x60\x60\x60$/gi, ''));
    if (typeof report?.summary !== 'string' || !Array.isArray(report.changes) || report.changes.length > 40) return null;
    if (!report.changes.every(item => typeof item?.before === 'string' && item.before.trim()
      && typeof item.after === 'string' && !/[\r\n]/.test(item.before + item.after)
      && typeof item.reason === 'string' && item.before !== item.after)) return null;
    if (text.length > 200000) return null;
    return {summary:report.summary, changes:report.changes.map(({before,after,reason}) => ({before,after,reason}))};
  } catch { return null; }
}

function usable(editor, item) {
  const range = item.range;
  return range && editor.contains(range.commonAncestorContainer) && range.toString() === item.before
    && !range.cloneContents().querySelector('br,img,table,tr,td,th,p,ul,ol,li,h1,h2,h3,h4,h5,h6,div,blockquote');
}

function textOffset(editor, range) {
  const prefix = document.createRange();
  prefix.selectNodeContents(editor);
  prefix.setEnd(range.startContainer, range.startOffset);
  return prefix.toString().length;
}

export function prepareReview(editor, report, restored = false) {
  const source = editor.textContent.replaceAll('\u00a0',' ');
  const headings = [...editor.querySelectorAll('h1,h2,h3,h4,h5,h6')];
  return report.changes.map(change => {
    const quote = change.before.replaceAll('\u00a0',' ');
    const prefix = restored ? change.anchor?.prefix || '' : '';
    const suffix = restored ? change.anchor?.suffix || '' : '';
    const context = prefix + quote + suffix;
    const match = source.indexOf(context);
    const offset = match + prefix.length;
    const unique = (!restored || change.anchor) && match >= 0 && source.indexOf(context,match+1) < 0;
    const range = unique ? rangeAt(editor, offset, quote.length) : null;
    const chapter = range && headings.findLast(h => range.comparePoint(h,0) <= 0)?.textContent;
    return {...change, before:range?.toString() ?? change.before, chapter:chapter || change.chapter || '', range, offset:unique ? offset : -1, status:restored ? change.status : ''};
  }).sort((a,b) => restored ? 0 : (a.offset < 0 ? Infinity : a.offset) - (b.offset < 0 ? Infinity : b.offset));
}

function captureContext(editor,item,source) {
  if (!usable(editor,item)) return null;
  const start = textOffset(editor,item.range), end = start + item.before.length;
  return {prefix:source.slice(Math.max(0,start-32),start),suffix:source.slice(end,end+32)};
}

// Apply changed runs from the end so untouched words keep their inline formatting.
function replaceText(editor, item, start) {
  const edits = [];
  let pos = 0, pending;
  for (const part of diffWords(item.before, item.after)) {
    if (part.type === 'same') { pending = null; pos += part.text.length; continue; }
    if (!pending) { pending = {offset:pos, length:0, text:''}; edits.push(pending); }
    if (part.type === 'del') { pending.length += part.text.length; pos += part.text.length; }
    else pending.text += part.text;
  }
  for (const edit of edits.reverse()) {
    let range;
    if (!edit.length && edit.offset === item.before.length) {
      range = item.range.cloneRange(); range.collapse(false);
    } else range = rangeAt(editor,start + edit.offset, edit.length);
    range.deleteContents();
    if (edit.text) range.insertNode(document.createTextNode(edit.text));
  }
}

export function applyReviewItem(editor, items, item) {
  if ((item.status && item.status!=='recheck') || !usable(editor,item)) throw Error(t('原文已变化或无法唯一定位，请重新审阅。'));
  const start = textOffset(editor,item.range), end = start + item.before.length;
  // Adjacent DOM ranges can move to the wrong side of an inserted node.
  const others = items.filter(other => other !== item && (!other.status || other.status==='recheck') && usable(editor,other))
    .map(other => ({other, offset:textOffset(editor,other.range)}));
  replaceText(editor,item,start);
  item.status = 'applied';
  for (const {other,offset} of others) {
    if (offset < end && offset + other.before.length > start) other.range = null;
    else other.range = rangeAt(editor, offset >= end ? offset + item.after.length - item.before.length : offset, other.before.length);
  }
}

export function reviewCategory(item) {
  const reason=item.reason || '';
  for (const [type,pattern] of [['依据',/引用|来源|依据|source|reference/i],['数据',/数字|金额|日期|单位|data|number|date/i],['结构',/标题|章节|结构|heading|structure/i],['逻辑',/逻辑|矛盾|推理|logic/i],['文字',/错别字|标点|拼写|typo|grammar/i]]) {
    if (pattern.test(reason)) return type;
  }
  return '表达';
}

export function showReviewList(container, editor, report, {active, commit, locate, error, restored,archive=[],showModal}) {
  let chapterFilter='',typeFilter='',pendingOnly=false;
  const checked=new Set();
  const items = prepareReview(editor,report,restored);
  const chapters=[...new Set(items.map(row=>row.chapter || t('正文')))];
  const visible=item=>(!chapterFilter || (item.chapter||t('正文'))===chapterFilter) && (!typeFilter || reviewCategory(item)===typeFilter) && (!pendingOnly || !item.status || item.status==='recheck');
  function snapshot() {
    const source = editor.textContent.replaceAll('\u00a0',' ');
    return {summary:report.summary, changes:items.map(item => ({
      before:item.before,after:item.after,reason:item.reason,chapter:item.chapter.slice(0,200),status:item.status,
      editId:item.editId || '',anchor:item.status ? item.anchor ?? null : captureContext(editor,item,source)
    }))};
  }
  let working = false;
  function draw() {
    const expanded = new Set([...container.querySelectorAll('article:has(details[open])')].map(row => Number(row.dataset.reviewIndex)));
    const done = items.filter(item => item.status && item.status!=='recheck').length;
    const options=(values,selected,translate=false)=>values.map(value=>'<option value="'+escape(value)+'" '+(value===selected?'selected':'')+'>'+escape(translate?t(value):value)+'</option>').join('');
    const controls=uiHtml`<div class="review-controls">
      <select id="review-chapter" aria-label="章节"><option value="">全部章节</option>${options(chapters,chapterFilter)}</select>
      <select id="review-type" aria-label="类型"><option value="">全部类型</option>${options([...new Set(items.map(reviewCategory))],typeFilter,true)}</select>
      <label><input type="checkbox" id="review-pending" ${pendingOnly?'checked':''}>仅待处理</label>
      <button class="secondary compact" id="review-batch">采用勾选项</button>
      <button class="secondary compact" id="review-history">审阅记录</button>
      <button class="secondary compact" id="review-export">导出修改说明</button></div>`;
    let lastChapter;
    const rows = items.map((item,index) => {
      if (!visible(item)) return '';
      const chapter = item.chapter || t('正文');
      const heading = chapter === lastChapter ? '' : '<h3>' + escape(chapter) + '</h3>';
      lastChapter = chapter;
      const valid = usable(editor,item);
      const state = item.status === 'applied' ? t('已采用') : item.status==='kept' ? t('已保留原文') : '';
      const diff = diffWords(item.before,item.after).map(part => part.type === 'same' ? escape(part.text)
        : '<'+part.type+'>'+escape(part.text)+'</'+part.type+'>').join('');
      const comparison = `<div class="review-diff">${diff}</div><p>${escape(item.reason)}</p>`;
      const content = state
        ? `<details${expanded.has(index) ? ' open' : ''}><summary><span>${escape(item.before)}</span><small>${escape(state)}</small></summary>${comparison}</details>`
        : `${item.status==='recheck'?'<strong>'+t('撤回后请复核')+'</strong>':''}${comparison}
          ${valid?uiHtml`<label><input type="checkbox" data-check="${index}" ${checked.has(item)?'checked':''}> 勾选</label>
            <details><summary>对照与调整</summary><div class="review-preview"><span>${escape(item.before)}</span><textarea maxlength="8000" data-alter="${index}">${escape(item.after)}</textarea></div></details>`:''}
          ${valid ? '' : '<small>'+t('原文已变化或无法唯一定位，请重新审阅。')+'</small>'}
          <div class="review-actions"><button data-action="locate" ${valid?'':'disabled'}>${t('定位正文')}</button><button data-action="keep">${t('保留原文')}</button><button data-action="apply" ${valid?'':'disabled'}>${t('采用修改')}</button></div>`;
      return heading + `<article data-review-index="${index}">${content}</article>`;
    }).join('');
    container.innerHTML = `<section class="review-list"><p>${escape(report.summary)}</p><strong role="status">${items.length ? t`已处理 ${done}/${items.length}` : t('没有待处理的修改')}</strong>${controls}${rows}</section>`;
    container.querySelector('#review-chapter').onchange=event=>{chapterFilter=event.target.value;draw();};
    container.querySelector('#review-type').onchange=event=>{typeFilter=event.target.value;draw();};
    container.querySelector('#review-pending').onchange=event=>{pendingOnly=event.target.checked;draw();};
    container.querySelectorAll('[data-check]').forEach(box=>box.onchange=()=>checked[box.checked?'add':'delete'](items[box.dataset.check]));
    container.querySelectorAll('[data-alter]').forEach(input=>input.oninput=()=>{items[input.dataset.alter].after=input.value;});
    const historyText=()=>[snapshot(),...archive].map((entry,i)=>[
      (i===0?t('当前审阅'):t('历史审阅')+' '+i)+' · '+entry.summary,
      ...entry.changes.map(row=>'['+(row.status||t('待处理'))+'] '+row.chapter+'\n'+row.before+' → '+row.after+'\n'+row.reason)
    ].join('\n\n')).join('\n\n──────────\n\n');
    container.querySelector('#review-history').onclick=()=>showModal('',uiHtml`<section class="toolbox"><h2>审阅记录</h2><pre>${escape(historyText())}</pre></section>`);
    container.querySelector('#review-export').onclick=()=>{
      const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([historyText()],{type:'text/plain;charset=utf-8'}));
      a.download='修改说明.txt';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000);
    };
    container.querySelector('#review-batch').onclick=async()=>{
      if (working || !active()) return;
      const chosen=items.filter(item=>checked.has(item) && visible(item) && !['kept','applied'].includes(item.status));
      if (!chosen.length) return error(t('请先勾选可采用的建议。'));
      if (!confirm(t`确认采用当前筛选中的 ${chosen.length} 条建议？`)) return;
      working=true;
      try {await commit(true,id=>accept(chosen,id));}catch(cause){error(cause.message);}
      finally{working=false;if(active())draw();}
    };
  }
  function validateChanges() {
    if (items.some(item=>item.after===item.before || /[\r\n]/.test(item.after)) || JSON.stringify(snapshot()).length>480000)
      throw Error(t('请检查改写内容是否重复、换行或超长。'));
  }
  function accept(chosen,id) {
    validateChanges();
    const positions=chosen.map(item=>{
      if(!usable(editor,item))throw Error(t('原文已变化或无法唯一定位，请重新审阅。'));
      return {item,start:textOffset(editor,item.range)};
    }).sort((a,b)=>b.start-a.start);
    if(positions.some(({start,item},i)=>i && start+item.before.length>positions[i-1].start))
      throw Error(t('勾选的建议存在重叠，请分开处理。'));
    if (editor.innerHTML.length+chosen.reduce((n,item)=>n+escape(item.after).length,0)>1000000) throw Error(t('修改后正文超过长度限制。'));
    const source=editor.textContent.replaceAll('\u00a0',' ');
    for(const {item} of positions) item.anchor=captureContext(editor,item,source);
    for(const {item} of positions) {
      item.status='';
      applyReviewItem(editor,items,item);item.editId=id;checked.delete(item);
    }
    return snapshot();
  }
  draw();
  container.onclick = async event => {
    const button = event.target.closest('[data-action]');
    if (!button || working || !active()) return;
    const item = items[Number(button.closest('[data-review-index]').dataset.reviewIndex)];
    if (!item || (item.status && item.status!=='recheck')) return;
    working = true;
    let located = false;
    try {
      const action = button.dataset.action;
      if (action === 'locate') {
        if (!usable(editor,item)) throw Error(t('原文已变化或无法唯一定位，请重新审阅。'));
        locate(item.range); located = true;
      } else await commit(action === 'apply', editId => {
        if (action==='apply') return accept([item],editId);
        validateChanges();
        item.anchor = captureContext(editor,item,editor.textContent.replaceAll('\u00a0',' '));
        item.status='kept';checked.delete(item);
        return snapshot();
      });
    } catch (cause) { error(cause.message); }
    finally {
      working = false;
      if (active() && !located) {
        const rowIndex = button.closest('[data-review-index]').dataset.reviewIndex;
        draw();
        const row = container.querySelector(`[data-review-index="${rowIndex}"]`);
        (row?.querySelector('summary') || row?.querySelector('button:not(:disabled)'))?.focus({preventScroll:true});
      }
    }
  };
  return snapshot;
}
