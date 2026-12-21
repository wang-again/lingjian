import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {readFile} from 'node:fs/promises';
import {integrationMissing} from './fixtures/office-runtime.mjs';
import {createTestApp} from './fixtures/http.mjs';
import {matches} from '../public/editor-tools.js';
import {normalizeFacts,compareFacts,sourceMatches,planTasks,canonicalValue} from '../public/project-intelligence.js';
import {reviewCategory} from '../public/review-list.js';
import {reviewArchives,reconcileHistory} from '../public/review-record.js';
import {runDeliveryCheck} from '../lib/delivery-check.mjs';
import {portableDocument} from '../public/backup-format.js';
import {sameDraftContent} from '../public/recovery.js';
import {trimHistory} from '../lib/decision-history.mjs';
import {createDocx} from '../lib/docx.mjs';
import {selectSkill,skillInstructions} from '../lib/skills.mjs';
import {writingContext} from '../lib/prompts.mjs';

const facts=normalizeFacts([{name:'预算',aliases:'投资额',scope:'一期',value:'2万元',basis:'财务部'}]);
const report={summary:'调整',changes:[{before:'8日',after:'15日',reason:'日期',chapter:'正文',status:'applied',anchor:null,editId:'edit'}]};
test('备份与恢复白名单保持一致，草稿确认区分批注、简报与代码依据',()=>{
  const content={title:'测试',html:'正文',brief:{purpose:'使用'},annotations:[{id:'a'}],codeEvidence:[{id:'b'}],review:report,reviewArchive:[report],clauseTests:[{}]};
  const saved=portableDocument({...content,apiKey:'secret',token:'x',aiEdit:{},tasks:[]});
  assert.ok(sameDraftContent(content,saved));
  for(const key of ['brief','annotations','codeEvidence','clauseTests','review','reviewArchive']) assert.equal(sameDraftContent({...content,[key]:null},saved),false,key);
  for(const key of ['apiKey','token','aiEdit','tasks']) assert.ok(!(key in saved));
});
test('超出历史上限仍保留记录中的快照，部分撤回提示重新审阅',()=>{
  const active={recording:true,id:'active'};
  const history=trimHistory([...Array.from({length:20},(_,id)=>({id})),active]);
  assert.equal(history.length,20);
  assert.equal(history.at(-1),active);
  const prev={history:[{id:'h',reviewEditId:'edit'}],review:report};
  assert.equal(reconcileHistory(prev,{undoHistoryId:'h'}).changes[0].status,'recheck');
  assert.equal(reviewArchives({review:report,newReview:true},{...prev,reviewArchive:[report,report,report]}).length,3);
  assert.equal(reviewCategory(report.changes[0]),'数据');
});
test('查找使用字面量，忽略大小写可选，限制过大结果集',()=>{
  assert.deepEqual(matches('a.b A.B axb','a.b'),[{index:0,length:3},{index:4,length:3}]);
  assert.equal(matches('a.b A.B','A.B',true).length,1);
  assert.equal(matches('[[]]','[').length,2);
  assert.equal(matches('x'.repeat(7000),'x').length,5001);
  assert.deepEqual(matches('abc',''),[]);
});
test('项目统一值支持精确金额、日期、别名与适用范围，不能混合不同单位',()=>{
  assert.equal(canonicalValue('2万元'),canonicalValue('20,000元'));
  assert.equal(canonicalValue('2026-01-09'),canonicalValue('2026年1月9日'));
  assert.notEqual(canonicalValue('5人'),canonicalValue('5台'));
  assert.notEqual(canonicalValue('1.001万元'),canonicalValue('1万元'));
  assert.throws(()=>normalizeFacts([...facts,{name:'投资额',value:'3万元'}]),/重复/);
  assert.throws(()=>normalizeFacts([{name:'a',value:'x',aliases:'b,c,d,e,f,g'}]));
  const results=compareFacts(facts,['一期 投资额：20000元。','一期 预算为3万元。','二期 预算为2万元。'].map(text=>({text})));
  assert.equal(compareFacts(facts,[{rows:[['一期','预算','2万元']]}])[0].status,'same');
  assert.deepEqual(results.map(r=>r.status),['same','different','scope']);
  const sources=[{name:'记录.md',text:'# 标题\n投资额：20000元'}];
  assert.equal(sourceMatches(sources,'预算',facts)[0].hits[0].line,2);
  assert.equal(sourceMatches(sources,'2万元')[0].hits[0].title,'# 标题');
  assert.deepEqual(writingContext({html:'',title:'文档',sources,projectFacts:facts},{mode:'write',sourceQuery:'预算'}).confirmedProjectFields,facts);
});
test('计划跳过锁定章节，核对请求不会排写作任务',()=>{
  const sections=[{title:'实施',key:'a',empty:true},{title:'预算',key:'b',empty:true}];
  assert.deepEqual(planTasks('逐章撰写',sections,{b:true}).map(s=>s.kind),['chapter','evidence','check']);
  assert.deepEqual(planTasks('核对数字',sections).map(s=>s.kind),['evidence','check']);
  assert.equal(planTasks('撰写报告')[0].kind,'whole');
  assert.throws(()=>planTasks(' '));
});
test('交付体检覆盖边界变化、未处理批注和项目字段',()=>{
  const quote='单笔采购超过5000元需要审批。';
  const check=runDeliveryCheck({document:{html:'<p>一期 预算：3万元。</p><p>单笔采购不低于5000元需要审批。</p>',annotations:[{resolved:false}],clauseTests:[{id:'clause',quote,prefix:'一期 预算：3万元。',suffix:'',cases:[{value:5000,expected:false}]}]},project:{facts}});
  assert.equal(check.issues.find(row=>row.category==='clause').severity,'blocker');
  for(const category of ['annotation','project-field']) assert.ok(check.issues.some(row=>row.category===category));
});
test('排版选项写入 DOCX，转义页眉，合并列使用 gridSpan',()=>{
  const bytes=createDocx('交付',[{type:'heading',level:1,text:'正文'},{type:'table',rows:[[{span:2,runs:[{text:'预算'}]}],['A','B']]}],[],{preset:'formal',numbering:true,header:'A&B',landscape:true,toc:true,pages:false});
  for(const expected of ['A&amp;B','w:orient="landscape"','w:gridSpan w:val="2"','TOC','仿宋','1. ']) assert.ok(bytes.includes(expected),expected);
  assert.ok(!bytes.includes('w:instr="PAGE"'));
});
test('八类专业写作任务加载独立规范，改写仍限定在选区',async()=>{
  for(const prompt of ['软件设计说明书','操作手册','需求分析','投标响应','项目验收','制度审查','多文档汇总','图表规划']) {
    const skill=selectSkill('auto',{surface:'writing',mode:'write',prompt});
    assert.ok((await skillInstructions(skill)).length>80);
    assert.equal(selectSkill('auto',{surface:'writing',mode:'rewrite',prompt}),null);
  }
});
test('按文档资料查回 Word 原文件中的段落，拒绝过期版本',{skip:integrationMissing},async t=>{
  const dir=await mkdtemp(join(tmpdir(),'lingjian-location-'));
  const app=await createTestApp({dataDir:dir});
  t.after(async()=>{await app.close();await rm(dir,{recursive:true,force:true,maxRetries:3});});
  const boot=await (await fetch(app.url+'/api/bootstrap')).json();
  const headers={'Content-Type':'application/json','X-Workspace-Token':boot.token};
  const call=(path,body)=>fetch(app.url+path,{method:'POST',headers,body:JSON.stringify(body)});
  const bytes=await readFile(new URL('./fixtures/office/sample.docx',import.meta.url));
  const file=await app.office.upload('原件.docx',bytes.toString('base64'));
  const {document:doc}=await (await call('/api/documents',{title:'引用',html:'<p>正文</p>',sources:[{id:'s1',text:'摘录',name:'原件.docx',officeId:file.id}]})).json();
  const locate=revision=>call('/api/documents/'+doc.id+'/source-location',{sourceId:'s1',query:'原始内容',revision});
  const result=await locate(doc.revision);
  assert.equal(result.status,200);
  const data=await result.json();
  assert.ok(data.results.some(r=>r.location==='段落 3'));
  assert.equal((await locate(doc.revision+1)).status,409);
});
test('项目字段并发控制、队列变更、核验和 ZIP 下载使用同一版本',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'lingjian-v07-'));
  const app=await createTestApp({dataDir:dir});
  t.after(async()=>{await app.close();await rm(dir,{recursive:true,force:true,maxRetries:3});});
  const boot=await (await fetch(app.url+'/api/bootstrap')).json();
  const headers={'Content-Type':'application/json','X-Workspace-Token':boot.token};
  const call=(path,body,method='POST')=>fetch(app.url+path,{method,headers,body:JSON.stringify(body)});
  const json=async(...args)=>{const res=await call(...args);const data=await res.json();assert.ok(res.ok,data.error);return data;};
  const {project}=await json('/api/projects',{name:'2026测试'});
  const path='/api/projects/'+project.id+'/facts';
  assert.equal((await json(path,{facts,revision:0},'PATCH')).project.factRevision,1);
  assert.equal((await call(path,{facts,revision:0},'PATCH')).status,409);
  const {document}=await json('/api/documents',{title:'测试',sources:[],html:'<p>一期 预算：3万元。</p>'});
  const endpoint='/api/documents/'+document.id;
  const {document:d}=await json(endpoint+'/project',{projectId:project.id});
  const {tasks}=await json(endpoint+'/tasks',{revision:d.revision,tasks:planTasks('编写报告')});
  assert.equal((await json(endpoint+'/tasks/'+tasks[0].id,{instruction:'新的要求'},'PATCH')).tasks[0].instruction,'新的要求');
  assert.ok((await json(endpoint+'/delivery-check',{revision:d.revision})).report.issues.some(i=>i.category==='project-field'));
  const planned=planTasks('根据需求撰写软件设计说明书',[],{},true);
  assert.equal(planned.filter(row=>row.createHeading).length,7);
  assert.equal((await call(endpoint+'/tasks',{revision:d.revision,tasks:planned})).status,409);
  const {document:blank}=await json('/api/documents',{title:'设计',sources:[],html:'<p><br></p>'});
  const created=await json('/api/documents/'+blank.id+'/tasks',{revision:blank.revision,tasks:planned});
  assert.match(created.document.html,/<h2>接口设计<\/h2>/);
  assert.match(created.tasks[0].chapterKey,/需求与约束/);
  assert.equal(created.document.history.length,1);
  const input={documentId:d.id,title:d.title,revision:d.revision,blocks:[{type:'paragraph',text:'一期 预算：3万元。'}],parts:['word','ledger','changes','report','pending']};
  const response=await call('/api/export/bundle',input);
  assert.equal(response.status,200);
  const bytes=Buffer.from(await response.arrayBuffer());
  for(const part of ['01_正文.docx','03_引用依据.xlsx','04_修改记录.docx','05_交付检查.docx','06_待确认事项.md']) assert.ok(bytes.includes(part),part);
  assert.equal((await call('/api/export/bundle',{...input,revision:0})).status,409);
  assert.equal((await call('/api/export/preview',{...input,start:0})).status,400);
});
