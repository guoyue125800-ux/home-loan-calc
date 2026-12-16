// 首付与购房能力评估：首付口径、月供反解可贷额、公积金四取低+取整千位、
// 月供收入比参考线、银行流水参考。
// 政策参数全走 lib/policy；月供收入比 50%/60% 为工程默认参考线（非政策值），UI 需标注。
const policyLib = require('./policy');
const { validateFen } = require('./format');

// 最低首付：商贷 15%，组合贷/公积金按公积金办法 20%
function minDownPayment(_a) {
  validateFen(_a.totalPriceFen);
  const raw = policyLib.raw;
  const isCommercial = _a.loanType === 'commercial';
  const ratioPct = isCommercial ? raw.commercial.minDownPaymentPct : raw.fund.minDownPaymentPct;
  return {
    ratioPct,
    minDownFen: Math.round(_a.totalPriceFen * ratioPct / 100),
    note: isCommercial
      ? '住宅商贷最低首付 ' + ratioPct + '%（天津现行口径），以银行核实为准'
      : '组合贷/公积金贷款按公积金办法最低首付 ' + ratioPct + '%',
  };
}

// 月供反解最大可贷额：P = M·((1+r)^n−1)/(r·(1+r)^n)，向下取整到分；r=0 → P=M×n
function maxLoanByPayment(_a) {
  validateFen(_a.monthlyBudgetFen);
  if (!Number.isFinite(Number(_a.annualRatePct)) || Number(_a.annualRatePct) < 0) throw Error('参数不合法：利率');
  if (!Number.isInteger(_a.months) || _a.months < 1 || _a.months > 600) throw Error('参数不合法：期数须为 1–600 的整数月');
  const r = Number(_a.annualRatePct) / 1200;
  const M = _a.monthlyBudgetFen;
  const maxLoanFen = r > 0
    ? Math.floor(M * (Math.pow(1 + r, _a.months) - 1) / (r * Math.pow(1 + r, _a.months)))
    : M * _a.months;
  return { maxLoanFen };
}

// 公积金额度分解：限额档 / 余额×倍数（低于下限仅此单项按下限） / 房价比例（可选），
// 取各项最低后向下取整到千位；还贷能力仅列说明行不参与取低；期限超限给 warning 不硬截断
function fundQuota(_a) {
  const houseCount = _a.houseCount;
  if (houseCount !== 1 && houseCount !== 2) throw Error('参数不合法：套数仅支持 1（首套）/ 2（二套）');
  const balanceFen = _a.balanceFen;
  if (!Number.isInteger(balanceFen) || balanceFen < 0) throw Error('参数不合法：公积金余额');
  const F = policyLib.raw.fund;
  const multiChild = !!_a.multiChild;

  const items = [];
  // ① 限额档（含多子女上浮）
  const limitFen = policyLib.fundBaseLimitFen(houseCount, multiChild);
  items.push({
    label: '限额档',
    valueFen: limitFen,
    formula: (houseCount === 1 ? '首套上限 120 万' : '二套上限 100 万')
      + (multiChild ? '，多子女家庭上浮 20%' : ''),
  });
  // ② 余额×倍数（低于下限仅此单项按下限）
  const floorFen = Number(String(F.balanceFloorWan)) * 1000000; // 万→分
  const timesFen = balanceFen * F.balanceMultiplier;
  const floored = timesFen < floorFen;
  items.push({
    label: '余额×' + F.balanceMultiplier,
    valueFen: floored ? floorFen : timesFen,
    formula: '账户余额×' + F.balanceMultiplier + (floored ? '，低于 ' + F.balanceFloorWan + ' 万仅此单项按 ' + F.balanceFloorWan + ' 万计' : ''),
  });
  // ③ 房价比例（填了目标房价才参与）
  if (_a.totalPriceFen != null) {
    validateFen(_a.totalPriceFen);
    items.push({
      label: '房价比例',
      valueFen: Math.round(_a.totalPriceFen * (100 - F.minDownPaymentPct) / 100),
      formula: '总价×(1−首付' + F.minDownPaymentPct + '%)',
    });
  }
  // 说明行：不参与取低
  items.push({
    label: '还贷能力',
    valueFen: null,
    formula: '按规定另行审核（月还款与收入比例），不参与取低计算',
  });

  const candidates = items.filter(x => x.valueFen != null);
  const minItem = candidates.reduce((min, x) => (x.valueFen < min.valueFen ? x : min), candidates[0]);
  const step = F.roundDownToYuan * 100; // 千位=1000元=100000分
  return {
    items,
    quotaFen: Math.floor(minItem.valueFen / step) * step,
    cappedBy: minItem.label,
    termWarnings: termWarningsFor(_a, F),
  };
}

// 期限校验：min(30 年，退休后5年，70 周岁)；年龄可选，给了才算
function termWarningsFor(_a, F) {
  const warnings = [];
  if (_a.age == null || !(Number(_a.age) > 0)) return warnings;
  const age = Number(_a.age);
  const termYears = _a.termMonths / 12;
  const caps = [F.termMaxYears, F.ageCap - age];
  if (_a.retirementAge != null && Number.isFinite(Number(_a.retirementAge))) {
    caps.push(Number(_a.retirementAge) - age + F.retireAfterYears);
  }
  const capYears = Math.min(...caps.filter(c => c > 0));
  if (termYears > capYears) {
    warnings.push('公积金贷款期限最长约 ' + capYears + ' 年（' + Math.round(capYears * 12)
      + ' 期），按"退休后5年与70周岁"口径，请调整年限或以公积金中心审核为准。');
  }
  return warnings;
}

// 月供收入比：50%/60% 为工程默认参考线（非政策值），银行审核口径不一
const RATIO_TIGHT_PCT = 50;
const RATIO_RISK_PCT = 60;

function monthlyRatio(_a) {
  validateFen(_a.monthlyPaymentFen);
  validateFen(_a.monthlyIncomeFen);
  const ratio = _a.monthlyPaymentFen / _a.monthlyIncomeFen * 100;
  return {
    ratioPct: Math.round(ratio * 10) / 10,
    level: ratio < RATIO_TIGHT_PCT ? 'comfort' : (ratio <= RATIO_RISK_PCT ? 'tight' : 'risk'),
  };
}

// 银行流水参考 = 首月月供×2 + 500 元（教材口径，以经办行为准）
function flowRequirement(_a) {
  validateFen(_a.firstPaymentFen);
  return {
    flowFen: _a.firstPaymentFen * 2 + 50000,
    note: '流水参考 = 首月月供×2 + 500 元（银行常按此口径核收入），以经办行为准。',
  };
}

module.exports = {
  minDownPayment,
  maxLoanByPayment,
  fundQuota,
  monthlyRatio,
  flowRequirement,
  RATIO_TIGHT_PCT,
  RATIO_RISK_PCT,
};
