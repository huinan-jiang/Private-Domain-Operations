import sharp from 'sharp';
import fs from 'fs';
import path from 'path';
import { ensureDir } from './utils.js';

/**
 * 裁剪图片的上下纯色边距
 * @param {string|Buffer} input - 图片路径或 Buffer
 * @param {number} trimTop - 上方裁掉的像素
 * @param {number} trimBottom - 下方裁掉的像素
 * @returns {Promise<Buffer>}
 */
export async function trimEdges(input, trimTop = 0, trimBottom = 0) {
  const img = sharp(input);
  const { width, height } = await img.metadata();
  const newHeight = height - trimTop - trimBottom;
  if (newHeight <= 0) throw new Error(`裁剪后高度为0: height=${height}, trimTop=${trimTop}, trimBottom=${trimBottom}`);
  return img.extract({ left: 0, top: trimTop, width, height: newHeight }).toBuffer();
}

/**
 * 竖向拼接多张图片
 * @param {Array<string|Buffer>} images - 图片路径或 Buffer 数组
 * @param {string} outputPath - 输出路径
 * @returns {Promise<string>} 输出路径
 */
export async function verticalConcat(images, outputPath) {
  // 获取所有图片的元数据
  const metas = [];
  const buffers = [];
  for (const img of images) {
    const buf = Buffer.isBuffer(img) ? img : fs.readFileSync(img);
    buffers.push(buf);
    const meta = await sharp(buf).metadata();
    metas.push(meta);
  }

  // 统一宽度（以第一张为准，其余缩放）
  const targetWidth = metas[0].width;
  const resizedBuffers = [];
  const heights = [];

  for (let i = 0; i < buffers.length; i++) {
    let buf = buffers[i];
    if (metas[i].width !== targetWidth) {
      buf = await sharp(buf).resize({ width: targetWidth }).toBuffer();
      const newMeta = await sharp(buf).metadata();
      heights.push(newMeta.height);
    } else {
      heights.push(metas[i].height);
    }
    resizedBuffers.push(buf);
  }

  const totalHeight = heights.reduce((a, b) => a + b, 0);

  // 创建画布并逐张粘贴
  const composites = [];
  let yOffset = 0;
  for (let i = 0; i < resizedBuffers.length; i++) {
    composites.push({ input: resizedBuffers[i], left: 0, top: yOffset });
    yOffset += heights[i];
  }

  ensureDir(path.dirname(outputPath));
  await sharp({
    create: {
      width: targetWidth,
      height: totalHeight,
      channels: 4,
      background: { r: 255, g: 255, b: 255, alpha: 1 },
    },
  })
    .composite(composites)
    .jpeg({ quality: 95 })
    .toFile(outputPath);

  return outputPath;
}

/**
 * 将长图按固定高度切割成多张图
 * @param {string|Buffer} input - 长图路径或 Buffer
 * @param {number} sliceHeight - 每张切片的高度
 * @param {string} outputDir - 输出目录
 * @param {string} prefix - 文件名前缀
 * @returns {Promise<string[]>} 切片文件路径数组
 */
export async function sliceLongImage(input, sliceHeight, outputDir, prefix = 'slice') {
  const buf = Buffer.isBuffer(input) ? input : fs.readFileSync(input);
  const { width, height } = await sharp(buf).metadata();
  const slices = [];

  ensureDir(outputDir);

  let y = 0;
  let index = 1;
  while (y < height) {
    const h = Math.min(sliceHeight, height - y);
    const sliceBuf = await sharp(buf)
      .extract({ left: 0, top: y, width, height: h })
      .jpeg({ quality: 95 })
      .toBuffer();

    const filename = `${prefix}_${String(index).padStart(2, '0')}.jpg`;
    const outputPath = path.join(outputDir, filename);
    fs.writeFileSync(outputPath, sliceBuf);
    slices.push(outputPath);

    y += h;
    index++;
  }

  return slices;
}

/**
 * 获取图片尺寸信息
 */
export async function getImageInfo(input) {
  const buf = Buffer.isBuffer(input) ? input : fs.readFileSync(input);
  return sharp(buf).metadata();
}

/**
 * 给图片加统一边框
 * 先裁掉原有的边缘区域，再加上精确的纯色边框
 * @param {string|Buffer} input - 图片路径或 Buffer
 * @param {object} options
 * @param {number} options.cropEdge - 先裁掉原图四周多少像素（去除不统一的旧边框）
 * @param {object} options.border - 新边框配置 { top, bottom, left, right, color }
 * @returns {Promise<Buffer>}
 */
export async function standardizeBorder(input, options = {}) {
  const {
    cropEdge = 20,
    border = { top: 0, bottom: 0, left: 24, right: 24, color: '#E85454' },
  } = options;

  const buf = Buffer.isBuffer(input) ? input : fs.readFileSync(input);
  const { width, height } = await sharp(buf).metadata();

  // 1. 裁掉原有边缘
  const cropW = width - cropEdge * 2;
  const cropH = height - cropEdge * 2;
  const cropped = await sharp(buf)
    .extract({ left: cropEdge, top: cropEdge, width: cropW, height: cropH })
    .toBuffer();

  // 2. 加上新的统一边框
  const newWidth = cropW + border.left + border.right;
  const newHeight = cropH + border.top + border.bottom;

  // 解析颜色
  const color = hexToRgb(border.color);

  const result = await sharp({
    create: {
      width: newWidth,
      height: newHeight,
      channels: 4,
      background: { r: color.r, g: color.g, b: color.b, alpha: 1 },
    },
  })
    .composite([{ input: cropped, left: border.left, top: border.top }])
    .png()
    .toBuffer();

  return result;
}

/**
 * 批量标准化一组段落图片的边框
 * @param {string[]} imagePaths - 图片路径数组
 * @param {object} options - standardizeBorder 的参数
 * @returns {Promise<Buffer[]>}
 */
export async function standardizeAll(imagePaths, options = {}) {
  const buffers = [];
  for (const p of imagePaths) {
    const buf = await standardizeBorder(p, options);
    buffers.push(buf);
  }
  return buffers;
}

function hexToRgb(hex) {
  const h = hex.replace('#', '');
  return {
    r: parseInt(h.substring(0, 2), 16),
    g: parseInt(h.substring(2, 4), 16),
    b: parseInt(h.substring(4, 6), 16),
  };
}
