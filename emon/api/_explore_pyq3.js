const { chromium } = require('playwright');
const path = require('path');
const API_BASE = 'https://dora.zhenguanyu.com/dora-emon-flow-pool-console/api';
(async () => {
  const ctx = await chromium.launchPersistentContext(path.join(__dirname, '..', 'user-data'), {
    headless: false, viewport: {width:1440,height:900}, ignoreHTTPSErrors: true,
    userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36'
  });
  const page = ctx.pages()[0] || await ctx.newPage();
  await page.goto('https://dora.zhenguanyu.com/emon/', {waitUntil:'domcontentloaded',timeout:30000});
  await page.waitForTimeout(3000);

  const taskId = 'flowPool_sns_40326467'; // 0331伪装大师百科朋友圈
  
  const detail = await page.evaluate(async (u) => {
    const r = await fetch(u);
    return r.json();
  }, API_BASE + '/sns/task/detail?taskId=' + taskId + '&bizId=2');
  
  console.log(JSON.stringify(detail, null, 2));

  await ctx.close();
})();
