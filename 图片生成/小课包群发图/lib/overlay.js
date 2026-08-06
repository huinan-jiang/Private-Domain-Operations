import sharp from 'sharp';

/**
 * 在图片上叠加小标题（胶囊形半透明底板 + 白色文字）
 * @param {string} imagePath - 图片路径
 * @param {string} subtitle - 小标题文字
 * @param {string} outputPath - 输出路径
 */
export async function overlaySubtitle(imagePath, subtitle, outputPath) {
  const image = sharp(imagePath);
  const metadata = await image.metadata();
  const w = metadata.width;
  const h = metadata.height;

  // 小标题位置：大标题下方，图片上半部分约 40% 的位置
  const fontSize = Math.round(w * 0.028);
  const textY = Math.round(h * 0.40);
  const pillPadX = Math.round(fontSize * 1.5);
  const pillPadY = Math.round(fontSize * 0.6);
  const pillWidth = subtitle.length * fontSize + pillPadX * 2;
  const pillHeight = fontSize + pillPadY * 2;
  const pillX = Math.round((w - pillWidth) / 2);
  const pillRadius = Math.round(pillHeight / 2);

  const svgOverlay = `
    <svg width="${w}" height="${h}">
      <defs>
        <filter id="shadow" x="-10%" y="-10%" width="120%" height="120%">
          <feDropShadow dx="0" dy="2" stdDeviation="4" flood-color="rgba(0,0,0,0.5)"/>
        </filter>
      </defs>
      <rect x="${pillX}" y="${textY - pillPadY}" width="${pillWidth}" height="${pillHeight}" rx="${pillRadius}" ry="${pillRadius}" fill="rgba(0,0,0,0.45)" filter="url(#shadow)"/>
      <text x="${w / 2}" y="${textY + fontSize * 0.75}" font-family="PingFang SC, Heiti SC, Microsoft YaHei, sans-serif" font-size="${fontSize}" fill="white" text-anchor="middle" font-weight="bold">${subtitle}</text>
    </svg>
  `;

  await image
    .composite([{
      input: Buffer.from(svgOverlay),
      top: 0,
      left: 0,
    }])
    .toFile(outputPath);
}
