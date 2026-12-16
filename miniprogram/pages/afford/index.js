// 页④ 首付与购房能力评估：收入模式（月供预算/月收入估算）+ 首付资金 + 目标房价（可缺省）
// + 贷款方式 → 最大可贷额（反解/公积金额度）+ 公积金额度分解 + 可负担总价 + 月供收入比 + 流水参考。
// 政策口径（首付比例、公积金额度四取低）走 lib/policy 与 lib/afford；
// 月供收入比 50%/60% 为工程默认参考线，UI 明确标注非政策值。
const afford = require('../../lib/afford');
const mortgage = require('../../lib/mortgage');
const policyLib = require('../../lib/policy');
const fmt = require('../../lib/format');

const LEVEL_TEXT = { comfort: '压力较小', tight: '压力适中', risk: '压力偏高' };

function parseRate(text, label) {
  const s = String(text || '').trim();
  if (!s) throw Error('请输入' + label);
  const v = Number(s);
  if (!Number.isFinite(v) || v < 0) throw Error(label + '须为不小于 0 的数字');
  return v;
}

// 目标房价解析（总价万 / 单价元每平米×面积），与页③同口径
function parseTotalPriceFen(d) {
  if (d.priceMode === 'total') {
    const s = String(d.totalPriceWan || '').trim();
    if (!s) throw Error('请输入目标总价');
    return fmt.wanToFen(s);
  }
  if (d.priceMode === 'unit') {
    const unitPrice = String(d.unitPriceYuan || '').trim();
    const area = Number(String(d.area || '').trim());
    if (!unitPrice) throw Error('请输入单价');
    if (!(area > 0)) throw Error('请输入建筑面积');
    return Math.round(fmt.yuanToFen(unitPrice) * Math.round(area * 100) / 100);
  }
  return null;
}

