# 「购房计算器」实施设计文档

> 占位名「购房计算器」，用户注册小程序账号后自行改名。开源仓库 home-loan-calc。
> 定位：个人主体、纯前端、零云开发、无登录、无网络请求、无经纪人名片/客服按钮。口径固定为天津，政策参数唯一来源为知识库《天津住房贷款与交易税费现行政策》（核验于 2026-10-18）。
> UI 皮肤沿用选房笔记工程：导航栏 `#f5f3ec` 底 + 黑字，页面米白底、墨绿主色。

## 一、目录结构与全局约定

```
home-loan-calc/
├─ project.config.json          # 开源版已脱敏移除，使用者填自己的 AppID
├─ project.private.config.json  # .gitignore 排除
├─ package.json / .gitignore / README.md / docs\design.md
├─ miniprogram\
│  ├─ app.js / app.json / app.wxss / sitemap.json
│  ├─ data\policy.js            # 政策参数唯一来源（纯数据）
│  ├─ lib\format.js / policy.js / mortgage.js / prepay.js / tax.js / afford.js
│  └─ pages\{mortgage,prepay,tax,afford}\index.*
├─ tests\ *.test.cjs            # node --test，每 lib 一份
└─ preview\server.cjs + index.html
```

无 `cloudfunctions\`、无 `cloudbaserc.json`、无任何网络请求代码。lib 与 data 均 CommonJS，页面用微信原生 require 引入；测试与预览用 Node 直接 require 同一份代码（lib 不碰 wx，无需适配层）。

### 全局单位与精度约定（写入每个 lib 文件头部注释）

| 量 | 约定 |
| --- | --- |
| 金额 | **一律整数「分」**（`*Fen` 后缀，正整数）。UI 层的元/万元输入由 format.js 换算 |
| 利率 | **百分点数**（如 `3.5` 表示 3.5%），参数名 `annualRatePct`；月利率 = pct/1200，仅在单期取整处出现 |
| 期数 | 整数「月」（`months`）；年限 UI 输入 ×12 |
| 面积 | 平方米 number，允许一位小数（140.5） |
| 非法输入 | 一律 `throw Error('参数不合法：...')`，页面层 catch 后 toast |

浮点精度策略：金额全部整数分；月利率 `pct/1200` 是全链路唯一浮点参与点，只出现在"单期利息 = Math.round(余额分 × 月利率)"处；理论公式（月供、反解）允许中间浮点，但**汇总值一律由逐期整数分累加得出**，保证计划表逐期行与结果卡汇总自洽。


## 二、data/policy.js 数据结构（纯数据，每组带依据与日期）

```js
module.exports = {
  verifiedAt: '2026-10-18',                     // 全局核验日期
  disclaimer: '测算基于您填写的假设，额度与审批以银行及官方核实为准；政策以官方最新发布为准（本表核验于2026-10-18）',
  deedTax:   { effectiveAt:'2024-12-01', verifiedAt:'2026-03-30',
               source:'天津税务官方答复；税务总局契税征管解读（计税依据不含增值税）',
               boundaryArea:140,                // ≤140 含边界
               rates:{ first:{le:1,   gt:1.5}, second:{le:1, gt:2} },
               note:'家庭范围=购房人+配偶+未成年子女；三套及以上、非住宅、企业购房不适用本表' },
  vat:       { effectiveAt:'2026-01-01', verifiedAt:'2026-10-18',
               source:'财政部、税务总局公告2025年第17号',
               fullRate:3, exemptYears:2,       // 满2含边界即免
               formula:'增值税=含税价P÷1.03×3%',
               note:'附加税费按实际增值税与减免另核，本工具不计' },
  incomeTax: { verifiedAt:'2026-10-18',
               source:'国税发〔2006〕108号；津地税所〔2006〕10号第1条；个税法第3、6条',
               assessedRate:1, actualRate:20, exemptYears:5,
               note:'满五唯一免（唯一范围为天津全市）；两种方式以能否提供完整原值凭证区分，以交易当日税务窗口核定为准',
               refund:{ windowUntil:'2027-12-31', note:'换购退税仅口径提示，不计算金额' } },
  commercial:{ verifiedAt:'2026-10-18',
               source:'天津2024年10月通知及官方问答',
               minDownPaymentPct:15,
               lpr:{ date:'2026-09-20', over5y:3.5,
                     note:'银行加减点待核验，利率一律手填；此值仅作输入预填' } },
  fund:      { effectiveAt:'2026-02-01', verifiedAt:'2026-10-18',
               source:'津公积金委〔2026〕1号第11—17条；津公积金中心发〔2026〕8号；中心2026-07-29官方答复',
               minDownPaymentPct:20,            // 组合贷同此口径
               baseLimitWan:{ first:120, second:100 },
               multiChildUpliftPct:20,          // 至少两孩且至少一个未成年
               balanceMultiplier:20, balanceFloorWan:40,   // 余额<40万时仅此单项按40万
               roundDownToYuan:1000,            // 取最低后向下取整到千位
               termMaxYears:30, retireAfterYears:5, ageCap:70,
               rates:{ le5y:{first:2.1, second:2.525}, gt5y:{first:2.6, second:3.075} },
               note:'还贷能力与收入负债另行审核，未纳入本测算；申请日档位以中心官网公告为准（限额动态调整）' },
  subsidy:   { start:'2026-10-01', verifiedAt:'2026-10-18',
               source:'财金〔2026〕95号；财政部金融司正式通知；建行落实公告',
               conditions:{ first:true, maxArea:120, maxTotalWan:150 },  // 三项同时满足
               rateOffPct:1, principalCapWan:100, termCapYears:5,
               note:'按名义利率差近似测算；实际优惠随余额逐月变化，不保证固定金额；组合贷商业部分是否适用待天津经办行核验，公积金部分不享受' },
};
```


## 三、lib 函数签名

### format.js

```js
yuanToFen(v: number|string) -> int            // 四舍五入到分；字符串先 trim 再定点解析，规避 0.1 类浮点误差
wanToFen(v: number|string) -> int             // 万元→分：yuanToFen(v*10000) 同路径
fenToYuan(fen: int) -> string                 // '1,234,567.89' 千分位两位小数
fenToWan(fen: int, digits=2) -> string        // '123.46万'；0 显示 '0万'
percent(pct: number, digits=2) -> string      // '3.5%'
ratio(pct: number) -> string                  // '45.3%'
validateFen(fen) -> void                      // 非正整数 throw
```

### policy.js（查询层，全部只读 data/policy.js）

```js
deedTaxRatePct(houseCount: 1|2, area: number) -> number      // area<=140 含边界走 le；houseCount 其他值 throw
vatRate(yearsHeld: number) -> number                          // <2 → 3；>=2 → 0
fundRatePct(termMonths: int, houseCount: 1|2) -> number       // months<=60 → le5y 档，否则 gt5y 档
fundBaseLimitFen(houseCount, multiChild: boolean) -> int      // 120/100万，多子女 ×1.2 → 144/120万
meta(group: string) -> { effectiveAt, verifiedAt, source, note }  // 口径说明区渲染"依据+日期"
disclaimer() -> string
```


### mortgage.js

公式：等额本息 `M = P·r·(1+r)^n / ((1+r)^n−1)`（r=年利率/12，n=期数）；等额本金每月本金 P/n，第 k 期月供 = P/n + (P−(k−1)·P/n)·r。

```js
// 通用：schedule[i] = { no, paymentFen, interestFen, principalFen, balanceFen }
// 单期利息 = Math.round(期初余额分 × pct/1200)；余额逐期整数递减；末期本金=余额（与月供差≤几分）
amortizeEqualPayment({principalFen, annualRatePct, months})
  -> { schedule, totalInterestFen, totalPaymentFen, monthlyPaymentFen }
