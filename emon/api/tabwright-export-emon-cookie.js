const fs = require('node:fs');
const path = require('node:path');

const COOKIE_FILE = process.env.EMON_COOKIE_FILE
  || path.resolve(process.cwd(), 'emon/emon-cookie.txt');

async function apiGet(url) {
  return state.page.evaluate(async target => {
    const res = await fetch(target, { credentials: 'include' });
    const text = await res.text();
    try {
      return JSON.parse(text);
    } catch {
      return {};
    }
  }, url);
}

async function waitForLogin() {
  const deadline = Date.now() + 180000;
  while (Date.now() < deadline) {
    const user = await apiGet('https://dora.zhenguanyu.com/dora-cms/api/users/current/v2');
    if (user.data?.name) return user.data.name;
    await state.page.waitForTimeout(3000);
  }
  throw new Error('等待登录超时');
}

state.page = state.page || page || await context.newPage();
await state.page.goto('https://dora.zhenguanyu.com/emon/', {
  waitUntil: 'domcontentloaded',
  timeout: 30000,
});
await state.page.waitForTimeout(3000);

const cdp = await getCDPSession({ page: state.page });
async function getDoraCookies() {
  const result = await cdp.send('Network.getAllCookies');
  return (result.cookies || []).filter(cookie => cookie.domain.includes('zhenguanyu.com'));
}

let cookies = await getDoraCookies();
let cookieNames = new Set(cookies.map(cookie => cookie.name));
if (!cookieNames.has('SESS') || !cookieNames.has('SESS_V2')) {
  await waitForLogin();
  cookies = await getDoraCookies();
  cookieNames = new Set(cookies.map(cookie => cookie.name));
}

const cookieText = cookies.map(cookie => `${cookie.name}=${cookie.value}`).join('; ');
if (!cookieText) throw new Error('未读取到 dora Cookie');
if (!cookieNames.has('SESS') || !cookieNames.has('SESS_V2')) {
  throw new Error(`缺少登录 Cookie，当前只有: ${Array.from(cookieNames).join(', ') || '空'}`);
}

fs.writeFileSync(COOKIE_FILE, cookieText, 'utf-8');

const currentUser = await apiGet('https://dora.zhenguanyu.com/dora-cms/api/users/current/v2');
const name = currentUser.data?.name;
if (name) console.log(`已登录: ${name}`);
else console.log('已读取登录 Cookie');
console.log(`已写入: ${COOKIE_FILE}`);
