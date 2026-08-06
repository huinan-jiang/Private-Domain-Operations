#!/usr/bin/env node
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { parseArgs } from 'node:util';
import { themes, characterImages, findTheme } from './themes.js';
import { imageToImage, uploadFiles } from './lib/modai-api.js';
import { downloadImage, ensureDir } from './lib/utils.js';
import { overlaySubtitle } from './lib/overlay.js';
import config from './config.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const usage = `
用法: node batch.js [选项]

选项:
  --theme, -t     主题名称或ID，可多次指定（如 -t 蘑菇 -t 火星）
  --all, -a       生成全部13个主题
  --list, -l      列出所有主题
  --count, -n     每个主题生成数量（默认 5）
  --width, -w     图片宽度（默认 ${config.defaultWidth}）
  --height, -h    图片高度（默认 ${config.defaultHeight}）
  --model, -m     模型名称（默认 ${config.defaultModel}）
  --no-download   不下载图片，仅输出URL
  --help          显示帮助

示例:
  node batch.js --list
  node batch.js -t 蘑菇 -n 5
  node batch.js -t 火星 -t 月球
  node batch.js --all
`;

const { values } = parseArgs({
  options: {
    theme:    { type: 'string',  short: 't', multiple: true },
    all:      { type: 'boolean', short: 'a' },
    list:     { type: 'boolean', short: 'l' },
    count:    { type: 'string',  short: 'n' },
    width:    { type: 'string',  short: 'w' },
    height:   { type: 'string',  short: 'h' },
    model:    { type: 'string',  short: 'm' },
    download: { type: 'boolean', default: true },
    help:     { type: 'boolean' },
  },
  strict: false,
});

if (values.help) {
  console.log(usage);
  process.exit(0);
}

if (values.list) {
  console.log('\n=== 小课包主题列表 ===\n');
  themes.forEach((t, i) => {
    console.log(`  ${String(i + 1).padStart(2)}. [${t.id}] ${t.title} — ${t.subtitle}`);
  });
  console.log(`\n共 ${themes.length} 个主题\n`);
  process.exit(0);
}

// 确定要生成的主题
let selectedThemes = [];
if (values.all) {
  selectedThemes = themes;
} else if (values.theme && values.theme.length > 0) {
  for (const keyword of values.theme) {
    const t = findTheme(keyword);
    if (!t) {
      console.error(`错误: 找不到主题 "${keyword}"，使用 --list 查看所有主题`);
      process.exit(1);
    }
    selectedThemes.push(t);
  }
} else {
  console.log(usage);
  process.exit(0);
}

const count = parseInt(values.count) || 5;
const width = parseInt(values.width) || config.defaultWidth;
const height = parseInt(values.height) || config.defaultHeight;
const model = values.model || config.defaultModel;

// 构建 prompt
function buildPrompt(theme) {
  if (theme.overlaySubtitle) {
    // 小标题由代码后期叠加，不让 AI 生成
    return `【最高优先级】每张图必须包含以下两个固定文字元素，一字不改：大标题"${theme.title}"、按钮"点我0.1元开通"。不要生成小标题文字。

生成3张图片。大标题要有装饰性背景底板衬托，标题颜色和画面色调协调，标题文字和底板颜色要有对比度。大标题水平居中，大标题下方留出空间（用于后期添加小标题）。${theme.titleStyle ? theme.titleStyle + '。' : ''}背景和${theme.title}相关，要精美。${theme.scene}。人物和猴动作可以变化，场景和动作要符合常理。人物和猴的形象只参考参考图1和参考图2，不要用参考图3中的人物/猴形象。猴子是黄色方脸大耳朵卡通造型，衣服外形不变，手脚完整不变形。人和猴要分开不要贴在一起。人物不能做危险动作。3张图之间动作、站位、背景要有明显区别。(seed:${Date.now()})`;
  }

  return `【最高优先级】每张图必须包含且仅包含三个文字元素，一字不改：大标题"${theme.title}"、小标题"${theme.subtitle}"、按钮"点我0.1元开通"。不要生成其他文字或横幅。

