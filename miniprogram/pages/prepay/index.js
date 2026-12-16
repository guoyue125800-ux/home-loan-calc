// 页② 提前还款试算：贷款参数（可从页①带入）→ 已还期数+提前还款额 →
// 缩短期限/减少月供两方案对比 + 结清分支 + 新还款计划表。
// 计算核心在 lib/prepay（整数分精度）；带参依赖 app.globalData.lastMortgage（内存态，杀进程即失）。
const prepay = require('../../lib/prepay');
const mortgage = require('../../lib/mortgage');
const fmt = require('../../lib/format');

function parseRatePct(text) {
  const s = String(text || '').trim();
  if (!s) throw Error('请输入年利率');
  const v = Number(s);
  if (!Number.isFinite(v) || v < 0) throw Error('年利率须为不小于 0 的数字');
  return v;
}

function parseWanFen(text, label) {
  const s = String(text || '').trim();
  if (!s) throw Error('请输入' + label);
  return fmt.wanToFen(s);
}

// 计划表视图（与页①同构）：按年汇总 + 按月分页
function buildScheduleView(rows) {
  const yearly = mortgage.yearlySummary(rows).map(y => ({
    label: '第' + y.year + '年',
    paymentText: fmt.fenToYuan(y.paymentFen),
    interestText: fmt.fenToYuan(y.interestFen),
    principalText: fmt.fenToYuan(y.principalFen),
    balanceText: fmt.fenToWan(y.endBalanceFen),
  }));
  const monthlyPages = [];
  for (let i = 0; i < rows.length; i += 12) {
    monthlyPages.push(rows.map(x => x).slice(i, i + 12).map(row => ({
      no: row.no,
      paymentText: fmt.fenToYuan(row.paymentFen),
      interestText: fmt.fenToYuan(row.interestFen),
      principalText: fmt.fenToYuan(row.principalFen),
      balanceText: fmt.fenToWan(row.balanceFen),
    })));
  }
  return {
    yearly,
    monthlyPages,
    pageIdx: 0,
    totalMonths: rows.length,
    firstRow: { no: rows[0].no, paymentText: fmt.fenToYuan(rows[0].paymentFen) },
    lastRow: { no: rows[rows.length - 1].no, paymentText: fmt.fenToYuan(rows[rows.length - 1].paymentFen) },
  };
}

