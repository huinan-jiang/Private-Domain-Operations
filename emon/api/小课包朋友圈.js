/**
 * 小课包朋友圈任务 - API 版本
 * 通过 sns/task API 直接创建朋友圈任务
 *
 * 使用：node 小课包朋友圈.js 0407
 *       node 小课包朋友圈.js 0407 0413
 *
 * 数据源：石墨表格 H列=小课包朋友圈文案
 * 素材：素材/小课包朋友圈/{主题}·百科朋友圈.jpg
 * 发送时间：19:00
 * 任务名：0407非洲动物百科朋友圈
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
const MATERIAL_DIR = path.join(__dirname, '..', '素材', '小课包朋友圈');
const API_BASE = 'https://dora.zhenguanyu.com/dora-emon-flow-pool-console/api';
const UPLOAD_URL = 'https://dora.zhenguanyu.com/dora-gallery/api/uploads/repeat';
const BIZ_ID = 2;
const COMMON_GROUP_ID = 81; // 朋友圈用的百科分组

// 14个已知小课包主题
const KNOWN_THEMES = [
  '蘑菇', '火星', '月球', '钟表', '建筑里的神兽', '有毒生物',
  '伪装大师', '非洲动物', '故宫', '敦煌', '钱币', '四大发明', '极地动物', '长江黄河'
];

// 主题 → 排除的企微标签ID（已购该主题的用户）
const THEME_EXCLUDE_TAG = {
  '蘑菇': 'etVvRkDwAAjuNwsjhkiT7In7Qlwxai7w',       // 已购买蘑菇用户
  '火星': 'etVvRkDwAAzV1gV_Dao2UnSmNsiYPvUA',       // 小课包-火星用户
  '月球': 'etVvRkDwAA93ueSM-WVw-01--VIzAfqg',       // 小课包-月球用户
  '钟表': 'etVvRkDwAA1pbSGrErKUAfn0DAno62Sg',       // 已购钟表用户
  '建筑里的神兽': 'etVvRkDwAAtueySi3GNA1-aRT4H74zcA', // 已购建筑里的神兽用户
  '有毒生物': 'etVvRkDwAAYBMaohH_wNlMkpKfgvuMiA',   // 已购有毒生物用户
  '伪装大师': 'etVvRkDwAAvS0PrBhEnumXrZDLrVd06g',   // 已购伪装大师用户
  '非洲动物': 'etVvRkDwAAi68YbF4s8Mdg0SZQ78R21A',   // 已购非洲动物用户
  '敦煌': 'etVvRkDwAACmzb2f4QaJGBuDzO4KBa7w',       // 已购敦煌用户
  '钱币': 'etVvRkDwAAxK34YFdKV2_H-y6RrygTGQ',       // 已购钱币用户
  '四大发明': 'etVvRkDwAAHVea7XTX6gZOyX-aQY-Iiw',   // 已购四大发明用户
  '极地动物': 'etVvRkDwAAivQPK3A4PI8vrOcIYrFgbg',   // 小课包-极地动物
  '长江黄河': 'etVvRkDwAAZkqfQ-vh-7NDQzjbTXkhAA',   // 已购长江黄河用户
};

// 主题 → emoji（用于自动评论）
const THEME_EMOJI = {
  '蘑菇': '🍄',
  '火星': '🚀',
  '月球': '🌙',
  '钟表': '⏰',
  '建筑里的神兽': '🐉',
  '有毒生物': '☠️',
  '伪装大师': '🦎',
  '非洲动物': '🦁',
  '故宫': '🏯',
  '敦煌': '🏜️',
  '钱币': '🪙',
  '四大发明': '🧭',
  '极地动物': '🐧',
  '长江黄河': '🌊',
};

// ========== 解析命令行参数 ==========
const args = process.argv.slice(2);
if (args.length === 0) {
  console.log('用法: node 小课包朋友圈.js <起始日期> [结束日期]');
  console.log('  node 小课包朋友圈.js 0407 0413   创建 0407~0413 共7天');
  console.log('  node 小课包朋友圈.js 0407         只创建 0407 一天');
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

function detectTheme(text) {
  if (!text) return null;
  for (const theme of KNOWN_THEMES) {
    if (text.includes(theme)) return theme;
  }
  if (text.includes('神兽') || text.includes('建筑')) return '建筑里的神兽';
  if (text.includes('伪装') || text.includes('隐身')) return '伪装大师';
  if (text.includes('有毒') || text.includes('毒物') || text.includes('毒术')) return '有毒生物';
  if (text.includes('四大')) return '四大发明';
  if (text.includes('非洲') || text.includes('草原')) return '非洲动物';
  if (text.includes('极地') || text.includes('🐧')) return '极地动物';
  if (text.includes('钱') || text.includes('钱币')) return '钱币';
  if (text.includes('长江') || text.includes('黄河')) return '长江黄河';
  if (text.includes('菌菇') || text.includes('菌')) return '蘑菇';
  if (text.includes('时间') || text.includes('齿轮')) return '钟表';
  return null;
}

function loadTexts(targetDates) {
  console.log('\n[石墨] 读取小课包朋友圈文案...');
  const targetSerials = new Map();
  const targetDateStrs = new Map();
  const year = new Date().getFullYear();
  for (const mmdd of targetDates) {
    targetSerials.set(mmddToSerial(mmdd), mmdd);
    targetDateStrs.set(`${year}-${mmdd.slice(0, 2)}-${mmdd.slice(2, 4)}`, mmdd);
    targetDateStrs.set(`${mmdd.slice(0, 2)}-${mmdd.slice(2, 4)}`, mmdd); // MM-DD format
  }

  const range = `A${SHIMO_START_ROW}:H${SHIMO_START_ROW + 140}`;
  const data = readShimoSheet(range);
  if (!data.values) throw new Error('石墨返回空数据');

  const map = {};
  for (const row of data.values) {
    const cell = row[0];
    let mmdd = null;
    if (typeof cell === 'number' && targetSerials.has(cell)) mmdd = targetSerials.get(cell);
    else if (typeof cell === 'string' && targetDateStrs.has(cell)) mmdd = targetDateStrs.get(cell);
    if (!mmdd) continue;

    const pyq = String(row[7] || '').trim();    // H列 = 小课包朋友圈
    const sixin = String(row[5] || '').trim();   // F列 = 小课包私信（辅助识别主题）
    const shequn = String(row[6] || '').trim();  // G列 = 小课包社群

    // 识别主题
    let theme = detectTheme(sixin.replace('裂变', ''));
    if (!theme) theme = detectTheme(pyq);
    if (!theme) theme = detectTheme(shequn);

    map[mmdd] = { text: pyq, theme };
    console.log(`  ${mmdd} → 主题: ${theme || '未知'}, 文案: ${pyq.slice(0, 40)}...`);
  }
  return map;
}

function mmddToTimestamp(mmdd, hour) {
  const year = new Date().getFullYear();
  const m = parseInt(mmdd.slice(0, 2), 10);
  const d = parseInt(mmdd.slice(2, 4), 10);
  return new Date(year, m - 1, d, hour, 0, 0).getTime();
}

// 查找主题对应的朋友圈图片
function findPyqImage(theme) {
  const exts = ['.jpg', '.jpeg', '.png'];
  for (const ext of exts) {
    const p = path.join(MATERIAL_DIR, `${theme}·百科朋友圈${ext}`);
    if (fs.existsSync(p)) return p;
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
    const d = textsMap[mmdd];
    if (!d || !d.text || !d.theme) {
      console.error(`[ERROR] ${mmdd} 数据缺失（文案: ${d?.text ? '有' : '无'}, 主题: ${d?.theme || '无'}）`);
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

    // [2] 获取模板任务（搜一个最近的小课包朋友圈任务）
    console.log('\n[2] 获取模板任务...');
    const listRes = await apiPost(page, `${API_BASE}/sns/task/list`, {
      name: '百科朋友圈',
      creator: 'jianghuinanbj',
      bizId: BIZ_ID,
      page: 0,
      pageSize: 50,
    });
    const tasks = listRes.data?.list || [];
    // 排除"会员"，找包含已知主题名的（即小课包朋友圈任务）
    const templateTask = tasks.find(t =>
      !t.name.includes('会员') &&
      KNOWN_THEMES.some(theme => t.name.includes(theme))
    );
    if (!templateTask) {
      console.error('  未找到小课包朋友圈模板任务！');
      console.log('  搜索结果:', tasks.slice(0, 10).map(t => t.name));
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

    // [3] 上传各主题图片（同主题只上传一次）
    console.log('\n[3] 上传朋友圈图片...');
    const neededThemes = new Set(TARGET_DATES.map(d => textsMap[d].theme));
    const themeImageMap = {}; // theme → { url, md5, size }

    for (const theme of neededThemes) {
      const imagePath = findPyqImage(theme);
      if (!imagePath) {
        console.log(`  [WARN] ${theme}: 未找到图片（${theme}·百科朋友圈.jpg/png）`);
        continue;
      }

      const uploadRes = await uploadImage(page, imagePath);
      if (uploadRes.status !== 200) {
        console.log(`  [WARN] ${theme}: 上传失败 ${uploadRes.status} ${uploadRes.text}`);
        continue;
      }
      const { url, md5, size } = uploadRes.data;
      themeImageMap[theme] = { url, md5, size };
      console.log(`  ${theme} → ${path.basename(imagePath)} 上传成功`);
    }

    // [4] 逐日创建任务
    console.log('\n[4] 开始创建任务...');

    for (let i = 0; i < TARGET_DATES.length; i++) {
      const mmdd = TARGET_DATES[i];
      const { text, theme } = textsMap[mmdd];

      console.log(`\n${'='.repeat(50)}`);
      console.log(`  ${i + 1}/${TARGET_DATES.length}: ${mmdd} 【${theme}】`);

      const imageInfo = themeImageMap[theme];
      if (!imageInfo) {
        console.log(`  [SKIP] 无图片，跳过`);
        continue;
      }

      const taskName = `${mmdd}${theme}百科朋友圈`;
      const startTime = mmddToTimestamp(mmdd, 19);

      // 自动评论：主题emoji + 链接
      const linkMatch = text.match(/https?:\/\/[^\s]+/);
      const firstLink = linkMatch ? linkMatch[0] : '';
      const emoji = THEME_EMOJI[theme] || '🐒';
      const commentContent = firstLink
        ? `${emoji}0.1元「${theme}」：${firstLink}`
        : `${emoji}0.1元「${theme}」`;

      // 动态构建 customerFilterModule：排除已购该主题用户，addedTimeTo=当天23:59:59
      const addedTimeTo = mmddToTimestamp(mmdd, 23) + 59 * 60 * 1000 + 59 * 1000; // 23:59:59
      const excludeTagId = THEME_EXCLUDE_TAG[theme];
      const customerFilterModule = JSON.parse(JSON.stringify(td.customerFilterModule));
      // 更新 addedTimeTo
      if (customerFilterModule.conditionGroups?.[0]?.andCondition) {
        customerFilterModule.conditionGroups[0].andCondition.addedTimeTo = addedTimeTo;
      }
      // 更新排除标签：保留"百科老用户"固定标签 + 当前主题的已购标签
      if (excludeTagId && customerFilterModule.conditionGroups?.[0]?.notCondition) {
        const BAIKE_OLD_USER_TAG = 'etVvRkDwAARVHf2hUhS1DhZP7alaZWQw'; // 百科老用户（固定）
        customerFilterModule.conditionGroups[0].notCondition.weComTagIds = [BAIKE_OLD_USER_TAG, excludeTagId];
      }

      const createBody = {
        bizId: BIZ_ID,
        bizUniqueId: Array.from({ length: 32 }, () => Math.floor(Math.random() * 16).toString(16)).join(''),
        taskName,
        commonGroupId: COMMON_GROUP_ID,
        users: { bizId: BIZ_ID, remoteIds: senderIds },
        customerFilterModule,
        snsContent: {
          messages: [
            { contentType: 'TEXT', content: text },
            { contentType: 'PICTURE', bigPicture: { index: 0, url: imageInfo.url, md5: imageInfo.md5, size: imageInfo.size } },
          ],
        },
        triggerType: 2,
        startTime,
        addComments: [
          { index: 1, content: commentContent, waitingTime: 1, timeUnit: 'SECOND' },
        ],
      };

      console.log(`  任务名: ${taskName}`);
      console.log(`  发送时间: ${new Date(startTime).toLocaleString('zh-CN')}`);
      console.log(`  排除标签: ${excludeTagId ? '已购' + theme : '无'}`);
      console.log(`  addedTimeTo: ${new Date(addedTimeTo).toLocaleString('zh-CN')}`);
      console.log(`  评论: ${commentContent}`);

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
