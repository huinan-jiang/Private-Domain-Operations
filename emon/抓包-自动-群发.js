/**
 * 自动抓包脚本 - 群发任务
 * 运行群发任务创建的自动化操作（只创建1天），同时拦截记录所有 API 请求
 *
 * 使用：node 抓包-自动-群发.js 0407
 *
 * 输出：api-logs/群发-auto.json
 * 注意：正常模式（非大促），搜「会员百科群发」，素材分组「百科-会员」，卡片按周几选
 */

const { chromium } = require('playwright');
const { execSync } = require('child_process');
const path = require('path');
const fs = require('fs');

const SHIMO_MANAGER_DIR = '/Users/kanyun/Downloads/开发相关/shimo-manager';
const SHIMO_SHEET_GUID = 'kyY7v4WpxbRzf6xR';
const SHIMO_SHEET_NAME = '百科私域推送';
const SHIMO_START_ROW = 211;

const EMON_BASE = 'https://dora.zhenguanyu.com/emon';
const MASS_TASK_URL = `${EMON_BASE}/#/Emon/marketingservice/masssendingtask`;

const USER_DATA_DIR = path.join(__dirname, 'user-data');
const LOG_DIR = path.join(__dirname, 'api-logs');
if (!fs.existsSync(LOG_DIR)) fs.mkdirSync(LOG_DIR);

// ========== 解析命令行参数 ==========
const args = process.argv.slice(2);
if (args.length === 0) {
  console.log('用法: node 抓包-自动-群发.js <日期MMDD>');
  console.log('注意: 会实际创建一条群发任务，仅用于抓包分析');
  process.exit(1);
}

const dateStr = args[0];
const targetMonth = parseInt(dateStr.slice(0, 2), 10);
const targetDay = parseInt(dateStr.slice(2, 4), 10);
const year = new Date().getFullYear();
const weekdays = ['日', '一', '二', '三', '四', '五', '六'];
const weekday = weekdays[new Date(year, targetMonth - 1, targetDay).getDay()];
console.log(`目标日期: ${dateStr} 周${weekday}`);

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
    console.log(`  [API ${req.method()}] ${url.slice(0, 130)}`);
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
  const logPath = path.join(LOG_DIR, '群发-auto.json');
  fs.writeFileSync(logPath, JSON.stringify(requests, null, 2), 'utf-8');
  console.log(`[保存] ${requests.length} 条请求 → ${logPath}`);
}

// ========== 石墨读取 ==========
function mmddToSerial(mmdd) {
  const year = new Date().getFullYear();
  const m = parseInt(mmdd.slice(0, 2), 10);
  const d = parseInt(mmdd.slice(2, 4), 10);
  const target = Date.UTC(year, m - 1, d);
  const excelEpoch = Date.UTC(1899, 11, 30);
  return Math.round((target - excelEpoch) / 86400000);
}

