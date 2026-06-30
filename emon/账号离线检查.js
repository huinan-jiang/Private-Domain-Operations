/**
 * emon 账号离线检查脚本
 * 使用：node 账号离线检查.js
 *
 * 流程：
 *   1. 登录（复用持久化登录态）
 *   2. 打开企微账号管理页面
 *   3. 昵称输入「斑马百科」，状态选「离线」，点击查询
 *   4. 读取表格中离线账号信息并输出
 *   5. 如有离线账号，通过企微 webhook 发送告警
 */

const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');
const https = require('https');

const TARGET_URL = 'https://dora.zhenguanyu.com/emon/#/Emon/baseservice/ewaccount?tab=ewaccountManage&bizId=2';
const EMON_BASE = 'https://dora.zhenguanyu.com/emon';
const HEADLESS = process.env.HEADLESS !== '0'; // cron 默认 headless，手动调试传 HEADLESS=0
const USER_DATA_DIR = path.join(__dirname, 'user-data');

const WEBHOOK_URL = 'https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=0824f5ec-4886-463c-a146-dbc8026b3060';

const MENTION_USERIDS = ['fengdongshengbj', 'zhaoyangbj01@fenbi.com'];

// ========== 企微 webhook 通知 ==========
function sendWebhook(content, mentionUserIds) {
  return new Promise((resolve, reject) => {
    let data;
    if (mentionUserIds && mentionUserIds.length > 0) {
      data = JSON.stringify({
        msgtype: 'text',
        text: { content, mentioned_list: mentionUserIds }
      });
    } else {
      data = JSON.stringify({
        msgtype: 'markdown',
        markdown: { content }
      });
    }
    const url = new URL(WEBHOOK_URL);
    const req = https.request({
      hostname: url.hostname,
      path: url.pathname + url.search,
      method: 'POST',
      headers: { 'Content-Type': 'application/json' }
    }, (res) => {
      let body = '';
      res.on('data', (chunk) => body += chunk);
      res.on('end', () => {
        console.log(`  webhook 响应: ${body}`);
        resolve(body);
      });
    });
    req.on('error', (err) => {
      console.error('  webhook 发送失败:', err.message);
      reject(err);
    });
    req.write(data);
    req.end();
  });
}