生成3张图片。大标题居中，有装饰底板衬托，标题与底板有对比度，颜色与画面协调。小标题有底板衬托，只出现一次。${theme.titleStyle ? theme.titleStyle + '。' : ''}背景与${theme.title}相关，精美。${theme.scene}。人物和猴形象只参考参考图1和参考图2，不要用参考图3中的形象。猴子黄色方脸大耳朵，手脚完整不变形。人和猴分开站立，不做危险动作。3张图动作、站位、背景要有明显区别。(seed:${Date.now()})`;
}

// 将本地文件路径转为绝对路径
function resolveAsset(relativePath) {
  return path.resolve(__dirname, relativePath);
}

// 缓存已上传的文件 URL（同一文件不重复上传）
const uploadCache = new Map();

async function uploadWithCache(filePaths) {
  const urls = [];
  const toUpload = [];
  const toUploadIdx = [];

  for (let i = 0; i < filePaths.length; i++) {
    const fp = filePaths[i];
    if (uploadCache.has(fp)) {
      urls[i] = uploadCache.get(fp);
    } else {
      toUpload.push(fp);
      toUploadIdx.push(i);
    }
  }

  if (toUpload.length > 0) {
    const newUrls = await uploadFiles(toUpload);
    for (let j = 0; j < toUpload.length; j++) {
      uploadCache.set(toUpload[j], newUrls[j]);
      urls[toUploadIdx[j]] = newUrls[j];
    }
  }

  return urls;
}

async function generateTheme(theme) {
  console.log(`\n${'='.repeat(50)}`);
  console.log(`主题: ${theme.title} — ${theme.subtitle}`);
  console.log(`${'='.repeat(50)}\n`);

  const prompt = buildPrompt(theme);

  // 组装本地参考图路径
  const localPaths = [
    ...characterImages.map(resolveAsset),
    resolveAsset(theme.referenceImage),
  ];

  // 上传到 OSS（角色图有缓存，不会重复上传）
  console.log('→ 上传参考图到 OSS...');
  const inputFileUrls = await uploadWithCache(localPaths);

  console.log(`\nPrompt: ${prompt.slice(0, 100)}...`);
  console.log(`参考图: ${inputFileUrls.length}张 (OSS)`);

  // 调用API
  const imageUrls = await imageToImage({
    prompt,
    inputFileUrls,
    width,
    height,
    maxImages: count,
    model,
  });

  if (imageUrls.length === 0) {
    console.log(`\n⚠ ${theme.name}: 没有生成任何图片`);
    return { theme: theme.name, count: 0, files: [] };
  }

  console.log(`\n${theme.name}: 共生成 ${imageUrls.length} 张图片`);

  // 下载
  if (values.download !== false) {
    const outputDir = path.join(config.outputDir, theme.id);
    ensureDir(outputDir);

    // 找到当前目录已有的最大批次号
    const existingFiles = fs.readdirSync(outputDir).filter(f => f.endsWith('.jpg'));
    const batchNums = existingFiles.map(f => {
      const m = f.match(/_v(\d+)_/);
      return m ? parseInt(m[1]) : 0;
    });
    const batch = (batchNums.length > 0 ? Math.max(...batchNums) : 0) + 1;

    const savedFiles = [];
    for (let i = 0; i < imageUrls.length; i++) {
      const filename = `${theme.name}_v${batch}_${i + 1}.jpg`;
      const outputPath = path.join(outputDir, filename);
      await downloadImage(imageUrls[i], outputPath);

      // 对需要叠加小标题的主题，后期叠加
      if (theme.overlaySubtitle) {
        const overlayPath = path.join(outputDir, `${theme.name}_v${batch}_${i + 1}_final.jpg`);
        await overlaySubtitle(outputPath, theme.subtitle, overlayPath);
        console.log(`  ✓ ${filename} → 已叠加小标题`);
        savedFiles.push(overlayPath);
      } else {
        console.log(`  ✓ ${filename}`);
        savedFiles.push(outputPath);
      }
    }

    console.log(`  → 已保存到 ${outputDir}/`);
    return { theme: theme.name, count: savedFiles.length, files: savedFiles };
  } else {
    console.log('\n生成的图片URL:');
    imageUrls.forEach((url, i) => console.log(`  ${i + 1}. ${url}`));
    return { theme: theme.name, count: imageUrls.length, files: [] };
  }
}

async function main() {
  console.log('=== 小课包图片批量生成 ===');
  console.log(`选中 ${selectedThemes.length} 个主题，每个生成 ${count} 张，${width}x${height}，模型 ${model}\n`);

  const results = [];
  for (const theme of selectedThemes) {
    try {
      const result = await generateTheme(theme);
      results.push(result);
    } catch (err) {
      console.error(`\n✗ ${theme.name} 生成失败: ${err.message}`);
      results.push({ theme: theme.name, count: 0, error: err.message });
    }
  }

  // 汇总
  console.log(`\n${'='.repeat(50)}`);
  console.log('=== 生成汇总 ===\n');
  for (const r of results) {
    const status = r.error ? `✗ 失败: ${r.error}` : `✓ ${r.count}张`;
    console.log(`  ${r.theme.padEnd(8)} ${status}`);
  }

  const total = results.reduce((s, r) => s + r.count, 0);
  const failed = results.filter(r => r.error).length;
  console.log(`\n总计: ${total}张图片，${failed}个失败`);
}

main().catch(err => {
  console.error(`\n✗ 错误: ${err.message}`);
  process.exit(1);
});
