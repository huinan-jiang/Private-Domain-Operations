import fs from 'fs';
import path from 'path';
import fetch from 'node-fetch';
import { FormData, Blob } from 'node-fetch';
import config from '../config.js';

/**
 * 解析 SSE 流式响应
 * @param {ReadableStream} body - fetch response body
 * @param {function} onProgress - 进度回调 (completed, status)
 * @returns {Promise<string[]>} 生成的图片URL列表
 */
async function parseSSE(body, onProgress) {
  const imageUrls = [];
  let buffer = '';

  for await (const chunk of body) {
    buffer += chunk.toString();
    // SSE 格式：event: xxx\ndata: {...}\n\n
    const parts = buffer.split('\n\n');
    // 最后一个可能是不完整的，留在 buffer 里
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
 * @param {string} filePath - 本地图片绝对路径
 * @returns {Promise<string>} OSS URL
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
 * @param {string[]} filePaths - 本地图片路径列表
 * @returns {Promise<string[]>} OSS URL 列表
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
 * @param {object} options
 * @param {string} options.prompt - 图片转换提示词
 * @param {string[]} options.inputFileUrls - 参考图片URL列表
 * @param {number} [options.width] - 图片宽度
 * @param {number} [options.height] - 图片高度
 * @param {number} [options.maxImages] - 最多生成数量 (1-15)
 * @param {string} [options.model] - 模型名称
 * @param {function} [options.onProgress] - 进度回调
 * @returns {Promise<string[]>} 生成的图片URL列表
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
