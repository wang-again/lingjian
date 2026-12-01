// A match is a candidate for the author's review, even when the value matches exactly.
const dayText = /(?<![\d.])(?:(\d{4})\s*年\s*)?(\d{1,2})\s*月\s*(\d{1,2})\s*[日号]|(?<!\d)(\d{4})([-/.])(\d{1,2})\5(\d{1,2})(?!\d)/g;
const moneyText = /(?<![\d+\-负])(?<!\d[.,，])(?:人民币\s*)?(\d{1,3}(?:[,，]\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?)\s*(亿元|万元|元)(?![美欧港])/g;
const monthEnd = /(?<!\d)(?:(\d{4})\s*年\s*)?(\d{1,2})\s*月[底末]/g;
const quarterText = /(?:(\d{4})\s*(?:年\s*|(?=Q)))?(?:第?([一二三四1-4])季度|Q([1-4]))(?!\d)/gi;
const quarterDigits = '一二三四';
const currencyScale = { 元: 2, 万元: 6, 亿元: 10 };

function endDay(year, month) { return new Date(Date.UTC(year || 2000, month, 0)).getUTCDate(); }

function facts(text) {
  const items = [];
  for (const m of text.matchAll(dayText)) {
    const year = Number(m[1] || m[4] || 0), month = Number(m[2] || m[6]), day = Number(m[3] || m[7]);
    if (month >= 1 && month <= 12 && day >= 1 && day <= endDay(year, month)) {
      items.push({ kind: 'day', year, month, day, raw: m[0], offset: m.index, separator: m[5] });
    }
  }
  for (const m of text.matchAll(moneyText)) {
    // Normalize in decimal arithmetic so a change of unit is exact.
    const [whole, fraction = ''] = m[1].replace(/[,，]/g, '').split('.');
    const scale = currencyScale[m[2]];
    if (whole.length > 16 || fraction.length > scale) continue;
    items.push({ kind: 'money', digits: m[1], unit: m[2], value: BigInt(whole + fraction.padEnd(scale, '0')), raw: m[0], offset: m.index });
  }
  return items;
}

export function impactChange(before, after, unit = '') {
  const parse = value => facts(/^\s*\d[\d.,，]*\s*$/.test(value) ? value.trim() + unit : value);
  const old = parse(before), next = parse(after);
  if (old.length !== 1 || next.length !== 1 || old[0].kind !== next[0].kind) return null;
  const a = old[0], b = next[0];
  if (a.kind === 'day' ? (a.year === b.year && a.month === b.month && a.day === b.day) : a.value === b.value) return null;
  return { old: a, next: b };
}

function formattedAmount(value, written) {
  const scale = currencyScale[written.unit];
  const digits = String(value).padStart(scale + 1, '0');
  let whole = digits.slice(0, -scale);
  const separator = written.digits.match(/[,，]/)?.[0];
  if (separator) whole = whole.replace(/\B(?=(\d{3})+(?!\d))/g, separator);
  const decimals = written.digits.split('.')[1]?.length || 0;
  const fraction = digits.slice(-scale).replace(/0+$/, '').padEnd(decimals, '0');
  return written.raw.replace(written.digits, whole + (fraction ? '.' + fraction : ''));
}

function formattedDay(old, next, written) {
  const year = next.year || (written.year ? old.year || written.year : 0);
  const includeYear = written.year || (old.year && year !== old.year);
  if (written.separator && year) return [year, String(next.month).padStart(2, '0'), String(next.day).padStart(2, '0')].join(written.separator);
  return (includeYear && year ? year + '年' : '') + next.month + '月' + next.day + '日';
}

export function impactMatches(text, { old, next }) {
  const matches = [];
  const sameYear = year => !Number(year) || !old.year || Number(year) === old.year;
  function add(offset, raw, replacement, reason) {
    const prefix = text.slice(Math.max(0, offset - 120), offset);
    const suffix = text.slice(offset + raw.length, offset + raw.length + 120);
    const before = prefix.split(/[。！？；\n]/).pop();
    const after = suffix.split(/[。！？；\n]/)[0];
    const history = /原计划|原定|原预算|原批复|当时|此前|曾经|上年度|去年|最初|调整前/.test(before + raw + after);
    matches.push({ offset, raw, replacement, reason, history, before, after });
  }
  for (const item of facts(text)) {
    if (item.kind !== old.kind) continue;
    if (old.kind === 'money') {
      if (item.value === old.value) add(item.offset, item.raw, formattedAmount(next.value, item), '等值金额');
    } else if (sameYear(item.year) && item.month === old.month && item.day === old.day) {
      add(item.offset, item.raw, formattedDay(old, next, item), '相同日期');
    }
  }
  if (old.kind !== 'day') return matches;
  if (old.day === endDay(old.year, old.month)) {
    for (const m of text.matchAll(monthEnd)) {
      if (sameYear(m[1]) && Number(m[2]) === old.month) {
        add(m.index, m[0], formattedDay(old, next, { year: Number(m[1]) }), '月末表述');
      }
    }
  }
  const oldQ = Math.ceil(old.month / 3), newQ = Math.ceil(next.month / 3);
  if (oldQ !== newQ || (old.year && next.year && old.year !== next.year)) {
    for (const m of text.matchAll(quarterText)) {
      const q = Number(m[2] || m[3]) || quarterDigits.indexOf(m[2]) + 1;
      if (!sameYear(m[1]) || q !== oldQ) continue;
      const needYear = m[1] || (old.year && next.year && old.year !== next.year);
      const yr = needYear ? String(next.year || Number(m[1])) + (m[3] && !m[0].includes('年') ? '' : '年') : '';
      const replacement = m[3] ? 'Q' + newQ : (m[0].includes('第') ? '第' : '') + (Number(m[2]) ? newQ : quarterDigits[newQ - 1]) + '季度';
      add(m.index, m[0], yr + replacement, '季度表述');
    }
  }
  return matches.sort((a, b) => a.offset - b.offset);
}
