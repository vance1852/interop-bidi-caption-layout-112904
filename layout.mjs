// layout.mjs — 排版编译核心。
// 对每个端点输出三分结果：逻辑顺序（logical）、视觉位置（rowsOut/index）、
// 可选择区域（selectable），外加无法完整表达的具体范围（unexpressible）。
// 约定：
//  - 不拆开组合字符（字符簇为最小排布单位），方向控制字符不占可见字宽；
//  - 括号与无方向数字遵循设备排版子集：keep 规则优先，否则随同片段两侧
//    相同的强方向，再否则随片段方向；
//  - 隔离组为不可拆原子项；无隔离能力的端点按方向分段显示，
//    不靠删除方向边界换取一行。

import { clusterize, clusterClass, clusterWidth } from './clusters.mjs';

const sumW = cells => cells.reduce((s, c) => s + c.w, 0);

export function layoutParagraph({ fragments, rules, target, profile = {} }) {
  const diagnostics = [];
  const cols = target.cols;
  const maxRows = target.rows;
  const declared = rules.clusterWidths ?? {};

  // 1) 逻辑顺序：切簇、定类、量宽
  const cells = [];
  fragments.forEach((frag, fi) => {
    for (const ch of clusterize(frag.text, rules.clusters ?? [])) {
      const cls = clusterClass(ch);
      cells.push({
        i: cells.length, ch, cls,
        w: clusterWidth(ch, cls, profile, declared),
        frag: frag.name, fi, dir: null, row: null, col: null,
      });
    }
  });

  // 2) 方向解析（设备排版子集）
  const keepByGroup = new Map();
  for (const k of rules.keeps ?? []) {
    if (!keepByGroup.has(k.group)) keepByGroup.set(k.group, new Set());
    for (const ch of k.chars) keepByGroup.get(k.group).add(ch);
  }
  fragments.forEach((frag, fi) => {
    const mine = cells.filter(c => c.fi === fi);
    const keep = frag.isolate ? keepByGroup.get(frag.isolate) : null;
    mine.forEach((cell, j) => {
      if (cell.cls === 'CTL') { cell.dir = 'CTL'; return; }
      if (cell.cls !== 'N') { cell.dir = cell.cls; return; }
      // keep 规则：归入指定隔离组的方向（如括号随型号）
      if (keep?.has(cell.ch)) { cell.dir = frag.dir; return; }
      // 无方向字符（括号、数字、标点）：随同片段两侧相同的强方向，否则随片段方向
      let l = null;
      let r = null;
      for (let k = j - 1; k >= 0; k--) {
        if (mine[k].cls === 'L' || mine[k].cls === 'R') { l = mine[k].cls; break; }
      }
      for (let k = j + 1; k < mine.length; k++) {
        if (mine[k].cls === 'L' || mine[k].cls === 'R') { r = mine[k].cls; break; }
      }
      cell.dir = l && l === r ? l : frag.dir;
    });
  });

  // 3) 排版项：隔离组为原子项；普通片段在软换行点（空白或声明的 soft after）分词
  const softs = rules.softs ?? [];
  const items = [];
  fragments.forEach((frag, fi) => {
    const mine = cells.filter(c => c.fi === fi);
    if (!mine.length) return;
    if (frag.isolate) {
      items.push({ frag, dir: frag.dir, parts: [mine] });
      return;
    }
    const parts = [];
    let cur = [];
    let upto = '';
    for (const cell of mine) {
      cur.push(cell);
      upto += cell.ch;
      if (/\s/.test(cell.ch) || softs.some(s => s && upto.endsWith(s))) {
        parts.push(cur);
        cur = [];
      }
    }
    if (cur.length) parts.push(cur);
    items.push({ frag, dir: frag.dir, parts });
  });

  // 4) 分行：软换行；不拆开字符簇，不靠删除方向边界换取一行
  const rows = [];
  const lost = [];
  const openRow = () => {
    if (rows.length >= maxRows) return null;
    const row = { units: [], w: 0 };
    rows.push(row);
    return row;
  };
  let cur = null;
  const lose = (part, reason) => {
    for (const cell of part) lost.push({ cell, reason });
  };
  const place = (frag, dir, part) => {
    const w = sumW(part);
    if (w > cols) {
      return lose(part, `宽度 ${w} 超过行宽 ${cols}，字符簇与方向边界不可拆分`);
    }
    if (!cur || cur.w + w > cols) cur = openRow();
    if (!cur) return lose(part, `超出可用行数 ${maxRows}`);
    cur.units.push({ frag: frag.name, dir, cells: part, w });
    cur.w += w;
    return undefined;
  };
  if (target.isolates) {
    for (const item of items) for (const part of item.parts) place(item.frag, item.dir, part);
  } else {
    // 分段显示：方向不同的相邻片段不得同行
    let prevDir = null;
    for (const item of items) {
      if (prevDir && item.dir !== prevDir) cur = null;
      for (const part of item.parts) place(item.frag, item.dir, part);
      prevDir = item.dir;
    }
  }

  // 5) 视觉位置：同一普通片段的相邻词先并回一个单位，再按基向落位；
  //    单位内按片段方向排布字簇
  const rowsOut = rows.map((row, ri) => {
    const units = [];
    for (const u of row.units) {
      const last = units[units.length - 1];
      if (last && last.frag === u.frag && last.dir === u.dir) {
        last.cells.push(...u.cells);
        last.w += u.w;
      } else {
        units.push({ ...u, cells: [...u.cells] });
      }
    }
    let pen = rules.base === 'R' ? cols : 0;
    const runs = units.map(u => {
      const x = rules.base === 'R' ? pen - u.w : pen;
      pen = rules.base === 'R' ? x : pen + u.w;
      let cum = 0;
      const cellsOut = u.cells.map(cell => {
        cell.row = ri;
        cell.col = u.dir === 'R' ? x + u.w - cum - cell.w : x + cum;
        cum += cell.w;
        return { i: cell.i, ch: cell.ch, col: cell.col, w: cell.w };
      });
      return { frag: u.frag, dir: u.dir, x, w: u.w, cells: cellsOut };
    });
    return { row: ri, runs };
  });

  // 6) 可选择区域：标注跟随原片段的实际落位
  const logicalText = cells.map(c => c.ch).join('');
  const starts = [];
  {
    let acc = 0;
    for (const c of cells) { starts.push(acc); acc += c.ch.length; }
  }
  const selectable = (rules.labels ?? []).map(lb => {
    const at = logicalText.indexOf(lb.span);
    if (at < 0) {
      diagnostics.push(`标注 ${lb.id} 未找到对应片段 ${JSON.stringify(lb.span)}`);
      return { id: lb.id, kind: lb.kind, span: lb.span, missing: true, areas: [] };
    }
    const from = starts.findIndex(s => s === at);
    const end = at + lb.span.length;
    let to = -1;
    for (let k = 0; k < cells.length; k++) if (starts[k] < end) to = k;
    if (from < 0 || to < from || starts[to] + cells[to].ch.length !== end) {
      diagnostics.push(`标注 ${lb.id} 的片段 ${JSON.stringify(lb.span)} 未对齐字符簇边界`);
      return { id: lb.id, kind: lb.kind, span: lb.span, missing: true, areas: [] };
    }
    const byRow = new Map();
    let missing = false;
    for (const cell of cells.slice(from, to + 1)) {
      if (cell.row === null) { missing = true; continue; }
      if (!byRow.has(cell.row)) byRow.set(cell.row, []);
      byRow.get(cell.row).push(cell);
    }
    const areas = [...byRow.entries()]
      .map(([row, cs]) => ({
        row,
        from: Math.min(...cs.map(c => c.col)),
        to: Math.max(...cs.map(c => c.col + c.w)),
      }))
      .sort((a, b) => a.row - b.row);
    return { id: lb.id, kind: lb.kind, span: lb.span, logical: [from, to], missing, areas };
  });

  // 7) 无法完整表达的具体范围（按片段与连续逻辑序号合并）
  const reasonByCell = new Map();
  for (const { cell, reason } of lost) reasonByCell.set(cell.i, reason);
  const unexpressible = [];
  for (const { cell, reason } of lost) {
    const last = unexpressible[unexpressible.length - 1];
    if (last && last.frag === cell.frag && last.to === cell.i - 1 && last.reason === reason) {
      last.to = cell.i;
    } else {
      unexpressible.push({ frag: cell.frag, from: cell.i, to: cell.i, reason });
    }
  }

  const index = cells.map(c => (c.row === null
    ? { row: null, reason: reasonByCell.get(c.i) ?? '未排布' }
    : { row: c.row, col: c.col }));

  return {
    base: rules.base,
    cols,
    rows: maxRows,
    isolates: !!target.isolates,
    fragments: fragments.map(f => ({ name: f.name, dir: f.dir, isolate: f.isolate })),
    logical: cells.map(c => ({ i: c.i, ch: c.ch, frag: c.frag, cls: c.cls, dir: c.dir, w: c.w })),
    rowsOut,
    visible: rowsOut.map(visibleNames),
    spans: rowsOut.map(rowSpans),
    selectable,
    unexpressible,
    index,
    diagnostics,
  };
}

// 同一行内各片段占据的列范围（相邻同片段合并），按视觉从左到右排序
export function rowSpans(row) {
  const sorted = [...row.runs].sort((a, b) => a.x - b.x);
  const spans = [];
  for (const r of sorted) {
    const last = spans[spans.length - 1];
    if (last && last.frag === r.frag && last.to === r.x) {
      last.to = r.x + r.w;
    } else {
      spans.push({ frag: r.frag, from: r.x, to: r.x + r.w });
    }
  }
  return spans;
}

// 同一行内可见片段名，按视觉从左到右
export function visibleNames(row) {
  return rowSpans(row).map(s => s.frag);
}
