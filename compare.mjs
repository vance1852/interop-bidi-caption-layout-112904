// compare.mjs — 本地对照工具。
// 对照实际设备回执与编译结果；点击/查字位置追到当时真正显示的内容；
// 未覆盖的行只作为待检；可查询同一逻辑字符在不同设备上的落位差异。
// 用法：
//   node compare.mjs [资料目录] [--index <逻辑序号> | --char <字符>] [--json]

import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { readInput } from './input.mjs';
import { compileDelivery, compileForWidth } from './compile.mjs';
import { rowSpans, visibleNames } from './layout.mjs';

export function compareDelivery(source, records) {
  const compiled = compileDelivery(source, records);
  const revisions = [...(records.replies ?? []), ...(records.clicks ?? [])].map(r => r.revision ?? 0);
  const currentRevision = revisions.length ? Math.max(...revisions) : 0;

  // 布局按（设备, 宽度）建立映射：同一设备以实际 reply.wid 和 revision 确定映射
  const layouts = new Map();
  const layoutFor = (device, wid) => {
    const key = `${device}@${wid}`;
    if (!layouts.has(key)) {
      const target = records.targets?.[device];
      if (!target) return null;
      if (wid === target.cols) {
        layouts.set(key, { layout: compiled.targets[device], historical: false });
      } else {
        layouts.set(key, { layout: compileForWidth(source, records, device, wid), historical: true });
      }
    }
    return layouts.get(key);
  };

  const replies = (records.replies ?? []).map((rep, i) => {
    const entry = layoutFor(rep.device, rep.wid);
    if (!entry) {
      return { i, device: rep.device, wid: rep.wid, revision: rep.revision, row: rep.row, verdict: '无法对照', details: [`未知端点 ${rep.device}`], notes: [] };
    }
    const { layout, historical } = entry;
    const target = records.targets[rep.device];
    const notes = [];
    if (historical) {
      notes.push(`回执宽度 ${rep.wid} 为前一次的宽度设置（当前 ${target.cols}），按当前声明以宽度 ${rep.wid} 重算`);
    }
    if ((rep.revision ?? currentRevision) !== currentRevision) {
      notes.push(`回执修订 rev${rep.revision} 早于当前 rev${currentRevision}`);
    }
    const details = [];
    const row = layout.rowsOut[rep.row];
    if (!row) {
      details.push(`设备报告了布局之外的第 ${rep.row} 行（布局共 ${layout.rowsOut.length} 行）`);
    } else {
      if (rep.visible) {
        const expected = visibleNames(row);
        if (JSON.stringify(expected) !== JSON.stringify(rep.visible)) {
          details.push(`可见顺序不符：设备 ${JSON.stringify(rep.visible)}，按声明应为 ${JSON.stringify(expected)}`);
        }
      }
      const spans = rowSpans(row);
      for (const gr of rep.glyphRuns ?? []) {
        const exp = spans.find(s => s.frag === gr.segment);
        if (!exp) {
          details.push(`片段 ${gr.segment} 不应出现在第 ${rep.row} 行（设备报告列 ${gr.start}–${gr.end}）`);
        } else if (exp.from !== gr.start || exp.to !== gr.end) {
          details.push(`片段 ${gr.segment} 列范围不符：设备 ${gr.start}–${gr.end}，应为 ${exp.from}–${exp.to}`);
        }
      }
      if ((rep.glyphRuns ?? []).length) {
        for (const s of spans) {
          if (!rep.glyphRuns.some(g => g.segment === s.frag)) {
            details.push(`设备未报告片段 ${s.frag} 的字宽列范围（应为 ${s.from}–${s.to}）`);
          }
        }
      }
    }
    return {
      i, device: rep.device, wid: rep.wid, revision: rep.revision, row: rep.row,
      verdict: details.length ? '不一致' : '一致', details, notes,
    };
  });

  // 待检行：当前宽度布局中有内容、但回执未覆盖的行
  const pending = [];
  for (const [device, target] of Object.entries(records.targets ?? {})) {
    for (const row of compiled.targets[device].rowsOut) {
      const covered = (records.replies ?? []).some(r =>
        r.device === device && r.wid === target.cols && r.row === row.row);
      if (!covered && row.runs.length) {
        pending.push({ device, row: row.row, frags: visibleNames(row) });
      }
    }
  }

  const clicks = (records.clicks ?? []).map(click => resolveClick(click, records, layoutFor, compiled));
  return { compiled, currentRevision, replies, pending, clicks, diagnostics: compiled.diagnostics };
}

