#!/usr/bin/env node

const path = require('path');
const { spawnSync } = require('child_process');

const { loadSchedule } = require('./campaign/read-schedule');
const { validateTasks } = require('./campaign/validate');
const { renderDryRun } = require('./campaign/render-summary');
const { buildUpdatePlan, renderUpdatePlan } = require('./campaign/update-plan');
const { runDoctor } = require('./campaign/doctor');
const { notifyText } = require('./campaign/notify');
const { renderApplySummary, renderUpdateApplySummary, renderWindowCheckSummary } = require('./campaign/report');
const { parseMmdd } = require('./campaign/constants');
const {
  DEFAULT_RECORD_FILE,
  createBatchId,
  writePlan,
  writeApplyStart,
  writeApplyFinish,
  writeTaskIdSync,
} = require('./campaign/records');
const { stopTask, syncTaskIds } = require('./campaign/emon-client');

function printUsage() {
  console.log(`用法:
  node emon/api/部署新课.js 0701 0731 --dry-run
  node emon/api/部署新课.js 0701 0731 --apply
  node emon/api/部署新课.js 0701 0731 --sync-task-ids
  node emon/api/部署新课.js 0701 0731 --plan-updates
  node emon/api/部署新课.js 0701 0731 --apply-updates --confirm-stop-old
  node emon/api/部署新课.js --doctor
  node emon/api/部署新课.js --check-window 7 --notify
  node emon/api/部署新课.js 0701 --dry-run --小课包 --朋友圈
  node emon/api/部署新课.js 0701 0731 --dry-run --input-json ./sample.json

选项:
  --dry-run             只展开和校验，不创建 Emon 任务
  --apply               校验通过后调用现有 配置推送.js 创建任务
  --sync-task-ids       按任务名查询 Emon，回填 taskId 到本地记录
  --plan-updates        对比本地记录，输出新建/同步/更新计划
  --apply-updates       停止 update_needed 旧任务并重新创建
  --confirm-stop-old    与 --apply-updates 搭配，确认允许停止旧任务
  --check-window n      巡检从明天开始未来 n 天，不执行部署
  --check-from mmdd     巡检起始日期，默认明天
  --auto-sync-task-ids  巡检时自动同步缺失 taskId
  --auto-apply-new      巡检时无阻断且存在 create_needed 时自动新建
  --auto-apply-updates  巡检时自动替换 update_needed，仍需 --confirm-stop-old
  --doctor              检查本机运行环境，不读取石墨、不访问 Emon
  --input-json path     从本地 JSON 读取石墨 values，用于离线验证
  --require-approved    要求审核状态为“已审核”
  --allow-unapproved    apply 时允许没有“已审核”，仅迁移期使用
  --dacu                透传给 配置推送.js，大促模式
  --generate            透传给 配置推送.js，先生成文案
  --write-record        dry-run 也写入本地部署记录
  --record-file path    指定部署记录文件，默认 data/campaign-deploy-records.json
  --notify              执行后发送企微通知
  --webhook-url url     指定企微 webhook，默认读 CAMPAIGN_WEBHOOK_URL
  --小课包 / --会员      只检查指定产品线
  --群发 / --朋友圈 / --私信  只检查指定渠道，可组合
  --json                输出机器可读 JSON
  --max-items n         阻断/警告最多展示条数，默认 30`);
}

