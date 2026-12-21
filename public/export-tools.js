import {docxContent,escapeHtml as e} from './editor.js';
import {t,uiHtml} from './i18n.js';

const $=id=>document.getElementById(id);
const faces=['宋体','黑体','仿宋','微软雅黑','等线','楷体'];
const choices=values=>values.map(([id,label])=>'<option value="'+e(id)+'">'+e(t(label))+'</option>').join('');
const extras=[['word','正文 Word'],['ledger','引用依据 Excel'],['changes','修改记录 Word'],['report','交付检查 Word'],['pending','待确认事项'],['pdf','正文 PDF'],['reportPdf','交付检查 PDF']];
const toggles=[['landscape','横向'],['numbering','标题编号'],['cover','独立封面'],['toc','目录域'],['pages','页码'],['indent','首行缩进']];

export function mountExportTools({state,api,download,flushSave,filename,inspect}) {
  const doc=state.doc;
  const panel=document.createElement('section');
  panel.className='toolbox';
  const fontOptions=choices([['','跟随预设'],...faces.map(face=>[face,face])]);
  panel.innerHTML=uiHtml`<div class="tool-status" id="preflight" role="status">正在检查交付内容…</div>
    <div class="tool-actions"><button class="text-button" id="export-inspect">查看问题</button>
    <button class="text-button" id="export-check">重新检查</button></div>
    <details><summary>Word 排版与分页预览</summary>
      <div class="tool-grid"><label>排版预设<select id="style-preset">${choices([['office','通用办公'],['formal','正式公文'],['technical','技术方案'],['application','项目申报'],['product','产品文档']])}</select></label>
      <label>纸张<select id="style-paper"><option value="a4">A4</option><option value="letter">Letter</option></select></label>
      <label>正文字体<select id="style-font">${fontOptions}</select></label><label>标题字体<select id="style-heading">${fontOptions}</select></label>
      <label>正文磅数<input id="style-size" type="number" min="8" max="22" step="0.5"></label>
      <label>一级标题磅数<input id="style-headSize" type="number" min="12" max="32" step="0.5"></label>
      <label>行距倍数<input type="number" id="style-line" min="1" max="2.5" step=".05"></label>
      <label>段后磅数<input type="number" id="style-after" min="0" max="25"></label>
      <label>页边距（毫米）<input type="number" min="13" max="42" id="style-margin"></label>
      <label>页眉<input id="style-header" maxlength="150"></label>
      <label>页脚<input id="style-footer" maxlength="150"></label></div>
      <div class="tool-actions">${toggles.map(([key,label])=>'<label><input type="checkbox" id="style-'+key+'" '+(key==='pages'?'checked':'')+'> '+t(label)+'</label>').join('')}</div>
      <small>留空沿用预设。目录请在 Word 更新域。分页预览需要 LibreOffice 和 Python 文档依赖。独立打印使用编辑器样式。</small>
      <div class="tool-actions"><label>起始页<input type="number" id="preview-from" min="1" value="1"></label><button class="secondary" id="preview-editor">分页预览</button></div>
      <div id="editor-pages"></div>
    </details>
    <details><summary>下载交付包</summary><small>请核对勾选项，修改记录可能包含修改前原文，引用清单包含资料摘录。PDF 依赖 LibreOffice。</small>
      <div class="tool-grid">${extras.map(([key,label])=>'<label><input type="checkbox" data-bundle="'+key+'" '+(['word','report','pending'].includes(key)?'checked':'')+'> '+t(label)+'</label>').join('')}</div>
      <button class="primary" id="bundle-download">生成 ZIP</button></details>
    <p id="export-error" role="alert"></p>`;
  document.querySelector('.export-options').before(panel);
  $('style-preset').onchange=()=>{ $('style-indent').checked=$('style-preset').value==='formal'; };
  function style() {
    const result={};
    for(const key of ['preset','paper','font','heading','header','footer']) result[key]=$('style-'+key).value;
    for(const [key,m] of Object.entries({size:2,headSize:2,line:240,after:20,margin:1440/25.4})) {
      const input=$('style-'+key);
      if (!input.reportValidity()) throw Error(t('请检查排版参数。'));
      if (input.value) result[key]=Math.round(Number(input.value)*m);
    }
    for(const [key] of toggles) result[key]=$('style-'+key).checked;
    return result;
  }
  const active=()=>panel.isConnected && $('modal').open && state.doc===doc;
  let report,checking,stamp=0;
  async function check() {
    const status=panel.querySelector('#preflight'), token=++stamp;
    report=null;
    try {
      await flushSave();
      if (!active()) return;
      const result=await api('/api/documents/'+doc.id+'/delivery-check',{method:'POST',body:{revision:doc.revision}});
      if (!active() || token!==stamp || doc.revision!==result.forRevision) return;
      doc.evidence={...result.evidence,forRevision:result.forRevision};
      doc.delivery=report=result.report;
      status.dataset.grade=report.grade;
      status.textContent=report.gradeLabel+' · '+report.score+'/100 · '+report.summary;
    } catch(error) {if(token!==stamp)return;report=null;status.textContent=t('未完成检查')+' · '+error.message;}
  }
  async function ready() {
    await checking;
    if (!active()) return false;
    if (report?.forRevision!==doc.revision) await (checking=check());
    return active() && (report?.grade==='ready' || confirm(t('仍有待核对事项或未完成检查，仍然导出？')));
  }
  checking=check();
  $('export-check').onclick=()=>{checking=check();};
  $('export-inspect').onclick=()=>{ $('modal').close();inspect(); };
  panel.addEventListener('input',()=>{ $('editor-pages').replaceChildren(); });
  async function run(preview,button) {
    const error=$('export-error');
    error.textContent='';button.disabled=true;
    try {
      await flushSave();
      if (!active() || (!preview && !await ready())) return;
      const parts=[...panel.querySelectorAll('[data-bundle]:checked')].map(el=>el.dataset.bundle);
      const body={title:doc.title,documentId:doc.id,revision:doc.revision,style:style(),parts,start:Number($('preview-from').value),...await docxContent($('editor'))};
      if(!active()) return;
      const result=await api('/api/export/'+(preview?'preview':'bundle'),{method:'POST',raw:!preview,body});
      if(!active()) return;
      if (preview && JSON.stringify(style())!==JSON.stringify(body.style)) throw Error(t('请重新预览。'));
      if(!preview) { download(await result.blob(),filename(doc.title)+'_交付包.zip');return; }
      $('editor-pages').innerHTML='<p>'+result.total+' '+t('页')+'</p>'+result.pages.map(page=>'<details open><summary>'+page.page+' '+e((page.notes||[]).join(' · '))+'</summary><img alt="'+page.page+'" src="data:image/png;base64,'+page.png+'"></details>').join('');
      $('editor-pages').querySelectorAll('img').forEach(img=>img.onclick=()=>{img.style.width=img.style.width?'':'175%';});
    }catch(err){error.textContent=err.message;}finally{button.disabled=false;}
  }
  $('preview-editor').onclick=ev=>run(true,ev.currentTarget);
  $('bundle-download').onclick=ev=>run(false,ev.currentTarget);
  return {style,ready};
}
