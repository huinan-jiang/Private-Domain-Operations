/**
 * 一键配置推送 - 小课包 + 会员
 *
 * 用法:
 *   node 配置推送.js 0701 0721              全部配（小课包+会员）
 *   node 配置推送.js 0701 0721 --小课包     只配小课包
 *   node 配置推送.js 0701 0721 --会员       只配会员
 *   node 配置推送.js 0701 0721 --dacu       会员用大促模式
 *   node 配置推送.js 0701 0721 --generate   先生成文案再配置
 *   node 配置推送.js 0701 0707 --generate --format-prompt "标题不要emoji"
 *   node 配置推送.js 0701                   只配一天
 *
 * 流程:
 *   0. (可选) 生成文案 + 写入石墨
 *   1. 素材库更新 (自动扫描素材目录，有新图则通过API更新)
 *   2. 小课包群发 (每天 19:00)
 *   3. 小课包朋友圈 (每天 19:00)
 *   4. 小课包私信 (仅周六, 18/19/20:00)
 *   5. 会员群发 (每天 12:00)
 *   6. 会员朋友圈 (每天 12:00)
 *   7. 会员私信 (仅周二, 12/13/14:00)
 *   8. 发企微 webhook 通知
 *
 * 格式调整:
 *   --format-prompt 接收一段自由提示词，对AI生成的文案做排版微调
 *   例: "卖点行前缀改为数字序号" "去掉装饰框" "标题用【】括起来"
 *   不给则保持默认格式不变
 */

const { execSync } = require('child_process');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const http = require('https');

// ========== 配置 ==========
const SHIMO_MANAGER_DIR = process.env.SHIMO_MANAGER_DIR || '/Users/kanyun/Downloads/开发相关/shimo-manager';
const SHIMO_SHEET_GUID = 'kyY7v4WpxbRzf6xR';
const SHIMO_SHEET_NAME = '百科私域推送';
const SHIMO_START_ROW = 211;

const COOKIE_FILE = path.join(__dirname, '..', 'emon-cookie.txt');
const MATERIAL_DIR_XKB_PYQ = path.join(__dirname, '..', '素材', '小课包朋友圈');
const MATERIAL_DIR_HY_PYQ = path.join(__dirname, '..', '素材', '朋友圈');
const API_BASE = 'https://dora.zhenguanyu.com/dora-emon-flow-pool-console/api';
const UPLOAD_URL = 'https://dora.zhenguanyu.com/dora-gallery/api/uploads/repeat';
const BIZ_ID = 2;
const WEBHOOK_URL = process.env.CAMPAIGN_WEBHOOK_URL || '';

// 小课包14个主题
const KNOWN_THEMES = [
  '蘑菇', '火星', '月球', '钟表', '建筑里的神兽', '有毒生物',
  '伪装大师', '非洲动物', '故宫', '敦煌', '钱币', '四大发明', '极地动物', '长江黄河'
];

const REMARK_ALIAS = { '建筑里的神兽': '建筑神兽' };
const REMARK_SUFFIX_MAP = { '钟表': '-百科群发', '故宫': '-百科群发' };

// 小课包朋友圈：主题→排除标签
const THEME_EXCLUDE_TAG = {
  '蘑菇': 'etVvRkDwAAjuNwsjhkiT7In7Qlwxai7w',
  '火星': 'etVvRkDwAAzV1gV_Dao2UnSmNsiYPvUA',
  '月球': 'etVvRkDwAA93ueSM-WVw-01--VIzAfqg',
  '钟表': 'etVvRkDwAA1pbSGrErKUAfn0DAno62Sg',
  '建筑里的神兽': 'etVvRkDwAAtueySi3GNA1-aRT4H74zcA',
  '有毒生物': 'etVvRkDwAAYBMaohH_wNlMkpKfgvuMiA',
  '伪装大师': 'etVvRkDwAAvS0PrBhEnumXrZDLrVd06g',
  '非洲动物': 'etVvRkDwAAi68YbF4s8Mdg0SZQ78R21A',
  '敦煌': 'etVvRkDwAACmzb2f4QaJGBuDzO4KBa7w',
  '钱币': 'etVvRkDwAAxK34YFdKV2_H-y6RrygTGQ',
  '四大发明': 'etVvRkDwAAHVea7XTX6gZOyX-aQY-Iiw',
  '极地动物': 'etVvRkDwAAivQPK3A4PI8vrOcIYrFgbg',
  '长江黄河': 'etVvRkDwAAZkqfQ-vh-7NDQzjbTXkhAA',
};

const THEME_EMOJI = {
  '蘑菇': '🍄', '火星': '🚀', '月球': '🌙', '钟表': '⏰',
  '建筑里的神兽': '🐉', '有毒生物': '☠️', '伪装大师': '🦎',
  '非洲动物': '🦁', '故宫': '🏯', '敦煌': '🏜️', '钱币': '🪙',
  '四大发明': '🧭', '极地动物': '🐧', '长江黄河': '🌊',
};

// 小课包私信子分组
const XKB_SIXIN_GROUPS = [
  { suffix: '体验会员', hour: 18, weComTagId: 'etVvRkDwAA0g4DibdlZhOQhHCgnBp1Dw' },
  { suffix: '小课包',   hour: 19, weComTagId: 'etVvRkDwAAOSbxJbL2LK0HEwJ-22hiFQ' },
  { suffix: '纯新用户', hour: 20, weComTagId: 'etVvRkDwAAgsu5s7MN7Xx7hrakVNxxew' },
];

// 会员私信子分组
const HY_SIXIN_HOURS = {
  normal: { '体验会员': 12, '小课包': 13, '纯新用户': 14 },
  dacu:   { '体验会员': 12, '纯新用户': 13, '小课包': 14 },
};

// 会员素材标签
const TAG_ID_HUIYUAN = 163;
const TAG_ID_DACU = 149;

// 所有常规任务都固定复用 0803 周的同产品、同渠道模板，严禁回退到最新任务。
// 大促是独立活动形态，不与常规模板混用。
const TEMPLATE_WEEK = '0803';

function isTemplateFrom0803(task, predicate) {
  return task?.name?.startsWith(TEMPLATE_WEEK) && predicate(task);
}

async function find0803Template({ endpoint, predicate, label }) {
  const listRes = await apiPost(endpoint, {
    name: TEMPLATE_WEEK,
    creator: 'jianghuinanbj',
    bizId: BIZ_ID,
    page: 0,
    pageSize: 100,
  });
  const task = (listRes.data?.list || []).find(candidate => isTemplateFrom0803(candidate, predicate));
  if (!task) {
    console.log(`  [ERROR] 未找到 0803 周${label}模板；已停止该渠道，不能回退复制最近任务。`);
    return null;
  }
  console.log(`  固定模板: ${task.name} (${task.taskId})`);
  return task;
}

// ========== 参数解析 ==========
const rawArgs = process.argv.slice(2);
let MODE = 'all'; // all / 小课包 / 会员
let DACU_MODE = false;
let GENERATE_MODE = false;
let FORMAT_PROMPT = '';
let FORCE_CREATE = false;
const CHANNELS = new Set(); // 渠道级筛选：群发/朋友圈/私信，空=全部
const dateArgs = [];

for (let i = 0; i < rawArgs.length; i++) {
  const a = rawArgs[i];
  if (a === '--小课包') MODE = '小课包';
  else if (a === '--会员') MODE = '会员';
  else if (a === '--dacu') DACU_MODE = true;
  else if (a === '--generate') GENERATE_MODE = true;
  else if (a === '--force-create') FORCE_CREATE = true;
  else if (a === '--群发' || a === '--qunfa') CHANNELS.add('群发');
  else if (a === '--朋友圈' || a === '--pyq') CHANNELS.add('朋友圈');
  else if (a === '--私信' || a === '--sixin') CHANNELS.add('私信');
  else if (a === '--format-prompt' && rawArgs[i + 1]) { FORMAT_PROMPT = rawArgs[++i]; }
  else if (a === '--format-file' && rawArgs[i + 1]) {
    const fp = rawArgs[++i];
    if (fs.existsSync(fp)) FORMAT_PROMPT = fs.readFileSync(fp, 'utf-8').trim();
    else { console.error(`格式文件不存在: ${fp}`); process.exit(1); }
  }
  else dateArgs.push(a);
}
if (CHANNELS.size === 0) { ['群发', '朋友圈', '私信'].forEach(c => CHANNELS.add(c)); }

