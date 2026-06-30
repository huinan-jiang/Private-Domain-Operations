#!/usr/bin/env node
import path from 'path';
import { parseArgs } from 'node:util';
import { imageToImage } from './lib/modai-api.js';
import { downloadImage, ensureDir, timestampFilename } from './lib/utils.js';
import config from './config.js';

const usage = `
用法: node generate.js [选项]

选项:
  --prompt, -p      图片转换提示词（必填）
  --input, -i       参考图片URL，可多次指定（必填）
  --width, -w       图片宽度（默认 ${config.defaultWidth}）
  --height, -h      图片高度（默认 ${config.defaultHeight}）
  --count, -n       生成数量 1-15（默认 ${config.defaultMaxImages}）
  --model, -m       模型名称（默认 ${config.defaultModel}）
  --output, -o      输出目录（默认 ${config.outputDir}）
  --prefix          输出文件名前缀（默认 "output"）
  --no-download     不下载图片，仅输出URL
  --help            显示帮助

示例:
  node generate.js -p "将角色放入古代建筑场景" -i https://example.com/char1.png -i https://example.com/char2.png -n 5
`;

// 解析命令行参数
const { values } = parseArgs({
  options: {
    prompt:   { type: 'string',  short: 'p' },
    input:    { type: 'string',  short: 'i', multiple: true },
    width:    { type: 'string',  short: 'w' },
    height:   { type: 'string',  short: 'h' },
    count:    { type: 'string',  short: 'n' },
    model:    { type: 'string',  short: 'm' },
    output:   { type: 'string',  short: 'o' },
    prefix:   { type: 'string' },
    download: { type: 'boolean', default: true },
    help:     { type: 'boolean' },
  },
  strict: false,
});

if (values.help || (!values.prompt && !values.input)) {
  console.log(usage);
  process.exit(0);
}

if (!values.prompt) {
  console.error('错误: 必须提供 --prompt 参数');
  process.exit(1);
}
if (!values.input || values.input.length === 0) {
  console.error('错误: 必须提供至少一个 --input 参考图片URL');
  process.exit(1);
}

const outputDir = values.output || config.outputDir;
const prefix = values.prefix || 'output';

async function main() {
  console.log('=== 图片生成工作流 ===\n');

  // 1. 调用魔袋API生成图片
  const imageUrls = await imageToImage({
    prompt: values.prompt,
    inputFileUrls: values.input,
    width: parseInt(values.width) || config.defaultWidth,
    height: parseInt(values.height) || config.defaultHeight,
    maxImages: parseInt(values.count) || config.defaultMaxImages,
    model: values.model || config.defaultModel,
  });

  if (imageUrls.length === 0) {
    console.log('\n⚠ 没有生成任何图片');
    process.exit(1);
  }

  console.log(`\n共生成 ${imageUrls.length} 张图片`);

  // 2. 下载图片到本地
  if (values.download !== false) {
    ensureDir(outputDir);
    console.log(`\n→ 下载图片到 ${outputDir}/`);

    const downloads = imageUrls.map(async (url, i) => {
      const filename = `${prefix}_${i + 1}_${Date.now()}.jpg`;
      const outputPath = path.join(outputDir, filename);
      await downloadImage(url, outputPath);
      console.log(`  ✓ ${filename}`);
      return outputPath;
    });

    const savedFiles = await Promise.all(downloads);
    console.log(`\n✓ 全部完成，${savedFiles.length} 张图片已保存到 ${outputDir}/`);
  } else {
    console.log('\n生成的图片URL:');
    imageUrls.forEach((url, i) => console.log(`  ${i + 1}. ${url}`));
  }
}

main().catch(err => {
  console.error(`\n✗ 错误: ${err.message}`);
  process.exit(1);
});
