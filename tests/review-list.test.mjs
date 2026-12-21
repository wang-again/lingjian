import assert from 'node:assert/strict';
import test from 'node:test';
import {parseReview} from '../public/review-list.js';
import {buildMessages} from '../lib/prompts.mjs';

test('accepts structured reviews, including empty lists and deletions', () => {
  const change = {before:'重复',after:'',reason:'删去赘词'};
  const report = {summary:'核对措辞',changes:[change]};
  assert.deepEqual(parseReview('```json\n'+JSON.stringify(report)+'\n```'),report);
  assert.deepEqual(parseReview('{"summary":"通过","changes":[]}'),{summary:'通过',changes:[]});
});

test('unsupported or incomplete reviews stay readable without executable edits', () => {
  for (const value of ['普通意见','null','{"summary":', '{"summary":"建议","changes":[{"before":"原文"}]}']) {
    assert.equal(parseReview(value),null);
  }
});

test('only the editor opts into the structured review response', () => {
  const doc = {title:'测试',html:'<p>原文</p>',sources:[]};
  const request = {mode:'review',prompt:'检查逻辑'};
  assert.match(buildMessages(doc,{...request,reviewFormat:'changes'})[0].content,/"changes"/);
  assert.doesNotMatch(buildMessages(doc,request)[0].content,/"changes"/);
});
