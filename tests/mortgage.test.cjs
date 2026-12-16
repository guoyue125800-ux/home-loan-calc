const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const m = require('../miniprogram/lib/mortgage');
const f = require('../miniprogram/lib/format');

// 锚点：100万/3.5%/360期 等额本息月供 ≈ 4490.45元（手算参照，锁定实现舍入路径）
const ANCHOR = { principalFen: 100000000, annualRatePct: 3.5, months: 360 };

// ===== 等额本息 =====

test('月供锚点：100万/3.5%/360期 等额本息', () => {
  const r = m.amortizeEqualPayment(ANCHOR);
  assert.equal(r.monthlyPaymentFen, 449045); // 4490.45元
});

test('r=0 退化为 P/n，无利息', () => {
  const r = m.amortizeEqualPayment({ principalFen: 100000000, annualRatePct: 0, months: 360 });
  assert.equal(r.monthlyPaymentFen, 277778); // round(1e8/360)
  assert.equal(r.totalInterestFen, 0);
  assert.equal(r.schedule[359].principalFen, 277698); // 末月补齐：1e8−359×277778
  assert.equal(r.schedule[359].balanceFen, 0);
});

test('months=1：本息=本金+一期利息，本金同口径', () => {
  const a = m.amortizeEqualPayment({ principalFen: 100000000, annualRatePct: 3.5, months: 1 });
  const b = m.amortizeEqualPrincipal({ principalFen: 100000000, annualRatePct: 3.5, months: 1 });
  assert.equal(a.schedule[0].interestFen, 291667); // round(1e8×3.5/1200)
  assert.equal(a.schedule[0].paymentFen, 100291667);
  assert.equal(b.schedule[0].paymentFen, 100291667);
});

test('结构不变量：Σ本金=本金、末期余额=0、还款=本金+利息', () => {
  for (const fn of [m.amortizeEqualPayment, m.amortizeEqualPrincipal]) {
    const r = fn(ANCHOR);
    const sumP = r.schedule.reduce((s, x) => s + x.principalFen, 0);
    const sumI = r.schedule.reduce((s, x) => s + x.interestFen, 0);
    const sumPay = r.schedule.reduce((s, x) => s + x.paymentFen, 0);
    assert.equal(sumP, ANCHOR.principalFen, fn.name + ' Σ本金');
    assert.equal(sumPay, ANCHOR.principalFen + sumI, fn.name + ' Σ还款');
    assert.equal(r.schedule[359].balanceFen, 0);
    assert.equal(r.totalInterestFen, sumI);
    assert.equal(r.totalPaymentFen, sumPay);
  }
});

test('等额本金：非末月本金恒定、月供严格递减', () => {
  const r = m.amortizeEqualPrincipal(ANCHOR);
  const rows = r.schedule.slice(0, -1);
  assert.ok(rows.every(x => x.principalFen === 277777)); // floor(1e8/360)
  for (let i = 1; i < r.schedule.length; i++) {
    assert.ok(r.schedule[i].paymentFen < r.schedule[i - 1].paymentFen, '第' + (i + 1) + '期');
  }
  assert.equal(r.firstPaymentFen, 569444);  // 277777 + 291667
});

test('等额本金首期值独立核对', () => {
  const r = m.amortizeEqualPrincipal(ANCHOR);
  assert.equal(r.schedule[0].principalFen, 277777);
  assert.equal(r.schedule[0].interestFen, 291667);
  assert.equal(r.schedule[0].paymentFen, 569444);
});

test('等额本息非末月还款恒定，逐期利息=round(余额×月利率)', () => {
  const r = m.amortizeEqualPayment(ANCHOR);
  const monthly = r.monthlyPaymentFen;
  assert.ok(r.schedule.slice(0, -1).every(x => x.paymentFen === monthly));
  let balance = ANCHOR.principalFen;
  for (const row of r.schedule) {
    assert.equal(row.interestFen, Math.round(balance * 3.5 / 1200), '第' + row.no + '期利息');
    balance = row.balanceFen;
  }
});

test('非法输入 throw（本金/期数/利率）', () => {
  for (const bad of [0, -1, 1.5, '100']) {
    assert.throws(() => m.amortizeEqualPayment({ principalFen: bad, annualRatePct: 3.5, months: 12 }), /参数不合法/, String(bad));
  }
  for (const bad of [0, 601, 12.5, '12']) {
    assert.throws(() => m.amortizeEqualPayment({ principalFen: 100000000, annualRatePct: 3.5, months: bad }), /参数不合法/, String(bad));
  }
  for (const bad of [-1, NaN, Infinity]) {
    assert.throws(() => m.amortizeEqualPayment({ principalFen: 100000000, annualRatePct: bad, months: 12 }), /参数不合法/, String(bad));
  }
  assert.throws(() => m.amortizeEqualPrincipal({ principalFen: 0, annualRatePct: 3.5, months: 12 }), /参数不合法/);
});

// ===== 组合贷 =====

const COMM = { principalFen: 200000000, annualRatePct: 3.5, months: 360 };  // 200万
const FUND = { principalFen: 80000000, annualRatePct: 2.6, months: 360 };  // 80万

