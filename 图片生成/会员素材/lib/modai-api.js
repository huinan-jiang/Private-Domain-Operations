import fs from 'fs';
import path from 'path';
import fetch, { AbortError } from 'node-fetch';
import { FormData, Blob } from 'node-fetch';
import config from '../config.js';

// 5分钟超时，图生图接口比较慢
const API_TIMEOUT = 5 * 60 * 1000;

/**
 * 解析 SSE 流式响应
 */
async function parseSSE(body, onProgress) {
  const imageUrls = [];
  let buffer = '';

  for await (const chunk of body) {
    buffer += chunk.toString();
    const parts = buffer.split('\n\n');
    buffer = parts.pop() || '';

    for (const part of parts) {
      const lines = part.trim().split('\n');
      let eventType = '';
      let data = '';

      for (const line of lines) {
        if (line.startsWith('event:')) {
          eventType = line.slice(6).trim();
        } else if (line.startsWith('data:')) {
          data = line.slice(5).trim();
        }
      }

      if (!data) continue;

      let parsed;
      try {
        parsed = JSON.parse(data);
      } catch {
        continue;
      }

      const payload = parsed.data || parsed;

      switch (eventType) {
        case 'image':
          if (payload.imageUrl) {
            imageUrls.push(payload.imageUrl);
            console.log(`  ✓ 图片 #${payload.index ?? imageUrls.length} 生成完成`);
          }
          break;
        case 'progress':
          if (onProgress) onProgress(payload.completed, payload.status);
          break;
        case 'completed':
          console.log(`  ✓ 全部完成，共 ${payload.completed} 张`);
          break;
        case 'error':
          throw new Error(`魔袋API错误: ${payload.error}`);
      }
    }
  }

  return imageUrls;
}

/**
 * 上传本地图片到魔袋 OSS
 */
export async function uploadFile(filePath) {
  const buffer = fs.readFileSync(filePath);
  const fileName = path.basename(filePath);
  const ext = path.extname(filePath).toLowerCase();
  const mimeMap = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp' };
  const mimeType = mimeMap[ext] || 'image/png';

  const form = new FormData();
  form.append('file', new Blob([buffer], { type: mimeType }), fileName);

  const res = await fetch(config.modai.uploadUrl, {
    method: 'POST',
    headers: {
      'cookie': config.modai.cookie,
      'origin': 'https://conan-modai-studio.zhenguanyu.com',
      'referer': 'https://conan-modai-studio.zhenguanyu.com/conan-modai-studio/create?task=text_to_image',
    },
    body: form,
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`上传失败 (${res.status}): ${text}`);
  }

  const data = await res.json();
  if (!data.success || !data.url) {
    throw new Error(`上传失败: ${JSON.stringify(data)}`);
  }

  return data.url;
}

/**
 * 批量上传本地图片
 */
export async function uploadFiles(filePaths) {
  const urls = [];
  for (const fp of filePaths) {
    console.log(`  ↑ 上传 ${path.basename(fp)}...`);
    const url = await uploadFile(fp);
    console.log(`    ✓ ${url.split('/').pop()}`);
    urls.push(url);
  }
  return urls;
}

/**
 * 调用斑马魔袋图生图接口
 */
export async function imageToImage({
  prompt,
  inputFileUrls,
  width = config.defaultWidth,
  height = config.defaultHeight,
  maxImages = config.defaultMaxImages,
  model = config.defaultModel,
  onProgress,
}) {
  const url = `${config.modai.baseUrl}/image-to-image`;

  console.log(`→ 调用魔袋API: ${model}, ${width}x${height}, 生成${maxImages}张`);
  console.log(`  Prompt: ${prompt.slice(0, 80)}${prompt.length > 80 ? '...' : ''}`);
  console.log(`  参考图: ${inputFileUrls.length}张`);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), API_TIMEOUT);

  let res;
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${config.modai.apiKey}`,
      },
      body: JSON.stringify({
        prompt,
        inputFileUrls,
        model,
        parameters: { width, height, maxImages },
      }),
      signal: controller.signal,
    });
  } catch (err) {
    clearTimeout(timer);
    throw err;
  }

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`API请求失败 (${res.status}): ${text}`);
  }

  const result = await parseSSE(res.body, onProgress);
  clearTimeout(timer);
  return result;
}
