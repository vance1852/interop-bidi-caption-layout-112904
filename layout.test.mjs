import test from 'node:test';
import assert from 'node:assert/strict';
import { layoutParagraph, visibleNames, rowSpans } from './layout.mjs';

const rules = over => ({ base: 'R', clusters: [], clusterWidths: {}, keeps: [], labels: [], softs: [], ...over });
const frag = over => ({ name: 'f', text: '', dir: 'L', isolate: null, ...over });

test('keep 规则：括号归入隔离组方向，优先于两侧强方向', () => {
  const fragments = [frag({ name: 'm', text: 'a(b', dir: 'R', isolate: 'g' })];
  const withKeep = layoutParagraph({
    fragments, rules: rules({ keeps: [{ chars: ['(', ')'], group: 'g' }] }),
    target: { cols: 3, rows: 1, isolates: true },
  });
  assert.equal(withKeep.logical[1].dir, 'R'); // keep：随组方向
  const without = layoutParagraph({
    fragments, rules: rules(), target: { cols: 3, rows: 1, isolates: true },
  });
  assert.equal(without.logical[1].dir, 'L'); // 无 keep：随两侧强方向
});

test('无方向数字随两侧相同的强方向，否则随片段方向', () => {
  const mixed = layoutParagraph({
    fragments: [frag({ name: 'f', text: 'א12ב', dir: 'R' })],
    rules: rules(), target: { cols: 4, rows: 1, isolates: true },
  });
  assert.deepEqual(mixed.logical.map(c => c.dir), ['R', 'R', 'R', 'R']);
  const split = layoutParagraph({
    fragments: [frag({ name: 'f', text: 'a1ב', dir: 'L' })],
    rules: rules(), target: { cols: 3, rows: 1, isolates: true },
  });
  assert.equal(split.logical[1].dir, 'L'); // 两侧强方向不一，随片段方向
});

test('方向控制字符参与逻辑顺序但不占可见位置', () => {
  const layout = layoutParagraph({
    fragments: [frag({ name: 't', text: 'a‏b', dir: 'L' })],
    rules: rules({ base: 'L' }), target: { cols: 5, rows: 1, isolates: true },
  });
  assert.equal(layout.logical.length, 3);
  assert.equal(layout.logical[1].w, 0);
  assert.deepEqual(layout.index[0], { row: 0, col: 0 });
  assert.deepEqual(layout.index[1], { row: 0, col: 1 }); // 控制字符落位但不占宽
  assert.deepEqual(layout.index[2], { row: 0, col: 1 }); // b 仍在第 1 列
});

test('软换行不拆开组合字符', () => {
  const layout = layoutParagraph({
    fragments: [frag({ name: 't', text: 'é 中', dir: 'L' })],
    rules: rules({ base: 'L', clusters: [{ text: 'é', width: 1 }], clusterWidths: { 'é': 1 } }),
    target: { cols: 2, rows: 2, isolates: true },
  });
  assert.equal(layout.rowsOut.length, 2);
  assert.deepEqual(layout.rowsOut[0].runs[0].cells.map(c => c.ch), ['é', ' ']);
  assert.deepEqual(layout.rowsOut[1].runs[0].cells.map(c => c.ch), ['中']);
});

test('声明的 soft after 提供额外软换行点', () => {
  const layout = layoutParagraph({
    fragments: [frag({ name: 't', text: 'ab,cd', dir: 'L' })],
    rules: rules({ base: 'L', softs: [','] }),
    target: { cols: 3, rows: 2, isolates: true },
  });
  assert.equal(layout.rowsOut.length, 2);
  assert.deepEqual(layout.rowsOut[0].runs[0].cells.map(c => c.ch), ['a', 'b', ',']);
  assert.deepEqual(layout.rowsOut[1].runs[0].cells.map(c => c.ch), ['c', 'd']);
});

