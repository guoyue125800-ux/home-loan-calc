// 页① 房贷计算：贷款方式（商贷/公积金/组合贷）× 还款方式（等额本息/等额本金）
// → 月供/利息总额 + 还款计划表（按年汇总/按月分页）+ 口径说明。
// 输入经 lib/format 定点转整数分；公积金利率档、LPR 预填、贴息条件全走 lib/policy，页面不写死政策数字。
// 计算成功后写 globalData.lastMortgage 供页②（提前还款）带入。
const mortgage = require('../../lib/mortgage');
const policyLib = require('../../lib/policy');
const fmt = require('../../lib/format');

const DEFAULT_MONTHS = 360;
const HOUSE_OPTIONS = [
  { value: 1, label: '首套' },
  { value: 2, label: '二套' },
];

// 万/元文本 → 整数分；空串/非法抛错，由 calc 统一提示
function parseAmountFen(text, unit) {
  const s = String(text || '').trim();
  if (!s) throw Error('请输入金额');
  return unit === 'yuan' ? fmt.yuanToFen(s) : fmt.wanToFen(s);
}

function parseRatePct(text, label) {
  const s = String(text || '').trim();
  if (!s) throw Error('请输入' + label);
  const v = Number(s);
  if (!Number.isFinite(v) || v < 0) throw Error(label + '须为不小于 0 的数字');
  return v;
}

// 逐期行渲染视图
function rowView(row) {
  return {
    no: row.no,
    paymentText: fmt.fenToYuan(row.paymentFen),
    interestText: fmt.fenToYuan(row.interestFen),
    principalText: fmt.fenToYuan(row.principalFen),
    balanceText: fmt.fenToWan(row.balanceFen),
  };
}

// 逐期行视图列表
function rowsView(rows) {
  return rows.map(rowView);
}

// 两笔摊销计划合并为逐期合计行（任一笔可为 null）
function mergeRows(a, b) {
  if (!a) return b ? b.map(x => ({ no: x.no, paymentFen: x.paymentFen, interestFen: x.interestFen, principalFen: x.principalFen, balanceFen: x.balanceFen })) : [];
  if (!b) return a.map(x => ({ no: x.no, paymentFen: x.paymentFen, interestFen: x.interestFen, principalFen: x.principalFen, balanceFen: x.balanceFen }));
  return a.map((x, i) => ({
    no: x.no,
    paymentFen: x.paymentFen + b[i].paymentFen,
    interestFen: x.interestFen + b[i].interestFen,
    principalFen: x.principalFen + b[i].principalFen,
    balanceFen: x.balanceFen + b[i].balanceFen,
  }));
}

// 分项结果视图
function partView(name, schedule, repayType) {
  if (!schedule) return null;
  const interestFen = schedule.reduce((s, x) => s + x.interestFen, 0);
  const v = { name, interestText: fmt.fenToYuan(interestFen) };
  if (repayType === 'payment') {
    v.mainText = fmt.fenToYuan(schedule[0].paymentFen) + ' 元/月';
  } else {
    v.mainText = '首月 ' + fmt.fenToYuan(schedule[0].paymentFen) + ' 元，末月 '
      + fmt.fenToYuan(schedule[schedule.length - 1].paymentFen) + ' 元';
  }
  return v;
}

// 口径说明条目
function noteView(title, group) {
  const m = policyLib.meta(group);
  return {
    title,
    text: '依据：' + m.source + (m.effectiveAt ? '（' + m.effectiveAt + ' 起）' : '')
      + '；核验于 ' + m.verifiedAt + '。' + m.note,
  };
}

