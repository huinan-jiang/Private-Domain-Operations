#!/usr/bin/env node
/**
 * 长图分段生成 + 拼接 + 切割
 *
 * 支持两种配置模式：
 * 1. 模板模式：活动配置指定 template，自动加载模板 + 填入数据
 * 2. 完整模式：活动配置直接包含 segments（兼容旧版）
 *
 * 用法:
 *   node generate-long.js --config activities/7月暑期知识狂欢节.js
 *   node generate-long.js --config activities/7月暑期知识狂欢节.js --segment 2
 *   node generate-long.js --config activities/7月暑期知识狂欢节.js --concat-only
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { parseArgs } from 'node:util';
import { imageToImageV2, uploadFile } from './lib/modai-api.js';
import { downloadImage, ensureDir } from './lib/utils.js';
import { verticalConcat, sliceLongImage, trimEdges, standardizeAll } from './lib/image-process.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const { values } = parseArgs({
  options: {
    config:        { type: 'string', short: 'c' },
    segment:       { type: 'string', short: 's' },
    'concat-only': { type: 'boolean' },
    'no-slice':    { type: 'boolean' },
    quality:       { type: 'string', short: 'q' },
    help:          { type: 'boolean' },
  },
  strict: false,
});

if (values.help || !values.config) {
  console.log(`
长图分段生成工具

用法: node generate-long.js --config <活动配置文件>

选项:
  --config, -c     活动配置文件路径（必填）
  --segment, -s    只生成指定段落（编号从1开始）
  --concat-only    跳过生成，只拼接已有段落
  --no-slice       只拼接不切割
  --quality, -q    生成质量 low/medium/high（默认 high）
  --help           显示帮助
`);
  process.exit(0);
}

// 加载活动配置
const configPath = path.resolve(__dirname, values.config);
if (!fs.existsSync(configPath)) {
  console.error(`错误: 配置文件不存在 ${configPath}`);
  process.exit(1);
}
const { default: activityData } = await import(configPath);

/**
 * 解析配置：支持模板模式和完整模式
 */
async function resolveConfig(data) {
  if (data.template) {
    // 模板模式：加载模板并填入数据
    const templatePath = path.resolve(__dirname, 'templates', `${data.template}.js`);
    if (!fs.existsSync(templatePath)) {
      throw new Error(`模板不存在: ${templatePath}`);
    }
    const { default: template } = await import(templatePath);

    const segments = template.segments.map(seg => {
      // 构建 prompt
      const prompt = seg.buildPrompt(data);

      // 构建 refs
      let refs;
      if (seg.buildRefs) {
        refs = seg.buildRefs(data);
      } else {
        refs = [seg.ref];
      }
      // 过滤掉 null/undefined
      refs = refs.filter(Boolean);

      return {
        label: seg.label,
        size: seg.size,
        prompt,
        refs,
        trimTop: seg.trimTop,
        trimBottom: seg.trimBottom,
      };
    });

    return {
      name: data.name,
      segments,
      quality: data.quality || template.defaults?.quality || 'high',
      sliceHeight: data.sliceHeight || template.defaults?.sliceHeight || 1088,
      trimOverlap: data.trimOverlap ?? template.defaults?.trimOverlap ?? 0,
      border: data.border || template.defaults?.border || null,
      outputDir: data.outputDir || './output',
      promptPrefix: '',
      promptSuffix: '',
    };
  }

  // 完整模式（兼容旧版直接写 segments 的配置）
  if (!data.segments || data.segments.length === 0) {
    throw new Error('配置文件必须指定 template 或直接包含 segments');
  }
  return data;
}

const activity = await resolveConfig(activityData);

const outputBase = path.resolve(__dirname, activity.outputDir || './output', activity.name);
const segmentsDir = path.join(outputBase, 'segments');
const quality = values.quality || activity.quality || 'high';

ensureDir(segmentsDir);

console.log(`\n=== 长图生成: ${activity.name} ===`);
console.log(`共 ${activity.segments.length} 段, 输出: ${outputBase}\n`);

/**
 * 上传本地参考图（带缓存）
 */
const uploadCache = new Map();
async function uploadRef(filePath) {
  const resolved = path.isAbsolute(filePath) ? filePath : path.resolve(__dirname, filePath);
  if (!fs.existsSync(resolved)) {
    throw new Error(`参考图不存在: ${resolved}`);
  }
  if (uploadCache.has(resolved)) return uploadCache.get(resolved);
  console.log(`  ↑ 上传 ${path.basename(resolved)}...`);
  const url = await uploadFile(resolved);
  uploadCache.set(resolved, url);
  return url;
}

/**
 * 生成单个段落
 */
