// clusters.mjs — 字符簇切分、方向分类与可见字宽。
// 演练约定：方向分 L、R、N 三类（另加 CTL 表示方向控制字符）。
// 字宽以字符簇为单位；方向控制字符参与逻辑顺序，但不占可见字宽。

const graphemeSegmenter = new Intl.Segmenter('und', { granularity: 'grapheme' });

// 方向控制字符：LRM/RLM/ALM、LRE/RLE/LRO/RLO/PDF、LRI/RLI/FSI/PDI
const BIDI_CONTROLS = new Set([
  0x061c, 0x200e, 0x200f,
  0x202a, 0x202b, 0x202c, 0x202d, 0x202e,
  0x2066, 0x2067, 0x2068, 0x2069,
]);

// 从右往左书写的常见区段（希伯来、阿拉伯及其表现形式等）
const RTL_RANGES = [
  [0x0590, 0x05ff], [0x0600, 0x06ff], [0x0700, 0x074f], [0x0750, 0x077f],
  [0x0780, 0x07bf], [0x07c0, 0x07ff], [0x0800, 0x083f], [0x0840, 0x085f],
  [0x0870, 0x089f], [0x08a0, 0x08ff], [0xfb1d, 0xfb4f], [0xfb50, 0xfdff],
  [0xfe70, 0xfeff], [0x10800, 0x10fff], [0x1e800, 0x1e95f],
];

// 占两列的宽字符区段（中日韩、全角、常见表情符号）
const WIDE_RANGES = [
  [0x1100, 0x115f], [0x2e80, 0xa4cf], [0xa960, 0xa97f], [0xac00, 0xd7a3],
  [0xf900, 0xfaff], [0xfe30, 0xfe4f], [0xff00, 0xff60], [0xffe0, 0xffe6],
  [0x1f300, 0x1f64f], [0x1f900, 0x1f9ff], [0x20000, 0x3fffd],
];

const inRanges = (ranges, cp) => ranges.some(([a, b]) => a <= cp && cp <= b);

export function isControl(ch) {
  return [...ch].every(c => BIDI_CONTROLS.has(c.codePointAt(0)));
}

// 字符簇的方向类别：CTL / L / R / N（括号、数字、标点等无方向字符为 N）
export function clusterClass(ch) {
  const cps = [...ch].map(c => c.codePointAt(0));
  if (cps.every(cp => BIDI_CONTROLS.has(cp))) return 'CTL';
  const base = cps[0];
  if (BIDI_CONTROLS.has(base)) return 'CTL';
  if (inRanges(RTL_RANGES, base)) return 'R';
  if (/\p{L}/u.test(String.fromCodePoint(base))) return 'L';
  return 'N';
}

// 可见字宽：方向控制字符为 0；声明与设备字宽表优先；默认宽字符 2、其余 1。
// 声明与字宽表的键按 NFC 归一后查找，组合字符（如 é）整体命中。
export function clusterWidth(ch, cls, profile = {}, declared = {}) {
  if (cls === 'CTL') return 0;
  const key = ch.normalize('NFC');
  if (Object.hasOwn(declared, key)) return declared[key];
  if (Object.hasOwn(profile, key)) return profile[key];
  return inRanges(WIDE_RANGES, ch.codePointAt(0)) ? 2 : 1;
}

// 切簇：声明的不可拆字符簇优先钉住（长者优先），其余按字素簇切分，
// 保证组合字符（如 e + ́）不会被拆开。
export function clusterize(text, declared = []) {
  const pins = declared
    .map(d => (typeof d === 'string' ? d : d.text))
    .filter(Boolean)
    .sort((a, b) => b.length - a.length);
  const out = [];
  let i = 0;
  while (i < text.length) {
    const pin = pins.find(p => text.startsWith(p, i));
    if (pin) {
      out.push(pin);
      i += pin.length;
      continue;
    }
    const next = graphemeSegmenter.segment(text.slice(i))[Symbol.iterator]().next().value;
    out.push(next.segment);
    i += next.segment.length;
  }
  return out;
}
