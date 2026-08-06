const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const {
  EMON_ROOT,
  PROJECT_ROOT,
  SHIMO_SHEET_GUID,
  SHIMO_SHEET_NAME,
} = require('./constants');
const { COOKIE_FILE } = require('./emon-client');

function checkPath(label, targetPath, options = {}) {
  const exists = fs.existsSync(targetPath);
  let ok = exists;
  let detail = exists ? targetPath : `不存在: ${targetPath}`;
  if (exists && options.file) ok = fs.statSync(targetPath).isFile();
  if (exists && options.dir) ok = fs.statSync(targetPath).isDirectory();
  if (exists && options.nonEmptyFile) {
    ok = fs.statSync(targetPath).isFile() && fs.readFileSync(targetPath, 'utf-8').trim().length > 0;
    if (!ok) detail = `文件为空: ${targetPath}`;
  }
  return { label, ok, detail };
}

function findShimoManagerDir() {
  const candidates = [
    process.env.SHIMO_MANAGER_DIR,
    '/Users/kanyun/Downloads/开发相关/shimo-manager',
    '/Users/kanyun/Downloads/shimo-manager',
    '/Users/zhaoyingze/Downloads/开发相关/shimo-manager',
    '/Users/zhaoyingze/Downloads/shimo-manager',
  ].filter(Boolean);
  return candidates.find(dir => fs.existsSync(path.join(dir, 'scripts', 'read-sheet-values.sh')));
}

function findShimoTokenFile() {
  const candidates = [
    process.env.SHIMO_TOKEN_PATH,
    path.join(process.env.HOME || '', '.openclaw', 'workspace', '.config', 'tokens', 'shimo.token'),
  ].filter(Boolean);
  return candidates.find(file => fs.existsSync(file));
}

function checkImageConfig(label, configPath) {
  const result = checkPath(label, configPath, { file: true });
  if (!result.ok) return result;

  const source = fs.readFileSync(configPath, 'utf-8');
  const hasPlaceholder = /YOUR_(?:MODAI_)?API_KEY|YOUR_COOKIE_HERE/.test(source);
  const hasApiKey = /apiKey\s*:\s*['"][^'"]+['"]/.test(source)
    || /apiKey\s*:\s*process\.env\./.test(source);
  if (hasPlaceholder || !hasApiKey) {
    return { label, ok: false, detail: `图片生成凭证未配置: ${configPath}` };
  }
  return result;
}

function checkReferenceFiles() {
  const checks = [];
  if (process.env.MEMBER_CHARACTER_IMAGES) {
    for (const file of process.env.MEMBER_CHARACTER_IMAGES.split(path.delimiter).filter(Boolean)) {
      checks.push(checkPath('会员角色参考图', file, { file: true }));
    }
  } else {
    checks.push({
      label: '会员角色参考图',
      ok: true,
      detail: '使用项目内默认参考图；迁移时可设置 MEMBER_CHARACTER_IMAGES',
    });
  }
  if (process.env.MEMBER_PYQ_REFERENCE_IMAGE) {
    checks.push(checkPath('会员朋友圈参考图', process.env.MEMBER_PYQ_REFERENCE_IMAGE, { file: true }));
  } else {
    checks.push({
      label: '会员朋友圈参考图',
      ok: false,
      detail: '未设置 MEMBER_PYQ_REFERENCE_IMAGE；新机器必须提供该图片路径',
    });
  }
  return checks;
}

function commandVersion(command, args = ['--version']) {
  try {
    return execFileSync(command, args, { encoding: 'utf-8', timeout: 10000, stdio: ['pipe', 'pipe', 'pipe'] }).trim().split('\n')[0];
  } catch {
    return '';
  }
}

