/**
 * emon 会员朋友圈任务自动化脚本
 * 使用：node 会员朋友圈.js 0316 0322
 *       node 会员朋友圈.js 0316        (只创建一天)
 *
 * 流程：
 *   1. 登录（持久化登录态，首次需手动登录）
 *   2. 通过菜单导航进入 客户朋友圈 页面
 *   3. 筛选查询（创建人: jianghuinanbj, 任务名称: 会员百科朋友圈）
 *   4. 找到日期最晚的任务，逐个复制
 *   5. 每次复制：修改名称日期 → 修改加好友结束时间 → 修改文案 → 删旧图上传新图 → 提交
 *
 * 数据源：石墨在线表格「推送汇总」
 *   GUID: 87XTsZVfGotoVmEt
 *   工作表: 百科私域推送
 *   E列 = 会员朋友圈文案
 *
 * 素材准备：
 *   - 素材/朋友圈/0316.jpg  (每天一张图)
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

// ========== 解析命令行参数 ==========
const args = process.argv.slice(2);
if (args.length === 0) {
  console.log('用法: node 会员朋友圈.js <起始日期> [结束日期]');
  console.log('  node 会员朋友圈.js 0316 0322   创建 0316~0322 共7天');
  console.log('  node 会员朋友圈.js 0316         只创建 0316 一天');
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

// 生成日期列表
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
if (TARGET_DATES.length === 0) {
  console.error('起始日期不能大于结束日期'); process.exit(1);
}
console.log(`目标日期: ${TARGET_DATES.join(', ')} (共${TARGET_DATES.length}天)`);

const EMON_BASE = 'https://dora.zhenguanyu.com/emon';
const HEADLESS = false;
const USER_DATA_DIR = path.join(__dirname, 'user-data');
const MATERIAL_DIR = path.join(__dirname, '素材');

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
  console.log('\n[石墨] 从石墨表格读取会员朋友圈文案...');
  console.log(`  表格: ${SHIMO_SHEET_GUID}`);
  console.log(`  工作表: ${SHIMO_SHEET_NAME}`);

  const targetSerials = new Map();
  for (const mmdd of targetDates) {
    targetSerials.set(mmddToSerial(mmdd), mmdd);
  }

  const range = `A${SHIMO_START_ROW}:H${SHIMO_START_ROW + 100}`;
  console.log(`  读取范围: ${range}`);

  const data = readShimoSheet(range);
  if (!data.values || data.values.length === 0) {
    throw new Error('石墨返回空数据');
  }

  // 列: A=日期serial, B=周几, C=会员私信, D=会员社群, E=会员朋友圈,
  //      F=小课包私信, G=小课包社群, H=小课包朋友圈
  // 同时支持 YYYY-MM-DD 字符串匹配
  const targetDateStrs = new Map();
  const year = new Date().getFullYear();
  for (const mmdd of targetDates) {
    const mm = mmdd.slice(0, 2);
    const dd = mmdd.slice(2, 4);
    targetDateStrs.set(`${year}-${mm}-${dd}`, mmdd);
    targetDateStrs.set(`${mm}-${dd}`, mmdd); // MM-DD format
  }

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
    const pengyouquan = row[4] || ''; // E列 = 会员朋友圈
    map[mmdd] = String(pengyouquan).trim();
    console.log(`  ${mmdd} → 文案: ${String(pengyouquan).trim().slice(0, 40)}...`);
  }
  return map;
}

// ========== 找图片文件 ==========
// 支持多种命名: 0316.jpg, 316.jpg, 316朋友圈.jpg, 0316朋友圈.jpg
function findImage(dateStr) {
  const dir = path.join(MATERIAL_DIR, '朋友圈');
  if (!fs.existsSync(dir)) return null;
  const exts = ['.jpg', '.jpeg', '.png'];
  // 去掉前导0的短日期: 0316 → 316
  const shortDate = dateStr.replace(/^0/, '');
  const files = fs.readdirSync(dir);
  for (const f of files) {
    const ext = path.extname(f).toLowerCase();
    if (!exts.includes(ext)) continue;
    const name = path.basename(f, path.extname(f));
    // 匹配: 0316, 316, 0316朋友圈, 316朋友圈
    if (name === dateStr || name === shortDate ||
        name === `${dateStr}朋友圈` || name === `${shortDate}朋友圈`) {
      return path.join(dir, f);
    }
  }
  return null;
}

// ========== 日期工具 ==========
function mmddToFull(mmdd) {
  const year = new Date().getFullYear();
  return `${year}-${mmdd.slice(0, 2)}-${mmdd.slice(2, 4)}`;
}

// ========== 主流程 ==========
(async () => {
  // 从石墨加载文案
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
    // ==================== 阶段一：登录 ====================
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

    // ==================== 阶段二：直接跳转到客户朋友圈 ====================
    console.log('\n[2] 跳转到客户朋友圈页面...');
    await page.goto(`${EMON_BASE}/#/Emon/customeroperate/customermoments/list`, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForSelector('input.ant-input', { timeout: 15000 }).catch(() => null);
    await page.waitForTimeout(2000);
    console.log(`  当前URL: ${await page.url()}`);

    // ==================== 阶段三：筛选查询 ====================
    console.log('\n[3] 填写筛选条件...');
    await fillAntInput(page, '创建人', 'jianghuinanbj');
    await page.waitForTimeout(500);
    await fillAntInput(page, '任务名称', '会员百科朋友圈');
    await page.waitForTimeout(500);

    console.log('[4] 点击查询...');
    const queryBtn = page.locator('button.ant-btn-primary').filter({ hasText: '查' }).first();
    await queryBtn.click();
    await page.waitForTimeout(3000);

    // ==================== 阶段四：找到日期最晚的任务 ====================
    console.log('[5] 查找日期最晚的任务...');
    await page.waitForSelector('.ant-table-tbody tr', { timeout: 10000 }).catch(() => null);
    await page.waitForTimeout(1000);

    const taskInfo = await page.evaluate(() => {
      const rows = document.querySelectorAll('.ant-table-tbody tr');
      let maxDate = '';
      let maxIndex = -1;
      let maxName = '';
      for (let i = 0; i < rows.length; i++) {
        const tds = rows[i].querySelectorAll('td');
        if (tds.length >= 2) {
          const name = tds[1].textContent.trim();
          const match = name.match(/^(\d{4})/);
          if (match && match[1] > maxDate) {
            maxDate = match[1];
            maxIndex = i;
            maxName = name;
          }
        }
      }
      return { maxDate, maxIndex, maxName, total: rows.length };
    });

    console.log(`  共 ${taskInfo.total} 条记录`);
    console.log(`  最新任务: [行${taskInfo.maxIndex + 1}] ${taskInfo.maxName} (日期: ${taskInfo.maxDate})`);

    if (!taskInfo.maxDate) {
      throw new Error('未找到任何任务');
    }

    const newDates = TARGET_DATES;
    console.log(`  将创建 ${newDates.length} 个新任务: ${newDates.join(', ')}`);

    // 检查素材是否齐全
    let missingCount = 0;
    for (const d of newDates) {
      const hasText = !!textsMap[d];
      const hasImage = !!findImage(d);
      if (!hasText || !hasImage) missingCount++;
      console.log(`    ${d}: 文案=${hasText ? '✓' : '✗'} 图片=${hasImage ? '✓' : '✗'}`);
    }
    if (missingCount > 0) {
      console.log(`\n  [WARN] 有 ${missingCount} 天素材不齐全，缺失的日期将跳过`);
    }

    // ==================== 阶段五：逐个复制并配置 ====================
    for (let taskIdx = 0; taskIdx < newDates.length; taskIdx++) {
      const newDateStr = newDates[taskIdx];
      const newDateFull = mmddToFull(newDateStr);
      const targetMonth = parseInt(newDateStr.slice(0, 2), 10);
      const targetDay = parseInt(newDateStr.slice(2, 4), 10);
      const textContent = textsMap[newDateStr] || '';
      const imagePath = findImage(newDateStr);

      console.log(`\n${'='.repeat(60)}`);
      console.log(`  处理第 ${taskIdx + 1}/${newDates.length}: ${newDateStr} (${newDateFull})`);
      console.log(`${'='.repeat(60)}`);

      if (!textContent) {
        console.log(`  [WARN] 日期 ${newDateStr} 无文案，跳过`);
        continue;
      }
      if (!imagePath) {
        console.log(`  [WARN] 日期 ${newDateStr} 无图片，跳过`);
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

      // --- 找到最新日期的行并点击复制 ---
      // 每次复制后列表会刷新，新复制的可能变成最新，所以找原始 maxDate 的行
      const sourceRowName = taskInfo.maxName;
      const currentRowIdx = await page.evaluate((targetName) => {
        const rows = document.querySelectorAll('.ant-table-tbody tr');
        for (let i = 0; i < rows.length; i++) {
          const tds = rows[i].querySelectorAll('td');
          if (tds.length >= 2 && tds[1].textContent.trim() === targetName) {
            return i;
          }
        }
        return -1;
      }, sourceRowName);

      if (currentRowIdx < 0) {
        console.log(`  [WARN] 未找到行「${sourceRowName}」，跳过`);
        continue;
      }

      console.log(`\n  [${taskIdx + 1}-A] 点击复制（行${currentRowIdx + 1}）...`);
      const allCopyBtns = page.locator('button.ant-btn-link').filter({ hasText: '复制' });
      const copyCount = await allCopyBtns.count();

      let copyClicked = false;
      if (copyCount > currentRowIdx) {
        await allCopyBtns.nth(currentRowIdx).click();
        copyClicked = true;
        console.log(`  已点击第${currentRowIdx + 1}个复制按钮`);
      }
      if (!copyClicked) {
        copyClicked = await page.evaluate((idx) => {
          const els = document.querySelectorAll('button, a, span');
          const copyEls = Array.from(els).filter(e => e.textContent.trim() === '复制' && e.offsetParent !== null);
          if (copyEls[idx]) { copyEls[idx].click(); return true; }
          return false;
        }, currentRowIdx);
      }
      if (!copyClicked) {
        console.log('  [FAIL] 未找到复制按钮，跳过');
        continue;
      }
      await page.waitForTimeout(2000);

      // ========== B: 修改任务名称 ==========
      console.log(`\n  [${taskIdx + 1}-B] 修改任务名称...`);
      // 等待抽屉出现（页面用的是 ant-drawer 而非 ant-modal）
      await page.waitForSelector('.ant-drawer-open', { timeout: 10000 }).catch(() => {});
      await page.waitForTimeout(1000);

      const drawer = page.locator('.ant-drawer-open .ant-drawer-content').last();
      const nameInput = drawer.locator('input.ant-input').first();
      const oldName = await nameInput.inputValue();
      console.log(`  原任务名称: ${oldName}`);

      const newName = oldName.replace(/^\d{4}(大促)?/, newDateStr);
      console.log(`  新任务名称: ${newName}`);
      await nameInput.click({ clickCount: 3 });
      await nameInput.fill(newName);
      await page.waitForTimeout(500);

      // ========== B2: 滚动到朋友圈设置区域 ==========
      console.log(`\n  [${taskIdx + 1}-B3] 滚动到朋友圈设置区域...`);

      await page.waitForTimeout(1000);

      // 滚动抽屉的 .ant-drawer-body 到「朋友圈设置」可见
      await page.evaluate(() => {
        const drawerBody = document.querySelector('.ant-drawer-open .ant-drawer-body');
        if (drawerBody) {
          // 找「朋友圈设置」或「发送内容」文字，滚动到可见
          const allEls = drawerBody.querySelectorAll('*');
          for (const el of allEls) {
            if (el.children.length === 0 && /朋友圈设置|发送内容/.test(el.textContent)) {
              el.scrollIntoView({ block: 'center' });
              return;
            }
          }
          // 兜底：滚动到底部
          drawerBody.scrollTop = drawerBody.scrollHeight;
        }
      });
      await page.waitForTimeout(500);

      console.log('  已滚动到朋友圈设置区域');

      // ========== C: 修改加好友时间结束日期 ==========
      console.log(`\n  [${taskIdx + 1}-C] 修改加好友时间结束日期...`);

      // 筛选条件中第一个 range picker 的结束日期改成 newDateFull 23:59:59
      const rangePickers = drawer.locator('.ant-picker-range');
      const rangeCount = await rangePickers.count();
      console.log(`  范围日期选择器数量: ${rangeCount}`);

      if (rangeCount > 0) {
        const endInput = rangePickers.first().locator('input').last();
        console.log(`  原结束日期: ${await endInput.inputValue()}`);

        // 直接输入完整日期时间（避免跨月时面板停在错误月份）
        await endInput.click();
        await page.waitForTimeout(500);
        await page.keyboard.press('Meta+a');
        await page.keyboard.type(`${newDateFull} 23:59:59`, { delay: 50 });
        await page.waitForTimeout(500);

        const rangeOkBtn = page.locator('.ant-picker-dropdown:visible button.ant-btn-primary, .ant-picker-dropdown:visible .ant-picker-ok button').first();
        if (await rangeOkBtn.count() > 0) {
          await rangeOkBtn.click();
          console.log(`  结束日期: ${await endInput.inputValue()} (已确定)`);
        } else {
          await page.keyboard.press('Enter');
          console.log(`  结束日期: ${newDateFull} 23:59:59 (Enter)`);
        }
        await page.waitForTimeout(500);

        // 关闭残留面板
        await drawer.locator('.ant-drawer-header').click();
        await page.waitForTimeout(300);
      } else {
        console.log('  [WARN] 未找到范围日期选择器');
      }

      // ========== D: 删除旧图片并上传新图片（先于文案，避免文案操作切换到文本模式） ==========
      console.log(`\n  [${taskIdx + 1}-E] 删除旧图片并上传新图片...`);
      console.log(`  图片路径: ${imagePath}`);

      // 滚动到图片区域
      await page.evaluate(() => {
        const drawerBody = document.querySelector('.ant-drawer-open .ant-drawer-body');
        if (!drawerBody) return;
        const allEls = drawerBody.querySelectorAll('*');
        for (const el of allEls) {
          if (el.children.length === 0 && el.textContent.trim() === '上传图片') {
            el.scrollIntoView({ block: 'center' });
            return;
          }
        }
      });
      await page.waitForTimeout(500);

      // 删除所有旧图片：用 evaluate 强制显示操作按钮再点击删除
      let deletedCount = 0;
      for (let imgTry = 0; imgTry < 5; imgTry++) {
        const hasItem = await drawer.locator('.ant-upload-list-item-done').count();
        if (hasItem === 0) break;

        // 强制让 actions 层可见并点击删除按钮
        const deleted = await page.evaluate(() => {
          const dc = document.querySelector('.ant-drawer-open .ant-drawer-content');
          if (!dc) return false;
          const item = dc.querySelector('.ant-upload-list-item-done');
          if (!item) return false;
          // 强制显示 actions 覆盖层
          const actions = item.querySelector('.ant-upload-list-item-actions');
          if (actions) actions.style.opacity = '1';
          // 点击删除按钮
          const delBtn = item.querySelector('.ant-upload-list-item-card-actions-btn, button[title*="删除"]');
          if (delBtn) { delBtn.click(); return true; }
          // 兜底：找 anticon-delete
          const delIcon = item.querySelector('.anticon-delete');
          if (delIcon) { delIcon.click(); return true; }
          return false;
        });

        if (deleted) {
          deletedCount++;
          await page.waitForTimeout(800);
        } else {
          break;
        }
      }
      console.log(`  已删除 ${deletedCount} 张旧图片`);

      // 上传新图片
      const fileInput = drawer.locator('input[type="file"]').first();
      if (await fileInput.count() > 0) {
        await fileInput.setInputFiles(imagePath);
        console.log('  新图片已上传');
      } else {
        const globalFileInput = page.locator('input[type="file"]').last();
        if (await globalFileInput.count() > 0) {
          await globalFileInput.setInputFiles(imagePath);
          console.log('  新图片已上传(全局input)');
        } else {
          console.log('  [WARN] 未找到文件上传 input');
        }
      }
      await page.waitForTimeout(2000);

      // ========== E: 修改发送内容文案 ==========
      console.log(`\n  [${taskIdx + 1}-E] 修改发送内容文案...`);

      // 滚动到「发送内容」区域
      await page.evaluate(() => {
        const drawerBody = document.querySelector('.ant-drawer-open .ant-drawer-body');
        if (!drawerBody) return;
        const allEls = drawerBody.querySelectorAll('*');
        for (const el of allEls) {
          if (el.children.length === 0 && /发送内容/.test(el.textContent.trim())) {
            el.scrollIntoView({ block: 'center' });
            return;
          }
        }
      });
      await page.waitForTimeout(800);

      // 用 focus + 全选 + execCommand('insertText') 设置文案（正确触发 React onChange，支持 emoji）
      const mainTextarea = drawer.locator('textarea#snsContent_text_content');
      if (await mainTextarea.count() > 0) {
        await mainTextarea.click();
        await page.keyboard.press('Meta+a');
        await page.waitForTimeout(200);
        await page.evaluate((text) => {
          document.execCommand('insertText', false, text);
        }, textContent);
        console.log(`  文案: replaced via execCommand`);
      } else {
        // 兜底：找 drawer 内第一个可见 textarea
        const fallbackTa = drawer.locator('textarea').first();
        if (await fallbackTa.count() > 0) {
          await fallbackTa.click();
          await page.keyboard.press('Meta+a');
          await page.waitForTimeout(200);
          await page.evaluate((text) => {
            document.execCommand('insertText', false, text);
          }, textContent);
          console.log(`  文案: replaced via execCommand (fallback)`);
        } else {
          console.log(`  文案: not found`);
        }
      }

      await page.waitForTimeout(500);

      // ========== F: 修改发送日期（发布时间） ==========
      console.log(`\n  [${taskIdx + 1}-F] 修改发送日期...`);

      // 滚动到发布时间区域
      await page.evaluate(() => {
        const drawerBody = document.querySelector('.ant-drawer-open .ant-drawer-body');
        if (!drawerBody) return;
        const allEls = drawerBody.querySelectorAll('*');
        for (const el of allEls) {
          if (el.children.length === 0 && /发布时间/.test(el.textContent.trim())) {
            el.scrollIntoView({ block: 'center' });
            return;
          }
        }
      });
      await page.waitForTimeout(500);

      // 找非 range 的日期选择器（发布时间），直接清除并输入目标日期时间
      const sendDatePicker = drawer.locator('.ant-picker:not(.ant-picker-range) input').first();
      const pickerCount = await sendDatePicker.count();
      console.log(`  发送日期选择器数量: ${pickerCount}`);

      if (pickerCount > 0) {
        await sendDatePicker.click();
        await page.waitForTimeout(500);
        await page.keyboard.press('Meta+a');
        await page.keyboard.type(`${newDateFull} 12:00:00`, { delay: 50 });
        await page.waitForTimeout(500);

        // 点击面板里的「确 定」
        const dateOkBtn = page.locator('.ant-picker-dropdown:visible .ant-picker-ok button, .ant-picker-dropdown:visible button.ant-btn-primary').first();
        if (await dateOkBtn.count() > 0) {
          await dateOkBtn.click();
          console.log(`  发布时间已改为: ${newDateFull} 12:00:00`);
        } else {
          await page.keyboard.press('Enter');
          console.log(`  发布时间已改为: ${newDateFull} 12:00:00 (Enter)`);
        }
        await page.waitForTimeout(500);
      } else {
        console.log('  [WARN] 未找到发送日期选择器');
      }

      // ========== G: 提交 ==========
      console.log(`\n  [${taskIdx + 1}-G] 提交...`);

      // 滚动到文案区域截图验证
      await page.evaluate(() => {
        const drawerBody = document.querySelector('.ant-drawer-open .ant-drawer-body');
        if (!drawerBody) return;
        const ta = drawerBody.querySelector('textarea#snsContent_text_content');
        if (ta) ta.scrollIntoView({ block: 'center' });
      });
      await page.waitForTimeout(300);
      await page.screenshot({ path: path.join(__dirname, `debug-pyq-text-${newDateStr}.png`) });

      // 打印 textarea 实际值用于验证
      const actualText = await page.evaluate(() => {
        const ta = document.querySelector('.ant-drawer-open textarea#snsContent_text_content');
        return ta ? ta.value : '(not found)';
      });
      console.log(`  文案实际值:\n${actualText}`);

      // 滚动到底部截图
      await page.evaluate(() => {
        const drawerBody = document.querySelector('.ant-drawer-open .ant-drawer-body');
        if (drawerBody) drawerBody.scrollTop = drawerBody.scrollHeight;
      });
      await page.waitForTimeout(300);
      await page.screenshot({ path: path.join(__dirname, `debug-pyq-before-submit-${newDateStr}.png`) });

      // 在抽屉底部找确认按钮（按钮文字可能是「确 认」有空格）
      const submitBtn = drawer.locator('button.ant-btn-primary').filter({ hasText: /确\s*认|确\s*定|提\s*交/ }).last();
      if (await submitBtn.count() > 0) {
        await submitBtn.click();
        console.log('  已点击确认按钮');
      } else {
        console.log('  [WARN] 未找到确认按钮');
      }
      await page.waitForTimeout(2000);

      // 处理二次确认弹窗（二次确认可能用的是 ant-modal）
      const confirmDialog = page.locator('.ant-modal-confirm, .ant-modal').filter({ hasText: '确认' });
      if (await confirmDialog.count() > 0) {
        const confirmOk = confirmDialog.locator('button.ant-btn-primary').first();
        if (await confirmOk.count() > 0) {
          await confirmOk.click();
          console.log('  二次确认已点击');
        }
      }
      await page.waitForTimeout(3000);

      // 等待抽屉关闭
      try {
        await page.waitForFunction(() => !document.querySelector('.ant-drawer-open'), { timeout: 10000 });
        console.log('  抽屉已关闭');
      } catch {
        console.log('  [WARN] 抽屉未自动关闭，尝试点击确认...');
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

      console.log(`\n  第 ${taskIdx + 1}/${newDates.length} 完成: ${newName}`);
    }

    // ==================== 全部完成 ====================
    console.log('\n' + '='.repeat(60));
    console.log(`  全部 ${newDates.length} 个朋友圈任务处理完成！`);
    console.log(`  日期范围: ${newDates[0]} ~ ${newDates[newDates.length - 1]}`);
    console.log('='.repeat(60));
  } catch (err) {
    console.error('执行出错:', err.message);
    await page.screenshot({ path: path.join(__dirname, 'debug-pyq-error.png'), fullPage: true }).catch(() => {});
    console.log('错误截图已保存到 debug-pyq-error.png');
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
