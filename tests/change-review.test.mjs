import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createTestApp } from './fixtures/http.mjs';
import { impactChange, impactMatches } from '../public/change-impact.js';
import { changedMeaning } from '../public/meaning-guard.js';
import { buildMessages } from '../lib/prompts.mjs';

test('dates identify affected months and quarters, preserve past plans and distinguish years', () => {
  const change = impactChange('2026-06-30', '2026-07-15');
  const hits = impactMatches('预计6月底前验收。第二季度完成验收。原计划于6月30日交付。2025年6月30日已验收。', change);
  assert.deepEqual(hits.map(h => [h.raw, h.replacement, h.history]), [
    ['6月底', '7月15日', false], ['第二季度', '第三季度', false], ['6月30日', '7月15日', true]
  ]);
  assert.deepEqual(impactMatches('2025Q2、2026Q2', change).map(h => h.replacement), ['2026Q3']);
  assert.equal(impactMatches('计划二季度验收', impactChange('6月30日', '6月20日')).length, 0);
  assert.equal(impactChange('2月30日', '3月1日'), null);
  assert.equal(impactChange('6月1日及6月30日', '7月15日'), null);
});

test('amounts use explicit units, equal decimal values and whole numeric tokens', () => {
  assert.equal(impactChange('100', '120'), null);
  const change = impactChange('100', '120', '万元');
  const hits = impactMatches('预算1,000,000元。另有1100万元。去年预算100万元。另有0.01亿元。', change);
  assert.deepEqual(hits.map(h => [h.raw, h.replacement, h.history]), [
    ['1,000,000元', '1,200,000元', false], ['100万元', '120万元', true], ['0.01亿元', '0.012亿元', false]
  ]);
  assert.equal(impactChange('100万元', '1000000元'), null);
});

test('guarded rewrite flags both commitment and ceiling changes while accepting synonymous limits', () => {
  assert.deepEqual(changedMeaning('拟投入不超过80万元', '将投入80万元').map(w => w.label), ['意向', '上限']);
  assert.deepEqual(changedMeaning('拟投入不超过80万元', '计划投入至多80万元'), []);
  assert.ok(changedMeaning('不得委托，预计投入90万元', '委托，预计投入80万元').some(w => w.label === '否定'));
  assert.ok(changedMeaning('至少20元，至多80元', '至多20元，至少80元').length);
});

test('a saved comment becomes a project-scoped review rule and reports evidence in other documents', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'lingjian-rules-'));
  const app = await createTestApp({ dataDir: dir });
  t.after(async () => { await app.close(); await rm(dir, { recursive: true, force: true, maxRetries: 5 }); });
  const { token } = await (await fetch(app.url + '/api/bootstrap')).json();
  async function api(path, method = 'GET', body) {
    const response = await fetch(app.url + path, { method, headers: { 'X-Workspace-Token': token, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    assert.ok(response.ok, `${method} ${path} ${response.status}`);
    return response.json();
  }
  const { project } = await api('/api/projects', 'POST', { name: '月报' });
  const html = '<p>整改完成率92%。</p><p>50项中完成46项。</p><h2>交付</h2><p>交付完成率80%。</p>';
  const make = async title => (await api('/api/documents', 'POST', { title, html, sources: [] })).document;
  const a = await make('六月'), b = await make('七月'), c = await make('独立文档');
  for (const doc of [a, b]) await api(`/api/documents/${doc.id}/project`, 'POST', { projectId: project.id });
  const note = '所有完成率都要说明分母';
  await api(`/api/documents/${a.id}/annotations`, 'POST', {
    revision: a.revision, id: 'note', note, anchor: { quote: '完成率', prefix: '', suffix: '' }
  });
  const path = `/api/projects/${project.id}/review-rules`;
  const body = { documentId: a.id, annotationId: 'note', kind: 'denominator' };
  const { rules } = await api(path, 'POST', body);
  assert.deepEqual((await api(path, 'POST', body)).rules, rules);
  assert.deepEqual((await api(path)).rules, rules);
  const check = async doc => (await api(`/api/documents/${doc.id}/delivery-check`, 'POST', { revision: doc.revision })).report;
  const report = await check(b);
  assert.deepEqual(report.reviewEvidence, [{ quote: '完成率92%', counts: '50项中完成46项', location: '第 1 段' }]);
  const issues = report.issues.filter(item => item.category === 'project-rule');
  assert.equal(issues.length, 1);
  assert.equal(issues[0].location, '第 4 段');
  assert.equal((await check(c)).issues.some(item => item.category === 'project-rule'), false);
  const prompt = mode => buildMessages({ ...b, reviewRules: rules }, { mode, prompt: '请检查' });
  assert.ok(prompt('review').at(-1).content.includes(note));
  assert.ok(!prompt('write').at(-1).content.includes(note));
  await api(path + '/' + rules[0].id, 'DELETE');
  assert.equal((await check(b)).issues.some(item => item.category === 'project-rule'), false);
});
