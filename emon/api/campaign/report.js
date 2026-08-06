function renderApplySummary(meta, data) {
  const lines = [];
  lines.push(`新课部署执行结果：${meta.startDate} ~ ${meta.endDate}`);
  lines.push('');
  lines.push(`校验通过：${data.ready || 0}`);
  lines.push(`阻断：${data.blocked || 0}`);
  if (data.recordFile) lines.push(`记录文件：${data.recordFile}`);
  if (typeof data.exitCode === 'number') lines.push(`配置脚本退出码：${data.exitCode}`);
  if (data.syncSummary) {
    lines.push(`taskId 同步：成功 ${data.syncSummary.synced}，未找到 ${data.syncSummary.missing}，失败 ${data.syncSummary.failed}`);
  }
  return lines.join('\n');
}

function renderUpdateApplySummary(meta, result) {
  const lines = [];
  lines.push(`新课更新替换结果：${meta.startDate} ~ ${meta.endDate}`);
  lines.push('');
  lines.push(`待更新任务：${result.updateCount || 0}`);
  lines.push(`已停止旧任务：${result.stopped || 0}`);
  lines.push(`停止失败：${result.stopFailed || 0}`);
  lines.push(`重建分组：${result.recreateGroups || 0}`);
  lines.push(`重建失败：${result.createFailed || 0}`);
  if (result.syncSummary) {
    lines.push(`taskId 同步：成功 ${result.syncSummary.synced}，未找到 ${result.syncSummary.missing}，失败 ${result.syncSummary.failed}`);
  }
  if (result.failedItems?.length) {
    lines.push('');
    lines.push('失败项：');
    for (const item of result.failedItems.slice(0, 20)) {
      lines.push(`- ${item}`);
    }
  }
  return lines.join('\n');
}

function renderWindowCheckSummary(meta, data) {
  const lines = [];
  lines.push(`新课部署巡检：${meta.startDate} ~ ${meta.endDate}`);
  lines.push('');
  lines.push(`任务总数：${data.total || 0}`);
  lines.push(`可部署：${data.ready || 0}`);
  lines.push(`阻断：${data.blocked || 0}`);
  lines.push(`需新建：${data.actions?.create_needed || 0}`);
  lines.push(`需同步 taskId：${data.actions?.sync_task_id_needed || 0}`);
  lines.push(`需更新：${data.actions?.update_needed || 0}`);
  lines.push(`无变化：${data.actions?.unchanged || 0}`);
  if (data.recordFile) lines.push(`记录文件：${data.recordFile}`);

  if (data.important?.length) {
    lines.push('');
    lines.push('关注项：');
    for (const item of data.important.slice(0, 30)) {
      lines.push(`- ${item}`);
    }
  }

  if (!data.blocked && !data.actions?.create_needed && !data.actions?.sync_task_id_needed && !data.actions?.update_needed) {
    lines.push('');
    lines.push('结论：未来窗口内暂无需要处理的部署事项。');
  } else if (data.blocked) {
    lines.push('');
    lines.push('结论：存在阻断项，暂不建议自动部署。');
  } else {
    lines.push('');
    lines.push('结论：存在待处理项，可按需执行 apply / sync-task-ids / apply-updates。');
  }

  return lines.join('\n');
}

module.exports = {
  renderApplySummary,
  renderUpdateApplySummary,
  renderWindowCheckSummary,
};
