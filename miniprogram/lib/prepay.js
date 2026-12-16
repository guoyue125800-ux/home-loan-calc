// 提前还款试算：第 afterMonths 期正常还款后额外提前还 prepayFen 本金，
// 输出"缩短期限（月供不变）/减少月供（期限不变）"两方案与结清分支。
// 精度约定与 lib/mortgage 一致：整数分、单期利息 round(余额×月利率)。
// 缩期限（等额本息）重解摊销方程 n' = ceil(ln(M/(M−P'·r))/ln(1+r))；
// 减月供按 P'、n'=n−m 重算月供；等额本金缩期限按月本金不变 n'=ceil(P'/(P/n))。
const { amortizeEqualPayment, amortizeEqualPrincipal } = require('./mortgage');
const { validateFen } = require('./format');

// 公共校验：本金/利率/期数由 mortgage 摊销函数内校验，这里补 afterMonths/prepayFen
function checkPrepayInput(_a) {
  const months = _a.months;
  const afterMonths = _a.afterMonths;
  validateFen(_a.prepayFen);
  if (!Number.isInteger(afterMonths) || afterMonths < 1 || afterMonths > months - 1) {
    throw Error('参数不合法：已还期数须为 1–' + (months - 1) + ' 的整数月');
  }
}

// 剩余状态：已正常还 m 期后的余额（期末）与剩余期利息
function remainingState(schedule, afterMonths) {
  const balanceFen = schedule[afterMonths - 1].balanceFen;
  let remainingInterestFen = 0;
  for (let i = afterMonths; i < schedule.length; i++) remainingInterestFen += schedule[i].interestFen;
  return { balanceFen, remainingInterestFen };
}

// 结清分支：两方案口径统一返回零月供/零期数与全额节省
function settledResult(balanceFen, remainingInterestFen, note) {
  return {
    settled: true,
    remainingPrincipalFen: balanceFen,
    originalRemainingInterestFen: remainingInterestFen,
    shorten: { newMonths: 0, savedInterestFen: remainingInterestFen },
    reduce: { newPaymentFen: 0, newMonths: 0, savedInterestFen: remainingInterestFen },
    note: note || '',
  };
}

// 等额本息提前还款：返回缩期限/减月供两方案对比
function prepayEqualPayment(_a) {
  checkPrepayInput(_a);
  const original = amortizeEqualPayment(_a);
  const { balanceFen, remainingInterestFen } = remainingState(original.schedule, _a.afterMonths);
  if (_a.prepayFen >= balanceFen) return settledResult(balanceFen, remainingInterestFen, '本次提前还款已覆盖剩余本金，按一次结清测算。');

  const principalFen = balanceFen - _a.prepayFen;
  const ratePct = _a.annualRatePct;
  const r = ratePct / 1200;
  const monthly = original.monthlyPaymentFen;

  // 方案一：缩期限（月供不变）——重解摊销方程
  let shorten = null;
  let warning = '';
  if (monthly <= principalFen * r) {
    warning = '按当前月供无法覆盖剩余本金利息，缩期限方案不可行，仅给出减月供方案。';
  } else {
    let n;
    if (r > 0) {
      n = Math.ceil(Math.log(monthly / (monthly - principalFen * r)) / Math.log(1 + r));
    } else {
      n = Math.ceil(principalFen / monthly);
    }
    n = Math.max(1, Math.min(n, _a.months - _a.afterMonths));
    const newPlan = amortizeEqualPayment({ principalFen, annualRatePct: ratePct, months: n });
    shorten = { newMonths: n, newMonthlyPaymentFen: newPlan.monthlyPaymentFen, savedInterestFen: remainingInterestFen - newPlan.totalInterestFen };
  }

  // 方案二：减月供（期限不变）
  const newMonths = _a.months - _a.afterMonths;
  const reducePlan = amortizeEqualPayment({ principalFen, annualRatePct: ratePct, months: newMonths });
  const reduce = {
    newPaymentFen: reducePlan.monthlyPaymentFen,
    newMonths,
    savedInterestFen: remainingInterestFen - reducePlan.totalInterestFen,
  };
  return {
    settled: false,
    remainingPrincipalFen: balanceFen,
    originalRemainingInterestFen: remainingInterestFen,
    shorten, reduce,
    warning,
  };
}

// 等额本金提前还款：缩期限按月本金不变，减月供按期限不变重算
function prepayEqualPrincipal(_a) {
  checkPrepayInput(_a);
  const original = amortizeEqualPrincipal(_a);
  const { balanceFen, remainingInterestFen } = remainingState(original.schedule, _a.afterMonths);
  if (_a.prepayFen >= balanceFen) return settledResult(balanceFen, remainingInterestFen, '本次提前还款已覆盖剩余本金，按一次结清测算。');

  const principalFen = balanceFen - _a.prepayFen;
  const ratePct = _a.annualRatePct;
  const monthlyPrincipal = Math.floor(_a.principalFen / _a.months);

  // 方案一：缩期限（每期本金不变）n' = ceil(P'/月本金)
  let shorten = null;
  let warning = '';
  if (monthlyPrincipal < 1) {
    warning = '每期本金不足 1 分，缩期限方案不可行，仅给出减月供方案。';
  } else {
    const n = Math.max(1, Math.ceil(principalFen / monthlyPrincipal));
    const newPlan = amortizeEqualPrincipal({ principalFen, annualRatePct: ratePct, months: n });
    shorten = {
      newMonths: n,
      monthlyPrincipalFen: monthlyPrincipal,
      newFirstPaymentFen: newPlan.firstPaymentFen,
      savedInterestFen: remainingInterestFen - newPlan.totalInterestFen,
    };
  }

  // 方案二：减月供（期限不变）
  const newMonths = _a.months - _a.afterMonths;
  const reducePlan = amortizeEqualPrincipal({ principalFen, annualRatePct: ratePct, months: newMonths });
  const reduce = {
    newMonthlyPrincipalFen: reducePlan.schedule[0].principalFen,
    newFirstPaymentFen: reducePlan.firstPaymentFen,
    newMonths,
    savedInterestFen: remainingInterestFen - reducePlan.totalInterestFen,
  };
  return {
    settled: false,
    remainingPrincipalFen: balanceFen,
    originalRemainingInterestFen: remainingInterestFen,
    shorten, reduce,
    warning,
  };
}

module.exports = { prepayEqualPayment, prepayEqualPrincipal };
