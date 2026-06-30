#!/usr/bin/env node
/**
 * 朋友圈图合成脚本
 * 将AI生成的背景图 + 固定素材合成为最终朋友圈图
 *
 * 用法: node compose-pyq.js --input output/pyq/0526/0526朋友圈_1.jpg
 *       node compose-pyq.js --dir output/pyq/0526
 *       node compose-pyq.js --dir output/pyq  (批量处理所有日期)
 */
import sharp from 'sharp';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { parseArgs } from 'node:util';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const ASSETS = {
  monkeyFilm: path.join(__dirname, 'assets/monkey_film.png'),
  rightsCard: path.join(__dirname, 'assets/rights_card.jpg'),
  qrcode: path.join(__dirname, 'assets/qrcode.png'),
};

// 目标尺寸 2:3
const TARGET_W = 2048;
const TARGET_H = 3072;

const { values } = parseArgs({
  options: {
    input: { type: 'string', short: 'i' },
    dir: { type: 'string', short: 'd' },
    output: { type: 'string', short: 'o' },
  },
  strict: false,
});

async function composeOne(inputPath, outputPath) {
  // 读取背景图并缩放到目标尺寸
  const bg = sharp(inputPath).resize(TARGET_W, TARGET_H, { fit: 'cover' });
  const bgBuffer = await bg.toBuffer();

  // 准备叠加素材

  // 1. 猴子+胶片+月卡（1125x1125 PNG with alpha）
  //    放在中偏左下位置，缩放到约 900px 宽
  const monkeyW = 900;
  const monkeyBuffer = await sharp(ASSETS.monkeyFilm)
    .resize(monkeyW)
    .toBuffer();
  const monkeyMeta = await sharp(monkeyBuffer).metadata();
  const monkeyX = 50;
  const monkeyY = Math.round(TARGET_H * 0.38);

  // 2. 权益卡片（231x544）
  //    放在右侧，缩放到约 380px 高
  const cardH = 750;
  const cardBuffer = await sharp(ASSETS.rightsCard)
    .resize(null, cardH)
    .toBuffer();
  const cardMeta = await sharp(cardBuffer).metadata();
  const cardX = TARGET_W - cardMeta.width - 80;
  const cardY = Math.round(TARGET_H * 0.32);

  // 3. 二维码（317x313）
  //    放在底部居中偏左，缩放到约 320px
  const qrSize = 320;
  const qrBuffer = await sharp(ASSETS.qrcode)
    .resize(qrSize, qrSize)
    .toBuffer();
  const qrX = Math.round((TARGET_W - qrSize) / 2 - 200);
  const qrY = TARGET_H - qrSize - 120;

  // 合成
  const result = await sharp(bgBuffer)
    .composite([
      { input: monkeyBuffer, left: monkeyX, top: monkeyY },
      { input: cardBuffer, left: cardX, top: cardY },
      { input: qrBuffer, left: qrX, top: qrY },
    ])
    .jpeg({ quality: 92 })
    .toBuffer();

  await sharp(result).toFile(outputPath);
  console.log(`  ✓ ${path.basename(outputPath)}`);
}

async function processDir(dirPath, outputBase) {
  const entries = fs.readdirSync(dirPath, { withFileTypes: true });

  for (const entry of entries) {
    const fullPath = path.join(dirPath, entry.name);

    if (entry.isDirectory()) {
      // 递归处理子目录
      const outDir = path.join(outputBase || dirPath, '..', 'pyq_composed', entry.name);
      fs.mkdirSync(outDir, { recursive: true });
      console.log(`\n处理 ${entry.name}/`);
      await processDir(fullPath, outDir);
    } else if (entry.isFile() && /\.(jpg|jpeg|png)$/i.test(entry.name)) {
      const outDir = outputBase || path.join(dirPath, '..', 'pyq_composed');
      fs.mkdirSync(outDir, { recursive: true });
      const outputPath = path.join(outDir, entry.name);
      await composeOne(fullPath, outputPath);
    }
  }
}

async function main() {
  if (values.input) {
    const outDir = values.output || path.join(path.dirname(values.input), '..', 'pyq_composed');
    fs.mkdirSync(outDir, { recursive: true });
    const outputPath = path.join(outDir, path.basename(values.input));
    await composeOne(values.input, outputPath);
  } else if (values.dir) {
    await processDir(values.dir);
  } else {
    console.log('用法: node compose-pyq.js --input <文件> 或 --dir <目录>');
  }
}

main().catch(err => {
  console.error(`✗ 错误: ${err.message}`);
  process.exit(1);
});
