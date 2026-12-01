// Compare explicit wording before mounting a guarded rewrite in the editor.
const terms = [
  ['意向', /计划(?:于)?|拟(?:于)?|打算|拟议/g],
  ['承诺', /承诺|保证|确保|必须|务必/g],
  ['预期', /预计|预期|有望/g],
  ['上限', /不超过|不得超过|最高(?:为)?|至多|最多|不高于|以内|以下/g],
  ['下限', /不少于|不得少于|最低(?:为)?|至少|不低于|以上/g],
  ['约数', /大约|约为|约|左右/g],
  ['条件', /前提(?:下)?|仅当|除非|若|如果|视情况|经.{0,8}?(?:批准|同意|审批)后/g],
  ['否定', /不得|禁止|不能|不予|不会|不可|不应|不再|不含|尚未|未能|未经|未获|未完成/g],
  ['数值', /\d[\d,，]*(?:\.\d+)?\s*(?:亿元|万元|元|[%％]|年|个月|月|日|天|项|人)?/g]
];

function signatures(text) {
  const found = [];
  for (const [label, re] of terms) {
    for (const m of text.matchAll(re)) {
      found.push({ label, offset: m.index, raw: m[0], key: label === '数值' ? m[0].replace(/[,，\s]/g, '').replace('％', '%') : label });
    }
  }
  found.sort((a, b) => a.offset - b.offset || b.raw.length - a.raw.length);
  let end = -1;
  return found.filter(item => {
    if (item.offset < end) return false;
    end = item.offset + item.raw.length;
    return true;
  });
}

export function changedMeaning(before, after) {
  const a = signatures(before), b = signatures(after);
  const warnings = [];
  for (const [label] of terms) {
    const old = a.filter(x => x.label === label), next = b.filter(x => x.label === label);
    if (old.map(x => x.key).join('|') !== next.map(x => x.key).join('|')) {
      warnings.push({ label, before: old.map(x => x.raw).join('、'), after: next.map(x => x.raw).join('、') });
    }
  }
  if (!warnings.length && a.map(x => x.key).join('|') !== b.map(x => x.key).join('|')) {
    warnings.push({ label: '限定词与数值的顺序', before: a.map(x => x.raw).join(' '), after: b.map(x => x.raw).join(' ') });
  }
  return warnings;
}