amortizeEqualPrincipal({principalFen, annualRatePct, months})
  -> { schedule, totalInterestFen, totalPaymentFen, firstPaymentFen, lastPaymentFen }
  // 每期本金 = Math.floor(P/n)分，末期本金 = P − Σ前 n−1 期
combinedLoan({ commercial:{principalFen, annualRatePct, months},
               fund:{principalFen, annualRatePct, months} })
  -> { commercial:<单笔结果>, fund:<单笔结果>,
       total:{ monthlyPaymentFen, firstMonthPaymentFen, totalInterestFen, totalPaymentFen } }
  // 两笔独立摊销再汇总——天然支持两笔利率不同；fund 部分金额可为 0（退化为纯商贷）
yearlySummary(schedule) -> [{ year, paymentFen, interestFen, principalFen, endBalanceFen }]
subsidyApprox({principalFen, annualRatePct, months, subsidy})   // 页①贴息近似：≤100万部分名义利率−1、限前5年
  -> { eligible, noteWithPaymentFen, noteWithoutPaymentFen, approxSavingFen, caveats:[...] }
```

校验：`principalFen` 正整数、`months` ∈ [1, 600]、`annualRatePct` ≥ 0；r=0 时 M=P/n、利息全 0。

### prepay.js

第 m 期还款后提前还本金 X：① 缩期限（月供不变）：重解摊销方程 `n' = ceil( ln(M/(M−P'·r)) / ln(1+r) )`，P'=剩余本金；② 减月供（期限不变）：按 P'、n'=n−m 重算 `M' = P'·r·(1+r)^n'/((1+r)^n'−1)`。

```js
prepayEqualPayment({principalFen, annualRatePct, months, afterMonths, prepayFen})
  -> { settled:boolean,                       // prepayFen ≥ 剩余本金 → 一次结清分支
       remainingPrincipalFen,                 // 还款前剩余本金（页面上"还款后剩余本金"= 此值 − prepayFen）
       originalRemainingInterestFen,
       shorten:{ newMonths, newMonthlyPaymentFen, savedInterestFen } | null,
       reduce:{ newPaymentFen, newMonths, savedInterestFen },
       warning?: string }                    // 缩期限时若 M ≤ P'·r（月供不够付利息）返回警告且 shorten=null
  // 一次调用返回两方案（页面并排对比）；remainingState/settledResult 为内部复用
