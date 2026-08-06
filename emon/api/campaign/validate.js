const fs = require('fs');
const path = require('path');

const { EMON_ROOT, PRODUCTS, CHANNELS } = require('./constants');

const IMAGE_EXTS = ['.jpg', '.jpeg', '.png'];

function fileExistsWithExt(basePath) {
  for (const ext of IMAGE_EXTS) {
    const p = `${basePath}${ext}`;
    if (fs.existsSync(p)) return p;
  }
  return null;
}

function findHyQunfaImage(mmdd) {
  const dir = path.join(EMON_ROOT, '素材', '群发');
  if (!fs.existsSync(dir)) return null;
  const shortDate = mmdd.replace(/^0/, '');
  const files = fs.readdirSync(dir);
  for (const f of files) {
    const ext = path.extname(f).toLowerCase();
    if (!IMAGE_EXTS.includes(ext)) continue;
    const name = path.basename(f, ext);
    if (
      name === mmdd ||
      name === shortDate ||
      name.endsWith(mmdd) ||
      name.endsWith(shortDate) ||
      name.includes(`小程序${mmdd}`) ||
      name.includes(`小程序${shortDate}`) ||
      name.includes(`小程序-${mmdd}`) ||
      name.includes(`小程序-${shortDate}`)
    ) {
      return path.join(dir, f);
    }
  }
  return null;
}

function findHyPyqImage(mmdd) {
  const dir = path.join(EMON_ROOT, '素材', '朋友圈');
  const shortDate = mmdd.replace(/^0/, '');
  for (const name of [`${shortDate}朋友圈`, `${mmdd}朋友圈`, `${shortDate}x朋友圈`, shortDate, mmdd]) {
    const found = fileExistsWithExt(path.join(dir, name));
    if (found) return found;
  }
  return null;
}

function findXkbDatedImage(theme, mmdd) {
  if (!theme) return null;
  const dir = path.join(EMON_ROOT, '素材', '小课包');
  const shortDate = mmdd.replace(/^0/, '');
  for (const datePart of [mmdd, shortDate]) {
    const found = fileExistsWithExt(path.join(dir, `${theme}-${datePart}`));
    if (found) return found;
  }

  return null;
}

function findXkbPyqImage(theme) {
  if (!theme) return null;
  const dir = path.join(EMON_ROOT, '素材', '小课包朋友圈');
  return fileExistsWithExt(path.join(dir, `${theme}·百科朋友圈`));
}

function findExpectedAsset(task) {
  if (task.product === 'hy' && task.channel === 'pyq') return findHyPyqImage(task.date);
  if (task.product === 'hy' && (task.channel === 'qunfa' || task.channel === 'sixin')) return findHyQunfaImage(task.date);
  if (task.product === 'xkb' && task.channel === 'pyq') return findXkbPyqImage(task.theme);
  if (task.product === 'xkb' && (task.channel === 'qunfa' || task.channel === 'sixin')) return findXkbDatedImage(task.theme, task.date);
  return null;
}

function labelTask(task) {
  const product = PRODUCTS[task.product] || task.product;
  const channel = CHANNELS[task.channel] || task.channel;
  const subgroup = task.subgroup ? ` ${task.subgroup}` : '';
  const theme = task.product === 'xkb' && task.theme ? ` ${task.theme}` : '';
  return `${task.date} ${product}${channel}${subgroup}${theme}`;
}

function validateTask(task, options = {}) {
  const errors = [];
  const warnings = [];

  if (!task.copy) {
    errors.push(`缺少${task.sourceColumn}列文案`);
  }

  if (task.product === 'xkb' && !task.theme) {
    errors.push('无法识别小课包主题');
  }

  if (options.requireApproved) {
    if (task.auditStatus !== '已审核') errors.push(`审核状态不是已审核（当前: ${task.auditStatus || '空'}）`);
  } else if (!task.auditStatus) {
    warnings.push('未设置审核状态，当前 dry-run 不拦截；正式部署建议开启 --require-approved');
  }

  const asset = findExpectedAsset(task);
  if (!asset) {
    if (task.materialMode === 'direct-image') {
      errors.push('缺少朋友圈本地图片');
    } else {
      warnings.push('未找到本地新素材图，将依赖 Emon 素材库已有卡片');
    }
  }

  return {
    ...task,
    asset,
    label: labelTask(task),
    errors,
    warnings,
    blocked: errors.length > 0,
  };
}

function validateTasks(tasks, options = {}) {
  return tasks.map(task => validateTask(task, options));
}

module.exports = {
  validateTasks,
  validateTask,
  findExpectedAsset,
};
