// 临时脚本：查询企微标签，找"已购{主题}用户"
const { chromium } = require('playwright');
const path = require('path');

const USER_DATA_DIR = path.join(__dirname, '..', 'user-data');
const API_BASE = 'https://dora.zhenguanyu.com/dora-emon-flow-pool-console/api';

(async () => {
  const context = await chromium.launchPersistentContext(USER_DATA_DIR, {
    headless: false, viewport: { width: 1440, height: 900 }, ignoreHTTPSErrors: true,
    userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
  });
  const page = context.pages()[0] || await context.newPage();
  await page.goto('https://dora.zhenguanyu.com/emon/', { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForTimeout(3000);

  const res = await page.evaluate(async (url) => {
    const r = await fetch(url);
    return r.json();
  }, `${API_BASE}/customer/manage/searchTags?bizId=2&tagType=weComTag`);

  // 找所有含"已购"的标签
  const allTags = [];
  function walk(nodes) {
    for (const node of nodes) {
      if (node.tagName && node.tagName.includes('已购')) {
        allTags.push({ tagName: node.tagName, tagId: node.tagId });
      }
      if (node.children) walk(node.children);
    }
  }
  walk(res || []);

  console.log(`\n找到 ${allTags.length} 个"已购"标签:\n`);
  for (const t of allTags) {
    console.log(`  ${t.tagName} → ${t.tagId}`);
  }

  await context.close();
})();
