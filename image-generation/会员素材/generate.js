#!/usr/bin/env node
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { parseArgs } from 'node:util';
import { imageToImage, uploadFiles } from './lib/modai-api.js';
import { downloadImage, ensureDir } from './lib/utils.js';
import config from './config.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const usage = `
用法: node generate.js [选项]

选项:
  --type, -t        素材类型: qunfa(群发) 或 pyq(朋友圈)（必填）
  --start, -s       起始日期 MMDD（必填，如 0519）
  --days, -d        生成天数（默认 7）
  --count, -n       每天生成候选数量（默认 3）
  --ref, -r         额外参考图路径，可多次指定
  --model, -m       模型名称（默认 doubao-seedream-4.5）
  --no-download     不下载图片，仅输出URL
  --help            显示帮助

示例:
  node generate.js -t qunfa -s 0519 -d 7
  node generate.js -t pyq -s 0519 -d 7 -n 5
  node generate.js -t qunfa -s 0519 -d 7 -r ./ref/extra.png
`;

const { values } = parseArgs({
  options: {
    type:     { type: 'string',  short: 't' },
    start:    { type: 'string',  short: 's' },
    days:     { type: 'string',  short: 'd' },
    count:    { type: 'string',  short: 'n' },
    ref:      { type: 'string',  short: 'r', multiple: true },
    model:    { type: 'string',  short: 'm' },
    download: { type: 'boolean', default: true },
    help:     { type: 'boolean' },
  },
  strict: false,
});

if (values.help || !values.type || !values.start) {
  console.log(usage);
  process.exit(0);
}

if (!['qunfa', 'pyq'].includes(values.type)) {
  console.error('错误: --type 必须是 qunfa 或 pyq');
  process.exit(1);
}

if (!/^\d{4}$/.test(values.start)) {
  console.error('错误: --start 格式必须是 MMDD（如 0519）');
  process.exit(1);
}

const type = values.type;
const startMonth = parseInt(values.start.slice(0, 2));
const startDay = parseInt(values.start.slice(2, 4));
const days = parseInt(values.days) || 7;
const count = parseInt(values.count) || config.defaultMaxImages;
const model = values.model || config[type === 'qunfa' ? 'qunfa' : 'pengyouquan'].model;

// 场景池 — 每天随机选一个不重复的场景
const scenes = [
  '春天的公园，樱花树下',
  '海边沙滩，蓝天白云',
  '古代宫殿庭院，红墙金瓦',
  '竹林小径，阳光透过竹叶',
  '热气球飞行，云朵之上',
  '游乐园摩天轮前',
  '雪山脚下的温泉',
  '江南水乡，小桥流水',
  '太空空间站，星球背景',
  '恐龙博物馆，巨大化石',
  '海底世界，珊瑚和鱼群',
  '秋天枫叶林，红黄交错',
  '古埃及金字塔前',
  '北极冰川，极光背景',
  '热带雨林，瀑布飞流',
  '日本富士山，春天樱花',
  '欧洲中世纪城堡',
  '中国长城，晴朗天空',
  '非洲大草原，夕阳',
  '月球表面，地球在天空',
  '深海潜水艇旁，水母飘浮',
  '糖果工厂，彩色甜品',
  '恐龙时代丛林，翼龙飞过',
  '北京天坛，蓝天',
  '火山口，岩浆流动',
  '冰雪城堡，极光闪耀',
  '森林树屋，萤火虫',
  '西藏布达拉宫，蓝天白云',
  '大漠丝绸之路，骆驼队',
  '深海珊瑚宫殿',
];

// 群发图 prompt 模板
function buildQunfaPrompt(scene) {
  return `【最高优先级】每张图必须包含以下固定文字元素，一字不改：大标题"新人首月59元"、副标题"连续包月首月直降50元"、按钮"点我开通"。不要生成其他文字。

生成${count}张图片。大标题居中顶部，字体大且醒目，有装饰效果。副标题在大标题下方，字号较小。底部居中有红色圆角按钮"点我开通"。背景场景：${scene}。人物和猴子在画面中互动，姿态自然活泼。人物和猴的形象只参考参考图1和参考图2。猴子是黄色方脸大耳朵卡通造型，衣服外形不变，手脚完整不变形。人和猴要分开不要贴在一起。${count}张图之间动作、站位要有明显区别。(seed:${Date.now()})`;
}

// 朋友圈图 prompt 模板
function buildPyqPrompt(scene) {
  return `生成${count}张竖版海报背景图（2:3比例）。

要求：
1. 顶部居中有两行大标题文字："会员首月59元"和"畅看百科全部主题"，文字风格为棕色填充+白色粗描边的立体卡通字体，醒目突出
2. 背景场景：${scene}，色调鲜艳明亮，适合儿童教育产品
3. 画面中下部分要留出足够空间（不要有复杂的前景物体），因为后期会合成其他元素上去
4. 【重要】不要画任何卡通人物、角色、动物、猴子、卡片、二维码、礼物盒等前景元素，只要纯场景背景+顶部文字

