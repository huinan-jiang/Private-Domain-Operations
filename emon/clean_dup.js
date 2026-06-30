const { chromium } = require('playwright');
const path = require('path');
const USER_DATA_DIR = path.join(__dirname, 'user-data');
const API_BASE = 'https://dora.zhenguanyu.com/dora-emon-flow-pool-console/api';

async function apiPost(page, url, body) {
  return page.evaluate(async (args) => {
    const r = await fetch(args.url, {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(args.body)});
    return r.json();
  }, {url, body});
}

async function stopBroadcast(page, taskId) {
  return page.evaluate(async (url) => {
    const r = await fetch(url, {method:'POST', headers:{'Content-Type':'application/json'}, body:'{}'});
    return {status: r.status};
  }, `${API_BASE}/broadcast/task/stop?taskId=${taskId}&bizId=2`);
}

async function stopSns(page, taskId) {
  return page.evaluate(async (url) => {
    const r = await fetch(url, {method:'POST', headers:{'Content-Type':'application/json'}, body:'{}'});
    return {status: r.status};
  }, `${API_BASE}/sns/task/stop?taskId=${taskId}&bizId=2`);
}

(async () => {
  const ctx = await chromium.launchPersistentContext(USER_DATA_DIR, {headless:false, viewport:{width:1440,height:900}});
  const page = ctx.pages()[0] || await ctx.newPage();
  await page.goto('https://dora.zhenguanyu.com/emon/', {waitUntil:'domcontentloaded', timeout:30000});
  await page.waitForTimeout(3000);

  let stopped = 0, failed = 0;

  for (let d = 1; d <= 21; d++) {
    const mmdd = '05' + String(d).padStart(2, '0');

    // 群发
    const bRes = await apiPost(page, API_BASE + '/broadcast/task/list', {name: mmdd, creator: 'jianghuinanbj', bizId:2, page:0, pageSize:50});
    const bTasks = (bRes.list || []).filter(t => t.name.includes('群发') && !t.name.includes('会员') && t.status === 4);
    if (bTasks.length > 1) {
      bTasks.sort((a, b) => b.createTime - a.createTime);
      // 保留最新，停旧的
      for (let i = 1; i < bTasks.length; i++) {
        const t = bTasks[i];
        const res = await stopBroadcast(page, t.taskId);
        const ok = res.status === 200;
        console.log(`${ok?'✓':'✗'} 停群发: ${t.name} (${t.taskId}) ${new Date(t.createTime).toLocaleDateString('zh-CN')}`);
        ok ? stopped++ : failed++;
        await page.waitForTimeout(300);
      }
    }

    // 朋友圈
    const sRes = await apiPost(page, API_BASE + '/sns/task/list', {name: mmdd, creator: 'jianghuinanbj', bizId:2, page:0, pageSize:50});
    const sTasks = (sRes.list || []).filter(t => t.name.includes('百科朋友圈') && !t.name.includes('会员'));
    if (sTasks.length > 1) {
      sTasks.sort((a, b) => b.createTime - a.createTime);
      for (let i = 1; i < sTasks.length; i++) {
        const t = sTasks[i];
        const res = await stopSns(page, t.taskId);
        const ok = res.status === 200;
        console.log(`${ok?'✓':'✗'} 停朋友圈: ${t.name} (${t.taskId}) ${new Date(t.createTime).toLocaleDateString('zh-CN')}`);
        ok ? stopped++ : failed++;
        await page.waitForTimeout(300);
      }
    }
  }

  console.log(`\n完成: 停止${stopped}个, 失败${failed}个`);
  await ctx.close();
})();
