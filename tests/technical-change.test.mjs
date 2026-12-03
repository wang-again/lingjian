import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { createTestApp, listenHttp } from './fixtures/http.mjs';
import { markdownToHtml } from '../lib/markdown.mjs';
import { editorMarkdown } from '../public/editor.js';
import { documentBackup } from '../public/backup-ui.js';
import { captureCodeEvidence, checkCodeEvidence } from '../lib/code-evidence.mjs';

test('代码行移动重新定位，实际改动或多处重合仍待人工核对', () => {
  const html = '<p>返回导出文件。[代码：export.mjs#L2-L3]</p>';
  const source = { name: 'export.mjs', text: 'function send() {\n  const result = exportFile();\n  return result;\n}' };
  const baseline = captureCodeEvidence(html, [source]);
  const newer = { ...source, text: '// A comment\n' + source.text };
  const [moved] = checkCodeEvidence(html, [newer], baseline).rows;
  assert.equal(moved.status, 'moved');
  assert.deepEqual(moved.relocated, { start: 3, end: 4 });
  const changed = { ...newer, text: newer.text.replace('exportFile()', 'enqueue()') };
  assert.equal(checkCodeEvidence(html, [changed], baseline).rows[0].status, 'changed');
  const duplicated = { ...newer, text: newer.text + '\n  const result = exportFile();\n  return result;' };
  assert.equal(checkCodeEvidence(html, [duplicated], baseline).rows[0].status, 'changed');
});

test('系统改造方案从代码起草、核对行号、导出并复核新版代码', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'lingjian-technical-'));
  const app = await createTestApp({ dataDir: directory });
  t.after(async () => {
    await app.close();
    assert.equal(dirname(resolve(directory)), resolve(tmpdir()));
    await rm(directory, { recursive: true, force: true });
  });
  const scenario = '## 现有实现\n\n提交导出后直接下载。[代码：export.mjs#L2]\n\n文件名由标准命名器导出。[代码：export.mjs#L4]\n\n## 拟议设计\n\n提交后排队，在完成后提供下载。\n\n## 验收\n\n提交导出后等待完成，预计下载响应可读取。\n\n```js\nconst job = await enqueue();\n```';
  let request;
  const upstream = http.createServer(async (req, res) => {
    let body = '';
    for await (const data of req) body += data;
    request = JSON.parse(body);
    if (request.tools) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ choices: [{ message: { content: '开始撰写' } }] }));
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    res.end(`data: ${JSON.stringify({ choices: [{ delta: { content: scenario }, finish_reason: 'stop' }] })}\n\ndata: [DONE]\n\n`);
  });
  await listenHttp(upstream);
  t.after(() => new Promise(resolve => { upstream.closeAllConnections(); upstream.close(resolve); }));
  const boot = await (await fetch(`${app.url}/api/bootstrap`)).json();
  const call = (path, method, body) => fetch(`${app.url}${path}`, { method, headers: { 'Content-Type': 'application/json', 'X-Workspace-Token': boot.token }, body: JSON.stringify(body) });
  const template = boot.templates.find(item => item.id === 'technical-change');
  assert.equal(template.title, '已有系统改造方案');
  const providerResponse = await call('/api/providers', 'POST', { name: '技术方案模拟模型', baseUrl: `http://127.0.0.1:${upstream.address().port}/v1`, model: 'fixture' });
  assert.equal(providerResponse.status, 200);
  const { provider } = await providerResponse.json();
  const sources = [
    { id: 'export', name: 'export.mjs', text: 'export async function exportFile() {\r\n  return sendFile();\r\n}\r\nexport const exportName = standardName();\r\n' },
    { id: 'disabled', name: 'notes.py', text: 'disabled-test-material', enabled: false }
  ];
  const created = await call('/api/documents', 'POST', { title: '后台导出改造', html: markdownToHtml(template.content), templateId: template.id, sources });
  assert.equal(created.status, 201);
  let { document } = await created.json();
  const path = `/api/documents/${document.id}`;
  const stream = await (await call('/api/generate', 'POST', { providerId: provider.id, documentId: document.id, revision: document.revision, mode: 'write', prompt: '将导出任务改成后台排队。' })).text();
  assert.match(stream, /event: done/);
  assert.match(stream, /提交导出后直接下载/);
  const context = JSON.parse(request.messages[1].content);
  assert.match(context.sources[0].text, /2:   return sendFile\(\);/);
  assert.equal(context.sources.length, 1);
  assert.match(request.messages[0].content, /只有给出实际运行证据时才能称已通过/);
  async function save(changes) {
    const response = await call(path, 'PUT', { ...document, ...changes });
    assert.equal(response.status, 200);
    ({ document } = await response.json());
  }
  const evidence = (options = {}) => call(`${path}/evidence`, 'POST', { revision: document.revision, ...options });
  await save({ html: markdownToHtml(scenario) });
  assert.deepEqual((await (await evidence()).json()).evidence.code.rows.map(row => row.status), ['current', 'current']);

  await save({ sources: [{ ...sources[0], text: sources[0].text.replace('sendFile()', 'enqueue()') }, sources[1]] });
  const { rows } = (await (await evidence()).json()).evidence.code;
  assert.deepEqual(rows.map(row => row.status), ['changed', 'current']);
  assert.match(rows[0].text, /提交导出后直接下载/);
  assert.match(rows[0].previous, /sendFile/);
  assert.match(rows[0].current, /enqueue/);
  assert.equal(documentBackup([document]).documents[0].codeEvidence.length, 2);
  const delivery = await (await call(`${path}/delivery-check`, 'POST', { revision: document.revision })).json();
  assert.ok(delivery.report.issues.some(issue => issue.title === '代码依据待复核'));
  assert.equal((await evidence({ revision: document.revision - 1, confirmCodeReference: rows[0].key })).status, 409);
  const confirmed = await (await evidence({ confirmCodeReference: rows[0].key })).json();
  assert.equal(confirmed.evidence.code.rows[0].status, 'current');
  assert.equal(confirmed.forRevision, document.revision + 1);

  const docx = await call('/api/export/docx', 'POST', { title: document.title, blocks: [{ type: 'paragraph', text: rows[0].text }, { type: 'code', text: '  const job = await enqueue();' }] });
  assert.equal(docx.status, 200);
  const bytes = Buffer.from(await docx.arrayBuffer());
  assert.ok(bytes.includes(Buffer.from('Consolas')));
  assert.ok(bytes.includes(Buffer.from('[代码：export.mjs#L2]')));
});

test('Markdown 导出的代码块可重新导入并保留缩进与内含围栏', t => {
  const originalNode = globalThis.Node;
  globalThis.Node = { TEXT_NODE: 3 };
  t.after(() => { if (originalNode) globalThis.Node = originalNode; else delete globalThis.Node; });
  const text = '  const fence = `example`;\n```\n  next();';
  const markdown = editorMarkdown({ childNodes: [{ nodeType: 1, nodeName: 'PRE', textContent: text }] });
  assert.equal(markdown, '````\n' + text + '\n````');
  assert.equal(markdownToHtml(markdown), `<pre><code>${text}</code></pre>`);
});
