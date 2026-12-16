const test = require('node:test');
const assert = require('node:assert/strict');
const afford = require('../miniprogram/lib/afford');
const mortgage = require('../miniprogram/lib/mortgage');

// ===== 首付口径 =====

test('首付口径锁值：商贷 15%、公积金/组合贷 20%', () => {
  const P = 100000000; // 100万
  assert.equal(afford.minDownPayment({ totalPriceFen: P, loanType: 'commercial' }).ratioPct, 15);
  assert.equal(afford.minDownPayment({ totalPriceFen: P, loanType: 'commercial' }).minDownFen, 15000000);
  assert.equal(afford.minDownPayment({ totalPriceFen: P, loanType: 'fund' }).ratioPct, 20);
  assert.equal(afford.minDownPayment({ totalPriceFen: P, loanType: 'combined' }).minDownFen, 20000000);
  assert.throws(() => afford.minDownPayment({ totalPriceFen: 0, loanType: 'commercial' }), /参数不合法/);
});

// ===== 反解 =====

test('反解锚点：月供 4490.45 元/3.5%/360期 → ≈100 万（±1元，月供取整到分的重构误差）', () => {
  const r = afford.maxLoanByPayment({ monthlyBudgetFen: 449045, annualRatePct: 3.5, months: 360 });
  assert.ok(Math.abs(r.maxLoanFen - 100000000) <= 100, 'maxLoanFen=' + r.maxLoanFen);
});

test('反解回代验证：重算月供与预算差 ≤1 分', () => {
  const r = afford.maxLoanByPayment({ monthlyBudgetFen: 449045, annualRatePct: 3.5, months: 360 });
  const back = mortgage.amortizeEqualPayment({ principalFen: r.maxLoanFen, annualRatePct: 3.5, months: 360 });
  assert.ok(Math.abs(back.monthlyPaymentFen - 449045) <= 1, '回代月供=' + back.monthlyPaymentFen);
});

test('反解 r=0 → P=M×n；预算 0/期数非法 throw', () => {
  assert.equal(afford.maxLoanByPayment({ monthlyBudgetFen: 277778, annualRatePct: 0, months: 360 }).maxLoanFen, 100000080);
  assert.throws(() => afford.maxLoanByPayment({ monthlyBudgetFen: 0, annualRatePct: 3.5, months: 360 }), /参数不合法/);
  assert.throws(() => afford.maxLoanByPayment({ monthlyBudgetFen: 449045, annualRatePct: 3.5, months: 0 }), /参数不合法/);
});

// ===== 公积金四取低 =====

test('限额档卡住：首套 120 万/二套 100 万/多子女 144 万', () => {
  const big = { balanceFen: 99999999, totalPriceFen: 999999999 }; // 其余项远大于限额
  const first = afford.fundQuota({ houseCount: 1, multiChild: false, termMonths: 360, ...big });
  assert.equal(first.quotaFen, 120000000);
  assert.equal(first.cappedBy, '限额档');
  const second = afford.fundQuota({ houseCount: 2, multiChild: false, termMonths: 360, ...big });
  assert.equal(second.quotaFen, 100000000);
  const multi = afford.fundQuota({ houseCount: 1, multiChild: true, termMonths: 360, ...big });
  assert.equal(multi.quotaFen, 144000000);
});

test('余额下限：余额 1 万 → 余额×20 = 2 万 < 40 万，此单项按 40 万计', () => {
  const r = afford.fundQuota({ houseCount: 1, multiChild: false, balanceFen: 1000000, totalPriceFen: 999999999, termMonths: 360 });
  const item = r.items.find(x => x.label === '余额×20');
  assert.equal(item.valueFen, 40000000);
  assert.ok(item.formula.includes('40 万'));
});

test('房价比例卡住：总价 100 万 → 80 万', () => {
  const r = afford.fundQuota({ houseCount: 1, multiChild: false, balanceFen: 99999999, totalPriceFen: 100000000, termMonths: 360 });
  assert.equal(r.quotaFen, 80000000);
  assert.equal(r.cappedBy, '房价比例');
});

test('取整千位：余额×20 = 1,234,567 元 → 1,234,000 元', () => {
  // 多子女开 144 万限额，确保 123.4 万的余额项是最小项
  const r = afford.fundQuota({ houseCount: 1, multiChild: true, balanceFen: 6172835, totalPriceFen: 999999999, termMonths: 360 });
  assert.equal(r.cappedBy, '余额×20');
  assert.equal(r.quotaFen, 123400000);
});

