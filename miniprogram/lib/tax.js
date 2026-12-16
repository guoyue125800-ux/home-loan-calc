// 购房税费估算：契税/增值税/个税与买卖汇总。
// 口径判定（140㎡含边界、满2免、满五唯一、核定/查实）全走 lib/policy，本文件只做金额与联动。
// 联动口径：卖方未满 2 年时，契税计税依据 = round(P/1.03)（不含增值税价）；满 2 免征时计税依据 = P。
const policyLib = require('./policy');
const { validateFen } = require('./format');

// 不含增值税价（分）：P/1.03 四舍五入到分
function exVatFen(priceFen) {
  return Math.round(priceFen / 1.03);
}

function checkPrice(priceFen) {
  validateFen(priceFen);
}

// 契税：base = vatApplies ? round(P/1.03) : P（免增值税时不虚减）；taxFen = round(base×rate/100)
function deedTax(_a) {
  checkPrice(_a.priceFen);
  const ratePct = policyLib.deedTaxRatePct(_a.houseCount, _a.area);
  const baseFen = _a.vatApplies ? exVatFen(_a.priceFen) : _a.priceFen;
  const taxFen = Math.round(baseFen * ratePct / 100);
  return {
    ratePct,
    baseFen,
    taxFen,
    note: '计税依据为不含增值税的成交价格；' + (_a.vatApplies ? '卖方未满2年，按不含税价计。' : '卖方满2年免增值税，按成交价计。')
      + '140㎡含边界。',
  };
}

// 增值税：不满 2 年 round(round(P/1.03)×3%)；满 2 年（含边界）免征
function vat(_a) {
  checkPrice(_a.priceFen);
  const ratePct = policyLib.vatRate(_a.yearsHeld);
  const exempt = ratePct === 0;
  const taxFen = exempt ? 0 : Math.round(exVatFen(_a.priceFen) * ratePct / 100);
  return {
    taxFen,
    exempt,
    formula: exempt ? '满2年免征增值税' : '增值税 = 含税价 ÷1.03 ×3%',
  };
}

// 个税：满五唯一免征；核定 1%；查实 20%（所得≤0 → 0，缺原值 throw）
function incomeTax(_a) {
  checkPrice(_a.priceFen);
  const yearsHeld = Number(_a.yearsHeld);
  if (!Number.isFinite(yearsHeld) || yearsHeld < 0) throw Error('参数不合法：持有年限');
  const exempt = yearsHeld >= policyLib.raw.incomeTax.exemptYears && !!_a.familyOnly;
  if (exempt) {
    return { exempt: true, taxFen: 0, mode: _a.mode, note: '满五唯一（持有满5年且家庭唯一住房）免征个税。' };
  }
  if (_a.mode === 'actual') {
    validateFen(_a.originalValueFen);
    let reasonableCostFen = 0;
    if (_a.reasonableCostFen != null) {
      validateFen(_a.reasonableCostFen);
      reasonableCostFen = _a.reasonableCostFen;
    }
    const gainFen = _a.priceFen - _a.originalValueFen - reasonableCostFen;
    return {
      exempt: false,
      taxFen: gainFen > 0 ? Math.round(gainFen * policyLib.raw.incomeTax.actualRate / 100) : 0,
      mode: 'actual',
      note: '按（转让收入−原值−合理费用）×20% 查实征收；所得≤0 按 0 计，以交易当日税务窗口核定为准。',
    };
  }
  // 核定征收：无完整原值凭证
  return {
    exempt: false,
    taxFen: Math.round(_a.priceFen * policyLib.raw.incomeTax.assessedRate / 100),
    mode: 'assessed',
    note: '未提供完整原值凭证，按转让收入 1% 核定征收；能提供原值可改按差额 20% 查实。',
  };
}

// 买卖汇总：契税计税依据与增值税联动；返回买/卖分项与合计（角色过滤由页面做）
function buySellSummary(_a) {
  checkPrice(_a.priceFen);
  const vatRes = vat(_a);
  const deedRes = deedTax({ ..._a, vatApplies: !vatRes.exempt });
  const incomeRes = incomeTax(_a);
  const buyerItems = [{ label: '契税', taxFen: deedRes.taxFen, note: '税率 ' + deedRes.ratePct + '%；' + deedRes.note }];
  const sellerItems = [
    { label: '增值税', taxFen: vatRes.taxFen, note: vatRes.formula },
    { label: '个人所得税', taxFen: incomeRes.taxFen, note: incomeRes.note },
  ];
  const buyerTotalFen = buyerItems.reduce((s, x) => s + x.taxFen, 0);
  const sellerTotalFen = sellerItems.reduce((s, x) => s + x.taxFen, 0);
  return {
    deed: deedRes,
    vat: vatRes,
    income: incomeRes,
    buyer: { deedTaxFen: deedRes.taxFen, items: buyerItems },
    seller: { vatFen: vatRes.taxFen, incomeTaxFen: incomeRes.taxFen, items: sellerItems },
    items: buyerItems.concat(sellerItems),
    buyerTotalFen,
    sellerTotalFen,
    totalFen: buyerTotalFen + sellerTotalFen,
  };
}

module.exports = { deedTax, vat, incomeTax, buySellSummary, exVatFen };
