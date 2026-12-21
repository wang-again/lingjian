import {escapeHtml as e, sanitizeHtml} from './editor.js';
import {t,uiHtml} from './i18n.js';

const $=id=>document.getElementById(id);

export function matches(text, query, exact=false, limit=5001) {
  if (!query) return [];
  const literal = query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const rows=[];
  for (const hit of text.matchAll(new RegExp(literal,exact?'gu':'giu'))) {
    rows.push({index:hit.index,length:hit[0].length});
    if (rows.length>=limit) break;
  }
  return rows;
}

// A run may cross inline emphasis but never a paragraph, a cell, a line break or an image.
function runs(root) {
  const parts=[];
  let part;
  function visit(node) {
    if (node.nodeType===3) {
      if (!node.length) return;
      if (!part) {part={nodes:[],text:''};parts.push(part);}
      part.nodes.push({node,start:part.text.length});
      part.text+=node.data;
      return;
    }
    const boundary=!['B','STRONG','I','EM','S','U','CODE'].includes(node.nodeName);
    if (boundary) part=null;
    node.childNodes.forEach(visit);
    if (boundary) part=null;
  }
  visit(root);
  return parts;
}

function replaceHit({part,index,length},replacement) {
  const range=document.createRange();
  const first=part.nodes.findLast(n=>n.start<=index);
  const last=part.nodes.findLast(n=>n.start<index+length);
  range.setStart(first.node,index-first.start);
  range.setEnd(last.node,index+length-last.start);
  range.deleteContents();
  if (replacement) range.insertNode(document.createTextNode(replacement));
}

