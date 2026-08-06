const fs = require('fs');
const path = require('path');
const https = require('https');

const { EMON_ROOT } = require('./constants');

const API_BASE = 'https://dora.zhenguanyu.com/dora-emon-flow-pool-console/api';
const BIZ_ID = 2;
const DEFAULT_CREATOR = process.env.EMON_CREATOR || 'jianghuinanbj';
const COOKIE_FILE = process.env.EMON_COOKIE_FILE || path.join(EMON_ROOT, 'emon-cookie.txt');

function loadCookie() {
  if (!fs.existsSync(COOKIE_FILE)) {
    throw new Error(`Cookie 文件不存在: ${COOKIE_FILE}`);
  }
  const cookie = fs.readFileSync(COOKIE_FILE, 'utf-8').trim();
  if (!cookie) throw new Error(`Cookie 文件为空: ${COOKIE_FILE}`);
  return cookie;
}

function httpRequest(url, options = {}) {
  const cookie = options.cookie || loadCookie();
  return new Promise((resolve, reject) => {
    const parsed = new URL(url);
    const body = options.body ? JSON.stringify(options.body) : '';
    const req = https.request({
      hostname: parsed.hostname,
      path: parsed.pathname + parsed.search,
      method: options.method || 'GET',
      headers: {
        Cookie: cookie,
        ...(body ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) } : {}),
      },
    }, res => {
      let text = '';
      res.on('data', chunk => { text += chunk; });
      res.on('end', () => {
        let data = null;
        try { data = text ? JSON.parse(text) : null; } catch {}
        resolve({ status: res.statusCode, text, data });
      });
    });
    req.on('error', reject);
    req.setTimeout(30000, () => {
      req.destroy();
      reject(new Error('Emon API timeout'));
    });
    if (body) req.write(body);
    req.end();
  });
}

async function apiPost(pathname, body, options = {}) {
  return httpRequest(`${API_BASE}${pathname}`, {
    method: 'POST',
    body,
    cookie: options.cookie,
  });
}

function taskListEndpoint(task) {
  return task.channel === 'pyq' ? '/sns/task/list' : '/broadcast/task/list';
}

function normalizeTaskId(item) {
  return item?.taskId || item?.id || item?.taskID || '';
}

function normalizeTaskStatus(item) {
  return item?.status ?? item?.taskState ?? item?.state ?? '';
}

function itemCreateTime(item) {
  const value = item?.createTime || item?.createdAt || 0;
  if (typeof value === 'number') return value;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

async function findTaskByName(task, options = {}) {
  const cookie = options.cookie || loadCookie();
  const searchTerms = [task.taskName];
  if (task.theme) searchTerms.push(task.theme);
  if (task.date) searchTerms.push(task.date);

  let res = null;
  let list = [];
  for (const name of [...new Set(searchTerms.filter(Boolean))]) {
    res = await apiPost(taskListEndpoint(task), {
      name,
      creator: options.creator || DEFAULT_CREATOR,
      bizId: BIZ_ID,
      page: 0,
      pageSize: 20,
    }, { cookie });

    if (res.status !== 200) {
      throw new Error(`${task.taskName} 查询失败: HTTP ${res.status} ${String(res.text || '').slice(0, 120)}`);
    }

    list = res.data?.list || [];
    if (list.some(item => item.name === task.taskName || item.taskName === task.taskName)) break;
  }

  const matches = list
    .filter(item => item.name === task.taskName || item.taskName === task.taskName)
    .sort((a, b) => itemCreateTime(b) - itemCreateTime(a));
  const found = matches[0];
  if (!found) return null;

  return {
    taskId: normalizeTaskId(found),
    taskName: found.name || found.taskName || task.taskName,
    emonStatus: normalizeTaskStatus(found),
    raw: found,
  };
}

async function stopTask(task, options = {}) {
  const cookie = options.cookie || loadCookie();
  const taskId = options.taskId || task.taskId;
  if (!taskId) throw new Error(`${task.taskName} 缺少 taskId，无法停止`);

  const endpoint = task.channel === 'pyq'
    ? `/sns/task/stop?taskId=${encodeURIComponent(taskId)}&bizId=${BIZ_ID}`
    : `/broadcast/task/stop?taskId=${encodeURIComponent(taskId)}&bizId=${BIZ_ID}`;

  const res = await httpRequest(`${API_BASE}${endpoint}`, {
    method: 'POST',
    body: {},
    cookie,
  });

  return {
    ok: res.status === 200,
    status: res.status,
    text: res.text,
  };
}

async function syncTaskIds(tasks, options = {}) {
  const cookie = loadCookie();
  const results = [];
  for (const task of tasks) {
    if (task.blocked) continue;
    try {
      const found = await findTaskByName(task, { ...options, cookie });
      results.push({ key: task.key, task, found, error: '' });
    } catch (err) {
      results.push({ key: task.key, task, found: null, error: err.message });
    }
  }
  return results;
}

module.exports = {
  COOKIE_FILE,
  findTaskByName,
  stopTask,
  syncTaskIds,
};
