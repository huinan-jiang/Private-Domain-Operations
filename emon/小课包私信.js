/**
 * emon 小课包私信任务自动化脚本
 * 使用：node 小课包私信.js 0328
 *
 * 数据源：石墨在线表格「推送汇总」
 *   GUID: 87XTsZVfGotoVmEt
 *   工作表: 百科私域推送
 *   从第211行开始读取
 *   F列 = 小课包私信
 *
 * 流程：
 *   1. 登录
 *   2. 从石墨读取目标日期的私信文案和主题
 *   3. 搜索上一期同主题的3个私信任务（体验会员/小课包/纯新用户）
 *   4. 逐个复制 → 改名 → 下一步 → 编辑文字 → 换小程序 → 改日期 → 提交
 */

const { chromium } = require('playwright');
const { execSync } = require('child_process');
const path = require('path');
const fs = require('fs');

const EMON_BASE = 'https://dora.zhenguanyu.com/emon';
const MASS_TASK_URL = `${EMON_BASE}/#/Emon/marketingservice/masssendingtask`;

const HEADLESS = process.env.HEADLESS === '1';
const USER_DATA_DIR = path.join(__dirname, 'user-data');

// ========== 石墨配置 ==========
const SHIMO_MANAGER_DIR = '/Users/kanyun/Downloads/开发相关/shimo-manager';
const SHIMO_SHEET_GUID = 'kyY7v4WpxbRzf6xR';
const SHIMO_SHEET_NAME = '百科私域推送';
const SHIMO_START_ROW = 211;

const KNOWN_THEMES = [
  '蘑菇', '火星', '月球', '钟表', '建筑里的神兽', '有毒生物',
  '伪装大师', '非洲动物', '故宫', '敦煌', '钱币', '四大发明', '极地动物', '长江黄河'
];

const REMARK_ALIAS = {
  '建筑里的神兽': '建筑神兽',
};

// 三个子分组的发送时间和新命名
// emon里历史命名不统一，匹配时用多个关键词
const SUB_GROUPS = [
  { keywords: ['体验会员', '百科高龄分组'], newSuffix: '体验会员', hour: 12 },
  { keywords: ['小课包 用户私信', '小课包分组'], newSuffix: '小课包', hour: 13 },
  { keywords: ['纯新用户', '百科分组'], newSuffix: '纯新用户', hour: 14 },
];

// ========== 解析命令行参数 ==========
const args = process.argv.slice(2);
if (args.length === 0) {
  console.log('用法: node 小课包私信.js <日期>');
  console.log('  node 小课包私信.js 0328   配置0328的小课包私信（3个组）');
  console.log('\n数据源: 石墨表格「推送汇总」→ 百科私域推送 → F列(私信)');
  process.exit(1);
}

function parseMmdd(s) {
  const mm = parseInt(s.slice(0, 2), 10);
  const dd = parseInt(s.slice(2, 4), 10);
  if (mm < 1 || mm > 12 || dd < 1 || dd > 31) return null;
  return s;
}

const TARGET_DATE = parseMmdd(args[0]);
if (!TARGET_DATE) { console.error(`无效的日期: ${args[0]}`); process.exit(1); }
console.log(`目标日期: ${TARGET_DATE}`);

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
  if (text.includes('有毒') || text.includes('毒物')) return '有毒生物';
  return null;
}

function loadFromShimo() {
  console.log('\n[石墨] 从石墨表格读取私信文案...');
  const targetSerial = mmddToSerial(TARGET_DATE);
  const year = new Date().getFullYear();
  const targetFullStr = `${year}-${TARGET_DATE.slice(0, 2)}-${TARGET_DATE.slice(2, 4)}`;
  const targetMmDdStr = `${TARGET_DATE.slice(0, 2)}-${TARGET_DATE.slice(2, 4)}`;
  console.log(`  目标序列号: ${targetSerial}, 字符串: ${targetFullStr} / ${targetMmDdStr}`);

  const range = `A${SHIMO_START_ROW}:H${SHIMO_START_ROW + 200}`;
  const data = readShimoSheet(range);
  if (!data.values || data.values.length === 0) throw new Error('石墨返回空数据');

  for (const row of data.values) {
    const cell = row[0];
    let matched = false;
    if (typeof cell === 'number' && cell === targetSerial) matched = true;
    else if (typeof cell === 'string' && (cell === targetFullStr || cell === targetMmDdStr)) matched = true;
    if (!matched) continue;

    const sixin = row[5] || ''; // F列 = 小课包私信
    const shequn = row[6] || ''; // G列辅助识别主题

    let theme = detectTheme(String(sixin).replace('裂变', ''));
    if (!theme) theme = detectTheme(String(shequn));

    return {
      theme,
      sixin: String(sixin).trim(),
    };
  }
  return null;
}

