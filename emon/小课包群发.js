/**
 * emon 小课包群发任务自动化脚本
 * 使用：node 小课包群发.js 0325 0329
 *       node 小课包群发.js 0325        (只配一天)
 *
 * 数据源：石墨在线表格「推送汇总」
 *   GUID: 87XTsZVfGotoVmEt
 *   工作表: 百科私域推送
 *   从第211行开始读取
 *   G列 = 小课包社群文案
 *
 * 主题识别：根据社群文案内容匹配13个已知主题名
 *
 * 流程：
 *   1. 登录（持久化登录态）
 *   2. 从石墨读取目标日期的社群文案和主题
 *   3. 对每一天：搜索上一期同主题任务 → 复制 → 改名称 → 下一步 → 改文案 → 换素材 → 改日期 → 提交
 */

const { chromium } = require('playwright');
const { execSync } = require('child_process');
const path = require('path');
const fs = require('fs');

const EMON_BASE = 'https://dora.zhenguanyu.com/emon';
const MASS_TASK_URL = `${EMON_BASE}/#/Emon/marketingservice/masssendingtask`;

const HEADLESS = false;
const USER_DATA_DIR = path.join(__dirname, 'user-data');

// ========== 石墨配置（固定不变）==========
const SHIMO_MANAGER_DIR = '/Users/kanyun/Downloads/开发相关/shimo-manager';
const SHIMO_SHEET_GUID = '87XTsZVfGotoVmEt';
const SHIMO_SHEET_NAME = '百科私域推送';
const SHIMO_START_ROW = 211; // 从第211行开始找数据

// 14个已知小课包主题（用于从文案中匹配主题名）
const KNOWN_THEMES = [
  '蘑菇', '火星', '月球', '钟表', '建筑里的神兽', '有毒生物',
  '伪装大师', '非洲动物', '故宫', '敦煌', '钱币', '四大发明', '极地动物', '长江黄河'
];

