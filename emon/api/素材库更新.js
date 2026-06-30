/**
 * 素材库更新 - API 版本
 * 通过 API 直接上传图片并更新素材卡片
 *
 * 使用：
 *   群发素材（按日期+周几）:
 *     node 素材库更新.js --qunfa 0407 0413
 *
 *   私信素材（单张百科私信卡片）:
 *     node 素材库更新.js --sixin 0407
 *
 *   大促素材（大促-社群 + 大促-私信）:
 *     node 素材库更新.js --dacu 三年卡
 *     node 素材库更新.js --dacu 一年卡
 */

const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');

const USER_DATA_DIR = path.join(__dirname, '..', 'user-data');
const MATERIAL_DIR = path.join(__dirname, '..', '素材', '群发');
const XKB_MATERIAL_DIR = path.join(__dirname, '..', '素材', '小课包');
const API_BASE = 'https://dora.zhenguanyu.com/dora-emon-flow-pool-console/api';
const UPLOAD_URL = 'https://dora.zhenguanyu.com/dora-gallery/api/uploads/repeat';
const BIZ_ID = 2;
const TAG_ID_HUIYUAN = 163;
const TAG_ID_DACU = 149;

// 小课包：文件名中主题名 → 素材库备注名映射
const XKB_GROUP_ALIAS = {
  '建筑神兽': '建筑里的神兽',
};
// 备注名中可能用的别名（如"建筑神兽"代替"建筑里的神兽"）
const REMARK_ALIAS = {
  '建筑里的神兽': '建筑神兽',
};

// ========== 解析命令行参数 ==========
const args = process.argv.slice(2);
let mode = null; // 'qunfa' | 'sixin' | 'dacu' | 'xiaokebao'
const restArgs = [];

for (const a of args) {
  if (a === '--qunfa') mode = 'qunfa';
  else if (a === '--sixin') mode = 'sixin';
  else if (a === '--dacu') mode = 'dacu';
  else if (a === '--xiaokebao') mode = 'xiaokebao';
  else restArgs.push(a);
}

if (!mode || restArgs.length === 0) {
  console.log('用法:');
  console.log('  node 素材库更新.js --qunfa 0407 0413       群发素材（按日期→周几）');
  console.log('  node 素材库更新.js --sixin 0407             私信素材（百科私信卡片）');
  console.log('  node 素材库更新.js --dacu 三年卡            大促素材（大促-社群+大促-私信）');
  console.log('  node 素材库更新.js --xiaokebao 0401 0405   小课包素材（按主题更新封面）');
  console.log('    默认更新社群卡片，加 --sifa 只更新私发卡片');
  process.exit(1);
}

function parseMmdd(s) {
  const mm = parseInt(s.slice(0, 2), 10);
  const dd = parseInt(s.slice(2, 4), 10);
  if (mm < 1 || mm > 12 || dd < 1 || dd > 31) return null;
  return s;
}

function dateRange(start, end) {
  const year = new Date().getFullYear();
  const s = new Date(year, parseInt(start.slice(0, 2), 10) - 1, parseInt(start.slice(2, 4), 10));
  const e = new Date(year, parseInt(end.slice(0, 2), 10) - 1, parseInt(end.slice(2, 4), 10));
  const dates = [];
  for (let d = new Date(s); d <= e; d.setDate(d.getDate() + 1)) {
    dates.push(`${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`);
  }
  return dates;
}

function mmddToWeekday(mmdd) {
  const year = new Date().getFullYear();
  return ['日', '一', '二', '三', '四', '五', '六'][new Date(year, parseInt(mmdd.slice(0, 2), 10) - 1, parseInt(mmdd.slice(2, 4), 10)).getDay()];
}

// 查找图片文件（支持多种命名格式）
function findImage(dateStr) {
  if (!fs.existsSync(MATERIAL_DIR)) return null;
  const exts = ['.jpg', '.jpeg', '.png'];
  const shortDate = dateStr.replace(/^0/, '');
  const files = fs.readdirSync(MATERIAL_DIR);
  for (const f of files) {
    const ext = path.extname(f).toLowerCase();
    if (!exts.includes(ext)) continue;
    const name = path.basename(f, path.extname(f));
    if (name === dateStr || name === shortDate ||
        name.endsWith(`-${shortDate}`) || name.endsWith(`-${dateStr}`) ||
        name.endsWith(shortDate) || name.endsWith(dateStr)) {
      return path.join(MATERIAL_DIR, f);
    }
  }
  return null;
}

