import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { createTestApp } from './fixtures/http.mjs';
import { integrationMissing } from './fixtures/office-runtime.mjs';
import { officePython } from '../lib/runtime.mjs';
import { restoreAnnotations } from '../lib/annotations.mjs';

async function start(t) {
  const directory = await mkdtemp(join(tmpdir(), 'lingjian-project-followup-'));
  const app = await createTestApp({ dataDir: directory });
  t.after(async () => {
    await app.close();
    assert.equal(dirname(resolve(directory)), resolve(tmpdir()));
    await rm(directory, { recursive: true, force: true, maxRetries: 5 });
  });
  const { token } = await (await fetch(`${app.url}/api/bootstrap`)).json();
  const request = (route, method = 'GET', body) => fetch(`${app.url}/api${route}`, { method, headers: { 'X-Workspace-Token': token, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const json = async (route, method, body, status = 200) => {
    const response = await request(route, method, body);
    const result = await response.json();
    assert.equal(response.status, status, JSON.stringify(result).slice(0, 900));
    return result;
  };
  const { project } = await json('/projects', 'POST', { name: '海湾项目' }, 201);
  const add = async (title, html) => {
    const { document } = await json('/documents', 'POST', { title, sources: [], html }, 201);
    return (await json(`/documents/${document.id}/project`, 'POST', { projectId: project.id })).document;
  };
  return { app, request, json, directory, add, project, path: `/projects/${project.id}` };
}

test('登记项目口径后比对两版 XLSX，定位数字与跨线结论，排除不同期间和误变更', { skip: integrationMissing }, async t => {
  const { app, json, directory, add, path } = await start(t);
  await promisify(execFile)(officePython(), ['-B', '-X', 'utf8', '-c', `
import sys
from pathlib import Path
from openpyxl import Workbook
root = Path(sys.argv[1])
for variant, period, value, row in [('old','2026年11月',0.92,2), ('new','2026年11月',0.86,2), ('latest','2026年11月',0.88,4), ('wrong','2026年10月',0.80,2)]:
    workbook = Workbook()
    sheet = workbook.active
    sheet.title = '验收表'
    for column, text in zip('ABCD', ['海湾项目',period,'验收通过率','全部送验项为分母']):
        sheet[f'{column}{row}'] = text
    sheet[f'E{row}'] = value
    sheet[f'E{row}'].number_format = '0%'
    workbook.save(root / f'{variant}.xlsx')
`, directory], { windowsHide: true });
  const report = await add('月报', '<p>海湾项目2026年11月验收通过率为92%。</p><p>海湾项目2026年10月验收通过率为92%，已达到验收要求。</p><p>海湾项目2026年11月验收通过率为86%，满意度92%。</p>');
  const brief = await add('海湾项目2026年11月汇报稿', '<div>已达到验收要求。</div><p>历史记录：验收通过率为92%。</p><p>2026年10月已达到验收要求。</p><h2>2026年10月回顾</h2><p>已达到验收要求。</p>');
  const decision = {
    metric: '验收通过率', period: '2026年11月', subject: '海湾项目', definition: '全部送验项为分母', reason: '符合签批验收表',
    basis: '验收标准第3条', alternative: '按已复核项统计', owner: '验收负责人', reviewOn: '2026-12-10',
    tracking: { sheet: '验收表', scopeCell: 'A2:D2', valueCell: 'E2', threshold: 90, passedText: '已达到验收要求', failedText: '尚未达到验收要求' }
  };
  const created = (await json(`${path}/decisions`, 'POST', decision)).project.decisions[0];
  assert.equal(created.alternative, decision.alternative);
  const versions = `${path}/decisions/${created.id}/versions`;
  const upload = async name => {
    const bytes = await readFile(join(directory, `${name}.xlsx`));
    const result = await json('/office/upload', 'POST', { name: `${name}.xlsx`, base64: bytes.toString('base64') }, 201);
    return result.file.id;
  };
  const baseline = await upload('old'), changed = await upload('new');
  const old = await json(versions, 'POST', { fileId: baseline });
  assert.equal(old.impact.decision.current.value, 92);
  assert.deepEqual(old.impact.affected, []);
  await json(versions, 'POST', { fileId: await upload('wrong') }, 422);
  const next = await json(versions, 'POST', { fileId: changed });
  assert.equal(next.impact.decision.current.value, 86);
  assert.equal(next.impact.decision.previous.value, 92);
  assert.equal(next.impact.decision.current.file.id, changed);
  assert.equal(next.impact.decision.basis, decision.basis);
  assert.deepEqual(next.impact.affected.map(hit => [hit.documentId, hit.number, hit.conclusion]).sort(), [[report.id, true, false], [brief.id, false, true]].sort());
  assert.deepEqual(await readFile(await app.office.safePath(changed)), await readFile(join(directory, 'new.xlsx')));
  const repeated = await json(versions, 'POST', { fileId: changed });
  assert.equal(repeated.impact.decision.previous.file.id, baseline);
  assert.equal((await json(`${path}/decisions/${created.id}/impact`)).affected.length, 2);
  const latest = await json(versions, 'POST', { fileId: await upload('latest') });
  assert.equal(latest.impact.decision.current.value, 88);
  assert.equal(latest.impact.decision.current.address, 'E4');
  assert.equal(latest.impact.decision.current.scopeAddress, 'A4:D4');
  assert.equal(latest.impact.affected.length, 3);
  assert.equal(latest.impact.affected.filter(hit => hit.basisValue === 92).length, 2);
  assert.equal(latest.impact.affected.filter(hit => hit.basisValue === 86).length, 1);
  const check = await json(`/documents/${brief.id}/delivery-check`, 'POST', { revision: brief.revision });
  assert.ok(check.report.issues.some(issue => issue.category === 'project-source' && issue.detail.includes('最新值 88%')));
  const nomination = latest.impact.affected.find(hit => hit.documentId === brief.id);
  const payload = { reviewId: nomination.id, revision: brief.revision, status: 'historical', reason: '明确标注为历史总结' };
  const reviewPath = `${path}/decisions/${created.id}/review`;
  await json(reviewPath, 'PATCH', { ...payload, at: next.impact.decision.current.at }, 409);
  const reviewed = await json(reviewPath, 'PATCH', { ...payload, at: latest.impact.decision.current.at });
  assert.equal(reviewed.impact.affected.length, 2);
  assert.equal(reviewed.impact.resolved[0].status, 'historical');
  const checked = await json(`/documents/${brief.id}/delivery-check`, 'POST', { revision: brief.revision });
  assert.ok(!checked.report.issues.some(issue => issue.category === 'project-source'));
});

test('补件按主体、期间与分母合并，预览过期整批拒绝，填写保留历史与格式', async t => {
  const { json, add, path } = await start(t);
  const marker = '【待补：验收通过率｜海湾项目｜2026年11月｜全部送验项｜验收台账.xlsx】';
  const other = marker.replace('2026年11月', '2026年10月');
  const first = await add('月报', `<p>通过率为<strong>${marker}</strong>。${marker}</p><p>${other}</p>`);
  const second = await add('汇报稿', `<p>${marker}</p><pre>${marker}</pre>`);
  const route = `${path}/material-requests`;
  const report = await json(route);
  assert.deepEqual(report.requests.map(item => item.targets.length).sort((a, b) => a - b), [1, 3]);
  const pending = report.requests.find(item => item.targets.length === 3);
  assert.match(pending.question, /2026年11月.*全部送验项.*验收台账\.xlsx/);
  const targets = [{ documentId: first.id, revision: first.revision, count: 2 }, { documentId: second.id, revision: second.revision, count: 1 }];
  const { document: edited } = await json(`/documents/${second.id}`, 'PUT', { ...second, title: '修订中汇报稿' });
  await json(route, 'POST', { key: pending.key, value: '86%', targets }, 409);
  assert.equal((await json(route)).requests.find(item => item.key === pending.key).targets.length, 3);
  targets[1].revision = edited.revision;
  const evidence = { source: '验收台账.xlsx', location: '验收表 E4', verifier: '业务负责人' };
  const filled = await json(route, 'POST', { key: pending.key, value: '86% <已核>', targets, evidence });
  const updated = filled.documents.find(doc => doc.id === first.id);
  assert.match(updated.html, /<strong>86% &lt;已核&gt;<\/strong>/);
  assert.ok(updated.html.includes(other));
  assert.equal(updated.history[0].html, first.html);
  assert.ok(filled.documents.find(doc => doc.id === second.id).html.includes(`<pre>${marker}</pre>`));
  const finished = await json(route);
  assert.equal(finished.requests.length, 1);
  assert.equal(finished.receipts[0].location, evidence.location);
  assert.equal(finished.receipts[0].verifier, evidence.verifier);
  assert.equal(finished.receipts[0].documents.length, 2);
});

test('审稿答复保存改前改后与依据，正文改动丢失时重新列为待复核', async t => {
  const { json, add } = await start(t);
  const doc = await add('验收说明', '<p>项目延期，后续处理。</p>');
  const path = `/documents/${doc.id}`;
  const anchor = { quote: '项目延期，后续处理。', prefix: '', suffix: '' };
  await json(`${path}/annotations`, 'POST', { id: 'review-one', note: '请说明延期是否影响验收。', anchor, revision: doc.revision });
  const { document: edited } = await json(path, 'PUT', { ...doc, html: '<p>延期不影响验收日期，调整内部复核时间。</p>' });
  const reply = { anchor: { ...anchor, quote: '延期不影响验收日期' }, explanation: '补充了影响说明', basis: '验收要求第 4 条' };
  const result = await json(`${path}/annotations/review-one`, 'PATCH', { revision: edited.revision, reply });
  assert.equal(result.annotations[0].resolved, true);
  assert.equal(result.annotations[0].reply.originalQuote, anchor.quote);
  assert.deepEqual(restoreAnnotations(result.annotations), result.annotations);
  const { document: later } = await json(path, 'PUT', { ...edited, html: '<p>已调整内部复核时间。</p>' });
  assert.equal(later.annotations[0].resolved, false);
  assert.equal(later.annotations[0].reply.needsReview, true);
  await json(`${path}/annotations/review-one`, 'PATCH', { revision: later.revision, resolved: true }, 409);
});
