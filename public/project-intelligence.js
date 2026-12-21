// Local comparisons only. A different expression is a review lead, never an automatic edit.
export function normalizeFacts(rows) {
  if (!Array.isArray(rows) || rows.length>40) throw Error('一个项目最多 40 个统一字段。');
  const seen=new Set();
  return rows.map(row=>{
    const result={};
    for (const [key,limit] of Object.entries({name:60,value:200,scope:200,aliases:120,basis:300})) {
      const raw=row?.[key]??'';
      if (typeof raw!=='string' || /[\r\n]/.test(raw) || raw.length>limit) throw Error('请检查字段类型或长度。');
      result[key]=raw.trim();
    }
    if (factNames(result).length>6) throw Error('每个字段最多 5 个别名。');
    if (!result.name || !result.value) throw Error('请填写字段名和确认值。');
    for (const name of factNames(result)) {
      const id=name.toLowerCase();
      if (seen.has(id)) throw Error('字段名或别名重复。');
      seen.add(id);
    }
    return result;
  });
}

export const factNames=fact=>[fact.name,...(fact.aliases||'').split(/[,，、]/).map(s=>s.trim()).filter(Boolean)];
export function expandedTerms(query,facts=[]) {
  const base=query.trim().toLowerCase(), variants=new Set(base?[base]:[]);
  for (const row of facts) {
    const names=factNames(row).map(n=>n.toLowerCase());
    if (names.some(n=>base.includes(n))) for (const name of names) variants.add(name);
  }
  const digits=base.match(/\d+(?:\.\d+)?/g);
  if (digits && digits.length===3 && /^\d{4}[年./-]\d{1,2}[月./-]\d{1,2}日?$/.test(base)) {
    const [y,m,d]=digits.map(Number);
    variants.add(y+'年'+m+'月'+d+'日');
    variants.add([y,m,d].map(v=>String(v).padStart(2,'0')).join('-'));
  }
  if (/^\d+(?:\.\d+)?万元$/.test(base)) variants.add(Number.parseFloat(base)*10000+'元');
  if (/^\d+(?:\.\d+)?元$/.test(base)) variants.add(Number.parseFloat(base)/10000+'万元');
  return [...variants];
}
export function canonicalValue(raw) {
  const value=raw.trim().normalize('NFKC');
  const date=/^(\d{4})[年./-](\d{1,2})[月./-](\d{1,2})日?$/.exec(value);
  if(date) {
    const [,y,m,d]=date.map(Number), day=new Date(Date.UTC(y,m-1,d));
    if (day.getUTCFullYear()===y && day.getUTCMonth()===m-1 && day.getUTCDate()===d) return 'date:'+day.toISOString().slice(0,10);
  }
  const num=/^([+-]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,6})?)\s*(亿元|万元|元|%|个月|天|人|个|台|套|项|GB|MB|年)$/.exec(value);
  if(!num) return 'text:'+value;
  const [integer,fraction='']=num[1].replaceAll(',','').split('.');
  const unit=num[2], multiplier=({'亿元':100000000,'万元':10000,'元':1})[unit];
  return (multiplier?'元':unit)+':'+(BigInt(integer+fraction.padEnd(6,'0'))*BigInt(multiplier||1));
}

