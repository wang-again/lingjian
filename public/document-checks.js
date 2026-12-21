import {historyView} from './decision-ui.js';
import {clauseView} from './clause-ui.js';
import {runClause} from './clause-tests.js';
import {sanitizeHtml} from './editor.js';
import {t} from './i18n.js';

const $=id=>document.getElementById(id);

export function initDocumentChecks({state,flushSave,showModal,formatDate,toast,commit,reveal}) {
  const editor=$('editor');
  let timer;
  function refresh() {
    clearTimeout(timer);
    const doc=state.doc, tests=doc?.clauseTests || [];
    $('recording-status').hidden=!doc?.history?.some(item=>item.recording);
    $('clause-count').hidden=!tests.length;
    $('clause-count').textContent=String(tests.length);
    const status=$('clause-status');
    status.hidden=true;
    if (!tests.length) return;
    timer=setTimeout(()=>{
      if (state.doc!==doc) return;
      const source=editor.textContent;
      const pending=tests.filter(item=>runClause(item,source).status!=='pass').length;
      status.hidden=!pending;
      status.textContent=t`${pending} 条待复核`;
    },250);
  }
  async function open(kind,selection) {
    const doc=state.doc;
    if (!doc || state.busy) return;
    try { await flushSave(); }
    catch(error) { toast(error.message,true);return; }
    if (state.busy || doc!==state.doc || doc._dirty || (selection && selection.html!==editor.innerHTML)) return;
    const revision=doc.revision;
    function show(content){
      showModal('',`<div class="doc-checks">${content}<p id="checks-error" role="alert"></p></div>`);
    }
    const back=()=>open(kind);
    async function save(changes,message,next) {
      if (state.busy) return;
      try {
        await commit(doc,revision,changes);
        $('modal').close();
        refresh();
        toast(message);
        if (next) await next();
      } catch (error) {
        if ($('modal').open && $('checks-error')) {
          $('checks-error').textContent=error.message;
          $('checks-error').scrollIntoView({block:'nearest'});
        } else toast(error.message,true);
      }
    }
    const restore=item=>save({title:item.title,html:sanitizeHtml(item.html),restoreHistoryId:item.id,snapshot:t('恢复版本前')},t('已恢复版本，恢复前的正文也已保留'));
    const args={doc,editor,show,save,back,restore,reveal,formatDate};
    if (kind==='history') historyView(args);
    else clauseView(args,selection);
  }
  $('history-button').onclick=$('recording-status').onclick=()=>open('history');
  $('clause-list').onclick=$('clause-status').onclick=()=>open('clauses');
  return {refresh,trial:fragment=>open('clauses',fragment)};
}
