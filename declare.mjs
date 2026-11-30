// declare.mjs — 短文排版声明的解析。
// 语法（每行一条，# 之后为注释）：
//   paragraph <名> base <ltr|rtl>        段落与基向
//   isolate <ltr|rtl> "<文>" [as <名>]   方向隔离；交付文本存在时用于钉住方向
//   text "<文>" [as <名>]                普通文字；无交付文本时作为内容
//   soft after "<文>"                    在该文字之后允许软换行
//   cluster "<文>" width <n>             不可拆字符簇及其字宽
//   keep "<甲>" and "<乙>" inside <组>   组内括号等无方向字符归入隔离组方向
//   label link id <名> spans "<文>"      必须跟随原片段的标注（链接）

function tokenize(line, lineNo) {
  const out = [];
  let i = 0;
  while (i < line.length) {
    const c = line[i];
    if (/\s/.test(c)) { i++; continue; }
    if (c === '#') break;
    if (c === '"') {
      let j = i + 1;
      while (j < line.length && line[j] !== '"') {
        if (line[j] === '\\') j++;
        j++;
      }
      if (j >= line.length) throw new Error(`第 ${lineNo} 行：字符串未闭合`);
      try {
        out.push({ v: JSON.parse(line.slice(i, j + 1)), q: true });
      } catch {
        throw new Error(`第 ${lineNo} 行：字符串字面量无效`);
      }
      i = j + 1;
      continue;
    }
    const m = /^[A-Za-z0-9_-]+/.exec(line.slice(i));
    if (!m) throw new Error(`第 ${lineNo} 行：无法识别的记号 ${JSON.stringify(c)}`);
    out.push({ v: m[0], q: false });
    i += m[0].length;
  }
  return out;
}

function dirOf(v, fail) {
  if (v === 'ltr' || v === 'L') return 'L';
  if (v === 'rtl' || v === 'R') return 'R';
  fail(`方向应为 ltr 或 rtl，得到 ${JSON.stringify(v)}`);
}

export function parseDeclaration(source) {
  const decl = {
    paragraph: null,
    content: [],   // isolate / text 内容行，按声明顺序
    isolates: [],
    texts: [],
    softs: [],
    clusters: [],
    keeps: [],
    labels: [],
  };
  source.split(/\r?\n/).forEach((raw, idx) => {
    const lineNo = idx + 1;
    const t = tokenize(raw, lineNo);
    if (!t.length) return;
    const fail = msg => { throw new Error(`第 ${lineNo} 行：${msg}`); };
    const word = (i, want) => {
      if (!t[i] || t[i].q || t[i].v !== want) fail(`应为 ${want}`);
      return t[i].v;
    };
    const name = i => {
      if (!t[i] || t[i].q) fail('应为名称');
      return t[i].v;
    };
    const str = i => {
      if (!t[i] || !t[i].q) fail('应为 "<文>" 字符串');
      return t[i].v;
    };
    switch (t[0].q ? '' : t[0].v) {
      case 'paragraph': {
        if (t.length !== 4) fail('应为 paragraph <名> base <ltr|rtl>');
        const pname = name(1);
        word(2, 'base');
        decl.paragraph = { name: pname, base: dirOf(t[3].v, fail) };
        break;
      }
      case 'isolate': {
        if (t.length !== 3 && t.length !== 5) fail('应为 isolate <ltr|rtl> "<文>" [as <名>]');
        const dir = dirOf(t[1].v, fail);
        const iso = { dir, text: str(2) };
        if (t.length === 5) { word(3, 'as'); iso.name = name(4); }
        decl.isolates.push(iso);
        decl.content.push({ kind: 'isolate', ...iso });
        break;
      }
      case 'text': {
        if (t.length !== 2 && t.length !== 4) fail('应为 text "<文>" [as <名>]');
        const tx = { text: str(1) };
        if (t.length === 4) { word(2, 'as'); tx.name = name(3); }
        decl.texts.push(tx);
        decl.content.push({ kind: 'text', ...tx });
        break;
      }
      case 'soft': {
        if (t.length !== 3) fail('应为 soft after "<文>"');
        word(1, 'after');
        decl.softs.push(str(2));
        break;
      }
      case 'cluster': {
        if (t.length !== 4) fail('应为 cluster "<文>" width <n>');
        const text = str(1);
        word(2, 'width');
        const width = Number(t[3].v);
        if (!Number.isInteger(width) || width < 0) fail('字宽应为非负整数');
        decl.clusters.push({ text, width });
        break;
      }
      case 'keep': {
        if (t.length !== 6) fail('应为 keep "<甲>" and "<乙>" inside <组>');
        const a = str(1);
        word(2, 'and');
        const b = str(3);
        word(4, 'inside');
        decl.keeps.push({ chars: [a, b], group: name(5) });
        break;
      }
      case 'label': {
        if (t.length !== 6) fail('应为 label link id <名> spans "<文>"');
        const kind = name(1);
        word(2, 'id');
        const id = name(3);
        word(4, 'spans');
        decl.labels.push({ kind, id, span: str(5) });
        break;
      }
      default:
        fail(`无法识别的声明 ${JSON.stringify(t[0].v)}`);
    }
  });
  return decl;
}
