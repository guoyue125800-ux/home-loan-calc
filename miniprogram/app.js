// 购房计算器：纯前端工具，无登录、无网络请求、无云开发。
// globalData 仅用于页①→页②内存带参（杀进程即失，UI 不承诺保存）。
const AD_CONFIG = require('./lib/ad-config');

App({
  globalData: {
    lastMortgage: null
  },
  onLaunch() {
    this.showInterstitialAd();
  },
  // 插屏广告（开源版默认关闭，见 lib/ad-config.js）：启用后启动时展示一次，失败静默。
  showInterstitialAd() {
    if (!AD_CONFIG.enabled || !AD_CONFIG.interstitialUnitId) return;
    if (!wx.createInterstitialAd) return;
    const ad = wx.createInterstitialAd({ adUnitId: AD_CONFIG.interstitialUnitId });
    ad.onError(() => {});
    ad.onLoad(() => {
      ad.show().catch(() => {});
    });
  }
});