Page({
  data: {
    incomeMode: 'budget',            // budget 按月供预算 | income 按月收入估算
    monthlyBudgetYuan: '', monthlyIncomeYuan: '', otherDebtYuan: '',
    savingsWan: '',
    priceMode: 'none',               // none 只算能力上限 | total | unit
    totalPriceWan: '', unitPriceYuan: '', area: '',
    loanType: 'commercial',          // commercial | fund | combined
    downRatioPct: 15,                // 随贷款方式自动切换（只读展示）
    commercialRatePct: String(policyLib.raw.commercial.lpr.over5y),
    years: 30, months: 360,
    sliderYears: { min: 1, max: 30, step: 1 },
    fund: { houseCount: 1, multiChild: false, balanceWan: '', age: '', retirementAge: '' },
    showFund: false, showNotes: false,
    result: null, notes: [],
    disclaimer: policyLib.disclaimer(),
    error: '',
  },

  // —— 输入事件 ——
  onIncomeMode(e) { this.setData({ incomeMode: e.currentTarget.dataset.mode, error: '' }); },
  onBudget(e) { this.setData({ monthlyBudgetYuan: e.detail.value }); },
  onIncome(e) { this.setData({ monthlyIncomeYuan: e.detail.value }); },
  onOtherDebt(e) { this.setData({ otherDebtYuan: e.detail.value }); },
  onSavings(e) { this.setData({ savingsWan: e.detail.value }); },
  onPriceMode(e) { this.setData({ priceMode: e.currentTarget.dataset.mode, error: '' }); },
  onTotalWan(e) { this.setData({ totalPriceWan: e.detail.value }); },
  onUnitPrice(e) { this.setData({ unitPriceYuan: e.detail.value }); },
  onArea(e) { this.setData({ area: e.detail.value }); },
  onRate(e) { this.setData({ commercialRatePct: e.detail.value }); },
  onFundBalance(e) { this.setData({ 'fund.balanceWan': e.detail.value }); },
  onFundAge(e) { this.setData({ 'fund.age': e.detail.value }); },
  onFundRetire(e) { this.setData({ 'fund.retirementAge': e.detail.value }); },
  onFundHouseCount(e) { this.setData({ 'fund.houseCount': Number(e.currentTarget.dataset.value) }); },
  onFundMulti(e) { this.setData({ 'fund.multiChild': e.detail.value }); },
  toggleFund() { this.setData({ showFund: !this.data.showFund }); },
  toggleNotes() { this.setData({ showNotes: !this.data.showNotes }); },

  // 贷款方式切换：首付口径随动（只读展示，数值来自政策层）
  onLoanType(e) {
    const loanType = e.currentTarget.dataset.type;
    const ratio = afford.minDownPayment({ totalPriceFen: 100000000, loanType }).ratioPct;
    this.setData({ loanType, downRatioPct: ratio, error: '' });
  },

  onYearsSlide(e) { this.applyYears(Number(e.detail.value)); },
  onYearsInput(e) {
    const n = Math.floor(Number(e.detail.value));
    this.applyYears(Number.isFinite(n) ? Math.max(1, Math.min(30, n)) : 1);
  },
  applyYears(years) {
    this.setData({ years, months: years * 12 });
  },

  onShareAppMessage() {
    return { title: '买房前先算清：能贷多少、买得起多贵', path: '/pages/afford/index' };
  },

  // —— 主计算 ——
  calc() {
    try {
      const d = this.data;
      // 月供预算：直接填，或按月收入 50% 参考线折算减已有月负债
      let budgetFen;
      let incomeFen = null;
      if (d.incomeMode === 'budget') {
        budgetFen = fmt.yuanToFen(String(d.monthlyBudgetYuan || '').trim());
      } else {
        incomeFen = fmt.yuanToFen(String(d.monthlyIncomeYuan || '').trim());
        const debtFen = String(d.otherDebtYuan || '').trim() ? fmt.yuanToFen(String(d.otherDebtYuan).trim()) : 0;
        budgetFen = Math.floor(incomeFen * 50 / 100) - debtFen;
        if (budgetFen <= 0) throw Error('按 50% 参考线折算并扣减已有月负债后，月供预算 ≤ 0，请检查输入');
      }

      const savingsFen = String(d.savingsWan || '').trim() ? fmt.wanToFen(String(d.savingsWan).trim()) : 0;
      const rate = parseRate(d.commercialRatePct, '商贷利率');
      const totalPriceFen = parseTotalPriceFen(d);

      // 商贷反解可贷额
      const reverseRes = afford.maxLoanByPayment({ monthlyBudgetFen: budgetFen, annualRatePct: rate, months: d.months });
      let maxLoanFen = reverseRes.maxLoanFen;
      let maxLoanNote = '按月供预算 ' + fmt.fenToYuan(budgetFen) + ' 元、利率 ' + rate + '%、' + d.years + ' 年反解';

      // 公积金额度（fund/combined 参与）
      let fundRes = null;
      if (d.loanType !== 'commercial') {
        const balanceWan = String(d.fund.balanceWan || '').trim();
        if (!balanceWan) throw Error('公积金贷款请填写公积金账户余额');
        fundRes = afford.fundQuota({
          houseCount: d.fund.houseCount,
          multiChild: d.fund.multiChild,
          balanceFen: fmt.wanToFen(balanceWan),
          totalPriceFen,
          termMonths: d.months,
          age: String(d.fund.age || '').trim() || null,
          retirementAge: String(d.fund.retirementAge || '').trim() || null,
        });
        if (d.loanType === 'fund') {
          maxLoanFen = fundRes.quotaFen;
          maxLoanNote = '公积金额度按"四取低"口径测算，月供预算约束另按还贷能力审核';
        } else {
          maxLoanFen = reverseRes.maxLoanFen + fundRes.quotaFen;
          maxLoanNote = '组合贷 = 商贷反解 ' + fmt.fenToWan(reverseRes.maxLoanFen) + ' + 公积金额度 ' + fmt.fenToWan(fundRes.quotaFen);
        }
      }

      const result = {
        maxLoanText: fmt.fenToWan(maxLoanFen),
        maxLoanNote,
        loanType: d.loanType,
        termWarnings: fundRes ? fundRes.termWarnings : [],
      };

      // 公积金额度分解表
      if (fundRes) {
        result.fundItems = fundRes.items.map(x => ({
          label: x.label,
          valueText: x.valueFen == null ? '另行审核' : fmt.fenToWan(x.valueFen),
          formula: x.formula,
          capped: x.label === fundRes.cappedBy,
        }));
        result.fundQuotaText = fmt.fenToWan(fundRes.quotaFen);
        result.fundCappedBy = fundRes.cappedBy;
      }

      // 首付与总价结论
      if (totalPriceFen) {
        const minDown = afford.minDownPayment({ totalPriceFen, loanType: d.loanType });
        result.targetTotalText = fmt.fenToWan(totalPriceFen);
        result.minDownText = fmt.fenToWan(minDown.minDownFen);
        result.minDownRatioText = String(minDown.ratioPct) + '%';
        result.downEnough = savingsFen >= minDown.minDownFen;
        result.downGapText = result.downEnough ? '' : fmt.fenToWan(minDown.minDownFen - savingsFen);
        // 可负担总价上限：min(最大贷款+全部积蓄, 积蓄÷首付比例)，积蓄为 0 时无法满足最低首付
        if (savingsFen > 0) {
          const cap1 = maxLoanFen + savingsFen;
          const cap2 = Math.floor(savingsFen * 100 / minDown.ratioPct);
          const affordableFen = Math.min(cap1, cap2);
          result.affordableText = fmt.fenToWan(affordableFen);
          const gapFen = affordableFen - totalPriceFen;
          result.gapText = gapFen >= 0 ? '目标总价在能力范围内，还余 ' + fmt.fenToWan(gapFen) + ' 余量' : '距目标总价还差 ' + fmt.fenToWan(-gapFen);
          result.gapOk = gapFen >= 0;
        } else {
          result.affordableText = '';
          result.gapText = '首付资金为 0，无法满足最低首付 ' + minDown.ratioPct + '%，请先积蓄首付款';
          result.gapOk = false;
        }
        result.downNote = minDown.note;
      }

      // 月供收入比与等级（按月收入模式才有收入口径）
      if (incomeFen != null) {
        const ratioRes = afford.monthlyRatio({ monthlyPaymentFen: budgetFen, monthlyIncomeFen: incomeFen });
        result.ratioText = fmt.ratio(ratioRes.ratioPct);
        result.levelText = LEVEL_TEXT[ratioRes.level];
        result.ratioNote = '月供收入比 50%/60% 为本工具默认参考线，非政策值，银行审核口径不一。';
      }

      // 流水参考（商贷口径）
      const flowRes = afford.flowRequirement({ firstPaymentFen: budgetFen });
      result.flowText = fmt.fenToYuan(flowRes.flowFen);
      result.flowNote = flowRes.note;

      // 口径说明
      const notes = [];
      if (d.loanType !== 'fund') notes.push({ title: '商贷与首付', text: '依据：' + policyLib.meta('commercial').source + '；核验于 ' + policyLib.raw.verifiedAt + '。商贷最低首付 15%；利率按合同加减点为准。' });
      if (d.loanType !== 'commercial') notes.push({ title: '公积金额度与利率', text: '依据：' + policyLib.meta('fund').source + '（' + policyLib.meta('fund').effectiveAt + ' 起）；核验于 ' + policyLib.raw.verifiedAt + '。' + policyLib.meta('fund').note });
      notes.push({ title: '月供收入比参考线', text: '50%/60% 为本工具默认参考线，非政策值；银行流水与收入审核口径以经办行为准。' });

      this.setData({ result, notes, showNotes: false, error: '' });
    } catch (e) {
      const msg = (e && e.message) || '计算失败';
      this.setData({ error: msg, result: null });
      wx.showToast({ title: msg, icon: 'none' });
    }
  },
});
