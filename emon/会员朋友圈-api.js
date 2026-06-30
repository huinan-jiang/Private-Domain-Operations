/**
 * 会员朋友圈任务 - API 版本
 * 直接通过 API 创建朋友圈任务，不需要 Playwright 操控页面
 * 仍需 Playwright 获取登录态（cookie）
 *
 * 使用：node 会员朋友圈-api.js 0607
 *       node 会员朋友圈-api.js 0607 0614
 */

const { chromium } = require('playwright');
const { execSync } = require('child_process');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');

// ========== 配置 ==========
const SHIMO_MANAGER_DIR = '/Users/kanyun/Downloads/开发相关/shimo-manager';
const SHIMO_SHEET_GUID = 'kyY7v4WpxbRzf6xR';
const SHIMO_SHEET_NAME = '百科私域推送';
const SHIMO_START_ROW = 211;

const USER_DATA_DIR = path.join(__dirname, 'user-data');
const API_BASE = 'https://dora.zhenguanyu.com/dora-emon-flow-pool-console/api';
const UPLOAD_URL = 'https://dora.zhenguanyu.com/dora-gallery/api/uploads/repeat';
const BIZ_ID = 2;
const COMMON_GROUP_ID = 81; // 朋友圈
const MATERIAL_DIR = path.join(__dirname, '素材');

// ========== 解析命令行参数 ==========
const args = process.argv.slice(2);
let DACU_MODE = false;
const filteredArgs = args.filter(a => {
  if (a === '--dacu') { DACU_MODE = true; return false; }
  return true;
});

if (filteredArgs.length === 0) {
  console.log('用法: node 会员朋友圈-api.js <起始日期> [结束日期] [--dacu]');
  console.log('  node 会员朋友圈-api.js 0607 0614   创建 0607~0614');
  console.log('  node 会员朋友圈-api.js 0607         只创建 0607 一天');
  console.log('  --dacu                              大促模式（统一用大促朋友圈图片）');
  process.exit(1);
}

function parseMmdd(s) {
  const mm = parseInt(s.slice(0, 2), 10);
  const dd = parseInt(s.slice(2, 4), 10);
  if (mm < 1 || mm > 12 || dd < 1 || dd > 31) return null;
  return s;
}

const startDate = parseMmdd(filteredArgs[0]);
if (!startDate) { console.error(`无效日期: ${filteredArgs[0]}`); process.exit(1); }
const endDate = filteredArgs[1] ? parseMmdd(filteredArgs[1]) : startDate;
if (!endDate) { console.error(`无效日期: ${filteredArgs[1]}`); process.exit(1); }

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

const TARGET_DATES = dateRange(startDate, endDate);
if (TARGET_DATES.length === 0) { console.error('日期范围无效'); process.exit(1); }
console.log(`目标日期: ${TARGET_DATES.join(', ')} (共${TARGET_DATES.length}天)`);
if (DACU_MODE) console.log('模式: 大促');

// ========== 石墨读取 ==========
function mmddToSerial(mmdd) {
  const year = new Date().getFullYear();
  const m = parseInt(mmdd.slice(0, 2), 10);
  const d = parseInt(mmdd.slice(2, 4), 10);
  return Math.round((Date.UTC(year, m - 1, d) - Date.UTC(1899, 11, 30)) / 86400000);
}

function readShimoSheet(range) {
  const cmd = `bash scripts/read-sheet-values.sh "${SHIMO_SHEET_GUID}" "${SHIMO_SHEET_NAME}!${range}"`;
  const output = execSync(cmd, { cwd: SHIMO_MANAGER_DIR, encoding: 'utf-8', timeout: 30000, stdio: ['pipe', 'pipe', 'pipe'] });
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
    targetDateStrs.set(`${mmdd.slice(0, 2)}-${mmdd.slice(2, 4)}`, mmdd);
  }

  const range = `A${SHIMO_START_ROW}:H${SHIMO_START_ROW + 120}`;
  const data = readShimoSheet(range);
  if (!data.values) throw new Error('石墨返回空数据');

  const map = {};
  for (const row of data.values) {
    const cell = row[0];
    let mmdd = null;
    if (typeof cell === 'number' && targetSerials.has(cell)) mmdd = targetSerials.get(cell);
    else if (typeof cell === 'string' && targetDateStrs.has(cell)) mmdd = targetDateStrs.get(cell);
    if (!mmdd) continue;
    map[mmdd] = String(row[4] || '').trim(); // E列 = 会员朋友圈
    if (map[mmdd]) console.log(`  ${mmdd} → ${map[mmdd].slice(0, 40)}...`);
  }
  return map;
}

// ========== 找图片文件 ==========
function findImage(dateStr) {
  const dir = path.join(MATERIAL_DIR, '朋友圈');
  if (!fs.existsSync(dir)) return null;

  // 大促模式：统一用 大促朋友圈.jpg
  if (DACU_MODE) {
    const dacuPath = path.join(dir, '大促朋友圈.jpg');
    return fs.existsSync(dacuPath) ? dacuPath : null;
  }

  const exts = ['.jpg', '.jpeg', '.png'];
  const shortDate = dateStr.replace(/^0/, '');
  const files = fs.readdirSync(dir);
  for (const f of files) {
    const ext = path.extname(f).toLowerCase();
    if (!exts.includes(ext)) continue;
    const name = path.basename(f, path.extname(f));
    if (name === dateStr || name === shortDate ||
        name === `${dateStr}朋友圈` || name === `${shortDate}朋友圈`) {
      return path.join(dir, f);
    }
  }
  return null;
}

