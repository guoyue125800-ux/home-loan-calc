// 政策查询层：唯一入口。所有"≤140㎡含边界""满2含边界""≤5年档"等口径判定
// 收敛在本文件单函数，页面不得散落 if。全部只读 data/policy.js。
const P = require('../data/policy');
const { wanToFen } = require('./format');

// 契税税率（百分点）：houseCount 1=家庭唯一住房 2=家庭第二套；area≤boundaryArea 含边界
function deedTaxRatePct(houseCount, area) {
  if (houseCount !== 1 && houseCount !== 2) throw Error('参数不合法：套数仅支持 1（唯一）/ 2（二套）');
  if (!Number.isFinite(Number(area)) || Number(area) <= 0) throw Error('参数不合法：面积');
  const rates = houseCount === 1 ? P.deedTax.rates.first : P.deedTax.rates.second;
  return Number(area) <= P.deedTax.boundaryArea ? rates.le : rates.gt;
}

// 增值税征收率（百分点）：不满 exemptYears → fullRate；满（含边界）→ 0
function vatRate(yearsHeld) {
  if (!Number.isFinite(Number(yearsHeld)) || Number(yearsHeld) < 0) throw Error('参数不合法：持有年限');
  return Number(yearsHeld) < P.vat.exemptYears ? P.vat.fullRate : 0;
}

// 公积金利率（百分点）：termMonths≤60（5年含边界）走 le5y 档，否则 gt5y 档
function fundRatePct(termMonths, houseCount) {
  if (houseCount !== 1 && houseCount !== 2) throw Error('参数不合法：套数仅支持 1（首套）/ 2（二套）');
  if (!Number.isInteger(termMonths) || termMonths < 1) throw Error('参数不合法：期数');
  const rates = termMonths <= 60 ? P.fund.rates.le5y : P.fund.rates.gt5y;
  return houseCount === 1 ? rates.first : rates.second;
}

// 公积金基础最高限额（分）：首套120万/二套100万，多子女上浮20%
function fundBaseLimitFen(houseCount, multiChild) {
  if (houseCount !== 1 && houseCount !== 2) throw Error('参数不合法：套数仅支持 1（首套）/ 2（二套）');
  const baseWan = houseCount === 1 ? P.fund.baseLimitWan.first : P.fund.baseLimitWan.second;
  const uplift = multiChild ? 1 + P.fund.multiChildUpliftPct / 100 : 1;
  return wanToFen(String(Math.round(baseWan * uplift * 100) / 100));
}

// 口径说明：返回该组依据元数据，供页面口径说明区渲染
function meta(group) {
  const g = P[group];
  if (!g) throw Error('参数不合法：未知政策组 ' + group);
  return {
    effectiveAt: g.effectiveAt || '',
    verifiedAt: g.verifiedAt,
    source: g.source,
    note: g.note || ''
  };
}

function disclaimer() {
  return P.disclaimer;
}

module.exports = {
  raw: P,
  deedTaxRatePct,
  vatRate,
  fundRatePct,
  fundBaseLimitFen,
  meta,
  disclaimer
};
