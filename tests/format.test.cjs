const test = require('node:test');
const assert = require('node:assert/strict');
const f = require('../miniprogram/lib/format');

test('yuanToFen 定点解析规避浮点误差，第三位四舍五入', () => {
  assert.equal(f.yuanToFen('1.005'), 101);           // 100.5分 → 101
  assert.equal(f.yuanToFen(1.005), 101);             // number 走 String，不经浮点乘法
  assert.equal(f.yuanToFen('1234.5'), 123450);
  assert.equal(f.yuanToFen(' 88 '), 8800);
  assert.equal(f.yuanToFen(0.1), 10);                // 0.1 类二进制浮点误差输入仍精确
  assert.equal(f.yuanToFen('100'), 10000);
  assert.equal(f.yuanToFen('0.005'), 1);             // 0.5分 → 1分
});

test('yuanToFen 非法输入一律 throw', () => {
  for (const bad of ['-5', '', 'abc', NaN, Infinity, -0.5, null, undefined, '1.2.3']) {
    assert.throws(() => f.yuanToFen(bad), /参数不合法/, String(bad));
  }
});

test('wanToFen 字符串移位，四位小数万不丢精度', () => {
  assert.equal(f.wanToFen('120'), 120000000);        // 120万 → 1.2亿分
  assert.equal(f.wanToFen(1.5), 1500000);            // 1.5万
  assert.equal(f.wanToFen('0.1234'), 123400);        // 0.1234万 = 1234元，浮点直乘会丢
  assert.equal(f.wanToFen('0.000001'), 1);           // 最小单位：一分
  assert.equal(f.wanToFen('9999999'), 9999999000000);
});

test('fenToYuan 千分位两位小数', () => {
  assert.equal(f.fenToYuan(123456789), '1,234,567.89');
  assert.equal(f.fenToYuan(0), '0.00');
  assert.equal(f.fenToYuan(5), '0.05');
  assert.equal(f.fenToYuan(123450000), '1,234,500.00');
  assert.throws(() => f.fenToYuan(-1), /参数不合法/);
  assert.throws(() => f.fenToYuan(1.5), /参数不合法/);
});

test('fenToWan 精度与 0 值', () => {
  assert.equal(f.fenToWan(0), '0万');
  assert.equal(f.fenToWan(123460000), '123.46万');
  assert.equal(f.fenToWan(1500000, 1), '1.5万');
  assert.equal(f.fenToWan(123400), '0.12万');
});

test('percent/ratio 去尾零与位数控制', () => {
  assert.equal(f.percent(3.5), '3.5%');
  assert.equal(f.percent(2.525, 3), '2.525%');
  assert.equal(f.percent(15), '15%');
  assert.equal(f.percent(1.234, 1), '1.2%');
  assert.equal(f.ratio(45.3), '45.3%');
  assert.equal(f.ratio(50), '50%');
  assert.throws(() => f.percent(NaN), /参数不合法/);
});

test('wanToFen → fenToWan 往返一致', () => {
  const fen = f.wanToFen('1.23');
  const back = f.fenToWan(fen).replace('万', '');
  assert.equal(f.wanToFen(back), fen);
});

test('validateFen 正整数分守卫', () => {
  assert.equal(f.validateFen(100), undefined);
  for (const bad of [0, -1, 1.5, '100', NaN, null]) {
    assert.throws(() => f.validateFen(bad), /参数不合法/, String(bad));
  }
});
