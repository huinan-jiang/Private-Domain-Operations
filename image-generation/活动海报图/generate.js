#!/usr/bin/env node
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { parseArgs } from 'node:util';
import { templates, findTemplate } from './templates.js';
import { imageToImage, uploadFiles } from './lib/modai-api.js';
import { downloadImage, ensureDir } from './lib/utils.js';
import config from './config.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const usage = `
用法: node generate.js [选项]

选项:
  --template, -t   模板名称或ID（必填，或用 --prompt 自定义）
  --prompt, -p     自定义 prompt（与 --template 二选一）
  --input, -i      参考图片路径（本地文件或URL），可多次指定
  --count, -n      生成数量（默认 ${config.defaultMaxImages}）
  --width, -w      图片宽度（默认 ${config.defaultWidth}）
  --height, -h     图片高度（默认 ${config.defaultHeight}）
  --model, -m      模型名称（默认 ${config.defaultModel}）
  --output, -o     输出目录（默认 ${config.outputDir}）
  --prefix         输出文件名前缀
  --list, -l       列出所有模板
  --help           显示帮助

示例:
  node generate.js --list
  node generate.js -t 新课上线 -n 3
  node generate.js -p "生成一张百科特惠季海报" -i input/ref.png -n 3
`;

const { values } = parseArgs({
  options: {
    template: { type: 'string',  short: 't' },
    prompt:   { type: 'string',  short: 'p' },
    input:    { type: 'string',  short: 'i', multiple: true },
    count:    { type: 'string',  short: 'n' },
    width:    { type: 'string',  short: 'w' },
    height:   { type: 'string',  short: 'h' },
    model:    { type: 'string',  short: 'm' },
    output:   { type: 'string',  short: 'o' },
    prefix:   { type: 'string' },
    list:     { type: 'boolean', short: 'l' },
    help:     { type: 'boolean' },
  },
  strict: false,
});

if (values.help) {
  console.log(usage);
  process.exit(0);
}

if (values.list) {
  console.log('\n=== 活动海报模板列表 ===\n');
  if (templates.length === 0) {
    console.log('  暂无模板，请在 templates.js 中配置');
  } else {
    templates.forEach((t, i) => {
      console.log(`  ${String(i + 1).padStart(2)}. [${t.id}] ${t.name}`);
    });
  }
  console.log();
  process.exit(0);
}

// 确定 prompt 和参考图
let prompt, inputPaths = [], prefix;

if (values.template) {
  const tpl = findTemplate(values.template);
  if (!tpl) {
    console.error(`错误: 找不到模板 "${values.template}"，使用 --list 查看`);
    process.exit(1);
  }
  prompt = tpl.prompt;
  inputPaths = (tpl.referenceImages || []).map(p => path.resolve(__dirname, p));
  prefix = values.prefix || tpl.id;
} else if (values.prompt) {
  prompt = values.prompt;
  prefix = values.prefix || 'poster';
} else {
  console.log(usage);
  process.exit(0);
}

// 追加命令行指定的参考图
if (values.input) {
  for (const p of values.input) {
    inputPaths.push(p.startsWith('http') ? p : path.resolve(__dirname, p));
  }
}

const count = parseInt(values.count) || config.defaultMaxImages;
const width = parseInt(values.width) || config.defaultWidth;
const height = parseInt(values.height) || config.defaultHeight;
const model = values.model || config.defaultModel;
const outputDir = values.output || config.outputDir;

// 缓存已上传的文件
const uploadCache = new Map();

async function uploadWithCache(filePaths) {
  const urls = [];
  const toUpload = [];
  const toUploadIdx = [];

  for (let i = 0; i < filePaths.length; i++) {
    const fp = filePaths[i];
    if (fp.startsWith('http')) {
      urls[i] = fp;
    } else if (uploadCache.has(fp)) {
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

async function main() {
  console.log('=== 活动海报图生成 ===\n');
  console.log(`模型: ${model}, 尺寸: ${width}x${height}, 数量: ${count}`);

  // 上传参考图
  let inputFileUrls = [];
  if (inputPaths.length > 0) {
    console.log(`\n→ 上传 ${inputPaths.length} 张参考图...`);
    inputFileUrls = await uploadWithCache(inputPaths);
  }

  // 调用 API
  const imageUrls = await imageToImage({
    prompt,
    inputFileUrls,
    width,
    height,
    maxImages: count,
    model,
  });

  if (imageUrls.length === 0) {
    console.log('\n⚠ 没有生成任何图片');
    process.exit(1);
  }

  console.log(`\n共生成 ${imageUrls.length} 张图片`);

  // 下载
  const outDir = path.join(outputDir, prefix);
  ensureDir(outDir);

  // 找到已有最大批次号
  const existingFiles = fs.readdirSync(outDir).filter(f => /\.(jpg|png)$/.test(f));
  const batchNums = existingFiles.map(f => {
    const m = f.match(/_v(\d+)_/);
    return m ? parseInt(m[1]) : 0;
  });
  const batch = (batchNums.length > 0 ? Math.max(...batchNums) : 0) + 1;

  for (let i = 0; i < imageUrls.length; i++) {
    const filename = `${prefix}_v${batch}_${i + 1}.jpg`;
    const outputPath = path.join(outDir, filename);
    await downloadImage(imageUrls[i], outputPath);
    console.log(`  ✓ ${filename}`);
  }

  console.log(`\n✓ 已保存到 ${outDir}/`);
}

main().catch(err => {
  console.error(`\n✗ 错误: ${err.message}`);
  process.exit(1);
});
