/**
 * 停止指定任务
 * 使用：node 停止任务.js <任务名关键词>
 */
const { chromium } = require('playwright');
const path = require('path');

const USER_DATA_DIR = path.join(__dirname, '..', 'user-data');
const API_BASE = 'https://dora.zhenguanyu.com/dora-emon-flow-pool-console/api';

const keyword = process.argv[2];
if (!keyword) { console.log('用法: node 停止任务.js <任务名关键词>'); process.exit(1); }

(async () => {
  const context = await chromium.launchPersistentContext(USER_DATA_DIR, {
    headless: false, viewport: { width: 1440, height: 900 }, ignoreHTTPSErrors: true,
    userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
  });
  const page = context.pages()[0] || await context.newPage();
  await page.goto('https://dora.zhenguanyu.com/emon/', { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForTimeout(3000);

  const listRes = await page.evaluate(async (args) => {
    const res = await fetch(args.url, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(args.body),
    });
    return res.json();
  }, { url: `${API_BASE}/broadcast/task/list`, body: { name: keyword, creator: 'jianghuinanbj', bizId: 2, page: 0, pageSize: 20 } });

  const tasks = listRes.list || [];
  console.log(`找到 ${tasks.length} 条包含「${keyword}」的任务:`);
  for (const t of tasks.slice(0, 10)) {
    console.log(`  ${t.taskId} | ${t.name} | status=${t.status} | ${t.createTime}`);
  }

  // 找状态为 4(等待中) 的最新一条停掉
  const waiting = tasks.filter(t => t.status === 4);
  if (waiting.length > 0) {
    const target = waiting[0];
    console.log(`\n停止: ${target.name} (${target.taskId})`);
    const stopRes = await page.evaluate(async (args) => {
      const res = await fetch(args.url, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: '{}',
      });
      return { status: res.status, body: await res.text() };
    }, { url: `${API_BASE}/broadcast/task/stop?taskId=${target.taskId}&bizId=2` });
    console.log(`结果: ${stopRes.status} ${stopRes.body}`);
  } else {
    console.log('\n没有等待中的任务');
  }

  await context.close();
})();
