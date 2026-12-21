import {escapeHtml as e} from './editor.js';
import {t,uiHtml} from './i18n.js';
import {parseClause,runClause,fires,validateTests} from './clause-tests.js';
import {rangeAt} from './annotations.js';

const $=id=>document.getElementById(id);
const outcome=value=>value===null?t('无法判定'):value?t('触发'):t('不触发');
const statuses=()=>({lost:t('需重新定位或确认条件'),failed:t('结果变化'),changed:t('条款已改，案例仍通过'),pass:t('案例通过')});
const help=()=>uiHtml('<p class="check-note">选中含一个数值条件的完整条款，例如「单笔采购超过 5000 元需要审批」。仅比较数值条件，不判断其他例外或审批结论。</p>');

export function clauseView({doc,editor,show,save,back,reveal},selection) {
  const tests=doc.clauseTests || [], source=editor.textContent;
  const reports=tests.map(test=>runClause(test,source));
  if (selection) {
    const quote=selection.range.toString();
    const rule=parseClause(quote);
    const prefix=document.createRange();
    prefix.selectNodeContents(editor);
    prefix.setEnd(selection.range.startContainer,selection.range.startOffset);
    const start=prefix.toString().length;
    const test={id:crypto.randomUUID(),quote,prefix:source.slice(Math.max(0,start-40),start),suffix:source.slice(start+quote.length,start+quote.length+40)};
    if (selection.rich || !rule || selection.range.cloneContents().querySelector('br,div,p,li,h1,h2,h3,h4,blockquote,pre')
      || /(?:不|未|非|没|没有|不得|约|not|no)\s*$/iu.test(test.prefix) || /^[0-9.%％]/.test(test.suffix)) {
      show(uiHtml`<h2>无法识别单一条件</h2>${help()}<p class="check-note">暂不支持多个阈值、模糊范围、跨段落或超过 800 字的选区。</p>`);
      return;
    }
    const existing=reports.findIndex(r=>r.offset===start && r.quote===quote && r.rule);
    if (existing!==-1) return edit(tests[existing],reports[existing].quote);
    test.cases=rule.samples.map(value=>({value,expected:fires(rule,value)}));
    if (runClause(test,source).status==='lost') {
      show(uiHtml`<h2>无法唯一定位条款</h2><p class="check-note">请选取包含更多上下文的完整句子。</p>`);
      return;
    }
    return edit(test,quote);
  }
  const rows=tests.map((item,i)=>{
    const r=reports[i];
    return uiHtml`<section class="case-record">
      <strong class="${r.status==='pass'?'check-ok':'check-warning'}">${statuses()[r.status]}</strong>
      <div>${e(item.name)} · ${e(r.rule?r.quote:item.quote)}</div>
      <small>${e(item.note)}</small>
      ${r.status==='lost'?uiHtml('<small>原句或上下文已变。请重新框选，核实后再删除旧案例。</small>'):r.status==='pass'?'':uiHtml`<small>${t('上次确认')} · ${e(item.quote)}</small>`}
      ${r.results?.filter(c=>c.expected!==c.actual).map(c=>`<div class="case-change">${e(c.value)}${e(r.rule.unit)} · ${outcome(c.expected)} → ${outcome(c.actual)}</div>`).join('') || ''}
      <div class="check-actions">
        ${r.rule?uiHtml('<button class="secondary compact" data-locate>定位</button><button class="secondary compact" data-edit>查看案例</button>'):''}
        <button class="text-button" data-delete>删除</button>
      </div></section>`;
  }).join('');
  show(uiHtml`<h2>条款案例</h2>${help()}<div class="check-actions"><button class="secondary" id="case-run">全部复测</button><button class="secondary" id="case-download">导出结果</button></div><p role="status">${reports.filter(r=>r.status==='pass').length} / ${reports.length} 通过</p><div class="decision-list" id="case-list">${rows||uiHtml('<p class="check-note">还没有案例。选中文字后点击「试跑条款」。</p>')}</div>`);
  $('case-run').onclick=back;
  $('case-download').onclick=()=>{
    const lines=tests.map((test,i)=>{
      const r=reports[i];
      return [test.name || test.quote,test.note,statuses()[r.status],test.quote,r.quote,
        ...(r.results || []).map(c=>c.value+r.rule.unit+'  '+outcome(c.expected)+' → '+outcome(c.actual))].filter(Boolean).join('\n');
    });
    const link=document.createElement('a');
    link.href=URL.createObjectURL(new Blob([lines.join('\n\n')],{type:'text/plain;charset=utf-8'}));
    link.download='条款验证.txt'; link.click(); setTimeout(()=>URL.revokeObjectURL(link.href),30000);
  };
  Array.from($('case-list').querySelectorAll('section')).forEach((row,i)=>{
    const r=reports[i], item=tests[i];
    if (r.rule) {
      row.querySelector('[data-edit]').onclick=()=>edit(item,r.quote);
      row.querySelector('[data-locate]').onclick=()=>{
        $('modal').close();
        reveal();
        const range=rangeAt(editor,r.offset,r.quote.length);
        if (!range || range.toString()!==r.quote) return;
        editor.focus({preventScroll:true});
        const sel=window.getSelection(); sel.removeAllRanges();sel.addRange(range);
        const scroller=$('paper-scroll');
        scroller.scrollBy({top:range.getBoundingClientRect().top-scroller.getBoundingClientRect().top-80,behavior:'instant'});
      };
    }
    row.querySelector('[data-delete]').onclick=event=>{
      const button=event.currentTarget;
      button.textContent=t('确认删除案例');
      button.onclick=()=>save({clauseTests:tests.filter(x=>x!==item)},t('案例已删除'),back);
    };
  });

  function edit(test,quote) {
    const rule=parseClause(quote), cases=test.cases.map(c=>({...c}));
    const exists=tests.some(t=>t.id===test.id);
    show(uiHtml`<h2>试跑条款</h2>
      <label>案例名称<input id="case-name" maxlength="60" value="${e(test.name)}"></label>
      <label>说明<input id="case-note" maxlength="300" value="${e(test.note)}"></label>
      <div class="case-quote">${e(rule.before)}<mark>${e(rule.phrase)}</mark>${e(rule.after)}</div>
      <p class="check-note">${t('触发条件')} · ${e(rule.op)} ${rule.value}${e(rule.unit)} · ${t('仅测试数值边界')}</p>
      <label class="trial-input">试改用词（不写入正文）<select id="try-op">${['>','>=','<','<=','='].map(op=>`<option ${op===rule.op?'selected':''} value="${e(op)}">${e(op)} · ${t(({'>':'超过','>=':'至少','<':'小于','<=':'至多','=':'等于'})[op])}</option>`).join('')}</select></label>
      <div class="case-grid case-head"><span>数值</span><span>预期</span><span>正文</span><span>试改</span></div>
      <div id="case-rows"></div>
      <div class="check-actions"><button class="text-button" id="case-add">＋ 添加案例</button><small id="case-summary" aria-live="polite"></small></div>
      <p class="check-note">新案例默认按正文计算预期。请按真实意图核对，保存后改稿会自动复测。</p>
      <div class="check-actions"><button class="secondary" id="case-back">条款案例</button><button class="primary" id="case-save">${exists?t('更新案例'):t('保存案例')}</button></div>`);
    const holder=$('case-rows');
    function draw() {
      holder.innerHTML=cases.map((c,i)=>uiHtml`<div class="case-grid">
        <input type="number" step="any" aria-label="测试数值" value="${c.value??''}" required>
        <select aria-label="预期结果"><option value="1">触发</option><option value="0" ${!c.expected?'selected':''}>不触发</option></select>
        <span></span><span></span><button type="button" class="text-button" aria-label="移除案例" ${cases.length===1?'disabled':''}>×</button>
      </div>`).join('');
      Array.from(holder.children).forEach((row,i)=>{
        const input=row.querySelector('input'), select=row.querySelector('select');
        input.oninput=()=>{
          cases[i].value=input.valueAsNumber;
          if (cases[i].auto) {
            cases[i].expected=!!fires(rule,cases[i].value);
            select.value=cases[i].expected?'1':'0';
          }
          update();
        };
        select.onchange=()=>{cases[i].auto=false;cases[i].expected=select.value==='1';update()};
        row.querySelector('button').onclick=()=>{cases.splice(i,1);draw()};
      });
      $('case-add').disabled=cases.length>=15;
      update();
    }
    function update(){
      let failed=0,changed=0;
      cases.forEach((c,i)=>{
        const actual=fires(rule,c.value), trial=fires({op:$('try-op').value,value:rule.value},c.value);
        const [a,b]=holder.children[i].querySelectorAll('span');
        a.textContent=outcome(actual);b.textContent=outcome(trial);
        a.className=actual===c.expected?'check-ok':'check-warning';
        b.className=actual===trial?'':'check-warning';
        if (actual!==c.expected) failed++;
        if (trial!==actual) changed++;
      });
      $('case-summary').textContent=t`正文不符 ${failed} · 试改变化 ${changed}`;
    }
    $('try-op').onchange=update;
    $('case-back').onclick=back;
    $('case-add').onclick=()=>{cases.push({value:null,expected:false,auto:true});draw();holder.lastElementChild.querySelector('input').focus()};
    $('case-save').onclick=()=>{
      const next={...test,name:$('case-name').value.trim(),note:$('case-note').value.trim(),quote,cases};
      const all=validateTests(exists?tests.map(x=>x.id===test.id?next:x):tests.concat(next));
      if (!all) { $('checks-error').textContent=t('数值须完整、不重复，绝对值不超过一万亿。每篇最多保存 30 条。');return; }
      save({clauseTests:all},t('已保存案例，改稿后自动复测'),back);
    };
    draw();
  }
}
