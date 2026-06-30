const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');
const API_BASE = 'https://dora.zhenguanyu.com/dora-emon-flow-pool-console/api';
(async () => {
  const ctx = await chromium.launchPersistentContext(path.join(__dirname, '..', 'user-data'), {
    headless: false, viewport: {width:1440,height:900}, ignoreHTTPSErrors: true,
    userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36'
  });
  const page = ctx.pages()[0] || await ctx.newPage();
  
  const captured = [];
  page.on('request', req => {
    if (req.method() === 'POST' && req.url().includes('sns/task')) {
      captured.push({ url: req.url(), body: req.postData() });
    }
  });

  await page.goto('https://dora.zhenguanyu.com/emon/#/Emon/customeroperate/customermoments/list', {waitUntil:'domcontentloaded',timeout:30000});
  await page.waitForTimeout(5000);
  
  console.log('请在浏览器中手动复制一个朋友圈任务并提交...');
  console.log('监听中... (最多等120秒)');
  
  for (let i = 0; i < 120; i++) {
    await page.waitForTimeout(1000);
    const createReqs = captured.filter(c => c.url.includes('create'));
    if (createReqs.length > 0) {
      console.log('\n=== 捕获到 create 请求！===');
      for (const r of createReqs) {
        console.log('URL:', r.url);
        // 保存完整的 body
        fs.writeFileSync(path.join(__dirname, '..', 'api-logs', 'sns-create.json'), r.body, 'utf-8');
        console.log('Body saved to api-logs/sns-create.json');
        console.log('Body preview:', r.body?.slice(0, 500));
      }
      break;
    }
    if (i > 0 && i % 15 === 0) console.log(`  [${i}s] 等待中...`);
  }
  
  // 也打印所有 sns 请求
  console.log('\n=== 所有 sns POST ===');
  for (const c of captured) {
    console.log(c.url.split('/api/')[1]);
    if (c.body) console.log('  ' + c.body.slice(0, 200));
  }

  await ctx.close();
})();
