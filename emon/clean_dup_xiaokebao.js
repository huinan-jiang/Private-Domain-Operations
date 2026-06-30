const { chromium } = require('playwright');
const path = require('path');
const USER_DATA_DIR = path.join(__dirname, 'user-data');
const API_BASE = 'https://dora.zhenguanyu.com/dora-emon-flow-pool-console/api';

async function apiPost(page, url, body) {
  return page.evaluate(async (args) => {
    const r = await fetch(args.url, {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(args.body)});
    const text = await r.text();
    return {status: r.status, data: text ? JSON.parse(text) : null};
  }, {url, body});
}

(async () => {
  const ctx = await chromium.launchPersistentContext(USER_DATA_DIR, {headless:false, viewport:{width:1440,height:900}});
  const page = ctx.pages()[0] || await ctx.newPage();
  await page.goto('https://dora.zhenguanyu.com/emon/', {waitUntil:'domcontentloaded', timeout:30000});
  await page.waitForTimeout(3000);

  let stoppedCount = 0;

  for (let d = 1; d <= 21; d++) {
    const mmdd = '05' + String(d).padStart(2, '0');

    // === 群发 (broadcast) ===
    const bRes = await apiPost(page, API_BASE + '/broadcast/task/list', {name: mmdd, bizId:2, page:0, pageSize:50});
    const bTasks = (bRes.data?.list || []).filter(t => t.name.includes('群发') && !t.name.includes('会员') && t.status === 4);
    
    if (bTasks.length > 1) {
      // 按创建时间排序，保留最新，停旧的
      bTasks.sort((a, b) => b.createTime - a.createTime);
      for (let i = 1; i < bTasks.length; i++) {
        const t = bTasks[i];
        console.log(`停止旧群发: ${t.name} (${t.taskId}) 创建于 ${new Date(t.createTime).toLocaleString('zh-CN')}`);
        const stopRes = await apiPost(page, API_BASE + '/broadcast/task/stop', {taskId: t.taskId});
        console.log('  结果: ' + stopRes.status);
        stoppedCount++;
        await page.waitForTimeout(300);
      }
    }

    // === 朋友圈 (sns) ===
    const sRes = await apiPost(page, API_BASE + '/sns/task/list', {name: mmdd, bizId:2, page:0, pageSize:50});
    const sTasks = (sRes.data?.list || []).filter(t => t.name.includes('百科朋友圈') && !t.name.includes('会员'));
    
    if (sTasks.length > 1) {
      // 按创建时间排序，保留最新(4/21的)，停旧的
      sTasks.sort((a, b) => b.createTime - a.createTime);
      for (let i = 1; i < sTasks.length; i++) {
        const t = sTasks[i];
        console.log(`停止旧朋友圈: ${t.name} (${t.taskId}) 创建于 ${new Date(t.createTime).toLocaleString('zh-CN')}`);
        const stopRes = await apiPost(page, API_BASE + '/sns/task/stop', {bizId:2, taskId: t.taskId});
        console.log('  结果: ' + stopRes.status);
        stoppedCount++;
        await page.waitForTimeout(300);
      }
    }
  }

  console.log('\n共停止 ' + stoppedCount + ' 个重复任务');
  await ctx.close();
})();
