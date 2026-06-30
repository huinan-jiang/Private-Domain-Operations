/**
 * 探索 emon API - 用 Playwright 登录态直接调 fetch
 * 目的：找到创建群发任务的 API
 */
const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');

const USER_DATA_DIR = path.join(__dirname, 'user-data');
const LOG_DIR = path.join(__dirname, 'api-logs');

(async () => {
  const context = await chromium.launchPersistentContext(USER_DATA_DIR, {
    headless: false,
    viewport: { width: 1440, height: 900 },
    ignoreHTTPSErrors: true,
    userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
  });

  const page = context.pages()[0] || await context.newPage();
  await page.goto('https://dora.zhenguanyu.com/emon/', { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForTimeout(3000);

  const BASE = 'https://dora.zhenguanyu.com/dora-emon-flow-pool-console/api';

  // 1. 获取已有任务的详情作为模板
  console.log('\n=== 1. 获取任务详情（模板） ===');
  const taskDetail = await page.evaluate(async (base) => {
    const res = await fetch(`${base}/broadcast/task/detail?taskId=flowPoolBatchChat_40337262`);
    return res.json();
  }, BASE);
  console.log('任务名:', taskDetail.name);
  console.log('triggerType:', taskDetail.triggerType);
  console.log('triggerTime:', taskDetail.triggerTime);
  console.log('msgContent 数量:', taskDetail.msgContent?.length);
  console.log('msgContent[0] type:', taskDetail.msgContent?.[0]?.contentType);
  console.log('msgContent[1] type:', taskDetail.msgContent?.[1]?.contentType);

  // 2. 获取发送者列表
  console.log('\n=== 2. 获取发送者 ===');
  const senders = await page.evaluate(async (base) => {
    const res = await fetch(`${base}/broadcast/task/sender?taskId=flowPoolBatchChat_40337262`);
    return res.json();
  }, BASE);
  console.log('发送者数量:', senders.length);
  console.log('第一个:', senders[0]?.name);

  // 3. 尝试探索创建接口 - 先用 OPTIONS 或 POST 看看
  console.log('\n=== 3. 探索创建接口 ===');

  // 猜测的 API 路径
  const createPaths = [
    '/broadcast/task/create',
    '/broadcast/task/copy',
    '/broadcast/task/save',
    '/broadcast/task',
  ];

  for (const p of createPaths) {
    const result = await page.evaluate(async (url) => {
      try {
        const res = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({}),
        });
        return { status: res.status, body: await res.text() };
      } catch (e) {
        return { error: e.message };
      }
    }, BASE + p);
    console.log(`POST ${p}: status=${result.status || 'error'} body=${(result.body || result.error || '').slice(0, 200)}`);
  }

  // 4. 保存完整任务详情到文件
  fs.writeFileSync(
    path.join(LOG_DIR, '任务详情模板.json'),
    JSON.stringify({ taskDetail, senders }, null, 2),
    'utf-8'
  );
  console.log('\n任务详情已保存到 api-logs/任务详情模板.json');

  // 5. 用模板创建新任务（干跑，测试接口字段）
  console.log('\n=== 5. 测试创建接口字段 ===');

  // 先用最小参数测试，逐步加字段看需要什么
  const minBody = { name: 'test-api-探索', bizId: 2 };
  const test1 = await page.evaluate(async (args) => {
    const res = await fetch(args.url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(args.body),
    });
    return { status: res.status, body: await res.text() };
  }, { url: BASE + '/broadcast/task/create', body: minBody });
  console.log(`最小body: status=${test1.status} body=${test1.body.slice(0, 300)}`);

  // 用更完整的参数测试
  const senderIds = senders.map(s => s.remoteId);
  const fullBody = {
    name: 'test-api-探索-删我',
    bizId: 2,
    targetType: taskDetail.targetType,
    triggerType: taskDetail.triggerType,
    triggerTime: taskDetail.triggerTime + 86400000, // +1天
    taskPlan: taskDetail.taskPlan,
    filterLossingCustomer: taskDetail.filterLossingCustomer,
    msgContent: taskDetail.msgContent,
    sendFilterModule: taskDetail.sendFilterModule,
    senderIds: senderIds,
    commonGroupId: taskDetail.commonGroup?.id,
  };
  const test2 = await page.evaluate(async (args) => {
    const res = await fetch(args.url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(args.body),
    });
    return { status: res.status, body: await res.text() };
  }, { url: BASE + '/broadcast/task/create', body: fullBody });
  console.log(`完整body: status=${test2.status} body=${test2.body.slice(0, 500)}`);

  // 逐步精简，找到"优先顺序"对应的字段
  console.log('\n=== 6. 逐步调试 ===');

  // 不带 senderIds, 不带 commonGroupId
  const body3 = {
    name: 'test-api-探索-删我',
    bizId: 2,
    targetType: 2,
    triggerType: 2,
    triggerTime: Date.now() + 86400000 * 8,
    taskPlan: 2,
    filterLossingCustomer: false,
    prepareMode: 0,
    createType: 0,
    msgContent: taskDetail.msgContent,
    sendFilterModule: taskDetail.sendFilterModule,
    commonGroupId: 79,
  };
  const r3 = await page.evaluate(async (args) => {
    const res = await fetch(args.url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(args.body),
    });
    return { status: res.status, body: await res.text() };
  }, { url: BASE + '/broadcast/task/create', body: body3 });
  console.log(`无senderIds: status=${r3.status} body=${r3.body.slice(0, 300)}`);

  // 加上 senderIds
  const body4 = { ...body3, senderIds: senders.map(s => s.remoteId) };
  const r4 = await page.evaluate(async (args) => {
    const res = await fetch(args.url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(args.body),
    });
    return { status: res.status, body: await res.text() };
  }, { url: BASE + '/broadcast/task/create', body: body4 });
  console.log(`有senderIds: status=${r4.status} body=${r4.body.slice(0, 300)}`);

  // senderIds 用字符串试试
  const body5 = { ...body3, senderRemoteIds: senders.map(s => s.remoteId) };
  const r5 = await page.evaluate(async (args) => {
    const res = await fetch(args.url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(args.body),
    });
    return { status: res.status, body: await res.text() };
  }, { url: BASE + '/broadcast/task/create', body: body5 });
  console.log(`senderRemoteIds: status=${r5.status} body=${r5.body.slice(0, 300)}`);

  // 用 XHR 拦截来找前端实际发的请求格式
  // 拦截 XMLHttpRequest
  console.log('\n=== 6. 拦截前端 XHR ===');
  await page.evaluate(() => {
    const origOpen = XMLHttpRequest.prototype.open;
    const origSend = XMLHttpRequest.prototype.send;
    window.__xhrLog = [];
    XMLHttpRequest.prototype.open = function(method, url) {
      this.__method = method;
      this.__url = url;
      return origOpen.apply(this, arguments);
    };
    XMLHttpRequest.prototype.send = function(body) {
      if (this.__url && this.__url.includes('broadcast')) {
        window.__xhrLog.push({ method: this.__method, url: this.__url, body: body });
      }
      return origSend.apply(this, arguments);
    };
    // 也拦截 fetch
    const origFetch = window.fetch;
    window.fetch = function(url, opts) {
      if (typeof url === 'string' && url.includes('broadcast')) {
        window.__xhrLog.push({ method: opts?.method || 'GET', url, body: opts?.body });
      }
      return origFetch.apply(this, arguments);
    };
  });
  console.log('XHR/fetch 拦截已注入');

  // 不传 msgContent
  const body6 = {
    name: 'test-api-探索-删我',
    bizId: 2,
    targetType: 2,
    triggerType: 2,
    triggerTime: Date.now() + 86400000 * 8,
    commonGroupId: 79,
  };
  const r6 = await page.evaluate(async (args) => {
    const res = await fetch(args.url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(args.body),
    });
    return { status: res.status, body: await res.text() };
  }, { url: BASE + '/broadcast/task/create', body: body6 });
  console.log(`无msgContent: status=${r6.status} body=${r6.body.slice(0, 300)}`);

  // msgContent 空数组
  const body7 = { ...body6, msgContent: [] };
  const r7 = await page.evaluate(async (args) => {
    const res = await fetch(args.url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(args.body),
    });
    return { status: res.status, body: await res.text() };
  }, { url: BASE + '/broadcast/task/create', body: body7 });
  console.log(`空msgContent: status=${r7.status} body=${r7.body.slice(0, 300)}`);

  // msgContent 加 priority/order 字段
  const msgWithPriority = taskDetail.msgContent.map((m, i) => ({ ...m, priority: i + 1 }));
  const body8 = { ...body6, msgContent: msgWithPriority };
  const r8 = await page.evaluate(async (args) => {
    const res = await fetch(args.url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(args.body),
    });
    return { status: res.status, body: await res.text() };
  }, { url: BASE + '/broadcast/task/create', body: body8 });
  console.log(`加priority: status=${r8.status} body=${r8.body.slice(0, 300)}`);

  // 加 sendFilterModule + senderRemoteIds
  const body9 = {
    ...body6,
    msgContent: taskDetail.msgContent,
    sendFilterModule: taskDetail.sendFilterModule,
    senderRemoteIds: senders.map(s => s.remoteId),
    taskPlan: 2,
    prepareMode: 0,
    filterLossingCustomer: false,
    createType: 0,
    priority: 2,
  };
  const r9 = await page.evaluate(async (args) => {
    const res = await fetch(args.url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(args.body),
    });
    return { status: res.status, body: await res.text() };
  }, { url: BASE + '/broadcast/task/create', body: body9 });
  console.log(`加priority顶层: status=${r9.status} body=${r9.body.slice(0, 300)}`);

  // 保存测试结果
  fs.writeFileSync(
    path.join(LOG_DIR, 'create-test.json'),
    JSON.stringify({ minBody, test1, fullBody, test2 }, null, 2),
    'utf-8'
  );

  await context.close();
})();