function readShimoSheet(range) {
  const cmd = `bash scripts/read-sheet-values.sh "${SHIMO_SHEET_GUID}" "${SHIMO_SHEET_NAME}!${range}"`;
  const output = execSync(cmd, {
    cwd: SHIMO_MANAGER_DIR,
    encoding: 'utf-8',
    timeout: 30000,
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  const idx = output.indexOf('{');
  if (idx < 0) throw new Error('石墨返回数据中没有JSON');
  return JSON.parse(output.slice(idx));
}

function loadText(targetDate) {
  console.log('\n[石墨] 读取会员社群文案...');
  const serial = mmddToSerial(targetDate);
  const year = new Date().getFullYear();
  const dateStr = `${year}-${targetDate.slice(0,2)}-${targetDate.slice(2,4)}`;

  const range = `A${SHIMO_START_ROW}:H${SHIMO_START_ROW + 100}`;
  const data = readShimoSheet(range);
  if (!data.values) throw new Error('石墨返回空数据');

  for (const row of data.values) {
    const cell = row[0];
    if ((typeof cell === 'number' && cell === serial) ||
        (typeof cell === 'string' && cell === dateStr)) {
      const text = String(row[3] || '').trim(); // D列 = 会员社群
      console.log(`  ${targetDate} → ${text.slice(0, 40)}...`);
      return text;
    }
  }
  return '';
}

// ========== 主流程 ==========
(async () => {
  // 0407 正常文案（非大促，参考之前周二风格）
  let TEXT_CONTENT = '';
  try {
    TEXT_CONTENT = loadText(dateStr);
  } catch (e) {
    console.log(`[石墨] 读取失败: ${e.message}`);
  }
  if (!TEXT_CONTENT) {
    TEXT_CONTENT = `📚【天文】百科科普课堂\n科学小课堂：太阳表面温度约5500℃，而核心温度高达1500万℃。\n\n斑马百科会员首月仅需5️⃣9️⃣元\nhttps://yfdurl14.com/Aq8mxT\n🌟给孩子最好的成长礼物`;
    console.log(`[文案] 使用自动生成文案`);
  }

  const context = await chromium.launchPersistentContext(USER_DATA_DIR, {
    headless: false,
    slowMo: 80,
    viewport: { width: 1440, height: 900 },
    ignoreHTTPSErrors: true,
    userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
  });

  const page = context.pages()[0] || await context.newPage();
  setupRequestInterception(page);
  console.log('\n[抓包] 请求拦截已启用');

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
      await waitForLogin(page);
    }
    await page.waitForTimeout(1000);

    // ========== 2. 导航到群发任务页面 ==========
    console.log('[2] 导航到群发任务页面...');
    await page.goto(MASS_TASK_URL, { waitUntil: 'domcontentloaded', timeout: 15000 }).catch(() => {});
    await page.waitForTimeout(3000);
    if (!(await page.url()).includes('masssendingtask')) {
      await page.evaluate((u) => { window.location.href = u; }, MASS_TASK_URL);
      await page.waitForTimeout(3000);
    }
    await page.waitForSelector('input.ant-input', { timeout: 15000 }).catch(() => null);
    await page.waitForTimeout(1000);

    // ========== 3. 填写筛选条件 ==========
    console.log('[3] 填写筛选条件...');
    await fillAntInput(page, '创建人', 'jianghuinanbj');
    await page.waitForTimeout(500);
    await fillAntInput(page, '任务名称', '会员百科群发');
    await page.waitForTimeout(500);

    // ========== 4. 点击查询 ==========
    console.log('[4] 点击查询...');
    const queryBtn = page.locator('button.ant-btn-primary').filter({ hasText: '查' }).first();
    await queryBtn.click();
    await page.waitForTimeout(3000);

    // ========== 5. 找到不含"大促"的正常任务，点击复制 ==========
    console.log('[5] 查找正常（非大促）任务...');
    await page.waitForSelector('.ant-table-tbody tr', { timeout: 10000 }).catch(() => null);
    await page.waitForTimeout(1000);

    const copyClicked = await page.evaluate(() => {
      const rows = document.querySelectorAll('.ant-table-tbody tr');
      for (const row of rows) {
        const nameTd = row.querySelectorAll('td')[1];
        const name = nameTd?.textContent?.trim() || '';
        if (name && !name.includes('大促') && name.includes('会员百科群发')) {
          const btns = row.querySelectorAll('button');
          for (const btn of btns) {
            if (btn.textContent?.trim() === '复制') {
              btn.click();
              return name;
            }
          }
        }
      }
      return null;
    });
    if (copyClicked) {
      console.log(`  已复制正常任务: ${copyClicked}`);
    } else {
      console.log('  [WARN] 未找到非大促任务，用第一条');
      const allCopyBtns = page.locator('button.ant-btn-link').filter({ hasText: '复制' });
      if (await allCopyBtns.count() > 0) await allCopyBtns.first().click();
    }
    await page.waitForTimeout(2000);

    // ========== 6. 弹窗第一页 ==========
    console.log('[6] 弹窗第一页...');
    await page.waitForSelector('.ant-modal', { timeout: 10000 });
    await page.waitForTimeout(1000);

    const modal = page.locator('.ant-modal').last();
    const nameInput = modal.locator('input.ant-input').first();
    const oldName = await nameInput.inputValue();
    const newName = `${dateStr}会员百科群发`;
    console.log(`  ${oldName} → ${newName}`);
    await nameInput.click({ clickCount: 3 });
    await nameInput.fill(newName);
    await page.waitForTimeout(500);

    // 删除标签条件
    console.log('  删除标签条件...');
    await modal.evaluate(el => el.scrollTop = el.scrollHeight);
    await page.waitForTimeout(500);

    const tagSelect = modal.locator('.ant-select').filter({ hasText: /含.*标签/ }).first();
    if (await tagSelect.count() > 0) {
      await tagSelect.hover();
      await page.waitForTimeout(300);
      const clearBtn = tagSelect.locator('.ant-select-clear, .anticon-close-circle').first();
      if (await clearBtn.count() > 0) {
        await clearBtn.click();
        console.log('  已清除标签');
      }
    }
    await page.waitForTimeout(500);

    // 点击下一步
    console.log('  点击下一步...');
    const nextBtn = modal.locator('button').filter({ hasText: '下一步' }).first();
    await nextBtn.click();
    await page.waitForTimeout(2000);

    // ========== 7. 弹窗第二页 ==========
    console.log('[7] 弹窗第二页...');
    const mainModal = page.locator('.ant-modal').last();
    await mainModal.evaluate(el => {
      const body = el.querySelector('.ant-modal-body');
      if (body) body.scrollTop = 0;
    });
    await page.waitForTimeout(500);

    // 编辑文字
    console.log('  编辑文字...');
    const editIcons = mainModal.locator('[class*="anticon-edit"], [class*="anticon-form"]');
    if (await editIcons.count() > 0) {
      await editIcons.first().click();
    }
    await page.waitForTimeout(1000);

    const textClicked = await page.evaluate(() => {
      const popovers = document.querySelectorAll('.ant-popover');
      for (const popover of popovers) {
        if (popover.textContent?.includes('修改该条内容')) {
          const btns = popover.querySelectorAll('button');
          for (const btn of btns) {
            if (/^文\s*字$/.test(btn.textContent?.trim())) {
              btn.click();
              return true;
            }
          }
        }
      }
      return false;
    });
    if (textClicked) console.log('  选择了「文字」');
    await page.waitForTimeout(1500);

    // 输入文字
    const allTextareas = page.locator('textarea:visible');
    if (await allTextareas.count() > 0) {
      await page.evaluate(() => {
        const textareas = Array.from(document.querySelectorAll('textarea')).filter(t => t.offsetParent !== null);
        const ta = textareas[textareas.length - 1];
        if (!ta) return;
        ta.focus();
        const val = ta.value;
        const idx = val.indexOf('\n');
        const start = idx >= 0 ? idx + 1 : 0;
        ta.setSelectionRange(start, val.length);
      });
      await page.waitForTimeout(200);
      await page.keyboard.type(TEXT_CONTENT, { delay: 5 });
      await page.waitForTimeout(500);
      console.log('  文字已替换');
    }

    // 确定文字编辑
    if (await page.locator('.ant-modal').count() >= 2) {
      const topModal = page.locator('.ant-modal').last();
      const confirmBtn = topModal.locator('button.ant-btn-primary').filter({ hasText: /^确\s*定$/ }).first();
      if (await confirmBtn.count() > 0) {
        await confirmBtn.click();
        console.log('  文字编辑确定');
      }
    }
    await page.waitForTimeout(1500);

    // 替换小程序
    console.log('  替换小程序...');
    await mainModal.locator('.ant-modal-header, .ant-modal-title').first().click().catch(() => {});
    await page.waitForTimeout(500);

    // 删除旧小程序
    const deleted = await page.evaluate(() => {
      const modal = document.querySelector('.ant-modal:last-child');
      if (!modal) return false;
      const delIcons = modal.querySelectorAll('[class*="anticon-delete"]');
      if (delIcons.length > 0) {
        delIcons[delIcons.length - 1].click();
        return true;
      }
      return false;
    });
    if (deleted) {
      console.log('  已点击小程序删除');
      await page.waitForTimeout(500);
      const confirmDel = page.locator('.ant-popconfirm button.ant-btn-primary, .ant-modal-confirm button.ant-btn-primary').first();
      if (await confirmDel.count() > 0) {
        await confirmDel.click();
      }
      await page.waitForTimeout(1000);
    }

    // 点击底部「小程序」按钮
    await page.evaluate(() => {
      const modal = document.querySelector('.ant-modal:last-child');
      if (!modal) return;
      const btns = modal.querySelectorAll('button');
      const candidates = [];
      for (const btn of btns) {
        const t = btn.textContent?.trim();
        if (/^小\s*程\s*序$/.test(t) && btn.offsetParent !== null && !btn.closest('.ant-modal-footer') && !btn.closest('.ant-popover')) {
          candidates.push(btn);
        }
      }
      if (candidates.length > 0) candidates[candidates.length - 1].click();
    });
    console.log('  已点击「小程序」按钮');
    await page.waitForTimeout(2000);

    // 素材库弹窗 - 选分组
    console.log('  素材库选分组...');
    const materialModal = page.locator('.ant-modal').last();

    let groupSelectClicked = false;
    const groupSelectResult = await materialModal.evaluate(() => {
      const allEls = document.querySelectorAll('.ant-modal:last-child *');
      for (const el of allEls) {
        const text = el.textContent?.trim();
        if (text === '素材分组：' || text === '素材分组') {
          let parent = el.parentElement;
          for (let d = 0; d < 5 && parent; d++) {
            const sel = parent.querySelector('.ant-select');
            if (sel) { sel.querySelector('.ant-select-selector')?.click() || sel.click(); return 'found'; }
            const next = parent.nextElementSibling;
            if (next) {
              const sel2 = next.querySelector('.ant-select') || (next.classList.contains('ant-select') ? next : null);
              if (sel2) { sel2.querySelector('.ant-select-selector')?.click() || sel2.click(); return 'found'; }
            }
            parent = parent.parentElement;
          }
        }
      }
      return null;
    });
    if (groupSelectResult) groupSelectClicked = true;
    if (!groupSelectClicked) {
      const selWithPlaceholder = materialModal.locator('.ant-select').filter({ hasText: '请选择素材分组' }).first();
      if (await selWithPlaceholder.count() > 0) { await selWithPlaceholder.click(); groupSelectClicked = true; }
    }
    if (!groupSelectClicked) {
      const allSelects = materialModal.locator('.ant-select');
      if (await allSelects.count() > 0) await allSelects.last().click();
    }
    await page.waitForTimeout(800);

    const groupOption = page.locator('.ant-select-item-option').filter({ hasText: '百科-会员' });
    if (await groupOption.count() > 0) {
      await groupOption.first().click();
      console.log('  已选「百科-会员」');
    }
    await page.waitForTimeout(500);

    const materialQueryBtn = materialModal.locator('button').filter({ hasText: /查\s*询/ }).first();
    if (await materialQueryBtn.count() > 0) {
      await materialQueryBtn.click();
      console.log('  素材库查询');
    }
    await page.waitForTimeout(3000);

    // 选择「百科社群周X」卡片
    const targetRemark = `百科社群周${weekday}`;
    console.log(`  查找: ${targetRemark}`);
    const remarkTag = materialModal.locator(`text=[备注] ${targetRemark}`).first();
    if (await remarkTag.count() > 0) {
      await remarkTag.scrollIntoViewIfNeeded();
      await page.waitForTimeout(300);
      await remarkTag.click();
      console.log(`  已选「${targetRemark}」`);
    }
    await page.waitForTimeout(1000);

    // 导入
    const importBtn = materialModal.locator('button').filter({ hasText: /导\s*入/ }).first();
    if (await importBtn.count() > 0) {
      await importBtn.click();
      console.log('  已导入');
    }
    await page.waitForTimeout(2000);

    // 修改发送时间
    const dateFull = `${year}-${String(targetMonth).padStart(2, '0')}-${String(targetDay).padStart(2, '0')}`;
    console.log(`  设置发送时间: ${dateFull} 12:00:00`);

    const timingRadio = page.locator('.ant-modal').last().locator('.ant-radio-wrapper').filter({ hasText: '定时' }).first();
    if (await timingRadio.count() > 0) {
      await timingRadio.click({ force: true });
      await page.waitForTimeout(500);
    }

    const lastModal = page.locator('.ant-modal').last();
    const startTimeInput = lastModal.locator('#startTime');
    if (await startTimeInput.count() > 0) {
      await startTimeInput.click({ force: true });
      await page.waitForTimeout(500);
      await startTimeInput.fill(`${dateFull} 12:00:00`);
      await page.waitForTimeout(500);
    }
    await page.keyboard.press('Enter');
    await page.waitForTimeout(1000);

    const pickerDropdown = page.locator('.ant-picker-dropdown:visible');
    if (await pickerDropdown.count() > 0) {
      const pickerOkBtn = pickerDropdown.locator('button').filter({ hasText: /确\s*定/ }).first();
      if (await pickerOkBtn.count() > 0) await pickerOkBtn.click({ force: true });
      await page.waitForTimeout(500);
    }

    // 提交
    console.log('  提交...');
    const submitted = await page.evaluate(() => {
      const modals = document.querySelectorAll('.ant-modal');
      const modal = modals[modals.length - 1];
      if (!modal) return false;
      const btns = modal.querySelectorAll('button');
      for (const btn of btns) {
        if (/提\s*交/.test(btn.textContent?.trim()) && btn.offsetParent !== null) {
          btn.click();
          return true;
        }
      }
      return false;
    });
    if (submitted) console.log('  已提交！');
    await page.waitForTimeout(2000);

    // 二次确认
    const confirmed = await page.evaluate(() => {
      const btns = document.querySelectorAll('button');
      for (const btn of btns) {
        if (/^确\s*认$/.test(btn.textContent?.trim()) && btn.offsetParent !== null) {
          btn.click();
          return true;
        }
      }
      return false;
    });
    if (confirmed) console.log('  已确认！');
    await page.waitForTimeout(3000);

    // 等待弹窗关闭
    try {
      await page.waitForFunction(() => document.querySelectorAll('.ant-modal').length === 0, { timeout: 10000 });
      console.log('  弹窗已关闭');
    } catch {
      await page.evaluate(() => {
        const btns = document.querySelectorAll('button');
        for (const btn of btns) {
          const t = btn.textContent?.trim();
          if ((/^确\s*认$/.test(t) || /^确\s*定$/.test(t) || t === '知道了') && btn.offsetParent !== null) {
            btn.click(); return;
          }
        }
      });
      await page.waitForTimeout(3000);
    }

    console.log('\n群发任务操作完成，保存API日志...');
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
}

async function fillAntInput(page, labelText, value) {
  const inputIndex = await page.evaluate((text) => {
    const labels = document.querySelectorAll('label');
    for (const label of labels) {
      if (label.textContent.trim() === text || label.textContent.trim() === text + '：') {
        let parent = label.parentElement;
        for (let d = 0; d < 10 && parent; d++) {
          if (parent.classList.contains('ant-form-item') || parent.classList.contains('ant-form-item-row')) {
            const input = parent.querySelector('input.ant-input');
            if (input) return Array.from(document.querySelectorAll('input')).indexOf(input);
          }
          parent = parent.parentElement;
        }
      }
    }
    return -1;
  }, labelText);

  if (inputIndex >= 0) {
    const input = page.locator('input').nth(inputIndex);
    await input.click();
    await input.fill(value);
    await page.waitForTimeout(300);
    console.log(`  ${labelText}: "${value}"`);
    return true;
  }
  console.log(`  [WARN] 未找到「${labelText}」输入框`);
  return false;
}
