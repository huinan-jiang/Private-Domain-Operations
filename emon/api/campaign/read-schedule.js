const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const {
  COLUMN_MAP,
  SHIMO_READ_ROWS,
  SHIMO_SHEET_GUID,
  SHIMO_SHEET_NAME,
  SHIMO_START_ROW,
  TASK_TEMPLATES,
  dateRange,
  detectTheme,
  mmddToWeekdayIndex,
  mmddToWeekdayText,
  normalizeText,
} = require('./constants');

function findShimoManagerDir() {
  const candidates = [
    process.env.SHIMO_MANAGER_DIR,
    '/Users/kanyun/Downloads/开发相关/shimo-manager',
    '/Users/kanyun/Downloads/shimo-manager',
    '/Users/zhaoyingze/Downloads/开发相关/shimo-manager',
    '/Users/zhaoyingze/Downloads/shimo-manager',
  ].filter(Boolean);

  return candidates.find(dir => fs.existsSync(path.join(dir, 'scripts', 'read-sheet-values.sh')));
}

function excelSerialToMmdd(serial) {
  if (typeof serial !== 'number' || !Number.isFinite(serial)) return null;
  const utc = Date.UTC(1899, 11, 30) + Math.round(serial) * 86400000;
  const d = new Date(utc);
  return `${String(d.getUTCMonth() + 1).padStart(2, '0')}${String(d.getUTCDate()).padStart(2, '0')}`;
}

function cellToMmdd(cell) {
  if (typeof cell === 'number') return excelSerialToMmdd(cell);
  const s = normalizeText(cell);
  if (!s) return null;

  const compact = s.match(/^(\d{2})(\d{2})$/);
  if (compact) return `${compact[1]}${compact[2]}`;

  const dashed = s.match(/^(?:\d{4}-)?(\d{1,2})-(\d{1,2})$/);
  if (dashed) return `${dashed[1].padStart(2, '0')}${dashed[2].padStart(2, '0')}`;

  const slash = s.match(/^(?:\d{4}\/)?(\d{1,2})\/(\d{1,2})$/);
  if (slash) return `${slash[1].padStart(2, '0')}${slash[2].padStart(2, '0')}`;

  return null;
}

function readJsonRows(inputJson) {
  const raw = JSON.parse(fs.readFileSync(inputJson, 'utf-8'));
  if (Array.isArray(raw)) return raw;
  if (Array.isArray(raw.values)) return raw.values;
  if (raw.resource && Array.isArray(raw.resource.values)) return raw.resource.values;
  throw new Error(`无法识别 input-json 格式: ${inputJson}`);
}

function readShimoRows() {
  const managerDir = findShimoManagerDir();
  if (!managerDir) {
    throw new Error('找不到 shimo-manager。请设置 SHIMO_MANAGER_DIR，或使用 --input-json 指定本地样例数据。');
  }

  const start = SHIMO_START_ROW;
  const end = SHIMO_START_ROW + SHIMO_READ_ROWS;
  const range = `${SHIMO_SHEET_NAME}!A${start}:P${end}`;
  const output = execFileSync(
    'bash',
    [path.join(managerDir, 'scripts', 'read-sheet-values.sh'), SHIMO_SHEET_GUID, range],
    { cwd: managerDir, encoding: 'utf-8', timeout: 60000, stdio: ['pipe', 'pipe', 'pipe'] }
  );
  const jsonStart = output.indexOf('{');
  if (jsonStart < 0) throw new Error('石墨返回数据中没有 JSON');
  const data = JSON.parse(output.slice(jsonStart));
  return data.values || [];
}

