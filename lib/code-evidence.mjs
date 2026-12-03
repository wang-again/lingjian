import { createHash } from 'node:crypto';
import { parseBlocks } from './html-blocks.mjs';
import { isCodeSource } from '../public/code-sources.js';

const referencePattern = /[\[【]\s*(?:代码|code)\s*[：:]\s*([^\]】#\n]{1,200})#L(\d{1,6})(?:-L(\d{1,6}))?\s*[\]】]/gi;
const referenceLimit = 80;
const quoteLimit = 1000;
const digest = text => createHash('sha256').update(text).digest('hex');
export const codeLines = text => text.replace(/\r\n?/g, '\n').replace(/\n$/, '').split('\n');
export const withoutCodeReferences = text => text.replace(referencePattern, '');

function codeReferences(html) {
  const references = [];
  if (!/#L\d/i.test(html)) return { references, truncated: false };
  for (const block of parseBlocks(html)) {
    if (block.tag === 'pre') continue;
    for (const match of block.text.matchAll(referencePattern)) {
      if (references.length === referenceLimit) return { references, truncated: true };
      const name = match[1].trim();
      const start = Number(match[2]), end = Number(match[3] ?? match[2]);
      const key = `${name}#L${start}-L${end}`;
      references.push({ key, name, start, end, marker: match[0], paragraph: block.blockIndex, text: block.text.slice(Math.max(0, match.index - 150), match.index + match[0].length + 140) });
    }
  }
  return { references, truncated: false };
}

function codeVersions(sources) {
  const files = new Map();
  for (const source of sources) {
    if (!isCodeSource(source.name) || source.enabled === false) continue;
    const lines = files.has(source.name) ? null : codeLines(source.text);
    files.set(source.name, lines);
  }
  return files;
}

function currentRange(reference, files) {
  const { name, start, end } = reference;
  const lines = files.get(name);
  if (!lines || start < 1 || end < start || end - start >= 30 || end > lines.length) return null;
  const text = lines.slice(start - 1, end).join('\n');
  if (!text.trim()) return null;
  return { hash: digest(text), quote: text.length > quoteLimit ? `${text.slice(0, quoteLimit - 1)}…` : text };
}

function relocatedRange(reference, lines, baseline) {
  const count = reference.end - reference.start + 1;
  if (!lines || count < 1 || count > 30) return null;
  const sample = baseline.quote.split('\n');
  const pivot = sample.findIndex(line => line.trim());
  if (pivot < 0) return null;
  const clue = sample[pivot].replace(/…$/, '');
  if (!clue) return null;
  let located = null;
  for (let offset = 0; offset + count <= lines.length; offset++) {
    if (!lines[offset + pivot]?.startsWith(clue)) continue;
    if (digest(lines.slice(offset, offset + count).join('\n')) !== baseline.hash) continue;
    if (located) return null;
    located = { start: offset + 1, end: offset + count };
  }
  return located;
}

export function captureCodeEvidence(html, sources, previous = [], confirmedKey = null) {
  const { references } = codeReferences(html);
  if (!references.length) return previous;
  const files = codeVersions(sources);
  const saved = new Map(previous.map(item => [item.key, item]));
  const next = new Map();
  for (const reference of references) {
    const { key } = reference;
    if (next.has(key)) continue;
    const prior = saved.get(key);
    const version = key !== confirmedKey && prior ? prior : currentRange(reference, files) || prior;
    if (version) next.set(key, { ...version, key });
  }
  return [...next.values(), ...previous.filter(item => !next.has(item.key))].slice(0, referenceLimit);
}

export function checkCodeEvidence(html, sources, baseline = []) {
  const { references, truncated } = codeReferences(html);
  const files = references.length ? codeVersions(sources) : new Map();
  const saved = new Map(baseline.map(item => [item.key, item]));
  const rows = references.map(reference => {
    const current = currentRange(reference, files);
    const previous = saved.get(reference.key);
    const relocated = previous && previous.hash !== current?.hash ? relocatedRange(reference, files.get(reference.name), previous) : null;
    const status = relocated ? 'moved' : !current ? (files.get(reference.name) === null ? 'ambiguous' : 'missing')
      : !previous ? 'unconfirmed' : previous.hash === current.hash ? 'current' : 'changed';
    return { ...reference, status, previous: previous?.quote ?? '', current: relocated ? previous.quote : current?.quote ?? '', ...(relocated ? { relocated } : {}) };
  });
  return { rows, truncated };
}

export function restoreCodeEvidence(value) {
  if (!Array.isArray(value)) return [];
  return value.slice(0, referenceLimit).filter(item => item && typeof item.key === 'string' && item.key.length <= 220
    && typeof item.hash === 'string' && /^[0-9a-f]{64}$/.test(item.hash)
    && typeof item.quote === 'string' && item.quote.length <= quoteLimit)
    .map(({ key, hash, quote }) => ({ key, hash, quote }));
}