function runDoctor() {
  const shimoDir = findShimoManagerDir();
  const shimoTokenFile = findShimoTokenFile();
  const checks = [];

  checks.push({
    label: 'Node.js',
    ok: Boolean(commandVersion(process.execPath, ['--version'])),
    detail: `${process.execPath} ${commandVersion(process.execPath, ['--version'])}`,
  });
  const baseChecks = [
    checks[0],
    checkPath('项目目录', PROJECT_ROOT, { dir: true }),
    checkPath('Emon 目录', EMON_ROOT, { dir: true }),
    checkPath('排期数据目录', path.join(PROJECT_ROOT, 'data'), { dir: true }),
    checkPath('文案生成目录', path.join(PROJECT_ROOT, 'scripts', 'generate'), { dir: true }),
  ];
  const shimoChecks = [{
    label: 'shimo-manager',
    ok: Boolean(shimoDir),
    detail: shimoDir || '未找到，请设置 SHIMO_MANAGER_DIR',
  }];
  if (shimoDir) {
    shimoChecks.push(checkPath('石墨读取脚本', path.join(shimoDir, 'scripts', 'read-sheet-values.sh'), { file: true }));
    shimoChecks.push({
      label: '石墨令牌文件',
      ok: Boolean(shimoTokenFile),
      detail: shimoTokenFile || '未生成。请先运行 get-token.sh --save-user-id <SHIMO_USER_ID>',
    });
  }
  const imageChecks = [
    checkPath('小课包图片生成目录', path.join(PROJECT_ROOT, '图片生成', '小课包群发图'), { dir: true }),
    checkImageConfig('小课包图片生成配置', path.join(PROJECT_ROOT, '图片生成', '小课包群发图', 'config.js')),
    checkPath('会员图片生成目录', path.join(PROJECT_ROOT, '图片生成', '会员素材'), { dir: true }),
    checkImageConfig('会员图片生成配置', path.join(PROJECT_ROOT, '图片生成', '会员素材', 'config.js')),
    checkPath('活动海报生成目录', path.join(PROJECT_ROOT, '图片生成', '活动海报图'), { dir: true }),
    checkImageConfig('活动海报生成配置', path.join(PROJECT_ROOT, '图片生成', '活动海报图', 'config.js')),
    ...checkReferenceFiles(),
  ];
  const emonChecks = [
    checkPath('会员群发素材目录', path.join(EMON_ROOT, '素材', '群发'), { dir: true }),
    checkPath('会员朋友圈素材目录', path.join(EMON_ROOT, '素材', '朋友圈'), { dir: true }),
    checkPath('小课包群发素材目录', path.join(EMON_ROOT, '素材', '小课包'), { dir: true }),
    checkPath('小课包朋友圈素材目录', path.join(EMON_ROOT, '素材', '小课包朋友圈'), { dir: true }),
    checkPath('Emon Cookie（重新扫码后生成）', COOKIE_FILE, { nonEmptyFile: true }),
  ];

  checks.push(...baseChecks, ...shimoChecks, ...imageChecks, ...emonChecks);

  const okCount = checks.filter(item => item.ok).length;
  const failed = checks.filter(item => !item.ok);

  const lines = [];
  const stages = [
    ['基础安装', baseChecks],
    ['石墨文档', shimoChecks],
    ['图片生成', imageChecks],
    ['Emon 投放', emonChecks],
  ];
  lines.push('私域推送安装与投放检查');
  for (const [stage, stageChecks] of stages) {
    const stageOk = stageChecks.every(item => item.ok);
    lines.push('');
    lines.push(`${stageOk ? '✓' : '✗'} ${stage}`);
    for (const item of stageChecks) {
      lines.push(`  ${item.ok ? '✓' : '✗'} ${item.label}: ${item.detail}`);
    }
  }
  lines.push('');
  lines.push(`结果：${okCount}/${checks.length} 项通过`);
  lines.push(`石墨表：${SHIMO_SHEET_NAME} (${SHIMO_SHEET_GUID})`);
  if (failed.length) {
    lines.push('');
    lines.push('需要处理：');
    for (const item of failed) lines.push(`- ${item.label}: ${item.detail}`);
  }

  return {
    ok: failed.length === 0,
    checks,
    text: lines.join('\n'),
  };
}

module.exports = {
  runDoctor,
};
