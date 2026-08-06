/**
 * 会员朋友圈任务 - API 版本
 * 通过 sns/task API 直接创建朋友圈任务
 *
 * 使用：node 会员朋友圈.js 0407
 *       node 会员朋友圈.js 0407 0413
 *
 * 数据源：石墨表格 E列=会员朋友圈文案
 * 素材：素材/朋友圈/{短日期}朋友圈.jpg (如 401朋友圈.jpg)
 * 发送时间：12:00
 * 任务名：0407会员百科朋友圈
 */

const { chromium } = require('playwright');
const { execSync } = require('child_process');
const path = require('path');
const fs = require('fs');

// ========== 配置 ==========
const SHIMO_MANAGER_DIR = process.env.SHIMO_MANAGER_DIR || '/Users/kanyun/Downloads/开发相关/shimo-manager';
const SHIMO_SHEET_GUID = 'kyY7v4WpxbRzf6xR';
const SHIMO_SHEET_NAME = '百科私域推送';
const SHIMO_START_ROW = 211;

const USER_DATA_DIR = path.join(__dirname, '..', 'user-data');
const MATERIAL_DIR = path.join(__dirname, '..', '素材', '朋友圈');
const API_BASE = 'https://dora.zhenguanyu.com/dora-emon-flow-pool-console/api';
const UPLOAD_URL = 'https://dora.zhenguanyu.com/dora-gallery/api/uploads/repeat';
const BIZ_ID = 2;

// ========== 解析命令行参数 ==========
const args = process.argv.slice(2);
if (args.length === 0) {
  console.log('用法: node 会员朋友圈.js <起始日期> [结束日期]');
  console.log('  node 会员朋友圈.js 0407 0413   创建 0407~0413 共7天');
  console.log('  node 会员朋友圈.js 0407         只创建 0407 一天');
  process.exit(1);
}

function parseMmdd(s) {
  const mm = parseInt(s.slice(0, 2), 10);
  const dd = parseInt(s.slice(2, 4), 10);
  if (mm < 1 || mm > 12 || dd < 1 || dd > 31) return null;
  return s;
}

function dateRange(start, end) {
  const year = new Date().getFullYear();
  const s = new Date(year, parseInt(start.slice(0, 2), 10) - 1, parseInt(start.slice(2, 4), 10));
  const e = new Date(year, parseInt(end.slice(0, 2), 10) - 1, parseInt(end.slice(2, 4), 10));
  const dates = [];
  for (let d = new Date(s); d <= e; d.setDate(d.getDate() + 1)) {
    dates.push(`${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`);
  }
  return dates;
}

const startDate = parseMmdd(args[0]);
if (!startDate) { console.error(`无效日期: ${args[0]}`); process.exit(1); }
const endDate = args[1] ? parseMmdd(args[1]) : startDate;
if (!endDate) { console.error(`无效日期: ${args[1]}`); process.exit(1); }
const TARGET_DATES = dateRange(startDate, endDate);
if (TARGET_DATES.length === 0) { console.error('日期范围无效'); process.exit(1); }
console.log(`目标日期: ${TARGET_DATES.join(', ')} (共${TARGET_DATES.length}天)`);

// ========== 石墨读取 ==========
function mmddToSerial(mmdd) {
  const year = new Date().getFullYear();
  const m = parseInt(mmdd.slice(0, 2), 10);
  const d = parseInt(mmdd.slice(2, 4), 10);
  return Math.round((Date.UTC(year, m - 1, d) - Date.UTC(1899, 11, 30)) / 86400000);
}

function readShimoSheet(range) {
  const cmd = `bash scripts/read-sheet-values.sh "${SHIMO_SHEET_GUID}" "${SHIMO_SHEET_NAME}!${range}"`;
  const output = execSync(cmd, { cwd: SHIMO_MANAGER_DIR, encoding: 'utf-8', timeout: 60000, stdio: ['pipe', 'pipe', 'pipe'] });
  const idx = output.indexOf('{');
  if (idx < 0) throw new Error('石墨返回数据中没有JSON');
  return JSON.parse(output.slice(idx));
}

