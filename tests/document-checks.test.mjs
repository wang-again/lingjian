import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {parseClause,fires,runClause,validateTests} from '../public/clause-tests.js';
import {planUndo,undoContext} from '../public/decision-diff.js';
import {documentBackup} from '../public/backup-ui.js';
import {restoreDecision} from '../lib/decision-history.mjs';
import {createTestApp} from './fixtures/http.mjs';

const clause={id:'sample',quote:'单笔采购超过5000元需要审批。',prefix:'采购制度',suffix:'其他规定',
  cases:[{value:4999,expected:false},{value:5000,expected:false},{value:5001,expected:true}]};
test('条款识别数值单位、边界、比较词及小数精度',()=>{
  for (const [phrase,op,expected] of [
    ['超过5,000元','>',false],['不低于5000元','>=',true],['不超过 5000 元','<=',true],
    ['未满5000人','<',false],['5000人以上','>=',true],['5000件以下','<=',true],
    ['恰好5000次','=',true],['at least 5000 people','>=',true],['大于或等于5000','>=',true]
  ]) {
    const rule=parseClause(phrase);
    assert.equal(rule?.op,op,phrase);
    assert.equal(fires(rule,5000),expected);
  }
  assert.deepEqual(parseClause('比例低于2.30%').samples,[2.29,2.3,2.31]);
  assert.equal(parseClause('超过5万元').unit,'万元');
});
test('不猜测含糊、否定、复合条件和非法值',()=>{
  for(const text of ['不满7岁','约为20人','约20人以上','满20人左右','人数满20人且少于40人','人数超过10人或领导批准','人数约20人','最多5,00元','大于3.1234567','少于100000000000000人','没有超过10人','20人即可']) {
    assert.equal(parseClause(text),null,text);
  }
  assert.equal(fires(null,3),null);
  assert.equal(fires(parseClause('超过20人'),Infinity),null);
});
test('复测区分预期变化、仅措辞变化、锚点失效和重复内容',()=>{
  const run=quote=>runClause(clause,clause.prefix+quote+clause.suffix);
  assert.equal(run(clause.quote).status,'pass');
  const regression=run('单笔采购不低于5000元需要审批。');
  assert.equal(regression.status,'failed');
  assert.deepEqual(regression.results.filter(c=>c.actual!==c.expected).map(c=>c.value),[5000]);
  assert.equal(run('单笔采购高于5000元需要审批。').status,'changed');
  assert.equal(run('单笔采购超过5000元无需审批。').status,'lost');
  assert.equal(run('单笔采购超过5000万元需要审批。').status,'lost');
  assert.equal(run('单笔采购约5000元需要审批。').status,'lost');
  assert.equal(runClause(clause,(clause.prefix+clause.quote+clause.suffix).repeat(2)).status,'lost');
  assert.equal(runClause({...clause,suffix:''},clause.prefix+clause.quote+'下章').status,'pass');
  assert.equal(runClause(clause,'新增内容。单笔采购至少5000元需要审批。后续条款').status,'failed');
  assert.equal(runClause(clause,'新增内容。单笔采购超过5000元需要审批。后续条款').status,'pass');
});
test('案例白名单限制数量、重复 ID、重复数值与字段',()=>{
  assert.deepEqual(validateTests([{...clause,extra:42}]),[clause]);
  for(const tests of [[clause,clause],[{...clause,cases:[...clause.cases,...clause.cases]}],
    [{...clause,cases:[{value:'5000',expected:true}]}],[{...clause,cases:[]}],Array(31).fill(clause)]) {
    assert.equal(validateTests(tests),null);
  }
});
test('三方比较保留后来的人名和开头，单独标出再次改过的日期',()=>{
  const rows=planUndo('活动定在8日，由张老师带读。6日截止。','活动定在15日，由张老师带读。13日截止。','通知：活动定在15日，由李老师带读。12日截止。');
  assert.deepEqual(rows.map(x=>[x.now,x.to,x.conflict,x.blocked]),[['15','8',false,false],['12','6',true,false]]);
  assert.equal(rows[0].pos,'通知：活动定在'.length);
  assert.equal(planUndo('8日','15日','8日')[0].restored,true);
  assert.equal(planUndo('旧','新','后来完全重写')[0].conflict,true);
});
test('过长、重复、跨块、交叠的修改不能静默覆盖',()=>{
  assert.equal(planUndo('a'.repeat(1500),'b'.repeat(1500),'c'),null);
  assert.equal(planUndo('甲'.repeat(40)+'1'+'甲'.repeat(40),'甲'.repeat(40)+'2'+'甲'.repeat(40),('甲'.repeat(40)+'2'+'甲'.repeat(40)).repeat(2))[0].blocked,true);
  assert.ok(planUndo('甲','甲\n下一段','甲\n下一段').some(row=>row.blocked));
  assert.equal(planUndo('活动8日开始','活动15日开始','另有安排')[0].blocked,true);
});
test('同一句里两处改动的预览同步包含其他已选的改动',()=>{
  const edits=planUndo('8日开始，6日截止。','15日开始，13日截止。','15日开始，13日截止。');
  for (const p of edits) p.replacement=p.to;
  assert.equal(undoContext(edits,edits[0]).right,'日开始，6日截止。');
  assert.equal(undoContext(edits,edits[1]).left,'8日开始，');
  edits[0].replacement=undefined;
  assert.equal(undoContext(edits,edits[1]).left,'15日开始，');
});
test('长文相距较远的两处修改仍能拆开',()=>{
  const middle=Array.from({length:1200},(_,i)=>'第'+i+'项').join('。');
  assert.deepEqual(planUndo('8日'+middle+'6日','15日'+middle+'13日','15日'+middle+'13日').map(x=>x.to),['8','6']);
});
test('手动记录跨重启，历史及条款可备份，旧版本写入被拒绝',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'lingjian-decision-'));
  let app=await createTestApp({dataDir:dir});
  t.after(async()=>{await app.close();await rm(dir,{recursive:true,force:true})});
  const bootstrap=async()=>await(await fetch(app.url+'/api/bootstrap')).json();
  let boot=await bootstrap(),doc=boot.documents[0];
  const save=async(changes,status=200)=>{
    const res=await fetch(app.url+'/api/documents/'+doc.id,{method:'PUT',headers:{'Content-Type':'application/json','X-Workspace-Token':boot.token},
      body:JSON.stringify({revision:doc.revision,html:doc.html,title:doc.title,sources:[],...changes})});
    const body=await res.json();
    assert.equal(res.status,status,body.error);
    if (res.ok) doc=body.document;
  };
  await save({html:'<p>8日开始</p>',clauseTests:[clause]});
  await save({decisionAction:{type:'start',name:'延期'}});
  const id=doc.history[0].id;
  await save({decisionAction:{type:'start',name:'重复'}},409);
  await save({decisionAction:{type:'finish',id}},400);
  await save({html:'<p>15日开始</p>'});
  await save({decisionAction:{type:'finish',id}});
  await save({html:'<p>15日在书店开始</p>'});
  await save({revision:doc.revision-1,html:'<p>无效</p>'},409);
  await save({clauseTests:[clause,clause]},400);
  await save({decisionAction:{type:'start',name:'取消'}});
  await save({decisionAction:{type:'cancel',id:doc.history[0].id}});
  await app.close();
  app=await createTestApp({dataDir:dir});
  boot=await bootstrap(); doc=boot.documents[0];
  assert.deepEqual(doc.clauseTests,[clause]);
  assert.equal(doc.history.length,1);
  assert.equal(doc.history[0].id,id);
  assert.equal(doc.history[0].decision.insert,'15');
  const backup=documentBackup([doc]);
  assert.deepEqual(backup.documents[0].clauseTests,[clause]);
  assert.deepEqual(restoreDecision(doc.history[0]).decision,doc.history[0].decision);
  assert.throws(()=>restoreDecision({...doc.history[0],decision:{from:-3}}));
  const restore=async(path,body)=>{
    const response=await fetch(app.url+'/api/backups/'+path,{method:'POST',
      headers:{'Content-Type':'application/json','X-Workspace-Token':boot.token},body:JSON.stringify(body)});
    const data=await response.json();
    assert.equal(response.status,200,data.error);
    return data;
  };
  const {planId}=await restore('preview',{backup,mode:'copy'});
  const imported=(await restore('apply',{planId})).documents.find(d=>d.id!==doc.id);
  assert.deepEqual(imported.history,doc.history);
  assert.deepEqual(imported.clauseTests,[clause]);
  await save({html:'<p>16日在书店开始</p>',aiCheckpoint:{id:'run',status:'streaming'}});
  await save({html:'<p>18日在书店开始</p>',aiCheckpoint:{id:'run',status:'complete',mode:'rewrite'}});
  await app.close();
  app=await createTestApp({dataDir:dir});
  const latest=(await bootstrap()).documents.find(x=>x.id===doc.id);
  assert.equal(latest.history[0].mode,'rewrite');
  assert.equal(latest.history[0].decision.insert,'8');
  assert.equal(latest.history.length,2);
});
