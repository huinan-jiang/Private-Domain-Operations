/**
 * 素材库更新脚本 - 小课包（小程序封面图）
 * 使用：node 素材库更新-小课包.js
 *
 * 流程：
 *   1. 扫描 素材/小课包/ 目录，按「主题名-日期.jpg/png」解析
 *   2. 打开素材库，对每个主题：选对应分组 → 查询 → 找「主题-百科社群」卡片 → 编辑 → 换图 → 保存
 *
 * 图片命名: 极地动物-324.png, 钱币-325.png 等
 */

const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');

const HEADLESS = false;
const USER_DATA_DIR = path.join(__dirname, 'user-data');
const MATERIAL_DIR = path.join(__dirname, '素材', '小课包');
const QUNFA_DIR = path.join(__dirname, '素材', '群发');

// ========== 找群发素材（按日期匹配）==========
function findQunfaImage(dateStr) {
  if (!fs.existsSync(QUNFA_DIR)) return null;
  const exts = ['.jpg', '.jpeg', '.png'];
  const shortDate = dateStr.replace(/^0/, '');
  const files = fs.readdirSync(QUNFA_DIR);
  for (const f of files) {
    if (!exts.includes(path.extname(f).toLowerCase())) continue;
    const name = path.basename(f, path.extname(f));
    if (name === dateStr || name === shortDate ||
        name.endsWith(`-${shortDate}`) || name.endsWith(`-${dateStr}`) ||
        name.endsWith(shortDate) || name.endsWith(dateStr)) {
      return path.join(QUNFA_DIR, f);
    }
  }
  return null;
}

// ========== 解析命令行参数 ==========
// node 素材库更新-小课包.js 0329 0329       只更新0329的
// node 素材库更新-小课包.js 0323 0329       更新0323~0329范围内的
// node 素材库更新-小课包.js --sifa 0329     只更新私发卡片
// 无参数：更新所有
const SIFA_MODE = process.argv.includes('--sifa');
const SIFA_DATE = (() => {
  const idx = process.argv.indexOf('--sifa');
  return idx >= 0 && process.argv[idx + 1] ? process.argv[idx + 1] : null;
})();

// 日期范围过滤（非 --sifa 模式时，前两个非flag参数作为起止日期）
const dateArgs = process.argv.slice(2).filter(a => !a.startsWith('-'));
const filterStart = dateArgs[0] || null;
const filterEnd = dateArgs[1] || filterStart;

function inDateRange(dateStr) {
  if (!filterStart) return true; // 无参数时全部更新
  const d = `0${dateStr}`.slice(-4); // 归一化为4位
  return d >= filterStart && d <= filterEnd;
}

// 素材库里分组名和备注名可能跟文件名不一致的映射
const GROUP_ALIAS = {
  '建筑神兽': '建筑里的神兽',
};

// 备注名映射：文件主题名→实际素材库备注名前缀
const REMARK_PREFIX = {
  '建筑里的神兽': '建筑神兽',
  '钟表': '钟表',
};
// 备注后缀映射（某些主题的社群卡片备注是 -百科群发 而非 -百科社群）
const REMARK_SUFFIX = {
  '钟表': '-百科群发',
};

function scanMaterials() {
  if (!fs.existsSync(MATERIAL_DIR)) {
    console.error(`[ERROR] 素材目录不存在: ${MATERIAL_DIR}`);
    process.exit(1);
  }
  const exts = ['.jpg', '.jpeg', '.png'];
  const files = fs.readdirSync(MATERIAL_DIR)
    .filter(f => exts.includes(path.extname(f).toLowerCase()) && !f.startsWith('.'));

  const tasks = [];
  for (const f of files) {
    const name = path.basename(f, path.extname(f));
    // 匹配: 主题名-日期，如 极地动物-324
    const match = name.match(/^(.+)-(\d{3,4})$/);
    if (match) {
      const fileTheme = match[1];
      const groupName = GROUP_ALIAS[fileTheme] || fileTheme;
      if (!inDateRange(match[2])) continue;
      const remarkPrefix = REMARK_PREFIX[fileTheme] || fileTheme;
      if (SIFA_MODE) {
        const dateStr = `0${match[2]}`.slice(-4);
        if (SIFA_DATE && dateStr !== SIFA_DATE && match[2] !== SIFA_DATE) continue;
        tasks.push({
          theme: fileTheme,
          date: match[2],
          groupName,
          remarkName: `${remarkPrefix}-百科私发`,
          imagePath: path.join(MATERIAL_DIR, f),
          fileName: f,
        });
      } else {
        const suffix = REMARK_SUFFIX[fileTheme] || '-百科社群';
        tasks.push({
          theme: fileTheme,
          date: match[2],
          groupName,
          remarkName: `${remarkPrefix}${suffix}`,
          imagePath: path.join(MATERIAL_DIR, f),
          fileName: f,
        });
      }
    }
  }
  return tasks;
}

