// 摊销核心：等额本息/等额本金/组合贷/按年汇总/贴息近似。
// 精度约定：金额一律整数分；月利率 pct/1200 是唯一浮点参与点（单期利息 round）；
// 汇总值由逐期整数分累加，不做理论公式直算。schedule[i] = {no, paymentFen, interestFen, principalFen, balanceFen}。
// 公式：等额本息 M = P·r·(1+r)^n / ((1+r)^n−1)，r=年利率/12；等额本金第 k 期 = P/n + (P−(k−1)·P/n)·r。
const { validateFen } = require('./format');

function checkLoanInput(principalFen, annualRatePct, months) {
  validateFen(principalFen);
  if (!Number.isFinite(Number(annualRatePct)) || Number(annualRatePct) < 0) throw Error('参数不合法：利率');
  if (!Number.isInteger(months) || months < 1 || months > 600) throw Error('参数不合法：期数须为 1–600 的整数月');
}

function monthRate(annualRatePct) {
  return Number(annualRatePct) / 1200;
}

// 等额本息：月供恒定（末期差≤几分），逐期利息=round(期初余额×月利率)
function amortizeEqualPayment(_a) {
  const principalFen = _a.principalFen, annualRatePct = _a.annualRatePct, months = _a.months;
  checkLoanInput(principalFen, annualRatePct, months);
  const r = monthRate(annualRatePct);
  const schedule = [];
  // 月供：理论公式取整到分；r=0 时退化为 P/n
  const pow = r > 0 ? Math.pow(1 + r, months) : 0;
  const theoretical = r > 0 ? principalFen * r * pow / (pow - 1) : principalFen / months;
  const monthlyPaymentFen = Math.round(theoretical);
  let balance = principalFen;
  let totalInterestFen = 0;
  let totalPaymentFen = 0;
  for (let no = 1; no <= months; no++) {
    const interestFen = Math.round(balance * r);
    // 钳位防月供取整漂移把余额推成负数：本金不超过当期余额，且不为负
    let principalFen1 = no === months ? balance
      : Math.max(0, Math.min(monthlyPaymentFen - interestFen, balance));
    const paymentFen = principalFen1 + interestFen;
    balance -= principalFen1;
    schedule.push({ no, paymentFen, interestFen, principalFen: principalFen1, balanceFen: Math.max(balance, 0) });
    totalInterestFen += interestFen;
    totalPaymentFen += paymentFen;
  }
  return { schedule, monthlyPaymentFen, totalInterestFen, totalPaymentFen };
}

// 等额本金：每期本金 floor(P/n)（末期=余额补齐），月供逐期递减
function amortizeEqualPrincipal(_a) {
  const principalFen = _a.principalFen, annualRatePct = _a.annualRatePct, months = _a.months;
  checkLoanInput(principalFen, annualRatePct, months);
  const r = monthRate(annualRatePct);
  const monthlyPrincipalFen = Math.floor(principalFen / months);
  const schedule = [];
  let balance = principalFen;
  let totalInterestFen = 0;
  let totalPaymentFen = 0;
  for (let no = 1; no <= months; no++) {
    const principalFen1 = no === months ? balance : monthlyPrincipalFen;
    const interestFen = Math.round(balance * r);
    const paymentFen = principalFen1 + interestFen;
    balance -= principalFen1;
    schedule.push({ no, paymentFen, interestFen, principalFen: principalFen1, balanceFen: Math.max(balance, 0) });
    totalInterestFen += interestFen;
    totalPaymentFen += paymentFen;
  }
  return {
    schedule, totalInterestFen, totalPaymentFen,
    firstPaymentFen: schedule[0].paymentFen,
    lastPaymentFen: schedule[months - 1].paymentFen
  };
}


