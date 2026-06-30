/**
 * 会员私信任务 - API 版本
 * 通过 API 直接创建私信任务（3个子分组）
 *
 * 使用：node 会员私信-api.js 0408
 *       node 会员私信-api.js 0408 --dacu
 *
 * 子分组：体验会员(12:00)、小课包(13:00 大促14:00)、纯新用户(14:00 大促13:00)
 * 搜索关键词：连续包月
 * 素材：百科私信（正常）/ 大促-私信（大促）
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
const COMMON_GROUP_ID = 79;
const TAG_ID_HUIYUAN = 163;
const TAG_ID_DACU = 149;

// 私信发送时间（北京时间小时）
const SEND_HOURS = {
  normal: { '体验会员': 12, '小课包': 13, '纯新用户': 14 },
  dacu:   { '体验会员': 12, '纯新用户': 13, '小课包': 14 },
};

// ========== 解析命令行参数 ==========
const args = process.argv.slice(2);
let DACU_MODE = false;
const filteredArgs = args.filter(a => {
  if (a === '--dacu') { DACU_MODE = true; return false; }
  return true;
});

if (filteredArgs.length === 0) {
  console.log('用法: node 会员私信-api.js <日期> [--dacu]');
  process.exit(1);
}

function parseMmdd(s) {
  const mm = parseInt(s.slice(0, 2), 10);
  const dd = parseInt(s.slice(2, 4), 10);
  if (mm < 1 || mm > 12 || dd < 1 || dd > 31) return null;
  return s;
}

const TARGET_DATE = parseMmdd(filteredArgs[0]);
if (!TARGET_DATE) { console.error(`无效日期: ${filteredArgs[0]}`); process.exit(1); }
console.log(`目标日期: ${TARGET_DATE}${DACU_MODE ? ' (大促)' : ''}`);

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

function loadText() {
  console.log('\n[石墨] 读取会员私信文案...');
  const serial = mmddToSerial(TARGET_DATE);
  const year = new Date().getFullYear();
  const dateStr = `${year}-${TARGET_DATE.slice(0,2)}-${TARGET_DATE.slice(2,4)}`;

  const range = `A${SHIMO_START_ROW}:H${SHIMO_START_ROW + 100}`;
  const data = readShimoSheet(range);
  if (!data.values) throw new Error('石墨返回空数据');

  for (const row of data.values) {
    const cell = row[0];
    const mmddStr = `${TARGET_DATE.slice(0,2)}-${TARGET_DATE.slice(2,4)}`;
    if ((typeof cell === 'number' && cell === serial) ||
        (typeof cell === 'string' && (cell === dateStr || cell === mmddStr))) {
      const text = String(row[2] || '').trim(); // C列 = 会员私信
      console.log(`  ${TARGET_DATE} → ${text.slice(0, 40)}...`);
      return text;
    }
  }
  return '';
}

function mmddToTimestamp(mmdd, hour) {
  const year = new Date().getFullYear();
  const m = parseInt(mmdd.slice(0, 2), 10);
  const d = parseInt(mmdd.slice(2, 4), 10);
  return new Date(year, m - 1, d, hour, 0, 0).getTime();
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

// ========== 主流程 ==========
(async () => {
  const TEXT_CONTENT = loadText();
  if (!TEXT_CONTENT) {
    console.error(`[ERROR] ${TARGET_DATE} 无私信文案`);
    process.exit(1);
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
    }
    console.log(`  已登录: ${user.data?.name}`);

    // [2] 搜索模板任务（搜"连续包月"找3个子分组）
    console.log('\n[2] 搜索模板任务...');
    const listRes = await apiPost(page, `${API_BASE}/broadcast/task/list`, {
      name: '连续包月',
      creator: 'jianghuinanbj',
      bizId: BIZ_ID,
      page: 0,
      pageSize: 50,
    });

    const allTasks = listRes.data?.list || [];
    console.log(`  搜索到 ${allTasks.length} 条`);

    // 找最新日期的一组（排除目标日期），每组3条
    const datePattern = /^(\d{4})/;
    let maxDate = '';
    for (const t of allTasks) {
      const m = t.name.match(datePattern);
      if (m && m[1] > maxDate && m[1] !== TARGET_DATE) maxDate = m[1];
    }
    // 去重：每种子分组只取第一条（最新的）
    const seen = new Set();
    const templateTasks = [];
    for (const t of allTasks.filter(t => t.name.startsWith(maxDate))) {
      const subGroup = t.name.replace(/^\d{4}/, ''); // 去掉日期前缀，剩下子分组名
      if (!seen.has(subGroup)) {
        seen.add(subGroup);
        templateTasks.push(t);
      }
    }
    console.log(`  模板日期: ${maxDate}, 共 ${templateTasks.length} 条:`);
    for (const t of templateTasks) {
      console.log(`    ${t.name} (${t.taskId})`);
    }

    if (templateTasks.length === 0) {
      console.error('  未找到模板任务！');
      await context.close();
      process.exit(1);
    }

    // [3] 获取素材卡片
    console.log('\n[3] 获取素材卡片...');
    const tagId = DACU_MODE ? TAG_ID_DACU : TAG_ID_HUIYUAN;
    const materialsRes = await apiGet(page, `${API_BASE}/materials?uploaderName=&uploaderLdap=&types=MINI_PROGRAM&tagId=${tagId}&pageSize=50&page=0&bizId=${BIZ_ID}`);
    const materials = materialsRes.data?.list || [];
    const materialByRemark = {};
    for (const m of materials) { if (m.remark) materialByRemark[m.remark] = m; }

    const remarkKey = DACU_MODE ? '大促-私信' : '百科私信';
    const material = materialByRemark[remarkKey];
    if (!material) {
      console.error(`  未找到素材「${remarkKey}」`);
      await context.close();
      process.exit(1);
    }
    const materialContent = JSON.parse(material.content);
    console.log(`  素材: ${remarkKey} (id=${material.id})`);

    // [4] 逐个创建
    console.log('\n[4] 创建私信任务...');
    const hours = DACU_MODE ? SEND_HOURS.dacu : SEND_HOURS.normal;

    for (let i = 0; i < templateTasks.length; i++) {
      const tmpl = templateTasks[i];
      console.log(`\n${'='.repeat(50)}`);
      console.log(`  ${i + 1}/${templateTasks.length}: ${tmpl.name}`);

      // 获取模板详情
      const detail = await apiGet(page, `${API_BASE}/broadcast/task/detail?taskId=${tmpl.taskId}`);
      const td = detail.data;

      // 获取发送者
      const sendersRes = await apiGet(page, `${API_BASE}/broadcast/task/sender?taskId=${tmpl.taskId}`);
      const senderIds = sendersRes.data.map(s => s.remoteId);
      console.log(`  发送者: ${senderIds.length} 个`);

      // 新名称：替换日期前缀
      let newName;
      if (DACU_MODE) {
        newName = tmpl.name.replace(/^\d{4}(大促|连续包月)?/, TARGET_DATE + '大促');
      } else {
        newName = tmpl.name.replace(/^\d{4}(大促)?/, TARGET_DATE);
      }
      console.log(`  名称: ${tmpl.name} → ${newName}`);

      // 确定发送时间
      let sendHour = 12;
      for (const [keyword, hour] of Object.entries(hours)) {
        if (tmpl.name.includes(keyword)) { sendHour = hour; break; }
      }
      const startTime = mmddToTimestamp(TARGET_DATE, sendHour);
      console.log(`  发送时间: ${sendHour}:00`);

      // 构建 messageContents（文字 + 小程序）
      const messageContents = [];

      // 复用模板的 msgContent 结构，替换文案和素材
      for (const msg of td.msgContent) {
        if (msg.contentType === 'TEXT') {
          messageContents.push({
            ...msg,
            content: `${TEXT_CONTENT}`,
            ats: undefined, // 私信不需要 @所有人
          });
        } else if (msg.contentType === 'MINI_PROGRAM') {
          messageContents.push({
            ...msg,
            title: materialContent.title || msg.title,
            sourceName: materialContent.sourceName || msg.sourceName,
            iconUrl: materialContent.iconUrl || msg.iconUrl,
            md5: materialContent.md5,
            mainPictureUrl: materialContent.mainPictureUrl,
            appId: materialContent.appId || msg.appId,
            path: materialContent.path || msg.path,
            userName: materialContent.userName || msg.userName,
          });
        } else {
          messageContents.push(msg);
        }
      }

      // 构建请求体
      const createBody = {
        messageContents,
        triggerType: 2,
        taskPlan: td.taskPlan || 2,
        startTime,
        prepareMode: td.prepareMode || 0,
        name: newName,
        commonGroupId: COMMON_GROUP_ID,
        targetType: td.targetType,
        createType: td.createType || 0,
        scopeAll: false,
        sendFilterModule: td.sendFilterModule,
        priorityOrderType: 2,
        users: { remoteIds: senderIds, bizId: BIZ_ID },
        bizId: BIZ_ID,
        bizUniqueId: crypto.randomBytes(16).toString('hex'),
      };

      // 创建
      const createRes = await apiPost(page, `${API_BASE}/broadcast/task/create`, createBody);
      if (createRes.status === 200) {
        console.log(`  ✓ 创建成功`);
      } else {
        console.log(`  ✗ 创建失败: ${createRes.status} ${createRes.text?.slice(0, 200)}`);
      }

      await page.waitForTimeout(500);
    }

    console.log(`\n${'='.repeat(50)}`);
    console.log(`  全部完成！共 ${templateTasks.length} 个私信任务`);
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
    if (hasContent) { stableCount++; if (stableCount >= 3) return; } else { stableCount = 0; }
    if (i > 0 && i % 15 === 0) console.log(`  [${i}s] 等待登录...`);
    await page.waitForTimeout(1000);
  }
}
