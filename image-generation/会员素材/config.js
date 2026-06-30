export default {
  modai: {
    apiKey: 'YOUR_MODAI_API_KEY',
    baseUrl: 'https://conan-modai-studio.example.com/conan-modai-studio/api/web/ai/doubao',
    uploadUrl: 'https://conan-modai-studio.example.com/conan-modai-studio/api/canvas/upload-file',
    cookie: process.env.COOKIE || 'YOUR_COOKIE_HERE',
  },
  // 群发参考图（小男孩+猴子）
  characterImages: [
    '../小课包群发图/sample/input/1773286479576_be29ey.png',   // 小男孩
    '../小课包群发图/sample/input/1773286480121_ocik4x.png',   // 猴子
  ],
  // 朋友圈参考图（用实际朋友圈样例）
  pyqRefImages: [
    './emon/素材/朋友圈/522朋友圈.jpg',
  ],
  // 群发图配置
  qunfa: {
    width: 2600,
    height: 2080,
    model: 'doubao-seedream-4.5',
  },
  // 朋友圈图配置
  pengyouquan: {
    width: 2048,
    height: 3072,
    model: 'doubao-seedream-4.5',
  },
  // 默认生成数量
  defaultMaxImages: 3,
  // 输出目录
  outputDir: './output',
};
