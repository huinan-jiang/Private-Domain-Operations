/**
 * 活动配置模板
 *
 * 每月大促时复制此文件，填入新活动的信息即可
 * 运行: node generate-long.js --config activities/你的活动.js
 */
export default {
  // ===== 基础信息 =====
  name: '活动名称',           // 同时作为输出文件夹名

  // ===== 风格控制 =====
  // 全局风格参考图（每一段都会传入，保持风格一致）
  styleRef: [
    // 'sample/新课_01.jpg',   // 本地文件
    // 'https://oss.xxx.com/style.jpg',  // 或 OSS URL
  ],

  // 全局 prompt 前后缀（每段的 prompt 会自动拼接）
  promptPrefix: '请生成一张手机端活动海报的一个段落区块。风格要求：...',
  promptSuffix: '重要：图片顶部和底部各保留40像素纯色边框，确保无内容延伸到边缘。',

  // ===== 尺寸与输出 =====
  defaultSize: '1088x1344',   // 默认每段尺寸（16倍数，比例≤3:1）
  trimOverlap: 40,            // 拼接时每段上下裁掉的纯色边距
  sliceHeight: 1088,          // 最终切割高度（每张输出图的高度）
  quality: 'high',            // low / medium / high
  outputDir: './output',

  // ===== 段落列表 =====
  segments: [
    {
      label: '头图',          // 段落名称（仅用于日志）
      size: '1088x1344',     // 可覆盖 defaultSize
      trimTop: 0,            // 可覆盖全局 trimOverlap（第一段通常不裁顶部）
      trimBottom: 40,
      refs: [
        // 本段额外的参考图（如礼品素材）
        // 'input/词典笔.png',
      ],
      prompt: '描述这一段需要生成什么内容...',
    },
    {
      label: '商品卡片',
      size: '1088x1088',
      refs: ['input/商品图.png'],
      prompt: '描述...',
    },
    // ... 更多段落
  ],
};