// 大促模式查找图片
function findDacuImage(cardType) {
  let p = path.join(MATERIAL_DIR, `${cardType}.jpg`);
  if (!fs.existsSync(p)) p = path.join(MATERIAL_DIR, `${cardType}.png`);
  if (!fs.existsSync(p)) return null;
  return p;
}

// 小课包：扫描素材目录，按「主题名-日期.jpg/png」解析
function scanXkbMaterials(dateStart, dateEnd) {
  if (!fs.existsSync(XKB_MATERIAL_DIR)) {
    console.error(`[ERROR] 素材目录不存在: ${XKB_MATERIAL_DIR}`);
    process.exit(1);
  }
  const exts = ['.jpg', '.jpeg', '.png'];
  const files = fs.readdirSync(XKB_MATERIAL_DIR)
    .filter(f => exts.includes(path.extname(f).toLowerCase()) && !f.startsWith('.'));

  const isSifa = args.includes('--sifa');
  const tasks = [];
  for (const f of files) {
    const name = path.basename(f, path.extname(f));
    const match = name.match(/^(.+)-(\d{3,4})$/);
    if (!match) continue;
    const fileTheme = match[1];
    const dateStr = `0${match[2]}`.slice(-4); // 归一化为4位 mmdd
    if (dateStr < dateStart || dateStr > dateEnd) continue;
    const theme = XKB_GROUP_ALIAS[fileTheme] || fileTheme;
    tasks.push({
      theme,
      fileTheme,
      date: dateStr,
      remarkName: isSifa ? `${fileTheme}-百科私发` : `${fileTheme}-百科社群`,
      imagePath: path.join(XKB_MATERIAL_DIR, f),
      fileName: f,
    });
  }
  return tasks;
}

// ========== API 封装 ==========
async function apiGet(page, url) {
  return page.evaluate(async (u) => {
    const res = await fetch(u);
    const text = await res.text();
    return { status: res.status, data: text ? JSON.parse(text) : null };
  }, url);
}

async function uploadImage(page, filePath) {
  const fileData = fs.readFileSync(filePath);
  const base64 = fileData.toString('base64');
  const ext = path.extname(filePath).toLowerCase();
  const mimeType = ext === '.png' ? 'image/png' : 'image/jpeg';
  const fileName = path.basename(filePath);

  const result = await page.evaluate(async (args) => {
    // base64 → Blob
    const binary = atob(args.base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    const blob = new Blob([bytes], { type: args.mimeType });

    const formData = new FormData();
    formData.append('file', blob, args.fileName);
    formData.append('prefix', 'dora-materiallib');

    const res = await fetch(args.uploadUrl, { method: 'POST', body: formData });
    const text = await res.text();
    let data = null;
    try { data = JSON.parse(text); } catch {}
    return { status: res.status, data, text: text.slice(0, 500) };
  }, { base64, mimeType, fileName, uploadUrl: UPLOAD_URL });

  return result;
}

async function updateMaterial(page, materialId, content, remark) {
  return page.evaluate(async (args) => {
    const res = await fetch(args.url, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ remark: args.remark, content: args.content }),
    });
    return { status: res.status, text: await res.text() };
  }, { url: `${API_BASE}/materials/${materialId}`, remark, content });
}

