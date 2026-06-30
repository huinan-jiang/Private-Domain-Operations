export default {
  modai: {
    apiKey: 'YOUR_MODAI_API_KEY',
    baseUrl: 'https://conan-modai-studio.example.com/conan-modai-studio/api/web/ai/doubao',
    uploadUrl: 'https://conan-modai-studio.example.com/conan-modai-studio/api/canvas/upload-file',
    cookie: process.env.COOKIE || 'YOUR_COOKIE_HERE',,
  },
  // 默认图片尺寸 (5:4 比例，与参考图一致)
  defaultWidth: 2600,
  defaultHeight: 2080,
  // 默认生成数量
  defaultMaxImages: 5,
  // 默认模型
  defaultModel: 'doubao-seedream-4.5',
  // 输出目录
  outputDir: './output',
  tempDir: './temp',
};
