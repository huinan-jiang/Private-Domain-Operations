const { chromium } = require('playwright');
const path = require('path');
(async () => {
  const ctx = await chromium.launchPersistentContext(path.join(__dirname, '..', 'user-data'), {
    headless: false, viewport: {width:1440,height:900}, ignoreHTTPSErrors: true,
    userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36'
  });
  const page = ctx.pages()[0] || await ctx.newPage();
  
  // 拦截API请求
  const captured = [];
  page.on('request', req => {
    const url = req.url();
    if (url.includes('dora-emon') && !url.includes('.js') && !url.includes('.css')) {
      captured.push({ method: req.method(), url, body: req.postData() });
    }
  });

  await page.goto('https://dora.zhenguanyu.com/emon/#/Emon/customeroperate/customermoments/list', {waitUntil:'domcontentloaded',timeout:30000});
  await page.waitForTimeout(5000);
  
  console.log('=== 捕获到的API请求 ===');
  for (const r of captured) {
    console.log(`${r.method} ${r.url}`);
    if (r.body) console.log(`  body: ${r.body.slice(0, 200)}`);
  }
  
  // 尝试直接调用可能的朋友圈列表API
  const apis = [
    '/api/moments/task/list',
    '/api/customer-moments/list',
    '/api/sns/task/list',
  ];
  
  for (const api of apis) {
    const res = await page.evaluate(async (args) => {
      try {
        const r = await fetch(args.base + args.api, {
          method: 'POST', headers: {'Content-Type':'application/json'},
          body: JSON.stringify({bizId:2, page:0, pageSize:5, creator:'jianghuinanbj'})
        });
        const text = await r.text();
        return { status: r.status, text: text.slice(0, 300) };
      } catch(e) { return { error: e.message }; }
    }, { base: 'https://dora.zhenguanyu.com/dora-emon-flow-pool-console', api });
    console.log(`\nPOST ${api}: ${res.status || res.error}`);
    if (res.text) console.log(`  ${res.text.slice(0, 200)}`);
  }

  await ctx.close();
})();
