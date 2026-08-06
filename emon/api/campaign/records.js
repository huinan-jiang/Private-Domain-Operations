const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const { PROJECT_ROOT, PRODUCTS, CHANNELS } = require('./constants');

const DEFAULT_RECORD_FILE = path.join(PROJECT_ROOT, 'data', 'campaign-deploy-records.json');

function nowIso() {
  return new Date().toISOString();
}

function createBatchId(startDate, endDate) {
  const stamp = new Date().toISOString().replace(/[-:T.Z]/g, '').slice(0, 14);
  return `${startDate}-${endDate}-${stamp}`;
}

function hashCopy(copy) {
  return crypto.createHash('sha1').update(String(copy || '')).digest('hex').slice(0, 12);
}

function loadRecords(recordFile = DEFAULT_RECORD_FILE) {
  if (!fs.existsSync(recordFile)) {
    return { version: 1, updatedAt: '', tasks: {} };
  }
  const data = JSON.parse(fs.readFileSync(recordFile, 'utf-8'));
  return {
    version: data.version || 1,
    updatedAt: data.updatedAt || '',
    tasks: data.tasks || {},
  };
}

function saveRecords(records, recordFile = DEFAULT_RECORD_FILE) {
  fs.mkdirSync(path.dirname(recordFile), { recursive: true });
  records.updatedAt = nowIso();
  fs.writeFileSync(recordFile, `${JSON.stringify(records, null, 2)}\n`, 'utf-8');
}

function taskRecord(task, extra = {}) {
  return {
    key: task.key,
    date: task.date,
    weekday: task.weekday,
    product: task.product,
    productName: PRODUCTS[task.product] || task.product,
    channel: task.channel,
    channelName: CHANNELS[task.channel] || task.channel,
    subgroup: task.subgroup || '',
    theme: task.theme || '',
    sourceColumn: task.sourceColumn,
    taskName: task.taskName,
    sendHour: task.sendHour,
    auditStatus: task.auditStatus || '',
    deployStatusFromSheet: task.deployStatus || '',
    materialMode: task.materialMode,
    asset: task.asset || '',
    copyHash: hashCopy(task.copy),
    warnings: task.warnings || [],
    errors: task.errors || [],
    blocked: Boolean(task.blocked),
    ...extra,
  };
}

function upsertTask(records, task, extra = {}) {
  const prev = records.tasks[task.key] || {};
  records.tasks[task.key] = {
    ...prev,
    ...taskRecord(task, extra),
    firstSeenAt: prev.firstSeenAt || nowIso(),
    lastSeenAt: nowIso(),
  };
}

function writePlan(validatedTasks, options = {}) {
  const recordFile = options.recordFile || DEFAULT_RECORD_FILE;
  const records = loadRecords(recordFile);
  const batchId = options.batchId || createBatchId(options.startDate, options.endDate);
  for (const task of validatedTasks) {
    upsertTask(records, task, {
      batchId,
      status: task.blocked ? 'plan_blocked' : 'plan_ready',
      lastPlanAt: nowIso(),
    });
  }
  saveRecords(records, recordFile);
  return { recordFile, batchId, count: validatedTasks.length };
}

function writeApplyStart(validatedTasks, options = {}) {
  const recordFile = options.recordFile || DEFAULT_RECORD_FILE;
  const records = loadRecords(recordFile);
  const batchId = options.batchId || createBatchId(options.startDate, options.endDate);
  for (const task of validatedTasks) {
    if (task.blocked) continue;
    upsertTask(records, task, {
      batchId,
      status: 'apply_started',
      lastApplyStartAt: nowIso(),
    });
  }
  saveRecords(records, recordFile);
  return { recordFile, batchId, count: validatedTasks.filter(task => !task.blocked).length };
}

function writeApplyFinish(validatedTasks, options = {}) {
  const recordFile = options.recordFile || DEFAULT_RECORD_FILE;
  const records = loadRecords(recordFile);
  for (const task of validatedTasks) {
    if (task.blocked) continue;
    upsertTask(records, task, {
      batchId: options.batchId,
      status: options.exitCode === 0 ? 'apply_script_succeeded' : 'apply_script_failed',
      applyExitCode: options.exitCode,
      lastApplyFinishAt: nowIso(),
    });
  }
  saveRecords(records, recordFile);
  return { recordFile, count: validatedTasks.filter(task => !task.blocked).length };
}

function writeTaskIdSync(syncResults, options = {}) {
  const recordFile = options.recordFile || DEFAULT_RECORD_FILE;
  const records = loadRecords(recordFile);
  const syncedAt = nowIso();
  for (const result of syncResults) {
    const prev = records.tasks[result.key] || {};
    const found = result.found || null;
    records.tasks[result.key] = {
      ...prev,
      key: result.key,
      taskName: result.task.taskName,
      date: result.task.date,
      product: result.task.product,
      productName: PRODUCTS[result.task.product] || result.task.product,
      channel: result.task.channel,
      channelName: CHANNELS[result.task.channel] || result.task.channel,
      subgroup: result.task.subgroup || '',
      theme: result.task.theme || '',
      taskId: found?.taskId || prev.taskId || '',
      emonStatus: found?.emonStatus ?? prev.emonStatus ?? '',
      status: result.error ? 'task_id_sync_failed' : (found ? 'task_id_synced' : 'task_not_found'),
      taskIdSyncedAt: syncedAt,
      taskIdSyncError: result.error || '',
      firstSeenAt: prev.firstSeenAt || syncedAt,
      lastSeenAt: syncedAt,
    };
  }
  saveRecords(records, recordFile);
  return {
    recordFile,
    synced: syncResults.filter(item => item.found?.taskId).length,
    missing: syncResults.filter(item => !item.found && !item.error).length,
    failed: syncResults.filter(item => item.error).length,
  };
}

module.exports = {
  DEFAULT_RECORD_FILE,
  createBatchId,
  writePlan,
  writeApplyStart,
  writeApplyFinish,
  writeTaskIdSync,
  loadRecords,
};
