#!/usr/bin/env node
import { chromium } from 'playwright';

async function main() {
  const browser = await chromium.launch({ headless: false });
  const context = await browser.newContext();
  const page = await context.newPage();

  console.log('→ 打开魔袋平台，请扫码登录...');
  await page.goto('https://conan-modai-studio.example.com/conan-modai-studio/create?task=text_to_image');

  // 等待登录成功（页面会跳转到创作页面，URL不再包含login）
  await page.waitForURL('**/create*', { timeout: 120000 });
  console.log('→ 登录成功，等待页面完全加载...');
  await page.waitForTimeout(3000);

  // 获取 cookies
  const cookies = await context.cookies();
  const cookieStr = cookies.map(c => `${c.name}=${c.value}`).join('; ');

  console.log('\n=== 新 Cookie ===');
  console.log(cookieStr);

  await browser.close();
}

main().catch(err => {
  console.error('错误:', err.message);
  process.exit(1);
});
