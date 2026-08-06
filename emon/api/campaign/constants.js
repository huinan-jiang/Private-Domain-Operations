const path = require('path');

const PROJECT_ROOT = path.resolve(__dirname, '..', '..', '..');
const EMON_ROOT = path.resolve(__dirname, '..', '..');

const SHIMO_SHEET_GUID = 'kyY7v4WpxbRzf6xR';
const SHIMO_SHEET_NAME = '百科私域推送';
const SHIMO_START_ROW = Number(process.env.SHIMO_START_ROW || 211);
const SHIMO_READ_ROWS = Number(process.env.SHIMO_READ_ROWS || 260);

const KNOWN_THEMES = [
  '蘑菇', '火星', '月球', '钟表', '建筑里的神兽', '有毒生物',
  '伪装大师', '非洲动物', '故宫', '敦煌', '钱币', '四大发明',
  '极地动物', '长江黄河',
];

const THEME_ALIASES = [
  ['神兽', '建筑里的神兽'],
  ['建筑', '建筑里的神兽'],
  ['伪装', '伪装大师'],
  ['隐身', '伪装大师'],
  ['有毒', '有毒生物'],
  ['毒物', '有毒生物'],
  ['毒术', '有毒生物'],
  ['四大', '四大发明'],
  ['发明', '四大发明'],
  ['非洲', '非洲动物'],
  ['草原', '非洲动物'],
  ['极地', '极地动物'],
  ['🐧', '极地动物'],
  ['钱币', '钱币'],
  ['钱', '钱币'],
  ['长江', '长江黄河'],
  ['黄河', '长江黄河'],
  ['菌菇', '蘑菇'],
  ['菌', '蘑菇'],
  ['时间', '钟表'],
  ['齿轮', '钟表'],
  ['时光', '钟表'],
];

const COLUMN_MAP = {
  date: 0,
  weekday: 1,
  hySixin: 2,
  hyQunfa: 3,
  hyPyq: 4,
  xkbSixin: 5,
  xkbQunfa: 6,
  xkbPyq: 7,
  auditStatus: 8,
  deployStatus: 9,
  deployBatch: 10,
  hyTaskIds: 11,
  xkbTaskIds: 12,
  failureReason: 13,
  lastDeployTime: 14,
  deployRemark: 15,
};

const CHANNELS = {
  qunfa: '群发',
  pyq: '朋友圈',
  sixin: '私信',
};

const PRODUCTS = {
  hy: '会员',
  xkb: '小课包',
};

const XKB_SIXIN_GROUPS = [
  { subgroup: '体验会员', sendHour: 18 },
  { subgroup: '小课包', sendHour: 19 },
  { subgroup: '纯新用户', sendHour: 20 },
];

const HY_SIXIN_GROUPS = [
  { subgroup: '体验会员', sendHour: 12 },
  { subgroup: '小课包', sendHour: 13 },
  { subgroup: '纯新用户', sendHour: 14 },
];

const TASK_TEMPLATES = {
  'xkb:qunfa': {
    product: 'xkb',
    channel: 'qunfa',
    sourceColumn: 'G',
    contentField: 'xkbQunfa',
    sendHour: 19,
    taskName: ({ date, theme }) => `${date}${theme}群发`,
    materialMode: 'material-card',
  },
  'xkb:pyq': {
    product: 'xkb',
    channel: 'pyq',
    sourceColumn: 'H',
    contentField: 'xkbPyq',
    sendHour: 19,
    taskName: ({ date, theme }) => `${date}${theme}百科朋友圈`,
    materialMode: 'direct-image',
  },
  'xkb:sixin': {
    product: 'xkb',
    channel: 'sixin',
    sourceColumn: 'F',
    contentField: 'xkbSixin',
    onlyWeekday: 6,
    subgroups: XKB_SIXIN_GROUPS,
    taskName: ({ date, theme, subgroup }) => `${date} ${theme} ${subgroup} 用户私信`,
    materialMode: 'material-card',
  },
  'hy:qunfa': {
    product: 'hy',
    channel: 'qunfa',
    sourceColumn: 'D',
    contentField: 'hyQunfa',
    sendHour: 12,
    taskName: ({ date }) => `${date}会员百科群发`,
    materialMode: 'material-card',
  },
  'hy:pyq': {
    product: 'hy',
    channel: 'pyq',
    sourceColumn: 'E',
    contentField: 'hyPyq',
    sendHour: 12,
    taskName: ({ date }) => `${date}会员百科朋友圈`,
    materialMode: 'direct-image',
  },
  'hy:sixin': {
    product: 'hy',
    channel: 'sixin',
    sourceColumn: 'C',
    contentField: 'hySixin',
    onlyWeekday: 2,
    subgroups: HY_SIXIN_GROUPS,
    taskName: ({ date, subgroup }) => `${date}${subgroup}会员私信`,
    materialMode: 'material-card',
  },
};

function normalizeText(value) {
  return String(value || '').trim();
}

function parseMmdd(value) {
  const s = String(value || '').trim();
  if (!/^\d{4}$/.test(s)) return null;
  const month = Number(s.slice(0, 2));
  const day = Number(s.slice(2, 4));
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  return s;
}

function dateRange(startMmdd, endMmdd) {
  const year = new Date().getFullYear();
  const start = new Date(year, Number(startMmdd.slice(0, 2)) - 1, Number(startMmdd.slice(2, 4)));
  const end = new Date(year, Number(endMmdd.slice(0, 2)) - 1, Number(endMmdd.slice(2, 4)));
  const dates = [];
  for (let d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) {
    dates.push(`${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`);
  }
  return dates;
}

function mmddToWeekdayIndex(mmdd) {
  const year = new Date().getFullYear();
  return new Date(year, Number(mmdd.slice(0, 2)) - 1, Number(mmdd.slice(2, 4))).getDay();
}

function mmddToWeekdayText(mmdd) {
  return ['日', '一', '二', '三', '四', '五', '六'][mmddToWeekdayIndex(mmdd)];
}

function detectTheme(text) {
  const content = normalizeText(text).replace(/裂变/g, '');
  if (!content) return null;
  for (const theme of KNOWN_THEMES) {
    if (content.includes(theme)) return theme;
  }
  for (const [keyword, theme] of THEME_ALIASES) {
    if (content.includes(keyword)) return theme;
  }
  return null;
}

module.exports = {
  PROJECT_ROOT,
  EMON_ROOT,
  SHIMO_SHEET_GUID,
  SHIMO_SHEET_NAME,
  SHIMO_START_ROW,
  SHIMO_READ_ROWS,
  KNOWN_THEMES,
  COLUMN_MAP,
  CHANNELS,
  PRODUCTS,
  TASK_TEMPLATES,
  normalizeText,
  parseMmdd,
  dateRange,
  mmddToWeekdayIndex,
  mmddToWeekdayText,
  detectTheme,
};
