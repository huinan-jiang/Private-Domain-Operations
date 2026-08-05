/**
 * 海报段落合成器
 *
 * 用代码精确控制布局、背景、边框、文字，
 * AI 生成的商品图只作为素材合成到指定位置
 */
import sharp from 'sharp';
import fs from 'fs';
import path from 'path';

// ===== 颜色常量 =====
const COLORS = {
  red: '#E85454',
  orange: '#F5A623',
  darkOrange: '#E8810C',
  yellow: '#FFD84D',
  lightYellow: '#FFF8E1',
  cream: '#FFFDF5',
  white: '#FFFFFF',
  darkBrown: '#3D2200',
  gray: '#666666',
  lightGray: '#999999',
  green: '#4CD964',
  greenGradientStart: '#00D2A0',
  greenGradientEnd: '#7ED321',
};

// ===== 辅助函数 =====

function hexToRgba(hex, alpha = 1) {
  const h = hex.replace('#', '');
  const r = parseInt(h.substring(0, 2), 16);
  const g = parseInt(h.substring(2, 4), 16);
  const b = parseInt(h.substring(4, 6), 16);
  return `rgba(${r},${g},${b},${alpha})`;
}

function escapeXml(str) {
  return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/**
 * 创建 SVG 文字图层
 */
function createTextSvg(width, height, elements) {
  let svgContent = '';
  for (const el of elements) {
    const {
      text, x, y, fontSize = 32, fontWeight = 'normal',
      fill = COLORS.darkBrown, fontFamily = 'PingFang SC, STHeiti, sans-serif',
      textAnchor = 'start', maxWidth,
    } = el;

    const escapedText = escapeXml(text);
    const weightAttr = fontWeight === 'bold' ? 'font-weight="bold"' : '';
    const anchorAttr = textAnchor !== 'start' ? `text-anchor="${textAnchor}"` : '';

    svgContent += `<text x="${x}" y="${y}" font-size="${fontSize}" ${weightAttr} fill="${fill}" font-family="${fontFamily}" ${anchorAttr}>${escapedText}</text>\n`;
  }

  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">${svgContent}</svg>`);
}

/**
 * 创建圆角矩形 SVG
 */
function createRoundedRect(width, height, { fill = COLORS.white, rx = 20, stroke, strokeWidth = 2 }) {
  let strokeAttr = '';
  if (stroke) strokeAttr = `stroke="${stroke}" stroke-width="${strokeWidth}"`;
  return Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
      <rect x="${strokeWidth}" y="${strokeWidth}" width="${width - strokeWidth * 2}" height="${height - strokeWidth * 2}" rx="${rx}" fill="${fill}" ${strokeAttr}/>
    </svg>`
  );
}

/**
 * 创建标签（福利一、福利二...）
 */
function createTag(text, { width = 120, height = 44, bgColor = COLORS.red, textColor = COLORS.white, fontSize = 24 } = {}) {
  return Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
      <rect x="0" y="0" width="${width}" height="${height}" rx="8" fill="${bgColor}"/>
      <text x="${width / 2}" y="${height / 2 + fontSize / 3}" font-size="${fontSize}" font-weight="bold" fill="${textColor}" text-anchor="middle" font-family="PingFang SC, STHeiti, sans-serif">${escapeXml(text)}</text>
    </svg>`
  );
}

// ===== 段落合成函数 =====

/**
 * 合成头图段落
 */
