/**
 * 抓包脚本 - 素材库编辑
 * 打开素材库页面，记录所有 API 请求
 * 你手动操作一次编辑卡片流程（编辑→删图→上传→保存），脚本会记录所有请求
 *
 * 使用：node 抓包-素材库.js
 * 操作完后按 Ctrl+C 退出，请求日志保存在 api-logs/素材库.json
 */

const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');

const USER_DATA_DIR = path.join(__dirname, 'user-data');
const LOG_DIR = path.join(__dirname, 'api-logs');
if (!fs.existsSync(LOG_DIR)) fs.mkdirSync(LOG_DIR);

const requests = [];

(async () => {
  const context = await chromium.launchPersistentContext(USER_DATA_DIR, {
    headless: false,
    slowMo: 0,
    viewport: { width: 1440, height: 900 },
    ignoreHTTPSErrors: true,
    userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
  });

  const page = context.pages()[0] || await context.newPage();

  // 拦截所有请求
  page.on('request', async (req) => {
    const url = req.url();
    // 只记录 API 请求，过滤掉静态资源
    if (url.includes('/api/') || url.includes('/emon/') || url.includes('dora.zhenguanyu.com')) {
      if (url.endsWith('.js') || url.endsWith('.css') || url.endsWith('.png') || url.endsWith('.jpg') ||
          url.endsWith('.svg') || url.endsWith('.woff') || url.endsWith('.woff2') || url.includes('hot-update')) {
        return;
      }
      const entry = {
        timestamp: new Date().toISOString(),
        method: req.method(),
        url: url,
        headers: req.headers(),
        postData: null,
      };
      try {
        entry.postData = req.postData();
      } catch {}
      requests.push(entry);
      console.log(`[${req.method()}] ${url.slice(0, 120)}`);
    }
  });

  page.on('response', async (res) => {
    const url = res.url();
    if (url.endsWith('.js') || url.endsWith('.css') || url.endsWith('.png') || url.endsWith('.jpg') ||
        url.endsWith('.svg') || url.endsWith('.woff') || url.endsWith('.woff2') || url.includes('hot-update')) {
      return;
    }
    if (url.includes('/api/') || url.includes('/emon/') || url.includes('dora.zhenguanyu.com')) {
      const matchReq = requests.find(r => r.url === url && !r.response);
      if (matchReq) {
        try {
          const body = await res.text();
          matchReq.response = {
            status: res.status(),
            body: body.length > 5000 ? body.slice(0, 5000) + '...(truncated)' : body,
          };
        } catch {}
      }
    }
  });

  // 打开素材库
  const MATERIAL_URL = 'https://dora.zhenguanyu.com/emon/#/Emon/marketingservice/materiallib';
  console.log('\n打开素材库页面，请手动操作编辑卡片流程...');
  console.log('操作完成后按 Ctrl+C 退出\n');
  await page.goto(MATERIAL_URL, { waitUntil: 'domcontentloaded', timeout: 30000 });

  // 保持运行，等待手动操作
  process.on('SIGINT', () => {
    const logPath = path.join(LOG_DIR, '素材库.json');
    fs.writeFileSync(logPath, JSON.stringify(requests, null, 2), 'utf-8');
    console.log(`\n已保存 ${requests.length} 条请求到 ${logPath}`);
    context.close().then(() => process.exit(0));
  });

  // 每30秒自动保存一次
  setInterval(() => {
    const logPath = path.join(LOG_DIR, '素材库.json');
    fs.writeFileSync(logPath, JSON.stringify(requests, null, 2), 'utf-8');
    console.log(`[自动保存] ${requests.length} 条请求`);
  }, 30000);

  // 防止脚本退出
  await new Promise(() => {});
})();
