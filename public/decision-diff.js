import {diffWords} from './selection-review.js';
import {sanitizeHtml} from './editor.js';

// Split long, sparse edits at a shared, unique stretch of unchanged text.
// Do not feed a whole document to the quadratic word diff.
function changes(a,b,base=0,depth=0) {
  if (a===b) return [];
  if (Math.max(a.length,b.length)>900) {
    let start=0,end=0;
    while (start<a.length && a[start]===b[start]) start++;
    while (end<Math.min(a.length,b.length)-start && a[a.length-end-1]===b[b.length-end-1]) end++;
    start=Math.max(0,start-20); end=Math.max(0,end-20);
    while (start && /[0-9a-zA-Z\uDC00-\uDFFF]/.test(a[start])) start--;
    if (end && /[\uD800-\uDBFF]/.test(a[a.length-end-1])) end--;
    a=a.slice(start,a.length-end); b=b.slice(start,b.length-end); base+=start;
    if (Math.max(a.length,b.length)>900) {
      if (depth>=9) return null;
      for (const ratio of [.5,.3,.7,.15,.85]) {
        const i=Math.floor(a.length*ratio), part=a.slice(i,i+28);
        if (part.length<28 || i===0 || a.indexOf(part)!==i || a.lastIndexOf(part)!==i) continue;
        const j=b.indexOf(part);
        if (j<0 || j!==b.lastIndexOf(part)) continue;
        const left=changes(a.slice(0,i),b.slice(0,j),base,depth+1);
        const right=changes(a.slice(i+28),b.slice(j+28),base+i+28,depth+1);
        return left && right ? left.concat(right) : null;
      }
      return null;
    }
  }
  if (a.length*b.length>250000) return null;
  let pos=base, pending;
  const edits=[];
  for (const part of diffWords(a,b)) {
    if (part.type==='same') { pos+=part.text.length; pending=null; continue; }
    if (!pending) { pending={pos,from:'',to:''}; edits.push(pending); }
    if (part.type==='del') { pending.from+=part.text; pos+=part.text.length; }
    else pending.to+=part.text;
  }
  return edits;
}

// Two edits against the same base: reverse the chosen change and replay only
// disjoint later changes. A later replacement inside the target needs a choice.
export function planUndo(before,after,current) {
  const inverse=changes(after,before);
  if (!inverse || inverse.length>80) return null;
  if (!inverse.length) return [];
  const later=changes(after,current);
  if (!later || later.length>300) return null;
  return inverse.map(edit=>{
    const end=edit.pos+edit.from.length;
    let pos=edit.pos,length=edit.from.length,conflict=false;
    for (const mod of later) {
      const last=mod.pos+mod.from.length;
      if (last<edit.pos || (last===edit.pos && mod.from.length)) {
        pos+=mod.to.length-mod.from.length;
      } else if (mod.pos>end || (mod.pos===end && mod.from.length && edit.from.length)) {
        break;
      } else if (mod.pos>=edit.pos && last<=end) {
        length+=mod.to.length-mod.from.length; conflict=true;
      } else return {...edit,blocked:true};
    }
    const now=current.slice(pos,pos+length);
    const left=current.slice(Math.max(0,pos-18),pos),right=current.slice(pos+length,pos+length+18);
    const context=left+now+right;
    const duplicate=!context || current.indexOf(context)!==current.lastIndexOf(context);
    const blocked=duplicate || /[\r\n]/.test(now+edit.from+edit.to) || (!conflict && now!==edit.from)
      || Math.max(length,edit.to.length,edit.from.length)>400;
    return {...edit,pos,now,left,right,blocked,conflict,restored:now===edit.to};
  });
}

// Use a detached copy. Block and inline boundaries must never be erased by a text reversal.
function readBody(html) {
  const root=document.createElement('div');
  root.innerHTML=sanitizeHtml(html);
  const nodes=[];
  let text='';
  function walk(node) {
    if (node.nodeType===3) {
      if (node.length) nodes.push({node,start:text.length,end:text.length+node.length});
      text+=node.data;
      return;
    }
    const block=/^(P|DIV|LI|BR|IMG|HR|PRE|H[1-6]|TD|TH|BLOCKQUOTE)$/.test(node.tagName);
    if (block) text+='\n';
    for (const child of node.childNodes) walk(child);
    if (block) text+='\n';
  }
  for (const node of root.childNodes) walk(node);
  return {root,nodes,text};
}

export function prepareUndo(snapshot,doc) {
  const {from,remove,insert,title}=snapshot.decision;
  const after=snapshot.html.slice(0,from)+insert+snapshot.html.slice(from+remove);
  const body=readBody(doc.html);
  const patches=planUndo(readBody(snapshot.html).text,readBody(after).text,body.text);
  const titles=planUndo(snapshot.title,title,doc.title);
  if (!patches || !titles) return null;
  for (const patch of patches) {
    if (patch.blocked) continue;
    const matches=body.nodes.filter(n=>patch.pos>=n.start && patch.pos+patch.now.length<=n.end);
    if (matches.length!==1) patch.blocked=true;
    else patch.location=matches[0];
  }
  return [...titles.map(p=>({...p,title:true})),...patches];
}

// Include adjacent decisions in every excerpt, so two edits in the same
// sentence never display mutually inconsistent versions of that sentence.
export function undoContext(items,p) {
  let left=p.left.split('\n').at(-1),right=p.right.split('\n')[0];
  const start=p.pos-left.length, end=p.pos+p.now.length;
  const stop=end+right.length;
  for (const other of items.slice().reverse()) {
    if (other===p || other.title!==p.title || typeof other.replacement!=='string') continue;
    const from=other.pos, to=from+other.now.length;
    if (from>=start && to<=p.pos) {
      left=left.slice(0,from-start)+other.replacement+left.slice(to-start);
    } else if (from>=end && to<=stop) {
      right=right.slice(0,from-end)+other.replacement+right.slice(to-end);
    }
  }
  return {left,right};
}

export function applyUndo(doc,items) {
  const body=readBody(doc.html);
  let title=doc.title;
  const chosen=items.filter(p=>!p.blocked && !p.restored && typeof p.replacement==='string' && p.replacement!==p.now);
  for (const titleOnly of [true,false]) {
    let limit=Infinity;
    for (const p of chosen.filter(x=>!!x.title===titleOnly).sort((a,b)=>b.pos-a.pos)) {
      const end=p.pos+p.now.length;
      if (end>limit || (titleOnly?title:body.text).slice(p.pos,end)!==p.now) return null;
      limit=p.pos;
      if (titleOnly) title=title.slice(0,p.pos)+p.replacement+title.slice(end);
      else {
        const loc=body.nodes.find(n=>n.start===p.location.start && n.end===p.location.end);
        if (!loc) return null;
        loc.node.replaceData(p.pos-loc.start,p.now.length,p.replacement);
      }
    }
  }
  if (!title.trim() || title.length>200 || !chosen.length) return null;
  return {html:body.root.innerHTML,title};
}
