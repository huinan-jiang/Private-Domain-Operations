/**
 * 售卖页模板 - 基于"售卖页切图"提炼的布局骨架
 *
 * 每个 segment 是一个函数，接收活动数据，返回 prompt + refs
 */

const STYLE_DESC = '红色/珊瑚色侧边框、黄色顶部装饰条纹、浅米色/浅黄色内容区域、白色圆角卡片、橙色强调色文字';

export default {
  id: 'sale-page',
  name: '售卖页模板',
  description: '适用于会员售卖类活动，5段结构：头图→优惠信息→加赠礼品→权益展示→活动规则',

  // 默认配置
  defaults: {
    quality: 'high',
    sliceHeight: 1088,
    trimOverlap: 0,
    // 边框标准化：裁掉AI生成的不统一边缘，加上精确一致的红色边框
    border: {
      cropEdge: 20,       // 先裁掉四周20px（去除AI生成的不规则边缘）
      border: {
        top: 0,           // 上方不加边框
        bottom: 0,        // 下方不加边框
        left: 24,         // 左侧24px红色边框
        right: 24,        // 右侧24px红色边框
        color: '#E85454', // 红色/珊瑚色，与售卖页参考图一致
      },
    },
  },

  // 模板段落定义
  segments: [
    // ====== 段1: 头图 ======
    {
      label: '头图',
      size: '1088x1344',
      ref: '/Users/kanyun/Downloads/售卖页切图/1.jpg',
      buildPrompt(data) {
        return `参考提供的图片的布局结构和设计风格，生成新的活动头图。
严格保持参考图的以下特征：
- 布局：顶部品牌logo → 主标题大字 → 副标题 → 中间红色展台上摆放商品 → 左下卡通猴子吉祥物 → 底部白色圆角时间条
- 配色：红色到粉色渐变背景、彩色纸屑装饰、烟花元素
- 风格：3D立体感、活泼喜庆

替换以下内容：
- 主标题："${data.title}"
- 副标题："${data.subtitle}"
- 活动时间条："${data.startDate} 00:00 - ${data.endDate} 24:00"
- 展台商品：${data.heroProducts || '词典笔 + 百科会员金卡 + ¥200优惠券'}
- 品牌logo保持"斑马百科"`;
      },
    },

    // ====== 段2: 福利一 - 价格优惠 ======
    {
      label: '福利一 - 价格优惠',
      size: '1088x1088',
      ref: '/Users/kanyun/Downloads/售卖页切图/2.jpg',
      buildPrompt(data) {
        const sku = data.skus[0]; // 主推SKU
        return `参考提供的图片的布局结构和设计风格，生成新版本。
严格保持参考图的以下特征：
- 布局：左上红色圆角标签 → 右侧红色大标题 → 截止时间文字 → 下方白色圆角边框价格卡片（左侧金色VIP徽章，右侧价格信息）
- 配色：${STYLE_DESC}
- 顶部有黄色装饰带、右上角有橙色V形logo

替换以下内容：
- 标签："福利一"
- 标题："${data.benefit1Title || '优惠立减 限时抢购'}"
- 截止时间："限时优惠截止：${data.deadline}"
- VIP卡名称："${sku.name}"
- 优惠价：${sku.price}元（红色大号数字）
- 原价：${sku.originalPrice}元
- 立减金额：${sku.originalPrice - sku.price}`;
      },
    },

    // ====== 段3: 福利二 - 实物加赠 ======
    {
      label: '福利二 - 实物加赠',
      size: '1088x1088',
      ref: '/Users/kanyun/Downloads/售卖页切图/3.jpg',
      buildPrompt(data) {
        const gift = data.physicalGift;
        return `参考提供的图片的布局结构和设计风格，生成新版本。
严格保持参考图的以下特征：
- 布局：左上红色标签 → 深色大标题 → 浅色产品展示卡片（内有产品名称+青绿色"限时加赠"徽章+商品图+底部商品名） → 金色/橙色渐变展示台面
- 配色：${STYLE_DESC}
- 卡片内为浅米色/浅黄色背景

替换以下内容：
- 标签："福利二"
- 标题："${data.benefit2Title || '购百科会员 享限时加赠'}"
- 卡片内文字："购【${data.skus[0].name}】"
- 展示商品：${gift.name}（${gift.description || ''}）
- 底部标注："${gift.name}"`;
      },
      // 如果有礼品素材图，动态添加
      buildRefs(data) {
        const refs = [this.ref];
        if (data.physicalGift.image) refs.push(data.physicalGift.image);
        return refs;
      },
    },

    // ====== 段4: 福利三 - 权益展示 ======
    {
      label: '福利三 - 权益展示',
      size: '1088x2048',
      ref: '/Users/kanyun/Downloads/售卖页切图/4.jpg',
      buildPrompt(data) {
        const benefits = data.benefits;
        const benefitList = benefits.map((b, i) => `    ${i + 1}. "${b.name}" - ${b.value}`).join('\n');
        return `参考提供的图片的布局结构和设计风格，生成新版本。
严格保持参考图的以下特征：
- 布局：左上红色标签 → 标题 → "买1得N"大号副标题 → 顶部主权益卡片 → 下方2列×3行网格小卡片展示各项权益
- 配色：${STYLE_DESC}，网格卡片为白色底+绿色标题条
- 每个权益小卡片有：绿色标题区、商品图标/图片、底部橙色价值标注

替换以下内容：
- 标签："福利三"
- 标题："${data.benefit3Title || '会员权益 知识大礼包'}"
- 副标题："买1得${benefits.length} 知识一次配齐"
- 主权益：畅看百科全站内容（超40+主题、20+英文百科、150+衍生内容）
- ${benefits.length}项网格权益：
${benefitList}`;
      },
    },

    // ====== 段5: 活动规则 ======
    {
      label: '活动规则',
      size: '1088x1344',
      ref: '/Users/kanyun/Downloads/售卖页切图/5.jpg',
      buildPrompt(data) {
        const rules = data.rules.map(r => `  • ${r.title}：${r.content}`).join('\n');
        return `参考提供的图片的布局结构和设计风格，生成新版本。
严格保持参考图的以下特征：
- 布局：顶部居中黄色圆角标签"活动规则" → 下方白色大圆角卡片 → 卡片内列表展示规则（每条有加粗橙色标题+灰色正文）
- 配色：红色/珊瑚色实底背景、黄色标签带装饰、白色卡片
- 卡片内文字排版整齐，标题和正文层级分明

替换以下内容：
- 规则列表：
${rules}`;
      },
    },
  ],
};
