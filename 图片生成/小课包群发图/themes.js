// 13个小课包主题配置
// 参考图1（小男孩）和参考图2（猴子）所有主题共用
export const characterImages = [
  'sample/input/1773286479576_be29ey.png',   // 参考图1: 小男孩
  'sample/input/1773286480121_ocik4x.png',   // 参考图2: 猴子
];

export const themes = [
  {
    id: 'mogu',
    name: '蘑菇',
    title: '奇异的蘑菇',
    subtitle: '山中精灵·有迹可循',
    referenceImage: 'sample/input/蘑菇-327.png',
    titleStyle: '大标题和副标题的背衬不要用大横条，要仿照参考图3的样式，大标题用蘑菇/自然造型的装饰底板，副标题用小巧的标签样式',
    scene: '蘑菇相关场景要多样化（蘑菇森林探险、雨后草地采蘑菇、蘑菇洞穴、蘑菇实验室观察、溪边蘑菇群落、树桩上的蘑菇等），不要每张都是巨大蘑菇或站在蘑菇上，蘑菇大小要自然合理，充满童话般的自然探索氛围',
  },
  {
    id: 'huoxing',
    name: '火星',
    title: '探秘火星',
    subtitle: '冲破红色星球迷雾',
    referenceImage: 'sample/input/火星-326.png',
    scene: '火星探险场景要多样化（红色沙漠、火星基地、陨石坑、火星峡谷、冰盖极地、火山地貌、太空站等），不要每张都是红色岩石山洞，科幻探险氛围',
  },
  {
    id: 'yueqiu',
    name: '月球',
    title: '探秘月球',
    subtitle: '认识月球，迈出探索宇宙的第一步',
    referenceImage: 'sample/input/小课包-探秘月球1.png',
    scene: '月球表面基地，银色太空舱和信号塔，UFO飞过深蓝色星空，科幻太空探索氛围',
  },
  {
    id: 'zhongbiao',
    name: '钟表',
    title: '钟表',
    subtitle: '不可思议的计时装置',
    referenceImage: 'sample/input/钟表-0410.png',
    scene: '奇幻的时间世界，各种精美的钟表计时装置，齿轮机械元素，场景可以多样化（工坊、博物馆、奇幻空间等），充满时间流逝的神秘感',
  },
  {
    id: 'shenshou',
    name: '建筑里的神兽',
    title: '建筑里的神兽',
    subtitle: '解密神兽故事与文化传承',
    referenceImage: 'sample/input/1775643891307_f8wcoc.png.jpeg',
    scene: '中国古代宫殿建筑群，金色琉璃瓦屋顶，石狮麒麟等神兽雕刻，祥云环绕，恢弘大气的中国传统建筑场景',
  },
  {
    id: 'youdu',
    name: '有毒生物',
    title: '有毒生物',
    subtitle: '独特生存之道',
    referenceImage: 'sample/input/小课包-有毒生物1.jpg',
    scene: '展示不同有毒生物，不要只有蛇，生物与环境搭配合理，人物遇到危险生物要表现出害怕',
  },
  {
    id: 'weizhuang',
    name: '伪装大师',
    title: '伪装大师',
    subtitle: '揭秘动植物隐身术',
    referenceImage: 'sample/input/小课包-伪装大师1.png',
    scene: '展示不同伪装生物（枯叶蝶、拟态章鱼、竹节虫、花螳螂、叶海龙、雪兔、北极狐、尺蠖、枯叶龟、兰花螳螂等，不要变色龙），生物与环境搭配合理',
  },
  {
    id: 'feizhou',
    name: '非洲动物',
    title: '非洲动物',
    subtitle: '自然巨幕 生命交响',
    referenceImage: 'sample/input/非洲动物-414.png',
    scene: '非洲动物场景要多样化（河马水塘、狮群捕猎、猎豹奔跑、斑马迁徙、犀牛泥浴、火烈鸟湖泊、鳄鱼河岸、大猩猩丛林等），不要每张都是大象长颈鹿鸵鸟日落草原，动物和环境搭配合理',
  },
  {
    id: 'gugong',
    name: '故宫',
    title: '故宫',
    subtitle: '探秘紫禁城的秘密',
    referenceImage: 'sample/input/故宫.png',
    scene: '故宫场景要多样化（太和殿广场、御花园、角楼雪景、九龙壁、乾清宫内部、金水桥、宫墙红门、藻井天花等），不要每张都是正面大殿，展现紫禁城的宏伟与细节之美',
  },
  {
    id: 'dunhuang',
    name: '敦煌',
    title: '敦煌',
    subtitle: '探秘丝路瑰宝',
    referenceImage: 'sample/input/小课包-敦煌1.png',
    scene: '敦煌莫高窟石窟群，彩色飞天壁画，九色鹿，丝绸之路沙漠戈壁背景，充满丝路文化的神秘与瑰丽',
  },
  {
    id: 'qianbi',
    name: '钱币',
    title: '钱币',
    subtitle: '培养孩子对钱的基本认识',
    referenceImage: 'sample/input/钱币-0403.jpg',
    scene: '钱币相关场景多样化（金库、银行、古代钱庄、铸币工坊、宝藏洞穴等），不要加"百科Mini"或其他额外文字',
  },
  {
    id: 'sida',
    name: '四大发明',
    title: '四大发明',
    subtitle: '助力孩子科学技术启蒙',
    referenceImage: 'sample/input/四大发明-404.png',
    scene: '四大发明场景要多样化（造纸术工坊、活字印刷排版、火药炼丹/烟花、指南针航海探索等），不要每张都是印刷术，3张图分别展示不同的发明，充满中国古代科技与文化的氛围',
  },
  {
    id: 'jidi',
    name: '极地动物',
    title: '极地动物',
    subtitle: '不止企鹅和北极熊',
    referenceImage: 'sample/input/极地动物-323.png',
    scene: '南北极冰川海洋，极地动物多样化（海豹、海象、北极狐、雪鸮、鲸鱼等，不要只有企鹅和北极熊），北极光照耀，壮观的极地自然景观',
  },
  {
    id: 'guobao',
    name: '国宝动物',
    title: '国宝动物',
    subtitle: '认识中国珍稀动物朋友',
    referenceImage: 'sample/input/非洲动物-414.png',
    scene: '中国自然保护区里的国宝动物场景要多样化（竹林里的大熊猫、山林中的金丝猴、湿地中的朱鹮、高山岩壁上的雪豹、森林里的东北虎等），突出中国自然环境和珍稀动物保护，不要每张都只有熊猫，不要把不同动物放在不合理的环境中',
  },
  {
    id: 'sichouzhilu',
    name: '丝绸之路',
    title: '丝绸之路',
    subtitle: '穿越千年的商贸之旅',
    referenceImage: 'sample/input/小课包-敦煌1.png',
    scene: '丝绸之路场景要多样化（沙漠驼队与商旅、绿洲集市、古城城门、商人交换丝绸与香料、雪山峡谷古道、不同文明的建筑与服饰交流等），突出古代交通与文化交流，不要每张都是敦煌壁画或单一骆驼队',
  },
  {
    id: 'changjiang',
    name: '长江黄河',
    title: '长江黄河',
    subtitle: '探秘中华文明发源地',
    referenceImage: 'sample/input/长江黄河-324.jpg',
    scene: '黄河峡谷壮丽景观，湍急河水奔涌，黄土高原悬崖峭壁，栈道蜿蜒，充满中华大好河山的壮美',
  },
];

// 通过id或名称查找主题
export function findTheme(keyword) {
  const kw = keyword.toLowerCase();
  return themes.find(t => t.id === kw || t.name === keyword);
}