test('隔离组是不可拆原子项，超宽则报无法表达', () => {
  const layout = layoutParagraph({
    fragments: [frag({ name: 'i', text: 'אבג', dir: 'R', isolate: 'g' })],
    rules: rules(), target: { cols: 2, rows: 2, isolates: true },
  });
  assert.equal(layout.rowsOut.length, 0);
  assert.deepEqual(layout.unexpressible, [
    { frag: 'i', from: 0, to: 2, reason: '宽度 3 超过行宽 2，字符簇与方向边界不可拆分' },
  ]);
});

test('无隔离能力的端点分段显示，不靠删除方向边界换取一行', () => {
  const fragments = [
    frag({ name: 'i', text: 'אב', dir: 'R', isolate: 'g1' }),
    frag({ name: 'p', text: 'xy', dir: 'L' }),
  ];
  const segmented = layoutParagraph({
    fragments, rules: rules(), target: { cols: 4, rows: 2, isolates: false },
  });
  // 2+2 本可同放 4 列一行，但方向不同必须分行
  assert.equal(segmented.rowsOut.length, 2);
  assert.deepEqual(visibleNames(segmented.rowsOut[0]), ['i']);
  assert.deepEqual(visibleNames(segmented.rowsOut[1]), ['p']);
  const inline = layoutParagraph({
    fragments, rules: rules(), target: { cols: 4, rows: 2, isolates: true },
  });
  assert.equal(inline.rowsOut.length, 1);
  assert.deepEqual(visibleNames(inline.rowsOut[0]), ['p', 'i']); // 基向 R：i 在右
});

test('标注跟随原片段；片段无法表达时标注同样缺失', () => {
  const fragments = [
    frag({ name: 'i', text: 'אב', dir: 'R', isolate: 'g1' }),
    frag({ name: 'p', text: 'xy', dir: 'L' }),
  ];
  const labeled = layoutParagraph({
    fragments,
    rules: rules({ labels: [{ kind: 'link', id: 'doc', span: 'xy' }] }),
    target: { cols: 4, rows: 2, isolates: false },
  });
  assert.deepEqual(labeled.selectable[0].areas, [{ row: 1, from: 2, to: 4 }]); // 基向 R，行右对齐
  assert.equal(labeled.selectable[0].missing, false);
  const cramped = layoutParagraph({
    fragments,
    rules: rules({ labels: [{ kind: 'link', id: 'doc', span: 'xy' }] }),
    target: { cols: 4, rows: 1, isolates: false },
  });
  assert.equal(cramped.selectable[0].missing, true);
  assert.deepEqual(cramped.unexpressible, [
    { frag: 'p', from: 2, to: 3, reason: '超出可用行数 1' },
  ]);
});

test('行数不足时给出无法完整表达的具体逻辑范围', () => {
  const layout = layoutParagraph({
    fragments: [frag({ name: 't', text: 'ab cd', dir: 'L' })],
    rules: rules({ base: 'L' }), target: { cols: 3, rows: 1, isolates: true },
  });
  assert.deepEqual(visibleNames(layout.rowsOut[0]), ['t']);
  assert.deepEqual(layout.unexpressible, [
    { frag: 't', from: 3, to: 4, reason: '超出可用行数 1' },
  ]);
  assert.equal(layout.index[3].row, null);
});

test('同一普通片段的词换行后仍按片段方向保持相对顺序', () => {
  const layout = layoutParagraph({
    fragments: [frag({ name: 't', text: 'ab cd', dir: 'L' })],
    rules: rules(), target: { cols: 5, rows: 1, isolates: true },
  });
  // 基向 R 的行内，同一 L 片段的两个词不得被反转
  const cells = layout.rowsOut[0].runs.flatMap(r => r.cells);
  assert.deepEqual(cells.map(c => c.ch), ['a', 'b', ' ', 'c', 'd']);
  assert.deepEqual(rowSpans(layout.rowsOut[0]), [{ frag: 't', from: 0, to: 5 }]);
});
