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

  // 尝试 sns/task/create
  // 先看看有没有check接口
  const apis = [
    'sns/task/create',
    'sns/task/check-before-create',
    'sns/task/sender',
  ];
  
  for (const api of apis) {
    // GET 看看
    const res = await page.evaluate(async (u) => {
      try {
        const r = await fetch(u);
        const text = await r.text();
        return { status: r.status, text: text.slice(0, 200) };
      } catch(e) { return { error: e.message }; }
    }, API_BASE + '/' + api + '?taskId=flowPool_sns_40326467&bizId=2');
    console.log(`GET /${api}: ${res.status} ${res.text?.slice(0, 150)}`);
  }

  // 获取 sender
  const senders = await page.evaluate(async (u) => {
    const r = await fetch(u);
    return r.json();
  }, API_BASE + '/sns/task/sender?taskId=flowPool_sns_40326467&bizId=2');
  console.log('\n=== senders ===');
  console.log('count:', Array.isArray(senders) ? senders.length : 'not array');
  if (Array.isArray(senders) && senders.length > 0) {
    console.log('sample:', JSON.stringify(senders[0]));
  }

  await ctx.close();
})();