if (dateArgs.length === 0) {
  console.log(`用法: node 配置推送.js <起始日期> [结束日期] [选项]

选项:
  --小课包              只配小课包
  --会员                只配会员
  --dacu                会员用大促模式
  --群发 / --朋友圈 / --私信   只配指定渠道（可组合，默认全部）
  --generate            先生成文案再配置（调用 generate_all.py）
  --force-create        内部参数：跳过同名任务检查，谨慎使用
  --format-prompt "..."  格式调整提示词（配合 --generate 使用）
  --format-file path    从文件读取格式提示词

示例:
  node 配置推送.js 0701 0721                       全部配置
  node 配置推送.js 0701 0707 --generate            先生成文案再配
  node 配置推送.js 0701 0707 --generate --format-prompt "标题行不要emoji前缀，卖点用数字序号"
  node 配置推送.js 0701 0707 --小课包              只配小课包
  node 配置推送.js 0701                            只配一天`);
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

const startDate = parseMmdd(dateArgs[0]);
if (!startDate) { console.error(`无效日期: ${dateArgs[0]}`); process.exit(1); }
const endDate = dateArgs[1] ? parseMmdd(dateArgs[1]) : startDate;
if (!endDate) { console.error(`无效日期: ${dateArgs[1]}`); process.exit(1); }
const TARGET_DATES = dateRange(startDate, endDate);
if (TARGET_DATES.length === 0) { console.error('日期范围无效'); process.exit(1); }

// 筛选周六/周二
const SATURDAYS = TARGET_DATES.filter(mmdd => {
  const d = new Date(new Date().getFullYear(), parseInt(mmdd.slice(0, 2), 10) - 1, parseInt(mmdd.slice(2, 4), 10));
  return d.getDay() === 6;
});
const TUESDAYS = TARGET_DATES.filter(mmdd => {
  const d = new Date(new Date().getFullYear(), parseInt(mmdd.slice(0, 2), 10) - 1, parseInt(mmdd.slice(2, 4), 10));
  return d.getDay() === 2;
});

console.log(`\n${'═'.repeat(50)}`);
console.log(`  配置推送: ${startDate} ~ ${endDate} (${TARGET_DATES.length}天)`);
console.log(`  模式: ${MODE}${DACU_MODE ? ' (大促)' : ''}${GENERATE_MODE ? ' + 生成文案' : ''}`);
if (FORMAT_PROMPT) console.log(`  格式调整: ${FORMAT_PROMPT.slice(0, 60)}${FORMAT_PROMPT.length > 60 ? '...' : ''}`);
console.log(`  周六(小课包私信): ${SATURDAYS.length ? SATURDAYS.join(', ') : '无'}`);
console.log(`  周二(会员私信): ${TUESDAYS.length ? TUESDAYS.join(', ') : '无'}`);
console.log(`${'═'.repeat(50)}\n`);

// ========== 工具函数 ==========
function mmddToSerial(mmdd) {
  const year = new Date().getFullYear();
  const m = parseInt(mmdd.slice(0, 2), 10);
  const d = parseInt(mmdd.slice(2, 4), 10);
  return Math.round((Date.UTC(year, m - 1, d) - Date.UTC(1899, 11, 30)) / 86400000);
}

function mmddToTimestamp(mmdd, hour, minute = 0) {
  const year = new Date().getFullYear();
  const m = parseInt(mmdd.slice(0, 2), 10);
  const d = parseInt(mmdd.slice(2, 4), 10);
  return new Date(year, m - 1, d, hour, minute, 0).getTime();
}

function mmddToWeekday(mmdd) {
  const year = new Date().getFullYear();
  return ['日', '一', '二', '三', '四', '五', '六'][new Date(year, parseInt(mmdd.slice(0, 2), 10) - 1, parseInt(mmdd.slice(2, 4), 10)).getDay()];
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
  for (const theme of KNOWN_THEMES) { if (text.includes(theme)) return theme; }
  if (text.includes('神兽') || text.includes('建筑')) return '建筑里的神兽';
  if (text.includes('伪装') || text.includes('隐身')) return '伪装大师';
  if (text.includes('有毒') || text.includes('毒物') || text.includes('毒术')) return '有毒生物';
  if (text.includes('四大') || text.includes('发明')) return '四大发明';
  if (text.includes('非洲') || text.includes('草原')) return '非洲动物';
  if (text.includes('极地') || text.includes('🐧')) return '极地动物';
  if (text.includes('钱') || text.includes('钱币')) return '钱币';
  if (text.includes('长江') || text.includes('黄河')) return '长江黄河';
  if (text.includes('菌菇') || text.includes('菌')) return '蘑菇';
  if (text.includes('时间') || text.includes('齿轮') || text.includes('时光')) return '钟表';
  return null;
}

// ========== Cookie ==========
function loadCookie() {
  if (!fs.existsSync(COOKIE_FILE)) {
    console.error(`Cookie 文件不存在: ${COOKIE_FILE}\n请在前端面板粘贴 cookie 或手动创建文件`);
    process.exit(1);
  }
  return fs.readFileSync(COOKIE_FILE, 'utf-8').trim();
}

const COOKIE = loadCookie();
// 纯 HTTP 版节流垫片：替代重构前遗留的浏览器 page 对象
const _page = { waitForTimeout: (ms) => new Promise(r => setTimeout(r, ms)) };

// ========== API 封装（纯 Node HTTP，不需要浏览器）==========
function httpRequest(url, options = {}) {
  return new Promise((resolve, reject) => {
    const parsed = new URL(url);
    const headers = {
      'Cookie': COOKIE,
      ...(options.headers || {}),
    };
    if (options.body && !options.formData) {
      headers['Content-Type'] = 'application/json';
    }

    const reqOptions = {
      hostname: parsed.hostname,
      path: parsed.pathname + parsed.search,
      method: options.method || 'GET',
      headers,
    };

    const req = http.request(reqOptions, (res) => {
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => resolve({ status: res.statusCode, text: data }));
    });
    req.on('error', reject);
    req.setTimeout(30000, () => { req.destroy(); reject(new Error('timeout')); });

    if (options.body) {
      req.write(typeof options.body === 'string' ? options.body : JSON.stringify(options.body));
    } else if (options.rawBody) {
      req.write(options.rawBody);
    }
    req.end();
  });
}

async function apiGet(url) {
  const res = await httpRequest(url);
  let data = null;
  try { data = JSON.parse(res.text); } catch {}
  return { status: res.status, data };
}

async function apiPost(url, body) {
  const res = await httpRequest(url, { method: 'POST', body });
  let data = null;
  try { data = JSON.parse(res.text); } catch {}
  return { status: res.status, data, text: res.text };
}

async function apiPut(url, body) {
  const res = await httpRequest(url, { method: 'PUT', body });
  return { status: res.status, text: res.text };
}

// 去重检查：搜索是否已存在同名任务
async function taskExists(taskName, type = 'broadcast') {
  if (FORCE_CREATE) return false;
  const url = type === 'broadcast' ? `${API_BASE}/broadcast/task/list` : `${API_BASE}/sns/task/list`;
  const res = await apiPost(url, { name: taskName, creator: 'jianghuinanbj', bizId: BIZ_ID, page: 0, pageSize: 5 });
  const list = res.data?.list || [];
  return list.some(t => t.name === taskName);
}

