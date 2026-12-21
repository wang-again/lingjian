import { t } from './i18n.js';
import { captureFragment, fragmentResultHtml, fragmentIsCurrent } from './fragments.js';

const byId = id => document.getElementById(id);

function place(panel, range) {
  const anchor = range.getBoundingClientRect();
  const inset = 10;
  const left = Math.max(inset, Math.min(anchor.left, innerWidth - panel.offsetWidth - inset));
  const below = anchor.bottom + 6;
  const top = below + panel.offsetHeight <= innerHeight - inset ? below
    : Math.max(inset, Math.min(anchor.top, innerHeight) - panel.offsetHeight - 6);
  panel.style.left = left + 'px';
  panel.style.top = top + 'px';
}

export function bindSelectionTools(editor, currentId, submit, trial) {
  const tools = byId('selection-tools'), form = byId('selection-form');
  const instruction = byId('selection-instruction');
  let fragment;
  function show() {
    if (!editor.isContentEditable || !currentId()) return;
    fragment = captureFragment(editor, window.getSelection(), currentId());
    if (!fragment) { tools.hidePopover(); return; }
    byId('selection-actions').hidden = false;
    form.hidden = true;
    instruction.value = '';
    tools.showPopover();
    place(tools, fragment.range);
  }
  editor.addEventListener('pointerup', event => { if (event.button === 0) show(); });
  editor.addEventListener('keyup', event => { if (event.key === 'Shift') show(); });
  editor.addEventListener('input', () => tools.hidePopover());
  editor.addEventListener('contextmenu', () => tools.hidePopover());
  function reposition() {
    if (!tools.matches(':popover-open')) return;
    const rect = fragment.range.getBoundingClientRect(), viewport = byId('paper-scroll').getBoundingClientRect();
    if (!rect.height || rect.bottom < viewport.top || rect.top > viewport.bottom) tools.hidePopover();
    else place(tools, fragment.range);
  }
  byId('paper-scroll').addEventListener('scroll', reposition);
  window.addEventListener('resize', reposition);
  byId('selection-rewrite').onclick = () => {
    byId('selection-actions').hidden = true;
    form.hidden = false;
    byId('selection-scope').textContent = t`所选片段 · ${fragment.range.toString().length} 字`;
    place(tools, fragment.range);
    instruction.focus({preventScroll:true});
  };
  byId('selection-clause').onclick = () => {
    tools.hidePopover();
    if (fragmentIsCurrent(editor,fragment,currentId())) trial(fragment);
  };
  byId('selection-comment').onclick = () => {
    tools.hidePopover();
    if (!fragmentIsCurrent(editor, fragment, currentId())) return;
    editor.focus({preventScroll:true});
    const selection = window.getSelection();
    selection.removeAllRanges();
    selection.addRange(fragment.range.cloneRange());
    byId('add-annotation').click();
  };
  form.onsubmit = event => {
    event.preventDefault();
    if (!instruction.value.trim()) { instruction.focus(); return; }
    tools.hidePopover();
    submit(fragment, instruction.value.trim());
  };
  instruction.onkeydown = event => {
    if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
      event.preventDefault();
      form.requestSubmit();
    }
  };
}

// Preserve unchanged words across multiple edits without allocating an unbounded matrix.
export function diffWords(before, after) {
  const tokenize = text => text.match(/[\p{Script=Han}]|[a-zA-Z0-9]+|\s+|[^\s]/gu) || [];
  const a = tokenize(before), b = tokenize(after);
  let start = 0, endA = a.length, endB = b.length;
  while (start < endA && start < endB && a[start] === b[start]) start++;
  while (endA > start && endB > start && a[endA-1] === b[endB-1]) { endA--; endB--; }
  const chunks = [];
  function add(type, text) {
    if (!text) return;
    if (chunks.at(-1)?.type === type) chunks.at(-1).text += text;
    else chunks.push({type, text});
  }
  add('same', a.slice(0,start).join(''));
  const rows = endA-start+1, cols = endB-start+1;
  if (rows * cols > 250000) {
    add('del',a.slice(start,endA).join(''));
    add('ins',b.slice(start,endB).join(''));
  } else {
    const lcs = new Uint32Array(rows*cols);
    for (let i=rows-2; i>=0; i--) {
      for (let j=cols-2; j>=0; j--) {
        const k=i*cols+j;
        lcs[k]=a[start+i]===b[start+j] ? lcs[k+cols+1]+1 : Math.max(lcs[k+cols],lcs[k+1]);
      }
    }
    let i=0, j=0;
    while (i<rows-1 || j<cols-1) {
      if (i<rows-1 && j<cols-1 && a[start+i]===b[start+j]) { add('same',a[start+i++]); j++; }
      else if (i<rows-1 && (j===cols-1 || lcs[(i+1)*cols+j]>=lcs[i*cols+j+1])) add('del',a[start+i++]);
      else add('ins',b[start+j++]);
    }
  }
  add('same',a.slice(endA).join(''));
  return chunks;
}

export function reviewRewrite(fragment, text, signal) {
  if (signal.aborted) return Promise.resolve(false);
  const dialog = byId('rewrite-review'), before = byId('rewrite-before'), after = byId('rewrite-after');
  before.replaceChildren(); after.replaceChildren();
  if (fragment.rich) {
    before.innerHTML = fragment.selectedHtml;
    after.innerHTML = fragmentResultHtml(text, fragment);
  } else {
    for (const change of diffWords(fragment.range.toString(),text)) {
      if (change.type === 'same') { before.append(change.text); after.append(change.text); }
      else {
        const word = document.createElement(change.type);
        word.textContent = change.text;
        (change.type === 'del' ? before : after).append(word);
      }
    }
  }
  dialog.returnValue = 'keep';
  dialog.showModal();
  const position = () => place(dialog, fragment.range);
  position();
  window.addEventListener('resize',position);
  return new Promise(resolve => {
    const abort = () => dialog.close('keep');
    signal.addEventListener('abort',abort,{once:true});
    dialog.addEventListener('close',() => {
      signal.removeEventListener('abort',abort);
      window.removeEventListener('resize',position);
      resolve(!signal.aborted && dialog.returnValue === 'apply');
    },{once:true});
  });
}
