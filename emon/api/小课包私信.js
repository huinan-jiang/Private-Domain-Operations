/**
 * 小课包私信任务 - API 版本
 * 复制1个模板，创建3个子分组（体验会员/小课包/纯新用户）
 * 通过修改 sendFilterModule.weComTagIds 区分分组
 *
 * 使用：node 小课包私信.js 0407
 *
 * 数据源：石墨表格 F列=小课包私信
 * 主题识别：从文案中匹配13个已知主题名
 * 发送时间：体验会员=12:00, 小课包=13:00, 纯新用户=14:00
 * 任务名：0407 伪装大师 体验会员 用户私信
 */

const { chromium } = require('playwright');
const { execSync } = require('child_process');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');

// ========== 配置 ==========
const SHIMO_MANAGER_DIR = process.env.SHIMO_MANAGER_DIR || '/Users/kanyun/Downloads/开发相关/shimo-manager';
const SHIMO_SHEET_GUID = 'kyY7v4WpxbRzf6xR';
const SHIMO_SHEET_NAME = '百科私域推送';
const SHIMO_START_ROW = 211;

const USER_DATA_DIR = path.join(__dirname, '..', 'user-data');
const API_BASE = 'https://dora.zhenguanyu.com/dora-emon-flow-pool-console/api';
const BIZ_ID = 2;

// 14个已知小课包主题
const KNOWN_THEMES = [
  '蘑菇', '火星', '月球', '钟表', '建筑里的神兽', '有毒生物',
  '伪装大师', '非洲动物', '故宫', '敦煌', '钱币', '四大发明', '极地动物', '长江黄河'
];

const REMARK_ALIAS = {
  '建筑里的神兽': '建筑神兽',
};

// 3个子分组：名称后缀、发送小时、企微标签ID
const SUB_GROUPS = [
  { suffix: '体验会员', hour: 18, weComTagId: 'etVvRkDwAA0g4DibdlZhOQhHCgnBp1Dw' },
  { suffix: '小课包',   hour: 19, weComTagId: 'etVvRkDwAAOSbxJbL2LK0HEwJ-22hiFQ' },
  { suffix: '纯新用户', hour: 20, weComTagId: 'etVvRkDwAAgsu5s7MN7Xx7hrakVNxxew' },
];

// ========== 解析命令行参数 ==========
const args = process.argv.slice(2);
if (args.length === 0) {
  console.log('用法: node 小课包私信.js <日期>');
  console.log('  node 小课包私信.js 0407   创建0407的小课包私信（3个组）');
  process.exit(1);
}

function parseMmdd(s) {
  const mm = parseInt(s.slice(0, 2), 10);
  const dd = parseInt(s.slice(2, 4), 10);
  if (mm < 1 || mm > 12 || dd < 1 || dd > 31) return null;
  return s;
}

const TARGET_DATE = parseMmdd(args[0]);
if (!TARGET_DATE) { console.error(`无效日期: ${args[0]}`); process.exit(1); }
console.log(`目标日期: ${TARGET_DATE}`);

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

function loadText() {
  console.log('\n[石墨] 读取小课包私信文案...');
  const serial = mmddToSerial(TARGET_DATE);
  const year = new Date().getFullYear();
  const dateStr = `${year}-${TARGET_DATE.slice(0, 2)}-${TARGET_DATE.slice(2, 4)}`;

  const range = `A${SHIMO_START_ROW}:H${SHIMO_START_ROW + 140}`;
  const data = readShimoSheet(range);
  if (!data.values) throw new Error('石墨返回空数据');

  for (const row of data.values) {
    const cell = row[0];
    const mmddStr = `${TARGET_DATE.slice(0, 2)}-${TARGET_DATE.slice(2, 4)}`;
    if ((typeof cell === 'number' && cell === serial) ||
        (typeof cell === 'string' && (cell === dateStr || cell === mmddStr))) {
      const sixin = String(row[5] || '').trim();  // F列 = 小课包私信
      const shequn = String(row[6] || '').trim(); // G列辅助识别主题

      let theme = detectTheme(sixin.replace('裂变', ''));
      if (!theme) theme = detectTheme(shequn);

      console.log(`  ${TARGET_DATE} → 主题: ${theme || '未知'}, 文案: ${sixin.slice(0, 40)}...`);
      return { text: sixin, theme };
    }
  }
  return null;
}

