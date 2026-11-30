import test from 'node:test';
import assert from 'node:assert/strict';
import { readInput } from './input.mjs';
import { compileDelivery, compileForWidth } from './compile.mjs';
import { compareDelivery, explainLogical } from './compare.mjs';

async function delivery() {
  const { source, records } = await readInput('fixtures');
  return { source: source.toString('utf8'), records };
}

test('编译：端点按隔离能力分别内联与分段，无法表达的范围具体可见', async () => {
  const { source, records } = await delivery();
  const { targets, diagnostics } = compileDelivery(source, records);
  assert.ok(diagnostics.some(d => d.includes('回退到 basic'))); // small 无同名字宽表

  const hall = targets.hall;
  assert.deepEqual(hall.visible, [['spec', 'model', 'info']]); // 基向 R 内联，info 在右
  assert.deepEqual(hall.spans[0].map(s => [s.frag, s.from, s.to]), [
    ['spec', 0, 4], ['model', 4, 11], ['info', 11, 16],
  ]);
  assert.deepEqual(hall.unexpressible, []);
  // 链接标注跟随型号片段：hall 上在第 0 行 5–10 列
  assert.deepEqual(hall.selectable[0].areas, [{ row: 0, from: 5, to: 10 }]);

  const small = targets.small;
  assert.deepEqual(small.visible, [['info'], ['model']]); // 无隔离能力：按方向分段
  assert.deepEqual(small.selectable[0].areas, [{ row: 1, from: 1, to: 6 }]); // 链接跟随 model
  assert.deepEqual(small.unexpressible, [
    { frag: 'spec', from: 12, to: 14, reason: '超出可用行数 2' },
  ]);
  // 宽度表对照：keep 的括号计入/不计入型号宽度
  assert.deepEqual(small.widthChecks, [
    { key: 'modelWithParens', expected: 7, actual: 7, ok: true },
    { key: 'modelWithoutParens', expected: 5, actual: 5, ok: true },
  ]);
});

test('对照：回执按 wid 与 revision 映射，历史宽度重算，未覆盖行只作待检', async () => {
  const { source, records } = await delivery();
  const report = compareDelivery(source, records);
  const [stale, current, hall] = report.replies;

  assert.equal(stale.verdict, '不一致'); // 设备删除方向边界换取一行
  assert.ok(stale.notes.some(n => n.includes('前一次的宽度设置')));
  assert.ok(stale.notes.some(n => n.includes('rev1')));
  assert.ok(stale.details.some(d => d.includes('model 不应出现在第 0 行')));

  assert.equal(current.verdict, '一致');
  assert.equal(hall.verdict, '一致');

  assert.deepEqual(report.pending, [{ device: 'small', row: 1, frags: ['model'] }]);
});

test('点击追踪：追到当时真正显示的内容，并给出当前布局对照', async () => {
  const { source, records } = await delivery();
  const report = compareDelivery(source, records);
  const [hit] = report.clicks;
  assert.equal(hit.resolution.frag, 'model');
  assert.equal(hit.resolution.ch, 'R');
  assert.equal(hit.resolution.logical, 7);
  assert.equal(hit.resolution.link, 'spec'); // 命中链接可选择区域
  assert.ok(hit.resolution.source.includes('设备回执'));
  assert.deepEqual(hit.resolution.currentLayout, { row: 1, col: 2 }); // 当前宽度下的位置
});

test('跨设备查询：同一逻辑字符落位不同，原因可述', async () => {
  const { source, records } = await delivery();
  const model = explainLogical(source, records, 7); // model 片段中的 R
  const at = (device, cols) => model.entries.find(e => e.device === device && e.cols === cols);
  assert.deepEqual([at('hall', 16).row, at('hall', 16).col], [0, 6]);
  assert.deepEqual([at('small', 7).row, at('small', 7).col], [1, 2]);
  assert.equal(at('small', 10).historical, true);
  assert.deepEqual([at('small', 10).row, at('small', 10).col], [1, 5]);

  const accent = explainLogical(source, records, 14); // spec 片段中的 é
  const small7 = accent.entries.find(e => e.device === 'small' && e.cols === 7);
  assert.ok(small7.note.includes('无法完整表达'));
  const hall16 = accent.entries.find(e => e.device === 'hall');
  assert.deepEqual([hall16.row, hall16.col], [0, 3]);
});

test('历史宽度按当前声明重算：small@10 的布局可独立编译', async () => {
  const { source, records } = await delivery();
  const layout = compileForWidth(source, records, 'small', 10);
  assert.equal(layout.cols, 10);
  // 宽度 10 时 model(7) 与 spec 的首词"中 "(3) 同行，仅 é 无法表达
  assert.deepEqual(layout.visible, [['info'], ['spec', 'model']]);
  assert.deepEqual(layout.spans[0], [{ frag: 'info', from: 5, to: 10 }]);
  assert.deepEqual(layout.unexpressible, [
    { frag: 'spec', from: 14, to: 14, reason: '超出可用行数 2' },
  ]);
});

test('无交付文本时，声明自身的内容行即为内容', async () => {
  const { compileDelivery: compile } = await import('./compile.mjs');
  const { targets, fragments } = compile(
    'paragraph p base rtl\n isolate rtl "אב" as word\n text "xy"',
    { targets: { dev: { cols: 4, rows: 1, isolates: true } }, glyphProfiles: {} },
  );
  assert.deepEqual(fragments.map(f => [f.name, f.dir, f.isolate]), [
    ['word', 'R', 'word'],
    ['text1', 'R', null],
  ]);
  assert.deepEqual(targets.dev.visible, [['text1', 'word']]);
});