// 点击/查字位置 → 当时真正显示的内容：优先用同（设备, 宽度）的设备回执，
// 回执未含字宽列范围时退回编译布局推断
function resolveClick(click, records, layoutFor, compiled) {
  const [row, col] = click.at;
  const entry = layoutFor(click.device, click.wid);
  if (!entry) return { click, resolution: null, note: `未知端点 ${click.device}` };
  const { layout } = entry;

  const linkOf = logical => {
    const sel = layout.selectable.find(s => s.logical && logical >= s.logical[0] && logical <= s.logical[1]);
    return sel ? sel.id : null;
  };
  const receipt = (records.replies ?? []).find(r =>
    r.device === click.device && r.wid === click.wid && r.row === row && r.glyphRuns);
  if (receipt) {
    const gr = receipt.glyphRuns.find(g => g.start <= col && col < g.end);
    if (!gr) {
      return { click, resolution: null, note: `设备回执中第 ${row} 行第 ${col} 列为空白` };
    }
    const frag = layout.fragments.find(f => f.name === gr.segment);
    const cells = layout.logical.filter(c => c.frag === gr.segment);
    // 回执列范围按片段方向展开：L 从左往右，R 从右往左（视觉上反向）
    const seq = frag?.dir === 'R' ? [...cells].reverse() : cells;
    const offset = col - gr.start;
    let cum = 0;
    for (const cell of seq) {
      if (offset < cum + cell.w) {
        return {
          click,
          resolution: {
            frag: gr.segment, ch: cell.ch, logical: cell.i,
            link: linkOf(cell.i),
            source: `设备回执 rev${receipt.revision}`,
            currentLayout: compiled.targets[click.device]?.index[cell.i] ?? null,
          },
        };
      }
      cum += cell.w;
    }
    return { click, resolution: null, note: `回执列范围 ${gr.start}–${gr.end} 内无法定位第 ${col} 列` };
  }

  const rowLayout = layout.rowsOut[row];
  const cell = rowLayout?.runs.flatMap(r => r.cells)
    .find(c => c.col <= col && col < c.col + Math.max(c.w, 1));
  if (cell) {
    return {
      click,
      resolution: {
        frag: layout.logical[cell.i].frag, ch: cell.ch, logical: cell.i,
        link: linkOf(cell.i),
        source: '编译布局推断（回执未含字宽列范围）',
        currentLayout: compiled.targets[click.device]?.index[cell.i] ?? null,
      },
    };
  }
  return { click, resolution: null, note: `第 ${row} 行第 ${col} 列在编译布局中为空白或布局之外` };
}

// 同一逻辑字符在不同设备上的落位与原因
export function explainLogical(source, records, index) {
  const compiled = compileDelivery(source, records);
  const probe = Object.values(compiled.targets)[0];
  const cell = probe?.logical[index];
  if (!cell) return { index, error: `逻辑序号 ${index} 不存在（共 ${probe?.logical.length ?? 0} 个字符簇）` };

  const entries = [];
  const seen = new Set();
  const push = (layout, historical) => {
    const pos = layout.index[index];
    const mode = layout.isolates ? '内联（端点支持隔离）' : '分段（端点无隔离能力，按方向分组分行）';
    entries.push({
      device: layout.device,
      cols: layout.cols,
      historical,
      ...(pos.row === null ? { note: `无法完整表达：${pos.reason}` } : { row: pos.row, col: pos.col }),
      why: `${layout.cols} 列 × ${layout.rows} 行，${mode}，基向 ${layout.base}`,
    });
    seen.add(`${layout.device}@${layout.cols}`);
  };
  for (const layout of Object.values(compiled.targets)) push(layout, false);
  for (const rep of records.replies ?? []) {
    const key = `${rep.device}@${rep.wid}`;
    if (!seen.has(key) && records.targets?.[rep.device]) {
      push(compileForWidth(source, records, rep.device, rep.wid), true);
    }
  }
  return { index, ch: cell.ch, frag: cell.frag, entries };
}

