/**
 * 自动抓包脚本 - 素材库编辑
 * 运行素材库更新的自动化操作，同时拦截记录所有 API 请求
 *
 * 使用：node 抓包-自动-素材库.js 三年卡
 *       node 抓包-自动-素材库.js 一年卡
 *
 * 输出：api-logs/素材库-auto.json
 */

const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');

const USER_DATA_DIR = path.join(__dirname, 'user-data');
const MATERIAL_DIR = path.join(__dirname, '素材', '群发');
const LOG_DIR = path.join(__dirname, 'api-logs');
if (!fs.existsSync(LOG_DIR)) fs.mkdirSync(LOG_DIR);

// ========== 解析命令行参数 ==========
const args = process.argv.slice(2);
if (args.length === 0 || !['三年卡', '一年卡'].includes(args[0])) {
  console.log('用法: node 抓包-自动-素材库.js <三年卡|一年卡>');
  process.exit(1);
}

const CARD_TYPE = args[0];
let imagePath = path.join(MATERIAL_DIR, `${CARD_TYPE}.jpg`);
if (!fs.existsSync(imagePath)) imagePath = path.join(MATERIAL_DIR, `${CARD_TYPE}.png`);
if (!fs.existsSync(imagePath)) {
  console.error(`[ERROR] 素材/群发/${CARD_TYPE}.jpg 或 .png 不存在`);
  process.exit(1);
}
console.log(`卡型: ${CARD_TYPE}, 图片: ${path.basename(imagePath)}`);

// ========== 请求记录 ==========
const requests = [];

function setupRequestInterception(page) {
  page.on('request', async (req) => {
    const url = req.url();
    if (!url.includes('/api/') && !url.includes('/emon/') && !url.includes('dora.zhenguanyu.com')) return;
    if (/\.(js|css|png|jpg|svg|woff2?|ico)(\?|$)/.test(url) || url.includes('hot-update')) return;

    const entry = {
      timestamp: new Date().toISOString(),
      method: req.method(),
      url: url,
      headers: req.headers(),
      postData: null,
    };
    try { entry.postData = req.postData(); } catch {}
    requests.push(entry);
    console.log(`  [API ${req.method()}] ${url.slice(0, 120)}`);
  });

  page.on('response', async (res) => {
    const url = res.url();
    if (/\.(js|css|png|jpg|svg|woff2?|ico)(\?|$)/.test(url) || url.includes('hot-update')) return;
    if (!url.includes('/api/') && !url.includes('/emon/') && !url.includes('dora.zhenguanyu.com')) return;

    const matchReq = requests.find(r => r.url === url && !r.response);
    if (matchReq) {
      try {
        const body = await res.text();
        matchReq.response = {
          status: res.status(),
          headers: res.headers(),
          body: body.length > 10000 ? body.slice(0, 10000) + '...(truncated)' : body,
        };
      } catch {}
    }
  });
}

function saveLog() {
  const logPath = path.join(LOG_DIR, '素材库-auto.json');
  fs.writeFileSync(logPath, JSON.stringify(requests, null, 2), 'utf-8');
  console.log(`[保存] ${requests.length} 条请求 → ${logPath}`);
}