const tasks = scanMaterials();
if (tasks.length === 0) {
  console.error('[ERROR] 素材/小课包/ 下没有找到符合「主题-日期.jpg/png」格式的图片');
  process.exit(1);
}

console.log(`找到 ${tasks.length} 个素材:`);
for (const t of tasks) {
  console.log(`  ${t.fileName} → 分组「${t.groupName}」→ 备注「${t.remarkName}」`);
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

    let doneCount = 0;

    for (let i = 0; i < tasks.length; i++) {
      const task = tasks[i];
      console.log(`\n${'='.repeat(60)}`);
      console.log(`  处理 ${i + 1}/${tasks.length}: ${task.fileName}`);
      console.log(`  分组「${task.groupName}」→ 备注「${task.remarkName}」`);
      console.log(`${'='.repeat(60)}`);

      // ========== 选择素材分组 ==========
      console.log('  选择素材分组...');

      // 打开分组下拉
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

      if (!groupSelectResult) {
        const selWithPlaceholder = page.locator('.ant-select').filter({ hasText: /请选择素材分组/ }).first();
        if (await selWithPlaceholder.count() > 0) {
          await selWithPlaceholder.click();
        } else {
          const allSelects = page.locator('.ant-select');
          if (await allSelects.count() > 0) await allSelects.first().click();
        }
      }
      await page.waitForTimeout(800);

      // 先清除已选内容（如果有的话），输入搜索
      const clearBtn = page.locator('.ant-select-clear').first();
      if (await clearBtn.count() > 0) {
        await clearBtn.click();
        await page.waitForTimeout(500);
        // 重新打开下拉
        await page.evaluate(() => {
          const allEls = document.querySelectorAll('*');
          for (const el of allEls) {
            const text = el.textContent?.trim();
            if (text === '素材分组：' || text === '素材分组') {
              let parent = el.parentElement;
              for (let d = 0; d < 5 && parent; d++) {
                const sel = parent.querySelector('.ant-select');
                if (sel) { sel.querySelector('.ant-select-selector')?.click() || sel.click(); return; }
                parent = parent.parentElement;
              }
            }
          }
        });
        await page.waitForTimeout(800);
      }

      // 选择对应分组
      const groupOption = page.locator('.ant-select-item-option').filter({ hasText: task.groupName });
      if (await groupOption.count() > 0) {
        await groupOption.first().click();
        console.log(`  已选分组「${task.groupName}」`);
      } else {
        // 搜索
        await page.keyboard.type(task.groupName, { delay: 50 });
        await page.waitForTimeout(500);
        const filtered = page.locator('.ant-select-item-option').filter({ hasText: task.groupName });
        if (await filtered.count() > 0) {
          await filtered.first().click();
          console.log(`  搜索后选中分组「${task.groupName}」`);
        } else {
          console.log(`  [WARN] 未找到分组「${task.groupName}」，跳过`);
          continue;
        }
      }
      await page.waitForTimeout(500);

      // 查询
      const queryBtn = page.locator('button.ant-btn-primary').filter({ hasText: '查' }).first();
      await queryBtn.click();
      console.log('  查询已点击');
      await page.waitForTimeout(3000);

      // ========== 找卡片并编辑 ==========
      console.log(`  查找卡片「${task.remarkName}」...`);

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
      }, task.remarkName);
      console.log(`  编辑点击结果: ${editResult}`);
      if (editResult !== 'clicked') {
        console.log(`  [WARN]「${task.remarkName}」卡片未找到或点击失败，跳过`);
        continue;
      }
      await page.waitForTimeout(2000);

      await page.waitForSelector('.ant-modal', { timeout: 10000 }).catch(() => null);
      await page.waitForTimeout(1000);

      const modal = page.locator('.ant-modal').last();

      // 滚动到封面
      console.log('  滚动到小程序封面...');
      await modal.locator('label[for="content_mainPictureUrl"]').scrollIntoViewIfNeeded();
      await page.waitForTimeout(500);

      // 删除旧封面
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

      // 上传新封面
      console.log(`  上传新封面: ${task.fileName}`);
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
        await coverFileInput.setInputFiles(task.imagePath);
        console.log('  封面已上传');
      } else {
        console.log('  [WARN] 未找到封面上传 input');
      }
      await page.waitForTimeout(2000);

      // 保存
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
      await page.waitForTimeout(2000);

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

      doneCount++;
      console.log(`  第 ${i + 1}/${tasks.length} 完成: ${task.remarkName}`);
    }

    console.log('\n' + '='.repeat(60));
    console.log(`  小课包素材库更新完成！共处理 ${doneCount}/${tasks.length} 张`);
    console.log('='.repeat(60));
    console.log('\n素材更新完成');
  } catch (err) {
    console.error('执行出错:', err.message);
    await page.screenshot({ path: path.join(__dirname, 'debug-scl-xkb-error.png'), fullPage: true }).catch(() => {});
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