function loadTexts(targetDates) {
  console.log('\n[石墨] 读取会员朋友圈文案...');
  const targetSerials = new Map();
  const targetDateStrs = new Map();
  const year = new Date().getFullYear();
  for (const mmdd of targetDates) {
    targetSerials.set(mmddToSerial(mmdd), mmdd);
    targetDateStrs.set(`${year}-${mmdd.slice(0, 2)}-${mmdd.slice(2, 4)}`, mmdd);
    targetDateStrs.set(`${mmdd.slice(0, 2)}-${mmdd.slice(2, 4)}`, mmdd); // MM-DD format
  }

  const range = `A${SHIMO_START_ROW}:H${SHIMO_START_ROW + 100}`;
  const data = readShimoSheet(range);
  if (!data.values) throw new Error('石墨返回空数据');

  const map = {};
  for (const row of data.values) {
    const cell = row[0];
    let mmdd = null;
    if (typeof cell === 'number' && targetSerials.has(cell)) mmdd = targetSerials.get(cell);
    else if (typeof cell === 'string' && targetDateStrs.has(cell)) mmdd = targetDateStrs.get(cell);
    if (!mmdd) continue;

    const pyq = String(row[4] || '').trim(); // E列 = 会员朋友圈
    map[mmdd] = pyq;
    console.log(`  ${mmdd} → 文案: ${pyq.slice(0, 40)}...`);
  }
  return map;
}

function mmddToTimestamp(mmdd, hour) {
  const year = new Date().getFullYear();
  const m = parseInt(mmdd.slice(0, 2), 10);
  const d = parseInt(mmdd.slice(2, 4), 10);
  return new Date(year, m - 1, d, hour, 0, 0).getTime();
}

// 查找日期对应的朋友圈图片: {短日期}朋友圈.jpg 或 0401朋友圈.jpg
function findPyqImage(mmdd) {
  const exts = ['.jpg', '.jpeg', '.png'];
  const shortDate = mmdd.replace(/^0/, '');
  for (const ext of exts) {
    for (const name of [`${shortDate}朋友圈`, `${mmdd}朋友圈`, mmdd, shortDate]) {
      const p = path.join(MATERIAL_DIR, `${name}${ext}`);
      if (fs.existsSync(p)) return p;
    }
  }
  return null;
}

// ========== API 封装 ==========
async function apiGet(page, url) {
  return page.evaluate(async (u) => {
    const res = await fetch(u);
    const text = await res.text();
    return { status: res.status, data: text ? JSON.parse(text) : null };
  }, url);
}

async function apiPost(page, url, body) {
  return page.evaluate(async (args) => {
    const res = await fetch(args.url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(args.body),
    });
    const text = await res.text();
    return { status: res.status, data: text ? JSON.parse(text) : null, text };
  }, { url, body });
}