// ========== 解析命令行参数 ==========
const args = process.argv.slice(2);
if (args.length === 0) {
  console.log('用法: node 小课包群发.js <起始日期> [结束日期]');
  console.log('  node 小课包群发.js 0325 0329   创建 0325~0329 共5天');
  console.log('  node 小课包群发.js 0325         只创建 0325 一天');
  console.log('\n数据源: 石墨表格「推送汇总」→ 百科私域推送 → G列(社群)');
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

function serialToMmdd(serial) {
  const excelEpoch = Date.UTC(1899, 11, 30);
  const d = new Date(excelEpoch + serial * 86400000);
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(d.getUTCDate()).padStart(2, '0');
  return `${mm}${dd}`;
}

function readShimoSheet(range) {
  const cmd = `bash scripts/read-sheet-values.sh "${SHIMO_SHEET_GUID}" "${SHIMO_SHEET_NAME}" "${range}"`;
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
  // 特殊匹配
  if (text.includes('神兽') || text.includes('建筑')) return '建筑里的神兽';
  if (text.includes('伪装') || text.includes('隐身')) return '伪装大师';
  if (text.includes('有毒') || text.includes('毒物')) return '有毒生物';
  return null;
}

function loadFromShimo(targetDates) {
  console.log('\n[石墨] 从石墨表格读取文案...');
  console.log(`  表格: ${SHIMO_SHEET_GUID}`);
  console.log(`  工作表: ${SHIMO_SHEET_NAME}`);

  const targetSerials = new Map();
  for (const mmdd of targetDates) {
    targetSerials.set(mmddToSerial(mmdd), mmdd);
  }
  console.log(`  目标序列号: ${[...targetSerials.keys()].join(', ')}`);

  // 从第211行开始读取足够多的行
  const range = `A${SHIMO_START_ROW}:H${SHIMO_START_ROW + 100}`;
  console.log(`  读取范围: ${range}`);

  const data = readShimoSheet(range);
  if (!data.values || data.values.length === 0) {
    throw new Error('石墨返回空数据');
  }

  // 表格列: A=日期serial, B=周几, C=会员私信, D=会员社群, E=会员朋友圈,
  //          F=小课包私信, G=小课包社群, H=小课包朋友圈
  const results = new Map();
  for (const row of data.values) {
    const serial = row[0];
    if (typeof serial !== 'number') continue;
    if (!targetSerials.has(serial)) continue;

    const mmdd = targetSerials.get(serial);
    const shequn = row[6] || ''; // G列 = 小课包社群
    const sixin = row[5] || '';  // F列 = 小课包私信（可能有主题名如"蘑菇裂变"）

    // 识别主题：优先从F列（私信）提取，其次从G列（社群）匹配
    let theme = null;
    if (sixin) {
      theme = detectTheme(String(sixin).replace('裂变', ''));
    }
    if (!theme && shequn) {
      theme = detectTheme(String(shequn));
    }

    if (!theme) {
      console.log(`  [WARN] ${mmdd} 无法识别主题，社群文案前50字: ${String(shequn).slice(0, 50)}`);
    }

    results.set(mmdd, {
      theme: theme || '未知',
      shequn: String(shequn).trim(),
    });
  }

  // 检查是否所有目标日期都找到了
  const pushData = [];
  for (const mmdd of targetDates) {
    if (results.has(mmdd)) {
      const r = results.get(mmdd);
      pushData.push(r);
      console.log(`  ${mmdd} → 主题: ${r.theme}, 文案: ${r.shequn.slice(0, 40)}...`);
    } else {
      console.error(`  [ERROR] ${mmdd} 在石墨中未找到数据`);
      pushData.push({ theme: null, shequn: '' });
    }
  }

  return pushData;
}

// ========== 主流程 ==========
(async () => {
  const pushData = loadFromShimo(TARGET_DATES);

  // 检查数据
  const missingDays = pushData.filter(d => !d.theme || !d.shequn);
  if (missingDays.length > 0) {
    console.error(`\n[ERROR] 有 ${missingDays.length} 天数据缺失，请检查石墨表格`);
    process.exit(1);
  }

  // 打印计划
  console.log('\n配置计划:');
  for (let i = 0; i < TARGET_DATES.length; i++) {
    console.log(`  ${TARGET_DATES[i]} → 主题: ${pushData[i].theme}, 文案: ${pushData[i].shequn.slice(0, 30)}...`);
  }

  const context = await chromium.launchPersistentContext(USER_DATA_DIR, {
    headless: HEADLESS,
    slowMo: 80,
    viewport: { width: 1920, height: 1080 },
    ignoreHTTPSErrors: true,
    args: ['--start-maximized', '--window-size=1920,1080'],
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
      const { theme, shequn: TEXT_CONTENT } = pushData[dayIdx];
      const dateFull = mmddToFull(dateStr);
      const targetMonth = parseInt(dateStr.slice(0, 2), 10);
      const targetDay = parseInt(dateStr.slice(2, 4), 10);

      console.log(`\n${'='.repeat(60)}`);
      console.log(`  第 ${dayIdx + 1}/${TARGET_DATES.length} 天: ${dateStr} 【${theme}】`);
      console.log(`${'='.repeat(60)}`);

      // ========== 2. 导航到群发任务页面 ==========
      console.log('\n  [A] 导航到群发任务页面...');
      // 关闭可能残留的弹窗/遮挡层
      await page.evaluate(() => {
        document.querySelectorAll('.ant-modal-wrap, .ant-modal-mask, .ant-message, .ant-notification').forEach(el => el.remove());
      }).catch(() => {});
      await page.goto(MASS_TASK_URL, { waitUntil: 'domcontentloaded', timeout: 15000 }).catch(() => {});
      await page.waitForTimeout(3000);
      if (!(await page.url()).includes('masssendingtask')) {
        await page.evaluate((u) => { window.location.href = u; }, MASS_TASK_URL);
        await page.waitForTimeout(3000);
      }
      await page.waitForSelector('input.ant-input', { timeout: 15000 }).catch(() => null);
      await page.waitForTimeout(1000);

      // ========== 3. 搜索上一期同主题任务 ==========
      console.log(`\n  [B] 搜索「${theme}」...`);
      await fillAntInput(page, '创建人', 'jianghuinanbj');
      await page.waitForTimeout(500);
      await fillAntInput(page, '任务名称', theme);
      await page.waitForTimeout(500);

      const queryBtn = page.locator('button.ant-btn-primary').filter({ hasText: '查' }).first();
      await queryBtn.click({ force: true });
      await page.waitForTimeout(3000);
      await page.waitForSelector('.ant-table-tbody tr', { timeout: 10000 }).catch(() => null);
      await page.waitForTimeout(1000);

      const firstRowName = await page.evaluate(() => {
        const rows = document.querySelectorAll('.ant-table-tbody tr');
        for (const row of rows) {
          const tds = row.querySelectorAll('td');
          if (tds.length >= 2) {
            const name = tds[1].textContent.trim();
            if (name) return name;
          }
        }
        return null;
      });

      if (!firstRowName) {
        console.log(`  [WARN] 未找到「${theme}」的任务，跳过`);
        continue;
      }
      console.log(`  找到: ${firstRowName}`);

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

      // ========== 5. 弹窗第一页：修改任务名称 ==========
      console.log('\n  [D] 修改任务名称...');
      await page.waitForSelector('.ant-modal', { timeout: 10000 });
      await page.waitForTimeout(1000);

      const modal = page.locator('.ant-modal').last();
      const nameInput = modal.locator('input.ant-input').first();
      const oldName = await nameInput.inputValue();
      console.log(`  原名称: ${oldName}`);

      const newName = oldName.replace(/^\d{4}/, dateStr);
      console.log(`  新名称: ${newName}`);
      await nameInput.click({ clickCount: 3 });
      await nameInput.fill(newName);
      await page.waitForTimeout(500);

      // ========== 5b. 删除标签条件 ==========
      console.log('  删除标签条件...');
      // 滚动弹窗让标签行可见
      await modal.evaluate(el => el.scrollTop = el.scrollHeight);
      await page.waitForTimeout(500);

      let tagDeleted = false;

      // 方式1: 找「标签」文字旁边的 ant-select，hover 后点清除按钮
      const tagSelect = modal.locator('.ant-select').filter({ hasText: /含.*标签/ }).first();
      if (await tagSelect.count() > 0) {
        await tagSelect.hover();
        await page.waitForTimeout(300);
        const tagClearBtn = tagSelect.locator('.ant-select-clear, .anticon-close-circle').first();
        if (await tagClearBtn.count() > 0) {
          await tagClearBtn.click();
          tagDeleted = true;
          console.log('  已清除标签 select');
        }
      }

      // 方式2: 直接用 evaluate 找并点击
      if (!tagDeleted) {
        tagDeleted = await page.evaluate(() => {
          const modals = document.querySelectorAll('.ant-modal');
          const modal = modals[modals.length - 1];
          if (!modal) return false;
          const selects = modal.querySelectorAll('.ant-select');
          for (const sel of selects) {
            const text = sel.textContent || '';
            if (text.includes('含') && text.includes('标签')) {
              sel.dispatchEvent(new MouseEvent('mouseenter', { bubbles: true }));
              const clear = sel.querySelector('.ant-select-clear, [class*="close-circle"]');
              if (clear) { clear.click(); return true; }
              const closeIcon = sel.querySelector('svg, [class*="close"]');
              if (closeIcon && closeIcon.closest('.ant-select-clear')) { closeIcon.click(); return true; }
            }
          }
          return false;
        });
        if (tagDeleted) console.log('  已清除标签(evaluate)');
      }

      // 方式3: 点击 select 再按 Backspace 清除
      if (!tagDeleted) {
        const tagSel = modal.locator('.ant-select').filter({ hasText: /含.*标签/ }).first();
        if (await tagSel.count() > 0) {
          await tagSel.click();
          await page.waitForTimeout(300);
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

      console.log('  点击下一步...');
      const nextBtn = modal.locator('button').filter({ hasText: '下一步' }).first();
      await nextBtn.scrollIntoViewIfNeeded();
      await page.waitForTimeout(300);
      await nextBtn.click({ force: true });
      await page.waitForTimeout(3000);

      // ========== 6. 弹窗第二页：编辑文案 ==========
      console.log('\n  [E] 编辑文案...');

      const editClicked = await page.evaluate(() => {
        const modals = document.querySelectorAll('.ant-modal');
        const modal = modals[modals.length - 1];
        if (!modal) return false;
        const icons = modal.querySelectorAll('[class*="anticon-edit"], [class*="anticon-form"]');
        if (icons.length > 0) {
          let el = icons[0];
          while (el && el !== modal) {
            el.style.cssText += ';display:inline-flex !important;opacity:1 !important;visibility:visible !important;';
            el = el.parentElement;
          }
          icons[0].click();
          return true;
        }
        return false;
      });
      if (editClicked) {
        console.log('  点击了文本编辑按钮');
      } else {
        console.log('  [WARN] 未找到编辑图标');
      }
      await page.waitForTimeout(1000);

      // popover「修改该条内容」→ 选「文字」，用 evaluate 直接点击避免 modal 遮挡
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
      if (textClicked) {
        console.log('  选择了「文字」');
      } else {
        const popoverTextBtn = page.locator('.ant-popover button, .ant-popover-inner button, .ant-popover span').filter({ hasText: /^文\s*字$/ });
        if (await popoverTextBtn.count() > 0) {
          await popoverTextBtn.first().click({ force: true });
          console.log('  选择了「文字」(force)');
        }
      }
      await page.waitForTimeout(1500);

      const allTextareas = page.locator('textarea:visible');
      const taCount = await allTextareas.count();
      if (taCount > 0) {
        const textarea = allTextareas.last();
        const taValue = await textarea.inputValue();
        if (taValue.includes('@所有人')) {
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
          console.log('  文案已替换（保留@所有人）');
        } else {
          await textarea.click();
          await page.keyboard.press('Meta+a');
          await page.waitForTimeout(200);
          await page.keyboard.type(TEXT_CONTENT, { delay: 5 });
          console.log('  文案已替换');
        }
      } else {
        console.log('  [WARN] 未找到 textarea');
      }
      await page.waitForTimeout(500);

      const modalCount2 = await page.locator('.ant-modal').count();
      if (modalCount2 >= 2) {
        const topModal = page.locator('.ant-modal').last();
        const confirmBtn = topModal.locator('.ant-modal-footer button.ant-btn-primary, button.ant-btn-primary').filter({ hasText: /^确\s*定$/ }).first();
        if (await confirmBtn.count() > 0) {
          await confirmBtn.click();
          console.log('  文字编辑确定');
        }
      } else {
        await page.evaluate(() => {
          const modals = document.querySelectorAll('.ant-modal');
          const modal = modals[modals.length - 1];
          if (!modal) return;
          const btns = modal.querySelectorAll('button.ant-btn-primary');
          for (const btn of btns) {
            if (/^确\s*定$/.test(btn.textContent?.trim())) { btn.click(); return; }
          }
        });
      }
      await page.waitForTimeout(1500);

      // ========== 7. 删除旧小程序，再插入新小程序 ==========
      console.log('\n  [F] 替换小程序...');

      const mainModal = page.locator('.ant-modal').last();

      // 关闭残留 popover
      await mainModal.locator('.ant-modal-header, .ant-modal-title').first().click().catch(() => {});
      await page.waitForTimeout(500);

      // 删除小程序条目（最后一个删除按钮对应小程序）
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
        console.log('  已点击小程序删除按钮');
        await page.waitForTimeout(500);
        // 确认删除（如果有弹窗）
        const confirmDel = page.locator('.ant-popconfirm button.ant-btn-primary, .ant-modal-confirm button.ant-btn-primary').first();
        if (await confirmDel.count() > 0) {
          await confirmDel.click();
          console.log('  已确认删除');
        }
        await page.waitForTimeout(1000);
      } else {
        console.log('  [WARN] 未找到删除按钮');
      }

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

      // 素材库弹窗 - 选分组
      console.log('  素材库：选择分组...');
      await page.waitForSelector('.ant-modal', { timeout: 10000 }).catch(() => null);
      await page.waitForTimeout(1000);

      const materialModal = page.locator('.ant-modal').last();

      await materialModal.evaluate(() => {
        const allEls = document.querySelectorAll('.ant-modal:last-child *');
        for (const el of allEls) {
          const text = el.textContent?.trim();
          if (text === '素材分组：' || text === '素材分组') {
            let parent = el.parentElement;
            for (let d = 0; d < 5 && parent; d++) {
              const sel = parent.querySelector('.ant-select');
              if (sel) { sel.querySelector('.ant-select-selector')?.click() || sel.click(); return; }
              const next = parent.nextElementSibling;
              if (next) {
                const sel2 = next.querySelector('.ant-select');
                if (sel2) { sel2.querySelector('.ant-select-selector')?.click() || sel2.click(); return; }
              }
              parent = parent.parentElement;
            }
          }
        }
      });
      await page.waitForTimeout(800);

      const groupOption = page.locator('.ant-select-item-option').filter({ hasText: theme });
      if (await groupOption.count() > 0) {
        await groupOption.first().click();
        console.log(`  素材分组: 已选「${theme}」`);
      } else {
        await page.keyboard.type(theme, { delay: 100 });
        await page.waitForTimeout(500);
        const filtered = page.locator('.ant-select-item-option').filter({ hasText: theme });
        if (await filtered.count() > 0) {
          await filtered.first().click();
          console.log(`  素材分组: 搜索后选中「${theme}」`);
        } else {
          console.log(`  [WARN] 未找到分组「${theme}」`);
        }
      }
      await page.waitForTimeout(500);

      const materialQueryBtn = materialModal.locator('button').filter({ hasText: /查\s*询/ }).first();
      if (await materialQueryBtn.count() > 0) {
        await materialQueryBtn.click();
        console.log('  素材库查询已点击');
      }
      await page.waitForTimeout(3000);

      // 选择对应主题的卡片（备注优先：百科社群 > 百科群发）
      // 特殊映射：部分主题的素材库备注名和主题名不一致
      const REMARK_ALIAS = {
        '建筑里的神兽': '建筑神兽',
      };
      const remarkTheme = REMARK_ALIAS[theme] || theme;
      const remarkCandidates = [`${remarkTheme}-百科社群`, `${remarkTheme}-百科群发`];
      let targetRemark = remarkCandidates[0];
      console.log(`  查找备注: ${remarkCandidates.join(' 或 ')}`);

      let remarkFound = false;
      for (const candidateRemark of remarkCandidates) {
        if (remarkFound) break;

        // 滚动到备注位置
        await materialModal.evaluate((remark) => {
          const body = document.querySelector('.ant-modal:last-child .ant-modal-body');
          if (body) {
            const allEls = body.querySelectorAll('*');
            for (const el of allEls) {
              const text = el.textContent?.trim() || '';
              if (text === `[备注] ${remark}` || text === remark) {
                el.scrollIntoView({ block: 'center' });
                return;
              }
            }
          }
        }, candidateRemark);
        await page.waitForTimeout(500);

        // 方式1: locator 点击
        const remarkTag = materialModal.locator(`text=[备注] ${candidateRemark}`).first();
        if (await remarkTag.count() > 0) {
          await remarkTag.scrollIntoViewIfNeeded();
          await page.waitForTimeout(300);
          await remarkTag.click();
          remarkFound = true;
          targetRemark = candidateRemark;
          console.log(`  已点击「[备注] ${candidateRemark}」`);
          break;
        }

        // 方式2: evaluate 点击
        const found = await page.evaluate((remark) => {
          const modal = document.querySelector('.ant-modal:last-child');
          if (!modal) return false;
          const spans = modal.querySelectorAll('span, div, p');
          for (const span of spans) {
            const text = span.textContent?.trim();
            if (text === `[备注] ${remark}` || text === `[备注]${remark}`) {
              span.scrollIntoView({ block: 'center' });
              const card = span.closest('.ant-col, [class*="card"], [class*="Card"]') || span.parentElement?.parentElement;
              if (card) card.click();
              else span.click();
              return true;
            }
          }
          return false;
        }, candidateRemark);
        if (found) {
          remarkFound = true;
          targetRemark = candidateRemark;
          console.log(`  已选择「${candidateRemark}」(evaluate)`);
        }
      }

      if (!remarkFound) {
        console.log(`  [WARN] 未找到任何匹配的卡片`);
      }
      await page.waitForTimeout(1000);

      const importBtn = materialModal.locator('button').filter({ hasText: /导\s*入/ }).first();
      if (await importBtn.count() > 0) {
        await importBtn.click();
        console.log('  已点击导入');
      } else {
        await page.evaluate(() => {
          const modals = document.querySelectorAll('.ant-modal');
          const modal = modals[modals.length - 1];
          if (!modal) return;
          const btns = modal.querySelectorAll('button');
          for (const btn of btns) {
            if (/导\s*入/.test(btn.textContent?.trim())) { btn.click(); return; }
          }
        });
        console.log('  已点击导入(evaluate)');
      }
      await page.waitForTimeout(2000);

      // ========== 8. 修改发送日期和时间（固定19:00） ==========
      console.log(`\n  [G] 修改发送时间: ${dateFull} 19:00:00...`);
      await page.waitForTimeout(1000);

      // 先选「定时」单选按钮
      const timingRadio = page.locator('.ant-modal').last().locator('label.ant-radio-wrapper, .ant-radio-wrapper').filter({ hasText: '定时' }).first();
      if (await timingRadio.count() > 0) {
        await timingRadio.click({ force: true });
        await page.waitForTimeout(500);
        console.log('  已选「定时」');
      }

      // 策略：点击 #startTime 打开日历面板 → 设置时间 19:00 → 选日期 → 点「确定」
      // 先用 evaluate 点击弹窗内的 #startTime（避免多个同 id 元素冲突）
      await page.evaluate(() => {
        const modals = document.querySelectorAll('.ant-modal');
        const modal = modals[modals.length - 1];
        if (!modal) return;
        const picker = modal.querySelector('#startTime');
        if (picker) picker.click();
      });
      await page.waitForTimeout(1000);

      // 检查日历面板是否已打开
      let pickerPanel = page.locator('.ant-picker-dropdown:visible').first();
      if (await pickerPanel.count() === 0) {
        // fallback: 点击 label[for=startTime] 旁边的 picker 容器
        await page.evaluate(() => {
          const modals = document.querySelectorAll('.ant-modal');
          const modal = modals[modals.length - 1];
          if (!modal) return;
          const label = modal.querySelector('label[for="startTime"]');
          if (label) {
            const formItem = label.closest('.ant-form-item') || label.parentElement;
            const picker = formItem?.querySelector('.ant-picker');
            if (picker) picker.click();
          }
        });
        await page.waitForTimeout(1000);
        pickerPanel = page.locator('.ant-picker-dropdown:visible').first();
      }

      if (await pickerPanel.count() > 0) {
        console.log('  日历面板已打开');

        // ---- 1. 先设置时间为 19:00 ----
        // 面板右侧有时间列（小时列和分钟列），是 ant-picker-time-panel
        // 小时列里点击 "19"，分钟列里点击 "00"
        const timeSet = await pickerPanel.evaluate((panel) => {
          const timePanel = panel.querySelector('.ant-picker-time-panel');
          if (!timePanel) return 'no-time-panel';
          const columns = timePanel.querySelectorAll('.ant-picker-time-panel-column, ul');
          if (columns.length < 2) return 'not-enough-columns';

          // 小时列（第一列）
          const hourCol = columns[0];
          const hourItems = hourCol.querySelectorAll('li, .ant-picker-time-panel-cell');
          for (const item of hourItems) {
            const inner = item.querySelector('.ant-picker-time-panel-cell-inner') || item;
            if (inner.textContent?.trim() === '19') {
              inner.click();
              break;
            }
          }

          // 分钟列（第二列）
          const minCol = columns[1];
          const minItems = minCol.querySelectorAll('li, .ant-picker-time-panel-cell');
          for (const item of minItems) {
            const inner = item.querySelector('.ant-picker-time-panel-cell-inner') || item;
            if (inner.textContent?.trim() === '00') {
              inner.click();
              break;
            }
          }

          // 秒列（第三列，如有）
          if (columns.length >= 3) {
            const secCol = columns[2];
            const secItems = secCol.querySelectorAll('li, .ant-picker-time-panel-cell');
            for (const item of secItems) {
              const inner = item.querySelector('.ant-picker-time-panel-cell-inner') || item;
              if (inner.textContent?.trim() === '00') {
                inner.click();
                break;
              }
            }
          }

          return 'ok';
        });
        console.log(`  时间设置: ${timeSet}`);
        await page.waitForTimeout(500);

        // ---- 2. 检查月份，必要时翻页 ----
        const currentPanelMonth = await pickerPanel.evaluate((panel) => {
          const monthBtn = panel.querySelector('.ant-picker-month-btn, button[class*="month-btn"]');
          if (monthBtn) return monthBtn.textContent?.trim() || '';
          const header = panel.querySelector('.ant-picker-header');
          return header?.textContent?.trim() || '';
        });
        console.log(`  面板月份: ${currentPanelMonth}`);

        const MONTH_NAMES = ['', 'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
        const targetMonthName = MONTH_NAMES[targetMonth];
        const isCorrectMonth = currentPanelMonth.includes(`${targetMonth}月`) || currentPanelMonth.includes(targetMonthName);

        if (!isCorrectMonth) {
          const nextMonthBtn = pickerPanel.locator('button[class*="next-month"]').first();
          if (await nextMonthBtn.count() > 0) {
            await nextMonthBtn.click();
            await page.waitForTimeout(500);
            console.log('  翻到目标月份');
          }
        } else {
          console.log('  月份正确，无需翻页');
        }

        // ---- 3. 点击目标日期 ----
        const dayClicked = await pickerPanel.evaluate((panel, day) => {
          const cells = panel.querySelectorAll('td[class*="ant-picker-cell"]');
          for (const cell of cells) {
            if (cell.classList.contains('ant-picker-cell-disabled')) continue;
            if (!cell.classList.contains('ant-picker-cell-in-view')) continue;
            const inner = cell.querySelector('.ant-picker-cell-inner');
            if (inner && inner.textContent?.trim() === String(day)) {
              inner.click();
              return true;
            }
          }
          return false;
        }, targetDay);

        if (dayClicked) {
          console.log(`  已点击日期: ${targetDay}`);
        } else {
          console.log(`  [WARN] 未找到日期 ${targetDay}`);
        }
        await page.waitForTimeout(500);

        // ---- 4. 点击「确定」 ----
        const pickerOkBtn = pickerPanel.locator('button, a').filter({ hasText: /^确\s*定$/ }).first();
        if (await pickerOkBtn.count() > 0) {
          await pickerOkBtn.click({ force: true });
          console.log('  日历确定已点击');
        } else {
          await page.evaluate(() => {
            const dropdowns = document.querySelectorAll('.ant-picker-dropdown');
            for (const dd of dropdowns) {
              if (dd.offsetParent === null) continue;
              const btns = dd.querySelectorAll('button, a');
              for (const btn of btns) {
                if (/^确\s*定$/.test(btn.textContent?.trim())) {
                  btn.click(); return;
                }
              }
            }
          });
          console.log('  日历确定已点击(evaluate)');
        }
        await page.waitForTimeout(1000);

        // ---- 5. 验证时间是否正确 ----
        const finalTime = await page.evaluate(() => {
          const modals = document.querySelectorAll('.ant-modal');
          const modal = modals[modals.length - 1];
          if (!modal) return '';
          const input = modal.querySelector('#startTime');
          return input?.value || '';
        });
        console.log(`  最终发送时间: ${finalTime}`);
        if (!finalTime.includes('19:00')) {
          console.log('  [WARN] 时间不是 19:00！截图检查...');
          await page.screenshot({ path: path.join(__dirname, `debug-xiaoke-time-wrong-${dayIdx + 1}.png`) }).catch(() => {});
        }
      } else {
        console.log('  [WARN] 未能打开日历面板');
      }

      // ========== 9. 提交 ==========
      console.log(`\n  [H] 提交...`);
      await page.screenshot({ path: path.join(__dirname, `debug-xiaoke-before-submit-${dayIdx + 1}.png`) }).catch(() => {});

      const submitted = await page.evaluate(() => {
        const modals = document.querySelectorAll('.ant-modal');
        const modal = modals[modals.length - 1];
        if (!modal) return false;
        const btns = modal.querySelectorAll('button');
        for (const btn of btns) {
          if (/提\s*交/.test(btn.textContent?.trim()) && btn.offsetParent !== null) { btn.click(); return true; }
        }
        return false;
      });
      if (submitted) {
        console.log('  已点击提交！');
      } else {
        const submitBtn = page.locator('button').filter({ hasText: /提\s*交/ }).first();
        if (await submitBtn.count() > 0) {
          await submitBtn.click({ force: true });
          console.log('  已点击提交(force)！');
        }
      }
      await page.waitForTimeout(2000);

      // 二次确认
      const confirmDialog = page.locator('.ant-modal-confirm, .ant-modal').filter({ hasText: '确认' });
      if (await confirmDialog.count() > 0) {
        const confirmOk = confirmDialog.locator('button').filter({ hasText: /^确\s*认$/ }).first();
        if (await confirmOk.count() > 0) {
          await confirmOk.click();
          console.log('  二次确认已点击');
        } else {
          await page.evaluate(() => {
            const btns = document.querySelectorAll('button');
            for (const btn of btns) {
              if (/^确\s*认$/.test(btn.textContent?.trim()) && btn.offsetParent !== null) {
                btn.click(); return;
              }
            }
          });
        }
      }
      await page.waitForTimeout(3000);

      // 等弹窗关闭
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

      console.log(`\n  第 ${dayIdx + 1}/${TARGET_DATES.length} 天完成: ${newName}`);
    }

    // ========== 全部完成 ==========
    console.log('\n' + '='.repeat(60));
    console.log(`  全部 ${TARGET_DATES.length} 天处理完成！`);
    console.log('='.repeat(60));
  } catch (err) {
    console.error('执行出错:', err.message);
    await page.screenshot({ path: path.join(__dirname, 'debug-xiaoke-error.png') }).catch(() => {});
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
    await input.click({ force: true });
    await input.fill(value);
    await page.waitForTimeout(300);
    console.log(`  ${labelText}: "${value}"`);
    return true;
  }
  console.log(`  [WARN] 未找到「${labelText}」输入框`);
  return false;
}
