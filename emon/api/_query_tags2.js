// 临时：查特定tagId对应的标签名
const { chromium } = require('playwright');
const path = require('path');
const USER_DATA_DIR = path.join(__dirname, '..', 'user-data');
const API_BASE = 'https://dora.zhenguanyu.com/dora-emon-flow-pool-console/api';
const TARGET_ID = 'etVvRkDwAARVHf2hUhS1DhZP7alaZWQw';

(async () => {
  const context = await chromium.launchPersistentContext(USER_DATA_DIR, {
    headless: false, viewport: { width: 1440, height: 900 }, ignoreHTTPSErrors: true,
    userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36',
  });
  const page = context.pages()[0] || await context.newPage();
  await page.goto('https://dora.zhenguanyu.com/emon/', { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForTimeout(3000);

  const res = await page.evaluate(async (url) => {
    const r = await fetch(url);
    return r.json();
  }, `${API_BASE}/customer/manage/searchTags?bizId=2&tagType=weComTag`);

  function walk(nodes) {
    for (const node of nodes) {
      if (node.tagId === TARGET_ID) {
        console.log(`找到: ${node.tagName} → ${node.tagId}`);
      }
      if (node.children) walk(node.children);
    }
  }
  walk(res || []);
  await context.close();
})();
