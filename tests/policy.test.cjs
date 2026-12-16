const test = require('node:test');
const assert = require('node:assert/strict');
const policy = require('../miniprogram/lib/policy');
const raw = require('../miniprogram/data/policy');

test('契税 140㎡ 含边界，四象限', () => {
  assert.equal(policy.deedTaxRatePct(1, 140), 1);      // 唯一 140 → 1%
  assert.equal(policy.deedTaxRatePct(2, 140), 1);      // 二套 140 → 1%
  assert.equal(policy.deedTaxRatePct(1, 140.01), 1.5); // 唯一 >140 → 1.5%
  assert.equal(policy.deedTaxRatePct(2, 140.01), 2);   // 二套 >140 → 2%
  assert.equal(policy.deedTaxRatePct(1, 90), 1);
});

test('契税非法套数/面积 throw', () => {
  assert.throws(() => policy.deedTaxRatePct(3, 100), /参数不合法/);
  assert.throws(() => policy.deedTaxRatePct(0, 100), /参数不合法/);
  assert.throws(() => policy.deedTaxRatePct(1, -1), /参数不合法/);
  assert.throws(() => policy.deedTaxRatePct(1, NaN), /参数不合法/);
});

test('增值税满 2 含边界免征', () => {
  assert.equal(policy.vatRate(0), 3);
  assert.equal(policy.vatRate(1.9), 3);
  assert.equal(policy.vatRate(2), 0);                  // 满2含边界
  assert.equal(policy.vatRate(5), 0);
  assert.throws(() => policy.vatRate(-1), /参数不合法/);
});

test('公积金利率 ≤5年 含边界档位，四组合', () => {
  assert.equal(policy.fundRatePct(60, 1), 2.1);        // 5年含边界 → le5y
  assert.equal(policy.fundRatePct(60, 2), 2.525);
  assert.equal(policy.fundRatePct(61, 1), 2.6);        // >5年 → gt5y
  assert.equal(policy.fundRatePct(61, 2), 3.075);
  assert.equal(policy.fundRatePct(360, 1), 2.6);
  assert.throws(() => policy.fundRatePct(12, 3), /参数不合法/);
  assert.throws(() => policy.fundRatePct(0, 1), /参数不合法/);
  assert.throws(() => policy.fundRatePct(12.5, 1), /参数不合法/);
});

test('公积金基础限额：首套120万/二套100万，多子女上浮20%', () => {
  assert.equal(policy.fundBaseLimitFen(1, false), 120000000);
  assert.equal(policy.fundBaseLimitFen(2, false), 100000000);
  assert.equal(policy.fundBaseLimitFen(1, true), 144000000);
  assert.equal(policy.fundBaseLimitFen(2, true), 120000000);
  assert.throws(() => policy.fundBaseLimitFen(3, false), /参数不合法/);
});

test('政策元数据完备：六组 verifiedAt/source 非空，meta 可查', () => {
  const groups = ['deedTax', 'vat', 'incomeTax', 'commercial', 'fund', 'subsidy'];
  for (const g of groups) {
    const m = policy.meta(g);
    assert.equal(m.verifiedAt, '2026-10-18', g + ' verifiedAt');
    assert.ok(m.source && m.source.length > 0, g + ' source');
    assert.ok(typeof m.note === 'string', g + ' note');
  }
  assert.equal(policy.meta('deedTax').effectiveAt, '2024-12-01');
  assert.equal(policy.meta('fund').effectiveAt, '2026-02-01');
  assert.equal(policy.meta('incomeTax').effectiveAt, ''); // 个税无单独生效日期，允许空
  assert.throws(() => policy.meta('nope'), /参数不合法/);
});

test('LPR 预填与免责口径', () => {
  assert.equal(raw.commercial.lpr.over5y, 3.5);
  assert.equal(raw.commercial.lpr.date, '2026-09-20');
  assert.ok(raw.commercial.lpr.note.includes('加减点待核验'));
  assert.equal(raw.verifiedAt, '2026-10-18');
  assert.ok(policy.disclaimer().includes('核验于2026-10-18'));
  assert.ok(policy.disclaimer().includes('银行及官方核实'));
});

test('首付比例口径：商贷15%、组合贷/公积金20%', () => {
  assert.equal(raw.commercial.minDownPaymentPct, 15);
  assert.equal(raw.fund.minDownPaymentPct, 20);
});
