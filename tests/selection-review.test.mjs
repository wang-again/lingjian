import test from 'node:test';
import assert from 'node:assert/strict';
import { diffWords } from '../public/selection-review.js';

test('中文选区保留两处修改之间的数字和原文', () => {
  const diff = diffWords('甲：共12人，现已到。', '乙：共12人，均已到。');
  assert.ok(diff.some(part => part.type === 'same' && part.text.includes('共12人')));
  assert.deepEqual(diff.filter(part => part.type === 'del').map(part => part.text), ['甲', '现']);
  assert.deepEqual(diff.filter(part => part.type === 'ins').map(part => part.text), ['乙', '均']);
});

test('空选区、换行、长文和特殊字符均能从差异还原两个版本', () => {
  for (const [before, after] of [['', '新'], ['删', ''], ['a\n<原文>🙂', 'a\n<b>🙂'], ['甲'.repeat(800), '乙'.repeat(800)]]) {
    const changes = diffWords(before, after);
    assert.equal(changes.filter(part => part.type !== 'ins').map(part => part.text).join(''), before);
    assert.equal(changes.filter(part => part.type !== 'del').map(part => part.text).join(''), after);
  }
});