export function initEditorTools({state,flushSave,showModal,toast,commit,closeAiReport}) {
  const editor=$('editor'), modal=$('modal');
  let lastTarget=null;
  editor.addEventListener('click',event=>{lastTarget=event.target;});
  async function open(kind) {
    const doc=state.doc;
    if (!doc || state.busy) return;
    const selection=window.getSelection();
    const anchor=selection.anchorNode;
    const element=anchor?.nodeType===3?anchor.parentElement:anchor;
    const target=editor.contains(element)?element:(editor.contains(lastTarget)?lastTarget:null);
    const selected=target?selection.toString().slice(0,200):'';
    const cell=target?.closest('td,th'), table=cell?.closest('table');
    const block=target?.closest('p,h1,h2,h3,h4,blockquote');
    await flushSave();
    if (state.doc!==doc || state.busy || doc._dirty) return;
    const revision=doc.revision, copy=editor.cloneNode(true);
    async function apply(label) {
      try {
        const html=sanitizeHtml(copy.innerHTML);
        if (html.length>1000000) throw Error(t('修改后正文超过长度限制。'));
        await commit(doc,revision,{html,snapshot:label});
        modal.close(); toast(label);
      } catch(error) { $('tool-error').textContent=error.message; }
    }
    const error='<p role="alert" id="tool-error"></p>';
    if (kind==='find') {
      showModal('',uiHtml`<section class="toolbox"><h2>查找替换</h2>
      <label>查找<input id="find-text" maxlength="300" value="${e(selected)}"></label>
      <label>替换为<input id="replace-text" maxlength="1000"></label>
      <label><input type="checkbox" id="find-case"> 区分大小写</label>
      <small>匹配同一段落或单元格内的文字。留空替换内容将删除匹配文字。</small>
      <p id="find-count" role="status"></p><div class="tool-list" id="find-results"></div>
      <div class="tool-actions"><button class="secondary" id="replace-one">替换所选</button><button class="primary" id="replace-all">全部替换</button></div>${error}</section>`);
      const parts=runs(copy);
      let hits=[],current=0;
      function render() {
        const start=Math.floor(current/40)*40;
        $('find-count').textContent=hits.length>5000?t('结果超过 5000 处，请缩小范围。'):(hits.length?current+1:0)+' / '+hits.length;
        $('find-results').innerHTML=hits.slice(start,start+40).map(({part,index,length},i)=>
          '<button class="tool-row" aria-pressed="'+(current===start+i)+'" data-hit="'+(start+i)+'">'+e(part.text.slice(Math.max(0,index-26),index))+'<mark>'+e(part.text.slice(index,index+length))+'</mark>'+e(part.text.slice(index+length,index+length+35))+'</button>').join('');
        $('replace-one').disabled=$('replace-all').disabled=!hits.length || hits.length>5000;
      }
      function search() {
        hits=[]; current=0;
        for (const part of parts) {
          for (const hit of matches(part.text,$('find-text').value,$('find-case').checked,5001-hits.length)) hits.push({...hit,part});
          if (hits.length>5000) break;
        }
        render();
      }
      $('find-results').onclick=event=>{
        const row=event.target.closest('[data-hit]');
        if (row) {current=Number(row.dataset.hit);render();}
      };
      $('find-case').onchange=$('find-text').oninput=search;
      $('find-text').onkeydown=event=>{
        if (event.key==='Enter' && hits.length) {
          current=(current+(event.shiftKey?-1:1)+hits.length)%hits.length;
          render(); $('find-results').querySelector('[aria-pressed=true]')?.scrollIntoView({block:'nearest'});
        }
      };
      function replace(all) {
        const list=all?hits:[hits[current]], value=$('replace-text').value;
        if (all && !confirm(t`确认替换 ${list.length} 处？`)) return;
        if (list.length*value.length>1000000) { $('tool-error').textContent=t('修改后正文超过长度限制。');return; }
        for (const hit of [...list].reverse()) replaceHit(hit,value);
        $('replace-one').disabled=$('replace-all').disabled=true;
        apply(t`替换 ${list.length} 处`);
      }
      $('replace-one').onclick=()=>replace(false);
      $('replace-all').onclick=()=>replace(true);
      search();$('find-text').focus();return;
    }
    const imgs=[...copy.querySelectorAll('img')];
    const headings=[...editor.querySelectorAll('h1,h2,h3,h4')];
    const stats=headings.map((h,i)=>{
      const range=document.createRange();
      range.setStartAfter(h);
      if (headings[i+1]) range.setEndBefore(headings[i+1]); else range.setEnd(editor,editor.childNodes.length);
      return {title:h.textContent,count:range.toString().replace(/\s/g,'').length};
    });
    const total=copy.textContent.replace(/\s/g,'').length;
    showModal('',uiHtml`<section class="toolbox"><h2>编辑工具</h2>
      <div class="tool-actions"><button class="secondary" id="tools-find">查找替换</button>
      <button class="secondary" id="tools-clear">清除行内格式</button>
      <button class="secondary" id="tools-brush">复制段落样式</button></div>
      <h3>表格</h3><small>先将光标放到单元格中。合并向右进行，拆分保留原文字。</small>
      ${cell?uiHtml`<div class="tool-actions"><label>列宽（像素）<input type="number" id="column-width" value="${Math.min(999,Math.max(30,Math.round(cell.getBoundingClientRect().width)))}" min="30" max="999"></label><button class="secondary" data-cell="6">设置列宽</button></div>`:''}
      <div class="tool-actions">${['下方插行','右侧插列','删除行','删除列','合并右侧','拆分单元格'].map((label,i)=>'<button class="secondary" data-cell="'+i+'" '+(!cell?'disabled':'')+'>'+t(label)+'</button>').join('')}</div>
      ${imgs.length?uiHtml`<h3>图片</h3><select id="tools-image">${imgs.map((img,i)=>'<option value="'+i+'">'+(i+1)+' · '+e(img.alt.slice(0,60))+'</option>').join('')}</select>
      <label>说明<input id="tools-alt" maxlength="500"></label><label>宽度（像素）<input type="number" id="tools-width" min="32" max="1600"></label>
      <label>图片段落对齐<select id="image-align"><option value="">保留</option><option value="left">左对齐</option><option value="center">居中</option><option value="right">右对齐</option></select></label>
      <label><input type="checkbox" id="tools-caption"> 插入编号图注</label><button class="secondary" id="tools-save-img">应用图片设置</button>`:''}
      <details><summary>侧栏宽度</summary>
      <label>导航<input type="range" min="205" max="310" value="248" id="nav-width"></label>
      <label>助手<input type="range" min="300" max="460" value="360" id="ai-width"></label></details>
      <h3>文档统计</h3><small>${total} 字 · 约 ${Math.ceil(total/400)} 分钟</small>
      <div class="tool-list">${stats.map((s,i)=>'<button class="tool-row" data-jump="'+i+'">'+e(s.title)+' · '+s.count+'</button>').join('')}</div>${error}</section>`);
    for(const key of ['nav-width','ai-width']) {
      const slider=$(key), shell=document.querySelector('.app-shell');
      slider.value=parseInt(shell.style.getPropertyValue('--'+key)) || slider.value;
      slider.oninput=()=>{shell.classList.add('custom-width');shell.style.setProperty('--'+key,slider.value+'px');};
    }
    $('tools-find').onclick=()=>open('find');
    const pos=block?[...editor.querySelectorAll('p,h1,h2,h3,h4,blockquote')].indexOf(block):-1;
    $('tools-clear').disabled=$('tools-brush').disabled=pos<0;
    $('tools-clear').onclick=()=>{
      const b=copy.querySelectorAll('p,h1,h2,h3,h4,blockquote')[pos];
      b.querySelectorAll('strong,b,em,i,u,s,code').forEach(n=>n.replaceWith(...n.childNodes));
      apply(t('清除行内格式'));
    };
    $('tools-brush').onclick=()=>{
      modal.close(); toast(t('点击目标段落应用样式'));
      editor.addEventListener('click',event=>{
        if (state.doc!==doc || state.busy || doc.revision!==revision || doc._dirty) return;
        const dest=event.target.closest('p,h1,h2,h3,h4,blockquote');
        if (!dest) return;
        const repl=document.createElement(block.tagName);
        repl.append(...dest.childNodes); dest.replaceWith(repl);
        editor.dispatchEvent(new Event('input',{bubbles:true}));
      },{once:true});
    };
    if (imgs.length) {
      const image=()=>imgs[Number($('tools-image').value)];
      $('tools-image').onchange=()=>{ $('tools-alt').value=image().alt; $('tools-width').value=image().width || 480; };
      $('tools-image').onchange();
      $('tools-save-img').onclick=()=>{
        if (!$('tools-width').value || !$('tools-width').reportValidity()) return;
        const img=image(); img.alt=$('tools-alt').value;img.width=Number($('tools-width').value);
        let parent=img.closest('p,div');
        if (!parent || parent===copy) {parent=document.createElement('p');img.before(parent);parent.append(img);}
        if ($('image-align').value) parent.align=$('image-align').value;
        if ($('tools-caption').checked) {
          const caption=document.createElement('p');
          caption.textContent=t('图')+' '+(imgs.indexOf(img)+1)+'  '+img.alt;
          caption.align=parent.align;parent.after(caption);
        }
        apply(t('应用图片设置'));
      };
    }
    $('modal-body').querySelector('.toolbox').onclick=event=>{
      const jump=event.target.closest('[data-jump]');
      if (jump) {modal.close();closeAiReport();headings[jump.dataset.jump].scrollIntoView({block:'center'});return;}
      if (!event.target.matches('[data-cell]') || !table) return;
      const cmd=Number(event.target.dataset.cell), row=cell.parentElement.rowIndex, col=cell.cellIndex;
      const tbl=copy.querySelectorAll('table')[[...editor.querySelectorAll('table')].indexOf(table)];
      const rows=[...tbl.rows], at=rows[row].cells[col];
      const warn=msg=>{ $('tool-error').textContent=t(msg); };
      if (tbl.querySelector('[rowspan],table') || (cmd!==5 && (tbl.querySelector('[colspan]') || rows.some(r=>r.cells.length!==rows[0].cells.length)))) return warn('请先拆分合并单元格，复杂表格请在原文件中编辑。');
      if ((cmd===2||cmd===3) && !confirm(t('确认删除所选行或列的内容？'))) return;
      if (cmd===0) {const line=tbl.insertRow(row+1);for(let i=0;i<rows[row].cells.length;i++)line.insertCell().append(document.createElement('br'));}
      if (cmd===1) rows.forEach(r=>r.insertCell(col+1).append(document.createElement('br')));
      if (cmd===2) {if (rows.length===1) return warn('至少保留一行。');tbl.deleteRow(row);}
      if (cmd===3) {if (rows[0].cells.length===1) return warn('至少保留一列。');rows.forEach(r=>r.deleteCell(col));}
      if (cmd===4) {
        const next=at.nextElementSibling;
        if (!next) return warn('右侧没有单元格。');
        at.append(document.createElement('br'),...next.childNodes);next.remove();at.colSpan=2;
      }
      if (cmd===5) {
        if (at.colSpan===1) return warn('请选择已合并的单元格。');
        for(let i=1;i<at.colSpan;i++)rows[row].insertCell(col+1).append(document.createElement('br'));
        at.removeAttribute('colspan');
      }
      if (cmd===6) {
        const w=$('column-width');
        if (!w.value || !w.reportValidity()) return;
        rows.forEach(r=>r.cells[col].setAttribute('width',w.value));
      }
      apply(t('修改表格'));
    };

  }
  function commands() {
    const actions=['editor-tools','find-button','project-home','studio-button','brief-button','resume-review','clause-list','history-button','delivery-button','evidence-button','export-button','focus-toggle','outline-tab'];
    showModal('',uiHtml`<section class="toolbox"><h2>搜索命令</h2><input id="command-query" placeholder="输入功能名称"><small>Ctrl+K · Ctrl+H · Alt+Shift+F</small><div id="command-options" class="tool-list"></div></section>`);
    const render=()=>{
      const query=$('command-query').value.trim().toLowerCase();
      const nodes=actions.map($).filter(b=>b && !b.hidden && !b.disabled).map(b=>{
        const node=document.createElement('button');
        node.className='tool-row';node.textContent=b.title || b.textContent.trim() || b.getAttribute('aria-label');
        node.onclick=()=>{modal.close();b.click();};return node;
      });
      $('command-options').replaceChildren(...nodes.filter(n=>n.textContent.toLowerCase().includes(query)));
    };
    $('command-query').oninput=render;
    $('command-query').onkeydown=event=>{if(event.key==='Enter') $('command-options').firstChild?.click();};
    render();$('command-query').focus();
  }
  $('editor-tools').onclick=()=>open('tools').catch(err=>toast(err.message,true));
  $('find-button').onclick=()=>open('find').catch(err=>toast(err.message,true));
  $('commands').onclick=commands;
  document.addEventListener('keydown',ev=>{
    if (ev.isComposing || modal.open || !state.doc || state.busy || state.view!=='documents') return;
    const key=ev.key.toLowerCase();
    const action=ev.altKey&&ev.shiftKey&&key==='f'?'focus-toggle':(ev.ctrlKey||ev.metaKey)&&({h:'find-button',k:'commands'})[key];
    if(action) {ev.preventDefault();$(action).click();}
  });
}