prepayEqualPrincipal({...同上})
  -> { settled, remainingPrincipalFen, originalRemainingInterestFen,
       shorten:{ newMonths, monthlyPrincipalFen, savedInterestFen },   // 月本金不变，n'=ceil(P'/(P/n))
       reduce:{ newMonthlyPrincipalFen, newFirstPaymentFen, savedInterestFen } }
savedInterestOf(schedule, afterMonths, prepayFen) -> int     // 内部复用：原计划剩余利息 − 新计划剩余利息
```

校验：`afterMonths` ∈ [1, months−1]、`prepayFen` > 0；`prepayFen ≥ 剩余本金` 走结清分支（不算错）。


### tax.js

```js
deedTax({ priceFen, area, houseCount:1|2, vatApplies:boolean })
  -> { ratePct, baseFen, taxFen, note }
  // base = vatApplies ? round(P/1.03) : P（免增值税时不虚减一笔增值税）；taxFen = round(base×rate/100)
vat({ priceFen, yearsHeld }) -> { taxFen, exempt:boolean, formula:string }
  // 不满2年 → round(P/1.03×0.03)；满2年（含2年边界）→ 0
incomeTax({ priceFen, yearsHeld, familyOnly, mode:'assessed'|'actual',
            originalValueFen?, reasonableCostFen? })
  -> { exempt:boolean, taxFen, mode, note }
  // 满五唯一（yearsHeld>=5 且 familyOnly）→ 0；核定 = round(P×1%)；查实 = round((P−原值−费用)×20%)，所得≤0 → 0
buySellSummary({ priceFen, area, houseCount, yearsHeld, familyOnly, mode, originalValueFen?, reasonableCostFen? })
  -> { buyer:{ deedTaxFen, items:[...] }, seller:{ vatFen, incomeTaxFen, items:[...] },
       totalFen, items:[{label, taxFen, note}] }        // 页③主入口，items 驱动汇总表