function parseArgs(argv) {
  const dateArgs = [];
  const products = new Set();
  const channels = new Set();
  const options = {
    dryRun: false,
    apply: false,
    syncTaskIds: false,
    planUpdates: false,
    applyUpdates: false,
    checkWindow: 0,
    checkFrom: '',
    autoSyncTaskIds: false,
    autoApplyNew: false,
    autoApplyUpdates: false,
    doctor: false,
    confirmStopOld: false,
    inputJson: '',
    requireApproved: false,
    allowUnapproved: false,
    dacu: false,
    generate: false,
    writeRecord: false,
    recordFile: DEFAULT_RECORD_FILE,
    notify: false,
    webhookUrl: '',
    json: false,
    maxItems: 30,
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--dry-run') options.dryRun = true;
    else if (arg === '--apply') options.apply = true;
    else if (arg === '--sync-task-ids') options.syncTaskIds = true;
    else if (arg === '--plan-updates') options.planUpdates = true;
    else if (arg === '--apply-updates') options.applyUpdates = true;
    else if (arg === '--check-window') options.checkWindow = Number(argv[++i] || 7);
    else if (arg === '--check-from') options.checkFrom = argv[++i];
    else if (arg === '--auto-sync-task-ids') options.autoSyncTaskIds = true;
    else if (arg === '--auto-apply-new') options.autoApplyNew = true;
    else if (arg === '--auto-apply-updates') options.autoApplyUpdates = true;
    else if (arg === '--doctor') options.doctor = true;
    else if (arg === '--confirm-stop-old') options.confirmStopOld = true;
    else if (arg === '--input-json') options.inputJson = argv[++i];
    else if (arg === '--require-approved') options.requireApproved = true;
    else if (arg === '--allow-unapproved') options.allowUnapproved = true;
    else if (arg === '--dacu') options.dacu = true;
    else if (arg === '--generate') options.generate = true;
    else if (arg === '--write-record') options.writeRecord = true;
    else if (arg === '--record-file') options.recordFile = argv[++i];
    else if (arg === '--notify') options.notify = true;
    else if (arg === '--webhook-url') options.webhookUrl = argv[++i];
    else if (arg === '--json') options.json = true;
    else if (arg === '--max-items') options.maxItems = Number(argv[++i] || 30);
    else if (arg === '--小课包') products.add('xkb');
    else if (arg === '--会员') products.add('hy');
    else if (arg === '--群发' || arg === '--qunfa') channels.add('qunfa');
    else if (arg === '--朋友圈' || arg === '--pyq') channels.add('pyq');
    else if (arg === '--私信' || arg === '--sixin') channels.add('sixin');
    else dateArgs.push(arg);
  }

  if (products.size === 0) {
    products.add('hy');
    products.add('xkb');
  }
  if (channels.size === 0) {
    channels.add('qunfa');
    channels.add('pyq');
    channels.add('sixin');
  }

  if (options.doctor) {
    return { ...options, startDate: '0000', endDate: '0000', products, channels };
  }

  if (options.checkWindow > 0) {
    const start = parseMmdd(options.checkFrom) || tomorrowMmdd();
    const end = addDaysMmdd(start, options.checkWindow - 1);
    dateArgs[0] = start;
    dateArgs[1] = end;
  }

  const startDate = parseMmdd(dateArgs[0]);
  const endDate = parseMmdd(dateArgs[1] || dateArgs[0]);
  if (!startDate || !endDate) {
    printUsage();
    process.exit(1);
  }

  if (options.autoApplyUpdates && !options.checkWindow) {
    console.error('--auto-apply-updates 只能搭配 --check-window 使用。');
    process.exit(1);
  }
  if (options.autoApplyUpdates && !options.confirmStopOld) {
    console.error('--auto-apply-updates 会停止旧 Emon 任务，必须同时传 --confirm-stop-old。');
    process.exit(1);
  }
  if ((options.autoApplyNew || options.autoSyncTaskIds) && !options.checkWindow) {
    console.error('--auto-apply-new / --auto-sync-task-ids 只能搭配 --check-window 使用。');
    process.exit(1);
  }
  if (!options.dryRun && !options.apply && !options.syncTaskIds && !options.planUpdates && !options.applyUpdates && !options.checkWindow) {
    printUsage();
    process.exit(1);
  }
  if ([options.dryRun, options.apply, options.syncTaskIds, options.planUpdates, options.applyUpdates, Boolean(options.checkWindow)].filter(Boolean).length > 1) {
    console.error('--dry-run、--apply、--sync-task-ids、--plan-updates、--apply-updates、--check-window 只能六选一。');
    process.exit(1);
  }
  if ((options.apply || options.syncTaskIds || options.applyUpdates || options.checkWindow) && options.inputJson) {
    console.error('--apply / --sync-task-ids / --apply-updates / --check-window 不支持 --input-json，必须读取石墨当前数据。');
    process.exit(1);
  }
  if ((options.apply || options.syncTaskIds || options.planUpdates || options.applyUpdates || options.checkWindow) && !options.allowUnapproved) {
    options.requireApproved = true;
  }
  if (options.applyUpdates && !options.confirmStopOld) {
    console.error('--apply-updates 会停止旧 Emon 任务，必须同时传 --confirm-stop-old。可先运行 --plan-updates 查看影响范围。');
    process.exit(1);
  }

  return {
    ...options,
    startDate,
    endDate,
    products,
    channels,
  };
}

