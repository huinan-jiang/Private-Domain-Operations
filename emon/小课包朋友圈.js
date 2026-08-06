/**
 * emon 小课包朋友圈任务自动化脚本
 * 使用：node 小课包朋友圈.js 0323 0329
 *       node 小课包朋友圈.js 0323        (只创建一天)
 *
 * 流程：
 *   1. 登录（持久化登录态）
 *   2. 从石墨表格读取小课包朋友圈文案和主题
 *   3. 对每一天：导航到客户朋友圈页面 → 搜索主题名 → 复制最新任务
 *      → 改名称日期 → 改加好友结束时间 → 删旧图上传新图 → 改文案 → 提交
 *   （发布时间不用改，复制过来就是 19:00）
 *
 * 数据源：石墨在线表格「推送汇总」
 *   GUID: 87XTsZVfGotoVmEt
 *   工作表: 百科私域推送
 *   H列 = 小课包朋友圈文案
 *
 * 素材准备：
 *   - 素材/小课包朋友圈/主题·百科朋友圈.jpg  (每个主题一张图)
 */

const { chromium } = require('playwright');
const { execSync } = require('child_process');
const path = require('path');
const fs = require('fs');

const EMON_BASE = 'https://dora.zhenguanyu.com/emon';
const PYQ_URL = `${EMON_BASE}/#/Emon/customeroperate/customermoments/list`;

const HEADLESS = process.env.HEADLESS === '1';
const USER_DATA_DIR = path.join(__dirname, 'user-data');
const MATERIAL_DIR = path.join(__dirname, '素材');

// ========== 石墨配置 ==========
const SHIMO_MANAGER_DIR = '/Users/kanyun/Downloads/开发相关/shimo-manager';
const SHIMO_SHEET_GUID = 'kyY7v4WpxbRzf6xR';
const SHIMO_SHEET_NAME = '百科私域推送';
const SHIMO_START_ROW = 211;

// 14个已知小课包主题
const KNOWN_THEMES = [
  '蘑菇', '火星', '月球', '钟表', '建筑里的神兽', '有毒生物',
  '伪装大师', '非洲动物', '故宫', '敦煌', '钱币', '四大发明', '极地动物', '长江黄河'
];

// ========== 解析命令行参数 ==========
const args = process.argv.slice(2);
if (args.length === 0) {
  console.log('用法: node 小课包朋友圈.js <起始日期> [结束日期]');
  console.log('  node 小课包朋友圈.js 0323 0329   创建 0323~0329 共7天');
  console.log('  node 小课包朋友圈.js 0323         只创建 0323 一天');
  process.exit(1);
}

function parseMmdd(s) {
  const mm = parseInt(s.slice(0, 2), 10);
  const dd = parseInt(s.slice(2, 4), 10);
  if (mm < 1 || mm > 12 || dd < 1 || dd > 31) return null;
  return s;
}

function generateDateRange(start, end) {
  const dates = [];
  const year = new Date().getFullYear();
  const sm = parseInt(start.slice(0, 2), 10), sd = parseInt(start.slice(2, 4), 10);
  const em = parseInt(end.slice(0, 2), 10), ed = parseInt(end.slice(2, 4), 10);
  let cur = new Date(year, sm - 1, sd);
  const last = new Date(year, em - 1, ed);
  while (cur <= last) {
    const mm = String(cur.getMonth() + 1).padStart(2, '0');
    const dd = String(cur.getDate()).padStart(2, '0');
    dates.push(`${mm}${dd}`);
    cur.setDate(cur.getDate() + 1);
  }
  return dates;
}

const startDate = parseMmdd(args[0]);
if (!startDate) { console.error(`无效的日期: ${args[0]}`); process.exit(1); }
const endDate = args[1] ? parseMmdd(args[1]) : startDate;
if (!endDate) { console.error(`无效的日期: ${args[1]}`); process.exit(1); }
const TARGET_DATES = generateDateRange(startDate, endDate);
console.log(`目标日期: ${TARGET_DATES.join(', ')}`);