```

### afford.js

```js
minDownPayment({ totalPriceFen, loanType:'commercial'|'fund'|'combined' })
  -> { ratioPct, minDownFen, note }              // 15% / 20% / 20%（组合贷按公积金办法）
maxLoanByPayment({ monthlyBudgetFen, annualRatePct, months })
  -> { maxLoanFen }                              // 反解 P=M·((1+r)^n−1)/(r(1+r)^n)；r=0 → P=M·n；向下取整到分
fundQuota({ houseCount, multiChild, balanceFen, totalPriceFen, termMonths, age?, retirementAge? })
  -> { items:[{ label, valueFen, formula }],     // ①限额档(含多子女) ②余额×20(<40万仅此单项按40万) ③房价比例=总价×(1−20%)；还贷能力不模拟，仅列说明行
       quotaFen,                                 // min(各项) 向下取整到千位（Math.floor(fen/1e5)*1e5）
       cappedBy, termWarnings:[...] }            // 期限超 min(30年, 退休+5, 70周岁) 时给 warning，不硬截断
monthlyRatio({ monthlyPaymentFen, monthlyIncomeFen })
  -> { ratioPct, level:'comfort'|'tight'|'risk' }  // 阈值 50%/60% 为工程默认参考线，UI 标注"银行审核口径不一，非政策值"
flowRequirement({ firstPaymentFen })
  -> { flowFen, note }                           // 流水参考 = 首月月供×2 + 500元；来源教材口径，标注"以经办行为准"
