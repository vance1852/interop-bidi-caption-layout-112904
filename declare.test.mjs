import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { parseDeclaration } from './declare.mjs';

test('解析随附的源声明 program.txt', async () => {
  const source = await readFile('fixtures/program.txt', 'utf8');
  const decl = parseDeclaration(source);
  assert.deepEqual(decl.paragraph, { name: 'box', base: 'R' });
  assert.deepEqual(decl.isolates, [
    { dir: 'R', text: 'עברית' },
    { dir: 'L', text: 'XR-12' },
  ]);
  assert.deepEqual(decl.clusters, [{ text: 'é', width: 1 }]); // e + ́（NFD）
  assert.deepEqual(decl.keeps, [{ chars: ['(', ')'], group: 'model' }]);
  assert.deepEqual(decl.labels, [{ kind: 'link', id: 'spec', span: 'XR-12' }]);
});

test('声明可写软换行、普通文字与命名', () => {
  const decl = parseDeclaration([
    'paragraph p base ltr',
    ' text "hello world" as greeting',
    ' isolate rtl "אב" as word # 行内注释',
    ' soft after ","',
  ].join('\n'));
  assert.equal(decl.paragraph.base, 'L');
  assert.deepEqual(decl.texts, [{ text: 'hello world', name: 'greeting' }]);
  assert.deepEqual(decl.isolates, [{ dir: 'R', text: 'אב', name: 'word' }]);
  assert.deepEqual(decl.softs, [',']);
  assert.deepEqual(decl.content.map(c => c.kind), ['text', 'isolate']);
});

test('语法错误带行号', () => {
  assert.throws(() => parseDeclaration('paragraph p base ltr\n frobnicate "x"'), /第 2 行/);
  assert.throws(() => parseDeclaration('cluster "x" width -1'), /第 1 行/);
  assert.throws(() => parseDeclaration('isolate tlr "x"'), /方向应为 ltr 或 rtl/);
});
