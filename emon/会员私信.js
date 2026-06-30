/**
 * emon 会员私信任务自动化脚本
 * 使用：node 会员私信.js <目标日期>
 *       node 会员私信.js 0322
 *
 * 流程：
 *   1. 登录（持久化登录态，首次需手动登录）
 *   2. 进入群发任务页面，筛选查询（任务名称: 连续包月）
 *   3. 找到名称日期最大的所有记录（3个子分组），逐个复制并配置
 *   4. 每个子分组：复制→修改名称→下一步→编辑文案→编辑小程序→改日期→提交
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
  console.log('用法: node 会员私信.js <目标日期>');
  console.log('  node 会员私信.js 0322   将3个子分组全部复制为0322');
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

function loadText() {
  console.log('\n[石墨] 从石墨表格读取会员私信文案...');
  console.log(`  表格: ${SHIMO_SHEET_GUID}`);
  console.log(`  工作表: ${SHIMO_SHEET_NAME}`);

  const targetSerial = mmddToSerial(TARGET_DATE);
  console.log(`  目标日期: ${TARGET_DATE} (序列号: ${targetSerial})`);

  const range = `A${SHIMO_START_ROW}:H${SHIMO_START_ROW + 100}`;
  console.log(`  读取范围: ${range}`);

  const data = readShimoSheet(range);
  if (!data.values || data.values.length === 0) {
    throw new Error('石墨返回空数据');
  }

  // 列: A=日期serial, B=周几, C=会员私信, D=会员社群, E=会员朋友圈,
  //      F=小课包私信, G=小课包社群, H=小课包朋友圈
  const year = new Date().getFullYear();
  const mm = TARGET_DATE.slice(0, 2);
  const dd = TARGET_DATE.slice(2, 4);
  const targetDateStr = `${year}-${mm}-${dd}`;

  for (const row of data.values) {
    const cell = row[0];
    const isMatch = (typeof cell === 'number' && cell === targetSerial) ||
                    (typeof cell === 'string' && cell === targetDateStr);
    if (!isMatch) continue;
    const sixin = row[2] || ''; // C列 = 会员私信
    console.log(`  ${TARGET_DATE} → 文案: ${String(sixin).trim().slice(0, 40)}...`);
    return String(sixin).trim();
  }
  return '';
}

// mmdd → YYYY-MM-DD
function mmddToFull(mmdd) {
  const year = new Date().getFullYear();
  const mm = mmdd.slice(0, 2);
  const dd = mmdd.slice(2, 4);
  return `${year}-${mm}-${dd}`;
}

(async () => {
  const TEXT_CONTENT = loadText();
  if (!TEXT_CONTENT) {
    console.error(`[ERROR] 日期 ${TARGET_DATE} 在石墨表格中无私信文案`);
    process.exit(1);
  }
  console.log(`私信文案: ${TEXT_CONTENT.slice(0, 50)}...`);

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
    await fillAntInput(page, '任务名称', '连续包月');
    await page.waitForTimeout(500);

    // ========== 4. 点击查询 ==========
    console.log('[4] 点击查询...');
    const queryBtn = page.locator('button.ant-btn-primary').filter({ hasText: '查' }).first();
    await queryBtn.click();
    await page.waitForTimeout(3000);

    // ========== 5. 找到最新日期的所有行 ==========
    console.log('[5] 查找最新日期的所有任务...');
    await page.waitForSelector('.ant-table-tbody tr', { timeout: 10000 }).catch(() => null);
    await page.waitForTimeout(1000);

    const taskInfo = await page.evaluate((excludeDate) => {
      const rows = document.querySelectorAll('.ant-table-tbody tr');
      let maxDate = '';
      const allRows = [];
      for (let i = 0; i < rows.length; i++) {
        const tds = rows[i].querySelectorAll('td');
        if (tds.length >= 2) {
          const name = tds[1].textContent.trim();
          allRows.push({ name, index: i });
          const match = name.match(/^(\d{4})/);
          // 跳过目标日期自身，避免复制自己
          if (match && match[1] > maxDate && match[1] !== excludeDate) {
            maxDate = match[1];
          }
        }
      }
      // 找出所有属于最新日期（排除目标日期）的行
      const matchingRows = allRows.filter(r => r.name.startsWith(maxDate));
      return { maxDate, matchingRows, total: rows.length };
    }, TARGET_DATE);

    const newDateStr = TARGET_DATE;
    const newDateFull = mmddToFull(newDateStr);
    const targetDay = parseInt(newDateStr.slice(2, 4), 10);
    const targetMonth = parseInt(newDateStr.slice(0, 2), 10);

    console.log(`  共 ${taskInfo.total} 条记录`);
    console.log(`  最新日期: ${taskInfo.maxDate}，匹配 ${taskInfo.matchingRows.length} 个子分组：`);
    for (const row of taskInfo.matchingRows) {
      console.log(`    - [行${row.index + 1}] ${row.name}`);
    }
    console.log(`  新任务日期: ${newDateStr} (${newDateFull})`);

    // ==================== 阶段二：逐个复制并配置 ====================

    for (let taskIdx = 0; taskIdx < taskInfo.matchingRows.length; taskIdx++) {
      const rowInfo = taskInfo.matchingRows[taskIdx];
      console.log(`\n${'='.repeat(60)}`);
      console.log(`  处理第 ${taskIdx + 1}/${taskInfo.matchingRows.length} 个: ${rowInfo.name}`);
      console.log(`${'='.repeat(60)}`);

      // 每次循环前重新获取行索引（因为提交后列表可能刷新）
      if (taskIdx > 0) {
        // 等待列表刷新
        await page.waitForTimeout(2000);

        // 重新查询，确保列表是最新的
        console.log('\n  重新查询列表...');
        const reQueryBtn = page.locator('button.ant-btn-primary').filter({ hasText: '查' }).first();
        await reQueryBtn.click();
        await page.waitForTimeout(3000);
        await page.waitForSelector('.ant-table-tbody tr', { timeout: 10000 }).catch(() => null);
        await page.waitForTimeout(1000);
      }

      // 找到当前要复制的行，直接点击该行内的复制按钮
      console.log(`\n  [${taskIdx + 1}-A] 查找并复制「${rowInfo.name}」...`);
      const copyClicked = await page.evaluate((targetName) => {
        const rows = document.querySelectorAll('.ant-table-tbody tr');
        for (const row of rows) {
          const tds = row.querySelectorAll('td');
          if (tds.length >= 2 && tds[1].textContent.trim() === targetName) {
            // 在该行内找复制按钮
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
      }, rowInfo.name);

      console.log(`  复制结果: ${copyClicked}`);
      if (copyClicked !== 'clicked') {
        console.log(`  [WARN] 未能复制「${rowInfo.name}」，跳过`);
        continue;
      }
      await page.waitForTimeout(2000);

      // ========== 弹窗第一页：修改任务名称 ==========
      console.log(`\n  [${taskIdx + 1}-B] 弹窗第一页：修改任务名称...`);
      await page.waitForSelector('.ant-modal', { timeout: 10000 });
      await page.waitForTimeout(1000);

      const modal = page.locator('.ant-modal').last();
      const nameInput = modal.locator('input.ant-input').first();
      const oldName = await nameInput.inputValue();
      console.log(`  原任务名称: ${oldName}`);

      const newName = oldName.replace(/^\d{4}(大促|连续包月)?/, newDateStr + '大促');
      console.log(`  新任务名称: ${newName}`);
      await nameInput.click({ clickCount: 3 });
      await nameInput.fill(newName);
      await page.waitForTimeout(500);

      // 点下一步
      console.log('  点击下一步...');
      const nextBtn = modal.locator('button').filter({ hasText: '下一步' }).first();
      await nextBtn.click();
      console.log('  已点击下一步');
      await page.waitForTimeout(2000);

      // ========== 弹窗第二页：先编辑小程序（第2条），再编辑文字（第1条） ==========
      // 注意：必须先编辑小程序再编辑文字，否则编辑文字后图标索引会变导致点错
      await page.screenshot({ path: path.join(__dirname, `debug-step2-${taskIdx + 1}.png`), fullPage: true });

      // ========== C: 编辑小程序（第2条） ==========
      console.log(`\n  [${taskIdx + 1}-C] 编辑小程序...`);

      const mainModal = page.locator('.ant-modal').last();

      // 点击第2个编辑图标（小程序）
      const editIcons = mainModal.locator('[class*="anticon-edit"], [class*="anticon-form"]');
      const editCount = await editIcons.count();
      console.log(`  编辑图标数量: ${editCount}`);

      if (editCount >= 2) {
        await editIcons.nth(1).click();
        console.log('  点击了小程序编辑按钮(第2个)');
      } else if (editCount === 1) {
        await editIcons.first().click();
        console.log('  点击了编辑按钮(唯一一个)');
      } else {
        console.log('  [WARN] 未找到编辑图标');
      }
      await page.waitForTimeout(1000);

      // popover 选择「小程序」
      console.log('  点击「小程序」...');
      const miniappClicked = await page.evaluate(() => {
        const popovers = document.querySelectorAll('.ant-popover');
        for (const popover of popovers) {
          const title = popover.textContent || '';
          if (title.includes('修改该条内容')) {
            const btns = popover.querySelectorAll('button');
            for (const btn of btns) {
              const t = btn.textContent?.trim();
              if (t === '小程序' || t === '小 程 序') { btn.click(); return 'popover'; }
            }
          }
        }
        for (const popover of popovers) {
          const btns = popover.querySelectorAll('button');
          for (const btn of btns) {
            if (/^小\s*程\s*序$/.test(btn.textContent?.trim())) { btn.click(); return 'popover-any'; }
          }
        }
        return null;
      });

      if (miniappClicked) {
        console.log(`  选择了「小程序」(${miniappClicked})`);
      } else {
        const popoverMiniBtn = page.locator('.ant-popover button').filter({ hasText: /^小\s*程\s*序$/ }).first();
        if (await popoverMiniBtn.count() > 0) {
          await popoverMiniBtn.click({ force: true });
          console.log('  选择了「小程序」(force click)');
        } else {
          console.log('  [WARN] 未能点击「小程序」');
        }
      }
      await page.waitForTimeout(2000);

      // 素材库弹窗
      console.log('  素材库：选择素材分组...');
      await page.waitForSelector('.ant-modal', { timeout: 10000 }).catch(() => null);
      await page.waitForTimeout(1000);

      const materialModal = page.locator('.ant-modal').last();

      // 定位素材分组下拉
      console.log('  定位素材分组下拉...');
      let groupSelectClicked = false;
      const groupSelectResult = await materialModal.evaluate(() => {
        const allEls = document.querySelectorAll('.ant-modal:last-child *');
        for (const el of allEls) {
          const text = el.textContent?.trim();
          if (text === '素材分组：' || text === '素材分组') {
            let parent = el.parentElement;
            for (let d = 0; d < 5 && parent; d++) {
              const sel = parent.querySelector('.ant-select');
              if (sel) { sel.querySelector('.ant-select-selector')?.click() || sel.click(); return 'label-click'; }
              const next = parent.nextElementSibling;
              if (next) {
                const sel2 = next.querySelector('.ant-select') || (next.classList.contains('ant-select') ? next : null);
                if (sel2) { sel2.querySelector('.ant-select-selector')?.click() || sel2.click(); return 'sibling-click'; }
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
      if (!groupSelectClicked) {
        const selWithPlaceholder = materialModal.locator('.ant-select').filter({ hasText: '请选择素材分组' }).first();
        if (await selWithPlaceholder.count() > 0) {
          await selWithPlaceholder.click();
          groupSelectClicked = true;
        }
      }
      if (!groupSelectClicked) {
        const allSelects = materialModal.locator('.ant-select');
        if (await allSelects.count() > 0) {
          await allSelects.last().click();
        }
      }
      await page.waitForTimeout(800);

      // 选「百科-测试+大促」
      const groupOption = page.locator('.ant-select-item-option').filter({ hasText: '百科-测试+大促' });
      if (await groupOption.count() > 0) {
        await groupOption.first().click();
        console.log('  素材分组: 已选「百科-测试+大促」');
      } else {
        await page.keyboard.type('百科', { delay: 100 });
        await page.waitForTimeout(500);
        const filteredOpt = page.locator('.ant-select-item-option').filter({ hasText: '百科-测试+大促' });
        if (await filteredOpt.count() > 0) {
          await filteredOpt.first().click();
          console.log('  素材分组: 搜索后选中「百科-测试+大促」');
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

      // 选择备注为「大促-私信」的卡片
      const targetRemark = '大促-私信';
      console.log(`  查找备注: ${targetRemark}`);

      // 滚动找到目标卡片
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
          body.scrollTop = body.scrollHeight;
        }
      }, targetRemark);
      await page.waitForTimeout(1000);

      let remarkFound = false;
      const remarkTag = materialModal.locator(`text=[备注] ${targetRemark}`).first();
      if (await remarkTag.count() > 0) {
        await remarkTag.scrollIntoViewIfNeeded();
        await page.waitForTimeout(300);
        await remarkTag.click();
        remarkFound = true;
        console.log(`  已点击「[备注] ${targetRemark}」标签`);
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
        const allRemarks = await materialModal.evaluate(() => {
          const modal = document.querySelector('.ant-modal:last-child');
          if (!modal) return [];
          const spans = modal.querySelectorAll('span, div');
          return Array.from(spans).filter(s => s.textContent?.trim().startsWith('[备注]')).map(s => s.textContent.trim());
        });
        console.log(`  可见备注: ${JSON.stringify(allRemarks)}`);
      }
      await page.waitForTimeout(1000);

      // 点击「导入」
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

      // ========== D: 编辑文字（第1条） ==========
      console.log(`\n  [${taskIdx + 1}-D] 编辑文字内容...`);

      // 关闭残留 popover
      await mainModal.locator('.ant-modal-header, .ant-modal-title').first().click().catch(() => {});
      await page.waitForTimeout(500);

      // 滚动到顶部
      await mainModal.evaluate(el => {
        const body = el.querySelector('.ant-modal-body');
        if (body) { body.scrollTop = 0; return; }
        el.scrollTop = 0;
      });
      await page.waitForTimeout(500);

      // 点击第1个编辑图标（文字）
      const textEditIcons = mainModal.locator('[class*="anticon-edit"], [class*="anticon-form"]');
      const textEditCount = await textEditIcons.count();
      console.log(`  编辑图标数量: ${textEditCount}`);
      if (textEditCount > 0) {
        await textEditIcons.first().click();
        console.log('  点击了文字编辑按钮(第1个)');
      } else {
        console.log('  [WARN] 未找到编辑图标');
      }
      await page.waitForTimeout(1000);

      // popover 选择「文字」
      console.log('  点击「文字」...');
      let textClicked = false;
      const popoverTextBtn = page.locator('.ant-popover button, .ant-popover-inner button, .ant-popover span').filter({ hasText: /^文\s*字$/ });
      if (await popoverTextBtn.count() > 0) {
        await popoverTextBtn.first().click();
        textClicked = true;
        console.log('  选择了「文字」(popover)');
      }
      if (!textClicked) {
        textClicked = await page.evaluate(() => {
          const allEls = document.querySelectorAll('*');
          for (const el of allEls) {
            if (el.textContent?.trim() === '修改该条内容' && el.offsetParent !== null) {
              const container = el.parentElement;
              if (container) {
                const btns = container.querySelectorAll('button, span, div');
                for (const btn of btns) {
                  const t = btn.textContent?.trim();
                  if ((t === '文字' || t === '文 字') && btn !== el) { btn.click(); return true; }
                }
              }
            }
          }
          return false;
        });
        if (textClicked) console.log('  选择了「文字」(evaluate)');
      }
      if (!textClicked) {
        console.log('  [WARN] 未能点击「文字」按钮');
      }
      await page.waitForTimeout(1500);

      // 修改文本内容
      const allTextareas = page.locator('textarea:visible');
      const taCount = await allTextareas.count();
      console.log(`  可见 textarea 数量: ${taCount}`);

      if (taCount > 0) {
        const textarea = allTextareas.last();
        await textarea.click();
        await page.keyboard.press('Meta+a');
        await page.waitForTimeout(200);
        await textarea.fill(TEXT_CONTENT);
        console.log('  文字内容已替换');
      } else {
        const editable = page.locator('[contenteditable="true"]:visible').last();
        if (await editable.count() > 0) {
          await editable.click();
          await page.keyboard.press('Meta+a');
          await editable.fill(TEXT_CONTENT);
          console.log('  文字内容已替换(contenteditable)');
        } else {
          console.log('  [WARN] 未找到文字编辑区域');
        }
      }
      await page.waitForTimeout(500);

      // 点击文字编辑的「确定」
      const modalCount2 = await page.locator('.ant-modal').count();
      if (modalCount2 >= 2) {
        const topModal = page.locator('.ant-modal').last();
        const confirmBtn = topModal.locator('.ant-modal-footer button.ant-btn-primary, button.ant-btn-primary').filter({ hasText: /^确\s*定$/ }).first();
        if (await confirmBtn.count() > 0) {
          await confirmBtn.click();
          console.log('  文字编辑确定(子modal)');
        }
      } else {
        const confirmed = await page.evaluate(() => {
          const modals = document.querySelectorAll('.ant-modal');
          const modal = modals[modals.length - 1];
          if (!modal) return false;
          const btns = modal.querySelectorAll('button.ant-btn-primary');
          for (const btn of btns) {
            if (/^确\s*定$/.test(btn.textContent?.trim())) { btn.click(); return true; }
          }
          return false;
        });
        if (confirmed) console.log('  文字编辑确定(inline)');
        else console.log('  [WARN] 未找到文字编辑确定按钮');
      }
      await page.waitForTimeout(1500);

      // ========== 修改发送日期和时间 ==========
      // 根据分组名称设置不同时间：体验会员=12:00, 纯新用户=13:00, 小课包=14:00
      let sendHour = '12';
      if (rowInfo.name.includes('纯新用户')) {
        sendHour = '13';
      } else if (rowInfo.name.includes('小课包')) {
        sendHour = '14';
      }
      const sendTimeStr = `${newDateFull} ${sendHour}:00:00`;
      console.log(`\n  [${taskIdx + 1}-E] 修改发送时间: ${sendTimeStr}...`);

      await page.waitForTimeout(1000);

      // 找到日期选择器输入框并直接输入完整的日期时间
      const sendDatePicker = page.locator('.ant-modal').last().locator('.ant-picker:not(.ant-picker-range) input').first();
      const pickerCount = await sendDatePicker.count();

      if (pickerCount > 0) {
        await sendDatePicker.click();
        await page.waitForTimeout(500);
        await page.keyboard.press('Meta+a');
        await page.keyboard.type(sendTimeStr, { delay: 50 });
        await page.waitForTimeout(500);

        const dateOkBtn = page.locator('.ant-picker-dropdown:visible .ant-picker-ok button, .ant-picker-dropdown:visible button.ant-btn-primary').first();
        if (await dateOkBtn.count() > 0) {
          await dateOkBtn.click();
          console.log(`  发送时间已改为: ${sendTimeStr}`);
        } else {
          await page.keyboard.press('Enter');
          console.log(`  发送时间已改为: ${sendTimeStr} (Enter)`);
        }
        await page.waitForTimeout(500);
      } else {
        console.log('  [WARN] 未找到发送日期选择器');
      }
      await page.waitForTimeout(500);

      // ========== 提交 ==========
      console.log(`\n  [${taskIdx + 1}-F] 提交...`);
      await page.screenshot({ path: path.join(__dirname, `debug-before-submit-${taskIdx + 1}.png`), fullPage: true });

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
        } else {
          console.log('  [WARN] 未找到提交按钮');
        }
      }
      await page.waitForTimeout(2000);

      // 处理二次确认弹窗（确认/再想想）
      const confirmDialog = page.locator('.ant-modal-confirm, .ant-modal').filter({ hasText: '确认' });
      if (await confirmDialog.count() > 0) {
        const confirmOk = confirmDialog.locator('button').filter({ hasText: /^确\s*认$/ }).first();
        if (await confirmOk.count() > 0) {
          await confirmOk.click();
          console.log('  二次确认已点击');
        } else {
          // evaluate 备选
          await page.evaluate(() => {
            const btns = document.querySelectorAll('button');
            for (const btn of btns) {
              if (/^确\s*认$/.test(btn.textContent?.trim()) && btn.offsetParent !== null) {
                btn.click();
                return;
              }
            }
          });
        }
      }
      await page.waitForTimeout(3000);

      // 等待弹窗关闭
      try {
        await page.waitForFunction(() => document.querySelectorAll('.ant-modal').length === 0, { timeout: 10000 });
        console.log('  弹窗已关闭');
      } catch {
        console.log('  [WARN] 弹窗未自动关闭，尝试关闭...');
        // 如果还有弹窗，可能是确认弹窗，点击确认
        const remainingConfirm = await page.evaluate(() => {
          const btns = document.querySelectorAll('button');
          for (const btn of btns) {
            const t = btn.textContent?.trim();
            if ((t === '确认' || t === '确定' || t === '知道了') && btn.offsetParent !== null) {
              btn.click();
              return true;
            }
          }
          return false;
        });
        if (remainingConfirm) console.log('  关闭了残留弹窗');
        await page.waitForTimeout(2000);
      }

      await page.screenshot({ path: path.join(__dirname, `debug-done-${taskIdx + 1}.png`), fullPage: true });
      console.log(`\n  第 ${taskIdx + 1}/${taskInfo.matchingRows.length} 个完成: ${newName}`);
    }

    // ==================== 全部完成 ====================
    console.log('\n' + '='.repeat(60));
    console.log(`  全部 ${taskInfo.matchingRows.length} 个子分组处理完成！`);
    console.log(`  新日期: ${newDateStr} (${newDateFull})`);
    console.log('='.repeat(60));
  } catch (err) {
    console.error('执行出错:', err.message);
    await page.screenshot({ path: path.join(__dirname, 'debug-error.png'), fullPage: true }).catch(() => {});
    console.log('错误截图已保存到 debug-error.png');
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