export async function composeHeader(data, productImage) {
  const W = 1088, H = 1344;

  // 1. 红色渐变背景
  const bg = await sharp({
    create: { width: W, height: H, channels: 4, background: { r: 232, g: 84, b: 84, alpha: 1 } },
  }).png().toBuffer();

  const composites = [];

  // 2. 文字图层
  const textSvg = createTextSvg(W, H, [
    { text: '斑马百科', x: 100, y: 70, fontSize: 32, fill: COLORS.white, fontWeight: 'bold' },
    { text: data.title, x: W / 2, y: 280, fontSize: 88, fill: COLORS.white, fontWeight: 'bold', textAnchor: 'middle' },
    { text: data.subtitle, x: W / 2, y: 380, fontSize: 36, fill: COLORS.white, textAnchor: 'middle' },
    { text: `${data.startDate} 00:00 - ${data.endDate} 24:00`, x: W / 2, y: H - 80, fontSize: 28, fill: COLORS.darkBrown, textAnchor: 'middle' },
  ]);
  composites.push({ input: textSvg, top: 0, left: 0 });

  // 3. 底部时间条背景
  const timeBar = createRoundedRect(800, 60, { fill: COLORS.white, rx: 30 });
  composites.push({ input: timeBar, top: H - 110, left: (W - 800) / 2 });

  // 4. 商品图（AI 生成的素材）
  if (productImage) {
    const prodBuf = Buffer.isBuffer(productImage) ? productImage : fs.readFileSync(productImage);
    const resized = await sharp(prodBuf).resize({ width: 600, height: 500, fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toBuffer();
    composites.push({ input: resized, top: 450, left: (W - 600) / 2 });
  }

  return sharp(bg).composite(composites).png().toBuffer();
}

/**
 * 合成福利一（价格优惠）段落
 */
export async function composeBenefit1(data) {
  const W = 1088, H = 1088;
  const sku = data.skus[0];

  // 背景：红色边框 + 白色内容区
  const bg = await sharp({
    create: { width: W, height: H, channels: 4, background: { r: 232, g: 84, b: 84, alpha: 1 } },
  }).png().toBuffer();

  const composites = [];

  // 内容区白色圆角卡片
  const innerCard = createRoundedRect(W - 48, H - 48, { fill: COLORS.cream, rx: 24 });
  composites.push({ input: innerCard, top: 24, left: 24 });

  // 黄色顶部装饰条
  const yellowBar = createRoundedRect(W - 48, 120, { fill: COLORS.yellow, rx: 24 });
  composites.push({ input: yellowBar, top: 24, left: 24 });

  // 标签
  const tag = createTag('福利一');
  composites.push({ input: tag, top: 170, left: 60 });

  // 价格卡片
  const priceCard = createRoundedRect(900, 360, { fill: COLORS.white, rx: 16, stroke: COLORS.orange, strokeWidth: 2 });
  composites.push({ input: priceCard, top: 580, left: (W - 900) / 2 });

  // 文字
  const textSvg = createTextSvg(W, H, [
    { text: data.benefit1Title || '优惠立减 限时抢购', x: 200, y: 210, fontSize: 44, fill: COLORS.red, fontWeight: 'bold' },
    { text: `限时优惠截止：${data.deadline}`, x: W / 2, y: 480, fontSize: 30, fill: COLORS.darkBrown, textAnchor: 'middle' },
    { text: sku.name, x: 220, y: 780, fontSize: 48, fill: COLORS.darkBrown, fontWeight: 'bold' },
    { text: '当前优惠价：', x: 520, y: 720, fontSize: 28, fill: COLORS.gray },
    { text: `${sku.price}`, x: 650, y: 810, fontSize: 96, fill: COLORS.orange, fontWeight: 'bold' },
    { text: '元', x: 880, y: 810, fontSize: 36, fill: COLORS.orange },
    { text: `原价${sku.originalPrice}元`, x: 520, y: 880, fontSize: 26, fill: COLORS.lightGray },
    { text: `立减${sku.originalPrice - sku.price}`, x: 720, y: 880, fontSize: 26, fill: COLORS.red, fontWeight: 'bold' },
  ]);
  composites.push({ input: textSvg, top: 0, left: 0 });

  return sharp(bg).composite(composites).png().toBuffer();
}

/**
 * 合成福利二（实物加赠）段落
 */
export async function composeBenefit2(data, giftImage) {
  const W = 1088, H = 1088;
  const gift = data.physicalGift;

  // 背景
  const bg = await sharp({
    create: { width: W, height: H, channels: 4, background: { r: 232, g: 84, b: 84, alpha: 1 } },
  }).png().toBuffer();

  const composites = [];

  // 内容区
  const innerCard = createRoundedRect(W - 48, H - 48, { fill: COLORS.cream, rx: 24 });
  composites.push({ input: innerCard, top: 24, left: 24 });

  // 黄色顶栏
  const yellowBar = createRoundedRect(W - 48, 120, { fill: COLORS.yellow, rx: 24 });
  composites.push({ input: yellowBar, top: 24, left: 24 });

  // 标签
  const tag = createTag('福利二');
  composites.push({ input: tag, top: 170, left: 60 });

  // 产品展示卡片
  const prodCard = createRoundedRect(800, 580, { fill: COLORS.lightYellow, rx: 16 });
  composites.push({ input: prodCard, top: 320, left: (W - 800) / 2 });

  // 文字
  const textSvg = createTextSvg(W, H, [
    { text: data.benefit2Title || '购百科会员 享限时加赠', x: 200, y: 210, fontSize: 44, fill: COLORS.darkBrown, fontWeight: 'bold' },
    { text: `购【${data.skus[0].name}】`, x: W / 2, y: 380, fontSize: 30, fill: COLORS.darkBrown, textAnchor: 'middle' },
    { text: gift.name, x: W / 2, y: H - 100, fontSize: 36, fill: COLORS.darkBrown, fontWeight: 'bold', textAnchor: 'middle' },
  ]);
  composites.push({ input: textSvg, top: 0, left: 0 });

  // 礼品图
  if (giftImage) {
    const giftBuf = Buffer.isBuffer(giftImage) ? giftImage : fs.readFileSync(giftImage);
    const resized = await sharp(giftBuf).resize({ width: 500, height: 400, fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toBuffer();
    composites.push({ input: resized, top: 430, left: (W - 500) / 2 });
  }

  // 限时加赠标签
  const badge = createTag('限时\n加赠', { width: 80, height: 80, bgColor: '#4CD964', fontSize: 18 });
  composites.push({ input: badge, top: 450, left: 180 });

  return sharp(bg).composite(composites).png().toBuffer();
}

/**
 * 合成福利三（权益展示）段落
 */
export async function composeBenefit3(data) {
  const W = 1088, H = 2048;
  const benefits = data.benefits;

  // 背景
  const bg = await sharp({
    create: { width: W, height: H, channels: 4, background: { r: 232, g: 84, b: 84, alpha: 1 } },
  }).png().toBuffer();

  const composites = [];

  // 内容区
  const innerCard = createRoundedRect(W - 48, H - 48, { fill: COLORS.cream, rx: 24 });
  composites.push({ input: innerCard, top: 24, left: 24 });

  // 黄色顶栏
  const yellowBar = createRoundedRect(W - 48, 120, { fill: COLORS.yellow, rx: 24 });
  composites.push({ input: yellowBar, top: 24, left: 24 });

  // 标签
  const tag = createTag('福利三');
  composites.push({ input: tag, top: 170, left: 60 });

  // 权益网格卡片（2列 x 3行）
  const cardW = 450, cardH = 260, gap = 30;
  const gridStartX = (W - cardW * 2 - gap) / 2;
  const gridStartY = 600;

  for (let i = 0; i < Math.min(benefits.length, 6); i++) {
    const col = i % 2;
    const row = Math.floor(i / 2);
    const x = gridStartX + col * (cardW + gap);
    const y = gridStartY + row * (cardH + gap);

    // 小卡片
    const card = createRoundedRect(cardW, cardH, { fill: COLORS.white, rx: 12 });
    composites.push({ input: card, top: y, left: x });

    // 绿色标题条
    const titleBar = createRoundedRect(cardW, 50, { fill: '#4CD964', rx: 12 });
    composites.push({ input: titleBar, top: y, left: x });

    // 卡片内文字
    const cardText = createTextSvg(cardW, cardH, [
      { text: benefits[i].name, x: cardW / 2, y: 35, fontSize: 22, fill: COLORS.white, fontWeight: 'bold', textAnchor: 'middle' },
      { text: benefits[i].value, x: cardW / 2, y: cardH - 30, fontSize: 22, fill: COLORS.orange, fontWeight: 'bold', textAnchor: 'middle' },
    ]);
    composites.push({ input: cardText, top: y, left: x });
  }

  // 文字
  const textSvg = createTextSvg(W, H, [
    { text: data.benefit3Title || '会员权益 知识大礼包', x: 200, y: 210, fontSize: 44, fill: COLORS.darkBrown, fontWeight: 'bold' },
    { text: '买', x: 280, y: 450, fontSize: 48, fill: COLORS.darkBrown },
    { text: '1', x: 340, y: 450, fontSize: 64, fill: COLORS.orange, fontWeight: 'bold' },
    { text: `得${benefits.length}`, x: 400, y: 450, fontSize: 64, fill: COLORS.orange, fontWeight: 'bold' },
    { text: '知识一次配齐', x: 530, y: 450, fontSize: 48, fill: COLORS.darkBrown },
  ]);
  composites.push({ input: textSvg, top: 0, left: 0 });

  return sharp(bg).composite(composites).png().toBuffer();
}

/**
 * 合成活动规则段落
 */
export async function composeRules(data) {
  const W = 1088, H = 1344;

  // 背景
  const bg = await sharp({
    create: { width: W, height: H, channels: 4, background: { r: 232, g: 84, b: 84, alpha: 1 } },
  }).png().toBuffer();

  const composites = [];

  // 白色内容卡片
  const card = createRoundedRect(W - 100, H - 200, { fill: COLORS.white, rx: 24 });
  composites.push({ input: card, top: 150, left: 50 });

  // 黄色标签"活动规则"
  const titleTag = createRoundedRect(240, 60, { fill: COLORS.yellow, rx: 12 });
  composites.push({ input: titleTag, top: 60, left: (W - 240) / 2 });

  // 标题文字
  const titleSvg = createTextSvg(W, 100, [
    { text: '活动规则', x: W / 2, y: 70, fontSize: 36, fill: COLORS.darkBrown, fontWeight: 'bold', textAnchor: 'middle' },
  ]);
  composites.push({ input: titleSvg, top: 30, left: 0 });

  // 规则列表文字
  const ruleElements = [];
  let yPos = 250;
  for (const rule of data.rules) {
    ruleElements.push({ text: `• ${rule.title}：`, x: 100, y: yPos, fontSize: 30, fill: COLORS.orange, fontWeight: 'bold' });
    yPos += 50;

    // 正文可能较长，简单截断处理
    const content = rule.content;
    const maxCharsPerLine = 22;
    const lines = [];
    for (let i = 0; i < content.length; i += maxCharsPerLine) {
      lines.push(content.substring(i, i + maxCharsPerLine));
    }
    for (const line of lines) {
      ruleElements.push({ text: line, x: 120, y: yPos, fontSize: 26, fill: COLORS.gray });
      yPos += 42;
    }
    yPos += 20;
  }

  const rulesSvg = createTextSvg(W, H, ruleElements);
  composites.push({ input: rulesSvg, top: 0, left: 0 });

  return sharp(bg).composite(composites).png().toBuffer();
}
