/**
 * emon 群发任务页面自动化脚本 - 完整流程
 * 使用：node 会员群发.js <日期>
 *       node 会员群发.js 0316
 *
 * 流程：
 *   1. 登录（持久化登录态，首次需手动登录）
 *   2. 进入群发任务页面，筛选查询
 *   3. 复制最新一条任务
 *   4. 弹窗第一页：修改任务名称日期、删除标签、点下一步
 *   5. 弹窗第二页：编辑文本内容、替换小程序素材、修改发送日期、提交
 */

const { chromium } = require('playwright');
const { execSync } = require('child_process');
const path = require('path');
const fs = require('fs');

// ========== 石墨配置 ==========
const SHIMO_MANAGER_DIR = '/Users/kanyun/Downloads/开发相关/shimo-manager';
const SHIMO_SHEET_GUID = 'kyY7v4WpxbRzf6xR';
const SHIMO_SHEET_NAME = '百科私域推送';
const SHIMO_START_ROW = 211;

const EMON_BASE = 'https://dora.zhenguanyu.com/emon';
const MASS_TASK_URL = `${EMON_BASE}/#/Emon/marketingservice/masssendingtask`;

const HEADLESS = false;
const USER_DATA_DIR = path.join(__dirname, 'user-data');
const MATERIAL_DIR = path.join(__dirname, '素材');

// ========== 解析命令行参数 ==========
const args = process.argv.slice(2);
if (args.length === 0) {
  console.log('用法: node 会员群发.js <起始日期> [结束日期]');
  console.log('  node 会员群发.js 0316 0322   创建 0316~0322 共7天');
  console.log('  node 会员群发.js 0316         只创建 0316 一天');
  process.exit(1);
}

function parseMmdd(s) {
  const mm = parseInt(s.slice(0, 2), 10);
  const dd = parseInt(s.slice(2, 4), 10);
  if (mm < 1 || mm > 12 || dd < 1 || dd > 31) return null;
  return s;
}

const startDate = parseMmdd(args[0]);
if (!startDate) { console.error(`无效的起始日期: ${args[0]}`); process.exit(1); }
const endDate = args[1] ? parseMmdd(args[1]) : startDate;
if (!endDate) { console.error(`无效的结束日期: ${args[1]}`); process.exit(1); }

function dateRange(start, end) {
  const year = new Date().getFullYear();
  const s = new Date(year, parseInt(start.slice(0, 2), 10) - 1, parseInt(start.slice(2, 4), 10));
  const e = new Date(year, parseInt(end.slice(0, 2), 10) - 1, parseInt(end.slice(2, 4), 10));
  const dates = [];
  for (let d = new Date(s); d <= e; d.setDate(d.getDate() + 1)) {
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    dates.push(`${mm}${dd}`);
  }
  return dates;
}

const TARGET_DATES = dateRange(startDate, endDate);
if (TARGET_DATES.length === 0) { console.error('起始日期不能大于结束日期'); process.exit(1); }
console.log(`目标日期: ${TARGET_DATES.join(', ')} (共${TARGET_DATES.length}天)`);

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

function loadTexts(targetDates) {
  console.log('\n[石墨] 从石墨表格读取会员社群文案...');
  console.log(`  表格: ${SHIMO_SHEET_GUID}`);
  console.log(`  工作表: ${SHIMO_SHEET_NAME}`);

  // 构建两种匹配方式: 数字序号 和 YYYY-MM-DD 字符串
  const targetSerials = new Map();
  const targetDateStrs = new Map();
  const year = new Date().getFullYear();
  for (const mmdd of targetDates) {
    targetSerials.set(mmddToSerial(mmdd), mmdd);
    const mm = mmdd.slice(0, 2);
    const dd = mmdd.slice(2, 4);
    targetDateStrs.set(`${year}-${mm}-${dd}`, mmdd);
  }

  const range = `A${SHIMO_START_ROW}:H${SHIMO_START_ROW + 100}`;
  console.log(`  读取范围: ${range}`);

  const data = readShimoSheet(range);
  if (!data.values || data.values.length === 0) {
    throw new Error('石墨返回空数据');
  }

  // 列: A=日期serial, B=周几, C=会员私信, D=会员社群, E=会员朋友圈,
  //      F=小课包私信, G=小课包社群, H=小课包朋友圈
  const map = {};
  for (const row of data.values) {
    const cell = row[0];
    let mmdd = null;
    if (typeof cell === 'number' && targetSerials.has(cell)) {
      mmdd = targetSerials.get(cell);
    } else if (typeof cell === 'string' && targetDateStrs.has(cell)) {
      mmdd = targetDateStrs.get(cell);
    }
    if (!mmdd) continue;
    const shequn = row[3] || ''; // D列 = 会员社群
    map[mmdd] = String(shequn).trim();
    console.log(`  ${mmdd} → 文案: ${String(shequn).trim().slice(0, 40)}...`);
  }
  return map;
}

