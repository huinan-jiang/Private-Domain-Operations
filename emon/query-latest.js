/**
 * 查询群发任务列表，找出任务名称中日期最新的记录
 */
const { chromium } = require('playwright');
const path = require('path');

const EMON_BASE = 'https://dora.zhenguanyu.com/emon';
const MASS_TASK_URL = `${EMON_BASE}/#/Emon/marketingservice/masssendingtask`;
const USER_DATA_DIR = path.join(__dirname, 'user-data');

(async () => {
  const context = await chromium.launchPersistentContext(USER_DATA_DIR, {
    headless: false,
    slowMo: 50,
    viewport: { width: 1440, height: 900 },
    ignoreHTTPSErrors: true,
  });

  const page = context.pages()[0] || await context.newPage();

  try {
    await page.goto(EMON_BASE, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForTimeout(2000);
    await page.goto(MASS_TASK_URL, { waitUntil: 'domcontentloaded', timeout: 15000 }).catch(() => {});
    await page.waitForTimeout(3000);
    await page.waitForSelector('input.ant-input', { timeout: 15000 }).catch(() => null);

    // 填写筛选条件
    const fillInput = async (labelText, value) => {
      const idx = await page.evaluate((text) => {
        const labels = document.querySelectorAll('label');
        for (const label of labels) {
          if (label.textContent.trim() === text || label.textContent.trim() === text + '：') {
            let p = label.parentElement;
            for (let d = 0; d < 10 && p; d++) {
              if (p.classList.contains('ant-form-item') || p.classList.contains('ant-form-item-row')) {
                const input = p.querySelector('input.ant-input');
                if (input) return Array.from(document.querySelectorAll('input')).indexOf(input);
              }
              p = p.parentElement;
            }
          }
        }
        return -1;
      }, labelText);
      if (idx >= 0) {
        const input = page.locator('input').nth(idx);
        await input.click();
        await input.fill(value);
      }
    };

    await fillInput('创建人', 'jianghuinanbj');
    await page.waitForTimeout(300);
    await fillInput('任务名称', '会员百科群发');
    await page.waitForTimeout(300);

    // 点击查询
    const queryBtn = page.locator('button.ant-btn-primary').filter({ hasText: '查' }).first();
    await queryBtn.click();
    await page.waitForTimeout(3000);

    // 读取所有行的任务名称
    const names = await page.evaluate(() => {
      // 任务名称在第2列（index 1）
      const rows = document.querySelectorAll('.ant-table-tbody tr');
      const results = [];
      for (const row of rows) {
        const tds = row.querySelectorAll('td');
        if (tds.length >= 2) {
          results.push(tds[1].textContent.trim());
        }
      }
      return results;
    });

    console.log(`\n查到 ${names.length} 条任务：`);

    // 提取日期并排序
    const withDates = [];
    for (const name of names) {
      const match = name.match(/^(\d{4})/);
      if (match) {
        const mmdd = match[1];
        const mm = mmdd.slice(0, 2);
        const dd = mmdd.slice(2, 4);
        withDates.push({ name, mm, dd, mmdd });
        console.log(`  ${name}  -> ${mm}月${dd}日`);
      }
    }

    if (withDates.length > 0) {
      // 按日期排序，找最新的
      withDates.sort((a, b) => b.mmdd.localeCompare(a.mmdd));
      const latest = withDates[0];
      console.log(`\n最新配好的记录: ${latest.name} (${latest.mm}月${latest.dd}日)`);
    } else {
      console.log('\n未找到包含日期的任务名称');
    }

  } catch (err) {
    console.error('出错:', err.message);
  } finally {
    await context.close();
  }
})();