function formatReport(report, explain) {
  const lines = [];
  if (report.diagnostics.length) {
    lines.push('编译诊断：');
    for (const d of report.diagnostics) lines.push(`  - ${d}`);
  }
  lines.push('回执对照：');
  for (const r of report.replies) {
    const notes = r.notes.length ? `（${r.notes.join('；')}）` : '';
    lines.push(`  [${r.verdict}] ${r.device}@${r.wid} rev${r.revision} 第${r.row}行${notes}`);
    for (const d of r.details) lines.push(`    - ${d}`);
  }
  lines.push('待检行（回执未覆盖，只作为待检）：');
  if (!report.pending.length) lines.push('  （无）');
  for (const p of report.pending) lines.push(`  ${p.device} 第${p.row}行：${p.frags.join('、')}`);
  lines.push('点击追踪：');
  if (!report.clicks.length) lines.push('  （无）');
  for (const c of report.clicks) {
    const at = `${c.click.device}@${c.click.wid} (${c.click.at.join(', ')})`;
    if (!c.resolution) {
      lines.push(`  ${at} → ${c.note}`);
    } else {
      const r = c.resolution;
      const link = r.link ? `，链接 ${r.link}` : '';
      const cur = r.currentLayout && r.currentLayout.row !== null
        ? `；当前宽度布局中位于 第${r.currentLayout.row}行第${r.currentLayout.col}列`
        : '；当前宽度布局中无法完整表达';
      lines.push(`  ${at} → 片段 ${r.frag} 的 ${JSON.stringify(r.ch)}（逻辑序号 ${r.logical}${link}）；来源：${r.source}${cur}`);
    }
  }
  lines.push('无法完整表达的范围：');
  let anyLost = false;
  for (const [device, layout] of Object.entries(report.compiled.targets)) {
    for (const u of layout.unexpressible) {
      anyLost = true;
      lines.push(`  ${device}：片段 ${u.frag} 逻辑 ${u.from}–${u.to}（${u.reason}）`);
    }
  }
  if (!anyLost) lines.push('  （无）');
  if (explain) {
    if (explain.error) {
      lines.push(explain.error);
    } else {
      lines.push(`逻辑字符 ${explain.index}（${JSON.stringify(explain.ch)}，片段 ${explain.frag}）在各端点的位置：`);
      for (const e of explain.entries) {
        const pos = e.note ?? `第${e.row}行第${e.col}列`;
        const his = e.historical ? '（历史宽度）' : '';
        lines.push(`  ${e.device}@${e.cols}${his}：${pos} — ${e.why}`);
      }
    }
  }
  return lines.join('\n');
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const args = process.argv.slice(2);
  let folder = 'fixtures';
  let index = null;
  let char = null;
  let asJson = false;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--index') index = Number(args[++i]);
    else if (args[i] === '--char') char = args[++i];
    else if (args[i] === '--json') asJson = true;
    else folder = args[i];
  }
  const { source, records } = await readInput(folder);
  const text = source.toString('utf8');
  const report = compareDelivery(text, records);
  let explain = null;
  if (index !== null) {
    explain = explainLogical(text, records, index);
  } else if (char !== null) {
    const probe = Object.values(report.compiled.targets)[0];
    const hit = probe?.logical.find(c => c.ch === char || c.ch.normalize('NFC') === char.normalize('NFC'));
    explain = hit
      ? explainLogical(text, records, hit.i)
      : { error: `字符 ${JSON.stringify(char)} 未在编译结果中出现` };
  }
  if (asJson) {
    console.log(JSON.stringify({ report, explain }, null, 2));
  } else {
    console.log(formatReport(report, explain));
  }
}
