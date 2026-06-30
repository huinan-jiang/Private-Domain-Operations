/**
 * 素材库更新脚本 - 群发（小程序图片）
 * 使用：node 素材库更新-群发.js <起始日期> <结束日期>
 *       node 素材库更新-群发.js 0324 0330
 *
 * 流程：
 *   1. 登录 → 菜单导航到 流量池 > 营销服务 > 素材库
 *   2. 搜索分组「百科-会员」，点击查询
 *   3. 根据日期算出周几，找到对应卡片「百科社群周X」
 *   4. 点编辑 → 删旧图 → 上传新图 → 保存
 *
 * 图片命名: 素材/群发/59元小程序-324.jpg (支持多种命名格式)
 */

const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');

const HEADLESS = false;
const USER_DATA_DIR = path.join(__dirname, 'user-data');
const MATERIAL_DIR = path.join(__dirname, '素材', '群发');

// ========== 解析命令行参数 ==========
const args = process.argv.slice(2);
if (args.length < 2) {
  console.log('用法: node 素材库更新-群发.js <起始日期> <结束日期>');
  console.log('  node 素材库更新-群发.js 0324 0330   更新7天对应的百科社群周一~周日');
  process.exit(1);
}

function parseMmdd(s) {
  const mm = parseInt(s.slice(0, 2), 10);
  const dd = parseInt(s.slice(2, 4), 10);
  if (mm < 1 || mm > 12 || dd < 1 || dd > 31) return null;
  return s;
}

const startDate = parseMmdd(args[0]);
const endDate = parseMmdd(args[1]);
if (!startDate) { console.error(`无效的起始日期: ${args[0]}`); process.exit(1); }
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

const WEEKDAY_NAMES = ['日', '一', '二', '三', '四', '五', '六'];

function mmddToWeekday(mmdd) {
  const year = new Date().getFullYear();
  const mm = parseInt(mmdd.slice(0, 2), 10);
  const dd = parseInt(mmdd.slice(2, 4), 10);
  return WEEKDAY_NAMES[new Date(year, mm - 1, dd).getDay()];
}

// ========== 找群发图片 ==========
// 支持: 59元小程序-324.jpg, 324.jpg, 0324.jpg 等
function findImage(dateStr) {
  if (!fs.existsSync(MATERIAL_DIR)) return null;
  const exts = ['.jpg', '.jpeg', '.png'];
  const shortDate = dateStr.replace(/^0/, '');
  const files = fs.readdirSync(MATERIAL_DIR);
  for (const f of files) {
    const ext = path.extname(f).toLowerCase();
    if (!exts.includes(ext)) continue;
    const name = path.basename(f, path.extname(f));
    // 匹配包含日期的文件: 59元小程序-324, 59元小程序324, 324, 0324
    if (name === dateStr || name === shortDate ||
        name.endsWith(`-${shortDate}`) || name.endsWith(`-${dateStr}`) ||
        name.endsWith(shortDate) || name.endsWith(dateStr)) {
      return path.join(MATERIAL_DIR, f);
    }
  }
  return null;
}

// 构建日期→周几→图片的映射
const tasks = TARGET_DATES.map(d => ({
  date: d,
  weekday: mmddToWeekday(d),
  remarkName: `百科社群周${mmddToWeekday(d)}`,
  imagePath: findImage(d),
}));

console.log(`目标日期: ${TARGET_DATES.join(', ')} (共${TARGET_DATES.length}天)`);
console.log('任务列表:');
for (const t of tasks) {
  console.log(`  ${t.date} 周${t.weekday} → ${t.remarkName} | 图片: ${t.imagePath ? path.basename(t.imagePath) : '✗ 未找到'}`);
}

const validTasks = tasks.filter(t => t.imagePath);
if (validTasks.length === 0) {
  console.error('\n[ERROR] 没有找到任何图片，请检查 素材/群发/ 文件夹');
  process.exit(1);
}

