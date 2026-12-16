// 本机网页预览：四个计算器复用 miniprogram/lib 同一套纯函数，浏览器结果与小程序逐位一致。
// 仅绑定 127.0.0.1（不对外）；响应带 no-store / nosniff；无 CORS 头（同源使用）。
// 用法：npm run preview → http://127.0.0.1:8791
const http = require('http');
const fs = require('fs');
const path = require('path');

const mortgage = require('../miniprogram/lib/mortgage');
const prepay = require('../miniprogram/lib/prepay');
const tax = require('../miniprogram/lib/tax');
const afford = require('../miniprogram/lib/afford');
const policyLib = require('../miniprogram/lib/policy');
const fmt = require('../miniprogram/lib/format');

const PORT = 8791;
const HOST = '127.0.0.1';

// 与小程序页面相同的定点解析（浏览器只传原始字符串，服务端解析保证精度口径一致）
const parse = {
  wan: (s, label) => {
    const v = String(s || '').trim();
    if (!v) throw Error('请输入' + (label || '金额'));
    return fmt.wanToFen(v);
  },
  yuan: (s, label) => {
    const v = String(s || '').trim();
    if (!v) throw Error('请输入' + (label || '金额'));
    return fmt.yuanToFen(v);
  },
  rate: (s, label) => {
    const v = Number(String(s || '').trim());
    if (!Number.isFinite(v) || v < 0) throw Error((label || '利率') + '须为不小于 0 的数字');
    return v;
  },
  int: (s, min, max, label) => {
    const v = Math.floor(Number(s));
    if (!Number.isFinite(v) || v < min || v > max) throw Error((label || '数值') + '须为 ' + min + '–' + max + ' 的整数');
    return v;
  },
};

// —— 四个计算端点（入参=表单原始字符串，出参=格式化结果） ——
const api = {};

api.mortgage = (b) => {
  const years = parse.int(b.years, 1, 30, '期限');
  const months = years * 12;
  const houseCount = Number(b.houseCount) === 2 ? 2 : 1;
  const rC = parse.rate(b.commercialRatePct, '商贷利率');
  const rF = b.fundRateAuto ? policyLib.fundRatePct(months, houseCount) : parse.rate(b.fundRatePct, '公积金利率');
  let partC = 0, partF = 0;
  if (b.mode === 'combined') {
    partC = parse.wan(b.commercialWan, '商贷金额');
    partF = parse.wan(b.fundWan, '公积金金额');
  } else if (b.source === 'total') {
    const totalFen = parse.wan(b.totalWan, '总价');
    const ratio = parse.rate(b.downRatioPct, '首付比例');
    if (!(ratio > 0 && ratio < 100)) throw Error('首付比例须在 0–100 之间');
    const loanFen = totalFen - Math.round(totalFen * ratio / 100);
    if (loanFen <= 0) throw Error('按该首付比例推算的贷款额为 0');
    if (b.mode === 'commercial') partC = loanFen; else partF = loanFen;
  } else {
    const loanFen = b.unit === 'yuan' ? parse.yuan(b.loanInput, '贷款额') : parse.wan(b.loanInput, '贷款额');
    if (b.mode === 'commercial') partC = loanFen; else partF = loanFen;
  }
  const repayType = b.repayType === 'principal' ? 'principal' : 'payment';
  let rows;
  if (repayType === 'payment') {
    const res = mortgage.combinedLoan({
      commercial: { principalFen: partC, annualRatePct: rC, months },
      fund: { principalFen: partF, annualRatePct: rF, months },
    });
    rows = merge(res.commercial && res.commercial.schedule, res.fund && res.fund.schedule);
  } else {
    const sC = partC > 0 ? mortgage.amortizeEqualPrincipal({ principalFen: partC, annualRatePct: rC, months }).schedule : null;
    const sF = partF > 0 ? mortgage.amortizeEqualPrincipal({ principalFen: partF, annualRatePct: rF, months }).schedule : null;
    rows = merge(sC, sF);
  }
  const totalInterestFen = rows.reduce((s, x) => s + x.interestFen, 0);
  const totalPaymentFen = rows.reduce((s, x) => s + x.paymentFen, 0);
  const out = {
    loanText: fmt.fenToWan(partC + partF),
    totalInterestText: fmt.fenToYuan(totalInterestFen),
    totalPaymentText: fmt.fenToYuan(totalPaymentFen),
    repayType,
  };
  if (repayType === 'payment') out.monthlyText = fmt.fenToYuan(rows[0].paymentFen);
  else {
    out.firstText = fmt.fenToYuan(rows[0].paymentFen);
    out.lastText = fmt.fenToYuan(rows[rows.length - 1].paymentFen);
  }
  out.yearly = mortgage.yearlySummary(rows).map(y => [
    '第' + y.year + '年', fmt.fenToYuan(y.paymentFen), fmt.fenToYuan(y.interestFen), fmt.fenToYuan(y.principalFen), fmt.fenToWan(y.endBalanceFen),
  ]);
  return out;
};

