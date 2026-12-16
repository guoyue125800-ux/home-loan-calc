const test = require('node:test');
const assert = require('node:assert/strict');
const prepay = require('../miniprogram/lib/prepay');
const mortgage = require('../miniprogram/lib/mortgage');

// 基准场景：100万/3.5%/360期，已还12期后提前还10万
const BASE = { principalFen: 100000000, annualRatePct: 3.5, months: 360, afterMonths: 12, prepayFen: 10000000 };

// ===== 等额本息 =====

test('等额本息：两方案齐全、方向正确', () => {
  const r = prepay.prepayEqualPayment(BASE);
  assert.equal(r.settled, false);
  const original = mortgage.amortizeEqualPayment(BASE);
  const remainingMonths = 360 - 12;
  // 缩期限：月供不变复算、期数严格变短
  assert.ok(r.shorten.newMonths > 0 && r.shorten.newMonths < remainingMonths, '新期数=' + r.shorten.newMonths);
  assert.ok(r.shorten.savedInterestFen > 0);
  const recheck = mortgage.amortizeEqualPayment({
    principalFen: r.remainingPrincipalFen - BASE.prepayFen, annualRatePct: 3.5, months: r.shorten.newMonths
  });
  assert.ok(Math.abs(recheck.monthlyPaymentFen - original.monthlyPaymentFen) <= original.monthlyPaymentFen * 0.01,
    '缩期限月供应≈原月供（ceil 取整容差内）');
  // 减月供：期限不变、月供变少
  assert.equal(r.reduce.newMonths, remainingMonths);
  assert.ok(r.reduce.newPaymentFen > 0 && r.reduce.newPaymentFen < original.monthlyPaymentFen);
  assert.ok(r.reduce.savedInterestFen > 0);
  // 同一笔贷款：缩期限省息 ≥ 减月供省息
  assert.ok(r.shorten.savedInterestFen >= r.reduce.savedInterestFen);
});

test('等额本息：剩余本金与原剩余利息口径正确', () => {
  const r = prepay.prepayEqualPayment(BASE);
  const original = mortgage.amortizeEqualPayment(BASE);
  assert.equal(r.remainingPrincipalFen, original.schedule[11].balanceFen);
  let remInterest = 0;
  for (let i = 12; i < 360; i++) remInterest += original.schedule[i].interestFen;
  assert.equal(r.originalRemainingInterestFen, remInterest);
});

test('等额本息：结清分支（恰好还清剩余本金）', () => {
  const original = mortgage.amortizeEqualPayment(BASE);
  const balance = original.schedule[11].balanceFen;
  const r = prepay.prepayEqualPayment({ ...BASE, prepayFen: balance });
  assert.equal(r.settled, true);
  assert.equal(r.shorten.newMonths, 0);
  assert.equal(r.shorten.savedInterestFen, r.originalRemainingInterestFen);
  assert.equal(r.reduce.newPaymentFen, 0);
  assert.ok(r.note.includes('结清'));
});

test('等额本息：缩期限守卫（月供仅够利息时 warning，不伪造期数）', () => {
  // 2分本金/360期：理论月供取整为 0 分 → 缩期限不可行
  const r = prepay.prepayEqualPayment({
    principalFen: 2, annualRatePct: 3.5, months: 360, afterMonths: 1, prepayFen: 1
  });
  assert.equal(r.settled, false);
  assert.equal(r.shorten, null);
  assert.ok(r.warning.includes('缩期限'));
});

test('等额本息：边界 afterMonths=1 与 months−1', () => {
  const first = prepay.prepayEqualPayment({ ...BASE, afterMonths: 1 });
  assert.ok(first.shorten.newMonths < 359);
  const last = prepay.prepayEqualPayment({ ...BASE, afterMonths: 359, prepayFen: 100000 }); // 此时余额约2780元，10万会结清
  assert.equal(last.reduce.newMonths, 1);
  assert.ok(last.shorten.newMonths >= 1 && last.shorten.newMonths <= 1);
});

test('非法输入 throw（afterMonths 越界、prepayFen≤0）', () => {
  for (const bad of [0, 360, 361, -1, 12.5]) {
    assert.throws(() => prepay.prepayEqualPayment({ ...BASE, afterMonths: bad }), /参数不合法/, String(bad));
  }
  for (const bad of [0, -1, 1.5, '100']) {
    assert.throws(() => prepay.prepayEqualPayment({ ...BASE, prepayFen: bad }), /参数不合法/, String(bad));
  }
  assert.throws(() => prepay.prepayEqualPrincipal({ ...BASE, afterMonths: 0 }), /参数不合法/);
});

test('等额本息：节省利息随提前还款额单调不减', () => {
  let prev = -1;
  for (const amount of [100000, 500000, 1000000, 10000000]) {
    const r = prepay.prepayEqualPayment({ ...BASE, prepayFen: amount });
    assert.ok(r.shorten.savedInterestFen >= prev, 'prepay=' + amount);
    prev = r.shorten.savedInterestFen;
  }
});

// ===== 等额本金 =====

test('等额本金：缩期限月本金不变、减月供新月本金', () => {
  const r = prepay.prepayEqualPrincipal(BASE);
  const original = mortgage.amortizeEqualPrincipal(BASE);
  const monthlyPrincipal = 277777; // floor(1e8/360)
  // 缩期限
  assert.equal(r.shorten.monthlyPrincipalFen, monthlyPrincipal);
  assert.ok(r.shorten.newMonths > 0 && r.shorten.newMonths < 348);
  assert.ok(r.shorten.savedInterestFen > 0);
  // 减月供
  assert.equal(r.reduce.newMonths, 348);
  assert.ok(r.reduce.newMonthlyPrincipalFen < monthlyPrincipal);
  assert.ok(r.reduce.newFirstPaymentFen < original.firstPaymentFen);
  assert.ok(r.reduce.savedInterestFen > 0);
});

test('等额本金：结清分支与剩余口径', () => {
  const original = mortgage.amortizeEqualPrincipal(BASE);
  const balance = original.schedule[11].balanceFen;
  const r = prepay.prepayEqualPrincipal({ ...BASE, prepayFen: balance });
  assert.equal(r.settled, true);
  assert.equal(r.originalRemainingInterestFen, r.reduce.savedInterestFen);
});

// ===== vm 无 wx 冒烟 =====

test('vm 桩冒烟：prepay.js 无 wx 依赖可独立执行', () => {
  const vm = require('node:vm');
  const fs = require('node:fs');
  const path = require('node:path');
  const file = path.join(__dirname, '../miniprogram/lib/prepay.js');
  const sandbox = {
    module: { exports: {} },
    require: name => require(path.join(path.dirname(file), name)),
  };
  vm.runInNewContext(fs.readFileSync(file, 'utf8'), sandbox, { filename: 'prepay.js' });
  assert.equal(typeof sandbox.module.exports.prepayEqualPayment, 'function');
  assert.ok(sandbox.module.exports.prepayEqualPayment(BASE).reduce.savedInterestFen > 0);
});