async function uploadImage(page, filePath) {
  const fileData = fs.readFileSync(filePath);
  const base64 = fileData.toString('base64');
  const ext = path.extname(filePath).toLowerCase();
  const mimeType = ext === '.png' ? 'image/png' : 'image/jpeg';
  const fileName = path.basename(filePath);

  return page.evaluate(async (args) => {
    const binary = atob(args.base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    const blob = new Blob([bytes], { type: args.mimeType });

    const formData = new FormData();
    formData.append('file', blob, args.fileName);
    formData.append('prefix', 'dora-momenttask');

    const res = await fetch(args.uploadUrl, { method: 'POST', body: formData });
    const text = await res.text();
    let data = null;
    try { data = JSON.parse(text); } catch {}
    return { status: res.status, data, text: text.slice(0, 500) };
  }, { base64, mimeType, fileName, uploadUrl: UPLOAD_URL });
}

// ========== 主流程 ==========
(async () => {
  const textsMap = loadTexts(TARGET_DATES);

  // 检查数据
  for (const mmdd of TARGET_DATES) {
    if (!textsMap[mmdd]) {
      console.error(`[ERROR] ${mmdd} 无文案`);
      process.exit(1);
    }
  }

  const context = await chromium.launchPersistentContext(USER_DATA_DIR, {
    headless: false,
    viewport: { width: 1440, height: 900 },
    ignoreHTTPSErrors: true,
    userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
  });

  const page = context.pages()[0] || await context.newPage();

  try {
    console.log('\n[1] 获取登录态...');
    await page.goto('https://dora.zhenguanyu.com/emon/', { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForTimeout(3000);

    const user = await apiGet(page, 'https://dora.zhenguanyu.com/dora-cms/api/users/current/v2');
    if (!user.data?.name) {
      console.log('  未登录，请在浏览器中登录...');
      await waitForLogin(page);
      await page.goto('https://dora.zhenguanyu.com/emon/', { waitUntil: 'domcontentloaded', timeout: 30000 });
      await page.waitForTimeout(2000);
    }
    console.log(`  已登录: ${user.data?.name || '(unknown)'}`);

    // [2] 获取模板任务（搜"会员百科朋友圈"）
    console.log('\n[2] 获取模板任务...');
    const listRes = await apiPost(page, `${API_BASE}/sns/task/list`, {
      name: '会员百科朋友圈',
      creator: 'jianghuinanbj',
      bizId: BIZ_ID,
      page: 0,
      pageSize: 10,
    });
    const tasks = listRes.data?.list || [];
    const templateTask = tasks[0];
    if (!templateTask) {
      console.error('  未找到会员朋友圈模板任务！');
      await context.close();
      process.exit(1);
    }
    console.log(`  模板: ${templateTask.name} (${templateTask.taskId})`);

    // 获取详情和发送者
    const detail = await apiGet(page, `${API_BASE}/sns/task/detail?bizId=${BIZ_ID}&taskId=${templateTask.taskId}`);
    const td = detail.data;
    const sendersRes = await apiGet(page, `${API_BASE}/sns/task/sender?bizId=${BIZ_ID}&taskId=${templateTask.taskId}`);
    const senderIds = (sendersRes.data || []).map(s => String(s.remoteId));
    console.log(`  发送者: ${senderIds.length}个`);
    console.log(`  commonGroupId: ${td.commonGroup?.id}`);
    console.log(`  有自动评论: ${td.addComments?.length > 0 ? '是' : '否'}`);

    // [3] 逐日上传图片并创建任务
    console.log('\n[3] 开始创建任务...');

    for (let i = 0; i < TARGET_DATES.length; i++) {
      const mmdd = TARGET_DATES[i];
      const text = textsMap[mmdd];

      console.log(`\n${'='.repeat(50)}`);
      console.log(`  ${i + 1}/${TARGET_DATES.length}: ${mmdd}`);

      // 查找并上传图片
      const imagePath = findPyqImage(mmdd);
      if (!imagePath) {
        console.log(`  [SKIP] 未找到图片（${mmdd}朋友圈.jpg/png）`);
        continue;
      }
      console.log(`  图片: ${path.basename(imagePath)}`);

      const uploadRes = await uploadImage(page, imagePath);
      if (uploadRes.status !== 200) {
        console.log(`  [SKIP] 上传失败: ${uploadRes.status} ${uploadRes.text}`);
        continue;
      }
      const { url: imgUrl, md5, size } = uploadRes.data;
      console.log(`  上传成功`);

      const taskName = `${mmdd}会员百科朋友圈`;
      const startTime = mmddToTimestamp(mmdd, 12);

      // 从模板复制 addComments（不修改 emoji）
      const addComments = td.addComments || [];

      // 动态更新 addedTimeTo 为当天 23:59:59
      const customerFilterModule = JSON.parse(JSON.stringify(td.customerFilterModule));
      if (customerFilterModule?.conditionGroups?.[0]?.andCondition) {
        const year = new Date().getFullYear();
        const m = parseInt(mmdd.slice(0, 2), 10);
        const d = parseInt(mmdd.slice(2, 4), 10);
        customerFilterModule.conditionGroups[0].andCondition.addedTimeTo =
          new Date(year, m - 1, d, 23, 59, 59).getTime();
      }

      const createBody = {
        bizId: BIZ_ID,
        bizUniqueId: Array.from({ length: 32 }, () => Math.floor(Math.random() * 16).toString(16)).join(''),
        taskName,
        commonGroupId: td.commonGroup?.id || 81,
        users: { bizId: BIZ_ID, remoteIds: senderIds },
        customerFilterModule,
        snsContent: {
          messages: [
            { contentType: 'TEXT', content: text },
            { contentType: 'PICTURE', bigPicture: { index: 0, url: imgUrl, md5, size } },
          ],
        },
        triggerType: 2,
        startTime,
        addComments,
      };

      console.log(`  任务名: ${taskName}`);
      console.log(`  发送时间: ${new Date(startTime).toLocaleString('zh-CN')}`);

      const createRes = await apiPost(page, `${API_BASE}/sns/task/create`, createBody);
      if (createRes.status === 200) {
        console.log(`  ✓ 创建成功: ${taskName}`);
      } else {
        console.log(`  ✗ 创建失败: ${createRes.status} ${createRes.text?.slice(0, 200)}`);
      }

      await page.waitForTimeout(500);
    }

    console.log(`\n${'='.repeat(50)}`);
    console.log(`  全部完成！共 ${TARGET_DATES.length} 天`);
    console.log(`${'='.repeat(50)}`);

  } catch (err) {
    console.error('执行出错:', err.message);
  } finally {
    await context.close();
  }
})();

// ========== 辅助函数 ==========
async function waitForLogin(page) {
  let stableCount = 0;
  for (let i = 0; i < 180; i++) {
    const url = await page.url();
    const hasContent = url.includes('dora.zhenguanyu.com/emon') && await page.evaluate(() =>
      document.body?.textContent?.includes('Emon') || false
    ).catch(() => false);
    if (hasContent) {
      stableCount++;
      if (stableCount >= 3) return;
    } else {
      stableCount = 0;
    }
    if (i > 0 && i % 15 === 0) console.log(`  [${i}s] 等待登录...`);
    await page.waitForTimeout(1000);
  }
}
