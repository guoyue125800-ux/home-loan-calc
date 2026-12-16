// 页③ 购房税费估算：角色/成交价（总价或单价×面积）/面积/套数/持有年限/满五唯一/个税方式
// → 买方契税卡 + 卖方增值税个税卡 + 汇总表 + 口径说明。
// 口径判定全走 lib/policy 与 lib/tax（契税计税依据随增值税免征联动），页面不硬编码税率。
const tax = require('../../lib/tax');
const policyLib = require('../../lib/policy');
const fmt = require('../../lib/format');

// 成交价解析：总价按万/元；单价按元/㎡×面积（面积保留两位小数）
function parsePriceFen(d) {
  if (d.priceMode === 'total') {
    const s = String(d.totalPriceWan || '').trim();
    if (!s) throw Error('请输入成交总价');
    return d.unit === 'yuan' ? fmt.yuanToFen(s) : fmt.wanToFen(s);
  }
  const unitPrice = String(d.unitPriceWan || '').trim();
  const area = Number(String(d.area || '').trim());
  if (!unitPrice) throw Error('请输入单价');
  if (!(area > 0)) throw Error('请输入建筑面积');
  const fenPerSqm = fmt.yuanToFen(unitPrice);
  const areaHundredths = Math.round(area * 100);
  if (areaHundredths <= 0) throw Error('面积须大于 0');
  return Math.round(fenPerSqm * areaHundredths / 100);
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
    role: 'both',                        // both | buy | sell
    priceMode: 'total',                  // total | unit
    unit: 'wan',                         // 总价输入单位 wan | yuan
    totalPriceWan: '', unitPriceWan: '', area: '',
    houseCount: 1,
    heldYears: 2,
    sliderYears: { min: 0, max: 15, step: 0.5 },
    vatJudgment: '',
    incomeJudgment: '',
    fiveUnique: false,
    incomeTaxMode: 'assessed',           // assessed | actual
    originalValueWan: '', otherCostWan: '',
    result: null,
    showNotes: false, notes: [],
    disclaimer: policyLib.disclaimer(),
    error: '',
  },

  // —— 输入事件 ——
  onRole(e) { this.setData({ role: e.currentTarget.dataset.role, error: '' }); },
  onPriceMode(e) { this.setData({ priceMode: e.currentTarget.dataset.mode, error: '' }); },
  onUnit(e) { this.setData({ unit: e.currentTarget.dataset.unit }); },
  onTotalWan(e) { this.setData({ totalPriceWan: e.detail.value }); },
  onUnitPrice(e) { this.setData({ unitPriceWan: e.detail.value }); },
  onArea(e) { this.setData({ area: e.detail.value }); },
  onOriginalValue(e) { this.setData({ originalValueWan: e.detail.value }); },
  onOtherCost(e) { this.setData({ otherCostWan: e.detail.value }); },
  onHouseCount(e) { this.setData({ houseCount: Number(e.currentTarget.dataset.value), error: '' }); },
  onFiveUnique(e) { this.setData({ fiveUnique: e.detail.value }); this.refreshJudgments(); },
  onIncomeTaxMode(e) { this.setData({ incomeTaxMode: e.currentTarget.dataset.mode }); this.refreshJudgments(); },
  onYearsSlide(e) { this.applyYears(Number(e.detail.value)); },
  onYearsInput(e) {
    const n = Number(e.detail.value);
    this.applyYears(Number.isFinite(n) ? Math.max(0, Math.min(15, Math.round(n * 2) / 2)) : 0);
  },
  applyYears(years) {
    this.setData({ heldYears: years });
    this.refreshJudgments();
  },

  // 持有年限实时判定文案
  refreshJudgments() {
    const d = this.data;
    let vatJudgment = '';
    let incomeJudgment = '';
    try {
      vatJudgment = policyLib.vatRate(d.heldYears) === 0
        ? '当前判定：满2年（含），增值税免征。'
        : '当前判定：未满2年，增值税按 3% 征收。';
      if (d.fiveUnique && d.heldYears >= policyLib.raw.incomeTax.exemptYears) {
        incomeJudgment = '当前判定：满五唯一，个税免征。';
      } else {
        incomeJudgment = '当前判定：个税按' + (d.incomeTaxMode === 'actual' ? '差额 20%（查实）' : '成交价 1%（核定）') + '征收。';
      }
    } catch (err) { /* 年限非法时留空 */ }
    this.setData({ vatJudgment, incomeJudgment });
  },

  onShareAppMessage() {
    return { title: '买房税费一算就清：契税、增值税、个税', path: '/pages/tax/index' };
  },

  // —— 主计算 ——
  calc() {
    try {
      const d = this.data;
      const priceFen = parsePriceFen(d);
      const area = Number(String(d.area || '').trim());
      if (!(area > 0)) throw Error('请输入建筑面积（契税按面积档计）');
      const mode = d.incomeTaxMode;
      const res = tax.buySellSummary({
        priceFen,
        area,
        houseCount: d.houseCount,
        yearsHeld: d.heldYears,
        familyOnly: d.fiveUnique,
        mode,
        originalValueFen: mode === 'actual' ? fmt.wanToFen(String(d.originalValueWan || '').trim()) : undefined,
        reasonableCostFen: mode === 'actual' && String(d.otherCostWan || '').trim()
          ? fmt.wanToFen(String(d.otherCostWan).trim()) : undefined,
      });

      const result = {
        priceText: fmt.fenToWan(priceFen),
        buyer: {
          rateText: fmt.percent(res.deed.ratePct),
          baseText: fmt.fenToYuan(res.deed.baseFen),
          taxText: fmt.fenToYuan(res.deed.taxFen),
          note: res.deed.note,
        },
        seller: {
          vatText: res.vat.exempt ? '免征' : fmt.fenToYuan(res.vat.taxFen),
          vatFormula: res.vat.formula,
          incomeModeText: res.income.exempt ? '满五唯一免征' : (res.income.mode === 'actual' ? '差额 20%（查实）' : '成交价 1%（核定）'),
          incomeText: fmt.fenToYuan(res.income.taxFen),
          incomeNote: res.income.note,
        },
      };

      // 汇总表按角色过滤
      let items = res.items;
      let totalFen = res.totalFen;
      if (d.role === 'buy') { items = res.buyer.items; totalFen = res.buyerTotalFen; }
      if (d.role === 'sell') { items = res.seller.items; totalFen = res.sellerTotalFen; }
      result.items = items.map(x => ({ label: x.label, taxText: fmt.fenToYuan(x.taxFen), note: x.note }));
      result.totalText = fmt.fenToYuan(totalFen);

      // 口径说明：三税种依据 + 换购退税窗口提示（不计退税金额）
      const notes = [
        noteView('契税', 'deedTax'),
        noteView('增值税', 'vat'),
        noteView('个人所得税', 'incomeTax'),
      ];
      const refund = policyLib.raw.incomeTax.refund;
      notes.push({
        title: '换购住房退税',
        text: '在 ' + refund.windowUntil + ' 前换购住房可能符合个税退还条件，仅作口径提示，本工具不计算退税金额，以税务机关核定为准。',
      });

      this.setData({ result, notes, showNotes: false, error: '' });
    } catch (e) {
      const msg = (e && e.message) || '计算失败';
      this.setData({ error: msg, result: null });
      wx.showToast({ title: msg, icon: 'none' });
    }
  },
});
