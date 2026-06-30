/**
 * 逐天重建小课包：更新素材 → 创建群发 → 创建朋友圈
 * 每天先更新当天的素材库图片，再创建任务，避免后面的图覆盖前面的
 */
const { execSync } = require('child_process');

const dates = [];
for (let d = 1; d <= 20; d++) {
  dates.push('05' + String(d).padStart(2, '0'));
}

console.log(`共 ${dates.length} 天: ${dates[0]} ~ ${dates[dates.length-1]}\n`);

for (let i = 0; i < dates.length; i++) {
  const mmdd = dates[i];
  console.log(`\n${'='.repeat(60)}`);
  console.log(`  [${i+1}/${dates.length}] ${mmdd}`);
  console.log('='.repeat(60));

  // 1. 更新群发素材
  console.log(`\n--- 更新群发素材 ${mmdd} ---`);
  try {
    const out1 = execSync(`node 素材库更新-小课包.js ${mmdd} ${mmdd}`, {
      cwd: __dirname, encoding: 'utf-8', timeout: 120000, stdio: ['pipe', 'pipe', 'pipe']
    });
    const lines1 = out1.split('\n').filter(l => l.includes('✓') || l.includes('✗') || l.includes('完成'));
    lines1.forEach(l => console.log('  ' + l.trim()));
  } catch (e) {
    console.log('  ⚠️ 素材更新失败: ' + (e.stderr || e.message).slice(0, 200));
  }

  // 2. 创建群发
  console.log(`\n--- 创建群发 ${mmdd} ---`);
  try {
    const out2 = execSync(`node api/小课包群发.js ${mmdd}`, {
      cwd: __dirname, encoding: 'utf-8', timeout: 120000, stdio: ['pipe', 'pipe', 'pipe']
    });
    const lines2 = out2.split('\n').filter(l => l.includes('✓') || l.includes('✗') || l.includes('完成'));
    lines2.forEach(l => console.log('  ' + l.trim()));
  } catch (e) {
    console.log('  ⚠️ 群发创建失败: ' + (e.stderr || e.message).slice(0, 200));
  }

  // 3. 创建朋友圈
  console.log(`\n--- 创建朋友圈 ${mmdd} ---`);
  try {
    const out3 = execSync(`node api/小课包朋友圈.js ${mmdd}`, {
      cwd: __dirname, encoding: 'utf-8', timeout: 120000, stdio: ['pipe', 'pipe', 'pipe']
    });
    const lines3 = out3.split('\n').filter(l => l.includes('✓') || l.includes('✗') || l.includes('完成'));
    lines3.forEach(l => console.log('  ' + l.trim()));
  } catch (e) {
    console.log('  ⚠️ 朋友圈创建失败: ' + (e.stderr || e.message).slice(0, 200));
  }
}

console.log(`\n${'='.repeat(60)}`);
console.log(`全部完成！共 ${dates.length} 天`);
console.log('='.repeat(60));
