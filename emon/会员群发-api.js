/**
 * 会员群发任务 - API 版本
 * 直接通过 API 创建群发任务，不需要 Playwright 操控页面
 * 仍需 Playwright 获取登录态（cookie）
 *
 * 使用：node 会员群发-api.js 0407
 *       node 会员群发-api.js 0407 0413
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
const BIZ_ID = 2;
const COMMON_GROUP_ID = 79; // 百科
const TAG_ID_HUIYUAN = 163; // 百科-会员
const TAG_ID_DACU = 149; // 百科-测试+大促

// ========== 解析命令行参数 ==========
const args = process.argv.slice(2);
let DACU_MODE = false;
const filteredArgs = args.filter(a => {
  if (a === '--dacu') { DACU_MODE = true; return false; }
  return true;
});

if (filteredArgs.length === 0) {
  console.log('用法: node 会员群发-api.js <起始日期> [结束日期] [--dacu]');
  console.log('  node 会员群发-api.js 0407 0413   创建 0407~0413 共7天');
  console.log('  node 会员群发-api.js 0407         只创建 0407 一天');
  console.log('  --dacu                            大促模式（素材分组用百科-测试+大促）');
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
  console.log('\n[石墨] 读取会员社群文案...');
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
    map[mmdd] = String(row[3] || '').trim(); // D列 = 会员社群
    console.log(`  ${mmdd} → ${map[mmdd].slice(0, 40)}...`);
  }
  return map;
}

function mmddToWeekday(mmdd) {
  const year = new Date().getFullYear();
  return ['日', '一', '二', '三', '四', '五', '六'][new Date(year, parseInt(mmdd.slice(0, 2), 10) - 1, parseInt(mmdd.slice(2, 4), 10)).getDay()];
}

function mmddToTimestamp(mmdd, hour = 12) {
  const year = new Date().getFullYear();
  const m = parseInt(mmdd.slice(0, 2), 10);
  const d = parseInt(mmdd.slice(2, 4), 10);
  // 北京时间 = UTC+8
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

// ========== 主流程 ==========
(async () => {
  const textsMap = loadTexts(TARGET_DATES);

  // 启动浏览器获取登录态
  const context = await chromium.launchPersistentContext(USER_DATA_DIR, {
    headless: false,
    viewport: { width: 1440, height: 900 },
    ignoreHTTPSErrors: true,
    userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
  });

  const page = context.pages()[0] || await context.newPage();

  try {
    // 打开 emon 页面获取登录态
    console.log('\n[1] 获取登录态...');
    await page.goto('https://dora.zhenguanyu.com/emon/', { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForTimeout(3000);

    // 检查登录
    const user = await apiGet(page, 'https://dora.zhenguanyu.com/dora-cms/api/users/current/v2');
    if (!user.data?.name) {
      console.log('  未登录，请在浏览器中登录...');
      await waitForLogin(page);
      await page.goto('https://dora.zhenguanyu.com/emon/', { waitUntil: 'domcontentloaded', timeout: 30000 });
      await page.waitForTimeout(2000);
    }
    console.log(`  已登录: ${user.data?.name || '(unknown)'}`);

    // [2] 获取模板任务
    console.log('\n[2] 获取模板任务...');
    const searchName = DACU_MODE ? '大促会员百科群发' : '会员百科群发';
    const listRes = await apiPost(page, `${API_BASE}/broadcast/task/list`, {
      name: searchName,
      creator: 'jianghuinanbj',
      bizId: BIZ_ID,
      page: 0,
      pageSize: 50,
    });

    const tasks = listRes.data?.list || [];
    // 找一条正确的模板任务（大促模式找含"大促"的，正常模式找不含"大促"的）
    const templateTask = tasks.find(t =>
      DACU_MODE ? t.name.includes('大促') : !t.name.includes('大促')
    );
    if (!templateTask) {
      console.error('  未找到模板任务！');
      console.log('  可用任务:', tasks.slice(0, 5).map(t => t.name));
      await context.close();
      process.exit(1);
    }
    console.log(`  模板: ${templateTask.name} (${templateTask.taskId})`);

    // 获取详情
    const detail = await apiGet(page, `${API_BASE}/broadcast/task/detail?taskId=${templateTask.taskId}`);
    const td = detail.data;
    console.log(`  msgContent: ${td.msgContent?.length} 条`);

    // 获取发送者
    const sendersRes = await apiGet(page, `${API_BASE}/broadcast/task/sender?taskId=${templateTask.taskId}`);
    const senderIds = sendersRes.data.map(s => s.remoteId);
    console.log(`  发送者: ${senderIds.length} 个`);

    // [3] 获取素材卡片
    console.log('\n[3] 获取素材库卡片...');
    const tagId = DACU_MODE ? TAG_ID_DACU : TAG_ID_HUIYUAN;
    const materialsRes = await apiGet(page, `${API_BASE}/materials?uploaderName=&uploaderLdap=&types=MINI_PROGRAM&tagId=${tagId}&pageSize=50&page=0&bizId=${BIZ_ID}`);
    const materials = materialsRes.data?.list || [];
    console.log(`  素材数量: ${materials.length}`);

    // 建立备注→素材映射
    const materialByRemark = {};
    for (const m of materials) {
      if (m.remark) materialByRemark[m.remark] = m;
    }
    const remarkKeys = Object.keys(materialByRemark);
    console.log(`  备注列表: ${remarkKeys.join(', ')}`);

    // [4] 逐日创建任务
    console.log('\n[4] 开始创建任务...');

    for (let i = 0; i < TARGET_DATES.length; i++) {
      const mmdd = TARGET_DATES[i];
      const weekday = mmddToWeekday(mmdd);
      const text = textsMap[mmdd];

      console.log(`\n${'='.repeat(50)}`);
      console.log(`  ${i + 1}/${TARGET_DATES.length}: ${mmdd} 周${weekday}`);

      if (!text) {
        console.log('  [WARN] 无文案，跳过');
        continue;
      }

      // 任务名
      const taskName = DACU_MODE ? `${mmdd}大促会员百科群发` : `${mmdd}会员百科群发`;

      // 选素材卡片
      const remarkKey = DACU_MODE ? '大促-社群' : `百科社群周${weekday}`;
      const material = materialByRemark[remarkKey];
      if (!material) {
        console.log(`  [SKIP] 未找到素材「${remarkKey}」`);
        continue;
      }
      const materialContent = JSON.parse(material.content);
      console.log(`  素材: ${remarkKey} (id=${material.id})`);

      // 构建 messageContents
      const messageContents = [
        // 文字条目
        {
          messageType: 0,
          senderName: null,
          time: 0,
          flag: 0,
          quoteMsgRemoteId: 0,
          content: ` emonAt{0} \n${text}`,
          ats: [{ atRemoteId: '0', atName: '@所有人' }],
          contentType: 'TEXT',
        },
        // 小程序条目（从素材卡片获取）
        {
          messageType: 0,
          senderName: null,
          time: 0,
          flag: 0,
          title: materialContent.title || '点击享新人首月59元',
          sourceName: materialContent.sourceName || '斑马百科app',
          iconUrl: materialContent.iconUrl,
          md5: materialContent.md5,
          mainPictureUrl: materialContent.mainPictureUrl,
          appId: materialContent.appId,
          path: materialContent.path,
          userName: materialContent.userName,
          contentType: 'MINI_PROGRAM',
        },
      ];

      // 发送时间（北京时间 12:00）
      const startTime = mmddToTimestamp(mmdd, 12);

      // 构建请求体
      const createBody = {
        messageContents,
        triggerType: 2, // 定时
        taskPlan: td.taskPlan || 2,
        startTime,
        prepareMode: td.prepareMode || 0,
        name: taskName,
        commonGroupId: COMMON_GROUP_ID,
        targetType: td.targetType || 2,
        createType: td.createType || 0,
        scopeAll: false,
        sendFilterModule: td.sendFilterModule,
        priorityOrderType: 2,
        users: { remoteIds: senderIds, bizId: BIZ_ID },
        bizId: BIZ_ID,
        bizUniqueId: crypto.randomBytes(16).toString('hex'),
      };

      // 预检
      const checkRes = await apiPost(page, `${API_BASE}/broadcast/task/check-before-create`, createBody);
      if (checkRes.status !== 200) {
        console.log(`  [WARN] 预检失败: ${checkRes.status} ${JSON.stringify(checkRes.data)}`);
      }

      // 创建
      const createRes = await apiPost(page, `${API_BASE}/broadcast/task/create`, createBody);
      if (createRes.status === 200) {
        console.log(`  ✓ 创建成功: ${taskName}`);
      } else {
        console.log(`  ✗ 创建失败: ${createRes.status} ${createRes.text?.slice(0, 200)}`);
      }

      // 间隔一下避免太快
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