test('组合贷合计=两笔独立摊销之和', () => {
  const c = m.amortizeEqualPayment(COMM);
  const g = m.amortizeEqualPayment(FUND);
  const r = m.combinedLoan({ commercial: COMM, fund: FUND });
  assert.equal(r.commercial.monthlyPaymentFen, c.monthlyPaymentFen);
  assert.equal(r.fund.monthlyPaymentFen, g.monthlyPaymentFen);
  assert.equal(r.total.monthlyPaymentFen, c.monthlyPaymentFen + g.monthlyPaymentFen);
  assert.equal(r.total.totalInterestFen, c.totalInterestFen + g.totalInterestFen);
  assert.equal(r.total.totalPaymentFen, c.totalPaymentFen + g.totalPaymentFen);
});

test('公积金部分为0退化纯商贷；两笔都0 throw', () => {
  const r = m.combinedLoan({ commercial: COMM, fund: { principalFen: 0, annualRatePct: 2.6, months: 360 } });
  assert.equal(r.fund, null);
  assert.equal(r.total.monthlyPaymentFen, m.amortizeEqualPayment(COMM).monthlyPaymentFen);
  assert.throws(() => m.combinedLoan({
    commercial: { principalFen: 0, annualRatePct: 3.5, months: 360 },
    fund: { principalFen: 0, annualRatePct: 2.6, months: 360 }
  }), /参数不合法/);
  assert.throws(() => m.combinedLoan({}), /参数不合法/);
});

// ===== 按年汇总 =====

test('按年汇总：年数=ceil(月数/12)，各年合计可回加', () => {
  const r = m.amortizeEqualPayment(ANCHOR);
  const years = m.yearlySummary(r.schedule);
  assert.equal(years.length, 30);
  assert.equal(years[0].year, 1);
  assert.equal(years[29].year, 30);
  assert.equal(years[29].endBalanceFen, 0);
  const sumPay = years.reduce((s, y) => s + y.paymentFen, 0);
  assert.equal(sumPay, r.totalPaymentFen);
  const sumP = years.reduce((s, y) => s + y.principalFen, 0);
  assert.equal(sumP, ANCHOR.principalFen);
});

test('按年汇总空表 throw', () => {
  assert.throws(() => m.yearlySummary([]), /参数不合法/);
});

// ===== 贴息近似 =====

const subsidy = require('../miniprogram/data/policy').subsidy;

test('贴息：不符合条件返回 eligible=false 带口径', () => {
  const r = m.subsidyApprox({ ...ANCHOR, eligible: false, subsidy });
  assert.equal(r.eligible, false);
  assert.ok(r.caveats.length > 0 && r.caveats[0].includes('近似'));
});

test('贴息：150万超上限，前100万降1pt + 余量原利率', () => {
  const r = m.subsidyApprox({
    principalFen: 150000000, annualRatePct: 3.5, months: 360, eligible: true, subsidy
  });
  const capped = m.amortizeEqualPayment({ principalFen: 100000000, annualRatePct: 2.5, months: 360 });
  const rest = m.amortizeEqualPayment({ principalFen: 50000000, annualRatePct: 3.5, months: 360 });
  assert.equal(r.monthlyPaymentFen, capped.monthlyPaymentFen + rest.monthlyPaymentFen);
  assert.equal(r.withoutMonthlyPaymentFen, m.amortizeEqualPayment({ principalFen: 150000000, annualRatePct: 3.5, months: 360 }).monthlyPaymentFen);
  assert.ok(r.approxSavingFen > 0);
  assert.ok(r.caveats[0].includes('近似'));
});

test('贴息：100万内全额降息，节省期数=60期', () => {
  const r = m.subsidyApprox({ ...ANCHOR, eligible: true, subsidy });
  const off = m.amortizeEqualPayment({ principalFen: 100000000, annualRatePct: 2.5, months: 360 });
  assert.equal(r.monthlyPaymentFen, off.monthlyPaymentFen);
  // 近似节省只累计前 60 期：逐期（原利率还款 − 贴息后还款）
  const without = m.amortizeEqualPayment(ANCHOR);
  let expect = 0;
  for (let i = 0; i < 60; i++) expect += without.schedule[i].paymentFen - off.schedule[i].paymentFen;
  assert.equal(r.approxSavingFen, expect);
});

test('vm 桩冒烟：mortgage.js 无 wx 依赖可独立执行', () => {
  const file = path.join(__dirname, '../miniprogram/lib/mortgage.js');
  const sandbox = {
    module: { exports: {} },
    require: name => require(path.join(path.dirname(file), name)),
  };
  vm.runInNewContext(fs.readFileSync(file, 'utf8'), sandbox, { filename: 'mortgage.js' });
  assert.equal(typeof sandbox.module.exports.amortizeEqualPayment, 'function');
  assert.equal(sandbox.module.exports.amortizeEqualPayment(ANCHOR).monthlyPaymentFen, 449045);
});

test('格式化联动：锚点月供渲染为 4,490.45', () => {
  assert.equal(f.fenToYuan(449045), '4,490.45');
});