Page({
  data: {
    mode: 'commercial',            // commercial | fund | combined
    source: 'loan',                // loan 直接输贷款额 | total 从总价推算
    unit: 'wan',                   // wan | yuan
    loanWan: '', loanYuan: '', totalWan: '', downRatioPct: '',
    previewLoanText: '',
    commercialWan: '', fundWan: '',
    commercialRatePct: String(policyLib.raw.commercial.lpr.over5y),
    lprDate: policyLib.raw.commercial.lpr.date,
    fundRatePct: String(policyLib.fundRatePct(DEFAULT_MONTHS, 1)),
    fundRateAuto: true,
    houseCount: 1,
    houseOptions: HOUSE_OPTIONS,
    years: 30, months: DEFAULT_MONTHS,
    sliderYears: { min: 1, max: 30, step: 1 },
    repayType: 'payment',          // payment | principal
    subsidyOn: false, subsidyArea: '', subsidyTotalWan: '', subsidyResult: null,
    result: null,
    schedule: { yearly: [], monthlyPages: [], pageIdx: 0, totalMonths: 0, firstRow: null, lastRow: null },
    showSchedule: false, scheduleTab: 'year',
    showNotes: false, notes: [],
    disclaimer: policyLib.disclaimer(),
    error: '',
  },

  // —— 输入事件 ——
  onMode(e) { this.setData({ mode: e.currentTarget.dataset.mode, error: '' }); },
  onSource(e) { this.setData({ source: e.currentTarget.dataset.source, error: '', previewLoanText: '' }); },
  onUnit(e) { this.setData({ unit: e.currentTarget.dataset.unit }); },
  onLoanWan(e) { this.setData({ loanWan: e.detail.value }); },
  onLoanYuan(e) { this.setData({ loanYuan: e.detail.value }); },
  onCommercialWan(e) { this.setData({ commercialWan: e.detail.value }); },
  onFundWan(e) { this.setData({ fundWan: e.detail.value }); },
  onCommercialRate(e) { this.setData({ commercialRatePct: e.detail.value }); },
  onFundRate(e) { this.setData({ fundRatePct: e.detail.value }); },
  onTotalWan(e) { this.setData({ totalWan: e.detail.value }); this.previewLoan(); },
  onDownRatio(e) { this.setData({ downRatioPct: e.detail.value }); this.previewLoan(); },
  onRepayType(e) { this.setData({ repayType: e.currentTarget.dataset.type, error: '' }); },
  onSubsidyToggle(e) { this.setData({ subsidyOn: e.detail.value, subsidyResult: null }); },
  onSubsidyArea(e) { this.setData({ subsidyArea: e.detail.value }); },
  onSubsidyTotal(e) { this.setData({ subsidyTotalWan: e.detail.value }); },

  // "从总价推算"的贷款额实时预览：总价 − round(总价×首付比)
  previewLoan() {
    const { totalWan, downRatioPct } = this.data;
    let text = '';
    try {
      const totalFen = fmt.wanToFen(String(totalWan || '').trim());
      const ratio = Number(downRatioPct);
      if (!(ratio > 0 && ratio < 100)) throw 0;
      const loanFen = totalFen - Math.round(totalFen * ratio / 100);
      if (loanFen <= 0) throw 0;
      text = '推算贷款额约 ' + fmt.fenToWan(loanFen);
    } catch (e) { text = ''; }
    this.setData({ previewLoanText: text });
  },

  onYearsInput(e) {
    const n = Math.floor(Number(e.detail.value));
    this.applyYears(Number.isFinite(n) ? Math.max(1, Math.min(30, n)) : 1);
  },
  onYearsSlide(e) { this.applyYears(Number(e.detail.value)); },
  applyYears(years) {
    const months = years * 12;
    const patch = { years, months };
    if (this.data.fundRateAuto) patch.fundRatePct = String(policyLib.fundRatePct(months, this.data.houseCount));
    this.setData(patch);
  },

  onHouseCount(e) {
    const houseCount = Number(e.currentTarget.dataset.value);
    const patch = { houseCount };
    if (this.data.fundRateAuto) patch.fundRatePct = String(policyLib.fundRatePct(this.data.months, houseCount));
    this.setData(patch);
  },

  // 公积金利率取档模式：自动按套数+年限取现行档，或手填
  onFundRateMode(e) {
    const fundRateAuto = e.currentTarget.dataset.mode === 'auto';
    const patch = { fundRateAuto };
    if (fundRateAuto) patch.fundRatePct = String(policyLib.fundRatePct(this.data.months, this.data.houseCount));
    this.setData(patch);
  },

  // —— 计划表 / 说明展开 ——
  toggleSchedule() { this.setData({ showSchedule: !this.data.showSchedule }); },
  toggleNotes() { this.setData({ showNotes: !this.data.showNotes }); },
  onScheduleTab(e) { this.setData({ scheduleTab: e.currentTarget.dataset.tab }); },
  prevMonthPage() {
    if (this.data.schedule.pageIdx > 0) this.setData({ 'schedule.pageIdx': this.data.schedule.pageIdx - 1 });
  },
  nextMonthPage() {
    const s = this.data.schedule;
    if (s.pageIdx < s.monthlyPages.length - 1) this.setData({ 'schedule.pageIdx': s.pageIdx + 1 });
  },

  onShareAppMessage() {
    return { title: '房贷计算器：月供、利息、还款计划一站试算', path: '/pages/mortgage/index' };
  },

  // —— 主计算 ——
  calc() {
    try {
      const d = this.data;
      const months = d.months;
      const rC = parseRatePct(d.commercialRatePct, '商贷利率');
      const rF = d.fundRateAuto ? policyLib.fundRatePct(months, d.houseCount) : parseRatePct(d.fundRatePct, '公积金利率');

      // 贷款本金（分）：组合贷取两栏；单笔模式按"直接输贷款额/总价推算"
      let partC = 0, partF = 0;
      if (d.mode === 'combined') {
        partC = parseAmountFen(d.commercialWan, 'wan');
        partF = parseAmountFen(d.fundWan, 'wan');
      } else if (d.source === 'loan') {
        const loanFen = parseAmountFen(d.unit === 'yuan' ? d.loanYuan : d.loanWan, d.unit);
        if (d.mode === 'commercial') partC = loanFen; else partF = loanFen;
      } else {
        const totalFen = fmt.wanToFen(String(d.totalWan || '').trim());
        const ratio = Number(d.downRatioPct);
        if (!(ratio > 0 && ratio < 100)) throw Error('首付比例须为 0–100 之间的数字');
        const downFen = Math.round(totalFen * ratio / 100);
        const loanFen = totalFen - downFen;
        if (loanFen <= 0) throw Error('按该首付比例推算的贷款额为 0，请检查输入');
        if (d.mode === 'commercial') partC = loanFen; else partF = loanFen;
      }
      if (partC + partF <= 0) throw Error('请输入贷款金额');

      // 摊销：等额本息走 combinedLoan（两笔独立摊销再汇总）；等额本金两笔分别摊销后合并
      const commercialLoan = { principalFen: partC, annualRatePct: rC, months };
      const fundLoan = { principalFen: partF, annualRatePct: rF, months };
      let rows, scheduleC = null, scheduleF = null;
      if (d.repayType === 'payment') {
        const res = mortgage.combinedLoan({ commercial: commercialLoan, fund: fundLoan });
        scheduleC = res.commercial && res.commercial.schedule;
        scheduleF = res.fund && res.fund.schedule;
        rows = mergeRows(scheduleC, scheduleF);
      } else {
        scheduleC = partC > 0 ? mortgage.amortizeEqualPrincipal(commercialLoan).schedule : null;
        scheduleF = partF > 0 ? mortgage.amortizeEqualPrincipal(fundLoan).schedule : null;
        rows = mergeRows(scheduleC, scheduleF);
      }
      if (!rows.length) throw Error('计算失败：还款计划为空');

      const totalInterestFen = rows.reduce((s, x) => s + x.interestFen, 0);
      const totalPaymentFen = rows.reduce((s, x) => s + x.paymentFen, 0);
      const loanFen = partC + partF;
      const result = {
        repayType: d.repayType,
        loanText: fmt.fenToWan(loanFen),
        totalInterestText: fmt.fenToYuan(totalInterestFen),
        totalPaymentText: fmt.fenToYuan(totalPaymentFen),
        parts: [],
      };
      if (d.repayType === 'payment') {
        result.monthlyText = fmt.fenToYuan(rows[0].paymentFen);
      } else {
        result.firstText = fmt.fenToYuan(rows[0].paymentFen);
        result.lastText = fmt.fenToYuan(rows[rows.length - 1].paymentFen);
        result.decreaseText = rows.length > 1 ? fmt.fenToYuan(rows[0].paymentFen - rows[1].paymentFen) : '';
      }
      const pc = partView('商贷部分', scheduleC, d.repayType);
      const pf = partView('公积金部分', scheduleF, d.repayType);
      if (pc) result.parts.push(pc);
      if (pf) result.parts.push(pf);

      // 首套贴息参考测算（仅商贷；三条件由 policy 数据判定）
      let subsidyResult = null;
      if (d.subsidyOn && d.mode === 'commercial') {
        const cond = policyLib.raw.subsidy.conditions;
        const area = Number(String(d.subsidyArea || '').trim());
        const totalWanStr = String(d.subsidyTotalWan || '').trim();
        const totalFen = totalWanStr ? fmt.wanToFen(totalWanStr) : 0;
        const eligible = d.houseCount === 1 && area > 0 && area <= cond.maxArea
          && totalFen > 0 && totalFen <= fmt.wanToFen(String(cond.maxTotalWan));
        const s = mortgage.subsidyApprox({ principalFen: partC, annualRatePct: rC, months, eligible, subsidy: policyLib.raw.subsidy });
        subsidyResult = s.eligible ? {
          eligible: true,
          monthlyText: fmt.fenToYuan(s.monthlyPaymentFen),
          withoutText: fmt.fenToYuan(s.withoutMonthlyPaymentFen),
          savingText: fmt.fenToYuan(s.approxSavingFen),
          caveats: s.caveats,
        } : { eligible: false, caveats: s.caveats };
      }

      // 计划表：按年汇总 + 按月分页（每页 12 期），首末两行置顶
      const yearly = mortgage.yearlySummary(rows).map(y => ({
        label: '第' + y.year + '年',
        paymentText: fmt.fenToYuan(y.paymentFen),
        interestText: fmt.fenToYuan(y.interestFen),
        principalText: fmt.fenToYuan(y.principalFen),
        balanceText: fmt.fenToWan(y.endBalanceFen),
      }));
      const monthlyPages = [];
      for (let i = 0; i < rows.length; i += 12) monthlyPages.push(rowsView(rows.slice(i, i + 12)));
      const schedule = {
        yearly,
        monthlyPages,
        pageIdx: 0,
        totalMonths: rows.length,
        firstRow: rowView(rows[0]),
        lastRow: rowView(rows[rows.length - 1]),
      };

      // 口径说明条目
      const notes = [];
      if (d.mode !== 'fund') notes.push(noteView('商贷利率与首付', 'commercial'));
      if (d.mode !== 'commercial') notes.push(noteView('公积金额度与利率', 'fund'));
      if (subsidyResult) notes.push(noteView('首套贴息（参考测算）', 'subsidy'));

      // 带参给页②：组合贷不给利率（两笔口径不同），由页②让用户手填
      getApp().globalData.lastMortgage = {
        principalFen: loanFen,
        annualRatePct: d.mode === 'combined' ? null : (d.mode === 'commercial' ? rC : rF),
        months,
        repayType: d.repayType,
      };

      this.setData({
        result, schedule, subsidyResult, notes,
        showSchedule: false, showNotes: false,
        error: '',
      });
    } catch (e) {
      const msg = (e && e.message) || '计算失败';
      this.setData({ error: msg, result: null, subsidyResult: null });
      wx.showToast({ title: msg, icon: 'none' });
    }
  },
});