api.prepay = (b) => {
  const principalFen = parse.wan(b.principalWan, '贷款本金');
  const rate = parse.rate(b.annualRatePct, '年利率');
  const years = parse.int(b.years, 1, 30, '期限');
  const afterMonths = parse.int(b.afterMonths, 1, years * 12 - 1, '已还期数');
  const prepayFen = parse.wan(b.prepayWan, '提前还款金额');
  const fn = b.repayType === 'principal' ? prepay.prepayEqualPrincipal : prepay.prepayEqualPayment;
  const r = fn({ principalFen, annualRatePct: rate, months: years * 12, afterMonths, prepayFen });
  const out = {
    settled: r.settled,
    beforeText: fmt.fenToWan(r.remainingPrincipalFen),
    afterText: fmt.fenToWan(Math.max(0, r.remainingPrincipalFen - prepayFen)),
    originalInterestText: fmt.fenToYuan(r.originalRemainingInterestFen),
    warning: r.warning || '',
  };
  if (r.settled) return out;
  if (r.shorten) out.shorten = { newMonths: r.shorten.newMonths, savedText: fmt.fenToYuan(r.shorten.savedInterestFen),
    detail: r.shorten.newMonthlyPaymentFen != null ? '月供约 ' + fmt.fenToYuan(r.shorten.newMonthlyPaymentFen) + ' 元'
      : '每期本金 ' + fmt.fenToYuan(r.shorten.monthlyPrincipalFen) + ' 元（不变）' };
  if (r.reduce) out.reduce = { newMonths: r.reduce.newMonths, savedText: fmt.fenToYuan(r.reduce.savedInterestFen),
    detail: r.reduce.newPaymentFen != null ? '新月供约 ' + fmt.fenToYuan(r.reduce.newPaymentFen) + ' 元'
      : '每期本金 ' + fmt.fenToYuan(r.reduce.newMonthlyPrincipalFen) + ' 元，新首期约 ' + fmt.fenToYuan(r.reduce.newFirstPaymentFen) + ' 元' };
  return out;
};

api.tax = (b) => {
  const priceFen = b.priceMode === 'unit'
    ? Math.round(parse.yuan(b.unitPrice, '单价') * Math.round(Number(b.area) * 100) / 100)
    : parse.wan(b.totalPriceWan, '成交价');
  const s = tax.buySellSummary({
    priceFen,
    area: Number(b.area),
    houseCount: Number(b.houseCount) === 2 ? 2 : 1,
    yearsHeld: Number(b.yearsHeld),
    familyOnly: !!b.familyOnly,
    mode: b.incomeTaxMode === 'actual' ? 'actual' : 'assessed',
    originalValueFen: b.originalValueWan ? parse.wan(b.originalValueWan, '原值') : undefined,
    reasonableCostFen: b.otherCostWan ? parse.wan(b.otherCostWan, '合理费用') : undefined,
  });
  return {
    items: s.items.map(x => ({ label: x.label, taxText: fmt.fenToYuan(x.taxFen), note: x.note })),
    totalText: fmt.fenToYuan(s.totalFen),
  };
};

