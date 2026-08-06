#!/usr/bin/env node
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CONFIG_PATH = path.join(__dirname, 'config.js');
const LOGIN_TIMEOUT_MS = 5 * 60 * 1000;

function saveCookie(cookie) {
  const source = fs.readFileSync(CONFIG_PATH, 'utf8');
  const updated = source.replace(/cookie:\s*'[^']*'/, `cookie: '${cookie.replace(/'/g, "\\'")}'`);
  if (updated === source) throw new Error('未能定位 config.js 中的 cookie 配置');
  fs.writeFileSync(CONFIG_PATH, updated, 'utf8');
}

async function main() {
  const browser = await chromium.launch({ headless: false });
  const context = await browser.newContext();
  const page = await context.newPage();

  console.log('→ 打开魔袋平台，请扫码登录...');
  await page.goto('https://conan-modai-studio.zhenguanyu.com/conan-modai-studio/create?task=text_to_image');

  // 登录页可能异步跳转，轮询有效会话 Cookie，而不是只检查初始 URL。
  const deadline = Date.now() + LOGIN_TIMEOUT_MS;
  let cookies = [];
  while (Date.now() < deadline) {
    cookies = await context.cookies();
    const names = new Set(cookies.map(c => c.name));
    if (names.has('PERSISTENT') && (names.has('SESS') || names.has('SESS_V2'))) break;
    await page.waitForTimeout(1500);
  }

  const names = new Set(cookies.map(c => c.name));
  if (!names.has('PERSISTENT') || (!names.has('SESS') && !names.has('SESS_V2'))) {
    throw new Error('等待登录超时，未获取到有效会话');
  }

  const cookieStr = cookies.map(c => `${c.name}=${c.value}`).join('; ');
  saveCookie(cookieStr);
  console.log('→ 登录成功，Cookie 已更新到本机 config.js。');

  await browser.close();
}

main().catch(err => {
  console.error('错误:', err.message);
  process.exit(1);
});
