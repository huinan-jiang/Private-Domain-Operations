const { CHANNELS, PRODUCTS } = require('./constants');

function groupKey(task) {
  return `${PRODUCTS[task.product] || task.product}${CHANNELS[task.channel] || task.channel}`;
}

function summarize(validatedTasks) {
  const summary = {
    total: validatedTasks.length,
    ready: 0,
    blocked: 0,
    warnings: 0,
    byType: {},
  };

  for (const task of validatedTasks) {
    const key = groupKey(task);
    if (!summary.byType[key]) summary.byType[key] = { total: 0, ready: 0, blocked: 0 };
    summary.byType[key].total++;
    if (task.blocked) {
      summary.blocked++;
      summary.byType[key].blocked++;
    } else {
      summary.ready++;
      summary.byType[key].ready++;
    }
    if (task.warnings.length > 0) summary.warnings++;
  }

  return summary;
}

function renderDryRun(validatedTasks, meta) {
  const summary = summarize(validatedTasks);
  const lines = [];
  lines.push(`新课部署 dry-run：${meta.startDate} ~ ${meta.endDate}`);
  lines.push(`数据源：${meta.source}`);
  lines.push('');
  lines.push(`任务总数：${summary.total}`);
  lines.push(`可部署：${summary.ready}`);
  lines.push(`阻断：${summary.blocked}`);
  lines.push(`有警告：${summary.warnings}`);
  lines.push('');
  lines.push('按类型汇总：');

  for (const [name, item] of Object.entries(summary.byType)) {
    lines.push(`- ${name}: ${item.ready}/${item.total} 可部署，${item.blocked} 阻断`);
  }

  const blocked = validatedTasks.filter(task => task.blocked);
  if (blocked.length > 0) {
    lines.push('');
    lines.push('阻断项：');
    for (const task of blocked.slice(0, meta.maxItems)) {
      lines.push(`- ${task.label}: ${task.errors.join('；')}`);
    }
    if (blocked.length > meta.maxItems) lines.push(`- 还有 ${blocked.length - meta.maxItems} 项未展示`);
  }

  const warned = validatedTasks.filter(task => task.warnings.length > 0);
  if (warned.length > 0) {
    lines.push('');
    lines.push('警告项：');
    for (const task of warned.slice(0, meta.maxItems)) {
      lines.push(`- ${task.label}: ${task.warnings.join('；')}`);
    }
    if (warned.length > meta.maxItems) lines.push(`- 还有 ${warned.length - meta.maxItems} 项未展示`);
  }

  const ready = validatedTasks.filter(task => !task.blocked);
  if (ready.length > 0) {
    lines.push('');
    lines.push('可部署样例：');
    for (const task of ready.slice(0, Math.min(10, meta.maxItems))) {
      const asset = task.asset ? `，素材: ${task.asset.split('/').slice(-1)[0]}` : '';
      lines.push(`- ${task.label}: ${task.taskName}，${task.sendHour}:00${asset}`);
    }
  }

  return {
    summary,
    text: lines.join('\n'),
  };
}

module.exports = {
  summarize,
  renderDryRun,
};
