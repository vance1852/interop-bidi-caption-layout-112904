import test from 'node:test';
import assert from 'node:assert/strict';
import { readInput } from './input.mjs';

test("可点击位置的宽度与当前宽度不同，存在多码点字符簇。", async () => {
  const { records } = await readInput();
  assert.notEqual(records.replies[0].wid,records.replies[1].wid);
  assert.equal(records.clicks[0].wid,records.replies[0].wid);
  assert.ok(Object.keys(records.glyphProfiles.basic).some(g=>[...g].length>1));
});