export function compareFacts(facts,blocks,limit=100) {
  const result=[];
  const keys=facts.flatMap(fact=>factNames(fact).map(name=>({name,fact}))).sort((a,b)=>b.name.length-a.name.length);
  if (!keys.length) return result;
  const rules=keys.map(({name,fact})=>({name,fact,pattern:new RegExp('(?:^|[\\s，,；;。！？、：:])'+name.replace(/[.*+?^$()|[\]{}\\]/g,'\\$&')+'\\s*(?:[：:=]|为|是)\\s*([^。；;！？\\n\\[【]{1,240})','gu')}));
  for (const [index,block] of blocks.entries()) {
    const text=block.rows?block.rows.map(row=>row.join('：')).join('\n'):(block.text||'');
    for(const {fact,pattern} of rules) {
      for(const match of text.matchAll(pattern)) {
        const actual=match[1].trim().replace(/[，,](?!\d{3}\b).*$/,'').trim();
        if (!actual) continue;
        const scoped=!fact.scope || text.includes(fact.scope);
        const status=!scoped?'scope':canonicalValue(actual)===canonicalValue(fact.value)?'same':'different';
        result.push({field:fact.name,actual,expected:fact.value,scope:fact.scope,position:index+1,quote:match[0].trim(),status});
        if (result.length>=limit) return result;
      }
    }
  }
  return result;
}

export function sourceMatches(sources,query,facts=[]) {
  const terms=expandedTerms(query,facts);
  return sources.map(source=>{
    const lines=source.text.split(/\r\n?|\n/),hits=[];
    let title='';
    for (const [i,line] of lines.entries()) {
      if (/^(?:#{1,6}\s|第.{1,8}[章节])/.test(line)) title=line.slice(0,80);
      const lower=line.toLowerCase();
      const term=terms.find(key=>lower.includes(key));
      if (!term) continue;
      const offset=lower.indexOf(term);
      hits.push({line:i+1,title,snippet:line.slice(Math.max(0,offset-70),offset+term.length+100)});
      if (hits.length===12) break;
    }
    return {source,lines:lines.length,hits};
  });
}

export function suggestedChapters(prompt) {
  const profiles=[
    [/软件设计|系统设计|software design/i,['需求与约束','总体架构','模块设计','数据设计','接口设计','异常处理与测试','部署与维护']],
    [/操作手册|使用手册|user manual/i,['适用范围与角色','准备工作','核心操作','异常处理与恢复','常见问题']],
    [/需求分析|需求说明书/i,['业务目标','角色与场景','功能需求','数据约束','验收标准']],
    [/投标响应/,['投标范围','条款响应表','技术方案','偏差与证明材料']],
    [/验收报告/,['验收范围','验收依据','交付物清单','实测与偏差','结论与待办']],
    [/实施方案|项目方案/,['项目背景与目标','实施范围','实施步骤','进度与预算','风险与验收']]
  ];
  return profiles.find(([pattern])=>pattern.test(prompt))?.[1]||[];
}

export function planTasks(prompt,sections=[],locks={},blank=false) {
  const instruction=prompt.trim();
  if (!instruction || instruction.length>1600) throw Error('请填写 1 至 1600 字的任务要求。');
  const tasks=[];
  const checkOnly=/^(?:只|仅|请只|请仅)?(?:核对|检查|审查|审阅|比对|check\b|review\b)|不要(?:改|写)|不(?:改动|修改)正文/i.test(instruction);
  const proposed=blank && !sections.length?suggestedChapters(instruction):[];
  if(!checkOnly && proposed.length) {
    for(const title of proposed) tasks.push({kind:'chapter',chapterTitle:title,title:'撰写 · '+title,instruction,createHeading:true});
  } else if(!checkOnly) {
    const named=sections.filter(s=>s.title && instruction.includes(s.title));
    const chapters=named.length?named:sections.filter(s=>s.empty || /逐章|各章|所有章节/.test(instruction));
    if (chapters.length) {
      for (const section of chapters.filter(s=>!locks[s.key]).slice(0,18)) tasks.push({
        kind:'chapter',chapterKey:section.key,chapterTitle:section.title,title:('撰写 · '+section.title).slice(0,120), instruction
      });
    } else if (!Object.values(locks).some(Boolean)) tasks.push({kind:'whole',title:'撰写全文（替换正文）',instruction});
  }
  tasks.push({kind:'evidence',title:'核对正文与资料依据',instruction:''},{kind:'check',title:'交付体检',instruction:''});
  return tasks;
}
