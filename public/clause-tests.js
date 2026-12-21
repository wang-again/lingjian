// One explicit numeric boundary. A match means the condition fires, not that
// the rest of a policy has been interpreted or that an action is authorized.
const operators = {
  '>=':['大于等于','大于或等于','不低于','不少于','不小于','至少','达到','年满','满','≥','>=','at least'],
  '<=':['小于等于','小于或等于','不高于','不超过','不大于','至多','最多','≤','<=','at most'],
  '>':['超过','高于','大于','多于','>','more than','greater than'],
  '<':['小于','少于','低于','不足','未满','<','less than'],
  '=':['等于','恰好','为','＝','=','exactly']
};
const lookup = new Map(Object.entries(operators).flatMap(([op,words])=>words.map(word=>[word,op])));
const number = '-?(?:\\d{1,3}(?:,\\d{3}){1,4}|\\d{1,13})(?:\\.\\d{1,6})?';
const alternatives = [...lookup.keys()].sort((a,b)=>b.length-a.length).join('|');
const boundary = new RegExp('('+alternatives+')\\s*('+number+')|('+number+')(\\s*(?:万元|元|人|次|天|岁|%|％|件|名|个|小时)?\\s*)(以上|以下)','giu');
const validNumber = n=>Number.isFinite(n) && Math.abs(n)<=1e12;
const normalize = text=>text.replaceAll('\u00a0',' ');

export function parseClause(text) {
  if (typeof text!=='string' || !text.trim() || text.length>800 || /[\r\n]/.test(text)) return null;
  const matches = [...text.matchAll(boundary)];
  if (matches.length!==1) return null;
  const [match] = matches;
  const [phrase,word,first,second,unit,suffix] = match;
  const before = text.slice(0,match.index), after = text.slice(match.index+phrase.length);
  // Avoid silently interpreting compound, approximate, negated or malformed comparisons.
  if (/[0-9０-９]/.test(before+after) || /(?:不|未|非|没|没有|不得|严禁|并非|约|[<>≤≥=＝]|not|no)\s*$/iu.test(before)
      || /^(?:[.，,]\d|[~～\-–—]|左右|上下)/.test(after.trim())
      || /(?:左右|大约|约为|以上|以下|以内|以外|不含|不包括|且|或|除外|unless|\band\b|\bor\b)/iu.test(before+after)
      || /^\s*(?:万元|元|人|次|天|岁|%|％|件|名|个|小时)?\s*(?:以内|以上|以下|左右|上下|至|到)/.test(after)) return null;
  const raw = (first || second).replaceAll(',','');
  const value = Number(raw), digits = raw.split('.')[1]?.length || 0;
  if (!validNumber(value) || digits>6 || !Number.isSafeInteger(Math.round(value * 10**digits))) return null;
  const op = suffix ? (suffix==='以上'?'>=':'<=') : lookup.get(word.toLowerCase());
  const tail = (unit || '')+after;
  return {op,value,phrase,before,after,unit:tail.trim().match(/^(?:万元|元|人|次|天|岁|%|％|件|名|个|小时)/)?.[0] || '',
    subject:normalize(before.trim()), outcome:normalize(tail.trim()),
    samples:[-1,0,1].map(i=>Number((value+i/10**digits).toFixed(digits))).filter(validNumber)};
}

export function fires(rule, n) {
  if (!rule || !validNumber(n)) return null;
  switch(rule.op) {
    case '>': return n>rule.value;
    case '>=': return n>=rule.value;
    case '<': return n<rule.value;
    case '<=': return n<=rule.value;
    case '=': return n===rule.value;
    default: return null;
  }
}

export function validateTests(tests) {
  if (!Array.isArray(tests) || tests.length>30) return null;
  const out=[], ids=new Set();
  for (const item of tests) {
    if (!item || typeof item.id!=='string' || !/^[a-zA-Z0-9-]{1,80}$/.test(item.id) || ids.has(item.id)
        || !parseClause(item.quote) || ![item.prefix,item.suffix].every(s=>typeof s==='string' && s.length<=40)
        || !Array.isArray(item.cases) || !item.cases.length || item.cases.length>15
        || !item.cases.every(c=>c && validNumber(c.value) && typeof c.expected==='boolean')
        || new Set(item.cases.map(c=>c.value)).size!==item.cases.length) return null;
    ids.add(item.id);
    if (['name','note'].some(key=>item[key]!=null && (typeof item[key]!=='string' || item[key].length>(key==='name'?60:300)))) return null;
    out.push({id:item.id,...(item.name?{name:item.name}:{}),...(item.note?{note:item.note}:{}),quote:item.quote,prefix:item.prefix,suffix:item.suffix,cases:item.cases.map(({value,expected})=>({value,expected}))});
  }
  return out;
}

// Prefer both original anchors, especially when two paragraphs repeat a condition.
function anchoredClause(test,source) {
  const prefix = test.prefix, suffix = test.suffix;
  const start = prefix ? source.indexOf(prefix) + prefix.length : 0;
  let quote=null,offset=-1;
  if (prefix && start<prefix.length) return null;
  let end=-1;
  for (let pos=start;pos<=source.length;) {
    if (suffix && end<pos) {
      end=source.indexOf(suffix,pos);
      if (end<0) break;
    } else if (!suffix) {
      const stop=/[。！？]$/.test(test.quote) ? source.indexOf(test.quote.at(-1),pos) : -1;
      end=stop<0 ? source.length : stop+1;
    }
    if (end>=pos && end-pos<=800) {
      if (quote!==null) return null;
      offset=pos;
      quote=source.slice(pos,end);
    }
    if (!prefix) break;
    const next=source.indexOf(prefix,pos-prefix.length+1);
    if (next<0) break;
    pos=next+prefix.length;
  }
  if (quote && source.indexOf(quote)!==source.lastIndexOf(quote) && !prefix && !suffix) return null;
  return quote ? {quote,offset} : null;
}

// If adjacent paragraphs changed, require a unique subject and the same
// complete sentence ending. Never reattach by just a number or a partial word.
function bySubject(original,source) {
  const subject=original.before;
  if (original.subject.length<2 || !/[。！？.!?]$/.test(original.after)) return null;
  const offset=source.indexOf(subject);
  if (offset<0 || offset!==source.lastIndexOf(subject)) return null;
  const end=source.indexOf(original.after,offset+subject.length);
  if (end<0 || end+original.after.length-offset>800) return null;
  return {offset,quote:source.slice(offset,end+original.after.length)};
}

export function runClause(test, source) {
  const original=parseClause(test.quote);
  if (!original) return {status:'lost'};
  const located=anchoredClause(test,source);
  for (const candidate of [located,bySubject(original,source)]) {
    if (!candidate) continue;
    const {quote,offset}=candidate;
    const rule=parseClause(quote);
    if (!rule || rule.subject!==original.subject || rule.outcome!==original.outcome) continue;
    if (/(?:不|未|非|没|没有|不得|约|not|no)\s*$/iu.test(source.slice(Math.max(0,offset-16),offset))) continue;
    const results = test.cases.map(c=>({...c,actual:fires(rule,c.value)}));
    const failed=results.filter(r=>r.actual!==r.expected).length;
    return {quote,offset,rule,results,failed,status:failed?'failed':quote!==test.quote?'changed':'pass'};
  }
  return {status:'lost'};
}