api.afford = (b) => {
  let budgetFen;
  if (b.incomeMode === 'income') {
    const incomeFen = parse.yuan(b.monthlyIncomeYuan, '月收入');
    const debtFen = b.otherDebtYuan ? parse.yuan(b.otherDebtYuan, '月负债') : 0;
    budgetFen = Math.floor(incomeFen * 50 / 100) - debtFen;
    if (budgetFen <= 0) throw Error('按 50% 参考线折算后月供预算 ≤ 0');
  } else {
    budgetFen = parse.yuan(b.monthlyBudgetYuan, '月供预算');
  }
  const savingsFen = b.savingsWan ? parse.wan(b.savingsWan, '首付资金') : 0;
  const rate = parse.rate(b.commercialRatePct, '商贷利率');
  const years = parse.int(b.years, 1, 30, '期限');
  const months = years * 12;
  const loanType = ['commercial', 'fund', 'combined'].includes(b.loanType) ? b.loanType : 'commercial';
  const reverseRes = afford.maxLoanByPayment({ monthlyBudgetFen: budgetFen, annualRatePct: rate, months });
  let maxLoanFen = reverseRes.maxLoanFen;
  let maxLoanNote = '商贷反解：月供 ' + fmt.fenToYuan(budgetFen) + ' 元 × ' + years + ' 年';
  let fundOut = null;
  if (loanType !== 'commercial') {
    const fundRes = afford.fundQuota({
      houseCount: Number(b.fundHouseCount) === 2 ? 2 : 1,
      multiChild: !!b.fundMultiChild,
      balanceFen: parse.wan(b.fundBalanceWan, '公积金余额'),
      totalPriceFen: b.totalPriceWan ? parse.wan(b.totalPriceWan, '目标总价') : null,
      termMonths: months,
      age: b.fundAge || null,
      retirementAge: b.fundRetirementAge || null,
    });
    fundOut = { items: fundRes.items.map(x => ({ label: x.label, valueText: x.valueFen == null ? '另行审核' : fmt.fenToWan(x.valueFen), formula: x.formula, capped: x.label === fundRes.cappedBy })), quotaText: fmt.fenToWan(fundRes.quotaFen), cappedBy: fundRes.cappedBy, termWarnings: fundRes.termWarnings };
    if (loanType === 'fund') { maxLoanFen = fundRes.quotaFen; maxLoanNote = '公积金额度（四取低）'; }
    else { maxLoanFen = reverseRes.maxLoanFen + fundRes.quotaFen; maxLoanNote = '组合贷 = 商贷反解 + 公积金额度'; }
  }
  const out = { maxLoanText: fmt.fenToWan(maxLoanFen), maxLoanNote, fund: fundOut };
  if (b.totalPriceWan) {
    const totalPriceFen = parse.wan(b.totalPriceWan, '目标总价');
    const minDown = afford.minDownPayment({ totalPriceFen, loanType });
    out.down = {
      targetText: fmt.fenToWan(totalPriceFen),
      minDownText: fmt.fenToWan(minDown.minDownFen),
      ratioPct: minDown.ratioPct,
      enough: savingsFen >= minDown.minDownFen,
      affordableText: savingsFen > 0 ? fmt.fenToWan(Math.min(maxLoanFen + savingsFen, Math.floor(savingsFen * 100 / minDown.ratioPct))) : '',
    };
  }
  return out;
};

// 两笔计划逐期合并（与页①口径一致）
function merge(a, b) {
  if (!a) return b ? b.map(x => ({ ...x })) : [];
  if (!b) return a.map(x => ({ ...x }));
  return a.map((x, i) => ({
    no: x.no,
    paymentFen: x.paymentFen + b[i].paymentFen,
    interestFen: x.interestFen + b[i].interestFen,
    principalFen: x.principalFen + b[i].principalFen,
    balanceFen: x.balanceFen + b[i].balanceFen,
  }));
}

// —— HTTP 服务：仅本机回环，静态首页 + JSON API ——
const INDEX_HTML = fs.readFileSync(path.join(__dirname, 'index.html'));

function send(res, status, body, type) {
  res.writeHead(status, {
    'Content-Type': type + '; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(body);
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://' + HOST);
  if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/index.html')) {
    return send(res, 200, INDEX_HTML, 'text/html');
  }
  const m = url.pathname.match(/^\/api\/(mortgage|prepay|tax|afford)$/);
  if (req.method === 'POST' && m) {
    let chunks = [];
    let size = 0;
    req.on('data', c => {
      size += c.length;
      if (size > 100 * 1024) { req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      try {
        const body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
        const out = api[m[1]](body);
        send(res, 200, JSON.stringify({ ok: true, result: out }), 'application/json');
      } catch (e) {
        send(res, 400, JSON.stringify({ ok: false, message: (e && e.message) || '计算失败' }), 'application/json');
      }
    });
    return;
  }
  send(res, 404, 'not found', 'text/plain');
});

server.listen(PORT, HOST, () => {
  console.log('预览服务已启动: http://' + HOST + ':' + PORT + ' （仅本机可访问，Ctrl+C 退出）');
});