async function generateSegment(seg, index) {
  console.log(`\n[段落 ${index + 1}/${activity.segments.length}] ${seg.label || ''}`);

  // 收集参考图 URL
  const inputFileUrls = [];

  // 全局风格参考图
  if (activity.styleRef) {
    for (const ref of [].concat(activity.styleRef)) {
      if (ref.startsWith('http')) {
        inputFileUrls.push(ref);
      } else {
        inputFileUrls.push(await uploadRef(ref));
      }
    }
  }

  // 段落参考图
  if (seg.refs) {
    for (const ref of seg.refs) {
      if (ref.startsWith('http')) {
        inputFileUrls.push(ref);
      } else {
        inputFileUrls.push(await uploadRef(ref));
      }
    }
  }

  // 构建 prompt
  let prompt = seg.prompt;
  if (activity.promptPrefix) prompt = activity.promptPrefix + '\n' + prompt;
  if (activity.promptSuffix) prompt = prompt + '\n' + activity.promptSuffix;

  const size = seg.size || activity.defaultSize || '1088x1344';

  const urls = await imageToImageV2({
    prompt,
    inputFileUrls,
    size,
    quality,
    numImages: 1,
  });

  if (!urls || urls.length === 0) {
    throw new Error(`段落 ${index + 1} 生成失败: 未返回图片`);
  }

  const filename = `seg_${String(index + 1).padStart(2, '0')}.png`;
  const outputPath = path.join(segmentsDir, filename);
  await downloadImage(urls[0], outputPath);
  console.log(`  ✓ 已保存 ${filename}`);
  return outputPath;
}

/**
 * 主流程
 */
async function main() {
  const segmentPaths = [];

  if (!values['concat-only']) {
    const targetSegment = values.segment ? parseInt(values.segment) - 1 : null;

    for (let i = 0; i < activity.segments.length; i++) {
      const segFile = path.join(segmentsDir, `seg_${String(i + 1).padStart(2, '0')}.png`);

      if (targetSegment !== null && i !== targetSegment) {
        if (fs.existsSync(segFile)) {
          segmentPaths.push(segFile);
        } else {
          console.warn(`  ⚠ 段落 ${i + 1} 未生成且不是目标段落，跳过`);
        }
        continue;
      }

      try {
        const outputPath = await generateSegment(activity.segments[i], i);
        segmentPaths.push(outputPath);
      } catch (err) {
        console.error(`  ✗ 段落 ${i + 1} 生成失败: ${err.message}`);
        if (fs.existsSync(segFile)) {
          console.log(`  → 使用已有文件`);
          segmentPaths.push(segFile);
        }
      }

      // API 限流保护
      if (i < activity.segments.length - 1) {
        await new Promise(r => setTimeout(r, 2000));
      }
    }
  } else {
    for (let i = 0; i < activity.segments.length; i++) {
      const segFile = path.join(segmentsDir, `seg_${String(i + 1).padStart(2, '0')}.png`);
      if (fs.existsSync(segFile)) {
        segmentPaths.push(segFile);
      } else {
        console.warn(`  ⚠ 段落 ${i + 1} 文件不存在，跳过`);
      }
    }
  }

  if (segmentPaths.length === 0) {
    console.error('\n✗ 没有可拼接的段落');
    process.exit(1);
  }

  // 标准化边框 + 裁剪边缘
  console.log(`\n→ 标准化边框...`);
  const borderConfig = activity.border || { cropEdge: 20, border: { top: 0, bottom: 0, left: 24, right: 24, color: '#E85454' } };
  const standardized = await standardizeAll(segmentPaths, borderConfig);
  console.log(`  ✓ ${standardized.length} 段已统一边框`);

  console.log(`\n→ 处理段落边缘...`);
  const trimmedBuffers = [];
  for (let i = 0; i < standardized.length; i++) {
    const seg = activity.segments[i];
    const trimTop = (i === 0) ? 0 : (seg.trimTop ?? activity.trimOverlap ?? 0);
    const trimBottom = (i === standardized.length - 1) ? 0 : (seg.trimBottom ?? activity.trimOverlap ?? 0);

    if (trimTop > 0 || trimBottom > 0) {
      const buf = await trimEdges(standardized[i], trimTop, trimBottom);
      trimmedBuffers.push(buf);
      console.log(`  段${i + 1}: 裁掉 top=${trimTop}px, bottom=${trimBottom}px`);
    } else {
      trimmedBuffers.push(standardized[i]);
    }
  }

  // 竖向拼接
  console.log(`\n→ 拼接 ${trimmedBuffers.length} 段...`);
  const longImagePath = path.join(outputBase, `${activity.name}_long.jpg`);
  await verticalConcat(trimmedBuffers, longImagePath);
  console.log(`  ✓ 长图已保存: ${longImagePath}`);

  // 切割
  if (!values['no-slice']) {
    const sliceHeight = activity.sliceHeight || 1088;
    console.log(`\n→ 按 ${sliceHeight}px 高度切割...`);
    const slicesDir = path.join(outputBase, 'slices');
    const slices = await sliceLongImage(longImagePath, sliceHeight, slicesDir, activity.name);
    console.log(`  ✓ 共切出 ${slices.length} 张，保存在 ${slicesDir}/`);
  }

  console.log(`\n=== 完成 ===\n`);
}

main().catch(err => {
  console.error(`\n✗ 错误: ${err.message}`);
  process.exit(1);
});