test('说明行：还贷能力不参与取低', () => {
  const r = afford.fundQuota({ houseCount: 1, multiChild: false, balanceFen: 99999999, totalPriceFen: 999999999, termMonths: 360 });
  const item = r.items.find(x => x.label === '还贷能力');
  assert.equal(item.valueFen, null);
  assert.ok(item.formula.includes('不参与取低'));
});

test('不传目标房价时无房价比例项', () => {
  const r = afford.fundQuota({ houseCount: 1, multiChild: false, balanceFen: 99999999, termMonths: 360 });
  assert.equal(r.items.find(x => x.label === '房价比例'), undefined);
  assert.equal(r.quotaFen, 120000000);
});

test('非法输入：套数/余额 throw', () => {
  assert.throws(() => afford.fundQuota({ houseCount: 3, balanceFen: 100, termMonths: 360 }), /参数不合法/);
  assert.throws(() => afford.fundQuota({ houseCount: 1, balanceFen: -1, termMonths: 360 }), /参数不合法/);
  assert.throws(() => afford.fundQuota({ houseCount: 1, balanceFen: 1.5, termMonths: 360 }), /参数不合法/);
});

// ===== 期限校验 =====

test('期限校验：age=40/退休60/30年 → warning 300期；age=68 → 24期；缺省无 warning', () => {
  const w1 = afford.fundQuota({ houseCount: 1, balanceFen: 100, termMonths: 360, age: 40, retirementAge: 60 }).termWarnings;
  assert.equal(w1.length, 1);
  assert.ok(w1[0].includes('300'));
  const w2 = afford.fundQuota({ houseCount: 1, balanceFen: 100, termMonths: 360, age: 68 }).termWarnings;
  assert.equal(w2.length, 1);
  assert.ok(w2[0].includes('24'));
  const w3 = afford.fundQuota({ houseCount: 1, balanceFen: 100, termMonths: 360 }).termWarnings;
  assert.equal(w3.length, 0);
  // 25 年恰不超 300 期 → 无 warning
  const w4 = afford.fundQuota({ houseCount: 1, balanceFen: 100, termMonths: 300, age: 40, retirementAge: 60 }).termWarnings;
  assert.equal(w4.length, 0);
});

// ===== 月供收入比 =====

test('月供收入比：恰 50% → tight、49.9% → comfort、60.1% → risk、收入 0 throw', () => {
  assert.equal(afford.monthlyRatio({ monthlyPaymentFen: 500000, monthlyIncomeFen: 1000000 }).level, 'tight');
  assert.equal(afford.monthlyRatio({ monthlyPaymentFen: 499000, monthlyIncomeFen: 1000000 }).level, 'comfort');
  assert.equal(afford.monthlyRatio({ monthlyPaymentFen: 601000, monthlyIncomeFen: 1000000 }).level, 'risk');
  assert.equal(afford.monthlyRatio({ monthlyPaymentFen: 600000, monthlyIncomeFen: 1000000 }).level, 'tight');
  assert.throws(() => afford.monthlyRatio({ monthlyPaymentFen: 500000, monthlyIncomeFen: 0 }), /参数不合法/);
});

// ===== 流水 =====

test('流水参考：首月 6000 元 → 12,500 元，标注以经办行为准', () => {
  const r = afford.flowRequirement({ firstPaymentFen: 600000 });
  assert.equal(r.flowFen, 1250000);
  assert.ok(r.note.includes('以经办行为准'));
});

// ===== vm 无 wx 冒烟 =====

test('vm 桩冒烟：afford.js 无 wx 依赖可独立执行', () => {
  const vm = require('node:vm');
  const fs = require('node:fs');
  const path = require('node:path');
  const file = path.join(__dirname, '../miniprogram/lib/afford.js');
  const sandbox = {
    module: { exports: {} },
    require: name => require(path.join(path.dirname(file), name)),
  };
  vm.runInNewContext(fs.readFileSync(file, 'utf8'), sandbox, { filename: 'afford.js' });
  assert.equal(typeof sandbox.module.exports.fundQuota, 'function');
  assert.equal(sandbox.module.exports.minDownPayment({ totalPriceFen: 100000000, loanType: 'fund' }).minDownFen, 20000000);
});