// ========== 工具函数 ==========
function mmddToTimestamp(mmdd, hour = 12) {
  const year = new Date().getFullYear();
  const m = parseInt(mmdd.slice(0, 2), 10);
  const d = parseInt(mmdd.slice(2, 4), 10);
  return new Date(year, m - 1, d, hour, 0, 0).getTime();
}

// ========== API 调用封装 ==========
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

  const result = await page.evaluate(async (args) => {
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

  return result;
}

// ========== 主流程 ==========
(async () => {
  const textsMap = loadTexts(TARGET_DATES);

  const context = await chromium.launchPersistentContext(USER_DATA_DIR, {
    headless: false,
    viewport: { width: 1920, height: 1080 },
    ignoreHTTPSErrors: true,
  });

  const page = context.pages()[0] || await context.newPage();

  try {
    // [1] 获取登录态
    console.log('\n[1] 获取登录态...');
    await page.goto('https://dora.zhenguanyu.com/emon/', { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForTimeout(3000);

    const user = await apiGet(page, 'https://dora.zhenguanyu.com/dora-cms/api/users/current/v2');
    if (!user.data?.name && !user.data?.id) {
      console.log('  未登录，请在浏览器中登录...');
      await waitForLogin(page);
    }
    console.log(`  已登录: ${user.data?.name || user.data?.id || '(checking...)'}`);

    // [2] 获取模板任务（从现有朋友圈任务复制配置）
    console.log('\n[2] 获取模板任务...');
    const listRes = await apiPost(page, `${API_BASE}/sns/task/list`, {
      bizId: BIZ_ID,
      name: '会员百科朋友圈',
      creator: 'jianghuinanbj',
      page: 0,
      pageSize: 10,
    });

    const tasks = listRes.data?.list || [];
    const templateTask = tasks.find(t => t.name && t.name.includes('会员百科朋友圈'));
    if (!templateTask) {
      console.error('  未找到模板任务！');
      console.log('  可用任务:', tasks.slice(0, 5).map(t => t.name));
      await context.close();
      process.exit(1);
    }
    console.log(`  模板: ${templateTask.name} (${templateTask.taskId})`);

    // 获取模板详情
    const detailRes = await apiGet(page, `${API_BASE}/sns/task/detail?taskId=${templateTask.taskId}&bizId=${BIZ_ID}`);
    const td = detailRes.data;
    console.log(`  customerFilterModule: ${td.customerFilterModule ? '有' : '无'}`);

    // 获取发送者列表
    const sendersRes = await apiGet(page, `${API_BASE}/sns/task/sender?taskId=${templateTask.taskId}&bizId=${BIZ_ID}`);
    const senderIds = (sendersRes.data || []).map(s => s.remoteId);
    console.log(`  发送者: ${senderIds.length} 个`);

    // [3] 逐日创建任务
    console.log('\n[3] 开始创建任务...');

    for (let i = 0; i < TARGET_DATES.length; i++) {
      const mmdd = TARGET_DATES[i];
      const text = textsMap[mmdd];
      const imagePath = findImage(mmdd);

      console.log(`\n${'='.repeat(50)}`);
      console.log(`  ${i + 1}/${TARGET_DATES.length}: ${mmdd}`);

      if (!text) {
        console.log('  [SKIP] 无文案');
        continue;
      }
      if (!imagePath) {
        console.log('  [SKIP] 无图片');
        continue;
      }

      // 上传图片
      console.log(`  上传图片: ${path.basename(imagePath)}`);
      const uploadRes = await uploadImage(page, imagePath);
      if (uploadRes.status !== 200 || !uploadRes.data?.url) {
        console.log(`  [FAIL] 图片上传失败: ${uploadRes.status} ${uploadRes.text}`);
        continue;
      }
      const imgUrl = uploadRes.data.url;
      const imgMd5 = uploadRes.data.md5;
      const imgSize = fs.statSync(imagePath).size;
      console.log(`  图片URL: ${imgUrl}`);

      // 构建 snsContent
      const snsContent = {
        messages: [
          {
            contentType: 'TEXT',
            content: text,
          },
          {
            contentType: 'PICTURE',
            bigPicture: {
              index: 0,
              url: imgUrl,
              md5: imgMd5,
              size: imgSize,
            },
          },
        ],
      };

      const taskName = DACU_MODE ? `${mmdd}大促朋友圈` : `${mmdd}会员百科朋友圈`;
      const startTime = mmddToTimestamp(mmdd, 12);

      // 更新 customerFilterModule 的 addedTimeTo 为当天结束时间
      const filterModule = JSON.parse(JSON.stringify(td.customerFilterModule));
      if (filterModule?.conditionGroups?.[0]?.andCondition) {
        filterModule.conditionGroups[0].andCondition.addedTimeTo = startTime + 12 * 3600 * 1000 - 1;
      }

      const createBody = {
        bizId: BIZ_ID,
        bizUniqueId: crypto.randomBytes(16).toString('hex'),
        taskName,
        commonGroupId: COMMON_GROUP_ID,
        users: { bizId: BIZ_ID, remoteIds: senderIds },
        customerFilterModule: filterModule,
        snsContent,
        triggerType: 2,
        startTime,
      };

      // 创建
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