${count}张图之间背景角度和构图要有区别。(seed:${Date.now()})`;
}

// 生成日期列表
function generateDates(month, day, count) {
  const dates = [];
  const daysInMonth = [0, 31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  let m = month, d = day;
  for (let i = 0; i < count; i++) {
    dates.push(`${String(m).padStart(2, '0')}${String(d).padStart(2, '0')}`);
    d++;
    if (d > daysInMonth[m]) {
      d = 1;
      m++;
      if (m > 12) m = 1;
    }
  }
  return dates;
}

// 缓存已上传的文件 URL
const uploadCache = new Map();

async function uploadWithCache(filePaths) {
  const urls = [];
  const toUpload = [];
  const toUploadIdx = [];

  for (let i = 0; i < filePaths.length; i++) {
    const fp = filePaths[i];
    if (uploadCache.has(fp)) {
      urls[i] = uploadCache.get(fp);
    } else {
      toUpload.push(fp);
      toUploadIdx.push(i);
    }
  }

  if (toUpload.length > 0) {
    const newUrls = await uploadFiles(toUpload);
    for (let j = 0; j < toUpload.length; j++) {
      uploadCache.set(toUpload[j], newUrls[j]);
      urls[toUploadIdx[j]] = newUrls[j];
    }
  }

  return urls;
}

async function generateForDate(date, sceneText, typeConfig) {
  const { width, height } = typeConfig;
  const prompt = type === 'qunfa' ? buildQunfaPrompt(sceneText) : buildPyqPrompt(sceneText);

  // 组装参考图（朋友圈不传参考图，只靠prompt生成纯背景）
  const localPaths = [];
  if (type !== 'pyq') {
    localPaths.push(...config.characterImages.map(p => path.resolve(__dirname, p)));
  }
  if (values.ref) {
    for (const r of values.ref) {
      localPaths.push(path.resolve(r));
    }
  }

  // 上传参考图
  let inputFileUrls = [];
  if (localPaths.length > 0) {
    console.log('→ 上传参考图...');
    inputFileUrls = await uploadWithCache(localPaths);
  } else {
    console.log('→ 无参考图，纯文生图模式');
  }

  // 调用API
  const imageUrls = await imageToImage({
    prompt,
    inputFileUrls,
    width,
    height,
    maxImages: count,
    model,
  });

  if (imageUrls.length === 0) {
    console.log(`  ⚠ ${date}: 没有生成任何图片`);
    return { date, count: 0, files: [] };
  }

  // 下载
  if (values.download !== false) {
    const outputDir = path.join(config.outputDir, type, date);
    ensureDir(outputDir);

    const savedFiles = [];
    for (let i = 0; i < imageUrls.length; i++) {
      const filename = type === 'qunfa'
        ? `59元小程序${date}_${i + 1}.jpg`
        : `${date}朋友圈_${i + 1}.jpg`;
      const outputPath = path.join(outputDir, filename);
      await downloadImage(imageUrls[i], outputPath);
      console.log(`  ✓ ${filename}`);
      savedFiles.push(outputPath);
    }

    console.log(`  → 已保存到 ${outputDir}/`);
    return { date, count: savedFiles.length, files: savedFiles };
  } else {
    imageUrls.forEach((url, i) => console.log(`  ${i + 1}. ${url}`));
    return { date, count: imageUrls.length, files: [] };
  }
}

async function main() {
  const typeLabel = type === 'qunfa' ? '群发图' : '朋友圈图';
  const typeConfig = type === 'qunfa' ? config.qunfa : config.pengyouquan;
  const dates = generateDates(startMonth, startDay, days);

  console.log(`=== 会员${typeLabel}批量生成 ===`);
  console.log(`日期范围: ${dates[0]} ~ ${dates[dates.length - 1]}（${days}天）`);
  console.log(`尺寸: ${typeConfig.width}x${typeConfig.height}，每天${count}张候选\n`);

  // 打乱场景池，取前 days 个
  const shuffled = [...scenes].sort(() => Math.random() - 0.5);
  const selectedScenes = shuffled.slice(0, days);

  const results = [];
  for (let i = 0; i < dates.length; i++) {
    const date = dates[i];
    const scene = selectedScenes[i];
    console.log(`\n${'='.repeat(50)}`);
    console.log(`${date} — 场景: ${scene}`);
    console.log(`${'='.repeat(50)}\n`);

    try {
      const result = await generateForDate(date, scene, typeConfig);
      results.push(result);
    } catch (err) {
      console.error(`\n✗ ${date} 生成失败: ${err.message}`);
      results.push({ date, count: 0, error: err.message });
    }
  }

  // 汇总
  console.log(`\n${'='.repeat(50)}`);
  console.log(`=== 生成汇总 ===\n`);
  for (const r of results) {
    const status = r.error ? `✗ 失败: ${r.error}` : `✓ ${r.count}张`;
    console.log(`  ${r.date}  ${status}`);
  }

  const total = results.reduce((s, r) => s + r.count, 0);
  const failed = results.filter(r => r.error).length;
  console.log(`\n总计: ${total}张图片，${failed}个失败`);
}

main().catch(err => {
  console.error(`\n✗ 错误: ${err.message}`);
  process.exit(1);
});
