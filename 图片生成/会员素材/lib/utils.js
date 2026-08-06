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
 * 读取本地图片文件列表
 */
export function listImages(dir) {
  const exts = ['.jpg', '.jpeg', '.png', '.webp'];
  return fs.readdirSync(dir)
    .filter(f => exts.includes(path.extname(f).toLowerCase()))
    .map(f => path.resolve(dir, f));
}
