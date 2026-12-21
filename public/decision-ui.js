import {escapeHtml as e} from './editor.js';
import {prepareUndo,applyUndo,undoContext} from './decision-diff.js';
import {t,uiHtml} from './i18n.js';

const $=id=>document.getElementById(id);
const actionName=item=>({write:t('AI 撰写'),rewrite:t('选区改写'),continue:t('AI 续写'),review:t('采用审阅建议')})[item.mode] || t(item.label);
const showText=text=>e(text || t('（空）'));

export function historyView({doc,formatDate,show,save,back,restore}) {
  const open=doc.history.find(h=>h.recording);
  const controls=open ? uiHtml`<div class="decision-start"><strong>正在记录</strong><span>${e(open.label)}</span>
    <div class="check-actions"><button class="secondary" id="cancel-record">取消记录，保留正文</button><button class="primary" id="finish-record">结束记录</button></div></div>` :
    uiHtml`<form class="decision-start" id="record-form"><label for="decision-name">将接下来的修改记为一件事</label>
    <div class="check-actions"><input id="decision-name" placeholder="例如：活动延期一周" maxlength="60" required><button class="primary" type="submit">开始记录</button></div></form>`;
  const rows=doc.history.map((item,i)=>uiHtml`<div class="decision-entry">
    <div><strong>${e(actionName(item))}</strong><small>${formatDate(item.at)} · ${e(item.title)}</small>
    ${item.decision?.large?uiHtml('<small>改动跨度过大，仅支持整版恢复。</small>'):''}</div>
    <div class="check-actions">${item.recording?uiHtml('<small>正在记录</small>'):`
      ${item.decision && !item.decision.large?uiHtml`<button class="secondary compact" data-preview="${i}">只撤这件事</button>`:''}
      ${uiHtml`<button class="text-button" data-restore="${e(item.id)}">恢复整版</button>`}`}</div>
    </div>`).join('');
  show(uiHtml`<h2>历史版本</h2><p class="check-note">保留最近 20 个快照。AI 修改自动记录，手动改稿可先命名，改完后在编辑器底部结束记录。</p>
    ${controls}<div class="decision-list">${rows||uiHtml('<p class="check-note">还没有历史版本。</p>')}</div>`);
  if (open) {
    $('finish-record').onclick=()=>save({decisionAction:{type:'finish',id:open.id}},t('修改已记录'),back);
    $('cancel-record').onclick=()=>save({decisionAction:{type:'cancel',id:open.id}},t('已取消记录，正文保留'));
  } else {
    $('record-form').onsubmit=event=>{
      event.preventDefault();
      const name=$('decision-name').value.trim();
      if (name) save({decisionAction:{type:'start',name}},t('正在记录，请编辑正文，完成后点击底部的「结束记录」。'));
    };
  }
  for (const button of $('modal-body').querySelectorAll('[data-preview]')) {
    button.onclick=()=>preview(doc.history[button.dataset.preview]);
  }
  for (const button of $('modal-body').querySelectorAll('[data-restore]')) {
    button.onclick=()=>{
      const item=doc.history.find(h=>h.id===button.dataset.restore);
      if (!item) return;
      show(uiHtml`<h2>恢复整版？</h2><p class="check-note">标题和全文将恢复到该快照，当前版本会先保存。</p>
        <div class="check-actions"><button id="history-back" class="secondary">返回</button>
        <button id="history-restore" class="primary">恢复整版</button></div>`);
      $('history-back').onclick=back;
      $('history-restore').onclick=()=>restore(item);
    };
  }

  function preview(item) {
    const entries=prepareUndo(item,doc);
    show(uiHtml`<h2>只撤这件事</h2><p class="check-note">${e(actionName(item))} · ${formatDate(item.at)}</p>
      <p class="check-note">仅处理选定的文字差异。图片、格式和段落结构保持现状。确认后将保存撤回前的快照。</p>
      <div class="decision-list" id="decision-diff"></div>
      <div class="check-actions"><button id="history-back" class="secondary">返回</button>
      <button class="primary" id="apply-decision">确认撤回</button></div>`);
    $('history-back').onclick=back;
    const panel=$('decision-diff'), apply=$('apply-decision');
    if (!entries?.length) {
      panel.textContent=!entries?t('差异过大，无法安全拆分，请核对历史版本。'):t('没有可单独撤回的文字改动。');
      apply.hidden=true; return;
    }
    function update() {
      let count=0,pending=0;
      for(const [i,p] of entries.entries()){
        if (p.blocked || p.restored) continue;
        const row=panel.children[i], choice=row.querySelector('select').value, custom=row.querySelector('input');
        custom.hidden=choice!=='custom';
        p.replacement=choice==='old'?p.to:choice==='custom'?custom.value:undefined;
        if (!choice || (choice==='custom' && !custom.value.trim())) pending++;
        if (p.replacement!==undefined && p.replacement!==p.now) count++;
      }
      for (const [i,p] of entries.entries()) {
        if (p.blocked || p.restored) continue;
        const row=panel.children[i], {left,right}=undoContext(entries,p);
        row.querySelector('.undo-context').innerHTML=`${e(left)}<mark>${showText(p.replacement??p.now)}</mark>${e(right)}`;
      }
      apply.disabled=!count || !!pending;
      apply.textContent=pending?t`还有 ${pending} 处待选择`:t`确认撤回 ${count} 处`;
    }
    panel.innerHTML=entries.map(p=>{
      const diff=`<del>${showText(p.from)}</del> → <b>${showText(p.to)}</b>`;
      const status=p.blocked?t('无法唯一定位或跨格式，已跳过'):p.restored?t('已经恢复'):p.conflict?t('后来又改过，请选择'):t('可撤回');
      return uiHtml`<div class="undo-entry">
        <small class="${p.blocked||p.conflict?'check-warning':''}">${p.title?t('标题'):t('正文')} · ${status}</small>
        <div>${diff}</div>
        ${p.blocked||p.restored?'':uiHtml`<div class="check-note">${t('当前文字')} · ${showText(p.now)}</div>
          <div class="check-actions"><select aria-label="处理方式">
          ${p.conflict?uiHtml('<option value="">请选择处理方式</option>'):''}
          <option value="old">恢复原文</option><option value="keep">保留现状</option><option value="custom">自行填写</option></select>
          <input hidden maxlength="400" aria-label="自行填写" value="${e(p.now)}"></div><div class="undo-context"></div>`}
        </div>`;
    }).join('');
    panel.oninput=update;
    update();
    apply.onclick=()=>{
      const result=applyUndo(doc,entries);
      if (!result) { $('checks-error').textContent=t('无法安全合并，或标题为空或过长。请核对选择。'); return; }
      save({...result,undoHistoryId:item.id,snapshot:t`撤回前：${actionName(item)}`},t`已撤回 ${entries.filter(p=>p.replacement!==undefined && p.replacement!==p.now).length} 处，原版本已保存`);
    };
  }
}