(async () => {
  const context = await chromium.launchPersistentContext(USER_DATA_DIR, {
    headless: HEADLESS,
    slowMo: 80,
    viewport: { width: 1440, height: 900 },
    ignoreHTTPSErrors: true,
    userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
  });

  const page = context.pages()[0] || await context.newPage();

  try {
    // ========== 1. 登录 ==========
    console.log('\n[1] 打开 emon...');
    await page.goto(EMON_BASE, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForTimeout(2000);

    const currentUrl = await page.url();
    if (currentUrl.includes('dora.zhenguanyu.com/emon') && !currentUrl.includes('login')) {
      const hasContent = await page.evaluate(() =>
        document.body?.textContent?.includes('Emon') || false
      ).catch(() => false);
      if (hasContent) {
        console.log('  已有登录态！');
      } else {
        await waitForLogin(page);
      }
    } else {
      console.log('  请在浏览器中登录...');
      await waitForLogin(page);
    }
    await page.waitForTimeout(1000);

    // ========== 2. 导航到账号管理页面（带重试） ==========
    console.log('\n[2] 导航到账号管理页面...');
    const MAX_NAV_RETRIES = 3;
    for (let attempt = 1; attempt <= MAX_NAV_RETRIES; attempt++) {
      await page.goto(TARGET_URL, { waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => {});
      await page.waitForTimeout(3000);

      if (!(await page.url()).includes('ewaccount')) {
        await page.evaluate((u) => { window.location.href = u; }, TARGET_URL);
        await page.waitForTimeout(3000);
      }

      const inputLoaded = await page.waitForSelector('input.ant-input', { timeout: 20000 }).catch(() => null);
      if (inputLoaded) {
        console.log(`  页面加载成功（第${attempt}次尝试）`);
        break;
      }

      if (attempt < MAX_NAV_RETRIES) {
        console.log(`  页面未加载完成（Loading），第${attempt}次重试...`);
        await page.reload({ waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => {});
      } else {
        console.log(`  页面加载失败，已重试${MAX_NAV_RETRIES}次`);
      }
    }
    await page.waitForTimeout(1000);
    console.log(`  当前URL: ${await page.url()}`);

    // ========== 3. 填写筛选条件 ==========
    console.log('\n[3] 填写筛选条件...');

    // 3a. 昵称输入「斑马百科」— 用 id="name" 精确定位
    const nameInput = page.locator('input#name');
    if (await nameInput.count() > 0) {
      await nameInput.click();
      await nameInput.fill('斑马百科');
      console.log('  昵称: "斑马百科"');
    } else {
      // 备选：找 placeholder="请输入" 的 input
      const fallbackInput = page.locator('input[placeholder="请输入"]').first();
      await fallbackInput.click();
      await fallbackInput.fill('斑马百科');
      console.log('  昵称: "斑马百科" (fallback)');
    }
    await page.waitForTimeout(500);

    // 3b. 状态选择「离线」
    console.log('  选择状态: 离线...');
    const statusSelect = page.locator('.ant-select').filter({ hasText: /请选择|全部/ }).first();
    await statusSelect.click();
    await page.waitForTimeout(1000);

    const offlineOption = page.locator('.ant-select-item-option').filter({ hasText: '离线' }).first();
    await offlineOption.click();
    console.log('  已选择「离线」');
    await page.waitForTimeout(500);

    // ========== 4. 点击查询 ==========
    console.log('\n[4] 点击查询...');
    const queryBtn = page.locator('button.ant-btn-primary span').filter({ hasText: /查\s*询/ }).first();
    if (await queryBtn.count() > 0) {
      await queryBtn.click();
    } else {
      const queryBtn2 = page.locator('button.ant-btn-primary').filter({ hasText: /查/ }).first();
      await queryBtn2.click();
    }
    console.log('  查询已点击');
    await page.waitForTimeout(3000);

    // ========== 5. 读取表格结果 ==========
    console.log('\n[5] 读取离线账号...');
    await page.waitForSelector('.ant-table-tbody', { timeout: 10000 }).catch(() => null);
    await page.waitForTimeout(1000);

    // 检查是否有「暂无数据」
    const emptyText = await page.locator('.ant-empty-description, .ant-table-placeholder').textContent().catch(() => '');
    if (emptyText && (emptyText.includes('暂无') || emptyText.includes('No Data'))) {
      console.log('\n' + '='.repeat(60));
      console.log('  没有离线账号！全部在线。');
      console.log('='.repeat(60));
      await context.close();
      return;
    }

    // 读取表头
    const headers = await page.evaluate(() => {
      const ths = document.querySelectorAll('.ant-table-thead th');
      return Array.from(ths).map(th => th.textContent?.trim() || '');
    });
    console.log(`  表头: ${headers.join(' | ')}`);

    // 读取所有行（企微号列特殊处理，分别读取名称和ID）
    const ewColIdx = headers.indexOf('企微号');
    const rows = await page.evaluate((ewIdx) => {
      const trs = document.querySelectorAll('.ant-table-tbody tr.ant-table-row');
      const result = [];
      for (const tr of trs) {
        const tds = tr.querySelectorAll('td');
        const row = [];
        for (let i = 0; i < tds.length; i++) {
          if (i === ewIdx) {
            // 企微号列：读取子节点分别获取名称和ID
            const lines = tds[i].innerText?.split('\n').map(s => s.trim()).filter(Boolean) || [];
            row.push(lines.length >= 2 ? lines : [tds[i].textContent?.trim() || '']);
          } else {
            row.push(tds[i].textContent?.trim() || '');
          }
        }
        if (row.length > 0) result.push(row);
      }
      return result;
    }, ewColIdx);

    // 输出结果
    console.log('\n' + '='.repeat(60));
    if (rows.length === 0) {
      console.log('  没有离线账号！全部在线。');
    } else {
      console.log(`  发现 ${rows.length} 个离线账号：`);
      console.log('='.repeat(60));

      // 构建告警消息 — 名称+换行+ID
      let alertMsg = `【离线账号告警】\n`;
      alertMsg += `检测时间: ${new Date().toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' })}\n`;
      alertMsg += `发现 ${rows.length} 个离线账号:\n\n`;

      for (let i = 0; i < rows.length; i++) {
        const ewCell = ewColIdx >= 0 ? rows[i][ewColIdx] : '';
        const ewDisplay = Array.isArray(ewCell) ? ewCell.join('\n   ') : ewCell;
        console.log(`\n  【${i + 1}】`);
        for (let j = 0; j < headers.length && j < rows[i].length; j++) {
          if (headers[j] && rows[i][j]) {
            const val = Array.isArray(rows[i][j]) ? rows[i][j].join(' / ') : rows[i][j];
            console.log(`    ${headers[j]}: ${val}`);
          }
        }
        alertMsg += `${i + 1}. ${Array.isArray(ewCell) ? ewCell.join('\n   ') : ewCell}\n`;
      }

      // 发送企微 webhook 告警（@ 冯东升 赵扬）
      console.log('\n[6] 发送企微告警...');
      await sendWebhook(alertMsg, MENTION_USERIDS);
    }
    console.log('\n' + '='.repeat(60));

    // 检查是否有分页（多页）
    const totalText = await page.locator('.ant-pagination-total-text').textContent().catch(() => '');
    if (totalText) {
      console.log(`  分页信息: ${totalText.trim()}`);
    }

    const screenshotDir = path.join(__dirname, 'screenshots');
    if (!fs.existsSync(screenshotDir)) fs.mkdirSync(screenshotDir);
    const ts = new Date().toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false })
      .replace(/\//g, '-').replace(/,?\s+/g, '_').replace(/:/g, '');
    const screenshotPath = path.join(screenshotDir, `offline-check-${ts}.png`);
    await page.screenshot({ path: screenshotPath, fullPage: true });
    console.log(`  截图已保存: ${screenshotPath}`);

    if (!HEADLESS) {
      console.log('\n浏览器保持 30 秒供你确认，按 Ctrl+C 退出');
      await page.waitForTimeout(30000);
    }
  } catch (err) {
    console.error('执行出错:', err.message);
    const errScreenshotDir = path.join(__dirname, 'screenshots');
    if (!fs.existsSync(errScreenshotDir)) fs.mkdirSync(errScreenshotDir);
    const errTs = new Date().toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false })
      .replace(/\//g, '-').replace(/,?\s+/g, '_').replace(/:/g, '');
    await page.screenshot({ path: path.join(errScreenshotDir, `offline-error-${errTs}.png`), fullPage: true }).catch(() => {});
    // 出错也告警
    await sendWebhook(`<font color="warning">**离线检查脚本出错**</font>\n> ${err.message}`).catch(() => {});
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