function tomorrowMmdd() {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  return `${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
}

function addDaysMmdd(mmdd, days) {
  const year = new Date().getFullYear();
  const d = new Date(year, Number(mmdd.slice(0, 2)) - 1, Number(mmdd.slice(2, 4)));
  d.setDate(d.getDate() + days);
  return `${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
}

function buildApplyArgs(options) {
  const args = [
    path.join(__dirname, '配置推送.js'),
    options.startDate,
  ];
  if (options.endDate !== options.startDate) args.push(options.endDate);

  if (options.products.size === 1) {
    if (options.products.has('xkb')) args.push('--小课包');
    if (options.products.has('hy')) args.push('--会员');
  }

  if (options.channels.size < 3) {
    if (options.channels.has('qunfa')) args.push('--群发');
    if (options.channels.has('pyq')) args.push('--朋友圈');
    if (options.channels.has('sixin')) args.push('--私信');
  }

  if (options.dacu) args.push('--dacu');
  if (options.generate) args.push('--generate');
  return args;
}

function buildSingleApplyArgs(options, item) {
  const args = [
    path.join(__dirname, '配置推送.js'),
    item.task.date,
    item.task.date,
    item.task.product === 'xkb' ? '--小课包' : '--会员',
  ];

  if (item.task.channel === 'qunfa') args.push('--群发');
  if (item.task.channel === 'pyq') args.push('--朋友圈');
  if (item.task.channel === 'sixin') args.push('--私信');
  if (options.dacu) args.push('--dacu');
  args.push('--force-create');
  return args;
}

function runApply(options) {
  const args = buildApplyArgs(options);
  console.log('');
  if (options.allowUnapproved) {
    console.log('注意：当前使用 --allow-unapproved，部署不会强制检查“已审核”。');
  }
  console.log(`开始调用: node ${args.map(a => (/\s/.test(a) ? `"${a}"` : a)).join(' ')}`);
  console.log('');

  const result = spawnSync(process.execPath, args, {
    cwd: path.join(__dirname, '..', '..'),
    stdio: 'inherit',
  });

  if (result.error) {
    throw result.error;
  }
  if (result.signal) {
    console.error(`配置脚本被信号中断: ${result.signal}`);
    return 1;
  }
  return Number.isInteger(result.status) ? result.status : 1;
}

function replacementKey(item) {
  return [item.task.date, item.task.product, item.task.channel].join(':');
}

function uniqueReplacementItems(planItems) {
  const map = new Map();
  for (const item of planItems) {
    if (item.action !== 'update_needed') continue;
    if (!item.taskId) continue;
    const key = replacementKey(item);
    if (!map.has(key)) map.set(key, item);
  }
  return [...map.values()];
}

function runSingleApply(options, item) {
  const args = buildSingleApplyArgs(options, item);
  console.log(`开始重建: node ${args.map(a => (/\s/.test(a) ? `"${a}"` : a)).join(' ')}`);
  const result = spawnSync(process.execPath, args, {
    cwd: path.join(__dirname, '..', '..'),
    stdio: 'inherit',
  });
  if (result.error) throw result.error;
  if (result.signal) {
    console.error(`配置脚本被信号中断: ${result.signal}`);
    return 1;
  }
  return Number.isInteger(result.status) ? result.status : 1;
}

async function applyUpdates(options, validated) {
  const planItems = buildUpdatePlan(validated, { recordFile: options.recordFile });
  const updateItems = planItems.filter(item => item.action === 'update_needed');
  if (updateItems.length === 0) {
    console.log('\n没有 update_needed 任务，无需替换。');
    return { exitCode: 0, updateCount: 0, stopped: 0, stopFailed: 0, recreateGroups: 0, createFailed: 0, failedItems: [] };
  }

  const missingTaskId = updateItems.filter(item => !item.taskId);
  if (missingTaskId.length > 0) {
    console.error('\n存在 update_needed 但缺少 taskId 的任务，请先运行 --sync-task-ids。');
    for (const item of missingTaskId.slice(0, options.maxItems)) {
      console.error(`- ${item.label}`);
    }
    return {
      exitCode: 2,
      updateCount: updateItems.length,
      stopped: 0,
      stopFailed: 0,
      recreateGroups: 0,
      createFailed: 0,
      failedItems: missingTaskId.map(item => `${item.label}: 缺少 taskId`),
    };
  }

  console.log(`\n准备替换 ${updateItems.length} 个旧任务。`);
  let stopped = 0;
  let stopFailed = 0;
  const failedItems = [];
  for (const item of updateItems) {
    const res = await stopTask(item.task, { taskId: item.taskId });
    if (res.ok) {
      stopped++;
      console.log(`✓ 已停止: ${item.label} (${item.taskId})`);
    } else {
      stopFailed++;
      failedItems.push(`${item.label}: 停止失败 HTTP ${res.status}`);
      console.log(`✗ 停止失败: ${item.label} (${item.taskId}) HTTP ${res.status}`);
    }
  }

  if (stopFailed > 0) {
    console.error(`\n有 ${stopFailed} 个旧任务停止失败，已取消重建，避免重复任务。`);
    return { exitCode: 2, updateCount: updateItems.length, stopped, stopFailed, recreateGroups: 0, createFailed: 0, failedItems };
  }

  const createItems = uniqueReplacementItems(updateItems);
  let createFailed = 0;
  for (const item of createItems) {
    const code = runSingleApply(options, item);
    if (code !== 0) {
      createFailed++;
      failedItems.push(`${item.label}: 重建失败，退出码 ${code}`);
    }
  }

  let syncSummary = null;
  try {
    const syncResults = await syncTaskIds(validated);
    syncSummary = writeTaskIdSync(syncResults, { recordFile: options.recordFile });
    console.log(`\n已同步 Emon taskId：成功 ${syncSummary.synced}，未找到 ${syncSummary.missing}，失败 ${syncSummary.failed}`);
  } catch (err) {
    console.log(`\n同步 Emon taskId 失败：${err.message}`);
    failedItems.push(`taskId 同步失败: ${err.message}`);
  }

  console.log(`\n替换完成：停止 ${stopped}，重建分组 ${createItems.length}，重建失败 ${createFailed}`);
  return {
    exitCode: createFailed > 0 ? 1 : 0,
    updateCount: updateItems.length,
    stopped,
    stopFailed,
    recreateGroups: createItems.length,
    createFailed,
    syncSummary,
    failedItems,
  };
}

async function maybeNotify(options, content) {
  if (!options.notify) return;
  try {
    const res = await notifyText(content, { webhookUrl: options.webhookUrl });
    console.log(`\n企微通知已发送：HTTP ${res.status}`);
  } catch (err) {
    console.log(`\n企微通知发送失败：${err.message}`);
  }
}

function buildWindowCheckReport(options, validated, dryRunReport) {
  const planItems = buildUpdatePlan(validated, { recordFile: options.recordFile });
  const actions = {};
  for (const item of planItems) {
    actions[item.action] = (actions[item.action] || 0) + 1;
  }

  const important = [];
  for (const task of validated.filter(item => item.blocked).slice(0, options.maxItems)) {
    important.push(`${task.label}: blocked；${task.errors.join('；')}`);
  }
  for (const item of planItems.filter(item => item.action !== 'unchanged' && item.action !== 'blocked').slice(0, options.maxItems)) {
    important.push(`${item.label}: ${item.action}；${item.changes.join('；') || '无详情'}`);
  }

  return renderWindowCheckSummary(options, {
    total: dryRunReport.summary.total,
    ready: dryRunReport.summary.ready,
    blocked: dryRunReport.summary.blocked,
    actions,
    important,
    recordFile: options.recordFile,
  });
}

function planActionCounts(validated, options) {
  const planItems = buildUpdatePlan(validated, { recordFile: options.recordFile });
  return {
    planItems,
    actions: planItems.reduce((acc, item) => {
      acc[item.action] = (acc[item.action] || 0) + 1;
      return acc;
    }, {}),
  };
}

async function runWindowAutomation(options, validated, dryRunReport) {
  const { planItems, actions } = planActionCounts(validated, options);
  const resultLines = [];
  const hasBlocked = dryRunReport.summary.blocked > 0;

  if (hasBlocked) {
    resultLines.push('自动处理：存在阻断项，已跳过所有自动动作。');
    return { exitCode: 2, text: resultLines.join('\n') };
  }

  let exitCode = 0;

  if (options.autoSyncTaskIds && (actions.sync_task_id_needed || 0) > 0) {
    try {
      const syncResults = await syncTaskIds(validated);
      const syncSummary = writeTaskIdSync(syncResults, { recordFile: options.recordFile });
      resultLines.push(`自动同步 taskId：成功 ${syncSummary.synced}，未找到 ${syncSummary.missing}，失败 ${syncSummary.failed}`);
      if (syncSummary.failed > 0) exitCode = 1;
    } catch (err) {
      resultLines.push(`自动同步 taskId 失败：${err.message}`);
      exitCode = 1;
    }
  }

  if (options.autoApplyNew && (actions.create_needed || 0) > 0) {
    const createOnlyChannels = new Set(planItems
      .filter(item => item.action === 'create_needed')
      .map(item => item.task.channel));
    const createOnlyProducts = new Set(planItems
      .filter(item => item.action === 'create_needed')
      .map(item => item.task.product));

    const scopedOptions = {
      ...options,
      channels: createOnlyChannels.size > 0 ? createOnlyChannels : options.channels,
      products: createOnlyProducts.size > 0 ? createOnlyProducts : options.products,
    };
    const code = runApply(scopedOptions);
    resultLines.push(`自动新建任务：配置脚本退出码 ${code}`);
    if (code !== 0) exitCode = code;
    else {
      try {
        const syncResults = await syncTaskIds(validated);
        const syncSummary = writeTaskIdSync(syncResults, { recordFile: options.recordFile });
        resultLines.push(`新建后同步 taskId：成功 ${syncSummary.synced}，未找到 ${syncSummary.missing}，失败 ${syncSummary.failed}`);
      } catch (err) {
        resultLines.push(`新建后同步 taskId 失败：${err.message}`);
      }
    }
  }

  if (options.autoApplyUpdates && (actions.update_needed || 0) > 0) {
    const updateResult = await applyUpdates(options, validated);
    resultLines.push(renderUpdateApplySummary(options, updateResult));
    if (updateResult.exitCode !== 0) exitCode = updateResult.exitCode;
  } else if ((actions.update_needed || 0) > 0) {
    resultLines.push('自动更新替换：发现 update_needed，但未开启 --auto-apply-updates，仅通知。');
  }

  if (resultLines.length === 0) {
    resultLines.push('自动处理：无需要执行的动作。');
  }

  return { exitCode, text: resultLines.join('\n') };
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.doctor) {
    const result = runDoctor();
    console.log(result.text);
    if (!result.ok) process.exitCode = 2;
    return;
  }

  const schedule = loadSchedule(options);
  const validated = validateTasks(schedule.tasks, options);
  const report = renderDryRun(validated, {
    startDate: options.startDate,
    endDate: options.endDate,
    source: schedule.source,
    maxItems: options.maxItems,
  });

  if (options.planUpdates) {
    const planItems = buildUpdatePlan(validated, { recordFile: options.recordFile });
    const updateReport = renderUpdatePlan(planItems, {
      startDate: options.startDate,
      endDate: options.endDate,
      recordFile: options.recordFile,
      maxItems: options.maxItems,
    });
    if (options.json) {
      console.log(JSON.stringify({ plan: planItems, summary: updateReport.summary }, null, 2));
    } else {
      console.log(updateReport.text);
    }
    await maybeNotify(options, updateReport.text);
    if ((updateReport.summary.blocked || 0) > 0) process.exitCode = 2;
    return;
  }

  if (options.checkWindow) {
    const checkReport = buildWindowCheckReport(options, validated, report);
    if (options.json) {
      const planItems = buildUpdatePlan(validated, { recordFile: options.recordFile });
      console.log(JSON.stringify({
        summary: report.summary,
        planSummary: planItems.reduce((acc, item) => {
          acc[item.action] = (acc[item.action] || 0) + 1;
          return acc;
        }, {}),
        tasks: validated,
        plan: planItems,
      }, null, 2));
    } else {
      console.log(checkReport);
    }
    let automationText = '';
    if (options.autoSyncTaskIds || options.autoApplyNew || options.autoApplyUpdates) {
      const automation = await runWindowAutomation(options, validated, report);
      automationText = automation.text;
      console.log(`\n${automationText}`);
      if (automation.exitCode !== 0) process.exitCode = automation.exitCode;
    }
    await maybeNotify(options, automationText ? `${checkReport}\n\n${automationText}` : checkReport);
    if (report.summary.blocked > 0) process.exitCode = 2;
    return;
  }

  if (options.json) {
    console.log(JSON.stringify({
      source: schedule.source,
      rows: schedule.rows,
      tasks: validated,
      summary: report.summary,
    }, null, 2));
  } else {
    console.log(report.text);
  }

  if (options.dryRun && options.writeRecord) {
    const written = writePlan(validated, {
      startDate: options.startDate,
      endDate: options.endDate,
      recordFile: options.recordFile,
    });
    console.log(`\n已写入部署计划记录：${written.recordFile}`);
  }

  if (report.summary.blocked > 0) {
    if (options.apply || options.syncTaskIds || options.applyUpdates) {
      console.error('\n存在阻断项，已取消后续操作。请先修复上述问题后重试。');
    }
    process.exitCode = 2;
    return;
  }

  if (options.apply) {
    const batchId = createBatchId(options.startDate, options.endDate);
    const started = writeApplyStart(validated, {
      startDate: options.startDate,
      endDate: options.endDate,
      recordFile: options.recordFile,
      batchId,
    });
    console.log(`\n已写入部署开始记录：${started.recordFile}`);

    const exitCode = runApply(options);

    writeApplyFinish(validated, {
      recordFile: options.recordFile,
      batchId,
      exitCode,
    });
    console.log(`\n已写入部署结束记录：${options.recordFile}`);

    let syncSummary = null;
    if (exitCode !== 0) {
      process.exitCode = exitCode;
    } else {
      try {
        const syncResults = await syncTaskIds(validated);
        syncSummary = writeTaskIdSync(syncResults, { recordFile: options.recordFile });
        console.log(`\n已同步 Emon taskId：成功 ${syncSummary.synced}，未找到 ${syncSummary.missing}，失败 ${syncSummary.failed}`);
      } catch (err) {
        console.log(`\n同步 Emon taskId 失败：${err.message}`);
      }
    }
    const applySummary = renderApplySummary(options, {
      ready: report.summary.ready,
      blocked: report.summary.blocked,
      recordFile: options.recordFile,
      exitCode,
      syncSummary,
    });
    await maybeNotify(options, applySummary);
  }

  if (options.syncTaskIds) {
    const syncResults = await syncTaskIds(validated);
    const syncSummary = writeTaskIdSync(syncResults, { recordFile: options.recordFile });
    console.log(`\n已同步 Emon taskId：成功 ${syncSummary.synced}，未找到 ${syncSummary.missing}，失败 ${syncSummary.failed}`);
    console.log(`记录文件：${syncSummary.recordFile}`);
    await maybeNotify(options, `新课 taskId 同步结果：${options.startDate} ~ ${options.endDate}\n成功 ${syncSummary.synced}，未找到 ${syncSummary.missing}，失败 ${syncSummary.failed}\n记录文件：${syncSummary.recordFile}`);
  }

  if (options.applyUpdates) {
    const result = await applyUpdates(options, validated);
    const updateSummary = renderUpdateApplySummary(options, result);
    await maybeNotify(options, updateSummary);
    const exitCode = result.exitCode;
    if (exitCode !== 0) process.exitCode = exitCode;
  }

}

main().catch(err => {
  console.error(`部署 dry-run 失败: ${err.message}`);
  process.exit(1);
});