async function uploadImage(filePath, prefix = 'dora-momenttask') {
  const fileData = fs.readFileSync(filePath);
  const ext = path.extname(filePath).toLowerCase();
  const mimeType = ext === '.png' ? 'image/png' : 'image/jpeg';
  const fileName = path.basename(filePath);

  // multipart/form-data 手动构造
  const boundary = '----FormBoundary' + crypto.randomBytes(8).toString('hex');
  const parts = [];
  parts.push(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${fileName}"\r\nContent-Type: ${mimeType}\r\n\r\n`);
  parts.push(fileData);
  parts.push(`\r\n--${boundary}\r\nContent-Disposition: form-data; name="prefix"\r\n\r\n${prefix}`);
  parts.push(`\r\n--${boundary}--\r\n`);

  const body = Buffer.concat(parts.map(p => typeof p === 'string' ? Buffer.from(p) : p));

  const res = await httpRequest(UPLOAD_URL, {
    method: 'POST',
    headers: { 'Content-Type': `multipart/form-data; boundary=${boundary}` },
    rawBody: body,
  });

  let data = null;
  try { data = JSON.parse(res.text); } catch {}
  return { status: res.status, data, text: (res.text || '').slice(0, 500) };
}

async function updateMaterial(materialId, newContent, remark) {
  return apiPut(`${API_BASE}/materials/${materialId}`, { remark, content: newContent });
}

// ========== 读石墨 ==========
function loadAllTexts() {
  console.log('[石墨] 读取文案...');
  // 计算需要读取的行范围
  const endRow = SHIMO_START_ROW + 200;
  const range = `A${SHIMO_START_ROW}:H${endRow}`;
  const data = readShimoSheet(range);
  if (!data.values) throw new Error('石墨返回空数据');

  const targetSerials = new Map();
  const targetDateStrs = new Map();
  const year = new Date().getFullYear();
  for (const mmdd of TARGET_DATES) {
    targetSerials.set(mmddToSerial(mmdd), mmdd);
    targetDateStrs.set(`${year}-${mmdd.slice(0, 2)}-${mmdd.slice(2, 4)}`, mmdd);
    targetDateStrs.set(`${mmdd.slice(0, 2)}-${mmdd.slice(2, 4)}`, mmdd);
  }

  const result = {}; // mmdd → { C, D, E, F, G, H, theme }
  for (const row of data.values) {
    const cell = row[0];
    let mmdd = null;
    if (typeof cell === 'number' && targetSerials.has(cell)) mmdd = targetSerials.get(cell);
    else if (typeof cell === 'string' && targetDateStrs.has(cell)) mmdd = targetDateStrs.get(cell);
    if (!mmdd) continue;

    const C = String(row[2] || '').trim(); // 会员私信
    const D = String(row[3] || '').trim(); // 会员群发/社群
    const E = String(row[4] || '').trim(); // 会员朋友圈
    const F = String(row[5] || '').trim(); // 小课包私信
    const G = String(row[6] || '').trim(); // 小课包群发/社群
    const H = String(row[7] || '').trim(); // 小课包朋友圈

    // 主题识别
    let theme = detectTheme(F.replace('裂变', ''));
    if (!theme) theme = detectTheme(G);
    if (!theme) theme = detectTheme(H);

    result[mmdd] = { C, D, E, F, G, H, theme };
  }

  console.log(`  读取到 ${Object.keys(result).length}/${TARGET_DATES.length} 天`);
  return result;
}

// ========== 小课包群发 ==========
async function runXkbQunfa(textsMap) {
  console.log(`\n${'━'.repeat(50)}`);
  console.log('  小课包群发');
  console.log(`${'━'.repeat(50)}`);

  // 获取素材标签
  const tagsRes = await apiGet(`${API_BASE}/materials/tag/all?bizId=${BIZ_ID}`);
  const allTags = tagsRes.data || [];
  const themeTagMap = {};
  for (const tag of allTags) {
    for (const theme of KNOWN_THEMES) {
      const remarkTheme = REMARK_ALIAS[theme] || theme;
      if (tag.tagName === theme || tag.tagName === remarkTheme) themeTagMap[theme] = tag.tagId;
    }
  }

  // 获取各主题素材
  const neededThemes = new Set(TARGET_DATES.map(d => textsMap[d]?.theme).filter(Boolean));
  const themeMaterialMap = {};
  for (const theme of neededThemes) {
    const tagId = themeTagMap[theme];
    if (!tagId) continue;
    const remarkTheme = REMARK_ALIAS[theme] || theme;
    const suffix = REMARK_SUFFIX_MAP[theme] || '-百科社群';
    const remarkCandidates = [remarkTheme + suffix, remarkTheme + '-百科群发', remarkTheme + '-百科社群'];
    const matRes = await apiGet(`${API_BASE}/materials?types=MINI_PROGRAM&tagId=${tagId}&pageSize=50&page=0&bizId=${BIZ_ID}`);
    const materials = matRes.data?.list || [];
    for (const remark of remarkCandidates) {
      const found = materials.find(m => m.remark === remark);
      if (found) { themeMaterialMap[theme] = found; break; }
    }
  }

  // 固定从 0803 周的小课包群发复制，不按接口返回顺序选“最近任务”。
  const templateTask = await find0803Template({
    endpoint: `${API_BASE}/broadcast/task/list`,
    label: '小课包群发',
    predicate: t => t.name.includes('群发') && !t.name.includes('会员') && !t.name.includes('大促'),
  });
  if (!templateTask) return 0;

  const detail = (await apiGet(`${API_BASE}/broadcast/task/detail?taskId=${templateTask.taskId}`)).data;
  const senderIds = ((await apiGet(`${API_BASE}/broadcast/task/sender?taskId=${templateTask.taskId}`)).data || []).map(s => s.remoteId);

  let created = 0;
  for (const mmdd of TARGET_DATES) {
    const info = textsMap[mmdd];
    if (!info?.G || !info?.theme) continue;
    const material = themeMaterialMap[info.theme];
    if (!material) { console.log(`  ${mmdd} ${info.theme} 无素材, 跳过`); continue; }

    const materialContent = JSON.parse(material.content);
    const taskName = `${mmdd}${info.theme}群发`;
    if (await taskExists(taskName, 'broadcast')) { console.log(`  ⏭ ${taskName} 已存在, 跳过`); continue; }
    const startTime = mmddToTimestamp(mmdd, 19);

    const createBody = {
      messageContents: [
        { messageType: 0, senderName: null, time: 0, flag: 0, quoteMsgRemoteId: 0,
          content: ` emonAt{0} \n${info.G}`, ats: [{ atRemoteId: '0', atName: '@所有人' }], contentType: 'TEXT' },
        { messageType: 0, senderName: null, time: 0, flag: 0,
          title: materialContent.title || '', sourceName: materialContent.sourceName || '斑马百科app',
          iconUrl: materialContent.iconUrl, md5: materialContent.md5, mainPictureUrl: materialContent.mainPictureUrl,
          appId: materialContent.appId, path: materialContent.path, userName: materialContent.userName,
          contentType: 'MINI_PROGRAM' },
      ],
      triggerType: 2, taskPlan: detail.taskPlan || 2, startTime,
      prepareMode: detail.prepareMode || 0, name: taskName, commonGroupId: 79,
      targetType: detail.targetType || 2, createType: detail.createType || 0,
      scopeAll: false, sendFilterModule: detail.sendFilterModule, priorityOrderType: 2,
      users: { remoteIds: senderIds, bizId: BIZ_ID }, bizId: BIZ_ID,
      bizUniqueId: crypto.randomBytes(16).toString('hex'),
    };

    const res = await apiPost(`${API_BASE}/broadcast/task/create`, createBody);
    if (res.status === 200) { console.log(`  ✓ ${taskName}`); created++; }
    else console.log(`  ✗ ${taskName}: ${res.status} ${res.text?.slice(0, 100)}`);
    await _page.waitForTimeout(300);
  }
  console.log(`  小课包群发完成: ${created}个`);
  return created;
}

// ========== 小课包朋友圈 ==========
async function runXkbPyq(textsMap) {
  console.log(`\n${'━'.repeat(50)}`);
  console.log('  小课包朋友圈');
  console.log(`${'━'.repeat(50)}`);

  // 固定从 0803 周的小课包朋友圈复制。
  const templateTask = await find0803Template({
    endpoint: `${API_BASE}/sns/task/list`,
    label: '小课包朋友圈',
    predicate: t => !t.name.includes('会员') && KNOWN_THEMES.some(theme => t.name.includes(theme)),
  });
  if (!templateTask) return 0;

  const detail = (await apiGet(`${API_BASE}/sns/task/detail?bizId=${BIZ_ID}&taskId=${templateTask.taskId}`)).data;
  const senderIds = ((await apiGet(`${API_BASE}/sns/task/sender?bizId=${BIZ_ID}&taskId=${templateTask.taskId}`)).data || []).map(s => String(s.remoteId));

  // 上传图片（按主题，同主题只传一次）
  const neededThemes = new Set(TARGET_DATES.map(d => textsMap[d]?.theme).filter(Boolean));
  const themeImageMap = {};
  for (const theme of neededThemes) {
    const exts = ['.jpg', '.jpeg', '.png'];
    let imagePath = null;
    for (const ext of exts) {
      const p = path.join(MATERIAL_DIR_XKB_PYQ, `${theme}·百科朋友圈${ext}`);
      if (fs.existsSync(p)) { imagePath = p; break; }
    }
    if (!imagePath) continue;
    const uploadRes = await uploadImage(imagePath);
    if (uploadRes.status === 200) {
      themeImageMap[theme] = uploadRes.data;
      console.log(`  ${theme} 图片上传成功`);
    }
  }

  let created = 0;
  for (const mmdd of TARGET_DATES) {
    const info = textsMap[mmdd];
    if (!info?.H || !info?.theme) continue;
    const imageInfo = themeImageMap[info.theme];
    if (!imageInfo) { console.log(`  ${mmdd} ${info.theme} 无朋友圈图, 跳过`); continue; }

    const taskName = `${mmdd}${info.theme}百科朋友圈`;
    if (await taskExists(taskName, 'sns')) { console.log(`  ⏭ ${taskName} 已存在, 跳过`); continue; }
    const startTime = mmddToTimestamp(mmdd, 19);
    const addedTimeTo = mmddToTimestamp(mmdd, 23) + 59 * 60 * 1000 + 59 * 1000;

    // 评论
    const linkMatch = info.H.match(/https?:\/\/[^\s]+/);
    const firstLink = linkMatch ? linkMatch[0] : '';
    const emoji = THEME_EMOJI[info.theme] || '🐒';
    const commentContent = firstLink ? `${emoji}0.1元「${info.theme}」：${firstLink}` : `${emoji}0.1元「${info.theme}」`;

    // customerFilterModule
    const customerFilterModule = JSON.parse(JSON.stringify(detail.customerFilterModule));
    if (customerFilterModule.conditionGroups?.[0]?.andCondition) {
      customerFilterModule.conditionGroups[0].andCondition.addedTimeTo = addedTimeTo;
    }
    const excludeTagId = THEME_EXCLUDE_TAG[info.theme];
    if (excludeTagId && customerFilterModule.conditionGroups?.[0]?.notCondition) {
      const BAIKE_OLD_USER_TAG = 'etVvRkDwAARVHf2hUhS1DhZP7alaZWQw';
      customerFilterModule.conditionGroups[0].notCondition.weComTagIds = [BAIKE_OLD_USER_TAG, excludeTagId];
    }

    const createBody = {
      bizId: BIZ_ID,
      bizUniqueId: crypto.randomBytes(16).toString('hex'),
      taskName,
      commonGroupId: 81,
      users: { bizId: BIZ_ID, remoteIds: senderIds },
      customerFilterModule,
      snsContent: {
        messages: [
          { contentType: 'TEXT', content: info.H },
          { contentType: 'PICTURE', bigPicture: { index: 0, url: imageInfo.url, md5: imageInfo.md5, size: imageInfo.size } },
        ],
      },
      triggerType: 2, startTime,
      addComments: [{ index: 1, content: commentContent, waitingTime: 1, timeUnit: 'SECOND' }],
    };

    const res = await apiPost(`${API_BASE}/sns/task/create`, createBody);
    if (res.status === 200) { console.log(`  ✓ ${taskName}`); created++; }
    else console.log(`  ✗ ${taskName}: ${res.status} ${res.text?.slice(0, 100)}`);
    await _page.waitForTimeout(300);
  }
  console.log(`  小课包朋友圈完成: ${created}个`);
  return created;
}

// ========== 小课包私信 ==========
async function runXkbSixin(textsMap) {
  console.log(`\n${'━'.repeat(50)}`);
  console.log(`  小课包私信 (${SATURDAYS.join(', ')})`);
  console.log(`${'━'.repeat(50)}`);
  if (SATURDAYS.length === 0) { console.log('  无周六，跳过'); return 0; }

  // 获取素材标签和卡片
  const tagsRes = await apiGet(`${API_BASE}/materials/tag/all?bizId=${BIZ_ID}`);
  const allTags = tagsRes.data || [];
  const themeTagMap = {};
  for (const tag of allTags) {
    for (const theme of KNOWN_THEMES) {
      const remarkTheme = REMARK_ALIAS[theme] || theme;
      if (tag.tagName === theme || tag.tagName === remarkTheme) themeTagMap[theme] = tag.tagId;
    }
  }

  // 固定从 0803 周的小课包私信复制。
  const templateTask = await find0803Template({
    endpoint: `${API_BASE}/broadcast/task/list`,
    label: '小课包私信',
    predicate: t => t.name.includes('私信') && !t.name.includes('连续包月') && !t.name.includes('大促'),
  });
  if (!templateTask) return 0;

  const detail = (await apiGet(`${API_BASE}/broadcast/task/detail?taskId=${templateTask.taskId}`)).data;
  const senderIds = ((await apiGet(`${API_BASE}/broadcast/task/sender?taskId=${templateTask.taskId}`)).data || []).map(s => s.remoteId);

  let created = 0;
  for (const mmdd of SATURDAYS) {
    const info = textsMap[mmdd];
    if (!info?.F || !info?.theme) { console.log(`  ${mmdd} 无私信文案或主题, 跳过`); continue; }

    // 获取素材
    const tagId = themeTagMap[info.theme];
    if (!tagId) { console.log(`  ${mmdd} ${info.theme} 无标签, 跳过`); continue; }
    const remarkTheme = REMARK_ALIAS[info.theme] || info.theme;
    const matRes = await apiGet(`${API_BASE}/materials?types=MINI_PROGRAM&tagId=${tagId}&pageSize=50&page=0&bizId=${BIZ_ID}`);
    const materials = matRes.data?.list || [];
    const material = materials.find(m => m.remark === `${remarkTheme}-百科私发`) || materials.find(m => m.remark === `${remarkTheme}-百科私信`);
    if (!material) { console.log(`  ${mmdd} ${info.theme} 无私发素材, 跳过`); continue; }
    const materialContent = JSON.parse(material.content);

    for (const sg of XKB_SIXIN_GROUPS) {
      const taskName = `${mmdd} ${info.theme} ${sg.suffix} 用户私信`;
      if (await taskExists(taskName, 'broadcast')) { console.log(`  ⏭ ${taskName} 已存在, 跳过`); continue; }
      const startTime = mmddToTimestamp(mmdd, sg.hour);

      const messageContents = [];
      for (const msg of detail.msgContent) {
        if (msg.contentType === 'TEXT') {
          messageContents.push({ ...msg, content: info.F, ats: undefined });
        } else if (msg.contentType === 'MINI_PROGRAM') {
          messageContents.push({ ...msg,
            title: materialContent.title || msg.title, sourceName: materialContent.sourceName || msg.sourceName,
            iconUrl: materialContent.iconUrl || msg.iconUrl, md5: materialContent.md5,
            mainPictureUrl: materialContent.mainPictureUrl, appId: materialContent.appId || msg.appId,
            path: materialContent.path || msg.path, userName: materialContent.userName || msg.userName,
          });
        } else { messageContents.push(msg); }
      }

      const sendFilterModule = JSON.parse(JSON.stringify(detail.sendFilterModule));
      if (sendFilterModule?.customerFilterModule?.conditionGroups?.[0]?.andCondition) {
        sendFilterModule.customerFilterModule.conditionGroups[0].andCondition.weComTagIds = [sg.weComTagId];
      }

      const createBody = {
        messageContents, triggerType: 2, taskPlan: detail.taskPlan || 1, startTime,
        prepareMode: detail.prepareMode || 0, name: taskName,
        commonGroupId: detail.commonGroup?.id || 79, targetType: detail.targetType || 1,
        createType: detail.createType || 0, scopeAll: false, sendFilterModule, priorityOrderType: 2,
        users: { remoteIds: senderIds, bizId: BIZ_ID }, bizId: BIZ_ID,
        bizUniqueId: crypto.randomBytes(16).toString('hex'),
      };

      const res = await apiPost(`${API_BASE}/broadcast/task/create`, createBody);
      if (res.status === 200) { console.log(`  ✓ ${taskName}`); created++; }
      else console.log(`  ✗ ${taskName}: ${res.status} ${res.text?.slice(0, 100)}`);
      await _page.waitForTimeout(300);
    }
  }
  console.log(`  小课包私信完成: ${created}个`);
  return created;
}

// ========== 会员群发 ==========
async function runHyQunfa(textsMap) {
  console.log(`\n${'━'.repeat(50)}`);
  console.log(`  会员群发${DACU_MODE ? ' (大促)' : ''}`);
  console.log(`${'━'.repeat(50)}`);

  // 常规会员群发固定从 0803 复制；大促没有该周模板时必须显式补模板。
  if (DACU_MODE) {
    console.log('  [ERROR] 大促会员群发没有 0803 常规模板，已停止；请先指定并补建大促模板。');
    return 0;
  }
  const templateTask = await find0803Template({
    endpoint: `${API_BASE}/broadcast/task/list`,
    label: '会员群发',
    predicate: t => t.name.includes('会员百科群发') && !t.name.includes('大促'),
  });
  if (!templateTask) return 0;

  const detail = (await apiGet(`${API_BASE}/broadcast/task/detail?taskId=${templateTask.taskId}`)).data;
  const senderIds = ((await apiGet(`${API_BASE}/broadcast/task/sender?taskId=${templateTask.taskId}`)).data || []).map(s => s.remoteId);

  // 获取素材
  const tagId = DACU_MODE ? TAG_ID_DACU : TAG_ID_HUIYUAN;
  const matRes = await apiGet(`${API_BASE}/materials?types=MINI_PROGRAM&tagId=${tagId}&pageSize=50&page=0&bizId=${BIZ_ID}`);
  const materialByRemark = {};
  for (const m of (matRes.data?.list || [])) { if (m.remark) materialByRemark[m.remark] = m; }

  let created = 0;
  for (const mmdd of TARGET_DATES) {
    const info = textsMap[mmdd];
    if (!info?.D) continue;

    const weekday = mmddToWeekday(mmdd);
    let material;
    if (DACU_MODE) {
      material = materialByRemark['大促-社群'] || materialByRemark['大促-社群连续包月'] || materialByRemark['大促-社群1年卡'] || materialByRemark['大促-社群3年卡'];
    } else {
      material = materialByRemark[`百科社群周${weekday}`];
    }
    if (!material) { console.log(`  ${mmdd} 无大促社群素材, 跳过`); continue; }
    const materialContent = JSON.parse(material.content);

    const taskName = DACU_MODE ? `${mmdd}大促会员百科群发` : `${mmdd}会员百科群发`;
    if (await taskExists(taskName, 'broadcast')) { console.log(`  ⏭ ${taskName} 已存在, 跳过`); continue; }
    const startTime = mmddToTimestamp(mmdd, 12);

    const createBody = {
      messageContents: [
        { messageType: 0, senderName: null, time: 0, flag: 0, quoteMsgRemoteId: 0,
          content: ` emonAt{0} \n${info.D}`, ats: [{ atRemoteId: '0', atName: '@所有人' }], contentType: 'TEXT' },
        { messageType: 0, senderName: null, time: 0, flag: 0,
          title: materialContent.title || '点击享新人首月59元', sourceName: materialContent.sourceName || '斑马百科app',
          iconUrl: materialContent.iconUrl, md5: materialContent.md5, mainPictureUrl: materialContent.mainPictureUrl,
          appId: materialContent.appId, path: materialContent.path, userName: materialContent.userName,
          contentType: 'MINI_PROGRAM' },
      ],
      triggerType: 2, taskPlan: detail.taskPlan || 2, startTime,
      prepareMode: detail.prepareMode || 0, name: taskName, commonGroupId: 79,
      targetType: detail.targetType || 2, createType: detail.createType || 0,
      scopeAll: false, sendFilterModule: detail.sendFilterModule, priorityOrderType: 2,
      users: { remoteIds: senderIds, bizId: BIZ_ID }, bizId: BIZ_ID,
      bizUniqueId: crypto.randomBytes(16).toString('hex'),
    };

    const res = await apiPost(`${API_BASE}/broadcast/task/create`, createBody);
    if (res.status === 200) { console.log(`  ✓ ${taskName}`); created++; }
    else console.log(`  ✗ ${taskName}: ${res.status} ${res.text?.slice(0, 100)}`);
    await _page.waitForTimeout(300);
  }
  console.log(`  会员群发完成: ${created}个`);
  return created;
}

// ========== 会员朋友圈 ==========
async function runHyPyq(textsMap) {
  console.log(`\n${'━'.repeat(50)}`);
  console.log('  会员朋友圈');
  console.log(`${'━'.repeat(50)}`);

  // 固定从 0803 周的会员朋友圈复制。
  const templateTask = await find0803Template({
    endpoint: `${API_BASE}/sns/task/list`,
    label: '会员朋友圈',
    predicate: t => t.name.includes('会员百科朋友圈') && !t.name.includes('大促'),
  });
  if (!templateTask) return 0;

  const detail = (await apiGet(`${API_BASE}/sns/task/detail?bizId=${BIZ_ID}&taskId=${templateTask.taskId}`)).data;
  const senderIds = ((await apiGet(`${API_BASE}/sns/task/sender?bizId=${BIZ_ID}&taskId=${templateTask.taskId}`)).data || []).map(s => String(s.remoteId));

  let created = 0;
  for (const mmdd of TARGET_DATES) {
    const info = textsMap[mmdd];
    if (!info?.E) continue;

    // 查找图片
    const shortDate = mmdd.replace(/^0/, '');
    const exts = ['.jpg', '.jpeg', '.png'];
    let imagePath = null;
    for (const ext of exts) {
      for (const name of [`${shortDate}朋友圈`, `${mmdd}朋友圈`, `${shortDate}x朋友圈`]) {
        const p = path.join(MATERIAL_DIR_HY_PYQ, `${name}${ext}`);
        if (fs.existsSync(p)) { imagePath = p; break; }
      }
      if (imagePath) break;
    }
    if (!imagePath) { console.log(`  ${mmdd} 无朋友圈图, 跳过`); continue; }

    const uploadRes = await uploadImage(imagePath);
    if (uploadRes.status !== 200) { console.log(`  ${mmdd} 上传失败, 跳过`); continue; }
    const { url: imgUrl, md5, size } = uploadRes.data;

    const taskName = `${mmdd}会员百科朋友圈`;
    if (await taskExists(taskName, 'sns')) { console.log(`  ⏭ ${taskName} 已存在, 跳过`); continue; }
    const startTime = mmddToTimestamp(mmdd, 12);

    const customerFilterModule = JSON.parse(JSON.stringify(detail.customerFilterModule));
    if (customerFilterModule?.conditionGroups?.[0]?.andCondition) {
      customerFilterModule.conditionGroups[0].andCondition.addedTimeTo = mmddToTimestamp(mmdd, 23) + 59 * 60 * 1000 + 59 * 1000;
    }

    const createBody = {
      bizId: BIZ_ID,
      bizUniqueId: crypto.randomBytes(16).toString('hex'),
      taskName,
      commonGroupId: detail.commonGroup?.id || 81,
      users: { bizId: BIZ_ID, remoteIds: senderIds },
      customerFilterModule,
      snsContent: {
        messages: [
          { contentType: 'TEXT', content: info.E },
          { contentType: 'PICTURE', bigPicture: { index: 0, url: imgUrl, md5, size } },
        ],
      },
      triggerType: 2, startTime,
      addComments: detail.addComments || [],
    };

    const res = await apiPost(`${API_BASE}/sns/task/create`, createBody);
    if (res.status === 200) { console.log(`  ✓ ${taskName}`); created++; }
    else console.log(`  ✗ ${taskName}: ${res.status} ${res.text?.slice(0, 100)}`);
    await _page.waitForTimeout(300);
  }
  console.log(`  会员朋友圈完成: ${created}个`);
  return created;
}

// ========== 会员私信 ==========
async function runHySixin(textsMap) {
  console.log(`\n${'━'.repeat(50)}`);
  console.log(`  会员私信 (${TUESDAYS.join(', ')})`);
  console.log(`${'━'.repeat(50)}`);
  if (TUESDAYS.length === 0) { console.log('  无周二，跳过'); return 0; }

  if (DACU_MODE) {
    console.log('  [ERROR] 大促会员私信没有 0803 常规模板，已停止；请先指定并补建大促模板。');
    return 0;
  }
  const listRes = await apiPost(`${API_BASE}/broadcast/task/list`, {
    name: TEMPLATE_WEEK, creator: 'jianghuinanbj', bizId: BIZ_ID, page: 0, pageSize: 100,
  });
  const templateTasks = (listRes.data?.list || []).filter(t =>
    isTemplateFrom0803(t, candidate => candidate.name.includes('私信') && candidate.name.includes('会员') && !candidate.name.includes('大促'))
  );
  if (templateTasks.length === 0) {
    console.log('  [ERROR] 未找到 0803 周会员私信模板；已停止该渠道，不能回退复制最近任务。');
    return 0;
  }
  console.log(`  固定模板: 0803 (${templateTasks.length}条)`);

  // 获取素材
  const tagId = DACU_MODE ? TAG_ID_DACU : TAG_ID_HUIYUAN;
  const matRes = await apiGet(`${API_BASE}/materials?types=MINI_PROGRAM&tagId=${tagId}&pageSize=50&page=0&bizId=${BIZ_ID}`);
  const materialByRemark = {};
  for (const m of (matRes.data?.list || [])) { if (m.remark) materialByRemark[m.remark] = m; }
  const remarkKey = DACU_MODE ? '大促-私信' : '百科私信';
  const material = materialByRemark[remarkKey];
  if (!material) { console.log(`  [ERROR] 未找到素材「${remarkKey}」`); return 0; }
  const materialContent = JSON.parse(material.content);

  const hours = DACU_MODE ? HY_SIXIN_HOURS.dacu : HY_SIXIN_HOURS.normal;
  let created = 0;

  for (const mmdd of TUESDAYS) {
    const info = textsMap[mmdd];
    if (!info?.C) { console.log(`  ${mmdd} 无私信文案, 跳过`); continue; }

    for (const tmpl of templateTasks) {
      const detail = (await apiGet(`${API_BASE}/broadcast/task/detail?taskId=${tmpl.taskId}`)).data;
      const senderIds = ((await apiGet(`${API_BASE}/broadcast/task/sender?taskId=${tmpl.taskId}`)).data || []).map(s => s.remoteId);

      let newName;
      if (DACU_MODE) {
        newName = tmpl.name.replace(/^\d{4}(大促|连续包月)?/, mmdd + '大促');
      } else {
        newName = tmpl.name.replace(/^\d{4}(大促)?/, mmdd);
      }
      if (await taskExists(newName, 'broadcast')) { console.log(`  ⏭ ${newName} 已存在, 跳过`); continue; }

      let sendHour = 12;
      for (const [keyword, hour] of Object.entries(hours)) {
        if (tmpl.name.includes(keyword)) { sendHour = hour; break; }
      }
      const startTime = mmddToTimestamp(mmdd, sendHour);

      const messageContents = [];
      for (const msg of detail.msgContent) {
        if (msg.contentType === 'TEXT') {
          messageContents.push({ ...msg, content: info.C, ats: undefined });
        } else if (msg.contentType === 'MINI_PROGRAM') {
          messageContents.push({ ...msg,
            title: materialContent.title || msg.title, sourceName: materialContent.sourceName || msg.sourceName,
            iconUrl: materialContent.iconUrl || msg.iconUrl, md5: materialContent.md5,
            mainPictureUrl: materialContent.mainPictureUrl, appId: materialContent.appId || msg.appId,
            path: materialContent.path || msg.path, userName: materialContent.userName || msg.userName,
          });
        } else { messageContents.push(msg); }
      }

      const createBody = {
        messageContents, triggerType: 2, taskPlan: detail.taskPlan || 2, startTime,
        prepareMode: detail.prepareMode || 0, name: newName, commonGroupId: 79,
        targetType: detail.targetType, createType: detail.createType || 0,
        scopeAll: false, sendFilterModule: detail.sendFilterModule, priorityOrderType: 2,
        users: { remoteIds: senderIds, bizId: BIZ_ID }, bizId: BIZ_ID,
        bizUniqueId: crypto.randomBytes(16).toString('hex'),
      };

      const res = await apiPost(`${API_BASE}/broadcast/task/create`, createBody);
      if (res.status === 200) { console.log(`  ✓ ${newName} ${sendHour}:00`); created++; }
      else console.log(`  ✗ ${newName}: ${res.status} ${res.text?.slice(0, 100)}`);
      await _page.waitForTimeout(300);
    }
  }
  console.log(`  会员私信完成: ${created}个`);
  return created;
}

// ========== 素材库更新 ==========
const MATERIAL_DIR_XKB = path.join(__dirname, '..', '素材', '小课包');
const MATERIAL_DIR_QUNFA = path.join(__dirname, '..', '素材', '群发');

async function runUpdateMaterials(textsMap) {
  console.log(`\n${'━'.repeat(50)}`);
  console.log('  素材库更新');
  console.log(`${'━'.repeat(50)}`);

  let updated = 0;

  // --- 小课包群发素材 ---
  if (MODE === 'all' || MODE === '小课包') {
    const neededThemes = new Set(TARGET_DATES.map(d => textsMap[d]?.theme).filter(Boolean));
    if (neededThemes.size > 0 && fs.existsSync(MATERIAL_DIR_XKB)) {
      const exts = ['.jpg', '.jpeg', '.png'];
      const files = fs.readdirSync(MATERIAL_DIR_XKB)
        .filter(f => exts.includes(path.extname(f).toLowerCase()) && !f.startsWith('.'));

      // 获取所有标签
      const tagsRes = await apiGet(`${API_BASE}/materials/tag/all?bizId=${BIZ_ID}`);
      const allTags = tagsRes.data || [];

      for (const f of files) {
        const name = path.basename(f, path.extname(f));
        const match = name.match(/^(.+)-(\d{3,4})$/);
        if (!match) continue;
        const fileTheme = match[1];
        const dateStr = `0${match[2]}`.slice(-4);
        if (!TARGET_DATES.includes(dateStr)) continue;
        if (!neededThemes.has(fileTheme)) continue;

        const remarkPrefix = REMARK_ALIAS[fileTheme] || fileTheme;
        const suffix = REMARK_SUFFIX_MAP[fileTheme] || '-百科社群';
        const remarkName = `${remarkPrefix}${suffix}`;
        // 找tag
        const themeTag = allTags.find(t => t.tagName === fileTheme || t.tagName === (REMARK_ALIAS[fileTheme] || fileTheme));
        if (!themeTag) continue;

        // 获取素材
        const matRes = await apiGet(`${API_BASE}/materials?types=MINI_PROGRAM&tagId=${themeTag.tagId}&pageSize=50&page=0&bizId=${BIZ_ID}`);
        const mats = matRes.data?.list || [];
        const mat = mats.find(m => m.remark === remarkName);
        if (!mat) continue;

        // 上传
        const uploadRes = await uploadImage(path.join(MATERIAL_DIR_XKB, f), 'dora-materiallib');
        if (uploadRes.status !== 200) continue;
        const { url: imgUrl, md5 } = uploadRes.data;

        // 更新
        const oldContent = JSON.parse(mat.content);
        oldContent.mainPictureUrl = imgUrl;
        oldContent.md5 = md5;
        const updateRes = await updateMaterial(mat.id, JSON.stringify(oldContent), mat.remark);
        if (updateRes.status === 200) {
          console.log(`  ✓ ${remarkName} ← ${f}`);
          updated++;
        }
        await _page.waitForTimeout(200);
      }
    }
  }

  // --- 会员群发素材（按周几） ---
  if (MODE === 'all' || MODE === '会员') {
    if (fs.existsSync(MATERIAL_DIR_QUNFA)) {
      const tagId = DACU_MODE ? TAG_ID_DACU : TAG_ID_HUIYUAN;
      const matRes = await apiGet(`${API_BASE}/materials?types=MINI_PROGRAM&tagId=${tagId}&pageSize=50&page=0&bizId=${BIZ_ID}`);
      const materialByRemark = {};
      for (const m of (matRes.data?.list || [])) { if (m.remark) materialByRemark[m.remark] = m; }

      const exts = ['.jpg', '.jpeg', '.png'];
      const processedWeekdays = new Set();

      for (const mmdd of TARGET_DATES) {
        const weekday = mmddToWeekday(mmdd);
        const remarkKey = DACU_MODE ? '大促-社群' : `百科社群周${weekday}`;
        if (processedWeekdays.has(remarkKey)) continue; // 同周几只更新一次

        const material = materialByRemark[remarkKey];
        if (!material) continue;

        // 找图片（59元小程序MMDD 或 shortDate+后缀）
        const shortDate = mmdd.replace(/^0/, '');
        let imagePath = null;
        const files = fs.readdirSync(MATERIAL_DIR_QUNFA);
        for (const f of files) {
          if (!exts.includes(path.extname(f).toLowerCase())) continue;
          const name = path.basename(f, path.extname(f));
          if (name === mmdd || name === shortDate ||
              name.endsWith(shortDate) || name.endsWith(mmdd) ||
              name.includes(`小程序${shortDate}`) || name.includes(`小程序-${shortDate}`) ||
              name.includes(`小程序${mmdd}`) || name.includes(`小程序-${mmdd}`)) {
            imagePath = path.join(MATERIAL_DIR_QUNFA, f);
            break;
          }
        }
        if (!imagePath) continue;

        // 上传
        const uploadRes = await uploadImage(imagePath, 'dora-materiallib');
        if (uploadRes.status !== 200) continue;
        const { url: imgUrl, md5 } = uploadRes.data;

        // 更新
        const oldContent = JSON.parse(material.content);
        oldContent.mainPictureUrl = imgUrl;
        oldContent.md5 = md5;
        const updateRes = await updateMaterial(material.id, JSON.stringify(oldContent), material.remark);
        if (updateRes.status === 200) {
          console.log(`  ✓ ${remarkKey} ← ${path.basename(imagePath)}`);
          processedWeekdays.add(remarkKey);
          updated++;
        }
        await _page.waitForTimeout(200);
      }

      // 会员私信素材（用同天群发图）
      if (!DACU_MODE) {
        for (const mmdd of TUESDAYS) {
          const mat = materialByRemark['百科私信'];
          if (!mat) break;
          const shortDate = mmdd.replace(/^0/, '');
          let imagePath = null;
          const files = fs.readdirSync(MATERIAL_DIR_QUNFA);
          for (const f of files) {
            if (!exts.includes(path.extname(f).toLowerCase())) continue;
            const name = path.basename(f, path.extname(f));
            if (name.includes(`小程序${shortDate}`) || name.includes(`小程序-${shortDate}`) ||
                name.includes(`小程序${mmdd}`) || name.includes(`小程序-${mmdd}`) ||
                name === mmdd || name === shortDate) {
              imagePath = path.join(MATERIAL_DIR_QUNFA, f);
              break;
            }
          }
          if (!imagePath) continue;

          const uploadRes = await uploadImage(imagePath, 'dora-materiallib');
          if (uploadRes.status !== 200) continue;
          const { url: imgUrl, md5 } = uploadRes.data;
          const oldContent = JSON.parse(mat.content);
          oldContent.mainPictureUrl = imgUrl;
          oldContent.md5 = md5;
          const updateRes = await updateMaterial(mat.id, JSON.stringify(oldContent), mat.remark);
          if (updateRes.status === 200) {
            console.log(`  ✓ 百科私信 ← ${path.basename(imagePath)}`);
            updated++;
          }
          break; // 只需更新一次
        }
      }
    }
  }

  if (updated === 0) console.log('  无需更新素材（未找到新图片）');
  else console.log(`  素材更新完成: ${updated}个`);
  return updated;
}

// ========== 文案生成 ==========

// 格式调整：调glm-4-flash根据提示词重新排版，保留链接和核心内容
function reformatText(text, formatPrompt) {
  if (!text || !formatPrompt) return text;
  try {
    const tmpDir = path.join(__dirname, '.tmp');
    if (!fs.existsSync(tmpDir)) fs.mkdirSync(tmpDir);
    const inputFile = path.join(tmpDir, 'reformat_input.json');
    const outputFile = path.join(tmpDir, 'reformat_output.json');
    fs.writeFileSync(inputFile, JSON.stringify({ text, prompt: formatPrompt }), 'utf-8');

    const pyScript = path.join(tmpDir, 'reformat.py');
    fs.writeFileSync(pyScript, `
import json, re
from zhipuai import ZhipuAI

with open('${inputFile.replace(/\\/g, '\\\\')}', 'r') as f:
    data = json.load(f)

client = ZhipuAI(api_key="d8c5ab6aadbe46c78d74ac8849fee2e4.tKEySxr3Kq9YLsgi")
resp = client.chat.completions.create(
    model="glm-4-flash",
    messages=[
        {"role": "system", "content": "你是文案排版专家。只输出调整后的文案，不要解释。"},
        {"role": "user", "content": f"""请根据以下要求，对这段推送文案进行格式调整。
重要规则：保留所有链接不变，保留核心内容不变，只调整排版格式，直接输出。

调整要求：{data['prompt']}

原始文案：
{data['text']}

调整后的文案："""}
    ],
    temperature=0.3,
)
result = resp.choices[0].message.content.strip()
orig_links = re.findall(r'https?://\\S+', data['text'])
new_links = re.findall(r'https?://\\S+', result)
output = result if len(new_links) >= len(orig_links) else data['text']
with open('${outputFile.replace(/\\/g, '\\\\')}', 'w') as f:
    json.dump({"text": output}, f, ensure_ascii=False)
`, 'utf-8');

    execSync(`python3 "${pyScript}"`, { timeout: 30000, stdio: 'pipe' });
    const output = JSON.parse(fs.readFileSync(outputFile, 'utf-8'));
    return output.text;
  } catch (e) {
    return text; // 失败时返回原文
  }
}

// 大促文案生成（AI生成知识点 + 确定性拼接大促模板）
const DACU_CARD_ROTATION = [
  { name: '3年卡', price: '直省1200，1999', gift: '超实用儿童行李箱&AI词典笔' },
  { name: '2年卡', price: '直省500，1699', gift: '超实用儿童行李箱' },
  { name: '1年卡', price: '直省300，899', gift: 'AI 智能语音词典笔' },
];

const DACU_GUIDE_WORDS = [
  '陪孩子探秘科学世界', '给孩子最好的成长礼物', '带孩子探索更多奥秘',
  '带孩子理解世界的智慧', '给孩子打开知识的大门', '让孩子爱上学习',
  '和孩子一起发现世界', '陪孩子一起成长学习',
];

function generateDacuTexts() {
  console.log('\n[大促文案生成] AI生成知识点 + 拼接大促模板...');

  // 读大促链接
  const LINK_FILE = path.join(__dirname, '..', '..', 'data', '链接.xlsx');
  let dacuLinks;
  try {
    const output = execSync(`python3 -c "
import pandas as pd, json
df = pd.read_excel('${LINK_FILE}', sheet_name='会员链接')
row = df[df['模式']=='大促'].iloc[0]
print(json.dumps({'私信': row['私信'], '群发': row['群发'], '朋友圈': row['朋友圈']}))"`,
      { encoding: 'utf-8', timeout: 10000 });
    dacuLinks = JSON.parse(output.trim());
  } catch (e) {
    console.error('  读取大促链接失败:', e.message);
    return false;
  }
  console.log(`  链接: 私信=${dacuLinks['私信'].slice(-8)} 群发=${dacuLinks['群发'].slice(-8)} 朋友圈=${dacuLinks['朋友圈'].slice(-8)}`);

  // 调用 ai_generate_huiyuan.py 生成知识点（它会输出JSON到stdout）
  const GENERATE_DIR = path.join(__dirname, '..', '..', 'scripts', 'generate');
  let knowledgeRows;
  try {
    const cmd = `python3 -c "
import sys, json
sys.path.insert(0, '${GENERATE_DIR}')
from ai_generate_huiyuan import generate_ai_content_for_huiyuan
from datetime import date
start = date(${new Date().getFullYear()}, ${parseInt(startDate.slice(0, 2), 10)}, ${parseInt(startDate.slice(2, 4), 10)})
success, _, results = generate_ai_content_for_huiyuan(start_date=start, days=${TARGET_DATES.length})
if success:
    # 从生成的文案中提取知识点行（第一行是 📚【类别】百科科普课堂\\n开头语+知识点）
    extracted = []
    for r in results:
        text = r.get('社群', '')
        lines = text.split('\\\\n') if '\\\\n' in text else text.split('\\n')
        intro = lines[0] if lines else ''  # 📚【类别】百科科普课堂
        knowledge_line = lines[1] if len(lines) > 1 else ''  # 开头语+知识点
        extracted.append({'intro': intro, 'knowledge': knowledge_line})
    print('DACU_JSON:' + json.dumps(extracted, ensure_ascii=False))
else:
    print('DACU_JSON:FAILED')
"`;
    const output = execSync(cmd, { encoding: 'utf-8', timeout: 300000, stdio: ['pipe', 'pipe', 'pipe'] });
    const jsonLine = output.split('\n').find(l => l.startsWith('DACU_JSON:'));
    if (!jsonLine || jsonLine === 'DACU_JSON:FAILED') {
      console.error('  AI知识点生成失败');
      return false;
    }
    knowledgeRows = JSON.parse(jsonLine.replace('DACU_JSON:', ''));
  } catch (e) {
    console.error('  AI生成调用失败:', e.message);
    return false;
  }

  console.log(`  AI生成 ${knowledgeRows.length} 条知识点`);

  // 计算月份
  const year = new Date().getFullYear();
  const firstDate = new Date(year, parseInt(startDate.slice(0, 2), 10) - 1, parseInt(startDate.slice(2, 4), 10));
  const month = firstDate.getMonth() + 1;

  // 卡型起始
  const dayOfYear = Math.floor((firstDate - new Date(year, 0, 1)) / 86400000);
  const cardStart = dayOfYear % 3;

  // 石墨token
  const SHIMO_TOKEN_PATH = path.join(require('os').homedir(), '.openclaw/workspace/.config/tokens/shimo.token');
  const token = fs.readFileSync(SHIMO_TOKEN_PATH, 'utf-8').trim();

  // 基准行: 4/7=226行
  const ANCHOR_DATE = new Date(year, 3, 7);
  const ANCHOR_ROW = 226;

  let success = 0;
  for (let i = 0; i < TARGET_DATES.length; i++) {
    const mmdd = TARGET_DATES[i];
    const d = new Date(year, parseInt(mmdd.slice(0, 2), 10) - 1, parseInt(mmdd.slice(2, 4), 10));
    const weekday = d.getDay(); // 0=周日
    const rowNum = ANCHOR_ROW + Math.round((d - ANCHOR_DATE) / 86400000);

    const row = knowledgeRows[i];
    if (!row) continue;

    const card = DACU_CARD_ROTATION[(cardStart + i) % 3];
    const guide = DACU_GUIDE_WORDS[i % DACU_GUIDE_WORDS.length];

    // 拼接大促模板: 知识点intro + \n + knowledge + \n\n + 大促信息
    const intro = `${row.intro}\n${row.knowledge}`;
    let shequ = `${intro}\n\n${month}月周年大促\n👉 ${card.name}：${card.price} 🉐 ${card.gift}\n${dacuLinks['群发']}\n🌟${guide}`;
    let pyq = `${intro}\n\n${month}月周年大促\n👉 ${card.name}：${card.price} 🉐 ${card.gift}\n${dacuLinks['朋友圈']}\n🌟${guide}`;
    let sixin = weekday === 2 ?
      `${intro}\n\n${month}月周年大促\n👉 ${card.name}：${card.price} 🉐 ${card.gift}\n${dacuLinks['私信']}\n🌟${guide}` : '';

    // 格式调整（可选）
    if (FORMAT_PROMPT) {
      shequ = reformatText(shequ, FORMAT_PROMPT);
      pyq = reformatText(pyq, FORMAT_PROMPT);
      if (sixin) sixin = reformatText(sixin, FORMAT_PROMPT);
    }

    // 写入石墨 C/D/E 列
    const rangeStr = `${SHIMO_SHEET_NAME}!C${rowNum}:E${rowNum}`;
    const payload = JSON.stringify({ range: rangeStr, resource: { values: [[sixin, shequ, pyq]] } });
    const url = `https://shimo.zhenguanyu.com/api/sas/files/${SHIMO_SHEET_GUID}/sheets/values`;

    try {
      const result = execSync(`curl -s -w "%{http_code}" -X POST "${url}" -H "Authorization: Bearer ${token}" -H "Content-Type: application/json" -d '${payload.replace(/'/g, "'\\''")}'`,
        { encoding: 'utf-8', timeout: 30000 });
      const code = result.slice(-3);
      const wk = ['周日','周一','周二','周三','周四','周五','周六'][weekday];
      if (code === '200' || code === '204') {
        console.log(`  ${mmdd} ${wk} (行${rowNum}): OK — ${card.name}`);
        success++;
      } else {
        console.log(`  ${mmdd} ${wk} (行${rowNum}): FAIL ${code}`);
      }
    } catch (e) {
      console.log(`  ${mmdd}: 写入失败 ${e.message.slice(0, 60)}`);
    }
  }

  console.log(`  大促文案写入完成: ${success}/${TARGET_DATES.length}`);
  return success === TARGET_DATES.length;
}

function runGenerate() {
  // 大促模式用确定性生成
  if (DACU_MODE) {
    return generateDacuTexts();
  }

  console.log('\n[文案生成] 调用 generate_all.py...');
  const GENERATE_DIR = path.join(__dirname, '..', '..', 'scripts', 'generate');
  let cmd = `python3 generate_all.py --start ${startDate} --days ${TARGET_DATES.length}`;
  if (FORMAT_PROMPT) {
    const tmpFile = path.join(GENERATE_DIR, '.format-prompt-tmp.txt');
    fs.writeFileSync(tmpFile, FORMAT_PROMPT, 'utf-8');
    cmd += ` --format-file .format-prompt-tmp.txt`;
  }
  try {
    execSync(cmd, { cwd: GENERATE_DIR, timeout: 300000, stdio: 'inherit' });
    const tmpFile = path.join(GENERATE_DIR, '.format-prompt-tmp.txt');
    if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
    console.log('\n[文案生成] 完成！\n');
    return true;
  } catch (err) {
    console.error('[文案生成] 失败:', err.message);
    const tmpFile = path.join(GENERATE_DIR, '.format-prompt-tmp.txt');
    if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
    return false;
  }
}

// ========== 主流程 ==========
(async () => {
  // 如果 --generate，先生成文案
  if (GENERATE_MODE) {
    const ok = runGenerate();
    if (!ok) { console.error('文案生成失败，终止'); process.exit(1); }
  }

  // 读石墨
  const textsMap = loadAllTexts();

  // 检查数据
  let hasXkb = false, hasHy = false;
  for (const mmdd of TARGET_DATES) {
    const info = textsMap[mmdd];
    if (info?.G) hasXkb = true;
    if (info?.D) hasHy = true;
  }
  if (MODE !== '会员' && !hasXkb) console.log('  ⚠ 石墨中无小课包文案(G列)');
  if (MODE !== '小课包' && !hasHy) console.log('  ⚠ 石墨中无会员文案(D列)');

  // 验证登录态
  console.log('[登录] 验证 cookie...');
  const user = await apiGet('https://dora.zhenguanyu.com/dora-cms/api/users/current/v2');
  if (!user.data?.name) {
    console.error('  Cookie 无效或已过期，请重新粘贴 cookie');
    process.exit(1);
  }
  console.log(`  已登录: ${user.data.name}\n`);

  // 素材库更新（在创建任务前）；仅群发/私信需要素材卡片，朋友圈自带上传
  if (CHANNELS.has('群发') || CHANNELS.has('私信')) await runUpdateMaterials(textsMap);

  // 执行各模块
  const results = {};

  if (MODE === 'all' || MODE === '小课包') {
    if (CHANNELS.has('群发')) results['小课包群发'] = await runXkbQunfa(textsMap);
    if (CHANNELS.has('朋友圈')) results['小课包朋友圈'] = await runXkbPyq(textsMap);
    if (CHANNELS.has('私信')) results['小课包私信'] = await runXkbSixin(textsMap);
  }

  if (MODE === 'all' || MODE === '会员') {
    if (CHANNELS.has('群发')) results['会员群发'] = await runHyQunfa(textsMap);
    if (CHANNELS.has('朋友圈')) results['会员朋友圈'] = await runHyPyq(textsMap);
    if (CHANNELS.has('私信')) results['会员私信'] = await runHySixin(textsMap);
  }

  // 汇总
  console.log(`\n${'═'.repeat(50)}`);
  console.log('  配置完成！');
  console.log(`${'═'.repeat(50)}`);
  const summary = [];
  for (const [name, count] of Object.entries(results)) {
    console.log(`  ${name}: ${count}个`);
    if (count > 0) summary.push(`${name}${count}个`);
  }

  // 发企微通知
  const msg = `推送配置完成 (${startDate}~${endDate})\n\n${summary.join('\n')}`;
  try {
    const payload = JSON.stringify({ msgtype: 'text', text: { content: msg } });
    execSync(`curl -s -X POST "${WEBHOOK_URL}" -H "Content-Type: application/json" -d '${payload.replace(/'/g, "'\\''")}'`,
      { encoding: 'utf-8', timeout: 10000 });
    console.log('\n  已发送企微通知');
  } catch (e) {
    console.log('\n  企微通知发送失败: ' + e.message);
  }
})().catch(err => {
  console.error('\n执行出错:', err.message);
  console.error(err.stack);
  process.exit(1);
});
