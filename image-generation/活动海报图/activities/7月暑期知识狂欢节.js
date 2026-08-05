/**
 * 7月暑期知识狂欢节 - 活动数据
 *
 * 每月只需要改这个文件里的数据，模板布局自动套用
 */
export default {
  // ===== 使用哪个模板 =====
  template: '售卖页',

  // ===== 活动基础信息 =====
  name: '7月暑期知识狂欢节',
  title: '暑期知识狂欢节',
  subtitle: '暑假充电 · 福利不停',
  startDate: '7月1日',
  endDate: '7月31日',
  deadline: '2026年7月31日 23:59',

  // ===== 头图展台商品描述 =====
  heroProducts: '一支白色智能词典笔 + 金色百科会员卡 + 橙色¥200优惠券',

  // ===== SKU 信息（福利一用第一个） =====
  skus: [
    { name: '1年卡VIP', price: 899, originalPrice: 1099 },
    { name: '2年卡VIP', price: 1699, originalPrice: 2099 },
    { name: '3年卡VIP', price: 1999, originalPrice: 3099 },
  ],

  // ===== 福利二 - 实物赠品 =====
  physicalGift: {
    name: '词典笔',
    description: '白色智能词典笔，两支交叉摆放展示',
    image: null, // 赠品素材图路径，如 '/Users/kanyun/Downloads/词典笔.png'
  },

  // ===== 福利三 - 权益列表 =====
  benefits: [
    { name: '闪电AI会员', value: '价值198元/年' },
    { name: '斑马VIP会员', value: '价值268元/年' },
    { name: '82节课程', value: '英语+数学+阅读，价值199元' },
    { name: '亲友卡送好友', value: '全年24张' },
    { name: '词典笔', value: '价值269元' },
    { name: '知识玩具95折', value: '精选玩具专属折扣' },
  ],

  // ===== 段落标题（可选覆盖模板默认值） =====
  benefit1Title: '优惠立减 限时抢购',
  benefit2Title: '购百科会员 享限时加赠',
  benefit3Title: '会员权益 知识大礼包',

  // ===== 活动规则 =====
  rules: [
    { title: '参与资格', content: '本活动仅限斑马百科新用户首次下单参与可享加赠。' },
    { title: '活动时间', content: '7月1日-7月31日' },
    { title: '发货时间', content: '实物奖品需要在下单后3日内填写收货地址，我们将在地址登记后的7个工作日内寄出。' },
    { title: '弃奖规定', content: '从下单之日起3日内，未按要求正确填写收货地址，视为自动放弃赠品。' },
    { title: '活动解释权', content: '本次活动的最终解释权归活动主办方所有，如有疑问可通过百科小助手进行咨询。' },
  ],
};
