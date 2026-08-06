const { loadRecords } = require('./records');
const { PRODUCTS, CHANNELS } = require('./constants');

function labelTask(task) {
  const product = PRODUCTS[task.product] || task.product;
  const channel = CHANNELS[task.channel] || task.channel;
  const subgroup = task.subgroup ? ` ${task.subgroup}` : '';
  const theme = task.product === 'xkb' && task.theme ? ` ${task.theme}` : '';
  return `${task.date} ${product}${channel}${subgroup}${theme}`;
}

function copyHashOf(task) {
  const crypto = require('crypto');
  return crypto.createHash('sha1').update(String(task.copy || '')).digest('hex').slice(0, 12);
}

function diffTask(task, previous) {
  const changes = [];
  const currentCopyHash = copyHashOf(task);

  if (!previous) {
    return {
      action: 'create_needed',
      changes: ['本地记录不存在'],
      previous: null,
      currentCopyHash,
    };
  }

  if (!previous.taskId) {
    const action = previous.status === 'task_not_found' ? 'create_needed' : 'sync_task_id_needed';
    return {
      action,
      changes: [previous.status === 'task_not_found' ? 'Emon 未找到同名任务' : '缺少 Emon taskId'],
      previous,
      currentCopyHash,
    };
  }

  if (previous.taskName && previous.taskName !== task.taskName) {
    changes.push(`任务名变化: ${previous.taskName} -> ${task.taskName}`);
  }

  if (previous.copyHash && previous.copyHash !== currentCopyHash) {
    changes.push('文案变化');
  }

  const currentAsset = task.asset || '';
  if (currentAsset && previous.asset && previous.asset !== currentAsset) {
    changes.push(`素材路径变化: ${previous.asset.split('/').pop()} -> ${currentAsset.split('/').pop()}`);
  } else if (currentAsset && !previous.asset) {
    changes.push(`新增可识别素材: ${currentAsset.split('/').pop()}`);
  }

  if (previous.sendHour && previous.sendHour !== task.sendHour) {
    changes.push(`发送时间变化: ${previous.sendHour}:00 -> ${task.sendHour}:00`);
  }

  return {
    action: changes.length > 0 ? 'update_needed' : 'unchanged',
    changes,
    previous,
    currentCopyHash,
  };
}

function buildUpdatePlan(validatedTasks, options = {}) {
  const records = loadRecords(options.recordFile);
  return validatedTasks.map(task => {
    if (task.blocked) {
      return {
        key: task.key,
        task,
        label: task.label || labelTask(task),
        action: 'blocked',
        changes: task.errors || [],
      };
    }

    const previous = records.tasks[task.key] || null;
    const diff = diffTask(task, previous);
    return {
      key: task.key,
      task,
      label: task.label || labelTask(task),
      taskId: previous?.taskId || '',
      emonStatus: previous?.emonStatus ?? '',
      action: diff.action,
      changes: diff.changes,
      previous: previous ? {
        taskName: previous.taskName,
        taskId: previous.taskId || '',
        copyHash: previous.copyHash || '',
        asset: previous.asset || '',
        status: previous.status || '',
      } : null,
    };
  });
}

function summarizeUpdatePlan(planItems) {
  const summary = {};
  for (const item of planItems) {
    summary[item.action] = (summary[item.action] || 0) + 1;
  }
  return summary;
}

function renderUpdatePlan(planItems, meta = {}) {
  const summary = summarizeUpdatePlan(planItems);
  const maxItems = meta.maxItems || 30;
  const lines = [];
  lines.push(`新课更新计划：${meta.startDate} ~ ${meta.endDate}`);
  lines.push(`记录文件：${meta.recordFile}`);
  lines.push('');
  lines.push('动作汇总：');
  for (const action of ['blocked', 'create_needed', 'sync_task_id_needed', 'update_needed', 'unchanged']) {
    lines.push(`- ${action}: ${summary[action] || 0}`);
  }

  const important = planItems.filter(item => item.action !== 'unchanged');
  if (important.length > 0) {
    lines.push('');
    lines.push('待处理项：');
    for (const item of important.slice(0, maxItems)) {
      const id = item.taskId ? ` (${item.taskId})` : '';
      lines.push(`- ${item.label}: ${item.action}${id}；${item.changes.join('；') || '无详情'}`);
    }
    if (important.length > maxItems) lines.push(`- 还有 ${important.length - maxItems} 项未展示`);
  }

  return {
    summary,
    text: lines.join('\n'),
  };
}

module.exports = {
  buildUpdatePlan,
  renderUpdatePlan,
  summarizeUpdatePlan,
};
