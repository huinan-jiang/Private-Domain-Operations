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

  // 1. 列出小课包朋友圈任务
  const listRes = await page.evaluate(async (args) => {
    const r = await fetch(args.url, {
      method:'POST', headers:{'Content-Type':'application/json'},
      body: JSON.stringify({bizId:2, page:0, pageSize:20, name:'朋友圈', creator:'jianghuinanbj'})
    });
    return r.json();
  }, { url: API_BASE + '/sns/task/list' });

  const tasks = listRes.list || [];
  // 找小课包朋友圈（包含已知主题名的）
  const KNOWN = ['蘑菇','火星','月球','钟表','建筑','有毒','伪装','非洲','故宫','敦煌','钱币','四大','极地','长江'];
  const xkb = tasks.filter(t => KNOWN.some(k => t.name.includes(k)));
  console.log('小课包朋友圈任务:');
  for (const t of xkb.slice(0, 5)) {
    console.log(`  ${t.taskId} | ${t.name} | ${t.status}`);
  }

  // 2. 获取第一条的详情
  if (xkb.length > 0) {
    const taskId = xkb[0].taskId;
    console.log('\n=== 详情 ===');
    
    // 尝试 GET detail
    const detail = await page.evaluate(async (u) => {
      const r = await fetch(u);
      const text = await r.text();
      return { status: r.status, text: text.slice(0, 2000) };
    }, API_BASE + '/sns/task/detail?taskId=' + taskId);
    console.log('GET /sns/task/detail:', detail.status);
    console.log(detail.text);
  }

  await ctx.close();
})();
