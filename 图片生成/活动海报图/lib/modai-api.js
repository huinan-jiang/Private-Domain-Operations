import fs from 'fs';
import path from 'path';
import fetch from 'node-fetch';
import { FormData, Blob } from 'node-fetch';
import config from '../config.js';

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
 * 调用魔袋图生图接口 (旧版 SSE)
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

  const res = await fetch(url, {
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
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`API请求失败 (${res.status}): ${text}`);
  }

  return parseSSE(res.body, onProgress);
}

/**
 * 调用 gpt-image-2 图生图接口 (JSON 响应)
 */
export async function imageToImageV2({
  prompt,
  inputFileUrls = [],
  size = '1024x1024',
  quality = 'medium',
  numImages = 1,
  model = 'gpt-image-2',
}) {
  const url = 'https://conan-modai-studio.zhenguanyu.com/conan-modai-studio/api/web/ai/azure-openai/image-to-image';

  console.log(`→ 调用 gpt-image-2: ${size}, quality=${quality}, 生成${numImages}张`);
  console.log(`  Prompt: ${prompt.slice(0, 80)}${prompt.length > 80 ? '...' : ''}`);
  if (inputFileUrls.length > 0) {
    console.log(`  参考图: ${inputFileUrls.length}张`);
  }

  // API 要求必须有 inputFileUrls，如果没有参考图则生成一张白底占位图上传
  if (inputFileUrls.length === 0) {
    const sharp = (await import('sharp')).default;
    const whiteBuf = await sharp({ create: { width: 64, height: 64, channels: 4, background: { r: 255, g: 255, b: 255, alpha: 1 } } }).png().toBuffer();
    const tmpPath = '/tmp/_modai_white_placeholder.png';
    const fs = (await import('fs')).default;
    fs.writeFileSync(tmpPath, whiteBuf);
    const placeholderUrl = await uploadFile(tmpPath);
    inputFileUrls = [placeholderUrl];
  }

  const body = {
    prompt,
    inputFileUrls,
    model,
    parameters: { size, quality, numImages },
  };

  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${config.modai.apiKey}`,
    },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`gpt-image-2 请求失败 (${res.status}): ${text}`);
  }

  const result = await res.json();
  if (!result.success) {
    throw new Error(`gpt-image-2 生成失败: ${result.error || JSON.stringify(result)}`);
  }

  // 从 data.resultFiles 中提取图片 URL
  const urls = (result.data?.resultFiles || []).map(f => f.url || f);
  console.log(`  ✓ 生成完成，共 ${urls.length} 张`);
  return urls;
}
