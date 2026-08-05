#!/usr/bin/env node
/**
 * 海报合成模式：代码精确布局 + AI 生成商品素材
 *
 * 流程：
 * 1. AI 生成商品展示图（头图商品、赠品）
 * 2. 代码精确合成每段海报（布局+文字+素材图）
 * 3. 拼接 + 切割
 *
 * 用法:
 *   node compose.js --config activities/8月开学季.js
 *   node compose.js --config activities/8月开学季.js --no-ai   (跳过AI生成，用已有素材)
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { parseArgs } from 'node:util';
import { imageToImageV2, uploadFile } from './lib/modai-api.js';
import { downloadImage, ensureDir } from './lib/utils.js';
import { verticalConcat, sliceLongImage } from './lib/image-process.js';
import { composeHeader, composeBenefit1, composeBenefit2, composeBenefit3, composeRules } from './lib/composer.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const { values } = parseArgs({
  options: {
    config:   { type: 'string', short: 'c' },
    'no-ai':  { type: 'boolean' },
    help:     { type: 'boolean' },
  },
  strict: false,
});

if (values.help || !values.config) {
  console.log(`
海报合成工具（代码布局 + AI素材）

用法: node compose.js --config <活动配置文件>

选项:
  --config, -c   活动配置文件路径
  --no-ai        跳过AI素材生成，使用已有素材图
  --help         显示帮助
`);
  process.exit(0);
}

const configPath = path.resolve(__dirname, values.config);
const { default: data } = await import(configPath);

const outputBase = path.resolve(__dirname, data.outputDir || './output', data.name);
const assetsDir = path.join(outputBase, 'assets');
const segmentsDir = path.join(outputBase, 'composed');
ensureDir(assetsDir);
ensureDir(segmentsDir);

console.log(`\n=== 海报合成: ${data.name} ===\n`);

// ===== 步骤1: AI 生成商品素材图 =====

let heroProductImage = null;
let giftImage = null;

if (!values['no-ai']) {
  console.log('→ 步骤1: AI 生成商品素材图...\n');

  // 生成头图商品展示
  const heroPath = path.join(assetsDir, 'hero_products.png');
  if (!fs.existsSync(heroPath)) {
    console.log('  生成头图商品素材...');
    const heroPrompt = `在纯白色背景上，生成以下商品的组合展示图（无背景，产品摆拍风格）：${data.heroProducts}。要求：3D渲染风格，光影精致，商品居中摆放，周围可以有彩色纸屑装饰。不要任何文字。`;

    // 如果有素材参考图
    const heroRefs = [];
    if (data.physicalGift?.image) {
      const url = await uploadFile(data.physicalGift.image);
      heroRefs.push(url);
    }

    const urls = await imageToImageV2({
      prompt: heroPrompt,
      inputFileUrls: heroRefs,
      size: '1024x1024',
      quality: 'high',
      numImages: 1,
    });
    await downloadImage(urls[0], heroPath);
    console.log('  ✓ 头图商品素材已生成');
  } else {
    console.log('  ✓ 头图商品素材已存在，跳过');
  }
  heroProductImage = heroPath;

  // 生成赠品图
  const giftPath = path.join(assetsDir, 'gift.png');
  if (!fs.existsSync(giftPath)) {
    console.log('  生成赠品素材...');
    const giftPrompt = `在纯白色背景上，生成一个${data.physicalGift.name}的产品展示图。${data.physicalGift.description || ''}。要求：3D渲染风格，光影精致，产品居中，无背景纯白底。不要任何文字。`;

    const giftRefs = [];
    if (data.physicalGift?.image) {
      const url = await uploadFile(data.physicalGift.image);
      giftRefs.push(url);
    }

    const urls = await imageToImageV2({
      prompt: giftPrompt,
      inputFileUrls: giftRefs,
      size: '1024x1024',
      quality: 'high',
      numImages: 1,
    });
    await downloadImage(urls[0], giftPath);
    console.log('  ✓ 赠品素材已生成');
  } else {
    console.log('  ✓ 赠品素材已存在，跳过');
  }
  giftImage = giftPath;
} else {
  // no-ai 模式，使用已有素材
  const heroPath = path.join(assetsDir, 'hero_products.png');
  const giftPath = path.join(assetsDir, 'gift.png');
  if (fs.existsSync(heroPath)) heroProductImage = heroPath;
  if (fs.existsSync(giftPath)) giftImage = giftPath;
  // 也可以直接用配置里指定的素材图
  if (data.physicalGift?.image) giftImage = data.physicalGift.image;
}

// ===== 步骤2: 代码合成每段海报 =====

console.log('\n→ 步骤2: 代码合成海报段落...\n');

const segmentBuffers = [];

// 段1: 头图
console.log('  [1/5] 合成头图...');
const seg1 = await composeHeader(data, heroProductImage);
fs.writeFileSync(path.join(segmentsDir, 'seg_01.png'), seg1);
segmentBuffers.push(seg1);
console.log('  ✓ 头图完成');

// 段2: 福利一
console.log('  [2/5] 合成福利一...');
const seg2 = await composeBenefit1(data);
fs.writeFileSync(path.join(segmentsDir, 'seg_02.png'), seg2);
segmentBuffers.push(seg2);
console.log('  ✓ 福利一完成');

// 段3: 福利二
console.log('  [3/5] 合成福利二...');
const seg3 = await composeBenefit2(data, giftImage);
fs.writeFileSync(path.join(segmentsDir, 'seg_03.png'), seg3);
segmentBuffers.push(seg3);
console.log('  ✓ 福利二完成');

// 段4: 福利三
console.log('  [4/5] 合成福利三...');
const seg4 = await composeBenefit3(data);
fs.writeFileSync(path.join(segmentsDir, 'seg_04.png'), seg4);
segmentBuffers.push(seg4);
console.log('  ✓ 福利三完成');

// 段5: 活动规则
console.log('  [5/5] 合成活动规则...');
const seg5 = await composeRules(data);
fs.writeFileSync(path.join(segmentsDir, 'seg_05.png'), seg5);
segmentBuffers.push(seg5);
console.log('  ✓ 活动规则完成');

// ===== 步骤3: 拼接 + 切割 =====

console.log('\n→ 步骤3: 拼接 + 切割...');

const longImagePath = path.join(outputBase, `${data.name}_long.jpg`);
await verticalConcat(segmentBuffers, longImagePath);
console.log(`  ✓ 长图: ${longImagePath}`);

const sliceHeight = data.sliceHeight || 1088;
const slicesDir = path.join(outputBase, 'slices');
const slices = await sliceLongImage(longImagePath, sliceHeight, slicesDir, data.name);
console.log(`  ✓ 切出 ${slices.length} 张: ${slicesDir}/`);

console.log(`\n=== 完成 ===\n`);
