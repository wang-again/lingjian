import {compareFacts,normalizeFacts,planTasks,sourceMatches} from './project-intelligence.js';
import {escapeHtml as e,sanitizeHtml} from './editor.js';
import {uiHtml,t} from './i18n.js';

const $=id=>document.getElementById(id);
const citation=/[\[【]\s*(?:资料|source)\s*[：:]\s*([^\]】]{1,200}?)\s*[\]】]/gi;

function documentBlocks(doc) {
  const template=document.createElement('template');
  template.innerHTML=sanitizeHtml(doc.html);
  const blocks=[...template.content.querySelectorAll('p,h1,h2,h3,h4,li,div,tr,pre,blockquote')].filter(b=>!b.querySelector('p,div,li,tr'));
  return blocks.length?blocks.map(b=>({text:b.tagName==='TR'?[...b.cells].map(c=>c.textContent).join('：'):b.textContent})): [{text:template.content.textContent}];
}
const fields=[['name','字段名',60],['value','确认值',200],['scope','适用范围',200],['aliases','别名（逗号分隔）',120],['basis','依据',300]];
const warn='<p role="alert" id="project-error"></p>';
export function initProjectHome({state,api,showModal,toast,flushSave,openPassage,studio,commit,applyDocument}) {
  const modal=$('modal');
  const guard=fn=>async()=>{try {await fn();} catch(err){const note=$('project-error'); if(note && modal.open) note.textContent=err.message; else toast(err.message,true);}};
  async function open(sourceName='',marker=null) {
    if (!state.doc || state.busy) return;
    const doc=state.doc;
    await flushSave();
    const data=await api('/api/bootstrap');
    if(state.doc!==doc || doc._dirty || state.busy) return;
    const live=data.documents.find(row=>row.id===doc.id);
    if(!live || live.revision!==doc.revision || live.projectId!==doc.projectId) throw Error(t('文档已更新，请刷新再试。'));
    state.projects=data.projects;
    let project=data.projects.find(p=>p.id===doc.projectId);
    const revision=doc.revision;
    const docs=project?data.documents.filter(d=>d.projectId===project.id):[doc];
    const sources=[...(doc.sources||[]),...(project?.sources||[])];
    const cache=new Map();
    const blocks=d=>{ if (!cache.has(d)) cache.set(d,documentBlocks(d));return cache.get(d); };
    function show(title,markup) {
      showModal('',uiHtml`<section class="toolbox"><h2>${e(t(title))}</h2>${markup}${warn}</section>`);
    }
    function dashboard() {
      const facts=project?.facts||[];
      const hits=facts.length?docs.flatMap(d=>compareFacts(facts,blocks(d)).map(row=>({...row,doc:d}))):[];
      const pending=hits.filter(row=>row.status!=='same');
      show('项目总览',uiHtml`<div class="tool-status"><strong>${e(project?.name||doc.title)}</strong>
        <p>${e(project?.description||(!project?t('当前文档尚未绑定项目。'):''))}</p>
        <small>${docs.length} 篇文档 · ${sources.length} 份资料 · ${pending.length} 处字段待复核</small></div>
        <div class="tool-actions"><button class="primary" id="plan-tasks">规划任务</button><button class="secondary" id="source-view">检索资料</button>
        <button class="secondary" id="manage-project">管理项目</button>${project?uiHtml('<button class="secondary" id="facts-edit">统一字段</button>'):''}</div>
        <h3>文档与交付进度</h3><div class="tool-list">${docs.map((d,i)=>{
          const fresh=d.delivery && d.delivery.forRevision===d.revision && (d.delivery?.factRevision||0)===(project?.factRevision||0);
          return uiHtml`<button class="tool-row" data-doc="${i}">${e(d.title)}<small>${fresh?e(d.delivery.gradeLabel):t('需重新检查')} · ${(d.tasks||[]).filter(task=>['queued','failed'].includes(task.status)).length} 个待办 · ${(d.html.match(/待补[充：:]|待确认/g)||[]).length} 处待补</small></button>`;
        }).join('')}</div>
        <details><summary>最近任务与资料</summary><div class="tool-list">${docs.flatMap(d=>(d.tasks||[]).map(task=>({...task,doc:d.title}))).sort((a,b)=>b.createdAt.localeCompare(a.createdAt)).slice(0,12).map(row=>'<div class="tool-row">'+e(row.doc)+' · '+e(row.title)+'<small>'+e(row.status)+' '+e(row.message)+'</small></div>').join('')}
        ${sources.map(s=>'<div class="tool-row">'+e(s.name)+'<small>'+e(s.addedAt||'')+' · '+s.text.length+'</small></div>').join('')}</div></details>
        ${project?uiHtml`<h3>项目字段比对</h3>
        <small>匹配字段名与别名后跟冒号、等号、为或是的文字。每篇最多展示 100 处。未命中不代表一致。</small>
        <div class="tool-list">${facts.map(row=>'<div class="tool-row">'+e(row.name)+' · '+e(row.value)+'<small>'+e(row.scope)+' '+e(row.basis)+'</small></div>').join('')}
        ${hits.sort((a,b)=>Number(a.status==='same')-Number(b.status==='same')).map((hit,i)=>'<button class="tool-row" data-hit="'+i+'">'+e(hit.doc.title)+' · '+e(hit.field)+' · '+t({same:'相同',scope:'范围待确认',different:'数值或用语不同'}[hit.status])+'<small>'+e(hit.quote)+' → '+e(hit.expected)+'</small></button>').join('')}</div>`:''}`);
      $('manage-project').onclick=()=>{modal.close();studio.open('projects');};
      $('source-view').onclick=()=>listSources('');
      $('plan-tasks').onclick=guard(plan);
      if(project) $('facts-edit').onclick=()=>editFields(structuredClone(facts));
      for (const button of modal.querySelectorAll('[data-doc],[data-hit]')) button.onclick=()=>{
        const hit=hits[button.dataset.hit], dest=hit?.doc||docs[button.dataset.doc];
        modal.close();openPassage({documentId:dest.id,quote:hit?.quote||''}).catch(err=>toast(err.message,true));
      };
    }
    function editFields(rows) {
      show('统一字段',uiHtml`<small>保存后将随已绑定文档的写作任务提供给模型。填写主体、期间或范围可限定比对条件。</small><div id="project-fields" class="tool-list"></div>
        <div class="tool-actions"><button id="fact-more" class="secondary">新增字段</button><button class="primary" id="fact-save">保存并核对</button><button id="fact-back" class="secondary">返回</button></div>`);
      const append=row=>{
        const div=document.createElement('div');
        div.className='tool-row';
        div.innerHTML='<div class="tool-grid">'+fields.map(([key,label,max])=>'<label>'+t(label)+'<input data-field="'+key+'" maxlength="'+max+'" value="'+e(row[key])+'"></label>').join('')+'</div><button class="text-button">'+t('删除')+'</button>';
        div.querySelector('button').onclick=()=>div.remove();
        $('project-fields').append(div);
      };
      (rows.length?rows:[{}]).forEach(append);
      $('fact-more').onclick=()=>{append({});$('project-fields').lastChild.querySelector('input').focus();};
      $('fact-back').onclick=dashboard;
      $('fact-save').onclick=guard(async()=>{
        const facts=normalizeFacts([...$('project-fields').children].map(div=>Object.fromEntries([...div.querySelectorAll('input')].map(n=>[n.dataset.field,n.value]))));
        const result=await api('/api/projects/'+project.id+'/facts',{method:'PATCH',body:{facts,revision:project.factRevision||0}});
        if (state.doc!==doc) return;
        Object.assign(project,result.project);
        for(const d of state.documents) if (d.projectId===project.id) d.delivery=null;
        dashboard();
      });
    }
    function listSources(initial) {
      show('检索资料',uiHtml`<input id="source-key" placeholder="输入数字、日期、字段或原句">
        <small>当前文档与项目的提取文本。行号指提取后的文本行，每份最多显示 12 处。停用资料仅供本地查阅。</small>
        <div id="source-results" class="tool-list"></div><div class="tool-actions"><button id="sources-back" class="secondary">返回总览</button>
        <button id="sources-check" class="secondary">重新核对依据</button></div>`);
      $('sources-back').onclick=dashboard;
      $('sources-check').onclick=()=>{modal.close();$('evidence-button').click();};
      const references=new Map();
      for (const d of docs) {
        const names=new Set(blocks(d).flatMap(b=>[...b.text.matchAll(citation)].map(m=>m[1])));
        for (const name of names) references.set(name,[...(references.get(name)||[]),d]);
      }
      const draw=()=>{
        const query=$('source-key').value;
        const filtered=initial && !query?sources.filter(s=>s.name===initial):sources;
        const rows=sourceMatches(filtered,query,project?.facts||[]);
        rows.sort((a,b)=>b.hits.length-a.hits.length);
        $('source-results').innerHTML=rows.map(({source:s,lines,hits},i)=>{
          const refs=references.get(s.name)||[];
          return uiHtml`<details class="tool-row" ${initial || hits.length?'open':''}><summary>${e(s.name)} · ${hits.length} 处命中</summary>
            <small>v${s.version||1} · ${lines} 行 · ${s.text.length} 字符 · ${e(s.addedAt||'')} · ${s.enabled===false?t('已停用'):t('已启用')}</small>
            ${s.extractionNote?'<p>'+e(s.extractionNote)+'</p>':''}
            <p>引用文档</p><small>${refs.map(d=>e(d.title)).join('、')||'—'}</small>
            ${hits.map(hit=>'<p>'+e(hit.title)+' L'+hit.line+' · '+e(hit.snippet)+'</p>').join('')}
            <button class="text-button" data-read="${i}">查看原文</button>
            ${s.officeId?uiHtml`<button class="text-button" data-origin="${i}">查原文件位置</button><div data-positions></div>`:''}
            ${marker && s.enabled!==false && s.name!==sourceName?uiHtml`<button class="text-button" data-swap="${i}">改引此资料</button>`:''}</details>`;
        }).join('') || uiHtml('<p>没有对应资料，请检查引用名称。</p>');
        for(const button of modal.querySelectorAll('[data-origin]')) button.onclick=guard(async()=>{
          const source=rows[button.dataset.origin].source, query=$('source-key').value.trim();
          if (!query) throw Error(t('请先输入资料关键词。'));
          button.disabled=true;
          try {
            const result=await api('/api/documents/'+doc.id+'/source-location',{method:'POST',body:{revision,sourceId:source.id,query}});
            const content=button.nextElementSibling;
            content.innerHTML=result.results.map(hit=>'<p><strong>'+e(hit.location)+'</strong> · '+e(hit.excerpt)+'</p>').join('')||uiHtml('<p>原文件未命中。</p>');
            for (const warning of result.warnings||[]) content.insertAdjacentHTML('beforeend','<small>'+e(warning.message)+'</small>');
          } finally {button.disabled=false;}
        });
        for(const button of modal.querySelectorAll('[data-read]')) button.onclick=()=>{
          const source=rows[button.dataset.read].source;
          show('查看原文',uiHtml`<strong>${e(source.name)}</strong><button id="return-sources" class="secondary">返回</button><pre class="tool-list">${e(source.text)}</pre>`);
          $('return-sources').onclick=()=>listSources(initial);
        };
        for(const button of modal.querySelectorAll('[data-swap]')) button.onclick=guard(async()=>{
          const s=rows[button.dataset.swap].source;
          const temp=document.createElement('template');temp.innerHTML=sanitizeHtml(doc.html);
          const walker=document.createTreeWalker(temp.content,NodeFilter.SHOW_TEXT);
          const nodes=[];while(walker.nextNode()) if(walker.currentNode.data.includes(marker)) nodes.push(walker.currentNode);
          if(nodes.length!==1 || nodes[0].data.split(marker).length!==2 || /[\]】]/.test(s.name)) throw Error(t('引用无法唯一定位，请手动修改。'));
          if (!confirm(t('只更改来源名称，仍需核实依据。'))) return;
          nodes[0].data=nodes[0].data.replace(marker,()=>'[资料：'+s.name+']');
          await commit(doc,revision,{html:temp.innerHTML,snapshot:t('更换引用')});modal.close();
        });
      };
      $('source-key').oninput=()=>{initial='';draw();};
      draw();
      if(marker) {
        const swap=document.createElement('button');swap.className='secondary';swap.textContent=t('查看其他资料');
        swap.onclick=()=>{initial='';draw();};$('source-key').after(swap);
      }
    }
    async function plan() {
      const data=await api('/api/documents/'+doc.id+'/sections');
      if (state.doc!==doc || doc.revision!==revision || !modal.open) return;
      show('规划任务',uiHtml`<strong>${e(doc.title)}</strong><small>根据已有标题生成可编辑的任务队列。优先处理点名章节或空章，跳过锁定章节。无匹配章节时可选全文重写。检查任务只运行本地规则。</small>
        <textarea id="plan-text" rows="4" maxlength="1600" placeholder="说明目标章节和写作要求"></textarea>
        <button class="secondary" id="plan-preview">生成计划</button><div id="plan-steps" class="tool-list"></div>
        <button class="primary" disabled id="plan-add">加入任务队列</button>`);
      let tasks=[];
      $('plan-text').oninput=()=>{ $('plan-add').disabled=true; $('plan-steps').replaceChildren(); };
      $('plan-preview').onclick=guard(()=>{
        tasks=planTasks($('plan-text').value,data.sections,data.locks,!doc.html.replace(/<\/?(?:p|div|br)\s*\/?>|&nbsp;|\s/gi,''));
        $('project-error').textContent=tasks.some(task=>task.createHeading)?t('确认排队时会在空白正文中创建勾选的章节标题。'):'';
        $('plan-steps').innerHTML=tasks.map((task,i)=>'<div class="tool-row"><label><input type="checkbox" data-step="'+i+'" '+(task.kind==='whole'?'':'checked')+'> '+e(task.title)+'</label>'+(task.instruction?'<textarea maxlength="2000">'+e(task.instruction)+'</textarea>':'')+'</div>').join('');
        $('plan-add').disabled=false;
      });
      $('plan-add').onclick=guard(async()=>{
        const selected=[...modal.querySelectorAll('[data-step]:checked')].map(box=>({...tasks[box.dataset.step],instruction:box.closest('.tool-row').querySelector('textarea')?.value||''}));
        if (!selected.length) throw Error(t('请至少选择一步。'));
        $('plan-add').disabled=true;
        try {
          if (selected.some(row=>row.createHeading) && !confirm(t('在空白文档中创建所选标题并排队？'))) return;
          const data=await api('/api/documents/'+doc.id+'/tasks',{method:'POST',body:{tasks:selected,revision}});
          if(data.document && state.doc===doc && !doc._dirty) applyDocument(data.document);
          doc.tasks=data.tasks;
          if(state.doc===doc){modal.close();studio.open('chapters');}
        } finally { if($('plan-add')) $('plan-add').disabled=false; }
      });
    }
    if (sourceName) listSources(sourceName); else dashboard();
  }
  const launch=(...args)=>open(...args).catch(err=>toast(err.message,true));
  $('project-home').onclick=()=>launch();
  $('editor').addEventListener('click',event=>{
    const pos=document.caretPositionFromPoint?.(event.clientX,event.clientY);
    if (pos?.offsetNode.nodeType!==3 || !$('editor').contains(pos.offsetNode)) return;
    for(const match of pos.offsetNode.data.matchAll(citation)) {
      if (pos.offset>=match.index && pos.offset<=match.index+match[0].length && window.getSelection()?.isCollapsed) {launch(match[1],match[0]);break;}
    }
  });
  $('quality-content').addEventListener('click',event=>{
    const button=event.target.closest('[data-view-source]'); if(button) launch(button.dataset.viewSource);
  });
}
