// 活动海报模板配置
// 每个模板对应一种活动类型，包含参考图和 prompt 模板
export const templates = [
  // TODO: 等用户提供模板后补充
  // 示例结构:
  // {
  //   id: 'xinkexianxiang',
  //   name: '新课上线',
  //   referenceImages: ['input/参考图.png'],
  //   prompt: '根据参考图风格，生成一张活动海报...',
  //   width: 1080,
  //   height: 1080,
  // },
];

export function findTemplate(keyword) {
  const kw = keyword.toLowerCase();
  return templates.find(t => t.id === kw || t.name === keyword);
}
