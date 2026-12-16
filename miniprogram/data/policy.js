// 政策参数唯一来源：天津口径，全部参数与口径说明集中于此。
// 来源：知识库《06 专业知识\04 业务速查\天津住房贷款与交易税费现行政策.md》（核验 2026-10-18，带官方来源链接）。
// 政策更新流程：只改本文件数值与日期字段 → 跑 npm test（锚点值同步更新）→ 确认 verifiedAt。
// 页面不得硬编码 15%/120万 等数字，一律经 lib/policy.js 查询。

module.exports = {
  verifiedAt: '2026-10-18',
  disclaimer: '测算基于您填写的假设，额度与审批以银行及官方核实为准；政策以官方最新发布为准（本表核验于2026-10-18）。',
  deedTax: {
    effectiveAt: '2024-12-01',
    verifiedAt: '2026-10-18',
    source: '天津税务官方答复；税务总局契税征管解读（计税依据不含增值税）',
    boundaryArea: 140,
    rates: { first: { le: 1, gt: 1.5 }, second: { le: 1, gt: 2 } },
    note: '家庭范围=购房人+配偶+未成年子女；三套及以上、非住宅、企业购房不适用本表。140㎡含边界。'
  },
  vat: {
    effectiveAt: '2026-01-01',
    verifiedAt: '2026-10-18',
    source: '财政部、税务总局公告2025年第17号',
    fullRate: 3,
    exemptYears: 2,
    formula: '增值税=含税价P÷1.03×3%',
    note: '满2年免征（含满2年边界）。附加税费按实际增值税与减免另核，本工具不计。'
  },
  incomeTax: {
    verifiedAt: '2026-10-18',
    source: '国税发〔2006〕108号；津地税所〔2006〕10号第1条；个税法第3、6条',
    assessedRate: 1,
    actualRate: 20,
    exemptYears: 5,
    note: '满五唯一免征（唯一范围为天津全市）；核定与查实以能否提供完整原值凭证区分，以交易当日税务窗口核定为准。',
    refund: { windowUntil: '2027-12-31', note: '换购退税仅口径提示，不计算金额。' }
  },
  commercial: {
    verifiedAt: '2026-10-18',
    source: '天津2024年10月通知及官方问答',
    minDownPaymentPct: 15,
    lpr: {
      date: '2026-09-20',
      over5y: 3.5,
      note: '银行加减点待核验，利率一律手填；此值仅作输入预填。'
    }
  },
  fund: {
    effectiveAt: '2026-02-01',
    verifiedAt: '2026-10-18',
    source: '津公积金委〔2026〕1号第11—17条；津公积金中心发〔2026〕8号；中心2026-07-29官方答复',
    minDownPaymentPct: 20,
    baseLimitWan: { first: 120, second: 100 },
    multiChildUpliftPct: 20,
    balanceMultiplier: 20,
    balanceFloorWan: 40,
    roundDownToYuan: 1000,
    termMaxYears: 30,
    retireAfterYears: 5,
    ageCap: 70,
    rates: { le5y: { first: 2.1, second: 2.525 }, gt5y: { first: 2.6, second: 3.075 } },
    note: '余额倍数=账户余额×20，低于40万仅此单项按40万计；各项取最低后向下取整到千位；限额动态调整，申请日档位以中心官网公告为准。'
  },
  subsidy: {
    start: '2026-10-01',
    verifiedAt: '2026-10-18',
    source: '财金〔2026〕95号；财政部金融司正式通知；建行落实公告',
    conditions: { first: true, maxArea: 120, maxTotalWan: 150 },
    rateOffPct: 1,
    principalCapWan: 100,
    termCapYears: 5,
    note: '按名义利率差近似测算；实际优惠随余额逐月变化，不保证固定金额；组合贷商业部分是否适用待天津经办行核验，公积金部分不享受。'
  }
};