Page({
  data: {
    principalWan: '', annualRatePct: '',
    years: 30, months: 360,
    repayType: 'payment',                       // payment | principal
    afterMonths: 12, prepayWan: '',
    sliderYears: { min: 1, max: 30, step: 1 },
    sliderAfter: { min: 1, max: 359, step: 1 },
    previewRemainingText: '',
    result: null,
    schedule: { yearly: [], monthlyPages: [], pageIdx: 0, totalMonths: 0, firstRow: null, lastRow: null },
    showSchedule: false, scheduleTab: 'year',
    showNotes: false,
    notes: [],
    disclaimer: require('../../lib/policy').disclaimer(),
    error: '',
  },

  // —— 输入事件 ——
  onPrincipalWan(e) { this.setData({ principalWan: e.detail.value }); this.previewRemaining(); },
  onRate(e) { this.setData({ annualRatePct: e.detail.value }); this.previewRemaining(); },
  onRepayType(e) { this.setData({ repayType: e.currentTarget.dataset.type }); this.previewRemaining(); },
  onPrepayWan(e) { this.setData({ prepayWan: e.detail.value }); },
  onAfterSlide(e) { this.applyAfterMonths(Number(e.detail.value)); },
  onAfterInput(e) {
    const n = Math.floor(Number(e.detail.value));
    this.applyAfterMonths(Number.isFinite(n) ? Math.max(1, Math.min(this.data.months - 1, n)) : 1);
  },
  applyAfterMonths(afterMonths) {
    this.setData({ afterMonths });
    this.previewRemaining();
  },

  onYearsSlide(e) { this.applyYears(Number(e.detail.value)); },
  onYearsInput(e) {
    const n = Math.floor(Number(e.detail.value));
    this.applyYears(Number.isFinite(n) ? Math.max(1, Math.min(30, n)) : 1);
  },
  applyYears(years) {
    const months = years * 12;
    const afterMonths = Math.min(this.data.afterMonths, months - 1);
    this.setData({
      years, months, afterMonths,
      sliderAfter: { min: 1, max: months - 1, step: 1 },
    });
    this.previewRemaining();
  },

  // 已还期数实时预览剩余本金/剩余利息（输入未齐时静默置空）
  previewRemaining() {
    let text = '';
    try {
      const d = this.data;
      const principalFen = fmt.wanToFen(String(d.principalWan || '').trim());
      const rate = Number(String(d.annualRatePct || '').trim());
      if (!(rate >= 0)) throw 0;
      const fn = d.repayType === 'payment' ? mortgage.amortizeEqualPayment : mortgage.amortizeEqualPrincipal;
      const res = fn({ principalFen, annualRatePct: rate, months: d.months });
      const balanceFen = res.schedule[d.afterMonths - 1].balanceFen;
      let remInterestFen = 0;
      for (let i = d.afterMonths; i < res.schedule.length; i++) remInterestFen += res.schedule[i].interestFen;
      text = '第 ' + d.afterMonths + ' 期还款后：剩余本金约 ' + fmt.fenToWan(balanceFen)
        + '，剩余利息约 ' + fmt.fenToYuan(remInterestFen) + ' 元';
    } catch (err) { text = ''; }
    this.setData({ previewRemainingText: text });
  },

  // 从页①带入贷款参数（内存态）
  bringIn() {
    const last = getApp().globalData.lastMortgage;
    if (!last) {
      wx.showToast({ title: '请先在"房贷计算"页完成一次测算', icon: 'none' });
      return;
    }
    const patch = {
      principalWan: fmt.fenToWan(last.principalFen),
      years: Math.max(1, Math.round(last.months / 12)),
      repayType: last.repayType || 'payment',
    };
    this.applyYears(patch.years);
    if (last.annualRatePct != null) patch.annualRatePct = String(last.annualRatePct);
    this.setData(patch, () => this.previewRemaining());
    if (last.annualRatePct == null) {
      wx.showToast({ title: '组合贷请手填利率后再测算', icon: 'none' });
    }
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
    return { title: '提前还款试算：缩期限还是减月供，一比就知道', path: '/pages/prepay/index' };
  },

  // —— 主计算 ——
  calc() {
    try {
      const d = this.data;
      const principalFen = parseWanFen(d.principalWan, '贷款本金');
      const rate = parseRatePct(d.annualRatePct);
      const prepayFen = parseWanFen(d.prepayWan, '提前还款金额');
      const fn = d.repayType === 'payment' ? prepay.prepayEqualPayment : prepay.prepayEqualPrincipal;
      const res = fn({
        principalFen, annualRatePct: rate, months: d.months,
        afterMonths: d.afterMonths, prepayFen,
      });

      const result = {
        settled: res.settled,
        repayType: d.repayType,
        beforeText: fmt.fenToWan(res.remainingPrincipalFen),
        prepayText: fmt.fenToWan(prepayFen),
        afterText: fmt.fenToWan(Math.max(0, res.remainingPrincipalFen - prepayFen)),
        originalInterestText: fmt.fenToYuan(res.originalRemainingInterestFen),
        warning: res.warning || '',
        plans: [],
        picked: '',
        ratePct: rate,
        postPrincipalFen: Math.max(1, res.remainingPrincipalFen - prepayFen),
      };

      if (res.settled) {
        result.settledNote = res.note || '';
      } else {
        if (res.shorten) result.plans.push(this.planView('shorten', '缩短期限', res.shorten, d, res));
        if (res.reduce) result.plans.push(this.planView('reduce', '减少月供', res.reduce, d, res));
        if (result.plans.length === 2) {
          const better = res.shorten.savedInterestFen >= res.reduce.savedInterestFen ? 'shorten' : 'reduce';
          result.plans.forEach(p => { if (p.key === better) p.better = true; });
        }
        result.picked = res.shorten ? 'shorten' : 'reduce';
      }

      const schedule = { yearly: [], monthlyPages: [], pageIdx: 0, totalMonths: 0, firstRow: null, lastRow: null };
      if (!res.settled) Object.assign(schedule, this.buildPickedSchedule(result, d));

      const notes = [{
        title: '提前还款口径',
        text: '本测算假设第 ' + d.afterMonths + ' 期正常还款后立即结清提前还款本金，此后按剩余本金重排还款计划。'
          + '实际以银行约定为准，部分银行对提前还款时点、次数与起还金额有约定，办理前请先向贷款行确认。',
      }];

      this.setData({
        result, schedule, notes,
        showSchedule: false, showNotes: false,
        error: '',
      });
    } catch (e) {
      const msg = (e && e.message) || '计算失败';
      this.setData({ error: msg, result: null });
      wx.showToast({ title: msg, icon: 'none' });
    }
  },

  // 方案卡视图
  planView(key, title, plan, d, res) {
    const shortenMonths = d.months - d.afterMonths;
    const v = { key, title, better: false, newMonths: plan.newMonths, lines: [] };
    if (d.repayType === 'payment') {
      if (key === 'shorten') {
        v.lines.push('新期限 ' + plan.newMonths + ' 期（缩短 ' + (shortenMonths - plan.newMonths) + ' 个月）');
        v.lines.push('月供约 ' + fmt.fenToYuan(plan.newMonthlyPaymentFen) + ' 元（按原月供口径）');
      } else {
        v.lines.push('新月供约 ' + fmt.fenToYuan(plan.newPaymentFen) + ' 元');
        v.lines.push('剩余期限 ' + plan.newMonths + ' 期（不变）');
      }
    } else {
      if (key === 'shorten') {
        v.lines.push('新期限 ' + plan.newMonths + ' 期（缩短 ' + (shortenMonths - plan.newMonths) + ' 个月）');
        v.lines.push('每期本金 ' + fmt.fenToYuan(plan.monthlyPrincipalFen) + ' 元（不变）');
        v.lines.push('新首期还款约 ' + fmt.fenToYuan(plan.newFirstPaymentFen) + ' 元');
      } else {
        v.lines.push('剩余期限 ' + plan.newMonths + ' 期（不变）');
        v.lines.push('每期本金 ' + fmt.fenToYuan(plan.newMonthlyPrincipalFen) + ' 元');
        v.lines.push('新首期还款约 ' + fmt.fenToYuan(plan.newFirstPaymentFen) + ' 元');
      }
    }
    v.savedText = fmt.fenToYuan(plan.savedInterestFen);
    return v;
  },

  // 点选方案后重排该方案新计划表
  pickPlan(e) {
    const key = e.currentTarget.dataset.key;
    if (this.data.result && this.data.result.picked !== key) {
      const d = this.data;
      const schedule = this.buildPickedSchedule(d.result, d, key);
      this.setData({ 'result.picked': key, schedule, showSchedule: false, 'schedule.pageIdx': 0 });
    }
  },

  buildPickedSchedule(result, d, pickedKey) {
    const key = pickedKey || result.picked;
    const plan = result.plans.find(p => p.key === key);
    if (!plan) return { yearly: [], monthlyPages: [], pageIdx: 0, totalMonths: 0, firstRow: null, lastRow: null };
    const fn = result.repayType === 'payment' ? mortgage.amortizeEqualPayment : mortgage.amortizeEqualPrincipal;
    const newPlan = fn({ principalFen: result.postPrincipalFen, annualRatePct: result.ratePct, months: plan.newMonths });
    return buildScheduleView(newPlan.schedule);
  },
});