// ========== 主流程（复用素材库更新的操作逻辑） ==========
(async () => {
  const context = await chromium.launchPersistentContext(USER_DATA_DIR, {
    headless: false,
    slowMo: 80,
    viewport: { width: 1440, height: 900 },
    ignoreHTTPSErrors: true,
    userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
  });

  const page = context.pages()[0] || await context.newPage();

  // 注入请求拦截
  setupRequestInterception(page);
  console.log('\n[抓包] 请求拦截已启用');

  try {
    // ========== 1. 打开素材库 ==========
    const MATERIAL_URL = 'https://dora.zhenguanyu.com/emon/#/Emon/marketingservice/materiallib';
    console.log('\n[1] 打开素材库...');
    await page.goto(MATERIAL_URL, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForTimeout(2000);

    const currentUrl = await page.url();
    if (currentUrl.includes('login') || !currentUrl.includes('materiallib')) {
      console.log('  请在浏览器中登录...');
      await waitForLogin(page);
      await page.goto(MATERIAL_URL, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await page.waitForTimeout(2000);
    } else {
      console.log('  已有登录态！');
    }

    await page.waitForSelector('input.ant-input', { timeout: 15000 }).catch(() => null);
    await page.waitForTimeout(1000);

    // ========== 2. 搜索分组 ==========
    console.log('\n[2] 搜索素材分组...');

    let groupSelectClicked = false;
    const groupSelectResult = await page.evaluate(() => {
      const allEls = document.querySelectorAll('*');
      for (const el of allEls) {
        const text = el.textContent?.trim();
        if (text === '素材分组：' || text === '素材分组') {
          let parent = el.parentElement;
          for (let d = 0; d < 5 && parent; d++) {
            const sel = parent.querySelector('.ant-select');
            if (sel) {
              sel.querySelector('.ant-select-selector')?.click() || sel.click();
              return 'found';
            }
            const next = parent.nextElementSibling;
            if (next) {
              const sel2 = next.querySelector('.ant-select') || (next.classList.contains('ant-select') ? next : null);
              if (sel2) {
                sel2.querySelector('.ant-select-selector')?.click() || sel2.click();
                return 'found';
              }
            }
            parent = parent.parentElement;
          }
        }
      }
      return null;
    });
    if (groupSelectResult) groupSelectClicked = true;
    if (!groupSelectClicked) {
      const selWithPlaceholder = page.locator('.ant-select').filter({ hasText: '请选择素材分组' }).first();
      if (await selWithPlaceholder.count() > 0) {
        await selWithPlaceholder.click();
        groupSelectClicked = true;
      }
    }
    if (!groupSelectClicked) {
      const allSelects = page.locator('.ant-select');
      if (await allSelects.count() > 0) await allSelects.last().click();
    }
    await page.waitForTimeout(800);

    const groupOption = page.locator('.ant-select-item-option').filter({ hasText: '百科-测试+大促' });
    if (await groupOption.count() > 0) {
      await groupOption.first().click();
      console.log('  已选「百科-测试+大促」');
    } else {
      await page.keyboard.type('百科', { delay: 100 });
      await page.waitForTimeout(500);
      const filtered = page.locator('.ant-select-item-option').filter({ hasText: '百科-测试+大促' });
      if (await filtered.count() > 0) await filtered.first().click();
    }
    await page.waitForTimeout(500);

    const queryBtn = page.locator('button.ant-btn-primary').filter({ hasText: '查' }).first();
    await queryBtn.click();
    console.log('  查询已点击');
    await page.waitForTimeout(3000);

    // ========== 3. 只更新一张卡片（大促-社群），用于抓 API ==========
    const targetRemark = '大促-社群';
    console.log(`\n[3] 编辑卡片: ${targetRemark}`);

    const editResult = await page.evaluate((remark) => {
      const allEls = document.querySelectorAll('*');
      for (const el of allEls) {
        const text = el.textContent?.trim();
        if (text === `[备注] ${remark}` || text === `[备注]${remark}`) {
          el.scrollIntoView({ block: 'center' });
          let card = el;
          for (let i = 0; i < 15 && card; i++) {
            if (card.querySelector('.anticon-edit')) break;
            card = card.parentElement;
          }
          if (!card) return 'no-card';
          const editIcon = card.querySelector('.anticon-edit');
          if (!editIcon) return 'no-edit-icon';
          let parent = editIcon;
          while (parent && parent !== card) {
            parent.style.cssText += ';display:inline-flex !important;opacity:1 !important;visibility:visible !important;';
            parent = parent.parentElement;
          }
          editIcon.click();
          return 'clicked';
        }
      }
      return 'not-found';
    }, targetRemark);
    console.log(`  编辑点击结果: ${editResult}`);

    if (editResult !== 'clicked') {
      console.log('  [FAIL] 卡片未找到，保存已有的请求日志');
      saveLog();
      await context.close();
      process.exit(1);
    }
    await page.waitForTimeout(2000);

    await page.waitForSelector('.ant-modal', { timeout: 10000 }).catch(() => null);
    await page.waitForTimeout(1000);

    const modal = page.locator('.ant-modal').last();

    console.log('  滚动到小程序封面...');
    await modal.locator('label[for="content_mainPictureUrl"]').scrollIntoViewIfNeeded();
    await page.waitForTimeout(500);

    console.log('  删除旧封面图...');
    const deleteResult = await page.evaluate(() => {
      const label = document.querySelector('label[for="content_mainPictureUrl"]');
      if (!label) return 'no-label';
      const row = label.closest('.ant-row');
      if (!row) return 'no-row';
      const controlCol = row.querySelector('.ant-form-item-control');
      if (!controlCol) return 'no-control';
      const delBtn = controlCol.querySelector('button[title="删除文件"]');
      if (!delBtn) return 'no-delete-btn';
      delBtn.click();
      return 'clicked';
    });
    console.log(`  删除结果: ${deleteResult}`);
    if (deleteResult === 'clicked') {
      await page.waitForTimeout(500);
      const confirmDel = page.locator('.ant-modal-confirm-btns button.ant-btn-primary, .ant-popconfirm button.ant-btn-primary').first();
      if (await confirmDel.count() > 0) await confirmDel.click();
      await page.waitForTimeout(1000);
      console.log('  已删除旧封面');
    }

    console.log(`  上传新封面: ${path.basename(imagePath)}`);
    const coverInputIndex = await page.evaluate(() => {
      const label = document.querySelector('label[for="content_mainPictureUrl"]');
      if (!label) return -1;
      const row = label.closest('.ant-row');
      if (!row) return -1;
      const controlCol = row.querySelector('.ant-form-item-control');
      if (!controlCol) return -1;
      const targetInput = controlCol.querySelector('input[type="file"]');
      if (!targetInput) return -1;
      const modal = document.querySelectorAll('.ant-modal');
      const m = modal[modal.length - 1];
      const allInputs = m.querySelectorAll('input[type="file"]');
      for (let i = 0; i < allInputs.length; i++) {
        if (allInputs[i] === targetInput) return i;
      }
      return -1;
    });
    const coverFileInput = modal.locator('input[type="file"]').nth(coverInputIndex >= 0 ? coverInputIndex : 1);
    if (await coverFileInput.count() > 0) {
      await coverFileInput.setInputFiles(imagePath);
      console.log('  封面已上传');
    }
    await page.waitForTimeout(3000); // 等上传完成

    console.log('  保存...');
    const saved = await page.evaluate(() => {
      const modals = document.querySelectorAll('.ant-modal');
      const modal = modals[modals.length - 1];
      if (!modal) return false;
      const btns = modal.querySelectorAll('button');
      for (const btn of btns) {
        const t = btn.textContent?.trim();
        if ((/确\s*定/.test(t) || /保\s*存/.test(t) || /提\s*交/.test(t)) && btn.offsetParent !== null) {
          btn.click();
          return true;
        }
      }
      return false;
    });
    if (saved) console.log('  已保存！');
    await page.waitForTimeout(3000);

    try {
      await page.waitForFunction(() => document.querySelectorAll('.ant-modal').length === 0, { timeout: 10000 });
      console.log('  弹窗已关闭');
    } catch {
      await page.evaluate(() => {
        const btns = document.querySelectorAll('button');
        for (const btn of btns) {
          const t = btn.textContent?.trim();
          if ((t === '确认' || t === '确定' || t === '知道了') && btn.offsetParent !== null) {
            btn.click(); return;
          }
        }
      });
      await page.waitForTimeout(2000);
    }

    console.log('\n素材库操作完成，保存API日志...');
    saveLog();

  } catch (err) {
    console.error('执行出错:', err.message);
    saveLog();
  } finally {
    await context.close();
  }
})();

// ========== 辅助函数 ==========
async function waitForLogin(page) {
  console.log('  等待登录完成（最长 180 秒）...');
  let stableCount = 0;
  for (let i = 0; i < 180; i++) {
    const url = await page.url();
    const isOnEmon = url.includes('dora.zhenguanyu.com/emon');
    const hasContent = isOnEmon && await page.evaluate(() =>
      document.body?.textContent?.includes('Emon') || false
    ).catch(() => false);
    if (hasContent) {
      stableCount++;
      if (stableCount >= 3) { console.log('  登录完成！'); return; }
    } else {
      stableCount = 0;
    }
    if (i > 0 && i % 15 === 0) console.log(`  [${i}s] 等待中...`);
    await page.waitForTimeout(1000);
  }
  console.log('  [WARN] 等待超时，继续执行...');
}