// mmdd → 周几（中文）
function mmddToWeekday(mmdd) {
  const year = new Date().getFullYear();
  const mm = parseInt(mmdd.slice(0, 2), 10);
  const dd = parseInt(mmdd.slice(2, 4), 10);
  const weekdays = ['日', '一', '二', '三', '四', '五', '六'];
  return weekdays[new Date(year, mm - 1, dd).getDay()];
}

(async () => {
  const textsMap = loadTexts(TARGET_DATES);
  console.log(`已加载文案: ${Object.keys(textsMap).join(', ') || '(空)'}`);

  const context = await chromium.launchPersistentContext(USER_DATA_DIR, {
    headless: HEADLESS,
    slowMo: 80,
    viewport: { width: 1440, height: 900 },
    ignoreHTTPSErrors: true,
    userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
  });

  const page = context.pages()[0] || await context.newPage();

  try {
    // ==================== 阶段一：登录 + 查询 ====================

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
      console.log('  请在浏览器中登录（首次登录后下次自动带登录态）...');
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
    console.log(`  当前URL: ${await page.url()}`);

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

    // ========== 5. 查找第一行任务 ==========
    console.log('[5] 查找任务列表...');
    await page.waitForSelector('.ant-table-tbody tr', { timeout: 10000 }).catch(() => null);
    await page.waitForTimeout(1000);

    const firstRow = page.locator('.ant-table-tbody tr').first();
    const firstRowName = await firstRow.locator('td').nth(1).textContent().catch(() => '');
    console.log(`  第一行: ${firstRowName.trim()}`);

    // ==================== 循环处理每个日期 ====================
    for (let taskIdx = 0; taskIdx < TARGET_DATES.length; taskIdx++) {
      const dateStr = TARGET_DATES[taskIdx];
      const weekday = mmddToWeekday(dateStr);
      const targetMonth = parseInt(dateStr.slice(0, 2), 10);
      const targetDay = parseInt(dateStr.slice(2, 4), 10);
      const TEXT_CONTENT = textsMap[dateStr] || '';

      console.log(`\n${'='.repeat(60)}`);
      console.log(`  处理第 ${taskIdx + 1}/${TARGET_DATES.length}: ${dateStr} 周${weekday}`);
      console.log(`${'='.repeat(60)}`);

      if (!TEXT_CONTENT) {
        console.log(`  [WARN] 日期 ${dateStr} 无文案，跳过`);
        continue;
      }

      // --- 重新查询列表（第二条起）---
      if (taskIdx > 0) {
        await page.waitForTimeout(2000);
        console.log('\n  重新查询列表...');
        const reQueryBtn = page.locator('button.ant-btn-primary').filter({ hasText: '查' }).first();
        await reQueryBtn.click();
        await page.waitForTimeout(3000);
        await page.waitForSelector('.ant-table-tbody tr', { timeout: 10000 }).catch(() => null);
        await page.waitForTimeout(1000);
      }

    // --- 点击第一行复制 ---
    console.log(`\n  [${taskIdx + 1}-A] 点击复制...`);
    await page.waitForTimeout(500);

    let copyClicked = false;

    const allCopyBtns = page.locator('button.ant-btn-link').filter({ hasText: '复制' });
    const copyCount = await allCopyBtns.count();
    console.log(`  找到 ${copyCount} 个复制按钮`);
    if (copyCount > 0) {
      await allCopyBtns.first().click();
      copyClicked = true;
      console.log('  已点击第一个复制按钮');
    }

    if (!copyClicked) {
      const copyBtn2 = page.locator('.ant-table button, .ant-table a').filter({ hasText: '复制' }).first();
      if (await copyBtn2.count() > 0) {
        await copyBtn2.click();
        copyClicked = true;
        console.log('  已点击复制(table内)');
      }
    }

    if (!copyClicked) {
      copyClicked = await page.evaluate(() => {
        const els = document.querySelectorAll('button, a, span');
        for (const el of els) {
          if (el.textContent.trim() === '复制' && el.offsetParent !== null) {
            el.click();
            return true;
          }
        }
        return false;
      });
      if (copyClicked) console.log('  已点击复制(evaluate)');
    }

    if (!copyClicked) {
      console.log('  [FAIL] 未找到复制按钮，跳过');
      continue;
    }
    await page.waitForTimeout(2000);

    // ==================== 弹窗第一页（1/2）====================

    console.log(`\n  [${taskIdx + 1}-B] 弹窗第一页：修改任务名称...`);
    await page.waitForSelector('.ant-modal', { timeout: 10000 });
    await page.waitForTimeout(1000);

    const modal = page.locator('.ant-modal').last();
    const nameInput = modal.locator('input.ant-input').first();
    const oldName = await nameInput.inputValue();
    console.log(`  原任务名称: ${oldName}`);

    const newName = oldName.replace(/^\d{4}(大促)?/, dateStr);
    console.log(`  新任务名称: ${newName}`);
    await nameInput.click({ clickCount: 3 });
    await nameInput.fill(newName);
    await page.waitForTimeout(500);

    // 6b. 删除标签条件
    // 「标签：」行有一个 ant-select（显示「含任意标签（或）」），旁边有 × 清除按钮
    // 需要先滚动到标签区域，hover select 让清除按钮出现，再点击
    console.log('  删除标签条件...');

    // 需要先滚动弹窗，让标签行可见
    await modal.evaluate(el => el.scrollTop = el.scrollHeight);
    await page.waitForTimeout(500);

    let tagDeleted = false;

    // 方式1: 找「标签」文字旁边的 ant-select，hover 后点清除按钮
    const tagSelect = modal.locator('.ant-select').filter({ hasText: /含.*标签/ }).first();
    if (await tagSelect.count() > 0) {
      await tagSelect.hover();
      await page.waitForTimeout(300);
      // 清除按钮通常是 ant-select-clear
      const clearBtn = tagSelect.locator('.ant-select-clear, .anticon-close-circle').first();
      if (await clearBtn.count() > 0) {
        await clearBtn.click();
        tagDeleted = true;
        console.log('  已清除标签 select');
      }
    }

    // 方式2: 直接用 evaluate 找并点击
    if (!tagDeleted) {
      tagDeleted = await page.evaluate(() => {
        // 找弹窗内所有 ant-select
        const modals = document.querySelectorAll('.ant-modal');
        const modal = modals[modals.length - 1];
        if (!modal) return false;

        const selects = modal.querySelectorAll('.ant-select');
        for (const sel of selects) {
          const text = sel.textContent || '';
          if (text.includes('含') && text.includes('标签')) {
            // 触发 mouseenter 让清除按钮显示
            sel.dispatchEvent(new MouseEvent('mouseenter', { bubbles: true }));

            // 找清除按钮
            const clear = sel.querySelector('.ant-select-clear, [class*="close-circle"]');
            if (clear) {
              clear.click();
              return true;
            }

            // 或者找 × 图标
            const closeIcon = sel.querySelector('svg, [class*="close"]');
            if (closeIcon && closeIcon.closest('.ant-select-clear')) {
              closeIcon.click();
              return true;
            }
          }
        }
        return false;
      });
      if (tagDeleted) console.log('  已清除标签(evaluate)');
    }

    // 方式3: 把 select 的值清空——直接点击 select 再按 Backspace/Delete
    if (!tagDeleted) {
      const tagSel = modal.locator('.ant-select').filter({ hasText: /含.*标签/ }).first();
      if (await tagSel.count() > 0) {
        await tagSel.click();
        await page.waitForTimeout(300);
        // 选中当前值，按 delete 清除
        await page.keyboard.press('Backspace');
        await page.keyboard.press('Escape');
        console.log('  尝试用 Backspace 清除标签');
        tagDeleted = true;
      }
    }

    if (!tagDeleted) {
      console.log('  [WARN] 未能删除标签条件');
      await page.screenshot({ path: path.join(__dirname, 'debug-tag-fail.png'), fullPage: true });
    }
    await page.waitForTimeout(500);

    // 6c. 点击「下一步」
    console.log('  点击下一步...');
    const nextBtn = modal.locator('button').filter({ hasText: '下一步' }).first();
    await nextBtn.click();
    console.log('  已点击下一步');
    await page.waitForTimeout(2000);

    // ==================== 阶段三：弹窗第二页（2/2）====================
    // 正常模板：1-文字 + 2-小程序
    // 操作：
    //   a) 检测条目结构，如果有文字就直接编辑，没有就新增
    //   b) 删除旧小程序，用底部「小程序」按钮新增 → 从素材库选

    console.log('\n[7] 弹窗第二页...');
    await page.waitForTimeout(1000);

    // 滚到顶部，截图看当前结构
    const mainModal = page.locator('.ant-modal').last();
    await mainModal.evaluate(el => {
      const body = el.querySelector('.ant-modal-body');
      if (body) body.scrollTop = 0;
    });
    await page.waitForTimeout(500);
    await page.screenshot({ path: path.join(__dirname, 'debug-step2.png'), fullPage: true });

    // 检测当前有几条内容、是什么类型
    const itemInfo = await mainModal.evaluate(() => {
      const modal = document.querySelector('.ant-modal:last-child');
      if (!modal) return { count: 0, types: [] };
      // 每个条目左侧有圆圈数字 + 类型名（"文本"/"文字"/"小程序"等）
      // 用更通用的方式：找所有条目区域
      const body = modal.querySelector('.ant-modal-body');
      if (!body) return { count: 0, types: [] };
      const text = body.textContent || '';
      const hasText = /文\s*本|文\s*字/.test(text.split('发送时机')[0] || '');
      const hasMini = /小\s*程\s*序/.test(text.split('发送时机')[0] || '');
      // 数条目：找共 X 条
      const countMatch = text.match(/共\s*(\d+)\s*条/);
      const count = countMatch ? parseInt(countMatch[1]) : 0;
      return { count, hasText, hasMini };
    });
    console.log(`  当前内容: ${JSON.stringify(itemInfo)}`);

    // ========== 7a. 处理文字条目 ==========
    if (itemInfo.hasText) {
      // 已有文字条目，直接编辑内容
      console.log('  已有文字条目，点击编辑...');
      const editIcons = mainModal.locator('[class*="anticon-edit"], [class*="anticon-form"]');
      if (await editIcons.count() > 0) {
        await editIcons.first().click();
        console.log('  点击了第1个编辑按钮');
      }
      await page.waitForTimeout(1000);

      // popover「修改该条内容」→ 选「文字」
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
    } else {
      // 没有文字条目，用底部「文字」按钮新增
      console.log('  无文字条目，点击底部「文字」按钮新增...');
      await page.evaluate(() => {
        const modal = document.querySelector('.ant-modal:last-child');
        if (!modal) return;
        const btns = modal.querySelectorAll('button');
        const candidates = [];
        for (const btn of btns) {
          const t = btn.textContent?.trim();
          if (/^文\s*字$/.test(t) && btn.offsetParent !== null && !btn.closest('.ant-modal-footer')) {
            candidates.push(btn);
          }
        }
        if (candidates.length > 0) candidates[candidates.length - 1].click();
      });
      console.log('  已点击底部「文字」按钮');
      await page.waitForTimeout(1500);
    }

    // 编辑文字内容（"添加文字"对话框里的 textarea）
    console.log('  编辑文字内容...');
    await page.screenshot({ path: path.join(__dirname, 'debug-text-edit.png'), fullPage: true });

    const allTextareas = page.locator('textarea:visible');
    const taCount = await allTextareas.count();
    if (taCount > 0) {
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
      console.log('  文字内容已替换(保留@所有人+换行)');
    }
    await page.waitForTimeout(500);

    // 点击「确定」关闭文字编辑对话框
    if (await page.locator('.ant-modal').count() >= 2) {
      const topModal = page.locator('.ant-modal').last();
      const confirmBtn = topModal.locator('button.ant-btn-primary').filter({ hasText: /^确\s*定$/ }).first();
      if (await confirmBtn.count() > 0) {
        await confirmBtn.click();
        console.log('  文字编辑确定');
      }
    }
    await page.waitForTimeout(1500);
    await page.screenshot({ path: path.join(__dirname, 'debug-after-text.png'), fullPage: true });

    // ========== 7b. 替换小程序素材 ==========
    // 删除所有旧的小程序条目，然后用底部按钮新增
    console.log('\n[8] 替换小程序...');

    // 关闭残留的 popover
    await mainModal.locator('.ant-modal-header, .ant-modal-title').first().click().catch(() => {});
    await page.waitForTimeout(500);

    // 删除小程序条目（最后一个删除按钮对应小程序，因为小程序在文字后面）
    const deleted = await page.evaluate(() => {
      const modal = document.querySelector('.ant-modal:last-child');
      if (!modal) return false;
      const delIcons = modal.querySelectorAll('[class*="anticon-delete"]');
      if (delIcons.length > 0) {
        // 最后一个删除按钮 = 小程序条目的
        delIcons[delIcons.length - 1].click();
        return true;
      }
      return false;
    });
    if (deleted) {
      console.log('  已点击小程序删除按钮');
      await page.waitForTimeout(500);
      // 确认删除（如果有弹窗）
      const confirmDel = page.locator('.ant-popconfirm button.ant-btn-primary, .ant-modal-confirm button.ant-btn-primary').first();
      if (await confirmDel.count() > 0) {
        await confirmDel.click();
        console.log('  已确认删除');
      }
      await page.waitForTimeout(1000);
    }
    await page.screenshot({ path: path.join(__dirname, 'debug-after-delete.png'), fullPage: true });

    // 用底部「小程序」按钮新增
    console.log('  点击底部「小程序」按钮...');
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
    console.log('  已点击底部「小程序」按钮');
    await page.waitForTimeout(2000);

    // 「素材库」弹窗 - 等待新 modal 出现
    console.log('  素材库：选择素材分组...');
    await page.waitForSelector('.ant-modal', { timeout: 10000 }).catch(() => null);
    await page.waitForTimeout(1000);

    // 素材库应该是最新的 modal
    const materialModal = page.locator('.ant-modal').last();
    await page.screenshot({ path: path.join(__dirname, 'debug-material.png'), fullPage: true });

    // 素材分组下拉：选「百科-会员」
    // 从截图看素材库有：上传人企微昵称、上传人ldap、素材类型(请选择)、素材分组(请选择素材分组)
    // 素材分组是包含「请选择素材分组」文字的那个 select，通常是最后一个
    // 用 label 文字「素材分组」来精确定位
    console.log('  定位素材分组下拉...');

    // 方式1: 找「素材分组：」label 旁边的 select
    let groupSelectClicked = false;
    const groupSelectResult = await materialModal.evaluate(() => {
      // 找包含「素材分组」文字的 label 或文本节点
      const allEls = document.querySelectorAll('.ant-modal:last-child *');
      for (const el of allEls) {
        const text = el.textContent?.trim();
        if (text === '素材分组：' || text === '素材分组') {
          // 找它同级或父级的 ant-select
          let parent = el.parentElement;
          for (let d = 0; d < 5 && parent; d++) {
            const sel = parent.querySelector('.ant-select');
            if (sel) {
              sel.querySelector('.ant-select-selector')?.click() || sel.click();
              return 'label-click';
            }
            // 也看看下一个兄弟
            const next = parent.nextElementSibling;
            if (next) {
              const sel2 = next.querySelector('.ant-select') || (next.classList.contains('ant-select') ? next : null);
              if (sel2) {
                sel2.querySelector('.ant-select-selector')?.click() || sel2.click();
                return 'sibling-click';
              }
            }
            parent = parent.parentElement;
          }
        }
      }
      return null;
    });

    if (groupSelectResult) {
      groupSelectClicked = true;
      console.log(`  素材分组 select 已点击(${groupSelectResult})`);
    }

    // 方式2: 找包含「请选择素材分组」的 select
    if (!groupSelectClicked) {
      const selWithPlaceholder = materialModal.locator('.ant-select').filter({ hasText: '请选择素材分组' }).first();
      if (await selWithPlaceholder.count() > 0) {
        await selWithPlaceholder.click();
        groupSelectClicked = true;
        console.log('  素材分组 select 已点击(placeholder)');
      }
    }

    // 方式3: 素材分组一般是最后一个 select
    if (!groupSelectClicked) {
      const allSelects = materialModal.locator('.ant-select');
      const selectCount = await allSelects.count();
      console.log(`  素材库中 ant-select 数量: ${selectCount}`);
      if (selectCount > 0) {
        await allSelects.last().click();
        groupSelectClicked = true;
        console.log('  素材分组 select 已点击(last)');
      }
    }
    await page.waitForTimeout(800);

    // 选「百科-会员」
    const groupOption = page.locator('.ant-select-item-option').filter({ hasText: '百科-会员' });
    if (await groupOption.count() > 0) {
      await groupOption.first().click();
      console.log('  素材分组: 已选「百科-会员」');
    } else {
      // 列出所有可选项供调试
      const opts = await page.locator('.ant-select-item-option').evaluateAll(els =>
        els.filter(e => e.offsetParent !== null).map(e => e.textContent?.trim()).slice(0, 20)
      );
      console.log(`  素材分组可选项: ${JSON.stringify(opts)}`);
      // 尝试搜索输入
      await page.keyboard.type('百科', { delay: 100 });
      await page.waitForTimeout(500);
      const filteredOpt = page.locator('.ant-select-item-option').filter({ hasText: '百科-会员' });
      if (await filteredOpt.count() > 0) {
        await filteredOpt.first().click();
        console.log('  素材分组: 搜索后选中「百科-会员」');
      }
    }
    await page.waitForTimeout(500);

    // 点击查询
    const materialQueryBtn = materialModal.locator('button').filter({ hasText: /查\s*询/ }).first();
    if (await materialQueryBtn.count() > 0) {
      await materialQueryBtn.click();
      console.log('  素材库查询已点击');
    }
    await page.waitForTimeout(3000);

    // 选择备注为「百科社群周X」的卡片
    const targetRemark = `百科社群周${weekday}`;
    console.log(`  查找备注: ${targetRemark}`);
    await page.screenshot({ path: path.join(__dirname, 'debug-material-list.png'), fullPage: true });

    // 素材库是卡片形式，每张卡片有 [备注] xxx 标签
    // 卡片一排3个，可能需要滚动才能看到周五
    // 先滚动素材库内容区域，让所有卡片加载出来
    await materialModal.evaluate((remark) => {
      // 滚动素材库的内容区域
      const body = document.querySelector('.ant-modal:last-child .ant-modal-body');
      if (body) {
        // 先找目标卡片的位置，滚动到它
        const allEls = body.querySelectorAll('*');
        for (const el of allEls) {
          const text = el.textContent?.trim() || '';
          if (text === `[备注] ${remark}` || text === remark) {
            el.scrollIntoView({ block: 'center' });
            return;
          }
        }
        // 如果没找到，滚动到底
        body.scrollTop = body.scrollHeight;
      }
    }, targetRemark);
    await page.waitForTimeout(1000);

    // 现在找到目标卡片并点击
    // 从截图看，备注标签格式是 「[备注] 百科社群周一」
    let remarkFound = false;

    // 找包含「[备注] 百科社群周五」文本的元素，然后点击它的卡片容器
    const remarkTag = materialModal.locator(`text=[备注] ${targetRemark}`).first();
    if (await remarkTag.count() > 0) {
      // 点击备注标签本身或其所在的卡片
      await remarkTag.scrollIntoViewIfNeeded();
      await page.waitForTimeout(300);
      // 点击卡片（备注标签的父级容器）
      await remarkTag.click();
      remarkFound = true;
      console.log(`  已点击「[备注] ${targetRemark}」标签`);
    }

    // 备选：用 evaluate 更精确地点击卡片
    if (!remarkFound) {
      remarkFound = await page.evaluate((remark) => {
        const modal = document.querySelector('.ant-modal:last-child');
        if (!modal) return false;
        // 找「[备注] xxx」标签
        const spans = modal.querySelectorAll('span, div, p');
        for (const span of spans) {
          const text = span.textContent?.trim();
          if (text === `[备注] ${remark}` || text === `[备注]${remark}`) {
            // 滚动到可见
            span.scrollIntoView({ block: 'center' });
            // 点击整个卡片区域
            const card = span.closest('.ant-col, [class*="card"], [class*="Card"]') || span.parentElement?.parentElement;
            if (card) card.click();
            else span.click();
            return true;
          }
        }
        return false;
      }, targetRemark);
      if (remarkFound) console.log(`  已选择「${targetRemark}」(evaluate)`);
    }

    if (!remarkFound) {
      console.log(`  [WARN] 未找到「${targetRemark}」卡片`);
      // 列出所有可见的备注标签
      const allRemarks = await materialModal.evaluate(() => {
        const modal = document.querySelector('.ant-modal:last-child');
        if (!modal) return [];
        const spans = modal.querySelectorAll('span, div');
        return Array.from(spans)
          .filter(s => s.textContent?.trim().startsWith('[备注]'))
          .map(s => s.textContent.trim());
      });
      console.log(`  可见备注: ${JSON.stringify(allRemarks)}`);
      await page.screenshot({ path: path.join(__dirname, 'debug-material-notfound.png'), fullPage: true });
    }
    await page.waitForTimeout(1000);
    await page.screenshot({ path: path.join(__dirname, 'debug-material-selected.png'), fullPage: true });

    // 点击「导入」
    const importBtn = materialModal.locator('button').filter({ hasText: /导\s*入/ }).first();
    if (await importBtn.count() > 0) {
      await importBtn.click();
      console.log('  已点击导入');
    } else {
      // evaluate 备选
      await page.evaluate(() => {
        const modals = document.querySelectorAll('.ant-modal');
        const modal = modals[modals.length - 1];
        if (!modal) return;
        const btns = modal.querySelectorAll('button');
        for (const btn of btns) {
          if (/导\s*入/.test(btn.textContent?.trim())) {
            btn.click();
            return;
          }
        }
      });
      console.log('  已点击导入(evaluate)');
    }
    await page.waitForTimeout(2000);

    // ========== 7d. 修改发送日期和时间（固定12:00） ==========
    const year = new Date().getFullYear();
    const dateFull = `${year}-${String(targetMonth).padStart(2, '0')}-${String(targetDay).padStart(2, '0')}`;
    console.log(`\n[9] 修改发送时间: ${dateFull} 12:00:00...`);

    await page.waitForTimeout(1000);

    // 先选「定时」单选按钮
    const timingRadio = page.locator('.ant-modal').last().locator('label.ant-radio-wrapper, .ant-radio-wrapper').filter({ hasText: '定时' }).first();
    if (await timingRadio.count() > 0) {
      await timingRadio.click({ force: true });
      await page.waitForTimeout(500);
      console.log('  已选「定时」');
    }

    // 用 evaluate 在最后一个 modal 内定位 #startTime（避免多个同 id 冲突）
    const lastModal = page.locator('.ant-modal').last();
    const startTimeInput = lastModal.locator('#startTime');
    if (await startTimeInput.count() > 0) {
      await startTimeInput.click({ force: true });
      await page.waitForTimeout(500);
      await startTimeInput.fill(`${dateFull} 12:00:00`);
      console.log('  已 fill 日期时间');
      await page.waitForTimeout(500);
    } else {
      const modalPickerInput = lastModal.locator('.ant-picker input').first();
      if (await modalPickerInput.count() > 0) {
        await modalPickerInput.click({ force: true });
        await page.waitForTimeout(500);
        await modalPickerInput.fill(`${dateFull} 12:00:00`);
        console.log('  已 fill 日期时间(fallback)');
        await page.waitForTimeout(500);
      }
    }

    // 按回车确认
    await page.keyboard.press('Enter');
    await page.waitForTimeout(1000);
    console.log('  已按回车确认');

    // 如果 picker 面板还开着，点确定或点外部关闭
    const pickerDropdown = page.locator('.ant-picker-dropdown:visible');
    if (await pickerDropdown.count() > 0) {
      const pickerOkBtn = pickerDropdown.locator('button').filter({ hasText: /确\s*定/ }).first();
      if (await pickerOkBtn.count() > 0) {
        await pickerOkBtn.click({ force: true });
        console.log('  日期确定按钮已点击');
      } else {
        await page.locator('.ant-modal').last().locator('.ant-modal-header').click({ force: true }).catch(() => {});
        console.log('  点击外部关闭 picker');
      }
      await page.waitForTimeout(500);
    }

    // ========== 10. 截图确认 + 提交 ==========
    console.log('\n[10] 截图确认并提交...');
    await page.screenshot({ path: path.join(__dirname, 'debug-before-submit.png'), fullPage: true });

    // 在最后一个 modal 里找「提交」按钮
    // 用 evaluate 避免被其他元素遮挡导致的 intercepted 错误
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
    if (submitted) {
      console.log('  已点击提交！');
    } else {
      // 备选: force click
      const submitBtn = page.locator('button').filter({ hasText: /提\s*交/ }).first();
      if (await submitBtn.count() > 0) {
        await submitBtn.click({ force: true });
        console.log('  已点击提交(force)！');
      } else {
        console.log('  [WARN] 未找到提交按钮');
      }
    }
    await page.waitForTimeout(2000);

    // 处理「群发二次确认」弹窗 — 点击「确认」
    await page.screenshot({ path: path.join(__dirname, `debug-qf-final-${dateStr}.png`), fullPage: true });
    const confirmed = await page.evaluate(() => {
      const btns = document.querySelectorAll('button');
      for (const btn of btns) {
        const t = btn.textContent?.trim();
        if (/^确\s*认$/.test(t) && btn.offsetParent !== null) {
          btn.click();
          return true;
        }
      }
      return false;
    });
    if (confirmed) {
      console.log('  已点击二次确认！');
    }
    await page.waitForTimeout(3000);

    // 等待所有弹窗关闭
    try {
      await page.waitForFunction(() => document.querySelectorAll('.ant-modal').length === 0, { timeout: 10000 });
      console.log('  弹窗已关闭');
    } catch {
      // 还有弹窗，再点一次确认/确定/知道了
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

    console.log(`\n  第 ${taskIdx + 1}/${TARGET_DATES.length} 完成: ${newName} (百科社群周${weekday})`);
    } // end for loop

    console.log('\n' + '='.repeat(60));
    console.log(`  全部 ${TARGET_DATES.length} 个群发任务处理完成！`);
    console.log(`  日期范围: ${TARGET_DATES[0]} ~ ${TARGET_DATES[TARGET_DATES.length - 1]}`);
    console.log('='.repeat(60));
  } catch (err) {
    console.error('执行出错:', err.message);
    await page.screenshot({ path: path.join(__dirname, 'debug-error.png'), fullPage: true }).catch(() => {});
    console.log('错误截图已保存到 debug-error.png');
    await context.close();
    process.exit(1);
  } finally {
    await context.close().catch(() => {});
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

async function fillAntInput(page, labelText, value) {
  const inputIndex = await page.evaluate((text) => {
    const labels = document.querySelectorAll('label');
    for (const label of labels) {
      if (label.textContent.trim() === text || label.textContent.trim() === text + '：') {
        let parent = label.parentElement;
        for (let d = 0; d < 10 && parent; d++) {
          if (parent.classList.contains('ant-form-item') || parent.classList.contains('ant-form-item-row')) {
            const input = parent.querySelector('input.ant-input');
            if (input) {
              return Array.from(document.querySelectorAll('input')).indexOf(input);
            }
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

async function selectAntDropdown(page, inputIndex, optionText) {
  const searchInput = page.locator('input').nth(inputIndex);
  if (await searchInput.count() === 0) return false;

  const selector = searchInput.locator('xpath=ancestor::*[contains(@class, "ant-select-selector")]').first();
  if (await selector.count() > 0) await selector.click();
  else await searchInput.click();
  await page.waitForTimeout(800);

  const option = page.locator('.ant-select-item-option').filter({ hasText: optionText });
  if (await option.count() > 0) {
    await option.first().click();
    console.log(`  已选择「${optionText}」`);
    return true;
  }
  await page.keyboard.press('Escape');
  return false;
}
