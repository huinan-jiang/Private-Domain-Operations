#!/usr/bin/env node

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { chromium } = require('playwright');

const EMON_ROOT = path.resolve(__dirname, '..');
const USER_DATA_DIR = path.join(EMON_ROOT, 'user-data');
const COOKIE_FILE = path.join(EMON_ROOT, 'emon-cookie.txt');
const TABWRIGHT_EXPORT_SCRIPT = path.join(__dirname, 'tabwright-export-emon-cookie.js');

function run(command, args, options = {}) {
  const result = spawnSync(command, args, {
    cwd: path.resolve(EMON_ROOT, '..'),
    encoding: 'utf-8',
    stdio: options.capture ? 'pipe' : 'inherit',
    env: {
      ...process.env,
      EMON_COOKIE_FILE: COOKIE_FILE,
    },
  });

  if (result.error) throw result.error;
  if (result.status !== 0) {
    const stderr = result.stderr ? `\n${result.stderr.trim()}` : '';
    throw new Error(`${command} ${args.join(' ')} 执行失败${stderr}`);
  }
  return result.stdout ? result.stdout.trim() : '';
}

function getTabwrightBrowserKey() {
  const output = run('tabwright', ['browser', 'list'], { capture: true });
  const browserLine = output.split('\n').find(line => /^install:|^extension:|^direct:/.test(line.trim()));
  return browserLine ? browserLine.trim().split(/\s+/)[0] : '';
}

function parseTabwrightSessionId(output) {
  const created = output.match(/\bSession\s+(\S+)\s+created\b/);
  if (created) return created[1];
  const direct = output.split(/\s+/).find(part => /^\d+$/.test(part));
  return direct || '';
}

function refreshWithTabwright() {
  console.log('通过 Tabwright 读取已登录浏览器 Cookie...');
  let sessionOutput = '';
  try {
    sessionOutput = run('tabwright', ['session', 'new'], { capture: true });
  } catch (err) {
    const browserKey = getTabwrightBrowserKey();
    if (!browserKey) throw err;
    sessionOutput = run('tabwright', ['session', 'new', '--browser', browserKey], { capture: true });
  }
  const sessionId = parseTabwrightSessionId(sessionOutput);
  if (!sessionId) throw new Error('Tabwright 未返回 session id');

  try {
    run('tabwright', ['-s', sessionId, '-f', TABWRIGHT_EXPORT_SCRIPT, '--timeout', '180000']);
  } finally {
    run('tabwright', ['session', 'delete', sessionId]);
  }
}

async function apiGet(page, url) {
  return page.evaluate(async target => {
    const res = await fetch(target, { credentials: 'include' });
    const text = await res.text();
    try {
      return JSON.parse(text);
    } catch {
      return {};
    }
  }, url);
}

async function waitForLogin(page) {
  const deadline = Date.now() + 180000;
  while (Date.now() < deadline) {
    const user = await apiGet(page, 'https://dora.zhenguanyu.com/dora-cms/api/users/current/v2');
    if (user.data?.name) return user.data.name;
    await page.waitForTimeout(3000);
  }
  throw new Error('等待登录超时');
}

async function main() {
  if (process.argv.includes('--tabwright')) {
    refreshWithTabwright();
    return;
  }

  const context = await chromium.launchPersistentContext(USER_DATA_DIR, {
    headless: false,
    viewport: { width: 1440, height: 900 },
    ignoreHTTPSErrors: true,
    userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
  });
  const page = context.pages()[0] || await context.newPage();

  try {
    console.log('打开 Emon，请完成登录...');
    await page.goto('https://dora.zhenguanyu.com/emon/', { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForTimeout(3000);

    let user = await apiGet(page, 'https://dora.zhenguanyu.com/dora-cms/api/users/current/v2');
    let name = user.data?.name;
    if (!name) name = await waitForLogin(page);

    const cookies = await context.cookies('https://dora.zhenguanyu.com');
    const cookieText = cookies.map(cookie => `${cookie.name}=${cookie.value}`).join('; ');
    if (!cookieText) throw new Error('未读取到 dora Cookie');

    fs.writeFileSync(COOKIE_FILE, cookieText, 'utf-8');
    console.log(`已登录: ${name}`);
    console.log(`已写入: ${COOKIE_FILE}`);
  } finally {
    await context.close();
  }
}

main().catch(err => {
  console.error(`刷新 Cookie 失败: ${err.message}`);
  process.exit(1);
});