function mmddToTimestamp(mmdd, hour, minute = 0) {
  const year = new Date().getFullYear();
  const m = parseInt(mmdd.slice(0, 2), 10);
  const d = parseInt(mmdd.slice(2, 4), 10);
  return new Date(year, m - 1, d, hour, minute, 0).getTime();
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
  const pushData = loadText();
  if (!pushData || !pushData.text) {
    console.error(`[ERROR] ${TARGET_DATE} 无私信文案`);
    process.exit(1);
  }
  if (!pushData.theme) {
    console.error(`[ERROR] ${TARGET_DATE} 无法识别主题`);
    process.exit(1);
  }

  const { text: TEXT_CONTENT, theme } = pushData;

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

    // [2] 获取模板任务（搜"私信"，找小课包私信，排除会员私信"连续包月"）
    console.log('\n[2] 获取模板任务...');
    const listRes = await apiPost(page, `${API_BASE}/broadcast/task/list`, {
      name: '私信',
      creator: 'jianghuinanbj',
      bizId: BIZ_ID,
      page: 0,
      pageSize: 50,
    });

    const allTasks = listRes.data?.list || [];
    const xkbTasks = allTasks.filter(t =>
      t.name.includes('私信') && !t.name.includes('连续包月')
    );

    // 取第一条作为模板
    if (xkbTasks.length === 0) {
      console.error('  未找到小课包私信模板任务！');
      await context.close();
      process.exit(1);
    }
    const templateTask = xkbTasks[0];
    console.log(`  模板: ${templateTask.name} (${templateTask.taskId})`);

    const detail = await apiGet(page, `${API_BASE}/broadcast/task/detail?taskId=${templateTask.taskId}`);
    const td = detail.data;
    console.log(`  msgContent: ${td.msgContent?.length} 条`);

    const sendersRes = await apiGet(page, `${API_BASE}/broadcast/task/sender?taskId=${templateTask.taskId}`);
    const senderIds = sendersRes.data.map(s => s.remoteId);
    console.log(`  发送者: ${senderIds.length} 个`);

    // [3] 获取素材卡片（按主题 tagId 查找 "主题-百科私发"）
    console.log('\n[3] 获取素材卡片...');
    const tagsRes = await apiGet(page, `${API_BASE}/materials/tag/all?bizId=${BIZ_ID}`);
    const allTags = tagsRes.data || [];
    const themeTag = allTags.find(t => t.tagName === theme);

    if (!themeTag) {
      console.error(`  未找到主题「${theme}」的素材标签`);
      await context.close();
      process.exit(1);
    }

    const materialsRes = await apiGet(page, `${API_BASE}/materials?uploaderName=&uploaderLdap=&types=MINI_PROGRAM&tagId=${themeTag.tagId}&pageSize=50&page=0&bizId=${BIZ_ID}`);
    const materials = materialsRes.data?.list || [];

    const remarkTheme = REMARK_ALIAS[theme] || theme;
    const remarkCandidates = [`${remarkTheme}-百科私发`, `${remarkTheme}-百科私信`];
    let material = null;
    for (const remark of remarkCandidates) {
      material = materials.find(m => m.remark === remark);
      if (material) break;
    }

    if (!material) {
      console.error(`  未找到素材（尝试: ${remarkCandidates.join(', ')}）`);
      await context.close();
      process.exit(1);
    }
    const materialContent = JSON.parse(material.content);
    console.log(`  素材: ${material.remark} (id=${material.id})`);

    // [4] 创建3个子分组任务
    console.log('\n[4] 创建私信任务...');

    for (let i = 0; i < SUB_GROUPS.length; i++) {
      const sg = SUB_GROUPS[i];
      const taskName = `${TARGET_DATE} ${theme} ${sg.suffix} 用户私信`;
      const startTime = mmddToTimestamp(TARGET_DATE, sg.hour, sg.minute || 0);

      console.log(`\n${'='.repeat(50)}`);
      console.log(`  ${i + 1}/${SUB_GROUPS.length}: ${taskName} (${sg.hour}:00)`);

      // 构建 messageContents（从模板复制结构，替换文案和素材）
      const messageContents = [];
      for (const msg of td.msgContent) {
        if (msg.contentType === 'TEXT') {
          messageContents.push({
            ...msg,
            content: TEXT_CONTENT,
            ats: undefined,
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

      // 构建 sendFilterModule，替换 weComTagIds
      const sendFilterModule = JSON.parse(JSON.stringify(td.sendFilterModule));
      if (sendFilterModule?.customerFilterModule?.conditionGroups?.[0]?.andCondition) {
        sendFilterModule.customerFilterModule.conditionGroups[0].andCondition.weComTagIds = [sg.weComTagId];
      }

      const createBody = {
        messageContents,
        triggerType: 2,
        taskPlan: td.taskPlan || 1,
        startTime,
        prepareMode: td.prepareMode || 0,
        name: taskName,
        commonGroupId: td.commonGroup ? td.commonGroup.id : 79,
        targetType: td.targetType || 1,
        createType: td.createType || 0,
        scopeAll: false,
        sendFilterModule,
        priorityOrderType: 2,
        users: { remoteIds: senderIds, bizId: BIZ_ID },
        bizId: BIZ_ID,
        bizUniqueId: crypto.randomBytes(16).toString('hex'),
      };

      const createRes = await apiPost(page, `${API_BASE}/broadcast/task/create`, createBody);
      if (createRes.status === 200) {
        console.log(`  ✓ 创建成功`);
      } else {
        console.log(`  ✗ 创建失败: ${createRes.status} ${createRes.text?.slice(0, 200)}`);
      }

      await page.waitForTimeout(500);
    }

    console.log(`\n${'='.repeat(50)}`);
    console.log(`  全部完成！共 ${SUB_GROUPS.length} 个私信任务`);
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