```


## 四、页面 UX 流程与 Page data

通用交互约定（四页一致）：金额输入=文本框+万/元切换；大额金额（贷款额、总价）slider（步长 1 万）+输入框双通道同步；范围量（期限、面积、持有年限）用 slider+input。计算按钮固定底部主按钮（墨绿）。还款计划表默认折叠，两个子页签：按年汇总（默认，≤30 行）与按月明细分页（每页 12 期），首末两行置顶；不做虚拟列表。每页底部口径说明折叠区 = `policy.meta(相关组)` 渲染"依据+生效日期+核验日期+note"+ 统一 `disclaimer()`；待核验项灰字标注不阻断计算。每页 `onShareAppMessage` 不带 query，落地空白表单。

### 页① pages/mortgage — 房贷计算

流程：贷款方式（商贷/公积金/组合贷）→ 金额（直接输贷款额 或 折叠的"从总价推算"）→ 利率（商贷手填预填 LPR 3.5 标注"实际以合同加减点为准"；公积金按套数+年限自动取值可覆盖）→ 期限 1–30 年 → 还款方式 → [组合贷拆分两栏] → 可选"测算首套贴息"开关（需补面积/总价输入；不满足三条件显示不符合说明）→ 结果卡 → 计划表折叠 → 口径说明。

```js
{
  mode: 'commercial'|'fund'|'combined',
  source: 'loan'|'total', unit: 'wan'|'yuan',
  loanWan: '', loanYuan: '', totalWan: '', downRatioPct: '',
  commercialWan: '', fundWan: '',
  commercialRatePct: '3.5', fundRatePct: '2.6', fundRateAuto: true,
  houseCount: 1, years: 30, months: 360,
  repayType: 'payment'|'principal',
  sliderYears: { min:1, max:30, step:1 },
  subsidyOn: false, subsidyArea: '', subsidyTotalWan: '', subsidyResult: null,
  result: null,        // { repayType, monthlyPaymentFen, firstPaymentFen, lastPaymentFen,
                       //   monthlyDecreaseFen, totalInterestFen, totalPaymentFen,
                       //   commercialPart, fundPart }
  schedule: { yearly:[], monthlyAll:[], total:0 },
  showSchedule: false, scheduleTab: 'year'|'month', schedulePage: 0,
  showNotes: false,
}
```

计算成功后写 `getApp().globalData.lastMortgage = {principalFen, annualRatePct, months, repayType}`。

### 页② pages/prepay — 提前还款试算

流程：贷款参数区（与页①同构）+ "从房贷计算带入"按钮（读 globalData.lastMortgage，为空 toast 引导）→ 已还期数 slider+input（实时预览剩余本金）→ 提前还款金额 → 计算 → 两方案对比卡（缩期限/减月供两列：新期限/新月供、节省利息、剩余本金）+ 结清检测 → 点选方案查看新还款计划 → 口径说明（含"实际以银行约定为准，部分银行对提前还款时点/次数有约定"）。

```js
{
  principalWan: '', annualRatePct: '', years: 30, months: 360, repayType: 'payment',
  afterMonths: 12, prepayWan: '', unit: 'wan',
  previewRemainingFen: 0,
  result: null,        // { settled, remainingPrincipalFen, originalRemainingInterestFen,
                       //   shorten:{newMonths, savedInterestFen, monthlyPrincipalFen?}|null,
                       //   reduce:{newPaymentFen, savedInterestFen, newMonths, newFirstPaymentFen?}|null,
                       //   warning?: string }
  picked: 'shorten'|'reduce',
  schedule: { yearly:[], monthlyAll:[], total:0 },
  showSchedule: false, scheduleTab: 'year', schedulePage: 0,
  showNotes: false,
}
```


### 页③ pages/tax — 购房税费估算

流程：角色（买卖双方汇总/仅买房/仅卖房）→ 成交价（总价/单价×面积切换）→ 面积 → 家庭套数（唯一住房/第二套，注明"三套及以上、非住宅、企业购房不适用本表"）→ 持有年限 slider 0–15 步长 0.5（实时显示"当前判定：满2免增值税/未满2按3%"）→ 满五唯一开关 → 个税方式（核定 1%/差额 20%，差额追加原值与合理费用输入）→ 结果：买方卡（契税率/计税依据/税额+增值税联动说明）+ 卖方卡（增值税公式/个税方式）+ 汇总表 → 口径说明（含换购退税窗口提示文字，不计算退税金额）。

```js
{
  role: 'both'|'buy'|'sell',
  priceMode: 'total'|'unit', unit: 'wan'|'yuan',
  totalPriceWan: '', unitPriceWan: '', area: '',
  houseCount: 1, heldYears: 2, vatJudgment: '',
  fiveUnique: false, incomeTaxMode: 'assessed'|'actual',
  originalValueWan: '', otherCostWan: '',
  result: null,        // { buyer:{ratePct, baseFen, deedTaxFen, note},
                       //   seller:{vatFen, vatFormula, incomeTaxFen, incomeMode, incomeExempt},
                       //   items:[{label, taxFen, note}], totalFen }
  showNotes: false,
}
```

### 页④ pages/afford — 首付与购房能力评估

流程：收入模式（"按月供预算"/"按月收入估算"——后者按月供收入比 50% 参考线折算预算并标注"工程默认参考线，银行审核口径不一"）→ 月供预算或月收入 + 已有月负债（可选）→ 首付资金 → 目标房价（可不填=只算能力上限）→ 贷款方式（首付口径 15%/20%/20% 自动切换显示）→ 商贷利率+期限 → 公积金额度测算区（折叠：套数、多子女开关、余额、可选年龄+退休年龄做期限校验）→ 结果：①最大可贷额（反解）②公积金额度分解表（逐项+取最低+取整千位+被哪项卡住）③首付与总价结论（可负担总价上限；目标 vs 能力差额）④月供收入比与等级 ⑤流水参考知识卡（首月月供×2+500 元）⑥期限 warnings → 口径说明。

```js
{
  incomeMode: 'budget'|'income',
  monthlyBudgetWan: '', monthlyIncomeWan: '', otherDebtWan: '',
  savingsWan: '', unit: 'wan',
  priceMode: 'none'|'total'|'unit',
  totalPriceWan: '', unitPriceWan: '', area: '',
  loanType: 'commercial'|'fund'|'combined',
  downRatioPct: 15,                    // 随 loanType 自动变 15/20/20
  commercialRatePct: '3.5', years: 30, months: 360,
  fund: { houseCount:1, multiChild:false, balanceWan:'', age:'', retirementAge:'' },
  termWarnings: [],
  result: null,        // { maxLoanFen, budgetUsedFen, downPayment:{ratioPct, minDownFen, note},
                       //   fundQuota:{items, quotaFen, cappedBy}|null,
                       //   affordableTotalFen, targetTotalFen|null, gapFen|null,
                       //   ratioPct|null, level|null, flowHint:{flowFen, note}|null }
  showFund: false, showNotes: false,
}
```


## 五、测试清单（node --test 全绿）

纯 lib 直接 require；另加源码断言锁关键交互。锚点值与 policy 数据强关联，是防"改参数忘改文案"的机制。

**format**：yuanToFen 浮点误差输入（1.005）落点、字符串/trim、非法 throw；wanToFen '120'→1.2 亿分；fenToYuan 千分位；fenToWan 精度与 0；percent/ratio 位数；wanToFen→fenToWan 往返一致。

**policy**：契税 140 边界（140 走 le、140.01 走 gt；houseCount=3 throw）；增值税年限（1.9→3、2→0、0→3）；公积金利率 60/61 期档位四组合；额度档 120/100 万与多子女 144/120 万；meta 六组完备性（effectiveAt 除 incomeTax 外非空、verifiedAt/source 非空、全局 verifiedAt='2026-10-18'）；LPR 预填 3.5 且 note 含"加减点待核验"。

**mortgage**：利率 0（月供=P/n、利息 0、1 期=本金）；非法输入全 throw（principalFen≤0/非整、months∉[1,600]、rate<0）；months=1；100 万/3.5%/360 期等额本息月供锁定 449,045 分级（手算参照 4490.45 元）；结构不变量（Σprincipal=P、Σpayment=P+Σinterest、末期 balance=0、等额本息除末期恒定、等额本金严格递减且每期本金恒定）；逐期利息公式抽查；组合贷两利率汇总=两笔之和、fund=0 退化纯商贷；yearlySummary 各年之和=总还款、末年 endBalance=0；subsidyApprox 不满足条件 eligible=false、满足时 caveats 含组合贷待核验；vm 桩无 wx 冒烟。

**prepay**：非法输入（afterMonths∈[1,months−1] 之外、prepayFen≤0）throw；结清分支（prepayFen≥剩余本金 → settled=true、savedInterest=原剩余利息总额）；缩期限月供不变复算还清、新期数<原剩余期数；缩期限守卫（M≤P'·r → warning 不伪造期数）；减月供期限不变、newPayment<原月供；等额本金两方案（月本金不变 n'=ceil(P'/(P/n))；减月供新月本金、新首期<原首期）；边界 afterMonths=1 与 months−1；savedInterest 随 prepayFen 单调不减；与 mortgage 交叉一致性。

**tax**：契税 140 边界四象限（100 万/1% → 10,000 元）；计税依据联动（vatApplies → round(P/1.03)，否则 P）；增值税不满 2 锁值（200 万 → 58,252.43 元级）、=2 免；个税满五开关 2×2 矩阵；核定=round(P×1%)、查实=round((P−原值−费用)×20%)、所得≤0→0、查实缺原值 throw；汇总 totalFen=items 和、role='buy' 时 seller 空；非整分输入锁定舍入路径。

**afford**：首付口径 15%/20%/20% 锁值；反解（月供 4490.45 元/3.5%/360 → ≈100 万 ±2 分；r=0 → P=M×n；预算 0 throw）；反解回代验证差 ≤1 分；公积金四取低六例（限额 120/100/144 万卡住、余额 30 万按 40 万单项、房价比 80 万卡住、构造 1,234,567 分取整 1,234,000 元、items 含"还贷能力另行审核"说明行不参与取低）；期限校验（age=40/retirement=60/30 年 → warning cap=300 期；age=68 → 24 期；缺省无 warning）；月供收入比临界（恰 50% → tight、49.9% → comfort、60.1% → risk、收入 0 throw）；流水（首月 6000 元 → 12,500 元，note 含"以经办行为准"）；集成（首付+预算→可负担总价约束不被违反）。


## 六、实施顺序与验证

| 阶段 | 内容 | 验证 |
| --- | --- | --- |
| P0 骨架 | git init+首提交、本文档落盘、工程壳（config/app.json 四页+tabBar 纯文字/app.wxss 主题/页面占位） | 开发者工具编译通过、四 tab 可切、无报错、git log 有首提交 |
| P1 核心计算 | format/policy/mortgage lib+测试、页① 完整 | node --test 全绿；月供锚点 4490.45 手工核对；等额本金首月>月供>末月；组合贷合计=两笔之和 |
| P2 提前还款 | prepay lib+测试、页②（带入按钮、两方案对比、结清分支） | 全绿；与页① 交叉核对（第 12 期还 10 万两方案节省利息为正且单调） |
| P3 税费 | tax lib+测试、页③ | 全绿（140 边界、满二/满五矩阵为锚点）；100 万/90㎡/唯一→契税 1 万；200 万不满 2→58,252 元 |
| P4 能力评估 | afford lib+测试、页④ | 全绿（四取低+取整+临界为锚点）；最大贷款回代差 ≤1 分 |
| P5 预览服务 | preview/server.cjs 四端点 + index.html | 浏览器四计算器与小程序逐位一致；非法参数 400 |
| P6 收尾 | README（换 appid 三步/政策更新流程/合规清单）、真机冒烟、tag v1.0.0 | 全绿、git 干净 |

依赖：P1 是地基；P2–P4 独立可调序；P5 依赖 P1–P4；P6 收尾。

## 七、边界与风险

- **tabBar 纯文字可行**：iconPath 非必填；list 4 项符合 2–5 限制；color 灰、selectedColor 墨绿 #14513b；后续补图标加 81×81 png 即可。
- **利率换算单点**：统一月利率 = annualRatePct/100/12，只在 lib 内部换算；公积金"≤5年"档判断放 policy.js 单点，页面不得散落 if。
- **政策更新流程**（README）：只改 data/policy.js 数值与日期 → 跑 npm test（锚点值同步更新）→ 改 verifiedAt。
- **审核合规**：禁"保证批贷/最低利率/最优"类承诺；利率预填旁固定标"预填 LPR，实际以合同加减点为准"；贴息只写"参考测算"；每页底部固定统一免责（含核验日期）。个人主体纯工具：无登录/支付/网络请求/位置/隐私收集 → 免隐私协议弹窗；类目"工具-效率/计算器"方向；不做联系方式、外链、二维码。
- **测试号限制**：touristappid 仅模拟器调试，真机预览需正式 appid（README 写明，防误判 bug）。
- **带参内存态**：页①→页② 依赖 app.globalData（杀进程即失），UI 不承诺保存。
- **大数字展示**：统一 format.js 预格式化后入 data，避免 wxs 重复实现千分位。
- **预览服务安全**：仅监听 127.0.0.1、no-store、nosniff，README 注明仅本机自用。

## 八、明确"不做"清单

1. 不做还款计划导出（图片/Excel/剪贴板）。
2. 不做城市切换与多城市参数——口径就是天津。
3. 不做历史记录、收藏、云端同步、登录/授权（wx.login 也不调）。
4. 不做附加税费（城建税、教育费附加等）——口径区仅提示"另核"。
5. 不做换购退税金额计算——仅口径说明窗口期（至 2027-12-31）。
6. 不做商业用房（30% 首付）与非住宅、企业购房测算——界面注明"不适用本表"。
7. 不做 LPR 重定价/变利率模拟、复利与按半月/双周还款。
8. 不做银行审批模拟（征信、流水审核）——流水 2 倍+500 元仅参考文案。
9. 不做订阅消息、推送、模板消息。
10. 不做房源、地图、经纪人、客服按钮、任何联系方式。
11. 不做公积金提取测算——政策仍为征求意见稿，不移植外地口径。
12. 不做多语言、深色模式。
13. 不做单元测试以外的自动化（无 CI、无构建流水线）。


<!-- TODO: risks -->

<!-- TODO: not-do-list -->
