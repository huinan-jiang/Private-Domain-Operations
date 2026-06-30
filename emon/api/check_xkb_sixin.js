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

  const listRes = await page.evaluate(async (args) => {
    const res = await fetch(args.url, {
      method: 'POST', headers: {'Content-Type':'application/json'},
      body: JSON.stringify(args.body)
    });
    return res.json();
  }, { url: API_BASE + '/broadcast/task/list', body: { name: '私信', creator: 'jianghuinanbj', bizId: 2, page: 0, pageSize: 50 }});

  const tasks = listRes.list || [];
  const xkbTasks = tasks.filter(t => t.name.includes('私信') && !t.name.includes('连续包月'));
  
  let maxDate = '';
  for (const t of xkbTasks) {
    const m = t.name.match(/^(\d{4})/);
    if (m && m[1] > maxDate) maxDate = m[1];
  }
  const latestGroup = xkbTasks.filter(t => t.name.startsWith(maxDate));
  console.log('最新一组:', latestGroup.map(t => t.name + ' (' + t.taskId + ')'));

  for (const t of latestGroup) {
    const detail = await page.evaluate(async (u) => {
      const r = await fetch(u);
      return r.json();
    }, API_BASE + '/broadcast/task/detail?taskId=' + t.taskId);
    
    const d = detail;
    console.log('\n===', t.name, '===');
    console.log('targetType:', d.targetType);
    console.log('taskPlan:', d.taskPlan);
    console.log('prepareMode:', d.prepareMode);
    console.log('createType:', d.createType);
    console.log('commonGroupId:', d.commonGroupId);
    console.log('sendFilterModule:', JSON.stringify(d.sendFilterModule));
    console.log('msgContent types:', d.msgContent?.map(m => m.contentType));
  }

  await ctx.close();
})();
