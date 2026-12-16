const test = require('node:test');
const assert = require('node:assert/strict');
const tax = require('../miniprogram/lib/tax');

// ===== 契税 =====

test('契税 140 边界四象限（100万/1% → 10,000 元锚点）', () => {
  const P = 100000000;
  assert.equal(tax.deedTax({ priceFen: P, area: 140, houseCount: 1, vatApplies: false }).taxFen, 1000000);
  assert.equal(tax.deedTax({ priceFen: P, area: 140, houseCount: 2, vatApplies: false }).ratePct, 1);
  assert.equal(tax.deedTax({ priceFen: P, area: 140.01, houseCount: 1, vatApplies: false }).ratePct, 1.5);
  assert.equal(tax.deedTax({ priceFen: P, area: 140.01, houseCount: 2, vatApplies: false }).ratePct, 2);
});

test('契税计税依据联动增值税', () => {
  const P = 200000000;
  const withVat = tax.deedTax({ priceFen: P, area: 100, houseCount: 1, vatApplies: true });
  assert.equal(withVat.baseFen, tax.exVatFen(P));           // round(P/1.03)
  const noVat = tax.deedTax({ priceFen: P, area: 100, houseCount: 1, vatApplies: false });
  assert.equal(noVat.baseFen, P);                          // 免增值税时不虚减
  assert.ok(withVat.taxFen < noVat.taxFen);
});

// ===== 增值税 =====

test('增值税锚点：200 万不满 2 年 ≈ 58,252.43 元', () => {
  const r = tax.vat({ priceFen: 200000000, yearsHeld: 1 });
  assert.equal(r.exempt, false);
  assert.equal(r.taxFen, 5825243);
  assert.ok(r.formula.includes('1.03'));
});

test('增值税满 2 含边界免征', () => {
  assert.equal(tax.vat({ priceFen: 200000000, yearsHeld: 2 }).exempt, true);
  assert.equal(tax.vat({ priceFen: 200000000, yearsHeld: 2 }).taxFen, 0);
  assert.equal(tax.vat({ priceFen: 200000000, yearsHeld: 1.99 }).exempt, false);
  assert.equal(tax.vat({ priceFen: 200000000, yearsHeld: 0 }).taxFen, 5825243);
});

// ===== 个税 =====

test('个税满五唯一开关 2×2 矩阵', () => {
  const P = 100000000;
  assert.equal(tax.incomeTax({ priceFen: P, yearsHeld: 5, familyOnly: true, mode: 'assessed' }).exempt, true);
  assert.equal(tax.incomeTax({ priceFen: P, yearsHeld: 5, familyOnly: true, mode: 'actual' }).taxFen, 0);
  assert.equal(tax.incomeTax({ priceFen: P, yearsHeld: 5, familyOnly: false, mode: 'assessed' }).exempt, false);
  assert.equal(tax.incomeTax({ priceFen: P, yearsHeld: 4.9, familyOnly: true, mode: 'assessed' }).exempt, false);
  assert.equal(tax.incomeTax({ priceFen: P, yearsHeld: 4.9, familyOnly: false, mode: 'assessed' }).exempt, false);
});

test('个税核定 = round(P×1%)', () => {
  assert.equal(tax.incomeTax({ priceFen: 100000000, yearsHeld: 1, familyOnly: false, mode: 'assessed' }).taxFen, 1000000);
  assert.equal(tax.incomeTax({ priceFen: 12345678, yearsHeld: 3, familyOnly: false, mode: 'assessed' }).taxFen, 123457);
});

test('个税查实 = round((P−原值−费用)×20%)，所得≤0 → 0，缺原值 throw', () => {
  const base = { priceFen: 200000000, yearsHeld: 1, familyOnly: false, mode: 'actual' };
  assert.equal(tax.incomeTax({ ...base, originalValueFen: 100000000, reasonableCostFen: 10000000 }).taxFen, 18000000); // 所得90万×20%
  assert.equal(tax.incomeTax({ ...base, originalValueFen: 200000000 }).taxFen, 0);        // 所得=0
  assert.equal(tax.incomeTax({ ...base, originalValueFen: 250000000 }).taxFen, 0);        // 所得<0
  assert.throws(() => tax.incomeTax(base), /参数不合法/);
  assert.throws(() => tax.incomeTax({ ...base, originalValueFen: -1 }), /参数不合法/);
});

// ===== 汇总 =====

test('买卖汇总：totalFen = 分项之和，买卖各自合计', () => {
  const s = tax.buySellSummary({ priceFen: 200000000, area: 100, houseCount: 1, yearsHeld: 1, familyOnly: false, mode: 'assessed' });
  const sumItems = s.items.reduce((acc, x) => acc + x.taxFen, 0);
  assert.equal(s.totalFen, sumItems);
  assert.equal(s.buyerTotalFen, s.buyer.deedTaxFen);
  assert.equal(s.sellerTotalFen, s.seller.vatFen + s.seller.incomeTaxFen);
  assert.equal(s.buyer.items.length, 1);
  assert.equal(s.seller.items.length, 2);
  // 未满2年：契税计税依据应是不含税价
  assert.equal(s.deed.baseFen, tax.exVatFen(200000000));
});

test('买卖汇总：满2年免增值税时契税按全价计', () => {
  const s = tax.buySellSummary({ priceFen: 200000000, area: 100, houseCount: 1, yearsHeld: 5, familyOnly: true, mode: 'assessed' });
  assert.equal(s.vat.taxFen, 0);
  assert.equal(s.deed.baseFen, 200000000);
  assert.equal(s.income.exempt, true);
  assert.equal(s.totalFen, 2000000); // 仅契税 1%
});

test('非法输入 throw（价格非正整数分、面积/套数/年限非法）', () => {
  for (const bad of [0, -1, 1.5, '100']) {
    assert.throws(() => tax.deedTax({ priceFen: bad, area: 100, houseCount: 1, vatApplies: false }), /参数不合法/, String(bad));
  }
  assert.throws(() => tax.deedTax({ priceFen: 100000000, area: 100, houseCount: 3, vatApplies: false }), /参数不合法/);
  assert.throws(() => tax.vat({ priceFen: 100000000, yearsHeld: -1 }), /参数不合法/);
  assert.throws(() => tax.incomeTax({ priceFen: 100000000, yearsHeld: -2, familyOnly: false, mode: 'assessed' }), /参数不合法/);
});

// ===== vm 无 wx 冒烟 =====

test('vm 桩冒烟：tax.js 无 wx 依赖可独立执行', () => {
  const vm = require('node:vm');
  const fs = require('node:fs');
  const path = require('node:path');
  const file = path.join(__dirname, '../miniprogram/lib/tax.js');
  const sandbox = {
    module: { exports: {} },
    require: name => require(path.join(path.dirname(file), name)),
  };
  vm.runInNewContext(fs.readFileSync(file, 'utf8'), sandbox, { filename: 'tax.js' });
  assert.equal(typeof sandbox.module.exports.buySellSummary, 'function');
  assert.equal(sandbox.module.exports.vat({ priceFen: 200000000, yearsHeld: 1 }).taxFen, 5825243);
});