// ========== 主流程 ==========
(async () => {
  const context = await chromium.launchPersistentContext(USER_DATA_DIR, {
    headless: false,
    viewport: { width: 1440, height: 900 },
    ignoreHTTPSErrors: true,
    userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
  });

  const page = context.pages()[0] || await context.newPage();

  try {
    console.log('\n[1] 获取登录态...');
    await page.goto('https://dora.zhenguanyu.com/emon/', { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForTimeout(3000);

    const user = await apiGet(page, 'https://dora.zhenguanyu.com/dora-cms/api/users/current/v2');
    if (!user.data?.name) {
      console.log('  未登录，请在浏览器中登录...');
      await waitForLogin(page);
      await page.goto('https://dora.zhenguanyu.com/emon/', { waitUntil: 'domcontentloaded', timeout: 30000 });
      await page.waitForTimeout(2000);
    }
    console.log(`  已登录: ${user.data?.name}`);

    // 获取素材列表
    const tagId = mode === 'dacu' ? TAG_ID_DACU : TAG_ID_HUIYUAN;
    console.log(`\n[2] 获取素材列表 (tagId=${tagId})...`);
    const materialsRes = await apiGet(page, `${API_BASE}/materials?uploaderName=&uploaderLdap=&types=&tagId=${tagId}&pageSize=50&page=0&bizId=${BIZ_ID}`);
    const materials = materialsRes.data?.list || [];
    console.log(`  素材数量: ${materials.length}`);

    // 建立备注→素材映射
    const materialByRemark = {};
    for (const m of materials) {
      if (m.remark) materialByRemark[m.remark] = m;
    }
    console.log(`  备注: ${Object.keys(materialByRemark).join(', ')}`);

    // ========== 根据模式执行 ==========
    if (mode === 'qunfa') {
      const startDate = parseMmdd(restArgs[0]);
      const endDate = restArgs[1] ? parseMmdd(restArgs[1]) : startDate;
      const dates = dateRange(startDate, endDate);
      console.log(`\n[3] 群发素材更新: ${dates.join(', ')}`);

      for (const mmdd of dates) {
        const weekday = mmddToWeekday(mmdd);
        const remarkKey = `百科社群周${weekday}`;
        const material = materialByRemark[remarkKey];
        if (!material) { console.log(`  ${mmdd} 周${weekday}: 未找到「${remarkKey}」`); continue; }

        const imagePath = findImage(mmdd);
        if (!imagePath) { console.log(`  ${mmdd} 周${weekday}: 未找到图片`); continue; }

        console.log(`\n  ${mmdd} 周${weekday}: ${remarkKey} (id=${material.id}) ← ${path.basename(imagePath)}`);

        const uploadRes = await uploadImage(page, imagePath);
        if (uploadRes.status !== 200) { console.log(`    上传失败: ${uploadRes.status} ${uploadRes.text}`); continue; }
        const { url: imgUrl, md5 } = uploadRes.data;
        console.log(`    上传成功: ${imgUrl.slice(-50)}`);

        const oldContent = JSON.parse(material.content);
        oldContent.mainPictureUrl = imgUrl;
        oldContent.md5 = md5;
        const updateRes = await updateMaterial(page, material.id, JSON.stringify(oldContent), material.remark);
        console.log(`    更新: ${updateRes.status === 200 ? '成功' : '失败 ' + updateRes.text}`);
      }

    } else if (mode === 'sixin') {
      const dateStr = restArgs[0];
      const imagePath = findImage(dateStr);
      if (!imagePath) { console.error(`未找到 ${dateStr} 的图片`); await context.close(); process.exit(1); }

      const material = materialByRemark['百科私信'];
      if (!material) { console.error('未找到「百科私信」卡片'); await context.close(); process.exit(1); }

      console.log(`\n[3] 私信素材: 百科私信 (id=${material.id}) ← ${path.basename(imagePath)}`);

      const uploadRes = await uploadImage(page, imagePath);
      if (uploadRes.status !== 200) { console.error(`上传失败: ${uploadRes.status}`); await context.close(); process.exit(1); }
      const { url: imgUrl, md5 } = uploadRes.data;
      console.log(`  上传成功: ${imgUrl.slice(-50)}`);

      const oldContent = JSON.parse(material.content);
      oldContent.mainPictureUrl = imgUrl;
      oldContent.md5 = md5;
      const updateRes = await updateMaterial(page, material.id, JSON.stringify(oldContent), material.remark);
      console.log(`  更新: ${updateRes.status === 200 ? '成功' : '失败 ' + updateRes.text}`);

    } else if (mode === 'dacu') {
      const cardType = restArgs[0];
      if (!['三年卡', '一年卡'].includes(cardType)) {
        console.error('大促模式参数: 三年卡 | 一年卡');
        await context.close();
        process.exit(1);
      }

      const imagePath = findDacuImage(cardType);
      if (!imagePath) { console.error(`未找到 素材/群发/${cardType}.jpg/.png`); await context.close(); process.exit(1); }

      console.log(`\n[3] 大促素材: ${cardType} ← ${path.basename(imagePath)}`);

      const uploadRes = await uploadImage(page, imagePath);
      if (uploadRes.status !== 200) { console.error(`上传失败: ${uploadRes.status}`); await context.close(); process.exit(1); }
      const { url: imgUrl, md5 } = uploadRes.data;
      console.log(`  上传成功: ${imgUrl.slice(-50)}`);

      for (const remarkKey of ['大促-社群', '大促-私信']) {
        const material = materialByRemark[remarkKey];
        if (!material) { console.log(`  未找到「${remarkKey}」`); continue; }

        const oldContent = JSON.parse(material.content);
        oldContent.mainPictureUrl = imgUrl;
        oldContent.md5 = md5;
        const updateRes = await updateMaterial(page, material.id, JSON.stringify(oldContent), material.remark);
        console.log(`  ${remarkKey} (id=${material.id}): ${updateRes.status === 200 ? '成功' : '失败 ' + updateRes.text}`);
      }
    } else if (mode === 'xiaokebao') {
      // 小课包素材：扫描 素材/小课包/ 目录，按主题 tagId 找卡片，更新封面
      const startDate = parseMmdd(restArgs.filter(a => a !== '--sifa')[0]);
      const endDate = restArgs.filter(a => a !== '--sifa')[1] ? parseMmdd(restArgs.filter(a => a !== '--sifa')[1]) : startDate;
      if (!startDate) { console.error('无效日期'); await context.close(); process.exit(1); }

      const xkbTasks = scanXkbMaterials(startDate, endDate);
      if (xkbTasks.length === 0) {
        console.error(`[ERROR] 素材/小课包/ 下没有 ${startDate}~${endDate} 范围内的图片`);
        await context.close();
        process.exit(1);
      }

      const isSifa = args.includes('--sifa');
      console.log(`\n[3] 小课包素材更新 (${isSifa ? '私发' : '社群'}): ${xkbTasks.map(t => t.fileName).join(', ')}`);

      // 获取所有素材标签
      const tagsRes = await apiGet(page, `${API_BASE}/materials/tag/all?bizId=${BIZ_ID}`);
      const allTags = tagsRes.data || [];

      for (const task of xkbTasks) {
        console.log(`\n  ${task.fileName} → 「${task.remarkName}」`);

        // 找主题对应的 tagId
        const tag = allTags.find(t => t.tagName === task.theme);
        if (!tag) {
          console.log(`    [SKIP] 未找到标签「${task.theme}」`);
          continue;
        }

        // 获取该标签下的素材卡片
        const matRes = await apiGet(page, `${API_BASE}/materials?uploaderName=&uploaderLdap=&types=MINI_PROGRAM&tagId=${tag.tagId}&pageSize=50&page=0&bizId=${BIZ_ID}`);
        const mats = matRes.data?.list || [];

        // 用 fileTheme 匹配备注（因为备注里可能是"建筑神兽"而不是"建筑里的神兽"）
        const suffix = isSifa ? '私发' : '社群';
        const aliasTheme = REMARK_ALIAS[task.fileTheme] || REMARK_ALIAS[task.theme];
        const remarkCandidates = [
          `${task.fileTheme}-百科${suffix}`,
          `${task.theme}-百科${suffix}`,
          ...(aliasTheme ? [`${aliasTheme}-百科${suffix}`] : []),
          ...(!isSifa ? [`${task.fileTheme}-百科群发`, `${task.theme}-百科群发`, ...(aliasTheme ? [`${aliasTheme}-百科群发`] : [])]
                      : [`${task.fileTheme}-百科私信`, `${task.theme}-百科私信`, ...(aliasTheme ? [`${aliasTheme}-百科私信`] : [])]),
        ];
        let material = null;
        for (const remark of remarkCandidates) {
          material = mats.find(m => m.remark === remark);
          if (material) break;
        }
        if (!material) {
          console.log(`    [SKIP] 未找到卡片（尝试: ${remarkCandidates.join(', ')}）`);
          console.log(`    可用: ${mats.map(m => m.remark).join(', ')}`);
          continue;
        }
        console.log(`    卡片: ${material.remark} (id=${material.id})`);

        // 上传图片
        const uploadRes = await uploadImage(page, task.imagePath);
        if (uploadRes.status !== 200) { console.log(`    上传失败: ${uploadRes.status}`); continue; }
        const { url: imgUrl, md5 } = uploadRes.data;
        console.log(`    上传成功`);

        // 更新卡片
        const oldContent = JSON.parse(material.content);
        oldContent.mainPictureUrl = imgUrl;
        oldContent.md5 = md5;
        const updateRes = await updateMaterial(page, material.id, JSON.stringify(oldContent), material.remark);
        console.log(`    更新: ${updateRes.status === 200 ? '成功' : '失败 ' + updateRes.text}`);
      }
    }

    console.log('\n素材更新完成！');

  } catch (err) {
    console.error('执行出错:', err.message);
  } finally {
    await context.close();
  }
})();

// ========== 辅助函数 ==========
async function waitForLogin(page) {
  let stableCount = 0;
  for (let i = 0; i < 180; i++) {
    const url = await page.url();
    const hasContent = url.includes('dora.zhenguanyu.com/emon') && await page.evaluate(() =>
      document.body?.textContent?.includes('Emon') || false
    ).catch(() => false);
    if (hasContent) { stableCount++; if (stableCount >= 3) return; } else { stableCount = 0; }
    if (i > 0 && i % 15 === 0) console.log(`  [${i}s] 等待登录...`);
    await page.waitForTimeout(1000);
  }
}
