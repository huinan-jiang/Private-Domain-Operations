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

(async () => {
  const ctx = await chromium.launchPersistentContext(USER_DATA_DIR, {headless:false, viewport:{width:1440,height:900}});
  const page = ctx.pages()[0] || await ctx.newPage();
  await page.goto('https://dora.zhenguanyu.com/emon/', {waitUntil:'domcontentloaded', timeout:30000});
  await page.waitForTimeout(3000);

  for (let d = 1; d <= 21; d++) {
    const mmdd = '05' + String(d).padStart(2, '0');

    // 群发 (broadcast) - 只搜 jianghuinanbj 创建的
    const bRes = await apiPost(page, API_BASE + '/broadcast/task/list', {name: mmdd, creator: 'jianghuinanbj', bizId:2, page:0, pageSize:50});
    const bTasks = (bRes.list || []).filter(t => t.name.includes('群发') && !t.name.includes('会员'));
    
    // 朋友圈 (sns) - 只搜 jianghuinanbj 创建的
    const sRes = await apiPost(page, API_BASE + '/sns/task/list', {name: mmdd, creator: 'jianghuinanbj', bizId:2, page:0, pageSize:50});
    const sTasks = (sRes.list || []).filter(t => t.name.includes('百科朋友圈') && !t.name.includes('会员'));

    const hasDup = bTasks.length > 1 || sTasks.length > 1;
    if (hasDup) {
      console.log(mmdd + ':');
    }
    if (bTasks.length > 1) {
      console.log('  群发 x' + bTasks.length + ':');
      for (const t of bTasks) {
        const statusMap = {4:'等待中', 5:'执行中', 6:'已完成', 7:'已停止'};
        console.log('    ' + t.name + ' | ' + (statusMap[t.status]||'status='+t.status) + ' | ' + t.taskId + ' | ' + new Date(t.createTime).toLocaleString('zh-CN'));
      }
    }
    if (sTasks.length > 1) {
      console.log('  朋友圈 x' + sTasks.length + ':');
      for (const t of sTasks) {
        console.log('    ' + t.name + ' | ' + t.taskId + ' | ' + new Date(t.createTime).toLocaleString('zh-CN'));
      }
    }
  }

  console.log('\n检查完毕');
  await ctx.close();
})();
