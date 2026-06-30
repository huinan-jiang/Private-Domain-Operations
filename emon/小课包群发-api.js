/**
 * 小课包群发任务 - API 版本
 * 直接通过 API 创建群发任务，不需要 Playwright 操控页面
 * 仍需 Playwright 获取登录态（cookie）
 *
 * 使用：node 小课包群发-api.js 0407
 *       node 小课包群发-api.js 0407 0413
 *
 * 数据源：石墨表格 → G列(小课包社群文案)
 * 素材：按主题名从素材标签分组中获取对应卡片
 * 发送时间：19:00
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

// 14个已知小课包主题
const KNOWN_THEMES = [
  '蘑菇', '火星', '月球', '钟表', '建筑里的神兽', '有毒生物',
  '伪装大师', '非洲动物', '故宫', '敦煌', '钱币', '四大发明', '极地动物', '长江黄河'
];

// 素材库备注名中主题可能与实际主题名不一致的映射
const REMARK_ALIAS = {
  '建筑里的神兽': '建筑神兽',
};

// ========== 解析命令行参数 ==========
const args = process.argv.slice(2);
if (args.length === 0) {
  console.log('用法: node 小课包群发-api.js <起始日期> [结束日期]');
  console.log('  node 小课包群发-api.js 0407 0413   创建 0407~0413 共7天');
  console.log('  node 小课包群发-api.js 0407         只创建 0407 一天');
  console.log('\n数据源: 石墨表格 → G列(小课包社群)');
  console.log('发送时间: 19:00');
  process.exit(1);
}

function parseMmdd(s) {
  const mm = parseInt(s.slice(0, 2), 10);
  const dd = parseInt(s.slice(2, 4), 10);
  if (mm < 1 || mm > 12 || dd < 1 || dd > 31) return null;
  return s;
}

const startDate = parseMmdd(args[0]);
if (!startDate) { console.error(`无效日期: ${args[0]}`); process.exit(1); }
const endDate = args[1] ? parseMmdd(args[1]) : startDate;
if (!endDate) { console.error(`无效日期: ${args[1]}`); process.exit(1); }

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

function detectTheme(text) {
  if (!text) return null;
  for (const theme of KNOWN_THEMES) {
    if (text.includes(theme)) return theme;
  }
  if (text.includes('神兽') || text.includes('建筑')) return '建筑里的神兽';
  if (text.includes('伪装') || text.includes('隐身')) return '伪装大师';
  if (text.includes('有毒') || text.includes('毒物') || text.includes('毒术') || text.includes('毒') && text.includes('🐍')) return '有毒生物';
  if (text.includes('非洲')) return '非洲动物';
  if (text.includes('极地')) return '极地动物';
  if (text.includes('四大') || text.includes('发明')) return '四大发明';
  if (text.includes('长江') || text.includes('黄河')) return '长江黄河';
  if (text.includes('钱') || text.includes('钱币')) return '钱币';
  if (text.includes('敦煌')) return '敦煌';
  if (text.includes('故宫')) return '故宫';
  if (text.includes('蘑菇')) return '蘑菇';
  if (text.includes('火星')) return '火星';
  if (text.includes('月球')) return '月球';
  if (text.includes('菌菇') || text.includes('菌')) return '蘑菇';
  if (text.includes('钟') || text.includes('齿轮') || text.includes('时光') || text.includes('时间')) return '钟表';
  return null;
}

function loadTexts(targetDates) {
  console.log('\n[石墨] 读取小课包社群文案...');
  const targetSerials = new Map();
  const targetDateStrs = new Map();
  const year = new Date().getFullYear();
  for (const mmdd of targetDates) {
    targetSerials.set(mmddToSerial(mmdd), mmdd);
    targetDateStrs.set(`${year}-${mmdd.slice(0, 2)}-${mmdd.slice(2, 4)}`, mmdd);
    targetDateStrs.set(`${mmdd.slice(0, 2)}-${mmdd.slice(2, 4)}`, mmdd); // MM-DD 格式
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

    const shequn = String(row[6] || '').trim(); // G列 = 小课包社群
    const sixin = String(row[5] || '').trim();  // F列 = 小课包私信（可能有主题名）

    // 识别主题：优先从F列提取，其次从G列
    let theme = null;
    if (sixin) theme = detectTheme(sixin.replace('裂变', ''));
    if (!theme && shequn) theme = detectTheme(shequn);

    map[mmdd] = { text: shequn, theme };
    console.log(`  ${mmdd} → 主题: ${theme || '未知'}, 文案: ${shequn.slice(0, 40)}...`);
  }
  return map;
}

function mmddToTimestamp(mmdd, hour = 19) {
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

// ========== 主流程 ==========
(async () => {
  const textsMap = loadTexts(TARGET_DATES);

  // 检查数据完整性
  const missingDays = TARGET_DATES.filter(d => !textsMap[d]?.text || !textsMap[d]?.theme);
  if (missingDays.length > 0) {
    console.error(`\n[ERROR] 以下日期数据缺失或无法识别主题:`);
    for (const d of missingDays) {
      const info = textsMap[d];
      console.error(`  ${d}: 文案=${info?.text ? '有' : '无'}, 主题=${info?.theme || '未知'}`);
    }
    process.exit(1);
  }

  // 启动浏览器获取登录态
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

    // [2] 获取所有素材标签（分组），找到每个主题对应的 tagId
    console.log('\n[2] 获取素材标签列表...');
    const tagsRes = await apiGet(page, `${API_BASE}/materials/tag/all?bizId=${BIZ_ID}`);
    const allTags = tagsRes.data || [];
    console.log(`  标签总数: ${allTags.length}`);

    // 建立主题→tagId 映射（API返回 tagId/tagName）
    const themeTagMap = {};
    for (const tag of allTags) {
      for (const theme of KNOWN_THEMES) {
        const remarkTheme = REMARK_ALIAS[theme] || theme;
        if (tag.tagName === theme || tag.tagName === remarkTheme) {
          themeTagMap[theme] = tag.tagId;
        }
      }
    }
    console.log(`  匹配到的主题标签:`);
    for (const [theme, tagId] of Object.entries(themeTagMap)) {
      console.log(`    ${theme} → tagId=${tagId}`);
    }

    // 收集本批次需要的主题
    const neededThemes = new Set(TARGET_DATES.map(d => textsMap[d].theme));
    console.log(`  本批次需要主题: ${[...neededThemes].join(', ')}`);

    // 检查是否都有对应标签
    for (const theme of neededThemes) {
      if (!themeTagMap[theme]) {
        console.error(`  [ERROR] 主题「${theme}」没有找到对应的素材标签！`);
        console.log(`  所有标签: ${allTags.map(t => t.tagName).join(', ')}`);
        await context.close();
        process.exit(1);
      }
    }

    // [3] 对每个主题，获取素材卡片
    console.log('\n[3] 获取各主题素材卡片...');
    const themeMaterialMap = {}; // theme → material (MINI_PROGRAM card)
    for (const theme of neededThemes) {
      const tagId = themeTagMap[theme];
      const remarkTheme = REMARK_ALIAS[theme] || theme;
      const materialsRes = await apiGet(page, `${API_BASE}/materials?uploaderName=&uploaderLdap=&types=MINI_PROGRAM&tagId=${tagId}&pageSize=50&page=0&bizId=${BIZ_ID}`);
      const materials = materialsRes.data?.list || [];

      // 按备注找：优先 {主题}-百科社群，其次 {主题}-百科群发
      const remarkCandidates = [`${remarkTheme}-百科社群`, `${remarkTheme}-百科群发`];
      let found = null;
      for (const remark of remarkCandidates) {
        found = materials.find(m => m.remark === remark);
        if (found) break;
      }

      if (found) {
        themeMaterialMap[theme] = found;
        console.log(`  ${theme} → ${found.remark} (id=${found.id})`);
      } else {
        console.log(`  [WARN] ${theme}: 未找到素材卡片 (备注: ${remarkCandidates.join(' / ')})`);
        console.log(`    可用备注: ${materials.map(m => m.remark).join(', ')}`);
      }
    }

    // [4] 获取模板任务（搜0331找一个小课包群发任务作为模板）
    console.log('\n[4] 获取模板任务...');
    const listRes = await apiPost(page, `${API_BASE}/broadcast/task/list`, {
      name: '0331',
      creator: 'jianghuinanbj',
      bizId: BIZ_ID,
      page: 0,
      pageSize: 10,
    });
    const tasks = listRes.data?.list || [];
    // 找含"群发"但不含"会员"和"大促"的
    const templateTask = tasks.find(t => t.name.includes('群发') && !t.name.includes('会员') && !t.name.includes('大促'));
    if (!templateTask) {
      console.error('  未找到小课包群发模板任务！');
      console.log('  搜索结果:', tasks.slice(0, 5).map(t => t.name));
      await context.close();
      process.exit(1);
    }
    console.log(`  模板: ${templateTask.name} (${templateTask.taskId})`);

    const detail = await apiGet(page, `${API_BASE}/broadcast/task/detail?taskId=${templateTask.taskId}`);
    const sendersRes = await apiGet(page, `${API_BASE}/broadcast/task/sender?taskId=${templateTask.taskId}`);
    const td = detail.data;
    const senderIds = (sendersRes.data || []).map(s => s.remoteId);
    console.log(`  发送者: ${senderIds.length}个`);

    // [5] 逐日创建任务
    console.log('\n[5] 开始创建任务...');

    for (let i = 0; i < TARGET_DATES.length; i++) {
      const mmdd = TARGET_DATES[i];
      const { text, theme } = textsMap[mmdd];

      console.log(`\n${'='.repeat(50)}`);
      console.log(`  ${i + 1}/${TARGET_DATES.length}: ${mmdd} 【${theme}】`);

      if (!text) {
        console.log('  [WARN] 无文案，跳过');
        continue;
      }

      const material = themeMaterialMap[theme];
      if (!material) {
        console.log(`  [WARN] 无素材卡片，跳过`);
        continue;
      }

      const materialContent = JSON.parse(material.content);

      // 任务名: 0407火星群发
      const taskName = `${mmdd}${theme}群发`;

      // 构建 messageContents
      const messageContents = [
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
        {
          messageType: 0,
          senderName: null,
          time: 0,
          flag: 0,
          title: materialContent.title || '',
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

      // 发送时间（19:00）
      const startTime = mmddToTimestamp(mmdd, 19);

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

      console.log(`  任务名: ${taskName}`);
      console.log(`  素材: ${material.remark}`);
      console.log(`  发送时间: ${new Date(startTime).toLocaleString('zh-CN')}`);
      console.log(`  发送者: ${senderIds.length}个`);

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

      // 间隔避免太快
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
