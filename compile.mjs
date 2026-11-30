// compile.mjs — 短文排版声明编译器。
// 输入：声明（program.txt）+ 交付资料（records.json 的文本、字宽表、端点）。
// 输出：每个端点的显示片段（逻辑顺序、视觉位置、可选择区域、无法表达的范围）。
// 用法：node compile.mjs [资料目录]   （默认 fixtures）

import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { readInput } from './input.mjs';
import { parseDeclaration } from './declare.mjs';
import { layoutParagraph } from './layout.mjs';

export function buildRules(decl) {
  return {
    base: decl.paragraph?.base ?? 'L',
    clusters: decl.clusters,
    clusterWidths: Object.fromEntries(decl.clusters.map(c => [c.text.normalize('NFC'), c.width])),
    keeps: decl.keeps,
    labels: decl.labels,
    softs: decl.softs,
  };
}

// 内容来源：交付文本（records.segments）优先；否则用声明自身的内容行。
// 交付文本存在时，声明中的 isolate 字面量用于钉住对应隔离组的方向。
export function buildFragments(decl, records, diagnostics) {
  const segments = records.segments ?? [];
  if (segments.length) {
    const fragments = segments.map((s, i) => ({
      name: s.id ?? s.isolate ?? `seg${i}`,
      text: s.text ?? '',
      dir: s.dir,
      isolate: s.isolate ?? null,
    }));
    for (const iso of decl.isolates) {
      const hit = fragments.find(f => f.text.includes(iso.text)
        || f.text.normalize('NFC').includes(iso.text.normalize('NFC')));
      if (!hit) {
        diagnostics.push(`声明的隔离文字 ${JSON.stringify(iso.text)} 未匹配到交付文本`);
      } else if (hit.dir !== iso.dir) {
        diagnostics.push(`隔离文字 ${JSON.stringify(iso.text)} 方向不符：声明 ${iso.dir}，交付 ${hit.dir}`);
      }
    }
    return fragments;
  }
  return decl.content.map((c, i) => ({
    name: c.name ?? `${c.kind}${i}`,
    text: c.text,
    dir: c.dir ?? decl.paragraph?.base ?? 'L',
    isolate: c.kind === 'isolate' ? (c.name ?? `${c.kind}${i}`) : null,
  }));
}

// 字宽表选择：端点可用 profile 字段点名；同名表优先；否则回退 basic（并记录诊断）
function profileFor(records, device, target, diagnostics) {
  const profiles = records.glyphProfiles ?? {};
  let name = target.profile ?? (profiles[device] ? device : null);
  if (!name) {
    name = profiles.basic ? 'basic' : (Object.keys(profiles)[0] ?? null);
    if (name) diagnostics.push(`端点 ${device} 无同名字宽表，回退到 ${name}`);
  }
  const table = {};
  for (const [k, v] of Object.entries(profiles[name] ?? {})) table[k.normalize('NFC')] = v;
  return { name, table };
}

// 宽度表对照：keep 规则声明的随组字符（如括号）计入/不计入隔离组字宽，
// 与交付宽度表中的 <组>WithParens / <组>WithoutParens 核对。
function widthChecks(records, rules, layout) {
  const widths = records.widths ?? {};
  const out = [];
  for (const keep of rules.keeps ?? []) {
    const cells = layout.logical.filter(c =>
      layout.fragments.find(f => f.name === c.frag)?.isolate === keep.group);
    if (!cells.length) continue;
    const withAll = cells.reduce((s, c) => s + c.w, 0);
    const without = cells.filter(c => !keep.chars.includes(c.ch)).reduce((s, c) => s + c.w, 0);
    for (const [key, actual] of [
      [`${keep.group}WithParens`, withAll],
      [`${keep.group}WithoutParens`, without],
    ]) {
      if (key in widths) out.push({ key, expected: widths[key], actual, ok: widths[key] === actual });
    }
  }
  return out;
}

function compileTarget(decl, rules, fragments, records, device, target, diagnostics) {
  const { name, table } = profileFor(records, device, target, diagnostics);
  const layout = layoutParagraph({ fragments, rules, target, profile: table });
  layout.device = device;
  layout.profile = name;
  layout.widthChecks = widthChecks(records, rules, layout);
  return layout;
}

// 按当前声明与交付资料编译所有端点
export function compileDelivery(source, records) {
  const decl = parseDeclaration(source);
  const diagnostics = [];
  const rules = buildRules(decl);
  const fragments = buildFragments(decl, records, diagnostics);
  const targets = {};
  for (const [device, target] of Object.entries(records.targets ?? {})) {
    targets[device] = compileTarget(decl, rules, fragments, records, device, target, diagnostics);
  }
  return { decl, rules, fragments, targets, diagnostics };
}

// 以指定行宽重算某端点（用于回执中前一次的宽度设置）
export function compileForWidth(source, records, device, cols) {
  const decl = parseDeclaration(source);
  const diagnostics = [];
  const rules = buildRules(decl);
  const fragments = buildFragments(decl, records, diagnostics);
  const base = records.targets?.[device];
  if (!base) return null;
  return compileTarget(decl, rules, fragments, records, device, { ...base, cols }, diagnostics);
}

function summarize(layout) {
  return {
    profile: layout.profile,
    cols: layout.cols,
    rows: layout.rows,
    isolates: layout.isolates,
    base: layout.base,
    visible: layout.visible,
    spans: layout.spans,
    selectable: layout.selectable,
    unexpressible: layout.unexpressible,
    widthChecks: layout.widthChecks,
    logical: layout.logical,
    index: layout.index,
    diagnostics: layout.diagnostics,
  };
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const folder = process.argv[2] ?? 'fixtures';
  const { source, records } = await readInput(folder);
  const { targets, diagnostics } = compileDelivery(source.toString('utf8'), records);
  const out = {};
  for (const [device, layout] of Object.entries(targets)) out[device] = summarize(layout);
  console.log(JSON.stringify({ diagnostics, targets: out }, null, 2));
}