function rowToSchedule(row) {
  const date = cellToMmdd(row[COLUMN_MAP.date]);
  if (!date) return null;

  const hySixin = normalizeText(row[COLUMN_MAP.hySixin]);
  const hyQunfa = normalizeText(row[COLUMN_MAP.hyQunfa]);
  const hyPyq = normalizeText(row[COLUMN_MAP.hyPyq]);
  const xkbSixin = normalizeText(row[COLUMN_MAP.xkbSixin]);
  const xkbQunfa = normalizeText(row[COLUMN_MAP.xkbQunfa]);
  const xkbPyq = normalizeText(row[COLUMN_MAP.xkbPyq]);

  const theme = detectTheme(xkbSixin) || detectTheme(xkbQunfa) || detectTheme(xkbPyq);

  return {
    date,
    weekday: mmddToWeekdayText(date),
    weekdayIndex: mmddToWeekdayIndex(date),
    hySixin,
    hyQunfa,
    hyPyq,
    xkbSixin,
    xkbQunfa,
    xkbPyq,
    theme,
    auditStatus: normalizeText(row[COLUMN_MAP.auditStatus]),
    deployStatus: normalizeText(row[COLUMN_MAP.deployStatus]),
    deployBatch: normalizeText(row[COLUMN_MAP.deployBatch]),
    hyTaskIds: normalizeText(row[COLUMN_MAP.hyTaskIds]),
    xkbTaskIds: normalizeText(row[COLUMN_MAP.xkbTaskIds]),
    failureReason: normalizeText(row[COLUMN_MAP.failureReason]),
    lastDeployTime: normalizeText(row[COLUMN_MAP.lastDeployTime]),
    deployRemark: normalizeText(row[COLUMN_MAP.deployRemark]),
  };
}

function expandScheduleRows(scheduleRows, options) {
  const selectedProducts = options.products || new Set(['hy', 'xkb']);
  const selectedChannels = options.channels || new Set(['qunfa', 'pyq', 'sixin']);
  const tasks = [];

  for (const row of scheduleRows) {
    for (const template of Object.values(TASK_TEMPLATES)) {
      if (!selectedProducts.has(template.product) || !selectedChannels.has(template.channel)) continue;
      if (template.onlyWeekday !== undefined && row.weekdayIndex !== template.onlyWeekday) continue;

      const copy = row[template.contentField];
      const base = {
        date: row.date,
        weekday: row.weekday,
        weekdayIndex: row.weekdayIndex,
        product: template.product,
        channel: template.channel,
        sourceColumn: template.sourceColumn,
        copy,
        theme: row.theme,
        auditStatus: row.auditStatus,
        deployStatus: row.deployStatus,
        deployBatch: row.deployBatch,
        materialMode: template.materialMode,
      };

      const subgroups = template.subgroups || [{ subgroup: '', sendHour: template.sendHour }];
      for (const subgroup of subgroups) {
        const task = {
          ...base,
          subgroup: subgroup.subgroup,
          sendHour: subgroup.sendHour,
        };
        task.taskName = template.taskName(task);
        task.key = [
          task.date,
          task.product,
          task.channel,
          task.subgroup || 'default',
        ].join(':');
        tasks.push(task);
      }
    }
  }

  return tasks;
}

function loadSchedule(options) {
  const rows = options.inputJson ? readJsonRows(options.inputJson) : readShimoRows();
  const targetDates = new Set(dateRange(options.startDate, options.endDate));
  const scheduleRows = rows
    .map(rowToSchedule)
    .filter(Boolean)
    .filter(row => targetDates.has(row.date));

  const rowByDate = new Map(scheduleRows.map(row => [row.date, row]));
  for (const date of targetDates) {
    if (!rowByDate.has(date)) {
      scheduleRows.push({
        date,
        weekday: mmddToWeekdayText(date),
        weekdayIndex: mmddToWeekdayIndex(date),
        hySixin: '',
        hyQunfa: '',
        hyPyq: '',
        xkbSixin: '',
        xkbQunfa: '',
        xkbPyq: '',
        theme: null,
        auditStatus: '',
        deployStatus: '',
      });
    }
  }

  scheduleRows.sort((a, b) => a.date.localeCompare(b.date));
  return {
    rows: scheduleRows,
    tasks: expandScheduleRows(scheduleRows, options),
    source: options.inputJson ? `json:${options.inputJson}` : 'shimo',
  };
}

module.exports = {
  loadSchedule,
  cellToMmdd,
  rowToSchedule,
  expandScheduleRows,
};
