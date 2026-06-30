import fs from 'fs';
import path from 'path';
import fetch from 'node-fetch';

/**
 * 确保目录存在
 */
export function ensureDir(dir) {
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

/**
 * 下载图片到本地
 * @param {string} url - 图片URL
 * @param {string} outputPath - 保存路径
 * @returns {Promise<string>} 保存的文件路径
 */
export async function downloadImage(url, outputPath) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`下载失败: ${res.status} ${res.statusText}`);
  const buffer = Buffer.from(await res.arrayBuffer());
  ensureDir(path.dirname(outputPath));
  fs.writeFileSync(outputPath, buffer);
  return outputPath;
}

/**
 * 生成带时间戳的文件名
 */
export function timestampFilename(prefix = 'output', ext = '.jpg') {
  const ts = Date.now();
  return `${prefix}_${ts}${ext}`;
}

/**
 * 读取本地图片文件列表
 * @param {string} dir - 目录路径
 * @returns {string[]} 图片文件的绝对路径列表
 */
export function listImages(dir) {
  const exts = ['.jpg', '.jpeg', '.png', '.webp'];
  return fs.readdirSync(dir)
    .filter(f => exts.includes(path.extname(f).toLowerCase()))
    .map(f => path.resolve(dir, f));
}