// 组合贷：两笔独立摊销再汇总（支持两笔利率不同）；某笔金额 0 则该笔为 null；两笔都 0 → throw
function combinedLoan(_a) {
  const commercial = _a.commercial, fund = _a.fund;
  const commercialPrincipalFen = commercial && commercial.principalFen;
  const fundPrincipalFen = fund && fund.principalFen;
  const hasCommercial = Number.isInteger(commercialPrincipalFen) && commercialPrincipalFen > 0;
  const hasFund = Number.isInteger(fundPrincipalFen) && fundPrincipalFen > 0;
  if (!hasCommercial && !hasFund) throw Error('参数不合法：组合贷两笔金额不能同时为 0');
  let commercialPart = null;
  let fundPart = null;
  if (hasCommercial) {
    commercialPart = amortizeForType(commercial, 'payment');
  }
  if (hasFund) {
    fundPart = amortizeForType(fund, 'payment');
  }
  const total = {
    monthlyPaymentFen: (commercialPart ? commercialPart.monthlyPaymentFen : 0)
      + (fundPart ? fundPart.monthlyPaymentFen : 0),
    totalInterestFen: (commercialPart ? commercialPart.totalInterestFen : 0)
      + (fundPart ? fundPart.totalInterestFen : 0),
    totalPaymentFen: (commercialPart ? commercialPart.totalPaymentFen : 0)
      + (fundPart ? fundPart.totalPaymentFen : 0)
  };
  return { commercial: commercialPart, fund: fundPart, total };
}

// 按贷款对象分发等额本息摊销（组合贷两笔统一按等额本息口径汇总；等额本金由页面分别调用单笔摊销）
function amortizeForType(_a) {
  return amortizeEqualPayment(_a);
}

// 按年汇总：year = ceil(no/12)；endBalanceFen 取该年最后一期余额
function yearlySummary(schedule) {
  if (!Array.isArray(schedule) || !schedule.length) throw Error('参数不合法：还款计划为空');
  const years = [];
  let current = null;
  for (const row of schedule) {
    const year = Math.ceil(row.no / 12);
    if (!current || current.year !== year) {
      current = { year, paymentFen: 0, interestFen: 0, principalFen: 0, endBalanceFen: 0 };
      years.push(current);
    }
    current.paymentFen += row.paymentFen;
    current.interestFen += row.interestFen;
    current.principalFen += row.principalFen;
    current.endBalanceFen = row.balanceFen;
  }
  return years;
}

// 首套贴息近似：仅 ≤ principalCap 部分名义利率−rateOffPct，且限前 termCap 年；
// eligible 由调用方按政策三条件判定后传入（本函数不重复判条件）
function subsidyApprox(_a) {
  const principalFen = _a.principalFen, annualRatePct = _a.annualRatePct, months = _a.months;
  const subsidy = _a.subsidy;
  if (!subsidy) throw Error('参数不合法：缺少贴息参数');
  if (!_a.eligible) {
    return { eligible: false, caveats: [subsidy.note] };
  }
  checkLoanInput(principalFen, annualRatePct, months);
  const capFen = Math.round(subsidy.principalCapWan * 1e6);
  const cappedFen = Math.min(principalFen, capFen);
  const restFen = principalFen - cappedFen;
  const offRate = Math.max(Number(annualRatePct) - subsidy.rateOffPct, 0);
  const termCapMonths = Math.min(months, subsidy.termCapYears * 12);
  // 含贴息月供 = ≤上限部分按降息利率 + 超出部分按原利率（两笔各自摊销后按月相加）
  const withLoan = cappedFen > 0 ? amortizeEqualPayment({ principalFen: cappedFen, annualRatePct: offRate, months }) : null;
  const restLoan = restFen > 0 ? amortizeEqualPayment({ principalFen: restFen, annualRatePct: Number(annualRatePct), months }) : null;
  const monthlyPaymentFen = (withLoan ? withLoan.monthlyPaymentFen : 0) + (restLoan ? restLoan.monthlyPaymentFen : 0);
  const withoutLoan = amortizeEqualPayment({ principalFen, annualRatePct, months });
  // 近似节省：前 termCap 个月内两份计划的还款差
  let approxSavingFen = 0;
  const k = termCapMonths;
  for (let i = 0; i < k; i++) {
    let withPay = 0;
    if (withLoan && i < withLoan.schedule.length) withPay += withLoan.schedule[i].paymentFen;
    if (restLoan && i < restLoan.schedule.length) withPay += restLoan.schedule[i].paymentFen;
    approxSavingFen += withoutLoan.schedule[i].paymentFen - withPay;
  }
  return {
    eligible: true,
    monthlyPaymentFen,
    withoutMonthlyPaymentFen: withoutLoan.monthlyPaymentFen,
    approxSavingFen,
    caveats: [subsidy.note]
  };
}

module.exports = {
  amortizeEqualPayment,
  amortizeEqualPrincipal,
  combinedLoan,
  yearlySummary,
  subsidyApprox
};

