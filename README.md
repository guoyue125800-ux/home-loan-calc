# Home Loan Calc 购房计算器

A small, dependency-free WeChat mini-program for home-buying calculations, built and maintained by Yuechao Guo from real daily workflow needs. It is early-stage and does not yet have broad adoption; it is open-sourced transparently so the calculation core can be reviewed, tested and reused.

独立纯工具小程序：房贷计算 / 提前还款试算 / 购房税费估算 / 首付与购房能力评估。原生小程序、**纯前端零云开发**（无登录、无网络请求、无隐私采集），政策口径为天津现行参数（集中一处、带依据日期）。

## Features 功能

- **房贷计算**：等额本息 / 等额本金摊销、组合贷、按年汇总
- **提前还款试算**：缩期限 / 减月供 / 一次结清
- **购房税费估算**：契税 / 增值税 / 个税与买卖汇总
- **购房能力评估**：首付口径、月供反解、公积金四取低、月供收入比

## Project layout 目录结构

```
miniprogram/
  app.json              四页 tabBar（房贷计算/提前还款/税费估算/购房能力）
  data/policy.js        政策参数唯一来源（每组带 source/effectiveAt/verifiedAt/note）
  lib/                  纯函数计算核心（无 wx 依赖，Node 直接测）
    format.js           元/万 ⇄ 整数分 定点解析与格式化
    policy.js           口径判定单点（140㎡边界、满2、公积金档位/限额）
    mortgage.js         等额本息/本金摊销、组合贷、按年汇总、贴息近似
    prepay.js           提前还款缩期限/减月供/结清
    tax.js              契税/增值税/个税/买卖汇总
    afford.js           首付口径、月供反解、公积金四取低、月供收入比、流水
    ad-config.js        广告配置（开源版默认关闭、无广告位 ID）
  pages/{mortgage,prepay,tax,afford}/index.{js,wxml,wxss,json}
tests/                  node --test，69 例，锚点锁政策口径
preview/                本机网页预览（npm run preview → http://127.0.0.1:8791）
docs/design.md          设计文档（数据结构、公式、测试清单）
```

## Getting started 使用

```bash
npm test          # 跑全部测试（node --test，零依赖）
npm run preview   # 启动本机网页预览，浏览器打开 http://127.0.0.1:8791
```

用微信开发者工具导入本目录即可调试小程序。开源版不含任何 AppID：`project.config.json` 已脱敏移除，请按微信开发者工具提示填入你自己的 AppID（测试号只能模拟器调试，真机预览需正式 AppID）。

## Policy updates 政策更新

1. 只改 `miniprogram/data/policy.js`：数值 + 对应 `effectiveAt/verifiedAt/source/note` 字段。
2. 跑 `npm test`——锚点测试锁定了口径，参数一改测试会红，同步更新测试锚点并人工核对。
3. 页面不得散落政策数字，一律经 `lib/policy.js` 查询。

## Disclaimer 免责

测算结果仅供参考，不构成贷款、税务或购房建议。利率、公积金限额与税费口径以银行合同、公积金中心与税务部门最新公告为准；LPR 预填值仅作输入参考。

## Maintainer 维护者

Yuechao Guo（primary maintainer）— 代码、文档、测试与发布由维护者本人负责。欢迎通过 Issue 报告计算口径问题，请附输入参数与期望结果。

## License

MIT — see [LICENSE](LICENSE).