// ========== 主流程 ==========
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

    // ========== 3. 搜索分组 ==========
    console.log('\n[3] 搜索素材分组...');

    // 找「素材分组」下拉并选择「百科-会员」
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

    if (groupSelectResult) {
      groupSelectClicked = true;
      console.log('  素材分组下拉已打开');
    }
    if (!groupSelectClicked) {
      const selWithPlaceholder = page.locator('.ant-select').filter({ hasText: '请选择素材分组' }).first();
      if (await selWithPlaceholder.count() > 0) {
        await selWithPlaceholder.click();
        groupSelectClicked = true;
      }
    }
    if (!groupSelectClicked) {
      const allSelects = page.locator('.ant-select');
      if (await allSelects.count() > 0) {
        await allSelects.last().click();
      }
    }
    await page.waitForTimeout(800);

    const groupOption = page.locator('.ant-select-item-option').filter({ hasText: '百科-会员' });
    if (await groupOption.count() > 0) {
      await groupOption.first().click();
      console.log('  已选「百科-会员」');
    } else {
      await page.keyboard.type('百科', { delay: 100 });
      await page.waitForTimeout(500);
      const filtered = page.locator('.ant-select-item-option').filter({ hasText: '百科-会员' });
      if (await filtered.count() > 0) {
        await filtered.first().click();
        console.log('  搜索后选中「百科-会员」');
      }
    }
    await page.waitForTimeout(500);

    // 点击查询
    const queryBtn = page.locator('button.ant-btn-primary').filter({ hasText: '查' }).first();
    await queryBtn.click();
    console.log('  查询已点击');
    await page.waitForTimeout(3000);

    // ========== 4. 逐个替换图片 ==========
    for (let i = 0; i < validTasks.length; i++) {
      const task = validTasks[i];
      console.log(`\n${'='.repeat(60)}`);
      console.log(`  处理 ${i + 1}/${validTasks.length}: ${task.remarkName} ← ${path.basename(task.imagePath)}`);
      console.log(`${'='.repeat(60)}`);

      // 找到备注为目标名称的卡片，点击编辑
      console.log(`  查找卡片「${task.remarkName}」...`);

      // 用 evaluate 找到卡片、滚动、强制显示编辑按钮并点击
      const editResult = await page.evaluate((remark) => {
        const allEls = document.querySelectorAll('*');
        for (const el of allEls) {
          const text = el.textContent?.trim();
          if (text === `[备注] ${remark}` || text === `[备注]${remark}`) {
            el.scrollIntoView({ block: 'center' });
            // 向上找包含 .anticon-edit 的最近祖先作为卡片
            let card = el;
            for (let i = 0; i < 15 && card; i++) {
              if (card.querySelector('.anticon-edit')) break;
              card = card.parentElement;
            }
            if (!card) return 'no-card';
            const editIcon = card.querySelector('.anticon-edit');
            if (!editIcon) return 'no-edit-icon';
            // 强制让编辑按钮及其所有祖先可见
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
      }, task.remarkName);
      console.log(`  编辑点击结果: ${editResult}`);
      if (editResult === 'not-found') {
        console.log(`  [WARN] 未找到「${task.remarkName}」卡片，跳过`);
        continue;
      }
      if (editResult !== 'clicked') {
        console.log(`  [WARN] 编辑按钮点击失败: ${editResult}，跳过`);
        continue;
      }
      await page.waitForTimeout(2000);

      // 等待编辑弹窗
      await page.waitForSelector('.ant-modal', { timeout: 10000 }).catch(() => null);
      await page.waitForTimeout(1000);

      const modal = page.locator('.ant-modal').last();

      // 滚动到小程序封面位置
      console.log('  滚动到小程序封面...');
      await modal.locator('label[for="content_mainPictureUrl"]').scrollIntoViewIfNeeded();
      await page.waitForTimeout(500);

      // 通过 JS 精确找到封面控件区域，删除旧封面图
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
        if (await confirmDel.count() > 0) {
          await confirmDel.click();
        }
        await page.waitForTimeout(1000);
        console.log('  已删除旧封面');
      }

      // 上传新封面图
      console.log(`  上传新封面: ${path.basename(task.imagePath)}`);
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
      console.log(`  封面 file input 索引: ${coverInputIndex}`);
      const coverFileInput = modal.locator('input[type="file"]').nth(coverInputIndex >= 0 ? coverInputIndex : 1);
      if (await coverFileInput.count() > 0) {
        await coverFileInput.setInputFiles(task.imagePath);
        console.log('  封面已上传');
      } else {
        console.log('  [WARN] 未找到封面上传 input');
      }
      await page.waitForTimeout(2000);

      // 点击保存/确定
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
      if (saved) {
        console.log('  已保存！');
      } else {
        const saveBtn = modal.locator('button').filter({ hasText: /确\s*定|保\s*存|提\s*交/ }).first();
        if (await saveBtn.count() > 0) {
          await saveBtn.click({ force: true });
          console.log('  已保存(force)！');
        } else {
          console.log('  [WARN] 未找到保存按钮');
        }
      }
      await page.waitForTimeout(2000);

      // 等待弹窗关闭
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

      console.log(`  第 ${i + 1}/${validTasks.length} 完成: ${task.remarkName}`);
    }

    console.log('\n' + '='.repeat(60));
    console.log(`  群发素材库更新完成！共处理 ${validTasks.length} 张`);
    console.log('='.repeat(60));
    console.log('\n素材更新完成');
  } catch (err) {
    console.error('执行出错:', err.message);
    await page.screenshot({ path: path.join(__dirname, 'debug-scl-qf-error.png'), fullPage: true }).catch(() => {});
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