function mmddToFull(mmdd) {
  const year = new Date().getFullYear();
  return `${year}-${mmdd.slice(0, 2)}-${mmdd.slice(2, 4)}`;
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

function detectTheme(text) {
  if (!text) return null;
  for (const theme of KNOWN_THEMES) {
    if (text.includes(theme)) return theme;
  }
  if (text.includes('神兽') || text.includes('建筑')) return '建筑里的神兽';
  if (text.includes('伪装') || text.includes('隐身')) return '伪装大师';
  if (text.includes('有毒') || text.includes('毒物') || text.includes('毒术')) return '有毒生物';
  if (text.includes('非洲')) return '非洲动物';
  if (text.includes('极地')) return '极地动物';
  if (text.includes('长江') || text.includes('黄河')) return '长江黄河';
  if (text.includes('四大') || text.includes('发明')) return '四大发明';
  if (text.includes('钱') || text.includes('货币')) return '钱币';
  return null;
}

function loadXiaokePush(targetDates) {
  console.log('\n[石墨] 从石墨表格读取小课包朋友圈文案...');
  console.log(`  表格: ${SHIMO_SHEET_GUID}`);
  console.log(`  工作表: ${SHIMO_SHEET_NAME}`);

  // 构建两种匹配方式：序列号 和 字符串日期
  const targetSerials = new Map();
  const targetDateStrs = new Map();
  for (const mmdd of targetDates) {
    targetSerials.set(mmddToSerial(mmdd), mmdd);
    const year = new Date().getFullYear();
    const fullDate = `${year}-${mmdd.slice(0, 2)}-${mmdd.slice(2, 4)}`;
    targetDateStrs.set(fullDate, mmdd);
    targetDateStrs.set(`${mmdd.slice(0, 2)}-${mmdd.slice(2, 4)}`, mmdd); // MM-DD 格式
  }
  console.log(`  目标序列号: ${[...targetSerials.keys()].join(', ')}`);
  console.log(`  目标日期串: ${[...targetDateStrs.keys()].join(', ')}`);

  const range = `A${SHIMO_START_ROW}:H${SHIMO_START_ROW + 140}`;
  console.log(`  读取范围: ${range}`);

  const data = readShimoSheet(range);
  if (!data.values || data.values.length === 0) {
    throw new Error('石墨返回空数据');
  }

  // 表格列: A=日期serial或字符串, B=周几, C=会员私信, D=会员社群, E=会员朋友圈,
  //          F=小课包私信, G=小课包社群, H=小课包朋友圈
  const results = new Map();
  for (const row of data.values) {
    const cellA = row[0];
    let mmdd = null;
    if (typeof cellA === 'number' && targetSerials.has(cellA)) {
      mmdd = targetSerials.get(cellA);
    } else if (typeof cellA === 'string' && targetDateStrs.has(cellA)) {
      mmdd = targetDateStrs.get(cellA);
    }
    if (!mmdd) continue;
    const pyq = row[7] || '';   // H列 = 小课包朋友圈
    const sixin = row[5] || ''; // F列 = 小课包私信（含主题名）
    const shequn = row[6] || ''; // G列 = 小课包社群

    // 识别主题：优先从F列提取，其次从H列、G列匹配
    let theme = null;
    if (sixin) theme = detectTheme(String(sixin).replace('裂变', ''));
    if (!theme && pyq) theme = detectTheme(String(pyq));
    if (!theme && shequn) theme = detectTheme(String(shequn));

    if (!theme) {
      console.log(`  [WARN] ${mmdd} 无法识别主题，朋友圈文案前50字: ${String(pyq).slice(0, 50)}`);
    }

    results.set(mmdd, {
      theme: theme || '未知',
      pyq: String(pyq).trim(),
    });
  }

  const pushData = [];
  for (const mmdd of targetDates) {
    if (results.has(mmdd)) {
      const r = results.get(mmdd);
      pushData.push(r);
      console.log(`  ${mmdd} → 主题: ${r.theme}, 文案: ${r.pyq.slice(0, 40)}...`);
    } else {
      console.error(`  [ERROR] ${mmdd} 在石墨中未找到数据`);
      pushData.push({ theme: null, pyq: '' });
    }
  }

  return pushData;
}

// ========== 找朋友圈图片 ==========
function findImage(theme) {
  const dir = path.join(MATERIAL_DIR, '小课包朋友圈');
  if (!fs.existsSync(dir)) return null;
  const exts = ['.jpg', '.jpeg', '.png'];
  const files = fs.readdirSync(dir);
  for (const f of files) {
    const ext = path.extname(f).toLowerCase();
    if (!exts.includes(ext)) continue;
    const name = path.basename(f, path.extname(f));
    // 匹配: 主题·百科朋友圈 或 主题-百科朋友圈
    if (name === `${theme}·百科朋友圈` || name === `${theme}-百科朋友圈` || name === theme) {
      return path.join(dir, f);
    }
  }
  return null;
}

// ========== 主流程 ==========
(async () => {
  const pushData = loadXiaokePush(TARGET_DATES);
  if (pushData.length < TARGET_DATES.length) {
    console.error(`[ERROR] 推送数据只有 ${pushData.length} 天，目标日期有 ${TARGET_DATES.length} 天`);
    process.exit(1);
  }

  // 打印计划并检查素材
  console.log('\n配置计划:');
  let missingCount = 0;
  for (let i = 0; i < TARGET_DATES.length; i++) {
    const { theme, pyq } = pushData[i];
    const hasText = !!pyq;
    const hasImage = !!findImage(theme);
    if (!hasText || !hasImage) missingCount++;
    console.log(`  ${TARGET_DATES[i]} → 主题: ${theme}, 文案=${hasText ? '✓' : '✗'}, 图片=${hasImage ? '✓' : '✗'}`);
  }
  if (missingCount > 0) {
    console.log(`\n  [WARN] 有 ${missingCount} 天素材不齐全，缺失的日期将跳过`);
  }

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

    // ========== 逐天配置 ==========
    for (let dayIdx = 0; dayIdx < TARGET_DATES.length; dayIdx++) {
      const dateStr = TARGET_DATES[dayIdx];
      const { theme, pyq: TEXT_CONTENT } = pushData[dayIdx];
      const dateFull = mmddToFull(dateStr);
      const targetMonth = parseInt(dateStr.slice(0, 2), 10);
      const targetDay = parseInt(dateStr.slice(2, 4), 10);
      const imagePath = findImage(theme);

      console.log(`\n${'='.repeat(60)}`);
      console.log(`  第 ${dayIdx + 1}/${TARGET_DATES.length} 天: ${dateStr} 【${theme}】`);
      console.log(`${'='.repeat(60)}`);

      if (!TEXT_CONTENT) {
        console.log(`  [WARN] 主题「${theme}」无朋友圈文案，跳过`);
        continue;
      }
      if (!imagePath) {
        console.log(`  [WARN] 主题「${theme}」无朋友圈图片，跳过`);
        continue;
      }

      // ========== 2. 导航到客户朋友圈页面 ==========
      console.log('\n  [A] 导航到客户朋友圈页面...');
      await page.goto(PYQ_URL, { waitUntil: 'domcontentloaded', timeout: 15000 }).catch(() => {});
      await page.waitForTimeout(3000);
      if (!(await page.url()).includes('customermoments')) {
        await page.evaluate((u) => { window.location.href = u; }, PYQ_URL);
        await page.waitForTimeout(3000);
      }
      await page.waitForSelector('input.ant-input', { timeout: 15000 }).catch(() => null);
      await page.waitForTimeout(1000);

      // ========== 3. 搜索对应主题的朋友圈任务（用已完成的模板） ==========
      const templateSearch = '敦煌'; // 用已执行完的任务做模板
      console.log(`\n  [B] 搜索模板「${templateSearch}」(实际主题: ${theme})...`);
      await fillAntInput(page, '创建人', 'jianghuinanbj');
      await page.waitForTimeout(500);
      await fillAntInput(page, '任务名称', templateSearch);
      await page.waitForTimeout(500);

      // 点击查询
      const queryBtn = page.locator('button.ant-btn-primary').filter({ hasText: '查' }).first();
      await queryBtn.click();
      await page.waitForTimeout(3000);
      await page.waitForSelector('.ant-table-tbody tr', { timeout: 10000 }).catch(() => null);
      await page.waitForTimeout(1000);

      // 找到第一条（最新的）
      const firstRowInfo = await page.evaluate(() => {
        const rows = document.querySelectorAll('.ant-table-tbody tr');
        if (rows.length === 0) return null;
        const tds = rows[0].querySelectorAll('td');
        return tds.length >= 2 ? { name: tds[1].textContent.trim(), total: rows.length } : null;
      });

      if (!firstRowInfo) {
        console.log(`  [WARN] 未找到「${theme}」的朋友圈任务，跳过`);
        continue;
      }
      console.log(`  找到 ${firstRowInfo.total} 条，最新: ${firstRowInfo.name}`);

      // ========== 4. 点击复制 ==========
      console.log('\n  [C] 点击复制...');
      const copyBtn = page.locator('button.ant-btn-link').filter({ hasText: '复制' }).first();
      if (await copyBtn.count() > 0) {
        await copyBtn.click();
        console.log('  已点击复制');
      } else {
        console.log('  [WARN] 未找到复制按钮，跳过');
        continue;
      }
      await page.waitForTimeout(2000);

      // ========== 5. 修改任务名称 ==========
      console.log(`\n  [D] 修改任务名称...`);
      await page.waitForSelector('.ant-drawer-open', { timeout: 10000 }).catch(() => {});
      await page.waitForTimeout(1000);

      const drawer = page.locator('.ant-drawer-open .ant-drawer-content').last();
      const nameInput = drawer.locator('input.ant-input').first();
      const oldName = await nameInput.inputValue();
      console.log(`  原名称: ${oldName}`);

      let newName = oldName.replace(/^\d{4}/, dateStr);
      // 替换模板主题名为实际主题名
      if (newName.includes(templateSearch) && templateSearch !== theme) {
        newName = newName.replace(templateSearch, theme);
      }
      console.log(`  新名称: ${newName}`);
      await nameInput.click({ clickCount: 3 });
      await nameInput.fill(newName);
      await page.waitForTimeout(500);

      // ========== 6. 滚动到朋友圈设置区域 ==========
      console.log(`\n  [E] 滚动到朋友圈设置区域...`);
      await page.waitForTimeout(1000);

      await page.evaluate(() => {
        const drawerBody = document.querySelector('.ant-drawer-open .ant-drawer-body');
        if (drawerBody) {
          const allEls = drawerBody.querySelectorAll('*');
          for (const el of allEls) {
            if (el.children.length === 0 && /朋友圈设置|发送内容/.test(el.textContent)) {
              el.scrollIntoView({ block: 'center' });
              return;
            }
          }
          drawerBody.scrollTop = drawerBody.scrollHeight;
        }
      });
      await page.waitForTimeout(500);

      // ========== 7. 修改加好友时间结束日期 ==========
      console.log(`\n  [F] 修改加好友时间结束日期...`);

      const rangePickers = drawer.locator('.ant-picker-range');
      const rangeCount = await rangePickers.count();
      console.log(`  范围日期选择器数量: ${rangeCount}`);

      if (rangeCount > 0) {
        const endInput = rangePickers.first().locator('input').last();
        const oldEndDate = await endInput.inputValue();
        console.log(`  原结束日期: ${oldEndDate}`);

        await endInput.click();
        await page.waitForTimeout(1000);

        // 翻月：比较面板当前月份和目标月份，需要时点"下一月"
        const oldMonth = oldEndDate ? parseInt(oldEndDate.split('-')[1], 10) : 0;
        let monthsToAdvance = targetMonth - oldMonth;
        if (monthsToAdvance < 0) monthsToAdvance += 12;
        for (let m = 0; m < monthsToAdvance; m++) {
          const nextBtn = page.locator('.ant-picker-dropdown:visible .ant-picker-header-next-btn').last();
          if (await nextBtn.count() > 0) {
            await nextBtn.click();
            console.log(`  翻到下一月 (${m + 1}/${monthsToAdvance})`);
            await page.waitForTimeout(500);
          }
        }

        const targetDayCell = page.locator('.ant-picker-dropdown:visible .ant-picker-cell-in-view .ant-picker-cell-inner').filter({ hasText: new RegExp(`^${targetDay}$`) }).first();
        if (await targetDayCell.count() > 0) {
          await targetDayCell.click();
          console.log(`  已点击日期: ${targetMonth}月${targetDay}号`);
          await page.waitForTimeout(500);
        } else {
          console.log(`  [WARN] 未找到日期 ${targetDay}`);
        }

        const rangeOkBtn = page.locator('.ant-picker-dropdown:visible button.ant-btn-primary, .ant-picker-dropdown:visible .ant-picker-ok button').first();
        if (await rangeOkBtn.count() > 0) {
          await rangeOkBtn.click();
          console.log(`  结束日期: ${await endInput.inputValue()} (已确定)`);
        }
        await page.waitForTimeout(500);

        // 关闭残留面板
        await drawer.locator('.ant-drawer-header').click();
        await page.waitForTimeout(300);
      } else {
        console.log('  [WARN] 未找到范围日期选择器');
      }

      // ========== 8. 删除旧图片并上传新图片 ==========
      console.log(`\n  [G] 删除旧图片并上传新图片...`);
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

      // 删除所有旧图片
      let deletedCount = 0;
      for (let imgTry = 0; imgTry < 5; imgTry++) {
        const hasItem = await drawer.locator('.ant-upload-list-item-done').count();
        if (hasItem === 0) break;

        const deleted = await page.evaluate(() => {
          const dc = document.querySelector('.ant-drawer-open .ant-drawer-content');
          if (!dc) return false;
          const item = dc.querySelector('.ant-upload-list-item-done');
          if (!item) return false;
          const actions = item.querySelector('.ant-upload-list-item-actions');
          if (actions) actions.style.opacity = '1';
          const delBtn = item.querySelector('.ant-upload-list-item-card-actions-btn, button[title*="删除"]');
          if (delBtn) { delBtn.click(); return true; }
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

      // ========== 9. 修改发送内容文案 ==========
      console.log(`\n  [H] 修改发送内容文案...`);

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

      const mainTextarea = drawer.locator('textarea#snsContent_text_content');
      if (await mainTextarea.count() > 0) {
        await mainTextarea.click();
        await page.keyboard.press('Meta+a');
        await page.waitForTimeout(200);
        await page.evaluate((text) => {
          document.execCommand('insertText', false, text);
        }, TEXT_CONTENT);
        console.log(`  文案已替换 via execCommand`);
      } else {
        const fallbackTa = drawer.locator('textarea').first();
        if (await fallbackTa.count() > 0) {
          await fallbackTa.click();
          await page.keyboard.press('Meta+a');
          await page.waitForTimeout(200);
          await page.evaluate((text) => {
            document.execCommand('insertText', false, text);
          }, TEXT_CONTENT);
          console.log(`  文案已替换 via execCommand (fallback)`);
        } else {
          console.log(`  [WARN] 未找到 textarea`);
        }
      }
      await page.waitForTimeout(500);

      // ========== 10. 修改发布时间（日期改为目标日期，时间保持19:00:00） ==========
      console.log(`\n  [I] 修改发布时间...`);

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

      const sendDatePicker = drawer.locator('.ant-picker:not(.ant-picker-range) input').first();
      const pickerCount = await sendDatePicker.count();
      console.log(`  发送日期选择器数量: ${pickerCount}`);

      if (pickerCount > 0) {
        await sendDatePicker.click();
        await page.waitForTimeout(500);
        await page.keyboard.press('Meta+a');
        await page.keyboard.type(`${dateFull} 19:00:00`, { delay: 50 });
        await page.waitForTimeout(500);

        const dateOkBtn = page.locator('.ant-picker-dropdown:visible .ant-picker-ok button, .ant-picker-dropdown:visible button.ant-btn-primary').first();
        if (await dateOkBtn.count() > 0) {
          await dateOkBtn.click();
          console.log(`  发布时间已改为: ${dateFull} 19:00:00`);
        } else {
          await page.keyboard.press('Enter');
          console.log(`  发布时间已改为: ${dateFull} 19:00:00 (Enter)`);
        }
        await page.waitForTimeout(500);
      } else {
        console.log('  [WARN] 未找到发送日期选择器');
      }

      // ========== 11. 提交 ==========
      console.log(`\n  [J] 提交...`);

      // 截图验证文案（非关键步骤，超时不阻塞）
      await page.evaluate(() => {
        const drawerBody = document.querySelector('.ant-drawer-open .ant-drawer-body');
        if (!drawerBody) return;
        const ta = drawerBody.querySelector('textarea#snsContent_text_content');
        if (ta) ta.scrollIntoView({ block: 'center' });
      });
      await page.waitForTimeout(300);
      await page.screenshot({ path: path.join(__dirname, `debug-xkb-pyq-text-${dateStr}.png`), timeout: 5000 }).catch(() => {});

      // 打印实际文案
      const actualText = await page.evaluate(() => {
        const ta = document.querySelector('.ant-drawer-open textarea#snsContent_text_content');
        return ta ? ta.value : '(not found)';
      });
      console.log(`  文案实际值:\n${actualText}`);

      // 滚动到底部截图（非关键步骤，超时不阻塞）
      await page.evaluate(() => {
        const drawerBody = document.querySelector('.ant-drawer-open .ant-drawer-body');
        if (drawerBody) drawerBody.scrollTop = drawerBody.scrollHeight;
      });
      await page.waitForTimeout(300);
      await page.screenshot({ path: path.join(__dirname, `debug-xkb-pyq-before-submit-${dateStr}.png`), timeout: 5000 }).catch(() => {});

      // 点击确认按钮
      const submitBtn = drawer.locator('button.ant-btn-primary').filter({ hasText: /确\s*认|确\s*定|提\s*交/ }).last();
      if (await submitBtn.count() > 0) {
        await submitBtn.click();
        console.log('  已点击确认按钮');
      } else {
        console.log('  [WARN] 未找到确认按钮');
      }
      await page.waitForTimeout(2000);

      // 处理二次确认弹窗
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

      console.log(`\n  第 ${dayIdx + 1}/${TARGET_DATES.length} 天完成: ${newName}`);
    }

    // ========== 全部完成 ==========
    console.log('\n' + '='.repeat(60));
    console.log(`  全部 ${TARGET_DATES.length} 个小课包朋友圈任务处理完成！`);
    console.log(`  日期范围: ${TARGET_DATES[0]} ~ ${TARGET_DATES[TARGET_DATES.length - 1]}`);
    console.log('='.repeat(60));
  } catch (err) {
    console.error('执行出错:', err.message);
    await page.screenshot({ path: path.join(__dirname, 'debug-xkb-pyq-error.png'), fullPage: true }).catch(() => {});
    console.log('错误截图已保存到 debug-xkb-pyq-error.png');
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
