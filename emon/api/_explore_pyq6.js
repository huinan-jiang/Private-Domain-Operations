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
  await page.goto('https://dora.zhenguanyu.com/emon/', {waitUntil:'domcontentloaded',timeout:30000});
  await page.waitForTimeout(3000);

  const detail = await page.evaluate(async (u) => {
    const r = await fetch(u); return r.json();
  }, API_BASE + '/sns/task/detail?taskId=flowPool_sns_40326467&bizId=2');

  const senders = await page.evaluate(async (u) => {
    const r = await fetch(u); return r.json();
  }, API_BASE + '/sns/task/sender?taskId=flowPool_sns_40326467&bizId=2');
  const senderIds = senders.map(s => s.remoteId);

  // 用未来时间
  const startTime = new Date(2026, 3, 10, 19, 0, 0).getTime(); // 2026-04-10 19:00

  // scopeAll 和 sendFilterModule 可能是需要的
  const body = {
    name: 'TEST_DELETE_ME_0410',
    snsContent: detail.snsContent,
    addComments: detail.addComments,
    sendFilterModule: {
      customerFilterModule: detail.customerFilterModule,
      groupFilterCondition: null,
    },
    triggerType: 2,
    taskPlan: detail.taskPlan,
    startTime,
    contentStyle: detail.contentStyle,
    commonGroupId: detail.commonGroup?.id || 81,
    scopeAll: false,
    users: { remoteIds: senderIds, bizId: 2 },
    bizId: 2,
    bizUniqueId: crypto.randomBytes(16).toString('hex'),
  };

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

  // 如果创建成功了，停掉它
  if (createRes.status === 200) {
    console.log('\n创建成功，停止任务...');
    const stopRes = await page.evaluate(async (args) => {
      const r = await fetch(args.url, { method: 'POST', headers: {'Content-Type':'application/json'}, body: '{}' });
      return { status: r.status, text: await r.text() };
    }, { url: API_BASE + '/sns/task/stop?taskId=' + createRes.text + '&bizId=2' });
    console.log('stop:', stopRes.status, stopRes.text);
  }

  await ctx.close();
})();
