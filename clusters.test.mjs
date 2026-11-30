import test from 'node:test';
import assert from 'node:assert/strict';
import { clusterize, clusterClass, clusterWidth, isControl } from './clusters.mjs';

const NFD_E = 'é'; // e + ́
const NFC_E = 'é'; // é

test('组合字符（e + ́）是一个字符簇，声明字宽为 1', () => {
  const clusters = clusterize(`${NFD_E}中`);
  assert.deepEqual(clusters, [NFD_E, '中']);
  assert.equal(clusters[0].length, 2); // 两个码点，一个簇
  assert.equal(clusterWidth(clusters[0], clusterClass(clusters[0]), {}, { [NFD_E]: 1 }), 1);
  assert.equal(clusterWidth('中', clusterClass('中')), 2);
});

test('方向控制字符不占可见字宽', () => {
  const rlm = '‏'; // RLM
  assert.ok(isControl(rlm));
  assert.equal(clusterClass(rlm), 'CTL');
  assert.equal(clusterWidth(rlm, 'CTL'), 0);
});

test('方向分类：希伯来文 R、拉丁与汉字 L、括号与数字 N', () => {
  assert.equal(clusterClass('ע'), 'R');
  assert.equal(clusterClass('X'), 'L');
  assert.equal(clusterClass('中'), 'L');
  assert.equal(clusterClass('('), 'N');
  assert.equal(clusterClass(')'), 'N');
  assert.equal(clusterClass('1'), 'N');
  assert.equal(clusterClass(' '), 'N');
});

test('声明的不可拆字符簇优先于默认切分', () => {
  assert.deepEqual(clusterize('a12b', [{ text: '12', width: 2 }]), ['a', '12', 'b']);
  assert.deepEqual(clusterize('a12b'), ['a', '1', '2', 'b']);
});

test('字宽表按键的归一化形式命中（NFC 键也能匹配 NFD 文本）', () => {
  assert.notEqual(NFC_E, NFD_E);
  assert.equal(clusterWidth(NFD_E, 'L', { [NFC_E]: 1 }), 1);
});
