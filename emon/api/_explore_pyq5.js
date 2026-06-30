const { chromium } = require('playwright');
const path = require('path');
const crypto = require('crypto');
const API_BASE = 'https://dora.zhenguanyu.com/dora-emon-flow-pool-console/api';
(async () => {
  const ctx = await chromium.launchPersistentContext(path.join(__dirname, '..', 'user-data'), {
    headless: false, viewport: {width:1440,height:900}, ignoreHTTPSErrors: true,
    userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36'
  });
  const page = ctx.pages()[0] || await ctx.newPage();
  
  // 拦截所有 POST 请求
  const captured = [];
  page.on('request', req => {
    if (req.method() === 'POST' && req.url().includes('dora-emon')) {
      captured.push({ url: req.url(), body: req.postData() });
    }
  });
  page.on('response', async res => {
    if (res.request().method() === 'POST' && res.url().includes('sns/task')) {
      try {
        const text = await res.text();
        console.log(`RESPONSE ${res.url().split('/api/')[1]}: ${res.status()} ${text.slice(0, 300)}`);
      } catch {}
    }
  });

  await page.goto('https://dora.zhenguanyu.com/emon/#/Emon/customeroperate/customermoments/list', {waitUntil:'domcontentloaded',timeout:30000});
  await page.waitForTimeout(5000);
  
  // 手动打印截获的请求
  console.log('\n=== POST 请求 ===');
  for (const c of captured) {
    const api = c.url.split('/api/')[1] || c.url;
    console.log(`POST ${api}`);
    if (c.body) console.log(`  ${c.body.slice(0, 300)}`);
  }

  // 直接构造 create body 试一下（用过去日期，期望被拒绝但能看到错误信息）
  const detail = await page.evaluate(async (u) => {
    const r = await fetch(u);
    return r.json();
  }, API_BASE + '/sns/task/detail?taskId=flowPool_sns_40326467&bizId=2');

  const senders = await page.evaluate(async (u) => {
    const r = await fetch(u);
    return r.json();
  }, API_BASE + '/sns/task/sender?taskId=flowPool_sns_40326467&bizId=2');
  const senderIds = senders.map(s => s.remoteId);

  // 构造请求体
  const body = {
    name: 'TEST_DELETE_ME',
    snsContent: detail.snsContent,
    addComments: detail.addComments,
    customerFilterModule: detail.customerFilterModule,
    triggerType: 2,
    taskPlan: detail.taskPlan,
    startTime: Date.now() - 86400000, // 昨天，应该会被拒绝
    contentStyle: detail.contentStyle,
    commonGroupId: detail.commonGroup?.id || 81,
    users: { remoteIds: senderIds, bizId: 2 },
    bizId: 2,
    bizUniqueId: crypto.randomBytes(16).toString('hex'),
  };

  console.log('\n=== 尝试 create ===');
  console.log('body keys:', Object.keys(body));
  
  const createRes = await page.evaluate(async (args) => {
    const r = await fetch(args.url, {
      method: 'POST', headers: {'Content-Type':'application/json'},
      body: JSON.stringify(args.body),
    });
    const text = await r.text();
    return { status: r.status, text: text.slice(0, 500) };
  }, { url: API_BASE + '/sns/task/create', body });
  
  console.log(`status: ${createRes.status}`);
  console.log(`response: ${createRes.text}`);

  await ctx.close();
})();
