/**
 * 探索 API v2 - 拦截前端提交的请求
 * 用 page.route 拦截 broadcast/task/create 请求，打印 body 后放行
 */
const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');

const USER_DATA_DIR = path.join(__dirname, 'user-data');
const LOG_DIR = path.join(__dirname, 'api-logs');

const requests = [];

(async () => {
  const context = await chromium.launchPersistentContext(USER_DATA_DIR, {
    headless: false,
    slowMo: 80,
    viewport: { width: 1440, height: 900 },
    ignoreHTTPSErrors: true,
    userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
  });

  const page = context.pages()[0] || await context.newPage();

  // 拦截所有 broadcast 相关请求
  page.on('request', async (req) => {
    const url = req.url();
    if (url.includes('broadcast') || url.includes('materials')) {
      const entry = { method: req.method(), url, postData: null };
      try { entry.postData = req.postData(); } catch {}
      if (entry.postData) {
        requests.push(entry);
        console.log(`\n[CAPTURE ${req.method()}] ${url}`);
        console.log(`  body: ${entry.postData.slice(0, 2000)}`);
      }
    }
  });

  page.on('response', async (res) => {
    const url = res.url();
    if (url.includes('broadcast/task/create') || url.includes('broadcast/task/copy')) {
      try {
        const body = await res.text();
        console.log(`\n[RESPONSE ${res.status()}] ${url}`);
        console.log(`  body: ${body.slice(0, 1000)}`);
      } catch {}
    }
  });

  // 打开群发任务页
  const MASS_TASK_URL = 'https://dora.zhenguanyu.com/emon/#/Emon/marketingservice/masssendingtask';
  console.log('打开群发任务页面，请手动操作复制→提交流程...');
  console.log('操作完成后按 Ctrl+C 退出\n');
  await page.goto(MASS_TASK_URL, { waitUntil: 'domcontentloaded', timeout: 30000 });

  process.on('SIGINT', () => {
    const logPath = path.join(LOG_DIR, '群发-create.json');
    fs.writeFileSync(logPath, JSON.stringify(requests, null, 2), 'utf-8');
    console.log(`\n已保存 ${requests.length} 条请求到 ${logPath}`);
    context.close().then(() => process.exit(0));
  });

  setInterval(() => {
    if (requests.length > 0) {
      const logPath = path.join(LOG_DIR, '群发-create.json');
      fs.writeFileSync(logPath, JSON.stringify(requests, null, 2), 'utf-8');
    }
  }, 10000);

  await new Promise(() => {});
})();