// ========== 主流程 ==========
(async () => {
  const pushData = loadFromShimo();
  if (!pushData || !pushData.sixin) {
    console.error(`[ERROR] ${TARGET_DATE} 无私信文案，请检查石墨表格F列`);
    process.exit(1);
  }
  if (!pushData.theme) {
    console.error(`[ERROR] ${TARGET_DATE} 无法识别主题`);
    process.exit(1);
  }

  const { theme, sixin: TEXT_CONTENT } = pushData;
  const dateFull = mmddToFull(TARGET_DATE);
  const targetMonth = parseInt(TARGET_DATE.slice(0, 2), 10);
  const targetDay = parseInt(TARGET_DATE.slice(2, 4), 10);
  const remarkTheme = REMARK_ALIAS[theme] || theme;

  console.log(`\n主题: ${theme}`);
  console.log(`文案: ${TEXT_CONTENT.slice(0, 60)}...`);
  console.log(`素材备注前缀: ${remarkTheme}`);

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

    // ========== 3. 搜索最近的小课包私信任务 ==========
    // 搜索"私信"找到所有私信任务，然后过滤出小课包相关的（排除"连续包月"会员私信）
    console.log(`[3] 搜索小课包私信任务...`);
    await fillAntInput(page, '创建人', 'jianghuinanbj');
    await page.waitForTimeout(500);
    await fillAntInput(page, '任务名称', '私信');
    await page.waitForTimeout(500);

    const queryBtn = page.locator('button.ant-btn-primary').filter({ hasText: '查' }).first();
    await queryBtn.click({ force: true });
    await page.waitForTimeout(3000);
    await page.waitForSelector('.ant-table-tbody tr', { timeout: 10000 }).catch(() => null);
    await page.waitForTimeout(1000);

    // 找到所有包含「用户私信」的行，取日期最大的一组（排除目标日期自身）
    const taskInfo = await page.evaluate((excludeDate) => {
      const rows = document.querySelectorAll('.ant-table-tbody tr');
      let maxDate = '';
      const allRows = [];
      const debugNames = [];
      for (let i = 0; i < rows.length; i++) {
        const tds = rows[i].querySelectorAll('td');
        if (tds.length >= 2) {
          const name = tds[1].textContent.trim();
          debugNames.push(name);
          if (!name.includes('私信')) continue;
          // 排除会员私信（包含"连续包月"）
          if (name.includes('连续包月')) continue;
          allRows.push({ name, index: i });
          const match = name.match(/^(\d{4})/);
          if (match && match[1] > maxDate && match[1] !== excludeDate) {
            maxDate = match[1];
          }
        }
      }
      const matchingRows = allRows.filter(r => r.name.startsWith(maxDate));
      return { maxDate, matchingRows, total: rows.length, debugNames };
    }, TARGET_DATE);

    console.log(`  共 ${taskInfo.total} 条记录`);
    console.log(`  所有任务名称:`);
    for (const n of taskInfo.debugNames) console.log(`    「${n}」`);
    console.log(`  最新私信日期: ${taskInfo.maxDate}，匹配 ${taskInfo.matchingRows.length} 个子分组：`);
    for (const row of taskInfo.matchingRows) {
      console.log(`    - ${row.name}`);
    }

    if (taskInfo.matchingRows.length === 0) {
      console.error('[ERROR] 未找到可复制的私信任务');
      process.exit(1);
    }

    // ========== 4. 逐个复制并配置 ==========
    // 构建要处理的子分组列表（基于原始搜索结果）
    const subGroupTasks = [];
    for (const row of taskInfo.matchingRows) {
      let sendHour = 12;
      let newSuffix = '';
      for (const sg of SUB_GROUPS) {
        if (sg.keywords.some(kw => row.name.includes(kw))) {
          sendHour = sg.hour;
          newSuffix = sg.newSuffix;
          break;
        }
      }
      if (!newSuffix) newSuffix = '未知分组';
      subGroupTasks.push({ originalName: row.name, newSuffix, sendHour });
    }

    for (let taskIdx = 0; taskIdx < subGroupTasks.length; taskIdx++) {
      const task = subGroupTasks[taskIdx];

      console.log(`\n${'='.repeat(60)}`);
      console.log(`  第 ${taskIdx + 1}/${subGroupTasks.length}: ${task.originalName} → ${task.newSuffix} ${task.sendHour}:00`);
      console.log(`${'='.repeat(60)}`);

      // 每次都重新查询（确保列表是最新的）
      if (taskIdx > 0) {
        await page.waitForTimeout(2000);
        console.log('\n  重新查询列表...');
        const reQueryBtn = page.locator('button.ant-btn-primary').filter({ hasText: '查' }).first();
        await reQueryBtn.click();
        await page.waitForTimeout(3000);
        await page.waitForSelector('.ant-table-tbody tr', { timeout: 10000 }).catch(() => null);
        await page.waitForTimeout(1000);
      }

      // --- 点击复制（用原始名称精确匹配）---
      console.log(`\n  [A] 复制「${task.originalName}」...`);
      const copyClicked = await page.evaluate((targetName) => {
        const rows = document.querySelectorAll('.ant-table-tbody tr');
        for (const row of rows) {
          const tds = row.querySelectorAll('td');
          if (tds.length >= 2 && tds[1].textContent.trim() === targetName) {
            const btns = row.querySelectorAll('button, a, span');
            for (const btn of btns) {
              if (btn.textContent.trim() === '复制' && btn.offsetParent !== null) {
                btn.click();
                return 'clicked';
              }
            }
            return 'no-copy-btn';
          }
        }
        return 'not-found';
      }, task.originalName);

      if (copyClicked !== 'clicked') {
        console.log(`  [WARN] 未能复制，跳过 (${copyClicked})`);
        continue;
      }
      console.log('  已点击复制');
      await page.waitForTimeout(2000);

      // --- 弹窗第一页：修改名称 ---
      console.log('\n  [B] 修改任务名称...');
      await page.waitForSelector('.ant-modal', { timeout: 10000 });
      await page.waitForTimeout(1000);

      const modal = page.locator('.ant-modal').last();
      const nameInput = modal.locator('input.ant-input').first();
      const oldName = await nameInput.inputValue();
      // 构造新名称
      const newName = `${TARGET_DATE} ${theme} ${task.newSuffix} 用户私信`;
      console.log(`  ${oldName} → ${newName}`);
      await nameInput.click({ clickCount: 3 });
      await nameInput.fill(newName);
      await page.waitForTimeout(500);

      // 点下一步
      console.log('  点击下一步...');
      const nextBtn = modal.locator('button').filter({ hasText: '下一步' }).first();
      await nextBtn.scrollIntoViewIfNeeded();
      await page.waitForTimeout(300);
      await nextBtn.click({ force: true });
      await page.waitForTimeout(3000);

      // --- 弹窗第二页 ---
      const mainModal = page.locator('.ant-modal').last();

      // --- C: 编辑小程序（第2条）---
      console.log('\n  [C] 编辑小程序...');
      // 先强制显示所有隐藏的编辑图标
      await mainModal.evaluate(el => {
        el.querySelectorAll('[class*="anticon-edit"], [class*="anticon-form"]').forEach(icon => {
          let p = icon;
          while (p && p !== el) {
            p.style.cssText += ';display:inline-flex !important;opacity:1 !important;visibility:visible !important;';
            p = p.parentElement;
          }
        });
      });
      await page.waitForTimeout(500);
      const editIcons = mainModal.locator('[class*="anticon-edit"], [class*="anticon-form"]');
      const editCount = await editIcons.count();
      console.log(`  编辑图标数量: ${editCount}`);
      if (editCount >= 2) {
        await editIcons.nth(1).click();
        console.log('  点击了小程序编辑按钮(第2个)');
      } else if (editCount === 1) {
        await editIcons.first().click();
        console.log('  点击了编辑按钮(唯一)');
      } else {
        console.log('  [WARN] 未找到编辑图标');
      }
      await page.waitForTimeout(1000);

      // popover 选「小程序」
      const miniappClicked = await page.evaluate(() => {
        const popovers = document.querySelectorAll('.ant-popover');
        for (const popover of popovers) {
          if (popover.textContent?.includes('修改该条内容')) {
            const btns = popover.querySelectorAll('button');
            for (const btn of btns) {
              if (/^小\s*程\s*序$/.test(btn.textContent?.trim())) { btn.click(); return true; }
            }
          }
        }
        return false;
      });
      if (miniappClicked) console.log('  选择了「小程序」');
      else {
        const popoverMiniBtn = page.locator('.ant-popover button').filter({ hasText: /^小\s*程\s*序$/ }).first();
        if (await popoverMiniBtn.count() > 0) {
          await popoverMiniBtn.click({ force: true });
          console.log('  选择了「小程序」(force)');
        }
      }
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

      // 选主题分组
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
        }
      }
      await page.waitForTimeout(500);

      const materialQueryBtn = materialModal.locator('button').filter({ hasText: /查\s*询/ }).first();
      if (await materialQueryBtn.count() > 0) {
        await materialQueryBtn.click();
        console.log('  素材库查询已点击');
      }
      await page.waitForTimeout(3000);

      // 选择百科私发卡片
      const targetRemark = `${remarkTheme}-百科私发`;
      console.log(`  查找备注: ${targetRemark}`);

      let remarkFound = false;
      // 先滚动到目标
      await materialModal.evaluate((remark) => {
        const body = document.querySelector('.ant-modal:last-child .ant-modal-body');
        if (body) {
          const allEls = body.querySelectorAll('*');
          for (const el of allEls) {
            if (el.textContent?.trim() === `[备注] ${remark}`) {
              el.scrollIntoView({ block: 'center' });
              return;
            }
          }
        }
      }, targetRemark);
      await page.waitForTimeout(500);

      const remarkTag = materialModal.locator(`text=[备注] ${targetRemark}`).first();
      if (await remarkTag.count() > 0) {
        await remarkTag.scrollIntoViewIfNeeded();
        await page.waitForTimeout(300);
        await remarkTag.click();
        remarkFound = true;
        console.log(`  已点击「[备注] ${targetRemark}」`);
      }

      if (!remarkFound) {
        remarkFound = await page.evaluate((remark) => {
          const modal = document.querySelector('.ant-modal:last-child');
          if (!modal) return false;
          const spans = modal.querySelectorAll('span, div, p');
          for (const span of spans) {
            const text = span.textContent?.trim();
            if (text === `[备注] ${remark}` || text === `[备注]${remark}`) {
              span.scrollIntoView({ block: 'center' });
              const card = span.closest('.ant-col, [class*="card"]') || span.parentElement?.parentElement;
              if (card) card.click(); else span.click();
              return true;
            }
          }
          return false;
        }, targetRemark);
        if (remarkFound) console.log(`  已选择「${targetRemark}」(evaluate)`);
      }

      if (!remarkFound) {
        console.log(`  [WARN] 未找到「${targetRemark}」，尝试搜索百科私信...`);
        const altRemark = `${remarkTheme}-百科私信`;
        const altTag = materialModal.locator(`text=[备注] ${altRemark}`).first();
        if (await altTag.count() > 0) {
          await altTag.click();
          remarkFound = true;
          console.log(`  已选择备用「${altRemark}」`);
        }
      }
      await page.waitForTimeout(1000);

      // 点击导入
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

      // --- D: 编辑文字（第1条）---
      console.log('\n  [D] 编辑文字内容...');

      // 关闭残留 popover
      await mainModal.locator('.ant-modal-header, .ant-modal-title').first().click().catch(() => {});
      await page.waitForTimeout(500);

      // 滚动到顶部
      await mainModal.evaluate(el => {
        const body = el.querySelector('.ant-modal-body');
        if (body) body.scrollTop = 0; else el.scrollTop = 0;
      });
      await page.waitForTimeout(500);

      // 强制显示编辑图标后点击第1个（文字）
      await mainModal.evaluate(el => {
        el.querySelectorAll('[class*="anticon-edit"], [class*="anticon-form"]').forEach(icon => {
          let p = icon;
          while (p && p !== el) {
            p.style.cssText += ';display:inline-flex !important;opacity:1 !important;visibility:visible !important;';
            p = p.parentElement;
          }
        });
      });
      await page.waitForTimeout(300);
      const textEditIcons = mainModal.locator('[class*="anticon-edit"], [class*="anticon-form"]');
      if (await textEditIcons.count() > 0) {
        await textEditIcons.first().click();
        console.log('  点击了文字编辑按钮');
      }
      await page.waitForTimeout(1000);

      // popover 选「文字」
      const textClicked = await page.evaluate(() => {
        const popovers = document.querySelectorAll('.ant-popover');
        for (const popover of popovers) {
          if (popover.textContent?.includes('修改该条内容')) {
            const btns = popover.querySelectorAll('button');
            for (const btn of btns) {
              if (/^文\s*字$/.test(btn.textContent?.trim())) { btn.click(); return true; }
            }
          }
        }
        return false;
      });
      if (textClicked) console.log('  选择了「文字」');
      await page.waitForTimeout(1500);

      // 修改文本
      const allTextareas = page.locator('textarea:visible');
      const taCount = await allTextareas.count();
      if (taCount > 0) {
        const textarea = allTextareas.last();
        await textarea.click();
        await page.keyboard.press('Meta+a');
        await page.waitForTimeout(200);
        await textarea.fill(TEXT_CONTENT);
        console.log('  文字内容已替换');
      }
      await page.waitForTimeout(500);

      // 点击「确定」关闭文字编辑
      if (await page.locator('.ant-modal').count() >= 2) {
        const topModal = page.locator('.ant-modal').last();
        const confirmBtn = topModal.locator('button.ant-btn-primary').filter({ hasText: /^确\s*定$/ }).first();
        if (await confirmBtn.count() > 0) {
          await confirmBtn.click();
          console.log('  文字编辑确定');
        }
      }
      await page.waitForTimeout(1500);

      // --- E: 修改发送日期和时间 ---
      console.log(`\n  [E] 修改发送时间: ${dateFull} ${task.sendHour}:00:00...`);
      await page.waitForTimeout(1000);

      // 点击 #startTime 打开日历面板
      await page.evaluate(() => {
        const modals = document.querySelectorAll('.ant-modal');
        const modal = modals[modals.length - 1];
        if (!modal) return;
        const picker = modal.querySelector('#startTime');
        if (picker) picker.click();
      });
      await page.waitForTimeout(1000);

      let pickerPanel = page.locator('.ant-picker-dropdown:visible').first();
      if (await pickerPanel.count() === 0) {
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

        // 设置时间
        const timeSet = await pickerPanel.evaluate((panel, hour) => {
          const timePanel = panel.querySelector('.ant-picker-time-panel');
          if (!timePanel) return 'no-time-panel';
          const columns = timePanel.querySelectorAll('.ant-picker-time-panel-column, ul');
          if (columns.length < 2) return 'not-enough-columns';

          // 小时
          const hourCol = columns[0];
          for (const item of hourCol.querySelectorAll('li, .ant-picker-time-panel-cell')) {
            const inner = item.querySelector('.ant-picker-time-panel-cell-inner') || item;
            if (inner.textContent?.trim() === String(hour)) { inner.click(); break; }
          }
          // 分钟 00
          const minCol = columns[1];
          for (const item of minCol.querySelectorAll('li, .ant-picker-time-panel-cell')) {
            const inner = item.querySelector('.ant-picker-time-panel-cell-inner') || item;
            if (inner.textContent?.trim() === '00') { inner.click(); break; }
          }
          // 秒 00
          if (columns.length >= 3) {
            const secCol = columns[2];
            for (const item of secCol.querySelectorAll('li, .ant-picker-time-panel-cell')) {
              const inner = item.querySelector('.ant-picker-time-panel-cell-inner') || item;
              if (inner.textContent?.trim() === '00') { inner.click(); break; }
            }
          }
          return 'ok';
        }, task.sendHour);
        console.log(`  时间设置: ${timeSet}`);
        await page.waitForTimeout(500);

        // 检查月份
        const currentPanelMonth = await pickerPanel.evaluate((panel) => {
          const monthBtn = panel.querySelector('.ant-picker-month-btn, button[class*="month-btn"]');
          if (monthBtn) return monthBtn.textContent?.trim() || '';
          return panel.querySelector('.ant-picker-header')?.textContent?.trim() || '';
        });
        const MONTH_NAMES = ['', 'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
        const isCorrectMonth = currentPanelMonth.includes(`${targetMonth}月`) || currentPanelMonth.includes(MONTH_NAMES[targetMonth]);
        if (!isCorrectMonth) {
          const nextMonthBtn = pickerPanel.locator('button[class*="next-month"]').first();
          if (await nextMonthBtn.count() > 0) {
            await nextMonthBtn.click();
            await page.waitForTimeout(500);
            console.log('  翻到目标月份');
          }
        }

        // 点击日期
        const dayClicked = await pickerPanel.evaluate((panel, day) => {
          const cells = panel.querySelectorAll('td[class*="ant-picker-cell"]');
          for (const cell of cells) {
            if (cell.classList.contains('ant-picker-cell-disabled')) continue;
            if (!cell.classList.contains('ant-picker-cell-in-view')) continue;
            const inner = cell.querySelector('.ant-picker-cell-inner');
            if (inner && inner.textContent?.trim() === String(day)) { inner.click(); return true; }
          }
          return false;
        }, targetDay);
        if (dayClicked) console.log(`  已点击日期: ${targetDay}`);
        await page.waitForTimeout(500);

        // 点确定
        const pickerOkBtn = pickerPanel.locator('button, a').filter({ hasText: /^确\s*定$/ }).first();
        if (await pickerOkBtn.count() > 0) {
          await pickerOkBtn.click({ force: true });
          console.log('  日历确定已点击');
        }
        await page.waitForTimeout(1000);

        // 验证时间
        const finalTime = await page.evaluate(() => {
          const modals = document.querySelectorAll('.ant-modal');
          const modal = modals[modals.length - 1];
          if (!modal) return '';
          return modal.querySelector('#startTime')?.value || '';
        });
        console.log(`  最终发送时间: ${finalTime}`);
      }

      // --- F: 提交 ---
      console.log(`\n  [F] 提交...`);
      await page.screenshot({ path: path.join(__dirname, `debug-xiaoke-sx-before-submit-${taskIdx + 1}.png`) }).catch(() => {});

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
      if (submitted) console.log('  已点击提交！');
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
              if (/^确\s*认$/.test(btn.textContent?.trim()) && btn.offsetParent !== null) { btn.click(); return; }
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
            if ((t === '确认' || t === '确定' || t === '知道了') && btn.offsetParent !== null) { btn.click(); return; }
          }
        });
        await page.waitForTimeout(2000);
      }

      console.log(`\n  第 ${taskIdx + 1}/${taskInfo.matchingRows.length} 完成: ${newName}`);
    }

    console.log('\n' + '='.repeat(60));
    console.log(`  全部 ${taskInfo.matchingRows.length} 个私信任务处理完成！`);
    console.log('='.repeat(60));
  } catch (err) {
    console.error('执行出错:', err.message);
    await page.screenshot({ path: path.join(__dirname, 'debug-xiaoke-sx-error.png') }).catch(() => {});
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
    await input.click({ force: true });
    await input.fill(value);
    await page.waitForTimeout(300);
    console.log(`  ${labelText}: "${value}"`);
    return true;
  }
  console.log(`  [WARN] 未找到「${labelText}」输入框`);
  return false;
}
