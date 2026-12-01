import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { integrationMissing } from './fixtures/office-runtime.mjs';
import { createTestApp, listenHttp } from './fixtures/http.mjs';
import { validateProvider } from '../lib/providers.mjs';

test('跨文件核对用真实检索片段、核验不同文件的证据并保留覆盖范围', { skip: integrationMissing }, async t => {
  const directory = await mkdtemp(join(tmpdir(), 'lingjian-cross-file-'));
  const app = await createTestApp({ dataDir: directory });
  t.after(async () => { await app.close(); await rm(directory, { recursive: true, force: true, maxRetries: 3 }); });
  const python = process.env.OFFICE_PYTHON || resolve('.venv-office', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python');
  const sheetPath = join(directory, 'budget.xlsx');
  await promisify(execFile)(python, ['-c', 'import sys; from openpyxl import Workbook; w=Workbook(); w.active.title="预算"; w.active.append(["海湾项目总预算","120万元"]); w.save(sys.argv[1])', sheetPath]);
  const upload = async (name, contents) => {
    const file = await app.office.upload(name, Buffer.from(contents).toString('base64'));
    return { ...file, original: Buffer.from(contents) };
  };
  const plan = await upload('方案.txt', '海湾项目总预算为100万元。\n海湾项目验收日期为2026年12月31日。\n' +
    Array.from({ length: 9 }, (_, index) => `海湾项目预算说明 ${index}。`).join('\n'));
  const sheet = await upload('预算.xlsx', await readFile(sheetPath));
  const notes = await upload('纪要.txt', '海湾项目一期预算为60万元。');
  const approved = await upload('批复.txt', '海湾项目总预算为100万元。');
  const hidden = await upload('未选资料.txt', 'NOT_IN_SCOPE 海湾项目总预算为500万元。');
  const cases = {
    conflict: { names: [plan.id, sheet.id], query: '核对海湾项目总预算', value: '120万元' },
    different_scope: { names: [plan.id, notes.id], query: '核对海湾项目预算', value: '一期预算为60万元' },
    consistent: { names: [plan.id, approved.id], query: '核对海湾项目总预算', value: '100万元' },
    insufficient_evidence: { names: [plan.id, notes.id], query: '核对验收日期', value: '2026年12月31日' }
  };
  let scenario = 'conflict', invalid = '', requests = 0;
  const upstream = http.createServer(async (req, res) => {
    let raw = ''; for await (const chunk of req) raw += chunk;
    const input = JSON.parse(raw);
    const responses = req.url.endsWith('/responses');
    const history = input.input || input.messages;
    const { excerpts, coverage } = JSON.parse(history[1].content);
    assert.deepEqual(input.tools.map(tool => tool.name || tool.function.name), ['submit_cross_file_comparison']);
    assert.ok(excerpts.every(excerpt => excerpt.file !== hidden.id));
    assert.doesNotMatch(raw, /NOT_IN_SCOPE/);
    assert.deepEqual(coverage.map(file => file.id), cases[scenario].names);
    if (invalid && history.length > 2) assert.match(JSON.stringify(history.at(-1)), invalid === 'quote' ? /逐字引文/ : /两份不同文件/);
    const evidence = coverage.flatMap(file => {
      const hit = excerpts.find(excerpt => excerpt.file === file.id && /100万元|120万元|60万元|2026年12月31日/.test(excerpt.excerpt));
      return hit ? [{ id: hit.id, quote: invalid === 'quote' ? '篡改的引文' : hit.excerpt }] : [];
    });
    assert.equal(evidence.length, scenario === 'insufficient_evidence' ? 1 : 2, JSON.stringify(excerpts));
    if (scenario === 'conflict') assert.match(excerpts.find(excerpt => excerpt.file === sheet.id).excerpt, /总预算 \| 120万元/);
    if (scenario === 'insufficient_evidence') assert.equal(coverage[1].matches, 0);
    const body = { findings: [{
      metric: scenario === 'insufficient_evidence' ? '验收日期' : '预算',
      outcome: scenario, reason: '按来源核对口径及值。', confirmation: '向项目负责人确认依据。',
      evidence: invalid === 'single-file' ? evidence.slice(0, 1) : evidence
    }] };
    const name = 'submit_cross_file_comparison', args = JSON.stringify(body), id = `comparison-${++requests}`;
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(responses ? { status: 'completed', output: [{ type: 'function_call', name, arguments: args, call_id: id }] } :
      { choices: [{ message: { role: 'assistant', tool_calls: [{ type: 'function', id, function: { name, arguments: args } }] } }] }));
  });
  await listenHttp(upstream);
  t.after(() => new Promise(finish => { upstream.closeAllConnections(); upstream.close(finish); }));
  const { token } = await (await fetch(`${app.url}/api/bootstrap`)).json();
  const post = async (files, prompt, protocol = 'chat') => {
    const config = validateProvider({ id: 'comparison-fixture', name: 'fixture', model: 'fixture', protocol, baseUrl: `http://127.0.0.1:${upstream.address().port}/v1` });
    app.store.state.providers = [config];
    return fetch(`${app.url}/api/office/agent`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Workspace-Token': token },
      body: JSON.stringify({ comparison: true, providerId: config.id, files, prompt })
    });
  };
  const events = async response => [...(await response.text()).matchAll(/^event: (.+)\r?\ndata: (.+)$/gm)]
    .map(([, kind, data]) => ({ kind, data: JSON.parse(data) }));
  for (const protocol of ['chat', 'responses']) {
    for (const [outcome, { names, query, value }] of Object.entries(cases)) {
      scenario = outcome;
      const stream = await events(await post(names, query, protocol));
      const result = stream.find(event => event.kind === 'comparison')?.data;
      assert.equal(result?.findings[0].outcome, outcome, JSON.stringify(stream));
      assert.ok(result.findings[0].evidence.some(item => item.quote.includes(value)));
      if (outcome === 'conflict') {
        assert.deepEqual(result.coverage.map(item => item.matches), [6, 1]);
        assert.equal(result.limited, true);
        assert.match(result.findings[0].evidence.find(item => item.file === sheet.id).location, /A1:B1/);
      }
      assert.ok(stream.some(event => event.kind === 'done'));
    }
  }
  const before = requests;
  const empty = await events(await post([plan.id, notes.id], 'nonexistentmarker'));
  assert.equal(empty.find(event => event.kind === 'comparison').data.findings[0].outcome, 'insufficient_evidence');
  assert.equal(requests, before);
  scenario = 'conflict';
  for (invalid of ['quote', 'single-file']) {
    const count = requests;
    const rejected = await events(await post(cases.conflict.names, cases.conflict.query));
    assert.equal(requests, count + 2);
    assert.ok(rejected.some(event => event.kind === 'error'));
    assert.ok(!rejected.some(event => event.kind === 'comparison'));
  }
  assert.equal((await post([plan.id, 'not-selected.txt'], '预算')).status, 400);
  for (const file of [plan, sheet, notes, approved, hidden]) {
    assert.deepEqual(await readFile(await app.office.safePath(file.id)), file.original);
  }
});
